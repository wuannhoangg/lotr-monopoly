# Task T1: Đồng hồ ván + hẹn giờ lượt + tự đi giúp (chạy SAU E1; phần nối host chạy SAU L1)

Bối cảnh: game cờ tỷ phú 3D chủ đề Trung Địa (React 19 + TS + zustand, P2P, host quyết định, AI đã có `src/game/ai.ts`). Đọc TRƯỚC `docs/superpowers/specs/2026-12-17-quick-mode-design.md`. Đã có từ E1: `GameRules.gameMinutes/turnSeconds`, action `timeUp`. Ảnh tham khảo bố cục đồng hồ (giữa bàn: "29:53 · VÒNG 1") và đếm ngược lượt: `../tycoontour-ref/04-board-bot-turn.png`, `06-my-turn.png`.

## Mục tiêu
- Đồng hồ ván đếm ngược; hết giờ → host gửi `timeUp` (người giàu nhất thắng).
- Mỗi lượt có đếm ngược; hết giờ thì máy tự đi giúp người đó (không bao giờ tự xâm lược/niệm phép).

## Yêu cầu
1. `src/game/autoAct.ts` (MỚI, thuần): `autoAct(s: GameState, rng: Rng): Action | null` chọn MỘT hành động an toàn cho người đang phải quyết (người `s.current`, hoặc người có lượt đấu giá/nợ trong `pending`): phase roll → `roll` (đang trong tù: `payJailFine` nếu đủ tiền dư, ngược lại `useJailCard` nếu có, ngược lại `roll`); pending `buy` → `buy` nếu tiền sau mua ≥ 300 (và `rules.buyWithHouses` thì `buy` không kèm nhà), ngược lại `declineBuy`; pending `auction` → `auctionPass`; pending `debt` → hành động bán/thế chấp hợp pháp rẻ nhất (dùng helper sẵn có trong engine nếu có, hoặc để engine tự `autoRaise`; nếu không hành động nào được thì trả `null`); pending `siege` → `payRent`; pending `ringDuel` → `declineRingDuel`; phase action không pending → `endTurn`. Luôn trả hành động mà `applyAction` chấp nhận (viết test kiểm bằng cách áp dụng).
2. `scripts/autoact-test.ts`: chạy 300 ván mô phỏng toàn bộ bằng `autoAct` cho cả 4 người, kiểm tra không kẹt (mỗi lần `applyAction` đổi state hoặc kết thúc ván), ván kết thúc trong giới hạn lượt, không ném lỗi.
3. `src/ui/GameClock.tsx` + `src/ui/gameclock.css` (MỚI): xuất `GameClockChip()` (đồng hồ ván `mm:ss` và nhãn "Vòng N", đổi màu khi còn dưới 60s và dưới 10s, ẩn khi `gameMinutes === null`) và `TurnTimerBar()` (thanh/vòng đếm ngược lượt kèm số giây, ẩn khi `turnSeconds === null` hoặc không đến lượt người nào đang quyết). Đọc luật từ `useStore().game.rules` (qua `rulesOf` từ `src/game/rules.ts`). Gọn trên điện thoại (xem `src/ui/phone-hud.css` và chế độ gọn `max-width: 720px and max-height: 400px`).
4. `src/ui/useGameClock.ts` (MỚI): hook chạy ở mọi máy để cập nhật giây còn lại (mốc giờ lấy từ lúc ván bắt đầu và lúc lượt đổi, theo đồng hồ máy cục bộ; khách chỉ hiển thị xấp xỉ), VÀ chỉ ở máy có quyền quyết (chơi một mình hoặc host online) thì khi hết giờ lượt gọi `autoAct` và áp dụng (với người chơi là host/solo qua đường action của store; với ghế khách online qua đường "host tự đi giúp": nếu `host.ts` chưa có hàm áp dụng action thay một ghế thì ĐỪNG sửa `host.ts`, ghi rõ trong báo cáo hàm cần thêm), và khi hết giờ ván gọi `timeUp`. Tạm dừng đồng hồ khi ván bị tạm dừng/đang chờ hiệu ứng nếu store có cờ tương ứng (`fxBusy`, modal quyết định) để người chơi không bị mất giờ vì hoạt hình: nếu không rõ, tạm dừng đếm lượt trong lúc `fxBusy` đang bật. Không bao giờ tự đi giúp khi lượt thuộc AI (AI đã tự chạy) hoặc khi ván đã kết thúc.

## Ràng buộc
- Bạn sở hữu: `src/game/autoAct.ts`, `src/ui/GameClock.tsx`, `gameclock.css`, `useGameClock.ts`, `scripts/autoact-test.ts`. KHÔNG sửa `engine.ts`, `ai.ts`, `types.ts`, `host.ts`, `store.ts`, `App.tsx`, `Hud.tsx`, `package.json`: Claude gắn. Nếu cần hàm mới ở file không thuộc bạn, ghi vào báo cáo.
- Mọi suite test cũ phải pass nguyên (`npm.cmd test`). Kiểm tra kiểu `npx.cmd tsc --noEmit -p tsconfig.app.json`. Không chạy `npm run build`.
- Trần: không thử lại cùng một lệnh lỗi quá 2 lần.

## Báo cáo (tối đa 30 dòng)
File đã tạo (file:dòng), chữ ký export để gắn (`GameClockChip`, `TurnTimerBar`, `useGameClock`), hàm cần thêm vào file người khác, kết quả tsc + test, điều chưa làm.
