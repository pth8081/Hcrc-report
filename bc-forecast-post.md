# bc-forecast-post — Báo cáo Forecast Post

## 1. Báo cáo này làm gì

Báo cáo lập kế hoạch cho 1 "kỳ" bán hàng khuyến mãi (chiến dịch, vd "HOT KỲ
2" 15-31/12) — giúp đội ngành hàng/mua hàng chuẩn bị số lượng/giá/scheme
TRƯỚC khi chiến dịch chạy thật, đối chiếu với số liệu bán hàng LỊCH SỬ (các
kỳ liền trước) để ước lượng hợp lý. Gồm 2 sheet:

- **"Ma hang"** — cấp MÃ HÀNG (toàn hệ thống hoặc theo phạm vi siêu thị đã
  khai) — SL/Doanh số/Lợi nhuận DỰ KIẾN bán (nhập tay), đối chiếu với SL/
  Doanh số/Lợi nhuận THỰC TẾ của 2 kỳ liền trước (cùng độ dài với kỳ đang
  lập kế hoạch) + "Doanh số TB 15 ngày cao nhất" (mốc "đỉnh điểm" từng đạt
  được, xem công thức ở mục 2).
- **"Chi tiết theo siêu thị"** — cấp MÃ ĐIỂM + MÃ HÀNG — Giá bán/Giá KM/
  Scheme KM/Mã hàng tặng kèm (nhập tay, TRƯỚC khi IT cài khuyến mãi thật
  lên DSMART16), đối chiếu SL/Doanh số bán TRUNG BÌNH 15 ngày gần nhất
  (THỰC TẾ, tự động).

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
cáo — đơn giản là CHƯA ai khai cho mã đó). Cột "SL/Doanh số/Lợi nhuận bán"
của 2 kỳ liền trước hiện `0` (không phải "—") khi mã hàng đó THỰC SỰ không
bán được gì trong kỳ đó — khác với Chỉ tiêu (nhập tay) hiện "—" khi CHƯA ai
nhập.

**"Đã trừ ngày KM khác" nghĩa là gì**: khi tính số liệu LỊCH SỬ làm nền so
sánh (2 kỳ liền trước, và mốc "cao nhất"), hệ thống LOẠI BỎ những ngày mã
hàng đó ĐANG có 1 chương trình khuyến mãi KHÁC đang chạy (dù ở Push Sale
hay Forecast Post trước đó) — tránh lấy nhầm mức bán ĐÃ ĐƯỢC KM đẩy lên làm
"mức bán thường" để so sánh, theo đúng yêu cầu người dùng (12/12/2026):
*"Loại bỏ NHỮNG NGÀY mã hàng đó ĐÃ đang khuyến mãi (đợt KM trước) ra khỏi
số TB — lấy đúng mức bán THƯỜNG làm nền".*

Việc loại trừ này tính **THEO ĐÚNG TỪNG SIÊU THỊ** (vì `khuyenmai_sku_diem`
ghi nhận khuyến mãi theo từng Mã Điểm, không phải toàn chuỗi) — 1 siêu thị
đang chạy KM khác thì CHỈ loại ngày đó ở ĐÚNG siêu thị ấy, các siêu thị khác
trong cùng phạm vi vẫn tính bình thường nếu đang bán thường. Một ngày chỉ
bị loại HOÀN TOÀN khỏi mẫu số (số ngày dùng để chia ra trung bình) khi
**TẤT CẢ** siêu thị trong phạm vi đang xét (Áp dụng/Loại trừ của Chỉ tiêu
hoặc Mã ST của Giá-Scheme KM) đều đang có KM khác vào đúng ngày đó.

## 2. Nguồn dữ liệu

**KHÔNG có VIEW mới trên DSMART16** — tái dùng HOÀN TOÀN 2 domain đã có sẵn
trong `dwh.ReportFacts`:

- `doanhthu_sku_nganhhang` — số liệu bán hàng THẬT, grain (STK_ID, SKU_ID,
  ngày) — xem "bc-doanh-thu-sku-nganhhang.md" cho VIEW nguồn/công thức đầy
  đủ.
