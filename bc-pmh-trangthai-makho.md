# Báo cáo `bc-pmh-trangthai-makho` — "Báo cáo trạng thái mã hàng theo kho"

Tài liệu triển khai riêng cho báo cáo MỚI (bản 11.59, theo yêu cầu người
dùng — "Bạn xử lý báo cáo mã hàng luôn nhé", sau khi xác nhận bằng dữ
liệu thật cột `SKU_DEF.STATUS` — dựa trên sheet "Báo cáo trạng thái mã
hàng (theo điểm)" của file mẫu thật "Mẫu Báo Cáo PMH.xlsx"). Kiến trúc
giống hệt `bc-pmh-full-barcode` (SourceType `directDb` thuần, không cần
runner riêng — xem "bc-pmh-full-barcode.md" mục "LỊCH SỬ KIẾN TRÚC" cho
bối cảnh đầy đủ: mỗi sheet trong file mẫu PMH là 1 báo cáo RIÊNG, tên
đúng tên sheet).

## 1. Báo cáo này làm gì

Liệt kê từng cặp **(kho, mã hàng)** đang có hồ sơ tồn kho tại kho đó
(1 mã hàng có thể xuất hiện ở NHIỀU kho — mỗi kho 1 dòng riêng), kèm
**trạng thái kinh doanh** của mã hàng đó + thông tin giá/NCC theo ĐÚNG
kho đang xem (chính xác hơn "Full Barcode" — xem mục 2).

**Giờ của số liệu (bản 16.7)**: tiêu đề ghi "Số liệu cập nhật đến HH:mm dd/mm/yyyy", là giờ job bắt đầu đọc DSMART ở lượt gần nhất (job chạy 4 giờ 1 lần), không phải giờ mở báo cáo. Quá 24 giờ chưa đồng bộ thì ghi thêm "ĐÃ
QUÁ 24 GIỜ CHƯA CẬP NHẬT" và web có câu cảnh báo.

**Trạng thái mã hàng** (`dbo.SKU_DEF.STATUS`, người dùng xác nhận bằng dữ
liệu thật 29-30/11/2026):

| Mã | Ý nghĩa |
|---|---|
| `01` | Hoạt động |
| `02` | Khoá cả mua và bán |
| `03` | Khoá mua, vẫn bán được |
| `04` | Khoá bán, vẫn mua được |

**QUAN TRỌNG — Trạng thái là thuộc tính CHUNG cho cả chuỗi**: `SKU_DEF`
(bảng danh mục mã hàng) KHÔNG có cột mã kho nào — 1 mã hàng chỉ có ĐÚNG 1
trạng thái, GIỐNG NHAU ở mọi kho đang bán/nhập mã đó. "Theo kho" ở đây
nghĩa là: liệt kê những KHO NÀO đang có mã hàng đó (qua hồ sơ tồn kho
`STK_INFO`), không phải "trạng thái khác nhau theo từng kho".

11 cột đã có nguồn (Mã kho, Tên kho hàng, Mã hàng, Tên hàng, Mã nhóm,
Mã NCC, Tên nhà cung cấp, ĐVT, Giá bán lẻ, Giá nhập theo NCC, Giá Vốn
chỉ định) + **Ngày mở mã** + **Trạng thái/Trạng thái (mã)** +
**Thuế Nhập** (`dbo.SPPRICE.TAX_CODE`, bản 11.60, theo yêu cầu người
dùng — "Bảng spprice có thuế nhập nhé bạn"/"Tax_code đây nhé" — mã thô
vd `T5`, lấy đúng dòng SPPRICE của NCC đã xác định ở cột "Mã NCC") —
= **15 cột dữ liệu** (16 trước khi bỏ "Tên nhóm" — xem bản 11.63 ngay
dưới đây — BỎ HẲN, không có nguồn Unicode).

**Bản 11.63 (BUG THẬT phát hiện trên production 30/11/2026, người dùng
báo cột "Tên nhóm" hiện sai font — vd "B¸nh biscuit, cracker" thay vì
"Bánh biscuit, cracker")** — đã **BỎ HẲN cột "Tên nhóm"** khỏi VIEW/domain/
báo cáo. Nguyên nhân: `dbo.SKU_DEF.GRP_NAME` là cột KHÔNG Unicode (DBA xác
nhận bằng lỗi SQL thật `Invalid column name 'GRP_NAME_U'` — không có cột
Unicode thay thế trên chính bảng `SKU_DEF`). Đối chiếu `bc-thay-doi-gia.md`
(bản 10.84) cho thấy báo cáo "Thay đổi giá bán tức thời" trước đó CHỈ
từng thêm `MaNhomHang` (mã), KHÔNG thêm tên — đúng cách né lỗi này; VIEW
PMH lúc mới tạo (bản 11.59) lỡ thêm cả "Tên nhóm", lọt qua review độc lập
(lỗi font chỉ thấy khi nhìn DỮ LIỆU THẬT, không phát hiện được qua đọc
code). Giữ nguyên **Mã nhóm** (`GRP_ID`, không phải cột text nên không
lỗi font). Hiện CHƯA có bảng danh mục Unicode nào khác cho "Nhóm hàng" —
nếu sau này cần lại cột "Tên nhóm", phải hỏi DBA xác nhận đúng bảng/cột
bằng dữ liệu thật trước (không đoán).

**Khác "Full Barcode" (chính xác hơn, không cần giả định)**: báo cáo này
BIẾT ĐÚNG kho đang xem nên lấy ĐÚNG giá bán lẻ theo vùng giá của kho đó
(không cần giả định "vùng giá nhỏ nhất"), ĐÚNG giá vốn bình quân của
CHÍNH kho đó (không cần lấy trung bình nhiều chi nhánh), và ĐÚNG NCC/giá
nhập của giao dịch gần nhất TẠI kho đó (không phải bất kỳ chi nhánh nào
trong chuỗi).

**Riêng cột "Thuế Nhập" vẫn còn 1 điểm CHƯA CHỐT** (giống "Full Barcode"):
1 mã hàng có thể có NHIỀU dòng giá mua (`SPPRICE`) khác nhau — báo cáo ưu
tiên lấy theo thứ tự: (1) dòng SPPRICE CÓ khai đúng kho đang xem, nếu có
→ (2) nếu không, dòng CẤP CÔNG TY (không gắn kho cụ thể) → (3) nếu vẫn
không có, dòng SPPRICE sửa gần đây nhất ở BẤT KỲ kho khác. Thứ tự ưu
tiên này CHƯA được DBA xác nhận SPPRICE có thật sự tách riêng theo từng
kho hay không — nếu thấy Thuế Nhập "lạ" ở 1 mã hàng cụ thể, khả năng cao
là mã đó có nhiều dòng SPPRICE mâu thuẫn nhau.

## 2. Nguồn dữ liệu

Domain `pmh_trangthai_makho`, VIEW MỚI `dbo.vw_PMH_TrangThaiMaHangTheoKho`
trên CSDL `DSMART16` — giả định "Thuế Nhập" đã giải thích bằng lời ở mục
1; chi tiết kỹ thuật đầy đủ từng cột (tên bảng/cột SQL, OUTER APPLY) xem
file VIEW:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Trạng thái mã hàng theo kho (DSMART16 trung tâm).sql`

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy file `.sql` ở mục 2 trên CSDL `DSMART16` — kiểm tra ngay bằng 3 câu `SELECT` cuối file (tốc độ + đủ 4 giá trị Trạng Thái + 1 mã hàng ở nhiều kho có Trạng Thái GIỐNG NHAU) | DBA |
| 2 | Chạy `node etl/scripts/seedPmhTrangThaiMaHangSync.js` (thư mục `etl/`) — tạo job đồng bộ domain `pmh_trangthai_makho`, tái dùng Nguồn dữ liệu "DSMART16 - Live" đã có | Admin etl-admin / IT-Dev |
| 3 | Chờ job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ → xem "Lần chạy gần nhất") | IT/Dev |
| 4 | Chạy `node rp-server/scripts/seedPmhTrangThaiMaHangReport.js [menuCode]` (thư mục `rp-server/`) — tạo báo cáo `bc-pmh-trangthai-makho` trong danh mục; mặc định đặt ở menu `reports-mua-hang` ("Báo cáo Mua hàng") | Admin rp-user / IT-Dev |
| 5 | Vào Hệ thống → Phân quyền, gán quyền xem `bc-pmh-trangthai-makho` cho đúng vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin | Admin rp-user |

**Triển khai LẠI bản 11.63 (nếu server đã chạy bản 11.59/11.60 trước đó)**:
chạy lại ĐÚNG THỨ TỰ bước 1 → 2 → 4 ở trên (file `.sql` VIEW/script ETL/
script báo cáo đều `CREATE OR ALTER`/idempotent, chạy lại an toàn) rồi
bấm "Chạy thử" job đồng bộ 1 lần — domain này `KeepHistory=0` (xoá dữ
liệu CŨ không khớp ngày hiện tại mỗi lượt chạy), nên KHÔNG cần resync/đổi
watermark gì thêm, chỉ cần chạy lại là cột "Tên nhóm" biến mất khỏi dữ
liệu.

**Triển khai LẠI bản 11.95 (LỖI THẬT production — báo cáo lên rất chậm,
chỉ 5/97 kho sau thời gian dài dù bản 11.81 đã đúng)**: job đọc theo lô
bằng OFFSET/FETCH buộc SQL Server sắp xếp lại TOÀN BỘ ~841.671+ dòng
(khoá sắp xếp phụ `MaThucThe` là biểu thức tính ra, không có index) cho
MỖI LÔ MỚI — vì watermark (`EventDate`) luôn = "hôm nay" cho mọi dòng
(domain snapshot), không lô nào lọc bớt được dòng nào, nên tổng chi phí
ETL ≈ (số lô) × (chi phí quét+sắp 1 lần). Đã thêm cờ mới
`ForceSinglePassExtract` (etl.SyncJobs) — job BẬT cờ này đọc nguồn 1 LẦN
DUY NHẤT (không OFFSET/FETCH), chỉ chia lô ở phía Node khi ghi. Chạy lại
bước 1 (nếu VIEW chưa đổi, có thể bỏ) → chạy lại bước 2
(`node etl/scripts/seedPmhTrangThaiMaHangSync.js`, idempotent, tự bật
cờ mới cho job đã có) → `pm2 restart hcrc-etl` (hoặc tương đương, để
tiến trình ETL nạp code `jobs/runSync.js` mới) → bấm "Chạy thử" job đồng
bộ 1 lần ở etl-admin, theo dõi "Lần chạy gần nhất" tiến nhanh hơn hẳn
(không còn dừng ở vài kho đầu).

## 4. Cách kiểm tra sau khi triển khai xong

Mở báo cáo "Báo cáo trạng thái mã hàng theo kho" (menu "Báo cáo Mua
hàng") — cột "Trạng thái" phải hiện ĐÚNG 1 trong 4 nhãn ở mục 1 (không
hiện mã trần '01'/'02'/'03'/'04'). Lọc bộ lọc "Trạng thái" = "Khoá mua,
vẫn bán được" — phải CHỈ còn các dòng mã `03`.

Tìm 1 mã hàng xuất hiện ở NHIỀU kho (vd lọc Mã hàng cùng 1 giá trị) — cột
"Trạng thái" phải GIỐNG NHAU ở mọi dòng của mã đó (vì là thuộc tính
chung), nhưng Giá bán lẻ/Giá Vốn chỉ định CÓ THỂ khác nhau giữa các kho
(vì theo đúng vùng giá/chi nhánh của từng kho). Cột "Thuế Nhập" hiện mã
thô (vd "T5") ở các dòng có Mã NCC.
