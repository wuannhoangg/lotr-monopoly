# Task L1: Bảng "Luật bàn" (UI) + đồng bộ qua mạng + truyền luật vào ván (chạy SAU E1 và N1)

Bối cảnh: game cờ tỷ phú 3D chủ đề Trung Địa (React 19 + TS + zustand, P2P PeerJS, host quyết định). UI tiếng Việt, phong cách giấy da/vàng đồng. Đọc TRƯỚC `docs/superpowers/specs/2026-12-17-quick-mode-design.md`. Đã có từ E1: `src/game/rules.ts` (`GameRules`, `RULE_PRESETS`, `normalizeRules`, `DEFAULT_RULES`), `createGame(configs, rng, rules?)`. Ảnh tham khảo kiểu bảng "Luật bàn" của game khác: `../tycoontour-ref/11-house-rules.png` (cạnh thư mục repo, chỉ tham khảo bố cục, đừng sao chép phong cách).

## Mục tiêu
Chủ phòng (online) hoặc người chơi một mình chọn luật trước ván: preset Tiêu chuẩn / Chơi nhanh / Tuỳ chỉnh; khách thấy luật (chỉ đọc); luật đi vào `createGame`.

## Yêu cầu
1. `src/ui/RulesPanel.tsx` + `src/ui/rulesPanel.css` (MỚI): `RulesPanel({ rules, onChange, readOnly, playerCount }: { rules: GameRules; onChange?: (r: GameRules) => void; readOnly?: boolean; playerCount?: number })`.
   - Hàng chip preset: "Tiêu chuẩn", "Chơi nhanh · 30′" (chọn là áp `RULE_PRESETS`), "Tuỳ chỉnh" (tự bật khi đổi bất kỳ mục nào; đổi mục mà trùng khớp một preset thì hiện đúng preset).
   - Các mục (chỉ hiện chi tiết khi Tuỳ chỉnh hoặc bấm "Chi tiết"): thời lượng ván (Không giới hạn/20′/30′/60′/90′), thời gian mỗi lượt (Không/30s/45s/60s), tiền khởi điểm (1000/1500/2000/3000), lương qua Khởi hành (100/200/300/400), cách thắng nhanh (3 ô tick: trọn một cạnh, đủ 3 nhóm màu, đủ 4 bến), trần tiền thuê (Không/200/400/800), "Mua kèm nhà khi mua đất", "2 đấu 2" (hiện cảnh báo "cần đủ 4 người" khi `playerCount !== 4`).
   - Mỗi mục có chú thích một dòng tiếng Việt. `readOnly` thì chỉ hiện tóm tắt (huy hiệu) không có điều khiển.
   - Gọn trên điện thoại: kiểm tra 568x320 ngang (chế độ gọn `max-width: 720px and max-height: 400px`, xem `src/ui/phone-*.css`), 390x844 dọc; nút chạm ≥ 32px.
2. Mạng: thêm `rules: GameRules` vào `WireLobby` (`src/net/protocol.ts`) và `LobbySettings.rules` (`src/net/lobbyTypes.ts`); host phát lại snapshot lobby khi đổi; khách nhận qua `normalizeRules`. Thêm hàm `setRules(r: GameRules)` trong `src/net/lobbyStore.ts` (chỉ host). Khi host bắt đầu ván (`createGame` trong `src/net/host.ts`), truyền `rules` đã chuẩn hoá; nếu `rules.teams` mà không đủ 4 người chơi (kể cả bot) thì tắt `teams` êm và báo notice. Bản cũ (không có trường `rules`) phải vẫn kết nối được: thiếu thì `DEFAULT_RULES`.
3. Gắn UI: trong `src/ui/menu/Lobby.tsx` đặt `RulesPanel` (host: sửa được; khách: `readOnly`), trong `src/ui/Setup.tsx` (chơi một mình) đặt `RulesPanel` và truyền `rules` vào `newGame` (cần mở rộng `newGame(configs, pieces, rules?)` trong `src/store.ts`). Giữ nguyên mọi chức năng cũ của hai màn đó.
4. Test thuần nếu có logic tách được (ví dụ hàm suy ra preset từ GameRules: `detectPreset(r)` đặt trong `src/game/rules.ts` KHÔNG được vì thuộc E1/E2: đặt trong `src/ui/rulesPanel.ts` của bạn) + `scripts/rules-sync-test.ts` cho round-trip `normalizeRules` qua JSON và `WireLobby` nếu `scripts/net-loopback.ts`/`net-lifecycle-test.ts` cho phép dựng nhanh; không bắt buộc nếu không khả thi, nói rõ trong báo cáo.

5. Cầu nối cho hẹn giờ lượt (worker T1 cần): trong `host.ts` thêm phương thức áp dụng một action thay cho một người chơi bất kỳ (kể cả ghế khách), đi qua đúng đường kiểm tra/áp dụng/phát lại state như action thường, bỏ qua kiểm tra "đúng lượt của ghế gửi" nhưng VẪN qua `isWellFormed`/engine; xuất qua `lobbyStore.ts` hàm `hostApplyFor(playerId: number, action: Action): boolean` (chỉ chạy khi `role === "host"`, ngược lại trả false). Không đổi hành vi hiện có.

## Ràng buộc
- Bạn sở hữu: `src/ui/RulesPanel.tsx`, `rulesPanel.css`, `rulesPanel.ts`, `src/net/protocol.ts`, `host.ts`, `client.ts`, `lobbyTypes.ts`, `lobbyStore.ts`, `src/ui/menu/Lobby.tsx`, `src/ui/Setup.tsx`, `src/store.ts`, `scripts/rules-sync-test.ts`. KHÔNG sửa `src/game/*`, `App.tsx`, `Hud.tsx`, `GameOver.tsx`, `strings.ts`, `package.json` (Claude gắn test vào `package.json`).
- Mọi suite test cũ phải pass nguyên: `npm.cmd test`. Kiểm tra kiểu `npx.cmd tsc --noEmit -p tsconfig.app.json`. Không chạy `npm run build`.
- Trần: không thử lại cùng một lệnh lỗi quá 2 lần.

## Báo cáo (tối đa 30 dòng)
File đã sửa/tạo (file:dòng), kết quả tsc + test, điều chưa làm.
