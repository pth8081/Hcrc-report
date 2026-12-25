# Tài liệu API — Tồn kho toàn hệ thống (dành cho đối tác)

Phiên bản: 1.5 · Ngày phát hành: 25/12/2026 (bản 1.4: 22/12/2026)
Liên hệ kỹ thuật: đội IT BRGMART

> **Thay đổi ở bản 1.5** (code đang chạy không bắt buộc phải sửa)
> - **Không còn trả tồn của Kho** (kho trung tâm, kho trung chuyển), chỉ trả siêu thị. Đối tác cộng tồn toàn chuỗi sẽ thấy tổng giảm.
>   Đã lưu dòng của Kho thì nên xoá, vì các dòng này không còn được cập nhật.
> - Mã kho chưa gắn với siêu thị nào cũng không trả nữa. Trước đây các dòng này có `maDiem` = `null`.
> - `dsMaVach` bỏ mã vạch đã gỡ hoặc đã chuyển sang mặt hàng khác.
> - Sửa lỗi xin `fields` có `dsMaVach` mà không kèm `maHang` thì danh sách mã vạch bị rỗng.
> - Sửa mô tả `ngay`, `ngayNhapGanNhat`: API vẫn trả như trước, tài liệu cũ ghi sai dạng.
> - Lỗi `503` nay có thể gặp ở mọi lượt gọi, không chỉ khi lọc `maDiem`.
>
> **Thay đổi ở bản 1.4** (code đang chạy không bắt buộc phải sửa)
> - Thêm 2 bộ lọc `maDiem` và `maHang`: chỉ lấy đúng siêu thị, đúng mã hàng cần xem.
> - Trước bản này, `maDiem`/`maHang` bị bỏ qua và API vẫn trả mọi dòng.

## 1. Tổng quan

API này trả về **số lượng tồn kho hiện tại (live)** của **tất cả mã hàng,
tất cả siêu thị** trong hệ thống BRGMART. Dữ liệu được đồng bộ từ hệ
thống quản lý kho trung tâm mỗi 15 phút, nên số liệu trả về luôn là số
**TẠI THỜI ĐIỂM ĐỒNG BỘ GẦN NHẤT** (không phải số liệu lịch sử/quá khứ).

Chỉ gồm siêu thị (Mart, Minimart), **không có Kho**.

Không truyền `maDiem` thì API trả dữ liệu của **mọi siêu thị** — hệ thống
đối tác tự chịu trách nhiệm chọn đúng siêu thị cho từng người dùng của
mình (vd theo tài khoản người dùng đang đăng nhập bên đối tác).

## 2. Xác thực

Gọi API kèm header:

```
X-API-Key: <api key được cấp>
```

API key do BRGMART cấp riêng cho từng đối tác — liên hệ đội IT BRGMART để
được cấp. Mỗi API key có:
- **Giới hạn IP** — chỉ gọi được từ (các) địa chỉ IP đã đăng ký trước.
- **Giới hạn tần suất** — số lượt gọi tối đa/phút (BRGMART cấu hình riêng
  theo thoả thuận với từng đối tác).

## 3. Endpoint

```
GET /api/v1/reports/ton-kho/run
```

**Tham số (query string, không bắt buộc):**

| Tham số | Mô tả |
|---|---|
| `maDiem` | Chỉ lấy các siêu thị này. Nhiều mã thì cách nhau bằng dấu phẩy: `maDiem=001,004`. Tối đa 100 mã |
| `maHang` | Chỉ lấy các mã hàng này (mã 10 số, không phải mã vạch). Nhiều mã thì cách nhau bằng dấu phẩy. Tối đa 100 mã |
| `page` | Trang kết quả, mặc định `1` |
| `pageSize` | Số dòng/trang, mặc định `200`, **tối đa `1000`** |
| `fields` | Chỉ lấy đúng các cột cần (phân cách bởi dấu phẩy, vd `fields=maHang,soLuongTon`) — không truyền thì nhận đủ mọi cột |

⚠️ **BẮT BUỘC đọc kỹ**: dữ liệu tồn kho toàn hệ thống có thể lên tới
**hàng chục nghìn dòng** (mỗi dòng = 1 mã hàng tại 1 siêu thị). API trả
về **CÓ PHÂN TRANG** — 1 lần gọi KHÔNG trả hết toàn bộ dữ liệu. Hệ thống
đối tác cần **GỌI LẶP LẠI, tăng dần `page`**, cho tới khi số dòng trả về
ít hơn `pageSize` (hết dữ liệu).

