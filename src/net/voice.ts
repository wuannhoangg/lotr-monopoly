// Voice chat engine: microphone, PeerJS media calls (full mesh, up to 6 seats = 15 calls, 5 per peer), remote audio, speaking
// meters, push-to-talk, deafen, and cleanup. The roster rules are in voiceRoster.ts (pure, tested in node).
// The UI reads voiceStore.ts and calls the exported actions. See DESIGN-MULTIPLAYER.md, voice section.
//
// Who does what:
// - The host builds the roster (every seated human's PeerJS id and whether it joined voice) and sends it to the
//   guests on the room's data channels (`voiceRoster`). Guests send `voice {on}` to the host.
// - Each side reconciles its calls with the roster: the lower seat dials the higher seat; the higher seat answers
//   only calls from lower seats that the roster lists as joined. A dial that is not answered is retried later.
// - Every call carries one audio track: the microphone, or a silent track for a listen-only player. So both
//   directions always have a sender, and the listen-only player hears the others.
import type { MediaConnection, Peer } from "peerjs";
import { currentTransportRoom, useLobby } from "./lobbyStore";
import type { TransportRoom } from "./transport";
import { buildRoster, encodeVoice, parseVoiceWire, planCalls, type VoiceSeatInfo } from "./voiceRoster";
import { useVoice, type VoicePeerView, type VoiceState } from "./voiceStore";

/** Texts shown to the player (Vietnamese). */
export const VOICE_TEXT = {
  noPeer: "Voice chat chỉ chạy trên kết nối mặc định (PeerJS). Bỏ tham số ?net=trystero để dùng voice.",
  notInRoom: "Hãy vào phòng trước khi bật voice.",
  insecure: "Voice cần kết nối an toàn (HTTPS hoặc localhost) để dùng micro.",
  denied: "Trình duyệt đã chặn micro. Bấm biểu tượng ổ khóa cạnh địa chỉ, cho phép Micro, rồi thử lại.",
  noDevice: "Không tìm thấy micro. Cắm micro rồi thử lại, hoặc vào voice chỉ nghe.",
  inUse: "Micro đang được ứng dụng khác dùng. Đóng ứng dụng đó rồi thử lại, hoặc vào voice chỉ nghe.",
  micOther: (detail: string) => `Không mở được micro${detail ? ` (${detail})` : ""}.`,
  autoplay: "Trình duyệt chặn phát tiếng. Bấm vào trang một lần để nghe.",
  micLost: "Micro đã ngắt. Bạn đang ở chế độ chỉ nghe.",
  note:
    "Voice nối trực tiếp giữa người chơi (WebRTC), nên địa chỉ IP của bạn có thể thấy được với những người trong phòng.",
} as const;

const HOUSEKEEP_MS = 1_000;
const METER_MS = 100;
/** A dial that has no remote stream after this long is given up */
const DIAL_TIMEOUT_MS = 8_000;
/** After a failed or ended call, the same peer is dialled again after this */
const RETRY_MS = 1_500;
/** An incoming call from a peer the roster does not list yet waits this long for the roster */
const PENDING_IN_MS = 6_000;
/** The host repeats the roster this often even when nothing changed (a guest that missed it catches up) */
const ROSTER_REFRESH_MS = 4_000;
const SPEAK_ON = 0.02;
const SPEAK_HOLD_MS = 600;
const WANT_KEY = "middle-earth-monopoly:voice-want-v1";
const PREFS_KEY = "middle-earth-monopoly:voice-prefs-v1";
const NOTE_KEY = "middle-earth-monopoly:voice-note-v1";

class VoiceError extends Error {}

interface CallRec {
  peer: string;
  call: MediaConnection;
  /** true when the peer dialled me (I answered) */
  incoming: boolean;
  /** the remote stream arrived */
  live: boolean;
  dialAt: number;
  audio: HTMLAudioElement | null;
  src: MediaStreamAudioSourceNode | null;
  an: AnalyserNode | null;
  buf: Uint8Array<ArrayBuffer> | null;
  speaking: boolean;
  lastLoud: number;
}

