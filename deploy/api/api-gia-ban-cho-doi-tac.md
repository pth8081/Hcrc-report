# Tài liệu API — Giá bán theo mã hàng (dành cho đối tác)

Phiên bản: 1.6 · Ngày phát hành: 25/12/2026 (bản 1.5: 23/12/2026)
Liên hệ kỹ thuật: đội IT BRGMART

> **Thay đổi ở bản 1.6** (cần xem lại cách xử lý lỗi, xem mục 6)
> - Quét mã vạch đã chuyển sang mặt hàng khác nay ra đúng giá của mặt hàng mới. Mã vạch đã gỡ thì trả `404`.
> - Mã lỗi **mới `409`**: mã vạch đang khai cho nhiều mặt hàng có giá khác nhau, không xác định được giá.
> - Mặt hàng chưa khai giá (giá 0 đồng) nay trả `404`. Trước đây trả `200` với `giaApDung` = 0.
> - Mã lỗi `503` khi tạm thời chưa đọc được danh sách siêu thị. Trước đây trả nhầm `404`.
> - Ứng dụng phải coi mọi mã khác `200` là "chưa có giá": không cho bán, không tính 0 đồng.

## 1. Tổng quan

API này tra **giá bán hiện tại** (giá thường + giá khuyến mại nếu đang áp
dụng) của **1 mã hàng cụ thể tại 1 siêu thị cụ thể** — dùng cho ứng dụng
quét mã khi khách tự thanh toán (vd BRG Scan and Checkout) hoặc bất kỳ app
nào cần tra giá theo từng mã hàng.

Khác hẳn API "Tồn kho toàn hệ thống" (`ton-kho`, tải TRỌN GÓI toàn bộ danh
mục rồi phân trang) — API này **tra ĐÚNG 1 mã hàng mỗi lần gọi**, trả lời
NHANH, hợp usage "quét tới đâu, hỏi giá tới đó", không cần tải/cache trước
cả danh mục hàng chục nghìn mã.

Giá thường và giá khuyến mại đồng bộ từ hệ thống quản lý giá trung tâm mỗi 15 phút. Mã hàng mới khai giá có thể
chậm tối đa khoảng 1 giờ. Tên hàng, mã vạch, mã hàng, đơn vị tính sửa ở hệ thống trung tâm cũng được cập nhật trong khoảng 1 giờ.

## 2. Xác thực

Gọi API kèm header:
```
X-API-Key: <api key được cấp>
```
(hoặc OAuth2/HMAC nếu đối tác được cấp theo cách đó — xem tài liệu chung).

## 3. Endpoint

```
GET /api/v1/reports/gia-ban/run?maHang=<mã hàng>&maDiem=<mã Điểm>
GET /api/v1/reports/gia-ban/run?maVach=<mã vạch>&maDiem=<mã Điểm>
```

**Tham số:**

| Tham số | Bắt buộc? | Mô tả |
|---|---|---|
| `maDiem` | BẮT BUỘC | Mã Điểm (siêu thị) — giống `maDiem` ở API Tồn kho |
| `maHang` | 1 trong 2 | Mã mặt hàng (SKU nội bộ, 10 chữ số — giống `maHang` ở API Tồn kho) |
| `maVach` | 1 trong 2 | Mã vạch THẬT in trên sản phẩm (EAN-13) — dùng khi app quét mã vạch ở quầy, KHÔNG có sẵn mã nội bộ |

Gửi `maDiem` + ÍT NHẤT 1 trong 2 (`maHang` hoặc `maVach`) — gửi cả 2 thì
ưu tiên `maHang`. Thiếu `maDiem`, hoặc thiếu cả `maHang` lẫn `maVach` →
lỗi `400`.

