# Task B1: Hộp thoại mua đất dạng bậc thang (Đất → Nhà 1…4) + nhấn giữ xem bàn cờ

Bối cảnh: game cờ tỷ phú 3D chủ đề Trung Địa (React 19 + TS + zustand). Luật bàn `rules.buyWithHouses` đã có trong engine: action `{ type: "buy", houses?: number }` mua đất và xây sẵn `houses` cấp (0..4; vòng đầu của ván chỉ tới 2; chỉ ô `street`; tổng giá = `price + houses * houseCost`; xem `case "buy"` trong `src/game/engine.ts`). Nhưng giao diện `BuyModal` trong `src/ui/Modals.tsx` (dòng 32-64) vẫn chỉ gửi `{type:"buy"}` nên người chơi không dùng được. Đọc `src/ui/Modals.tsx` (cả `PropertyCard`), `src/ui/phone-modals.css`, `src/game/rules.ts` (`rulesOf`), `src/game/board.ts`, `src/ui/useGameClock.ts` (để biết giây còn lại của lượt).

## Cách làm UI cần học (từ ảnh tham chiếu `../../../../tycoontour-ref/07-buy-decision.png`; chỉ lấy CÁCH TỔ CHỨC, KHÔNG sao chép phong cách hình ảnh, giữ giấy da/vàng đồng của game mình)
Thứ tự thông tin trong hộp thoại, từ trên xuống:
1. Tên ô + chip đếm ngược giây còn lại (chỉ khi `rules.turnSeconds` khác null).
2. Hàng chọn bậc: 5 ô bấm được cạnh nhau: "Đất", "Nhà 1", "Nhà 2", "Nhà 3", "Nhà 4"; mỗi ô ghi giá cộng thêm (Đất = giá ô; Nhà n = +houseCost). Ô đang chọn nổi bật và có nhãn "Xây tới đây". Ô không chọn được thì mờ và ghi lý do ngắn bằng chữ: "Chưa mở ở vòng đầu" (vòng đầu chỉ tới Nhà 2), "Không đủ vàng". Đủ trên bàn phím: các ô là `radio` trong `radiogroup`, mũi tên trái/phải đổi bậc.
3. Thanh tiến độ chia đoạn (một đoạn mỗi bậc, tô tới bậc đang chọn).
4. Một dòng tóm tắt: "Gồm Đất + Nhà 1 + Nhà 2" và dòng "Tiền thuê: X" (X = `tile.rents[houses]`; bậc Đất = `rents[0]`).
5. Hàng nút: nút phụ "Bỏ qua" (declineBuy) và nút chính rộng ghi rõ việc và giá: "Mua tới Nhà 2 · 200" (bậc Đất ghi "Mua đất · 100"). Nút chính tắt khi không đủ vàng.
6. Dòng chú thích nhỏ "Vàng của bạn: N → còn lại M sau khi mua".
7. Nút "Giữ để xem bàn cờ": đang nhấn giữ (pointerdown/Space giữ) thì lớp phủ và hộp thoại trở nên trong suốt gần hết (còn khung mờ), thả ra thì hiện lại; hoạt động bằng cảm ứng, chuột và bàn phím.
Mặc định chọn bậc "Đất". Nếu ô không phải `street` (bến, tiện ích) hoặc `rules.buyWithHouses` tắt: chỉ hiện giá, KHÔNG hiện hàng chọn bậc/thanh tiến độ (giao diện gọn như cũ nhưng vẫn có chip giây, nút Giữ để xem bàn cờ, và thứ tự thông tin trên).
Ngôn ngữ: tiếng Việt, câu thường, động từ rõ ("Mua tới Nhà 2", không phải "Xác nhận"). Dùng `money()` và biểu tượng tiền `◈` của game.

## Yêu cầu kỹ thuật
- `src/ui/buyTiers.ts` (MỚI, thuần, không import react): `export function buyTiers(game: GameState, tileIndex: number, cash: number): BuyTier[]` với `BuyTier = { houses: number; extraCost: number; totalPrice: number; rent: number; locked: null | "firstRound" | "funds" }`; `export function maxFirstRoundHouses`/hoặc dùng cùng quy tắc với engine: vòng đầu là `game.turnNumber <= số người chưa phá sản`. Với ô không `street` hoặc luật tắt: chỉ trả đúng một bậc `houses: 0`.
- `scripts/buy-tiers-test.ts` (MỚI): kiểm: luật tắt → 1 bậc; luật bật + street → 5 bậc, giá đúng, vòng đầu bậc 3,4 bị khoá "firstRound"; thiếu vàng bị khoá "funds"; ô bến → 1 bậc; và tổng giá khớp với kết quả thật khi áp dụng `applyAction(state, {type:"buy", houses})` (dựng state từ `createGame` + đặt `pending = {type:"buy", tile}`). Chạy bằng `tsx scripts/buy-tiers-test.ts`.
- `src/ui/BuyModal.tsx` + `src/ui/buymodal.css` (MỚI): xuất `BuyModal()` cùng hành vi hiển thị cũ (chỉ người phải quyết thấy, chờ `useFxSettled`, dùng `useViewer`). Gửi `dispatch({ type: "buy", houses })` khi bậc > 0, và `{type:"buy"}` khi bậc 0. Bố cục phải dùng được ở 320x568 dọc, 568x320 ngang (chế độ gọn `@media (max-height: 450px)`), vùng chạm ≥ 44px cho nút chính và ô chọn bậc, không cuộn ngang trang; trong màn ngang thấp thì cho hộp thoại cuộn dọc bên trong và giữ nút chính luôn thấy. Tôn trọng `prefers-reduced-motion`. Dùng biến CSS sẵn có (`--gold`, `--gold-dk`, `--ink`, `--text-light`, `var(--font-head)`), lớp `panel modal` + `Corners` như các hộp thoại khác. Nhớ độ ưu tiên CSS (specificity) để nút không bị kiểu `button` toàn cục đè.
- `src/ui/Modals.tsx`: XOÁ hàm `BuyModal` cũ và thay bằng `export { BuyModal } from "./BuyModal";` (chỉ sửa đúng chỗ này, giữ nguyên mọi thứ khác; `App.tsx` đang nhập `BuyModal` từ `./ui/Modals`).
- Chip giây: đọc từ `useGameClock` nếu hook có xuất giá trị `turnSecondsLeft` (đọc `src/ui/GameClock.tsx` để biết cách `TurnTimerBar` lấy số giây) hoặc tự suy ra từ cùng nguồn; KHÔNG sửa `useGameClock.ts`/`GameClock.tsx` (Claude sở hữu). Nếu cần export thêm, ghi vào báo cáo.

## Ràng buộc
- Bạn sở hữu: `src/ui/buyTiers.ts`, `src/ui/BuyModal.tsx`, `src/ui/buymodal.css`, `scripts/buy-tiers-test.ts`, và phần `BuyModal` trong `src/ui/Modals.tsx`. KHÔNG sửa file nào khác (đặc biệt `engine.ts`, `store.ts`, `Hud.tsx`, `App.tsx`, `package.json`, `worldEvents.ts`).
- Trần: không thử lại cùng một lệnh lỗi quá 2 lần. Không chạy `npm run build`. Không đọc/ghi `opencode.json` hay `service.json`.
- Kiểm tra: `npx.cmd tsc --noEmit -p tsconfig.app.json` sạch và `npm.cmd test` pass nguyên.

## Báo cáo (tối đa 25 dòng)
File đã tạo/sửa (file:dòng), kết quả tsc + test + buy-tiers-test, điều gì chưa làm hoặc chưa chắc.