// ------------------------------------------------------------------ module state (one room per tab)

let bound: TransportRoom | null = null;
let boundPeer: Peer | null = null;
let boundUnsubs: Array<() => void> = [];
let onCall: ((c: MediaConnection) => void) | null = null;
let joined = false;
let joining = false;
let ctx: AudioContext | null = null;
let micStream: MediaStream | null = null;
let micTrack: MediaStreamTrack | null = null;
let silentTrack: MediaStreamTrack | null = null;
let micSrc: MediaStreamAudioSourceNode | null = null;
let micAn: AnalyserNode | null = null;
let micBuf: Uint8Array<ArrayBuffer> | null = null;
let micSpeaking = false;
let micLastLoud = 0;
const calls = new Map<string, CallRec>();
const pendingIn = new Map<string, { call: MediaConnection; at: number }>();
const backoff = new Map<string, number>();
/** Host only: guests that said they joined voice (by PeerJS id) */
const joinedPeers = new Set<string>();
/** Per seat choices (volume, mute), kept in memory while the page lives */
const prefs = new Map<number, { volume: number; muted: boolean }>();
let roster: VoiceSeatInfo[] = [];
let rosterKey = "";
let rosterSentAt = 0;
let autoTriedFor: string | null = null;
let gestureArmed = false;
let queued = false;

const st = (): VoiceState => useVoice.getState();
const patch = (p: Partial<VoiceState>): void => useVoice.setState(p);
const isHost = (): boolean => useLobby.getState().role === "host";
const activeRoom = (): boolean => {
  const s = useLobby.getState();
  return s.status === "lobby" || s.status === "playing";
};
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

// ------------------------------------------------------------------ storage (per tab / per browser, never required)

function readStorage(key: string): string | null {
  try {
    return globalThis.sessionStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) globalThis.sessionStorage?.removeItem(key);
    else globalThis.sessionStorage?.setItem(key, value);
  } catch {
    // blocked storage: voice still works, only the auto-rejoin after a reload is lost
  }
}

/** The room code in which this tab wants voice (set by a join, cleared by a leave). */
const wantRoom = (): string | null => readStorage(WANT_KEY);
const rememberWant = (code: string | null): void => writeStorage(WANT_KEY, code);

function loadPrefs(): void {
  try {
    const raw = globalThis.localStorage?.getItem(PREFS_KEY);
    const d = raw ? (JSON.parse(raw) as { ptt?: unknown; noteSeen?: unknown }) : {};
    if (typeof d.ptt === "boolean") patch({ pushToTalk: d.ptt });
    const seen = globalThis.localStorage?.getItem(NOTE_KEY) === "1";
    patch({ noteSeen: seen });
  } catch {
    // blocked storage: defaults
  }
}

function savePref(key: "ptt", value: boolean): void {
  try {
    const raw = globalThis.localStorage?.getItem(PREFS_KEY);
    const d = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    d[key] = value;
    globalThis.localStorage?.setItem(PREFS_KEY, JSON.stringify(d));
  } catch {
    // blocked storage: the choice lasts for this page only
  }
}

// ------------------------------------------------------------------ small helpers

function seatOf(peer: string): number | null {
  return roster.find((e) => e.peerId === peer)?.seat ?? null;
}

function prefFor(seat: number): { volume: number; muted: boolean } {
  let p = prefs.get(seat);
  if (!p) {
    p = { volume: 1, muted: false };
    prefs.set(seat, p);
  }
  return p;
}

function newRec(peer: string, call: MediaConnection, incoming: boolean): CallRec {
  return {
    peer,
    call,
    incoming,
    live: false,
    dialAt: Date.now(),
    audio: null,
    src: null,
    an: null,
    buf: null,
    speaking: false,
    lastLoud: 0,
  };
}

function micErrorText(e: unknown): string {
  const name = (e as { name?: string } | null)?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return VOICE_TEXT.denied;
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "DevicesNotFoundError") return VOICE_TEXT.noDevice;
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") return VOICE_TEXT.inUse;
  return VOICE_TEXT.micOther((e as Error | null)?.message ?? "");
}

