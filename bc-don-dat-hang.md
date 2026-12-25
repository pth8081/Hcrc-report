# Báo cáo Đơn đặt hàng / Đơn nhập hàng / So sánh đặt–nhận

Tài liệu tham chiếu chính thức cho 3 báo cáo: "Đơn đặt hàng", "Đơn nhập
hàng", "So sánh đặt–nhận" (toàn bộ siêu thị) — **đọc file này TRƯỚC khi sửa
bất kỳ logic nào liên quan** (`rp-server/lib/purchaseOrderRunner.js`,
`etl/scripts/seedDonDatHangSync.js`), cùng quy ước với "quy tắc mã BU_ID và
STK_ID.md"/"bc-ton-kho-0.md".

## 0. Báo cáo này làm gì (tóm tắt nghiệp vụ — đọc TRƯỚC phần kỹ thuật bên dưới)

File này ghi lại cả quá trình tìm hiểu/sửa lỗi thật của 7 báo cáo cùng 1
domain (`don_dat_hang`) — mục 1 trở xuống là nhật ký kỹ thuật (VIEW/cột
nguồn/các lỗi đã gặp). Mục này (mục 0, thêm sau, đúc kết lại) tóm tắt
PHẦN NGHIỆP VỤ cho người đọc không cần quan tâm chi tiết kỹ thuật.

**7 báo cáo** (cùng đọc 1 domain `don_dat_hang`, khác nhau ở lọc/gộp —
bảng đầy đủ ở mục 5):
- **Đơn đặt hàng** (`bc-don-dat-hang`) — 1 dòng/1 lần ĐẶT hàng 1 mặt
  hàng (mã giao dịch `130`/`330`, xem bên dưới).
- **Đơn nhập hàng** (`bc-don-nhap-hang`) — 1 dòng/1 lần NHẬN hàng thật
  (mã `133`/`333`) — 1 đơn đặt có thể có NHIỀU dòng nhận nếu giao nhiều
  đợt (xem mục "đơn nhập nhiều lần").
- **So sánh đặt–nhận** (`bc-so-sanh-dat-nhan`) — gộp lại thành 1 dòng/
  (siêu thị, NCC, mã hàng): SL đặt (cộng mọi dòng 130/330), SL thực nhận
  (cộng mọi dòng 133/333 CÙNG Số đơn — xử lý đúng trường hợp nhận nhiều
  đợt), ra Chênh lệch SL + Tỷ lệ hoàn thành (%).
  "Ngày đặt" là ngày của đơn đặt, không phải ngày nhận. Cách lọc ngày: xem
  mục "2 báo cáo so sánh lọc theo ngày đặt" ngay dưới.
- **Giá trị đặt/nhập hàng theo đơn** (`bc-gia-tri-dat-theo-don`/
  `bc-gia-tri-nhap-theo-don`) — gộp hết mặt hàng trong 1 đơn thành 1
  DÒNG DUY NHẤT (khác "Đơn đặt/nhập hàng" ở trên — 1 dòng/1 mặt hàng).
- **So sánh giá trị đặt–nhập theo NCC** (`bc-so-sanh-gia-tri-ncc`) — 1
  dòng/1 NHÀ CUNG CẤP (gộp mọi đơn/mặt hàng của NCC đó), ra Tổng giá trị
  đặt, Tổng giá trị nhập, Chênh lệch, Tỷ lệ giao hàng (%).
- **Giá mua theo NCC** (`bc-gia-mua-theo-ncc`) — 1 dòng/1 CẶP (mã hàng,
  NCC), lấy GIÁ MUA của lần nhập GẦN NHẤT — 1 mã hàng có thể ra nhiều
  dòng nếu từng mua từ nhiều NCC khác nhau.

**Mã giao dịch ("Kênh mua riêng"/"Kênh mua chung qua Fuji") — ĐÃ XÁC
NHẬN LẠI ĐÚNG ở bản 10.12 (26/10/2026), sau khi phát hiện gán SAI ở bản
9.27 gây ra đúng lỗi người dùng báo "Đơn đặt hàng chỉ ra mua riêng, Đơn
nhập hàng chỉ ra mua chung" — xem mục 5b cho lịch sử đầy đủ**:

```
130 = Đặt hàng, mua riêng      133 = Nhập hàng, mua riêng
330 = Đặt hàng, mua chung      333 = Nhập hàng, mua chung (qua Fuji)
```

Cả 2 kênh đều có ĐỦ cặp đặt/nhập — KHÔNG kênh nào "chỉ có đặt, không có
nhập" hay ngược lại.

**Đơn bị xoá/huỷ**: 2 mã trạng thái `D` (Đã xoá)/`E` (Đã huỷ) bị LOẠI HẲN
khỏi cả 7 báo cáo (lọc ngay trong VIEW nguồn) — số liệu đã hiển thị LUÔN
là đơn còn hiệu lực, không cần tự trừ thêm.

**Dòng "Tổng cộng" cuối bảng** (web/Excel/PDF) — CHỈ bật cho các báo cáo
mà việc cộng dồn có ý nghĩa thật: "Đơn đặt hàng"/"Đơn nhập hàng" (cộng SL
đặt-nhận/Thành tiền, KHÔNG cộng cột "Đơn giá" — cộng đơn giá nhiều mặt
hàng khác nhau ra số vô nghĩa, ô đó để trống "—"), 3 báo cáo "giá trị"
(`bc-gia-tri-dat-theo-don`/`bc-gia-tri-nhap-theo-don`/
`bc-so-sanh-gia-tri-ncc`), và **"So sánh đặt–nhận"** (thêm từ bản 12.11,
rà soát lại toàn bộ báo cáo có giá trị tiền còn thiếu dòng Tổng — CŨNG
loại riêng cột "Đơn giá" như 2 báo cáo "Đơn đặt/nhập hàng") — nghĩa là
CẢ 6 báo cáo đầu đều có dòng Tổng cộng. "Giá mua theo NCC" (báo cáo thứ
7, xem lưu ý ở mục 5) là báo cáo DUY NHẤT KHÔNG có dòng Tổng cộng — mỗi
dòng là GIÁ MUA GẦN NHẤT/mã hàng, cộng dồn nhiều giá mua khác nhau lại
ra số vô nghĩa, giống lý do cột
"Đơn giá" ở trên bị loại khỏi phép cộng.

**Cột "Ngày đặt"/"Ngày nhận"** — CÙNG 1 field kỹ thuật (`eventDate`) có
Ý NGHĨA KHÁC NHAU tuỳ báo cáo: ở "Đơn đặt hàng" là ngày đặt; ở "Đơn nhập
hàng" là ngày của CHÍNH lần nhận đó (không phải ngày đặt gốc) — vì 1 đơn
có thể nhận nhiều đợt, mỗi đợt 1 ngày khác nhau.

**2 báo cáo so sánh lọc theo ngày đặt (bản 14.97, người dùng chốt 25/12/2026)** — áp dụng cho "So sánh đặt–nhận" và "So sánh giá trị đặt–nhập theo NCC":
- Chọn khoảng ngày nào thì lấy các đơn ĐẶT trong khoảng đó, rồi cộng MỌI lần nhận của các đơn đó, kể cả nhận sau khoảng ngày đang chọn. Phiếu nhận của đơn đặt ở kỳ khác không tính vào kỳ này.
- Ngày đặt của 1 đơn là ngày sớm nhất trong các dòng đặt (130/330) của đơn đó.
- Ví dụ đặt 30 thùng ngày 28/11, nhận đủ 05/12. Xem tháng 11: đặt 30, nhận 30, hoàn thành 100%. Xem tháng 12: không có đơn này. Trước đó tháng 11 ra 0%, tháng 12 ra nhận 30 mà không có đặt.
- Nhận mặt hàng không có trong đơn: thành 1 dòng riêng, SL đặt 0, "Ngày đặt" là ngày của đơn đó.
- **Phiếu nhận không tìm thấy đơn đặt** (đặt trước khi hệ thống có dữ liệu, hoặc nhận không theo đơn): vẫn tính vào phần nhận, phần đặt bằng 0, lọc theo ngày nhận, "Ngày đặt" để trống, xếp cuối bảng. Tiêu đề và
  web ghi rõ số phiếu và giá trị, ví dụ "Có 2 phiếu nhận không tìm thấy đơn đặt, giá trị 11.000 đồng".
- Xem lại 1 tháng cũ thì số nhận có thể tăng dần khi hàng về thêm, vì luôn tính mọi lần nhận tới lúc xem.
- 5 báo cáo còn lại không đổi: "Đơn nhập hàng", "Giá trị nhập hàng theo đơn" vẫn lọc theo ngày nhận.

**Tên siêu thị (bản 14.97)**: mã kho từ DSMART có dấu cách ở cuối. Dòng không tra được siêu thị theo mã kho nguyên gốc và theo BU_ID thì cắt dấu cách rồi tra lại. Siêu thị chưa khai BuId trước đó hiện "(chưa khai tên)" thì nay hiện đúng tên.

**"Mã hàng"/"Tên hàng"** — cột "Mã hàng" hiển thị là `SKU_CODE` (mã hiển
thị thật trên DSMART16, KHÔNG phải `SKU_ID` nội bộ), "Tên hàng" lấy từ
đúng bảng danh mục `SKU_DEF` (không phải mã trần).

**Đơn đã huỷ (bản 14.93)**: đơn đặt hàng, phiếu nhập đã huỷ trên DSMART thì không tính, kể cả huỷ sau khi đã lên báo cáo. Huỷ trong hôm nay hoặc hôm qua thì hết trên báo cáo sau khoảng 15 đến 30 phút, ngày
cũ hơn trong tháng thì trễ nhất sáng hôm sau. Chi tiết: `hướng_dẫn_báo_cáo.md` mục 16.3.

**Mỗi phiếu chỉ tính 1 lần (bản 14.97)**: phiếu của tháng đã đóng được lưu 2 dòng, 1 dòng do job Live và 1 dòng do job Lịch sử. Mọi báo cáo dùng chung nguồn này (đơn đặt, đơn nhập, so sánh
đặt và nhận, giá trị theo đơn, giá trị theo NCC, giá mua theo NCC) chỉ lấy dòng đồng bộ sau cùng. Trước đó tháng đã đóng bị tính gấp đôi.

## 1. Nguồn dữ liệu DSmart16 (theo DBA xác nhận — CÓ MÂU THUẪN MỚI, xem cảnh báo 06/10/2026)

- `ON_ORDER` — đơn hàng (bảng trạng thái SỐNG, KHÔNG dùng cho báo cáo —
  xem mục 2).
- `FN_ORDER` — đơn hàng đã nhận (bảng trạng thái SỐNG, KHÔNG dùng).
- `ST_ORDER` — đơn hàng tháng hiện tại (bảng LỊCH SỬ — **DÙNG**).
- `ST_ORDER_ARC` — đơn hàng tháng quá khứ, cùng cấu trúc `ST_ORDER`
  (**DÙNG**).
