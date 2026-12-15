# Trung Địa Tỷ Phú (Middle-earth Monopoly)

## Giới thiệu

Trung Địa Tỷ Phú là trò chơi cờ tỷ phú chạy trên trình duyệt, lấy bối cảnh thế giới Chúa Tể của những Chiếc Nhẫn. Bàn cờ hình chữ nhật với 40 ô, mỗi ô là một tấm thẻ 2D có tên địa danh, hình minh họa và giá. Các vùng của Trung Địa như Xứ Shire, Rivendell, Moria, Rohan, Gondor, Mordor và Minas Tirith tạo thành 8 nhóm màu. Người chơi mua đất, xây công trình, chiêu mộ quân, dùng phép thuật và tranh giành Chiếc Nhẫn Duy Nhất.

Giao diện và toàn bộ văn bản trong game dùng tiếng Việt. Ván đấu có 2 đến 4 người chơi; mỗi vị trí có thể do người thật hoặc AI điều khiển. Cũng có thể cho toàn bộ AI thi đấu để quan sát.

Luật chi tiết nằm trong [LUAT-CHOI.md](LUAT-CHOI.md), bản tóm tắt nằm trong [LUAT-CHOI-NHANH.md](LUAT-CHOI-NHANH.md).

## Cài đặt và chạy

Yêu cầu Node.js 18 trở lên (CI của dự án dùng Node 22) và npm.

```bash
npm install
npm run dev        # máy chủ phát triển, mặc định http://localhost:5173/ (đổi cổng: npm run dev -- --port 5199)
npm run build      # chạy tsc -b (kiểm tra kiểu) rồi vite build, kết quả nằm trong dist/
npm run preview    # xem thử bản build trong dist/
npm test           # chạy bộ kiểm thử (xem mục Kiểm thử)
```

`vite.config.ts` đặt `base` là `VITE_BASE` nếu có, nếu không thì dùng `./` (đường dẫn tương đối). Vì vậy `npm run dev` và `npm run preview` chạy ở gốc `/`, không có tiền tố thư mục. Khi build cho GitHub Pages, workflow đặt `VITE_BASE=/<tên-repo>/` (xem mục Triển khai).

## Luật và cơ chế

Phần này tóm tắt luật. Các con số lấy từ `src/game/balance.ts`.

