# Thiết kế: Chế độ "Chơi nhanh" + Luật bàn + 2 đấu 2 + tiện ích xã hội

Ngày: 2026-12-17. Nguồn ý tưởng: tycoontour.xyz (chỉ lấy ý tưởng, KHÔNG chép code). Ảnh tham khảo: `../../../../tycoontour-ref/` (thư mục cha của repo).

## Mục tiêu
- Ván ngắn hơn, dễ vào hơn, mà không phá nét riêng của game (chiến tranh, phép, Nhẫn).
- Mọi luật mới nằm sau một đối tượng `GameRules`. Preset `standard` = hành vi HIỆN TẠI, y hệt từng chữ (không đổi test cũ). Preset `quick` là luật mới.
- Hướng A (nhịp độ + luật bàn), B (xã hội + chỉnh chu), và chế độ 2 đấu 2.

## Không làm (non-goals)
- Sự kiện mới kiểu Lễ hội/Khiên/Cúp điện/Bão/Động đất: để thiết kế riêng sau, cho khớp với sự kiện thế giới sẵn có (`worldEvents.ts`).
- Danh sách bàn công khai (cần máy chủ báo danh, PeerJS cloud không có), tủ đồ trả tiền, giải đấu, màn hình chung TV, nhạc YouTube.
- Không đụng cơ chế chiến tranh/phép/Nhẫn.

## Hợp đồng dữ liệu (mọi worker phải dùng đúng tên này)

`src/game/rules.ts` (file MỚI, thuần, không import react/three):

```ts
export type RulePresetId = "standard" | "quick" | "custom";
export interface WinRules { fullSide: boolean; threeGroups: boolean; fourStations: boolean }
export interface GameRules {
  preset: RulePresetId;
  gameMinutes: number | null;   // đồng hồ ván; null = không giới hạn. ENGINE không biết giờ: host gửi action {type:"timeUp"}
  turnSeconds: number | null;   // hẹn giờ mỗi lượt; null = không. Host tự đi giúp khi hết giờ (autoAct)
  startCash: number;            // standard = 1500
  passGoSalary: number;         // standard = 200
  win: WinRules;                // standard: cả ba false
  rentCap: number | null;       // trần tiền thuê mỗi lần thu; null = không
  buyWithHouses: boolean;       // standard false
  teams: boolean;               // 2 đấu 2 (cần đúng 4 người)
}
export const RULE_PRESETS: Record<"standard" | "quick", GameRules>;
export const DEFAULT_RULES: GameRules;               // = RULE_PRESETS.standard
export function normalizeRules(x: unknown): GameRules; // nhận dữ liệu bẩn (từ mạng/localStorage), trả luật hợp lệ, kẹp số vào khoảng an toàn
export function rulesOf(s: { rules?: GameRules }): GameRules; // s.rules ?? DEFAULT_RULES
```

`quick` (giá trị khởi đầu, cân bằng bằng mô phỏng): gameMinutes 30, turnSeconds 45, startCash 1500, passGoSalary 300, win {fullSide:true, threeGroups:true, fourStations:true}, rentCap null, buyWithHouses true, teams false.

`GameState` (types.ts) thêm các trường TUỲ CHỌN (save cũ vẫn tải được):
- `rules?: GameRules`
- `teams?: number[]` (id đội theo id người chơi; 2 đấu 2 = `[0,1,1,0]`, thứ tự lượt A B B A)
- `winReason?: "bankrupt" | "side" | "groups" | "stations" | "timeUp" | "ring" | "team"`

Action thêm: `{ type: "timeUp" }`; `{ type: "buy"; houses?: number }` (houses 0..4, chỉ khi `rules.buyWithHouses`).
Event `win` thêm `reason?` (cùng bộ giá trị với `winReason`).

`createGame(configs, rng, rules?: GameRules)`: tham số thứ 3 tuỳ chọn, mặc định `DEFAULT_RULES`.