> **Không chắc giá trị đang có trong tay là mã hàng hay mã vạch?** Không
> sao — gửi lên bằng tham số NÀO CŨNG ĐƯỢC, API tự nhận diện: nếu gửi dưới
> `maVach` mà giá trị đó hoá ra lại là mã hàng (không phải mã vạch đã đăng
> ký), hệ thống tự thử lại coi nó như `maHang` trước khi báo lỗi — chỉ cần
> gửi đúng GIÁ TRỊ, không cần tự phân biệt loại mã (bản 10.77).

## 4. Cấu trúc phản hồi

**Khác API Tồn kho** — API này trả **TRỰC TIẾP 1 object** (không có
`rows`/phân trang, vì luôn đúng 1 kết quả):

```json
{
  "reportId": "gia-ban",
  "maHang": "2003330491",
  "tenHang": "Sữa tươi TH True Milk 1L",
  "maVach": "8934696001589",
  "dsMaVach": ["8934696001589", "8934696001596"],
  "donViTinh": "Hộp",
  "giaThuong": 24000,
  "giaKhuyenMai": 21500,
  "coKhuyenMai": 1,
  "giaApDung": 21500,
  "capNhatLuc": "2026-11-10T09:00:18.000Z"
}
```

### Mô tả từng trường

| Trường | Kiểu | Mô tả |
|---|---|---|
| `maHang` | chuỗi | Mã mặt hàng (đúng mã đã gửi lên) |
| `tenHang` | chuỗi | Tên mặt hàng |
| `maVach` | chuỗi hoặc `null` | Mã vạch MẶC ĐỊNH (EAN-13) — `null` nếu chưa khai |
| `dsMaVach` | mảng chuỗi (có thể rỗng `[]`) | **TOÀN BỘ** mã vạch đã đăng ký của mặt hàng này (gồm cả `maVach`) — 1 mặt hàng có thể có NHIỀU mã vạch. Nếu hệ thống đối tác tự lưu/đối chiếu mã vạch phía mình, dùng `dsMaVach` (không chỉ `maVach`) để tránh bỏ sót mã vạch phụ hợp lệ (bản 10.78) |
| `donViTinh` | chuỗi hoặc `null` | Đơn vị tính của giá, ví dụ `Hộp`, `Gói`, `Chai`, `Kg`. Mọi giá trong API là giá của **1 đơn vị** này; hàng cân thì là giá 1 kg. `null` nếu mã hàng chưa khai đơn vị |
| `giaThuong` | số | Giá bán thường (chưa áp khuyến mại). Bằng `0` khi mặt hàng chưa khai giá thường nhưng đang có khuyến mại, khi đó vẫn tính tiền theo `giaApDung` |
| `giaKhuyenMai` | số hoặc `null` | Giá SAU khi áp khuyến mại đang hiệu lực tại đúng siêu thị này. Có nhiều khuyến mại cùng lúc (cả vùng, riêng siêu thị) thì là giá thấp nhất, giống quầy thu ngân. `null` nếu không có khuyến mại nào |
| `coKhuyenMai` | số | `1` nếu `giaKhuyenMai` đang có giá trị, `0` nếu không. Là số, không phải `true`/`false` |
| `giaApDung` | số | **Giá để tính tiền cho khách**: có giá khuyến mại thì là giá khuyến mại, không có thì là giá thường. Luôn lớn hơn 0. Đối tác chỉ cần đọc trường này |
| `capNhatLuc` | chuỗi ISO 8601 (giờ UTC, cộng 7 giờ ra giờ Việt Nam) | Lần gần nhất BRGMART ghi nhận **giá của đúng mã này tại siêu thị này thay đổi**, gồm cả lúc khuyến mại bắt đầu hoặc kết thúc. Giá không đổi thì mốc này giữ nguyên (kể cả khi chỉ đổi tên hàng, mã vạch hoặc đơn vị tính), nên 1 mã có mốc cũ không có nghĩa là giá sai. Muốn biết hệ thống giá còn chạy không thì xem mốc **mới nhất trong nhiều mã**: phải là hôm nay hoặc hôm qua |