- CSDL **trung tâm** (không phải mỗi siêu thị 1 CSDL riêng) — `ST_ORDER`/
  `ST_ORDER_ARC` chứa đơn hàng của TẤT CẢ siêu thị, phân biệt bằng cột
  **`BU_ID`** (ĐÃ XÁC NHẬN bằng SQL thật 06/10/2026 — xem mục 4, KHÔNG
  phải `STK_ID` như giả định ban đầu ở bản 8.75).
- Mẫu "Phiếu đặt hàng" thật (người dùng cung cấp) xác nhận: **SL đặt và SL
  thực nhận nằm TRÊN CÙNG 1 DÒNG chứng từ** (cột "Theo đơn"/"Thực nhận"
  cạnh nhau) — `ST_ORDER`/`ST_ORDER_ARC` nhiều khả năng là CÙNG 1 bảng cho
  cả 2 khái niệm, KHÔNG phải 2 nguồn phải JOIN.

### ⚠️ MÂU THUẪN MỚI phát sinh (06/10/2026) — CHƯA GIẢI QUYẾT, CHƯA ĐỔI THIẾT KẾ

DBA trả lời lại (qua người dùng), **nguyên văn ý**: *"`ON_ORDER` là bảng
đặt hàng, `FN_ORDER` là bảng nhập hàng, `ON_ORDER` có trạng thái xoá đơn
hàng là `D`, bảng `ST_ORDER` có MỘT PHẦN trạng thái xoá của bảng
`ON_ORDER`."*

Mâu thuẫn trực tiếp với dòng đầu mục này (do chính DBA cung cấp lúc đầu,
ghi nhận ở bản 8.75): lúc đó nói `ON_ORDER`/`FN_ORDER` là bảng "trạng thái
SỐNG, KHÔNG dùng cho báo cáo", còn `ST_ORDER` mới là "bảng LỊCH SỬ". Câu
trả lời MỚI lại gọi thẳng `ON_ORDER`="bảng đặt hàng", `FN_ORDER`="bảng
nhập hàng" — nghe như ĐÂY MỚI LÀ bảng chính xác cho 2 khái niệm "đặt"/
"nhập", còn `ST_ORDER` chỉ là nơi lưu lại **MỘT PHẦN** (không phải toàn
bộ) các đơn bị XOÁ từ `ON_ORDER` — tức có thể `ST_ORDER` KHÔNG PHẢI "lịch
sử đầy đủ mọi đơn hàng" như vẫn tưởng, mà chỉ là 1 bảng PHỤ liên quan tới
việc xoá đơn.

**CHƯA đổi bất kỳ code/SQL nào** cho tới khi làm rõ — các câu hỏi cần hỏi
lại DBA:
1. `ON_ORDER` có giữ lại dữ liệu LÂU DÀI (xem được đơn hàng của nhiều
   tháng/năm trước) hay chỉ giữ đơn CÒN HOẠT ĐỘNG/gần đây (đơn cũ bị dọn
   đi sau khi xong)? Đây là câu hỏi mấu chốt — báo cáo cần xem được dữ
   liệu quá khứ nhiều tháng.
2. Quan hệ giữa `ON_ORDER` và `ST_ORDER` là gì — `ST_ORDER` có phải bản
   SAO/LƯU TRỮ của `ON_ORDER` (đồng bộ mọi thay đổi, trong đó phần "xoá"
   là 1 loại thay đổi) hay 2 bảng HOÀN TOÀN TÁCH BIỆT, chỉ tình cờ cùng
   phản ánh 1 phần dữ liệu xoá?
3. `FN_ORDER` (nhập hàng) có bảng LỊCH SỬ tương ứng kiểu `ST_ORDER`
   không, hay bản thân `FN_ORDER` đã là nơi lưu lâu dài?
4. Nếu `ON_ORDER`="đặt hàng" và `FN_ORDER`="nhập hàng" là **2 BẢNG RIÊNG
   BIỆT** — có mâu thuẫn với phát hiện trước đó (mẫu "Phiếu đặt hàng" cho
   thấy SL đặt + SL thực nhận NẰM CHUNG 1 DÒNG chứng từ, gợi ý 1 NGUỒN DUY
   NHẤT)? Nếu đúng là 2 bảng riêng, cần biết CỘT NÀO liên kết 1 dòng ở
   `ON_ORDER` với đúng 1 dòng tương ứng ở `FN_ORDER` để làm báo cáo "So
   sánh đặt–nhận" (JOIN theo gì — số đơn? mã hàng + ngày?).
5. (Nếu cần dùng `ON_ORDER`/`FN_ORDER` thay vì `ST_ORDER`) Cấu trúc cột 2
   bảng này — chạy lại đúng kiểu câu lệnh đã dùng cho `ST_ORDER`:
   ```sql
   SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_NAME = 'ON_ORDER' ORDER BY ORDINAL_POSITION;

   SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_NAME = 'FN_ORDER' ORDER BY ORDINAL_POSITION;
   ```

### Mã trạng thái (`STATUS`, đã xác nhận đủ 6 mã)

| Mã | Ý nghĩa | Xử lý trong báo cáo |
|---|---|---|
| `C` | Chưa nhập | Hiện bình thường |
| `P` | Đã nhập 1 phần | Hiện bình thường |
| `F` | Đã nhập hết | Hiện bình thường |
| `M` | Đơn sửa | Hiện bình thường (coi như đang hoạt động, giống `P`/`C`) |
| `D` | Đã xoá | Hiện bình thường, có cột trạng thái để người xem tự lọc |
| `E` | Đã huỷ | Loại hẳn, không hiện (xem ngay dưới) |

**ĐÃ XÁC NHẬN (06/10/2026, nguyên văn người dùng)**: *"loại cả đơn xóa
nữa bạn chỉ lấy đơn đặt thực tế và nhập thực tế"* — `D` (Đã xoá) VÀ `E`
(Đã huỷ) đều bị **LOẠI HẲN** khỏi CẢ 3 báo cáo (không chỉ báo cáo so sánh)
bằng `WHERE STATUS NOT IN ('D', 'E')` ngay trong VIEW/runner — KHÔNG còn
chỉ "hiện kèm cột để người xem tự lọc" như thiết kế v1 cũ. Chỉ còn
`C`/`P`/`F`/`M` được đưa vào báo cáo.

### ⚠️ "đơn nhập nhiều lần" (nhận hàng chia nhiều đợt) — ĐÃ XÁC NHẬN CƠ CHẾ, CÒN THIẾU VỊ TRÍ DỮ LIỆU

Người dùng xác nhận: 1 đơn đặt hàng có thể được **nhận hàng NHIỀU LẦN**
(giao/nhận từng đợt). **ĐÃ XÁC NHẬN (06/10/2026, nguyên văn người dùng)**:
*"dựa vào mã đơn đặt hàng để biet nhập nhiều lần"* — tức đúng khả năng
(1) dưới đây: mỗi lần nhận hàng tạo **1 DÒNG RIÊNG**, các dòng đó nhóm lại
được với nhau nhờ CÙNG MỘT **mã đơn đặt hàng gốc** (`TRANS_NUM` của đơn
ĐẶT ban đầu) được ghi lại trên mỗi dòng nhận hàng.

