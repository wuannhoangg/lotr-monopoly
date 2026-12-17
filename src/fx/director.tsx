// FxDirector: watches store.game.eventSeq and plays each structured GameEvent as a cinematic.
// Events run through a FIFO queue; each one reports a duration and the next starts when it ends.
// A cinematic may also be skippable (battle): skipCinematic() jumps it to its final state and the queue moves on.
// While the queue is non-empty, store.fxBusy is true and the AI waits.
// Cinematics (rent, bankrupt, level-5 build, win, war) also dolly the camera in via cinematicFocus;
// that expires by itself, and the director releases it when it unmounts.
import { useEffect } from "react";
import { gsap } from "gsap";
import type { GameEvent, GameState, WorldEventId } from "../game/types";
import { useStore } from "../store";
import { tileAnchor, tileCenter } from "../components/positions";
import { fxBus, ATTACK_IMPACT } from "./bus";
import { fx, later, clearLater, coinsFly, coinsShower, type V3 } from "./particles";
import { glowAt, ringWave, beamColumn, floatText, clearGlow } from "./glow";
import { sfx, initSound } from "./sound";
import { shakeCamera, cinematicFocus, cinematicRelease } from "./camera";
import { wfClear } from "./wfStage";
import { setActiveSkip, setSkipVisible, showBanner, showToast, type Playing } from "./wfDom";
import { setCinematic } from "./cinematic";
import { setCameraAllowed } from "./camera";
import { speedFor, speedMultiplier, involvesHuman, hopSeconds, dicePreMoveDelay } from "./speed";
import { BUFF_META } from "../game/buffs";
import { WORLD_EVENT_META } from "../game/worldEvents";
import { playBattle } from "./wfWar";
import { playProtect, playRecruit, playGarrisonPuffs, playStance, playScout, playLevelUp, playCapture } from "./wfMagic";
import { playSpell, playUltimate } from "./wfSpell";
import { playTax } from "./wfArcane";
import { playNazgul, playRingQuest, playRingDuel, playRingDestroyed, ringDrop } from "./wfRing";
import { nazgulApi } from "../components/NazgulToken";

interface Queued {
  ev: GameEvent;
  /** Ring holder before this batch (for "stolen" streaks). */
  prevRing: number | null;
  /** Tiles owned by the bankrupt player before the batch (for burning banners). */
  prevOwned: number[];
  /** Free militia-levy recruits of one batch, drawn together as puffs (set when more than 3 arrive). */
  batch?: Extract<GameEvent, { type: "recruit" }>[];
  /** Board before the batch (a spell starts from where the hero stood). */
  prevG: GameState | null;
  /** The local human is named by this event: it plays at normal speed and is not charged to the AI budget. */
  human: boolean;
}

/** Non-battle FX time allowed per AI turn (seconds, after speed scaling). Moves and battles are not charged. */
const AI_TURN_BUDGET = 4;
/** Battle cinematic cap per speed level (seconds); the battle is cut to its final state at the cap. */
const BATTLE_CAP: Record<1 | 2 | 3, number> = { 1: 3.5, 2: 7, 3: 9 };
/** Minor events: a toast of at most 0.8 s, and they never move the camera. */
const MINOR = new Set(["recruit", "stance", "scout", "buff", "aid", "protect", "levelUp", "narrate"]);

/** Events that earn a camera move. Everything else plays its visuals with the camera left alone. */
function cameraWorthy(ev: GameEvent): boolean {
  switch (ev.type) {
    case "battle":
    case "capture":
    case "ultimate":
    case "ringQuest":
    case "ringDuel":
    case "ringDestroyed":
    case "ring":
    case "win":
      return true;
    case "spell":
      return ev.targetTile !== null || ev.targetPlayer !== null || ev.spell === "timeStop" || ev.spell === "invisible" || ev.spell === "fog";
    default:
      return false;
  }
}

/** Kept when the queue is collapsed: moves (they drive the hops), combat and the big economic moments. */
function highPriority(ev: GameEvent): boolean {
  return ev.type === "move" || cameraWorthy(ev) || ev.type === "rent" || ev.type === "bankrupt" || ev.type === "nazgul";
}

