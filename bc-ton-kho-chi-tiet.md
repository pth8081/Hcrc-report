# Báo cáo `bc-ton-kho-chi-tiet` — "Tồn kho" (nhóm Mua hàng)

Tài liệu triển khai riêng cho báo cáo mới (bản 9.43, theo yêu cầu người
dùng) — đọc file này TRƯỚC khi sửa `rp-server/scripts/seedTonKhoChiTietReport.js`,
`etl/scripts/seedTonKhoChiTietSync.js`, hoặc VIEW nguồn.

## 1. Yêu cầu

Tồn kho hiện tại, lọc theo: **ngành hàng, siêu thị, nhà cung cấp, kênh mua
(mua riêng/mua chung), điều kiện lớn hơn/nhỏ hơn** (2 ô nhập số tự do,
không phải 1 ô + chọn chiều như "Tồn kho theo ngưỡng" đã có).

**Nhà cung cấp/kênh mua lấy từ ĐƠN ĐẶT/NHẬP HÀNG GẦN NHẤT** của đúng mã
hàng tại đúng chi nhánh — ĐÃ XÁC NHẬN với người dùng, vì DSMART16 KHÔNG có
khái niệm "nhà cung cấp mặc định" gắn cố định vào 1 mã hàng (`SUPP_ID` chỉ
tồn tại trên bảng giao dịch mua hàng `STRANS`, không có trên `SKU_DEF`/
`STK_INFO` — xem bc-don-dat-hang.md).