Màn hình của 1 siêu thị nên gọi với `maDiem` của siêu thị đó, 1 lần cho cả danh sách mã, không gọi riêng từng mã hàng.
Mã hàng gõ sai hoặc siêu thị không có mã đó thì kết quả không có dòng nào, API không báo lỗi. `maDiem` sai hoặc ngoài
phạm vi được cấp thì trả lỗi `400`.

## 4. Cấu trúc phản hồi

```json
{
  "reportId": "ton-kho",
  "page": 1,
  "pageSize": 200,
  "columns": [
    { "key": "maNganhHang", "label": "Mã ngành hàng" },
    { "key": "tenNganhHang", "label": "Tên ngành hàng" },
    { "key": "maHang", "label": "Mã mặt hàng" },
    { "key": "tenHang", "label": "Tên mặt hàng" },
    { "key": "maVach", "label": "Mã vạch" },
    { "key": "dsMaVach", "label": "Danh sách mã vạch (đầy đủ, gồm mã mặc định)" },
    { "key": "soLuongTon", "label": "Số lượng tồn" },
    { "key": "maKho", "label": "Mã kho" },
    { "key": "maDiem", "label": "Mã Điểm (siêu thị)" },
    { "key": "tenSieuThi", "label": "Tên siêu thị" },
    { "key": "ngay", "label": "Ngày" },
    { "key": "ngayNhapGanNhat", "label": "Ngày nhập gần nhất" },
    { "key": "capNhatLuc", "label": "Cập nhật lúc" }
  ],
  "rows": [
    {
      "maNganhHang": "DEP012",
      "tenNganhHang": "Sữa & Đồ uống",
      "maHang": "2003330491",
      "tenHang": "Sữa tươi TH True Milk 1L",
      "maVach": "8934696001589",
      "dsMaVach": ["8934696001589", "8934696001596"],
      "soLuongTon": 186,
      "maKho": "10041",
      "maDiem": "004",
      "tenSieuThi": "ST Hải Phòng",
      "ngay": "2026-10-30T00:00:00.000Z",
      "ngayNhapGanNhat": "2026-10-27T00:00:00.000Z",
      "capNhatLuc": "2026-10-30T14:15:00.000Z"
    },
    {
      "maNganhHang": "DEP007",
      "tenNganhHang": "Đồ khô & Gia vị",
      "maHang": "2003290553",
      "tenHang": "Dầu ăn Simply 1L",
      "maVach": null,
      "dsMaVach": [],
      "soLuongTon": 86,
      "maKho": "10011",
      "maDiem": "001",
      "tenSieuThi": "ST 120 Hàng Trống",
      "ngay": "2026-10-30T00:00:00.000Z",
      "ngayNhapGanNhat": null,
      "capNhatLuc": "2026-10-30T14:15:00.000Z"
    }
  ]
}
```

### Mô tả từng trường

