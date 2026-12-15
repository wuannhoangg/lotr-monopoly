// WebAudio-synthesised sound effects and an optional soft ambient pad. No audio files.
// The AudioContext is created only after the first user gesture (browser autoplay policy).
import { useStore } from "../store";

type Ctx = AudioContext;

const MASTER_LEVEL = 0.7;
let ctx: Ctx | null = null;
let master: GainNode | null = null;
let sfxOut: GainNode | null = null;
let musicOut: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let unlocked = false;
let ambientStop: (() => void) | null = null;
let initialized = false;
const lastAt: Record<string, number> = {};

function ensureCtx(): Ctx | null {
  if (ctx) return ctx;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const AC = w.AudioContext ?? w.webkitAudioContext;
  if (!AC) return null;
  const c = new AC();
  ctx = c;
  master = c.createGain();
  master.gain.value = useStore.getState().muted ? 0 : MASTER_LEVEL * volume;
  master.connect(c.destination);
  sfxOut = c.createGain();
  sfxOut.gain.value = 0.9;
  sfxOut.connect(master);
  musicOut = c.createGain();
  musicOut.gain.value = 0.035;
  musicOut.connect(master);
  const len = c.sampleRate;
  noiseBuf = c.createBuffer(1, len, len);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return c;
}

/** Context if unlocked and usable, else null (sounds are silently skipped). */
function live(): Ctx | null {
  if (!unlocked) return null;
  const c = ensureCtx();
  if (c && c.state === "suspended") void c.resume();
  return c;
}

/** True if the same key fired less than `ms` ago (keeps dense events from machine-gunning). */
function throttled(key: string, ms: number): boolean {
  const now = performance.now();
  if (now - (lastAt[key] ?? -1e9) < ms) return true;
  lastAt[key] = now;
  return false;
}

function out(c: Ctx): AudioNode {
  return sfxOut ?? c.destination;
}

function env(g: GainNode, t: number, peak: number, attack: number, release: number): void {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);
}