## Quyết định luật (quick)
- Thắng tức thì: sở hữu (không thế chấp) mọi ô mua được trên MỘT cạnh (cạnh = 10 ô: 0-9, 10-19, 20-29, 30-39, ô góc không tính), hoặc đủ 3 nhóm màu, hoặc cả 4 bến (railroad). Kiểm tra sau mỗi buy/build/giao dịch/chiếm đất/đấu giá. Ở 2 đấu 2 tính trên đất của cả đội.
- Hết giờ ván (`timeUp`): người có `netWorth` cao nhất thắng (hoà: nhiều tiền mặt hơn, rồi id nhỏ hơn). 2 đấu 2: đội có tổng netWorth cao hơn.
- Mua kèm nhà (`buy` với `houses`): trả giá đất + houses × `houseCost`, bỏ qua yêu cầu "đủ nhóm màu" cho lần xây này; vòng đầu (turnNumber <= số người chơi còn sống) tối đa 2 nhà, sau đó tối đa 4. Nhà là cấp thành lũy (`TileState.houses`).
- Hẹn giờ lượt: host tự đi giúp bằng `autoAct` (tung xúc xắc / mua nếu đủ tiền dư / bỏ qua / kết thúc lượt). Không bao giờ tự xâm lược hay niệm phép.
- Trần thuê: kẹp tiền thuê thu mỗi lần (sau mọi hệ số) nếu `rentCap` khác null.

## 2 đấu 2 (teams)
- Đội 0 = người 0 và 3, đội 1 = người 1 và 2. Vẫn mỗi người một ví.
- Dừng ở đất đồng đội: không trả thuê, không bị xâm lược bởi đồng đội, được "Góp nhà" (trả tiền xây thêm, nhà thuộc đồng đội) — tuỳ chọn, làm sau cùng nếu còn sức.
- Thắng khi một thành viên hoàn thành điều kiện thắng tính trên đất cả đội, hoặc cả đội kia phá sản, hoặc hết giờ đội giàu hơn.
- Cứu đồng đội: ngoài phạm vi vòng này.

## Chia việc và chủ sở hữu file (không hai worker sửa cùng một file)

Vòng 1 (song song):
| Worker | Việc | File sở hữu |
|---|---|---|
| E1 (Codex) | rules.ts, win condition, timeUp, buyWithHouses, rentCap, salary/startCash, mô phỏng cân bằng, test | `src/game/rules.ts`, `winRules.ts`, `types.ts`, `engine.ts`, `scripts/rules-test.ts`, `scripts/simulate.ts`, `package.json` |
| N1 (Luna qua OmniRoute) | Biểu cảm (emote) qua mạng + UI | `src/net/protocol.ts`, `host.ts`, `client.ts`, `src/net/emotes.ts`, `src/ui/Emotes.tsx`, `emotes.css` |
| H1 (ao-coder) | Lịch sử ván (localStorage) + modal | `src/game/history.ts`, `src/ui/HistoryModal.tsx`, `history.css`, `scripts/history-test.ts` |
| Q1 (ao-coder) | Hướng dẫn "Chơi nhanh 30 giây" | `src/ui/QuickStart.tsx`, `quickstart.css` |

Vòng 2 (sau E1): E2 teams (engine, `teams.ts`), L1 UI Luật bàn trong tạo phòng + đồng bộ qua mạng, T1 đồng hồ ván + hẹn giờ lượt (HUD + host `autoAct`), U1 2 đấu 2 UI. Vòng 3: gắn vào App/Hud/MainMenu/GameOver (Claude tự làm các dòng gắn).

File dùng chung do Claude giữ để gắn: `App.tsx`, `Hud.tsx`, `menu/MainMenu.tsx`, `GameOver.tsx`, `ui/strings.ts`. Worker xuất component/hàm, Claude gắn.

## Kiểm chứng
`npx.cmd tsc --noEmit -p tsconfig.app.json`, `npm.cmd test` (11 suite cũ phải pass nguyên) cộng suite mới, `npm.cmd run build`, rồi chụp ảnh thật bằng Playwright.