function isTyping(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT";
}

/** RMS level of one analyser frame, 0..1 */
function level(an: AnalyserNode, buf: Uint8Array<ArrayBuffer>): number {
  an.getByteTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = (buf[i] - 128) / 128;
    sum += x * x;
  }
  return Math.sqrt(sum / buf.length);
}

// ------------------------------------------------------------------ audio graph

function ensureCtx(): AudioContext {
  if (!ctx || ctx.state === "closed") ctx = new AudioContext();
  void ctx.resume().catch(() => {});
  return ctx;
}

/** A track that carries silence, so a listen-only player still has an audio sender in every call. */
function makeSilentTrack(): MediaStreamTrack {
  const c = ensureCtx();
  const dest = c.createMediaStreamDestination();
  const src = c.createConstantSource();
  src.offset.value = 0;
  src.connect(dest);
  src.start();
  const t = dest.stream.getAudioTracks()[0];
  if (!t) throw new VoiceError(VOICE_TEXT.micOther(""));
  return t;
}

function outTrack(): MediaStreamTrack {
  if (micTrack) return micTrack;
  if (!silentTrack) silentTrack = makeSilentTrack();
  return silentTrack;
}

function outStream(): MediaStream {
  return new MediaStream([outTrack()]);
}

async function acquireMic(): Promise<MediaStreamTrack> {
  const md = globalThis.navigator?.mediaDevices;
  if (!globalThis.isSecureContext || !md?.getUserMedia) throw new VoiceError(VOICE_TEXT.insecure);
  let stream: MediaStream;
  try {
    stream = await md.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
  } catch (e) {
    throw new VoiceError(micErrorText(e));
  }
  const t = stream.getAudioTracks()[0];
  if (!t) {
    stream.getTracks().forEach((x) => x.stop());
    throw new VoiceError(VOICE_TEXT.noDevice);
  }
  micStream = stream;
  t.onended = () => onMicLost(t);
  return t;
}

function stopMicStream(): void {
  micStream?.getTracks().forEach((t) => t.stop());
  micStream = null;
}

function setupMicMeter(track: MediaStreamTrack): void {
  const c = ensureCtx();
  micSrc?.disconnect();
  micAn?.disconnect();
  micSrc = c.createMediaStreamSource(new MediaStream([track]));
  micAn = c.createAnalyser();
  micAn.fftSize = 512;
  micBuf = new Uint8Array(512);
  micSrc.connect(micAn);
}

/** Puts the current outgoing track (mic or silence) on every live call. */
function swapSenders(): void {
  const track = outTrack();
  for (const rec of calls.values()) {
    const senders = rec.call.peerConnection?.getSenders() ?? [];
    const sender = senders.find((s) => s.track === null || s.track.kind === "audio");
    void sender?.replaceTrack(track).catch(() => {});
  }
}

function onMicLost(t: MediaStreamTrack): void {
  if (t !== micTrack) return;
  micTrack = null;
  micSrc?.disconnect();
  micAn?.disconnect();
  micSrc = null;
  micAn = null;
  micBuf = null;
  micSpeaking = false;
  stopMicStream();
  if (joined) {
    silentTrack = makeSilentTrack();
    swapSenders();
  }
  patch({ listenOnly: true, micOn: false, micOpen: false, micSpeaking: false, notice: VOICE_TEXT.micLost });
}

function applyMic(): void {
  const s = st();
  const open = joined && s.micOn && (!s.pushToTalk || s.pttHeld);
  if (micTrack) micTrack.enabled = open;
  patch({ micOpen: !!micTrack && open });
}

function setMicOn(on: boolean): void {
  patch({ micOn: on });
  applyMic();
}

function applyOutput(): void {
  const s = st();
  for (const rec of calls.values()) {
    if (!rec.audio) continue;
    const seat = seatOf(rec.peer);
    const p = seat === null ? undefined : prefs.get(seat);
    rec.audio.muted = s.deafened || !!p?.muted;
    rec.audio.volume = clamp01(p?.volume ?? 1);
  }
}

