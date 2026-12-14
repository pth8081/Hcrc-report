# bc-forecast-post — Báo cáo Forecast Post

## 1. Báo cáo này làm gì

Báo cáo lập kế hoạch cho 1 "kỳ" bán hàng khuyến mãi (chiến dịch, vd "HOT KỲ
2" 15-31/12) — giúp đội ngành hàng/mua hàng chuẩn bị số lượng/giá/scheme
TRƯỚC khi chiến dịch chạy thật, đối chiếu với số liệu bán hàng LỊCH SỬ
(thống kê TB 15 ngày — xem công thức mục 2) để ước lượng hợp lý. Gồm 2
sheet:

- **"Ma hang"** — cấp MÃ HÀNG (toàn hệ thống hoặc theo phạm vi siêu thị đã
  khai) — Giá bán/Giá KM/Scheme KM/Mã hàng tặng kèm/HOT/Đơn vị sản phẩm
  (nhập tay, TRƯỚC khi IT cài khuyến mãi thật lên DSMART16 — bản 12.85,
  THAY HẲN 3 cột SL/Doanh số/Lợi nhuận DỰ KIẾN cũ đã dư thừa từ khi có TB
  15 ngày/TB 15 ngày cao nhất tự tính ở bản 12.77), đối chiếu với SL/
  Doanh số/Lợi nhuận THỰC TẾ của **"TB 15 ngày"** (trung bình thường) VÀ
  **"TB 15 ngày cao nhất"** (mốc "đỉnh điểm" từng đạt được) — MỖI cột thống
  kê đều có đủ 3 cột con SL bán/Doanh số/Lợi nhuận (xem công thức ở mục 2).
- **"Chi tiết theo siêu thị"** — cấp MÃ ĐIỂM + MÃ HÀNG — Giá bán/Giá KM/
  Scheme KM/Mã hàng tặng kèm (nhập tay, TRƯỚC khi IT cài khuyến mãi thật
  lên DSMART16 — **ĐỘC LẬP** với bộ Giá/Scheme ở sheet "Ma hang" bên trên,
  không tự đồng bộ 2 chiều), đối chiếu với CÙNG 2 cột thống kê **"TB 15
  ngày"**/**"TB 15 ngày cao nhất"** như sheet "Ma hang" — nhưng MỖI cột
  chỉ có 2 cột con SL bán/Doanh số (sheet này không có khái niệm Lợi
  nhuận). Thêm 3 cột cuối (bản 12.85) — xem công thức đầy đủ ở mục 2:
  **"Tồn kho ngày TODAY"**, **"Sản lượng bán đến ngày khuyến mại"**,
  **"Số lượng dự kiến phải đặt hàng trước ngày khuyến mại"**.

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
  BẮT BUỘC — Ngày bắt đầu TỪ BẢN 12.85 còn dùng làm "ngày khuyến mại" cho
  công thức "Sản lượng bán đến ngày KM"/"Số lượng dự kiến đặt hàng" ở mục
  2, trước đó CHỈ dùng để hiển thị trong ô chọn chiến dịch).
- `dwh.ForecastPostTargets` — Chỉ tiêu cấp MÃ HÀNG: "Mã điểm áp dụng"/"Mã
  điểm loại trừ" (CÙNG kiểu phạm vi đã dùng ở `etl.B2BTrongLeSkus`, xem
  `rp-server/lib/b2bTrongLeSkus.js`) + Giá bán/Giá KM/Scheme KM/Mã hàng
  tặng kèm/HOT/Đơn vị sản phẩm (bản 12.85 — THAY HẲN 3 cột SL/Doanh số/
  Lợi nhuận dự kiến cũ, xem mục 1).
- `dwh.ForecastPostPricing` — Chỉ tiêu cấp MÃ ĐIỂM + MÃ HÀNG (Giá bán/Giá
  KM/Scheme KM/Mã hàng tặng kèm) — ĐỘC LẬP với bộ Giá/Scheme ở
  `ForecastPostTargets` (2 bảng/2 bộ giá trị riêng, KHÔNG đồng bộ 2
  chiều — admin tự nhập đúng cả 2 nếu cần).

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

