// Chance (Palantír) and Community (Gandalf's scroll) card data.
// Pure data plus effect descriptions; the engine interprets them.
import { CARD_BUFF_ROUNDS } from "./balance";
import type { BuffKind, WorldEventId } from "./types";

export type CardEffect =
  | { kind: "money"; amount: number } // positive = receive, negative = pay (to the bank)
  | { kind: "moveTo"; tile: number } // advance to a tile; passing Start still pays 200
  | { kind: "moveBack"; steps: number }
  | { kind: "jail" }
  | { kind: "jailCard" }
  /** Tax scaled by buildings: base + perHouse x houses owned (a castle counts 5), see tax.ts */
  | { kind: "taxHouses"; base: number; perHouse: number }
  | { kind: "collectEach"; amount: number } // collect from every other player
  | { kind: "payEach"; amount: number } // pay every other player
  | { kind: "ring" } // The One Ring: found it, or steal it from its current bearer
  | { kind: "buff"; buff: BuffKind; rounds: number } // timed effect on the drawing player (buffs.ts)
  | { kind: "worldEvent"; id: WorldEventId }; // starts a global world event (worldEvents.ts)

export interface CardDef {
  text: string;
  effect: CardEffect;
}

export const CHANCE_CARDS: CardDef[] = [
  { text: "Palantír hiện cảnh Bag End: trở về Khởi hành và nhận 200 vàng.", effect: { kind: "moveTo", tile: 0 } },
  { text: "Palantír cuốn bạn đến Barad-dûr: tiến thẳng đến Barad-dûr.", effect: { kind: "moveTo", tile: 39 } },
  { text: "Được mời đến dự tiệc ở Cirith Ungol: tiến đến Cirith Ungol.", effect: { kind: "moveTo", tile: 32 } },
  { text: "Lên thuyền tại Grey Havens: tiến đến Grey Havens. Nếu chưa ai mua, bạn có thể mua.", effect: { kind: "moveTo", tile: 5 } },
  { text: "Nhớ quê hương: trở về Hobbiton.", effect: { kind: "moveTo", tile: 1 } },
  { text: "Lạc đường trong sương mù Eriador: lùi 3 ô.", effect: { kind: "moveBack", steps: 3 } },
  { text: "Bị Nazgûl truy đuổi! Bị đưa thẳng vào Hầm ngục Dol Guldur, không qua Khởi hành.", effect: { kind: "jail" } },
  { text: "Galadriel ban ơn: nhận một thẻ thoát ngục, giữ lại để dùng sau.", effect: { kind: "jailCard" } },
  { text: "Chiến tranh tàn phá vùng đất: nộp 20 vàng cộng 20 vàng cho mỗi cấp công trình bạn sở hữu (thành lũy tính 5 cấp).", effect: { kind: "taxHouses", base: 20, perHouse: 20 } },
  { text: "Kho báu của Erebor chia lợi: nhận 50 vàng.", effect: { kind: "money", amount: 50 } },
  { text: "Bị thu phí qua cầu Brandywine: nộp 15 vàng.", effect: { kind: "money", amount: -15 } },
  { text: "Tiệc mừng sinh nhật Bilbo: tặng mỗi người chơi 50 vàng.", effect: { kind: "payEach", amount: 50 } },
  {
    text: "Chiếc Nhẫn Duy Nhất lộ diện! Nếu chưa ai giữ, bạn nhặt được nó. Nếu đang ở trong tay người khác, bạn cướp lấy.",
    effect: { kind: "ring" },
  },
  { text: "Galadriel ban ánh sáng Lothlórien: nhận Dũng khí (đội quân mạnh hơn 25%) trong 3 lượt.", effect: { kind: "buff", buff: "courage", rounds: CARD_BUFF_ROUNDS } },
  { text: "Bóng tối từ Mordor phủ xuống: đội quân của bạn yếu đi 25% và không thể niệm phép trong 3 lượt.", effect: { kind: "buff", buff: "shadow", rounds: CARD_BUFF_ROUNDS } },
  { text: "Sương mù Lối Mòn bao phủ lãnh địa: thế trận các ô của bạn không ai do thám được trong 3 lượt.", effect: { kind: "buff", buff: "fog", rounds: CARD_BUFF_ROUNDS } },
  { text: "Bệnh dịch từ Mordor lan đến: trong 3 lượt, mỗi lượt bạn phải nộp 20 vàng cho Ngân hàng.", effect: { kind: "buff", buff: "plague", rounds: CARD_BUFF_ROUNDS } },
  { text: "Tin chiến tranh từ Minas Tirith lan khắp Trung Địa: Chiến tranh bùng nổ trong 3 vòng.", effect: { kind: "worldEvent", id: "war" } },
];

