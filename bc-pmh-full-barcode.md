# Báo cáo `bc-pmh-full-barcode` — "Full Barcode"

Tài liệu triển khai riêng cho báo cáo MỚI (bản 11.57, SỬA bản 11.58, theo
yêu cầu người dùng, dựa trên file mẫu thật "Mẫu Báo Cáo PMH.xlsx" sheet
"Full Barcode" — Phòng Mua Hàng).

**LỊCH SỬ KIẾN TRÚC (quan trọng để hiểu các file liên quan)**: bản 11.57
ban đầu gộp sheet này + 2 báo cáo "Thay đổi giá" đã có thành 1 báo cáo
DUY NHẤT `bc-pmh` (đúng mẫu "BRG Weekly Post", chọn "sheet" qua bộ lọc nội
bộ). Bản 11.58, theo yêu cầu người dùng ("Tôi nghĩ mỗi một sheet đấy là
thành một báo cáo riêng nhé. Tên báo cáo thì giống tên mà trong ghi
trong sheet ấy") — ĐỔI LẠI: mỗi sheet là 1 báo cáo RIÊNG trong menu, tên
= đúng tên sheet trong file mẫu. Đã BỎ HẲN `bc-pmh`/`lib/pmhRunner.js`/
`scripts/seedPmhReport.js` — file NÀY mô tả báo cáo thay thế.

## 1. Báo cáo này làm gì

Danh mục TOÀN BỘ barcode đã đăng ký trên DSMART16 (1 mã hàng có thể có
NHIỀU barcode — mỗi barcode 1 dòng riêng) kèm thông tin cơ bản + giá,
snapshot MỖI NGÀY (không giữ lịch sử thay đổi — xem đồng bộ).

**Giờ của số liệu (bản 16.7)**: tiêu đề ghi "Số liệu cập nhật đến HH:mm dd/mm/yyyy", là giờ job bắt đầu đọc DSMART ở lượt gần nhất (job chạy 4 giờ 1 lần), không phải giờ mở báo cáo. Quá 24 giờ chưa đồng bộ thì ghi thêm "ĐÃ
QUÁ 24 GIỜ CHƯA CẬP NHẬT" và web có câu cảnh báo.

15 cột dữ liệu (xem bản 11.63 — BỎ "Tên nhóm" so với mô tả ban đầu, còn
15/16 cột file mẫu, xem lý do bên dưới) — khớp tên cột (riêng "Trạng
Thái" của file mẫu TÁCH thành 2 cột trong báo cáo thực tế: mã thô "Trạng
thái (mã)" + nhãn dịch sẵn "Trạng thái", để vừa lọc được theo mã vừa đọc
được chữ): Barcode, SKU_ID, Mã hàng, Tên hàng, Mã nhóm, Mã NCC, Tên nhà
cung cấp, ĐVT, Giá bán lẻ, Giá nhập theo NCC, Giá Vốn chỉ định, Ngày mở
mã, Trạng thái (mã), Trạng thái, Thuế Nhập.

**Bản 11.59** (theo yêu cầu người dùng, DBA xác nhận bằng dữ liệu thật
29-30/11/2026 — dump đủ 96 cột `SKU_DEF`) — đã THÊM 2 cột **Trạng thái**
(`SKU_DEF.STATUS`: `01`=Hoạt động, `02`=Khoá cả mua và bán, `03`=Khoá
mua vẫn bán được, `04`=Khoá bán vẫn mua được) và **Ngày mở mã**
(`SKU_DEF.OPEN_DATE`) — trước đó 2 cột này để NULL/thiếu, chờ DBA.

**Bản 11.60** (theo yêu cầu người dùng — "Bảng spprice có thuế nhập nhé
bạn" rồi xác nhận "Tax_code đây nhé") — đã THÊM cột cuối cùng còn thiếu:
**Thuế Nhập** = `dbo.SPPRICE.TAX_CODE` (mã thô, vd `T5` — KHÔNG dịch sang
số %, chưa có bảng tra TAX_CODE → % nào được xác nhận). Lấy đúng dòng
SPPRICE của NCC đã xác định ở cột "Mã NCC" (không tự chọn NCC khác).
**ĐẾN ĐÂY BÁO CÁO "FULL BARCODE" ĐÃ ĐỦ TOÀN BỘ CỘT CỦA FILE MẪU GỐC**
(xem bản 11.63 ngay dưới — sau đó BỎ LẠI 1 cột do phát hiện lỗi thật).

**Bản 11.63 (BUG THẬT phát hiện trên production 30/11/2026, người dùng
báo cột "Tên nhóm" hiện sai font — vd "B¸nh biscuit, cracker" thay vì
"Bánh biscuit, cracker")** — đã **BỎ HẲN cột "Tên nhóm"**. Nguyên nhân:
`dbo.SKU_DEF.GRP_NAME` là cột KHÔNG Unicode (DBA xác nhận bằng lỗi SQL
thật `Invalid column name 'GRP_NAME_U'` — không có cột Unicode thay thế
trên chính bảng `SKU_DEF`). Đối chiếu `bc-thay-doi-gia.md` (bản 10.84)
cho thấy báo cáo "Thay đổi giá bán tức thời" trước đó CHỈ từng thêm
`MaNhomHang` (mã), KHÔNG thêm tên — đúng cách né lỗi này; VIEW này lúc
mới tạo (bản 11.57/11.59) lỡ thêm cả "Tên nhóm", lọt qua review độc lập
(lỗi font chỉ thấy khi nhìn DỮ LIỆU THẬT, không phát hiện được qua đọc
code). Giữ nguyên **Mã nhóm** (`GRP_ID`, không phải cột text nên không
lỗi font). Hiện CHƯA có bảng danh mục Unicode nào khác cho "Nhóm hàng" —
nếu sau này cần lại cột "Tên nhóm", phải hỏi DBA xác nhận đúng bảng/cột
bằng dữ liệu thật trước (không đoán). Báo cáo hiện còn **15/16 cột** của
file mẫu gốc, thiếu đúng 1 cột "Tên nhóm" này.

**Phát hiện kèm theo lúc làm bản 11.60, người dùng QUYẾT ĐỊNH BỎ QUA** —
đã từng cân nhắc `dbo.SPPRICE` (khoá theo `SUPP_ID + SKU_ID`, có cờ
`ISDEFAULT`) có thể là bảng "NCC mặc định của mã hàng", đặt câu hỏi liệu
có nên ĐỔI cột "Mã NCC"/"Giá nhập theo NCC" từ cách lấy hiện tại (giao
dịch mua gần nhất `STRANS`) sang `SPPRICE WHERE ISDEFAULT = 1` cho chính
xác hơn — người dùng xác nhận **"Bỏ qua 2 thông tin trên không cần
thiết"** (không cần xác nhận ý nghĩa `ISDEFAULT`/SPPRICE có theo từng kho
hay không) — GIỮ NGUYÊN cách lấy NCC/giá nhập hiện tại (qua `STRANS`),
KHÔNG đổi. Không mở lại câu hỏi này trừ khi người dùng tự nêu lại.

**6 sheet khác của file mẫu gốc "Mẫu Báo Cáo PMH.xlsx"** — rà soát lại
(29/11/2026) theo đúng dữ liệu/báo cáo ĐÃ CÓ trong hệ thống trước khi hỏi
DBA thêm, tránh hỏi lại cái đã có sẵn:

| Sheet mẫu gốc | Trạng thái |
|---|---|
| Thay đổi giá bán tức thời | ĐÃ CÓ — báo cáo riêng `bc-thay-doi-gia-tuc-thoi` (xem "bc-thay-doi-gia.md"), không cần làm thêm gì. |
| Thay đổi giá bán từ thời điểm | ĐÃ CÓ — báo cáo riêng `bc-thay-doi-gia-tu-thoi-diem` (cùng file trên). |
| Giá mua theo NCC | **ĐÃ LÀM (bản 11.62)** — báo cáo riêng `bc-gia-mua-theo-ncc` (xem "bc-don-dat-hang.md", tái dùng NGUYÊN domain `don_dat_hang` đã có, KHÔNG cần VIEW/nguồn mới). |
| BC thay đổi GBKM (giá bán khuyến mãi, lên lịch trước) | **ĐÃ LÀM (bản 11.67)** — báo cáo riêng `bc-thay-doi-gia-ban-km` (xem "bc-thay-doi-gia-ban-km.md"). Xác nhận qua dữ liệu thật: `RTPRPRG` (nguồn CHUNG với "Thay đổi giá từ thời điểm") có sẵn đợt khuyến mãi đánh dấu "KM" trong `DESCRIPT`, không cần nguồn mới — chỉ cần thêm 1 VIEW lọc `DESCRIPT LIKE '%KM%'`. |
| BC thay đổi GN KM (giá nhập khuyến mãi) | **ĐÃ LÀM (bản 11.87)** — báo cáo riêng `bc-pmh-gianhap-km` (xem "bc-pmh-gianhap.md"). Phát hiện mới (02/12/2026, theo người dùng): KHÔNG cần `HISIMPPR` — `dbo.STRANS` đã có sẵn `MDISC_CODE`/`MDISC_AMT` ngay trên từng dòng giao dịch nhập, tự tính được giá trước/sau khuyến mãi. |
| BC thay đổi GN thường (giá nhập thường) | **ĐÃ LÀM (bản 11.87)** — báo cáo riêng `bc-pmh-gianhap-thuong` (cùng file trên). Cùng nguồn STRANS trên, lấy đúng các dòng KHÔNG có `MDISC_CODE`. |
| Báo cáo trạng thái mã hàng theo kho | **ĐÃ LÀM (bản 11.59)** — báo cáo riêng `bc-pmh-trangthai-makho` (xem "bc-pmh-trangthai-makho.md"). Nguồn: `SKU_DEF.STATUS` (DBA xác nhận bằng dữ liệu thật). |
| Sheet7 (báo cáo doanh số KM) | BỎ QUA — sheet mẫu không có cột nào, người dùng xác nhận bỏ qua. |

### 1.1. Cách chọn "đại diện" khi 1 mã hàng có nhiều giá trị khác nhau theo kho/vùng giá/NCC

"Full Barcode" là danh mục ở CẤP CÔNG TY (không có khái niệm theo từng
siêu thị/chi nhánh) — 4 cột sau đây, dù bản chất có thể khác nhau tuỳ
kho/vùng giá/NCC, đều phải CHỌN RA 1 giá trị đại diện duy nhất (CHƯA
CHỐT chính thức với người dùng, dùng tạm — đọc kỹ nếu thấy số liệu "lạ"):

- **Giá bán lẻ** — 1 mã hàng có thể có NHIỀU giá bán khác nhau theo từng
  VÙNG GIÁ — báo cáo TẠM lấy giá của vùng giá có MÃ NHỎ NHẤT làm đại
  diện. Cần giá CHÍNH XÁC theo đúng vùng thì dùng báo cáo "Giá bán theo
  SKU" (API đối tác) hoặc báo lại để tách thêm cột "Vùng giá".
- **Giá Vốn chỉ định** — giá vốn bình quân thực tế có thể khác nhau giữa
  các chi nhánh (nhập hàng khác đợt/khác giá) — báo cáo lấy TRUNG BÌNH
  CỘNG giá vốn bình quân của TẤT CẢ chi nhánh đang có mã hàng đó, nên có
  thể LỆCH so với giá vốn THẬT ở 1 siêu thị cụ thể.
- **Mã NCC / Giá nhập theo NCC** — DSMART16 không có khái niệm "NCC mặc
  định" ở danh mục, nên lấy theo GIAO DỊCH MUA GẦN NHẤT (ở bất kỳ chi
  nhánh nào trong toàn chuỗi, không riêng 1 kho) — mã hàng lâu chưa nhập
  lại sẽ hiện đúng NCC/giá của LẦN NHẬP GẦN NHẤT đó, không phải giá
  "hiện tại".