function teardownRec(rec: CallRec): void {
  if (rec.audio) {
    rec.audio.pause();
    rec.audio.srcObject = null;
    rec.audio = null;
  }
  try {
    rec.src?.disconnect();
    rec.an?.disconnect();
  } catch {
    // already disconnected
  }
  rec.src = null;
  rec.an = null;
  rec.buf = null;
  rec.speaking = false;
}

function stopMedia(): void {
  micTrack?.stop();
  silentTrack?.stop();
  stopMicStream();
  micTrack = null;
  silentTrack = null;
  micSrc?.disconnect();
  micAn?.disconnect();
  micSrc = null;
  micAn = null;
  micBuf = null;
  micSpeaking = false;
  if (ctx) {
    const c = ctx;
    ctx = null;
    void c.close().catch(() => {});
  }
}

// ------------------------------------------------------------------ calls

function wire(rec: CallRec): void {
  rec.call.on("stream", (remote: MediaStream) => attach(rec, remote));
  rec.call.on("close", () => ended(rec));
  rec.call.on("error", () => ended(rec));
}

/** Dials a higher seat (I am the lower seat). */
function dial(peer: string): void {
  if (!boundPeer || !joined) return;
  let call: MediaConnection;
  try {
    call = boundPeer.call(peer, outStream());
  } catch {
    backoff.set(peer, Date.now() + RETRY_MS);
    return;
  }
  const rec = newRec(peer, call, false);
  calls.set(peer, rec);
  wire(rec);
}

/** Answers a call from a lower seat that the roster allows. */
function answer(call: MediaConnection): void {
  if (!joined) {
    call.close();
    return;
  }
  if (calls.has(call.peer)) closeCall(call.peer);
  const rec = newRec(call.peer, call, true);
  calls.set(call.peer, rec);
  wire(rec);
  try {
    call.answer(outStream());
  } catch {
    closeCall(call.peer);
  }
}

function onIncoming(call: MediaConnection): void {
  if (!bound || !joined) {
    call.close();
    return;
  }
  const plan = planCalls(bound.selfId, roster);
  if (plan.acceptFrom.includes(call.peer)) {
    answer(call);
    return;
  }
  // the roster may not have reached this side yet: wait for it (reconcile decides, or times out)
  pendingIn.get(call.peer)?.call.close();
  pendingIn.set(call.peer, { call, at: Date.now() });
}

function attach(rec: CallRec, remote: MediaStream): void {
  if (calls.get(rec.peer) !== rec || !ctx) return;
  rec.live = true;
  const seat = seatOf(rec.peer);
  const p = seat === null ? undefined : prefs.get(seat);
  const el = new Audio();
  el.srcObject = remote;
  el.autoplay = true;
  el.muted = st().deafened || !!p?.muted;
  el.volume = clamp01(p?.volume ?? 1);
  rec.audio = el;
  try {
    rec.src = ctx.createMediaStreamSource(remote);
    rec.an = ctx.createAnalyser();
    rec.an.fftSize = 512;
    rec.buf = new Uint8Array(512);
    rec.src.connect(rec.an); // analyser only: the <audio> element is the output, so there is no echo path
  } catch {
    rec.an = null;
  }
  el.play().catch(() => onAutoplayBlocked());
  publishPeers();
}

/** Browsers block sound until the page gets a click or key press. The next one resumes every player. */
function onAutoplayBlocked(): void {
  patch({ notice: VOICE_TEXT.autoplay });
  if (gestureArmed || typeof document === "undefined") return;
  gestureArmed = true;
  const resume = () => {
    document.removeEventListener("pointerdown", resume);
    document.removeEventListener("keydown", resume);
    gestureArmed = false;
    void ctx?.resume().catch(() => {});
    for (const rec of calls.values()) void rec.audio?.play().catch(() => {});
    patch({ notice: null });
  };
  document.addEventListener("pointerdown", resume);
  document.addEventListener("keydown", resume);
}