/** One-line description for toasts (minor events, and every event at speed "off"). */
function toastText(ev: GameEvent, g: GameState | null): { text: string; color: string } {
  const gold = "#f2d27a";
  switch (ev.type) {
    case "recruit": return { text: `Chiêu mộ +${ev.count} quân`, color: gold };
    case "stance": return { text: "Đổi thế trận", color: gold };
    case "scout": return { text: "Do thám thế trận", color: "#cfe3f5" };
    case "protect": return { text: "Bảo hộ ô trong vài vòng", color: "#cfe3f5" };
    case "levelUp": return { text: `Anh hùng lên cấp ${ev.level}`, color: gold };
    case "buff":
      return ev.added
        ? { text: BUFF_META[ev.kind].label, color: BUFF_META[ev.kind].tag === "curse" ? "#ff8aa0" : "#9dffae" }
        : { text: `Hết hiệu ứng: ${BUFF_META[ev.kind].label}`, color: "#cfc6b0" };
    case "aid": return { text: `+${ev.amount} ◈ viện trợ`, color: gold };
    case "narrate": return { text: ev.text.length > 90 ? ev.text.slice(0, 88) + "…" : ev.text, color: "#f4e3b5" };
    case "battle": return { text: `Trận đánh: ${ev.result.winner === "attacker" ? "quân công thắng" : "quân thủ thắng"}`, color: "#ff9a7a" };
    case "spell": return { text: `Phép thuật: ${ev.spell}`, color: "#d7c4ff" };
    case "ultimate": return { text: "Tuyệt kỹ anh hùng", color: gold };
    case "rent": return { text: `Tiền thuê +${ev.amount} ◈`, color: gold };
    case "bankrupt": return { text: "Phá sản", color: "#ff9a7a" };
    case "ring": case "ringQuest": case "ringDuel": case "ringDestroyed": return { text: "Nhẫn Quyền Năng", color: "#ffd54a" };
    case "capture": return { text: "Chiếm được ô", color: gold };
    case "win": return { text: `Chiến thắng: ${g?.players.find((p) => p.id === ev.player)?.name ?? ""}`, color: gold };
    default: return { text: ev.type, color: gold };
  }
}

/** Plays one event under the speed setting and the AI budget. Returns the wait, or a skippable battle (capped). */
type Run = number | (Playing & { forced?: boolean });
let aiBudget = AI_TURN_BUDGET;
let budgetKey = "";

function runEvent(q: Queued, play: (q: Queued) => number | Playing): Run {
  const r = runEventInner(q, play);
  if (import.meta.env.DEV) {
    // dev-only timing log (read by _tools/autoplay.mjs)
    const w = globalThis as unknown as { __fxlog?: unknown[] };
    w.__fxlog?.push({ type: q.ev.type, human: q.human, dur: typeof r === "number" ? r : r.dur, at: performance.now() });
  }
  return r;
}

