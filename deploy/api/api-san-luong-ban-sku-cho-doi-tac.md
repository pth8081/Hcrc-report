# Tài liệu API — Số lượng bán theo mã hàng (dành cho đối tác "HCRC Workspace")

Phiên bản: 1.3 · Ngày phát hành: 24/12/2026 (bản 1.0: 18/12/2026)
Liên hệ kỹ thuật: đội IT BRGMART

> **Thay đổi ở bản 1.3** (code đang chạy không bắt buộc phải sửa)
> - Thêm trường `capNhatLuc`: số bán hôm nay tính tới lúc nào (xem mục 4). Nên hiện lên màn hình.
> - Mã đã bán rồi bị huỷ hết giao dịch nay trả về dòng có `soLuongBan` = `0`. Trước đây vẫn còn số cũ.
> - Khuyến nghị lấy lại cả **2 ngày trước**, không chỉ hôm nay (xem mục 7), vì có hoá đơn về trung tâm muộn.
>
> **Thay đổi ở bản 1.2** (code đang chạy không bắt buộc phải sửa)
> - Thêm 2 bộ lọc `maDiem` và `maHang`: chỉ lấy đúng siêu thị, đúng mã hàng cần xem, không phải tải cả ngày về.
> - Trước bản này, `maDiem`/`maHang` bị bỏ qua và API vẫn trả mọi dòng.
>
> **Thay đổi ở bản 1.1**
> - Truyền ngày bằng `from`/`to` (dễ viết hơn). Cách cũ `eventDate[from]`/`eventDate[to]` vẫn dùng được.
> - Bắt buộc có ngày bắt đầu, mỗi lần gọi tối đa **31 ngày**. Ngày viết sai trả lỗi `400` nói rõ lý do.
> - Có thêm `totalRows` để biết tổng số dòng cần lấy.
> - `ngay` trả đúng dạng `YYYY-MM-DD` (bản 1.0 trả `2026-12-17T00:00:00.000Z`).
> - Thứ tự: ngày cũ trước, ngày mới sau (bản 1.0 ngược lại).
> - Sửa lỗi `maDiem` trả `null` khi dùng `fields` mà không xin kèm `maKho`.
> - Ngày bán trước khi siêu thị đổi mã kho nay cũng được trả về (đúng `maDiem` hiện tại).
> - Sửa lỗi gọi nhiều ngày bị `500` do quá thời gian, và lỗi trả 2 dòng cho cùng mã hàng, siêu thị, ngày ở
>   các tháng đã qua. **Nếu đã lưu số liệu các tháng trước từ bản 1.0, nên lấy lại.**

## 1. Tổng quan

API này trả về **số lượng bán** của từng **mã sản phẩm**, theo **từng
ngày**, theo **từng siêu thị** — khác hẳn API "Tồn kho" (snapshot 1 thời
điểm), đây là dữ liệu **THEO THỜI GIAN**, bên gọi tự chọn khoảng ngày cần
lấy qua bộ lọc (mục 3).

Dữ liệu **CHỈ gồm Mart/Minimart (siêu thị bán lẻ thật)** — **Kho đã được
loại trừ hoàn toàn** khỏi API này (Kho không phải điểm bán lẻ, không có
khái niệm "bán hàng" theo đúng nghĩa).

## 2. Xác thực

Gọi API kèm header:

```
X-API-Key: <api key được cấp>
```

API key do BRGMART cấp riêng cho "HCRC Workspace" — liên hệ đội IT
BRGMART nếu chưa có hoặc cần cấp lại. Mỗi API key có:
- **Giới hạn IP** — chỉ gọi được từ (các) địa chỉ IP đã đăng ký trước.
- **Giới hạn tần suất** — số lượt gọi tối đa/phút.

## 3. Endpoint

```
GET /api/v1/reports/san-luong-ban-sku/run
```

**Tham số (query string):**