**3 cột "Tồn kho ngày TODAY"/"Sản lượng bán đến ngày khuyến mại"/"Số lượng
dự kiến phải đặt hàng trước ngày khuyến mại"** (sheet "Chi tiết theo siêu
thị", bản 12.85, theo yêu cầu người dùng — file mẫu
"Demo-Forecast-Post-2-sheet") — đọc THÊM domain `tonkho_sku` (ĐÃ dùng cho
`bc-ton-kho-0`/`bc-top-200-sale`), xem `rp-server/lib/forecastPostCore.js`
(`fetchStockMap()`/`sumStockForPricingRow()`):

- **"Tồn kho ngày TODAY"** — tồn kho GẦN NHẤT tính đến LÚC CHẠY báo cáo
  (bao gồm cả đồng bộ HÔM NAY nếu đã chạy, KHÁC `bc-ton-kho-0` cố ý lùi 1
  ngày), cộng dồn MỌI mã kho HIỆN TẠI (`MaStkMoi`) thuộc đúng Mã ST của
  dòng đó; dòng Mã ST = "All" (giá/scheme giống nhau toàn chuỗi) → cộng
  dồn tồn kho TOÀN CHUỖI (mọi siêu thị đang hoạt động) — đúng tinh thần
  "All khớp MỌI siêu thị" đã dùng cho TB 15 ngày.
- **"Sản lượng bán đến ngày khuyến mại"** — nguyên văn người dùng: *"SL
  bán tự nhiên mỗi ngày (lấy từ TB 15 ngày) × số ngày còn lại tới ngày
  khuyến mại"* — "ngày khuyến mại" = **Ngày bắt đầu** của chiến dịch
  (`dwh.ForecastPostCampaigns.StartDate`); "SL bán tự nhiên mỗi ngày" =
  `soLuongTB15Ngay ÷ 15` (quy TB15Ngày — vốn là TỔNG 15 ngày — về đúng 1
  ngày); "số ngày còn lại" = Ngày bắt đầu − "Ngày lấy báo cáo", ĐÃ QUA
  Ngày bắt đầu (âm) → 0 (không lùi). Mã hàng CHƯA CÓ lịch sử bán (TB 15
  ngày = "—") → cột này hiện **`0`** (không phải "—") — không có mức bán
  tự nhiên nào để chiếu trước khi KM bắt đầu, coi như 0 là hợp lý.
- **"Số lượng dự kiến phải đặt hàng trước ngày khuyến mại"** — nguyên văn
  người dùng: *"TB15 cao nhất − (Tồn kho TODAY − Sản lượng bán đến ngày
  KM), tối thiểu 0"*. Mã hàng CHƯA CÓ lịch sử bán (TB 15 ngày cao nhất =
  "—") → theo yêu cầu người dùng, nhân "TB 15 ngày cao nhất" lên **×1.5**
  làm nền TẠM trước khi trừ — vì chính giá trị của dòng đó không có gì để
  nhân lên (1.5 × "không tồn tại" không ra số có nghĩa), nền TẠM này lấy
  từ **TRUNG BÌNH "TB 15 ngày cao nhất" của CÁC MÃ HÀNG KHÁC CÓ lịch sử
  trong CÙNG lượt chạy báo cáo** (xem `resolveOrderBaseline()`) rồi mới
  nhân ×1.5 — KHÔNG mã hàng nào trong CẢ sheet có lịch sử (hiếm, cả chiến
  dịch toàn hàng mới) → vẫn hiện "—" (không có cách nào ước lượng).

**Hạn chế đã biết — cột "ĐVT" ở sheet "Chi tiết theo siêu thị"**: KHÔNG có
domain nào trong hệ thống hiện phơi sẵn đơn vị tính (Gói/Khay/Thùng...)
theo mã hàng ở CẤP MÃ ĐIỂM — sheet "Chi tiết theo siêu thị" TẠM KHÔNG có
cột này. **Sheet "Ma hang" (bản 12.85) ĐÃ CÓ cột "Đơn vị sản phẩm"** —
nhập tay CẤP MÃ HÀNG (không theo từng siêu thị), đủ dùng cho hầu hết
trường hợp (đơn vị tính thường KHÔNG đổi theo siêu thị). Cần thêm cho
sheet "Chi tiết theo siêu thị" thì phải viết VIEW mới (JOIN `dbo.SKU_DEF`
lấy cột đơn vị tính) + đồng bộ domain mới, hoặc mở rộng domain
`nhaphang_sku_nganhhang`/`doanhthu_sku_nganhhang` sẵn có.

## 3. Các bước triển khai (ĐÚNG THỨ TỰ)