function runEventInner(q: Queued, play: (q: Queued) => number | Playing): Run {
  const ev = q.ev;
  const g = useStore.getState().game;
  if (ev.type === "move") return play(q); // hop timing is fixed by Piece.tsx
  const level = speedFor(q.human);
  const t = toastText(ev, g);
  if (level === 0) {
    // speed "off": no cinematics, only the toast
    showToast(t.text, t.color, 500);
    return 0.35;
  }
  const f = speedMultiplier(); // duration divisor follows the Settings speed (0.4x-1.6x)
  const battle = ev.type === "battle";
  if (!battle && !q.human && aiBudget <= 0) {
    // the AI turn already spent its FX time: merge into a toast
    showToast(t.text, t.color, 500);
    return 0.15;
  }
  setCameraAllowed(cameraWorthy(ev));
  const r = play(q);
  if (typeof r !== "number") {
    const raw = r.dur / f;
    const cap = BATTLE_CAP[level as 1 | 2 | 3];
    return { ...r, dur: Math.min(raw, cap), forced: raw > cap };
  }
  // minor events: a toast of at most 0.8 s; everything else runs at its scaled length
  const dur = MINOR.has(ev.type)
    ? (showToast(t.text, t.color, 800), Math.max(0.3, Math.min(0.8, r / f)))
    : Math.max(0.2, r / f);
  if (!q.human && !battle) aiBudget -= dur;
  return dur;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Position above the piece of player `id` (null if the player is unknown). */
function piecePos(g: GameState | null, id: number | null): V3 | null {
  if (id === null) return null;
  const p = g?.players.find((q) => q.id === id);
  if (!p) return null;
  const a = tileAnchor(p.position, p.id);
  return { x: a.x, y: 0.6, z: a.z };
}

/** Centre of a board tile (ground level, no piece offset). */
function tilePos(index: number): V3 {
  const c = tileCenter(index);
  return { x: c.x, y: 0.4, z: c.z };
}

function ownedBy(g: GameState | null, id: number): number[] {
  if (!g) return [];
  const out: number[] = [];
  g.tiles.forEach((t, i) => {
    if (t.owner === id) out.push(i);
  });
  return out;
}

/** Brief time dilation on the piece animations (GSAP timelines); restored by a frame-driven timer. */
function slowMo(seconds: number, scale = 0.3): void {
  gsap.globalTimeline.timeScale(scale);
  later(seconds, () => gsap.globalTimeline.timeScale(1));
}

/**
 * Attack duel: the payer's piece runs up to the owner, strikes, the owner is hit (white flash, flinch),
 * a big impact flash and shockwave go off, sparks fly, coins stream from payer to owner, and the amount
 * floats above the owner. About 2.9 s, with the camera dollied in on the pair.
 */
function rentCinematic(ev: Extract<GameEvent, { type: "rent" }>, g: GameState | null): number {
  const from = piecePos(g, ev.from) ?? tilePos(ev.tile);
  const to = piecePos(g, ev.to) ?? tilePos(ev.tile);
  const strength = clamp(ev.amount / 250, 0.25, 1.2);
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz) || 1;
  const ux = dx / d;
  const uz = dz / d;
  // where the attacker stands (in front of the owner) and where the blade meets the owner
  const stand = { x: to.x - ux * 1.5, z: to.z - uz * 1.5 };
  const imp = { x: to.x - ux * 0.9, y: 1.3, z: to.z - uz * 0.9 };
  const amount = `+${ev.amount} ◈`;

  cinematicFocus((from.x + to.x) / 2, (from.z + to.z) / 2, 15, 2.9);
  fxBus.emit({ type: "attack", player: ev.from, x: to.x, z: to.z });
  later(0.4, () => sfx.whoosh());

  // weapon-swing arc just before the blade connects
  later(ATTACK_IMPACT - 0.1, () => fx.swingArc(stand.x, stand.z, ux, uz, 1.5, 1.2));

  later(ATTACK_IMPACT, () => {
    glowAt(imp.x, imp.y, imp.z, "#fff3c8", 3.6, 0.55, 3.0); // big impact flash (radius 3.6 world units)
    glowAt(imp.x, imp.y, imp.z, "#ffffff", 1.3, 0.22, 4.0); // hot core
    ringWave(to.x, to.z, "#ffe39a", 5.2, 0.85); // shockwave on the ground
    ringWave(to.x, to.z, "#fff6d0", 2.4, 0.45);
    fx.impactSparks(imp.x, imp.y, imp.z, 72, "#ffd27a");
    fx.dust(to.x, 0.4, to.z, 16, "#c9b48a");
    sfx.clash();
    sfx.impact();
    shakeCamera(0.12 + 0.45 * strength, 0.6);
    fxBus.emit({ type: "hit", player: ev.to, fromX: stand.x, fromZ: stand.z });
    slowMo(0.38);
  });

  // coins stream from the payer to the owner, several per tile of distance
  const n = clamp(Math.round(ev.amount / 12), 10, 20);
  later(ATTACK_IMPACT + 0.12, () => {
    coinsFly(
      { x: stand.x, y: 1.7, z: stand.z },
      { x: to.x, y: 1.7, z: to.z },
      n,
      { arc: 2.4, spread: 0.6, stagger: 0.03, dur: 0.8, onArrive: () => sfx.coin() },
    );
  });
  later(ATTACK_IMPACT + 0.95, () => {
    floatText(to.x, 4.2, to.z, amount, "#fff1b8", 2.2);
    fx.sparkles(to.x, 1.6, to.z, 20, "#ffd65a", 0.5);
  });
  return 2.9;
}