> Khuyến mại chỉ có khi mua đủ số lượng (ví dụ mua từ 30 sản phẩm) không nằm trong API này: `giaApDung` là giá khi mua lẻ.
>
> **Giá cuối cùng để tính tiền cho khách là `giaApDung`.** KHÔNG dùng `giaThuong` để tính tiền, vì đó là giá chưa trừ
> khuyến mại. Nên gọi API ngay lúc quét mã. App lưu sẵn giá trên máy sẽ hiện giá cũ khi khuyến mại bắt đầu hoặc kết thúc
> (giá đồng bộ 15 phút một lần), nên chỉ dùng giá lưu sẵn khi mất mạng.

## 5. Ví dụ gọi API

```bash
curl "https://api.brgmart.vn/api/v1/reports/gia-ban/run?maHang=2003330491&maDiem=001" \
  -H "X-API-Key: <api key được cấp>"

# Hoặc tra bằng mã vạch quét được ở quầy:
curl "https://api.brgmart.vn/api/v1/reports/gia-ban/run?maVach=8934696001589&maDiem=001" \
  -H "X-API-Key: <api key được cấp>"
```

## 6. Mã lỗi

| Mã | Ý nghĩa | Xử lý |
|---|---|---|
| `400` | Thiếu `maDiem`, hoặc thiếu cả `maHang` lẫn `maVach` | Kiểm tra lại tham số |
| `401` | Thiếu/sai `X-API-Key` | Kiểm tra lại header |
| `403` | API key hợp lệ nhưng chưa được cấp quyền gọi báo cáo này | Liên hệ IT BRGMART xác nhận quyền |
| `404` | Không tìm thấy mã Điểm, không xác định được vùng giá cho siêu thị đó, mã vạch đã gỡ, hoặc mã hàng chưa có giá (kể cả khai giá 0 đồng) | Kiểm tra lại `maHang`/`maDiem`; báo thu ngân mã này chưa có giá |
| `409` | Mã vạch đang khai cho nhiều mặt hàng có giá khác nhau. Nội dung `error` ghi rõ các mã hàng | Tra lại bằng `maHang`, hoặc gọi nhân viên; báo IT BRGMART sửa mã vạch. Gọi lại ngay không có tác dụng |
| `429` | Gọi quá tần suất cho phép | Thử lại sau, xem header `Retry-After` |
| `503` | Tạm thời chưa đọc được danh sách siêu thị | Thử lại sau ít phút |
| `500` | Lỗi phía máy chủ BRGMART | Thử lại sau; báo IT BRGMART nếu lặp lại nhiều lần |

---

## 7. (NỘI BỘ) Triển khai — không gửi mục này cho đối tác

**Nguồn dữ liệu** (đã xác nhận bằng dữ liệu thật trên DSMART16, không
đoán):
- **Giá khuyến mại (bản 14.77)** lấy từ bảng chương trình khuyến mại `dbo.RDISCINF`, qua VIEW `dbo.vw_KhuyenMaiTheoGia`, domain
  `khuyenmai_gia`. Lý do: bảng giá trung tâm `RTPRICE` chỉ được ghi khuyến mại cho vùng 000 và 002; ngày 23/12/2026 thiếu toàn bộ
  khuyến mại của vùng 001, 200, 201 và hầu hết khuyến mại riêng siêu thị. Cách tính, đã so với 12.038 dòng bán thật ngày 22 và
  23/12/2026 (khớp 96,5%, phần còn lại chủ yếu là mua nhiều hoặc giảm thêm trên hoá đơn):
  1. Lấy chương trình loại `CHG_TYPE = '03'` đang bật, `CHG_VALUE` là giá bán mới. Áp dụng từ 0 giờ `FR_DATE` tới hết ngày
     `TO_DATE`, giờ Việt Nam.
  2. Áp dụng cho siêu thị nếu `NODE_ID` trống và trùng vùng giá, hoặc `NODE_ID` bằng **mã điểm** của siêu thị.
  3. Bỏ chương trình có điều kiện (`SOLD_QTY > 1`: phải mua đủ số lượng; số tiền, thẻ, giờ, thứ): mua lẻ quầy vẫn thu giá thường.
  4. Nhiều chương trình thì lấy **giá thấp nhất**. Giá khuyến mại không thấp hơn giá thường thì coi như không có.
  5. Loại `05` (25 dòng) quầy vẫn thu giá thường. Loại `01` (4 dòng) chưa có lượt bán để đối chiếu nên trả giá thường.

  Job giá đọc lại toàn bộ VIEW mỗi 15 phút (`etl/lib/khuyenMaiGiaSync.js`), xoá chương trình đã tắt hoặc xoá ở DSMART. API chọn giá
  ở `api-server/lib/promoPriceLookup.js`. DWH chưa có chương trình nào thì API dùng tạm giá khuyến mại ở `RTPRICE`.