| Trường | Kiểu | Mô tả |
|---|---|---|
| `maNganhHang` | chuỗi | Mã ngành hàng |
| `tenNganhHang` | chuỗi | Tên ngành hàng |
| `maHang` | chuỗi (10 chữ số) | Mã mặt hàng (SKU nội bộ) — **dùng làm mã định danh chính** |
| `tenHang` | chuỗi | Tên mặt hàng |
| `maVach` | chuỗi (thường 13 chữ số, chuẩn EAN-13) hoặc `null` | Mã vạch MẶC ĐỊNH — `null` nếu mặt hàng đó chưa khai mã vạch trong hệ thống nguồn (không phải lỗi) |
| `dsMaVach` | mảng chuỗi (có thể rỗng `[]`) | **TOÀN BỘ** mã vạch đã đăng ký của mặt hàng này (gồm cả giá trị ở `maVach`) — 1 mặt hàng có thể có NHIỀU mã vạch (vd đóng gói khác nhau). Mã đã gỡ khỏi mặt hàng thì không còn trong danh sách, chậm tối đa khoảng 20 phút. **Khi đối chiếu mã vạch người dùng quét/nhập, PHẢI kiểm tra khớp với BẤT KỲ phần tử nào trong `dsMaVach`, KHÔNG chỉ so với `maVach`** — nếu chỉ so với `maVach` sẽ báo sai "không khớp" với các mã vạch phụ hợp lệ khác (bản 10.76) |
| `soLuongTon` | số | Số lượng tồn kho hiện tại |
| `maKho` | chuỗi | Mã kho vật lý (có thể nhiều mã kho cùng thuộc 1 siêu thị, có thể đổi theo thời gian) |
| `maDiem` | chuỗi | **Mã Điểm** — mã định danh SIÊU THỊ, ỔN ĐỊNH lâu dài (không đổi dù siêu thị đổi/thêm mã kho) — **khuyến nghị dùng trường này làm khoá chính khi lưu trữ/đối chiếu dữ liệu phía đối tác**, không nên dùng `maKho` làm khoá cố định |
| `tenSieuThi` | chuỗi | Tên siêu thị CHUẨN (đã dịch sẵn qua danh mục siêu thị nội bộ, không cần tự tra cứu) |
| `ngay` | chuỗi, dạng `2026-10-30T00:00:00.000Z` | Ngày của số liệu tồn kho. **Chỉ lấy 10 ký tự đầu** (`2026-10-30`), phần giờ luôn là 0 và không có ý nghĩa, không đổi múi giờ. Trong lượt đồng bộ đầu tiên sau 0 giờ, một số dòng có thể vẫn mang ngày hôm trước: đây là số tồn mới nhất đang có, đừng lọc bỏ |
| `ngayNhapGanNhat` | chuỗi (như `ngay`, lấy 10 ký tự đầu) hoặc `null` | Ngày NHẬP HÀNG gần nhất của đúng mã hàng này tại đúng siêu thị này — `null` nếu mã hàng chưa từng có lịch sử nhập (hàng tồn từ trước khi hệ thống theo dõi được) |
| `capNhatLuc` | chuỗi (ISO 8601, giờ UTC, cộng 7 giờ ra giờ Việt Nam) | Thời điểm CHỐT số liệu tồn kho này — dùng để hiển thị "Tồn kho cập nhật lúc HH:mm" |

> **Lưu ý về `maKho` vs `maDiem`**: 1 siêu thị có thể có NHIỀU mã kho vật
> lý khác nhau (vd kho chính + kho phụ/kho trung chuyển), và mã kho CÓ
> THỂ thay đổi theo thời gian (siêu thị đổi hệ thống quản lý kho). `maDiem`
> là mã siêu thị KHÔNG ĐỔI theo thời gian — nếu hệ thống đối tác cần lưu
> trữ/liên kết dữ liệu lâu dài theo siêu thị, dùng `maDiem`, không dùng
> `maKho`.

> **Về mã vạch**: `maVach` là mã vạch THẬT lấy từ hệ thống nguồn (không
> phải mã 10 số `maHang`). Không phải mặt hàng nào cũng có — mặt hàng
> chưa khai mã vạch sẽ trả về `null` ở trường này, hệ thống đối tác nên
> dùng `maHang` làm khoá định danh chính (LUÔN có), coi `maVach` là
> trường bổ sung để đối chiếu/quét mã khi có.
>
> **QUAN TRỌNG (bản 10.76)**: 1 mặt hàng có thể có NHIỀU mã vạch hợp lệ
> (không chỉ đúng 1 mã trong `maVach`). Tính năng nào đối chiếu mã vạch
> người dùng quét/nhập với dữ liệu API này **PHẢI dùng `dsMaVach`** (kiểm
> tra mã quét được có nằm trong mảng này không), **KHÔNG được chỉ so sánh
> với `maVach`** — nếu chỉ so với `maVach`, mã vạch phụ hợp lệ sẽ bị báo
> sai là "không tìm thấy"/"không khớp".

> **Về Đơn vị tính (ĐVT)**: hiện CHƯA có trong API này — đang chờ DBA xác
> nhận có cột cố định theo mã hàng hay không. Sẽ cập nhật sau.

## 5. Ví dụ gọi API

```bash
curl "https://api.brgmart.vn/api/v1/reports/ton-kho/run?page=1&pageSize=1000" \
  -H "X-API-Key: <api key được cấp>"
```

Tồn của 1 siêu thị, hoặc vài mã tại 1 siêu thị:

```bash
curl "https://api.brgmart.vn/api/v1/reports/ton-kho/run?maDiem=001&pageSize=1000" \
  -H "X-API-Key: <api key được cấp>"

curl "https://api.brgmart.vn/api/v1/reports/ton-kho/run?maDiem=001&maHang=2005273008,2003330491" \
  -H "X-API-Key: <api key được cấp>"
```