function ended(rec: CallRec): void {
  if (calls.get(rec.peer) !== rec) return;
  calls.delete(rec.peer);
  teardownRec(rec);
  backoff.set(rec.peer, Date.now() + RETRY_MS);
  publishPeers();
  reconcile();
}

function closeCall(peer: string): void {
  const rec = calls.get(peer);
  if (!rec) return;
  calls.delete(peer);
  teardownRec(rec);
  try {
    rec.call.close();
  } catch {
    // already closed
  }
  publishPeers();
}

function closeAllCalls(): void {
  for (const peer of [...calls.keys()]) closeCall(peer);
  for (const p of pendingIn.values()) p.call.close();
  pendingIn.clear();
  backoff.clear();
}

/** Brings the calls in line with the roster: close what is no longer allowed, dial what is missing. */
function reconcile(): void {
  const room = bound;
  if (!room) return;
  const plan = joined ? planCalls(room.selfId, roster) : { callTo: [], acceptFrom: [] };
  for (const rec of [...calls.values()]) {
    const wanted = rec.incoming ? plan.acceptFrom.includes(rec.peer) : plan.callTo.includes(rec.peer);
    if (!wanted) closeCall(rec.peer);
  }
  const now = Date.now();
  for (const [peer, p] of [...pendingIn]) {
    if (!joined || now - p.at > PENDING_IN_MS) {
      pendingIn.delete(peer);
      p.call.close();
    } else if (plan.acceptFrom.includes(peer)) {
      pendingIn.delete(peer);
      answer(p.call);
    }
  }
  for (const peer of plan.callTo) {
    if (calls.has(peer)) continue;
    if ((backoff.get(peer) ?? 0) > now) continue;
    dial(peer);
  }
}

// ------------------------------------------------------------------ roster and wire messages

function setRoster(list: VoiceSeatInfo[]): void {
  roster = list;
  reconcile();
  publishPeers();
}

/** Guest -> host. A guest that left the room, or lost its seat, is not a voice member any more. */
function sendVoice(on: boolean): void {
  if (!bound || isHost()) return;
  bound.send(null, encodeVoice({ v: 1, t: "voice", on }));
}

/** Host only: builds the roster from the lobby seats and the voice flags, and sends it when it changed. */
function hostPublish(): void {
  const room = bound;
  if (!room || !isHost()) return;
  const next = buildRoster(useLobby.getState().seats, room.selfId, joined, joinedPeers);
  const key = JSON.stringify(next);
  const now = Date.now();
  if (key === rosterKey && now - rosterSentAt < ROSTER_REFRESH_MS) return;
  rosterKey = key;
  rosterSentAt = now;
  room.send(null, encodeVoice({ v: 1, t: "voiceRoster", seats: next }));
  setRoster(next);
}

function onWire(from: string, raw: unknown): void {
  const m = parseVoiceWire(raw);
  if (!m) return;
  if (m.t === "voiceRoster") {
    if (isHost()) return;
    setRoster(m.seats);
    // the host does not know I joined (its copy of my flag is off): say it again
    if (joined && bound && !m.seats.some((e) => e.peerId === bound?.selfId && e.voice)) sendVoice(true);
    return;
  }
  if (!isHost()) return;
  const seated = useLobby.getState().seats.some((s) => s.kind === "human" && s.peerId === from);
  if (!seated) return;
  if (m.on) joinedPeers.add(from);
  else joinedPeers.delete(from);
  hostPublish();
}

function onPeerLeave(peer: string): void {
  closeCall(peer);
  const p = pendingIn.get(peer);
  if (p) {
    pendingIn.delete(peer);
    p.call.close();
  }
  if (isHost()) {
    if (joinedPeers.delete(peer)) hostPublish();
    return;
  }
  // a guest's only link is the host: without it there is no roster until the host is back
  if (roster.some((e) => e.seat === 0 && e.peerId === peer)) setRoster([]);
}

// ------------------------------------------------------------------ speaking meters and the UI view

