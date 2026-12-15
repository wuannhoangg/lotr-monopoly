// Hidden-information filter. The host keeps the full state; every peer gets redactState(state, its player id).
// Rules: DESIGN-MULTIPLAYER.md section 9, plus the log lines found in src/game/war.ts (stance changes and scouting).
import type { GameEvent, GameState, Stance } from "../game/types";

const HIDDEN_STANCE: Stance = "shieldwall";

/**
 * Returns a copy of `s` that is safe to send to `viewer` (a player id, or null for a spectator).
 * Never mutates `s`. Owners see their own stances; a scouting attacker sees the scouted tile.
 */
export function redactState(s: GameState, viewer: number | null): GameState {
  const isOwner = (owner: number | null) => viewer !== null && owner === viewer;
  // The current player is the only one who can learn a stance by scouting, and only for the siege they are in.
  const scoutTile =
    s.pending?.type === "siege" && s.pending.scouted !== null && viewer !== null && viewer === s.current
      ? s.pending.tile
      : -1;

  const tiles = s.tiles.map((t, i) => {
    if (isOwner(t.owner) || i === scoutTile) return t;
    return t.stance === HIDDEN_STANCE ? t : { ...t, stance: HIDDEN_STANCE };
  });

  const pending =
    s.pending?.type === "siege" && viewer !== s.current && s.pending.scouted !== null
      ? { ...s.pending, scouted: null }
      : s.pending;

  const events = s.events.map((e) => redactEvent(e, viewer));

  return {
    ...s,
    tiles,
    pending,
    chanceDeck: s.chanceDeck.map(() => 0),
    communityDeck: s.communityDeck.map(() => 0),
    log: s.log.map(redactLogLine),
    events,
  };
}

/**
 * Stance changes and scouting results are private. Other viewers get a neutral narrate line in the same
 * slot, so the event count and eventSeq stay identical on every screen (the FX sync depends on that).
 */
function redactEvent(e: GameEvent, viewer: number | null): GameEvent {
  switch (e.type) {
    case "stance":
    case "scout":
      if (viewer !== null && e.player === viewer) return e;
      return { type: "narrate", text: "Một thế trận đang được giữ kín." };
    default:
      return e;
  }
}

const STANCE_RE = /thế trận là [^.]*\./;
const STANCE_CHANGE_RE = /(đổi thế trận .*? thành )[^.]*\./;

/** Masks log lines that disclose a stance. Other lines pass through unchanged. */
export function redactLogLine(line: string): string {
  if (STANCE_RE.test(line)) return line.replace(STANCE_RE, "thế trận đã được do thám.");
  if (STANCE_CHANGE_RE.test(line)) return line.replace(STANCE_CHANGE_RE, "$1thế trận mới.");
  return line;
}