- `dbo.RTPRICE` — bảng giá, khoá theo `(ZONE_CODE, SKU_ID)`. Cột
  `RTPRICE` = giá thường. Cột `DISC_CODE`/`DISC_RTPR` — khi `DISC_CODE`
  khác rỗng, `DISC_RTPR` là giá ĐÃ TÍNH SẴN sau khuyến mại đang hiệu lực
  (DSMART tự cập nhật liên tục trong ngày, nhiều khả năng qua stored
  procedure có sẵn `spK_PriceSync`). Từ bản 14.77 chỉ dùng làm dự phòng, xem gạch đầu dòng trên.
- Giá áp theo VÙNG (`ZONE_CODE`), KHÔNG áp riêng từng siêu thị — mỗi mã
  kho thuộc đúng 1 vùng qua `dbo.STOCK.ZONE_CODE`.
- **Chọn vùng giá (bản 14.76)**: 1 mã Điểm có nhiều kho, mỗi kho có vùng giá riêng. API chỉ lấy vùng của **kho bán hàng** (mã kho
  bắt đầu bằng `1`), không lấy vùng của kho phụ như kho chế biến (mã bắt đầu bằng `2`). Điểm không có kho bán hàng nào thì
  mới dùng kho phụ. Có nhiều kho bán hàng thì lấy kho khai trước ở
  "Ánh xạ Điểm - STK_ID" có vùng giá. Không kho bán hàng nào khai vùng giá, hoặc mã hàng không có giá ở vùng đó, thì API
  báo lỗi `404`, không trả giá của vùng khác. Trước đó API gộp
  mọi vùng rồi lấy đại 1 dòng nên có thể trả giá thường cho hàng đang khuyến mại. Code: `api-server/lib/zoneLookup.js`.
- **`giaApDung`**: `giaKhuyenMai` nếu lớn hơn 0, ngược lại `giaThuong`.
- **Giá thường bằng 0 (bản 14.97)** là chưa khai giá: không có khuyến mại thì trả `404` như mã không có giá. Đang có khuyến mại thì vẫn trả
  giá khuyến mại (quy tắc A9), `giaThuong` giữ `0`.
- VIEW gộp: `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Giá bán theo SKU (DSMART16).sql` (tạo
  `dbo.vw_GiaBanTheoSKU`, nối `RTPRICE` + `SKU_DEF`).
- `dbo.BARCODE` (bản 10.75) — 1 mã hàng CÓ THỂ có NHIỀU mã vạch (cột
  `ISDEFAULT` đánh dấu mã mặc định, trùng `SKU_DEF.BARCODE`) — API tra
  theo `maVach` PHẢI dịch qua domain riêng `mavach_mahang` (xem VIEW
  `vw_MaVachTheoSKU`), KHÔNG được khớp trực tiếp cột `maVach` của domain
  giá (domain đó chỉ mang đúng 1 mã vạch mặc định mỗi SKU).

