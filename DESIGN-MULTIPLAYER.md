# Middle-earth Monopoly: THIẾT KẾ NHIỀU NGƯỜI CHƠI (serverless, GitHub Pages)

Trạng thái: BẢN ĐỀ XUẤT (2–4 người, không tài khoản, không backend). Chưa có code mạng trong `src/`. Đây là hợp đồng cho các agent triển khai.

---

## 0. Tóm tắt quyết định

| Hạng mục | Quyết định |
|---|---|
| Mô hình | **Host-authoritative**: một trình duyệt (host) chạy engine và giữ RNG; client gửi Action, nhận trạng thái đã lọc. |
| Chính | **PeerJS** `peerjs@1.5.5`: WebRTC data channel, tín hiệu qua broker công cộng `0.peerjs.com`, id host = `lotrmm1-` + mã. Mô hình sao, host ở giữa (xem mục 10b). |
| Dự phòng | **Trystero** `trystero@0.27.0`, chiến lược `nostr`, chọn bằng `?net=trystero` hoặc `localStorage["mm.net"]`. Đã đo: có lúc vào phòng mất 20 đến 34 s khi tải trang lạnh. |
| Dự phòng | **PeerJS** `peerjs@1.5.5`, peer id = mã phòng, broker `0.peerjs.com`. Cùng interface `Transport`, đổi bằng cấu hình. |
| TURN | Không mặc định. Tùy chọn qua biến build-time (mục 12). |
| Mã phòng | 5 ký tự, bảng 31 ký tự (bỏ 0, O, 1, I, L), 31^5 ≈ 2,86·10^7 mã. |
| Lưu | Ván nhiều người KHÔNG autosave vào localStorage. Rời phòng là mất dữ liệu. |
| Lượt | Chỉ peer của ghế đang có quyền mới gửi được Action. Host kiểm tra. |
| Mất kết nối | Ghế rớt (sảnh hoặc ván): giữ 30 s. Ván: sau đó chuyển sang AI. Sảnh: sau đó ghế trống. Host tải lại trang: phòng được mở lại trong cùng tab (mục 10b). Host đóng hẳn: phòng đóng sau tối đa 15 s. |

---

## 1. Ràng buộc từ code hiện tại (đã đọc)

- `src/game/engine.ts`: `applyAction(prev, action, rng): GameState` là hàm thuần, clone rồi biến đổi. `createGame(configs, rng)` nhận `PlayerConfig[]` (`name`, `isAI`, `race`, `ai`). Mỗi action đặt lại `s.events = []`. `eventSeq` chỉ tăng khi có ít nhất một event (`engine.ts:1378`).
- Engine KHÔNG kiểm tra người gửi action, chỉ kiểm trạng thái (`currentPlayer`, `pending`, `trade`). Lớp host phải tự kiểm ghế.
- `actorOf(s)` trong `src/game/ai.ts:123` là private. Host cần nó, nên phải export.
- `src/store.ts`: `dispatch` và `scheduleAI` dùng `Math.random` và chạy AI trên mọi máy. `commit()` ghi autosave mỗi lần cập nhật. Chế độ mạng phải tắt cả ba.
- `GameState` chứa thông tin ẩn (mục 9): `tiles[i].stance` khi có sương mù và thứ tự bài.
- `src/fx/director.tsx:425-466`: FX đọc `game.eventSeq` và phát cinematic khi seq đổi.
- `vite.config.ts`: `base: "/monopoly-3d/"`, khớp GitHub Pages dạng project page.
- `src/ui/Setup.tsx` (289 dòng) chính là menu hiện tại. Menu mới nên tách từ đây, không viết lại.

---

## 2. So sánh hạ tầng serverless

| Phương án | Tín hiệu | Ưu | Nhược | Trạng thái (đã kiểm) |
|---|---|---|---|---|
| **(a) PeerJS**, broker `0.peerjs.com` | WebSocket tới broker | Đơn giản; peer id làm mã; lỗi `unavailable-id` phát hiện trùng mã | Một broker tập trung, không SLA; giới hạn tốc độ và không có TURN (từ kiến thức) | `peerjs` 1.5.5, MIT, 2025-06-07, 2,1 MB unpacked; repo push 2026-02-27, 208 issue mở |
| **(b) Trystero**, tên phòng = mã | Nostr (mặc định), MQTT, BitTorrent, Supabase, Firebase, ws-relay tự host | Không server riêng; nhiều chiến lược cùng API; tên phòng là mã tự nhiên | Relay công cộng không có bảo đảm uptime (README nói vậy); cần đo chất lượng relay | `trystero` 0.27.0, MIT, 2026-11-11, 17 KB unpacked (chỉ phụ thuộc `@trystero-p2p/nostr`); repo push 2026-11-13, 8 issue mở, ~2,9k sao |
| **(c) WebRTC thủ công** (copy-paste SDP) | Không | Không phụ thuộc bên ngoài | Phải dán chuỗi SDP, rất bất tiện cho 4 người | Không cần kiểm; chỉ là phương án cuối |
| **(d1) Cloudflare Worker / Durable Objects** | WebSocket | Tin cậy | Cần deploy backend và tài khoản Cloudflare, trái "không backend" | Không kiểm gói miễn phí hiện nay |
| **(d2) PartyKit** | WebSocket | Phòng theo tên | Cần deploy server; thuộc Cloudflare | `partykit` 0.0.115 MIT, push 2026-10-09; `partysocket` 1.3.0 MIT. Loại. |
| **(d3) Firebase / Supabase Realtime** | WebSocket dịch vụ | Ổn định | Dự án cloud, khóa cấu hình lộ ở client, hạn mức | `firebase` 13.5.0 Apache-2.0 (40 MB unpacked); `@supabase/supabase-js` 2.120.0 MIT. Loại. |
| **(d4) ntfy** (HTTP pub/sub) | HTTP/SSE | Không cần tài khoản | Chỉ truyền tin, không WebRTC; tải nặng; giới hạn dịch vụ công cộng chưa kiểm | Không có package `ntfy-js` trên npm (404). Dùng `fetch` trực tiếp nếu cần. |

### Đề xuất
- **Chính: Trystero + nostr.** Tên phòng là mã; không cần broker riêng; bảo trì tích cực; đổi sang `mqtt` cùng API nếu relay Nostr bị chặn.
- **Dự phòng: Trystero** (cùng interface `Transport`). Đổi sau khi đo: PeerJS vào phòng nhanh và ổn định hơn trên trang lạnh; Trystero giữ lại vì không phụ thuộc broker PeerJS.
- **Không dùng** d1, d2, d3: vi phạm ràng buộc GitHub Pages.