**Hệ quả thiết kế (ĐÃ CHỐT CÔNG THỨC, còn thiếu vị trí dữ liệu thật)**:
"SL thực nhận" (`SoLuongThucNhan`) của báo cáo so sánh PHẢI tính bằng
**`SUM(DLV_QTY)` nhóm theo (mã đơn đặt hàng gốc + mã hàng)`**, KHÔNG phải
đọc trực tiếp 1 giá trị `DLV_QTY` đơn lẻ như thiết kế VIEW nháp hiện tại
(1-1) — VIEW/runner cần sửa lại theo hướng GROUP BY + SUM thay vì chiếu
thẳng 1 dòng.

**CÒN THIẾU để viết VIEW thật**: các dòng "1 lần nhận hàng" đó nằm Ở ĐÂU
— trong chính `ST_ORDER` (vd nhiều dòng cùng `TRANS_NUM` gốc nhưng khác
`IDX`/`TRANS_CODE` cho mỗi đợt nhận) hay nằm ở `FN_ORDER` (bảng riêng,
cần `JOIN`/gộp thêm vào `ST_ORDER` qua đúng mã đơn đặt hàng gốc)? Đây
chính là lý do vẫn cần: (a) đủ danh sách cột `FN_ORDER`, và (b) kết quả
`SELECT DISTINCT TRANS_CODE` của `ON_ORDER`/`FN_ORDER` — đang chờ người
dùng gửi (xem câu hỏi ở cuối mục "MÂU THUẪN MỚI" phía trên).

### 🆕 PHÁT HIỆN MỚI (06/10/2026) — có thể nguồn dữ liệu thật nằm ở `STRANS`, không phải `ST_ORDER`/`FN_ORDER`

DBA gửi ảnh chụp SQL thật: `SELECT * FROM STRANS WHERE TRANS_CODE IN
('333','133')` — `STRANS` là bảng ĐÃ BIẾT TRƯỚC (dùng cho báo cáo doanh
thu cuối ngày, xem `deploy/VIEW DSMART16 (từng siêu thị)/Thiết lập VIEW ... Thành viên.sql`), cùng cấu
trúc cột với `ST_ORDER`/`ON_ORDER`/`FN_ORDER` (`TRANS_NUM`, `TRANS_CODE`,
`TRAN_DATE`, `BU_ID`...). Tài liệu doanh thu cũ từng ghi "mã `333` bị
LOẠI HẲN khỏi Doanh thu" mà không giải thích rõ — giờ có khả năng **`333`
VÀ `133` chính là giao dịch đặt/nhập hàng, nằm LẪN trong CÙNG bảng
`STRANS`** với giao dịch bán hàng (`211`/`221`/`232`/`212`/`222`), chỉ
phân biệt bằng `TRANS_CODE` — giống hệt cách `STRANS` đã hoạt động cho
domain doanh thu.

**ĐÃ XÁC NHẬN (06/10/2026, người dùng)**: `133` = đặt hàng, `333` = nhập
hàng.

**ĐÃ XÁC NHẬN (06/10/2026, nguyên văn người dùng)**: *"REF là mã đơn hàng
gốc nhé"* — cột `REF` chính là khoá dùng để nhóm nhiều lần nhận hàng
(`TRANS_CODE='333'`) lại với đúng 1 đơn đặt (`TRANS_CODE='133'`) ban đầu.

**KẾT LUẬN THIẾT KẾ (CHỐT nguồn dữ liệu)**: TOÀN BỘ 3 báo cáo chuyển sang
dùng **`STRANS`** (`WHERE TRANS_CODE IN ('133','333') AND STATUS NOT IN
('D','E')`) thay vì `ST_ORDER`/`ON_ORDER`/`FN_ORDER`:
- **"Đơn đặt hàng"**: lọc `TRANS_CODE='133'`.
- **"Đơn nhập hàng"**: lọc `TRANS_CODE='333'`.
- **"So sánh đặt–nhận"**: nhóm theo `REF` (+ mã hàng) — SL đặt lấy từ dòng
  `133`, SL thực nhận = `SUM(...)` mọi dòng `333` CÙNG `REF` (+ mã hàng)
  — đúng công thức đã chốt ở mục trên cho trường hợp nhận nhiều lần.

**CÒN THIẾU đúng 1 việc cuối** để viết VIEW thật — xác nhận CỘT nào trong
`STRANS` chứa số lượng/đơn giá cho dòng `133` vs dòng `333` (nghi vấn:
`STRANS` dùng CHUNG cấu trúc với `ST_ORDER` nên khả năng cao vẫn là
`SKU_ID`/`ORD_QTY`/`DLV_QTY`/`ORD_PRICE`/`AMOUNT`/`SUPP_ID`/`UNIT_SYMB`
như đã xác nhận ở `ST_ORDER`, nhưng CHƯA chắc 2 loại dòng `133`/`333` có
dùng CHUNG đúng những cột đó hay không). Câu lệnh sau sẽ trả lời dứt điểm
— chọn 1 giá trị `REF` đã thấy có cả 2 loại dòng (vd
`'3011-00100302609000206'`), xem TOÀN BỘ cột của cả dòng `133` lẫn `333`
cạnh nhau:

```sql
SELECT * FROM STRANS WHERE REF = '3011-00100302609000206' ORDER BY TRANS_CODE;
```

Sau khi có kết quả này, đủ thông tin viết VIEW thật — không cần hỏi thêm
gì khác (trừ khi kết quả lộ ra điều bất ngờ mới).

### Toàn bộ danh sách cột thật của `ST_ORDER` (SQL thật, 06/10/2026)

`ST_ORDER` là bảng **GỘP header + chi tiết dòng hàng TRONG CÙNG 1 BẢNG**
(mỗi dòng = 1 mặt hàng/SKU trong 1 đơn, các cột "header" như `TRANS_NUM`/
`BU_ID`/`STATUS` LẶP LẠI giống nhau ở mọi dòng cùng 1 đơn — ĐÃ XÁC NHẬN
cấu trúc, giải đáp điểm nghi vấn "1 dòng = 1 SKU hay 1 đơn" ở các bản
trước). Danh sách đầy đủ + cách đọc (phần nhiều cột KHÔNG liên quan tới 3
báo cáo này, ví dụ cột khuyến mãi/ngoại tệ của hệ POS — liệt kê đủ để dễ
đối chiếu):

**Các cột LIÊN QUAN trực tiếp tới 3 báo cáo (ứng viên khá chắc, vẫn cần
DBA xác nhận lần cuối — xem danh sách câu hỏi còn lại bên dưới mục 2)**:

| Cột thật | Kiểu | Ứng viên cho |
|---|---|---|
| `TRANS_NUM` | char | Số đơn (SoDon) |
| `IDX` | numeric | STT dòng hàng trong đơn (ghép với TRANS_NUM làm khoá `MaThucThe`) |
| `TRAN_DATE` | datetime | Ngày đặt (EventDate) |
| `DUE_DATE` | datetime | Ngày giao DỰ KIẾN (NgayGiao) |
| `DELIVER_DT` | datetime | **CÓ THỂ là ngày giao/nhận THỰC TẾ** — nếu đúng, giải quyết được "Giới hạn đã biết" cũ (trước đây tưởng KHÔNG có cột ngày nhận thật) |
| `BU_ID` | char | Mã siêu thị thô — ĐÃ XÁC NHẬN (xem mục 4) |
| `STATUS` | char | Trạng thái — ĐÃ XÁC NHẬN |
| `SKU_ID` | char | **Mã hàng** (MaHang) |
| `UNIT_SYMB` | char | Đơn vị tính (DVT) |
| `ORD_QTY` / `ORDP_QTY` | numeric | **2 ứng viên cho SL đặt** — CẦN DBA phân biệt rõ khác nhau thế nào |
| `DLV_QTY` | numeric | **SL thực nhận** (DLV = Deliver) |
| `ORD_PRICE` | numeric | Đơn giá đặt (DonGia) |
| `AMOUNT` | decimal | Thành tiền |
| `SUPP_ID` | char | Mã nhà cung cấp (MaNCC) |
| `STAFF_ID` / `USER_ID` | char/int | Người đặt (NguoiDat) |
| `HDR_REMARK` / `REMARK` | nvarchar | Ghi chú đầu đơn / ghi chú dòng |

**CHƯA thấy trong `ST_ORDER`, nhiều khả năng cần JOIN sang bảng khác**:
- **Tên hàng** (`TenHang`) — không có cột tên, chỉ có `SKU_ID` (mã) — cần
  hỏi DBA tên bảng "danh mục hàng hoá" (item master) để `JOIN` lấy tên.
- **Tên nhà cung cấp** (`TenNCC`) — tương tự, chỉ có `SUPP_ID` (mã) —
  **ĐÃ XÁC NHẬN 07/10/2026**: tên bảng là **`SUPPLIER`** — CÒN THIẾU tên
  cột chính xác (mã NCC + tên NCC trong chính bảng này) trước khi sửa
  VIEW, xem câu hỏi ở mục 2.
- **Watermark cập nhật** — CHƯA thấy cột nào rõ nghĩa "lần sửa gần nhất"
  (`UPDATED` là kiểu `bit` — cờ đúng/sai, KHÔNG phải mốc thời gian, không
  dùng được làm watermark). Ứng viên còn lại: `STOPED_DT`/`FINISH_DT`
  nhưng ý nghĩa thật chưa rõ — cần DBA xác nhận có cột nào khác phù hợp
  hơn, hoặc xác nhận KHÔNG CÓ (nếu vậy, đồng bộ phải đổi chiến lược — quét
  lại toàn bộ thay vì theo watermark, cần bàn thêm).

**Toàn bộ 116 cột đã thấy** (để tra cứu nhanh khi cần, phần lớn KHÔNG dùng
cho 3 báo cáo này — mã khuyến mãi/hoa hồng/ngoại tệ của hệ POS):
`TRANS_NUM, TRANS_CODE, TRAN_DATE, TRAN_TIME, EF_DATE, DUE_DATE,
DELIVER_DT, FINISH_DT, STOPED_DT, BU_ID, REF_NO, REF_DATE, REF_TYPE, REF,
RS_CODE, CS_ID, STAFF_ID, CARD_ID, CTC_ID, PMT_MODE, PMT_TYPE, PMT_TIME,
CR_TYPE, ORD_WAY, POST, UPDATED, ACTION, COPIES, SHIFT, USER_ID, WS_ID,
HDR_REMARK, STATUS, IMPORT, STK_ID, STK_TYPE, OSTK_ID, OSTK_TYPE, KIT_ID,
KIT_TYPE, KIT_QTY, IDX, SKU_ID, UNIT_SYMB, BASE_UNIT, UNITCONV, DMS,
SAL_QTY, STK_QTY, ORDP_QTY, ORD_QTY, ORD_PRICE, DLV_QTY, ST_QTY, QTY,
PRICE, AMOUNT, SURPLUS, VAT_AMT, VAT_INCL, COMM_AMT, COMM_RATE, DISCOUNT,
DISC_RATE, CDISC_CODE, CDISC_RATE, CDISC_AMT, TDISC_CODE, TDISC_RATE,
TDISC_AMT, MDISC_CODE, MDISC_AMT, MDISC_TYPE, GDISC_CODE, GDISC_TYPE,
GDISC_AMT, GIFT_SQTY, GIFT_QTY, CCOMM_CODE, CCOMM_RATE, CCOMM_AMT,
TCOMM_CODE, TCOMM_RATE, TCOMM_AMT, TCOMM_TYPE, MCOMM_CODE, MCOMM_AMT,
MCOMM_TYPE, GCOMM_CODE, GCOMM_TYPE, GCOMM_AMT, GCOMM_SQTY, GCOMM_QTY,
TAX_CODE, MERC_TYPE, ITEM_TYPE, FOREX_RATE, FOREX_CYS, FOREX_AMT,
EXPIRY_DT, WARR_TM, REMARK, SUPP_ID, CUST_ID, CDISC_TYPE, TDISC_TYPE,
TDADD_CODE, TDADD_TYPE, TDADD_RATE, TDADD_AMT, MDISC_RATE, MDADD_CODE,
MDADD_TYPE, MDADD_RATE, MDADD_AMT`.

**Phát hiện thêm cần lưu ý**: `ST_ORDER` CÒN CÓ 1 cột `STK_ID` RIÊNG (khác
`BU_ID`) — đây nhiều khả năng là mã KHO chi tiết (khớp đúng khái niệm
"STK_ID do người dùng tự tạo, gắn theo mã Điểm" trong "quy tắc mã BU_ID và
STK_ID.md") chứ KHÔNG phải mã dùng để ánh xạ siêu thị ở tầng báo cáo —
**VẪN dùng `BU_ID` để ánh xạ ra mã Điểm** (đã xác nhận đúng ở mục 4), cột
`STK_ID` này CHỈ mang tính tham khảo nội bộ DSmart16, không cần đưa vào
VIEW trừ khi DBA xác nhận cần dùng cho mục đích khác.

## 2. VIEW mẫu trên DSmart16 — ĐÃ CHỐT nguồn STRANS (06/10/2026), đã test thật, đang sửa theo lỗi thật

**SỬA bản 8.92**: bỏ hẳn `ST_ORDER`/`ST_ORDER_ARC` — nguồn THẬT đã xác
nhận là `STRANS` (bảng ĐÃ dùng cho báo cáo doanh thu cuối ngày),
`TRANS_CODE IN ('133','333')` (133=đặt hàng, 333=nhập hàng, MỖI LOẠI 1
DÒNG RIÊNG), `REF`=mã đơn hàng gốc (dùng gộp nhiều lần nhận ở tầng ứng
dụng, KHÔNG gộp trong VIEW). Xem `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn đặt hàng-Nhập hàng-So sánh (DSMART16 trung tâm).sql` — VIEW thật chạy trên server, nội
dung dưới đây PHẢI khớp y hệt file đó, đừng sửa lệch 2 nơi.

**SỬA 06/10/2026 (sau khi chạy thật)**: `STRANS` KHÔNG có cột `PRICE`
(lỗi `Invalid column name 'PRICE'` khi chạy lần đầu) — đúng như báo cáo
doanh thu cuối ngày đã xác nhận trước đó (`STRANS` chỉ có `QTY`/`AMOUNT`,
không có đơn giá riêng). Đã sửa `DonGia` = `AMOUNT / NULLIF(QTY, 0)`
(suy ra từ thành tiền/số lượng) thay vì đọc thẳng cột `PRICE`.

```sql
CREATE OR ALTER VIEW dbo.vw_DonDatHangChiNhanh AS
SELECT
    CAST(m.TRANS_NUM AS VARCHAR(50)) + '|' + CAST(m.IDX AS VARCHAR(10)) AS MaThucThe,
    CAST(m.TRAN_DATE AS DATE)   AS EventDate,
    m.STOPED_DT                 AS UpdatedAt,        -- watermark — vẫn chưa chắc, xem cảnh báo dưới
    m.BU_ID                     AS MaDiem,           -- ánh xạ ra mã Điểm chuẩn ở tầng rp-server (buildBuIdLookup(), xem mục 4)
    NULL                        AS TenDiem,          -- hệ thống LUÔN ưu tiên tên trong bảng Ánh xạ Điểm-STK
    m.REF                       AS SoDon,            -- MÃ ĐƠN HÀNG GỐC (đã xác nhận) — dùng nhóm nhiều lần nhận hàng
    m.TRANS_CODE                AS LoaiGiaoDich,     -- '133'=đặt hàng, '333'=nhập hàng (đã xác nhận)
    CAST(m.DUE_DATE AS DATE)    AS NgayGiao,
    m.SUPP_ID                   AS MaNCC,
    s.SUPP_NAME_U                AS TenNCC,          -- SUPP_NAME_U (Unicode, xác nhận 12/10/2026) — SUPP_NAME (không _U) lỗi font
    m.STAFF_ID                  AS NguoiDat,
    m.SKU_ID                    AS MaHang,
    k.FULL_NAME_U                AS TenHang,         -- SỬA bản 10.37 — trước NULL, SKU_DEF đã JOIN sẵn từ bản 9.95 (chỉ thiếu chọn cột)
    m.UNIT_SYMB                 AS DVT,
    m.STATUS                    AS TrangThai,
    CASE m.STATUS
        WHEN 'C' THEN N'Chưa nhập' WHEN 'P' THEN N'Đã nhập 1 phần' WHEN 'F' THEN N'Đã nhập hết'
        WHEN 'M' THEN N'Đơn sửa' ELSE m.STATUS
    END                         AS TrangThaiLabel,
    m.QTY                       AS SoLuong,
    m.AMOUNT / NULLIF(m.QTY, 0) AS DonGia,           -- STRANS không có cột PRICE — suy ra từ AMOUNT/QTY
    m.AMOUNT                    AS ThanhTien