function ringCinematic(ev: Extract<GameEvent, { type: "ring" }>, prevRing: number | null, g: GameState | null): number {
  switch (ev.reason) {
    case "found": {
      // golden whirl of sparks around the bearer, and a shimmering shockwave
      const p = piecePos(g, ev.holder);
      if (p) {
        fx.whirl(p.x, p.y, p.z, "#ffd54a", 2.0);
        ringWave(p.x, p.z, "#fff0b0", 3.4, 1.0);
        later(0.35, () => ringWave(p.x, p.z, "#ffd54a", 2.4, 0.9));
        later(0.6, () => fx.magicBurst(p.x, p.y + 0.4, p.z, "#ffd54a"));
      }
      sfx.drone();
      return 2.0;
    }
    case "stolen": {
      // golden streak from the previous bearer to the new one, then the whirl on the new bearer
      const a = piecePos(g, prevRing);
      const b = piecePos(g, ev.holder);
      if (a && b) {
        for (let k = 0; k < 24; k++) {
          later(k * 0.05, () => {
            const u = k / 23;
            fx.sparkles(a.x + (b.x - a.x) * u, 1.2, a.z + (b.z - a.z) * u, 3, "#ffd54a", 0.15);
          });
        }
      }
      if (b) {
        later(1.0, () => {
          fx.whirl(b.x, b.y, b.z, "#ffd54a", 1.4);
          ringWave(b.x, b.z, "#fff0b0", 3.4, 0.9);
        });
      }
      sfx.drone();
      return 2.2;
    }
    case "corruption": {
      const p = piecePos(g, ev.holder);
      if (p) fx.smoke(p.x, p.y, p.z, 10, "#3b1a14");
      sfx.drone();
      return 1.0;
    }
    case "lost": {
      // the bearer loses it: sparks and smoke, and the Ring itself drops to the ground
      const p = piecePos(g, prevRing);
      if (p) {
        fx.smoke(p.x, p.y, p.z, 14, "#4a4540");
        fx.sparkles(p.x, p.y + 0.6, p.z, 40, "#ffd54a");
        fx.sparkles(p.x, p.y + 1.2, p.z, 24, "#fff3c0", 0.6);
        fx.magicBurst(p.x, p.y + 0.5, p.z, "#ffb040", 36);
        ringWave(p.x, p.z, "#ffd54a", 3.0, 0.8);
        ringDrop(p.x, p.z);
      }
      sfx.whoosh();
      return 1.2;
    }
  }
}

/** Accent colour of each world event (announcement and burst). */
const WORLD_COLOR: Record<WorldEventId, string> = {
  winter: "#bfe3ff",
  harvest: "#ffd54a",
  war: "#ff6a3a",
  darkness: "#c0283a",
  moonlight: "#c8dcff",
  festival: "#ffb347",
  shield: "#b9e5ff",
  eruption: "#e34b2f",
};

