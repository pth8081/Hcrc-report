# Báo cáo kinh doanh theo tuần

Bản 11.24, theo yêu cầu đội MKT — dựa trên file mẫu thật đội MKT gửi
("FORM BÁO CÁO - BC KD T3 2026.xlsx"). Gộp cùng domain/VIEW với "Báo cáo
khách hàng theo tuần" (`bc-khach-hang-theo-tuan`, xem file riêng của báo
cáo đó — chỉ cần đọc lại phần "2. Nguồn dữ liệu" bên dưới 1 lần, không
chép lại ở file khác).

## 1. Báo cáo này làm gì

**Cửa hàng đã đóng cửa (bản 14.71)**: khai ở etl-admin "Cửa hàng đóng cửa" theo mã kho. Mặc định không tính. Chọn ô "Gồm cửa
hàng đã đóng cửa" ở bộ lọc thì tính. Báo cáo hiện thêm nhóm "CỬA HÀNG ĐÃ ĐÓNG CỬA" và cộng vào tổng. Xem quy tắc đầy đủ ở `bc-doanh-thu-tong-hop-hcrc.md`, mục 1 "Cửa hàng đã đóng cửa".

**Mã kho chưa khai (bản 14.97)**: mã kho có doanh thu trong khoảng W hoặc MTD mà chưa khai ở etl-admin, trang "Ánh xạ Điểm - STK_ID" thì không thuộc siêu thị nào nên không vào báo cáo.
Trên web hiện câu nhắc màu vàng ghi mã kho và số tiền, khai mã kho vào đúng Mã Điểm là hết. Xem thêm `bc-doanhthu-mtd-ke-hoach.md` mục 1.


Mỗi dòng = 1 "mã Điểm" (siêu thị/chi nhánh), so sánh 2 cặp kỳ:

- **W / W-1 / Tỷ lệ W/W-1** — "W" (tuần) là **7 ngày liên tiếp, KẾT THÚC
  ĐÚNG ngày được chọn** (bộ lọc "Ngày trong tuần muốn xem", mặc định hôm
  nay) — ví dụ chọn 17/6/2026 thì W = 11/6 → 17/6/2026. **KHÔNG phải tuần
  dương lịch Thứ Hai → Chủ Nhật** — đã đối chiếu với số liệu thật trong
  file mẫu MKT (17/6/2026 là Thứ Tư, không phải Chủ Nhật) để xác nhận quy
  tắc này. "W-1" = 7 ngày liền trước đó (ví dụ 4/6 → 10/6/2026).
- Ngày xem là 29/02 (năm nhuận) thì cùng kỳ năm trước lấy tới 28/02 (bản 14.97).
- **MTD / MTD-1 / Tỷ lệ MTD/MTD-1** — "MTD" = từ ngày 1 đầu tháng (của
  tháng chứa ngày được chọn) đến đúng ngày được chọn. "MTD-1" = **cùng
  khoảng ngày/tháng đó nhưng lùi đúng 1 năm dương lịch** (ví dụ chọn
  17/6/2026 → MTD-1 = 1/6/2025 → 17/6/2025).

Cho **6 chỉ số**, mỗi chỉ số có 2 biến thể TOTAL (bán lẻ nói chung) và QUA
THẺ (bán lẻ có thẻ thành viên Elite):

| Chỉ số | Công thức |
|---|---|
| Doanh số | `AMOUNT + SURPLUS + VAT_AMT` (GỒM VAT) của giao dịch bán (221) trừ trả hàng (222) |
| Số Bill | `COUNT(DISTINCT TRANS_NUM)` của giao dịch bán (221) trừ trả hàng (222) |
| AOV | Doanh số ÷ Số Bill (tính ở tầng báo cáo, không có trong VIEW) |

**"QUA THẺ"** = cùng công thức trên nhưng CHỈ tính giao dịch có
`CARD_ID` khác rỗng (mã thẻ thành viên app Elite — xem mục 2).