**Giá đứng từ 18/11/2026 (sửa ở bản 14.68)**: job "Giá bán theo SKU" chỉ mang về mã vừa đổi giá, nên các dòng cũ cần thay
trải nhiều ngày. Chốt an toàn chống mất lịch sử (`etl/lib/upsert.js`) hiểu nhầm và chặn với lỗi "Chặn đồng bộ..."
(tái hiện trên máy thử). Nay bỏ chốt cho `giaban_zone_sku` và `vung_gia_stk` (`LATEST_ONLY_DOMAINS`) vì không nơi nào đọc giá cũ. Để 2 job
này TẮT "Giữ lịch sử theo ngày". Job bị kẹt lâu ngày thì phải đặt lại `etl.SyncState` trước khi chạy bù, xem mục 14.68 ở
`deploy/Nhật ký triển khai (từ bản 8.31).md`.

**Đối soát giá (bản 14.70)**: đọc theo ngày sửa là chưa đủ, vì DSMART bật/tắt khuyến mại mà không đổi `MODI_DATE`, và gần 1/3
số dòng `RTPRICE` không có ngày nào. Sau mỗi lượt, job so thẳng giá với `vw_GiaBanTheoSKU` rồi ghi dòng khác nhau
(`etl/lib/giaBanReconcile.js`): 15 phút/lần với dòng khuyến mại, 1 giờ/lần với toàn bộ. Khởi động lại ETL thì lượt kế tiếp so
toàn bộ. Giá không ngày ghi với `EventDate = 1900-01-01`: 2 mã giá trùng mã hàng trong 1 vùng thì API vẫn chọn dòng có ngày.
Giá đã xoá ở DSMART thì vẫn giữ trên DWH.

**Mã vạch đã gỡ hoặc chuyển mặt hàng (bản 14.97)**: job "Mã vạch theo SKU - Live" chỉ thêm và sửa, nên mã vạch đã chuyển sang mặt hàng khác vẫn còn
dòng của mặt hàng cũ trong DWH, và API có thể trả giá của mặt hàng cũ. Cách xử lý:
1. Mỗi lượt job ghi lại mọi mã vạch còn trên DSMART. Ghi xong cả lượt mới lưu mốc "lượt này bắt đầu lúc nào" (`etl/lib/snapshotDay.js`).
2. API chỉ dùng mã vạch được ghi từ mốc đó trở đi (`api-server/lib/barcodeLookup.js`). Job lỡ lượt, lỗi hoặc chạy dở thì mốc giữ nguyên, không mất
   mã vạch nào. Chưa có mốc nào thì dùng mọi mã vạch như trước.
3. Lượt gần nhất có ít hơn nửa số mã vạch đang lưu thì coi là nguồn trả thiếu: API dùng tạm cả danh sách cũ và ghi cảnh báo vào log.
4. Mã vạch thuộc 2 mặt hàng cùng lúc trên DSMART: tra giá cả 2 mã. Chỉ 1 mã có giá, hoặc 2 giá bằng nhau thì vẫn trả giá. Giá khác nhau mới trả `409`, không chọn đại. Log của `hcrc-api-server` ghi mã vạch và các mã hàng.
   Mã vừa chuyển cũng có thể gặp `409` trong vài phút, tới khi job chạy xong và API đọc lại danh sách.

DSMART đổi mã vạch thì API theo kịp trong khoảng 20 phút (job 15 phút, API đọc lại 5 phút). Cần cột `ForceSinglePassExtract` của job này bằng 1, chạy
lại `etl/scripts/seedMaVachSync.js` là có. Tắt cột này thì mốc không được cập nhật, mã vạch đã chuyển sẽ ra lỗi `409`.

Bản 14.97 cũng sửa lỗi: mã vạch bị gỡ quá 3 ngày rồi khai lại làm job này dừng hẳn với lỗi "Chặn đồng bộ...".