function tone(
  c: Ctx,
  t0: number,
  freq: number,
  dur: number,
  type: OscillatorType,
  peak: number,
  freqEnd?: number,
): void {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
  const g = c.createGain();
  env(g, t0, peak, 0.005, dur);
  o.connect(g);
  g.connect(out(c));
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function noise(
  c: Ctx,
  t0: number,
  dur: number,
  peak: number,
  filter: BiquadFilterType,
  freq: number,
  q = 1,
  freqEnd?: number,
): void {
  if (!noiseBuf) return;
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(freq, t0);
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
  f.Q.value = q;
  const g = c.createGain();
  env(g, t0, peak, 0.003, dur);
  s.connect(f);
  f.connect(g);
  g.connect(out(c));
  s.start(t0, Math.random() * 0.8, dur + 0.05);
}

export const sfx = {
  /** Several granite clacks as the dice tumble. */
  dice(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    for (let i = 0; i < 7; i++) {
      noise(c, t + i * 0.045 + Math.random() * 0.02, 0.03, 0.35, "bandpass", 2400 + Math.random() * 2000, 3);
    }
    tone(c, t + 0.3, 1800, 0.08, "triangle", 0.06, 1200);
  },
  footstep(): void {
    const c = live();
    if (!c || throttled("step", 70)) return;
    const t = c.currentTime;
    noise(c, t, 0.09, 0.22, "lowpass", 500);
    tone(c, t, 110, 0.09, "sine", 0.2, 55);
  },
  coin(): void {
    const c = live();
    if (!c || throttled("coin", 45)) return;
    const t = c.currentTime;
    tone(c, t, 1760, 0.12, "sine", 0.16);
    tone(c, t + 0.06, 2637, 0.22, "sine", 0.12);
  },
  clash(): void {
    const c = live();
    if (!c || throttled("clash", 120)) return;
    const t = c.currentTime;
    noise(c, t, 0.14, 0.4, "highpass", 3000);
    tone(c, t, 1300, 0.3, "triangle", 0.1, 900);
    tone(c, t + 0.02, 1975, 0.22, "triangle", 0.07);
  },
  impact(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    tone(c, t, 90, 0.35, "sine", 0.45, 35);
    noise(c, t, 0.3, 0.28, "lowpass", 700);
  },
  knockdown(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    tone(c, t, 90, 0.35, "sine", 0.45, 35);
    noise(c, t, 0.3, 0.28, "lowpass", 700);
    noise(c, t + 0.25, 0.9, 0.18, "lowpass", 1200, 1, 150);
  },
  thud(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    tone(c, t, 70, 0.35, "sine", 0.4, 38);
    noise(c, t, 0.2, 0.14, "lowpass", 400);
  },
  /** Gondor-style horn: two rising fifths through a filtered saw. `short` for minor moments. */
  horn(short = false): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    const notes: Array<[number, number, number]> = short
      ? [[146.83, 0, 0.9]]
      : [
          [146.83, 0, 1.0],
          [220, 0.85, 1.8],
        ];
    for (const [f, start, dur] of notes) {
      for (const det of [-6, 6]) {
        const o = c.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = f;
        o.detune.value = det;
        const flt = c.createBiquadFilter();
        flt.type = "lowpass";
        flt.Q.value = 2;
        flt.frequency.setValueAtTime(500, t + start);
        flt.frequency.linearRampToValueAtTime(1100, t + start + 0.3);
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t + start);
        g.gain.exponentialRampToValueAtTime(0.08, t + start + 0.2);
        g.gain.setValueAtTime(0.08, t + start + dur - 0.3);
        g.gain.exponentialRampToValueAtTime(0.0001, t + start + dur);
        o.connect(flt);
        flt.connect(g);
        g.connect(out(c));
        o.start(t + start);
        o.stop(t + start + dur + 0.05);
      }
    }
  },
  /** Ominous low drone for ring events. */
  drone(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    tone(c, t, 55, 2.6, "sawtooth", 0.09, 48);
    tone(c, t, 82.4, 2.6, "triangle", 0.07, 80);
    noise(c, t, 2.6, 0.04, "bandpass", 300, 6);
  },
  chime(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    tone(c, t, 880, 0.6, "sine", 0.12);
    tone(c, t + 0.12, 1320, 0.6, "sine", 0.09);
    tone(c, t + 0.24, 1760, 0.8, "sine", 0.07);
  },
  clank(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    tone(c, t, 190, 0.5, "square", 0.07, 140);
    noise(c, t, 0.12, 0.2, "highpass", 2000);
  },
  whoosh(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    noise(c, t, 0.5, 0.2, "bandpass", 400, 1, 2500);
  },
  /** Long brass war horn: three rising notes with a slow swell and a held top note. */
  warHorn(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    const notes: Array<[number, number, number]> = [
      [146.83, 0, 0.8],
      [196, 0.7, 0.8],
      [293.66, 1.4, 1.8],
    ];
    for (const [f, s, d] of notes) {
      for (const det of [-7, 7]) {
        const o = c.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = f;
        o.detune.value = det;
        const flt = c.createBiquadFilter();
        flt.type = "lowpass";
        flt.Q.value = 3;
        flt.frequency.setValueAtTime(400, t + s);
        flt.frequency.linearRampToValueAtTime(1300, t + s + 0.35);
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t + s);
        g.gain.exponentialRampToValueAtTime(0.07, t + s + 0.18);
        g.gain.setValueAtTime(0.07, t + s + d - 0.25);
        g.gain.exponentialRampToValueAtTime(0.0001, t + s + d);
        o.connect(flt);
        flt.connect(g);
        g.connect(out(c));
        o.start(t + s);
        o.stop(t + s + d + 0.05);
      }
    }
  },
  /** A volley of sword clashes spread over a few tenths of a second. */
  clashVolley(n = 3): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    for (let i = 0; i < n; i++) {
      const k = t + i * 0.085 + Math.random() * 0.02;
      noise(c, k, 0.14, 0.32, "highpass", 2800);
      tone(c, k, 1300 - i * 60, 0.2, "triangle", 0.08, 900);
    }
  },
  /** Anvil strike: two metallic rings and a low thump. */
  anvil(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    for (const k of [0, 0.42]) {
      tone(c, t + k, 1400, 0.09, "triangle", 0.12, 900);
      noise(c, t + k, 0.08, 0.2, "bandpass", 2600, 4);
    }
    tone(c, t + 0.42, 70, 0.4, "sine", 0.35, 40);
  },
  /** Eagle screech: a sine sweep up and back with vibrato, plus a bright hiss. */
  eagleScreech(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(1500, t);
    o.frequency.exponentialRampToValueAtTime(2700, t + 0.35);
    o.frequency.exponentialRampToValueAtTime(2000, t + 0.75);
    vibrato(c, o, 30, 70, t, 0.8);
    const g = c.createGain();
    env(g, t, 0.16, 0.02, 0.75);
    o.connect(g);
    g.connect(out(c));
    o.start(t);
    o.stop(t + 0.85);
    noise(c, t, 0.7, 0.12, "bandpass", 3000, 5);
  },
  /** Dragon roar: a filtered noise sweep down over a low sawtooth with slow wobble. */
  dragonRoar(power = 1): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    const d = 2.3;
    noise(c, t, d, 0.5 * power, "lowpass", 260, 4, 90);
    noise(c, t + 0.1, d - 0.3, 0.2 * power, "bandpass", 700, 2, 300);
    const o = c.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(58, t);
    o.frequency.linearRampToValueAtTime(38, t + d);
    const flt = c.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.value = 260;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35 * power, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    vibrato(c, o, 6, 5, t, d);
    o.connect(flt);
    flt.connect(g);
    g.connect(out(c));
    o.start(t);
    o.stop(t + d + 0.05);
  },
  /** Demon roar for the Balrog: a deep dragon-like growl. */
  roar(): void {
    sfx.dragonRoar(0.6);
  },
  /** Nazgûl wail: a sine rising then falling with vibrato, under a thin hiss. */
  wail(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    const d = 2.4;
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(420, t);
    o.frequency.linearRampToValueAtTime(640, t + 0.9);
    o.frequency.linearRampToValueAtTime(360, t + d);
    vibrato(c, o, 5.5, 28, t, d);
    const g = c.createGain();
    env(g, t, 0.13, 0.25, d - 0.25);
    o.connect(g);
    g.connect(out(c));
    o.start(t);
    o.stop(t + d + 0.05);
    noise(c, t, d, 0.08, "bandpass", 900, 3, 1500);
  },
  /** Shield chime: three bell partials that ring out. */
  shieldChime(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    [1046.5, 1568, 2093].forEach((f, i) => tone(c, t + i * 0.04, f, 1.5, "sine", 0.1));
  },
  /** Level-up arpeggio (C major, rising) with a bright top note. */
  levelUp(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(c, t + i * 0.09, f, 0.6, "triangle", 0.14));
    tone(c, t + 0.5, 2093, 1.2, "sine", 0.08);
  },
  /** Earthquake rumble: low noise and a sub tone, swelling then fading. */
  quake(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    noise(c, t, 2.4, 0.55, "lowpass", 140, 1, 60);
    tone(c, t, 38, 2.4, "sine", 0.4, 28);
    noise(c, t + 0.2, 1.6, 0.25, "lowpass", 320);
  },
  /** Palantír / spell whoosh: a band-pass sweep up with a rising sine. */
  spellWhoosh(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    noise(c, t, 0.8, 0.26, "bandpass", 350, 1.2, 3000);
    tone(c, t, 220, 0.7, "sine", 0.08, 660);
  },
  /** A few hissing arrows whipping past. */
  arrowRain(): void {
    const c = live();
    if (!c) return;
    const t = c.currentTime;
    for (let i = 0; i < 6; i++) noise(c, t + i * 0.22, 0.12, 0.12, "highpass", 4000);
  },
};

