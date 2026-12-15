// Tiny zustand-free event emitter that lets the event director drive piece animations.
// Commands are plain data (no three.js objects); Piece.tsx subscribes and filters by player id.

/** Seconds per tile hop; shared by Piece.tsx (animation) and director.tsx (queue timing). */
export const HOP_SECONDS = 0.16;
/** Seconds from the start of an attack until the weapon connects; the director times the impact with it. */
export const ATTACK_IMPACT = 0.62;

export type PieceCmd =
  /** Run/leap to the target (x, z), wind up, strike at ATTACK_IMPACT, recover. */
  | { type: "attack"; player: number; x: number; z: number }
  /** Flinch / knockback away from the attacker's position, with a white flash. */
  | { type: "hit"; player: number; fromX: number; fromZ: number }
  /** Struck, flung back, tumble, shrink into ash; a tombstone marker rises where the piece fell. */
  | { type: "knockdown"; player: number; fromX: number; fromZ: number }
  /** Victory dance: jumps, spin, weapon raised. */
  | { type: "victory"; player: number }
  /** The hero is carried away by something else (eagles): the real piece hides for `seconds`. */
  | { type: "carry"; player: number; seconds: number };

type Listener = (cmd: PieceCmd) => void;
const listeners = new Set<Listener>();

export const fxBus = {
  emit(cmd: PieceCmd): void {
    for (const l of listeners) l(cmd);
  },
  /** Subscribe; returns an unsubscribe function. */
  on(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
