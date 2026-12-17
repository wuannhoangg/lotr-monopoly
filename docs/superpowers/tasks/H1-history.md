# Task H1: Lịch sử ván (lưu trên máy này)

Bối cảnh: game cờ tỷ phú 3D chủ đề Trung Địa (React 19 + TS, zustand). UI tiếng Việt, phong cách giấy da/vàng đồng (xem `src/index.css`, `src/ui/GameOver.tsx`, `src/ui/RulesModal.tsx` để bắt chước kiểu modal). Engine ở `src/game` (xem `types.ts`: `GameState`, `Player`, `PlayerStats`).

## Mục tiêu
Sau mỗi ván xong, ghi kết quả vào localStorage; có modal "Lịch sử ván" xem lại các ván và vài thống kê tổng.

## Yêu cầu
1. `src/game/history.ts` (MỚI, thuần, không import react/three):
   - `interface GameRecord { id: string; endedAt: number; durationTurns: number; players: { name: string; race: number; isAI: boolean; netWorth: number; rank: number; bankrupt: boolean; isMe: boolean }[]; winnerName: string; winReason: string; iWon: boolean; mode: "solo" | "online"; rulesPreset: string }`
   - `loadHistory(): GameRecord[]` (mới nhất trước, tối đa 50, chịu được dữ liệu hỏng/không có localStorage/chế độ ẩn danh: trả `[]`, không throw), `addRecord(r)`, `clearHistory()`, khoá `tdtp.history.v1`, giữ tối đa 50 bản ghi.
   - `buildRecord(state: GameState, meta: { myPlayerId: number | null; mode: "solo"|"online" }): GameRecord`: hạng theo netWorth giảm dần, người thắng hạng 1; dùng `netWorth(state, player)` export từ `src/game/engine.ts`; `winReason` lấy `state.winReason ?? "bankrupt"` (trường tuỳ chọn mới do worker khác thêm vào kiểu; nếu `tsc` chưa có trường này, truy cập qua `(state as {winReason?: string}).winReason`); `rulesPreset` lấy `state.rules?.preset ?? "standard"` tương tự; id ổn định để tránh ghi trùng cùng một ván (ví dụ hash từ turnNumber + người thắng + tên + endedAt làm tròn phút, hoặc nhận `id` từ ngoài).
   - `summarize(list)`: tổng số ván, số thắng, tỉ lệ thắng, chuỗi thắng hiện tại, tiền cao nhất.
2. `src/ui/HistoryModal.tsx` + `src/ui/history.css`: xuất `HistoryModal({ open, onClose }: { open: boolean; onClose: () => void })`. Đóng bằng nút ✕, bấm nền, phím Esc. Hàng đầu: thống kê tổng (4 ô). Dưới là danh sách thẻ ván (ngày giờ định dạng `vi-VN`, người thắng, huy hiệu "Thắng"/"Thua", lý do thắng bằng tiếng Việt: bankrupt "Đối thủ phá sản", side "Trọn một cạnh", groups "Đủ 3 nhóm màu", stations "Đủ 4 bến", timeUp "Hết giờ: giàu nhất", ring "Huỷ Chiếc Nhẫn", team "Thắng đội"; bấm thẻ mở rộng bảng xếp hạng người chơi), nút "Xoá lịch sử" có bước xác nhận. Trạng thái trống có câu tiếng Việt thân thiện. Phải dùng được trên điện thoại: kiểm tra ở 568x320 ngang và 390x844 dọc (xem `src/ui/phone-modals.css` làm mẫu cho chế độ gọn `max-width: 720px and max-height: 400px`; nút chạm ≥ 32px).
3. Test `scripts/history-test.ts` (kiểu như `scripts/tax-test.ts`): giả localStorage trong bộ nhớ, kiểm tra giới hạn 50, dữ liệu hỏng, `buildRecord` bằng `createGame` + chỉnh `players[].cash`, `summarize`, chống trùng.

## Ràng buộc
- Chỉ tạo/sửa: `src/game/history.ts`, `src/ui/HistoryModal.tsx`, `src/ui/history.css`, `scripts/history-test.ts`. KHÔNG sửa `GameOver.tsx`, `MainMenu.tsx`, `App.tsx`, `strings.ts`, `package.json`, `engine.ts`, `types.ts` (worker khác sở hữu): Claude sẽ gắn nút và gọi `addRecord(buildRecord(...))`. Chuỗi tiếng Việt đặt trong các file của bạn.
- Chạy test bằng `npx.cmd tsx scripts/history-test.ts`; kiểm tra kiểu bằng `npx.cmd tsc --noEmit -p tsconfig.app.json` (bỏ qua lỗi ở file không thuộc bạn). Không chạy `npm run build`.
- Trần: không thử lại cùng một lệnh lỗi quá 2 lần.

## Báo cáo (tối đa 25 dòng)
File đã tạo (file:dòng), chữ ký export để gắn, kết quả test + tsc, điều chưa làm.
