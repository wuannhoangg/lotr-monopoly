# Task E1: Luật bàn trong engine (Codex, việc khó)

Bối cảnh: game cờ tỷ phú 3D chủ đề Trung Địa (TypeScript, engine thuần trong `src/game`). Đọc TRƯỚC `docs/superpowers/specs/2026-12-17-quick-mode-design.md`, mục "Hợp đồng dữ liệu" và "Quyết định luật". Làm đúng tên kiểu/trường trong đó.

## Việc cần làm
1. Tạo `src/game/rules.ts` đúng hợp đồng (GameRules, WinRules, RULE_PRESETS, DEFAULT_RULES, normalizeRules, rulesOf). `normalizeRules` nhận `unknown` (dữ liệu từ mạng): ép kiểu an toàn, kẹp `gameMinutes` vào 5..120 hoặc null, `turnSeconds` 15..120 hoặc null, `startCash` 500..10000, `passGoSalary` 0..1000, `rentCap` 50..5000 hoặc null; `preset` không hợp lệ thì "custom"; thiếu gì lấy từ `DEFAULT_RULES`.
2. Sửa `src/game/types.ts`: thêm `rules?`, `teams?`, `winReason?` vào `GameState`, action `timeUp`, `houses?` cho action `buy`, `reason?` cho event `win` (xem thiết kế). `teams` chỉ khai báo kiểu, KHÔNG cài logic đội (việc của vòng sau).
3. Tạo `src/game/winRules.ts` (thuần): `sideTiles(side: 0|1|2|3): number[]` (các ô mua được: kind street/railroad/utility trong khoảng của cạnh), `checkInstantWin(s: GameState): { player: number; reason: "side"|"groups"|"stations" } | null` theo `rulesOf(s).win`; chỉ tính ô có chủ là người chơi chưa phá sản và `mortgaged === false`; `richestWinner(s): number` (netWorth, hoà thì tiền mặt, rồi id nhỏ).
4. Sửa `src/game/engine.ts` (chỉ chỗ cần, giữ nguyên hành vi standard):
   - `createGame(configs, rng, rules = DEFAULT_RULES)`: lưu `s.rules`; tiền khởi điểm = `rules.startCash`.
   - Lương qua ô Khởi hành dùng `rules.passGoSalary` thay hằng số (tìm mọi chỗ dùng hằng lương; kể cả `passGo` ở moveTo của thẻ bài).
   - Thắng tức thì: gọi `checkInstantWin` sau mọi hành động làm đổi sở hữu hoặc cấp (buy, auction xong, build, accept trade, capture sau chiến trận, thẻ bài). Khi thắng: `s.winner`, `s.phase = "gameover"`, `s.winReason`, emit `win` kèm reason, log tiếng Việt. Thắng phá sản đặt `winReason = "bankrupt"`, thắng Nhẫn `"ring"`.
   - Action `timeUp`: hợp lệ ở mọi phase trừ setup/gameover và kể cả không phải lượt của ai; người thắng = `richestWinner`; `winReason = "timeUp"`. Phải qua `isWellFormed`/`actionGate`.
   - `buy` với `houses` (khi `rules.buyWithHouses`, đang ở pending buy): trả giá đất + houses × houseCost; bỏ qua yêu cầu đủ nhóm màu cho lần này; giới hạn theo thiết kế (vòng đầu ≤ 2 nhà, sau đó ≤ 4); không đủ tiền thì từ chối như `buy` thường (không đổi state). Chỉ áp cho street. Khi `rules.buyWithHouses` false thì `houses` bị bỏ qua như cũ.
   - `rentCap`: kẹp trong `rentOf`/nơi thu thuê, sau mọi hệ số, cả thuê trả cho chủ.
5. `src/game/ai.ts`: chỉ sửa nếu bắt buộc để AI không vi phạm hợp đồng mới. Không cần AI biết `houses`.
6. Test mới `scripts/rules-test.ts` (cùng phong cách các `scripts/*-test.ts` sẵn có), phủ: normalizeRules với dữ liệu bẩn; standard không đổi (cùng seed cùng kết quả với `createGame` không tham số); thắng cạnh/3 nhóm/4 bến (dựng trạng thái bằng cách gán `tiles[i].owner`); không tính ô thế chấp; timeUp chọn đúng người; buyWithHouses (đủ/thiếu tiền, trần vòng đầu, bỏ qua nhóm màu); rentCap; lương theo luật. Thêm vào script `test` trong `package.json` (bạn là chủ `package.json`).
7. Cân bằng: sửa `scripts/simulate.ts` cho nhận cờ chọn preset (vd `--rules quick`) và, với quick, tự gọi `timeUp` khi ván vượt N lượt (mặc định 160 lượt tổng ≈ 30 phút). Chạy 200 ván quick và 200 ván standard, so sánh. Mục tiêu quick: ≥ 70% ván kết thúc TRƯỚC khi phải `timeUp`, trung vị số lượt thấp hơn standard rõ rệt, không có người chơi nào thắng quá 60% (AI cùng độ khó). Nếu chưa đạt, chỉnh giá trị preset `quick` (passGoSalary, win...) rồi chạy lại, tối đa 4 vòng chỉnh. Báo bảng số liệu.

## Ràng buộc
- Chỉ sửa các file: `src/game/rules.ts`, `winRules.ts`, `types.ts`, `engine.ts`, `ai.ts` (nếu bắt buộc), `scripts/rules-test.ts`, `scripts/simulate.ts`, `package.json` (script test). KHÔNG sửa file khác (UI, net, store): worker khác đang sửa chúng.
- Không đụng chiến tranh/phép/Nhẫn ngoài việc gọi `checkInstantWin` sau capture.
- Không chạy `npm run build` (worker khác đang sửa). Kiểm tra bằng `npx.cmd tsc --noEmit -p tsconfig.app.json` (bỏ qua lỗi ở file không thuộc bạn) và `npm.cmd test`: 11 suite cũ phải pass nguyên.
- Trên Windows dùng `.cmd`; `npx tsx -e` hay treo, dùng file `.ts`.
- Trần: không thử lại cùng một lệnh lỗi quá 2 lần.

## Báo cáo (tối đa 40 dòng)
Liệt kê file đã sửa (file:dòng chính), kết quả `tsc` + `npm.cmd test`, bảng mô phỏng standard vs quick, các giá trị preset quick cuối cùng, điều chưa làm.
