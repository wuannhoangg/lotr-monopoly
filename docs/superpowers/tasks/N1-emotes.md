# Task N1: Biểu cảm (emote) thả lên bàn qua mạng

Bối cảnh: game cờ tỷ phú 3D chủ đề Trung Địa (React 19 + TS + zustand, P2P PeerJS, host là bên có quyền quyết). UI tiếng Việt. Đã có chat chữ (`src/net/protocol.ts` `ChatMessage`, `host.ts`, `client.ts`, `src/ui/ChatPanel.tsx`, `src/net/text.ts`) và voice. ĐỌC cách chat được gửi/relay/validate/rate-limit rồi làm biểu cảm theo đúng khuôn đó.

## Mục tiêu
Người chơi (kể cả khi không phải lượt mình) bấm một biểu cảm; mọi người trong phòng thấy nó bay lên cạnh thẻ người đó ~2,5 giây. Biểu cảm khác chat: bộ cố định, không văn bản tự do.

## Yêu cầu
1. `src/net/emotes.ts` (MỚI, thuần): `EMOTES` danh sách cố định 12 biểu cảm `{ id: string; glyph: string; label: string }` (id ngắn ASCII; glyph dùng emoji; label tiếng Việt: "Khen", "Cười", "Giận", "Khóc", "Ăn mừng", "Bắt tay", "Giàu rồi", "Nóng", "Ngầu", "Suy nghĩ", "GG", "Nhanh lên"), `isEmoteId(x: unknown): x is string`, `EMOTE_COOLDOWN_MS = 1500`, `EMOTE_SHOW_MS = 2500`.
2. Giao thức: thêm `ClientMsg` `{ t: "emote"; id: string }` và `HostMsg` `{ t: "emote"; seat: number; id: string }` trong `protocol.ts` (theo đúng kiểu đặt tên tin nhắn hiện có; xem cách `chat` làm). Host: validate bằng `isEmoteId`, chặn spam theo ghế bằng `EMOTE_COOLDOWN_MS` (trả `rateLimited` như chat nếu giao thức có chỗ cho nó, hoặc bỏ lặng lẽ), relay cho tất cả, và cả host tự thấy biểu cảm của mình. Người xem (spectator) KHÔNG được gửi. Phòng đã tắt chat chữ vẫn gửi được biểu cảm (xem `LobbySettings`).
3. `client.ts`/store: nhận `emote` và đẩy vào một store nhỏ (zustand, trong `src/net/emotes.ts` hoặc file store mới do bạn tạo, không sửa `src/store.ts`): danh sách `{ seat, id, at, key }` tự hết hạn sau `EMOTE_SHOW_MS`. Chơi một mình (không mạng) vẫn phải gửi được biểu cảm cục bộ cho ghế của mình, và bot thỉnh thoảng (xác suất thấp, ≤ 1 lần mỗi 20 giây mỗi bot, chỉ khi có sự kiện như vừa nhận thuê lớn) cũng thả một biểu cảm, đừng làm bot quá ồn.
4. `src/ui/Emotes.tsx` + `src/ui/emotes.css`: xuất `EmoteDock` (nút nhỏ mở bảng 12 biểu cảm, đóng khi chọn xong hoặc bấm ngoài) và `EmoteLayer` (lớp overlay `pointer-events: none` hiện biểu cảm bay lên cạnh thẻ người chơi tương ứng; nếu không định vị được thẻ thì hiện ở giữa phía trên). Biết người chơi nào là mình qua `store`/`lobbyStore` hiện có. Phải gọn trên điện thoại: kiểm tra với kích thước 568x320 ngang và 390x844 dọc, tham khảo các file `src/ui/phone-*.css` về cách chế độ gọn (`max-width: 720px and max-height: 400px`) làm; nút chạm tối thiểu 32px. Tôn trọng cài đặt tắt biểu cảm của người khác nếu đã có cách tắt tiếng người chơi trong voice/chat (xem `voiceStore.ts`), nếu không có thì bỏ qua.
5. Test thuần cho phần không phụ thuộc mạng: `scripts/emotes-test.ts` (isEmoteId, cooldown logic nếu bạn tách hàm thuần, hết hạn). Thêm vào script `test` KHÔNG được làm (`package.json` thuộc E1): ghi lệnh chạy trong báo cáo, Claude sẽ gắn.

## Ràng buộc
- Chỉ sửa: `src/net/protocol.ts`, `src/net/host.ts`, `src/net/client.ts`, và tạo `src/net/emotes.ts`, `src/ui/Emotes.tsx`, `src/ui/emotes.css`, `scripts/emotes-test.ts`. KHÔNG sửa `App.tsx`, `Hud.tsx`, `store.ts`, `ChatPanel.tsx`, `strings.ts`, `package.json`: Claude sẽ gắn `EmoteDock`/`EmoteLayer` vào App. Mọi chuỗi tiếng Việt đặt trong `emotes.ts`.
- Bản `protocol.ts` có số phiên bản giao thức? Nếu có, giữ tương thích: tin `emote` lạ phải bị bỏ qua êm bởi bản cũ, không làm hỏng kết nối.
- `src/net/net-lifecycle-test` (suite `scripts/net-lifecycle-test.ts`) và các test cũ phải vẫn pass: chạy `npx.cmd tsx scripts/net-lifecycle-test.ts`. Kiểm tra kiểu bằng `npx.cmd tsc --noEmit -p tsconfig.app.json` (bỏ qua lỗi ở file không thuộc bạn). Không chạy `npm run build`.
- Trần: không thử lại cùng một lệnh lỗi quá 2 lần.

## Báo cáo (tối đa 30 dòng)
File đã sửa/tạo (file:dòng), tên export để gắn (`EmoteDock`, `EmoteLayer` cần props gì), kết quả tsc + test, điều chưa làm.