| Tham số | Bắt buộc | Mô tả |
|---|---|---|
| `from` | **Có** | Ngày bắt đầu, định dạng `YYYY-MM-DD` |
| `to` | Không | Ngày kết thúc, định dạng `YYYY-MM-DD`. Bỏ trống = hôm nay |
| `maDiem` | Không | Chỉ lấy các siêu thị này. Nhiều mã thì cách nhau bằng dấu phẩy: `maDiem=001,004`. Tối đa 100 mã |
| `maHang` | Không | Chỉ lấy các mã sản phẩm này (mã 10 số). Nhiều mã thì cách nhau bằng dấu phẩy. Tối đa 100 mã |
| `page` | Không | Trang kết quả, mặc định `1` |
| `pageSize` | Không | Số dòng/trang, mặc định `200`, **tối đa `1000`** |
| `fields` | Không | Chỉ lấy đúng các cột cần (phân cách bởi dấu phẩy, vd `fields=maHang,ngay,soLuongBan`) — không truyền thì nhận đủ mọi cột |

- **Khuyến nghị lấy từng ngày một** (`from` và `to` cùng ngày), hết các trang của ngày này rồi mới sang
  ngày khác. Như vậy số liệu không bị sót khi hệ thống đồng bộ thêm dữ liệu đúng lúc đang lấy.
- **Màn hình của 1 siêu thị**: gọi với `maDiem` của siêu thị đó, 1 lần gọi cho cả danh sách mã. Không gọi riêng từng mã
  hàng, sẽ chạm giới hạn tần suất.
- **Mã không có dòng nào trong kết quả = chưa bán trong ngày đó**, hiện là 0, giống như dòng có `soLuongBan` = `0`. Mã hàng gõ sai cũng không có dòng, API không
  báo lỗi. `maDiem` sai hoặc ngoài phạm vi được cấp thì trả lỗi `400`.
- `totalRows` tính theo đúng bộ lọc đang dùng.
- Mỗi lần gọi tối đa **31 ngày**. Cần dài hơn thì chia thành nhiều lần gọi.
- Cách viết cũ `eventDate[from]`/`eventDate[to]` vẫn dùng được. Khi gọi bằng `curl` phải thêm `-g`,
  nếu không `curl` báo lỗi "bad range in URL" và không gửi yêu cầu.

⚠️ **BẮT BUỘC đọc kỹ — có phân trang**: mỗi dòng = 1 mã hàng tại 1 siêu thị trong 1 ngày, nên 1 ngày
có thể tới **hàng chục nghìn dòng**. 1 lần gọi KHÔNG trả hết. Hệ thống gọi API cần **gọi lặp lại, tăng
dần `page`**, cho tới khi số dòng trả về **ít hơn `pageSize`**. `totalRows` chỉ để ước lượng, không dùng làm
điều kiện dừng vì số dòng hôm nay còn tăng.

Dữ liệu sắp xếp từ ngày cũ tới ngày mới, nên hôm nay luôn ở các trang cuối.

## 4. Cấu trúc phản hồi

```json
{
  "reportId": "san-luong-ban-sku",
  "page": 1,
  "pageSize": 200,
  "totalRows": 48210,
  "capNhatLuc": "2026-12-24T03:15:04.512Z",
  "columns": [
    { "key": "maHang", "label": "Mã sản phẩm" },
    { "key": "tenHang", "label": "Tên sản phẩm" },
    { "key": "maNganhHang", "label": "Mã ngành hàng" },
    { "key": "tenNganhHang", "label": "Tên ngành hàng" },
    { "key": "maKho", "label": "Mã kho (thô)" },
    { "key": "maDiem", "label": "Mã Điểm (siêu thị)" },
    { "key": "tenSieuThi", "label": "Tên siêu thị" },
    { "key": "ngay", "label": "Ngày" },
    { "key": "soLuongBan", "label": "Số lượng bán" }
  ],
  "rows": [
    {
      "maHang": "2003330491",
      "tenHang": "Sữa tươi TH True Milk 1L",
      "maNganhHang": "DEP012",
      "tenNganhHang": "Sữa & Đồ uống",
      "maKho": "10011",
      "maDiem": "001",
      "tenSieuThi": "ST 120 Hàng Trống",
      "ngay": "2026-12-17",
      "soLuongBan": 24
    },
    {
      "maHang": "2003290553",
      "tenHang": "Dầu ăn Simply 1L",
      "maNganhHang": "DEP007",
      "tenNganhHang": "Đồ khô & Gia vị",
      "maKho": "10041",
      "maDiem": "004",
      "tenSieuThi": "ST Hải Phòng",
      "ngay": "2026-12-17",
      "soLuongBan": 9
    }
  ]
}
```