function meterTick(): void {
  if (!joined) return;
  const now = Date.now();
  for (const rec of calls.values()) {
    if (!rec.an || !rec.buf) continue;
    const lvl = level(rec.an, rec.buf);
    if (lvl > SPEAK_ON) {
      rec.speaking = true;
      rec.lastLoud = now;
    } else if (rec.speaking && now - rec.lastLoud > SPEAK_HOLD_MS) {
      rec.speaking = false;
    }
  }
  if (micAn && micBuf && micTrack?.enabled) {
    if (level(micAn, micBuf) > SPEAK_ON) {
      micSpeaking = true;
      micLastLoud = now;
    } else if (micSpeaking && now - micLastLoud > SPEAK_HOLD_MS) {
      micSpeaking = false;
    }
  } else {
    micSpeaking = false;
  }
  publishPeers();
}

/** Recomputes the per-seat view and writes the store only when something changed (edges, not frames). */
function publishPeers(): void {
  const room = bound;
  const s = st();
  const selfPeer = room?.selfId ?? null;
  const perPeer: Record<number, VoicePeerView> = {};
  const inVoice: number[] = [];
  let mySeat: number | null = null;
  for (const e of roster) {
    const isSelf = e.peerId === selfPeer;
    if (isSelf) mySeat = e.seat;
    const rec = calls.get(e.peerId);
    const p = prefFor(e.seat);
    const speaking = isSelf ? micSpeaking && joined : !!rec?.speaking && !!rec.live;
    const connected = isSelf ? joined : !!rec?.live;
    perPeer[e.seat] = { speaking, connected, volume: p.volume, muted: p.muted };
    if (e.voice || (isSelf && joined)) inVoice.push(e.seat);
  }
  const speakingSeats = roster.filter((e) => perPeer[e.seat]?.speaking).map((e) => e.seat);
  const same =
    JSON.stringify(perPeer) === JSON.stringify(s.perPeer) &&
    JSON.stringify(speakingSeats) === JSON.stringify(s.speakingSeats) &&
    JSON.stringify(inVoice) === JSON.stringify(s.inVoice) &&
    mySeat === s.mySeat;
  if (!same) patch({ perPeer, speakingSeats, inVoice, mySeat });
}

// ------------------------------------------------------------------ actions (used by VoicePanel)

/**
 * Joins voice. Without `listenOnly` the microphone is asked for now (this must come from a click).
 * With `listenOnly` no microphone is touched: the player hears the others and can switch the mic on later.
 */
export async function joinVoice(opts: { listenOnly?: boolean } = {}): Promise<void> {
  const room = bound;
  if (!room || !activeRoom()) {
    patch({ error: VOICE_TEXT.notInRoom });
    return;
  }
  if (!boundPeer) {
    patch({ error: VOICE_TEXT.noPeer });
    return;
  }
  if (joined || joining) return;
  joining = true;
  patch({ joining: true, error: null });
  try {
    ensureCtx();
    const mic = opts.listenOnly ? null : await acquireMic();
    if (bound !== room) {
      // the room was left while the browser asked for the microphone
      mic?.stop();
      stopMicStream();
      joining = false;
      patch({ joining: false });
      return;
    }
    micTrack = mic;
    if (!mic) silentTrack = makeSilentTrack();
    joined = true;
    joining = false;
    rememberWant(useLobby.getState().roomCode);
    if (mic) setupMicMeter(mic);
    patch({ joined: true, joining: false, listenOnly: !mic, error: null, notice: null });
    setMicOn(!!mic);
    sendVoice(true);
    hostPublish();
    reconcile();
    publishPeers();
  } catch (e) {
    joining = false;
    stopMedia();
    patch({
      joining: false,
      joined: false,
      error: e instanceof VoiceError ? e.message : VOICE_TEXT.micOther((e as Error)?.message ?? ""),
    });
  }
}

