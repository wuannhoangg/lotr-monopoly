# G6: lõi game cho 6 người (đọc SIX-shared.md trước)

Phạm vi file được sửa: `src/game/**` (trừ `limits.ts`), `src/store.ts`, `scripts/simulate.ts`, `scripts/*test.ts` liên quan game, file mới `scripts/six-players-test.ts`.
KHÔNG sửa: `src/net/**`, `src/ui/**`, `src/components/**`.

## Việc cần làm
1. `src/game/teams.ts`: thêm `defaultTeams(n)`, `teamModeLabel(n)`, `teamModeSupported(n)` như SIX-shared.md. `createGame` dùng `defaultTeams(configs.length)` khi `rules.teams` (thay cho điều kiện `configs.length === 4` ở engine.ts khoảng dòng 143). Kiểm tra mọi chỗ trong `teams.ts`, `winRules.ts`, `engine.ts`, `ai.ts`, `autoAct.ts`, `history.ts` có giả định đúng 2 đội x 2 người hay "4 người" và sửa cho đúng 3 đấu 3 (đội thắng khi mọi đội còn lại phá sản, thắng ba nhóm màu theo đội, cờ nhẫn, `winnerTeam`).
2. `createGame` nhận 2 đến `MAX_PLAYERS` người, vị trí xuất phát và thứ tự lượt đúng; `PLAYER_COLORS[i % length]` đã ổn. Ném lỗi rõ nếu ngoài khoảng.
3. `src/store.ts` dòng ~196: `players.length > 4` đổi thành `MAX_PLAYERS` (xác thực save game). Kiểm tra các chỗ khác trong store có cứng 4 (đặt tên mặc định, chọn quân `pieces`, AI mặc định tính cách theo ghế round-robin).
4. Cân bằng/chạy thử: kiểm tra đấu giá, giao dịch, thế chấp, tù, thẻ, chiến tranh, Nazgul, nhẫn, sự kiện thế giới, thời gian lượt khi có 5 và 6 người; số kẻ thù trong `threateningRivals`, `ai.ts` không có mảng độ dài 4 cứng. Với 6 người, tổng 28 ô đất chia cho 6 nên vốn khởi đầu/lương giữ như cũ, nhưng nếu mô phỏng cho thấy ván kéo quá dài hoặc kẹt thì chỉnh trong `balance.ts` và ghi rõ trong báo cáo.
5. `scripts/simulate.ts`: cho phép chọn số người (đối số `--players=N`, mặc định như cũ). Chạy `npm.cmd run simulate -- 200 150 --rules=quick --players=6` (đối số thật xem trong file) và `--players=5`. Ghi vào báo cáo: số ván kẹt, số lượt trung vị, tỉ lệ từng loại thắng.
6. `scripts/six-players-test.ts` (mới, thêm vào `"test"`): tạo ván 5 và 6 người (không đội), 6 người có đội (3v3), 4 người có đội, 5 người bật đội bị tắt; chơi bằng AI tới khi kết thúc hoặc 2000 bước để chắc không kẹt; kiểm tra không có hai người cùng ô/cùng chủ ô sai, thứ tự lượt đi đủ 6 người, phá sản chuyển lượt đúng, `winnerTeam` đúng ở 3v3. Cập nhật `rules-test.ts`/`teams-test.ts` nếu chúng giả định cứng 4 người.
7. Chạy `npm.cmd test` toàn bộ cuối cùng (có thể mất 3-4 phút, chờ kết quả, đừng chạy hai lần song song) và báo exit code.
