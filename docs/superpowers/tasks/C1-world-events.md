# Task C1: Ba sự kiện thế giới mới, chỉ dùng trong ván có giờ (Chơi nhanh)

Bối cảnh: game cờ tỷ phú 3D chủ đề Trung Địa. Sự kiện thế giới là một bộ chỉnh luật kéo dài `WORLD_EVENT_ROUNDS` vòng, do `src/game/director.ts` (dòng ~141) chọn ngẫu nhiên từ `WORLD_EVENT_IDS` trong `src/game/worldEvents.ts`; mỗi sự kiện có hàm "hệ số" thuần (xem `worldRentMult`, `worldStepDelta`…). Đọc `worldEvents.ts`, `balance.ts` (các `WORLD_*`), `types.ts` (`WorldEventId`, event `worldEvent`), `director.ts`, `src/ui/Director.tsx`, `src/ui/strings.ts` (`WORLD_ICON`), `src/fx/ambient.tsx` (`ATMO`), `src/fx/director.tsx` (`WORLD_COLOR`), `src/game/ai.ts`. Tham khảo ý tưởng: game khác có sự kiện lễ hội / khiên / động đất; ta làm lại cho hợp thế giới Trung Địa, KHÔNG sao chép.

## Ba sự kiện mới (id, tên tiếng Việt, hiệu ứng)
1. `festival` "Lễ hội Hobbiton": trong lúc diễn ra, mỗi lần qua Khởi hành nhận thêm `WORLD_FESTIVAL_GO_BONUS = 100` vàng (cộng vào lương, tính cả khi bị cap/buff; đặt hook cạnh `engine.ts` dòng ~548 `passGoSalary`).
2. `shield` "Hiệp ước Elrond": trong lúc diễn ra, KHÔNG ai được xâm lược ô của người khác (action `invade`, xem `engine.ts` `case "invade"` ở cả hai nơi dòng ~1028 và ~1438; bị từ chối thì ghi một dòng log rõ lý do, không đổi state khác). AI phải biết điều này để không đề xuất xâm lược (xem `ai.ts`, nơi AI chọn `invade`).
3. `eruption` "Orodruin phun trào": khi BẮT ĐẦU, ô đường (`street`) có nhiều nhà nhất của người đang dẫn đầu tài sản ròng (netWorth cao nhất; hoà thì id nhỏ) mất 1 nhà (bỏ qua nếu không ai có nhà), ghi log + emit event tương ứng nếu engine đã có loại event cho việc phá nhà, nếu không chỉ log. Thời lượng riêng 1 vòng (thêm bảng `WORLD_EVENT_ROUNDS_BY_ID` hoặc tương tự, các sự kiện cũ giữ nguyên `WORLD_EVENT_ROUNDS`).

## Quy tắc then chốt
- Luật Tiêu chuẩn phải GIỐNG HỆT cũ: ba sự kiện mới chỉ vào kho bốc thăm của director khi `rulesOf(s).gameMinutes !== null` (ván có giờ). Thẻ bài (`cards.ts` `worldEvent` kind) chỉ trỏ tới id cũ nên không đổi. Giữ `WORLD_EVENT_IDS` (5 id cũ) nguyên và thêm `TIMED_WORLD_EVENT_IDS` (8 id) cho ván có giờ.
- Cập nhật mọi `Record<WorldEventId, …>` cho đủ 8 id: `WORLD_EVENT_META` (nhãn + mô tả ngắn có con số), `WORLD_ICON` (🎪, 🛡️, 🌋), `ATMO` trong `ambient.tsx` (festival: đốm sáng vàng-cam bay lên; shield: đốm xanh lam nhạt đứng yên; eruption: tro và tàn lửa, dùng helper `fx` sẵn có), `WORLD_COLOR` trong `fx/director.tsx`. Chạy `npx.cmd tsc --noEmit -p tsconfig.app.json` để tìm hết chỗ còn thiếu.
- `scripts/events-test.ts` (MỚI): kiểm festival cộng đúng lương khi qua Khởi hành (và không cộng khi không có sự kiện); shield chặn `invade` và không đổi state ngoài log; eruption bỏ đúng 1 nhà của người dẫn đầu, không làm gì khi không có nhà; director ở luật Tiêu chuẩn KHÔNG BAO GIỜ chọn 3 id mới (chạy 2000 lần bốc thăm bằng RNG gieo cố định) còn ở luật Chơi nhanh có thể chọn cả 8; `npm test` cũ pass nguyên. Thêm `tsx scripts/events-test.ts` vào cuối chuỗi `"test"` trong `package.json`.
- Chạy `npm.cmd run simulate -- 1000 100 --rules=quick` trước và sau (nếu script hỗ trợ), báo cáo tỉ lệ kết thúc theo lý do và số lượt trung vị; sự kiện mới không được làm ván kẹt.

## Ràng buộc
- Bạn sở hữu: `src/game/worldEvents.ts`, `balance.ts` (chỉ thêm hằng), `director.ts`, `types.ts` (chỉ mở rộng `WorldEventId`), `engine.ts` (chỉ hai hook: lương Khởi hành và chặn `invade`), `ai.ts` (chỉ chỗ chọn invade), `src/ui/strings.ts` (chỉ `WORLD_ICON`), `src/fx/ambient.tsx`, `src/fx/director.tsx`, `scripts/events-test.ts`, `package.json` (chỉ dòng test). KHÔNG sửa các file UI khác (`Hud.tsx`, `Modals.tsx`, `BuyModal.tsx`, `GameClock.tsx`…), vì worker khác đang sửa.
- Trần: không thử lại cùng một lệnh lỗi quá 2 lần. Không chạy `npm run build`. Không đọc/ghi `opencode.json` hay `service.json`.

## Báo cáo (tối đa 25 dòng)
File đã sửa (file:dòng), kết quả tsc + `npm test` + events-test + số liệu mô phỏng, điều chưa làm hoặc chưa chắc.