### NAT và TURN
- Không có TURN thì cặp người chơi có NAT đối xứng, mạng công ty hoặc wifi chặn UDP sẽ thất bại. Con số tham khảo thường dẫn: khoảng 80–90% cặp kết nối được chỉ với STUN. CHƯA kiểm chứng; phải đo trên mạng thật.
- STUN: `stun:stun.l.google.com:19302` (từ kiến thức, chưa kiểm còn sống).
- TURN miễn phí (Open Relay, metered.ca) từng công khai thông tin xác thực (từ kiến thức). Tình trạng hiện nay chưa kiểm, có thể bị giới hạn. Không hardcode thông tin xác thực trong repo.
- UI báo rõ khi thất bại: "Không thiết lập được kết nối trực tiếp. Thử mạng khác."

---

## 3. Kiến trúc (sơ đồ văn bản)

```
  Trình duyệt HOST (ghế 0)                          Trình duyệt CLIENT (ghế 1..3)
  ┌──────────────────────────────┐                  ┌──────────────────────────────┐
  │ UI (Lobby / Scene / HUD)     │                  │ UI (Lobby / Scene / HUD)     │
  │   dispatch(Action)           │                  │   dispatch(Action)           │
  │  src/net/host.ts             │◄── WebRTC ──────►│  src/net/client.ts           │
  │   - kiểm ghế (actorOf)       │  data channel,   │   - gửi action + rid         │
  │   - applyAction(hostRng)     │  tin cậy, có     │   - nhận state/events        │
  │   - redact(state, seat)      │  thứ tự          │   - timeout host (ping)      │
  │   - AI cho ghế AI/ngắt       │                  │                              │
  │  store.ts (mode=host)        │                  │  store.ts (mode=client)      │
  └──────────────┬───────────────┘                  └──────────────┬───────────────┘
                 ▼  Transport (src/net/transport.ts)               ▼
   ┌──────────────────────────────────────────────────────────────────────────┐
   │ Trystero(nostr) [chính]   hoặc   PeerJS(0.peerjs.com) [dự phòng]          │
   │ Relay chỉ bắt tay WebRTC; sau khi nối, dữ liệu KHÔNG qua relay            │
   └──────────────────────────────────────────────────────────────────────────┘
```

Luồng một lượt:
1. Client gửi `{t:"action", rid, action}` tới host.
2. Host kiểm schema, kiểm ghế (`actorSeat(state) === seatOf(peer)`), chạy `applyAction(state, action, hostRng)`.
3. Host tăng `rev`, gửi `{t:"state", rev, eventSeq, events, state: redact(state, seat)}` cho từng peer (mỗi peer một bản lọc riêng), và `actionAck {rid, ok}` cho người gửi.
4. Client thay `store.game` bằng `state`, đưa `events` và `eventSeq` cho FX director.

---

## 4. Mã phòng

- **Bảng**: `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (23 chữ + 8 số = 31). Bỏ `0 O 1 I L` để tránh nhầm khi đọc. Độ dài 5. Ví dụ `K7QX2`, hiển thị `K7Q-X2`.
- **Chuẩn hóa** (`src/net/code.ts`): viết hoa, bỏ mọi ký tự ngoài bảng và khoảng trắng/gạch. Trả `{ok:true, code}` hoặc `{ok:false, reason}`. Ký tự cấm (`0 O 1 I L`) báo lỗi ngay, không chặn gõ tiếp.
- **Topic**: PeerJS: host `new Peer("lotrmm1-" + code)`, khách `connect` tới đúng id đó (mục 10b). Trystero: `joinRoom({ appId: "middle-earth-monopoly-v1" }, code)`.
- **Phiên bản**: mọi thông điệp có `v: 1`; client lệch phiên bản bị `reject "version"`.
- **Va chạm**:
  - Trystero: host gửi `hostHello {code, nonce}` và chờ 1,5 s. Nếu nghe thấy `hostHello` có nonce khác, host đổi mã (tối đa 5 lần).
  - PeerJS: lỗi `unavailable-id` nghĩa là mã bị chiếm, host sinh mã mới.
  - Client: không tìm thấy phòng sau 8 s thì báo lỗi.
- **Vòng đời**: host rời, đóng tab, hoặc không ping trong 10 s thì client báo "Phòng đã đóng". Mã chỉ ở bộ nhớ tab.
- **Link mời**: `https://<user>.github.io/monopoly-3d/#join=K7QX2` (hash, không 404 trên Pages).

---

## 5. Giao thức thông điệp (`src/net/protocol.ts`)

JSON, có `v` và `t`. Guard schema viết tay, không thêm dependency. Giới hạn 512 KB mỗi thông điệp, 20 thông điệp/giây mỗi peer.

**Client → Host**

| `t` | Trường | Ý nghĩa |
|---|---|---|
| `hello` | `name`, `token?` | Xin vào phòng. Có `token` = kết nối lại (mục 10). |
| `seat` | `race?`, `name?`, `ready?` | Đổi tên, chủng tộc, sẵn sàng trong sảnh. |
| `action` | `rid`, `action` | Một Action trong ván. |
| `resync` | `rev` | Yêu cầu trạng thái đầy đủ. |
| `pong` | `ts` | Trả lời ping. |

**Host → Client**

| `t` | Trường | Ý nghĩa |
|---|---|---|
| `welcome` | `seat`, `token`, `lobby` | Xác nhận ghế. `token` 16 hex, lưu trong `sessionStorage`. |
| `reject` | `reason` | `full` / `started` / `version` / `closed` / `badName` |
| `lobby` | `lobby` | Trạng thái sảnh đầy đủ, gửi khi có thay đổi. |
| `start` | `rev`, `state`, `events`, `eventSeq` | Bắt đầu ván. |
| `state` | `rev`, `eventSeq`, `events`, `state` | Sau mỗi action. `state` đã lọc theo người nhận. |
| `actionAck` | `rid`, `ok`, `error?` | `ok:false` kèm lý do (ví dụ `notYourTurn`). |
| `ping` / `kick` / `roomClosed` | | Giữ kết nối, đuổi ghế (chỉ trong sảnh), đóng phòng. |

**LobbyState** (host sở hữu):
```ts
interface LobbyState {
  code: string;
  hostName: string;
  seats: SeatSlot[];   // 4 phần tử; index = player id trong GameState
  seed: number;        // hiển thị để đối chiếu/debug
  started: boolean;
}
type SeatSlot =
  | { kind: "open" }
  | { kind: "closed" }
  | { kind: "ai"; personality?: PersonalityId; difficulty: AiDifficulty }
  | { kind: "human"; peer: string; token: string; name: string; race: number; ready: boolean; connected: boolean };
```
Chủng tộc (0–4) duy nhất giữa các ghế. Host từ chối `seat` trùng race.

---

## 6. Luồng sảnh