/** Plays one event; returns how long the queue should wait, or a skippable cinematic. */
function play(q: Queued): number | Playing {
  const ev = q.ev;
  const g = useStore.getState().game;
  switch (ev.type) {
    case "move":
      // the piece hop itself is animated by Piece.tsx; wait for it to land.
      // dice null = a spell lifted or pushed the hero (eagles, teleport): its own cinematic carries the visuals.
      if (ev.dice === null) return 0.2;
      return dicePreMoveDelay() + ((ev.to - ev.from + 40) % 40) * hopSeconds(q.human) + 0.2;

    case "passGo": {
      const p = piecePos(g, ev.player) ?? tilePos(0);
      coinsShower(p.x, p.z, clamp(Math.round(ev.amount / 20), 8, 24));
      fx.sparkles(p.x, 1.2, p.z, 24, "#ffe08a");
      for (let k = 0; k < 5; k++) later(0.3 + k * 0.12, () => sfx.coin());
      return 1.4;
    }

    case "buy": {
      const from = piecePos(g, ev.player) ?? tilePos(ev.tile);
      const to = tilePos(ev.tile);
      coinsFly(from, to, 6, { arc: 1.2, onArrive: () => sfx.coin() });
      later(0.6, () => {
        fx.sparkles(to.x, 1.2, to.z, 20, "#f2d27a");
        sfx.horn(true);
      });
      return 1.0;
    }

    case "build": {
      const p = tilePos(ev.tile);
      if (ev.level === 5) {
        // hotel / fortress: tall golden beam, expanding dust and shock rings, sparkle fountain
        cinematicFocus(p.x, p.z, 16, 2.8);
        beamColumn(p.x, p.z, 26, "#ffe08a", 2.6);
        ringWave(p.x, p.z, "#ffd54a", 4.8, 0.9);
        later(0.25, () => ringWave(p.x, p.z, "#fff3c0", 7.5, 1.2));
        fx.dustRing(p.x, p.z, 2.6, 26);
        fx.fountain(p.x, 0.6, p.z, 1.8, "#ffe08a");
        sfx.thud();
        later(0.3, () => sfx.chime());
        return 2.8;
      }
      fx.dustRing(p.x, p.z, 1.3, 18);
      fx.sparkles(p.x, 1.4, p.z, 22);
      ringWave(p.x, p.z, "#d8c9a0", 2.2, 0.6);
      sfx.thud();
      return 1.0;
    }

    case "sellBuilding": {
      const p = tilePos(ev.tile);
      fx.smoke(p.x, 0.6, p.z, 8, "#8a7f70");
      sfx.thud();
      return 0.6;
    }

    case "rent":
      return rentCinematic(ev, g);

    case "tax":
      return playTax(ev, g);

    case "card": {
      const p = piecePos(g, ev.player) ?? tilePos(0);
      fx.magicBurst(p.x, p.y + 0.8, p.z, ev.deck === "chance" ? "#8fd4ff" : "#f2d27a");
      sfx.chime();
      return 1.4;
    }

    case "jail": {
      const p = piecePos(g, ev.player) ?? tilePos(10);
      fx.smoke(p.x, 0.8, p.z, 18, "#2a2420");
      fx.embers(p.x, 0.5, p.z, 10);
      sfx.clank();
      return 1.0;
    }

    case "freed": {
      const p = piecePos(g, ev.player) ?? tilePos(10);
      fx.sparkles(p.x, 1.0, p.z, 18, "#cfe3f5");
      sfx.chime();
      return 0.8;
    }

    case "ring":
      return ringCinematic(ev, q.prevRing, g);

    case "bankrupt": {
      const p = piecePos(g, ev.player) ?? tilePos(0);
      const cr = piecePos(g, ev.creditor) ?? { x: p.x + 1, y: 0.6, z: p.z };
      const tint = g?.players.find((q2) => q2.id === ev.creditor)?.color ?? "#ff6a3a";
      cinematicFocus(p.x, p.z, 14, 3.0);
      // the strike: big flash, shock ring, sparks; the figure is flung back and tumbles (Piece.tsx)
      glowAt(p.x, 1.4, p.z, "#ffd9a0", 4.2, 0.6, 3.0);
      ringWave(p.x, p.z, "#ff7a3a", 5.0, 0.9);
      fx.impactSparks(p.x, 1.2, p.z, 64, "#ffb060");
      fxBus.emit({ type: "knockdown", player: ev.player, fromX: cr.x, fromZ: cr.z });
      sfx.knockdown();
      shakeCamera(0.5, 0.7);
      slowMo(0.35);
      // ash and smoke as the figure dissolves
      later(0.9, () => {
        fx.smoke(p.x, 1.0, p.z, 22, "#3a332d");
        fx.embers(p.x, 0.9, p.z, 30);
      });
      // banners of the ruined player's tiles burn, in the creditor's colour
      q.prevOwned.slice(0, 12).forEach((idx, k) => {
        const t = tilePos(idx);
        for (let r = 0; r < 4; r++) {
          later(1.1 + k * 0.1 + r * 0.25, () => {
            fx.fire(t.x, 1.0, t.z, 10, tint);
            if (r === 0) fx.smoke(t.x, 1.6, t.z, 6, "#1a1410");
          });
        }
      });
      return 3.0;
    }

    case "win": {
      // victory: the winner dances, the camera orbits them, multicolour fireworks over the board
      const wp = piecePos(g, ev.player) ?? tilePos(0);
      cinematicFocus(wp.x, wp.z, 18, 4.6, 0.5);
      fxBus.emit({ type: "victory", player: ev.player });
      sfx.horn();
      fx.fireworks(wp.x, wp.z, 16, 4.2, 6);
      fx.embers(0, 1, 0, 60);
      return 4.8;
    }

    // ---- war system (src/fx/wf*.tsx(ts))
    case "protect":
      return playProtect(ev);
    case "recruit":
      return q.batch ? playGarrisonPuffs(q.batch) : playRecruit(ev, g);
    case "stance":
      return playStance(ev);
    case "scout":
      return playScout(ev);
    case "battle":
      return playBattle(ev.result, g);
    case "capture":
      return playCapture(ev, g);
    case "levelUp":
      return playLevelUp(ev, g);
    case "spell":
      return playSpell(ev, g, q.prevG);
    case "ultimate":
      return playUltimate(ev, g);
    case "nazgul":
      // the token itself plays its spawn (smoke, screech, drop) and despawn (shrink into smoke)
      if (ev.spawn) return 1.2;
      if (ev.despawn) return 0.9;
      // a quiet move flies the token's own arc with the dice label; an attack keeps the raid cinematic
      if (ev.roll) nazgulApi.showRoll(ev.roll);
      if (ev.attacked === null) return 2.0;
      return playNazgul(ev, g);
    case "ringQuest":
      return playRingQuest(ev, g);
    case "ringDuel":
      return playRingDuel(ev, g);
    case "ringDestroyed":
      return playRingDestroyed(ev, g);

    // ---- buffs, world events, Gandalf's aid, narrator lines
    case "buff": {
      const p = piecePos(g, ev.player) ?? tilePos(0);
      const meta = BUFF_META[ev.kind];
      if (!ev.added) {
        // the effect ran out or was cancelled: a grey wisp above the piece
        fx.smoke(p.x, p.y + 1.8, p.z, 6, "#9a958c");
        floatText(p.x, p.y + 3.0, p.z, `hết: ${meta.label}`, "#cfc6b0", 1.6);
        return 0.6;
      }
      // blessing: green aura and sparks; curse: purple-red aura and smoke
      const good = meta.tag === "blessing";
      const col = good ? "#7dff8a" : "#a33bff";
      const hot = good ? "#d8ffd0" : "#ff3b5c";
      ringWave(p.x, p.z, col, 2.8, 1.0);
      later(0.25, () => ringWave(p.x, p.z, hot, 1.8, 0.7));
      glowAt(p.x, p.y + 1.2, p.z, col, 2.6, 0.7, 1.6);
      fx.magicBurst(p.x, p.y + 1.0, p.z, col, 30);
      if (good) fx.sparkles(p.x, p.y + 1.6, p.z, 14, hot, 0.4);
      else fx.smoke(p.x, p.y + 1.2, p.z, 8, "#3a0f2a");
      floatText(p.x, p.y + 3.0, p.z, `${good ? "✦" : "☠"} ${meta.label}`, hot, 2.0);
      if (good) sfx.chime();
      else sfx.drone();
      return 1.2;
    }

    case "worldEvent": {
      if (!ev.started) {
        showBanner("Sự kiện thế giới đã kết thúc", "#cfc6b0", 2200);
        return 0.8;
      }
      // the mood overlay and particles are persistent (ambient.tsx); this is the announcement
      const col = WORLD_COLOR[ev.id];
      showBanner(`${WORLD_EVENT_META[ev.id].label}`, col, 2600);
      fx.magicBurst(0, 2.5, 0, col, 50);
      ringWave(0, 0, col, 14, 1.2);
      if (ev.id === "war") sfx.warHorn();
      else sfx.chime();
      return 1.6;
    }

    case "aid": {
      // Gandalf's gift: golden light falls onto the poorest player's piece, coins shower down
      const p = piecePos(g, ev.player) ?? tilePos(0);
      glowAt(p.x, 4.5, p.z, "#fff0b0", 2.6, 0.7, 2.0);
      beamColumn(p.x, p.z, 12, "#fff0b0", 1.6);
      coinsShower(p.x, p.z, 12);
      fx.sparkles(p.x, 1.5, p.z, 22, "#ffe08a");
      floatText(p.x, p.y + 2.6, p.z, `+${ev.amount} ◈ viện trợ`, "#fff1b8", 2.0);
      sfx.chime();
      return 1.6;
    }

    case "narrate": {
      // Game Master line: the UI narrator panel shows the text; the queue just waits long enough to read it
      return Math.min(4.2, 2.0 + ev.text.length * 0.02);
    }

    default:
      return 0.2;
  }
}