FROM dbo.STRANS m
LEFT JOIN dbo.SUPPLIER s ON s.SUPP_ID = m.SUPP_ID
WHERE m.TRANS_CODE IN ('133','333') AND m.STATUS NOT IN ('D','E');
```

**✅ ĐÃ CHẠY THẬT 06/10/2026 — VIEW tạo thành công, có dữ liệu thật** (người
dùng gửi `SELECT TOP 20 ... ORDER BY EventDate DESC`, không còn lỗi
"Invalid column name" cho bất kỳ cột nào khác — `IDX`/`DUE_DATE`/`SUPP_ID`/
`STAFF_ID`/`UNIT_SYMB`/`STOPED_DT`/`REF` đều tồn tại và đọc được). 2 phát
hiện MỚI từ dữ liệu thật:

1. **`STOPED_DT` (watermark `UpdatedAt`) ra NULL HẾT** trên toàn bộ 20
   dòng mẫu — XÁC NHẬN đây KHÔNG dùng được làm watermark: `WHERE
   updatedAtCol >= watermark` sẽ luôn loại bỏ dòng có cột NULL (SQL:
   `NULL >= x` không bao giờ là `TRUE`), khiến job đồng bộ chạy "thành
   công" nhưng KHÔNG BAO GIỜ lấy được dòng nào. **ĐÃ SỬA** (tầng job,
   KHÔNG cần sửa/chạy lại VIEW): `etl/scripts/seedDonDatHangSync.js` đổi
   `updatedAtColumn` từ `'UpdatedAt'` sang `'EventDate'` — đúng tiền lệ
   `seedLdtdHcrcSync.js` dùng cho `V_HCRC_GIAODICH_CHINHANH` (cũng không
   có cột cập nhật thật) — `tableSyncEngine.js` đã có sẵn cơ chế quét lại
   trọn ngày mỗi lượt chạy (`floorToDay` + `>=`), an toàn vì upsert dùng
   MERGE idempotent.
2. **Phát hiện mã trạng thái MỚI `TrangThai = 'N'`** — KHÔNG có trong danh
   sách 6 mã đã xác nhận trước đây (C/P/F/M/D/E, xem bảng ở mục 1).
   KHÔNG gây lỗi (VIEW chỉ loại `D`/`E`, còn lại hiện bình thường — `CASE`
   rơi vào `ELSE STATUS` nên `TrangThaiLabel` hiện tạm đúng mã thô `"N"`
   thay vì nhãn tiếng Việt) — **CẦN hỏi DBA ý nghĩa mã `N`** để bổ sung
   nhãn đúng vào `CASE` (phỏng đoán: có thể là "Mới tạo", CHƯA XÁC NHẬN).

Còn lại, chưa xác nhận:
- `DonGia` tính từ `AMOUNT/QTY` — khi `QTY=0` ra `NULL` (đã chặn chia 0
  bằng `NULLIF`), cần xem có hợp lý với cách DBA/người dùng hiểu "đơn
  giá" trên 2 loại giao dịch 133/333 hay không (vd có thể cần xem thêm
  `VAT_AMT`/`DISCOUNT`/`COMM_AMT` nếu đơn giá hiển thị lệch so với phiếu
  giấy).

**✅ ĐÃ XÁC NHẬN (07/10/2026) — bảng `SUPPLIER`**: người dùng gửi kết quả
`INFORMATION_SCHEMA.COLUMNS` thật của bảng `SUPPLIER` — có đúng `SUPP_ID`
(`char`, khớp tên VÀ kiểu với `STRANS.SUPP_ID`, JOIN trực tiếp được không
cần ép kiểu) và `SUPP_NAME` (`nvarchar`, tên NCC hiển thị). VIEW ở trên đã
cập nhật `LEFT JOIN dbo.SUPPLIER s ON s.SUPP_ID = m.SUPP_ID` — dùng
`LEFT JOIN` (không phải `INNER JOIN`) để đơn hàng có mã NCC không khớp
dòng nào trong `SUPPLIER` vẫn hiện ra, chỉ tên NCC để trống.

**‼️ SỬA 12/10/2026 — LỖI FONT, DÙNG `SUPP_NAME_U` KHÔNG PHẢI `SUPP_NAME`**:
người dùng báo cáo tên NCC ra chữ lỗi font trên báo cáo thật — chạy lại
`INFORMATION_SCHEMA.COLUMNS` xác nhận `SUPPLIER` có CẢ 2 cột, `SUPP_NAME`
(bảng mã cũ, lỗi font) VÀ `SUPP_NAME_U` (Unicode, ĐÚNG) — VIEW đã đổi dùng
`SUPP_NAME_U` (xem `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn đặt hàng-Nhập hàng-So sánh (DSMART16 trung tâm).sql`). Nếu VIEW đã chạy trước 12/10/2026, PHẢI chạy
lại nguyên file đó (an toàn, `CREATE OR ALTER`) rồi đồng bộ lại job
`don_dat_hang` mới hết lỗi font dữ liệu CŨ đã lưu.

**SỬA bản 8.95 (sau khi JOIN SUPPLIER)**: thêm cột `MaNCC` vào 2 báo cáo
"Đơn đặt hàng"/"Đơn nhập hàng" (trước đây chỉ có `TenNCC`, không có cột
mã) + thêm bộ lọc "Nhà cung cấp" (dropdown tìm kiếm được, DÙNG DỮ LIỆU
THẬT đã đồng bộ qua `optionsSource` — đúng cơ chế đang dùng cho bộ lọc
"Chi nhánh" ở báo cáo khác, KHÔNG phải danh sách gõ tay cố định nên tự
cập nhật khi có NCC mới) cho cả 3 báo cáo — xem
`rp-server/scripts/seedPurchaseOrderReports.js`.

## 2b. SỬA 28/10/2026 (bản 10.24) — "Đặt hàng" (130/330) KHÔNG nằm ở `STRANS`, chuyển nguồn sang `ON_ORDER`/`FN_ORDER`/`FN_ORDER_ARC`

**Theo báo cáo người dùng**: báo cáo "Đơn đặt hàng" LUÔN trống ở CẢ 2 kênh
mua riêng/mua chung (dù job đồng bộ chạy bình thường, "Đơn nhập hàng" vẫn
có số). Chạy thử đếm trực tiếp trên `STRANS` (28/10/2026):
```sql
SELECT TRANS_CODE, COUNT(*) AS SoDong FROM STRANS
WHERE TRANS_CODE IN ('130','133','330','333') AND TRAN_DATE >= '2026-10-01'
GROUP BY TRANS_CODE;
-- Kết quả thật: 133 = 23.352 dòng, 333 = 76.851 dòng, 130 = 0 dòng, 330 = 0 dòng
```
→ Xác nhận: giả định "đặt và nhập đều nằm chung `STRANS`" (chốt 06/10/2026,
mục 2 ở trên) **CHỈ ĐÚNG MỘT NỬA** — `133`/`333` (nhập hàng) đúng là ở
`STRANS`, nhưng `130`/`330` (đặt hàng) **KHÔNG BAO GIỜ** được ghi vào
`STRANS` — đây là lý do THẬT khiến "Đơn đặt hàng" luôn trống kể từ khi có
tính năng, không phải lỗi đồng bộ/BU_ID/mã giao dịch (đã lần lượt loại trừ
qua kiểm tra: VIEW có dữ liệu thật hôm nay, 2 job đồng bộ domain đều
"Bật" và chạy không lỗi, bảng Ánh xạ Điểm vẫn hoạt động bình thường).

**DBA xác nhận nguồn đúng** (28/10/2026) — `130`/`330` nằm ở 2+1 bảng
KHÁC, cùng khuôn 116 cột với `STRANS`/`ST_ORDER` (đối chiếu
`INFORMATION_SCHEMA.COLUMNS`, giống hệt tên/kiểu — RIÊNG có thêm cột
`PRICE` (decimal) mà `STRANS` không có):
- **`ON_ORDER`** (CSDL `DSMART16`) — "Đơn hàng đặt CHƯA NHẬN" (đơn còn
  mở). Đếm thật tháng 10/2026: `130`=8.147 dòng, `330`=26.911 dòng.
- **`FN_ORDER`** (CSDL `DSMART16`) — "Đơn hàng ĐÃ NHẬN" (đơn đã đóng,
  **tháng hiện tại**). Đếm thật: `130`=14.421 dòng, `330`=65.680 dòng.
- **`FN_ORDER_ARC`** (CSDL `DSMART16_EOM`) — lịch sử CÁC THÁNG QUÁ KHỨ,
  **1 BẢNG DUY NHẤT** (khác `STRANS_YYYYMM` phải tách ~93 bảng riêng theo
  tháng — đỡ phải sinh SQL động liệt kê bảng cho nhánh này).
- **`ON_ORDER_ARC` KHÔNG TỒN TẠI** — đơn CÒN MỞ không có khái niệm lịch
  sử; đóng xong thì dữ liệu chuyển hẳn sang `FN_ORDER`/`FN_ORDER_ARC`.
- **`ST_ORDER`/`ST_ORDER_ARC` CỐ Ý KHÔNG DÙNG** — DBA xác nhận nguyên văn
  đây là "Đơn hàng đã xoá" (toàn bộ bảng, không phải lọc theo `STATUS`),
  ngược quy tắc đã chốt từ trước ("loại cả đơn xóa... chỉ lấy đơn đặt
  thực tế và nhập thực tế").

**Kiểm tra trùng lặp giữa `ON_ORDER`/`FN_ORDER`** (lo ngại 1 đơn xuất hiện
ở CẢ 2 bảng, gộp `UNION ALL` sẽ đếm nhân đôi):
```sql
-- Trùng ở cấp ĐƠN (TRANS_NUM) — ra 2.483
SELECT COUNT(*) FROM (SELECT DISTINCT TRANS_NUM FROM ON_ORDER WHERE TRANS_CODE IN ('130','330')) a
INNER JOIN (SELECT DISTINCT TRANS_NUM FROM FN_ORDER WHERE TRANS_CODE IN ('130','330')) b ON a.TRANS_NUM = b.TRANS_NUM;

