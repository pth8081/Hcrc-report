# bc-forecast-post — Báo cáo Forecast Post

## 1. Báo cáo này làm gì

Tài khoản chỉ được cấp vài siêu thị thì chỉ thấy mã có áp dụng và số của các siêu thị đó (bản 14.97, `hướng_dẫn_báo_cáo.md` mục 16.5).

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
  thức ở mục 1.1). **Mã NCC/Tên NCC** (bản 17/12/2026, theo yêu cầu người
  dùng — xem mục 2) — hiển thị THAM KHẢO, tra theo mã hàng từ lịch sử nhập
  hàng gần đây (730 ngày), KHÔNG dùng để lọc/đối chiếu gì.
- **"Chi tiết theo siêu thị"** — cấp MÃ ĐIỂM + MÃ HÀNG — Giá bán/Giá KM/
  Scheme KM/Mã hàng tặng kèm (nhập tay, TRƯỚC khi IT cài khuyến mãi thật
  lên DSMART16 — **ĐỘC LẬP** với bộ Giá/Scheme ở sheet "Ma hang" bên trên,
  không tự đồng bộ 2 chiều), đối chiếu với CÙNG 2 cột thống kê **"TB 15
  ngày"**/**"Tổng 15 ngày cao nhất"** như sheet "Ma hang" — nhưng MỖI cột
  chỉ có 2 cột con SL bán/Doanh số (sheet này không có khái niệm Lợi
  nhuận). **Mã NCC/Tên NCC** (bản 17/12/2026, cùng nguồn/ý nghĩa như sheet
  "Ma hang" ở trên) và **HOT** (bản 17/12/2026 — sheet này TRƯỚC ĐÂY
  THIẾU cột HOT dù sheet "Ma hang" đã có từ bản 12.85; nay tra LUÔN theo
  ĐÚNG giá trị HOT đã khai ở `dwh.ForecastPostTargets` của CHÍNH mã hàng
  đó, ĐÚNG dòng Target khớp phạm vi (Mã điểm áp dụng/loại trừ + Mart/
  Minimart) với Mã Điểm của dòng Pricing đang xét — **ĐÍNH CHÍNH
  21/12/2026**: TRƯỚC ĐÂY ghi "1 mã hàng chỉ có ĐÚNG 1 giá trị HOT dùng
  chung" (đúng khi Targets còn ràng buộc 1 dòng/mã hàng) — từ bản 14.45,
  1 mã hàng CÓ THỂ có NHIỀU dòng Target khác phạm vi (vd 1 dòng chỉ Mart
  HOT khác, 1 dòng chỉ Minimart HOT khác), nên 1 mã hàng CÓ THỂ hiện HOT
  KHÁC NHAU ở các siêu thị khác nhau tuỳ dòng Target nào khớp phạm vi
  đúng siêu thị đó — xem mục 1.4; mã hàng CHỈ khai ở sheet "Chi tiết
  theo siêu thị", KHÔNG có dòng Target tương ứng ở sheet "Ma hang" → cột
  HOT hiện trống, không phải lỗi). Thêm 3 cột cuối (bản 12.85, bản 14.1
  nay CŨNG có ở sheet "Ma hang") — xem công thức đầy đủ ở mục 1.2:
  **"Tồn kho ngày TODAY"**, **"Sản lượng bán đến ngày khuyến mại"**,
  **"Số lượng dự kiến phải đặt hàng trước ngày khuyến mại"**.
  **"Mã ST loại trừ"** (bản mới, theo yêu cầu người dùng — "áp dụng 32
  siêu thị thì không thể ghi 32 điểm nữa, chỉ ghi All là loại trừ vài siêu
  thị thôi") — cột tuỳ chọn, CHỈ có tác dụng khi "Mã ST" đang là "All":
  gõ danh sách Mã Điểm cách nhau dấu phẩy (vd "004, 006") = áp dụng
  giá/scheme này cho TẤT CẢ siêu thị TRỪ những điểm đã liệt kê — khỏi phải
  gõ hết từng điểm còn lại khi áp dụng cho phần lớn chuỗi. **BUNG RA từng
  dòng/Mã Điểm thật** (ĐÍNH CHÍNH 16/12/2026, theo yêu cầu người dùng —
  TRƯỚC ĐÂY 1 dòng khai "Mã ST = All (trừ ...)" chỉ hiện ĐÚNG 1 dòng với
  cột "Mã ST"/"Tên ST" ghi literal "All"/"Tất cả siêu thị (trừ ...)", SAI
  tinh thần "1 dòng = 1 (mã hàng, siêu thị)" của sheet này) — báo cáo tự
  liệt kê ra TỪNG Mã Điểm ĐANG HOẠT ĐỘNG (theo đúng `etl.DiemStkMapping` —
  "file ánh xạ mã STK", bỏ các mã trong "Mã ST loại trừ" VÀ các mã Kho —
  xem mục 1.3) thành N dòng riêng, mỗi dòng giữ nguyên Giá/KM/Scheme của
  dòng gốc nhưng TB 15 ngày/Tổng 15 ngày cao nhất/Tồn kho TODAY/3 cột cuối
  đều tính RIÊNG cho ĐÚNG 1 siêu thị đó (không còn cộng dồn cả chuỗi như
  trước). Mirror ĐÚNG cơ chế "Mã điểm áp dụng"="All" + "Mã điểm loại trừ"
  đã có ở sheet "Ma hang".

**"Áp dụng Mart"/"Áp dụng Minimart" + "Mã điểm/ST loại trừ Mart"/"Minimart"
(bản 14.1, theo yêu cầu người dùng 16/12/2026)** — 4 cột MỚI ở CẢ 2 sheet,
xem mục 1.3.

**Cột "HOT" (sheet "Ma hang") — LƯU NGUYÊN VĂN chuỗi đã nhập, KHÔNG ép về
"x" (bản 21/12/2026, SỬA LỖI THẬT phát hiện trên production — người dùng
gõ nội dung gì vào ô "HOT" của file nhập (vd "Hot cao điểm"), hiện lại/
xuất lại LUÔN chỉ còn chữ "x" cố định, mất nguyên văn đã gõ)**. TRƯỚC ĐÂY
`dwh.ForecastPostTargets.Hot` là cột BIT (cờ boolean, chỉ có 2 trạng thái
HOT/không HOT) — ĐỔI sang NVARCHAR(50), lưu/hiện lại ĐÚNG NGUYÊN VĂN
người dùng gõ ở cả màn hình etl-admin, báo cáo (cả 2 sheet — sheet "Chi
tiết theo siêu thị" tra lại HOT từ Targets theo mã hàng, xem phía trên)
VÀ khi xuất file để nhập lại. Để trống ô "HOT" = không HOT (NULL), gõ bất
kỳ nội dung gì khác rỗng = HOT, hiện ĐÚNG nội dung đó.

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
dòng khỏi sheet rồi nhập lại KHÔNG xoá dòng đó khỏi hệ thống** (mặc định
chỉ thêm mới/cập nhật) — muốn xoá hẳn thì bấm nút "Xoá" tại đúng dòng đó ở
bảng trong etl-admin, hoặc chọn "Thay toàn bộ" lúc nhập file (có hỏi lại
trước khi xoá).

**File thiếu cột (bản 14.62)**: thiếu cột Tên hàng, Giá bán, Giá KM, Scheme
KM, Mã hàng tặng kèm, HOT hay Đơn vị sản phẩm thì hệ thống GIỮ giá trị cũ của
cột đó và báo lại, nên muốn sửa 1 cột chỉ cần file có Mã hàng, các cột phạm vi
và cột cần sửa. Các cột phạm vi (Mã điểm áp dụng/loại trừ, Áp dụng Mart/
Minimart, Mã điểm loại trừ Mart/Minimart; sheet "Chi tiet sieu thi" là Mã ST và
các cột tương ứng) vẫn bắt buộc vì dùng để biết dòng nào là dòng nào. Có cột mà
ô để trống thì giá trị cũ của ô đó bị xoá.

**Đổi phạm vi của 1 mã hàng**: dòng phạm vi mới được thêm, dòng phạm vi cũ vẫn
còn (mã đó có 2 dòng, xem mục 1.4). Hệ thống báo các dòng này sau khi nhập; không dùng nữa
thì xoá dòng cũ, hoặc nhập lại và chọn "Thay toàn bộ". Quy tắc chung: mục 16.1
của `hướng_dẫn_báo_cáo.md`.

Một mã hàng
CHƯA được nhập Chỉ tiêu ở đúng kỳ/
chiến dịch đang xem thì KHÔNG xuất hiện trong báo cáo (không phải lỗi báo
cáo — đơn giản là CHƯA ai khai cho mã đó).

**Mã hàng MỚI khai Chỉ tiêu (chưa từng bán, chuẩn bị cho chiến dịch chạy
TƯƠNG LAI) LUÔN hiện 1 dòng trong báo cáo, KHÔNG bao giờ bị loại bỏ**
(xác nhận lại 17/12/2026, theo yêu cầu người dùng) — khác HẲN trường hợp
"chưa khai Chỉ tiêu" ở trên. Ngay khi đã nhập 1 dòng Chỉ tiêu (Targets
hoặc Pricing) cho mã hàng đó, dòng này LUÔN xuất hiện trong báo cáo dù
thiếu bất kỳ dữ liệu phụ nào (chưa từng bán 365 ngày qua, chưa có Tên NCC
khớp lịch sử nhập hàng, Tồn kho TODAY chưa có dữ liệu...) — các ô tính
toán liên quan chỉ hiện **"—"**/trống, KHÔNG xoá cả dòng. Mục đích: cho
phép khai Chỉ tiêu TRƯỚC cho mã hàng mới, chuẩn bị sẵn khi hàng về/bắt
đầu bán thì báo cáo TỰ CÓ số liệu ngay mà không cần khai lại. Cột "SL/Doanh số/Lợi nhuận" của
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
- **Quy tắc LÀM TRÒN HIỂN THỊ (bản mới, 19/12/2026, theo yêu cầu người
  dùng)** — CHỈ áp dụng cho 6 cột "SL bán"/"Doanh số"/"Lợi nhuận" của CẢ 2
  nhóm "TB 15 ngày"/"Tổng 15 ngày cao nhất" (ở CẢ 2 sheet "Ma hang" VÀ
  "Chi tiết theo siêu thị") — LUÔN CẮT BỎ phần thập phân, KHÔNG làm tròn
  nửa-lên như mọi cột số khác trong hệ thống. Vd: **19,04 / 19,4 / 19,9 /
  19,99 đều hiện = 19** (không có mốc 0,5 nào làm tròn lên 20 cả — khác
  hẳn quy tắc "0,5 trở lên làm tròn lên" áp dụng cho các cột số khác, vd
  cột "Tồn kho ngày TODAY"/"Số lượng dự kiến phải đặt hàng" ở mục 1.2 vẫn
  làm tròn nửa-lên như cũ). Lý do: tránh hiểu lầm số dư rất nhỏ (gần 1
  đơn vị) bị làm tròn lên thành "đã bán/đã đạt thêm 1 đơn vị" khi thực tế
  CHƯA đạt đủ. Áp dụng ĐỒNG NHẤT trên web/Excel/PDF (xem `format:
  'truncate'` ở `rp-server/lib/forecastPostRunner.js`, dùng chung
  `rp-server/lib/reportCellFormat.js:formatCellText()` cho PDF,
  `rp-user/src/lib/formatCell.js:formatCellValue()` cho web — Excel ghi
  luôn giá trị ĐÃ cắt thập phân vào ô, không chỉ đổi cách hiển thị).
  KHÔNG áp dụng cho cột "Lợi nhuận" khi ra số ÂM (lỗ) theo kiểu "lùi xuống
  số âm nhỏ hơn" — vd -19,9 hiện = **-19** (cắt về phía 0), không phải -20.

### 1.2. 3 cột "Tồn kho ngày TODAY" / "Sản lượng bán đến ngày khuyến mại" / "Số lượng dự kiến phải đặt hàng" — CẢ 2 sheet

Mục đích: giúp ngành hàng biết TRƯỚC ngày khuyến mại bắt đầu, cần đặt
thêm BAO NHIÊU hàng nữa để đủ bán hết đợt KM mà không thiếu/thừa quá
nhiều. "Ngày khuyến mại" ở đây LUÔN LUÔN là **Ngày bắt đầu** đã khai khi
tạo chiến dịch (etl-admin → "Chiến dịch Forecast Post").

**Bản 14.1 (theo yêu cầu người dùng 16/12/2026)** — 3 cột này NAY CÓ CẢ ở
sheet "Ma hang" (TRƯỚC ĐÂY chỉ có ở "Chi tiết theo siêu thị") — khác biệt
DUY NHẤT: ở sheet "Ma hang", "Tồn kho ngày TODAY" là TỔNG TOÀN CHUỖI theo
ĐÚNG phạm vi của dòng Target đó (mọi Mã Điểm khớp "Mã điểm áp dụng/loại
trừ" + "Áp dụng Mart/Minimart", xem mục 1.3); ở sheet "Chi tiết theo siêu
thị", đây là tồn kho CỦA TỪNG SIÊU THỊ RIÊNG (dòng "Mã ST = All" → tổng cả
chuỗi, giống hệt cách sheet "Ma hang" tính). Đồng thời, tiêu đề 3 cột này
(web/Excel/PDF) NAY LUÔN kèm ĐÚNG ngày tương ứng (vd "Tồn kho ngày TODAY
(16/12/2026)") — tránh người xem báo cáo (đặc biệt khi tải file ra ngoài)
hiểu nhầm số liệu ứng với ngày nào:
- "Tồn kho ngày TODAY" → kèm ngày lấy báo cáo. **Bản 14.97**: tồn kho luôn là số mới nhất lúc mở báo cáo. Chọn "Ngày lấy báo cáo" là ngày cũ (hoặc hôm nay chưa đồng bộ tồn)
  thì tên cột đổi thành "Tồn kho lúc 09:15 25/12/2026" (giờ đồng bộ gần nhất), và dòng thời gian dưới tiêu đề ghi thêm "Tồn kho và số lượng dự kiến đặt hàng tính theo tồn
  lúc ...". Trước đó xem ngày 01/06 thì cột vẫn ghi "TODAY (01/06/2026)" trong khi số là tồn của hôm nay. Có trên web, Excel, PDF.
- "Sản lượng bán đến ngày khuyến mại" → kèm Ngày bắt đầu chiến dịch.
- "Số lượng dự kiến phải đặt hàng..." → kèm Ngày bắt đầu chiến dịch TRỪ 1
  ngày (ý nghĩa: đây là số cần có SẴN TRONG KHO tính đến hết ngày hôm
  trước ngày KM bắt đầu).

- **"Tồn kho ngày TODAY"** — số lượng tồn kho GẦN NHẤT tính đến LÚC CHẠY
  báo cáo (không phải tồn hôm qua), cộng dồn mọi mã kho hiện tại thuộc
  đúng phạm vi của dòng đó (xem trên).
- **"Sản lượng bán đến ngày khuyến mại"** — ước tính sẽ bán tự nhiên được
  bao nhiêu TỪ HÔM NAY cho tới đúng Ngày bắt đầu KM, nếu cứ bán đều như
  mức "TB 15 ngày" ở trên. Công thức: lấy "TB 15 ngày" (vốn là TỔNG của
  15 ngày) chia cho 15 để ra mức bán TRUNG BÌNH 1 NGÀY, rồi NHÂN với số
  ngày còn lại từ hôm nay tới Ngày bắt đầu KM. Nếu Ngày bắt đầu KM đã qua
  rồi (còn 0 ngày hoặc âm) → ra `0`. Mã hàng chưa có lịch sử bán (TB 15
  ngày = "—") → cột này hiện **`0`** (không phải "—"), vì không có mức
  bán tự nhiên nào để ước tính trước khi KM bắt đầu. CHỈ dùng để HIỂN THỊ
  tham khảo — KHÔNG còn là input của công thức "Số lượng dự kiến phải đặt
  hàng" bên dưới (ĐỔI từ bản 14.1, xem ngay dưới đây).
- **"Số lượng dự kiến phải đặt hàng trước ngày khuyến mại"** — **ĐỔI CÔNG
  THỨC (ĐÍNH CHÍNH 16/12/2026, theo yêu cầu người dùng)**, KHÔNG còn dùng
  "Sản lượng bán đến ngày khuyến mại" nữa:
  - Nếu **"Tồn kho ngày TODAY" < 15** → = "Tổng 15 ngày cao nhất" (mục
    1.1, "nền" — xem trường hợp đặc biệt bên dưới), KHÔNG trừ gì cả (tồn
    kho đang quá thấp, cần đặt ĐỦ CẢ mức đỉnh điểm).
  - Nếu **"Tồn kho ngày TODAY" ≥ 15** → = "Tổng 15 ngày cao nhất" − "Tồn
    kho ngày TODAY", nếu ra số ÂM thì hiện `0` (tồn kho hiện tại đã đủ,
    không cần đặt thêm).
  - **Trường hợp đặc biệt — mã hàng CHƯA CÓ lịch sử bán** (hàng mới, "Tổng
    15 ngày cao nhất" = "—"): cột này hiện **"—"** (ĐỔI LẠI 17/12/2026,
    theo yêu cầu người dùng — BỎ HẲN cơ chế trước đó tạm lấy trung bình
    "Tổng 15 ngày cao nhất" của các mã hàng KHÁC rồi nhân ×1.5 làm nền
    tạm). Lý do: công thức là do bên nghiệp vụ quy định, nếu bên nghiệp
    vụ chưa có cơ sở để ước tính cho mã hàng mới thì hệ thống KHÔNG tự ý
    suy ra số từ các mã hàng khác — để trống, chờ nghiệp vụ tự xem xét.
  - "Tồn kho ngày TODAY" = "—" (chưa có dữ liệu tồn kho) → cột này cũng
    hiện "—" (chưa đủ dữ liệu để tính, KHÔNG coi như tồn kho = 0).

### 1.3. "Áp dụng Mart"/"Áp dụng Minimart" + loại trừ Kho (bản 14.1)

**Báo cáo này LUÔN LOẠI TRỪ KHO** (vd "Kho Trung tâm BRG"/"BRG Retail
Center" — `etl.DiemStkMapping.LoaiChuoi = 'KHO'`) khỏi MỌI tính toán —
TB 15 ngày/Tổng 15 ngày cao nhất/Tồn kho ngày TODAY — ở CẢ 2 sheet, **KHÔNG
phụ thuộc** có điền "Áp dụng Mart/Minimart" hay không (xem quy định chung ở
CLAUDE.md — Kho không phải điểm bán lẻ, không tính vào báo cáo này).

**4 cột MỚI** ở CẢ 2 sheet — "Áp dụng Mart"/"Áp dụng Minimart" + "Mã
điểm/ST loại trừ Mart"/"Minimart" — LỚP LỌC THÊM (tuỳ chọn), GIAO (AND)
với "Mã điểm/ST áp dụng/loại trừ" đã có:
- Để trống CẢ "Áp dụng Mart" LẪN "Áp dụng Minimart" (mặc định) → KHÔNG lọc
  thêm gì (ngoài việc luôn loại Kho ở trên).
- Gõ "All" vào 1 trong 2 ô (hoặc cả 2) → CHỈ áp dụng đúng loại chuỗi đã gõ
  "All" đó (vd gõ "All" ở "Áp dụng Mart", để trống "Áp dụng Minimart" =
  CHỈ áp dụng các điểm MART, bỏ hẳn Minimart).
- "Mã điểm/ST loại trừ Mart"/"Minimart" — CHỈ có tác dụng khi "Áp dụng
  Mart"/"Minimart" tương ứng đang = "All" — loại thêm vài điểm cụ thể khỏi
  ĐÚNG trục đó.
- "Mã điểm áp dụng"/"Mã ST" là 1 điểm CỤ THỂ (không phải "All") → KHÔNG
  được điền thêm 4 cột Mart/Minimart này (hệ thống báo lỗi khi nhập file).

### 1.4. 1 Mã hàng CÓ THỂ có NHIỀU dòng Target khác phạm vi (sheet "Ma hang", bản 14.45)

**Theo yêu cầu người dùng (21/12/2026)** — nguyên văn: *"mã trùng nhau
nhưng áp dụng cho mart hoặc mini mart phải giữ nguyên, chỉ loại trừ khi
một hàng giống hệt nhau hay gọi là duplicated"*.

TRƯỚC ĐÂY `dwh.ForecastPostTargets` ràng buộc ĐÚNG 1 dòng/(mã hàng, chiến
dịch) — 2 dòng CÙNG mã hàng trong file nhập (vd 1 dòng chỉ áp dụng Mart
giá X, 1 dòng chỉ áp dụng Minimart giá Y) bị báo "trùng lặp" và LOẠI BỎ
dòng thứ 2, dù đây là nghiệp vụ HỢP LỆ (1 mã hàng cần giá/HOT khác nhau
giữa Mart và Minimart). Từ bản 14.45, **1 mã hàng CHO PHÉP nhiều dòng
Target, mỗi dòng áp dụng 1 PHẠM VI riêng** (Mã điểm áp dụng/loại trừ +
Áp dụng/loại trừ Mart/Minimart — xem mục 1.3), mỗi dòng giữ bộ Giá bán/
Giá KM/Scheme KM/Mã hàng tặng kèm/HOT/Đơn vị sản phẩm RIÊNG.

**Chỉ coi là "trùng lặp thật" và bỏ bớt 1 dòng khi 2 dòng CÙNG mã hàng,
CÙNG HỆT phạm vi VÀ giống hệt mọi cột còn lại** (khác bất kỳ cột nào thì
nhập đủ cả 2, xem "Bản 14.79" bên dưới). Cùng phạm vi = cả 6 cột phạm vi giống nhau (không phân biệt thứ tự
liệt kê trong danh sách Mã điểm — hệ thống TỰ SẮP XẾP LẠI các danh sách
Mã Điểm khi lưu, nên "004, 001" và "001, 004" luôn được coi là CÙNG 1
phạm vi, kể cả giữa 2 LẦN nhập file khác nhau) — 2 dòng khác phạm vi (dù
chỉ khác ĐÚNG 1 trong 6 cột đó) đều được GIỮ LẠI cả 2, không gộp/không
loại bỏ.

Khi 1 dòng Pricing (sheet "Chi tiết theo siêu thị") cần tra "Tên hàng"/
"HOT" từ Targets (mục 2 ở trên), báo cáo tự chọn ĐÚNG dòng Target có
phạm vi KHỚP với Mã Điểm của dòng Pricing đó. Nhiều dòng Target cùng khớp 1 Mã
Điểm thì chọn tiếp theo giá, xem "Bản 14.79" ngay dưới đây.

**Bản 14.79, người dùng chốt 23/12/2026** — *"ko trùng 100% dòng, khác đơn vị ko được chặn nhé"*, *"luôn cho nhập trừ khi
duplicate 100% dòng mới ko cho nhập nhé, còn đâu chỉ cảnh báo và cho nhập"*. Thay cho cách chặn cả file khi
cùng mã, cùng siêu thị mà 2 giá khác nhau (bản 14.67). Áp dụng cho cả 2 sheet:
- **Chỉ bỏ bớt khi 2 dòng giống hệt 100%** (cùng mã, cùng phạm vi, mọi cột còn lại giống nhau; mã kho đã quy về Mã Điểm). Khác tên
  hàng, khác đơn vị, khác giá hay khác bất kỳ cột nào thì nhập đủ. Ví dụ: "Hàng mới" dùng chung cho 7 mặt hàng, mã 2002306816 bán
  "L" 21.000 và "Thùng/24" 504.000.
- **Thế nào là cùng 1 mặt hàng**: cùng mã và cùng đơn vị. Mã tạm (có chữ, như "Hàng mới", "MM") thì còn phải cùng tên hàng; mã thật
  (toàn chữ số) thì tên khác nhau chỉ là cách gọi. Tên hoặc đơn vị để trống thì coi như giống. Không phân biệt chữ hoa, chữ thường.
- **Hỏi trước khi nhập (bản 14.81)**: file có 2 dòng thuộc diện cảnh báo dưới đây thì trang hỏi "Loại trừ dòng trùng?", liệt kê từng cặp ở cả 2
  sheet. **Đồng ý loại trừ**: trong mỗi cặp giữ dòng ghi trước; sheet "Chi tiet sieu thi" ưu tiên giữ dòng có giá đúng với dòng được giữ ở
  sheet "Ma hang"; dòng đang lưu trùng với dòng được giữ của các cặp này cũng bị bỏ, dòng khác của cùng mã thì giữ.
  2 sheet còn giữ 2 giá khác nhau thì trang báo để sửa. **Không, nhập hết**: như dưới đây.
- **Cảnh báo, không chặn**: cùng 1 mặt hàng, cùng phạm vi mà khác bất kỳ cột nào; hoặc khác cách khai phạm vi nhưng có chung siêu
  thị (`All` và `004`) mà khác giá. Liệt kê tối đa 100 trường hợp. Sheet "Chi tiet sieu thi"
  không có tên hàng và đơn vị, nên chỉ cảnh báo khi mã đó chỉ có 1 mặt hàng ở sheet "Ma hang". So cả với dòng đang lưu còn lại.
- **Nhập lại file**: mỗi dòng trong file được ghép với 1 dòng đang lưu cùng mã + phạm vi để cập nhật, theo thứ tự: giống hệt; cùng tên
  hàng + đơn vị (sheet "Chi tiet sieu thi": cùng giá; hoặc giá cũ mà sheet "Ma hang" vừa đổi sang giá mới); cùng 1 mặt hàng và số dòng 2 bên
  bằng nhau. Không ghép được thì **thêm mới, không ghi đè mặt hàng khác**. Dòng cũ không ứng với dòng nào trong file **vẫn giữ** và
  được liệt kê sau khi nhập (ví dụ đổi đơn vị "L" thành "Thùng", đổi tên mã tạm); muốn bỏ thì xoá dòng đó hoặc chọn "Thay toàn bộ".
- **File thiếu cột** mà mã có nhiều dòng cùng phạm vi: các cột còn lại chỉ ra đúng 1 dòng đang lưu thì cập nhật dòng đó. Không rõ là
  dòng nào thì **vẫn nhập**, ghép theo thứ tự dòng (đúng thứ tự của file "Xuất Excel") và cảnh báo mã đó. Không ghi đè mặt hàng khác.
- Có người khác vừa nhập hoặc xoá dòng của cùng chiến dịch trong lúc đang ghi thì báo lỗi, không ghi gì, chỉ cần nhập lại.

**Báo cáo hiện các dòng này thế nào:**
- Sheet "Ma hang": mỗi dòng khai là 1 dòng báo cáo, đúng đơn vị, giá của dòng đó. Tên hàng lấy theo hệ thống, mã chưa có tên trên hệ
  thống thì lấy tên đã khai.
- Sheet "Chi tiết theo siêu thị": mỗi dòng giá là 1 dòng cho mỗi siêu thị. Tên hàng lấy theo tên trên hệ thống; mã chưa có tên trên hệ
  thống thì lấy tên và HOT ở dòng "Ma hang" cùng phạm vi, **cùng Giá bán và Giá KM** (rồi cùng Scheme, mã tặng kèm). Nhiều mặt hàng
  cùng giá thì mỗi mặt hàng 1 dòng: khớp scheme trước, còn lại ghép lần lượt theo thứ tự khai. Không dòng nào khớp giá mà mã đó có nhiều tên khác nhau thì hiện "Không có tên hàng trên hệ
  thống", không đoán.
- **Số bán, tồn kho, số lượng dự kiến đặt hàng là của cả mã hàng**, tính theo đơn vị trên DSMART. Mã khai 2 dòng (lon và thùng) thì 2
  dòng hiện cùng một số, **không cộng 2 dòng lại** và không tự đổi ra thùng.

**ĐÍNH CHÍNH 21/12/2026** — người dùng phát hiện 2 dòng Target khác
phạm vi Mart/Minimart (vd mục đích minh hoạ ở trên) đều hiện CÙNG 1 chữ
"ALL" ở cột "Phạm vi siêu thị" (sheet "Ma hang"), không cách nào phân
biệt bằng mắt thường — số liệu (Giá KM/HOT) phía sau VẪN ĐÚNG, chỉ riêng
dòng chữ mô tả phạm vi bị thiếu thông tin Mart/Minimart. Đã sửa 2 lần
theo đúng file mẫu người dùng gửi (lần 2 là bản CUỐI CÙNG, thay thế hẳn
lần 1 — lần 1 từng tách thành 2 cột riêng "Áp dụng Mart"/"Áp dụng
Minimart", sau đó người dùng gửi lại đúng mẫu BAN ĐẦU, quay về 2 cột
"Phạm vi siêu thị"/"Siêu thị loại trừ"):
- Sheet "Ma hang" — cột **"Phạm vi siêu thị"** nay là 1 NHÃN TÓM TẮT: "ALL
  Mart" (chỉ bật "Áp dụng Mart"), "ALL Mini Mart" (chỉ bật "Áp dụng
  Minimart"), "ALL siêu thị" (không giới hạn trục nào, hoặc bật CẢ 2 trục
  cùng lúc — về chức năng giống hệt không giới hạn), hoặc "Áp dụng: <mã
  điểm>" khi khai cụ thể Mã điểm áp dụng (khác All). Thêm cột MỚI ngay
  sau — **"Siêu thị loại trừ"** — gộp CHUNG danh sách Mã Điểm bị loại từ
  CẢ 2 nguồn CÙNG LÚC nếu cả 2 đều có khai: "Mã điểm loại trừ" (chung —
  LUÔN có hiệu lực khi "Mã điểm áp dụng"=All, KHÔNG phụ thuộc "Áp dụng
  Mart/Minimart" có bật hay không, vì 2 nhóm cột này validate ĐỘC LẬP
  nhau — admin CÓ THỂ vừa khai "Mã điểm loại trừ" chung vừa bật 1 trục
  Mart/Minimart trên CÙNG 1 dòng) VÀ "Mã điểm loại trừ Mart/Minimart"
  (riêng theo trục, khi CHỈ bật đúng 1 trục) — khớp ĐÚNG cách tính số
  liệu thật (`matchesScope()` và `matchesChainTypeScope()` LUÔN giao
  (AND) với nhau, không phải "trục nào bật thì chỉ xét loại trừ của
  trục đó") — xem `describeScopeLabel()`/`describeScopeExclude()` ở
  `rp-server/lib/forecastPostRunner.js`.
- Sheet "Chi tiết theo siêu thị" thêm cột mới **"Loại siêu thị"** (ngay
  sau "Tên ST") — hiện thẳng `etl.DiemStkMapping.LoaiChuoi` (Mart/Mini
  Mart/Kho) của đúng Mã Điểm dòng đó, giúp đối chiếu ngay bằng mắt dòng
  nào thuộc nhóm siêu thị nào mà không cần tra cứu mã. Đồng thời sửa 1
  lỗ hổng CÓ TỪ TRƯỚC phát hiện cùng lúc: dòng Pricing khai THẲNG 1 Mã
  Điểm cụ thể là Kho (không qua "All") trước đây lọt qua không bị loại,
  nay bị loại VÔ ĐIỀU KIỆN giống mọi trường hợp khác (đúng quy định
  CLAUDE.md — Forecast Post không nằm trong ngoại lệ "Báo cáo tổng hợp
  doanh thu siêu thị").

### 1.5. 1 Mã hàng CÓ THỂ có NHIỀU dòng Pricing khác phạm vi (sheet "Chi tiet sieu thi", bản 21/12/2026 — ĐÚNG tinh thần mục 1.4, SỬA LỖI THẬT)

**Theo yêu cầu người dùng, xác nhận lại lần 2 (21/12/2026)** — nguyên
văn: *"Trùng lặp tôi xác nhận phải đúng 100% trên 1 dòng mới loại trừ
nhé (quy tắc cho tất cả báo cáo) vì áp dụng họ có thể áp dụng nhiều siêu
thị khác nhau với giá bán khác nhau."*

**Lỗi thật đã xảy ra** (người dùng phát hiện qua file chiến dịch thật —
"K01T01Y27 An Tâm Sắm Tết Gắn Kết Niềm Vui"): mục 1.4 đã cho phép Targets
(sheet "Ma hang") có nhiều dòng/mã hàng khác phạm vi Mart/Minimart, NHƯNG
Pricing (sheet "Chi tiet sieu thi") lại BỊ BỎ SÓT — vẫn dùng khoá "trùng
lặp" CŨ chỉ gồm (Mã hàng, Mã ST), KHÔNG xét 4 cột Áp dụng/loại trừ Mart/
Minimart. Khi "Mã ST" để trống (mặc định "All") cho CẢ 2 dòng của 1 mã
hàng (1 dòng chỉ Mart, 1 dòng chỉ Minimart), 2 dòng có khoá CŨ giống hệt
nhau → dòng đọc SAU trong file (thường là Minimart) bị LOẠI OAN là
"trùng lặp" — THẬT SỰ đã xảy ra: 1 chiến dịch khai đủ 115 mã hàng cho
Minimart ở sheet "Ma hang", nhưng sheet "Chi tiet sieu thi" chỉ còn ĐÚNG
2 mã sống sót sau nhập (113 mã bị loại oan vì trùng mã hàng với 1 dòng
Mart đã nhập trước đó).

Đã sửa — mirror CHÍNH XÁC cách mục 1.4 đã sửa cho Targets:
- `parsePricingSheet()`/`dupeAfterResolve` (etl/lib/forecastPostImport.js,
  routes/admin/forecastPostCampaigns.js) — khoá "trùng lặp" nay xét ĐỦ 6
  thành phần phạm vi (Mã ST, Mã ST loại trừ, Áp dụng/loại trừ Mart, Áp
  dụng/loại trừ Minimart) — CHỈ loại khi CẢ 6 giống hệt nhau.
- `dwh.ForecastPostPricing` — BỎ HẲN UNIQUE constraint
  `UX_ForecastPostPricing_Campaign_MaDiem_MaHang` (CampaignId, MaDiem,
  MaHang) — constraint này CHẶN ĐÚNG combo Mart+Minimart cùng mã hàng ở
  tầng CSDL dù tầng ứng dụng đã cho phép, gây lỗi "Violation of UNIQUE
  KEY constraint" khi ghi (import thất bại HOÀN TOÀN, nặng hơn hẳn lỗi
  "mất 113 dòng" ban đầu) — dedup giờ dựa HOÀN TOÀN vào tầng ứng dụng,
  ĐÚNG như Targets đã làm ở mục 1.4 (xem `dwh/schema.sql`, lý do KHÔNG
  thay bằng UNIQUE constraint rộng hơn — giới hạn độ dài khoá UNIQUE của
  SQL Server với nhiều cột NVARCHAR(500)).
- `MERGE_PRICING_SQL` — mở rộng điều kiện `ON` khớp đủ 6 thành phần phạm
  vi (không chỉ CampaignId/Mã ST/Mã hàng như trước) — để nhập LẠI đúng
  campaign ở lần sau UPDATE đúng dòng cũ, không tạo thêm dòng trùng/ghi
  đè nhầm dòng khác phạm vi. ĐỒNG THỜI thêm `canonicalizeScopeListForStorage()`
  cho 3 cột "Mã ST loại trừ"/"Mã ST loại trừ Mart"/"Mã ST loại trừ
  Minimart" của Pricing TRƯỚC KHI GHI (mirror ĐÚNG Targets) — BẮT BUỘC
  vì MERGE giờ so khớp nguyên văn theo cả 3 cột này.
- **Chạy 1 LẦN DUY NHẤT sau khi deploy** (SỬA LỖI THẬT qua review độc
  lập, mirror ĐÚNG `backfillForecastPostTargetsScopeCanonical.js` đã làm
  cho Targets ở bản 14.45): `node etl/scripts/
  backfillForecastPostPricingScopeCanonical.js --confirm` — các dòng
  Pricing ĐÃ GHI TRƯỚC bản này (cột Mart/Minimart có từ 16/12/2026) vẫn
  giữ thứ tự THÔ chưa sắp xếp lại; không chạy script này, lần nhập lại
  CÙNG 1 campaign CŨ sau khi lên bản mới sẽ bị MERGE coi KHÁC phạm vi với
  dòng CŨ, tạo THÊM 1 dòng trùng lặp thay vì UPDATE đúng dòng có sẵn.

**Áp dụng cho MỌI báo cáo tương tự làm sau này** (theo đúng yêu cầu
người dùng "quy tắc cho tất cả báo cáo") — bất kỳ sheet nhập liệu nào có
nhiều cột phạm vi (Mã điểm/ST áp dụng + loại trừ theo nhiều trục khác
nhau), dedup "trùng lặp" PHẢI xét ĐỦ TẤT CẢ các cột quyết định phạm vi,
KHÔNG được chỉ xét 1 phần (vd chỉ Mã hàng + Mã điểm, bỏ qua trục Mart/
Minimart) — nếu không sẽ lặp lại đúng lớp lỗi này.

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
  Mã không có ở đây thì tra phiếu nhập cũ ở domain `don_dat_hang` (bản 16.0).
  **SỬA LỖI 17/12/2026**: TRƯỚC ĐÂY tra thiếu phạm vi — chỉ tính mã hàng
  xuất hiện ở `dwh.ForecastPostPricing` (sheet "Chi tiết theo siêu thị"),
  khiến mã hàng CHỈ khai ở `dwh.ForecastPostTargets` (sheet "Ma hang")
  không bao giờ có Mã/Tên NCC dù đã đến lượt sheet đó hiển thị cột này.
  Đã sửa gộp ĐỦ cả 2 nguồn mã hàng (Targets + Pricing) trước khi tra NCC.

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
  Lợi nhuận dự kiến cũ, xem mục 1) + `ApDungMart`/`MaDiemLoaiTruMart`/
  `ApDungMinimart`/`MaDiemLoaiTruMinimart` (bản 14.1, xem mục 1.3).
- `dwh.ForecastPostPricing` — Chỉ tiêu cấp MÃ ĐIỂM + MÃ HÀNG (Giá bán/Giá
  KM/Scheme KM/Mã hàng tặng kèm) — ĐỘC LẬP với bộ Giá/Scheme ở
  `ForecastPostTargets` (2 bảng/2 bộ giá trị riêng, KHÔNG đồng bộ 2
  chiều — admin tự nhập đúng cả 2 nếu cần). CŨNG có 4 cột
  `ApDungMart`/`MaDiemLoaiTruMart`/`ApDungMinimart`/`MaDiemLoaiTruMinimart`
  (bản 14.1, mirror Targets, xem mục 1.3).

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
  kiến phải đặt hàng" (mục 1.2, bản 12.85, CÔNG THỨC ĐỔI + MỞ RỘNG sang
  sheet "Ma hang" ở bản 14.1) — đọc THÊM domain `tonkho_sku`
  (ĐÃ dùng cho `bc-ton-kho-0`/`bc-top-200-sale`), implement ở
  `rp-server/lib/forecastPostCore.js`:
  `fetchStockMap()`/`sumStockForPricingRow()` (Tồn kho TODAY — JOIN theo
  `MaChiNhanh`/`MaHangHienThi` của domain `tonkho_sku`, KHÔNG phải
  `StkId`/`MaHang` — domain này không có 2 cột đó trong Dimensions),
  `sumStockForScope()` (bản 14.1 — Tồn kho TODAY TỔNG TOÀN CHUỖI cho sheet
  "Ma hang", cộng dồn qua mọi Mã Điểm khớp `isInScope(maDiem)` thay vì 1
  Mã Điểm/ALL cụ thể như `sumStockForPricingRow()`),
  `computeSanLuongBanDenNgayKM()` (Sản lượng bán đến ngày KM, KHÔNG đổi),
  `resolveOrderBaseline()` (nền — ĐỔI 17/12/2026: bỏ hẳn fallback ×1.5
  trung bình các mã hàng khác, mã chưa có lịch sử bán nay trả `null`
  thẳng, không suy ra số) + `computeSoLuongDuKienDatHang()`
  (ĐỔI CÔNG THỨC bản 14.1 — nay chỉ nhận `(nen, tonKhoToday)`, KHÔNG còn
  nhận `sanLuongBanDenNgayKM`, xem công thức TH1/TH2 ở mục 1.2). "Ngày
  khuyến mại" đọc từ `dwh.ForecastPostCampaigns.StartDate`.
- "Áp dụng Mart"/"Áp dụng Minimart" + loại trừ Kho (mục 1.3, bản 14.1) —
  implement ở `matchesChainTypeScope(record, maDiem, diemMapping)` tại
  `rp-server/lib/forecastPostCore.js` — GHÉP (`&&`) vào `isInScope(maDiem)`
  ở CẢ 2 sheet (`lib/forecastPostRunner.js`), và vào bước BUNG dòng Pricing
  "ALL" (`expandAllScopePricingRows()` — không bung dòng cho Mã Điểm bị
  loại). Đọc `etl.DiemStkMapping.LoaiChuoi` qua `diemMapping` (đã tải sẵn ở
  `loadDiemStkMapping()`).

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

**Bản 14.1 (theo yêu cầu người dùng 16/12/2026)** — thêm 4 cột
Mart/Minimart (mục 1.3) + mở rộng 3 cột Tồn kho/Sản lượng/Đặt hàng sang
sheet "Ma hang" + đổi công thức "Số lượng dự kiến phải đặt hàng" (mục
1.2) + LUÔN loại trừ Kho — **CÓ đổi schema CSDL (thêm cột, an toàn với dữ
liệu đã nhập)**:
1. `git pull origin main`.
2. **Chạy LẠI `dwh/schema.sql` trên CSDL `HCRC_DWH` TRƯỚC KHI restart** —
   tự thêm 4 cột `ApDungMart`/`MaDiemLoaiTruMart`/`ApDungMinimart`/
   `MaDiemLoaiTruMinimart` vào CẢ `dwh.ForecastPostTargets` LẪN
   `dwh.ForecastPostPricing` — BẮT BUỘC chạy TRƯỚC bước 3 (đúng quy tắc
   "schema trước code" — sai thứ tự sẽ gặp lỗi `Invalid column name` ngay
   khi mở trang "Chiến dịch Forecast Post"/báo cáo).
3. `pm2 restart hcrc-etl` + `pm2 restart hcrc-rp-server`.
4. Build lại `etl-admin` (trang "Chiến dịch Forecast Post" hiện thêm 4
   cột mới trong 2 bảng Targets/Pricing + đoạn giải thích) VÀ `rp-user`
   rồi deploy.
5. Tải lại file mẫu/file xuất MỚI NHẤT (nút "Tải file mẫu"/"Xuất Excel")
   trước khi nhập tiếp — file mẫu CŨ (trước bản 14.1) thiếu 4 cột mới sẽ
   bị hệ thống báo lỗi "thiếu cột" khi nhập (ĐÚNG hành vi, tránh ghi đè
   nhầm — xem mục 1).
6. **Dữ liệu CŨ không cần sửa gì** — 4 cột mới mặc định NULL/trống (=
   "không lọc thêm", giữ NGUYÊN hành vi cũ) cho mọi dòng Chỉ tiêu đã nhập
   trước bản này; "LUÔN loại Kho" áp dụng ngay cho MỌI chiến dịch (không
   cần cấu hình gì thêm).
7. Chiến dịch nào đang mở sẵn trên trình duyệt cần bấm "Lọc" lại (hoặc F5).

## 4. Cách kiểm tra sau khi triển khai

1. Vào menu "Báo cáo MKT" → "Báo cáo Forecast Post", chọn đúng chiến
   dịch vừa tạo, chọn sheet "Ma hang" — phải thấy đúng các mã hàng đã
   upload Chỉ tiêu, cột Giá bán/Giá KM/Scheme KM/%KM/Mã hàng tặng kèm/
   HOT/Đơn vị sản phẩm đúng như đã nhập, kèm **Mã NCC/Tên NCC** (bản
   17/12/2026 — có giá trị nếu mã hàng đó có dữ liệu nhập hàng gần đây,
   trống nếu không), kèm 2 nhóm cột TB 15 ngày/Tổng 15 ngày cao nhất (đủ
   3 cột con SL bán/Doanh số/Lợi nhuận mỗi nhóm) — hiện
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
   đây) và **cột HOT** (bản 17/12/2026 — tra theo ĐÚNG giá trị HOT đã
   khai ở sheet "Ma hang"/Targets của CHÍNH mã hàng đó; trống nếu mã hàng
   này KHÔNG có dòng Target tương ứng), CẢ 2 nhóm cột TB 15 ngày/Tổng 15
   ngày cao nhất (tính RIÊNG cho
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
5. **(Bản 14.1)** Sheet "Ma hang" phải THẤY THÊM 3 cột cuối "Tồn kho ngày
   TODAY"/"Sản lượng bán đến ngày khuyến mại"/"Số lượng dự kiến phải đặt
   hàng..." (tiêu đề kèm ĐÚNG ngày tương ứng, vd "Tồn kho ngày TODAY
   (16/12/2026)") — "Tồn kho ngày TODAY" ở sheet này phải là TỔNG TOÀN
   CHUỖI (cộng dồn nhiều siêu thị), KHÁC với "Tồn kho ngày TODAY" ở sheet
   "Chi tiết theo siêu thị" (từng siêu thị riêng) cho CÙNG 1 mã hàng.
6. **(Bản 14.1)** Thử cấu hình 1 dòng Chỉ tiêu với "Áp dụng Mart"="All"
   (để trống "Áp dụng Minimart") — sheet "Chi tiết theo siêu thị" (nếu "Mã
   ST"/"Mã điểm áp dụng" đang = "All") CHỈ được bung ra đúng các Mã Điểm
   loại MART (đối chiếu `etl.DiemStkMapping.LoaiChuoi`), KHÔNG có dòng nào
   của Minimart lẫn Kho. Thử 1 dòng KHÔNG điền gì ở 2 cột "Áp dụng" —
   phải bung ra ĐỦ Mart + Minimart, vẫn KHÔNG có Kho (kiểm tra ở BẤT KỲ
   chiến dịch nào, kể cả chiến dịch CŨ chưa từng điền 4 cột mới — Kho phải
   LUÔN bị loại vô điều kiện).
7. **(Bản 14.1)** Với 1 dòng "Tồn kho ngày TODAY" < 15 — "Số lượng dự
   kiến phải đặt hàng" phải = ĐÚNG "Tổng 15 ngày cao nhất" (không trừ gì).
   Với 1 dòng "Tồn kho ngày TODAY" ≥ 15 — phải = "Tổng 15 ngày cao nhất"
   trừ đúng "Tồn kho ngày TODAY" (tối thiểu `0`), KHÔNG còn liên quan gì
   đến "Sản lượng bán đến ngày khuyến mại" nữa (đúng công thức ĐÍNH CHÍNH
   mục 1.2).
