// Game Master ("người dẫn chuyện"): deterministic director called at the start of every round (DESIGN-MECHANICS-2.md WP-A, section 5).
// No LLM. It looks at net worth and may: put the leader under the Eye of Sauron (shadow buff), give the poorest
// player gold + courage ("Gandalf viện trợ"), start a random world event after a quiet spell, and narrate.
// Pure TS, mutates the GameState in place, emits buff / aid / worldEvent / narrate events.
import {
  DIRECTOR_AID_COOLDOWN,
  DIRECTOR_AID_COURAGE_ROUNDS,
  DIRECTOR_AID_GOLD,
  DIRECTOR_LEADER_BUFF_ROUNDS,
  DIRECTOR_LEADER_COOLDOWN,
  DIRECTOR_LEADER_SHARE,
  DIRECTOR_NARRATE_CHANCE,
  DIRECTOR_POOR_SHARE,
  DIRECTOR_QUIET_ROUNDS,
  DIRECTOR_RING_HASTE_ROUNDS,
  DIRECTOR_TITHE_SHARE,
} from "./balance";
import { BOARD, mortgageValue } from "./board";
import { emit, log } from "./ctx";
import { addBuff, hasBuff } from "./buffs";
import { startWorldEvent, TIMED_WORLD_EVENT_IDS, WORLD_EVENT_IDS } from "./worldEvents";
import { rulesOf } from "./rules";
import type { GameState, Player, Rng } from "./types";

/** Narrator lines (Vietnamese, Tolkien-flavoured). Picked at random, at most one per round. */
export const NARRATOR_LINES: readonly string[] = [
  "Bóng tối đang lớn dần ở phương Đông, và không ai biết nó sẽ dừng lại ở đâu.",
  "Gió từ Rohan mang theo tiếng sừng vọng xa, báo hiệu những ngày khó khăn.",
  "Trong rừng Lothlórien, các cây mallorn vẫn vàng rực dưới ánh trăng.",
  "Gandalf nhìn vào lửa trại và khẽ lắc đầu: Chiếc Nhẫn vẫn chưa ngủ yên.",
  "Ở Erebor, búa của người Lùn vang lên đều đặn, như nhịp tim của núi.",
  "Một con quạ đưa thư bay qua Minas Tirith, mang theo tin buồn từ Osgiliath.",
  "Sương mù trên Đồi Hobbiton che khuất những con đường quen thuộc.",
  "Frodo vẫn nhớ lời Elrond: không phải kẻ mạnh nhất, mà là kẻ kiên định nhất sẽ thắng.",
  "Trên đỉnh Weathertop, lửa cháy suốt đêm, nhưng cái bóng vẫn còn đó.",
  "Thành Dol Guldur đen kịt, và tiếng cười lạnh lẽo vọng ra từ khe đá.",
  "Các Ent ở Fangorn đã lâu không lên tiếng, nhưng rừng đang lắng nghe.",
  "Aragorn dừng bước trước bình minh, tự hỏi liệu ngai vàng có bao giờ thuộc về mình.",
  "Trên biển xa, những con thuyền rời Grey Havens mang theo ánh sáng cuối cùng của Elves.",
  "Legolas bắn tên không cần nhìn, như thể mũi tên đã biết đường đi từ trước.",
  "Tiếng trống trận vang lên từ Helm's Deep, và cổng thành lại được khóa chặt.",
  "Gimli cãi nhau với Legolas về số lượng yêu tinh bị hạ, và cả hai đều đúng.",
  "Mùi khói từ Mordor lan đến tận Bree, khiến dân làng đóng chặt cửa.",
  "Samwise vẫn lẽo đẽo theo sau chủ, dù chẳng ai bảo anh phải đi.",
  "Trong bóng tối của Mordor, Sauron không ngủ. Hắn chỉ chờ.",
  "Những ngọn đèn lồng ở Hobbiton được thắp lên, như để xua đi nỗi sợ.",
  "Gollum thì thầm trong hang tối: “Nó là của ta… của ta!”",
  "Bilbo để lại chiếc nhẫn trên bàn, nhưng nó luôn tìm đường quay về.",
  "Thuyền trưởng Pelargir treo cờ bạc, báo hiệu một cuộc chiến mới.",
  "Dưới cầu Argonath, dòng sông Anduin cuốn trôi những chiếc lá vàng của Lothlórien.",
  "Người Dunland đứng lặng trên đồi, quan sát và chờ đợi thời cơ.",
  "Tháp Cirith Ungol im lìm, nhưng đường lên tháp vẫn còn nguy hiểm.",
  "Các chiến binh Gondor vẫn giữ vững tường thành, dù quân số đã mỏng dần.",
  "Đêm nay, sao trên trời sáng hơn thường lệ, như một lời hứa về ngày mai.",
  "Tiếng vó ngựa của Rohirrim vọng qua đồng cỏ, và đất rung lên dưới chân.",
  "Galadriel nhìn vào gương nước, thấy được cả quá khứ lẫn tương lai, nhưng không nói gì.",
];