- **Khởi đầu:** mỗi người có 1.500 vàng, chọn một trong 5 chủng tộc (Hobbit, Elf, Người Lùn, Pháp sư, Orc) và bắt đầu ở ô Khởi hành (Bag End). Mỗi chủng tộc có một nội tại thường trực và một đại chiêu.
- **Lượt chơi:** gieo 2 viên xúc xắc và đi theo tổng. Ra đôi thì được đi thêm một lần sau khi xong lượt; ra đôi 3 lần liên tiếp thì vào ngục. Đi qua hoặc dừng tại Khởi hành nhận 200 vàng.
- **Đất, đấu giá, tiền thuê:** đất chưa có chủ được mua theo giá niêm yết. Nếu từ chối mua, ô được đấu giá, mỗi lần ra giá tăng ít nhất 10 vàng. Sở hữu cả nhóm màu thì tiền thuê cơ bản nhân đôi và mở khóa xây dựng. Người giữ Nhẫn chỉ trả một nửa tiền thuê.
- **Công trình:** xây đều trong nhóm, tối đa 5 cấp. Cấp 1 đến 4 là nhà, cấp 5 là thành lũy. Bán công trình nhận một nửa giá. Người Lùn giảm 20% chi phí xây.
- **Thuế theo công trình:** thuế = mức gốc + 4 vàng × số cấp công trình đang sở hữu, phần cộng thêm tối đa 160 vàng. Áp dụng cho hai ô thuế (Cống nạp Sauron, Thuế Cổng Đen) và một số thẻ bài.
- **Thế chấp và phá sản:** thế chấp nhận 50% giá mua, chuộc lại tốn 110%. Ô thế chấp không thu thuê và không thể bị xâm lược. Không đủ tiền trả nợ thì phá sản, tài sản chuyển cho chủ nợ (hoặc trở lại chưa có chủ nếu nợ Ngân hàng).
- **Dol Guldur (ngục):** ra khỏi ngục bằng đôi, nộp 50 vàng, hoặc dùng thẻ thoát ngục. Sau 3 lượt bị giam thì bắt buộc nộp 50 vàng và đi.
- **Bảo hộ ô mới:** ô vừa mua, trúng đấu giá hoặc vừa chiếm được được bảo hộ 1 đến 3 vòng (tung 1d6: 1–2 là 1 vòng, 3–4 là 2 vòng, 5–6 là 3 vòng). Trong thời gian này không ai được xâm lược ô đó.
- **Quân đội:** có hai nhóm quân. Đồn trú giữ đất, có sức chứa 6 + 4 × cấp thành lũy. Đạo quân đi theo anh hùng, sức chứa cố định 16. Mỗi vòng, mỗi ô không thế chấp được thêm 3 quân rẻ nhất của vùng đến đầy đồn trú. Khi anh hùng đứng trên ô của mình, bạn chiêu mộ quân bằng vàng (mỗi vùng có loại quân riêng) và đổi thế trận miễn phí.
- **Năm lớp quân:** bộ binh, giáo, cung thủ, kỵ binh và công thành. Mỗi lớp khắc chế một hoặc nhiều lớp khác, không lớp nào thắng tất cả.
- **Xâm lược:** khi đáp xuống ô đối thủ (không thế chấp, không bảo hộ) và đạo quân có ít nhất 1 quân, bạn chọn trả thuê, do thám (30 vàng, Elf miễn phí) hoặc xâm lược. Có 3 chiến thuật: Xung phong, Bao vây, Pháo kích. Mỗi chiến thuật mạnh hoặc yếu trước một thế trận phòng thủ (Tường khiên, Phản công, Tản binh). Hộp thoại có bảng dự báo cho từng chiến thuật.
- **Trận đánh:** tối đa 3 vòng. Mỗi vòng tung 2d6 cho mỗi bên, thương vong tối đa 80% quân mỗi vòng (90% khi có sự kiện Chiến tranh). Đồn trú về 0 thì kẻ tấn công chiếm ô. Nếu giữ được ô sau 3 vòng, người phòng thủ giữ ô, còn kẻ tấn công mất một nửa quân sống sót và phải trả thuê. Sau trận có báo cáo chi tiết từng vòng.
- **Anh hùng và đại chiêu:** anh hùng không có cấp và kinh nghiệm. Đại chiêu dùng được ngay từ đầu ván, sau khi dùng thì hồi trong 5 vòng. Đại chiêu theo chủng tộc: Hobbit trộm 20% tiền đối thủ (tối đa 150), Elf tiêu diệt 25% đạo quân đối thủ, Người Lùn triệu hồi 6 Rìu thủ, Orc triệu hồi 8 Orc, Pháp sư được niệm thêm một phép miễn phí trong lượt.
- **Phép thuật:** phép tốn vàng, mỗi lượt chỉ niệm một phép, mỗi phép có thời gian hồi riêng (2 đến 6 vòng). Có 18 phép chia làm ba bậc, giá gốc từ 90 đến 580 vàng. Giá có thể tăng theo mục tiêu (tối đa 50%) và giảm theo chủng tộc hoặc sự kiện thế giới, nhưng không thấp hơn 50% giá gốc. Bóng Mordor chặn mọi phép trong lượt đó.
- **Chiếc Nhẫn Duy Nhất:** nằm trong bộ thẻ Palantír. Người giữ Nhẫn trả nửa tiền thuê, đầu mỗi lượt mất 20 vàng (Hobbit mất 10). Hai người đứng cùng ô có thể thách đấu: mỗi bên tung d6, người thách phải tung cao hơn hẳn thì mới cướp được Nhẫn. Chủ Nhẫn mất Nhẫn khi vào ngục, phá sản hoặc bị Nazgûl đánh rơi.
- **Nazgûl:** chỉ xuất hiện khi có người giữ Nhẫn, và xuất hiện cách người giữ 10 ô phía sau. Mỗi vòng nó tung 2d6 và tiến về phía người giữ Nhẫn. Khi tới nơi, nó tấn công: người giữ mất 15% tiền mặt và 40% đạo quân, và có 10% khả năng làm rơi Nhẫn.
- **Hủy Nhẫn tại Orodruin (cách thắng thứ hai):** người giữ Nhẫn đứng ở ô Gorgoroth (ô 34) và chọn hủy Nhẫn. Nếu giữ được Nhẫn qua 3 vòng, người đó thắng ngay. Trong thời gian này Nazgûl nhanh gấp đôi và ăn mòn gấp đôi.
- **Sự kiện thế giới:** kéo dài 3 vòng, gồm Mùa đông (xúc xắc đi ít hơn 1 ô, thuê giảm 20%), Mùa gặt (thuê tăng 25%), Chiến tranh (quân rẻ hơn 30%, trận đẫm máu hơn), Bóng tối dâng (Nazgûl đi gấp đôi) và Trăng sáng (mỗi phép giảm 30 vàng).
- **Quản trò (Game Master):** một bộ điều phối tự động chạy khi sang vòng mới. Người giàu nhất có hơn 45% tổng tài sản sẽ bị đặt buff Bóng Mordor hoặc nộp 10% tiền mặt. Người nghèo nhất (dưới 35% mức trung bình) nhận 100 vàng và buff Dũng khí. Nếu 8 vòng liền không có sự kiện, một sự kiện thế giới ngẫu nhiên bắt đầu.
- **Thẻ bài:** có hai bộ, Palantír (cơ hội) và Gandalf (cộng đồng). Thẻ có thể thưởng, phạt, dịch chuyển, bắt vào ngục, trao buff (3 lượt) hoặc đưa Nhẫn lộ diện.
- **Thắng:** người cuối cùng còn lại (mọi đối thủ phá sản), hoặc người hủy Nhẫn thành công tại Orodruin.

