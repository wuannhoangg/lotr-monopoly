// Voice chat state for the UI (zustand). Written only by src/net/voice.ts, which owns the media and the calls.
// Per-player values are keyed by SEAT (0..3), not by PeerJS id: a reloaded player gets a new id but keeps the seat.
import { create } from "zustand";

export interface VoicePeerView {
  /** This seat is talking right now (analyser level, throttled) */
  speaking: boolean;
  /** This seat's media is connected to me (remote stream live). The host's own seat is always "connected" when I joined. */
  connected: boolean;
  /** My playback volume for this seat, 0..1 (my choice, kept while the seat stays in the room) */
  volume: number;
  /** My playback mute for this seat (my choice) */
  muted: boolean;
}

export interface VoiceState {
  /** The room runs on PeerJS (voice calls need its Peer). False on the Trystero fallback or outside a room. */
  available: boolean;
  /** I am in voice (listen-only or with a microphone) */
  joined: boolean;
  /** A join is in progress (waiting for the microphone prompt, or the room) */
  joining: boolean;
  /** Joined without a microphone: I hear the others, I send silence until I switch the microphone on */
  listenOnly: boolean;
  /** My microphone switch (mute toggle). Off = nothing I say is sent. */
  micOn: boolean;
  /** The microphone is sending right now (switch on and, with push-to-talk, V held) */
  micOpen: boolean;
  /** My own level is above the speaking threshold */
  micSpeaking: boolean;
  /** Deafen: every incoming voice is muted on this device */
  deafened: boolean;
  /** Push-to-talk: the microphone opens only while V is held */
  pushToTalk: boolean;
  /** V is held right now */
  pttHeld: boolean;
  /** Fatal message for the controls (Vietnamese), e.g. the microphone was refused */
  error: string | null;
  /** Transient message (Vietnamese), e.g. autoplay was blocked */
  notice: string | null;
  /** The one-time note about direct connections was acknowledged */
  noteSeen: boolean;
  /** My seat in the room, or null */
  mySeat: number | null;
  /** Seats that have joined voice (from the roster), including mine when joined */
  inVoice: number[];
  /** Seats speaking right now (for the rings on the player panel and the lobby seats) */
  speakingSeats: number[];
  perPeer: Record<number, VoicePeerView>;
}

export const useVoice = create<VoiceState>(() => ({
  available: false,
  joined: false,
  joining: false,
  listenOnly: true,
  micOn: false,
  micOpen: false,
  micSpeaking: false,
  deafened: false,
  pushToTalk: false,
  pttHeld: false,
  error: null,
  notice: null,
  noteSeen: false,
  mySeat: null,
  inVoice: [],
  speakingSeats: [],
  perPeer: {},
}));