**Đơn vị tính (bản 14.78)** lấy từ `SKU_DEF.UNIT_DESC`, khớp với tem giá ở siêu thị (kiwi 1001333876: Hộp). Không dùng `UNIT_SYMB`: để
trống ở hơn 63.000 mã và nhiều mã ghi đơn vị thùng (`TN`) trong khi giá là giá 1 đơn vị lẻ (`RTPRICE.UNITCONV = 1` ở mọi dòng giá đang
dùng). DSMART lưu tên bằng phông TCVN3, API đổi sang Unicode ở `api-server/lib/unitName.js`, gộp `Kilogam` thành `Kg`, `Lit` thành `Lít`.
6.642 mã chưa khai đơn vị thì trả `null`.

**Tốc độ (bản 14.82)**: câu tra giá lọc theo cột `MaHangHienThi` của `dwh.ReportFacts` (index `IX_ReportFacts_MaHangHienThi`), không gọi
`JSON_VALUE()` trong WHERE: cách cũ mất hơn 2 giây mỗi lần gọi. Danh sách mã vạch tự đọc lại ở nền 5 phút một lần. Mã không có giá (404) được ghi vào
log của `hcrc-api-server` kèm mã hàng và mã điểm.

**Tên hàng, mã vạch, mã hàng, đơn vị tính (bản 14.75, 14.78)**: đổi các thông tin này ở DSMART không làm đổi ngày sửa của giá, nên lượt so toàn bộ mỗi
giờ so luôn cả chúng và chỉ thay phần mô tả, giữ nguyên `SyncedAt` (tức `capNhatLuc`). Để không đọc lại cả triệu dòng mỗi giờ,
DWH chỉ được đọc 1 lần sau khi khởi động ETL và 1 lần mỗi ngày (lượt đầu tiên sau 5 giờ sáng); các lượt khác so với thông tin đã
nhớ. Đổi tên rồi đổi lại ngay trong vòng 1 giờ thì có vùng giá có thể giữ tên tạm tới lượt đọc lại hằng ngày. Phần này lỗi thì job báo lỗi "tên hàng/mã vạch (giá không bị ảnh hưởng)" và giờ sau làm lại.

**Các bước triển khai (theo đúng thứ tự):**

1. Chạy cả 4 VIEW trên CSDL `DSMART16` (AN TOÀN chạy lại nhiều lần):
   `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khuyến mại theo giá (DSMART16).sql`,
   `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Giá bán theo SKU (DSMART16).sql`,
   `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Vùng giá theo siêu thị (DSMART16).sql`,
   `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Mã vạch theo SKU (DSMART16).sql`.
2. Chạy `node etl/scripts/seedVungGiaSync.js` (thư mục `etl/`) — tạo job
   đồng bộ nhỏ "Vùng giá theo siêu thị" (domain `vung_gia_stk`, đọc VIEW
   `vw_VungGiaTheoSieuThi` ở bước 1, ~34 dòng — KHÔNG đọc trực tiếp bảng
   `STOCK` nữa, xem bản 10.73: `STOCK.MODI_DATE` NULL ở 1 số siêu thị
   khiến đồng bộ trực tiếp bỏ sót vĩnh viễn, VIEW đã tự xử lý bằng
   `COALESCE`). Script TỰ reset watermark mỗi lần chạy — an toàn chạy lại.
3. Chạy `node etl/scripts/seedGiaBanSync.js` (thư mục `etl/`) — tạo job
   đồng bộ chính "Giá bán theo SKU" (domain `giaban_zone_sku`, đọc VIEW ở
   bước 1). **Lượt chạy ĐẦU TIÊN quét toàn bộ `RTPRICE`** (~1 triệu dòng
   sau khi lọc vùng hợp lệ) — có thể mất vài phút; các lượt sau chỉ lấy
   giá VỪA ĐỔI (nhờ `UpdatedAtColumn = CapNhatNguon`, bọc `COALESCE` từ
   bản 10.74). Script TỰ reset watermark mỗi lần chạy.