**Lần đầu tạo báo cáo** (CÓ đổi schema CSDL):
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

**Bản 12.85** (đổi cột sheet "Ma hang" + thêm Tồn kho/Sản lượng/Đặt hàng ở
"Chi tiết theo siêu thị") — CÓ đổi schema CSDL (thêm cột, KHÔNG xoá/đổi
kiểu cột cũ, an toàn với dữ liệu đã nhập):
1. `git pull origin main`.
2. Chạy LẠI `dwh/schema.sql` trên CSDL `HCRC_DWH` — tự thêm 6 cột mới
   (`GiaBan`/`GiaKM`/`SchemeKM`/`MaHangTangKem`/`Hot`/`DonViSanPham`) vào
   `dwh.ForecastPostTargets` — BẮT BUỘC chạy TRƯỚC bước 3/4 (đúng quy tắc
   "schema trước code" của dự án — sai thứ tự sẽ gặp lỗi `Invalid column
   name` ngay khi mở báo cáo/trang Chiến dịch Forecast Post).
3. `pm2 restart hcrc-etl` + `pm2 restart hcrc-rp-server`.
4. Build lại `etl-admin` (bảng Targets đổi cột hiển thị) VÀ `rp-user`
   (không bắt buộc — cột mới render qua cơ chế chung, nhưng build lại cho
   chắc) rồi deploy.
5. Dữ liệu Targets ĐÃ NHẬP TRƯỚC bản 12.85 (3 cột SL/Doanh số/Lợi nhuận dự
   kiến cũ) **KHÔNG tự chuyển đổi** sang Giá/Scheme/HOT/ĐVT — admin cần mở
   lại "Chiến dịch Forecast Post", nhập LẠI file Targets theo khuôn cột
   MỚI (tải file mẫu mới nhất ngay trên trang) cho những chiến dịch vẫn
   còn dùng.

## 4. Cách kiểm tra sau khi triển khai

1. Vào menu "Báo cáo MKT" → "Báo cáo Forecast Post", chọn đúng chiến
   dịch vừa tạo, chọn sheet "Ma hang" — phải thấy đúng các mã hàng đã
   upload Chỉ tiêu, cột Giá bán/Giá KM/Scheme KM/%KM/Mã hàng tặng kèm/
   HOT/Đơn vị sản phẩm đúng như đã nhập, kèm 2 nhóm cột TB 15 ngày/TB 15
   ngày cao nhất (đủ 3 cột con SL bán/Doanh số/Lợi nhuận mỗi nhóm) — hiện
   "—" (không phải `0`) nếu mã hàng đó thật sự chưa từng bán trong 365
   ngày lùi từ "Ngày lấy báo cáo", không phải lỗi.
2. Đổi sang sheet "Chi tiết theo siêu thị" — phải thấy đúng Giá bán/Giá KM/
   Scheme KM đã nhập (ĐỘC LẬP với sheet "Ma hang", có thể khác giá trị),
   kèm Tên NCC (nếu mã hàng đó có dữ liệu nhập hàng gần đây), CẢ 2 nhóm
   cột TB 15 ngày/TB 15 ngày cao nhất, và 3 cột cuối "Tồn kho ngày TODAY"/
   "Sản lượng bán đến ngày khuyến mại"/"Số lượng dự kiến phải đặt hàng
   trước ngày khuyến mại" — đối chiếu 1-2 dòng với `tonkho_sku`/tính tay
   theo đúng công thức ở mục 2.
3. Thử đổi ô "Ngày lấy báo cáo" sang 1 ngày QUÁ KHỨ khác — CẢ 4 nhóm cột
   TB 15 ngày/TB 15 ngày cao nhất (2 nhóm/sheet) ở CẢ 2 sheet phải đổi
   theo đúng ngày mới chọn (đều lùi từ ĐÚNG ngày này — xem mục 1/2); "Sản
   lượng bán đến ngày KM"/"Số lượng dự kiến đặt hàng" cũng đổi theo (số
   ngày còn lại tới Ngày bắt đầu chiến dịch thay đổi).
4. Tiêu đề báo cáo (web/Excel/PDF) phải hiện tên chiến dịch + đúng khoảng
   ngày đang xem — theo quy tắc CLAUDE.md "Mọi báo cáo PHẢI có TIÊU ĐỀ hiện
   ngay trong sheet + ĐÚNG khoảng thời gian dữ liệu".
