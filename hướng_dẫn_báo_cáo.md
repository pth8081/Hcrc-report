# Hướng dẫn cấu hình báo cáo HCRC

File này gom hướng dẫn **cấu hình từng báo cáo cụ thể** (không phải tài
liệu kiến trúc/kỹ thuật — những cái đó nằm trong `README.md` của từng
service: `etl/README.md`, `rp-server/README.md`, `api-server/README.md`).
Mỗi báo cáo mới dựng xong sẽ có 1 mục hướng dẫn thêm vào đây, theo đúng
thứ tự dựng — không sửa lại hướng dẫn cũ trừ khi báo cáo đó thực sự đổi
cách cấu hình.

Quy ước tên viết tắt dùng xuyên suốt file:
- **DWH** — Data Warehouse (`dwh.ReportFacts`, `dwh.SalesTargets`).
- **etl-admin** — trang quản trị ETL (`http://<host-etl>:5175` lúc phát
  triển, hoặc domain nội bộ lúc triển khai thật — xem
  `deploy/Hướng dẫn triển khai PM2.md`).
- **api-admin** — trang quản trị API Server.
- **rp-user** — trang người dùng/quản trị Report Server, mục "Hệ thống →
  Biểu mẫu" là nơi tạo báo cáo.

---

## 1. Báo cáo doanh thu — toàn bộ dữ liệu từ Data Warehouse

### Khi nào dùng

Dữ liệu "hôm nay" đã có sẵn trong DWH với độ trễ chấp nhận được (ETL đồng
bộ định kỳ vài phút/vài chục phút là đủ, không cần realtime tức thời).
Đây là cách ĐƠN GIẢN HƠN — không cần cấu hình gì ở API Server.

### Bước 1 — etl-admin: đồng bộ dữ liệu doanh thu vào DWH

1. **Nguồn dữ liệu** — thêm kết nối tới từng CSDL nguồn (hoặc 1 nguồn tổng
   hợp nếu bạn có sẵn view gộp nhiều siêu thị). Tài khoản dùng ở đây nên
   CHỈ ĐỌC.