-- Trùng ở cấp DÒNG MẶT HÀNG (TRANS_NUM + IDX) — ra 0
SELECT COUNT(*) FROM (SELECT DISTINCT TRANS_NUM, IDX FROM ON_ORDER WHERE TRANS_CODE IN ('130','330')) a
INNER JOIN (SELECT DISTINCT TRANS_NUM, IDX FROM FN_ORDER WHERE TRANS_CODE IN ('130','330')) b
  ON a.TRANS_NUM = b.TRANS_NUM AND a.IDX = b.IDX;
```
2.483 đơn trùng ở cấp TRANS_NUM nhưng **0 trùng ở cấp (TRANS_NUM, IDX)** —
xác nhận: 1 đơn có NHIỀU mặt hàng, mặt hàng NÀY đã nhận xong (chuyển sang
`FN_ORDER`) còn mặt hàng KHÁC CÙNG đơn vẫn mở (`ON_ORDER`) — KHÔNG phải dữ
liệu nhân đôi. Gộp `UNION ALL` theo `(TRANS_NUM, IDX)` AN TOÀN.

**Cột "SL đặt"** — DBA xác nhận `ORD_QTY` (KHÔNG phải `ORDP_QTY`, cột đó
mang nghĩa khác — "đang mua", không liên quan).

**‼️ SỬA NGAY TRONG NGÀY 28/10/2026 — `ORD_QTY`/`PRICE` KHÔNG DÙNG ĐƯỢC,
DÙNG `QTY`/`AMOUNT÷QTY` GIỐNG NHẬP HÀNG ‼️** Bản đầu tiên của bản 10.24
lên production dùng thẳng `ORD_QTY`/`PRICE` theo lời DBA — nhưng người
dùng báo cáo thật ngay sau khi chạy: báo cáo "Đơn đặt hàng" đã CÓ dữ liệu
(đúng), nhưng cột "SL đặt"/"Đơn giá" ra **0 HẾT** trong khi "Thành tiền"
vẫn có số thật (vô lý về số học — SL × đơn giá không thể = 0 mà thành
tiền khác 0). Kiểm tra bằng SQL thật (2 dòng CÙNG `SKU_ID`/`TRAN_DATE`,
1 dòng "Đã nhập 1 phần" 1 dòng "Đã nhập hết"):
```sql
SELECT TRANS_NUM, IDX, TRAN_DATE, TRANS_CODE, STATUS, SKU_ID,
       ORD_QTY, ORDP_QTY, DLV_QTY, PRICE, AMOUNT, QTY
FROM ON_ORDER WHERE SKU_ID = '<mã hàng>' AND TRAN_DATE >= '<ngày>' AND TRAN_DATE < '<ngày+1>'
UNION ALL
SELECT TRANS_NUM, IDX, TRAN_DATE, TRANS_CODE, STATUS, SKU_ID,
       ORD_QTY, ORDP_QTY, DLV_QTY, PRICE, AMOUNT, QTY