**Cột "Tồn kho hiện tại" ở báo cáo này KHÁC HẲN 4 báo cáo tồn kho khác**
(`bc-ton-kho-0.md`/`bc-core-ton-kho-0.md`/`bc-canh-bao-ton.md`/
`bc-ton-kho-nguong.md` — cả 4 đều dùng công thức "tồn hôm qua trừ bán hôm
nay"): báo cáo NÀY đọc SNAPSHOT THẬT, cập nhật mỗi 15 phút, GHI ĐÈ lên số
cũ (không trừ đi bán phát sinh trong ngày, không giữ lịch sử theo ngày —
xem mục 6) — vì vậy số liệu có thể LỆCH 1 CHÚT (tối đa ~15 phút) so với
tồn kho thật tại đúng giây xem báo cáo, nhưng KHÔNG cần "ước tính" như
nhóm 4 báo cáo kia.

**Không tính Kho (bản 14.67)**: mã kho thuộc Điểm có Loại chuỗi = `KHO` ở "Ánh xạ Điểm - STK_ID" bị loại khỏi từng dòng, dòng Tổng, file Excel/PDF và ô chọn Siêu thị.
Loại cả mã kho cũ lẫn mới (`MaStkCu`, `MaStkMoi`). Mã kho chưa khai ánh xạ thì vẫn giữ nguyên như trước.

**Không tính cửa hàng đã đóng cửa (bản 14.97)**: mã kho khai ở trang ETL "Cửa hàng đóng cửa" bị loại từ ngày sau ngày đóng cửa, cả ở dòng Tổng và file Excel/PDF. Tới hết ngày đóng cửa vẫn tính bình thường. Báo cáo tồn kho không có ô chọn "Gồm cửa hàng đã đóng cửa".

**Giờ của số liệu (bản 16.7)**: tiêu đề ghi "Số liệu cập nhật đến HH:mm dd/mm/yyyy", là giờ job bắt đầu đọc DSMART ở lượt gần nhất, không phải giờ mở báo cáo. Quá 24 giờ chưa đồng bộ thì ghi thêm "ĐÃ QUÁ 24 GIỜ
CHƯA CẬP NHẬT" và web có câu cảnh báo.

**Nhà cung cấp trống (đang chờ kiểm tra)**: NCC lấy từ lần đặt, nhập gần nhất có trong `STRANS` của DSMART16. Nếu CSDL này chỉ giữ tháng hiện tại thì mã không nhập trong tháng sẽ trống NCC và mất khi lọc
theo NCC, kênh mua. Kiểm tra bằng `SELECT MIN(TRAN_DATE) FROM dbo.STRANS;` trên DSMART16.

## 2. Việc cần làm (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Tồn kho Chi tiết theo SKU (DSMART16).sql` | DBA |
| 2 | Chạy `node etl/scripts/seedTonKhoChiTietSync.js` | Admin etl-admin / IT-Dev |
| 3 | Chạy `node rp-server/scripts/seedTonKhoChiTietReport.js` | IT/Dev |
| 4 | Gán quyền xem báo cáo (Hệ thống → Phân quyền) | Admin rp-user |
| 5 | Kiểm tra báo cáo có số liệu + bộ lọc hoạt động | IT/Dev |

## 3. VIEW nguồn — `dbo.vw_TonKhoChiTietTheoSKU` (CSDL `DSMART16`)

Mở rộng `vw_TonKhoTheoSKU` đã có (bc-ton-kho-0.md) — GIỮ NGUYÊN VIEW đó,
không sửa. Thêm:
- Ngành hàng: `SKU_DEF.DEPT_ID` → `DEPTLIST.DEPT_NAME_U` (đã xác nhận hoạt
  động ở "báo cáo doanh thu-nhập hàng theo ngành hàng.md").
- Nhà cung cấp + kênh mua của ĐƠN GẦN NHẤT: `OUTER APPLY` tìm dòng
  `STRANS` mới nhất cùng `STK_ID`+`SKU_ID`, `TRANS_CODE IN
  ('130','133','330','333')` (130/133 = mua riêng, 330/333 = mua chung —
  đã xác nhận ở "VIEW Đơn đặt hàng Lịch sử (DSMART16_EOM).sql").

⚠️ **Hiệu năng**: `OUTER APPLY` chạy 1 lần/dòng tồn kho (mỗi chi nhánh ×
mỗi mã hàng) — chạy thử VIEW trước (`SELECT TOP 20 * FROM
dbo.vw_TonKhoChiTietTheoSKU`), báo lại nếu quá chậm.

Xem SQL đầy đủ trong file deploy. An toàn chạy lại nhiều lần
(`CREATE OR ALTER VIEW`).

## 4. Đồng bộ (ETL)

`etl/scripts/seedTonKhoChiTietSync.js` — domain MỚI `tonkho_chitiet_sku`,
tái dùng Nguồn dữ liệu "DSMART16 - Live" đã có (seedLdtdHcrcSync.js),
KHÔNG đụng domain `tonkho_sku` của 2 báo cáo "tồn=0"/"theo ngưỡng".

### 4b. ⚠️ SỬA LỖI THẬT bản 14.33 — job chạy 50-95 phút/lượt, gây timeout API đối tác

**Sự cố**: 18/12/2026, API đối tác `GET /api/v1/reports/ton-kho/run` báo
"Timeout: Request failed to complete in 15000ms" LIÊN TỤC nhiều giờ liền
(xem `pm2 logs` thật). Điều tra: job "Tồn kho Chi tiết theo SKU - Live
(DSMART16)" chạy **50-95 PHÚT/lượt** dù lịch cron mỗi **15 phút** — gần
như chạy LIÊN TỤC cả ngày, nghẽn tài nguyên SQL Server cho MỌI truy vấn
khác (kể cả API đối tác chỉ đọc 1 trang dữ liệu).

**Nguyên nhân kép** (VIEW `vw_TonKhoChiTietTheoSKU` là "snapshot" —
`EventDate = CAST(GETDATE() AS DATE)` cho MỌI dòng, không có mốc thời
gian thật để lọc tăng dần):
1. Watermark LUÔN = "hôm nay", không bao giờ bị coi "cũ" → mọi lượt chạy
   chỉ được cấp timeout 90 giây (timeout incremental ngắn), không đủ
   quét hết ~1 triệu dòng — job dừng ngang/FAILED giữa chừng liên tục
   (xem `etl.SyncLog`, nhiều lượt FAILED sau 700-3600 giây, 0 dòng xử
   lý).
2. Job đọc theo lô bằng `OFFSET ... FETCH NEXT` — khoá sắp xếp phụ
   `MaThucThe` (`STK_ID + '_' + SKU_ID`) là BIỂU THỨC TÍNH RA, không có
   index hỗ trợ — SQL Server phải SẮP LẠI TOÀN BỘ ~1 triệu dòng (2 OUTER
   APPLY/dòng) MỖI LÔ MỚI (watermark không lọc bớt được gì giữa các lô)
   — tổng chi phí ≈ (số lô) × (chi phí quét+sắp 1 lần), gấp hàng trăm
   lần 1 câu SELECT không phân lô — ĐÚNG lý do thật của 50-95 phút/lượt.

**ĐÃ gặp Y HỆT lỗi này trước đó** ở domain `pmh_trangthai_makho` (bản
11.81/11.95, cũng đọc `STK_INFO` qua VIEW snapshot tương tự) — đã có sẵn
2 cờ `etl.SyncJobs.ForceLongTimeout`/`ForceSinglePassExtract` chứng minh
sửa đúng lỗi này trong production, nhưng job "Tồn kho Chi tiết" lại
THIẾU CẢ 2 cờ từ lúc tạo (bản 9.43) — đây là nguyên nhân gốc thật, không
phải lỗi mới phát sinh.

**Đã sửa** (`seedTonKhoChiTietSync.js`) — bật `forceLongTimeout: true` +
`forceSinglePassExtract: true`, GIỮ NGUYÊN cron 15 phút (không giảm tần
suất — "tồn kho" cần số liệu LIVE, và với 2 cờ này 1 lượt dự kiến còn
vài phút, không còn nghẽn tài nguyên). **Rà soát luôn toàn bộ job khác
cùng kiểu kiến trúc "snapshot"** (`EventDate = GETDATE()` dùng làm
watermark) — bật thêm `forceSinglePassExtract`/`forceLongTimeout` cho
`seedTonKhoGtriNganhHangSync.js`/`seedMaVachSync.js`/
`seedPmhFullBarcodeSync.js` (phòng xa, chưa có sự cố thật ở 3 job này,
quy mô nhỏ hơn hẳn) — 4 job còn lại cùng kiểu (`seedTheKhachHangSync.js`/
`seedTheKhachHangSoDuDiemSync.js`/`seedTheSuDungAppSync.js`/
`seedPmhTrangThaiMaHangSync.js`) ĐÃ CÓ cờ này từ trước, không cần sửa.

**Cách kiểm tra sau deploy**: chạy lại `node etl/scripts/seedTonKhoChiTietSync.js`
rồi theo dõi `etl.SyncLog` (CSDL HCRC_ETL) — lượt chạy TIẾP THEO của job
"Tồn kho Chi tiết theo SKU - Live (DSMART16)" phải chỉ còn VÀI PHÚT
(không còn 50-95 phút), và API đối tác `ton-kho` không còn timeout.

## 5. Báo cáo — cơ chế lọc mới trong `lib/reportEngine.js`

2 bổ sung STRICTLY ADDITIVE vào bộ máy `directDb` dùng chung (không đổi
hành vi báo cáo `directDb` nào khác — đã chạy regression test SQL byte-
identical trước khi merge):

- `resolveColumn()` hỗ trợ field dạng `"measures.<tên>"` — đọc từ cột
  `Measures` thay vì `Dimensions` (cùng quy ước prefix đã dùng ở
  `projectColumns()`/`resolveField()` cho CỘT hiển thị, giờ áp dụng thêm
  cho filter).
- 2 filter type mới `numberMin`/`numberMax` (`>`/`<`, `TRY_CAST ... AS
  DECIMAL(18,4)` — dữ liệu không phải số tự thành `NULL`, không lỗi 500).
- `filterDef.column` (TUỲ CHỌN) — cột SQL thật, KHÁC `filterDef.field`
  (khoá đọc `filterValues`) khi 2 filter cần CHUNG 1 cột nhưng giá trị
  RIÊNG (vd "điều kiện lớn hơn"/"nhỏ hơn" cùng đọc `measures.SoLuongTon`
  nhưng `field` là `tonKhoMin`/`tonKhoMax` — 2 giá trị độc lập, không đè
  lên nhau).

`rp-user/src/components/FilterForm.jsx` thêm `<input type="number">` cho
2 type này.

## 6. Cơ chế lưu trữ — GHI ĐÈ, không giữ lịch sử (bản 10.61)

Domain `tonkho_chitiet_sku` lưu **đúng 1 dòng/mã hàng+chi nhánh**, mỗi lần
đồng bộ (mỗi 15 phút) GHI ĐÈ lên dòng cũ — ĐÚNG nghiệp vụ "tồn kho tính
tại thời điểm", không giữ lịch sử theo ngày. Job đồng bộ từng bị khai SAI
`KeepHistory = 1` (giữ lịch sử) lúc tạo — đã sửa ở bản 10.61, xem
`etl/scripts/seedTonKhoChiTietSync.js` + `cleanupTonKhoChiTietHistory.js`
(dọn 1 lần phần lịch sử cũ đã tích luỹ). Domain `deploy/api/api-ton-kho-cho-doi-tac.md`
dùng CHUNG domain này — xem file đó cho phần API đối tác.

**Sang ngày mới (bản 14.85)**: hơn 800.000 dòng được sửa dần từng lô trong vài phút. Job ghi xong cả lượt mới dời mốc "ngày đã đồng bộ đủ"
(1 dòng `Domain = 'ngay_dong_bo_du'`, `EntityCode = 'tonkho_chitiet_sku'` trong `dwh.ReportFacts`). Nơi nào đọc domain này theo "ngày mới nhất"
PHẢI dùng `loadSnapshotDays()` (`lib/snapshotDay.js`) và lấy các dòng từ ngày đó trở đi, không dùng `MAX(EventDate)`. Lý do và cách làm: đầu
file `etl/lib/snapshotDay.js`.

## 7. Lưu ý khi sửa `columns` trong DefinitionJson

`lib/reportEngine.js:projectColumns()` CHỈ đọc đúng field khi cột khai
dạng **công thức** (`{ key, label, formula }`) — cột object KHÔNG có
`formula` sẽ lỗi (hàm coi `col` là chuỗi tên field thô). Mọi cột trong báo
cáo này đều khai `formula` = chính tên field (vd `formula: 'TenChiNhanh'`)
để vừa có nhãn đẹp vừa đọc đúng dữ liệu — xem `seedTonKhoChiTietReport.js`.