**"TOTAL" ở đây nghĩa là BÁN LẺ, ĐÃ LOẠI HẲN BÁN BUÔN** — đúng ghi chú có
sẵn trong file mẫu MKT: *"Đã loại trừ giao dịch bán buôn trong bán lẻ"*.
Cụ thể: chỉ tính `TRANS_CODE = '221'` (bán) trừ `'222'` (trả) — **loại
hẳn** `'211'`/`'212'` (bán buôn) **và** `'232'` (bán buôn cho đại lý theo
đơn, người dùng xác nhận trực tiếp) — **KHÁC HẲN** công thức "Số Bill" đã
dùng ở domain `giaodich_chinhanh` (Doanh thu cuối ngày, dùng
211+221+232 trừ 212+222, GỘP CHUNG buôn+lẻ) — không nhầm 2 công thức này
với nhau.

Mỗi dòng còn hiện: Mã Điểm (MĐ), Mã kho (MK), Tên siêu thị, **Loại**
(Mart/Mini Mart), **Miền**, **Vùng QL** (người quản lý vùng) — 2 cột
cuối MỚI, admin tự khai (xem mục 2). Dòng được nhóm theo **Loại**
(I. CHUỖI MART / II. CHUỖI MINIMART), mỗi nhóm có dòng "TỔNG <nhóm>",
cuối bảng có dòng "Tổng cộng" — các tỉ lệ/AOV ở dòng tổng được **tính lại
từ tổng các số thô** của nhóm, không phải trung bình cộng các dòng.

**KHÔNG hiện mã Điểm có `LoaiChuoi = 'KHO'`** (bản 11.27, theo yêu cầu
người dùng — "bỏ kho hàng đi giúp nhé, ko đưa kho hàng vào đây đâu") —
báo cáo này CHỈ dành cho điểm BÁN (Mart/Mini Mart), lọc bỏ HẲN khỏi danh
sách trước khi tính (không chỉ ẩn hiển thị) — khác với 1 vài báo cáo
khác trong hệ thống vẫn giữ "Kho" như 1 nhóm riêng.

**Quy ước "Tỷ lệ" khi không có dữ liệu kỳ trước** (đã CHỌN khác 1 vài ô
trong file Excel mẫu — IFERROR(...,0) phía công thức gốc): kỳ trước = 0
hoặc không có dữ liệu → tỷ lệ để **TRỐNG (null)**, không hiện 0% giả —
đúng quy ước `divOrNull`/`pctOrNull` dùng thống nhất trong toàn hệ thống.
Báo lại nếu MKT muốn đổi lại thành 0%. **Lưu ý thường gặp**: "Tỷ lệ
MTD/MTD-1" trống hàng loạt ngay sau khi mới triển khai KHÔNG phải lỗi —
MTD-1 cần dữ liệu domain `doanhthu_the_chinhanh` của ~1 năm trước, nếu
job đồng bộ "Lịch sử (DSMART16_EOM)" (xem mục 3, bước 2) chưa chạy/chưa
chạy xong thì MTD-1 = 0 → tỷ lệ để trống theo đúng quy ước trên.

**"Từ ngày - Đến ngày" (bộ lọc `customRange`, bản 11.25, tuỳ chọn)** —
ngoài cách chọn 1 "Ngày trong tuần muốn xem" (W = cửa sổ trượt 7 ngày cố
định như trên), người dùng có thể điền thêm bộ lọc "Hoặc chọn khoảng
ngày cộng dồn" (2 ô Từ ngày/Đến ngày). Khi điền ĐỦ cả 2 ô (và Từ ngày <=
Đến ngày):
- **"W"** đổi nghĩa thành **tổng cộng dồn của ĐÚNG khoảng Từ ngày-Đến
  ngày** đã chọn (không còn giới hạn 7 ngày).
- **"W-1"** = khoảng liền trước đó, **CÙNG SỐ NGÀY** với khoảng đã chọn
  (vd chọn 1/11-20/11/2026 — 20 ngày — thì W-1 tự động lấy 12/10-31/10,
  cũng 20 ngày) — để tỷ lệ W/W-1 vẫn so sánh được giữa 2 khoảng cùng độ
  dài.