/** Leaves voice: calls closed, tracks stopped, audio removed. `forget` also drops the wish to rejoin after a reload. */
export function leaveVoice(opts: { forget?: boolean } = {}): void {
  const wasIn = joined;
  joined = false;
  joining = false;
  closeAllCalls();
  stopMedia();
  if (opts.forget) rememberWant(null);
  if (wasIn) sendVoice(false);
  if (wasIn) hostPublish();
  patch({ joined: false, joining: false, listenOnly: true, micOn: false, micOpen: false, micSpeaking: false, pttHeld: false });
  publishPeers();
}

/** The mic switch. In listen-only mode the first press asks for the microphone (inside the click). */
export async function toggleMic(): Promise<void> {
  if (!joined || joining) return;
  if (micTrack) {
    setMicOn(!st().micOn);
    return;
  }
  try {
    const t = await acquireMic();
    if (!joined) {
      t.stop();
      stopMicStream();
      return;
    }
    micTrack = t;
    silentTrack?.stop();
    silentTrack = null;
    setupMicMeter(t);
    swapSenders();
    patch({ listenOnly: false, error: null });
    setMicOn(true);
  } catch (e) {
    patch({ error: e instanceof VoiceError ? e.message : VOICE_TEXT.micOther((e as Error)?.message ?? "") });
  }
}

export function setDeafened(on: boolean): void {
  patch({ deafened: on });
  applyOutput();
}

export function setPushToTalk(on: boolean): void {
  patch({ pushToTalk: on, pttHeld: false });
  savePref("ptt", on);
  applyMic();
}

export function setPeerVolume(seat: number, volume: number): void {
  prefFor(seat).volume = clamp01(volume);
  applyOutput();
  publishPeers();
}

export function setPeerMuted(seat: number, muted: boolean): void {
  prefFor(seat).muted = muted;
  applyOutput();
  publishPeers();
}

export function dismissVoiceNote(): void {
  patch({ noteSeen: true });
  try {
    globalThis.localStorage?.setItem(NOTE_KEY, "1");
  } catch {
    // blocked storage: the note comes back next time
  }
}

export function clearVoiceNotice(): void {
  patch({ notice: null, error: null });
}

// ------------------------------------------------------------------ binding to the room

function onKey(e: KeyboardEvent, down: boolean): void {
  if (e.key.toLowerCase() !== "v" || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!st().pushToTalk) return;
  if (down && (e.repeat || isTyping(e.target))) return;
  if (!down && !st().pttHeld) return;
  patch({ pttHeld: down });
  applyMic();
}

function unbind(): void {
  if (joined || joining) leaveVoice({ forget: false });
  closeAllCalls();
  for (const u of boundUnsubs) u();
  boundUnsubs = [];
  if (boundPeer && onCall) boundPeer.off("call", onCall);
  onCall = null;
  boundPeer = null;
  bound = null;
  roster = [];
  joinedPeers.clear();
  rosterKey = "";
  rosterSentAt = 0;
  publishPeers();
}

function rebind(room: TransportRoom | null): void {
  unbind();
  if (!room) {
    patch({ available: false, mySeat: null, inVoice: [], speakingSeats: [], perPeer: {} });
    return;
  }
  bound = room;
  boundPeer = room.peer ?? null;
  autoTriedFor = null;
  boundUnsubs.push(room.onMessage((from, raw) => onWire(from, raw)));
  boundUnsubs.push(room.onPeerLeave((peer) => onPeerLeave(peer)));
  if (boundPeer) {
    onCall = (c: MediaConnection) => onIncoming(c);
    boundPeer.on("call", onCall);
  }
  patch({ available: !!boundPeer });
}