4. Chạy `node etl/scripts/seedMaVachSync.js` (thư mục `etl/`, bản 10.75) —
   tạo job đồng bộ "Mã vạch theo SKU" (domain `mavach_mahang`, ~91.260
   dòng, quét lại toàn bộ mỗi lượt vì `dbo.BARCODE` không có cột ngày).
5. Chạy `node api-server/scripts/seedGiaBanReport.js` (thư mục
   `api-server/`) — tạo/cập nhật báo cáo `gia-ban` trong
   `api.ReportCatalog`.
6. `.env` của `api-server` đã có `ETL_DIEM_STK_*` (dùng lại cấu hình đã
   điền cho API `ton-kho` — xem `api-server/.env.example`) — KHÔNG cần
   thêm biến môi trường mới (`lib/zoneLookup.js`/`lib/barcodeLookup.js`
   đọc thẳng `dwh.ReportFacts` qua pool `DWH` đã có sẵn, không mở kết nối
   mới).
7. `pm2 restart` đúng tiến trình `api-server` (route mới
   `handleSingleLookup` nằm trong `routes/v1/reports.js` đã sửa).
8. Vào `api-admin` → "Đối tác" → đúng đối tác cần dùng (vd BRG Scan and
   Checkout) → "Báo cáo được gọi" → tick "Giá bán theo mã hàng" — mặc định
   KHÔNG đối tác nào gọi được dù có scope `reports` hợp lệ.

**Kiểm tra sau khi triển khai xong**:
```bash
curl "http://localhost:<port>/api/v1/reports/gia-ban/run?maHang=<mã hàng thật>&maDiem=<mã Điểm thật>" \
  -H "X-API-Key: <api key thật của đối tác>"
```
Phải thấy đủ các trường ở mục 4. Thử với 1 mã đang khuyến mại, tra mã và mã điểm trên DSMART16 bằng
`SELECT TOP 5 * FROM dbo.vw_KhuyenMaiTheoGia WHERE MaVungGia = '001'`: `coKhuyenMai` phải là `1`, `giaApDung` bằng `giaKhuyenMai` và
nhỏ hơn `giaThuong`. Thử tiếp với 1 mã không khuyến mại: `coKhuyenMai` là `0`, `giaKhuyenMai` là `null`, `giaApDung` bằng
`giaThuong`. Chắc nhất là so `giaApDung` với giá quầy thu ngân thu thật.

Thử lại CÙNG mã hàng đó bằng `maVach` thay vì `maHang` (lấy mã vạch THẬT
từ chính kết quả vừa trả về ở trên) → phải ra ĐÚNG kết quả giống hệt.

**Quan trọng (bản 10.75)** — thử THÊM bằng 1 mã vạch PHỤ (KHÔNG mặc định)
của CÙNG mã hàng đó: `SELECT * FROM dbo.BARCODE WHERE SKU_ID = '<SKU_ID
thật>'` để lấy mã vạch nào có `ISDEFAULT = 0` → gọi API với mã vạch đó →
PHẢI ra ĐÚNG kết quả giống hệt (trước bản 10.75, trường hợp này sẽ báo
sai "Không tìm thấy giá" dù mã vạch hợp lệ).

Kiểm tra mã vạch chuyển mặt hàng: chạy trên `DSMART16`
`SELECT RTRIM(BARCODE) MaVach, COUNT(DISTINCT SKU_ID) SoMatHang FROM dbo.BARCODE WHERE RTRIM(BARCODE) <> '' GROUP BY RTRIM(BARCODE) HAVING COUNT(DISTINCT SKU_ID) > 1`.
Mã nào hiện ra mà các mặt hàng có giá khác nhau thì API trả `409`, cần sửa trên DSMART.

Thử `maDiem` không tồn tại → phải trả `404` (không phải `500`). Thử thiếu
`maDiem`, hoặc thiếu cả `maHang` lẫn `maVach` → phải trả `400`.