- **"MTD"/"MTD-1" KHÔNG đổi theo khoảng này** — vẫn luỹ kế đúng THÁNG
  chứa ngày neo (neo = "Đến ngày" khi dùng khoảng tuỳ chỉnh, thay cho
  "Ngày trong tuần muốn xem").
- Để trống (hoặc chỉ điền 1 trong 2 ô) → báo cáo chạy đúng như trước giờ
  (cửa sổ 7 ngày quanh "Ngày trong tuần muốn xem").

Xem `lib/kinhDoanhTuanRunner.js:runKinhDoanhTuanReport()` cho chi tiết.

**Khoảng ngày W/W-1 (bản 11.35, theo yêu cầu người dùng)** — cả khi xem
trên web VÀ xuất Excel/PDF, báo cáo hiện thêm 1 dòng `periodLabel` ngay
dưới tiêu đề, ghi rõ "Tuần này (W): <từ ngày> – <đến ngày> · Tuần trước
(W-1): <từ ngày> – <đến ngày>" — khớp đúng cách tính W/W-1 ở trên, kể cả
khi dùng "khoảng ngày tuỳ chỉnh" thay cho "Ngày trong tuần muốn xem".

**Bộ lọc "So sánh tuỳ chỉnh" (bản 12.46, tuỳ chọn)** — để trống thì báo
cáo chạy đúng như mô tả ở trên (chỉ so W/W-1/MTD/MTD-1). Nếu điền thêm 1
khoảng ngày tự do vào ô này (độ dài khoảng ngày KHÔNG cần bằng 7 ngày của
W) — báo cáo thêm 2 cột mới "Doanh số TOTAL kỳ so sánh"/"% so kỳ so
sánh", CHỈ áp dụng cho chỉ số Doanh số TOTAL (không nhân bản cho 5 biến
thể Bill/AOV/QUA THẺ khác), đặt cạnh nhóm cột "DOANH SỐ TOTAL" — dùng khi
MKT muốn so sánh với 1 khoảng ngày bất kỳ khác ngoài W-1/MTD-1 cố định
(vd so với đợt khuyến mãi tháng trước, không phải đúng 7 ngày/1 năm
trước).

## 2. Nguồn dữ liệu

**VIEW mới** `dbo.V_HCRC_DOANHTHU_THE_CHINHANH` trên DSMART16 (Live) +
DSMART16_EOM (Lịch sử) — SQL đầy đủ ở
`"deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu theo Thẻ chi
nhánh (Script A+B, DSMART16 + DSMART16_EOM).sql"` (Script A chạy trên
DSMART16, Script B chạy trên DSMART16_EOM, kèm stored procedure bảo trì
`sp_HCRC_RebuildDoanhThuTheView` — đọc file đó để biết lý do kỹ thuật đầy
đủ, bao gồm cách xác định `CARD_ID` = mã thẻ thành viên Elite).

VIEW trả về theo `(STK_ID, WORK_DATE)`: `SoBillTotal`, `SoBillThe`,
`DoanhSoTotal`, `DoanhSoThe`.

**Domain ETL mới**: `doanhthu_the_chinhanh` — xem
`etl/scripts/seedDoanhThuTheSync.js` (mục 3 bên dưới).