Chi tiết từng luật, bảng khắc chế, danh sách 18 phép và bảng tra nhanh nằm trong [LUAT-CHOI.md](LUAT-CHOI.md).

## Điều khiển

Phím tắt (theo `src/App.tsx`):

- `F`: mở hoặc đóng bảng **Thành trì** (chiêu mộ, thế trận).
- `H`: mở hoặc đóng bảng **Anh hùng** (phép thuật, đại chiêu).
- `M`: bật hoặc tắt âm thanh.
- `C`: đổi góc nhìn bàn cờ giữa **Cố định** và **Tự do** (xem Thiết lập).
- `Esc`: đóng bảng đang mở, hộp thoại, báo cáo trận đánh và hướng dẫn. Màn hình kết thúc ván cũng đóng bằng `Esc` (về menu).

Phím tắt bị bỏ qua khi đang gõ trong ô nhập liệu, hoặc khi giữ Ctrl, Alt hoặc Cmd. Hướng dẫn lần đầu dùng thêm phím mũi tên trái/phải để chuyển bước, `Enter` để tiếp, `Esc` để thoát.

Chuột và màn hình cảm ứng:

- Đưa chuột (hoặc chạm) lên một ô để xem thông tin chi tiết của ô đó.
- Thanh hành động phía dưới có các nút: Gieo xúc xắc, Kết thúc lượt, Thẻ bài, Giao dịch, Xây dựng, Thành trì, Anh hùng và Hành trang. Thanh này và bảng người chơi bên trái đều thu gọn được.
- Nút **?** mở hộp **Luật chơi** (bảng phím tắt và nút xem lại hướng dẫn).
- Nút bánh răng ở góc màn hình mở **Thiết lập**: âm thanh, âm lượng, nhạc nền, chất lượng đồ họa, tốc độ hiệu ứng, góc nhìn bàn cờ, và về menu chính.
- **Biên niên sử** ghi lại nhật ký ván đấu. Có nút A− và A+ để chỉnh cỡ chữ.
- Báo cáo trận đánh hiện sau cảnh giao tranh. Có thể bấm **Bỏ qua** để rút ngắn.

## Chơi nhiều người

Chế độ nhiều người chạy trực tiếp giữa các trình duyệt, không có máy chủ game riêng của dự án. Chủ phòng giữ trạng thái ván và quyết định mọi hành động (host làm trọng tài); người chơi khác gửi hành động qua kết nối trực tiếp.