**Phụ thuộc dùng chung với API `ton-kho`** (KHÔNG tạo lại): "Ánh xạ Điểm -
STK_ID" (`etl.DiemStkMapping`, `api-server/lib/diemStkMapping.js`), cơ chế
xác thực/giới hạn tần suất/phân quyền đối tác (`api.ApiConsumers`,
`api.ConsumerReportAccess`).

### Tự nhận diện mã hàng/mã vạch dù gửi nhầm tham số (bản 10.77)

**SỬA LỖI THẬT**: app "Giỏ hàng" (BRG Scan and Checkout) báo "chưa có giá"
cho nhiều mã hàng — xác nhận bằng dữ liệu thật (DSMART16) các mã này ĐỀU
LÀ MÃ HÀNG THẬT, có giá đầy đủ ở MỌI vùng giá, KHÔNG thiếu giá gì — nguyên
nhân THẬT là app gửi các mã này lên dưới tham số `maVach` (không phải
`maHang`), nên `lib/barcodeLookup.js:loadBarcodeLookup()` không dịch được
(giá trị đó không phải mã vạch đã đăng ký trong `dbo.BARCODE`).
(Từ bản 14.97 hàm này đổi tên thành `findSkusByBarcode()`.)

**Đã sửa**: `routes/v1/reports.js:handleSingleLookup()` — khi `maVach`
KHÔNG khớp được mã vạch nào qua `loadBarcodeLookup()`, THỬ LẠI coi nguyên
giá trị đó NHƯ 1 `maHang` trước khi báo lỗi 404 (`maHang = barcodeLookup.get(maVach) || maVach`)
— đối tác gửi ĐÚNG hay NHẦM loại tham số đều ra giá như nhau, không cần tự
phân biệt mã hàng/mã vạch. KHÔNG cần VIEW/job đồng bộ mới — chỉ sửa code.

**Triển khai**: `git pull` + `pm2 restart api-server` (không cần chạy lại
script seed nào, không đổi `DefinitionJson`).

**Kiểm tra**: gọi API với 1 mã hàng thật nhưng CỐ Ý gửi qua tham số
`maVach` (vd `?maVach=2003320425&maDiem=...`) — phải RA ĐÚNG GIÁ, không
còn báo "Không tìm thấy giá".

### Thêm `dsMaVach` vào phản hồi (bản 10.78)

**Theo yêu cầu người dùng**: app đối tác tự lưu/đối chiếu dữ liệu phía họ
cần ĐỦ cả 3 mã (`maHang`, `maVach` mặc định, VÀ TOÀN BỘ mã vạch) để không
lặp lại đúng lớp lỗi đã gặp ở API "Tồn kho" (bản 10.76 — màn "Ghi Nhận"
HCRC Workspace trước đây chỉ có 1 mã vạch mặc định nên quét mã vạch phụ bị
báo sai "không khớp").

**Đã sửa**: thêm cột `dsMaVach` vào `DEFINITION.columns`
(`api-server/scripts/seedGiaBanReport.js`) + `definition.attachAltBarcodes`
— áp dụng ĐÚNG khuôn mẫu đã dùng cho "Tồn kho", nhưng cho nhánh
`handleSingleLookup()` (xem `routes/v1/reports.js`). `maVach` GIỮ NGUYÊN
(vẫn là mã mặc định) — `dsMaVach` là trường BỔ SUNG, không đối tác nào bị
ảnh hưởng nếu không dùng trường mới này.

**Triển khai**:
```bash
git pull origin main
cd api-server && node scripts/seedGiaBanReport.js
pm2 restart api-server
```

**Kiểm tra**: gọi lại API Giá bán cho 1 mã hàng có nhiều mã vạch (vd
290926750000/G7 Cà phê 3in1 đã dùng test trước đây) — phản hồi phải có
thêm trường `dsMaVach` với ĐỦ 3 mã vạch, không chỉ 1 mã mặc định ở `maVach`.