2. **Đồng bộ** — tạo job mới:
   - Loại **"Theo bảng"** — chọn nguồn vừa thêm, duyệt bảng/view thật,
     chọn **Cột khoá (EntityCode)** = mã siêu thị, **Cột ngày
     (EventDate)** = ngày phát sinh doanh thu THẬT (không phải "ngày cập
     nhật"/ngày chạy job), **Cột thời gian cập nhật (watermark)** = cột
     tăng dần dùng để đồng bộ tăng dần.
   - Tick vào **Dimensions** ít nhất: `chain` (`MART`/`MINIMART` — dùng
     cho dòng "Tổng cộng" ở Bước 3), `dienTich`.
   - Tick vào **Measures**: `doanhThu`, `giaoDich`, `laiGop` (hoặc tên bạn
     đặt tương ứng số liệu thật).
   - **Domain** — đặt tên domain, vd `doanhthu_chinhanh` (dùng lại y hệt ở
     mọi bước sau).
   - **BẬT "Giữ lịch sử theo ngày"** — bắt buộc để có "Cùng kỳ năm
     trước", nếu không mỗi ngày sẽ ghi đè ngày trước đó.
   - Lịch chạy (cron) theo tần suất bạn cần — vd `*/15 * * * *` (15 phút).

### Bước 2 — etl-admin: nhập chỉ tiêu tháng

Vào **Nhập chỉ tiêu**, upload file Excel (.xlsx), Domain = ĐÚNG domain ở
Bước 1 (`doanhthu_chinhanh`):

| MaSieuThi | Thang | ChiTieuDoanhThu | ChiTieuGiaoDich | TrangThai |
|---|---|---|---|---|
| BRGHP | 2026-08 | 177798956 | 646 | |
| BRGHD | 2026-08 | 241498448 | 615 | |

Cột `TrangThai` chỉ điền `DaDong` cho siêu thị đã đóng cửa tháng đó — để
trống với siêu thị đang hoạt động bình thường. Giữa tháng có mở/đóng thêm
siêu thị, dùng mục "Sửa / thêm 1 siêu thị" ngay dưới bảng — không cần chỉnh
lại cả file.

> **Riêng 2 trang "Chỉ tiêu Lãnh đạo Tập đoàn"/"Chỉ tiêu HCRC"** (xem
> `etl/README.md` mục "Nhập chỉ tiêu") KHÔNG có ô nhập Domain — mỗi trang
> khoá cứng sẵn 1 Domain riêng (`sales-targets-ldtd`/`sales-targets-hcrc`)
> để 2 nhóm quản lý độc lập không vô tình ghi đè chỉ tiêu của nhau. Khi
> dựng báo cáo composite cho 2 trang đó ở Bước 3 dưới đây, đặt `targetDomain`
> đúng 1 trong 2 chuỗi này (KHÔNG cần trùng `domain` của khối `current`/
> `lastYear` — 2 khối này vẫn đọc domain thực đạt thật như bình thường, chỉ
> khối `target` mới cần trỏ đúng domain khoá cứng tương ứng).

### Bước 3 — rp-user: tạo báo cáo

Vào **Hệ thống → Biểu mẫu → tab "Báo cáo"**, tạo báo cáo mới:

- **Mã báo cáo**: vd `bc-doanh-thu-chi-nhanh`.
- **Tiêu đề**: vd "Báo cáo nhanh doanh thu".
- **Domain**: `doanhthu_chinhanh` (chỉ mang tính khai báo/phân loại cho
  báo cáo composite — không quyết định câu query, mỗi khối bên dưới tự
  khai domain riêng).
- **Trang báo cáo**: chọn 1 trong các trang báo cáo đã có.
- **SourceType**: chọn **"Ghép nhiều nguồn (composite)"**.
- **DefinitionJson**:

```json
{
  "title": "Báo cáo nhanh doanh thu",
  "domain": "doanhthu_chinhanh",
  "filters": [
    { "field": "eventDate", "type": "date", "label": "Ngày báo cáo" }
  ],
  "blocks": [
    { "key": "current", "sourceType": "directDb", "domain": "doanhthu_chinhanh" },
    { "key": "lastYear", "sourceType": "directDb", "domain": "doanhthu_chinhanh", "dateOffsetYears": -1 },
    { "key": "target", "isTarget": true, "targetDomain": "doanhthu_chinhanh" }
  ],
  "columns": [
    { "key": "tenCuaHang", "label": "Siêu thị", "formula": "entityCode" },
    { "key": "dienTich", "label": "Diện tích", "formula": "current.dimensions.dienTich" },
    { "key": "thucDat", "label": "Thực đạt", "formula": "current.measures.doanhThu" },
    { "key": "chiTieu", "label": "Chỉ tiêu", "formula": "target.ChiTieuDoanhThu" },
    { "key": "tyLeDat", "label": "Tỷ lệ đạt (%)", "formula": "ROUND(current.measures.doanhThu / target.ChiTieuDoanhThu * 100, 1)" },
    { "key": "cungKyNamTruoc", "label": "Cùng kỳ năm trước", "formula": "lastYear.measures.doanhThu" },
    { "key": "tyLeLFL", "label": "Tỷ lệ % LFL", "formula": "ROUND(current.measures.doanhThu / lastYear.measures.doanhThu * 100, 1)" }
  ],
  "groupBy": {
    "field": "current.dimensions.chain",
    "groups": [
      { "value": "MART", "label": "Tổng cộng MART" },
      { "value": "MINIMART", "label": "Tổng cộng MINIMART" }
    ],
    "grandTotalLabel": "Tổng cộng",
    "labelColumn": "tenCuaHang"
  }
}
```

Lưu xong, vào **Hệ thống → Phân quyền → (chọn vai trò) → Phân quyền truy
cập**, tick báo cáo vừa tạo vào danh sách được xem — chưa gán thì chỉ vai
trò `admin`/hệ thống thấy được.

### Bước 4 — Kiểm tra

Mở báo cáo trong trang xem báo cáo, chọn "Ngày báo cáo" (mặc định hôm
nay), bấm chạy — kiểm tra: đủ số siêu thị đang hoạt động, đúng nhóm
MART/MINIMART, dòng "Tổng cộng" khớp tổng cộng dồn, siêu thị đánh dấu
`DaDong` không xuất hiện.

---

## 2. Báo cáo doanh thu — dữ liệu "hôm nay" qua API Server, Chỉ tiêu/Cùng kỳ vẫn từ Data Warehouse

### Khi nào dùng

DWH đồng bộ có độ trễ (vd chỉ đồng bộ vài lần/ngày) nhưng bạn cần số liệu
"hôm nay" sát thời gian thực hơn, lấy trực tiếp từ hệ thống bán hàng của
từng siêu thị qua API Server. "Chỉ tiêu" và "Cùng kỳ năm trước" VẪN lấy từ
DWH như Cách 1 — 2 thứ này không cần realtime, và DWH là nơi duy nhất giữ
lịch sử nhiều ngày.

### Bước 1 — api-admin: khai nguồn dữ liệu MỖI siêu thị

Mỗi siêu thị có CSDL bán hàng riêng thì cần khai riêng (đúng mô hình hiện
tại: 1 endpoint realtime = 1 nguồn dữ liệu, không gộp nhiều nguồn cùng lúc
được):

1. **Nguồn dữ liệu** — thêm 1 kết nối cho từng siêu thị (tài khoản CHỈ ĐỌC).
2. **Endpoint realtime** — tạo 1 endpoint (vd đặt tên trùng mã siêu thị,
   hoặc 1 endpoint dùng chung nếu các siêu thị đã gộp sẵn qua 1 view tổng
   hợp phía nguồn — xem `api-server/README.md` mục "Tạo một endpoint
   realtime mới"), chọn nguồn vừa thêm, duyệt bảng/view thật, chọn:
   - **Cột khoá** — mã tra cứu 1 dòng.
   - **Cột sắp xếp** — dùng cho `/list`.
   - **Cột hiển thị** — endpoint realtime trả NGUYÊN tên cột nguồn, KHÔNG
     tự đổi tên được (khác `apiReport`, có tầng chiếu cột riêng). Ghép
     dòng ở Bước 5 CẦN đúng 1 cột tên `entityCode` — nếu bảng nguồn không
     có sẵn cột tên vậy (thường không có, vd cột thật tên `MaCuaHang`),
     **tạo 1 VIEW phía nguồn đổi tên cột trước** rồi trỏ endpoint vào VIEW
     đó thay vì bảng gốc, vd:
     ```sql
     CREATE VIEW dbo.vw_DoanhThuHomNay AS
     SELECT MaCuaHang AS entityCode, DoanhThuHomNay AS doanhThu, ...
     FROM BangDoanhThuThat;
     ```
     (duyệt/chọn VIEW y hệt chọn bảng thật khi tạo endpoint — xem
     `etl/README.md` mục "Hai kiểu đồng bộ" cho ví dụ tương tự bên ETL).

### Bước 2 — api-admin: cấp API key cho rp-server

Vào **Đối tác**, tạo 1 đối tác tên `rp-server`, scope `realtime`, rồi bấm
**"Realtime được gọi"** — tick ĐÚNG (các) endpoint vừa tạo ở Bước 1 (mặc
định đối tác KHÔNG được gọi endpoint nào cho tới khi gán rõ ràng). Lưu lại
API key hiện ra — chỉ hiện MỘT LẦN lúc tạo.

### Bước 3 — rp-user: khai kết nối tới API Server

Vào **Hệ thống → Biểu mẫu → tab "Kết nối API Server"**, tạo kết nối mới:
Tên, Base URL (địa chỉ API Server, vd `http://api-server-host:4002`), API
Key (dán API key ở Bước 2). Bấm "Kiểm tra kết nối" trước khi lưu. Ghi nhớ
số **Id** hiện ở cột đầu bảng — cần dùng ở Bước 5.

### Bước 4 — etl-admin: vẫn cần đồng bộ "Cùng kỳ năm trước" + chỉ tiêu

Giống hệt Bước 1 + Bước 2 của Cách 1 ở trên (đồng bộ domain doanh thu vào
DWH với **"Giữ lịch sử theo ngày" bật**, và nhập chỉ tiêu tháng) — chỉ khác
domain này giờ CHỈ dùng cho "Cùng kỳ năm trước" + "Chỉ tiêu", không cần
dùng cho "hôm nay" nữa (khối "hôm nay" đã chuyển sang gọi API Server).

### Bước 5 — rp-user: tạo báo cáo

Giống Bước 3 của Cách 1, nhưng khối `current` đổi sang gọi API Server:

```json
{
  "title": "Báo cáo nhanh doanh thu (realtime)",
  "domain": "doanhthu_chinhanh",
  "filters": [
    { "field": "eventDate", "type": "date", "label": "Ngày báo cáo" }
  ],
  "blocks": [
    { "key": "current", "sourceType": "apiRealtime", "apiConnectionId": 1, "apiTarget": "ten-endpoint-da-tao-o-buoc-1" },
    { "key": "lastYear", "sourceType": "directDb", "domain": "doanhthu_chinhanh", "dateOffsetYears": -1 },
    { "key": "target", "isTarget": true, "targetDomain": "doanhthu_chinhanh" }
  ],
  "columns": [
    { "key": "tenCuaHang", "label": "Siêu thị", "formula": "entityCode" },
    { "key": "thucDat", "label": "Thực đạt", "formula": "current.doanhThu" },
    { "key": "chiTieu", "label": "Chỉ tiêu", "formula": "target.ChiTieuDoanhThu" },
    { "key": "tyLeDat", "label": "Tỷ lệ đạt (%)", "formula": "ROUND(current.doanhThu / target.ChiTieuDoanhThu * 100, 1)" },
    { "key": "cungKyNamTruoc", "label": "Cùng kỳ năm trước", "formula": "lastYear.measures.doanhThu" }
  ]
}
```

Đổi `apiConnectionId` thành ĐÚNG số Id đã ghi nhận ở Bước 3. **Chú ý khác
biệt cách đọc field** — khối `current` giờ là `apiRealtime` (dữ liệu ĐÃ
PHẲNG do API Server tự trả về, tham chiếu thẳng `current.doanhThu`, KHÔNG
qua `current.measures.doanhThu` như khối `directDb`); khối `lastYear` vẫn
`directDb` nên vẫn lồng qua `measures`. `groupBy` (nếu cần dòng "Tổng
cộng") thêm y hệt Cách 1 — chỉ cần endpoint realtime cũng trả về cột nhóm
(vd `chain`) và field trong `groupBy.field` trỏ đúng `current.chain` thay
vì `current.dimensions.chain`.

**Lưu ý riêng cho khối `apiRealtime`** — bộ lọc "Ngày báo cáo" (`eventDate`)
KHÔNG áp dụng được cho khối này (API Server hiện chưa hỗ trợ lọc động cho
`apiRealtime`, luôn trả trạng thái sống hiện tại của nguồn) — chỉ ảnh
hưởng tới khối `lastYear`/`target`. Chọn 1 ngày trong quá khứ vẫn đổi đúng
"Cùng kỳ năm trước"/"Chỉ tiêu" hiển thị, nhưng cột "Thực đạt" luôn là số
liệu SỐNG tại thời điểm bấm chạy, không phải số liệu của đúng ngày đã
chọn — cần hiểu rõ khác biệt này khi xem lại báo cáo cho 1 ngày trong quá
khứ.

### Bước 6 — Kiểm tra

Giống Bước 4 Cách 1 — thêm 1 bước: gọi thử `GET /api/v1/realtime/<endpoint>/list`
trực tiếp bằng API key (hoặc dùng nút kiểm tra kết nối) TRƯỚC khi chạy thử
báo cáo, để tách riêng lỗi "API Server chưa đúng" khỏi lỗi "báo cáo cấu
hình sai".

---

## Phụ lục — vấn đề dùng chung cho mọi báo cáo doanh thu chi nhánh

**`entityCode` phải khớp CHÍNH XÁC giữa mọi khối** — dữ liệu ETL đồng bộ
(`EntityCode`), file chỉ tiêu (`MaSieuThi`), và cột API Server trả về đều
phải cùng 1 chuỗi mã siêu thị. Lệch 1 ký tự (khoảng trắng, hoa/thường) là
dữ liệu của cùng 1 siêu thị không ghép được vào chung 1 dòng.

**Mở siêu thị mới** — không cần sửa báo cáo. Báo cáo composite không có
danh sách cố định, tự động hiện ra ngay khi có dữ liệu (ETL đồng bộ được,
hoặc endpoint realtime trả về). Nhớ gán đúng `chain` (Dimensions/cột trả
về) nếu dùng `groupBy`, và thêm dòng chỉ tiêu cho tháng đầu tiên.

**Đóng siêu thị** — cách chắc chắn nhất: đánh dấu `TrangThai=DaDong` trong
chỉ tiêu tháng đó (loại hẳn khỏi báo cáo composite, kể cả dòng tổng). Nếu
không đánh dấu, siêu thị tự biến mất khỏi báo cáo NGÀY KHÔNG CÒN dữ liệu
đồng bộ nữa (nhưng ngày trước đó, nếu `KeepHistory` đã bật, vẫn tra cứu lại
đúng như cũ).

**Tài liệu kỹ thuật đầy đủ hơn** (hình dạng JSON đầy đủ, mọi tuỳ chọn của
`blocks`/`groupBy`, cách hoạt động bên trong) — xem `rp-server/README.md`
mục "Báo cáo ghép nhiều nguồn (composite)", `etl/README.md` mục "Nhập chỉ
tiêu" và "Giữ lịch sử theo ngày".

---

## 3. Báo cáo tra cứu 1 mã qua API Server (`lookupField`) — vd Kiểm tra voucher

### Khi nào dùng

Người dùng gõ/quét MỘT mã (voucher, mã thẻ thành viên, số hoá đơn...) và
cần ra ĐÚNG 1 dòng kết quả — khác báo cáo 1 và 2 ở trên (kéo cả danh sách
nhiều dòng). Ví dụ case study: kiểm tra voucher —
- Voucher **chưa sử dụng** → trả trạng thái + ngày hết hạn.
- Voucher **đã sử dụng** → trả trạng thái + ngày sử dụng + người sử dụng +
  vị trí sử dụng (siêu thị).

Cả 2 tình huống xử lý bằng ĐÚNG 1 endpoint — các cột "chỉ có khi đã dùng"
(ngày/người/vị trí sử dụng) để `NULL` khi voucher chưa dùng, báo cáo tự
hiện đúng những cột có giá trị.

**Dữ liệu nằm rải ở NHIỀU bảng thì sao?** Ví dụ bảng `Vouchers` chỉ lưu
`UsedByCustomerId` (mã khách hàng), tên khách hàng thật nằm ở bảng
`Customers` riêng — **api-server tự JOIN, KHÔNG bắt báo cáo/rp-server tự
ghép** (đúng nguyên tắc "client chỉ nhận kết quả"). Xem Bước 2 bên dưới,
mục "Bảng liên kết (tuỳ chọn)". Giới hạn: TỐI ĐA 1 bảng liên kết — cần ghép
từ 3 bảng trở lên (hoặc logic phức tạp hơn 1 JOIN đơn giản) thì tạo VIEW ở
phía CSDL nguồn (gộp sẵn nhiều bảng) rồi trỏ endpoint vào VIEW đó thay vì
cố nhồi vào 1 JOIN.

### Bước 1 — api-admin: khai nguồn dữ liệu OLTP chứa bảng voucher

Trang "Nguồn dữ liệu" — trỏ tới CSDL OLTP đang lưu bảng voucher. Ví dụ có
JOIN (khách hàng nằm bảng riêng):
- `dbo.Vouchers`: `VoucherCode, Status, ExpiryDate, UsedAt, UsedByCustomerId,
  UsedLocation` (`UsedAt/UsedByCustomerId/UsedLocation` để trống khi chưa
  sử dụng).
- `dbo.Customers`: `CustomerId, CustomerName` (bảng liên kết, lấy tên thật
  từ mã khách hàng).

1 CSDL trung tâm là đủ nếu hệ thống voucher không tách theo từng chi nhánh
(khác báo cáo 2, mỗi chi nhánh 1 nguồn riêng).

### Bước 2 — api-admin: tạo endpoint realtime "tra 1 khoá"

Trang "Endpoint realtime" → tạo mới:
- **Endpoint**: `voucher`
- **Nguồn dữ liệu**: nguồn vừa tạo ở Bước 1
- **Bảng**: `dbo.Vouchers`
- **Cột khoá (KeyColumn)**: `VoucherCode`
- **Cột hiển thị**: `VoucherCode, Status, ExpiryDate, UsedAt, UsedByCustomerId, UsedLocation`
- **Cột sắp xếp**: `VoucherCode` (bắt buộc phải chọn dù chế độ tra-1-khoá
  không dùng tới — chỉ `/list` mới cần sắp xếp)
- **Bảng liên kết (tuỳ chọn)** — tick "Thêm bảng/view liên kết":
  - Bảng liên kết: `dbo.Customers`
  - Kiểu nối: `LEFT JOIN` (voucher chưa dùng vẫn hiện được, dù chưa có khách hàng)
  - Cột nối (bảng chính): `UsedByCustomerId`
  - Cột nối (bảng liên kết): `CustomerId`
  - Cột lấy từ bảng liên kết: `CustomerName`

Lưu xong hệ thống tự đối chiếu bảng/cột (CẢ bảng chính lẫn bảng liên kết)
với schema thật (không cần bấm gì thêm). Endpoint này lộ ra 2 cách gọi —
`GET /v1/realtime/voucher/list` (danh sách phân trang) và
`GET /v1/realtime/voucher/{mã}` (tra đúng 1 mã, báo cáo ở Bước 5 dùng cách
này) — kết quả LUÔN có `CustomerName` ghép sẵn, không lộ ra `UsedByCustomerId`
là khoá ngoại của bảng nào.

**2 ô tuỳ chọn thêm (bản 9.62)**, nằm ngay dưới phần bảng liên kết — mặc
định trống, không ảnh hưởng gì nếu không dùng:
- **Bỏ ký tự đầu** — khi mã khách quét/gửi lên thừa 1 ký tự so với giá trị
  lưu CSDL (vd mã voucher thật ở mục 13), điền đúng ký tự đó, hệ thống tự
  bỏ trước khi tra.
- **Chỉ cho xem dòng thoả 1 điều kiện** — chọn 1 cột + `=`/`<>` + giá trị;
  dòng không thoả điều kiện báo "không tìm thấy" ở CẢ tra 1 khoá lẫn
  `/list`, kể cả biết đúng khoá — dùng khi 1 đối tác chỉ được xem 1 TRẠNG
  THÁI của dữ liệu (vd chỉ voucher đã dùng, xem mục 13.1), không phải toàn
  bộ bảng.

### Bước 3 — api-admin: cấp quyền cho rp-server gọi endpoint này

Trang "Đối tác" → tạo (hoặc dùng lại) đối tác cho rp-server, `Scope` có
`realtime`. Vào tab "Endpoint realtime" của đối tác đó, tick chọn
`voucher`. Copy API key (chỉ hiện 1 lần lúc tạo/luân chuyển).

### Bước 4 — rp-user: khai kết nối tới API Server (bỏ qua nếu đã có sẵn)

"Hệ thống → Kết nối API Server" → tạo kết nối, dán API key ở Bước 3. Dùng
lại được cho mọi báo cáo `apiReport`/`apiRealtime` khác đã trỏ cùng API
Server này.

### Bước 5 — rp-user: tạo báo cáo

"Hệ thống → Biểu mẫu" → tạo báo cáo mới:
- **SourceType**: `apiRealtime`
- **DefinitionJson**:

```json
{
  "apiConnectionId": 1,
  "apiTarget": "voucher",
  "lookupField": "voucherCode",
  "filters": [
    { "field": "voucherCode", "label": "Mã voucher", "type": "text" }
  ],
  "columns": [
    { "key": "VoucherCode", "label": "Mã voucher" },
    { "key": "Status", "label": "Trạng thái" },
    { "key": "ExpiryDate", "label": "Ngày hết hạn" },
    { "key": "UsedAt", "label": "Ngày sử dụng" },
    { "key": "CustomerName", "label": "Người sử dụng" },
    { "key": "UsedLocation", "label": "Nơi sử dụng (siêu thị)" }
  ]
}
```

`CustomerName` ở đây là cột LẤY TỪ BẢNG LIÊN KẾT (Bước 2) — báo cáo không
cần biết `Vouchers` với `Customers` là 2 bảng khác nhau, chỉ thấy 1 dòng
kết quả phẳng đã ghép sẵn.

`lookupField` (**bắt buộc để bật chế độ tra-1-khoá**) là tên field trong
`filters` sẽ được gửi làm khoá tra cứu — thiếu mã thì báo cáo trả 0 dòng,
không gọi API Server. `apiConnectionId` lấy từ Bước 4 (xem cột "Id" trên
trang "Kết nối API Server"). Gán quyền xem báo cáo cho vai trò cần dùng ở
trang "Vai trò" như mọi báo cáo khác.

**Giới hạn cố ý**: `lookupField` chỉ nhận ĐÚNG 1 điều kiện lọc (đúng 1
khoá) — không kết hợp thêm điều kiện khác (vd "voucher + loại voucher").
Cần lọc nhiều điều kiện cùng lúc thì dùng SourceType `apiReport` (báo cáo
tổng hợp thật, có lọc động qua `GET /v1/reports/.../run`) thay vì
`apiRealtime`.

### Bước 6 — Kiểm tra

Vào báo cáo, gõ mã voucher **chưa sử dụng** → thấy đúng 1 dòng, cột
`UsedAt/CustomerName/UsedLocation` trống. Gõ mã **đã sử dụng** → thấy đủ
ngày sử dụng + tên khách hàng (ghép từ bảng `Customers`) + nơi sử dụng. Gõ
mã **không tồn tại** → 0 dòng, KHÔNG báo lỗi (được coi là kết quả bình
thường, không phải sự cố hệ thống). Để trống ô mã → 0 dòng ngay, không tốn
lượt gọi API Server nào.

---

## Quy tắc chung — khi nào tạo VIEW, khi nào dùng JOIN có sẵn, khi nào dùng composite

Áp dụng cho MỌI báo cáo mới, không riêng case nào — 2 tình huống hoàn toàn
khác nhau, đừng nhầm lẫn:

### Ghép nhiều bảng TRONG CÙNG 1 CSDL nguồn (ETL, API Server)

| Số bảng cần ghép | ETL (`etl.SyncJobs`) | API Server (`api.RealtimeEndpointDefs`) |
|---|---|---|
| 1 bảng chính + 1 bảng liên kết | Dùng JOIN có sẵn trên giao diện — không cần VIEW | Dùng JOIN có sẵn trên giao diện — không cần VIEW |
| 3 bảng trở lên, hoặc logic phức tạp hơn 1 JOIN đơn giản (điều kiện lọc phức tạp, UNION, subquery...) | **Bắt buộc tạo VIEW** ở CSDL nguồn, trỏ job vào VIEW đó | **Bắt buộc tạo VIEW** ở CSDL nguồn, trỏ endpoint vào VIEW đó |

Cả 2 engine cố ý CHỈ hỗ trợ tối đa 1 bảng liên kết — không mở rộng thêm
(tránh biến chúng thành trình dựng SQL tuỳ ý). Vượt quá 1 bảng thì VIEW là
đường DUY NHẤT, không có cách nào khác.

### Ghép NHIỀU NGUỒN dữ liệu khác nhau để ra 1 báo cáo (Report Server)

**KHÔNG dùng VIEW** — dùng `SourceType='composite'` (mục 1 file này). VIEW
không làm được vì các nguồn có thể khác domain DWH, khác endpoint API
Server, thậm chí khác hẳn hệ thống — SQL không JOIN qua được 1 lượt gọi
HTTP. Report Server tự ghép ở TẦNG ỨNG DỤNG theo `entityCode`, các khối
chạy song song (không tuần tự — xem `rp-server/lib/compositeReportRunner.js`).

### Tóm tắt 1 câu

- Nhiều bảng, CÙNG 1 CSDL → JOIN có sẵn (≤2 bảng) hoặc VIEW (≥3 bảng).
- Nhiều NGUỒN khác nhau (khác domain/endpoint/hệ thống) → composite, không
  phải VIEW.

---

## 4. Báo cáo đối chiếu số liệu siêu thị ↔ trung tâm — gửi qua nội dung email (không phải file đính kèm)

Case thật: "Báo Cáo Nhanh Doanh Thu" — mỗi khung giờ trong ngày, so sánh
doanh thu ghi nhận ở **CSDL từng siêu thị** (phần mềm bán hàng tại điểm
bán, gọi tắt "Thành viên") với doanh thu **CSDL trung tâm** (phần mềm bán
hàng đồng bộ LÊN từ siêu thị, gọi tắt "HO") — lệch nhau quá 100.000đ thì
cảnh báo (tô đỏ). Đây là báo cáo ĐỌC NHANH, hiện ngay trong email, không
cần mở file đính kèm.

### Vì sao KHÔNG lấy thẳng từ Data Warehouse như mục 1/2

DWH bình thường chỉ đồng bộ MỘT nguồn: CSDL trung tâm (HO) → DWH. Số liệu
trong DWH lúc nào cũng RA TỪ trung tâm — dùng DWH để so sánh "siêu thị vs
trung tâm" thì thực chất đang so sánh trung tâm với chính nó, vô nghĩa.
Muốn đối chiếu thật, 2 con số phải đến từ **2 đường đồng bộ ĐỘC LẬP nhau**,
không chung nguồn gốc ở bất kỳ khâu nào.

### Kiến trúc: 2 đường ETL độc lập, gặp nhau ở DWH dưới 2 Domain khác nhau

DWH ở đây chỉ đóng vai trò NƠI CHỨA TẠM để ghép báo cáo (như mọi domain
khác) — KHÔNG phải nguồn sự thật dùng chung cho 2 số liệu, nên không vi
phạm nguyên tắc "không lấy từ data warehouse" nêu trên:

```
CSDL siêu thị #1 ──┐
CSDL siêu thị #2 ──┤   (mỗi siêu thị = 1 etl.DataSources RIÊNG,
       ...         ├──▶  1 etl.SyncJobs RIÊNG) ──▶ dwh.ReportFacts
CSDL siêu thị #33 ──┘         Domain = 'doanhthu_thanhvien'

CSDL trung tâm ─────────────▶ (1 etl.DataSources, 1 etl.SyncJobs) ──▶ dwh.ReportFacts
                                     Domain = 'doanhthu_ho'
```

- **33 kết nối siêu thị**: tạo hàng loạt qua "Nhập hàng loạt" trên
  etl-admin (mục B — file Excel liệt kê Name/Server/Database/Username/...
  33 dòng), mỗi kết nối 1 `etl.SyncJobs` đồng bộ đúng bảng doanh thu của
  CHÍNH siêu thị đó vào Domain `doanhthu_thanhvien`, `EntityCode` = mã
  siêu thị (khớp đúng mã dùng ở Domain `doanhthu_ho` — xem Phụ lục
  "entityCode phải nhất quán" mục 2).
- **1 kết nối trung tâm**: `etl.SyncJobs` đồng bộ CSDL trung tâm (đúng
  bảng phần mềm bán hàng ghi nhận SAU KHI siêu thị gửi lên) vào Domain
  `doanhthu_ho`, cũng `EntityCode` theo mã siêu thị.

Không cần VIEW/JOIN ở bước ETL — mỗi job vẫn đọc 1 bảng của 1 CSDL, đúng
khuôn sẵn có (mục "Quy tắc chung" ở trên).

### Báo cáo: composite ghép 2 Domain theo entityCode

Không cần code mới — dùng ĐÚNG cơ chế composite đã có (mục "Quy tắc
chung"), 2 khối `directDb`, cột "Chênh lệch" là CÔNG THỨC:

```json
{
  "blocks": [
    { "key": "ho", "sourceType": "directDb", "domain": "doanhthu_ho" },
    { "key": "thanhVien", "sourceType": "directDb", "domain": "doanhthu_thanhvien" }
  ],
  "columns": [
    { "key": "entityCode", "label": "STK_ID" },
    { "key": "thanhVien.dimensions.tenSieuThi", "label": "Cửa Hàng/Siêu Thị" },
    { "key": "ho.measures.doanhThu", "label": "HO" },
    { "key": "thanhVien.measures.doanhThu", "label": "Thành viên" },
    { "key": "chenhLech", "label": "Chênh lệch", "formula": "ho.measures.doanhThu - thanhVien.measures.doanhThu" },
    { "key": "tyLeDat", "label": "Tỷ lệ đạt", "formula": "ROUND(thanhVien.measures.doanhThu / ho.measures.doanhThu * 100, 1)" }
  ],
  "groupBy": {
    "field": "thanhVien.dimensions.chain",
    "groups": [
      { "value": "MART", "label": "Tổng cộng MART" },
      { "value": "MINIMART", "label": "Tổng cộng MiniMart" }
    ],
    "labelColumn": "entityCode"
  }
}
```

Siêu thị nào THIẾU 1 trong 2 khối (chưa đồng bộ kịp, hoặc mới mở/đã đóng —
xem Phụ lục) thì cột tương ứng trống, "Chênh lệch" không tính được
(`undefined`) — không lỗi, không làm hỏng dòng khác.

### Lịch gửi: Subject riêng + gửi qua nội dung email + tô đỏ khi vượt ngưỡng

Trang "Hệ thống → Lịch gửi email báo cáo" (đã tạo/sửa lịch cho báo cáo
trên) → điền:

- **Tiêu đề email (Subject)**: `Báo Cáo Nhanh Doanh Thu, Ngày: {ngay}` —
  `{ngay}` tự thay bằng ngày gửi thật (khớp đúng ảnh mẫu thật
  "...Ngày: 30/08/2026"). Để trống thì dùng mẫu mặc định
  `[HCRC] <tên báo cáo> — {ngay}`.
- **Cách gửi**: chọn "Bảng ngay trong nội dung email" (không phải "File
  đính kèm") — người nhận mở email là thấy bảng luôn.
- **Cột kiểm tra ngưỡng**: chọn `chenhLech` (đúng key cột "Chênh lệch" ở
  trên).
- **Ngưỡng cảnh báo**: `100000` — ô "Chênh lệch" nào có trị tuyệt đối vượt
  100.000đ (âm hay dương đều tính) sẽ tô đỏ trong email.

Ngưỡng/cột tô màu lưu THEO TỪNG LỊCH GỬI (không phải cố định trong
`DefinitionJson` báo cáo) — cùng 1 báo cáo có thể có nhiều lịch gửi cho
nhiều nhóm nhận khác nhau, mỗi lịch tự đặt ngưỡng cảnh báo riêng nếu cần.
Có thể tạo nhiều "giờ gửi" trong CÙNG 1 lịch (vd 09:00/13:00/17:00 — xem
mục "Nhiều lần gửi/ngày" trên trang này) để rà soát nhiều lần trong ngày.

**Giới hạn cố ý**: tô màu điều kiện hiện CHỈ áp dụng cho email HTML body —
xem báo cáo trên rp-user hay tải Excel/PDF vẫn ra đúng số, chỉ không tô
màu (phạm vi tô màu rộng hơn — cả màn hình rp-user lẫn Excel/PDF — là việc
làm thêm sau nếu cần).

## 5. Cảnh báo bất thường — tự động phát hiện chi nhánh/thực thể lệch khác thường

Khác "Lịch gửi email báo cáo" (mục 4 — gửi ĐỊNH KỲ, đúng nguyên bảng dù có
bất thường hay không): **Cảnh báo bất thường** chỉ gửi khi CÓ VẤN ĐỀ, và chỉ
liệt kê đúng những thực thể bất thường. Dùng lại BÁO CÁO ĐÃ CÓ — không cần
tạo báo cáo riêng, không giới hạn ở "doanh thu" (dùng được cho số đơn hàng,
tồn kho, tỷ lệ trả hàng... miễn báo cáo trả về 1 dòng/1 thực thể có cột số).
2 chế độ (chọn khi tạo cảnh báo):

- **So kỳ hiện tại/kỳ trước (%)** — chạy báo cáo 2 LẦN, so % chênh lệch với
  kỳ trước/cùng kỳ năm trước. Hợp các chỉ số có tính "theo giai đoạn" (doanh
  thu, số đơn hàng, lượt khách...) — xem mục "Điều kiện" + "Cấu hình" dưới.
- **Ngưỡng tuyệt đối** — chạy báo cáo ĐÚNG 1 LẦN, so trực tiếp với 1 giá trị
  cố định (không cần kỳ so sánh). Hợp các chỉ số dạng "tồn tại tại 1 thời
  điểm" (tồn kho, số dư, công nợ...) — xem mục "Ngưỡng tuyệt đối — vd tồn
  kho" dưới.

### Điều kiện báo cáo phải đáp ứng (chế độ "So kỳ hiện tại/kỳ trước")

- Trả về **1 dòng / 1 thực thể** (vd 1 dòng/chi nhánh) — báo cáo `composite`
  ở mục 1/mục 4 đúng dạng này.
- Có **đúng 1 bộ lọc kiểu "Khoảng ngày" (dateRange)** — đây là bộ lọc hệ
  thống sẽ TỰ DỊCH sang kỳ so sánh mỗi lần chạy. Báo cáo mục 1 hiện dùng
  filter kiểu **"Ngày" (date)** đơn (`eventDate`) — cần đổi hoặc thêm 1
  filter kiểu `dateRange` trong `DefinitionJson.filters` mới dùng được tính
  năng này, vd:
  ```json
  { "field": "khoangNgay", "type": "dateRange", "label": "Khoảng ngày" }
  ```
  (báo cáo `composite` cần tự đọc field này trong công thức nếu muốn lọc
  DWH theo khoảng chứ không phải đúng 1 ngày — xem cách các `blocks` khác
  dùng `dateOffsetYears`/tham chiếu `filters` hiện có).

### Cấu hình (trang "Hệ thống → Cảnh báo bất thường")

Ví dụ dựa trên báo cáo "Báo cáo nhanh doanh thu" ở mục 1 (cột `tenCuaHang`/
`thucDat`):

- **Báo cáo theo dõi**: chọn báo cáo đã có filter `dateRange`.
- **Bộ lọc khoảng ngày (kỳ hiện tại)**: chọn preset tương đối, vd "7 ngày
  qua" — tính lại đúng lúc chạy, không cố định 1 khoảng ngày mãi mãi (cùng
  cơ chế preset ở "Lịch gửi email báo cáo").
- **Cột xác định "thực thể"**: `tenCuaHang`.
- **Cột số cần theo dõi**: `thucDat`.
- **So với kỳ nào**: "Kỳ liền trước" (vd so 7 ngày này với 7 ngày ngay
  trước) hoặc "Cùng kỳ năm trước" (mùa vụ/Tết nên dùng cách này để không so
  nhầm ngày thường với ngày cao điểm).
- **Ngưỡng cảnh báo**: vd `20` (%) — chi nhánh nào lệch quá 20% so với kỳ
  so sánh (tăng HOẶC giảm) mới vào email.
- **Lịch kiểm tra**: cron, vd `0 7 * * *` (7h sáng hàng ngày).
- **Người nhận**: danh sách email, phân tách dấu phẩy.

Bấm **"Kiểm tra ngay"** để thử ngay không cần đợi tới giờ đã đặt — nếu
không có gì bất thường sẽ báo "không có gì bất thường, không gửi email"
(không gửi mail rỗng).

### Đọc kết quả

Mỗi dòng trong email là 1 thực thể vượt ngưỡng: giá trị kỳ này, giá trị kỳ
so sánh, % chênh lệch, và ghi chú riêng cho 2 trường hợp đặc biệt — **"Mới
phát sinh"** (không có ở kỳ so sánh, vd chi nhánh mới mở) và **"Về 0 ở kỳ
này"** (có ở kỳ so sánh nhưng kỳ này bằng 0, vd chi nhánh đóng cửa/mất dữ
liệu đồng bộ) — cả 2 trường hợp này LUÔN vượt ngưỡng (không tính % thật với
mẫu số 0), cần xem GHI CHÚ để hiểu đúng thay vì đọc thẳng con số %.

### Ngưỡng tuyệt đối — vd cảnh báo sắp hết hàng (tồn kho)

Khác chế độ so kỳ % ở trên — chế độ này **không cần kỳ so sánh**, không bắt
buộc báo cáo phải có bộ lọc khoảng ngày (vẫn dùng được nếu có, chỉ để lọc cố
định, không tự dịch kỳ). Giả sử đã có báo cáo "Tồn kho hiện tại" (đọc từ
domain ETL đồng bộ tồn kho — coi mỗi dòng là 1 SKU/chi nhánh, xem mục 6 cho
cách coi 1 SKU × 1 chi nhánh là 1 thực thể riêng nếu cần):

- **Chế độ**: chọn "Ngưỡng tuyệt đối".
- **Báo cáo theo dõi**: chọn báo cáo "Tồn kho hiện tại".
- **Cột xác định "thực thể"**: `maSKU` (hoặc `maSKU_maChiNhanh` nếu theo
  dõi riêng từng chi nhánh).
- **Cột số cần theo dõi**: `soLuongTon`.
- **Chiều ngưỡng**: "Thấp hơn ngưỡng" (sắp hết hàng) — chọn "Cao hơn
  ngưỡng" nếu muốn cảnh báo TỒN KHO Ứ ĐỌNG thay vì sắp hết.
- **Giá trị ngưỡng**: vd `10` — SKU nào còn dưới 10 đơn vị mới vào email.
- **Lịch kiểm tra**: cron, vd `0 8 * * *` (8h sáng hàng ngày, hoặc dày hơn
  nếu cần theo dõi sát).
- **Người nhận**: danh sách email, phân tách dấu phẩy.

Email chỉ liệt kê 2 cột: Thực thể + Giá trị hiện tại (không có "kỳ so
sánh"/"% chênh lệch" — không áp dụng cho chế độ này), sắp xếp gần ngưỡng
nhất lên đầu (thấp nhất trước với chiều "Thấp hơn", cao nhất trước với
chiều "Cao hơn").

## 6. Chỉ tiêu theo ngành hàng/SKU — mở rộng "Chỉ tiêu chi nhánh" (mục 1) xuống 1 cấp

Mục 1 lưu chỉ tiêu **theo cả siêu thị** — mỗi thực thể (`EntityCode`) là 1
siêu thị. Muốn theo dõi chỉ tiêu **theo ngành hàng trong TỪNG siêu thị**
(vd siêu thị BRGHP: ngành Thực phẩm đạt bao nhiêu % chỉ tiêu, ngành Điện máy
đạt bao nhiêu %) — KHÔNG cần bảng/tính năng mới, chỉ cần coi **"1 siêu thị ×
1 ngành hàng" là 1 thực thể riêng** (đúng nguyên tắc `EntityCode` đã dùng
xuyên suốt — thực thể không nhất thiết là 1 siêu thị vật lý).

**Điều kiện**: dữ liệu bán hàng tại nguồn (từng ST/trung tâm) phải có sẵn mã
ngành hàng trên TỪNG DÒNG bán hàng — không có thì chỉ làm được phần NHẬP
CHỈ TIÊU (dưới), chưa so sánh được với thực đạt.

### Bước 1 — Nguồn: tạo VIEW ghép "Mã thực thể" = SiêuThị_NgànhHàng

ETL job "Theo bảng" chỉ nhận **1 cột có sẵn** làm "Cột khoá (EntityCode)"
(không gõ được biểu thức) — cần 1 VIEW tại nguồn tự ghép sẵn cột này (đúng
"Quy tắc chung" ở trên — tạo VIEW khi cần tính toán/ghép trước khi ETL đọc):

```sql
CREATE VIEW dbo.vw_DoanhThuTheoNganhHang AS
SELECT
    MaSieuThi + '_' + MaNganhHang AS MaThucThe,  -- Cột khoá (EntityCode)
    MaSieuThi,
    MaNganhHang,
    NgayBan AS EventDate,                        -- Cột ngày
    SUM(ThanhTien) AS DoanhThu,
    NgayCapNhat AS UpdatedAt                      -- Cột watermark
FROM dbo.ChiTietBanHang
GROUP BY MaSieuThi, MaNganhHang, NgayBan, NgayCapNhat;
```

(Đổi tên bảng/cột đúng CSDL thật — đây chỉ là ví dụ khung.)

### Bước 2 — etl-admin: đồng bộ thực đạt theo ngành hàng

Tạo job "Theo bảng" MỚI (tách riêng job doanh thu toàn siêu thị ở mục 1):

- **Bảng nguồn**: `dbo.vw_DoanhThuTheoNganhHang` vừa tạo.
- **Cột khoá (EntityCode)**: `MaThucThe` (đã ghép sẵn trong VIEW).
- **Cột ngày**: `EventDate`. **Cột watermark**: `UpdatedAt`.
- **Dimensions**: tick `MaSieuThi`, `MaNganhHang` — để báo cáo lọc/hiện tên
  cột riêng mà không cần tự tách chuỗi `MaThucThe`.
- **Measures**: tick `DoanhThu`.
- **Domain**: đặt tên RIÊNG, vd `doanhthu_nganhhang` (khác domain
  `doanhthu_chinhanh` ở mục 1 — 2 domain độc lập, không đụng nhau).
- **BẬT "Giữ lịch sử theo ngày"** — cần cho "Cùng kỳ năm trước" nếu dùng.

### Bước 3 — etl-admin: nhập chỉ tiêu theo ngành hàng

Vào **Nhập chỉ tiêu**, upload file Excel, Domain = `doanhthu_nganhhang`
(ĐÚNG domain Bước 2), thêm cột `MaNganhHang` (TUỲ CHỌN — xem
`etl/lib/salesTargetsImport.js`):

| MaSieuThi | Thang | MaNganhHang | ChiTieuDoanhThu |
|---|---|---|---|
| BRGHP | 2026-08 | THUCPHAM | 50000000 |
| BRGHP | 2026-08 | DIENMAY | 30000000 |
| BRGHD | 2026-08 | THUCPHAM | 68000000 |

Dòng có `MaNganhHang` được lưu với mã thực thể ghép
`<MaSieuThi>_<MaNganhHang>` — **PHẢI khớp CHÍNH XÁC** cách VIEW ở Bước 1
ghép (`MaSieuThi + '_' + MaNganhHang`, cùng dấu gạch dưới, cùng thứ tự)
thì báo cáo composite ở Bước 4 mới ghép đúng dòng thực đạt với dòng chỉ
tiêu (ghép theo `EntityCode`, xem `rp-server/lib/compositeReportRunner.js`).
Vẫn dùng được trang "Sửa / thêm 1 siêu thị" cho từng dòng lẻ — gõ Mã thực
thể dạng `BRGHP_THUCPHAM` và thêm `MaSieuThi`/`MaNganhHang` vào ô JSON.

### Bước 4 — rp-user: tạo báo cáo composite theo ngành hàng

Giống hệt mục 1 (Bước 3), chỉ đổi domain cả 3 khối sang
`doanhthu_nganhhang`, và thêm cột hiện tên siêu thị/ngành hàng riêng:

```json
{
  "title": "Chỉ tiêu theo ngành hàng",
  "domain": "doanhthu_nganhhang",
  "filters": [
    { "field": "eventDate", "type": "date", "label": "Ngày báo cáo" }
  ],
  "blocks": [
    { "key": "current", "sourceType": "directDb", "domain": "doanhthu_nganhhang" },
    { "key": "target", "isTarget": true, "targetDomain": "doanhthu_nganhhang" }
  ],
  "columns": [
    { "key": "maSieuThi", "label": "Siêu thị", "formula": "current.dimensions.MaSieuThi" },
    { "key": "nganhHang", "label": "Ngành hàng", "formula": "current.dimensions.MaNganhHang" },
    { "key": "thucDat", "label": "Thực đạt", "formula": "current.measures.DoanhThu" },
    { "key": "chiTieu", "label": "Chỉ tiêu", "formula": "target.ChiTieuDoanhThu" },
    { "key": "tyLeDat", "label": "Tỷ lệ đạt (%)", "formula": "ROUND(current.measures.DoanhThu / target.ChiTieuDoanhThu * 100, 1)" }
  ],
  "groupBy": {
    "field": "current.dimensions.MaSieuThi",
    "groups": [
      { "value": "BRGHP", "label": "Tổng cộng BRGHP" },
      { "value": "BRGHD", "label": "Tổng cộng BRGHD" }
    ],
    "grandTotalLabel": "Tổng cộng toàn hệ thống",
    "labelColumn": "nganhHang"
  }
}
```

`groupBy` ở đây gộp theo SIÊU THỊ (mỗi siêu thị 1 dòng "Tổng cộng" cộng dồn
mọi ngành hàng) — đổi `field` sang `current.dimensions.MaNganhHang` nếu
muốn gộp theo NGÀNH HÀNG (mỗi ngành 1 dòng tổng cộng dồn mọi siêu thị)
thay vì theo siêu thị — tuỳ mục đích xem báo cáo.

**Thực thể thiếu 1 trong 2 khối** (chưa đồng bộ kịp thực đạt, hoặc chưa
nhập chỉ tiêu ngành hàng đó) — cột tương ứng trống, không lỗi, giống hành
vi đã có ở mục 1.

## 7. Xác thực HCRC Workspace + Đồng bộ tài khoản người dùng

Mục đích: người dùng thường (không phải Admin hệ thống) đăng nhập report
server (rp-user) bằng ĐÚNG tài khoản/mật khẩu bên hệ thống nội bộ "HCRC
Workspace" — không phải tạo/nhớ thêm 1 mật khẩu riêng cho report server —
và họ tên/phòng ban/chức danh/nơi làm việc/điện thoại được đồng bộ về để phân quyền
(nhóm quyền theo Vai trò/`app.Roles`, hoặc quyền riêng 1 người bằng cách
tạo 1 Vai trò chỉ gán cho đúng người đó). Vai trò Admin (hệ thống) LUÔN
xác thực bằng mật khẩu local ở report server, không phụ thuộc HCRC
Workspace.

Dưới đây là ĐÚNG 2 API HCRC Workspace đã công bố (bản v1.97) — cấu hình
Base URL + khoá API ở trang "Xác thực HCRC Workspace" →
`/system/hcrc-workspace` (đường dẫn 2 endpoint đã điền sẵn đúng mặc định
bên dưới, không cần gõ lại trừ khi bên HCRC Workspace đổi).

### 7.1 Xác thực & khoá API

Mọi request gửi tới cả 2 endpoint bên dưới đều kèm header:

```
Authorization: Bearer <khoá API do HCRC Workspace cấp>
```

- Khoá API chỉ hiển thị **đúng 1 lần** lúc quản trị viên HCRC Workspace
  tạo — nếu lộ/không dùng nữa phải báo họ **thu hồi** và cấp khoá mới
  (không có cách lấy lại khoá cũ).
- Giới hạn mặc định **300 lượt/15 phút/địa chỉ IP nguồn**, áp dụng chung
  cho cả 2 endpoint.
- Nếu report server gọi từ (các) IP tĩnh cố định, gửi danh sách IP đó cho
  quản trị viên HCRC Workspace để họ bật thêm lớp giới hạn theo IP (không
  cấu hình gì thêm ở report server) — gọi từ IP không nằm trong danh sách
  sẽ bị từ chối `403` dù khoá đúng.

### 7.2 Xác thực tài khoản — gọi MỖI LẦN người dùng đăng nhập

```
POST {BaseUrl}{VerifyPath}   (mặc định VerifyPath = "/api/external/verify-credentials")
Headers: Authorization: Bearer <khoá API>
         Content-Type: application/json
Body:    { "account": "...", "password": "..." }

200 OK   { "success": true }
200 OK   { "success": false, "error": "Tài khoản hoặc mật khẩu không chính xác" }
```

- **Sai tài khoản/mật khẩu vẫn trả `200 OK`** kèm `success: false` — KHÔNG
  phải `401`. Report server chỉ coi là đăng nhập sai khi nhận đúng
  `success: false` ở mã `200`.
- `400/401/403/429/500` (thiếu tham số/khoá API sai hoặc bị thu hồi/IP
  không được phép/gọi quá tần suất/lỗi máy chủ họ) — report server coi là
  "dịch vụ xác thực tạm thời không khả dụng", trả lỗi 503 riêng cho người
  đăng nhập, **KHÔNG tính vào số lần đăng nhập sai** (không khoá tài
  khoản oan vì lỗi cấu hình/hạ tầng không phải do người dùng gõ sai).
- Gọi endpoint này sai mật khẩu 5 lần liên tiếp cho cùng 1 tài khoản sẽ bị
  HCRC Workspace tự khoá tạm 15 phút (dùng chung bộ đếm với đăng nhập nội
  bộ của họ) — report server không cần tự làm thêm gì cho việc này.
- Report server timeout sau 8 giây nếu không phản hồi.

### 7.3 Đồng bộ danh bạ nhân sự — gọi khi admin bấm "Đồng bộ tài khoản"
(trang "Người dùng", bấm tay, KHÔNG tự động chạy theo giờ)

```
GET {BaseUrl}{DirectoryPath}   (mặc định DirectoryPath = "/api/external/users")
Headers: Authorization: Bearer <khoá API>

200 OK — mảng toàn bộ danh bạ
[
  {
    "position": "Văn phòng",
    "username": "nva",
    "name": "Nguyễn Văn A",
    "phone": "0901234567",
    "dept": "Phòng Kinh Doanh",
    "jobTitle": "Chuyên viên"
  },
  ...
]
```

Đúng 6 trường, không hơn — response **không bao giờ** kèm mật khẩu/hash/mã
PIN/email/trạng thái hoạt động:

| Trường | Ý nghĩa | report server lưu vào |
|---|---|---|
| `username` | Mã nhân viên — định danh **duy nhất/không đổi** của mỗi nhân sự | `Username` (khoá đồng bộ) |
| `name` | Tên nhân viên | `FullName` |
| `dept` | Phòng | `Department` |
| `jobTitle` | Chức danh | `Position` |
| `position` | Nơi làm việc — `"Văn phòng"` hoặc `"Siêu Thị"` (KHÁC "chức danh") | `WorkLocation` |
| `phone` | Điện thoại | `Phone` |

- **Không có `email`** — cột `Email` trên report server vẫn còn (đổi tay
  được ở trang "Người dùng"), nhưng "Đồng bộ tài khoản" KHÔNG đụng vào,
  tránh xoá mất giá trị admin đã tự nhập.
- **Không có trường trạng thái hoạt động riêng** (không `active`) — report
  server chỉ dựa vào việc 1 `username` còn xuất hiện trong mảng trả về
  hay không: biến mất khỏi danh bạ (nghỉ việc/đổi mã nhân viên) → report
  server tự động **khoá** tài khoản tương ứng (nếu trước đó đã từng đồng
  bộ), không cần thao tác tay.
- Report server ghép quyền như sau mỗi lần đồng bộ:
  - `username` MỚI (chưa từng thấy, và chưa tồn tại trong report server
    dưới bất kỳ hình thức nào) → tạo tài khoản mới, mặc định **CHƯA cho
    phép kết nối** (admin phải vào trang "Người dùng" bấm "Cho phép kết
    nối" từng người, và "Gán vai trò" để họ thấy được báo cáo nào).
  - `username` ĐÃ đồng bộ trước đó → chỉ cập nhật lại họ tên/phòng ban/
    chức danh/nơi làm việc/điện thoại, KHÔNG đụng quyền/trạng thái admin
    đã cấu hình (vd admin đã đổi tài khoản đó sang xác thực Local).
  - `username` trùng với 1 tài khoản report server ĐÃ CÓ nhưng KHÔNG PHẢI
    do đồng bộ tạo ra (vd trùng tên với tài khoản Admin local) → BỎ QUA,
    không tự gộp — admin tự xử lý tay nếu đúng là cùng 1 người.

Không có lịch tự động — mỗi lần công ty có người mới/nghỉ việc/đổi phòng
ban, admin vào trang "Người dùng" bấm lại "Đồng bộ tài khoản" khi cần.

### 7.4 Mã lỗi chung (áp dụng cả 2 endpoint)

| Mã | Ý nghĩa |
|----|---------|
| 200 | Request hợp lệ và đã xử lý (kể cả khi `success: false`) |
| 400 | Thiếu tham số bắt buộc |
| 401 | Khoá API thiếu/sai/đã bị thu hồi |
| 403 | Khoá API đúng nhưng IP gọi không nằm trong danh sách cho phép |
| 404 | Chỉ `GET /users?account=` với username không tồn tại (report server không dùng tham số này — luôn gọi lấy toàn bộ) |
| 429 | Gọi quá tần suất (300 lượt/15 phút/IP mặc định) |
| 500 | Lỗi phía máy chủ HCRC Workspace |

Định dạng lỗi chung (400/401/403/404/429/500): `{ "error": "Mô tả lỗi" }`.

## 8. Biểu đồ (visualization) cho báo cáo — hướng Power BI

### Khi nào dùng

Mặc định mọi báo cáo hiện dạng bảng số (`DataTable`). Thêm khoá
`"visualization"` vào `DefinitionJson` (áp dụng cho **mọi** `SourceType` —
`directDb`, `composite`, `apiReport`...) để rp-user vẽ biểu đồ thay bảng,
kèm nút "📋 Xem bảng" để người xem tự chuyển qua lại — không cần đổi gì ở
CSDL hay backend, `DefinitionJson` vẫn sửa qua đúng ô textarea JSON như
trước (rp-server tự forward nguyên `visualization` sang rp-user, không lọc
bớt như 3 trường nội bộ `dataSourceId`/`apiConnectionId`/`blocks`).

### Cấu trúc

```json
"visualization": {
  "type": "bar",
  "xField": "tenCuaHang",
  "valueFields": ["thucDat", "chiTieu"]
}
```

- **`type`**: `"bar"` | `"line"` | `"pie"` | `"kpi"` | `"pivot"` (xem cấu
  trúc riêng của `"pivot"` bên dưới — dùng `rowField`/`colField` thay vì
  `xField`/`valueFields`).
- **`xField`**/**`valueFields`**: dùng ĐÚNG `key` đã khai trong
  `columns` phía trên (KHÔNG phải path thô kiểu `current.measures.x`) — vì
  dữ liệu tới lúc vẽ biểu đồ đã được chiếu phẳng theo `columns`, không cần
  biết field gốc nằm ở Dimensions/Measures/khối nào.
- **`"bar"`/`"line"`**: `xField` là trục ngang (thường là tên thực thể/mốc
  thời gian), `valueFields` vẽ 1 cột/đường MỖI PHẦN TỬ trong mảng (nhiều
  chuỗi số so sánh cạnh nhau được, vd "Thực đạt" cạnh "Chỉ tiêu" như ví dụ
  mục 1 ở trên).
- **`"pie"`**: chỉ dùng `valueFields[0]` (đúng ngữ nghĩa biểu đồ tròn —
  "phần trăm của tổng" chỉ có ý nghĩa với 1 chuỗi số).
- **`"kpi"`**: không cần `xField` — mỗi phần tử trong `valueFields` vẽ 1
  thẻ số tổng (cộng dồn toàn bộ dòng; nếu báo cáo có `groupBy` với dòng
  "Tổng cộng" chính thì dùng thẳng dòng đó, không cộng lại).
- Dòng "Tổng cộng"/"Tổng nhóm" (`groupBy`, xem mục 4) tự động **không** vẽ
  lên bar/line/pie (chỉ có ý nghĩa trong bảng số, lẫn vào biểu đồ sẽ làm
  méo trục) — riêng `"kpi"` thì NGƯỢC LẠI, ưu tiên dùng đúng dòng tổng đó.

### Ví dụ đầy đủ — thêm biểu đồ cho báo cáo mục 1

Thêm đúng 1 khoá vào `DefinitionJson` đã có ở mục 1 (giữ nguyên `columns`/
`blocks`/`groupBy`), không cần sửa gì khác:

```json
{
  "title": "Báo cáo nhanh doanh thu",
  "domain": "doanhthu_chinhanh",
  "blocks": [ "... giữ nguyên như mục 1 ..." ],
  "columns": [ "... giữ nguyên như mục 1 ..." ],
  "groupBy": { "...": "giữ nguyên như mục 1" },
  "visualization": {
    "type": "bar",
    "xField": "tenCuaHang",
    "valueFields": ["thucDat", "chiTieu"]
  }
}
```

### `"type": "pivot"` — bảng chéo (cross-tab) + drill-down

```json
"visualization": {
  "type": "pivot",
  "rowField": "chain",
  "colField": "entityCode",
  "valueField": "doanhThu",
  "agg": "sum"
}
```

- `rowField`/`colField`: 2 trường dùng để nhóm theo hàng/cột (cùng quy tắc
  `key` như trên) — vd nhóm theo "Chuỗi" (hàng) x "Siêu thị" (cột).
- `valueField`: trường số cộng dồn vào từng ô.
- `agg` (mặc định `"sum"`): `"sum"` | `"avg"` | `"count"` — `"count"` đếm
  SỐ DÒNG rơi vào ô đó, không quan tâm `valueField` có phải số hay không.
- Tự động thêm dòng/cột "Tổng" + góc "Tổng" chung — tính từ TOÀN BỘ dòng
  gốc khớp điều kiện (không phải cộng lại các ô đã tổng hợp), đúng cho cả
  `"avg"` (không phải "trung bình của các trung bình").
- **Drill-down**: bấm vào 1 ô số → xổ ra bảng chi tiết đúng các dòng gốc
  tạo nên ô đó (dùng lại dữ liệu ĐÃ TẢI, không gọi lại API) — bấm lại (hoặc
  "Đóng") để thu gọn.
- Nhiều dòng cùng `(rowField, colField)` được **cộng dồn** vào 1 ô (đúng
  hành vi pivot chuẩn) — vd báo cáo có cột `eventDate` riêng (chi tiết theo
  ngày) nhưng pivot theo `chain x entityCode` thì mọi ngày trong khoảng đã
  lọc gộp thành 1 số duy nhất mỗi ô, xem chi tiết từng ngày qua drill-down.

### Giới hạn hiện tại (bản đầu)

- Chỉ admin định nghĩa sẵn `visualization` lúc tạo/sửa báo cáo — người
  dùng cuối KHÔNG tự chọn loại biểu đồ/trường vẽ (chỉ chuyển "xem bảng" ↔
  "xem biểu đồ"/"xem pivot" của ĐÚNG cấu hình admin đã đặt).
- Dashboard nhiều biểu đồ + lọc chéo — xem mục 9. Drill-through (nhảy sang
  báo cáo KHÁC đã lọc sẵn) — xem mục 10.

## 9. Dashboard nhiều biểu đồ + lọc chéo — hướng Power BI

### Khi nào dùng

Khi cần XEM NHIỀU báo cáo (đã tạo ở "Biểu mẫu → Báo cáo", mục 8) CÙNG lúc
trên 1 màn hình, thay vì mở từng cái riêng — vào "Biểu mẫu → Dashboard" để
tạo, người dùng cuối xem ở mục "Dashboard" (menu có sẵn). Dashboard KHÔNG
định nghĩa lại nguồn dữ liệu/công thức riêng — mỗi ô ("tile") chỉ TRỎ TỚI 1
`reportId` đã có, dùng lại nguyên `visualization` đã khai ở báo cáo đó.

### Cấu trúc `DefinitionJson`

```json
{
  "tiles": [
    { "key": "doanhThuChiNhanh", "reportId": "doanhthu-chinhanh" },
    { "key": "topSanPham", "reportId": "top-san-pham", "title": "Top sản phẩm" }
  ]
}
```

- **`key`**: định danh riêng của ô trong dashboard (không trùng nhau) —
  KHÔNG phải `reportId`, vì 1 báo cáo có thể xuất hiện ở nhiều ô/dashboard
  khác nhau.
- **`reportId`**: phải khớp 1 báo cáo đã có trong "Biểu mẫu → Báo cáo" —
  lưu dashboard sẽ báo lỗi ngay nếu gõ sai/báo cáo đã bị xoá.
- **`title`** (tuỳ chọn): tên hiện trên ô — để trống thì dùng đúng `Title`
  của báo cáo nguồn.

### Quyền xem

KHÔNG có bảng phân quyền riêng cho từng dashboard/từng ô — 2 lớp quyền sẵn
có tự động áp dụng, không cần cấu hình thêm:
1. Mục menu "Dashboard" (`app.MenuItems`, mã `dashboard`) — vào được trang
   hay không do `RoleMenuAccess` như mọi mục menu khác.
2. TỪNG Ô tự lọc theo đúng `app.RoleReportAccess` của báo cáo nó trỏ tới
   (gọi thẳng `GET/POST /api/reports/:reportId` đã có sẵn, không có API
   "chạy dashboard" riêng bỏ qua bước này) — vai trò không có quyền xem 1
   báo cáo thì ô tương ứng tự BIẾN MẤT khỏi dashboard, không hiện lỗi.

### Lọc chéo (cross-filter)

Bấm vào 1 điểm/cột/lát bất kỳ trên biểu đồ (bar/line/pie) ở MỘT ô sẽ lọc
LẠI toàn bộ các ô còn lại theo đúng trường đã bấm — không cần khai báo
"ô nào lọc theo ô nào" trong `DefinitionJson`:

- Field lọc dùng ĐÚNG tên `key` đã khai trong `columns`/`xField` của báo
  cáo nguồn (vd bấm cột "Chi nhánh" trên biểu đồ tile1 → lọc chéo theo
  field `chiNhanh`).
- MỌI ô khác tự chạy lại với bộ lọc này — ô nào không khai field đó trong
  `filters` của báo cáo mình thì rp-server tự bỏ qua (không lỗi), nên
  không có gì phải cấu hình thêm ở phía tile.
- Thanh "Đang lọc chéo" phía trên hiện các field đang áp dụng, bấm ✕ từng
  cái hoặc "Xoá hết lọc" để bỏ.
- Bảng Pivot (mục 8) KHÔNG phát lọc chéo khi bấm — click trong pivot vẫn
  chỉ để drill-down (xổ dữ liệu chi tiết), tránh 1 thao tác bấm mang 2 ý
  nghĩa khác nhau gây nhầm lẫn.

## 10. Drill-through — bấm 1 điểm nhảy sang báo cáo KHÁC đã lọc sẵn

### Khác gì drill-down (mục 8, pivot)

- **Drill-down** (pivot): xổ ra dữ liệu CHI TIẾT của CÙNG báo cáo, dùng lại
  dữ liệu ĐÃ TẢI, không gọi API mới — vd bấm ô "Tổng doanh thu Q1" xem
  từng dòng gộp nên số đó.
- **Drill-through** (mục này): nhảy sang MỘT báo cáo KHÁC (đã tạo sẵn ở
  "Biểu mẫu"), tự lọc theo giá trị vừa bấm — vd bấm cột "Chi nhánh A" trên
  biểu đồ tổng quan → mở báo cáo "Danh sách đơn hàng" đã lọc sẵn theo chi
  nhánh đó.

### Cấu trúc

Thêm khoá `drillThrough` vào TRONG `visualization` đã có (mục 8):

```json
"visualization": {
  "type": "bar",
  "xField": "tenCuaHang",
  "valueFields": ["thucDat"],
  "drillThrough": { "field": "maCuaHang", "targetReportId": "chi-tiet-don-hang" }
}
```

- **`field`**: tên field LỌC ở báo cáo ĐÍCH (khớp `filters[].field` của báo
  cáo đích, KHÔNG nhất thiết trùng `xField` của báo cáo nguồn — vd nguồn
  nhóm theo tên chi nhánh để hiển thị đẹp, đích lọc theo mã chi nhánh).
- **`targetReportId`**: `ReportId` của báo cáo đích — phải là báo cáo đã có
  và người xem phải có quyền (`app.RoleReportAccess`) mới mở được, đúng
  luật phân quyền hiện có (không có đường tắt bỏ qua quyền qua drill-through).
- Giá trị lọc luôn lấy từ điểm THẬT SỰ vừa bấm trên biểu đồ nguồn.

### Chỉ áp dụng cho bar/line/pie

`drillThrough` CHỈ có tác dụng khi bấm vào 1 cột/đường/lát trên biểu đồ
bar/line/pie ở trang Báo cáo (`/reports`) — KHÔNG áp dụng cho:
- **`"kpi"`**: 1 thẻ số cộng dồn TOÀN BỘ dòng, không có 1 giá trị đơn lẻ
  nào để lọc báo cáo đích theo đó.
- **`"pivot"`**: bấm ô pivot đã dành riêng cho drill-down (xem mục 8) —
  tránh 1 thao tác bấm mang 2 ý nghĩa khác nhau.
- **Tile trong Dashboard** (mục 9): bấm biểu đồ trong dashboard đã dành
  riêng cho lọc chéo giữa các tile — `drillThrough` bị BỎ QUA nếu khai ở
  báo cáo đang dùng làm tile (không xung đột, chỉ đơn giản không áp dụng).

### Sau khi nhảy sang báo cáo đích

Trang `/reports` VẪN LÀ TRANG CŨ (không mở tab/route mới) — chỉ tự chuyển
báo cáo đang chọn + tự điền bộ lọc + tự chạy ngay (không cần bấm "Lọc" lại
lần nữa), cây menu bên trái (xem mục trang "Báo cáo" ở phần đầu tài liệu
này) tự mở đúng nhóm/nhóm con chứa báo cáo đích. Muốn quay lại báo cáo
trước, bấm lại tên báo cáo đó trên cây như bình thường — bộ lọc đã áp SẴN
vẫn sửa được tiếp qua form lọc phía trên như mọi báo cáo khác.

---

## 11. Kết nối DSMART16 (2 nguồn Live + Lịch sử) — chuẩn bị dữ liệu rộng cho nhiều loại báo cáo

### Cách job "Theo bảng" thực sự hoạt động (đọc trước khi làm theo sổ tay dưới)

1 job "Theo bảng" = `SELECT <các cột đã tick> FROM <1 bảng/view> [JOIN <tối
đa 1 bảng/view khác cùng nguồn>] WHERE <cột watermark> > <lần đồng bộ
trước>`. Mỗi DÒNG NGUỒN đọc được biến thành ĐÚNG 1 dòng `dwh.ReportFacts`,
ghi đè theo khoá `(SourceSystem, Domain, EntityCode, EventDate)` — KHÔNG có
bước gộp/SUM nào ở tầng ETL. Vì vậy:

- **Không có khái niệm "đồng bộ hết 435 bảng"** — mỗi job vẫn là 1
  bảng/view → 1 Domain với 1 bộ Dimensions/Measures admin tự chọn, giống
  hệt cách mục 1–7 đã làm. "Lấy dữ liệu OLAP rộng cho nhiều báo cáo sau
  này" trong thực tế nghĩa là: **tick DƯ Dimensions/Measures** hơn mức 1
  báo cáo cụ thể cần (sổ tay dưới đây đã làm vậy), không phải đồng bộ toàn
  bộ schema.
- **Bảng nào có NHIỀU dòng cho cùng 1 (chi nhánh, ngày)** — vd `DSTK_INFO`
  (schema DSMART16, 1 dòng/chi nhánh/SKU/ngày, rất nhiều SKU mỗi chi
  nhánh/ngày) — **KHÔNG được trỏ job thẳng vào bảng gốc** nếu
  `EntityCode` = mã chi nhánh: mỗi dòng SKU sẽ LẦN LƯỢT ghi đè cùng 1 khoá
  `(chi nhánh, ngày)`, kết quả cuối chỉ còn số liệu của SKU đồng bộ SAU
  CÙNG trong ngày đó — SAI hoàn toàn. Bắt buộc tạo 1 **VIEW gộp sẵn theo
  đúng cấp (chi nhánh, ngày)** ngay trong DSMART16 (`SUM(...) GROUP BY
  STK_ID, WORK_DATE`), rồi trỏ job vào VIEW đó — etl-admin duyệt VIEW y hệt
  bảng thật (không cần cấu hình gì khác).

### 2 nguồn (Live + Lịch sử) tự động ghép liền mạch — không cần cấu hình gì thêm

- Mỗi **Nguồn dữ liệu** (etl.DataSources) tự có 1 `SourceSystem` riêng
  (`ds<Id>`, hệ thống tự sinh theo Id của nguồn — admin không gõ tay).
- Báo cáo (`directDb`) chỉ lọc theo `Domain`, KHÔNG lọc theo `SourceSystem`
  — nên nếu bạn tạo 2 job "Theo bảng" CÙNG `Domain` (vd `doanhthu_chinhanh`),
  1 job trỏ nguồn Live, 1 job trỏ nguồn Lịch sử, dữ liệu 2 nguồn sẽ **tự
  gộp thành 1 dải liên tục** khi báo cáo chạy — không đụng, không cần khai
  báo gì thêm, miễn 2 nguồn KHÔNG cùng ghi đè 1 (chi nhánh, ngày) — thực tế
  luôn đúng vì DB lịch sử chỉ chứa ngày cũ, DB Live chỉ chứa ngày hiện tại.
- **Điều kiện bắt buộc để dùng chung 1 Domain**: 2 DB phải cùng cấu trúc
  bảng/cột VÀ cùng quy ước mã hoá `STK_ID`/`SKU_ID` (cùng 1 chi nhánh phải
  ra cùng 1 `STK_ID` ở cả 2 DB). Nếu DB lịch sử là bản backup/clone cũ của
  chính DSMART16 — gần như chắc chắn đúng. Nếu là hệ thống khác (đổi phần
  mềm ở giai đoạn trước) — phải khai Domain riêng (vd
  `doanhthu_chinhanh_v1`) và composite báo cáo tự ghép 2 domain lại (xem
  mục 1 khối `blocks`, thêm khối `directDb` thứ 2 trỏ domain kia).

### Sổ tay theo từng nhóm báo cáo (dựa trên DSMART16_SCHEMA.json đã gửi)

Cột chính xác lấy trực tiếp từ file schema — KHÔNG suy đoán tên cột. Riêng
mối liên hệ `BU_ID` (dùng ở `TRANSHDR`/`RV_ORDER`/`DLVHDR`/`CRDTRANS`) với
`STK_ID` (dùng ở `DSTK_INFO`/`STK_INFO`/`STOCK`) chưa xác nhận được (file
schema chỉ có tên cột, không có khoá ngoại) — sổ tay dưới đây coi 2 mã này
là 2 mã KHÁC NHAU của CÙNG 1 chi nhánh (thực tế phổ biến với hệ thống nhiều
lớp như DSMART16). Domain dùng `TRANSHDR`/`RV_ORDER`/`DLVHDR`/`CRDTRANS`
(EntityCode gốc là `BU_ID`) GIỮ NGUYÊN `BU_ID` làm EntityCode lúc đồng bộ —
KHÔNG dịch sang `STK_ID` ở tầng ETL (đã bỏ hẳn tính năng "Ánh xạ mã chi
nhánh"/`etl.BranchCodeMap` — xem VERSION.md; lý do: `BranchCodeMap` chỉ giữ
được ĐÚNG 1 mã chuẩn/mã gốc và không phân biệt được theo thời điểm, sai khi
1 chi nhánh đổi mã kho qua thời gian).
Muốn ghép Doanh thu (`STK_ID`)/Giao dịch (`BU_ID`) thành 1 báo cáo theo mã
"Điểm" chung (như "Báo cáo nhanh doanh thu - LDTD/HCRC") thì dùng
**"Ánh xạ Điểm - STK_ID"** (etl-admin, đọc ở REPORT TIME, không phải lúc
đồng bộ — xem đầy đủ ở "báo cáo doanh thu cuối ngày.md" mục "Ánh xạ Điểm -
STK_ID"): khai `BU_ID` ↔ danh sách `STK_ID` (tách CŨ/MỚI theo kỳ), báo cáo
composite tự gộp cả 2 domain về đúng 1 dòng/mã Điểm.

**a) Thông tin siêu thị (`thongtin_sieuthi`) — bảng KHÔNG phải fact, dùng để JOIN/tra cứu tên hiển thị**

- Nguồn: bảng **`STOCK`** (KHÔNG phải `NODE_DEF`/`BU_INFO` — 2 bảng đó là
  cấu hình hạ tầng hệ thống DSMART16, có cột `SRV_IP`/`UID`/`PWD`, không
  phải dữ liệu nghiệp vụ chi nhánh).
- Cột khoá gợi ý: `STK_ID` = EntityCode.
- Dimensions tick dư: `STK_CODE`, `STK_NAME`, `STK_ADDR`, `DIMENSION`
  (diện tích), `PLACE`, `PHONE`, `EMAIL`, `ISCLOSED`, `OPEN_DATE`,
  `INVENTORY`.
- Không có Measures (bảng thông tin, không phải số liệu phát sinh) —
  EventDate dùng tạm `OPEN_DATE` hoặc `MODI_DATE` (không có "ngày phát
  sinh" thật vì đây là bảng master).
- Dùng làm bảng JOIN (mục "Quy tắc chung", xem mục 3) cho các domain khác
  cần hiện tên/địa chỉ chi nhánh thay vì chỉ mã.

**b) Doanh thu theo chi nhánh (`doanhthu_chinhanh`) — mở rộng mục 1**

> **Bản dưới đây LÀ BẢN DỰNG BAN ĐẦU, đã được THAY THẾ hoàn toàn bằng bản
> ĐÃ XÁC NHẬN bằng dữ liệu thật** trong **"báo cáo doanh thu cuối ngày.md"**
> (Bước 1, Script A/B) — nguồn thật là `STRANS` (KHÔNG PHẢI `DSTK_INFO` —
> bảng đó rỗng), cột thật là `AMOUNT`/`QTY`/`TRAN_DATE` (KHÔNG PHẢI
> `TOCUST_AMT`/`TOCUST_QTY`/`WORK_DATE`), MART/MINIMART phân loại theo
> `STOCK.TYPE` (KHÔNG PHẢI `STYPE_ID` — cột đó luôn trống), và JOIN
> `COSTPRICE` PHẢI có thêm điều kiện `NODE_ID` (bản 7.6 — thiếu điều kiện
> này khiến 1 giao dịch bị nhân dòng theo TẤT CẢ mã Điểm khác, "Thực đạt"
> doanh thu lệch hàng chục lần). **Luôn lấy SQL từ "báo cáo doanh thu cuối
> ngày.md" khi triển khai thật — nội dung dưới đây CHỈ giữ lại để hiểu bối
> cảnh lịch sử, không dùng để chạy.**
- EntityCode = `STK_ID`, EventDate = `WORK_DATE` (khớp `TRAN_DATE` ở bản
  thật). Measures: `doanhThu`, `laiGop`, `SoLuongBan`, `TienVAT`,
  `TienGiamGia`, `HoaHong`. Dimensions: `dienTich`, `chain` (join từ
  `STOCK`).
- Watermark: dùng `WORK_DATE`/`TRAN_DATE` làm cột watermark (chấp nhận: số
  liệu 1 ngày chỉ được đồng bộ sau khi ngày đó đã có dữ liệu, sửa số liệu
  NGÀY CŨ sau khi đã đồng bộ sẽ KHÔNG tự cập nhật lại — cần chạy lại job
  "Đồng bộ lại từ đầu" thủ công nếu có chỉnh sửa hồi tố).

**c) Số lượng giao dịch (`giaodich_chinhanh`)**

- Nguồn: **VIEW đếm** từ `TRANSHDR` (1 dòng/giao dịch, `TRANS_NUM` là khoá):
  ```sql
  CREATE VIEW V_HCRC_GIAODICH_CHINHANH AS
  SELECT BU_ID, CAST(TRAN_DATE AS DATE) AS TRAN_DATE,
         COUNT(*) AS SoGiaoDich, SUM(AMOUNT) AS TongTien,
         SUM(DISCOUNT) AS TongGiamGia, SUM(VAT_AMT) AS TongVAT
  FROM TRANSHDR
  WHERE STATUS <> 'X' -- loại giao dịch huỷ, đối chiếu đúng mã STATUS thật với DBA DSMART16
  GROUP BY BU_ID, CAST(TRAN_DATE AS DATE);
  ```
- Cột khoá (EntityCode) chọn `BU_ID` khi tạo job như bình thường — GIỮ
  NGUYÊN `BU_ID` (không dịch mã gì cả, xem giải thích ở đầu mục 11). Ghép
  với domain `doanhthu_chinhanh` (khoá `STK_ID`) theo mã "Điểm" chung thì
  dùng "Ánh xạ Điểm - STK_ID" ở tầng báo cáo (xem "báo cáo doanh thu cuối
  ngày.md"), không phải ở tầng đồng bộ này. EventDate = `TRAN_DATE`.
- Measures: `SoGiaoDich`, `TongTien`, `TongGiamGia`, `TongVAT`.
- Watermark: dùng `TRAN_DATE` (cùng lý do như mục b) — nếu DSMART16 có cột
  cập nhật thật (vd `UPDATED`, đã thấy trong `TRANSHDR` nhưng chưa rõ kiểu
  dữ liệu/có phải timestamp không) thì ưu tiên dùng cột đó, chính xác hơn.

**d) Tích điểm / thẻ thành viên (`thetv_giaodich`, `thetv_hoso`)**

- **Hồ sơ thẻ** (`thetv_hoso`) — nguồn bảng **`CSCARD`** (bản đầy đủ hơn
  `CS_CARD`, có thêm `MOBI`/địa chỉ chi tiết `CITY`/`DISTRICT`/`WARD`).
  EntityCode = `CARD_ID`, Dimensions: `NAME`, `PHONE`, `MOBI`, `EMAIL`,
  `DISC_LVL`, `BIRTHDAY`, `ISS_DATE`, `STATUS`. Không có Measures (bảng
  master) — EventDate dùng `LAST_DATE` (lần giao dịch gần nhất) hoặc
  `ISS_DATE`.
- **Giao dịch tích/đổi điểm** (`thetv_giaodich`) — nguồn **VIEW gộp** từ
  `CRDTRANS` (1 dòng/lần tích hoặc đổi điểm):
  ```sql
  CREATE VIEW V_HCRC_THETV_GIAODICH AS
  SELECT BU_ID, CAST(TRAN_DATE AS DATE) AS TRAN_DATE,
         SUM(CASE WHEN TYPE = 'A' THEN MARK ELSE 0 END) AS DiemTich,   -- đối chiếu đúng mã TYPE thật với DBA
         SUM(CASE WHEN TYPE = 'R' THEN MARK ELSE 0 END) AS DiemDoi,
         SUM(AMOUNT) AS TongTienPhatSinh, COUNT(*) AS SoLuotGiaoDich
  FROM CRDTRANS
  GROUP BY BU_ID, CAST(TRAN_DATE AS DATE);
  ```
  Cột khoá chọn `BU_ID` — giữ nguyên `BU_ID`, không dịch mã (xem giải thích
  ở đầu mục 11). EventDate = `TRAN_DATE`. (Mã `TYPE`/quy ước
  điểm âm-dương trong `CRDTRANS` cần DBA DSMART16 xác nhận trước khi dùng
  thật —
  đây chỉ là khung, không đoán đúng-sai logic nghiệp vụ điểm thưởng.)

**e) Tồn kho (`tonkho_chinhanh`)**

- Nguồn: bảng **`STK_INFO`** (tồn tức thời, đã có sẵn `M_BEGIN`/nhập/xuất
  luỹ kế trong tháng, không cần GROUP BY — 1 dòng/chi nhánh/SKU, ĐÃ đúng
  cấp thấp nhất nên KHÔNG gộp theo chi nhánh được nếu muốn giữ chi tiết SKU
  — nếu chỉ cần tồn kho THEO CHI NHÁNH (không theo SKU), vẫn phải tạo VIEW
  gộp `SUM(END_AMT) GROUP BY STK_ID`).
- EntityCode = `STK_ID` (hoặc VIEW gộp nếu bỏ chi tiết SKU), EventDate =
  `LAST_DATE` hoặc `CACL_DATE`.
- Measures: `END_AMT` (tồn cuối), `M_BEGAMT` (tồn đầu kỳ), `M_IMPAMT`
  (nhập trong kỳ), `M_EXPAMT` (xuất trong kỳ), `AVERIMPPR` (giá vốn bình
  quân).
- Watermark: `LAST_DATE`.

**f) Xuất hàng giữa các chi nhánh (`xuatkho_chinhanh`)**

- Nguồn: **VIEW gộp** từ `DLVTRANS` (chứng từ điều chuyển hàng nội bộ,
  `STK_ID` = kho/chi nhánh XUẤT, `OSTK_ID` = kho/chi nhánh NHẬN):
  ```sql
  CREATE VIEW V_HCRC_XUATKHO_CHINHANH AS
  SELECT STK_ID, CAST(TRAN_DATE AS DATE) AS TRAN_DATE,
         SUM(QTY) AS SoLuongXuat, COUNT(DISTINCT TRANS_NUM) AS SoChungTu
  FROM DLVTRANS
  GROUP BY STK_ID, CAST(TRAN_DATE AS DATE);
  ```
- EntityCode = `STK_ID` (chi nhánh xuất), EventDate = `TRAN_DATE`.
- Measures: `SoLuongXuat`, `SoChungTu`.
- Watermark: `TRAN_DATE` (cùng hạn chế như mục b/c — `DLVTRANS` không có cột
  giờ cập nhật riêng biệt trong file schema đã gửi).

**g) Nhập hàng giữa các chi nhánh (`nhapkho_noibo_chinhanh`)**

- CÙNG bảng `DLVTRANS` như mục f) nhưng đổi chiều gộp — group theo `OSTK_ID`
  (kho/chi nhánh NHẬN) thay vì `STK_ID`:
  ```sql
  CREATE VIEW V_HCRC_NHAPKHO_NOIBO_CHINHANH AS
  SELECT OSTK_ID, CAST(TRAN_DATE AS DATE) AS TRAN_DATE,
         SUM(QTY) AS SoLuongNhap, COUNT(DISTINCT TRANS_NUM) AS SoChungTu
  FROM DLVTRANS
  GROUP BY OSTK_ID, CAST(TRAN_DATE AS DATE);
  ```
- EntityCode = `OSTK_ID` (chi nhánh nhận) — Domain RIÊNG với mục f)
  (`nhapkho_noibo_chinhanh` ≠ `xuatkho_chinhanh`) dù cùng 1 bảng nguồn, vì
  1 chứng từ điều chuyển ĐỒNG THỜI là "xuất" của chi nhánh A và "nhập" của
  chi nhánh B — gộp chung 1 Domain sẽ cộng nhầm 2 chiều vào cùng 1 chi
  nhánh nếu chi nhánh đó vừa xuất vừa nhận trong cùng ngày.
- Measures: `SoLuongNhap`, `SoChungTu`. Watermark: `TRAN_DATE`.

**h) Nhập hàng từ nhà cung cấp (`nhaphang_nhacc`)**

- Nguồn: **VIEW gộp** từ `RV_ORDER` (chứng từ nhập hàng từ NCC — khác
  `DLVTRANS` là điều chuyển NỘI BỘ giữa các chi nhánh, bảng này có `SUPP_ID`
  = mã nhà cung cấp):
  ```sql
  CREATE VIEW V_HCRC_NHAPHANG_NHACC AS
  SELECT STK_ID, CAST(TRAN_DATE AS DATE) AS TRAN_DATE,
         SUM(QTY) AS SoLuongNhap, SUM(AMOUNT) AS GiaTriNhap,
         SUM(VAT_AMT) AS TienVAT, COUNT(DISTINCT TRANS_NUM) AS SoChungTu,
         COUNT(DISTINCT SUPP_ID) AS SoNhaCungCap
  FROM RV_ORDER
  WHERE STATUS <> 'X' -- loại chứng từ huỷ, đối chiếu đúng mã STATUS thật với DBA
  GROUP BY STK_ID, CAST(TRAN_DATE AS DATE);
  ```
- EntityCode = `STK_ID` (chi nhánh nhận hàng), EventDate = `TRAN_DATE`.
- Measures: `SoLuongNhap`, `GiaTriNhap`, `TienVAT`, `SoChungTu`,
  `SoNhaCungCap`.
- **Watermark**: `RV_ORDER` CÓ cột `UPDATED` (thấy trong file schema) —
  ưu tiên dùng cột này thay vì `TRAN_DATE` nếu đúng là kiểu ngày/giờ cập
  nhật thật (chưa xác nhận kiểu dữ liệu chính xác) — cho phép đồng bộ
  ĐÚNG các đơn được sửa/duyệt sau khi tạo, không chỉ đơn mới tạo trong
  ngày (khác `TRAN_DATE` — vốn là ngày phát sinh, không đổi dù đơn được
  sửa sau đó).
- Muốn báo cáo theo TỪNG nhà cung cấp (không chỉ gộp theo chi nhánh) — đổi
  `GROUP BY` thêm `SUPP_ID`, và EntityCode ghép `<STK_ID>_<SUPP_ID>` (cùng
  kiểu ghép mã đã dùng ở mục 5 "Chỉ tiêu theo ngành hàng").

### Domain nâng cao — chưa dựng, cân nhắc khi cần

`STARGETS`/`STARGETS_ARC` (đã thấy trong schema, có cả `TRG_AMT` chỉ tiêu
VÀ `ACT_AMT` thực đạt trong CÙNG 1 bảng) khả năng thay thế được quy trình
nhập tay "Nhập chỉ tiêu" (mục 5) nếu DSMART16 đã tự tính chỉ tiêu/thực đạt
đáng tin cậy — CHƯA dựng domain này vì chưa xác nhận được `PRD_CODE`/
`RPS_CODE`/`GDS_CODE` trong bảng đó có khớp đúng quy ước mã chi nhánh/ngành
hàng đang dùng hay không. Cân nhắc dựng sau khi đối chiếu với DBA DSMART16,
nếu đáng tin cậy sẽ thay được bước nhập Excel thủ công hàng tháng.

### File mẫu Nguồn dữ liệu (điền tài khoản SQL rồi nhập luôn, không cần gõ form)

etl-admin đã có sẵn tính năng **Nguồn dữ liệu → Nhập từ Excel** (mục B
trong lịch sử phát triển) — chỉ cần điền `Server`/`DatabaseName`/`Username`/
`Password` thật vào file mẫu (đã dựng sẵn 2 dòng `DSMART16 - Live` và
`DSMART16 - Lich su`, còn lại điền là xong) rồi tải lên, KHÔNG cần bấm form
từng nguồn. File gốc không lưu lại phía máy chủ (đọc thẳng vào bộ nhớ, xem
`etl/lib/dataSourcesImport.js`) — chỉ cần xoá file trên máy sau khi tải
lên.

## 12. Báo cáo "Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)" — tự xếp hạng, không upload danh sách

**Đã tách ra file riêng: `bc-ton-kho-0.md`** — hướng dẫn triển khai đầy đủ,
từng bước, dành cho team IT/DBA (VIEW nguồn, job etl-admin, tạo báo cáo,
cách tính, hỏi & đáp). Xem file đó, không lặp lại nội dung ở đây.

Quy tắc chung từ nay: MỖI báo cáo độc lập (có mã `bc-...` riêng trong
`app.ReportCatalog`, cần thao tác VIEW/job/script riêng để triển khai) có 1
file hướng dẫn RIÊNG, đặt tên theo đúng mã báo cáo đó (vd `bc-ton-kho-0.md`,
`bc-core-ton-kho-0.md`) — không gộp chung vào tài liệu tổng này nữa.
`hướng_dẫn_báo_cáo.md` (tài liệu này) chỉ còn giữ các mục giải thích KIẾN
TRÚC/QUY TẮC CHUNG áp dụng cho nhiều loại báo cáo (composite, directDb,
biểu đồ, dashboard, phân quyền...).

### Áp dụng chung: mọi ô chọn/lọc trong rp-user giờ là dropdown searchable + multi-select

Từ báo cáo này trở đi, MỌI ô lọc kiểu `select`/`multiSelect` trong
`FilterForm.jsx` đều vẽ qua `components/SearchableSelect.jsx` — có ô tìm
kiếm, multi-select có thêm "Chọn tất cả"/"Bỏ chọn tất cả" — thay cho ô nhập
tay/gõ mã cách nhau dấu phẩy trước đây. Áp dụng cho MỌI báo cáo cũ lẫn mới,
không riêng báo cáo này. Lựa chọn (options) khai tĩnh trong
`DefinitionJson.filters[].options`, hoặc khai `optionsSource` (như
`branches` ở trên) để lấy danh sách thật từ `dwh.ReportFacts`.

## 13. Voucher: đối tác ngoài kiểm tra trạng thái + báo đã dùng

Yêu cầu: đồng bộ dữ liệu voucher sang DWH, cho đối tác ngoài (1) kiểm tra
trạng thái 1 voucher, (2) báo voucher đã dùng. Bảng nguồn tại DSMART16:

- `PMCRDINF` — thẻ/voucher gốc: `CARD_ID`, `BARCODE`, `VALUE_AMT`,
  `BAL_AMT` (số dư), `STATUS`, `DUE_DATE`, `ISS_DATE`, `STK_ID`. **Đã xác
  nhận với người dùng**: `STATUS = 1` là CHƯA thu hồi (voucher còn dùng
  được), `STATUS = 0` là ĐÃ thu hồi (đã dùng).
- `PMCRDISS` — giao dịch PHÁT HÀNH voucher (cột: `TRANS_NUM`, `TRANS_CODE`,
  `TRAN_DATE`, `TRAN_TIME`, `BU_ID`, `RS_CODE`, `REF`, `REMARK` — KHÔNG có
  `CARD_ID`/`BARCODE` trực tiếp, xem bản 9.19).
- `PMCRDRCV` — giao dịch NHẬN/ĐỔI (redeem) voucher (cột: `TRANS_NUM`,
  `TRANS_CODE`, `TRAN_DATE`, `TRAN_TIME`, `BU_ID`, `REMARK`, `STATUS`,
  `STK_ID` — cũng KHÔNG có `CARD_ID`/`BARCODE` trực tiếp, xem bản 9.19).

**QUAN TRỌNG — tra/ghi PHẢI theo `CARD_ID`, KHÔNG dùng `BARCODE` (bản
9.19, SỬA LỖI THẬT)**: kiểm tra trực tiếp dữ liệu thật trên DSMART16 bằng
SSMS phát hiện cột `BARCODE` của `PMCRDINF` THƯỜNG RỖNG — tra theo cột này
khiến mọi voucher hợp lệ đều báo sai "không tồn tại". Mã quét ra từ máy
quét/camera của app cũng LUÔN thừa đúng 1 ký tự `C` ở đầu so với `CARD_ID`
lưu trong CSDL (xác nhận thật: mã quét `CE34000089252` ↔ `CARD_ID` lưu
`E34000089252`) — `api-server/lib/voucherRedeemService.js` LUÔN bỏ ký tự
`C`/`c` đầu (nếu có) trước khi tra, KHÔNG cần đối tác tự xử lý gì. Nếu tạo
thêm "Endpoint realtime"/"Endpoint ghi" riêng để tra `PMCRDINF` (mục 13.1/
13.2 dưới đây — cơ chế tổng quát, khác hẳn 2 route cố định `/vouchers/
check`/`redeem`), nhớ đặt **Cột khoá = `CARD_ID`** (không phải `BARCODE`).

**"Endpoint realtime" (CHỈ ĐỌC — mục 13.1) từ bản 9.62 TỰ bỏ ký tự đầu
được** qua cấu hình `KeyStripLeadingChar` (vd `C`) — xem mục 13.1, KHÔNG
cần đối tác tự xử lý nữa. **"Endpoint ghi" (mục 13.2) CHƯA có cấu hình
này** — vẫn phải tự bỏ ký tự `C` đầu TRƯỚC khi gọi nếu dùng cơ chế tổng
quát đó thay route cố định `/vouchers/redeem` (cố ý KHÔNG đụng vào phần
ghi/redeem khi thêm tính năng này — xem deploy/api/api-voucher-check-redeem.md).

**Hết hạn (bản 14.97)**: `/vouchers/check` và `/redeem` chỉ nhận voucher `STATUS = 1` còn hạn, tính tới hết ngày `DUE_DATE` giờ Việt Nam. Bảng quy tắc:
`deploy/api/api-voucher-check-redeem.md` mục 2. "Endpoint realtime" và "Endpoint ghi" tự cấu hình thì không kiểm tra hạn.

Quyết định đã chốt với người dùng: voucher **dùng 1 lần là thu luôn** (không
theo số dư trừ dần), và **ghi thẳng vào bảng đang có** (`PMCRDINF`) — KHÔNG
tạo bảng riêng của HCRC để lưu trạng thái "đã dùng".

### 13.1. Kiểm tra trạng thái — dùng NGUYÊN tính năng "Endpoint realtime" đã có (chỉ đọc)

Không cần code gì thêm — vào **api-admin → Endpoint realtime**, tạo 1
endpoint mới trỏ vào `PMCRDINF` (hoặc kèm JOIN sang `PMCRDISS`/`PMCRDRCV`
nếu cần thêm cột lịch sử phát hành/đổi, xem mục "Quy tắc chung" — JOIN đơn
giản dùng ô có sẵn, phức tạp hơn thì tạo VIEW), **Cột khoá = `CARD_ID`**
(KHÔNG dùng `BARCODE` — xem lưu ý "QUAN TRỌNG" đầu mục 13), Cột hiển thị
tick `STATUS`, `BAL_AMT`, `DUE_DATE`... Đối tác gọi
`GET /api/v1/realtime/{endpoint}/{mã}` — xem mục 3 cho ví dụ đầy đủ kiểu
này (kiểm tra voucher tương tự).

**Bản 9.62** — 2 ô cấu hình MỚI (tuỳ chọn, mặc định trống = hành vi cũ):
- **"Mã quét/gửi lên thừa 1 ký tự đầu so với dữ liệu lưu?"** — điền `C`:
  hệ thống TỰ bỏ ký tự này (không phân biệt hoa/thường) trước khi tra,
  đối tác KHÔNG cần tự xử lý nữa (trước bản 9.62 phải tự bỏ).
- **"Chỉ cho xem các dòng thoả 1 điều kiện"** — vd cột `STATUS` bằng `0`
  (đã dùng): dòng KHÔNG thoả điều kiện báo "không tìm thấy" ở CẢ tra 1
  khoá lẫn `/list`, dù biết đúng mã — dùng cho đối tác CHỈ được xem voucher
  ĐÃ DÙNG (để họ tự lấy về cập nhật hệ thống của họ), không lộ voucher
  chưa dùng. Endpoint mẫu đã seed sẵn kiểu này: `voucher-redeemed` (xem
  `api-server/scripts/seedVoucherRedeemedEndpoint.js` +
  deploy/api/api-voucher-check-redeem.md mục "Voucher đã dùng cho đối tác ngoài").

### 13.2. Báo đã dùng — tính năng MỚI "Endpoint ghi" (`api.RealtimeWriteEndpointDefs`)

Đây là chỗ DUY NHẤT trong toàn hệ thống được phép UPDATE ngược lại nguồn dữ
liệu vận hành (mọi engine khác — ETL, Endpoint realtime, mọi báo cáo — CHỈ
ĐỌC) — cố ý tách hẳn bảng/route/scope riêng vì rủi ro cao hơn hẳn phần đọc.

**Cấu hình (api-admin → Endpoint ghi)**:
- **Tên endpoint**: vd `vouchers-redeem`.
- **Nguồn dữ liệu**: chọn đúng nguồn trỏ tới DSMART16 (Live).
- **Bảng**: `PMCRDINF`.
- **Cột khoá**: `CARD_ID` (KHÔNG dùng `BARCODE` — xem lưu ý "QUAN TRỌNG"
  đầu mục 13; giá trị đối tác gửi trong URL phải tự bỏ ký tự `C` đầu nếu
  dùng cơ chế "Endpoint ghi" tổng quát này thay vì route cố định `/vouchers/
  redeem`, vì cơ chế tổng quát không tự chuẩn hoá).
- **Cột trạng thái**: `STATUS` — cột SẼ BỊ GHI ĐÈ.
- **Giá trị đánh dấu "đã dùng"**: `0` (đã xác nhận với người dùng —
  `PMCRDINF.STATUS`: `1` = CHƯA thu hồi, `0` = ĐÃ thu hồi/đã dùng). Endpoint
  ghi sẽ đổi `STATUS` từ `1` sang `0`; voucher đã ở `STATUS = 0` từ trước
  thì trả `alreadyUsed: true`, không ghi đè lại. Đổi mã này sau nếu DBA
  xác nhận khác đi chỉ cần sửa qua trang "Endpoint ghi", không cần deploy
  lại.

Sau khi lưu, đối tác gọi:

```
POST /api/v1/realtime-write/vouchers-redeem/{barcode}
```

(xác thực như mọi endpoint khác — API key/HMAC/OAuth2, xem mục 2). Trả về:
- `{"ok": true, "alreadyUsed": false, "message": "Đã cập nhật trạng thái sử dụng"}` — vừa đổi `STATUS` thành công.
- `{"ok": true, "alreadyUsed": true, "message": "..."}` — voucher ĐÃ ở đúng trạng thái "đã dùng" từ trước (gọi trùng do đối tác thử lại timeout/lỗi mạng KHÔNG bị ghi đè lần 2, không báo lỗi).
- `404 {"error": "Không tìm thấy mã"}` — barcode không tồn tại trên bảng nguồn.

**Cấp quyền gọi** (bắt buộc, 2 bước, mặc định KHÔNG ai gọi được):
1. Trang "Đối tác" → sửa đối tác → thêm scope `realtimeWrite` (khác scope
   `realtime` đọc — 1 đối tác có thể có cả 2, hoặc chỉ 1 trong 2).
2. Cùng trang, bấm "Ghi được gọi" → tick đúng endpoint `vouchers-redeem` —
   scope đúng vẫn KHÔNG gọi được nếu chưa tick ở đây (cùng nguyên tắc "Báo
   cáo được gọi"/"Realtime được gọi" đã có).

**Vì sao chỉ hỗ trợ đúng 1 thao tác đơn giản** (đổi 1 cột trạng thái của 1
dòng sang 1 giá trị cố định, không phải engine ghi tổng quát): ghi ngược
vào CSDL vận hành rủi ro cao hơn hẳn đọc — hạn chế phạm vi thao tác giúp dễ
kiểm soát/kiểm tra hơn là 1 engine UPDATE tuỳ ý nhiều cột. Cần thêm thao tác
khác (vd trừ dần `BAL_AMT` nếu sau này đổi sang voucher theo số dư) thì mở
rộng riêng, không tận dụng lại `UsedValue` hiện tại.

---

## 14. Báo cáo tự do (self-service, hướng Power BI) — người dùng cuối tự dựng, không cần admin tạo sẵn

### Khác gì mục 1-13 (Danh mục báo cáo)

Toàn bộ mục 1-13 là báo cáo ADMIN định nghĩa SẴN (`app.ReportCatalog`,
"Biểu mẫu") — người dùng cuối chỉ chọn bộ lọc, không tự chọn được trường
dữ liệu. Mục này là MỘT LỚP KHÁC, song song, không thay thế: người dùng
cuối tự chọn 1 Domain (dữ liệu ETL đã đồng bộ vào Data Warehouse, mục 1)
+ tự chọn trường nhóm (dimensions) + số liệu tổng hợp (measures, kèm hàm
tổng hợp: Tổng/Trung bình/Đếm/Nhỏ nhất/Lớn nhất) + tự chọn kiểu hiển thị
(bảng/bảng chéo/biểu đồ, tái dùng đúng `visualization` ở mục 8-9) — vào
menu **"Báo cáo tự do"**.

### Bước 1 — Phân quyền: admin cấp Domain nào được tự khám phá

Trang **"Hệ thống → Phân quyền" → Gán quyền → "Domain được tự khám phá"**:
tick đúng Domain (tên đặt lúc tạo Sync job, mục 1 Bước 1) muốn cho vai trò
đó tự dựng báo cáo. KHÁC HẲN "Báo cáo được chạy" (đó là quyền xem 1 báo
cáo ĐÃ CÓ SẴN) — không có dòng nào ở đây, vai trò đó vào "Báo cáo tự do"
sẽ thấy trống trơn (không phải lỗi). Vai trò `admin` luôn thấy TOÀN BỘ
Domain đang có dữ liệu, không cần cấp riêng.

### Bước 2 — Người dùng: dựng báo cáo

1. Chọn Domain.
2. Tick trường nhóm (dimensions — gồm cả `entityCode`, luôn có sẵn) và số
   liệu (measures, mỗi số liệu chọn 1 hàm tổng hợp riêng).
3. Chọn khoảng ngày (bắt buộc) + lọc theo mã (tuỳ chọn).
4. Chọn kiểu hiển thị — "Bảng chéo (pivot)" cần đúng 2 trường nhóm (1 theo
   hàng, 1 theo cột) + 1 số liệu; "Cột/Đường/Tròn/KPI" dùng luôn các số
   liệu đã tick làm `valueFields`.
5. Bấm "Chạy". Muốn giữ lại cấu hình để mở lại lần sau, bấm "Lưu báo cáo
   của tôi" — RIÊNG TƯ (chỉ chính người lưu thấy được, không chia sẻ cho
   người khác ở bản này).

### Giới hạn cần biết

- **Trường hiển thị được dò tự động** từ 500 dòng dữ liệu MỚI NHẤT của
  Domain đó (không quét toàn bộ, tránh chậm) — field CHỈ xuất hiện ở dữ
  liệu cũ hơn 500 dòng gần nhất có thể KHÔNG hiện trong danh sách chọn.
- **Không dùng `OPENJSON`** (bản 15.7): lệnh này cần compatibility level 130, HCRC_DWH production ở mức cũ hơn. Tên trường được
  tách từ JSON ở server. Khoảng ngày chỉ có 1 nguồn ghi thì bỏ bước khử trùng cho nhanh.
- **Kết quả tối đa 5000 dòng** sau khi gộp nhóm — nếu bị cắt (`truncated`),
  trang tự báo, thu hẹp bộ lọc/khoảng ngày để xem đầy đủ (thường do chọn
  nhầm 1 trường gần như duy nhất mỗi dòng làm số nhóm quá lớn).
- **Không tính Kho** (bản 14.67; áp dụng cả cho "Hỏi đáp AI"): dữ liệu có mã kho thuộc Điểm có Loại chuỗi = `KHO` bị
  loại. Riêng dữ liệu đặt hàng, nhập hàng, PMH và doanh thu tổng hợp vẫn gồm Kho.
- **Chỉ đọc 1 Domain tại 1 thời điểm** — ghép NHIỀU Domain (vd doanh thu +
  chỉ tiêu, so cùng kỳ năm trước) vẫn cần admin tạo báo cáo `composite`
  sẵn (mục 1) — bản đầu của "Báo cáo tự do" không hỗ trợ ghép nguồn.

---

## 15. Báo cáo nhanh doanh thu — Lãnh đạo Tập đoàn (LDTD) và HCRC — 1 format chung, 2 chỉ tiêu độc lập

> **Bản có ảnh minh hoạ từng bước bấm** (etl-admin lẫn rp-user) — xem file
> `báo cáo doanh thu cuối ngày.md` ở gốc repo (thư mục ảnh
> `hinh-huong-dan-ldtd-hcrc/`). Mục này bên dưới là bản kỹ thuật đầy đủ
> (VIEW SQL, lý do kiến trúc, `DefinitionJson` nguyên khối) — file kia gộp
> lại thành thao tác cụ thể, không lặp lại phần giải thích.

### Bối cảnh

2 báo cáo "Báo cáo nhanh doanh thu" gửi cho Lãnh đạo Tập đoàn và cho HCRC
dùng **chung 1 format cột** (đúng mẫu email cuối ngày thật), chỉ khác NGUỒN
CHỈ TIÊU đối chiếu — mỗi bên tự nhập/quản lý chỉ tiêu riêng, không dùng
chung 1 bộ số để tránh nhóm này vô tình sửa/ghi đè chỉ tiêu của nhóm kia
(xem `etl/README.md` mục "Nhập chỉ tiêu" — 2 trang **"Chỉ tiêu Lãnh đạo Tập
đoàn"/"Chỉ tiêu HCRC"** ở etl-admin, mỗi trang khoá cứng sẵn 1 Domain riêng
`sales-targets-ldtd`/`sales-targets-hcrc`, không có ô nhập Domain, 2 vai trò
`target_importer_LDTD`/`target_importer_hcrc` quản lý độc lập).

Đây là báo cáo lấy **TRỰC TIẾP từ Data Warehouse** (đúng Cách 1 ở mục 1 —
`sourceType: "directDb"`, KHÔNG qua API Server/realtime) — dữ liệu thực đạt
đến từ 2 domain DSMART16 đã dựng ở mục 11 (`doanhthu_chinhanh`/
`giaodich_chinhanh`), KHÔNG phải domain giả định chung chung của mục 1.

### Vì sao 2 domain riêng (Doanh thu và Giao dịch), không gộp làm 1

Doanh thu (`DSTK_INFO`, khoá `STK_ID`) và Giao dịch (`TRANSHDR`, khoá
`BU_ID` — giữ nguyên, KHÔNG dịch mã ở tầng ETL, xem mục 11) là **2 bảng
nguồn khác nhau, xử lý bởi 2 job "Theo bảng" khác nhau**. `dwh.ReportFacts` ghi theo
`MERGE ... WHEN MATCHED THEN UPDATE SET Dimensions = src.Dimensions,
Measures = src.Measures` (xem `etl/lib/upsert.js`) — **GHI ĐÈ NGUYÊN CỘT
Measures**, không gộp từng field. Nếu 2 job cùng ghi vào 1 Domain, job nào
chạy SAU trong ngày sẽ **XOÁ MẤT** Measures của job chạy trước (vd job
Giao dịch chạy sau sẽ làm mất Doanh thu/Lãi gộp của job Doanh thu, dù 2
job không hề lỗi) — lỗi âm thầm, không cảnh báo gì. Vì vậy **BẮT BUỘC 2
Domain riêng**, và báo cáo composite ghép lại đúng theo `entityCode` ở
TẦNG BÁO CÁO (rp-server) bằng 2 cặp khối `current`/`currentGD` — đây chính
là mục đích thiết kế của SourceType `composite` (xem "Quy tắc chung" phía
trên), không phải hạn chế của DSMART16.

### Bước 1 — etl-admin: 2 Sync Job đọc từ DSMART16

1. **Job Doanh thu** — domain `doanhthu_chinhanh`, trỏ VIEW
   `V_HCRC_DOANHTHU_CHINHANH` (đã có công thức đầy đủ ở mục 11 b — SUM
   doanh thu + Lãi gộp qua JOIN `COSTPRICE`, Diện tích + Chain qua JOIN
   `STOCK`). Cột khoá = `STK_ID`, cột ngày = `WORK_DATE`. Tick Measures
   `doanhThu`/`laiGop` (+ các measure dư khác nếu muốn), Dimensions
   `dienTich`/`chain`. **BẬT "Giữ lịch sử theo ngày"** (bắt buộc cho "Cùng
   kỳ năm trước"). **KHÔNG cần Ánh xạ mã chi nhánh** ở job này — `STK_ID`
   đã là mã chuẩn.
2. **Job Giao dịch** — domain `giaodich_chinhanh`, trỏ VIEW
   `V_HCRC_GIAODICH_CHINHANH` (mục 11 c). Cột khoá = `BU_ID`, cột ngày =
   `TRAN_DATE`. Tick Measures `SoGiaoDich` (đúng tên cột VIEW đã đặt, giữ
   nguyên chữ hoa). GIỮ NGUYÊN `BU_ID` — không dịch mã gì ở job này (đã bỏ
   tính năng "Ánh xạ mã chi nhánh"). Ghép với Doanh thu (`STK_ID`) theo mã
   "Điểm" chung dùng "Ánh xạ Điểm - STK_ID" ở tầng báo cáo — xem "báo cáo
   doanh thu cuối ngày.md" (đúng cấu hình `DefinitionJson` THẬT đang dùng,
   đầy đủ hơn ví dụ đơn giản dưới đây). **BẬT "Giữ lịch sử
   theo ngày"** như job Doanh thu.
3. Trước khi dùng thật — đối chiếu 2 điểm CHƯA XÁC NHẬN ghi ở mục 11 b:
   định dạng `COSTPRICE.MEC_YM` (ảnh hưởng số Lãi gộp) và giá trị thật của
   `STOCK.STYPE_ID` ứng với MART/MINIMART (ảnh hưởng dòng "Tổng cộng"
   nhóm theo chuỗi) — CHƯA sửa 2 chỗ này thì Lãi gộp/nhóm chuỗi sẽ SAI dù
   job chạy không báo lỗi gì (xem cảnh báo chi tiết ở mục 11 b).

### Bước 2 — etl-admin: nhập chỉ tiêu tháng (không đổi so với đã dựng)

Qua đúng 2 trang khoá domain riêng — **"Chỉ tiêu Lãnh đạo Tập đoàn"**
(`sales-targets-ldtd`) và **"Chỉ tiêu HCRC"** (`sales-targets-hcrc`) — xem
`etl/README.md` mục "Nhập chỉ tiêu". File Excel cần cột `ChiTieuDoanhThu`/
`ChiTieuGiaoDich` khớp đúng tên dùng trong công thức Bước 3 dưới đây.

### Bước 3 — rp-user: tạo báo cáo

Vào **Hệ thống → Biểu mẫu**, SourceType **"Ghép nhiều nguồn (composite)"**.
4 khối `directDb` (2 domain × hôm nay/cùng kỳ) + 1 khối `target` — `current`/
`currentGD` đọc đúng 2 domain Bước 1, KHÔNG gộp chung 1 khối như ví dụ
tổng quát ở mục 1 (lý do đã giải thích ở trên). `target` vẫn HOÀN TOÀN ĐỘC
LẬP với domain của `current`/`currentGD` (đúng cơ chế `targetDomain` — xem
mục 1) — chỉ khác nhau giữa LDTD/HCRC ở đúng chỗ này.

### Báo cáo Lãnh đạo Tập đoàn (LDTD)

- **Mã báo cáo**: vd `bc-doanh-thu-ldtd`.
- **Tiêu đề**: "Báo cáo nhanh doanh thu - Lãnh đạo Tập đoàn".
- **DefinitionJson**:

```json
{
  "title": "Báo cáo nhanh doanh thu - Lãnh đạo Tập đoàn",
  "domain": "doanhthu_chinhanh",
  "filters": [
    { "field": "eventDate", "type": "dateRange", "label": "Khoảng ngày báo cáo" }
  ],
  "blocks": [
    { "key": "current", "sourceType": "directDb", "domain": "doanhthu_chinhanh" },
    { "key": "currentGD", "sourceType": "directDb", "domain": "giaodich_chinhanh" },
    { "key": "lastYear", "sourceType": "directDb", "domain": "doanhthu_chinhanh", "dateOffsetYears": -1 },
    { "key": "lastYearGD", "sourceType": "directDb", "domain": "giaodich_chinhanh", "dateOffsetYears": -1 },
    { "key": "target", "isTarget": true, "targetDomain": "sales-targets-ldtd", "targetGranularity": "day" }
  ],
  "columns": [
    { "key": "tenCuaHang", "label": "Siêu thị/Cửa hàng", "formula": "entityCode" },
    { "key": "dienTich", "label": "Diện tích", "formula": "current.dimensions.dienTich" },

    { "key": "dt_chiTieu", "label": "Doanh thu - Chỉ tiêu", "formula": "target.ChiTieuDoanhThu" },
    { "key": "dt_thucDat", "label": "Doanh thu - Thực đạt", "formula": "current.measures.doanhThu" },
    { "key": "dt_tyLeDat", "label": "Doanh thu - Tỉ lệ đạt (%)", "formula": "ROUND(current.measures.doanhThu / target.ChiTieuDoanhThu * 100, 1)" },
    { "key": "dt_cungKy", "label": "Doanh thu - Cùng kỳ năm 2025", "formula": "lastYear.measures.doanhThu" },
    { "key": "dt_lfl", "label": "Doanh thu - Tỷ lệ % LFL", "formula": "ROUND(current.measures.doanhThu / lastYear.measures.doanhThu * 100, 1)" },

    { "key": "lg_tyLe", "label": "Lãi gộp - Tỷ lệ (%)", "formula": "ROUND(current.measures.laiGop / current.measures.doanhThu * 100, 1)" },
    { "key": "lg_giaTri", "label": "Lãi gộp - Giá trị", "formula": "current.measures.laiGop" },

    { "key": "gd_chiTieu", "label": "Giao dịch - Chỉ tiêu", "formula": "target.ChiTieuGiaoDich" },
    { "key": "gd_thucDat", "label": "Giao dịch - Thực đạt", "formula": "currentGD.measures.SoGiaoDich" },
    { "key": "gd_tyLeDat", "label": "Giao dịch - Tỷ lệ đạt (%)", "formula": "ROUND(currentGD.measures.SoGiaoDich / target.ChiTieuGiaoDich * 100, 1)" },
    { "key": "gd_cungKy", "label": "Giao dịch - Cùng kỳ năm 2025", "formula": "lastYearGD.measures.SoGiaoDich" },
    { "key": "gd_lfl", "label": "Giao dịch - Tỷ lệ % LFL", "formula": "ROUND(currentGD.measures.SoGiaoDich / lastYearGD.measures.SoGiaoDich * 100, 1)" },

    { "key": "trungBinhGD", "label": "Trung bình GD", "formula": "ROUND(current.measures.doanhThu / currentGD.measures.SoGiaoDich, 0)" },
    { "key": "doanhThuTrenM2", "label": "Doanh thu/m2", "formula": "ROUND(current.measures.doanhThu / current.dimensions.dienTich, 0)" }
  ],
  "groupBy": {
    "field": "current.dimensions.chain",
    "groups": [
      { "value": "MART", "label": "Tổng cộng MART" },
      { "value": "MINIMART", "label": "Tổng cộng MINIMART" }
    ],
    "grandTotalLabel": "Tổng cộng",
    "labelColumn": "tenCuaHang"
  }
}
```

Siêu thị thiếu 1 trong 2 domain (chưa đồng bộ kịp, hoặc job Ánh xạ mã chi
nhánh chưa khai đủ) — cột Giao dịch trống, không lỗi, không ảnh hưởng cột
Doanh thu (đúng hành vi composite đã mô tả ở "Phụ lục" mục 1/2).

### Báo cáo HCRC

Hệt trên, chỉ đổi `title` và `targetDomain` sang `"sales-targets-hcrc"`:

- **Mã báo cáo**: vd `bc-doanh-thu-hcrc`.
- **Tiêu đề**: "Báo cáo nhanh doanh thu - HCRC".
- **DefinitionJson**:

```json
{
  "title": "Báo cáo nhanh doanh thu - HCRC",
  "domain": "doanhthu_chinhanh",
  "filters": [
    { "field": "eventDate", "type": "dateRange", "label": "Khoảng ngày báo cáo" }
  ],
  "blocks": [
    { "key": "current", "sourceType": "directDb", "domain": "doanhthu_chinhanh" },
    { "key": "currentGD", "sourceType": "directDb", "domain": "giaodich_chinhanh" },
    { "key": "lastYear", "sourceType": "directDb", "domain": "doanhthu_chinhanh", "dateOffsetYears": -1 },
    { "key": "lastYearGD", "sourceType": "directDb", "domain": "giaodich_chinhanh", "dateOffsetYears": -1 },
    { "key": "target", "isTarget": true, "targetDomain": "sales-targets-hcrc", "targetGranularity": "day" }
  ],
  "columns": [
    { "key": "tenCuaHang", "label": "Siêu thị/Cửa hàng", "formula": "entityCode" },
    { "key": "dienTich", "label": "Diện tích", "formula": "current.dimensions.dienTich" },

    { "key": "dt_chiTieu", "label": "Doanh thu - Chỉ tiêu", "formula": "target.ChiTieuDoanhThu" },
    { "key": "dt_thucDat", "label": "Doanh thu - Thực đạt", "formula": "current.measures.doanhThu" },
    { "key": "dt_tyLeDat", "label": "Doanh thu - Tỉ lệ đạt (%)", "formula": "ROUND(current.measures.doanhThu / target.ChiTieuDoanhThu * 100, 1)" },
    { "key": "dt_cungKy", "label": "Doanh thu - Cùng kỳ năm 2025", "formula": "lastYear.measures.doanhThu" },
    { "key": "dt_lfl", "label": "Doanh thu - Tỷ lệ % LFL", "formula": "ROUND(current.measures.doanhThu / lastYear.measures.doanhThu * 100, 1)" },

    { "key": "lg_tyLe", "label": "Lãi gộp - Tỷ lệ (%)", "formula": "ROUND(current.measures.laiGop / current.measures.doanhThu * 100, 1)" },
    { "key": "lg_giaTri", "label": "Lãi gộp - Giá trị", "formula": "current.measures.laiGop" },

    { "key": "gd_chiTieu", "label": "Giao dịch - Chỉ tiêu", "formula": "target.ChiTieuGiaoDich" },
    { "key": "gd_thucDat", "label": "Giao dịch - Thực đạt", "formula": "currentGD.measures.SoGiaoDich" },
    { "key": "gd_tyLeDat", "label": "Giao dịch - Tỷ lệ đạt (%)", "formula": "ROUND(currentGD.measures.SoGiaoDich / target.ChiTieuGiaoDich * 100, 1)" },
    { "key": "gd_cungKy", "label": "Giao dịch - Cùng kỳ năm 2025", "formula": "lastYearGD.measures.SoGiaoDich" },
    { "key": "gd_lfl", "label": "Giao dịch - Tỷ lệ % LFL", "formula": "ROUND(currentGD.measures.SoGiaoDich / lastYearGD.measures.SoGiaoDich * 100, 1)" },

    { "key": "trungBinhGD", "label": "Trung bình GD", "formula": "ROUND(current.measures.doanhThu / currentGD.measures.SoGiaoDich, 0)" },
    { "key": "doanhThuTrenM2", "label": "Doanh thu/m2", "formula": "ROUND(current.measures.doanhThu / current.dimensions.dienTich, 0)" }
  ],
  "groupBy": {
    "field": "current.dimensions.chain",
    "groups": [
      { "value": "MART", "label": "Tổng cộng MART" },
      { "value": "MINIMART", "label": "Tổng cộng MINIMART" }
    ],
    "grandTotalLabel": "Tổng cộng",
    "labelColumn": "tenCuaHang"
  }
}
```

### Bước 4 — Sau khi lưu

**Hệ thống → Phân quyền** — gán quyền xem `bc-doanh-thu-ldtd` cho vai
trò/nhóm Lãnh đạo Tập đoàn, `bc-doanh-thu-hcrc` cho vai trò/nhóm HCRC (2
báo cáo, 2 danh sách người xem riêng — không tự động chia sẻ chéo).

### Bước 5 — Kiểm tra

1. Đối chiếu **cả 2 job** ở Bước 1 đã chạy ít nhất 1 lần (Dashboard/Log
   etl-admin) — thiếu job Giao dịch thì cột Giao dịch trống dù job Doanh
   thu chạy đúng (2 job độc lập, không phụ thuộc nhau).
2. Mở báo cáo, chọn "Khoảng ngày báo cáo" — kiểm tra: đủ số siêu thị đang
   hoạt động, đúng nhóm MART/MINIMART (xem lại `STOCK.TYPE` đã đúng
   `'01'`=MART/`'02'`=MINIMART chưa — mục 11 b), dòng "Tổng cộng" khớp tổng
   cộng dồn.
   - Bộ lọc này chọn được **1 ngày** (chọn CÙNG 1 ngày ở cả 2 ô từ/đến) hoặc
     **1 khoảng nhiều ngày liên tiếp** — chọn khoảng thì mọi cột số liệu
     (Doanh thu, Lãi gộp, Giao dịch, Chỉ tiêu, Cùng kỳ năm trước) đều CỘNG
     DỒN đúng các ngày trong khoảng, riêng Diện tích/Nhóm chuỗi (MART/
     MINIMART) KHÔNG cộng dồn (thuộc tính tĩnh của chi nhánh). Chỉ tiêu
     cộng dồn theo TỪNG ngày thật đã nhập (không quy đổi/chia đều) — siêu
     thị đóng cửa ĐÚNG 1 vài ngày trong khoảng chỉ mất chỉ tiêu NHỮNG NGÀY
     đó, siêu thị đóng cửa CẢ khoảng đã chọn mới bị loại hẳn khỏi báo cáo
     (xem `rp-server/lib/compositeReportRunner.js`/`salesTargetsReader.js`).
   - Muốn gửi email tự động theo khoảng tương đối (vd "7 ngày qua", "Tháng
     này") thay vì đúng 1 ngày cố định — dùng preset khoảng ngày ở "Lịch
     gửi email báo cáo" (mục Phụ lục cuối bài), áp dụng được ngay cho báo
     cáo này vì cùng dùng chung 1 filter `dateRange`.
   - **Bộ lọc "Chế độ so sánh"** — mặc định "Đầy đủ" (kèm Cùng kỳ năm
     trước/LFL như cũ). Chọn **"So sánh quá khứ"** khi xem lại 1 khoảng
     ngày ĐÃ QUA và không cần đối chiếu cùng kỳ năm trước — báo cáo ẨN HẲN
     4 cột Cùng kỳ/LFL (Doanh thu + Giao dịch), CHỈ còn Doanh thu/Giao dịch
     thực đạt so với Chỉ tiêu (và vẫn giữ Lãi gộp, Diện tích, nhóm MART/
     MINIMART) — đồng thời BỎ QUA HẲN 2 lượt truy vấn CSDL Lịch sử cho cùng
     kỳ năm trước (nhanh hơn, không phải chỉ ẩn cột trên giao diện). Cơ chế
     chung `block.skipWhen`/`column.hideWhen` — xem
     `rp-server/lib/compositeReportRunner.js`.
3. **Kiểm tra riêng cột Lãi gộp** — 2 dấu hiệu JOIN `COSTPRICE` sai cần biết:
   - "Lãi gộp - Tỷ lệ (%)" ra ĐÚNG 100% ở MỌI siêu thị → JOIN nhầm theo cả
     `STK_ID` (cột đó LUÔN TRỐNG trong `COSTPRICE`), không bao giờ khớp,
     coi giá vốn = 0.
   - "Thực đạt" doanh thu lệch RẤT LỚN (hàng chục lần) so với "Cùng kỳ năm
     trước" ở HẦU HẾT siêu thị, tỷ lệ lệch KHÔNG đều nhau → JOIN thiếu điều
     kiện `c.NODE_ID = s.NODE_ID` (bản 7.6 — `COSTPRICE.NODE_ID` lưu giá
     vốn RIÊNG theo mã Điểm, thiếu điều kiện này khiến 1 giao dịch bị nhân
     dòng theo TẤT CẢ mã Điểm khác).
   Xem "báo cáo doanh thu cuối ngày.md" Bước 1, mục "Đã xác nhận đầy đủ
   bằng dữ liệu thật" để lấy đúng SQL hiện hành.
4. Đối chiếu đúng báo cáo LDTD đọc chỉ tiêu domain `sales-targets-ldtd`,
   báo cáo HCRC đọc `sales-targets-hcrc` (sửa thử 1 dòng chỉ tiêu ở 1
   trang, xác nhận báo cáo BÊN KIA KHÔNG đổi).


## 16. Báo cáo "Core stock = 0" — dùng danh sách mặt hàng Core cố định, tách riêng Mart/Minimart

**Đã tách ra file riêng: `bc-core-ton-kho-0.md`** — hướng dẫn triển khai đầy
đủ, từng bước, dành cho team IT/DBA (dùng lại hạ tầng đã có, khai danh sách
hàng Core, 4 domain tuỳ chọn, tạo báo cáo, so khớp cột với file mẫu Excel
khách hàng, hỏi & đáp). Xem file đó, không lặp lại nội dung ở đây — cùng
quy tắc đã nêu ở mục 12 (mỗi báo cáo độc lập có 1 file hướng dẫn riêng).

## 16.1. Quy tắc chung khi nhập file chỉ tiêu/danh mục trên etl-admin (bản 14.62)

Áp dụng cho MỌI trang nhập file Excel: Chỉ tiêu theo tháng/ngày, Weekly Post, Push Sale, Forecast
Post, Tồn min ASM, Cảnh báo hàng tồn, Danh sách hàng Core, B2B trong lẻ, Truy xuất hàng hoá, Ánh xạ
Điểm - STK_ID, Siêu thị NSO, Siêu thị HUB, Cửa hàng đóng cửa, danh sách thẻ của Chương trình tích điểm. Không áp dụng cho file cấu hình hệ thống: "Nguồn dữ
liệu", "Job đồng bộ" (etl-admin), gán phòng ban - siêu thị (trang báo cáo).

1. **Mặc định** (không chọn gì): dòng trùng thì cập nhật, dòng mới thì thêm, dòng đang có mà không có
   trong file thì giữ nguyên.
2. **File không có hẳn 1 cột**: giữ giá trị cũ của cột đó. Vì vậy muốn sửa 1 cột của 1.000 dòng thì
   chỉ cần file gồm cột khoá (xem bảng) và cột cần sửa.
3. **File có cột nhưng ô để trống**: xoá giá trị cũ của ô đó. Ngoại lệ, để trống vẫn giữ giá trị cũ:
   `TrangThai` (chỉ tiêu tháng), "Giá trị điều kiện" (B2B trong lẻ), "Ghi chú" (Truy xuất hàng hoá).
   `TonMin` (Tồn min ASM) và `NguongCanhBao` (Cảnh báo hàng tồn) để trống thì báo lỗi dòng đó.
4. **Chọn "Thay toàn bộ danh sách cũ bằng file này"**: sau khi nhập, danh sách đúng bằng file; dòng cũ
   không có trong file bị xoá, kể cả file chỉ có 1 dòng (bản 16.9), trong phạm vi ở bảng dưới. Người chỉ được giao
   một số siêu thị thì chỉ thay danh sách của các siêu thị đó. Hệ thống luôn hỏi lại, nêu số dòng và
   các dòng sẽ xoá. File còn dòng lỗi thì không cho thay toàn bộ (2 dòng giống hệt nhau không phải lỗi). Sheet không có dòng nào thì không
   thay gì.
5. **Cùng mã hàng, cùng 1 siêu thị mà khai khác nhau.** Cùng mã ở siêu thị khác nhau thì giá khác nhau luôn nhập bình thường.
   - **Cả 3 trang dưới đây** (bản 14.81): trang hỏi trước khi nhập. Đồng ý thì loại trừ (trong mỗi cặp giữ dòng ghi trước; dòng đang lưu trùng
     với dòng được giữ cũng bị bỏ), không đồng ý thì nhập hết như mô tả từng trang. Code: `needsConfirm: 'duplicates'` ở `ImportFileForm.jsx`.
   - **Forecast Post** (bản 14.79): nhập đủ, chỉ tự bỏ dòng giống hệt 100%. Cùng 1 mặt hàng (cùng đơn vị; mã tạm thì cùng cả tên) mà
     khác bất kỳ cột nào thì hiện cảnh báo, kể cả khi 1 dòng ghi `All`, 1 dòng ghi `004` (trường hợp này chỉ báo khi khác giá), so
     cả với dòng đang lưu. Không ghi đè mặt hàng khác cùng mã. File thiếu cột mà mã có nhiều dòng, không rõ sửa dòng nào thì ghép theo thứ tự dòng và cảnh báo.
     Code: `etl/lib/forecastPostRows.js`, chi tiết ở `bc-forecast-post.md` mục 1.4.
   - **Weekly Post** (bản 14.80): nhập đủ, cảnh báo khi 2 dòng có chung siêu thị (cùng "Áp dụng" hoặc 1 dòng là `All`) mà khác bất kỳ cột
     nào. Báo cáo cộng chỉ tiêu, hàng bán và tồn kho tính 1 lần, giá trị tồn theo giá thấp nhất. Code: `etl/lib/promoSkuRows.js`,
     `rp-server/lib/brgWeeklyPostCore.js`, chi tiết ở `bc-brg-weekly-post.md` mục 1.
   - **Push Sale** (bản 14.80): nhập hết thì báo cáo cộng chỉ tiêu. Code: `etl/lib/pushSaleImport.js:findDuplicateSkus()`.
6. **Các trang còn lại trong bảng dưới** (bản 14.81): 2 dòng trùng khoá mà khác nhau ở bất kỳ cột nào hệ thống đọc thì trang hỏi, ghi rõ 2 dòng
   nào, 2 giá trị nào. Đồng ý thì giữ dòng đầu và báo các dòng đã bỏ; huỷ thì không nhập gì. Không có "nhập hết" vì mỗi khoá chỉ lưu
   được 1 số. Riêng **Ánh xạ Điểm - STK_ID** không hỏi, chặn cả file. Giống hệt nhau thì nhận 1 dòng và báo lại. Không phân biệt chữ
   hoa/thường. Code: `etl/lib/importPlan.js:duplicateChecker()`; Ánh xạ dùng `dropDuplicateRows()`. Trang "Upload
   cảnh báo hàng tồn" trên trang báo cáo hỏi giống vậy: `rp-server/routes/stockAlertThresholdsUpload.js`.

| Trang | Dòng trùng khi giống nhau (cột khoá) | "Thay toàn bộ" chỉ thay |
|---|---|---|
| Chỉ tiêu theo tháng/ngày | Siêu thị và/hoặc ngành hàng + tháng (ngày) | Các tháng có trong file, đúng loại chỉ tiêu của trang (để báo cáo tháng cũ không mất chỉ tiêu) |
| Weekly Post | Mã 10 số (Mart và MiniMart tính riêng); trọng số theo Mã điểm | Chiến dịch đang mở |
| Push Sale | Mã hàng + Mã ST | Chiến dịch đang mở |
| Chương trình tích điểm, danh sách thẻ | Mã thẻ | Chương trình đang mở. Thẻ bị bỏ thì thôi tính từ hôm nay, điểm các ngày trước giữ nguyên |
| Forecast Post | Mã hàng + các cột phạm vi (điểm áp dụng/loại trừ, Mart, Minimart); nhiều dòng cùng khoá thì xem mục 5 | Chiến dịch đang mở, sheet có dữ liệu |
| Tồn min ASM | Mã điểm + mã hàng (sheet nhóm: Mã điểm + ngành hàng) | Cả danh sách của sheet có dòng |
| Cảnh báo hàng tồn (cả trang "Upload cảnh báo hàng tồn" trên trang báo cáo) | Mã điểm + mã hàng | Cả danh sách |
| Danh sách hàng Core | Mã kho + mã hàng | Core Mart hoặc Core Minimart, tuỳ sheet có trong file |
| B2B trong lẻ, Truy xuất hàng hoá | Mã hàng | Cả danh sách |
| Ánh xạ Điểm - STK_ID, NSO, HUB | Mã điểm | Cả danh sách |
| Cửa hàng đóng cửa | Mã kho | Cả danh sách |

Trường hợp riêng:
- **Mẫu chỉ tiêu HCRC** (mỗi dòng 1 loại chỉ tiêu): file chỉ có dòng doanh thu thì chỉ tiêu giao dịch
  đang có giữ nguyên, và ngược lại.
- **Weekly Post**: mã đang có chỉ tiêu Mart mà file chỉ có dòng MiniMart (hoặc ngược lại) thì chỉ tiêu
  đang có giữ nguyên (có cảnh báo). "Doanh thu kế hoạch" luôn tính lại theo giá, thuế, số lượng sau khi nhập.
- **Forecast Post**: các cột phạm vi là khoá nên bắt buộc có. Mã hàng đổi phạm vi thì thành dòng mới, dòng
  phạm vi cũ vẫn còn và được báo lại sau khi nhập.
- **B2B trong lẻ**: 1 mã hàng có nhiều dòng thì gộp siêu thị của các dòng (bản 14.67; trước đây chỉ giữ dòng cuối).
  Khác "Giá trị điều kiện" thì hỏi như mục 6, đồng ý thì bỏ các dòng khác ngưỡng của dòng đầu. Danh sách siêu thị gộp lại dài quá 500 ký tự
  thì báo lỗi, không nhập gì.
- **Tồn min ASM**: mã chưa nhập `LaMaCore` thì hỏi có điền theo "Danh sách hàng Core" không (xem
  `bc-asm.md`). `TonMin` chỉ bắt buộc với mã mới.

**Xoá nhiều dòng đã chọn (bản 16.9)**: nút "Xoá N dòng đã chọn" nằm ngay trên bảng (`etl-admin/src/components/BulkDeleteBar.jsx`), gửi cả loạt trong 1 yêu cầu
(`POST .../bulk-delete`, `etl/lib/bulkDelete.js`), hiện đã xoá tới đâu. Trước đây trang gọi xoá từng dòng, quá 300 dòng thì máy chủ từ chối.

Trong code: `etl/lib/importPlan.js` (so dòng, giữ cột thiếu, hỏi lại) và
`etl-admin/src/components/ImportFileForm.jsx` (khung nhập file). Trang nhập file mới phải dùng 2 phần này.

---

**Đọc ô số (bản 14.97)**: mọi trang có cột số dùng `etl/lib/numberCell.js` (`rp-server/lib/numberCell.js` là bản giống hệt cho trang tải ngưỡng tồn ở trang báo cáo). Không dùng
`Number()` để đọc ô chữ: `Number("1.500")` là 1,5, còn `"29,900"` thì không đọc được và trước đây lưu trống. Quy ước đọc và ví dụ: `hướng_dẫn_nghiệp_vụ_etl.md` mục "Quy tắc nhập
file Excel". Ô không đọc được phải đưa vào `rowErrors` theo dòng, không lưu trống. Cột tỷ lệ nhận `%` thì truyền `{ percent: true }`.

## 16.2. Cửa hàng đã đóng cửa trong báo cáo doanh thu (bản 14.71)

Báo cáo doanh thu mới PHẢI lấy danh sách siêu thị qua `rp-server/lib/closedStores.js:loadRevenueStores()`, không gọi thẳng
`loadDiemStkMapping()`, và thêm vào `REVENUE_SOURCE_TYPES` (hoặc `REVENUE_DIRECT_DOMAINS`) ở file đó. Ô chọn "Gồm cửa hàng đã
đóng cửa" tự có ở bộ lọc, không khai trong DefinitionJson. Hiển thị mã điểm bằng `maDiemOf(key)`, tính số bill bằng
`sumTransactionsByStore()` kèm `revenueDaysOf()` (bắt buộc, quy tắc A10: ngày không có doanh thu theo mã kho mới thì không tính bill) và kết quả của
`loadClosedStoreBills()` cùng khoảng ngày (bill theo mã kho của cửa hàng đóng cửa chưa có ở trang Ánh xạ, bản 14.96), chỉ tiêu bằng `targetOn()`, câu nhắc bằng `addClosedStoresNote()`. Quy tắc nghiệp vụ:
`bc-doanh-thu-tong-hop-hcrc.md` mục 1.

---

## 16.3. Đơn đã huỷ không được tính vào báo cáo (bản 14.93)

Quy tắc A11 ở `quy_tắc_hệ_thống.md`. Phải đủ 2 lớp:

1. **VIEW nguồn bỏ dòng đã huỷ**: bán hàng `STATUS <> 'D'`; nhập hàng, đặt hàng `STATUS NOT IN ('D','E')`; voucher `STATUS IN ('N','1')`.
2. **Bỏ được cả đơn huỷ SAU khi đã đồng bộ**: dòng đó biến mất khỏi VIEW, nhưng bản cũ vẫn nằm trong kho dữ liệu nếu job chỉ ghi thêm. Nguồn theo phiếu hoặc theo mã
   hàng phải khai vào `SALES_DAY_DOMAINS` ở `etl/lib/salesDayReconcile.js`, job tự so từng ngày với DSMART và xoá dòng không còn.

| Nguồn đã có lớp 2 | Báo cáo dùng |
|---|---|
| `khach_hang_giao_dich`, `khach_hang_nganh_hang` | Chân dung khách hàng |
| `voucher_thu_hoi` | Voucher thu hồi, Chân dung khách hàng |
| `donhang_sku_caogiatri` | B2B trong lẻ ở báo cáo MTD theo kế hoạch, theo dõi doanh thu MTD theo siêu thị, 4 báo cáo doanh thu theo ngành hàng và theo mã hàng |
| `banbuon_chitiet` | Bán buôn chi tiết, CTTV/Horeca/Khách buôn ở báo cáo MTD theo kế hoạch |
| `doanhthu_sku_nganhhang` | Báo cáo theo mã hàng (Top 200 Sale, Forecast Post, ASM, theo dõi doanh thu MTD theo siêu thị...), API số lượng bán |
| `banhang_sku` | Báo cáo tồn kho hết hàng, tồn theo ngưỡng, cảnh báo tồn, phủ hàng Core |
| `pmh_gianhap_thuong`, `pmh_gianhap_km` | BC thay đổi giá nhập |
| `nhaphang_sku_nganhhang`, `nhaphang_nganhhang`, `nhaphang_chinhanh` | Nhập hàng theo mã hàng, theo ngành hàng, Kế hoạch nhập hàng |
| `don_dat_hang` | Các báo cáo đặt hàng, nhập hàng, so sánh; tra nhà cung cấp của mã nhập từ các tháng cũ ở Truy xuất hàng hoá, Forecast Post, Weekly Post, Cảnh báo tồn |
| `doanhthu_nganhhang`, `doanhthu_the_chinhanh` (từ bản 14.97) | Doanh thu theo ngành hàng, MTD ngành hàng, Kinh doanh tuần, Khách hàng tuần |
| `hoadon_khoanggia_chinhanh` | Khách hàng theo tuần |
| `check_lech_thue_rvorder` (từ bản 14.94) | Check lệch thuế RV_ORDER. Dòng đã sửa hết lệch cũng tự bỏ |
| `truy_xuat_hang_hoa` (`dropMissingFacts()`) | Truy xuất hàng hoá: 7 ngày gần nhất, thêm cả tháng đã chốt sổ gần nhất (bản 16.8) |

- **Bao lâu thì hết trên báo cáo**: hôm nay và hôm qua khoảng 15 đến 30 phút; các ngày khác trong tháng đang mở trễ nhất sáng hôm sau. Huỷ cả loạt ở 1 siêu thị thì chờ thêm khoảng
  1 giờ, cả loạt ở nhiều siêu thị thì 24 giờ, để chắc là huỷ thật chứ không phải DSMART đang thiếu số. Cũng chờ 24 giờ khi huỷ hết phiếu của 1 siêu thị trong ngày
  (`nhaphang_chinhanh`, `hoadon_khoanggia_chinhanh`), hết phiếu của 1 ngành hàng ở 1 siêu thị trong ngày (`nhaphang_nganhhang`, `doanhthu_nganhhang`), hoặc huỷ hết phiếu của cả ngày (2 nguồn giá nhập, voucher, B2B trong lẻ, bán buôn, Check lệch thuế). Nguồn khác mà cả ngày trống thì giữ số cũ.
- **Tháng đã chốt sổ gần nhất** (bản 16.8, `etl/lib/closedMonthReconcile.js`): mỗi đêm job Lịch sử quét lại 40 ngày rồi soát luôn cả tháng đó. Từ ngày 11 là tháng trước, mùng 1 đến
  mùng 10 là tháng trước nữa (vì tháng trước chưa chốt xong). Dòng còn trong kho dữ liệu mà DSMART16_EOM không có là của phiếu đã huỷ, được bỏ ở cả dòng của job Live lẫn job Lịch sử.
  - Áp dụng: `doanhthu_sku_nganhhang`, `doanhthu_nganhhang`, `donhang_sku_caogiatri`, `khach_hang_giao_dich`, `khach_hang_nganh_hang`, `nhaphang_nganhhang`, `don_dat_hang` (chỉ phiếu nhập 133, 333), `truy_xuat_hang_hoa`.
  - Chỉ bỏ khi vắng mặt ở mọi lượt chạy trong ít nhất 12 giờ, tức 2 đêm liền. Khởi động lại ETL thì đếm lại từ đầu.
  - Giữ nguyên và ghi cảnh báo ở trang "Log" khi: thiếu quá 5 dòng và quá 30% của 1 kho trong ngày; cả ngày trống (riêng B2B trong lẻ, Truy xuất hàng hoá và nhập hàng theo ngành hàng: ngày có trên 5 mã, vì có ngày chỉ 1, 2 phiếu); quá 20 dòng và quá 2%, hoặc quá 5 dòng và quá 30% của cả tháng.
  - 2 nguồn doanh thu đầu còn phải có tổng của kho, ngày đó ở DSMART16_EOM bằng "Doanh thu cuối ngày" (chênh dưới 1.000 đồng). Huỷ hết bill của 1 kho trong 1 ngày thì không khớp nên luôn giữ và cảnh báo.
  - "Quét lại (ngày)" ít hơn 40 thì job Lịch sử tự đọc lùi tới đầu tháng cần soát. Nguồn có job Lịch sử thêm sau này: thêm 1 dòng vào `CLOSED_MONTH_DOMAINS`.
  - Chưa soát được sau mùng 5: các nguồn không có job Lịch sử (`banbuon_chitiet`, `banhang_sku`, `nhaphang_sku_nganhhang`, `nhaphang_chinhanh`, `hoadon_khoanggia_chinhanh`, 2 nguồn giá nhập, Check lệch thuế),
    voucher (bảng lưu trữ riêng) và đơn đặt 130, 330 (đơn còn dở chưa sang bảng lưu trữ). Các nguồn này vẫn được soát mỗi đêm trong tháng và mùng 1 đến mùng 5.
    `doanhthu_the_chinhanh` mỗi kho 1 dòng tổng, luôn được ghi đè nên không cần.
- **Job đọc DSMART16_EOM không bao giờ xoá số của tháng đang mở**: CSDL đó có số của tháng đang mở nhưng thiếu.
- **Các tháng trước nữa** không tự sửa lại. Báo cáo theo mã hàng của 1 tháng cũ lệch "Doanh thu cuối ngày" thì chạy `deploy/sua-dong-thua-doanh-thu-theo-ma-hang.sql` (xem trước rồi mới sửa). Mùng 1 đến mùng 5, tháng trước chưa chốt sổ nên phiếu huỷ của 7 ngày cuối tháng trước vẫn được trừ, mỗi đêm soát lại cả tháng trước (bản 14.97).
- **Doanh thu, giao dịch theo siêu thị** (`doanhthu_chinhanh*`, `giaodich_chinhanh*`, nguồn của 4 báo cáo "Doanh thu cuối ngày") là số tổng, job đọc lại 7 ngày gần nhất và ghi đè nên phiếu huỷ
  trong 7 ngày tự trừ. Phiếu cũ hơn 7 ngày mới huỷ thì chưa trừ. Không chuyển các nguồn này sang cách mới khi chưa hỏi người dùng.

## 16.4. Một phiếu có 2 dòng trong kho dữ liệu: job Live và job Lịch sử (bản 14.97)

Tháng đã đóng được cả 2 job đọc, nên `dwh.ReportFacts` có 2 dòng cùng mã thực thể, cùng ngày, khác `SourceSystem`. **Mọi báo cáo phải giữ 1 dòng, là dòng `SyncedAt` mới nhất**, trước khi cộng, đếm hay
liệt kê. Dùng hàm có sẵn, không viết lại:

| Cách đọc | Dùng |
|---|---|
| `fetchAllReportRows()` rồi cộng theo siêu thị, ngành hàng... | `aggregateDailyRowsByEntity()` (tự bỏ trùng) |
| `fetchAllReportRows()` rồi liệt kê hoặc tự cộng từng phiếu | `reportFactsHelpers.js:dedupeReportRows()` |
| Tự viết câu SQL trả từng dòng | `reportFactsHelpers.js:dedupeRowsByEntityDate()` |
| Báo cáo `directDb` | khai `dedupeOverlapSync: true` |
| Cộng ngay trong SQL | điều kiện như `customerProfileCore.js:factsInto()` (`ROW_NUMBER`, không dùng `NOT EXISTS`: có lúc chạy hàng phút) |

**Đầu tháng, DSMART chốt sổ từ mùng 6 đến mùng 10** (`etl/lib/tableSyncEngine.js`): mùng 1 đến mùng 10 job Lịch sử chưa đọc tháng trước nếu job Live đã có số của mọi ngày trong tháng đó
(`historyCap()`); mùng 1 đến mùng 5 job Live vẫn đọc lùi về tháng trước (`liveMonthFloor()`), từ 0 giờ mùng 6 giờ Việt Nam thì
dừng hẳn vì DSMART có thể đang dọn dở. Trong mùng 1 đến mùng 5 mà từ 3 kho và quá 20% số kho cùng tụt trên 30% ở 1 ngày thì coi là DSMART đang dọn: mọi nguồn của CSDL đó giữ nguyên số tháng trước trong 24 giờ (`salesDayReconcile.js:isBeingPurged()`, `isPurging()`). Nguồn thưa (nhập hàng, bán buôn, voucher, giá nhập, đơn hàng) chỉ tự giữ số của nó khi quá nửa số kho tụt; Check lệch thuế không xét. 4 nguồn của "Doanh thu cuối ngày" không đi qua 2 hàm này, giữ cách riêng theo `StrictClosingLag`.

**VIEW Lịch sử mới** ghép các bảng `STRANS_YYYYMM` với `STRANS_EOM` phải loại khỏi `STRANS_EOM` các tháng đã có bảng riêng, xem biến `@archivedMonths` trong các file ở `deploy/VIEW DSMART16_EOM/`. Nguồn chỉ cần lấy bù 1 lần thì làm nhẹ hơn: VIEW có cột `THANG` ghi cứng theo từng bảng, script lọc đúng 1 tháng mỗi câu nên chỉ đọc 1 bảng, không cần job hằng đêm (mẫu: `etl/scripts/backfillHoaDonKhoangGiaHistory.js`, bản 14.98).

## 16.5. Siêu thị người xem được cấp (bản 14.97, quy tắc A12)

Phạm vi do máy chủ gắn vào `filterValues.__storeScope`: `null` là xem hết, mảng mã điểm là chỉ các siêu thị đó, mảng rỗng là chưa xác định được siêu thị nên không có số.

| Loại báo cáo | Cách lọc, `rp-server/lib/storeScope.js` |
|---|---|
| `directDb` | Tự lọc khi nguồn số liệu có cột `STK_ID`, `StkId`, `MaChiNhanh` hoặc `MaKho` và báo cáo dùng cột đó. Bảng giá, khuyến mại, danh mục nằm ở `SHARED_DOMAIN_RE` thì xem chung |
| Đã có ô lọc siêu thị | Khai tên ô ở `STORE_FILTERS`: giá trị chọn bị thu về phạm vi được cấp |
| Dựng dòng từ danh sách siêu thị | `scopedMapping()`, hoặc `loadRevenueStores(..., { onlyInScope: true })` |
| Còn lại | `loadStoreScope(filterValues)` rồi hỏi `hasStk()`, `hasMaDiem()` |

Báo cáo mới có số theo siêu thị PHẢI lọc theo 1 trong các cách trên. Cách thử: tài khoản chỉ có siêu thị 001 xem trên đủ số liệu phải ra y hệt tài khoản xem hết trên bộ số liệu chỉ có siêu thị 001.

Điểm riêng của từng báo cáo khi tài khoản bị giới hạn:
- **Doanh thu theo ngành hàng (HCRC, LĐTĐ)**: chỉ tiêu từng ngành khai chung cả công ty nên không hiện; chỉ tiêu ở dòng tổng là của các siêu thị được cấp.
- **Weekly Post**: chỉ tiêu của mã là phần đã chia theo trọng số cho các siêu thị được cấp.
- **Forecast Post**: chỉ hiện mã có áp dụng cho siêu thị được cấp.
- **Top 200 Sale**: xếp hạng trong các siêu thị được cấp; điều kiện "bán ở tối thiểu 8 siêu thị" giảm theo số siêu thị được cấp.
- **Top 50 tồn kho**: danh sách Top vẫn theo cả chuỗi, chỉ hiện dòng của siêu thị được cấp, cột "Tổng SL bán (cả chuỗi)" để trống.
- **ASM, sheet Recap 2**: 2 cột số toàn chuỗi ("Doanh số All hệ thống", "Tỷ trọng Doanh số STQH/ Tổng toàn chuỗi") để trống, có câu nhắc.
- **Thẻ khách hàng**: thẻ không ghi thuộc siêu thị nào, nên hiện thẻ đã từng mua ở siêu thị được cấp.
- **Check lệch thuế RV_ORDER**: nguồn không có cột siêu thị, nên vẫn hiện như nhau cho mọi tài khoản được cấp báo cáo.
- **Email tự động**: người tạo lịch không có siêu thị nào thì không gửi, lịch báo lỗi kèm lý do.
- **"Báo cáo tự do", "Hỏi đáp AI"**: nguồn không tách được theo siêu thị thì báo không mở được.

## 16.6. Báo cáo đọc số hiện tại (tồn kho, danh mục): giờ đồng bộ, ngày bắt đầu có số, cửa hàng đã đóng (bản 14.97)

| Việc | Dùng | Lưu ý |
|---|---|---|
| Ghi "Số liệu cập nhật đến ..." (bản 16.7, MỌI báo cáo) | Thêm báo cáo vào `rp-server/lib/reportDataSources.js`, nguồn chính đứng đầu | `reportRunner.js:runDefinition()` tự đọc giờ trước khi đọc số và trả `updatedLabel`, `resolveReportHeading()` tự ghép vào tiêu đề. Runner không tự ghi giờ. Runner nhớ số liệu lâu (như MTD theo siêu thị) thì gọi `dataFreshness.js:describeUpdatedTo()` trước khi đọc và nhớ giờ cùng số. Giờ do ETL ghi: `etl/lib/readTime.js`, mỗi job 1 dòng `gio_doc_nguon` trong `dwh.ReportFacts`; job "Lịch sử" không ghi |
| Nhắc "có số từ ngày ..." | `describeFirstDate(pool, domain, từ ngày)` cùng file | Cho nguồn chỉ có job Live. Báo cáo `directDb`: thêm domain vào `LIVE_ONLY_DOMAINS` ở `reportRunner.js` |
| Loại cửa hàng đã đóng ở báo cáo tồn kho | `closedStores.js:loadClosedStkIds(hôm nay)` | Trả các mã kho phải loại, gộp chung với mã Kho |
| Cộng tồn các kho của 1 siêu thị | `storeStock.js:sumStockByStore()` | "Cảnh báo hàng tồn", "Tồn kho theo ngưỡng" |
| "Hôm nay" | `reportFactsHelpers.js:todayUTC()`, `daysAgoUTC(n)` | Theo giờ Việt Nam. Không dùng `new Date().toISOString()` để lấy ngày |

Runner nào tự trả `updatedLabel` thì phải tự trả cả câu nhắc quá hạn (`warnings`), `runDefinition()` không ghép thêm. Bộ dữ liệu Thành viên có 1 job mỗi siêu thị: siêu thị nào chậm hơn 30 phút thì
ghi trong ngoặc. Job đã tắt hoặc xoá thì ETL tự bỏ giờ của job đó, nếu còn job khác chạy cho cùng bộ dữ liệu.

## 16.7. Đọc dữ liệu lớn cho nhanh (bản 15.6)

`dwh.ReportFacts` có hàng chục triệu dòng của mọi nguồn. Báo cáo mới viết câu SQL đọc bảng này thì theo bảng dưới, không tự viết lại:

| Việc | Cách làm |
|---|---|
| Đọc 1 nguồn theo khoảng ngày | `FROM dwh.ReportFacts WITH (FORCESEEK)`. Không có thì khoảng ngày rộng SQL Server quét cả bảng, báo cáo khác dùng chung câu lệnh cũng chậm lây |
| Tải hết các dòng rồi tính trong Node | `reportEngine.js:fetchAllRows()`. Không tự lặp theo trang nhỏ: mỗi trang SQL Server đọc và xếp lại từ đầu |
| Tra theo danh sách nhiều mã (tồn kho, tên khách) | `reportFactsHelpers.js:queryByEntityCodes()` hoặc các hàm `loadLatest...()`, `loadSum...()` ở cùng file |
| Lấy dòng mới nhất của từng mã | `CROSS APPLY (SELECT TOP 1 ... ORDER BY EventDate DESC)`, không đánh số cả lịch sử |
| Tìm theo mã này HOẶC mã kia | Tách 2 câu nối bằng `UNION`, xem `supplierLookup.js` |
| Câu nhiều bước (`WITH` lồng nhau) | Ghi bước đầu ra bảng tạm `#...` rồi mới nối, xem `kehoachNhapHangCore.js:fetchChoGiao()` |
| Ô chọn lọc lấy từ nguồn lớn | Chọn trường có chỉ mục riêng, danh sách `INDEXED` ở `routes/reports.js` |

## 16.8. Số dòng hiện trên web và xuất Excel nhiều dòng (bản 16.4)

Quy tắc B5. Báo cáo mới không phải làm gì thêm nếu đọc thẳng CSDL (`directDb`).

| Việc | Ở đâu |
|---|---|
| Cắt 200 dòng và câu "Đang hiện 200 dòng đầu, báo cáo có tổng N dòng..." | `rp-server/lib/webRows.js:limitForWeb()`, gọi ở route `/run` |
| Runner tự cắt dòng | `reportCellFormat.js:applyDisplayCap()` hoặc `rowCapWarning()` để câu nhắc giống nhau |
| Đếm tổng số dòng của `directDb` | Lấy từ câu tính dòng Tổng. Báo cáo không có dòng Tổng thì đếm riêng, quá 15 giây thì ghi "còn nhiều dòng chưa hiện" |
| Dòng Tổng trên web tính quá 40 giây | Vẫn hiện bảng, có câu "chưa tính kịp dòng Tổng trên web. File Excel có đủ dòng Tổng" |
| Xuất Excel `directDb` từ 50.000 dòng | `rp-server/lib/largeExport.js`: đọc CSDL theo từng ngày, ghi thẳng ra file tạm, chạy ở luồng riêng |
| Giới hạn | 1.000.000 dòng mỗi sheet, 5.000.000 dòng mỗi file. Runner riêng tự tải dữ liệu: 500.000 dòng (`REPORT_ROW_SAFETY_CAP`; thẻ khách hàng 1.000.000), bị cắt thì trả `rowLimit` để web và tiêu đề file ghi rõ là chưa đủ |
| Email và Dashboard | Vẫn dựng file cách cũ, tối đa 500.000 dòng |

File tạm nằm ở thư mục tạm của máy chủ (`hcrc-xuat-*.xlsx`), gửi xong là xoá. Còn sót do server tắt giữa chừng thì tự dọn hằng đêm.

## 17. Danh mục báo cáo — TOÀN BỘ báo cáo đã có + file hướng dẫn riêng

**Theo yêu cầu người dùng (bản 9.64)** — bảng này là "bản tổng hợp" DUY
NHẤT liệt kê MỌI báo cáo (`ReportId`) đã có trong hệ thống, trỏ đúng sang
file hướng dẫn triển khai RIÊNG của từng báo cáo (quy tắc bắt buộc, xem
mục 12 ở trên + `CLAUDE.md`). Mục đích: dựng lại server mới, chỉ cần mở
bảng này, bấm vào ĐÚNG file cần làm, không phải lục lại hội thoại cũ.
**CẬP NHẬT bảng này mỗi khi tạo báo cáo mới** (thêm 1 dòng) — không cần
cập nhật nếu chỉ sửa báo cáo đã có (file hướng dẫn riêng tự cập nhật).

| ReportId | Tiêu đề | File hướng dẫn riêng |
|---|---|---|
| `bc-doanh-thu-ldtd` | Báo cáo doanh thu cuối ngày LDTD | `báo cáo doanh thu cuối ngày.md` |
| `bc-doanh-thu-hcrc` | Báo cáo doanh thu cuối ngày HCRC | `báo cáo doanh thu cuối ngày.md` |
| `bc-doanh-thu-ldtd-thanh-vien` | Báo cáo doanh thu cuối ngày LDTD (Thành viên) | `báo cáo doanh thu thành viên.md` |
| `bc-doanh-thu-hcrc-thanh-vien` | Báo cáo doanh thu cuối ngày HCRC (Thành viên) | `báo cáo doanh thu thành viên.md` |
| `bc-doanh-thu-nganhhang` | Báo cáo doanh thu theo ngành hàng (3 sheet từ bản 18.0: Ngành hàng, MCH3, MCH5; có B2B trong bán lẻ và Ước tháng) | `báo cáo doanh thu-nhập hàng theo ngành hàng.md` |
| `bc-nhap-hang-nganhhang` | Báo cáo nhập hàng theo ngành hàng | `báo cáo doanh thu-nhập hàng theo ngành hàng.md` |
| `bc-doanh-thu-nganhhang-ldtd` | Báo cáo doanh thu theo ngành hàng (LDTD) | `báo cáo doanh thu-nhập hàng theo ngành hàng.md` (CÙNG định dạng/engine với báo cáo gốc ở trên, chỉ khác domain Chỉ tiêu) |
| `bc-doanh-thu-sku-nganhhang` | Báo cáo doanh thu theo ngành hàng - theo mã hàng (4 sheet từ bản 18.0: Theo mã hàng, MCH3, MCH5, Chi tiết từng ngày) | `bc-doanh-thu-sku-nganhhang.md` |
| `bc-doanh-thu-sku-nganhhang-ldtd` | Báo cáo doanh thu theo ngành hàng (LDTD) - theo mã hàng | `bc-doanh-thu-sku-nganhhang.md` |
| `bc-nhap-hang-sku-nganhhang` | Báo cáo nhập hàng theo ngành hàng - theo mã hàng (bản 11.66, lọc được Mã hàng/Mã NCC — dán danh sách) | `bc-nhap-hang-sku-nganhhang.md` |
| `bc-don-dat-hang` | Đơn đặt hàng | `bc-don-dat-hang.md` |
| `bc-don-nhap-hang` | Đơn nhập hàng | `bc-don-dat-hang.md` |
| `bc-so-sanh-dat-nhan` | So sánh đặt–nhận | `bc-don-dat-hang.md` |
| `bc-gia-tri-dat-theo-don` | Giá trị đặt hàng theo đơn | `bc-don-dat-hang.md` |
| `bc-gia-tri-nhap-theo-don` | Giá trị nhập hàng theo đơn | `bc-don-dat-hang.md` |
| `bc-so-sanh-gia-tri-ncc` | So sánh giá trị đặt–nhập theo NCC | `bc-don-dat-hang.md` |
| `bc-gia-mua-theo-ncc` | Giá mua theo NCC (bản 11.62, sheet PMH) | `bc-don-dat-hang.md` |
| `bc-ton-kho-0` | Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi) | `bc-ton-kho-0.md` |
| `bc-core-ton-kho-0-mart` | Core stock = 0 (Mart) | `bc-core-ton-kho-0.md` |
| `bc-core-ton-kho-0-minimart` | Core stock = 0 (Minimart) | `bc-core-ton-kho-0.md` |
| `bc-canh-bao-ton` | Cảnh báo hàng tồn | `bc-canh-bao-ton.md` |
| `bc-ton-kho-nguong` | Tồn kho theo ngưỡng | `bc-ton-kho-nguong.md` |
| `bc-ton-kho-chi-tiet` | Tồn kho chi tiết theo SKU | `bc-ton-kho-chi-tiet.md` |
| `bc-top-200-sale` | Báo cáo Top 200 sale (bản 12.80, xếp hạng toàn chuỗi + tồn kho từng siêu thị tô đỏ ≤0) | `bc-top-200-sale.md` |
| `bc-tra-cuu-voucher` | Tra cứu voucher | `deploy/api/api-voucher-check-redeem.md` |
| `ton-kho` | Tồn kho toàn hệ thống (API cho đối tác ngoài, api-server) | `deploy/api/api-ton-kho-cho-doi-tac.md` |
| `gia-ban` | Giá bán theo mã hàng (API tra 1 mã khi quét, cho đối tác ngoài, api-server) | `deploy/api/api-gia-ban-cho-doi-tac.md` |
| `san-luong-ban-sku` | Số lượng bán theo mã hàng, theo ngày/siêu thị, đã loại Kho (API cho đối tác nội bộ "HCRC Workspace", api-server) | `deploy/api/api-san-luong-ban-sku-cho-doi-tac.md` |
| `bc-thay-doi-gia-tuc-thoi` | Thay đổi giá bán tức thời | `bc-thay-doi-gia.md` |
| `bc-thay-doi-gia-tu-thoi-diem` | Thay đổi giá từ thời điểm | `bc-thay-doi-gia.md` |
| `bc-thay-doi-gia-ban-km` | BC thay đổi GBKM (bản 11.67, thiết kế lại 12/12/2026 — nguồn `RDISCINF`, domain `chuong_trinh_khuyen_mai`) | `bc-thay-doi-gia-ban-km.md` |
| `bc-check-lech-thue-rvorder` | Check lệch thuế RV_ORDER | `bc-check-lech-thue-rvorder.md` |
| `bc-ban-buon-chi-tiet` | Bán buôn chi tiết theo khách hàng | `bc-ban-buon-chi-tiet.md` |
| `bc-doanh-thu-tong-hop-hcrc` | Báo cáo tổng hợp doanh thu siêu thị hàng ngày | `bc-doanh-thu-tong-hop-hcrc.md` |
| `bc-doanh-thu-tong-hop-ldtd` | Báo cáo tổng hợp doanh thu siêu thị hàng ngày (LĐTĐ) | `bc-doanh-thu-tong-hop-hcrc.md` |
| `top5-mart-doanhthu-cao` | Top 5 Mart — Doanh thu Cao nhất | `bc-top5-chi-nhanh.md` |
| `top5-mart-doanhthu-thap` | Top 5 Mart — Doanh thu Thấp nhất | `bc-top5-chi-nhanh.md` |
| `top5-mart-giaodich-cao` | Top 5 Mart — Giao dịch Cao nhất | `bc-top5-chi-nhanh.md` |
| `top5-mart-giaodich-thap` | Top 5 Mart — Giao dịch Thấp nhất | `bc-top5-chi-nhanh.md` |
| `top5-minimart-doanhthu-cao` | Top 5 Minimart — Doanh thu Cao nhất | `bc-top5-chi-nhanh.md` |
| `top5-minimart-doanhthu-thap` | Top 5 Minimart — Doanh thu Thấp nhất | `bc-top5-chi-nhanh.md` |
| `top5-minimart-giaodich-cao` | Top 5 Minimart — Giao dịch Cao nhất | `bc-top5-chi-nhanh.md` |
| `top5-minimart-giaodich-thap` | Top 5 Minimart — Giao dịch Thấp nhất | `bc-top5-chi-nhanh.md` |
| `bc-kinh-doanh-theo-tuan` | Báo cáo kinh doanh theo tuần | `bc-kinh-doanh-theo-tuan.md` |
| `bc-khach-hang-theo-tuan` | Báo cáo khách hàng theo tuần | `bc-khach-hang-theo-tuan.md` (dùng chung domain/VIEW với báo cáo trên) |
| `bc-brg-weekly-post` | BRG Weekly Post (1 báo cáo, bộ lọc "Chọn sheet" chuyển giữa 5 phần — bản 11.26, THAY THẾ 5 ReportId `bc-brg-post-*` bản 11.24) | `bc-brg-weekly-post.md` |
| `bc-dio-nganhhang` | DIO theo ngành hàng (nhóm "Báo cáo vận hành", bản 11.32) | `bc-dio-nganhhang.md` |
| `bc-doanhthu-mtd-all` | Theo dõi doanh thu MTD theo kế hoạch (nhóm "Báo cáo vận hành", bản 11.33 — GỘP 3 ReportId Toàn chuỗi/LFL/NSO thành 1 ở bản 11.52, hiện cả 3 góc nhìn trong 1 bảng) | `bc-doanhthu-mtd-ke-hoach.md` |
| `bc-doanhthu-mtd-sieu-thi` | Theo dõi doanh thu MTD theo siêu thị (nhóm "Báo cáo vận hành", bản 16.3, 8 sheet: từng siêu thị và cả chuỗi, theo ngành hàng, MCH3, MCH5, mã hàng) | `bc-doanhthu-mtd-sieu-thi.md` |
| `bc-phu-hang-core-chi-tiet` | Phủ hàng Core - Chi tiết (nhóm "Báo cáo vận hành", bản 11.34) | `bc-phu-hang-core.md` |
| `bc-phu-hang-core-recap` | Phủ hàng Core - Recap ST | `bc-phu-hang-core.md` (dùng chung runner/domain với báo cáo trên) |
| `bc-pmh-full-barcode` | Full Barcode (Phòng Mua Hàng, bản 11.57, SỬA bản 11.58 — tách thành báo cáo riêng; bản 11.59 thêm cột Trạng thái/Ngày mở mã; bản 11.60 thêm cột Thuế Nhập; bản 11.63 BỎ cột Tên nhóm — lỗi font, GRP_NAME không Unicode) | `bc-pmh-full-barcode.md` |
| `bc-pmh-trangthai-makho` | Báo cáo trạng thái mã hàng theo kho (Phòng Mua Hàng, bản 11.59, bản 11.60 thêm cột Thuế Nhập; bản 11.63 BỎ cột Tên nhóm — lỗi font, GRP_NAME không Unicode) | `bc-pmh-trangthai-makho.md` |
| `bc-pmh-gianhap-km` | BC thay đổi GN KM (Phòng Mua Hàng, bản 11.87, giá nhập khuyến mãi — nguồn `STRANS.MDISC_CODE`) | `bc-pmh-gianhap.md` |
| `bc-pmh-gianhap-thuong` | BC thay đổi GN thường (Phòng Mua Hàng, bản 11.87, giá nhập không khuyến mãi — cùng nguồn trên) | `bc-pmh-gianhap.md` |
| `bc-doanhthu-nganhhang-mtd` | Doanh thu ngành hàng theo MTD (nhóm "Báo cáo vận hành", bản 11.72 — mirror `bc-doanhthu-mtd-all` nhưng đổi trục sang ngành hàng, Chỉ tiêu nhập theo siêu thị+ngành hàng rồi cộng dồn) | `bc-doanhthu-nganhhang-mtd.md` |
| `bc-voucher-thu-hoi` | Báo cáo thu hồi Voucher (Phòng MKT, bản 11.96 — nhật ký thu hồi voucher gốc DSMART16, nguồn `PMCRDRCV`, KHÔNG join STRANS) | `bc-voucher-thu-hoi.md` |
| `bc-push-sale` | Báo cáo Push Sale (Phòng Mua hàng, bản 12.4 — chỉ tiêu theo mã hàng do admin khai, đối chiếu domain `doanhthu_sku_nganhhang` đã có sẵn, 2 sheet Recap/Theo mã hàng, so sánh M/M-1/Y-1) | `bc-push-sale.md` |
| `bc-chan-dung-khach-hang` | Báo cáo chân dung khách hàng (Phòng MKT, bản 12.8 — sheet Chi tiết/Tổng hợp cố định + N sheet "Hạng - X" ĐỘNG theo `dwh.CustomerTiers`, RFM-ish: Recency/Frequency/Monetary/AOV/xu hướng/dùng voucher) | `bc-chan-dung-khach-hang.md` |
| `bc-ke-hoach-nhap-hang` | Báo cáo Kế hoạch nhập hàng (nhóm "Báo cáo vận hành" — `reports-van-hanh`, chuyển từ "Báo cáo Mua hàng" theo yêu cầu người dùng 07/12/2026, bản 12.28 — Kế hoạch nhập tay/Excel + Đã nhập NCC/Nhận từ HUB (domain MỚI `nhaphang_chinhanh`) + GT chờ giao 7 ngày QUA (domain `don_dat_hang` đã có), theo TỪNG siêu thị) | `bc-ke-hoach-nhap-hang.md` |
| `bc-forecast-post` | Báo cáo Forecast Post (Báo cáo MKT — `reports-adhoc`, theo yêu cầu người dùng, bản 12.65 — lập kế hoạch Chỉ tiêu Mã hàng (SL/Doanh số/Lợi nhuận dự kiến, phạm vi áp dụng/loại trừ) + Giá/Scheme KM theo siêu thị TRƯỚC khi cài KM thật lên DSMART16, đối chiếu domain `doanhthu_sku_nganhhang` đã có sẵn bằng 2 cột thống kê TB 15 ngày/TB 15 ngày cao nhất (bản 12.77, KHÔNG còn trừ ngày KM khác), 2 sheet Ma hang/Chi tiết theo siêu thị, 1 bộ lọc "Ngày lấy báo cáo" duy nhất) | `bc-forecast-post.md` |
| `bc-the-khach-hang` | Báo cáo thẻ khách hàng (Báo cáo MKT — `reports-adhoc`, theo yêu cầu người dùng 13-14/12/2026 — danh sách phẳng 1 dòng/THẺ, domain MỚI `the_khach_hang_so_du_diem` (`dbo.CSCARD.ISS_DATE`=Ngày đăng ký + `SUM(RFN_AMT)`/`MAX(LAST_DATE)` theo `CARD_ID` trên `dbo.CRD_INFO`=Số dư điểm/Ngày tích điểm gần nhất), lọc Mã thẻ/Mã khách hàng (khớp đúng)/khoảng ngày đăng ký/khoảng ngày tích điểm gần nhất/Số dư điểm (lớn hơn/nhỏ hơn)/Kênh App-Thẻ (tái dùng domain `the_khach_hang`+`the_su_dung_app` đã có) — PII, đã thêm vào `PII_EXCLUDED_DOMAINS`, Hỏi đáp AI không truy vấn được) | `bc-the-khach-hang.md` |
| `bc-truy-xuat-hang-hoa` | Báo cáo truy xuất hàng hoá (Báo cáo MKT — `reports-adhoc`, theo yêu cầu người dùng 17/12/2026 — truy ngược bill bán lẻ theo 1 watchlist Mã hàng admin tự khai (`etl.TruyXuatHangHoaTargets`, không giới hạn SL/giá trị), domain MỚI `truy_xuat_hang_hoa` (custom connector, chỉ đồng bộ ĐÚNG Mã hàng trong watchlist, KeepHistory=1), 3 sheet Mã hàng theo dõi/Chi tiết truy xuất/Top khách theo mã hàng (gộp theo Mã hàng+Mã thẻ, KHÔNG cộng dồn nhiều Mã hàng cho 1 khách) — PII, đã thêm vào `PII_EXCLUDED_DOMAINS`, Hỏi đáp AI không truy vấn được) | `bc-truy-xuat-hang-hoa.md` |
| `bc-tich-diem` | Chương trình tặng voucher - tích điểm khách hàng (tên cũ "Báo cáo các chương trình tích điểm", Báo cáo MKT, `reports-adhoc`, bản 15.0): điểm hoặc voucher được tặng theo chương trình của từng bill, trừ điểm, xét lại tiền voucher tặng khi khách trả hàng, phát voucher ở quầy và đối soát (bản 17.0), tổng hợp voucher đã phát theo siêu thị (bản 17.9), 4 đến 7 sheet, email hằng ngày. Điểm đang tính thử, chưa ghi DSMART; voucher không bao giờ ghi | `bc-tich-diem.md` |
| `bc-asm` | Báo cáo ASM (Báo cáo Mua hàng — `reports-mua-hang`, theo yêu cầu người dùng 18/12/2026, mở rộng 19/12/2026 — đối chiếu Tồn hiện tại + Trạng thái mã hàng (SKU_DEF.STATUS) với Tồn min admin tự khai TOÀN HỆ THỐNG theo từng (Mã điểm, Mã hàng) (`etl.AsmTonMinTargets`), liệt kê HẾT mọi dòng đã khai (không ẩn dòng an toàn như "Cảnh báo hàng tồn"), tô màu Cam/Xanh lá/Đỏ theo 2 điều kiện độc lập, dùng lại NGUYÊN domain `tonkho_chitiet_sku`+`pmh_full_barcode`+`doanhthu_sku_nganhhang` đã có; 6 sheet — ASM chi tiết, Recap 1 (tổng hợp theo Siêu thị, chia theo Ngành hàng), Recap 2 (quy hoạch ngành hàng, Pareto 80%, doanh số tự động), 3 sheet Cảnh báo (trạng thái mã hàng/tồn kho/cả 2)) | `bc-asm.md` |