FROM FN_ORDER WHERE SKU_ID = '<mã hàng>' AND TRAN_DATE >= '<ngày>' AND TRAN_DATE < '<ngày+1>';
-- Kết quả thật: ORD_QTY=0, PRICE=0 CẢ 2 dòng; QTY=2 khớp ĐÚNG DLV_QTY=2
-- của dòng đã nhận xong (DLV_QTY=0 ở dòng chưa xong — đúng nghĩa "đã
-- giao"); AMOUNT/QTY=68.880/2=34.440 là đơn giá hợp lý.
```
→ `ORD_QTY`/`PRICE` KHÔNG hề được DSmart16 ghi dữ liệu cho `TRANS_CODE`
130/330 (luôn ra 0 trong dữ liệu thật đã kiểm tra) — SL đặt thật nằm ở
cột **`QTY`**, ĐÚNG Y HỆT cách `STRANS` đang dùng cho nhập hàng. Tin SQL
THẬT hơn lời mô tả (bài học lặp lại từ lần gán nhầm `133`="đặt hàng" ở
bản 9.27) — **ĐÃ SỬA** cả 2 nhánh `ON_ORDER`/`FN_ORDER` (và `FN_ORDER_ARC`
ở VIEW Lịch sử) dùng `QTY AS SoLuongRaw`/`AMOUNT / NULLIF(QTY, 0) AS
DonGiaRaw`, giống hệt công thức nhánh nhập hàng — xem VERSION.md bản
10.25.

**Đã sửa** — cả 2 file VIEW cấu trúc lại thành nhiều nhánh `UNION ALL`
(nhập hàng từ `STRANS` GIỮ NGUYÊN như cũ + đặt hàng THÊM MỚI từ
`ON_ORDER`/`FN_ORDER`/`FN_ORDER_ARC`), JOIN `SUPPLIER`/`SKU_DEF`/`DEPTLIST`
1 LẦN trên kết quả đã gộp (không lặp lại nhiều lần):
- `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn đặt hàng-Nhập hàng-So sánh (DSMART16 trung tâm).sql` — thêm nhánh `ON_ORDER` + `FN_ORDER`.
- `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Đơn đặt hàng Lịch sử (DSMART16_EOM).sql` — thêm
  nhánh `FN_ORDER_ARC` (1 bảng, không cần sinh SQL động như STRANS_YYYYMM).
  **Nhân tiện sửa 1 lỗi có sẵn từ bản 10.2**: đoạn stored procedure
  `sp_HCRC_RebuildDonDatHangView` (chạy lại TỰ ĐỘNG hàng tháng) thiếu hẳn
  JOIN `DEPTLIST`/cột `MaNganhHang`/`TenNganhHang` so với đoạn tạo VIEW lần
  đầu phía trên cùng file — lần server tự chạy lại vào ngày 2 hàng tháng
  (job SQL Server Agent cuối file) sẽ ÂM THẦM xoá mất 2 cột này khỏi VIEW,
  hỏng bộ lọc "Ngành hàng" của 6 báo cáo mà không có cảnh báo gì — đã đồng
  bộ lại 2 đoạn cho GIỐNG HỆT nhau.

`DonGia` của nhánh đặt hàng lấy THẲNG từ cột `PRICE` (có thật ở
`ON_ORDER`/`FN_ORDER`/`FN_ORDER_ARC`), KHÁC nhánh nhập hàng vẫn phải suy từ
`AMOUNT/QTY` (vì `STRANS` không có `PRICE`). `SoDon` của nhánh đặt hàng
dùng `ISNULL(REF, TRANS_NUM)` — phòng trường hợp `REF` để trống cho CHÍNH
dòng đặt (dòng đặt vốn CHÍNH LÀ đơn gốc, nên dùng `TRANS_NUM` của nó khi
không có `REF`).

**`rp-server/lib/purchaseOrderRunner.js` KHÔNG cần sửa gì** — vẫn đọc
đúng khuôn tên cột cũ (`MaDiem`/`SoDon`/`LoaiGiaoDich`/`SoLuong`/`DonGia`/
`ThanhTien`...), chỉ khác NGUỒN (nhiều dữ liệu hơn, có thêm dòng 130/330
thật). Code JS, 6 định nghĩa báo cáo (`seedPurchaseOrderReports.js`) đều
GIỮ NGUYÊN.

**‼️ BẮT BUỘC sau khi DBA chạy lại 2 file VIEW trên**: dữ liệu `130`/`330`
là HOÀN TOÀN MỚI với hệ thống (trước đây VIEW không hề trả về), nên job
đồng bộ domain `don_dat_hang` chạy theo watermark bình thường (chỉ quét
dòng MỚI PHÁT SINH) sẽ KHÔNG tự bù lại các đơn `130`/`330` đã tồn tại
TRONG QUÁ KHỨ — PHẢI chạy lại script đã có sẵn từ bản 9.28 để reset
watermark, ép job quét lại TOÀN BỘ nguồn 1 lần:
```bash
cd etl
node scripts/resyncDonDatHangWatermark.js           # xem trước, CHƯA đổi gì
node scripts/resyncDonDatHangWatermark.js --confirm  # thực sự reset
```
Sau đó vào etl-admin → "Đồng bộ" → "Chạy thử" lại CẢ 2 job domain
`don_dat_hang` ("...DSMART16" và "...Lịch sử DSMART16_EOM") — job Lịch sử
quét lại toàn bộ có thể mất VÀI GIỜ tuỳ khối lượng dữ liệu `FN_ORDER_ARC`.
Dữ liệu `133`/`333` (nhập hàng) đã đồng bộ trước đó KHÔNG bị ảnh hưởng
(MERGE theo khoá nghiệp vụ, chỉ cập nhật no-op, không xoá/không trùng).

## 3. Thiết kế đồng bộ — domain `don_dat_hang` (SỬA bản 8.92, nguồn STRANS)

**SỬA bản 8.92**: nguồn đổi sang `STRANS`, `TRANS_CODE` 133=đặt hàng/
333=nhập hàng — **MỖI LOẠI LÀ 1 DÒNG RIÊNG** (khác thiết kế 8.75 ban đầu
giả định SL đặt + SL nhận chung 1 dòng). Domain vẫn DÙNG CHUNG cho cả 3
báo cáo — chỉ khác ở việc runner lọc/gộp theo `LoaiGiaoDich`/`SoDon`:

- **Sync Job**: `etl/scripts/seedDonDatHangSync.js` — Type='table', trỏ
  `dbo.vw_DonDatHangChiNhanh`, `KeyColumn=MaThucThe`, `DateColumn=EventDate`,
  `UpdatedAtColumn=UpdatedAt`, `TargetDomain=don_dat_hang`,
  **`KeepHistory=1`** (bắt buộc — cần lưu riêng từng ngày để báo cáo lọc
  "theo ngày cả quá khứ").
- **Dimensions**: `MaDiem` (mã BU_ID thô, ghi đè bằng mã Điểm chuẩn lúc
  chạy báo cáo — xem mục 4), `TenDiem`, `SoDon` (= cột `REF`, "mã đơn hàng
  gốc" — ĐÃ XÁC NHẬN), `LoaiGiaoDich` (= `TRANS_CODE` thô, `'133'`/`'333'`),
  `NgayGiao`, `MaNCC`, `TenNCC`, `NguoiDat`, `MaHang`, `TenHang`, `DVT`,
  `TrangThai`, `TrangThaiLabel`.
- **Measures**: `SoLuong` (1 measure DUY NHẤT — SL đặt khi `LoaiGiaoDich=
  '133'`, SL nhận khi `'333'`, ý nghĩa tuỳ `LoaiGiaoDich` của dòng đó),
  `DonGia`, `ThanhTien`.

## 4. Ánh xạ mã siêu thị — dùng bảng "Ánh xạ Điểm - STK_ID" đã có (SỬA bản 8.91)

**SỬA bản 8.91** (đối chiếu lại "quy tắc mã BU_ID và STK_ID.md" theo yêu
cầu người dùng): mục này BAN ĐẦU (bản 8.75) viết SAI là dùng mã STK_ID —
SQL thật chạy trên `ST_ORDER` (06/10/2026) xác nhận cột mã siêu thị đồng
bộ về là **`BU_ID`** (y hệt `TRANSHDR`, domain `giaodich_chinhanh`),
**KHÔNG PHẢI** `STK_ID` (`STK_ID` CHỈ có ở `STRANS`, domain doanh thu) —
`ST_ORDER` KHÔNG có khái niệm "kỳ cũ/mới" như STK (kho), chỉ 1 giá trị
`BU_ID` DUY NHẤT, cố định theo mã Điểm.

`rp-server/lib/purchaseOrderRunner.js` đọc `Dimensions.MaDiem` (mã BU_ID
thô do DSmart16 đồng bộ sang), tra `etl.DiemStkMapping` (qua
`lib/diemStkMapping.js:buildBuIdLookup()` — đọc **tường minh** cột `BuId`
trong bảng "Ánh xạ Điểm - STK_ID", **KHÔNG tự suy** quy tắc "+00" — xem
file quy tắc, mục "Bỏ hẳn quy tắc tự suy '+00'") để **GHI ĐÈ** `MaDiem`/
`TenDiem` bằng mã Điểm + tên siêu thị CHUẨN của HCRC. BU_ID thô **CHƯA
khai tường minh** trong bảng ánh xạ bị **LOẠI KHỎI báo cáo** (không hiện
mã thô lẫn với mã Điểm chuẩn, không đoán bừa) — admin bổ sung cột `BuId`
trong bảng ánh xạ để dòng đó xuất hiện.

`__storeScope` (bản 8.51, phạm vi siêu thị theo người dùng đăng nhập) áp
dụng SAU khi đã dịch BU_ID → mã Điểm (so khớp TRỰC TIẾP theo mã Điểm
chuẩn, mirror đúng cách `lib/compositeReportRunner.js` áp storeScope sau
`mapBuIdToMaDiem` — KHÔNG dùng `resolveStoreScopeStkIds()`, hàm đó dành
riêng cho domain dùng STK_ID) — người dùng bị giới hạn 1/nhiều siêu thị
chỉ thấy đúng đơn hàng của siêu thị đó.

**SỬA bản 11.70 (theo yêu cầu người dùng, nguyên văn: "Doanh thu, nhập
hàng đều về kho nên sẽ tính theo mã kho, còn BU_ID và mã điểm dùng để
hiển thị cho chính xác siêu thị hiện tại...")** — đoạn trên (bản 8.91) mô
tả ĐÚNG BU_ID thật sự tồn tại trong nguồn (`ST_ORDER`/`STRANS`), nhưng
dùng BU_ID làm KHOÁ CHÍNH (và LOẠI dòng chưa khai `BuId`) hoá ra SAI với
quy tắc "nhập hàng tính theo mã kho" — `STRANS`/`ON_ORDER`/`FN_ORDER`
CŨNG có sẵn cột `STK_ID` (giống domain doanh thu), VIEW
`vw_DonDatHangChiNhanh` nay THÊM `m.STK_ID AS MaKho` (ADDITIVE, GIỮ
NGUYÊN `BU_ID AS MaDiem`). `purchaseOrderRunner.js` đổi sang dịch ƯU TIÊN
qua `MaKho` (`lib/diemStkMapping.js:buildStkIdLookup()` — ĐÃ CÓ SẴN từ
trước, chú thích hàm ghi rõ dùng cho file này nhưng CHƯA từng được nối
vào), dự phòng BU_ID (`buildBuIdLookup()`) cho dòng CŨ đồng bộ TRƯỚC bản
11.70 — **KHÔNG CÒN LOẠI DÒNG** chỉ vì chưa khai ánh xạ: mã kho/BU_ID thô
vẫn hiện làm "mã Điểm" tạm, nhãn `"<mã> (chưa khai tên)"`, mirror mẫu đã
dùng ở "Core stock = 0"/"Nhập hàng theo ngành hàng". `lib/donDatHangTonKhoHelper.js`
("Ngày nhập cuối"/"Chờ nhập (NCC)"/"Đã nhập hôm nay (NCC)") đổi tương tự
— entityCode nay ghép TRỰC TIẾP `${MaKho}_${SkuCode}`, không còn cần
vòng dịch BU_ID → mã Điểm → (các) STK_ID (MaStkMoi) qua "Ánh xạ Điểm -
STK_ID" như trước. Cột `dwh.ReportFacts.MaKho` (computed + index) mới
thêm ở `dwh/schema.sql` — xem VERSION.md bản 11.70 để biết đủ bước triển
khai (VIEW mới + resync).

## 5. 6 báo cáo — CÙNG 1 domain, khác `transCode`/`aggregateByOrder`/
`aggregateOrderTotal`/`aggregateBySupplier` (SỬA bản 8.92, thêm 3 báo cáo
giá trị ở bản 9.08)

*(Tiêu đề mục này giữ nguyên "6 báo cáo" — ĐÚNG số lượng tại thời điểm
viết, bản 8.92/9.08. Báo cáo thứ 7 — "Giá mua theo NCC" — thêm SAU, bản
11.62 — xem đủ cả 7 báo cáo ở mục 0 phía trên.)*

**Mã giao dịch (`LoaiGiaoDich`/`TRANS_CODE`) — SỬA LẠI bản 10.12, 26/10/2026
(theo yêu cầu người dùng, bản 9.27 Ở DƯỚI gán sai, xem mục 5b):**
`130`=Đặt hàng mua riêng, `133`=Nhập hàng mua riêng, `330`=Đặt hàng mua
chung, `333`=Nhập hàng mua chung (qua Fuji) — bảng dưới đây đã cập nhật
theo đúng mã này.

| Báo cáo | ReportId | `definition` | Cột chính |
|---|---|---|---|
| Đơn đặt hàng | `bc-don-dat-hang` | `transCode: ['130','330']` | Ngày đặt, Số đơn, Siêu thị, NCC, Mã/Tên hàng, SL đặt, Đơn giá, Thành tiền, Ngày giao, Trạng thái |
| Đơn nhập hàng | `bc-don-nhap-hang` | `transCode: ['133','333']` | Ngày đặt(*), Số đơn, Siêu thị, NCC, Mã/Tên hàng, SL nhận, Đơn giá, Thành tiền, Trạng thái |
| So sánh đặt–nhận | `bc-so-sanh-dat-nhan` | `aggregateByOrder: true` | Ngày đặt, Siêu thị, NCC, Mã/Tên hàng, SL đặt (SUM dòng 130/330), SL thực nhận (SUM mọi dòng 133/333 CÙNG Số đơn — xử lý nhận NHIỀU LẦN), Chênh lệch SL, Tỷ lệ hoàn thành (%), Chênh lệch giá trị, Trạng thái |
| Giá trị đặt hàng theo đơn | `bc-gia-tri-dat-theo-don` | `transCode: ['130','330'], aggregateOrderTotal: true` | Ngày đặt, Số đơn, Siêu thị, NCC, Ngày giao, Tổng SL (SUM mọi mặt hàng trong đơn), Tổng giá trị, Trạng thái — **1 dòng = 1 ĐƠN** (gộp hết mặt hàng), khác "Đơn đặt hàng" ở trên (1 dòng = 1 mặt hàng) |
| Giá trị nhập hàng theo đơn | `bc-gia-tri-nhap-theo-don` | `transCode: ['133','333'], aggregateOrderTotal: true` | Ngày đặt, Số đơn, Siêu thị, NCC, Tổng SL, Tổng giá trị, Trạng thái — 1 dòng = 1 đơn (gộp hết mặt hàng) |
| So sánh giá trị đặt–nhập theo NCC | `bc-so-sanh-gia-tri-ncc` | `aggregateBySupplier: true` | Mã/Tên NCC, Tổng giá trị đặt (SUM dòng 130/330), Tổng giá trị nhập (SUM dòng 133/333), Chênh lệch giá trị, Tỷ lệ giao hàng (%) — **1 dòng = 1 NCC** (theo mặc định gộp TOÀN BỘ siêu thị, hoặc CHỈ (các) siêu thị đã chọn ở bộ lọc "Siêu thị"), KHÔNG có bộ lọc Trạng thái (gộp nhiều đơn trạng thái khác nhau, lọc theo trạng thái ở cấp này không có ý nghĩa). |
| Giá mua theo NCC | `bc-gia-mua-theo-ncc` | `aggregateLatestPriceBySupplier: true` (bản 11.62) | Mã/Tên hàng, ĐVT, Mã/Tên NCC, Giá mua, Ngày thay đổi gần nhất — **1 dòng = 1 cặp (mã hàng, NCC)** (CHỈ xét dòng NHẬP 133/333, lấy lần nhập GẦN NHẤT của ĐÚNG cặp đó — 1 mã hàng có thể có NHIỀU dòng nếu từng mua từ nhiều NCC, KHÁC "So sánh giá trị..." ở trên gộp hết về 1 dòng/NCC). KHÔNG có bộ lọc Trạng thái (cùng lý do). Sheet "Giá mua theo NCC" của file mẫu PMH (xem "bc-pmh-full-barcode.md") — TÁI DÙNG NGUYÊN domain này, KHÔNG cần VIEW/job mới. |

**Bản 9.13/9.14 — bộ lọc "Siêu thị"** (`field: 'maDiem'`, `optionsSource.storeCatalog`, xem `SIEU_THI_FILTER` trong `seedPurchaseOrderReports.js`): KHÔNG chọn gì = tất cả siêu thị (hành vi mặc định từ trước), chọn 1/nhiều siêu thị = CHỈ lấy đúng (các) siêu thị đó. Bản 9.13 ban đầu chỉ gắn cho báo cáo "So sánh giá trị đặt–nhập theo NCC"; bản 9.14 mở rộng ra CẢ 6 báo cáo theo yêu cầu người dùng — cùng cơ chế áp dụng cho tất cả.

**Bản 10.37 — SỬA LỖI THẬT: cột "Tên hàng"/bộ lọc "Mã hàng" hiện mã trần
thay vì tên** (theo báo cáo người dùng — "Mã hàng thì tôi hiểu là bạn có
thể lọc được... lấy tên mã hàng cũng có trong cấu hình ETL rồi. Sao bạn
không lấy từ đấy?"): VIEW nguồn (`dbo.SKU_DEF k` đã JOIN SẴN từ bản 9.95
để lấy `k.SKU_CODE`) nhưng cột `TenHang` vẫn để cứng `NULL` — ĐÃ SỬA
thành `k.FULL_NAME_U` (tên thật, Unicode — xem "giá vốn dsmart.md" mục 5
bản 8.9, đã xác nhận bằng SQL thật trước đó cho mục đích khác). KHÔNG cần
sửa code `rp-server` (cột `TenHang`/`MA_HANG_FILTER.optionsSource.labelField`
đã khai đúng từ trước, chỉ thiếu dữ liệu nguồn) — CHỈ cần sửa VIEW + chạy
lại `node scripts/resyncDonDatHangWatermark.js --confirm` (thư mục `etl/`)
để backfill tên cho dữ liệu LỊCH SỬ đã đồng bộ trước đó.

**Bản 10.31 — bộ lọc "Mã hàng"** (`field: 'maHang'`, `optionsSource.domain/
valueField/labelField` — mirror đúng `NCC_FILTER`/`NGANH_HANG_FILTER`,
xem `MA_HANG_FILTER` trong `seedPurchaseOrderReports.js`): theo yêu cầu
người dùng ("tôi muốn có phần lọc mã hàng để tính theo mã hàng"), gắn cho
CẢ 6 báo cáo — kể cả 3 báo cáo "giá trị theo đơn/theo NCC" (đã gộp dòng,
không còn hiện cột Mã hàng) vẫn lọc đúng Ở TẦNG DỮ LIỆU GỐC trước khi gộp.
`maHang` không nằm trong danh sách field xử lý riêng ở JS
(`lib/purchaseOrderRunner.js`:`sqlFilters` chỉ loại trừ `maDiem`/
`trangThai`/`kenhMua`) nên tự đi qua nhánh SQL chung sẵn có, không cần
sửa logic runner. Cần chạy lại `node scripts/seedPurchaseOrderReports.js`
để áp dụng cho 6 báo cáo đã có sẵn trong `app.ReportCatalog`.

**Bản 9.15 — dòng "Tổng cộng"** (`definition.showGrandTotal`, xem `appendGrandTotal()` trong `lib/purchaseOrderRunner.js`): theo yêu cầu người dùng ("phải có tổng cộng giá trị để phần so sánh giá nhập và đặt chính xác hơn") — CHỈ bật cho đúng 3 báo cáo "giá trị" ở trên (`bc-gia-tri-dat-theo-don`/`bc-gia-tri-nhap-theo-don`/`bc-so-sanh-gia-tri-ncc`), KHÔNG bật cho "Đơn đặt hàng"/"Đơn nhập hàng"/"So sánh đặt–nhận" (có cột `DonGia` — đơn giá/1 đơn vị, cộng dồn đơn giá nhiều mặt hàng khác nhau ra số vô nghĩa). Dòng Tổng cộng tô màu xanh đậm (web/Excel/PDF), nằm ở cuối bảng, nhãn "Tổng cộng" đặt ở cột TenNCC.

3 báo cáo mới (bản 9.08) dùng CHUNG VIEW/đồng bộ với 3 báo cáo cũ (mục 1-4
dưới đây), KHÔNG cần tạo VIEW hay job đồng bộ riêng — chỉ thêm định nghĩa
báo cáo mới trong `app.ReportCatalog` qua
`node scripts/seedPurchaseOrderReports.js` (rp-server), xem
`lib/purchaseOrderRunner.js:aggregateOrderTotal()/aggregateBySupplier()`.

(*) `eventDate`/`EventDate` = `TRAN_DATE` của CHÍNH dòng đó — với báo cáo
"Đơn nhập hàng", mỗi dòng là 1 LẦN NHẬN riêng nên `eventDate` ở đây thực
chất là NGÀY NHẬN của lần đó (không phải ngày đặt gốc) — tên field giữ
nguyên `eventDate` cho đồng bộ với các domain khác trong hệ thống, không
đổi tên riêng cho domain này.

Cả 3 dùng `SourceType='purchaseOrder'` (runner riêng, KHÔNG phải
`directDb` thường — vì cần bước ánh xạ BU_ID ở mục 4 VÀ bước lọc/gộp theo
`LoaiGiaoDich`/`SoDon` mà `reportEngine.js` gốc không có) — xem
`rp-server/lib/purchaseOrderRunner.js`. "So sánh đặt–nhận" gộp (SUM)
trong JS (`aggregateByOrder()`, nhóm theo `MaDiem+SoDon+MaHang`) — KHÔNG
gộp trong SQL/VIEW — để 2 báo cáo đơn lẻ vẫn thấy ĐÚNG từng dòng/lần giao
dịch riêng biệt. Cột "Chênh lệch"/"Tỷ lệ hoàn thành" dùng công thức
(`lib/formulaEngine.js`) trên kết quả ĐÃ GỘP
(`measures.SoLuongTheoDon - measures.SoLuongThucNhan`).

**Loại trừ đơn xoá/huỷ** (ĐÃ XÁC NHẬN, 06/10/2026): `D` (Đã xoá) và `E`
(Đã huỷ) bị loại HẲN khỏi cả 3 báo cáo ngay trong VIEW
(`WHERE STATUS NOT IN ('D','E')`), không chỉ riêng báo cáo so sánh.

## 6.5. Bản 9.17 — 2 lỗi thật phát hiện qua báo cáo người dùng + đổi tên cột

**Lỗi 1 — khoảng ngày rộng/cả năm ra thiếu dữ liệu**: `runPurchaseOrderReport()`
trước chỉ gọi `runReport()` (`lib/reportEngine.js`) ĐÚNG 1 lượt (mặc định
tối đa 500 dòng thô/lượt, `ORDER BY EventDate DESC`) — chọn khoảng ngày
rộng (cả năm, nhiều chi nhánh/mặt hàng) dễ vượt 500 dòng, phần NGÀY XA
HƠN trong khoảng bị âm thầm bỏ qua, KHÔNG báo lỗi gì (dễ hiểu nhầm là số
liệu đúng). Đã sửa bằng `fetchAllReportRows()` — gọi LẶP LẠI nhiều trang
(chia đợt, xem `reportEngine.js:fetchInBatches`) tới khi lấy hết — CÙNG lỗi/CÙNG cách sửa đã áp dụng cho
4 báo cáo doanh thu cuối ngày ở bản 8.99.

**Lỗi 2 — lọc "Trạng thái" trước khi gộp đặt-nhận**: `TRANG_THAI_FILTER`
trước bị đẩy xuống SQL, áp vào TỪNG DÒNG THÔ (`133`/`333` riêng) TRƯỚC KHI
`aggregateByOrder()`/`aggregateOrderTotal()` gộp cặp. 1 đơn "Đã nhập 1
phần" hoàn toàn có thể có dòng `133` (TrangThai='P', trạng thái CUỐI của
đơn) và dòng `333` (lần nhận cụ thể) mang `TrangThai` KHÁC — lọc trước khi
gộp làm RỤNG MẤT đúng dòng cần ghép cặp, ra `SoLuongThucNhan` sai (thường
về 0) hoặc cả đơn biến mất khỏi kết quả dù có dữ liệu thật. Đã sửa: lọc
Trạng thái chuyển sang SAU KHI gộp xong (dùng `TrangThai` của dòng đại
diện đã chọn trong hàm gộp) — đã kiểm chứng bằng mô phỏng dữ liệu giả lập
trước khi merge.

**Đổi tên cột tiếng Việt**: toàn bộ cột của cả 6 báo cáo trước khai CHUỖI
THÔ (vd `'eventDate'`, `'measures.ThanhTien'`) — `describeColumns()`
(`lib/reportEngine.js`) không có `label` riêng thì LẤY NGUYÊN chuỗi đó
làm tiêu đề cột, hiện lên web/Excel/PDF y hệt `eventDate`/`measures.ThanhTien`.
Giờ MỌI cột đều khai `{key, label}` tường minh tiếng Việt. Cột `eventDate`
tách 2 nhãn khác nhau theo báo cáo ("Ngày đặt" / "Ngày nhận") vì CÙNG 1
field nhưng Ý NGHĨA KHÁC NHAU tuỳ báo cáo (xem chú thích (*) mục 5).

## 6.6. Bản 9.21 — Thiếu nguồn Lịch sử (DSMART16_EOM), chỉ lấy được tháng hiện tại

**Theo báo cáo người dùng** (ảnh chụp thật: lọc "Ngày đặt" cả 1-2 tháng
trước nhưng kết quả CHỈ có dòng của tháng hiện tại) — giống HỆT lỗi đã gặp
+ đã sửa ở báo cáo doanh thu ("Cùng kỳ năm trước" thiếu dữ liệu, xem
"báo cáo doanh thu cuối ngày.md" Script B).

**Nguyên nhân**: job đồng bộ "Đơn đặt hàng - nhập hàng (DSMART16)"
(`etl/scripts/seedDonDatHangSync.js`) CHỈ đọc VIEW trên CSDL `DSMART16`
(Live) — bảng `STRANS` ở đó CHỈ giữ giao dịch gần đây. Dữ liệu cũ hơn đã
được DSMART16 tự chuyển sang CSDL RIÊNG `DSMART16_EOM` (~93 bảng
`STRANS_YYYYMM`) — job "Live" KHÔNG BAO GIỜ thấy được phần này, kể cả sau
khi ép đồng bộ lại từ đầu (xoá `etl.SyncState`), vì nguồn nó đọc đơn giản
KHÔNG CÓ dữ liệu đó.

**Đã sửa — thêm nguồn "Lịch sử" THỨ 2, mirror đúng domain doanh thu**:
- `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Đơn đặt hàng Lịch sử (DSMART16_EOM).sql` — VIEW
  CÙNG TÊN (`vw_DonDatHangChiNhanh`) nhưng chạy trên `DSMART16_EOM`, UNION
  ALL toàn bộ bảng `STRANS_YYYYMM`/`STRANS_EOM` (sinh SQL tự động, không gõ
  tay ~93 tên bảng) + stored procedure `sp_HCRC_RebuildDonDatHangView` để
  chạy lại hàng tháng (bảng mới phát sinh). `TenNCC` JOIN CHÉO
  `DSMART16.dbo.SUPPLIER` (giả định 2 CSDL CÙNG 1 server, có tiền lệ hoạt
  động ở Script B doanh thu — JOIN `DSMART16.dbo.STOCK`).
- `etl/scripts/seedDonDatHangHistorySync.js` — tạo "Nguồn dữ liệu"
  "DSMART16 - Lịch sử" (dùng lại nếu đã có từ `seedLdtdHcrcSync.js`) + job
  "Đơn đặt hàng - nhập hàng - Lịch sử (DSMART16_EOM)" — **CÙNG
  `TargetDomain` `don_dat_hang`** với job "Live" (2 job cùng ghi
  `dwh.ReportFacts`, phân biệt theo `SourceSystem` khác nhau, không đè lên
  nhau) — `rp-server/lib/purchaseOrderRunner.js` KHÔNG cần sửa gì, áp dụng
  TỰ ĐỘNG cho CẢ 6 báo cáo mua hàng ngay khi job Lịch sử đồng bộ xong.
- Job Lịch sử chạy 1 lần/ngày (3h sáng, không cần mỗi 15 phút như Live) —
  lần chạy ĐẦU TIÊN quét ~93 tháng dữ liệu, có thể mất VÀI GIỜ.
- **Bản 10.38** (theo yêu cầu người dùng — dữ liệu đã chuyển sang
  DSMART16_EOM cuối tháng vẫn có thể bị sửa ngày quá khứ/huỷ đơn sau đó):
  job này đặt `RescanLookbackDays=40` — mỗi lượt chạy (mỗi đêm) quét lại
  thêm ~40 ngày gần nhất thay vì chỉ đúng "hôm nay", tự bắt kịp các thay
  đổi muộn mà không cần chạy tay script resync đầu mỗi tháng.

**Thứ tự triển khai**: (1) DBA chạy file `.sql` trên `DSMART16_EOM` → (2)
chạy `node scripts/seedDonDatHangHistorySync.js` (trong `etl/`) → (3) theo
dõi etl-admin → Sync Jobs → job "...Lịch sử (DSMART16_EOM)" tới khi chạy
xong lần đầu → (4) kiểm tra lại báo cáo với khoảng ngày nhiều tháng/năm.

## 6.7. Bản 9.95 — THÊM cột `MaHangHienThi` (tái dùng domain cho báo cáo `bc-ton-kho-0`)

**Theo yêu cầu người dùng** — VIEW `dbo.vw_DonDatHangChiNhanh` (Live VÀ
Lịch sử) thêm `LEFT JOIN dbo.SKU_DEF` lấy `SKU_CODE AS MaHangHienThi` —
THUẦN THÊM CỘT, không đổi `MaHang` (vẫn = SKU_ID thô) hay bất kỳ cột nào
khác, 6 báo cáo ở mục 5 KHÔNG bị ảnh hưởng. Mục đích: cho phép báo cáo
"Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)" (`bc-ton-kho-0.md`, mục "Bước 2c") tái
dùng domain `don_dat_hang` để tính 2 cột "Chờ nhập/Đã nhập (NCC)" — domain
đó khoá theo `MaHangHienThi` (=`SKU_DEF.SKU_CODE`), KHÁC `MaHang` (=SKU_ID
thô) đang dùng cho 6 báo cáo mua hàng ở đây. Xem đầy đủ công thức/bước
triển khai (gồm resync watermark job Live) ở `bc-ton-kho-0.md`, KHÔNG chép
lại ở đây.

## 6.8. Bản 11.90 — THÊM dòng "Tổng cộng" cho "Đơn đặt hàng"/"Đơn nhập hàng"

**Theo yêu cầu người dùng** — "Với cả báo cáo đơn nhập hàng với cả báo
cáo đơn đặt hàng này cho mình giá trị tổng nha, giống... báo cáo nhập
hàng theo ngành hàng... có giá trị." TRƯỚC ĐÂY 2 báo cáo này KHÔNG bật
`showGrandTotal` chút nào (xem lịch sử bản 9.15 ở
`lib/purchaseOrderRunner.js:appendGrandTotal()`) vì measures có cả
`DonGia` (đơn giá/1 đơn vị) — cộng dồn đơn giá của NHIỀU mặt hàng khác
nhau trong cùng 1 kỳ ra số vô nghĩa.

**Giải quyết**: thêm tham số `excludeMeasureKeys` cho `appendGrandTotal()`
— `definition.showGrandTotalExcludeMeasures: ['DonGia']` loại RIÊNG đơn
giá khỏi phép cộng (cột "Đơn giá" ở dòng "Tổng cộng" hiện trống/"—",
KHÔNG phải 0), VẪN cộng đúng "SL đặt"/"SL nhận"/"Thành tiền" (có ý nghĩa
thật). KHÔNG áp dụng cho "So sánh đặt–nhận" (không được yêu cầu, vẫn giữ
nguyên không có dòng Tổng).

**Triển khai**: `cd rp-server && node scripts/seedPurchaseOrderReports.js`.

## 5b. Kênh mua riêng/mua chung — mã giao dịch (SỬA LẠI bản 10.12, 26/10/2026)

**Bản 9.27** (trước đây, theo yêu cầu người dùng lúc đó) phát hiện VIEW
nguồn bỏ sót 2 mã `130`/`330`, thêm vào `WHERE TRANS_CODE IN (...)`, và
GÁN Ý NGHĨA (SAI, đã xác nhận lại ở bản 10.12):
```
133 = Đặt hàng, mua riêng     130 = Đặt hàng, mua riêng
330 = Đặt hàng, mua chung     333 = Nhập hàng, mua chung (qua Fuji)
```
Tức bản 9.27 coi `133` VÀ `130` là 2 mã CÙNG Ý NGHĨA (đặt hàng mua riêng)
— khiến kênh "mua riêng" KHÔNG CÓ mã nhập hàng nào, chỉ "mua chung" (qua
Fuji) mới có đủ cặp đặt(330)/nhập(333).

**Triệu chứng người dùng báo (26/10/2026)**: lấy báo cáo "Đơn đặt hàng"
chỉ ra dữ liệu mua riêng; lấy "Đơn nhập hàng" chỉ ra dữ liệu mua chung —
đúng hệ quả trực tiếp của lỗi gán sai ở trên (vì `transCode` của "Đơn
nhập hàng" trước bản 10.12 CHỈ lọc `['333']`, không hề có mã nhập nào cho
mua riêng).

**ĐÃ XÁC NHẬN LẠI (26/10/2026, nguyên văn người dùng)**: *"130 là đặt hàng
mua riêng. 133 là nhập hàng mua riêng. 330 là đặt hàng mua chung. 333 là
nhập hàng mua chung."* — tức bản 9.27 gán NHẦM ý nghĩa `133`. Mã đúng:

```
130 = Đặt hàng, mua riêng     133 = Nhập hàng, mua riêng
330 = Đặt hàng, mua chung     333 = Nhập hàng, mua chung (qua Fuji)
```

CẢ 2 kênh đều có ĐỦ cặp đặt/nhập, đối xứng — khác hẳn giả định sai của
bản 9.27 ("mua riêng chỉ có mã đặt, không có mã nhập").

**Đã sửa** (`rp-server/lib/purchaseOrderRunner.js`, `rp-server/scripts/
seedPurchaseOrderReports.js`): `TRANS_CODE_DAT = ['130','330']`,
`TRANS_CODE_NHAP = ['133','333']`, `KENH_MUA_CODES = { rieng: ['130','133'],
chung: ['330','333'] }` — và đổi `transCode` của 4 báo cáo tương ứng (xem
bảng ở mục 5). VIEW nguồn (`dbo.vw_DonDatHangChiNhanh`) KHÔNG cần sửa/chạy
lại — đã `SELECT` nguyên `TRANS_CODE` thô từ trước, ý nghĩa chỉ diễn giải
ở tầng ứng dụng.

**QUAN TRỌNG — phải chạy lại 1 bước sau khi deploy code**: `DefinitionJson`
của 4 báo cáo ("Đơn đặt hàng"/"Đơn nhập hàng"/2 báo cáo "Giá trị ... theo
đơn") đã LƯU SẴN `transCode` CŨ (sai) trong `app.ReportCatalog` từ lần
chạy seed trước — sửa code nguồn KHÔNG tự cập nhật lại các dòng đã lưu.
PHẢI chạy lại `node scripts/seedPurchaseOrderReports.js` (thư mục
rp-server/) sau khi deploy — script này idempotent (UPDATE theo ReportId),
an toàn chạy lại nhiều lần, KHÔNG tạo trùng báo cáo.

## 6. Giới hạn đã biết (v1)

- **ĐÃ GIẢI QUYẾT ở bản 8.92** (không còn là giới hạn): trước đây tưởng
  CHỈ lọc được theo "ngày ĐẶT" — giờ mỗi dòng (`133`/`333`) tự mang ĐÚNG
  ngày của chính giao dịch đó (`EventDate`=`TRAN_DATE`) nhờ đổi nguồn sang
  `STRANS`, nên "Đơn nhập hàng" lọc được theo đúng NGÀY NHẬN thật của
  từng lần nhận, không chỉ ngày đặt gốc.
- KHÔNG có bộ lọc "Siêu thị" trên giao diện ở v1 (yêu cầu ban đầu là xem
  TOÀN BỘ siêu thị cùng lúc) — `__storeScope` vẫn áp dụng đúng cho người
  dùng bị giới hạn phạm vi.
- `D` (đã xoá)/`E` (đã huỷ) vẫn hiện trong mọi báo cáo, có cột "Trạng
  thái" để tự phân biệt — CHƯA tự động loại (cần xác nhận thêm nghiệp vụ
  nếu muốn ẩn mặc định).