Chỉ lấy đúng cột cần:

```bash
curl "https://api.brgmart.vn/api/v1/reports/ton-kho/run?fields=maHang,soLuongTon,maDiem&page=1&pageSize=1000" \
  -H "X-API-Key: <api key được cấp>"
```

## 6. Mã lỗi

| Mã | Ý nghĩa | Xử lý |
|---|---|---|
| `401` | Thiếu/sai `X-API-Key` | Kiểm tra lại header |
| `403` | API key hợp lệ nhưng gọi từ IP chưa đăng ký, HOẶC chưa được cấp quyền gọi báo cáo này | Liên hệ IT BRGMART xác nhận IP/quyền |
| `400` | `fields` chứa tên cột không tồn tại, `maDiem` không có trong phạm vi được lấy, hoặc `maDiem`/`maHang` để trống hay quá 100 mã | Đọc nội dung `error`, đối chiếu mục 3 và mục 4 |
| `503` | Tạm thời chưa đọc được danh sách siêu thị | Thử lại sau ít phút |
| `429` | Gọi quá tần suất cho phép | Thử lại sau, xem header `Retry-After` (giây) |
| `500` | Lỗi phía máy chủ BRGMART | Thử lại sau; báo IT BRGMART nếu lặp lại nhiều lần |

Mọi lỗi trả về dạng: `{ "error": "<mô tả lỗi>" }`.

## 7. Độ trễ dữ liệu

Dữ liệu tồn kho đồng bộ từ hệ thống trung tâm **mỗi 15 phút** — số liệu
trả về có độ trễ tối đa khoảng 15 phút so với thực tế tại kho, KHÔNG phải
dữ liệu real-time tuyệt đối từng giây.

## 8. Khuyến nghị tần suất gọi API

Vì dữ liệu chỉ cập nhật mỗi 15 phút, hệ thống đối tác **KHÔNG CẦN gọi dồn
dập** — khuyến nghị đồng bộ định kỳ **mỗi 15-30 phút/lần** là đủ, vừa đáp
ứng được nhu cầu dữ liệu mới nhất, vừa tránh chạm giới hạn tần suất.

---

## 9. (NỘI BỘ) Triển khai — không gửi mục này cho đối tác

