# bc-forecast-post — Báo cáo Forecast Post

## 1. Báo cáo này làm gì

Báo cáo lập kế hoạch cho 1 "kỳ" bán hàng khuyến mãi (chiến dịch, vd "HOT KỲ
2" 15-31/12) — giúp đội ngành hàng/mua hàng chuẩn bị số lượng/giá/scheme
TRƯỚC khi chiến dịch chạy thật, đối chiếu với số liệu bán hàng LỊCH SỬ
(thống kê TB 15 ngày — xem công thức mục 1.1) để ước lượng hợp lý. Gồm 2
sheet:

- **"Ma hang"** — cấp MÃ HÀNG (toàn hệ thống hoặc theo phạm vi siêu thị đã
  khai) — Giá bán/Giá KM/Scheme KM/Mã hàng tặng kèm/HOT/Đơn vị sản phẩm
  (nhập tay, TRƯỚC khi IT cài khuyến mãi thật lên DSMART16 — bản 12.85,
  THAY HẲN 3 cột SL/Doanh số/Lợi nhuận DỰ KIẾN cũ đã dư thừa từ khi có TB
  15 ngày/Tổng 15 ngày cao nhất tự tính ở bản 12.77), đối chiếu với SL/
  Doanh số/Lợi nhuận THỰC TẾ của **"TB 15 ngày"** (trung bình thường) VÀ
  **"Tổng 15 ngày cao nhất"** (mốc "đỉnh điểm" từng đạt được, ĐỔI TÊN từ
  "TB 15 ngày cao nhất" ở bản ĐÍNH CHÍNH 16/12/2026 — xem mục 1.1) — MỖI
  cột thống kê đều có đủ 3 cột con SL bán/Doanh số/Lợi nhuận (xem công
  thức ở mục 1.1).
- **"Chi tiết theo siêu thị"** — cấp MÃ ĐIỂM + MÃ HÀNG — Giá bán/Giá KM/
  Scheme KM/Mã hàng tặng kèm (nhập tay, TRƯỚC khi IT cài khuyến mãi thật
  lên DSMART16 — **ĐỘC LẬP** với bộ Giá/Scheme ở sheet "Ma hang" bên trên,
  không tự đồng bộ 2 chiều), đối chiếu với CÙNG 2 cột thống kê **"TB 15
  ngày"**/**"Tổng 15 ngày cao nhất"** như sheet "Ma hang" — nhưng MỖI cột
  chỉ có 2 cột con SL bán/Doanh số (sheet này không có khái niệm Lợi
  nhuận). Thêm 3 cột cuối (bản 12.85) — xem công thức đầy đủ ở mục 1.2:
  **"Tồn kho ngày TODAY"**, **"Sản lượng bán đến ngày khuyến mại"**,
  **"Số lượng dự kiến phải đặt hàng trước ngày khuyến mại"**.
  **"Mã ST loại trừ"** (bản mới, theo yêu cầu người dùng — "áp dụng 32
  siêu thị thì không thể ghi 32 điểm nữa, chỉ ghi All là loại trừ vài siêu
  thị thôi") — cột tuỳ chọn, CHỈ có tác dụng khi "Mã ST" đang là "All":
  gõ danh sách Mã Điểm cách nhau dấu phẩy (vd "10041, 10061") = áp dụng
  giá/scheme này cho TẤT CẢ siêu thị TRỪ những điểm đã liệt kê — khỏi phải
  gõ hết từng điểm còn lại khi áp dụng cho phần lớn chuỗi. **BUNG RA từng
  dòng/Mã Điểm thật** (ĐÍNH CHÍNH 16/12/2026, theo yêu cầu người dùng —
  TRƯỚC ĐÂY 1 dòng khai "Mã ST = All (trừ ...)" chỉ hiện ĐÚNG 1 dòng với
  cột "Mã ST"/"Tên ST" ghi literal "All"/"Tất cả siêu thị (trừ ...)", SAI
  tinh thần "1 dòng = 1 (mã hàng, siêu thị)" của sheet này) — báo cáo tự
  liệt kê ra TỪNG Mã Điểm ĐANG HOẠT ĐỘNG (theo đúng `etl.DiemStkMapping` —
  "file ánh xạ mã STK", bỏ các mã trong "Mã ST loại trừ") thành N dòng
  riêng, mỗi dòng giữ nguyên Giá/KM/Scheme của dòng gốc nhưng TB 15 ngày/
  Tổng 15 ngày cao nhất/Tồn kho TODAY/3 cột cuối đều tính RIÊNG cho ĐÚNG 1
  siêu thị đó (không còn cộng dồn cả chuỗi như trước). Mirror ĐÚNG cơ chế
  "Mã điểm áp dụng"="All" + "Mã điểm loại trừ" đã có ở sheet "Ma hang".

**Bộ lọc "Ngày lấy báo cáo" (bỏ trống = hôm nay)** — báo cáo này KHÔNG có bộ
lọc dải ngày/tháng như các báo cáo khác (đặc thù lập kế hoạch) — CHỈ 1 ô
chọn NGÀY DUY NHẤT, mặc định hôm nay. CẢ 2 cột TB 15 ngày/Tổng 15 ngày cao
nhất (ở CẢ 2 sheet) đều tính LÙI từ ĐÚNG ngày này (xem công thức mục 1.1) —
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
ngay tại đúng dòng đó ở bảng trong etl-admin.

**LƯU Ý QUAN TRỌNG khi nhập file (sửa lỗi thật phát hiện trên production)**:
PHẢI dùng ĐÚNG file hiện tại — tải lại qua nút "Xuất Excel" (nếu chiến
dịch đã có dữ liệu) hoặc "Tải file mẫu" (nếu nhập mới), KHÔNG dùng lại
file mẫu CŨ đã thiếu cột (vd file tải từ TRƯỚC bản 12.85 chỉ có 4 cột
Mã hàng/Tên hàng/Mã điểm áp dụng/Mã điểm loại trừ, thiếu hẳn 6 cột Giá
bán/Giá KM/Scheme KM/Mã hàng tặng kèm/HOT/Đơn vị sản phẩm). Từ bản sửa
lỗi này, hệ thống sẽ BÁO LỖI RÕ RÀNG ngay khi thiếu bất kỳ cột nào trong
số đó (thay vì âm thầm coi "thiếu cột" là "mọi dòng để trống", ghi `NULL`
đè lên dữ liệu ĐÃ nhập trước đó mà không ai biết — đúng sự cố thật đã gặp:
nhập file thiếu cột, hệ thống báo "Nhập dữ liệu" thành công bình thường,
nhưng toàn bộ cột Giá/Scheme/HOT của MỌI mã hàng trong chiến dịch bị xoá
sạch về trống).

Một mã hàng
CHƯA được nhập Chỉ tiêu ở đúng kỳ/
chiến dịch đang xem thì KHÔNG xuất hiện trong báo cáo (không phải lỗi báo
cáo — đơn giản là CHƯA ai khai cho mã đó). Cột "SL/Doanh số/Lợi nhuận" của
"TB 15 ngày"/"Tổng 15 ngày cao nhất" hiện **"—"** (KHÔNG phải `0`) khi mã
hàng/siêu thị đó CHƯA TỪNG bán gì trong đúng 365 ngày lùi từ "Ngày lấy báo
cáo" — khác với Chỉ tiêu (nhập tay) cũng hiện "—" khi CHƯA ai nhập (2
nguyên nhân khác nhau, cùng ký hiệu).

**Mã hàng CÓ bán thật nhưng vẫn hiện "—"?** — kiểm tra ĐÚNG mã hàng có bán
ở MÃ ĐIỂM nào, rồi đối chiếu với "Mã điểm loại trừ" (sheet "Ma hang")/"Mã
ST loại trừ" (sheet "Chi tiết theo siêu thị") của CHÍNH dòng Chỉ tiêu đó —
nếu TOÀN BỘ mã điểm có bán đều nằm trong danh sách loại trừ, "—" là ĐÚNG
(không có doanh số nào tính vào phạm vi áp dụng của dòng Chỉ tiêu đó),
KHÔNG phải lỗi báo cáo.

**Bản 12.77 (theo yêu cầu người dùng) — BỎ HẲN "Kỳ trước liền kề"/"Kỳ
trước nữa"** (so sánh theo ĐÚNG kỳ lịch sử liền trước, có loại trừ "ngày
đang có KM khác") từng dùng riêng cho sheet "Ma hang" — THAY bằng CHÍNH 2
cột thống kê TB 15 ngày/TB 15 ngày cao nhất (đã dùng sẵn ở sheet "Chi tiết
theo siêu thị"), ĐỒNG THỜI thêm "TB 15 ngày cao nhất" vào sheet "Chi tiết
theo siêu thị" cho khớp với "TB 15 ngày" đã có. Từ bản này, **KHÔNG còn
bước loại trừ "ngày đang có KM khác" ở bất kỳ đâu trong báo cáo** (domain
`khuyenmai_sku_diem` không còn được Forecast Post đọc tới) — cả 2 công
thức thống kê đều tính trên TOÀN BỘ 365 ngày, không phân biệt ngày đó có
đang chạy KM khác hay không.

**ĐÍNH CHÍNH 16/12/2026 (theo yêu cầu người dùng) — "TB 15 ngày cao nhất"
ĐỔI TÊN thành "Tổng 15 ngày cao nhất"** — cột này TRƯỚC ĐÂY (bản 12.77)
tính SAI: lấy tổng SL/Doanh số/Lợi nhuận của 15 ngày bán tốt nhất rồi CHIA
CHO 15 (ra bình quân/ngày) — khác ĐƠN VỊ với "TB 15 ngày" bên cạnh (vốn
LUÔN LÀ 1 TỔNG 15-ngày-quy-đổi, xem công thức bên dưới) — gây ra nghịch lý
SAI thấy rõ trên báo cáo thật: "Tổng 15 ngày cao nhất" của 1 mã hàng hiện
THẤP HƠN "TB 15 ngày" của CHÍNH mã đó, dù 15 ngày bán tốt nhất không thể
nào thấp hơn mức trung bình cả năm. Từ bản này, cột đổi tên thành **"Tổng
15 ngày cao nhất"** và KHÔNG còn chia cho 15 — trả về ĐÚNG tổng SL/Doanh
số/Lợi nhuận của 15 ngày bán tốt nhất (cùng đơn vị "tổng 15 ngày" với "TB
15 ngày"). "Số lượng dự kiến phải đặt hàng" (mục 1.2) nhờ đó cũng tính
ĐÚNG hơn — trước đây lấy nhầm 1 mức BÌNH QUÂN/NGÀY làm "nền" đặt hàng cho
CẢ 15 ngày, ra số đặt hàng thấp hơn nhiều so với nhu cầu thật.

### 1.1. Công thức "TB 15 ngày" / "Tổng 15 ngày cao nhất" — áp dụng CẢ 2 sheet

Cả 2 công thức đều lùi 365 ngày từ "Ngày lấy báo cáo" (mục trên), KHÔNG
loại trừ ngày đang có KM khác (xem lý do ở mục 1 phía trên):

- **"TB 15 ngày"** (cột "SL bán"/"Doanh số"/"Lợi nhuận" ở cả 2 sheet) —
  nói đơn giản: lấy TỔNG số lượng/doanh số/lợi nhuận bán được trong 365
  ngày gần nhất, CHIA cho 365 rồi NHÂN với 15 — ra mức bán quy đổi về "1
  đợt 15 ngày điển hình" (ĐÂY LÀ 1 TỔNG, không phải bình quân/ngày — "TB"
  ở đây là viết tắt quen dùng, không phải "chia cho 15"). Luôn chia cho
  **đúng 365** (không phải số ngày thực sự có bán) — mã hàng mới bán vài
  tháng gần đây sẽ tự nhiên ra số THẤP hơn mã bán quanh năm (coi như "pha
  loãng" đều cho cả năm, không phải lỗi).
- **"Tổng 15 ngày cao nhất"** (ĐỔI TÊN 16/12/2026, xem ĐÍNH CHÍNH ở trên)
  — nói đơn giản: trong 365 ngày đó, tìm ra đúng 15 NGÀY (không cần liền
  nhau) có DOANH SỐ CAO NHẤT, rồi CỘNG DỒN (KHÔNG chia cho 15) số lượng/
  doanh số/lợi nhuận của ĐÚNG 15 ngày đó (không phải chọn riêng ngày cao
  nhất cho từng chỉ số) — hiểu là "nếu bán được như những ngày BÁN TỐT
  NHẤT từng có, thì CẢ 15 NGÀY đó cộng lại sẽ là bao nhiêu".
- Mã hàng CHƯA TỪNG bán gì trong 365 ngày lùi từ "Ngày lấy báo cáo" → cả 2
  cột đều hiện **"—"** (không phải `0`) — khác hẳn trường hợp "chưa ai
  nhập Chỉ tiêu" (cũng hiện "—" nhưng do lý do khác, xem đoạn trên).

### 1.2. 3 cột "Tồn kho ngày TODAY" / "Sản lượng bán đến ngày khuyến mại" / "Số lượng dự kiến phải đặt hàng" — sheet "Chi tiết theo siêu thị"

Mục đích: giúp ngành hàng biết TRƯỚC ngày khuyến mại bắt đầu, cần đặt
thêm BAO NHIÊU hàng nữa để đủ bán hết đợt KM mà không thiếu/thừa quá
nhiều. "Ngày khuyến mại" ở đây LUÔN LUÔN là **Ngày bắt đầu** đã khai khi
tạo chiến dịch (etl-admin → "Chiến dịch Forecast Post").

- **"Tồn kho ngày TODAY"** — số lượng tồn kho GẦN NHẤT tính đến LÚC CHẠY
  báo cáo (không phải tồn hôm qua), cộng dồn mọi mã kho hiện tại thuộc
  đúng siêu thị của dòng đó; dòng "Mã ST = All" (giá/scheme áp dụng chung
  toàn chuỗi) → cộng dồn tồn kho của CẢ CHUỖI.
- **"Sản lượng bán đến ngày khuyến mại"** — ước tính sẽ bán tự nhiên được
  bao nhiêu TỪ HÔM NAY cho tới đúng Ngày bắt đầu KM, nếu cứ bán đều như
  mức "TB 15 ngày" ở trên. Công thức: lấy "TB 15 ngày" (vốn là TỔNG của
  15 ngày) chia cho 15 để ra mức bán TRUNG BÌNH 1 NGÀY, rồi NHÂN với số
  ngày còn lại từ hôm nay tới Ngày bắt đầu KM. Nếu Ngày bắt đầu KM đã qua
  rồi (còn 0 ngày hoặc âm) → ra `0`. Mã hàng chưa có lịch sử bán (TB 15
  ngày = "—") → cột này hiện **`0`** (không phải "—"), vì không có mức
  bán tự nhiên nào để ước tính trước khi KM bắt đầu.
- **"Số lượng dự kiến phải đặt hàng trước ngày khuyến mại"** — công thức:
  `Tổng 15 ngày cao nhất − (Tồn kho ngày TODAY − Sản lượng bán đến ngày
  KM)`, nếu ra số ÂM thì hiện `0` (nghĩa là tồn kho hiện tại đã đủ, không
  cần đặt thêm). Nói cách khác: đủ hàng bán hết công suất ("Tổng 15 ngày
  cao nhất") ngay tại thời điểm KM bắt đầu, sau khi trừ đi phần tồn kho
  còn lại lúc đó.
  - **Trường hợp đặc biệt — mã hàng CHƯA CÓ lịch sử bán** (hàng mới, "Tổng
    15 ngày cao nhất" = "—"): không thể lấy "—" nhân lên được, nên hệ
    thống tạm dùng **trung bình "Tổng 15 ngày cao nhất" của CÁC MÃ HÀNG
    KHÁC đã có lịch sử, trong CÙNG lượt chạy báo cáo này**, rồi NHÂN lên
    **×1.5** làm mức nền tạm thời (giả định hàng mới có thể bán tốt hơn
    mức trung bình chung của đợt KM, tránh báo cáo luôn gợi ý "0, không
    cần đặt" cho hàng hoàn toàn mới — vô lý nếu tồn kho đang trống sạch).
    Nếu CẢ SHEET không có mã hàng nào từng bán (toàn bộ đều là hàng mới,
    rất hiếm) → không có gì để lấy trung bình, cột này hiện "—".

## 2. Nguồn dữ liệu

**KHÔNG có VIEW mới trên DSMART16** — tái dùng HOÀN TOÀN domain đã có sẵn
trong `dwh.ReportFacts`:

- `doanhthu_sku_nganhhang` — số liệu bán hàng THẬT, grain (STK_ID, SKU_ID,
  ngày) — xem "bc-doanh-thu-sku-nganhhang.md" cho VIEW nguồn/công thức đầy
  đủ. Đây là domain THỰC TẾ DUY NHẤT báo cáo này đọc (bản 12.77 bỏ hẳn
  `khuyenmai_sku_diem` — xem lý do ở mục 1).
  - **LỖI THẬT đã gặp (bản 12.96, khiến TB 15 ngày/TB 15 ngày cao nhất ra
    rỗng dù dữ liệu doanh thu thật tồn tại)**: `Dimensions.STK_ID` của
    domain này KHÔNG được VIEW nguồn RTRIM (CHAR đệm khoảng trắng, vd
    `"12171       "`) — khác hẳn `etl.DiemStkMapping` (đã gọn sẵn), so
    sánh chuỗi JS coi 2 giá trị KHÁC NHAU dù nhìn giống hệt. Đã sửa bằng
    `.trim()` ngay khi đọc `dims.STK_ID` ở `fetchRawDailyRows()`
    (`lib/forecastPostCore.js`) — CÙNG lỗi/CÙNG domain với Top 200 Sale
    (xem "bc-top-200-sale.md" mục 2), chỉ khác file. Báo cáo MỚI dùng
    domain này sau này PHẢI nhớ `.trim()` STK_ID tương tự.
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

**Công thức đầy đủ (ý nghĩa nghiệp vụ, bằng lời) của "TB 15 ngày"/"Tổng 15
ngày cao nhất" và 3 cột "Tồn kho ngày TODAY"/"Sản lượng bán đến ngày
khuyến mại"/"Số lượng dự kiến phải đặt hàng" — xem mục 1.1/1.2 phía
trên.** Phần dưới đây CHỈ liệt kê nguồn/hàm kỹ thuật tương ứng, dùng khi
sửa code hoặc điều tra lỗi số liệu:

- "TB 15 ngày"/"Tổng 15 ngày cao nhất" (mục 1.1) — implement ở
  `topDaysAverage()`/`average15DaysAnnualized()` tại
  `rp-server/lib/forecastPostCore.js`, hằng số `AVERAGE_LOOKBACK_DAYS` (=
  365)/`TOP_DAYS_COUNT` (= 15) cùng file. Mỗi hàm nhận 1 tham số
  `isInScope(maDiem)` (hàm kiểm tra) thay vì phạm vi cố định, để dùng
  CHUNG được cho cả Target (sheet "Ma hang") lẫn Pricing (sheet "Chi tiết
  theo siêu thị") — sửa công thức chỉ cần sửa 2 hàm này.
- "Tồn kho ngày TODAY"/"Sản lượng bán đến ngày khuyến mại"/"Số lượng dự
  kiến phải đặt hàng" (mục 1.2, bản 12.85) — đọc THÊM domain `tonkho_sku`
  (ĐÃ dùng cho `bc-ton-kho-0`/`bc-top-200-sale`), implement ở
  `rp-server/lib/forecastPostCore.js`:
  `fetchStockMap()`/`sumStockForPricingRow()` (Tồn kho TODAY — JOIN theo
  `MaChiNhanh`/`MaHangHienThi` của domain `tonkho_sku`, KHÔNG phải
  `StkId`/`MaHang` — domain này không có 2 cột đó trong Dimensions),
  `computeSanLuongBanDenNgayKM()` (Sản lượng bán đến ngày KM),
  `resolveOrderBaseline()` + `computeSoLuongDuKienDatHang()` (nền ×1.5 +
  Số lượng dự kiến đặt hàng). "Ngày khuyến mại" đọc từ
  `dwh.ForecastPostCampaigns.StartDate`.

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

**Bản mới** (thêm cột "Mã ST loại trừ" ở sheet "Chi tiet sieu thi" + sửa
lỗi thiếu header khiến hệ thống âm thầm ghi NULL đè dữ liệu — xem mục 1)
— CÓ đổi schema CSDL (thêm cột, an toàn với dữ liệu đã nhập):
1. `git pull origin main`.
2. Chạy LẠI `dwh/schema.sql` trên CSDL `HCRC_DWH` — tự thêm cột
   `MaDiemLoaiTru` vào `dwh.ForecastPostPricing` — BẮT BUỘC chạy TRƯỚC
   bước 3 (đúng quy tắc "schema trước code").
3. `pm2 restart hcrc-etl` + `pm2 restart hcrc-rp-server`.
4. Build lại `etl-admin` (bảng Pricing đổi cột "Siêu thị" hiển thị rõ
   "trừ...") VÀ `rp-user` rồi deploy.
5. Nếu chiến dịch nào từng bị dính lỗi "thiếu header" (import một file
   mẫu CŨ khiến Giá/Scheme/HOT của Targets bị xoá về trống) — admin cần
   tải lại file hiện tại (nút "Xuất Excel" trên trang), kiểm tra lại đủ
   cột, điền lại rồi nhập lại.

**Bản 13.8 (ĐÍNH CHÍNH 16/12/2026, theo yêu cầu người dùng — xem mục 1.1)**
— sửa 2 lỗi THẬT: (1) "TB 15 ngày cao nhất" tính sai (chia nhầm cho 15),
đổi tên thành "Tổng 15 ngày cao nhất"; (2) sheet "Chi tiết theo siêu thị"
hiện literal "All"/"Tất cả siêu thị (trừ ...)" thay vì bung từng dòng/mã
Điểm thật. KHÔNG đổi schema CSDL (chỉ sửa code JS):
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.
3. Build lại `etl-admin` (sửa 1 dòng help text ở trang "Chiến dịch Forecast
   Post") rồi deploy — KHÔNG bắt buộc (chỉ là chữ giải thích, không ảnh
   hưởng số liệu), nhưng nên làm cho khớp đúng tên cột mới.
4. Chiến dịch nào đang mở sẵn trên trình duyệt cần bấm "Lọc" lại (hoặc
   F5) để thấy đúng số liệu mới — KHÔNG cần chạy lại ETL/resync gì (chỉ
   đổi cách TÍNH TOÁN ở tầng báo cáo, không đổi dữ liệu nguồn).

## 4. Cách kiểm tra sau khi triển khai

1. Vào menu "Báo cáo MKT" → "Báo cáo Forecast Post", chọn đúng chiến
   dịch vừa tạo, chọn sheet "Ma hang" — phải thấy đúng các mã hàng đã
   upload Chỉ tiêu, cột Giá bán/Giá KM/Scheme KM/%KM/Mã hàng tặng kèm/
   HOT/Đơn vị sản phẩm đúng như đã nhập, kèm 2 nhóm cột TB 15 ngày/Tổng 15
   ngày cao nhất (đủ 3 cột con SL bán/Doanh số/Lợi nhuận mỗi nhóm) — hiện
   "—" (không phải `0`) nếu mã hàng đó thật sự chưa từng bán trong 365
   ngày lùi từ "Ngày lấy báo cáo", không phải lỗi. **Kiểm tra "Tổng 15
   ngày cao nhất" LUÔN ≥ "TB 15 ngày"** (cùng mã hàng) — nếu THẤP HƠN là
   SAI (đúng lỗi đã sửa bản ĐÍNH CHÍNH 16/12/2026).
2. Đổi sang sheet "Chi tiết theo siêu thị" — với 1 mã hàng cấu hình "Mã ST
   = All" (có thể kèm "Mã ST loại trừ"), phải thấy BUNG RA nhiều dòng — 1
   dòng/MÃ ĐIỂM THẬT đang hoạt động (đối chiếu đúng `etl.DiemStkMapping`,
   trừ các mã trong "Mã ST loại trừ"), cột "Mã ST"/"Tên ST" hiện ĐÚNG mã/
   tên siêu thị đó — KHÔNG còn hiện literal "All"/"Tất cả siêu thị (trừ
   ...)" (đúng lỗi đã sửa bản ĐÍNH CHÍNH 16/12/2026). Mỗi dòng phải thấy
   đúng Giá bán/Giá KM/Scheme KM đã nhập (ĐỘC LẬP với sheet "Ma hang", có
   thể khác giá trị), kèm Tên NCC (nếu mã hàng đó có dữ liệu nhập hàng gần
   đây), CẢ 2 nhóm cột TB 15 ngày/Tổng 15 ngày cao nhất (tính RIÊNG cho
   ĐÚNG siêu thị của dòng đó, không cộng dồn cả chuỗi), và 3 cột cuối "Tồn
   kho ngày TODAY"/"Sản lượng bán đến ngày khuyến mại"/"Số lượng dự kiến
   phải đặt hàng trước ngày khuyến mại" — đối chiếu 1-2 dòng với
   `tonkho_sku`/tính tay theo đúng công thức ở mục 1.2.
3. Thử đổi ô "Ngày lấy báo cáo" sang 1 ngày QUÁ KHỨ khác — CẢ 4 nhóm cột
   TB 15 ngày/Tổng 15 ngày cao nhất (2 nhóm/sheet) ở CẢ 2 sheet phải đổi
   theo đúng ngày mới chọn (đều lùi từ ĐÚNG ngày này — xem mục 1.1); "Sản
   lượng bán đến ngày KM"/"Số lượng dự kiến đặt hàng" cũng đổi theo (số
   ngày còn lại tới Ngày bắt đầu chiến dịch thay đổi).
4. Tiêu đề báo cáo (web/Excel/PDF) phải hiện tên chiến dịch + đúng khoảng
   ngày đang xem — theo quy tắc CLAUDE.md "Mọi báo cáo PHẢI có TIÊU ĐỀ hiện
   ngay trong sheet + ĐÚNG khoảng thời gian dữ liệu".
