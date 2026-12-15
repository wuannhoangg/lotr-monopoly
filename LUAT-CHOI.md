# TRUNG ĐỊA TỶ PHÚ — LUẬT CHƠI CHI TIẾT

Trung Địa Tỷ Phú giữ bộ khung của cờ tỷ phú (40 ô, xúc xắc, mua đất, thuê, xây dựng, ngục, thẻ bài, phá sản) và thêm vào đó một **hệ thống chiến tranh** lấy cảm hứng từ Chúa tể những chiếc nhẫn: đội hình, khắc chế, anh hùng và đại chiêu, phép thuật tốn vàng, Nazgûl săn người giữ Nhẫn, và một cách thắng khác là **hủy Nhẫn ở núi Orodruin**.

> Mọi con số trong tài liệu này lấy từ `src/game/balance.ts`, `board.ts`, `units.ts` ở thời điểm viết. Nếu bạn chỉnh cân bằng, hãy cập nhật lại tài liệu.

---

## Mục lục
1. [Mục tiêu và cách thắng](#1-mục-tiêu-và-cách-thắng)
2. [Chuẩn bị ván chơi](#2-chuẩn-bị-ván-chơi)
3. [Một lượt chơi](#3-một-lượt-chơi)
4. [Bàn cờ và các loại ô](#4-bàn-cờ-và-các-loại-ô)
5. [Mua đất, đấu giá, tiền thuê](#5-mua-đất-đấu-giá-tiền-thuê)
6. [Xây thành lũy, thế chấp, giao dịch](#6-xây-thành-lũy-thế-chấp-giao-dịch)
7. [Hầm ngục Dol Guldur](#7-hầm-ngục-dol-guldur)
8. [Thẻ bài](#8-thẻ-bài)
9. [Phá sản](#9-phá-sản)
10. [Chiến tranh: quân đội](#10-chiến-tranh-quân-đội)
11. [Bảo hộ ô đất mới](#11-bảo-hộ-ô-đất-mới)
12. [Công thành: thuê hay xâm lược](#12-công-thành-thuê-hay-xâm-lược)
13. [Trận đánh](#13-trận-đánh)
14. [Anh hùng và đại chiêu](#14-anh-hùng-và-đại-chiêu)
15. [Phép thuật](#15-phép-thuật)
16. [Chiếc Nhẫn, Nazgûl và Orodruin](#16-chiếc-nhẫn-nazgûl-và-orodruin)
17. [Buff, sự kiện thế giới và Game Master](#17-buff-sự-kiện-thế-giới-và-game-master)
18. [Chủng tộc và nội tại](#18-chủng-tộc-và-nội-tại)
19. [AI: tính cách và độ khó](#19-ai-tính-cách-và-độ-khó)
20. [Phím tắt và điều khiển](#20-phím-tắt-và-điều-khiển)
21. [Mẹo chơi](#21-mẹo-chơi)
22. [Bảng tra nhanh](#22-bảng-tra-nhanh)

---

## 1. Mục tiêu và cách thắng

Có **hai cách thắng**:

1. **Người cuối cùng còn lại.** Mọi đối thủ đều phá sản.
2. **Hủy Nhẫn.** Người giữ Chiếc Nhẫn Duy Nhất đứng ở ô **Gorgoroth** (núi Orodruin, ô số 34) có thể bắt đầu nhiệm vụ hủy Nhẫn. Nếu giữ được Nhẫn qua **3 vòng** liên tiếp, người đó thắng ngay (xem [mục 16](#16-chiếc-nhẫn-nazgûl-và-orodruin)).

Ván chơi kết thúc khi có người thắng. Nếu chơi một mình, bạn có thể tiếp tục ván đã lưu từ màn hình chính; ván nhiều người trong phòng thì không lưu.

## 2. Chuẩn bị ván chơi

- **Số người:** 2–4 người chơi. Chỗ trống có thể do AI chơi (xem [mục 19](#19-ai-tính-cách-và-độ-khó)).
- **Tiền khởi đầu:** mỗi người **1.500 vàng**.
- **Chủng tộc:** mỗi người chọn một trong 5 chủng tộc (Hobbit, Elf, Người Lùn, Pháp sư, Orc). Chủng tộc quyết định quân cờ, **nội tại** và **đại chiêu** (xem [mục 18](#18-chủng-tộc-và-nội-tại)).
- **Anh hùng:** quân cờ của bạn đồng thời là **anh hùng** của bạn. Anh hùng mang theo **đạo quân (đạo quân)** và là người đứng ra chiêu mộ quân, đặt thế trận.
- Mọi người xuất phát tại ô 0 (**Bag End – Khởi hành**).

## 3. Một lượt chơi

1. **Đầu lượt:** các hiệu ứng tự động được áp dụng theo thứ tự: nộp thuế bệnh dịch nếu có, trừ một lượt của mỗi buff, người giữ Nhẫn nộp **20 vàng ăn mòn** (Hobbit chỉ nộp một nửa; nhiệm vụ hủy Nhẫn nhân đôi mức này), và áp dụng nội tại theo vòng của chủng tộc.
2. **Gieo xúc xắc** (2 viên) và di chuyển theo tổng. Nếu ra **đôi**, bạn được gieo thêm một lần sau khi xong lượt; **đôi lần thứ ba liên tiếp** thì bị đưa vào ngục.
3. **Xử lý ô đáp xuống** (mục 4). Tùy ô, bạn có thể phải mua hoặc đấu giá, trả thuê, rút thẻ, nộp thuế, hoặc đối mặt với quyết định công thành.
4. **Giai đoạn hành động:** bạn làm bất cứ việc gì được phép, theo thứ tự tùy ý, rồi bấm **Kết thúc lượt**:
   - xây hoặc bán thành lũy, thế chấp, chuộc lại, giao dịch;
   - nếu anh hùng đang đứng trên **ô của chính bạn**: chiêu mộ quân, đổi thế trận;
   - niệm một phép thuật (mỗi lượt một phép, tốn vàng; xem mục 15);
   - dùng đại chiêu của anh hùng nếu sẵn sàng.
5. Qua ô **Khởi hành** (hoặc đáp xuống nó) nhận **200 vàng** lương. Buff Lễ hội nhân thu nhập này 1,5 lần.

**Chuyển vòng:** mỗi khi lượt quay về người chơi đầu tiên, một "vòng" mới bắt đầu. Khi sang vòng mới: Nazgûl di chuyển, các ô đang được bảo hộ giảm 1 vòng, phép đang hồi và đại chiêu đang hồi giảm 1 vòng, đồn trú mỗi ô được bổ sung dân quân, sự kiện thế giới đếm ngược, và Game Master xem xét can thiệp.

## 4. Bàn cờ và các loại ô

Bàn cờ 40 ô theo vòng tròn, mỗi cạnh mang một vùng đất của Trung Địa.

| Loại ô | Ô số | Tác dụng |
|---|---|---|
| **Khởi hành** (Bag End) | 0 | Qua hoặc đáp xuống: nhận 200 vàng. |
| **Đất thường** (22 ô, 8 vùng màu) | nhiều ô | Mua, thu thuê, xây thành lũy, đóng quân. |
| **Bến cảng/Cổng** (4 ô: Grey Havens, Argonath, Bree Gate, Black Gate) | 5, 15, 25, 35 | Giá 200. Thuê = 25 × 2^(số ô loại này bạn sở hữu − 1): 25 / 50 / 100 / 200. |
| **Công trình đặc biệt** (2 ô: Lò rèn Mithril, Suối Ent) | 12, 28 | Giá 150. Thuê = **4 ×** tổng xúc xắc, hoặc **10 ×** nếu bạn có cả hai ô. |
| **Quả cầu Palantír** (Cơ hội) | 7, 22, 36 | Rút một thẻ Palantír. |
| **Cuộn thư Gandalf** (Cộng đồng) | 2, 17, 33 | Rút một thẻ Gandalf. |
| **Cống nạp Sauron** | 4 | Nộp thuế: 200 vàng + 4 vàng mỗi cấp công trình bạn sở hữu (xem [Thuế theo công trình](#thuế-theo-công-trình)). |
| **Thuế Cổng Đen** | 38 | Nộp thuế: 100 vàng + 4 vàng mỗi cấp công trình bạn sở hữu. |
| **Hầm ngục Dol Guldur** | 10 | Chỉ đi qua/thăm: không có hiệu lực. Đây cũng là nơi giam người bị bắt. |
| **Quán Ngựa Tung Vó** | 20 | Ô nghỉ, không có hiệu lực. |
| **Con Mắt Sauron** | 30 | **Bị bắt vào ngục ngay.** Nếu đang giữ Nhẫn, bạn còn mất Nhẫn. |

### Tám vùng đất (nhóm màu)

| Vùng | Ô | Giá | Chiêu mộ được (xem mục 10) |
|---|---|---|---|
| Xứ Shire | Hobbiton, Bywater | 60 | Hobbit cầm ná, Dân quân Shire |
| Vùng Eriador | Bree, Weathertop, Trollshaws | 100–120 | Kiểm lâm, Lính canh Bree |
| Vương quốc Elf | Rivendell, Lothlórien, Woodland Realm | 140–160 | Cung thủ Elf, Kiếm sĩ Elf |
| Thành Người Lùn | Moria, Iron Hills, Erebor | 180–200 | Rìu thủ Người Lùn, Máy bắn đá |
| Xứ Rohan | Edoras, Fangorn, Helm's Deep | 220–240 | Kỵ sĩ Rohirrim, Giáo binh Rohan |
| Gondor | Osgiliath, Pelargir, Dol Amroth | 260–280 | Lính tháp, Cung thủ, Hiệp sĩ Gondor |
| Đất Mordor | Minas Morgul, Cirith Ungol, Gorgoroth | 300–320 | Orc chiến binh, Kỵ sĩ Warg, Troll công thành |
| Thành Trì Vĩnh Cửu | Minas Tirith, Barad-dûr | 350–400 | Cận vệ vương, Voi Mûmak |

### Thuế theo công trình

Thuế tăng theo số công trình bạn đang có:

> **Thuế = mức gốc + 4 vàng × số cấp công trình bạn sở hữu**

- Đếm **mọi cấp công trình** trên các ô đất thường của bạn. Thành lũy (cấp 5) tính **5 cấp**.
- Phần cộng thêm từ công trình tối đa **160 vàng** (đạt mức này ở 40 cấp).
- Áp dụng cho hai ô thuế: Cống nạp Sauron (gốc 200) và Thuế Cổng Đen (gốc 100).
- Thẻ thuế (mục 8) dùng cùng cách tính nhưng với mức riêng mỗi cấp: **Chiến tranh tàn phá** nộp 20 vàng gốc + 20 vàng mỗi cấp; **Thẩm định thành lũy cuối năm** nộp 30 vàng mỗi cấp, không có mức gốc. Phần cộng thêm của thẻ cũng tối đa 160 vàng.

**Ví dụ:** bạn đáp xuống Cống nạp Sauron. Bạn có một ô thành lũy (5 cấp) và một ô hai cấp, tổng **7 cấp**. Phần cộng thêm là 4 × 7 = 28, bạn nộp **200 + 28 = 228 vàng**. Nếu bạn có 45 cấp, phần cộng thêm chỉ tính 160, tổng là **360 vàng**.

## 5. Mua đất, đấu giá, tiền thuê

**Mua.** Khi bạn đáp xuống một ô chưa có chủ (đất, bến cảng, công trình), bạn có thể mua bằng giá niêm yết. Mua được kích hoạt **bảo hộ** (mục 11).

**Đấu giá.** Nếu bạn từ chối mua, ô được đưa ra đấu giá cho mọi người còn lại. Mỗi lần ra giá tăng ít nhất **10 vàng**. Người ra giá cao nhất khi những người khác bỏ cuộc sẽ nhận ô. Ô đấu giá cũng được bảo hộ.

**Tiền thuê.** Đáp xuống ô có chủ (không thế chấp), bạn phải trả thuê, trừ khi bạn chọn **xâm lược** (mục 12) hoặc ô đang được bảo hộ (khi đó bắt buộc trả thuê).

- Ô đất thường: thuê theo số công trình (0–5) ghi trên mỗi ô. Nếu chủ sở hữu **đủ cả nhóm màu** và chưa xây gì, thuê cơ bản **nhân đôi**.
- Bến cảng: xem bảng ở mục 4.
- Công trình đặc biệt: xem bảng ở mục 4.
- **Người giữ Nhẫn chỉ trả một nửa tiền thuê** (làm tròn lên).
- Sự kiện thế giới và buff có thể thay đổi mức thuê (mục 17).

## 6. Xây thành lũy, thế chấp, giao dịch

### Thành lũy (xây dựng)
- Cần sở hữu **đủ cả nhóm màu**, không ô nào trong nhóm đang thế chấp.
- **Xây đều tay:** chỉ được xây ô có ít công trình nhất trong nhóm.
- Mỗi ô tối đa **5 cấp**: cấp 1–4 là tiền đồn, cấp 5 là **thành lũy** (tương đương khách sạn).
- Mỗi cấp tăng **tiền thuê** theo bảng của ô, tăng **sức phòng thủ** thêm 15%/cấp (mục 13) và tăng **sức chứa đồn trú** thêm 4 quân/cấp (mục 10).
- Chi phí mỗi cấp = giá xây của ô (50 / 100 / 150 / 200 vàng tùy vùng). **Người Lùn được giảm 20%.**
- **Bán** công trình thu lại **một nửa** giá xây, và cũng phải bán đều.

### Thế chấp
- Thế chấp một ô nhận ngay **một nửa giá mua**. Ô thế chấp không thu thuê và **không thể bị xâm lược**.
- Chuộc lại tốn **110% giá trị thế chấp** (làm tròn lên 10).
- Muốn thế chấp, ô phải không còn công trình (hãy bán công trình trước).

### Giao dịch
Bạn đề nghị trao đổi với người khác: tiền, ô đất, thẻ thoát ngục. Đối phương chấp nhận hoặc từ chối. Khi một ô được trao đổi, **đồn trú, thế trận và số vòng bảo hộ còn lại đi theo ô**. Đề nghị không còn hợp lệ khi bạn chấp nhận (ví dụ ô đã bị thế chấp, tiền không đủ) sẽ tự bị hủy.

## 7. Hầm ngục Dol Guldur

Bạn vào ngục khi: đáp xuống **Con Mắt Sauron** (ô 30), rút thẻ "bị bắt", hoặc tung **đôi 3 lần liên tiếp**.

Ở trong ngục, mỗi lượt bạn có thể:
- tung xúc xắc, nếu ra **đôi** thì thoát ngay và đi theo số vừa tung;
- nộp phạt **50 vàng** rồi tung xúc xắc;
- dùng **thẻ thoát ngục** (Hobbit khởi đầu có sẵn 1 thẻ).

Sau **3 lượt** không ra được, bạn **bắt buộc nộp 50 vàng** và đi. Người trong ngục vẫn thu tiền thuê ô của mình bình thường.

## 8. Thẻ bài

Hai bộ thẻ xáo ngẫu nhiên:

- **Quả cầu Palantír (Cơ hội):** dịch chuyển đến một ô (Bag End, Barad-dûr, Cirith Ungol, Grey Havens, Hobbiton), lùi 3 ô, bị bắt vào ngục, nhận thẻ thoát ngục, **Chiến tranh tàn phá** (thuế theo công trình, mục 4), nhận hoặc trả tiền, tặng mỗi người chơi 50 vàng, các thẻ buff, và thẻ **Chiếc Nhẫn Duy Nhất lộ diện** (nhặt Nhẫn nếu chưa ai giữ, hoặc cướp từ người đang giữ).
- **Cuộn thư Gandalf (Cộng đồng):** nhận hoặc trả tiền (thường 10–200 vàng), thu tiền sinh nhật từ mọi người (10 vàng mỗi người), **Thẩm định thành lũy cuối năm** (thuế theo công trình, mục 4), thẻ thoát ngục, bị bắt vào ngục, về Khởi hành nhận 200, và các thẻ buff hoặc sự kiện thế giới (Lễ hội, Che chở, Chiến mã, Vàng nguyền, Mùa gặt).

Thẻ buff kéo dài **3 lượt** của người rút (xem mục 17).

## 9. Phá sản

Khi bạn không đủ tiền để trả một khoản nợ, trò chơi cho bạn **cơ hội tự xoay xở**: bán thành lũy, thế chấp ô, trao đổi. Nếu đủ tiền thì nợ tự được thanh toán. Nếu không thể, bạn **phá sản**:

- Bạn rời cuộc chơi. Đạo quân bị giải tán, mọi buff biến mất.
- **Trả nợ cho một người chơi:** người đó nhận hết **số tiền còn lại và các ô của bạn** (giữ nguyên trạng thái thế chấp và bảo hộ còn lại). Công trình bị phá sạch và đồn trú mất, nên họ nhận ô trống.
- **Nợ cho Ngân hàng** (thuế, thẻ phạt): các ô trở về trạng thái chưa có chủ và có thể mua lại.
- Nếu bạn đang giữ **Nhẫn**, Nhẫn rơi ra.
- Khi chỉ còn một người, người đó thắng.

## 10. Chiến tranh: quân đội

### Năm lớp quân và khắc chế

| Lớp | Sức mạnh gốc | Đặc điểm |
|---|---|---|
| **Bộ binh** | 5 | Khắc cung thủ và máy công thành, yếu trước giáo. |
| **Giáo** | 5 | Khắc kỵ binh mạnh nhất, yếu trước cung thủ. |
| **Cung thủ** | 6 | Khắc giáo, yếu trước kỵ binh. |
| **Kỵ binh** | 8 | Khắc cung thủ mạnh nhất và máy công thành, rất yếu trước giáo. |
| **Công thành** | 10 | Gây sát thương thấp lên mọi quân (×0.6) nhưng **bỏ qua một nửa phòng thủ của thành lũy**. |

Quân tinh nhuệ (elite) có sức mạnh ×1.5, quân nặng (heavy) ×1.3.

**Hệ số sát thương khi lớp tấn công đánh lớp phòng thủ:**

| Tấn công ↓ / Phòng thủ → | Bộ binh | Giáo | Cung thủ | Kỵ binh | Công thành |
|---|---|---|---|---|---|
| Bộ binh | 1 | 0,75 | **1,5** | 1 | **1,5** |
| Giáo | 1 | 1 | 0,75 | **1,75** | 1 |
| Cung thủ | 1 | **1,5** | 1 | 0,75 | 1 |
| Kỵ binh | 1 | 0,5 | **1,75** | 1 | **1,5** |
| Công thành | 0,6 | 0,6 | 0,6 | 0,6 | 0,6 |

Không có lớp nào thắng tất cả các lớp khác. Khi trận đánh diễn ra, hệ số này được tính bằng mức trung bình theo số lượng từng loại quân đối thủ.

### Danh sách quân theo vùng

| Vùng | Quân | Lớp | Sức mạnh | Giá |
|---|---|---|---|---|
| Shire | Hobbit cầm ná | Cung thủ | 6 | 30 |
| Shire | Dân quân Shire | Bộ binh | 5 | 25 |
| Eriador | Kiểm lâm | Cung thủ | 6 | 30 |
| Eriador | Lính canh Bree | Giáo | 5 | 25 |
| Elf | Cung thủ Elf *(tinh nhuệ)* | Cung thủ | 9 | 45 |
| Elf | Kiếm sĩ Elf *(tinh nhuệ)* | Bộ binh | 7,5 | 38 |
| Người Lùn | Rìu thủ Người Lùn | Bộ binh | 6,5 | 33 |
| Người Lùn | Máy bắn đá | Công thành | 10 | 50 |
| Rohan | Kỵ sĩ Rohirrim | Kỵ binh | 8 | 40 |
| Rohan | Giáo binh Rohan | Giáo | 5 | 25 |
| Gondor | Lính tháp Gondor | Giáo | 5 | 25 |
| Gondor | Cung thủ Gondor | Cung thủ | 6 | 30 |
| Gondor | Hiệp sĩ Gondor | Kỵ binh | 8 | 40 |
| Mordor | Orc chiến binh | Bộ binh | 5 | 25 |
| Mordor | Kỵ sĩ Warg | Kỵ binh | 8 | 40 |
| Mordor | Troll công thành | Công thành | 10 | 50 |
| Thành Trì | Cận vệ vương *(tinh nhuệ)* | Bộ binh | 7,5 | 38 |
| Thành Trì | Voi Mûmak *(tinh nhuệ)* | Công thành | 15 | 75 |

Bạn chỉ mua được quân **đặc trưng của vùng** có ô bạn đang đứng.

### Chiêu mộ
Khi anh hùng đứng trên **ô của chính bạn** (không thế chấp), bạn có thể chiêu mộ quân bằng vàng, vào hai nơi:
- **Đồn trú của ô** (quân ở lại giữ đất khi bị tấn công), hoặc
- **Đạo quân của anh hùng** (quân đi cùng bạn để tấn công ô người khác).

### Sức chứa
- **Đồn trú:** `6 + 4 × cấp thành lũy` quân (từ 6 đến 26).
- **Đạo quân:** cố định **16** quân, không phụ thuộc cấp anh hùng.

### Dân quân miễn phí
Mỗi khi sang vòng mới, mỗi ô bạn sở hữu (không thế chấp) tự nhận thêm **3 quân rẻ nhất** của vùng đó, đến mức tối đa sức chứa. Nhờ vậy ô nào cũng có người giữ, nhưng muốn có quân tốt thì vẫn phải chiêu mộ.

### Thế trận (phòng thủ)
Mỗi ô bạn sở hữu có một **thế trận** (mặc định **Tường khiên**). Mỗi lần anh hùng đứng trên ô của mình, bạn đổi thế trận **miễn phí** và nâng cấp thành lũy hay chiêu mộ quân tùy ý. Kẻ tấn công **không thấy thế trận** trừ khi do thám.

| Thế trận | Mạnh trước | Yếu trước |
|---|---|---|
| **Tường khiên** | Xung phong | Pháo kích |
| **Phản công** | Bao vây | Xung phong |
| **Tản binh** | Pháo kích | Bao vây |

## 11. Bảo hộ ô đất mới

Ô vừa **mua**, **trúng đấu giá** hoặc vừa **chiếm được** chưa có quân giữ, nên được bảo hộ ngay:

- Tung **1 viên xúc xắc (d6)**: 1–2 → **1 vòng**, 3–4 → **2 vòng**, 5–6 → **3 vòng**.
- Trong thời gian bảo hộ **không ai được xâm lược**. Người đáp xuống ô **bắt buộc trả thuê** như bình thường.
- Mỗi khi sang vòng mới, số vòng bảo hộ giảm 1.
- Giao dịch giữ nguyên số vòng bảo hộ còn lại.
- Phép **Kết Giới** (mục 15) đặt **2 vòng** bảo hộ, nhưng không dùng được trên ô đang còn bảo hộ.

## 12. Công thành: thuê hay xâm lược

Khi bạn đáp xuống ô người khác thỏa **tất cả** điều kiện: ô không thế chấp, **không còn bảo hộ**, và bạn có **ít nhất 1 quân** trong đạo quân, trò chơi mở hộp thoại **Vây hãm** với ba lựa chọn:

1. **Trả thuê** (bình thường). Kết thúc, không có chiến đấu.
2. **Do thám** — tốn **30 vàng** để biết thế trận của ô. Riêng **Elf** do thám miễn phí. Không thể do thám ô có buff **Sương mù**.
3. **Xâm lược** — chọn một chiến thuật rồi đánh.

Hộp thoại hiển thị **dự báo lực chiến** cho từng chiến thuật (sức mạnh công/thủ, tỉ số, mạnh/yếu với thế trận).

Nếu không đủ điều kiện (ô đang bảo hộ, bạn không có quân…), bạn chỉ trả thuê.

### Ba chiến thuật tấn công

| Chiến thuật | Mạnh trước | Yếu trước |
|---|---|---|
| **Xung phong** | Phản công | Tường khiên |
| **Bao vây** | Tản binh | Phản công |
| **Pháo kích** | Tường khiên | Tản binh |

Hệ số lên sức mạnh của **bên tấn công**:

| Chiến thuật ↓ / Thế trận → | Tường khiên | Phản công | Tản binh |
|---|---|---|---|
| Xung phong | 0,80 | **1,25** | 1,00 |
| Bao vây | 1,00 | 0,80 | **1,25** |
| Pháo kích | **1,25** | 1,00 | 0,80 |

Nếu bạn không biết thế trận, hãy do thám hoặc chọn chiến thuật an toàn.

## 13. Trận đánh

Trận đánh có tối đa **3 vòng**. Trong mỗi vòng, sức mạnh mỗi bên là:

> Σ (số quân × sức mạnh gốc × hệ số lớp quân) × các hệ số tình huống × may mắn

- **Hệ số lớp quân:** theo bảng khắc chế, tính theo cơ cấu quân đối thủ.
- **Bên tấn công:** nhân thêm hệ số chiến thuật/thế trận (mục 12). Buff **Dũng khí** (+25% mỗi cấp) hoặc **Bóng Mordor** (−25%) cũng ảnh hưởng.
- **Bên phòng thủ:** nhân `1 + 0,15 × cấp thành lũy` (quân công thành bỏ qua một nửa).
- **May mắn:** mỗi bên tung **2 viên xúc xắc**; hệ số = `0,6 + 0,07 × tổng` (từ 0,74 đến 1,44).
- **Thương vong:** mỗi bên mất quân theo tỉ lệ sức mạnh của đối thủ, **quân tiền tuyến (bộ binh, giáo) ngã trước**, cung thủ và công thành ngã sau. Mỗi vòng một bên mất tối đa **80%** quân hiện có (ít nhất 1 nếu còn quân). Sự kiện **Chiến tranh** nâng mức này lên 90%.

**Kết quả:**
- **Đồn trú về 0** → kẻ tấn công thắng và **chiếm ô**. Quân sống sót vào làm đồn trú mới (phần dư vượt sức chứa quay về đạo quân). Ô mới chiếm được **bảo hộ** (tung d6 như mục 11).
- **Hết 3 vòng mà đồn trú còn sống** → chủ ô giữ được. Quân tấn công còn sống **mất một nửa**, anh hùng đứng nguyên tại ô và **phải trả thuê**.

Sau trận, một **báo cáo trận** cho biết từng vòng: xúc xắc, sức mạnh, thương vong.

## 14. Anh hùng và đại chiêu

Anh hùng không có cấp và không có kinh nghiệm. Sức mạnh của bạn đến từ đạo quân, thế trận, thành lũy và may rủi.

**Đại chiêu** dùng được ngay từ đầu ván. Sau khi dùng, đại chiêu hồi lại sau **5 vòng**. Mỗi lần sang vòng mới, thời gian hồi giảm 1.

| Chủng tộc | Đại chiêu |
|---|---|
| Hobbit | **Trộm vàng:** lấy 20% tiền của một đối thủ, tối đa 150 vàng. |
| Elf | **Tiêu diệt quân:** tiêu diệt 25% đạo quân của một đối thủ. |
| Người Lùn | **Triệu hồi Người Lùn:** 6 Rìu thủ miễn phí vào đạo quân. |
| Pháp sư | **Nhịp Tuyệt Đối:** lượt này được niệm thêm **một phép miễn phí** (0 vàng), không tính vào giới hạn một phép mỗi lượt. |
| Orc | **Triệu hồi Orc:** 8 Orc chiến binh miễn phí vào đạo quân. |

Đại chiêu bị từ chối khi không có mục tiêu hợp lệ, hoặc khi là triệu hồi mà đạo quân đã đầy.

## 15. Phép thuật

Phép thuật tốn **vàng**. Mỗi lượt bạn chỉ niệm **một phép**, trong giai đoạn xúc xắc hoặc hành động. Sau khi niệm, phép đó hồi trong số vòng ghi ở cột **Hồi**; mỗi phép có thời gian hồi riêng. Không niệm được khi đang có lựa chọn chờ xử lý (như vây hãm). Khi bị **Bóng Mordor**, bạn không niệm được phép nào và lượt bị mất.

**Giá một phép** = giá gốc × hệ số mục tiêu × 0,75 (nếu bạn là Pháp sư) − 30 vàng (khi có sự kiện Trăng sáng). Giá không bao giờ dưới 50% giá gốc.
- **Hệ số mục tiêu:** phép nhắm vào đối thủ tăng theo đạo quân ngoài chiến trường của họ, tối đa +50% khi họ có từ 40 quân. Phép nhắm vào ô đất tăng theo giá trị ô, tối đa +50% khi ô có giá 800 vàng trở lên. Phép dùng cho chính bạn không tăng giá.
- Phép miễn phí của **Nhịp Tuyệt Đối** có giá 0.

Tên và mô tả lấy từ game. Bậc: 1 nhỏ (60–120 vàng), 2 vừa (150–300), 3 lớn (350–600). "Lượt của bạn" nghĩa là hiệu ứng đếm theo lượt của chính bạn.

| Tên | Bậc | Giá vàng (gốc) | Hồi (vòng) | Mục tiêu | Hiệu ứng | Cách chống |
|---|---|---|---|---|---|---|
| **Kết Giới** | 1 nhỏ | 90 | 2 | Ô của bạn | Ô được bảo hộ 2 vòng; chặn mọi vây hãm và phép nhắm vào ô đó. Hồi riêng của ô: 6 vòng. | Không niệm được lên ô đang được bảo hộ. |
| **Cường Hóa** | 1 nhỏ | 110 | 2 | Bản thân | Đội quân của bạn mạnh thêm 25% trong 2 lượt của bạn (Dũng khí). | Bóng Mordor triệt tiêu Dũng khí. |
| **Lời Nguyền** | 1 nhỏ | 100 | 2 | Đối thủ | Đối thủ chỉ nhận nửa tiền thuê trong 3 lượt của họ. | Che chở chặn hoàn toàn. AI chỉ niệm khi đối thủ có tiền gấp 1,5 lần người niệm. |
| **Màn Sương** | 1 nhỏ | 110 | 2 | Bản thân | Thế trận các ô của bạn không thể do thám trong 2 lượt của bạn; kẻ tấn công gặp thế trận ngẫu nhiên. | Elf vẫn không do thám xuyên được Màn Sương. |
| **Lá Chắn Ma Pháp** | 2 vừa | 170 | 3 | Bản thân | Tổn thất binh sĩ của bạn trong mọi trận giảm 30% trong 2 lượt của bạn. | Chỉ giảm tổn thất trong trận; không ảnh hưởng luật chiếm ô. |
| **Tàng Hình** | 2 vừa | 180 | 3 | Bản thân | Trong 2 lượt của bạn, đối thủ không thể niệm phép hay dùng đại chiêu nhắm vào bạn. | Chỉ **Thị Kiến Palantír** xuyên qua và xóa hiệu ứng này. |
| **Chữa Lành** | 2 vừa | 200 | 3 | Bản thân | Đưa binh sĩ bị thương trong trận gần nhất trở về đạo quân (tới sức chứa). | Cần đã có một trận; danh sách bị thương được thay bằng trận kế tiếp. |
| **Đại Bàng** | 2 vừa | 200 | 3 | Ô bất kỳ | Dịch chuyển anh hùng của bạn đến ô đã chọn (không nhận thưởng qua Bag End); ô đáp xuống vẫn được xử lý. | Không niệm được khi bạn đang bị giam. |
| **Mê Hoặc** | 2 vừa | 200 | 3 | Ô đối thủ | Lôi kéo 2 binh sĩ đồn trú của ô đối thủ về đạo quân của bạn (nếu còn chỗ). | Ô đang được bảo hộ không bị nhắm. |
| **Ngủ Say** | 2 vừa | 210 | 3 | Ô đối thủ | Đồn trú của ô đối thủ không thể phòng thủ đến hết vòng này (sức phòng thủ bằng 0). | Ô đang được bảo hộ không bị nhắm. |
| **Cổng Dịch Chuyển** | 2 vừa | 220 | 3 | Đối thủ | Đẩy anh hùng của đối thủ lùi 4 ô (không tính tiền thuê hay thưởng khi đến nơi). | Không dùng được với đối thủ đang bị giam hoặc đang tàng hình. |
| **Điện Giật** | 2 vừa | 240 | 3 | Đối thủ | Đội quân ngoài chiến trường của đối thủ mất 20% (làm tròn lên); mọi hiệu ứng có lợi của họ (Dũng khí, Lá chắn, Che chở, Lễ hội, Chiến mã, Tàng hình) bị xóa. | Đối thủ tàng hình miễn nhiễm; giữ quân trong đồn trú. |
| **Động Đất** | 2 vừa | 240 | 3 | Ô đối thủ | Giảm 1 cấp pháo đài của ô đối thủ (tối thiểu 0). | Ô đang được bảo hộ không bị nhắm. |
| **Hỏa Long** | 2 vừa | 260 | 3 | Ô đối thủ | Đồn trú của ô đối thủ mất 40% (làm tròn lên, tối thiểu 1). | Ô đang được bảo hộ không bị nhắm. |
| **Balrog** | 3 lớn | 380 | 4 | Đối thủ | Đội quân ngoài chiến trường của đối thủ mất 35%. | Đối thủ tàng hình miễn nhiễm. |
| **Thị Kiến Palantír** | 3 lớn | 400 | 4 | Đối thủ | Đối thủ bỏ lượt tiếp theo. Xuyên qua và xóa Tàng Hình. | Đắt và hồi lâu; không phép nào chặn được. |
| **Thời Gian Ngưng Đọng** | 3 lớn | 500 | 6 | Bản thân | Bạn được đi thêm 1 lượt ngay sau lượt này. | Đắt và hồi 6 vòng. Lượt thêm không sang vòng mới. |
| **Mưa Sao Băng** | 3 lớn | 580 | 6 | Ô đối thủ | Đồn trú của ô đối thủ mất 60% (làm tròn lên) và pháo đài giảm 1 cấp. | Ô đang được bảo hộ không bị nhắm. |

**Thời Gian Ngưng Đọng:** lượt thêm diễn ra ngay sau lượt này. Đó không phải vòng mới, nên Nazgûl và sự kiện thế giới không tiến thêm.

**Tàng Hình:** khi đang tàng hình, bạn không bị nhắm bởi phép hay đại chiêu của người khác. Chỉ Thị Kiến Palantír xuyên qua được, và nó xóa hiệu ứng này.

## 16. Chiếc Nhẫn, Nazgûl và Orodruin

### Chiếc Nhẫn Duy Nhất
- Bạn có được Nhẫn khi **rút thẻ "Nhẫn lộ diện"** (nhặt nếu chưa ai giữ, hoặc **cướp** từ người đang giữ) hoặc thắng **cuộc tranh Nhẫn**.
- **Lợi:** chỉ trả **một nửa tiền thuê**.
- **Hại:** đầu mỗi lượt nộp **20 vàng ăn mòn** (Hobbit chỉ nộp 10). Bạn trở thành mục tiêu của Nazgûl.
- Bạn **mất Nhẫn** khi: bị vào ngục (kể cả đáp xuống Con Mắt Sauron), phá sản, thua cuộc tranh Nhẫn, hoặc bị Nazgûl đánh rơi.

### Cuộc tranh Nhẫn (duel)
Đáp xuống **cùng ô** với người đang giữ Nhẫn: bạn có thể thách đấu. Mỗi bên tung một viên **d6**; kẻ thách đấu phải tung **cao hơn hẳn** (hòa là người đang giữ thắng). Người thắng giữ Nhẫn. Người đang giữ có thể từ chối cuộc thách thức.

### Nazgûl
- Nazgûl chỉ tồn tại khi **có người giữ Nhẫn**. Khi Nhẫn được trao (rút thẻ, thắng cuộc tranh Nhẫn, hoặc bất kỳ cách nào khác), Nazgûl **xuất hiện 10 ô phía sau** người giữ Nhẫn, cưỡi Fell Beast.
- Khi Nhẫn mất (bị đánh rơi, phá sản, vào ngục, hoặc ván kết thúc), Nazgûl **biến mất**. Nếu Nhẫn đổi chủ trong cuộc tranh Nhẫn, Nazgûl **không xuất hiện lại** mà tiếp tục săn người giữ Nhẫn mới.
- Mỗi lần sang vòng mới, Nazgûl **tung 2d6** và bay đúng số ô đó về phía người giữ Nhẫn (theo hướng gần hơn). Tổng 2d6 từ 2 đến 12 ô. Số xúc xắc được ghi trong sự kiện để hiển thị.
- Nhiệm vụ hủy Nhẫn **nhân đôi** tổng số ô đi, và sự kiện Bóng tối dâng nhân đôi thêm một lần nữa.
- Khi đến hoặc vượt qua ô của người giữ Nhẫn, nó **tấn công**: người giữ Nhẫn mất **15% tiền mặt**, **40% đạo quân**, và có **10% khả năng đánh rơi Nhẫn**.
### Hủy Nhẫn ở Orodruin (cách thắng thứ hai)
1. Người giữ Nhẫn đứng ở ô **Gorgoroth** (ô 34) trong giai đoạn hành động và chọn **Hủy Nhẫn**.
2. Nhiệm vụ kéo dài **3 vòng**. Trong thời gian này: ăn mòn **gấp đôi**, Nazgûl **nhanh gấp đôi**, và mọi người có thể thách đấu giành Nhẫn.
3. Nếu hết 3 vòng bạn vẫn giữ Nhẫn → **bạn thắng ngay**.
4. Nhiệm vụ bị hủy nếu bạn mất Nhẫn.

## 17. Buff, sự kiện thế giới và Game Master

### Buff (hiệu ứng có thời hạn)
Buff áp dụng lên người chơi, đếm ngược theo **lượt của chủ buff**. Cùng loại cộng dồn (tối đa 2 cấp, lấy thời hạn dài hơn). **Dũng khí và Bóng Mordor triệt tiêu lẫn nhau.**

| Buff | Tốt/xấu | Tác dụng |
|---|---|---|
| **Dũng khí** | Tốt | Đội quân +25% sức mạnh mỗi cấp. |
| **Bóng Mordor** | Xấu | Đội quân −25% và **không niệm được phép**. Niệm phép khi đang bị sẽ kết thúc lượt. |
| **Sương mù** | Xấu | Thế trận các ô của bạn không thể bị do thám; kẻ tấn công gặp thế trận ngẫu nhiên. |
| **Lễ hội** | Tốt | Thu nhập qua Khởi hành ×1,5. |
| **Bệnh dịch** | Xấu | Mỗi lượt nộp 20 vàng cho Ngân hàng (×cấp). |
| **Che chở** | Tốt | Không phải trả thuê; các ô của bạn không thể bị vây hãm. |
| **Chiến mã** | Tốt | Mỗi lần xúc xắc đi thêm 1 ô. |
| **Vàng nguyền** | Xấu | Tiền thuê bạn nhận được giảm một nửa. |

Buff đến từ **thẻ bài**, **phép**, **Game Master**.

### Sự kiện thế giới (kéo dài 3 vòng)

| Sự kiện | Tác dụng |
|---|---|
| **Mùa đông** | Xúc xắc đi ít hơn 1 ô; tiền thuê −20%. |
| **Mùa gặt** | Tiền thuê +25%. |
| **Chiến tranh** | Chiêu mộ quân rẻ hơn 30%; trận đánh đẫm máu hơn (thương vong tối đa mỗi vòng 90%). |
| **Bóng tối dâng** | Quãng đường 2d6 của Nazgûl mỗi vòng được nhân đôi. |
| **Trăng sáng** | Mọi phép giảm 30 vàng giá. |

### Game Master (người điều phối)
Một bộ điều phối tự động (không dùng AI ngôn ngữ) theo dõi ván chơi, chạy mỗi khi sang vòng mới:

- **Con Mắt Sauron dõi theo:** nếu một người sở hữu hơn **45% tổng tài sản của cả bàn**, họ nhận buff **Bóng Mordor** 2 lượt, hoặc bị **thu 10% tiền mặt** làm thuế (luân phiên giữa hai hình thức). Cùng một hình thức không lặp trong 4 vòng.
- **Gandalf viện trợ:** nếu người nghèo nhất có tài sản dưới **35% mức trung bình**, họ nhận **100 vàng** và buff **Dũng khí** 2 lượt (hồi 4 vòng).
- **Sự kiện ngẫu nhiên:** nếu **8 vòng** trôi qua không có sự kiện nào, một sự kiện thế giới ngẫu nhiên bắt đầu.
- **Thúc đẩy Nhẫn:** người giữ Nhẫn mà chưa bắt đầu nhiệm vụ nhận buff **Chiến mã** 2 lượt để tiến về Orodruin.
- **Lời dẫn truyện:** mỗi vòng có 40% khả năng hiện một dòng dẫn truyện kiểu sử thi Trung Địa.

Mục tiêu là hạn chế cảnh một người thắng áp đảo, giữ ván chơi trung bình khoảng 55–60 vòng.

## 18. Chủng tộc và nội tại

| Chủng tộc | Nội tại (luôn có) | Đại chiêu |
|---|---|---|
| **Hobbit** — Lòng Dũng Cảm | Nhẫn ăn mòn một nửa mỗi lượt; **khởi đầu có 1 thẻ thoát ngục**. | Trộm vàng |
| **Elf** — Mắt Tinh Tường | **Do thám miễn phí** mọi ô bị vây hãm. | Tiêu diệt quân |
| **Người Lùn** — Thợ Rèn Erebor | Chi phí xây công trình **−20%**. | Triệu hồi Người Lùn |
| **Pháp sư** — Ánh Sáng Palantír | Mọi phép tốn **ít hơn 25% vàng**. | Nhịp Tuyệt Đối |
| **Orc** — Đội Quân Bất Tận | Mỗi vòng **triệu hồi miễn phí 1 Orc chiến binh** vào đạo quân (nếu còn chỗ). | Triệu hồi Orc |

## 19. AI: tính cách và độ khó

Ghế trống được AI lấp. Mỗi AI có một **tính cách** và độ khó chung.

### Tính cách
| Tính cách | Phong cách |
|---|---|
| ⚔️ **Chiến binh** | Hung hăng, dám xâm lược cả khi chưa chắc thắng. |
| 💰 **Thương gia** | Xây dựng, giao dịch, đấu giá giỏi. |
| 🔮 **Pháp sư** | Dùng phép, theo đuổi Chiếc Nhẫn. |
| 🛡️ **Thủ thành** | Phòng thủ: đồn trú, thế trận, phép Kết Giới (Ward). |

### Độ khó
- **Dễ:** quyết định nhiều nhiễu, 15% nước đi sai cố ý.
- **Vừa:** dùng trọng số tốt nhất, định giá có dao động nhẹ, không đi sai cố ý.
- **Khó:** dùng trọng số tốt nhất, không nhiễu.

Trọng số AI được "tiến hóa" qua nhiều nghìn ván tự đấu. Ở mức Khó, AI chỉ mạnh hơn mức cơ bản một chút. AI xâm lược khi tự mô phỏng thấy khả năng thắng đủ cao, nên bạn thường nên coi cuộc xâm lược của AI là cuộc xâm lược nghiêm túc.

## 20. Phím tắt và điều khiển

| Phím | Chức năng |
|---|---|
| **F** | Mở/đóng bảng **Thành trì** (chiêu mộ, thế trận) |
| **H** | Mở/đóng bảng **Anh hùng** (phép, đại chiêu) |
| **M** | Bật/tắt tiếng |
| **Esc** | Đóng bảng đang mở |
| Nút **?** | Mở bảng Luật tra cứu trong game và hướng dẫn |
| **Bỏ qua ▶** | Bỏ qua cảnh phim giao chiến/phép thuật đang chạy |

Trong Cài đặt: âm lượng, nhạc, chất lượng đồ họa (Thấp/Vừa/Cao/Tự động) và **tốc độ hiệu ứng** (Tự động/Tắt/Nhanh/Thường/Điện ảnh).

## 21. Mẹo chơi

1. **Đừng bỏ quân.** Luôn mang vài quân trong đạo quân, nếu không bạn chỉ có thể trả thuê.
2. **Giáo để chống kỵ binh, kỵ binh để săn cung thủ.** Xem đối thủ có cơ cấu quân nào rồi chọn quân khắc chế.
3. **Do thám khi ô đáng giá.** 30 vàng rẻ hơn nhiều so với thua một trận. Chỉ Elf do thám miễn phí.
4. **Thế trận phòng thủ nên đổi thường xuyên.** Kẻ tấn công không thấy, nhưng AI có thể đoán lại; đổi thế trận mỗi lần ghé thăm ô.
5. **Ô mới mua an toàn một thời gian.** Đừng vội chiêu mộ ngay; hãy dùng thời gian bảo hộ để nâng thành lũy.
6. **Nhẫn là con dao hai lưỡi.** Nửa tiền thuê rất tốt, nhưng Nazgûl sẽ săn bạn. Chỉ giữ Nhẫn khi bạn có thể đến Gorgoroth hoặc đang dẫn đầu.
7. **Dẫn đầu quá xa sẽ bị Con Mắt Sauron dõi theo.** Giữ tiền mặt dự phòng để chịu thuế và Bóng Mordor.
8. **Phép Thị Kiến Palantír và Balrog mạnh nhất ngay trước khi đối thủ định tấn công.**

## 22. Bảng tra nhanh

| Điều cần nhớ | Giá trị |
|---|---|
| Tiền khởi đầu | 1.500 |
| Lương Khởi hành | 200 |
| Phạt ra ngục | 50 (3 lượt thì bắt buộc) |
| Ăn mòn Nhẫn mỗi lượt | 20 (Hobbit 10; nhiệm vụ ×2) |
| Bảo hộ ô mới | 1d6 → 1–3 vòng (1–2: 1; 3–4: 2; 5–6: 3) |
| Phí do thám | 30 (Elf miễn phí) |
| Sức chứa đồn trú | 6 + 4 × cấp thành lũy |
| Sức chứa đạo quân | 16 (cố định) |
| Dân quân miễn phí | +3 quân rẻ nhất mỗi ô mỗi vòng |
| Số vòng trận đánh | tối đa 3 |
| Thương vong tối đa mỗi vòng | 80% (Chiến tranh: 90%) |
| Phòng thủ thành lũy | +15% mỗi cấp |
| Thuế công trình | +4 vàng mỗi cấp, phần cộng thêm tối đa 160 |
| Đại chiêu hồi | 5 vòng |
| Phép thuật | tốn vàng, một phép mỗi lượt (mục 15) |
| Nhiệm vụ hủy Nhẫn | 3 vòng tại Gorgoroth (ô 34) |
| Nazgûl | Xuất hiện cách người giữ Nhẫn 10 ô; mỗi vòng đi 2d6 ô; 15% tiền, 40% quân, 10% rơi Nhẫn |
| Sự kiện thế giới | 3 vòng |
| Buff từ thẻ | 3 lượt |

---

*Tài liệu này mô tả luật thực tế trong code. Nếu thấy sai khác khi chơi, hãy báo để chỉnh lại.*
