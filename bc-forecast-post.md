# bc-forecast-post — Báo cáo Forecast Post

## 1. Báo cáo này làm gì

Báo cáo lập kế hoạch cho 1 "kỳ" bán hàng khuyến mãi (chiến dịch, vd "HOT KỲ
2" 15-31/12) — giúp đội ngành hàng/mua hàng chuẩn bị số lượng/giá/scheme
TRƯỚC khi chiến dịch chạy thật, đối chiếu với số liệu bán hàng LỊCH SỬ
(thống kê TB 15 ngày — xem công thức mục 2) để ước lượng hợp lý. Gồm 2
sheet:

- **"Ma hang"** — cấp MÃ HÀNG (toàn hệ thống hoặc theo phạm vi siêu thị đã
  khai) — SL/Doanh số/Lợi nhuận DỰ KIẾN bán (nhập tay), đối chiếu với SL/
  Doanh số/Lợi nhuận THỰC TẾ của **"TB 15 ngày"** (trung bình thường) VÀ
  **"TB 15 ngày cao nhất"** (mốc "đỉnh điểm" từng đạt được) — MỖI cột thống
  kê đều có đủ 3 cột con SL bán/Doanh số/Lợi nhuận (xem công thức ở mục 2).
- **"Chi tiết theo siêu thị"** — cấp MÃ ĐIỂM + MÃ HÀNG — Giá bán/Giá KM/
  Scheme KM/Mã hàng tặng kèm (nhập tay, TRƯỚC khi IT cài khuyến mãi thật
  lên DSMART16), đối chiếu với CÙNG 2 cột thống kê **"TB 15 ngày"**/**"TB
  15 ngày cao nhất"** như sheet "Ma hang" — nhưng MỖI cột chỉ có 2 cột con
  SL bán/Doanh số (sheet này không có khái niệm Lợi nhuận).

**Bộ lọc "Ngày lấy báo cáo" (bỏ trống = hôm nay)** — báo cáo này KHÔNG có bộ
lọc dải ngày/tháng như các báo cáo khác (đặc thù lập kế hoạch) — CHỈ 1 ô
chọn NGÀY DUY NHẤT, mặc định hôm nay. CẢ 2 cột TB 15 ngày/TB 15 ngày cao
nhất (ở CẢ 2 sheet) đều tính LÙI từ ĐÚNG ngày này (xem công thức mục 2) —
chọn 1 ngày quá khứ để xem lại báo cáo đã trông như nào vào đúng thời điểm
đó.

**Chỉ tiêu (nhập tay) ở đâu, vì sao 1 dòng hiện "—"**: vào etl-admin →
"Chiến dịch Forecast Post" để tạo chiến dịch + nhập 1 FILE GỘP (2 sheet
"Ma hang"/"Chi tiet sieu thi" trong CÙNG 1 file .xlsx — tải file mẫu ngay
trên trang) chứa cả 2 loại Chỉ tiêu (Mã hàng, Giá/Scheme KM). Chỉ cần sửa/
điền 1 trong 2 sheet mỗi lượt vẫn nhập được — sheet còn lại để trống (chỉ
giữ hàng tiêu đề) không đổi dữ liệu đã có của loại Chỉ tiêu đó. **Xoá 1
dòng khỏi sheet rồi nhập lại KHÔNG xoá dòng đó khỏi hệ thống** (nhập chỉ
thêm mới/cập nhật, không xoá) — muốn xoá hẳn 1 mã hàng/dòng, bấm nút "Xoá"
ngay tại đúng dòng đó ở bảng trong etl-admin. Một mã hàng
CHƯA được nhập Chỉ tiêu ở đúng kỳ/
chiến dịch đang xem thì KHÔNG xuất hiện trong báo cáo (không phải lỗi báo
cáo — đơn giản là CHƯA ai khai cho mã đó). Cột "SL/Doanh số/Lợi nhuận" của
"TB 15 ngày"/"TB 15 ngày cao nhất" hiện **"—"** (KHÔNG phải `0`) khi mã
hàng/siêu thị đó CHƯA TỪNG bán gì trong đúng 365 ngày lùi từ "Ngày lấy báo
cáo" — khác với Chỉ tiêu (nhập tay) cũng hiện "—" khi CHƯA ai nhập (2
nguyên nhân khác nhau, cùng ký hiệu).

**Bản 12.77 (theo yêu cầu người dùng) — BỎ HẲN "Kỳ trước liền kề"/"Kỳ
trước nữa"** (so sánh theo ĐÚNG kỳ lịch sử liền trước, có loại trừ "ngày
đang có KM khác") từng dùng riêng cho sheet "Ma hang" — THAY bằng CHÍNH 2
cột thống kê TB 15 ngày/TB 15 ngày cao nhất (đã dùng sẵn ở sheet "Chi tiết
theo siêu thị"), ĐỒNG THỜI thêm "TB 15 ngày cao nhất" vào sheet "Chi tiết
theo siêu thị" cho khớp với "TB 15 ngày" đã có. Từ bản này, **KHÔNG còn
bước loại trừ "ngày đang có KM khác" ở bất kỳ đâu trong báo cáo** (domain
`khuyenmai_sku_diem` không còn được Forecast Post đọc tới) — cả 2 công
thức thống kê đều tính trên TOÀN BỘ 365 ngày, không phân biệt ngày đó có
đang chạy KM khác hay không (xem lý do ở mục 2).

## 2. Nguồn dữ liệu

**KHÔNG có VIEW mới trên DSMART16** — tái dùng HOÀN TOÀN domain đã có sẵn
trong `dwh.ReportFacts`:

- `doanhthu_sku_nganhhang` — số liệu bán hàng THẬT, grain (STK_ID, SKU_ID,
  ngày) — xem "bc-doanh-thu-sku-nganhhang.md" cho VIEW nguồn/công thức đầy
  đủ. Đây là domain THỰC TẾ DUY NHẤT báo cáo này đọc (bản 12.77 bỏ hẳn
  `khuyenmai_sku_diem` — xem lý do ở mục 1).
- `nhaphang_sku_nganhhang` — CHỈ dùng để tra Mã NCC/Tên NCC theo mã hàng
  (domain nhập hàng có sẵn SUPP_ID/SUPP_NAME_U) — xem "bc-ke-hoach-nhap-hang.md".

Dữ liệu Chỉ tiêu (nhập tay) lưu ở 3 bảng MỚI trong `dwh` (xem CREATE TABLE
đầy đủ trong `dwh/schema.sql`):
- `dwh.ForecastPostCampaigns` — 1 chiến dịch/kỳ (Tên, Ngày bắt đầu/kết thúc
  BẮT BUỘC — CHỈ dùng để hiển thị trong ô chọn chiến dịch, từ bản 12.77
  KHÔNG còn dùng để tính độ dài kỳ so sánh nào — xem mục 1).
- `dwh.ForecastPostTargets` — Chỉ tiêu cấp MÃ HÀNG (SL/Doanh số/Lợi nhuận
  dự kiến + "Mã điểm áp dụng"/"Mã điểm loại trừ" — CÙNG kiểu phạm vi đã
  dùng ở `etl.B2BTrongLeSkus`, xem `rp-server/lib/b2bTrongLeSkus.js`).
- `dwh.ForecastPostPricing` — Chỉ tiêu cấp MÃ ĐIỂM + MÃ HÀNG (Giá bán/Giá
  KM/Scheme KM/Mã hàng tặng kèm).

**Công thức "TB 15 ngày"/"TB 15 ngày cao nhất" — XÁC NHẬN CHÍNH XÁC
14/12/2026, ÁP DỤNG CHO CẢ 2 SHEET từ bản 12.77**. Cả 2 công thức đều lùi
`AVERAGE_LOOKBACK_DAYS` = 365 ngày từ "Ngày lấy báo cáo" (mục 1) — KHÔNG
loại trừ "ngày đang có KM khác" (domain đó không còn được đọc tới):

- **"TB 15 ngày"** (cả 2 sheet, cột "SL bán"/"Doanh số"/"Lợi nhuận" ở
  "Ma hang", "SL bán"/"Doanh số" ở "Chi tiết theo siêu thị") — nguyên văn
  người dùng: *"từ ngày lấy báo cáo lùi lại 365 ngày, chia trung bình cho
  365 và nhân với 15"* — tức `(Tổng SL/Doanh số/Lợi nhuận trong 365 ngày
  lùi) ÷ 365 × 15`. Chia CỐ ĐỊNH cho 365 (KHÔNG phải số ngày thực có bán)
  — mã hàng mới bán vài tháng gần đây sẽ tự nhiên ra TB thấp hơn (đúng ý
  "pha loãng" theo cả năm).
- **"TB 15 ngày cao nhất"** (cả 2 sheet, cùng tên cột như trên) — nguyên
  văn người dùng: *"lùi từ ngày lấy báo cáo, lấy 365 ngày quá khứ và lấy
  15 ngày mà ngày bán hàng cao nhất"* — tức: trong 365 ngày đó, chọn ra
  đúng 15 NGÀY (không cần liên tiếp) có DOANH SỐ CAO NHẤT, rồi lấy trung
  bình SL/Doanh số/Lợi nhuận CỦA ĐÚNG 15 ngày đó (tổng ÷ 15) — theo yêu
  cầu người dùng, SL/Lợi nhuận lấy của ĐÚNG 15 ngày đã chọn theo doanh số
  (KHÔNG chọn top-15 riêng cho từng chỉ số).

Implement ở `topDaysAverage()`/`average15DaysAnnualized()` tại
`rp-server/lib/forecastPostCore.js` — mỗi hàm nhận 1 tham số
`isInScope(maDiem)` (hàm kiểm tra) thay vì phạm vi cố định, để dùng CHUNG
được cho cả Target (sheet "Ma hang") lẫn Pricing (sheet "Chi tiết theo
siêu thị") — sửa đổi công thức CHỈ cần sửa 2 hàm này (+ hằng số
`AVERAGE_LOOKBACK_DAYS`/`TOP_DAYS_COUNT`), không ảnh hưởng phần còn lại
của báo cáo.

**Hạn chế đã biết — cột "ĐVT"**: KHÔNG có domain nào trong hệ thống hiện
phơi sẵn đơn vị tính (Gói/Khay/Thùng...) theo mã hàng — sheet "Chi tiết
theo siêu thị" TẠM KHÔNG có cột này (file mẫu gốc có). Cần thêm sau thì
phải viết VIEW mới (JOIN `dbo.SKU_DEF` lấy cột đơn vị tính) + đồng bộ domain
mới, hoặc mở rộng domain `nhaphang_sku_nganhhang`/`doanhthu_sku_nganhhang`
sẵn có.

## 3. Các bước triển khai (ĐÚNG THỨ TỰ)

1. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` — tạo 3 bảng
   `ForecastPostCampaigns`/`Targets`/`Pricing`.
2. `git pull` + `pm2 restart hcrc-etl` (route admin mới) + `pm2 restart
   hcrc-rp-server` (báo cáo mới).
3. `cd rp-server && node scripts/seedForecastPostReport.js` — tạo báo cáo
   `bc-forecast-post` trong menu "Báo cáo MKT".
4. **Gán quyền menu** `forecast-post-campaigns` (etl-admin, Hệ thống → Vai
   trò) cho vai trò cần nhập Chỉ tiêu.
5. **Gán quyền xem báo cáo** `bc-forecast-post` (rp-user, Hệ thống → Phân
   quyền) cho vai trò cần xem.
6. Vào etl-admin → "Chiến dịch Forecast Post" — tạo 1 chiến dịch (Tên +
   Ngày bắt đầu/kết thúc kỳ), tải file mẫu GỘP (1 file .xlsx, 2 sheet
   "Ma hang"/"Chi tiet sieu thi" — có hướng dẫn cột chi tiết trong sheet
   "Hướng dẫn" của file mẫu), điền rồi nhập LẠI đúng 1 file đó.

## 4. Cách kiểm tra sau khi triển khai

1. Vào menu "Báo cáo MKT" → "Báo cáo Forecast Post", chọn đúng chiến
   dịch vừa tạo, chọn sheet "Ma hang" — phải thấy đúng các mã hàng đã
   upload Chỉ tiêu, kèm 2 nhóm cột TB 15 ngày/TB 15 ngày cao nhất (đủ 3
   cột con SL bán/Doanh số/Lợi nhuận mỗi nhóm) — hiện "—" (không phải `0`)
   nếu mã hàng đó thật sự chưa từng bán trong 365 ngày lùi từ "Ngày lấy
   báo cáo", không phải lỗi.
2. Đổi sang sheet "Chi tiết theo siêu thị" — phải thấy đúng Giá bán/Giá KM/
   Scheme KM đã nhập, kèm Tên NCC (nếu mã hàng đó có dữ liệu nhập hàng gần
   đây) và CẢ 2 nhóm cột TB 15 ngày/TB 15 ngày cao nhất (2 cột con SL
   bán/Doanh số mỗi nhóm).
3. Thử đổi ô "Ngày lấy báo cáo" sang 1 ngày QUÁ KHỨ khác — CẢ 4 nhóm cột
   TB 15 ngày/TB 15 ngày cao nhất (2 nhóm/sheet) ở CẢ 2 sheet phải đổi
   theo đúng ngày mới chọn (đều lùi từ ĐÚNG ngày này — xem mục 1/2).
4. Tiêu đề báo cáo (web/Excel/PDF) phải hiện tên chiến dịch + đúng khoảng
   ngày đang xem — theo quy tắc CLAUDE.md "Mọi báo cáo PHẢI có TIÊU ĐỀ hiện
   ngay trong sheet + ĐÚNG khoảng thời gian dữ liệu".