**Nguồn dữ liệu**: dùng chung domain `tonkho_chitiet_sku` đã có (VIEW
`dbo.vw_TonKhoChiTietTheoSKU`, CSDL `DSMART16`, job đồng bộ "Tồn kho Chi
tiết theo SKU - Live (DSMART16)") — KHÔNG tạo nguồn mới. Xem
`bc-ton-kho-chi-tiet.md` cho phần dùng chung (VIEW gốc, job đồng bộ).
`maVach` (bản 10.50) lấy từ `dbo.SKU_DEF.BARCODE` — bảng `SKU_DEF` ĐÃ JOIN
SẴN trong VIEW (dùng chung cho `maHang`/`tenHang`), không JOIN thêm bảng
nào — đã xác nhận bằng dữ liệu thật (DBA chạy `SELECT TOP 5 * FROM
dbo.SKU_DEF`) là mã EAN-13 hợp lệ (cột `UPC_CODE` cùng bảng rỗng ở mọi
dòng mẫu nên KHÔNG dùng).

**Loại Kho (bản 14.97, quy tắc A1)**: định nghĩa báo cáo khai `excludeKhoStores`, chỉ trả mã kho ở cột `MaStkMoi` của mã Điểm đang dùng và
không phải `KHO` ở "Ánh xạ Điểm - STK_ID", cùng cách với API số lượng bán. Hệ quả:
- Mã kho đang bán mà chưa khai ở trang Ánh xạ thì không có trong API. Siêu thị mới mở hoặc đổi kho phải khai trước.
- Không đọc được danh sách siêu thị thì trả `503`. Trước đây trả mọi dòng kèm tên "(chưa khai tên)".

Triển khai: khởi động lại `hcrc-api-server`, rồi chạy `node scripts/seedTonKhoReport.js` trong thư mục `api-server/`. Chưa chạy script thì Kho vẫn
còn. Kiểm tra: gọi với `maDiem=<mã Điểm của Kho>` phải ra lỗi `400`.

**`dsMaVach` (bản 14.97)**: chỉ gồm mã vạch còn trên DSMART, xem mục "Mã vạch đã gỡ hoặc chuyển mặt hàng" ở `deploy/api/api-gia-ban-cho-doi-tac.md`.

**Các bước triển khai (theo đúng thứ tự):**

1. Chạy lại "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Tồn kho Chi tiết theo SKU (DSMART16).sql"
   trên CSDL `DSMART16` (bản 10.46 — thêm cột `NgayNhapGanNhat`; bản
   10.50 — thêm cột `MaVach` từ `SKU_DEF.BARCODE`; AN TOÀN chạy lại nhiều
   lần).
2. Chạy lại `node etl/scripts/seedTonKhoChiTietSync.js` (thư mục `etl/`)
   — cập nhật job đồng bộ, thêm cột mới vào danh sách đồng bộ.
3. Chạy `etl-db/grants.sql` trên SQL Server chứa `etl.DiemStkMapping`
   (nếu `api-server` dùng SQL Server/login KHÁC với `rp-server` — nếu
   CÙNG 1 instance đã chạy cho rp-server rồi thì bỏ qua, login
   `etl_diem_stk_reader` dùng CHUNG được).
4. Điền đủ `ETL_DIEM_STK_*` trong `.env` của `api-server` (xem
   `api-server/.env.example`) — trỏ ĐÚNG server/database chứa
   `etl.DiemStkMapping`.
5. `pm2 restart` đúng tiến trình `api-server`.
6. Chạy `node scripts/seedTonKhoReport.js` (thư mục `api-server/`) — tạo/
   cập nhật báo cáo `ton-kho` trong `api.ReportCatalog` (bản 10.50 đã
   thêm cột `maVach` vào định nghĩa báo cáo — BẮT BUỘC chạy lại script
   này sau bước 1-2, nếu không `maVach` sẽ luôn trả về `null`).
7. Vào `api-admin` → "Đối tác" → đúng đối tác cần dùng → "Báo cáo được
   gọi" → tick "Tồn kho toàn hệ thống" — mặc định KHÔNG đối tác nào gọi
   được dù có scope `reports` hợp lệ.
8. (bản 10.54, TUỲ CHỌN) Chạy lại `api-db/schema.sql` trên CSDL `HCRC_API`
   (an toàn chạy lại nhiều lần) — tạo bảng `api.ConsumerStoreAccess` nếu
   muốn dùng tính năng **giới hạn đối tác CHỈ lấy đúng 1 vài siêu thị**
   (xem mục dưới) — KHÔNG bắt buộc, báo cáo vẫn chạy bình thường (trả về
   toàn bộ siêu thị) nếu bỏ qua bước này.

### Sửa job đồng bộ sai KeepHistory — ghi đè thay vì giữ lịch sử (bản 10.61)

Job đồng bộ nguồn (`Tồn kho Chi tiết theo SKU - Live (DSMART16)`, dùng
CHUNG cho domain này — xem `bc-ton-kho-chi-tiet.md` mục 6) từng bị khai
SAI `KeepHistory = 1`, khiến mỗi lần đồng bộ SINH THÊM dòng mới thay vì
GHI ĐÈ — đây chính là nguyên nhân domain phình lên 5-11 triệu dòng (gốc
rễ của sự cố chậm bản 10.60). Đã sửa về `KeepHistory = 0` (đúng nghiệp vụ
"tồn kho tính tại thời điểm, luôn ghi đè") + dọn 1 lần lịch sử cũ đã tích
luỹ. Xem `etl/scripts/seedTonKhoChiTietSync.js` +
`etl/scripts/cleanupTonKhoChiTietHistory.js`.

### Sửa API chậm 7-16 giây/lần, có lần timeout -> 500 (bản 10.60)

Sự cố thật: đối tác gọi API báo "Failed to fetch"/HTTP 500 — soi "Lịch
sử" (api-admin) xác nhận mỗi lần gọi mất 7.5-9.6 giây (vẫn 200), có lần
15.875 giây và lỗi 500 (vượt `REQUEST_TIMEOUT_MS` 15s của
`api-server/db.js`). Nguyên nhân: domain `tonkho_chitiet_sku` giữ lịch sử
MỖI NGÀY (5-11 triệu dòng) nhưng định nghĩa báo cáo không giới hạn
`EventDate`, phải phân trang xuyên suốt toàn bộ lịch sử domain mỗi lần
gọi. Đã thêm cờ `latestEventDateOnly: true` vào định nghĩa báo cáo
`ton-kho` (`api-server/scripts/seedTonKhoReport.js`) — thu hẹp về đúng
ngày đồng bộ gần nhất (từ bản 14.85: từ ngày đã đồng bộ đủ trở đi, để
không thiếu dòng ngay sau 0 giờ), KHÔNG đổi schema CSDL. BẮT BUỘC chạy lại
`node scripts/seedTonKhoReport.js` SAU KHI `pm2 restart api-server` để cờ
này có hiệu lực (chỉ pull code + restart KHÔNG tự cập nhật
`DefinitionJson` đã lưu sẵn trong CSDL).

### Lấy sẵn link URL đầy đủ để gửi đối tác (bản 10.58)

Khai `PUBLIC_API_BASE_URL=https://<domain-thật-đối-tác-gọi-vào>` trong
`.env` của `api-server` (vd `https://api.hcrc.vidu.vn`) rồi `pm2 restart
api-server` — vào `api-admin` → **"Báo cáo"** → cột **"Endpoint gọi API
(gửi đối tác)"** sẽ hiện ĐẦY ĐỦ link (`<domain>/api/v1/reports/ton-kho/run`),
có nút **"Sao chép"** — không cần tự ghép domain bằng tay/nhớ link nữa.

### Giới hạn đối tác CHỈ lấy tồn kho của 1 vài siêu thị (bản 10.54)

Theo yêu cầu người dùng — vd đối tác thương mại điện tử chỉ cần tra tồn
kho để đặt hàng, KHÔNG nên thấy được TẤT CẢ siêu thị trong hệ thống.

Vào `api-admin` → "Đối tác" → đúng đối tác → nút **"Siêu thị được lấy"**
→ hộp thoại hiện danh sách siêu thị THẬT (tên + mã Điểm, đọc từ "Ánh xạ
Điểm - STK_ID", có ô tìm kiếm) → tick đúng các siêu thị muốn cho phép →
Lưu.

- **KHÔNG tick gì (mặc định)** = đối tác thấy **TOÀN BỘ** siêu thị — ĐÚNG
  hành vi hiện tại, không ai bị ảnh hưởng nếu không dùng tính năng này.
- **Tick ít nhất 1 siêu thị** = đối tác bị **GIỚI HẠN CHỈ CÒN ĐÚNG** các
  siêu thị đã tick — gọi API vẫn y hệt (không có tham số gì thêm), server
  tự lọc trước khi trả về, đối tác KHÔNG có cách nào xin thêm siêu thị
  khác qua tham số request.
- Giới hạn này nằm ở CSDL (`api.ConsumerStoreAccess`), KHÔNG cần deploy
  lại code mỗi khi đổi — sửa qua UI có hiệu lực ngay (tối đa 30 giây do
  cache ngắn của API, không cần restart `api-server`).

**Kiểm tra sau khi triển khai**:
```bash
curl "http://localhost:<port>/api/v1/reports/ton-kho/run?pageSize=5" \
  -H "X-API-Key: <api key thật của đối tác>"
```
Phải thấy đủ 12 cột, `tenSieuThi` hiện tên THẬT (không phải mã kho trần/
"(chưa khai tên)" — nếu hiện "(chưa khai tên)" cho MỌI dòng, kiểm tra lại
bước 3-4, xem "Hệ thống → Log" bên rp-server để biết cách chẩn đoán kiểu
lỗi tương tự nếu `api-server` cũng áp dụng cơ chế ghi log này sau).
`maVach` phải có giá trị (mã 13 số) ở các mặt hàng đã khai mã vạch trong
`SKU_DEF.BARCODE` — `null` ở mặt hàng chưa khai là bình thường.

Nếu đã dùng bước 8 (giới hạn siêu thị): gọi lại API với CÙNG key của đối
tác đã bị giới hạn — `maDiem`/`tenSieuThi` trong `rows` trả về PHẢI chỉ
nằm trong đúng danh sách đã tick, không có dòng nào ngoài phạm vi, dù
tăng `page` lên hết dữ liệu.

**Việc CÒN THIẾU, cần bổ sung sau**:
- Đơn vị tính (ĐVT): API tồn kho chưa trả. Nguồn đúng là `SKU_DEF.UNIT_DESC`
  (đã xác nhận 23/12/2026, API giá bán đang dùng từ bản 14.78).
- Endpoint "realtime" tra 1 mã tức thời (`GET /api/v1/realtime/ton-kho/{maHang}`)
  — dành riêng cho tính năng "Ghi nhận trên kệ" (PWA, quét 1 mã cần trả
  lời ngay, khác hẳn nhu cầu tải hàng loạt của đối tác ngoài) — CHƯA làm ở
  bản này, chờ xác nhận phạm vi.

### Thêm `dsMaVach` — mã vạch PHỤ (bản 10.76)

**SỬA LỖI THẬT**: màn "Ghi Nhận" (HCRC Workspace, dùng dữ liệu từ API này
để đối chiếu mã vạch quét) báo sai "không khớp" khi nhân viên quét đúng
mã vạch PHỤ của 1 mặt hàng (mặt hàng đó có nhiều hơn 1 mã vạch đăng ký
trong `dbo.BARCODE` — xác nhận bằng dữ liệu thật, vd 1 mã hàng có tới 3 mã
vạch, chỉ 1 là mã mặc định) — API "Tồn kho" trước đây chỉ có `maVach` (1
mã mặc định) nên hệ thống đối tác không có cách nào biết các mã vạch phụ
hợp lệ khác. ĐÚNG lỗi đã sửa cho API "Giá bán" ở bản 10.75 — xem
`api-gia-ban-cho-doi-tac.md` mục 9 để hiểu nguồn gốc `dbo.BARCODE`/domain
`mavach_mahang`.

**Nguồn dữ liệu**: dùng chung domain `mavach_mahang` ĐÃ CÓ SẴN (VIEW
`dbo.vw_MaVachTheoSKU`, CSDL `DSMART16`, job đồng bộ "Mã vạch theo SKU -
Live (DSMART16)") — xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW
Mã vạch theo SKU (DSMART16).sql" + `etl/scripts/seedMaVachSync.js`. KHÔNG
tạo VIEW/job đồng bộ mới cho báo cáo này — tái dùng NGUYÊN domain đã dựng
cho API "Giá bán".

**Các bước triển khai (theo đúng thứ tự)**:
1. Đảm bảo domain `mavach_mahang` đã có dữ liệu — nếu CHƯA triển khai API
   "Giá bán" (bản 10.75) trên server này, làm theo mục 9 của
   `api-gia-ban-cho-doi-tac.md` TRƯỚC (tạo VIEW `vw_MaVachTheoSKU` +
   chạy `node etl/scripts/seedMaVachSync.js`). Nếu ĐÃ làm rồi (đang dùng
   API "Giá bán"), bỏ qua bước này — domain đã có sẵn, dùng lại luôn.
2. `pm2 restart` đúng tiến trình `api-server` (nạp code mới:
   `lib/barcodeLookup.js:loadAltBarcodesBySku()` +
   `routes/v1/reports.js:definition.attachAltBarcodes`).
3. Chạy `node scripts/seedTonKhoReport.js` (thư mục `api-server/`) — cập
   nhật định nghĩa báo cáo `ton-kho`, thêm cột `dsMaVach` + cờ
   `attachAltBarcodes`. BẮT BUỘC chạy lại script này sau bước 2, nếu
   không `dsMaVach` sẽ không xuất hiện trong response.

**Kiểm tra sau khi triển khai**:
```bash
curl "http://localhost:<port>/api/v1/reports/ton-kho/run?pageSize=5" \
  -H "X-API-Key: <api key thật>"
```
Mỗi dòng phải có thêm trường `dsMaVach` (mảng). Lấy 1 mã hàng đã biết có
NHIỀU mã vạch (vd dùng chính mã hàng đã test ở `api-gia-ban-cho-doi-tac.md`,
290926750000/G7 Cà phê 3in1) — lọc `fields=maHang,maVach,dsMaVach` rồi đối
chiếu: `dsMaVach` phải chứa ĐỦ cả 3 mã vạch (8935024122310, 8935024123096,
8935024912607), không chỉ 1 mã mặc định trong `maVach`.

Sau khi xác nhận đúng, gửi phần cập nhật mục 4 ở trên (trường `dsMaVach`
mới) cho đối tác/đội HCRC Workspace để họ sửa lại logic đối chiếu mã vạch
ở màn "Ghi Nhận" — chuyển từ so khớp với `maVach` sang so khớp với BẤT KỲ
phần tử nào trong `dsMaVach`.