- **Thuế Nhập** — 1 mã hàng có thể có nhiều dòng giá mua (SPPRICE) — ưu
  tiên dòng KHÔNG gắn với 1 kho cụ thể (cấp công ty) nếu có; nếu không có
  thì lấy dòng sửa gần đây nhất ở bất kỳ kho nào — LUÔN lấy đúng dòng của
  NCC đã chọn ở trên (không tự chọn NCC khác), tránh Mã NCC và Thuế Nhập
  lệch nhau giữa 2 nguồn.

## 2. Nguồn dữ liệu

Domain `pmh_full_barcode`, VIEW MỚI `dbo.vw_PMH_FullBarcode` trên CSDL
`DSMART16` — 4 giả định "đại diện" (giá bán lẻ/giá vốn/NCC/thuế nhập) đã
giải thích bằng lời ở mục 1.1; chi tiết kỹ thuật đầy đủ từng cột (tên
bảng/cột SQL, OUTER APPLY, INDEX cần thêm nếu chậm) xem file VIEW:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Full Barcode (DSMART16 trung tâm).sql`

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy file `.sql` ở mục 2 trên CSDL `DSMART16` — kiểm tra ngay bằng 2 câu `SELECT` cuối file (tốc độ + đối chiếu 1 mã hàng nhiều barcode) | DBA |
| 2 | Chạy `node etl/scripts/seedPmhFullBarcodeSync.js` (thư mục `etl/`) — tạo job đồng bộ domain `pmh_full_barcode`, tái dùng Nguồn dữ liệu "DSMART16 - Live" đã có | Admin etl-admin / IT-Dev |
| 3 | Chờ job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ → xem "Lần chạy gần nhất") | IT/Dev |
| 4 | Chạy `node rp-server/scripts/seedPmhFullBarcodeReport.js [menuCode]` (thư mục `rp-server/`) — tạo báo cáo `bc-pmh-full-barcode` trong danh mục; mặc định đặt ở menu `reports-mua-hang` ("Báo cáo Mua hàng") | Admin rp-user / IT-Dev |
| 5 | Vào Hệ thống → Phân quyền, gán quyền xem `bc-pmh-full-barcode` cho đúng vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin | Admin rp-user |

**Triển khai LẠI bản 11.63 (nếu server đã chạy bản 11.59/11.60 trước đó)**:
chạy lại ĐÚNG THỨ TỰ bước 1 → 2 → 4 ở trên (file `.sql` VIEW/script ETL/
script báo cáo đều `CREATE OR ALTER`/idempotent, chạy lại an toàn) rồi
bấm "Chạy thử" job đồng bộ 1 lần — domain này `KeepHistory=0` (xoá dữ
liệu CŨ không khớp ngày hiện tại mỗi lượt chạy), nên KHÔNG cần resync/đổi
watermark gì thêm, chỉ cần chạy lại là cột "Tên nhóm" biến mất khỏi dữ
liệu.

## 4. Cách kiểm tra sau khi triển khai xong

Mở báo cáo "Full Barcode" (menu "Báo cáo Mua hàng") — phải thấy đủ 15 cột
có dữ liệu (xem bản 11.63 — đã bỏ "Tên nhóm", không còn cột nào khác bị
thiếu), Giá bán lẻ/Giá Vốn chỉ
định/Giá nhập theo NCC có số (không NULL hàng loạt trừ mã hàng thật sự
chưa từng bán/nhập). Cột "Trạng thái" phải hiện ĐÚNG 1 trong 4 nhãn (xem
mục 1), cột "Trạng thái (mã)" hiện đúng mã thô '01'-'04', cột "Thuế Nhập"
hiện mã thô (vd "T5") ở các dòng có Mã NCC (NULL ở dòng chưa xác định
được NCC — bình thường). Lọc/xem 1 mã hàng CÓ NHIỀU barcode (đối
chiếu với câu `SELECT` thứ 2 ở cuối file VIEW) — phải thấy đủ các dòng,
mỗi dòng 1 barcode khác nhau, còn lại các cột khác GIỐNG NHAU (vì cùng 1
mã hàng).

Bấm "Xuất Excel" — phải ra ĐỦ TOÀN BỘ dữ liệu (không bị cắt ở 5.000 dòng,
dù domain có ~91.260 dòng — `lib/reportRunner.js:runDefinitionForExport()`
tự lặp trang cho mọi báo cáo `directDb`), cột "TT" phải đánh số LIÊN TỤC
1..hết (không lặp lại "1, 2, 3..." giữa file).