export const COMMUNITY_CARDS: CardDef[] = [
  { text: "Ngân hàng Erebor chuyển nhầm: nhận 200 vàng.", effect: { kind: "money", amount: 200 } },
  { text: "Hoàn thuế từ Quận Shire: nhận 20 vàng.", effect: { kind: "money", amount: 20 } },
  { text: "Chi phí chữa thương sau trận Helm's Deep: trả 100 vàng.", effect: { kind: "money", amount: -100 } },
  { text: "Học phí tại Học viện Rivendell: trả 50 vàng.", effect: { kind: "money", amount: -50 } },
  { text: "Di sản của Thorin được trao lại: nhận 100 vàng.", effect: { kind: "money", amount: 100 } },
  { text: "Ngày sinh nhật Bilbo: mỗi người chơi tặng bạn 10 vàng.", effect: { kind: "collectEach", amount: 10 } },
  { text: "Thẩm định thành lũy cuối năm: nộp 30 vàng cho mỗi cấp công trình bạn sở hữu (thành lũy tính 5 cấp).", effect: { kind: "taxHouses", base: 0, perHouse: 30 } },
  { text: "Aragorn ân xá: nhận một thẻ thoát ngục, giữ lại để dùng sau.", effect: { kind: "jailCard" } },
  { text: "Bị lính Uruk-hai bắt giữ! Đưa thẳng vào Hầm ngục Dol Guldur, không qua Khởi hành.", effect: { kind: "jail" } },
  { text: "Nhận lương hưu của Gondor: trở về Khởi hành và nhận 200 vàng.", effect: { kind: "moveTo", tile: 0 } },
  { text: "Thắng cuộc thi hát tại Quán Ngựa Tung Vó: nhận 10 vàng.", effect: { kind: "money", amount: 10 } },
  { text: "Hội Ngự Nhẫn bồi thường: nhận 100 vàng.", effect: { kind: "money", amount: 100 } },
  { text: "Lễ hội tại Hobbiton: thu nhập khi qua Bag End tăng 50% trong 3 lượt.", effect: { kind: "buff", buff: "feast", rounds: CARD_BUFF_ROUNDS } },
  { text: "Elrond che chở tại Rivendell: miễn tiền thuê và các ô của bạn không bị vây hãm trong 3 lượt.", effect: { kind: "buff", buff: "sanctuary", rounds: CARD_BUFF_ROUNDS } },
  { text: "Chiến mã Rohan phi nước đại: mỗi lần tung xúc xắc đi thêm 1 ô trong 3 lượt.", effect: { kind: "buff", buff: "haste", rounds: CARD_BUFF_ROUNDS } },
  { text: "Vàng bị nguyền rủa: tiền thuê bạn nhận được giảm một nửa trong 3 lượt.", effect: { kind: "buff", buff: "cursedGold", rounds: CARD_BUFF_ROUNDS } },
  { text: "Mùa màng bội thu khắp Trung Địa: Mùa gặt, tiền thuê tăng 25% trong 3 vòng.", effect: { kind: "worldEvent", id: "harvest" } },
];