### Mô tả từng trường

`totalRows` là tổng số dòng của cả khoảng ngày (không phải của trang này), cập nhật chậm tối đa 5 phút.

`capNhatLuc` là thời điểm hệ thống đọc số bán hôm nay từ hệ thống bán hàng, **giờ UTC** (cộng 7 giờ ra giờ Việt Nam: ví dụ trên là
10:15). Bán sau thời điểm này thì chưa có trong kết quả. Có thể là `null` nếu chưa xác định được.

| Trường | Kiểu | Mô tả |
|---|---|---|
| `maHang` | chuỗi (10 chữ số) | Mã sản phẩm (SKU nội bộ) — **dùng làm mã định danh chính** |
| `tenHang` | chuỗi | Tên sản phẩm |
| `maNganhHang` | chuỗi | Mã ngành hàng |
| `tenNganhHang` | chuỗi | Tên ngành hàng |
| `maKho` | chuỗi | Mã kho vật lý — có thể đổi theo thời gian, KHÔNG dùng làm khoá cố định (xem lưu ý dưới) |
| `maDiem` | chuỗi | **Mã Điểm** — mã định danh SIÊU THỊ, ỔN ĐỊNH lâu dài — **khuyến nghị dùng trường này làm khoá chính** khi lưu trữ/đối chiếu dữ liệu phía đối tác |
| `tenSieuThi` | chuỗi | Tên siêu thị CHUẨN (đã dịch sẵn) |
| `ngay` | chuỗi (YYYY-MM-DD) | Ngày phát sinh số liệu bán hàng |
| `soLuongBan` | số | **Tổng số lượng đã bán** đúng mã hàng đó, tại đúng siêu thị đó, trong đúng ngày đó — gồm **CẢ bán lẻ lẫn bán buôn**, **ĐÃ TRỪ** số lượng hàng bị trả lại trong ngày đó (số có thể ÂM nếu ngày đó trả hàng nhiều hơn bán mới, hiếm gặp). Bằng `0` là không có số bán trong ngày, ví dụ giao dịch đã huỷ hoặc trả lại hết |

> **Về `maKho` vs `maDiem`**: giống API "Tồn kho" — 1 siêu thị có thể có
> nhiều mã kho vật lý, và mã kho có thể đổi theo thời gian. `maDiem` là
> mã siêu thị KHÔNG ĐỔI — dùng trường này nếu cần lưu trữ/liên kết dữ
> liệu lâu dài theo siêu thị.

> **Về `soLuongBan`**: đây là số lượng **TỔNG** (bán lẻ + bán buôn). Nếu
> cần CHỈ số lượng bán lẻ (không gồm bán buôn), liên hệ IT BRGMART — có
> thể bổ sung cột riêng khi cần (hiện API chưa trả cột này).

> **Về Kho**: dữ liệu Kho (kho trung tâm, kho trung chuyển...) đã được
> LOẠI TRỪ HOÀN TOÀN khỏi API này — mọi dòng trả về đều là Mart/Minimart
> thật. Nếu tạm thời không xác định được danh sách siêu thị (sự cố kết nối
> nội bộ phía BRGMART), API trả lỗi `503` — thử lại sau ít phút.

## 5. Ví dụ gọi API

```bash
curl "https://api.brgmart.vn/api/v1/reports/san-luong-ban-sku/run?from=2026-12-01&to=2026-12-18&page=1&pageSize=1000" \
  -H "X-API-Key: <api key được cấp>"
```

Số bán hôm nay của 1 siêu thị:

```bash
curl "https://api.brgmart.vn/api/v1/reports/san-luong-ban-sku/run?from=2026-12-22&to=2026-12-22&maDiem=001&pageSize=1000" \
  -H "X-API-Key: <api key được cấp>"
```

Vài mã hàng tại 1 siêu thị:

```bash
curl "https://api.brgmart.vn/api/v1/reports/san-luong-ban-sku/run?from=2026-12-22&to=2026-12-22&maDiem=001&maHang=2005273008,2003330491" \
  -H "X-API-Key: <api key được cấp>"
```