/** Net worth used by the director: cash + mortgage value of properties + half-price buildings */
function wealthOf(s: GameState, p: Player): number {
  let v = p.cash;
  s.tiles.forEach((ts, i) => {
    if (ts.owner !== p.id) return;
    v += mortgageValue(i);
    const hc = BOARD[i].houseCost ?? 0;
    if (BOARD[i].kind === "street") v += (Math.min(ts.houses, 5) * hc) / 2;
  });
  return v;
}

function narrate(s: GameState, text: string): void {
  emit(s, { type: "narrate", text });
  log(s, `📜 ${text}`);
}

/**
 * Round-start director. Order: leader watch -> poorest aid -> quiet-period world event -> narrator line.
 * `rng` is only used for random choices (world event pick, narrator line).
 */
export function directorRoundStart(s: GameState, rng: Rng): void {
  const turn = s.turnNumber;
  const alive = s.players.filter((p) => !p.bankrupt);

  // "Chiếc Nhẫn thúc giục": the Ring bearer is hurried toward Orodruin while no destruction quest runs
  if (s.ringBearer !== null && !s.ringQuest) {
    const bearer = s.players[s.ringBearer];
    if (!bearer.bankrupt && !hasBuff(bearer, "haste")) {
      addBuff(s, bearer.id, "haste", DIRECTOR_RING_HASTE_ROUNDS, "Chiếc Nhẫn");
    }
  }

  if (alive.length >= 2) {
    const worth = alive.map((p) => ({ p, w: wealthOf(s, p) }));
    const total = worth.reduce((a, b) => a + b.w, 0);
    if (total > 0) {
      const avg = total / alive.length;
      const sorted = [...worth].sort((a, b) => b.w - a.w);
      const leader = sorted[0];
      const poorest = sorted[sorted.length - 1];
      let triggered = false;

      // "Con Mắt Sauron dõi theo": the leader is either marked with the shadow buff or pays a tithe.
      // The two alternate; a leader who already carries shadow is tithed instead.
      if (leader.w / total > DIRECTOR_LEADER_SHARE && turn - s.director.lastLeaderTurn >= DIRECTOR_LEADER_COOLDOWN) {
        s.director.lastLeaderTurn = turn;
        const wantTithe = s.director.nextTithe || hasBuff(leader.p, "shadow");
        s.director.nextTithe = !wantTithe;
        if (wantTithe) {
          const tithe = Math.floor(leader.p.cash * DIRECTOR_TITHE_SHARE);
          if (tithe > 0) {
            leader.p.cash -= tithe;
            emit(s, { type: "tax", player: leader.p.id, amount: tithe });
          }
          narrate(s, `👁️ Con Mắt Sauron đòi cống nạp ${tithe} vàng từ ${leader.p.name}, kẻ đang dẫn đầu.`);
        } else {
          addBuff(s, leader.p.id, "shadow", DIRECTOR_LEADER_BUFF_ROUNDS, "Con Mắt Sauron");
          narrate(s, `👁️ Con Mắt Sauron dõi theo ${leader.p.name}, kẻ đang dẫn đầu cuộc chơi.`);
        }
        triggered = true;
      }

      // "Gandalf viện trợ": the poorest player receives gold and courage
      if (
        poorest.p.id !== leader.p.id &&
        poorest.w < DIRECTOR_POOR_SHARE * avg &&
        turn - s.director.lastAidTurn >= DIRECTOR_AID_COOLDOWN
      ) {
        s.director.lastAidTurn = turn;
        poorest.p.cash += DIRECTOR_AID_GOLD;
        emit(s, { type: "aid", player: poorest.p.id, amount: DIRECTOR_AID_GOLD });
        log(s, `📖 Biên niên: ${poorest.p.name} nhận ${DIRECTOR_AID_GOLD} vàng viện trợ từ Gandalf.`);
        addBuff(s, poorest.p.id, "courage", DIRECTOR_AID_COURAGE_ROUNDS, "Gandalf");
        narrate(s, `🧙 Gandalf viện trợ ${poorest.p.name}: nhận ${DIRECTOR_AID_GOLD} vàng và lòng dũng cảm.`);
        triggered = true;
      }

      if (triggered) s.director.lastEventTurn = turn;
    }
  }

  // No director or card event for a while: a random world event
  if (!s.worldEvent && turn - s.director.lastEventTurn >= DIRECTOR_QUIET_ROUNDS) {
    const pool = rulesOf(s).gameMinutes !== null ? TIMED_WORLD_EVENT_IDS : WORLD_EVENT_IDS;
    const id = pool[Math.floor(rng() * pool.length)];
    startWorldEvent(s, id);
  }

  if (rng() < DIRECTOR_NARRATE_CHANCE) {
    narrate(s, NARRATOR_LINES[Math.floor(rng() * NARRATOR_LINES.length)]);
  }
}