- Chọn **Tạo phòng** để làm chủ phòng. Phòng có mã 5 ký tự (hiển thị dạng `K7Q-X2`) và có thể chia sẻ bằng liên kết mời `#join=MÃ`.
- Người khác chọn **Tham gia phòng** rồi nhập mã, hoặc mở liên kết mời. Vào phòng có nút Hủy và Thử lại, tối đa 12 giây.
- Sảnh có 4 chỗ. Chỗ trống có thể để cho AI. Chủ phòng bắt đầu ván khi có ít nhất 2 người và mọi người thật đã sẵn sàng.
- **Chat chữ** trong sảnh và trong ván (tối đa 300 ký tự, có câu nhắn nhanh, lịch sử 100 tin được giữ khi tải lại trang).
- **Voice chat** là tùy chọn: bấm "Vào voice" mới xin quyền micro. Gọi trực tiếp giữa người chơi (WebRTC), tối đa 4 người; có tắt mic, tắt nghe, âm lượng từng người, giữ phím V để nói và đèn báo người đang nói. Người không có micro vẫn nghe được ("Chỉ nghe"). Địa chỉ IP của bạn có thể bị người trong phòng thấy.
- Kết nối: WebRTC qua thư viện PeerJS. Dịch vụ môi giới công cộng `0.peerjs.com` chỉ giúp hai trình duyệt tìm thấy nhau; dữ liệu ván và voice đi trực tiếp giữa các máy. Có thể chuyển sang Trystero (Nostr) bằng `?net=trystero`, khi đó voice không dùng được.
- Tải lại trang: chủ phòng tải lại sẽ khôi phục đúng phòng và ván; khách tải lại sẽ vào lại đúng ghế. Khách mất kết nối quá khoảng 40 giây thì ghế chuyển cho AI. Chủ phòng đóng tab thì phòng đóng.
- Không có máy chủ TURN mặc định, nên mạng có NAT chặt hoặc tường lửa nghiêm ngặt có thể không kết nối được (cả game lẫn voice). Có tùy chọn TURN qua biến môi trường lúc build (xem `.github/workflows/deploy.yml`), nhưng các biến này được đưa vào mã JavaScript công khai.
- Trạng thái: đã kiểm thử bằng 3 trình duyệt Chrome trên cùng một máy (tạo phòng, nhập mã, liên kết mời, chơi nhiều lượt, tải lại, rớt mạng, chat, voice). Chưa kiểm thử qua hai mạng khác nhau thật. Xem [DESIGN-MULTIPLAYER.md](DESIGN-MULTIPLAYER.md) và [src/net/API.md](src/net/API.md).
- Chuyển ứng dụng trên điện thoại: khi chủ phòng hoặc khách sang app khác rồi quay lại, phòng và ghế vẫn được giữ. Khách thấy "chủ phòng tạm rời đi" có đếm ngược trong 60 giây (ván chờ, không ai thay), sau đó "mất kết nối, đang nối lại…" và phòng được giữ tới 3 phút. iOS Safari đóng băng tab nền sau vài giây, nên chỉ các lần chuyển app ngắn mới phục hồi trọn vẹn. Không dùng âm thanh im lặng hay service worker để giữ tab sống. Xem DESIGN-MULTIPLAYER.md mục 10e.
- Ván nhiều người không được lưu tự động qua các lần mở trình duyệt mới.

## Lưu và tiếp tục

Ván đang chơi (chế độ một người) được tự động lưu vào bộ nhớ của trình duyệt (localStorage, khóa `middle-earth-monopoly:save-v2`) sau mỗi hành động, kể cả lượt của máy. Khi mở lại trang, menu chính có nút **Tiếp tục ván** (hiển thị số vòng). Khi chọn **Ván mới** sẽ có hộp xác nhận trước khi xóa ván đã lưu. Khi ván kết thúc, bản lưu bị xóa. Bản lưu cũ của phiên bản trước (`save-v1`) được xóa khi tải trang và không còn được nạp.

Dữ liệu chỉ nằm trên trình duyệt và thiết bị hiện tại. Xóa dữ liệu trang hoặc chơi trong cửa sổ ẩn danh sẽ làm mất ván đã lưu. Bản lưu có kiểm tra cấu trúc khi nạp; nếu hỏng hoặc khác phiên bản thì bị bỏ qua.

## Triển khai lên GitHub Pages

Dự án dùng GitHub Actions để build và đưa bản chơi lên GitHub Pages (workflow `.github/workflows/deploy.yml`):

1. Vào repo **Settings > Pages**, mục **Build and deployment**, chọn **Source: GitHub Actions** (làm một lần).
2. Mỗi lần push lên nhánh `main`, workflow chạy `npm ci`, build với `VITE_BASE=/<tên-repo>/`, rồi đưa thư mục `dist/` lên Pages.
3. Với repo `lotr-monopoly`, bản chơi nằm tại **https://wuannhoangg.github.io/lotr-monopoly/**.

Workflow cũng có thể chạy bằng tay (`workflow_dispatch`). Nếu đổi tên repo, `VITE_BASE` tự đổi theo, không cần sửa mã.

## Cấu trúc thư mục