Chỉ lấy đúng cột cần:

```bash
curl "https://api.brgmart.vn/api/v1/reports/san-luong-ban-sku/run?from=2026-12-01&to=2026-12-18&fields=maHang,ngay,maDiem,soLuongBan&pageSize=1000" \
  -H "X-API-Key: <api key được cấp>"
```

## 6. Mã lỗi

| Mã | Ý nghĩa | Xử lý |
|---|---|---|
| `401` | Thiếu/sai `X-API-Key` | Kiểm tra lại header |
| `403` | API key hợp lệ nhưng gọi từ IP chưa đăng ký, HOẶC chưa được cấp quyền gọi báo cáo này, HOẶC API key bị giới hạn ở siêu thị không có trong báo cáo | Liên hệ IT BRGMART xác nhận IP/quyền |
| `400` | Thiếu/sai ngày, khoảng ngày quá 31 ngày, `fields` chứa tên cột không tồn tại, `maDiem` không có trong phạm vi được lấy, hoặc `maDiem`/`maHang` để trống hay quá 100 mã | Đọc nội dung `error`, đối chiếu mục 3 và mục 4 |
| `429` | Gọi quá tần suất cho phép | Thử lại sau, xem header `Retry-After` (giây) |
| `503` | Tạm thời chưa đọc được danh sách siêu thị | Thử lại sau ít phút |
| `500` | Lỗi phía máy chủ BRGMART | Thử lại sau; báo IT BRGMART nếu lặp lại nhiều lần |

Mọi lỗi trả về dạng: `{ "error": "<mô tả lỗi>" }`.

## 7. Độ trễ dữ liệu

- **Hôm nay**: cập nhật khoảng **15 phút/lần**, còn tăng tới hết ngày. Xem `capNhatLuc` để biết số tính tới lúc nào.
- **Hôm qua**: vẫn cập nhật khoảng 15 phút/lần, vì có hoá đơn cuối ngày về trung tâm muộn.
- **Các ngày trước đó** (trong 7 ngày, cùng tháng): đối chiếu lại khoảng 1 giờ/lần, hiếm khi đổi. Các ngày của tháng trước đối chiếu 1 lần/đêm.

Vì vậy mỗi lần đồng bộ nên lấy **hôm nay và 2 ngày trước**, rồi **ghi đè** số đã lưu theo `maHang` + `maDiem` + `maKho` + `ngay`. Không cộng dồn.

## 8. Khuyến nghị tần suất gọi API

- Đối chiếu cuối ngày: **1 lần/ngày** vào đầu giờ sáng, lấy lại 3 ngày gần nhất.
- Hiện số trong ngày: không gọi dày hơn **15 phút/lần** cho cùng 1 bộ lọc, vì số chưa có gì mới.

---

## 9. (NỘI BỘ) Triển khai — không gửi mục này cho đối tác

**Cách đọc dữ liệu (bản 14.63)** — `definition.dailyByStore`, xem `api-server/lib/dailyStoreReport.js`:
- Lọc `maDiem`/`maHang` (bản 14.68): `api-server/lib/codeFilters.js`, dùng chung với "ton-kho", không cần khai trong
  DefinitionJson. Lọc `maHang` đi qua index `IX_ReportFacts_MaHangHienThi`.
- Đồng bộ (bản 14.90): `etl/lib/salesDayReconcile.js` đối soát từng ngày với DSMART, xem `bc-doanh-thu-sku-nganhhang.md` mục 2.1.
  `capNhatLuc` đọc từ dòng mốc `ngay_dong_bo_du` trong `dwh.ReportFacts`.
- Đếm số dòng từng ngày (nhớ 5 phút), rồi mỗi trang chỉ đọc đúng ngày chứa trang đó.
- Domain có 2 job cùng ghi (Live và Lịch sử). Cùng mã hàng + siêu thị + ngày mà có 2 dòng thì lấy dòng
  đồng bộ mới nhất (`SyncedAt`), giống báo cáo nội bộ "theo mã hàng".