- `khuyenmai_sku_diem` — khoảng ngày hiệu lực khuyến mãi THẬT (NgayBatDau/
  NgayKetThuc theo từng siêu thị), dùng để xác định "ngày đang có KM khác"
  — xem "bc-push-sale.md" mục nguồn dữ liệu.
- `nhaphang_sku_nganhhang` — CHỈ dùng để tra Mã NCC/Tên NCC theo mã hàng
  (domain nhập hàng có sẵn SUPP_ID/SUPP_NAME_U) — xem "bc-ke-hoach-nhap-hang.md".

Dữ liệu Chỉ tiêu (nhập tay) lưu ở 3 bảng MỚI trong `dwh` (xem CREATE TABLE
đầy đủ trong `dwh/schema.sql`):
- `dwh.ForecastPostCampaigns` — 1 chiến dịch/kỳ (Tên, Ngày bắt đầu/kết thúc
  BẮT BUỘC — dùng để tính đúng độ dài "Kỳ trước liền kề"/"Kỳ trước nữa").
- `dwh.ForecastPostTargets` — Chỉ tiêu cấp MÃ HÀNG (SL/Doanh số/Lợi nhuận
  dự kiến + "Mã điểm áp dụng"/"Mã điểm loại trừ" — CÙNG kiểu phạm vi đã
  dùng ở `etl.B2BTrongLeSkus`, xem `rp-server/lib/b2bTrongLeSkus.js`).
- `dwh.ForecastPostPricing` — Chỉ tiêu cấp MÃ ĐIỂM + MÃ HÀNG (Giá bán/Giá
  KM/Scheme KM/Mã hàng tặng kèm).

**⚠️ Giả định CHƯA xác nhận 100% với người dùng — cột "Doanh số TB 15 ngày
cao nhất"** (sheet "Ma hang"): file mẫu gốc đơn vị gửi ("HOT_KY_2.xlsx") có
cột này là GIÁ TRỊ TĨNH (không phải công thức Excel), không suy ngược được
chính xác. Người dùng xác nhận ngắn gọn (12/12/2026): *"Lấy 15 ngày cao
nhất trong kỳ"*. Đã triển khai theo cách hiểu: quét MỌI cửa sổ 15-ngày-
liên-tiếp trong 90 ngày gần nhất TRƯỚC ngày bắt đầu chiến dịch, mỗi cửa sổ
tính Doanh số TB/NGÀY KHÔNG PHẢI ngày khuyến mãi (loại ngày KM khỏi cả tử
số lẫn mẫu số), lấy cửa sổ có TB CAO NHẤT. Nếu sau khi dùng thử thấy KHÔNG
khớp kỳ vọng — SỬA 2 hằng số `SCAN_LOOKBACK_DAYS`/`BEST_WINDOW_DAYS` và hàm
`bestWindowAverage()` ở `rp-server/lib/forecastPostCore.js`, KHÔNG ảnh
hưởng phần còn lại của báo cáo.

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
   upload Chỉ tiêu, kèm số liệu Kỳ trước liền kề/Kỳ trước nữa (có thể bằng
   `0` nếu mã hàng đó thật sự chưa từng bán trong kỳ đó, không phải lỗi).
2. Đổi sang sheet "Chi tiết theo siêu thị" — phải thấy đúng Giá bán/Giá KM/
   Scheme KM đã nhập, kèm Tên NCC (nếu mã hàng đó có dữ liệu nhập hàng gần
   đây) và SL/Doanh số TB 15 ngày.
3. Thử đổi "Chọn khoảng ngày theo" sang "Theo dải ngày" — chọn 1 khoảng
   ngày khác ngày chiến dịch — số liệu Kỳ trước liền kề/nữa phải đổi theo
   đúng khoảng ngày mới chọn (không còn tính từ ngày chiến dịch).
4. Tiêu đề báo cáo (web/Excel/PDF) phải hiện tên chiến dịch + đúng khoảng
   ngày đang xem — theo quy tắc CLAUDE.md "Mọi báo cáo PHẢI có TIÊU ĐỀ hiện
   ngay trong sheet + ĐÚNG khoảng thời gian dữ liệu".