```
src/
  game/        Engine luật chơi thuần TypeScript (không dùng three hay React)
  world/       Cảnh 3D: địa hình, bàn cờ, camera (cameraMode.ts), chất lượng đồ họa
  components/  Thành phần React Three Fiber: Scene, Board, Tile, Piece, Dice, City...
  assets/      Nạp mô hình .glb từ public/models/
  fx/          Hiệu ứng, đạo diễn cảnh, tốc độ hoạt cảnh (speed.ts) và âm thanh (sound.ts)
  net/         Chơi nhiều người: phòng, giao thức, host/client, transport PeerJS/Trystero, chat, voice (xem src/net/API.md)
  ui/          Giao diện HUD, bảng Thành trì, Anh hùng, Thiết lập, Biên niên sử, menu (ui/menu/)
  store.ts     Trạng thái ván đấu (zustand), nối engine với giao diện và AI
public/
  models/      75 mô hình .glb (ghi công trong public/CREDITS.md)
  tiles/       40 ảnh minh họa ô đất (.webp, mỗi ô một ảnh)
scripts/       Kiểm thử, mô phỏng và công cụ chạy headless
```

## Kiểm thử và công cụ

`npm run build` cũng kiểm tra kiểu TypeScript cho cả `src/` và `scripts/`.

- `npm test`: chạy lần lượt các kiểm thử `war-test`, `magic-test`, `buff-test`, `edge-test`, `spells-test`, `tax-test`, `nazgul-test`, `ai-legal-test` và `voice-roster-test`. Lệnh dừng ở kiểm thử đầu tiên bị lỗi.
- `npm run fuzz` (hoặc `npx tsx scripts/fuzz.ts [số ván=300] [seed gốc=1000]`): chạy 300 ván với hành động ngẫu nhiên (cả hành động sai luật, engine phải bỏ qua), kiểm tra bất biến sau mỗi hành động và kiểm tra khôi phục từ JSON giữa ván.
- `npm run simulate -- <seed> <số ván> [độ khó]` (ví dụ `npm run simulate -- 1 100`): 4 AI chơi headless, kiểm tra bất biến sau mỗi hành động (tiền không âm trừ khi đang phá sản, không vượt sức chứa, số lượng không âm) và in thống kê. Độ khó từ 0 đến 2, mặc định 1.
- `npx tsx scripts/war-test.ts`, `magic-test.ts`, `buff-test.ts`, `edge-test.ts`, `spells-test.ts`, `tax-test.ts`, `nazgul-test.ts`, `ai-legal-test.ts`: chạy riêng từng kiểm thử (cùng nội dung như `npm test`).
- `npx tsx scripts/net-loopback.ts`: kiểm thử logic nhiều người qua transport trong bộ nhớ (phòng, mã, kết nối lại, host rời). Không nằm trong `npm test`.
- `npx tsx scripts/evolve-ai.ts [--gens N] [--games N] [--dry]`: tiến hóa bộ trọng số AI qua tự chơi, mất nhiều phút. Kết quả ghi vào `src/game/aiWeights.ts` và nhật ký vào `scripts/evolve-log.txt`. `--dry` chỉ chạy thử, không ghi tệp.
- `node scripts/inspect-models.mjs [thư mục]`: in tóm tắt từng tệp .glb trong `public/models/` (kích thước, số tam giác, số vật liệu).

## Ghi công

Các mô hình 3D trong `public/models/` gồm hai nguồn:

- Một phần tải từ [Poly Pizza](https://poly.pizza) theo giấy phép CC-BY 3.0 hoặc CC0 1.0.
- Một phần do chủ dự án cung cấp, tác giả không được ghi nhận trong tài liệu.

Danh sách đầy đủ gồm tên mô hình, tác giả, giấy phép và liên kết nguồn nằm trong [public/CREDITS.md](public/CREDITS.md). Giấy phép CC-BY 3.0 yêu cầu ghi công tác giả, nên khi phân phối lại hoặc công bố trò chơi cần giữ nguyên bảng ghi công này.

Biểu tượng giao diện lấy từ [game-icons.net](https://game-icons.net) theo giấy phép CC BY 3.0. Ảnh minh họa 40 ô đất do chủ dự án tạo bằng Gemini.

## Giấy phép

Dự án dùng giấy phép MIT (xem [LICENSE](LICENSE)), Copyright (c) 2026 haskaomni. Dự án được phát triển từ [haskaomni/monopoly-3d](https://github.com/haskaomni/monopoly-3d); khi phân phối cần giữ thông báo bản quyền và giấy phép MIT của bản gốc.

Tên địa danh và nhân vật lấy cảm hứng từ tác phẩm của J.R.R. Tolkien. Bản phát hành thương mại nên dùng một bối cảnh gốc, không dùng IP của gia đình hoặc di sản Tolkien.