1. **Tạo phòng**: host sinh mã, ghế 0 là host, ba ghế còn lại `open`.
2. **Host thiết lập**: mỗi ghế chọn `open` / `ai` / `closed`. Ghế AI chọn tính cách (warrior, merchant, mage, turtle, hoặc tự động) và độ khó 0/1/2 (Dễ/Vừa/Khó).
3. **Client vào**: nhập mã, nhận `welcome` ở ghế `open` đầu tiên, chọn tên và chủng tộc còn trống, bấm "Sẵn sàng".
4. **Điều kiện bắt đầu**: 2–4 ghế có người hoặc AI, mọi ghế người đã sẵn sàng. Host bấm "Bắt đầu".
5. **Bắt đầu**: host gọi `createGame(configs, hostRng)`, gửi `start` với trạng thái lọc cho từng peer. `configs` lấy từ `SeatSlot`.
6. **Seed**: chỉ để hiển thị và chạy lại kịch bản test (`mulberry32(seed)`). Trong ván thật host dùng RNG của mình, người chơi không thấy RNG.

---

## 7. Quyền sở hữu lượt và action

| Trạng thái | Ghế có quyền |
|---|---|
| `pending.type === "auction"` | `players[pending.turn]` |
| `trade != null` | `players[trade.to]` |
| còn lại | `players[current]` |

Theo action:
- `acceptTrade`, `rejectTrade`: chỉ ghế `trade.to`.
- `auctionBid`, `auctionPass`: chỉ ghế `pending.turn`.
- `proposeTrade` và mọi action còn lại: chỉ ghế `current`.

Host xử lý mỗi action:
1. Kiểm schema (kiểu, `tile` nguyên 0–39, `amount` nguyên, `stance`/`tactic` trong tập hợp hợp lệ). Sai thì `ok:false`.
2. Kiểm `actorSeat(state) === seatOf(peer)`. Sai thì `ok:false, error:"notYourTurn"`.
3. Chạy `applyAction`. Engine kiểm tiếp các điều kiện nội bộ.
4. Nếu state không đổi hoặc đã `gameover`, gửi `actionAck ok:false`.

AI không đi qua mạng: host chạy `nextAiAction(state, hostRng)` khi `actorSeat` là ghế AI, giống `scheduleAI` hiện tại nhưng chạy trên host.

`roll` chạy trên host bằng RNG của host, nên người chơi không chọn được xúc xắc. Đây là mục tiêu công bằng.

---

## 8. Đồng bộ trạng thái, sự kiện và FX

- Data channel mặc định tin cậy và có thứ tự, nên không cần đánh số gói. `rev` chỉ để client phát hiện mất đồng bộ (tab ngủ, lỗi).
- Mỗi action tăng `rev` 1. Client nhận `state` có `rev`; nếu `rev` không phải `lastRev + 1` thì gửi `resync`, host trả `start` làm mốc.
- `events` là mảng event của đúng action vừa xử lý. Client gán `events` và `eventSeq` vào `store.game` để FX director phát cinematic. `events` rỗng thì `eventSeq` giữ nguyên và không có FX, đây là hành vi đúng.
- FX chạy độc lập trên từng máy. AI của host vẫn chờ `fxBusy` như hiện nay. Client không báo lại khi FX xong; các máy có thể lệch vài giây, chấp nhận được.
- Client kết nối lại giữa ván đặt `lastSeq = eventSeq` hiện tại để không phát lại cinematic cũ (`director.tsx:425` khởi tạo `lastSeq` từ store, nên tương thích).
- **Kích thước**: chưa đo. Ước lượng vài chục KB JSON. Đo bằng `JSON.stringify` trong `_tools` trước khi chọn gửi full state mỗi action. Nếu lớn hơn 64 KB thì gửi delta (tiles, players, events, log mới), giữ `resync` làm đường lui.

---

## 9. Thông tin ẩn và lọc trạng thái (`src/net/redact.ts`)

| Trường | Rủi ro | Quy tắc cho ghế `s` |
|---|---|---|
| `tiles[i].stance` | Lộ thế trận phòng thủ (sương mù, do thám) | Ô của người khác: thay bằng `"shieldwall"`, trừ khi `pending.type === "siege"`, `pending.tile === i`, `pending.scouted !== null`: khi đó giữ giá trị thật. Ô của `s`: giữ nguyên. |
| `chanceDeck`, `communityDeck` | Lộ thứ tự bài kế tiếp | Thay bằng mảng 0 cùng độ dài. |
| `log` | Có thể tiết lộ (chưa kiểm) | Kiểm mọi dòng log có nhắc stance hoặc bài. Nếu có, lọc thêm. |
| `garrison` ô địch | Có công khai không (chưa xác nhận) | Đề xuất giữ hiển thị như bàn cờ hiện tại. Chốt với owner UI. |
| `events` kiểu `battle` | Đã chứa stance thật sau trận | Không lọc: trận đánh đã công khai. |

`redact` trả bản sao, không sửa state gốc. Host luôn giữ state đầy đủ để chạy engine và AI.

---

## 10. Kết nối lại, rời phòng, host rời

| Sự kiện | Hành vi |
|---|---|
| Client rớt trong sảnh | Ghế giữ 30 s (như trong ván). Vào lại bằng token thì lấy lại đúng ghế. Hết 30 s thì ghế trống. Client bấm "Rời phòng" thì ghế trống ngay. |
| Client rớt trong ván | Host đánh `connected:false`, giữ ghế 30 s. Trong 30 s, `hello{token}` nhận `welcome` và `start` (trạng thái đầy đủ). |
| Hết 30 s | Host đặt `players[seat].isAI = true`, gán personality theo ghế, thông báo "X đã rời, AI tiếp quản". Ván tiếp tục. Người đó vào lại sau bị `reject "started"` (v1, chưa có khán giả). |
| Client bấm "Rời phòng" trong ván | Hỏi xác nhận. Host chuyển AI ngay. |
| Host đóng hẳn ("Về menu") | Host gửi `roomClosed`. Client báo "Phòng đã đóng" ngay. |
| Host đóng tab, mất mạng, hoặc tải lại | Client chờ host quay lại 15 s (`hostBackMs`). Host tải lại và mở lại cùng mã thì client vào lại ghế. Hết 15 s: "Phòng đã đóng". Không có host migration (đã chấp nhận). |
| Host tab ngủ hoặc nền | Timer bị giãn. UI cảnh báo host giữ tab mở. `navigator.wakeLock` là tùy chọn. |

Token: host sinh 16 hex mỗi ghế người. Client lưu trong `sessionStorage` (không `localStorage`, để mất khi đóng tab).

---

## 10b. PeerJS (transport mặc định, `src/net/transports/peerjs.ts`)