/** Vibrato LFO on an oscillator's frequency (rate and depth in Hz). The caller starts and stops `osc`. */
function vibrato(c: Ctx, osc: OscillatorNode, rate: number, depth: number, t0: number, dur: number): void {
  const lfo = c.createOscillator();
  lfo.frequency.value = rate;
  const g = c.createGain();
  g.gain.value = depth;
  lfo.connect(g);
  g.connect(osc.frequency);
  lfo.start(t0);
  lfo.stop(t0 + dur + 0.05);
}

/** Soft procedural pad. Off until the first interaction; no-op while muted. */
export function setAmbient(on: boolean): void {
  if (!on) {
    ambientStop?.();
    ambientStop = null;
    return;
  }
  const c = live();
  if (!c || ambientStop || !musicOut) return;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 520;
  lp.connect(musicOut);
  const lfo = c.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = c.createGain();
  lfoGain.gain.value = 0.08;
  lfo.connect(lfoGain);
  const oscs: OscillatorNode[] = [];
  for (const f of [73.42, 110, 146.83, 220]) {
    const o = c.createOscillator();
    o.type = "triangle";
    o.frequency.value = f;
    o.detune.value = (Math.random() - 0.5) * 12;
    const g = c.createGain();
    g.gain.value = 0.25;
    lfoGain.connect(g.gain);
    o.connect(g);
    g.connect(lp);
    o.start();
    oscs.push(o);
  }
  lfo.start();
  ambientStop = () => {
    for (const o of oscs) o.stop();
    lfo.stop();
    lp.disconnect();
  };
}

let volume = 1;

function applyMute(muted: boolean): void {
  if (!ctx || !master) return;
  master.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL * volume, ctx.currentTime, 0.03);
}

/** Master volume from Settings (0..1), on top of the mute switch. Applies immediately if the bus exists. */
export function setMasterVolume(v: number): void {
  volume = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 1));
  applyMute(useStore.getState().muted);
}

/** Idempotent: wires the unlock gesture and mute sync. Called by FxDirector on mount. */
export function initSound(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  useStore.subscribe((s, prev) => {
    if (s.muted !== prev.muted) applyMute(s.muted);
  });
  const unlock = () => {
    if (unlocked) return;
    unlocked = true;
    const c = ensureCtx();
    if (!c) return;
    if (c.state === "suspended") void c.resume();
    applyMute(useStore.getState().muted);
    if (!useStore.getState().muted) setAmbient(true);
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock);
  window.addEventListener("touchend", unlock, { passive: true });
}
