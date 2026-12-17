# Task Q1: Hướng dẫn "Chơi nhanh · 30 giây"

Bối cảnh: game cờ tỷ phú 3D chủ đề Trung Địa (React 19 + TS). UI tiếng Việt, phong cách giấy da/vàng đồng. Đã có `src/ui/Tutorial.tsx` (chỉ dẫn từng bước trong ván), `src/ui/RulesModal.tsx` (luật đầy đủ). Luật thật của game: đọc `LUAT-CHOI-NHANH.md` ở gốc repo và chỉ viết điều ĐÚNG theo file đó (đừng bịa luật). Tham khảo ý tưởng: thẻ "5 điều để vào ván ngay" của một game khác (ảnh `../tycoontour-ref/05-howto.png` cạnh thư mục repo).

## Mục tiêu
Người mới đọc ~30 giây là chơi được: một modal gồm 5 thẻ ngắn, tối đa 2 câu mỗi thẻ, có số thứ tự và biểu tượng, cộng một ô "Mẹo".

## Nội dung 5 thẻ (bạn viết lại cho gọn, giữ đúng ý)
1. Gieo 2 xúc xắc, đi theo tổng. Ra đôi được gieo tiếp, 3 lần đôi liền bị vào ngục. Qua Khởi hành nhận vàng.
2. Dừng ở đất trống: mua, hoặc để đấu giá. Có cả nhóm màu thì tiền thuê gấp đôi và xây được thành lũy.
3. Dừng ở đất người khác: trả thuê, hoặc xâm lược nếu có quân (do thám trước 30 vàng).
4. Anh hùng của bạn là quân cờ: chiêu mộ quân trên đất của mình, niệm phép bằng vàng (1 lần/lượt).
5. Thắng: đối thủ phá sản, hoặc mang Nhẫn tới Gorgoroth và giữ 3 vòng. Cẩn thận Nazgûl khi cầm Nhẫn.
Mẹo: cần tiền gấp thì thế chấp hoặc bán thành lũy; giao dịch đất với người chơi khác.
(Nếu `LUAT-CHOI-NHANH.md` khác chi tiết nào ở trên, theo file.)

## Yêu cầu
1. `src/ui/QuickStart.tsx` + `src/ui/quickstart.css`: xuất
   - `QuickStartModal({ open, onClose, onOpenFullRules }: { open: boolean; onClose: () => void; onOpenFullRules?: () => void })`: hiện 5 thẻ dạng lưới (desktop: 5 thẻ dọc/lưới 2-3 cột; điện thoại: cuộn dọc hoặc vuốt ngang từng thẻ), nút "Đã hiểu" đóng, liên kết "Xem luật đầy đủ ›" gọi `onOpenFullRules`. Đóng bằng ✕, nền, phím Esc. `role="dialog"`, `aria-modal`, focus vào nút chính khi mở.
   - `shouldAutoShowQuickStart(): boolean` và `markQuickStartSeen(): void` dùng localStorage khoá `tdtp.quickstart.seen.v1` (an toàn khi không có localStorage: trả false/không throw).
2. Hoạt hình vào nhẹ (CSS), tôn trọng `prefers-reduced-motion`.
3. Chạy tốt trên điện thoại: kiểm tra ở 568x320 ngang (chế độ gọn `max-width: 720px and max-height: 400px`; xem `src/ui/phone-modals.css` làm mẫu), 390x844 dọc, và 1440x900. Nút chạm ≥ 32px (36 cho nút chính).
4. Test thuần `scripts/quickstart-test.ts`: `shouldAutoShowQuickStart`/`markQuickStartSeen` với localStorage giả (lần đầu true, sau mark false, localStorage ném lỗi thì không throw).

## Ràng buộc
- Chỉ tạo: `src/ui/QuickStart.tsx`, `src/ui/quickstart.css`, `scripts/quickstart-test.ts`. KHÔNG sửa `App.tsx`, `Hud.tsx`, `MainMenu.tsx`, `RulesModal.tsx`, `strings.ts`, `package.json`: Claude sẽ gắn. Chuỗi tiếng Việt đặt trong file của bạn.
- Chạy test `npx.cmd tsx scripts/quickstart-test.ts`; kiểm tra kiểu `npx.cmd tsc --noEmit -p tsconfig.app.json` (bỏ qua lỗi ở file không thuộc bạn). Không chạy `npm run build`.
- Trần: không thử lại cùng một lệnh lỗi quá 2 lần.

## Báo cáo (tối đa 20 dòng)
File đã tạo (file:dòng), chữ ký export, kết quả test + tsc, điều chưa làm.