- Broker công cộng `0.peerjs.com` chỉ làm tín hiệu. Dữ liệu đi qua WebRTC data channel theo mô hình sao: host ở giữa, khách chỉ nối tới host (khớp với giao thức host-quyết-định).
- Host mở `new Peer("lotrmm1-" + mã)`. Broker báo `unavailable-id` (mã trùng): `RoomIdTakenError`, `lobbyStore` thử mã khác, tối đa 5 lần.
- Khách mở `new Peer()` rồi `connect("lotrmm1-" + mã, { reliable, serialization: "raw" })`. Không có host: `peer-unavailable`, báo "Không tìm thấy phòng" trong vài giây, không đợi hết giờ.
- Vào phòng tối đa 12 s (`joinTimeoutMs`). Hết giờ: "Không vào được phòng", kèm nút Thử lại (cùng mã). Trong lúc chờ có nút Hủy.
- Khách không vào sảnh cho đến khi nhận `welcome` từ host. Nếu tin hello không tới host (chiều khách sang host bị chặn), khách gửi lại rồi báo lỗi khi hết giờ. Không có "sảnh ma".
- Khách tự gọi lại host mỗi 1,5 s khi kết nối rớt (`redial`), nên host tải lại vẫn gặp lại khách. Một lần gọi lại không mở được (host chưa lên, `peer-unavailable`) được gọi lại tiếp sau 1,5 s. Lưu ý: `close()` của PeerJS trên kết nối chưa mở không phát sự kiện `close`, nên bản đầu bị kẹt. Đã sửa.
- Host kiểm tra còn sống: mỗi ping (3 s) khách đáp `pong`. Ghế im lặng quá max(12 s, 4 lần ping) bị coi như rớt (vào thời gian ân hạn). Lý do: khi tab khách đóng, host đôi khi không nhận sự kiện đóng kết nối và ghế kẹt "đang kết nối" mãi. Khách không ghế nhưng vẫn gửi tin thì host gửi lại `hostHello`, khách gửi hello kèm token và lấy lại ghế.
- Khôi phục host: mỗi thay đổi (ghế, token, ván) được lưu vào sessionStorage của tab (`saveHostSnapshot`). Tải lại trang thì mở lại cùng mã, mở lại ghế và ván; khách lấy lại ghế bằng token. Nếu mã còn bị giữ hơn 20 s, hoặc dữ liệu hỏng, phòng đóng và màn "Phòng đã đóng" nêu lý do.
- Khách tải lại trang: tự vào lại đúng ghế bằng token đã lưu trong tab (màn tham gia điền sẵn mã và tự gửi).
- Chỉ tab giữ token mới lấy lại được ghế. Tab giữ token có thể lấy ghế đang được ghi "kết nối" từ kết nối cũ (tab đã tải lại trước khi host kịp thấy). Tab mới không có token không vào được ghế người khác.
- Dự phòng: `?net=trystero` (hoặc `localStorage["mm.net"] = "trystero"`).

**Kết quả đo** (Chrome thật qua Playwright, một máy, bản dev và bản production `vite preview` tại `/lotr-monopoly/`):

| Phép thử | Kết quả |
|---|---|
| Vào bằng mã gõ tay (N = 10, dev) | 10/10 thành công, trung vị 1819 ms |
| Vào bằng link `#join=` lạnh (N = 10, dev) | 10/10 thành công, trung vị 2603 ms (min 2516, max 3450) |
| Link lạnh, production (3 lần) | 3/3, khoảng 2,3 s |
| Link có hash ngay lần tải đầu (3 lần) | 3/3, khoảng 2,2 s |
| Link lộn xộn `#join=ab%20c-de` (3 lần) | 3/3, khoảng 2,2 s, không lỗi HTTP hay trang |
| Link tới mã không có phòng | Sau khoảng 3 s: "Không tìm thấy phòng", có nút Thử lại, không còn spinner |
| E2E hai khách và host, đủ 20 lượt (1 lần chạy đầy đủ, 24/24 kiểm tra) | Host tải lại trong sảnh: khách lấy lại ghế khoảng 2,4 s. Host tải lại giữa ván: khách lấy lại ghế khoảng 3 s, trạng thái khớp. Khách tải lại giữa ván: khoảng 3,5 s. Khách đóng tab: ghế thành AI sau khoảng 44 s. Host đóng: khách thấy "Phòng đã đóng" sau khoảng 11 s |
| Loopback (`scripts/net-loopback.ts`) | 11/11 |

Các con số là một lần chạy đầy đủ cho e2e và 10 lần cho đo tham gia, trên một máy, nên chỉ là ước lượng.

**Treo vô hạn trên trang công khai (chưa tái hiện)**: không tái hiện được. Trên bản production mới, link lạnh chỉ mất 2,2 đến 2,5 s, với cả PeerJS lẫn Trystero. Nguyên nhân khả dĩ nhất là bản cũ: màn tham gia hiện spinner "Đang tìm phòng" không có nút Hủy và không có giới hạn thời gian ngắn, nên khi relay Nostr của Trystero chậm hoặc không tới được thì người dùng chờ rất lâu. Bản này có giới hạn 12 s, nút Hủy, thông báo lỗi và nút Thử lại (mục 10b ở trên và `JoinRoom.tsx`).
- Cho giọng nói sau này: `currentTransportRoom()` (lobbyStore) trả về `TransportRoom`; với PeerJS, `room.peer` là `Peer` gốc (có thể dùng `peer.call`). Giọng nói đã cài, xem mục 10c.

---

## 10c. Giọng nói (voice chat): `voice.ts`, `voiceRoster.ts`, `voiceStore.ts`, `ui/VoiceControls.tsx`

**Phạm vi.** Chỉ chạy trên transport PeerJS (dùng `room.peer`). Với `?net=trystero` nút bị khóa và có lời giải thích. Chat chữ là việc khác, không nằm trong mục này.

