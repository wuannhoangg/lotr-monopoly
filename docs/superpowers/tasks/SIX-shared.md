# 6 người chơi: ngữ cảnh chung (đọc trước khi làm)

Dự án: Trung Địa Tỷ Phú (Vite + React 19 + TS + R3F + zustand; P2P PeerJS, host quyết định). UI viết bằng tiếng Việt, comment tiếng Việt hoặc Anh đều được. Thư mục dự án: `C:\Users\Quan.Nguyen4\Downloads\Monopoly\middle-earth-monopoly`. KHÔNG có git: đừng chạy lệnh git, đừng commit.

## Mục tiêu
Ván chơi hiện hỗ trợ 2 đến 4 người. Nâng lên **2 đến 6 người** (người thật + AI), mọi nơi đang cứng số 4 phải đổi theo.

## Đã làm sẵn (đừng làm lại)
- `src/game/limits.ts`: `MIN_PLAYERS = 2`, `MAX_PLAYERS = 6`. Mọi chỗ cần giới hạn phải import từ đây, không viết số 6 hay 4 cứng.
- `PLAYER_COLORS` trong `src/game/engine.ts` đã có 6 màu: đỏ, lam, vàng, tím, ngọc lam `#1abc9c`, hồng `#ff7eb6`.

## Quyết định thiết kế (đã chốt, không hỏi lại)
- Chủng tộc/quân cờ chỉ có 5 loại (Hobbit, Elf, Người Lùn, Phù thủy, Orc) nhưng người chơi tô quân bằng màu riêng (`player.color`), nên **trùng chủng tộc được phép** khi có từ 6 người. Khi còn ≤5 người, bộ chọn vẫn ưu tiên chủng tộc chưa ai lấy (giữ hành vi cũ); chỉ khi hết chủng tộc trống mới cho trùng.
- Chế độ đội: 4 người = **2 đấu 2** (`teams = [0,1,1,0]`, như cũ), 6 người = **3 đấu 3** (`teams = [0,1,1,0,0,1]`). Số người khác (2, 3, 5) thì tắt luật đội với thông báo. Hàm dùng chung trong `src/game/teams.ts` (worker G6 tạo): `defaultTeams(n): number[] | null`, `teamModeLabel(n): string | null` ("2 đấu 2", "3 đấu 3"), `teamModeSupported(n): boolean`. Worker khác chỉ import, không tự viết lại.
- Tên đội giữ nguyên: Đội Mithril (0), Đội Vàng Ròng (1).
- Nhãn gọi "2 đấu 2" trong UI phải đổi theo số người (dùng `teamModeLabel`).
- Thời lượng: luật `quick` giữ 30 phút, lượt 45 giây, vốn 1500 cho mọi số người.

## Quy tắc làm việc
- Mỗi worker chỉ sửa file thuộc danh sách của mình. Cần file ngoài danh sách thì ghi vào báo cáo, đừng sửa.
- Windows: dùng `npx.cmd`, `npm.cmd`. `npx tsx -e` bị treo: viết file `.ts` rồi chạy `npx.cmd tsx scripts/<file>.ts`.
- Kiểm tra bắt buộc trước khi báo xong: `npx.cmd tsc --noEmit -p tsconfig.app.json` sạch, và chạy test liên quan. KHÔNG chạy `npm run build` (có worker khác đang sửa file).
- Trần: không chạy lại cùng một lệnh lỗi quá 2 lần; không đọc lại file lớn nhiều lần; không sửa file ngoài phạm vi.
- Báo cáo cuối tối đa 25 dòng: file đã sửa (file:dòng chính), test đã chạy với kết quả thật, việc chưa làm. Không bịa kết quả test.
- Không đụng vào `package.json` ngoài việc thêm test của chính mình vào script `"test"` (nối cuối chuỗi `&& tsx scripts/<tên>.ts`), nếu worker khác cũng thêm thì cứ nối tiếp.
