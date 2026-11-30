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

15 cột dữ liệu đã có nguồn (khớp tên cột trong file mẫu gốc — riêng
"Trạng Thái" của file mẫu TÁCH thành 2 cột trong báo cáo thực tế: mã thô
"Trạng thái (mã)" + nhãn dịch sẵn "Trạng thái", để vừa lọc được theo mã
vừa đọc được chữ): Barcode, SKU_ID, Mã hàng, Tên hàng, Mã nhóm, Tên nhóm,
Mã NCC, Tên nhà cung cấp, ĐVT, Giá bán lẻ, Giá nhập theo NCC, Giá Vốn chỉ
định, Ngày mở mã, Trạng thái (mã), Trạng thái.

**Bản 11.59** (theo yêu cầu người dùng, DBA xác nhận bằng dữ liệu thật
29-30/11/2026 — dump đủ 96 cột `SKU_DEF`) — đã THÊM 2 cột **Trạng thái**
(`SKU_DEF.STATUS`: `01`=Hoạt động, `02`=Khoá cả mua và bán, `03`=Khoá
mua vẫn bán được, `04`=Khoá bán vẫn mua được) và **Ngày mở mã**
(`SKU_DEF.OPEN_DATE`) — trước đó 2 cột này để NULL/thiếu, chờ DBA.

**1 cột CÒN CHƯA CÓ NGUỒN XÁC NHẬN** (để trống/NULL, KHÔNG đoán — xem
VIEW nguồn mục 2 cho chi tiết):
- **Thuế Nhập** (thuế suất nhập khẩu) — dump 96 cột `SKU_DEF` CÓ thấy
  `TAX_CODE`/`TAX_RATE` (mẫu `TAX_RATE = 8.0`) nhưng CHƯA XÁC NHẬN đây có
  đúng là thuế NHẬP KHẨU hay là thuế GTGT/VAT (8% trùng mức VAT phổ
  thông — rất có thể là VAT). Cần hỏi DBA/người dùng xác nhận ý nghĩa
  thật của `TAX_RATE` trước khi thêm.

Khi có xác nhận cột Thuế Nhập, bổ sung tiếp vào VIEW `vw_PMH_FullBarcode`
(mục 2) rồi chạy lại `node rp-server/scripts/seedPmhFullBarcodeReport.js`
để báo cáo nhận cột mới — không cần đổi kiến trúc đã có.

**6 sheet khác của file mẫu gốc "Mẫu Báo Cáo PMH.xlsx"** — rà soát lại
(29/11/2026) theo đúng dữ liệu/báo cáo ĐÃ CÓ trong hệ thống trước khi hỏi
DBA thêm, tránh hỏi lại cái đã có sẵn:

| Sheet mẫu gốc | Trạng thái |
|---|---|
| Thay đổi giá bán tức thời | ĐÃ CÓ — báo cáo riêng `bc-thay-doi-gia-tuc-thoi` (xem "bc-thay-doi-gia.md"), không cần làm thêm gì. |
| Thay đổi giá bán từ thời điểm | ĐÃ CÓ — báo cáo riêng `bc-thay-doi-gia-tu-thoi-diem` (cùng file trên). |
| Giá mua theo NCC | **ĐÃ CÓ DỮ LIỆU, KHÔNG CẦN HỎI DBA** — báo cáo "Đơn đặt hàng"/"Đơn nhập hàng" (`bc-don-dat-hang`/`bc-don-nhap-hang`, bản 8.75) đã có đủ Mã NCC + Tên NCC + Đơn giá + Mã hàng (nguồn `STRANS` JOIN `SUPPLIER` — ĐÚNG nguồn vừa dùng cho "Mã NCC"/"Giá nhập theo NCC" ở sheet "Full Barcode"). Chỉ cần viết 1 báo cáo mới đọc lại domain `don_dat_hang` đã có (liệt kê theo NCC + lấy giao dịch gần nhất/mã hàng), KHÔNG cần VIEW/nguồn mới. |
| BC thay đổi GBKM (giá bán khuyến mãi, lên lịch trước) | **CHƯA CHẮC — tự kiểm tra trước khi hỏi DBA**. Báo cáo "Thay đổi giá từ thời điểm" (`bc-thay-doi-gia-tu-thoi-diem`) đọc TOÀN BỘ `RTPRPRG`, KHÔNG lọc tách đợt "giá thường" / "giá khuyến mãi" — nếu `RTPRPRG` dùng CHUNG cho cả 2 loại đợt thì dữ liệu sheet này CÓ THỂ đã nằm sẵn trong báo cáo đó, chỉ chưa tách cột hiển thị. Cần kiểm tra thật (lọc cột `DESCRIPT`/"Mô tả đợt" coi có đợt nào ghi "KM" không) trước khi hỏi DBA có bảng khác. |
| BC thay đổi GN KM (giá nhập khuyến mãi) | **THẬT SỰ CHƯA CÓ — cần hỏi DBA.** Khác giá BÁN — không có bảng log lịch sử giá NHẬP nào (`HISIMPPR`, bảng nghi là nguồn này, đã được DBA xác nhận RỖNG HOÀN TOÀN 2 lần, kể cả quét không lọc mã hàng). Dữ liệu gần nhất có chỉ là giá nhập TỪNG LẦN giao dịch (trong `bc-don-nhap-hang`), không phải bảng "giá cũ→giá mới" sẵn có. |
| BC thay đổi GN thường (giá nhập thường) | **THẬT SỰ CHƯA CÓ — cần hỏi DBA.** Cùng lý do trên (không có bảng lịch sử giá nhập, HISIMPPR rỗng). |
| Báo cáo trạng thái mã hàng theo kho | **ĐÃ LÀM (bản 11.59)** — báo cáo riêng `bc-pmh-trangthai-makho` (xem "bc-pmh-trangthai-makho.md"). Nguồn: `SKU_DEF.STATUS` (DBA xác nhận bằng dữ liệu thật). |
| Sheet7 (báo cáo doanh số KM) | BỎ QUA — sheet mẫu không có cột nào, người dùng xác nhận bỏ qua. |