**Kiến trúc.**
- Lưới đầy đủ (mesh) các cuộc gọi media PeerJS (`peer.call`) giữa những người đã vào voice, trên cùng đối tượng `Peer` và cùng cấu hình ICE của phòng (`ice.ts`). Tối đa 4 ghế, tức tối đa 6 cuộc gọi.
- Danh sách (roster) do host giữ: host biết PeerJS id của mọi ghế người và ai đã vào voice (host cũng tự tính phần của chính nó). Host gửi `voiceRoster {seats: [{seat, peerId, voice}]}` cho khách khi danh sách đổi và mỗi 4 s. Khách gửi `voice {on}` cho host khi bật hoặc tắt voice. Hai thông điệp đi trên kênh dữ liệu sẵn có, định nghĩa trong `voiceRoster.ts`. `protocol.ts`, `host.ts`, `client.ts` không đổi: host và khách bỏ qua thông điệp lạ, nên không đụng vào phần chat chữ.
- Quy tắc gọi: ghế thấp gọi ghế cao. Ghế cao chỉ trả lời cuộc gọi từ ghế thấp hơn mà danh sách ghi là đã vào voice. Cuộc gọi tới trước khi danh sách về được giữ tối đa 6 s rồi đóng. Cuộc gọi không được trả lời sau 8 s bị hủy và gọi lại sau 1,5 s. Vì vậy không bao giờ có hai cuộc gọi cho một cặp.
- Người chỉ nghe (không có micro): vào bằng "Chỉ nghe", hoặc tự vào lại sau khi tải lại trang. Người này gửi một track im lặng (từ `AudioContext`), nên vẫn có bộ gửi âm thanh trong mọi cuộc gọi và nghe được mọi người. Bật micro sau đó dùng `replaceTrack` trên cùng cuộc gọi, không gọi lại.
- Micro chỉ được xin khi người chơi bấm (vào voice có micro, hoặc bấm "Mic" khi đang chỉ nghe). Tắt micro là `track.enabled = false`: track không bị gỡ, cuộc gọi giữ nguyên. Nhấn-để-nói (phím V, giữ để nói) bỏ qua khi đang gõ trong ô nhập.
- Điếc: tắt `audio.muted` mọi âm thanh vào, chỉ trên máy này. Âm lượng và tắt tiếng từng người lưu theo ghế, trong bộ nhớ trang.
- Chỉ báo đang nói: `AnalyserNode` trên từng luồng, lấy mẫu mỗi 100 ms, ngưỡng RMS 0,02, giữ 600 ms. Store chỉ được ghi khi trạng thái đổi, nên React không render theo từng khung hình. Vòng sáng hiện trên thẻ người chơi (HUD) và trên ghế ở sảnh.
- Tự nối lại: người chơi tải lại trang sẽ vào lại phòng bằng token (như cũ). Nếu trước đó đã vào voice trong phòng đó, họ tự vào lại ở chế độ chỉ nghe, không mở micro. Khi một peer mất kết nối, các cuộc gọi tới nó đóng. Khi peer có id mới trong danh sách, cuộc gọi tới id mới được mở. Khi khách mất host, danh sách trống và mọi cuộc gọi đóng; host quay lại thì danh sách và các cuộc gọi trở lại.
- Dọn dẹp: rời voice (đóng cuộc gọi, dừng track, gỡ phần tử audio, đóng `AudioContext`), rời phòng, phòng đóng, và `pagehide` (tải lại hoặc đóng tab, giữ ý định vào lại sau khi tải).
- Lời báo lần đầu (một lần, lưu trong trình duyệt): voice nối trực tiếp giữa người chơi (WebRTC), nên địa chỉ IP có thể thấy được với những người trong phòng.

**Giới hạn (nói thẳng).**
- Không có TURN (ICE chỉ có STUN, như phần 12). NAT đối xứng hoặc tường lửa chặt sẽ không nối được, và giao diện chưa báo riêng lỗi này (cuộc gọi chỉ không bao giờ có luồng). Muốn chạy qua mọi NAT thì phải cấu hình `VITE_TURN_*` (xem phần 12).
- Host phải ở lại: host rời là voice mất, không có host migration (như phần 10). Khách chờ host quay lại.
- Tối đa 4 ghế, tức lưới tối đa 6 cuộc gọi. Mỗi người tải lên và tải về (N-1) luồng, đủ cho nhóm bạn bè.
- Lộ IP giữa người chơi: WebRTC kết nối trực tiếp, không qua máy chủ (lời báo nêu rõ điều này).
- Tắt micro vẫn gửi gói im lặng (số gói vẫn tăng), chỉ không còn tiếng.
- Chưa kiểm chứng trên mạng thật: mọi thử nghiệm chạy trên một máy, cùng mạng nội bộ, nên không chứng minh được việc vượt NAT.

**Kiểm thử.**
- `scripts/voice-roster-test.ts` (trong `npm test`): 11 kiểm tra. Gồm bộ kiểm tra thông điệp lỗi, dựng danh sách, quy tắc gọi trên mọi tổ hợp ghế (4⁴) và cờ tham gia (2⁴), có kiểm "mỗi cặp đúng một cuộc gọi", người chỉ nghe, rời voice, tải lại và vào lại, host tải lại.
- `_tools/voice-e2e.mjs` (Chrome thật, `--use-fake-device-for-media-stream`): 37 kiểm tra. Ba người vào voice, mọi cuộc gọi sống sau 1,7 s. Cả 6 luồng vào đều tăng về gói, byte và năng lượng âm thanh. Tắt micro của host làm năng lượng âm thanh ở khách về 0,00000 (trước đó 0,80666). Điếc, nhấn-để-nói V, người tải lại vào lại ở chế độ chỉ nghe và nghe được hai người kia, bật micro sau đó, rời voice, voice còn lại khi game bắt đầu, host đóng phòng thì mọi người được dọn sạch.
- `_tools/voice-fallback-e2e.mjs`: 6 kiểm tra. Trystero khóa nút và giải thích; micro bị từ chối cho thông báo tiếng Việt và "Vào chỉ nghe" vẫn vào được không cần micro.
- Ảnh kiểm tra: `_tools/voice-shots/` (sảnh và ván, 1440×810 và 390×844), đã xem để kiểm tra không chồng lên bàn, thanh hành động hay chat.

---

## 10d. Chat chữ (`protocol.ts` mục chat, `host.ts`, `client.ts`, `ui/ChatPanel.tsx`)

- Chat là công khai: không cần lọc theo người nhận. Host là nguồn duy nhất: khách gửi `chat {text}`, host kiểm tra rồi phát `chatMsg {msg}` tới mọi ghế (cả người gửi). Khách vừa vào hoặc vừa nối lại nhận `chatHistory` (tối đa 100 dòng) sau `welcome`.
- Kiểm tra ở host: bỏ ký tự điều khiển, ký tự vô hình và ký tự đảo chiều; gộp khoảng trắng; tối đa 300 ký tự; mỗi ghế 1 tin mỗi 700 ms và 20 tin mỗi phút. Tin thừa bị bỏ, người gửi nhận thông báo riêng "Bạn nhắn quá nhanh".
- Dòng hệ thống (kind `system`, chữ nghiêng): có người vào, rời, bị đuổi, AI tiếp quản ghế, chủ phòng quay lại sau khi tải lại.
- Host giữ 100 dòng gần nhất và lưu cùng ảnh chụp phòng (sessionStorage), nên tải lại trang chủ phòng vẫn còn lịch sử.
- Giao diện: sảnh có khung chat nhúng; trong ván là nút tròn góc dưới trái có huy hiệu số tin chưa đọc, bảng 300x260 và bong bóng 4 giây. Trên điện thoại bảng chat là tấm kéo cao tối đa 45% màn hình. Phím gõ trong ô chat không tới các phím tắt của ván (F, H, M, C, Esc).

## 10e. Đổi ứng dụng (app switching): `lifecycle.ts`, `session.ts`, `ui/NetStatus.tsx`

Vấn đề: khi người chơi chuyển sang ứng dụng khác, trình duyệt trên điện thoại đóng băng hoặc giãn timer của tab. Kết nối WebRTC và socket môi giới có thể đứt. Trước đây khách thấy phòng đóng gần như ngay.