**Miền/Vùng QL** — 2 cột MỚI trong `etl.DiemStkMapping` (bảng "Ánh xạ
Điểm - STK_ID" đã có sẵn, dùng chung cho nhiều báo cáo khác) — admin tự
khai qua etl-admin, KHÔNG có nguồn DSMART16 nào cung cấp khái niệm này.
Để trống = báo cáo hiện ô trống (không suy đoán).

## 3. Các bước triển khai (theo đúng thứ tự)

1. **Tạo VIEW** — chạy Script A (`"deploy/VIEW DSMART16 (trung tâm)/Thiết
   lập VIEW Doanh thu theo Thẻ chi nhánh (Script A+B, DSMART16 +
   DSMART16_EOM).sql"`) trên CSDL `DSMART16` (Live).
   - (Tuỳ chọn, cho "Cùng kỳ năm trước"/MTD-1) chạy thêm Script B trên
     `DSMART16_EOM`, và thêm 1 step gọi `sp_HCRC_RebuildDoanhThuTheView`
     vào job SQL Server Agent "HCRC - Cap nhat lai VIEW
     V_HCRC_DOANHTHU_CHINHANH" đã có sẵn (xem file SQL, mục "BẢO TRÌ LÂU
     DÀI") — để VIEW Lịch sử tự cập nhật khi DSMART16 tạo thêm bảng
     `STRANS_YYYYMM` mới mỗi tháng.
2. **Tạo job đồng bộ** — `node etl/scripts/seedDoanhThuTheSync.js` (chỉ
   tạo job Live) hoặc `node etl/scripts/seedDoanhThuTheSync.js
   --with-history` (tạo cả job Lịch sử, SAU KHI đã chạy Script B ở bước
   1). Yêu cầu đã chạy `seedLdtdHcrcSync.js` trước đó (tái dùng 2 "Nguồn
   dữ liệu" DSMART16 Live/Lịch sử đã có).
3. **Tạo báo cáo** — `node rp-server/scripts/seedKinhDoanhTuanReport.js`
   (mặc định đưa vào menu `reports-adhoc` = "Báo cáo MKT").
4. **Gán quyền xem** — Hệ thống → Phân quyền, gán quyền cho
   `bc-kinh-doanh-theo-tuan` (mặc định KHÔNG ai xem được, kể cả admin).
5. (Tuỳ chọn) **Khai Miền/Vùng QL** — etl-admin → "Ánh xạ Điểm - STK_ID",
   sửa từng dòng hoặc nhập file Excel (cột `Mien`/`VungQL` mới, xem file
   mẫu "Tải file mẫu" ở trang đó).

## 4. Cách kiểm tra sau khi triển khai

1. `SELECT TOP 20 * FROM dbo.V_HCRC_DOANHTHU_THE_CHINHANH ORDER BY
   WORK_DATE DESC;` trên DSMART16 — phải thấy `SoBillThe/DoanhSoThe <=
   SoBillTotal/DoanhSoTotal` (qua thẻ là tập con của tổng).
2. Chờ job đồng bộ chạy xong (≤15 phút) — etl-admin → "Đồng bộ" → đúng
   job "Doanh thu theo Thẻ chi nhánh - Live (DSMART16)" không báo lỗi.
3. Mở báo cáo "Báo cáo kinh doanh theo tuần" (menu "Báo cáo MKT") — chọn
   1 ngày đã có dữ liệu, kiểm tra số liệu 1-2 siêu thị khớp với số liệu
   đội MKT đang tự tổng hợp tay (đối chiếu Doanh số TOTAL/QUA THẺ, Số
   Bill, AOV — và đặc biệt kiểm tra TOTAL ở đây KHÔNG lớn hơn con số
   "Doanh thu cuối ngày" của CÙNG siêu thị/ngày đó quá nhiều, vì đã loại
   bán buôn — ngược lại nếu bằng/lớn hơn thì khả năng công thức bị sai).

## Bản 12.46 — Bộ lọc "So sánh tuỳ chỉnh" (theo yêu cầu người dùng)

Ý nghĩa nghiệp vụ xem mục 1 ("Bộ lọc 'So sánh tuỳ chỉnh'"). Kỹ thuật: tô
màu xanh lá đậm hơn 1 chút (khớp đúng màu nhóm "DOANH SỐ TOTAL"), thêm
dòng giải thích vào `periodLabel`. Hạ tầng dùng chung ở
`rp-server/lib/customComparisonHelper.js` (áp dụng đồng thời cho 8 báo
cáo khác có so sánh kỳ cố định — xem VERSION.md bản 12.46).