## 2. Nguồn dữ liệu

Domain `pmh_full_barcode`, VIEW MỚI `dbo.vw_PMH_FullBarcode` trên CSDL
`DSMART16` — xem đầy đủ chú thích nguồn từng cột (+ 3 giả định CHƯA CHỐT:
đại diện 1 giá bán lẻ/vùng giá nhỏ nhất, giá vốn TRUNG BÌNH mọi chi
nhánh, NCC của giao dịch mua gần nhất TOÀN CHUỖI) tại:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Full Barcode (DSMART16 trung tâm).sql`

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy file `.sql` ở mục 2 trên CSDL `DSMART16` — kiểm tra ngay bằng 2 câu `SELECT` cuối file (tốc độ + đối chiếu 1 mã hàng nhiều barcode) | DBA |
| 2 | Chạy `node etl/scripts/seedPmhFullBarcodeSync.js` (thư mục `etl/`) — tạo job đồng bộ domain `pmh_full_barcode`, tái dùng Nguồn dữ liệu "DSMART16 - Live" đã có | Admin etl-admin / IT-Dev |
| 3 | Chờ job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ → xem "Lần chạy gần nhất") | IT/Dev |
| 4 | Chạy `node rp-server/scripts/seedPmhFullBarcodeReport.js [menuCode]` (thư mục `rp-server/`) — tạo báo cáo `bc-pmh-full-barcode` trong danh mục; mặc định đặt ở menu `reports-mua-hang` ("Báo cáo Mua hàng") | Admin rp-user / IT-Dev |
| 5 | Vào Hệ thống → Phân quyền, gán quyền xem `bc-pmh-full-barcode` cho đúng vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin | Admin rp-user |

## 4. Cách kiểm tra sau khi triển khai xong

Mở báo cáo "Full Barcode" (menu "Báo cáo Mua hàng") — phải thấy đủ 15 cột
có dữ liệu (1 cột Thuế Nhập CHƯA có, không hiện), Giá bán lẻ/Giá Vốn chỉ
định/Giá nhập theo NCC có số (không NULL hàng loạt trừ mã hàng thật sự
chưa từng bán/nhập). Cột "Trạng thái" phải hiện ĐÚNG 1 trong 4 nhãn (xem
mục 1), cột "Trạng thái (mã)" hiện đúng mã thô '01'-'04'. Lọc/xem 1 mã hàng CÓ NHIỀU barcode (đối
chiếu với câu `SELECT` thứ 2 ở cuối file VIEW) — phải thấy đủ các dòng,
mỗi dòng 1 barcode khác nhau, còn lại các cột khác GIỐNG NHAU (vì cùng 1
mã hàng).

Bấm "Xuất Excel" — phải ra ĐỦ TOÀN BỘ dữ liệu (không bị cắt ở 5.000 dòng,
dù domain có ~91.260 dòng — `lib/reportRunner.js:runDefinitionForExport()`
tự lặp trang cho mọi báo cáo `directDb`), cột "TT" phải đánh số LIÊN TỤC
1..hết (không lặp lại "1, 2, 3..." giữa file).