Cơ chế (`src/net/lifecycle.ts`):
- Sự kiện: `visibilitychange`, `freeze`/`resume`, `pagehide`/`pageshow`, `online`/`offline`. Một lần quay lại (nhiều sự kiện gộp trong 300 ms) chỉ chạy một lần. Mỗi lần ẩn chỉ báo một lần.
- Khi ẩn: chủ phòng gửi `hostAway{closing:false}` tới khách; khách gửi `guestAway` tới chủ. Gửi là best effort: tab đóng băng có thể không gửi kịp.
- Khi `pagehide` (đóng tab, tải lại): chủ gửi `hostAway{closing:true}`. Khách giữ phòng `HOST_UNLOAD_MAX_MS`. Khách không gửi `guestAway` và pagehide không tính là ẩn: tab khách đã đóng thì ghế không bị giữ 180 s, chỉ theo cửa sổ im lặng thường (grace 30 s rồi AI tiếp quản).
- Khi quay lại: transport nối lại socket môi giới với cùng id, khách quay số lại chủ, rồi gửi `hostBack` (chủ) hoặc `guestBack` và `hello` (khách). `hello` mang token, nên khách lấy lại đúng ghế nếu chủ đã bỏ ghế.
- Screen Wake Lock: chỉ khi có phòng trên thiết bị cảm ứng và trình duyệt hỗ trợ. Trình duyệt tự nhả khi ẩn, nên xin lại khi quay lại.
- Không dùng audio im lặng, không service worker, không cố giữ tab sống. Mục tiêu là làm việc quay lại nhanh và việc chờ êm.

Hằng số (`session.ts`):

| Hằng số | Giá trị | Ý nghĩa |
|---|---|---|
| `HOST_AWAY_NOTICE_MS` | 60 s | Khách thấy chip "Chủ phòng tạm rời đi, đang chờ… (còn Ns)". Ván chờ, không AI nào thay chủ. |
| `AWAY_MAX_MS` | 180 s | Phòng (phía khách) và ghế (phía chủ với khách đã báo `guestAway`) được giữ tối đa. Sau đó phòng đóng. |
| `HOST_UNLOAD_MAX_MS` | 15 s | Chủ báo đang đóng trang: khách giữ phòng tối đa 15 s. |
| `LINK_BACK_CHIP_MS` | 3 s | Chip "Đã kết nối lại." sau khi quay lại. |
| `hostSilentMs` | 10 s | Khách im lặng quá 10 s từ chủ thì coi là chủ đi vắng. |
| `livenessMs` | 12 s | Chủ coi khách im lặng là mất kết nối (trừ khi khách đã báo `guestAway`). |
| `retryMs` / `retryMaxMs` | 1,5 s / 8 s | Thử nối lại có lùi dần (backoff) theo thời gian thực. |

Trạng thái phía khách (`hostPhase` trong `lifecycle.ts`):
- `ok`: nghe thấy chủ gần đây.
- `away` (0 đến 60 s): chip có đếm ngược, ván chờ, không ai tiếp quản ghế.
- `lost` (60 s đến 180 s): banner "Mất kết nối, đang nối lại…" với "Thử lại" và "Rời phòng". Ghế vẫn giữ, tự thử nối lại.
- `closed` (sau 180 s, hoặc 15 s sau `hostAway{closing:true}`): phòng đóng.

Thông điệp mới (`protocol.ts`):
- chủ → khách: `hostAway{closing}`, `hostBack`.
- khách → chủ: `guestAway`, `guestBack`.
- Từ `hostAway` đến khi có `hostBack` hoặc `hello` mới, chỉ `hostBack` xóa trạng thái đi vắng. Ping không xóa, vì chủ đang rời đi vẫn có thể trả lời thêm một lúc.

Phía chủ: một khách đã báo `guestAway` giữ ghế đến hết cửa sổ đi vắng (`guestAwayMaxMs`, 180 s), rồi mới áp dụng grace 30 s như bình thường. Khách chỉ bị coi là mất khi đã im lặng quá cửa sổ đó. Bảng sảnh chủ hiện chip "đang rời đi" (60 s đầu) rồi "mất kết nối, vẫn giữ ghế".

Giới hạn đã biết:
- iOS Safari đóng băng tab nền trong vài giây. Chỉ các lần chuyển app ngắn mới phục hồi trọn vẹn. Lâu hơn, phòng và ghế vẫn còn trong cửa sổ, nhưng kết nối WebRTC có thể phải dựng lại.
- Chủ phòng không có người thay. Nếu tab chủ bị đóng thật, phòng đóng. Không có chuyển quyền chủ phòng (đã chấp nhận, như mục 10).
- Gói `hostAway{closing:true}` gửi trong `pagehide` là best effort. Nếu trình duyệt huỷ trước khi gói ra khỏi máy, khách chỉ biết khi cửa sổ im lặng hết hạn (đo được: khách đóng trong khoảng 15,5 s).

Kiểm thử:
- `scripts/net-lifecycle-test.ts` (`npm test`): logic thuần (backoff, phase, giữ ghế, liveness), sự kiện trang giả, thông điệp, và luồng chủ/khách trên transport loopback. Không cần trình duyệt.
- `_tools/net-lifecycle-e2e.mjs`: ba đến bốn tab Chrome thật trên DEV server. Mô phỏng đi nền: tab được báo ẩn (visibility + `visibilitychange`, đường đi thật của lifecycle), rồi bị tắt tiếng bằng DEV hook `__mmNet.dev.mute(true)` (không lưu lượng peer ra vào, không ping của chủ). Quay lại thì bỏ tắt tiếng và báo hiện lại. Đây là xấp xỉ, không phải đóng băng thật: đóng băng thật còn dừng timer và đóng socket.
- Kết quả (Chrome headless, DEV server): `net-lifecycle-e2e` ONLY=a 9/9 (30 s đi vắng: không bao giờ `lost`, chip đếm ngược, cả hai khách quay lại trong 9 ms đến hết, cùng ghế, chat hai chiều); ONLY=b 7/7 (45 s giữa ván: không `lost`, không AI thay ghế, ván tiếp tục turn 1 -> 3); ONLY=c 9/9 (75 s, ba khách: `lost` sau 61 s, banner có nút bấm được ở 390x844, 844x390, 1440x810); ONLY=d/e 5/5 (30 s khách đi vắng giữ ghế; chủ rời: khách thấy phòng đóng sau 315 ms).
- `net-e2e.mjs` TURNS=6: 24/24 (khách tab đóng: AI tiếp quản sau 42 s; chủ tab đóng: phòng đóng sau 15,5 s).
- Chưa thử trên điện thoại thật, chưa thử iOS Safari. Đóng băng thật (dừng timer, đóng socket) chưa được tái hiện.

## 11. Độ trễ và chống gian lận

- Nối trực tiếp thường dưới 100 ms; qua TURN cao hơn. Mục tiêu: xác nhận action trong 300 ms, quá thì hiện "đang chờ host".
- Client không cập nhật state lạc quan; chỉ đóng modal tạm. State đổi khi có `actionAck` và `state`.
- Host là người tin cậy tuyệt đối (giữ RNG và state đầy đủ). Không tránh được nếu không có server; chấp nhận cho nhóm bạn bè.
- Client không đọc được thông tin ẩn (đã lọc), không đổi được xúc xắc, không đi ngoài lượt (kiểm ghế).

---

## 12. Cấu hình GitHub Pages