/** Runs every second and after every lobby change: binds to the live room and keeps the roster and calls in step. */
function housekeeping(): void {
  const s = useLobby.getState();
  const live = activeRoom() ? currentTransportRoom() : null;
  // a rebuilt peer (app switching, DESIGN-MULTIPLAYER.md 10e) is a new Peer object on the same room: bind to it again
  if (live !== bound || (live !== null && (live.peer ?? null) !== boundPeer)) {
    if (joined || joining) leaveVoice({ forget: !live });
    if (!live && bound) rememberWant(null); // the room was left or closed: no rejoin for it
    rebind(live);
  }
  if (!bound || !activeRoom()) {
    if (joined) leaveVoice({ forget: true });
    if (s.status === "closed") rememberWant(null);
    return;
  }
  // after a reload the player wanted voice in this room: come back listen-only (no microphone without a click)
  if (!joined && !joining && s.roomCode && autoTriedFor !== s.roomCode && wantRoom() === s.roomCode) {
    autoTriedFor = s.roomCode;
    void joinVoice({ listenOnly: true });
  }
  hostPublish();
  const now = Date.now();
  for (const rec of [...calls.values()]) {
    if (!rec.live && !rec.incoming && now - rec.dialAt > DIAL_TIMEOUT_MS) {
      closeCall(rec.peer);
      backoff.set(rec.peer, now + RETRY_MS);
    }
  }
  reconcile();
  publishPeers();
}

/** The page is going away: stop the media now. The wish to rejoin stays, so a reloaded page comes back. */
function teardownForPageLeave(): void {
  joined = false;
  joining = false;
  closeAllCalls();
  stopMedia();
  // the wish to be in voice is kept: the next housekeeping tick joins again, listen-only (no microphone without a click)
  autoTriedFor = null;
}

// ------------------------------------------------------------------ start (module side effects, once per page)

if (typeof window !== "undefined") {
  loadPrefs();
  setInterval(housekeeping, HOUSEKEEP_MS);
  setInterval(meterTick, METER_MS);
  // lobby changes (seats, roles, status) are handled on the next tick, after the room has been stored
  useLobby.subscribe(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      housekeeping();
    }, 50);
  });
  window.addEventListener("keydown", (e) => onKey(e, true));
  window.addEventListener("keyup", (e) => onKey(e, false));
  window.addEventListener("blur", () => {
    patch({ pttHeld: false });
    applyMic();
  });
  window.addEventListener("pagehide", teardownForPageLeave);
}

// DEV only: lets the browser test (_tools/voice-e2e.mjs) read the calls, their RTCPeerConnections' stats and the tracks.
if (import.meta.env.DEV) {
  (globalThis as unknown as { __mmVoice: unknown }).__mmVoice = {
    store: useVoice,
    /** Per call: peer, seat, direction, live flag, and (from getStats) inbound audio packets/bytes/energy. */
    async calls() {
      const out: Record<string, unknown>[] = [];
      for (const rec of calls.values()) {
        const pc = rec.call.peerConnection;
        const row: Record<string, unknown> = {
          peer: rec.peer,
          seat: seatOf(rec.peer),
          incoming: rec.incoming,
          live: rec.live,
          audioMuted: rec.audio?.muted ?? null,
          pcState: pc?.connectionState ?? null,
          sendTrackEnabled: pc?.getSenders().find((s) => s.track?.kind === "audio")?.track?.enabled ?? null,
          sendTrackState: pc?.getSenders().find((s) => s.track?.kind === "audio")?.track?.readyState ?? null,
        };
        if (pc) {
          const rep = await pc.getStats();
          rep.forEach((r: Record<string, unknown>) => {
            if (r.type === "inbound-rtp" && r.kind === "audio") {
              row.packetsReceived = r.packetsReceived;
              row.bytesReceived = r.bytesReceived;
              row.totalAudioEnergy = r.totalAudioEnergy;
            }
            if (r.type === "outbound-rtp" && r.kind === "audio") {
              row.packetsSent = r.packetsSent;
              row.bytesSent = r.bytesSent;
            }
          });
        }
        out.push(row);
      }
      return out;
    },
    roster: () => roster.map((e) => ({ ...e })),
    joined: () => joined,
    micTrack: () => (micTrack ? { enabled: micTrack.enabled, readyState: micTrack.readyState } : null),
    audioElements: () => [...calls.values()].filter((r) => r.audio).length,
    callCount: () => calls.size,
    pendingCount: () => pendingIn.size,
    ctxState: () => ctx?.state ?? null,
  };
}