- Mã kho được phép = mã kho (hiện tại và cũ) của siêu thị không phải Kho, giao với "Siêu thị được lấy" của đối tác
  (`api.ConsumerStoreAccess`). Đối tác dùng chung API key với "ton-kho" thì giới hạn siêu thị đang đặt
  cho "ton-kho" cũng áp dụng ở đây.
- Đối tác báo không có số: xem mã trả về ở api-admin → "Lịch sử" trước (`200`, `400`, `403`, `500`, `503`).

**Nguồn dữ liệu**: dùng chung domain `doanhthu_sku_nganhhang` ĐÃ CÓ SẴN
(VIEW + job đồng bộ "Doanh thu theo Mã hàng-Ngành hàng - Live/Lịch sử
(DSMART16)", xem `bc-doanh-thu-sku-nganhhang.md`) — KHÔNG tạo nguồn mới.
`soLuongBan` = measure `SoLuongBan` đã có sẵn trong domain này.

**LOẠI TRỪ Kho** (bản 14.24, theo CLAUDE.md "Mọi báo cáo TRỪ Báo cáo
tổng hợp doanh thu siêu thị PHẢI LOẠI TRỪ Kho") — thêm cơ chế MỚI
`definition.excludeKhoStores` ở `lib/reportEngine.js`/`routes/v1/reports.js`
(trước bản này, api-server CHƯA có báo cáo nào cần loại Kho — "ton-kho"/
"gia-ban" đọc domain riêng vốn không lẫn Kho). Xem
`lib/diemStkMapping.js:buildNonKhoStkIdList()`.

⚠️ **Phụ thuộc hoàn toàn vào `etl.DiemStkMapping.LoaiChuoi` được khai
ĐÚNG** (mirror đúng giới hạn đã biết ở `top200SaleRunner.js`/
`forecastPostCore.js`) — KHÔNG có cơ chế tự động dò "đây là Kho" nào
khác. Khi thêm 1 mã Điểm MỚI là Kho vào "Ánh xạ Điểm - STK_ID", BẮT BUỘC
gán `LoaiChuoi = 'KHO'` ngay — bỏ sót sẽ khiến mã Điểm đó LỌT vào API này
(trái với cam kết ở mục 1 tài liệu gửi đối tác).

**Các bước triển khai (theo đúng thứ tự):**

1. `cd /opt/Hcrc-report && git pull origin main`
2. Chạy `etl-db/grants.sql` trên SQL Server chứa `etl.DiemStkMapping`
   (nếu `api-server` dùng login KHÁC `rp-server` — bỏ qua nếu CÙNG 1
   instance đã chạy cho "ton-kho"/"gia-ban" rồi).
3. `pm2 restart` đúng tiến trình `api-server`.
4. `cd api-server && node scripts/seedSanLuongBanReport.js` — tạo báo
   cáo `san-luong-ban-sku` trong `api.ReportCatalog`.
5. Vào `api-admin` → "Đối tác" → ĐÚNG đối tác đang dùng cho "HCRC
   Workspace" (bản 14.28, xác nhận THẬT trên production: tên hiển thị
   trong `api-admin` là **"Tồn kho"**, KHÔNG phải "HCRC Workspace" —
   consumer này đã dùng chung 1 API key cho CẢ "ton-kho" lẫn "gia-ban"
   từ trước, nay dùng tiếp cho API này, KHÔNG tạo đối tác mới) → nút
   "Báo cáo được gọi" → tick "Số lượng bán theo mã hàng"
   (`san-luong-ban-sku`) — mặc định KHÔNG đối tác nào gọi được, kể cả
   có scope "reports" hợp lệ.
6. Kiểm tra:
   ```
   GET /api/v1/reports/san-luong-ban-sku/run?from=2026-12-01&to=2026-12-18&pageSize=5
   ```
   kèm header `X-API-Key` đúng của consumer "Tồn kho" — đối chiếu vài dòng
   kết quả với số liệu thật trên rp-user (báo cáo nội bộ "Top 200 Sale"/
   domain `doanhthu_sku_nganhhang`), xác nhận KHÔNG có dòng nào thuộc
   Kho (tra `maDiem` trả về qua "Ánh xạ Điểm - STK_ID", xác nhận
   `LoaiChuoi` khác `KHO`).