- `vite.config.ts` giữ `base: "/monopoly-3d/"`.
- Không dùng React Router. Điều hướng bằng hash (`#join=CODE`) hoặc không router.
- Pages là HTTPS, WebRTC chạy được. Localhost là secure context.
- TURN không hardcode. Biến build-time `VITE_TURN_URLS`, `VITE_TURN_USER`, `VITE_TURN_CRED` (nếu dùng, chúng nằm trong bundle công khai, ghi rõ điều này).
- ICE: STUN `stun.l.google.com:19302` và `stun1`, cộng TURN từ `VITE_TURN_*` (`src/net/ice.ts`). Trystero dùng cấu hình riêng của nó.

---

## 13. Kế hoạch kiểm thử

**Đơn vị và tích hợp (không trình duyệt)**: `node:test` + `tsx` (đã có, không thêm package). `LoopbackTransport` (bộ nhớ, hai đầu nối) để chạy host và client trong một tiến trình.
- Peer sai ghế bị `notYourTurn`.
- Redaction: với mọi ghế và chuỗi action ngẫu nhiên, không lộ stance hay thứ tự bài thật.
- `eventSeq` tăng đơn điệu, không tăng khi `events` rỗng.
- Kết nối lại trong 30 s nhận trạng thái đầy đủ; quá 30 s ghế thành AI và ván tiếp tục.
- Mã phòng: chuẩn hóa, không ký tự cấm, xử lý trùng.
- Thông điệp hỏng bị loại, không crash.

**Trình duyệt thật (`playwright-core` 1.66.0, Apache-2.0, cập nhật 2026-12-14, đã kiểm)**: cài trong `_tools/`, không thêm vào `package.json` nếu owner chưa đồng ý.
- Hai `browser.newContext()` trên cùng máy, `vite preview` đúng `base`. Host tạo phòng, client nhập mã, đi hết một lượt.
- Đo thời gian kết nối và tỉ lệ thành công qua 20 lần, cho Trystero và PeerJS.
- Kiểm FX: client có phát cinematic (dùng `window.__mm` trong DEV, hoặc đếm sự kiện).

---

## 14. THIẾT KẾ MENU CHÍNH

Mục tiêu: màn hình đầu đẹp, đúng không khí Trung Địa, dẫn vào các luồng mới. Tách từ `Setup.tsx`.

### 14.1 Nền 3D (`MenuScene.tsx`)
- Không dùng `Scene` đầy đủ, để giữ tải thấp. Tái dùng `SkyDome`, `SunGlow`, `Mountains` từ `src/world/environment.tsx`, `Fireflies` từ `src/world/particles.tsx`.
- Parallax: dãy núi trôi chậm ngang với tốc độ khác nhau.
- Trung tâm: **Nhẫn Một**, torus kim loại vàng (`MeshStandardMaterial`, metalness 1, roughness 0.25) xoay chậm quanh trục Y, đặt trên bệ đá nhỏ.
- Chữ khắc trên nhẫn: `CanvasTexture` dán lên vòng, chữ ngoài và khắc màu cam đỏ khi nhẫn "nóng". Shader fresnel tạo viền sáng. Không tải texture ngoài.
- Tàn lửa cam bay chậm lên, tái dùng hệ particles.
- Camera: quỹ đạo sin nhỏ quanh nhẫn, không dùng OrbitControls.
- Hiệu năng: chạy khi tab hiển thị (`visibilitychange`), giới hạn 30 FPS, theo `useQuality()` (low tắt bloom). `prefers-reduced-motion`: dừng xoay và tàn lửa.
- Lớp phủ: gradient tối ở đáy; viền parchment (`Corners`, `RuneDivider` từ `src/ui/Ornaments.tsx`).

### 14.2 Logo và chữ
- Tiêu đề: Cinzel Decorative 700 (đã nạp trong `main.tsx`), chữ hoa, khoảng chữ 0.12em, gradient vàng ánh kim bằng `background-clip: text`.
- Phụ đề: Cinzel 400, màu parchment nhạt. Mô tả ngắn: Crimson Text.
- Thứ tự: logo, phụ đề, `RuneDivider`, nút.

### 14.3 Nút (parchment và vàng)
1. **Tạo phòng** (primary, vàng): sang sảnh, ghế 0 là host.
2. **Tham gia phòng**: mở ô nhập mã (mục 15.3).
3. **Chơi một mình** (vs AI): luồng `newGame` hiện tại, không đổi.
4. **Tiếp tục ván**: chỉ khi `hasSave`, gọi `continueGame`. Chỉ cho ván một người.
5. **Cài đặt**: `SettingsModal` hiện có.
6. **Hướng dẫn**: `RulesModal` hiện có.
7. **Ghi công**: modal ngắn (MIT của bản gốc, LICENSE). Không có "Thoát" vì đây là web.

Trạng thái: hover có viền sáng 1 px, nhô 2 px (gsap 180 ms `power2.out`). Focus bàn phím: viền vàng 2 px, mũi tên lên/xuống và Enter. Disabled: xám, không phản hồi.

### 14.4 Điều hướng
- Trạng thái `view: "menu" | "create" | "join" | "lobby" | "game"` trong `src/ui/menuState.ts`. Không dùng router.
- `#join=CODE` mở thẳng màn nhập với mã điền sẵn.

---

## 15. Sảnh, nhập mã, animation và âm thanh

### 15.1 Bố cục sảnh (1440x810)
```
┌──────────────────────────────────────────────────────────────┐
│ [← Rời]   PHÒNG  K7Q-X2   [Sao chép mã] [Sao chép link]     │
├──────────────────────────────────┬───────────────────────────┤
│ GHẾ 0  ★ Host (Bạn)       ✓     │ CHỦNG TỘC của bạn          │
│ GHẾ 1  [AI · Warrior · Vừa]     │ [Hobbit][Elf][Dwarf]       │
│ GHẾ 2  Đang chờ...  [AI] [X]    │ [Wizard][Orc]              │
│ GHẾ 3  Đang chờ...  [AI] [X]    │ Tính cách AI & độ khó      │
├──────────────────────────────────┴───────────────────────────┤
│ ● Trystero 120 ms      [Sẵn sàng]     [Bắt đầu]             │
└──────────────────────────────────────────────────────────────┘
```
- Điện thoại (dưới 640 px): ghế xếp dọc, chủng tộc là hàng cuộn ngang. Gutter 16 px, không cuộn ngang trang.
- Thẻ ghế: tên, chủng tộc, trạng thái (sẵn sàng, đang nối, đang chờ, AI). Host có `X` (đuổi) và menu AI.
- Chỉ host thấy "Bắt đầu" và điều khiển ghế. Nút bị khóa tới khi đủ điều kiện, kèm lý do ("Cần ít nhất 2 người chơi").