/** Mounted once inside the Canvas (FxLayer includes it). Renders nothing itself. */
export function FxDirector() {
  useEffect(() => {
    initSound(); // ambient pad starts on the first user gesture
    let queue: Queued[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running = false;
    let lastSeq = useStore.getState().game?.eventSeq ?? -1;

    const setBusy = (busy: boolean) => {
      setCinematic(busy); // body.cinematic + cinematicLevel() for the scene's label fade
      useStore.getState().setFxBusy(busy);
    };

    const pump = () => {
      timer = null;
      setActiveSkip(null);
      setSkipVisible(false);
      const next = queue.shift();
      if (!next) {
        running = false;
        setCameraAllowed(true);
        setBusy(false);
        return;
      }
      let dur = 0.2;
      try {
        const r = runEvent(next, play);
        if (typeof r === "number") {
          dur = r;
        } else {
          dur = r.dur;
          setSkipVisible(true); // the skip button is always there during a battle
          setActiveSkip(() => {
            if (timer) clearTimeout(timer);
            timer = null;
            r.skip();
            pump();
          });
          timer = setTimeout(() => {
            // the cinematic ends by itself: cut it to its final state when it was capped
            if (r.forced) r.skip();
            pump();
          }, Math.max(0, dur) * 1000);
          return;
        }
      } catch (err) {
        // a broken effect must never stall the queue (the AI waits on fxBusy)
        console.warn("[fx] event failed", next.ev.type, err);
      }
      timer = setTimeout(pump, Math.max(0, dur) * 1000);
    };

    const unsub = useStore.subscribe((s, prev) => {
      const g = s.game;
      if (!g || g.eventSeq === lastSeq) return;
      lastSeq = g.eventSeq;
      if (g.events.length === 0) return;
      const prevG = prev.game;
      const prevRing = prevG?.ringBearer ?? null;
      // AI budget: a fresh allowance for each AI turn (keyed by round and seat)
      const key = `${g.turnNumber}:${g.current}`;
      if (key !== budgetKey) {
        budgetKey = key;
        aiBudget = AI_TURN_BUDGET;
      }
      // free militia levy: more than 3 garrison recruits in one batch are drawn as one light batch
      const garrison = g.events.filter(
        (e): e is Extract<GameEvent, { type: "recruit" }> => e.type === "recruit" && e.to === "garrison",
      );
      const batched = garrison.length > 3;
      let batchQueued = false;
      const human = (e: GameEvent) => involvesHuman(e, g);
      for (const ev of g.events) {
        if (batched && ev.type === "recruit" && ev.to === "garrison") {
          if (!batchQueued) {
            batchQueued = true;
            queue.push({ ev, prevRing, prevOwned: [], batch: garrison, prevG, human: false });
          }
          continue;
        }
        queue.push({
          ev,
          prevRing,
          prevOwned: ev.type === "bankrupt" ? ownedBy(prevG, ev.player) : [],
          prevG,
          human: human(ev),
        });
      }
      // queue longer than 3: collapse the low-priority items into one summary toast
      if (queue.length > 3) {
        const lows = queue.filter((q) => !highPriority(q.ev));
        if (lows.length > 1) {
          const out: Queued[] = [];
          let placed = false;
          for (const q of queue) {
            if (highPriority(q.ev)) out.push(q);
            else if (!placed) {
              placed = true;
              out.push({
                ev: { type: "narrate", text: `+${lows.length} hiệu ứng khác` },
                prevRing: null,
                prevOwned: [],
                prevG: null,
                human: false,
              });
            }
          }
          queue = out;
        }
      }
      if (!running) {
        running = true;
        setBusy(true);
        pump();
      }
    });

    return () => {
      unsub();
      if (timer) clearTimeout(timer);
      timer = null;
      queue = [];
      running = false;
      setActiveSkip(null);
      setSkipVisible(false);
      setCameraAllowed(true);
      clearLater();
      clearGlow();
      wfClear();
      cinematicRelease();
      gsap.globalTimeline.timeScale(1);
      setBusy(false);
    };
  }, []);

  return null;
}
