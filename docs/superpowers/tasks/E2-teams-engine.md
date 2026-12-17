# Task E2: 2 đấu 2 trong engine (Codex, việc khó; chạy SAU E1)

Bối cảnh: game cờ tỷ phú 3D chủ đề Trung Địa (TypeScript, engine thuần `src/game`). Đọc TRƯỚC `docs/superpowers/specs/2026-12-17-quick-mode-design.md` (mục "2 đấu 2" và "Hợp đồng dữ liệu"). Worker E1 đã thêm `GameRules` (`src/game/rules.ts`, có `teams: boolean`), `winRules.ts`, `timeUp`, `GameState.teams?`, `winReason?`. Đọc code hiện có của chúng trước khi sửa.

## Việc cần làm
1. `src/game/teams.ts` (MỚI, thuần): `teamOf(s, id): number | null`, `sameTeam(s, a, b): boolean` (false nếu không có đội hoặc a===b thì true), `teamMembers(s, team): number[]`, `aliveTeams(s): number[]`, `teamNetWorth(s, team)`.
2. `createGame`: khi `rules.teams` và đúng 4 người chơi thì `s.teams = [0,1,1,0]`; ngược lại để undefined (tính năng tắt êm, không lỗi). Thêm `winnerTeam?: number` vào `GameState` (types.ts).
3. Hành vi trong engine khi có `s.teams`:
   - Dừng ở đất của đồng đội: không trả thuê, không mua lại, không xâm lược (không sinh pending siege), không ra pending ringDuel với đồng đội cầm Nhẫn.
   - `invade`, `cast` (phép gây hại: lấy danh sách từ `src/game/spells.ts`/`SPELL_META`) nhắm đồng đội bị từ chối (không đổi state). Phép hỗ trợ lên đồng đội thì cho phép.
   - Giao dịch giữa đồng đội cho phép như thường.
   - Thắng tức thì (`winRules.checkInstantWin`) tính trên đất của CẢ ĐỘI: cạnh, bến, và nhóm màu (đội cần 4 nhóm màu thay vì 3). Người hoàn thành là `winner`; đặt `winnerTeam`.
   - `checkWinner` (phá sản): khi mọi người còn sống thuộc cùng một đội thì đội đó thắng (`winner` = người còn sống đầu tiên, `winnerTeam`, `winReason = "team"` hoặc "bankrupt" nếu E1 dùng khác thì theo E1; ghi rõ).
   - `timeUp`: đội có `teamNetWorth` cao hơn thắng (hoà: tổng tiền mặt, rồi đội 0).
   - Thứ tự lượt giữ nguyên 0,1,2,3 (đã là A B B A).
4. `src/game/ai.ts`: AI không nhắm đồng đội (xâm lược, phép gây hại, đề nghị giao dịch bất lợi); chạy `scripts/ai-legal-test.ts` để chắc chắn không phát sinh hành động bất hợp pháp trong ván có đội.
5. Test mới `scripts/teams-test.ts` phủ: tạo đội đúng, không thuê đồng đội, invade/cast hại đồng đội bị từ chối, thắng tức thì trên đất cả đội (4 nhóm), timeUp theo đội, phá sản cả đội. Thêm vào script `test` trong `package.json` (từ lúc này bạn là chủ `package.json` và `engine.ts`/`types.ts`/`ai.ts`). Cũng chạy mô phỏng 100 ván 2 đấu 2 (mở rộng `scripts/simulate.ts` với cờ `--teams`) để chắc không treo/ném lỗi; báo tỉ lệ thắng của hai đội (kỳ vọng gần 50%) và số lượt trung vị.

## Ràng buộc
- Chỉ sửa: `src/game/teams.ts`, `types.ts`, `engine.ts`, `ai.ts`, `winRules.ts` (nếu cần), `scripts/teams-test.ts`, `scripts/simulate.ts`, `package.json`. KHÔNG sửa UI/net/store.
- Khi `s.teams` undefined, mọi hành vi PHẢI y hệt cũ: 12+ suite test cũ phải pass nguyên (`npm.cmd test`). Kiểm tra kiểu: `npx.cmd tsc --noEmit -p tsconfig.app.json` (bỏ qua lỗi ở file không thuộc bạn). Không chạy `npm run build`.
- Trần: không thử lại cùng một lệnh lỗi quá 2 lần.

## Báo cáo (tối đa 30 dòng)
File đã sửa (file:dòng), kết quả tsc + test, số liệu mô phỏng, điều chưa làm.