### 15.3 Nhập mã (`JoinCodeInput`)
- Năm ô, focus tự nhảy sang ô kế. `autoCapitalize="characters"`, `autoComplete="off"`, `spellCheck={false}`.
- Dán `K7Q-X2` hoặc `k7qx2`: chuẩn hóa mục 4, điền đủ 5 ô.
- Gõ ký tự cấm: ô rung nhẹ, dòng "Mã không có ký tự này, thử ký tự khác."
- Đủ 5 ký tự hợp lệ: tự gửi, hiện spinner. Không cần bấm nút.
- Lỗi: không tìm thấy (sau 8 s), phòng đầy, ván đã bắt đầu, lệch phiên bản, mất kết nối. Mỗi lỗi một dòng tiếng Việt cụ thể.
- Nút "Dán mã" dùng `navigator.clipboard.readText()`, bắt lỗi im lặng.

### 15.4 Animation và âm thanh
- Menu sang sảnh: fade và nội suy camera 600 ms (gsap timeline).
- Bấm "Tạo phòng": nhẫn sáng thêm, chữ khắc nhịp 1,2 s, một lần.
- Ghế người vào: viền thẻ quét sáng (CSS keyframe 500 ms) kèm chuông nhỏ.
- Bắt đầu ván: flash vàng 400 ms, hoặc cinematic ngắn nếu có sẵn.
- Âm thanh: `src/fx/sound.ts` (WebAudio tổng hợp, không mp3). Ba âm: click, chuông vào phòng, hum nhẫn (rất nhỏ). Tôn trọng `muted` và `prefs.music`. Không phát trước tương tác đầu tiên (autoplay).

---

## 16. Thành phần và quyền sở hữu file

Đề xuất, chưa phân công. Mỗi agent chỉ sửa file thuộc phần mình.

| File | Trạng thái | Owner đề xuất | Vai trò |
|---|---|---|---|
| `src/net/transport.ts` | MỚI | net | Interface `Transport` (open, send, broadcast, onMessage, onPeerLeave, close) |
| `src/net/transports/trystero.ts` | MỚI | net | Trystero nostr (chính) |
| `src/net/transports/peerjs.ts` | MỚI | net | PeerJS (dự phòng) |
| `src/net/transports/loopback.ts` | MỚI | net | Bộ nhớ cho test |
| `src/net/protocol.ts` | MỚI | net | Kiểu thông điệp, guard, giới hạn |
| `src/net/code.ts` | MỚI | net | Sinh và chuẩn hóa mã |
| `src/net/redact.ts` | MỚI | net | `redact(state, seat)` |
| `src/net/host.ts` | MỚI | net | Lobby, start, action, state, reconnect, AI tiếp quản |
| `src/net/client.ts` | MỚI | net | Join, action chờ ack, resync, timeout host |
| `src/net/*.test.ts` | MỚI | net | `node:test` |
| `src/store.ts` | SỬA | owner store | `mode`, tắt autosave khi mạng, RNG host cho `dispatch`, không `scheduleAI` trên client |
| `src/game/ai.ts` | SỬA nhỏ | owner engine | Export `actorOf` |
| `src/ui/MainMenu.tsx` | MỚI (tách từ Setup) | UI menu | Menu chính |
| `src/ui/Setup.tsx` | SỬA | UI menu | Giữ "Chơi một mình", chuyển phần còn lại sang MainMenu |
| `src/ui/Lobby.tsx` | MỚI | UI menu | Sảnh |
| `src/ui/SeatCard.tsx` | MỚI | UI menu | Thẻ ghế |
| `src/ui/RacePicker.tsx` | MỚI | UI menu | Chọn chủng tộc (dùng `PIECE_INFO`) |
| `src/ui/JoinCodeInput.tsx` | MỚI | UI menu | Ô nhập mã |
| `src/ui/menu.css` | MỚI | UI menu | Kiểu menu, sảnh, responsive |
| `src/ui/menuState.ts` | MỚI | UI menu | Trạng thái view |
| `src/components/MenuScene.tsx` | MỚI | 3D menu | Canvas nền |
| `src/components/OneRing.tsx` | MỚI | 3D menu | Nhẫn và shader khắc chữ |
| `src/App.tsx` | SỬA | owner App | Chọn màn hình theo `menuState` |
| `src/ui/Hud.tsx`, `src/ui/Modals.tsx` | SỬA | owner HUD | Khóa nút khi không phải ghế của mình (`canAct`) |

**REQUESTS cho owner**
- Engine: export `actorOf` từ `src/game/ai.ts`.
- Store: thêm `mode: "local" | "host" | "client"`; tắt `writeSave`/`removeStored` khi không phải local; cho phép truyền RNG vào `dispatch`; không chạy `scheduleAI` trên client; thêm `applyRemote(game, events, eventSeq)`.
- HUD/Modals: nhận `myPlayerId`, khóa nút khi `current`, `pending` hoặc `trade` không thuộc mình.

---

## 17. Nhiệm vụ triển khai (theo thứ tự)

1. Đo chất lượng tín hiệu Trystero nostr và PeerJS bằng hai context Playwright trong `_tools/`. Chốt chính/dự phòng theo số liệu.
2. Đo kích thước state bằng `JSON.stringify` sau 50 action ngẫu nhiên. Chốt full state hay delta.
3. `src/net/*` (mục 16) với loopback trước, mạng thật sau.
4. Áp REQUESTS vào store, engine, HUD.
5. Sảnh và nhập mã (Lobby, SeatCard, RacePicker, JoinCodeInput, menu.css).
6. MainMenu và MenuScene (tách từ Setup, thêm nhẫn).
7. Kiểm thử trình duyệt hai context, luồng đầy đủ, FX.
8. Hồi quy `npm run build` và chế độ một người.

---

## 18. Rủi ro và điều chưa kiểm chứng

**Rủi ro**
- Relay Nostr công cộng có thể chậm hoặc bị chặn. Giảm thiểu: dự phòng PeerJS, hoặc MQTT cùng API.
- Không TURN thì một phần cặp không nối được. Giảm thiểu: TURN tùy chọn, thông báo lỗi rõ.
- Host là điểm yếu duy nhất: host rớt là hết phòng. Đã chấp nhận.

**Chưa kiểm chứng trong phiên này**
- API chi tiết `trystero` (`makeAction`, cách truyền TURN qua `rtcConfig`/`relayUrls`): README không nêu rõ, cần xem API reference khi cài.
- Giới hạn tốc độ và độ tin cậy của `0.peerjs.com`: trang docs không nêu; không có SLA được công bố.
- Tỉ lệ kết nối 80–90%: con số tham khảo, chưa đo.
- STUN/TURN công cộng còn hoạt động: chưa kiểm.
- Kích thước gzip của `trystero` và `peerjs`: chưa đo, chỉ có kích thước unpacked từ npm.
- Gói miễn phí hiện nay của Cloudflare, Supabase, Firebase: chưa kiểm; đã loại theo ràng buộc không backend.
- Garrison địch có hiển thị công khai không: owner UI cần xác nhận.
- Log engine có tiết lộ stance hoặc thứ tự bài không: kiểm khi triển khai.
