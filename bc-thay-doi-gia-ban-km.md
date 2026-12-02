# Báo cáo `bc-thay-doi-gia-ban-km` — "BC thay đổi GBKM"

Tài liệu triển khai riêng cho báo cáo MỚI (bản 11.67, Phòng Mua Hàng,
theo yêu cầu người dùng, dựa trên sheet "BC thay đổi GBKM" của file mẫu
thật "Mẫu Báo Cáo PMH.xlsx"). Báo cáo này **DÙNG CHUNG domain/VIEW gốc**
với báo cáo "Thay đổi giá từ thời điểm" (`bc-thay-doi-gia-tu-thoi-diem`,
xem "bc-thay-doi-gia.md") — chỉ khác đúng 1 điều kiện lọc, nên tài liệu
này NGẮN GỌN, trỏ sang file gốc cho mọi phần dùng chung (đúng ngoại lệ
cho phép ở quy ước bắt buộc).

## 1. Báo cáo này làm gì

Liệt kê các **đợt thay đổi giá bán ĐƯỢC LÊN LỊCH TRƯỚC có đánh dấu khuyến
mãi** ("KM") — ĐÚNG cùng nghiệp vụ/công thức/cột với "Thay đổi giá từ
thời điểm" (xem "bc-thay-doi-gia.md" mục 1 để hiểu đầy đủ ý nghĩa Giá cũ/
Giá mới/Ngày áp dụng/Mã đợt/Mô tả đợt — KHÔNG lặp lại ở đây), **CHỈ LỌC
RIÊNG** các đợt có cột "Mô tả đợt" chứa chữ "KM".

**Phát hiện qua điều tra thật (29/11-01/12/2026)** — ban đầu nghi ngờ cần
nguồn/VIEW hoàn toàn mới (thử cột `RTPRPRG.RS_CODE` — SAI, cột này có
ĐÚNG 1 giá trị duy nhất cho TOÀN BỘ dữ liệu, không phân biệt được gì; thử
tiền tố `PR_DOC` — không rõ ràng). Dò tiếp qua cột `DESCRIPT` ("Mô tả
đợt") — xác nhận bằng dữ liệu thật: CÓ SẴN các đợt ghi rõ chữ "KM" (vd
"KM gia ban NCC 54070", "TDG hung KM Fuji - L1"), TRỘN LẪN với đợt giá
thường trong CÙNG 1 bảng `RTPRPRG` mà "Thay đổi giá từ thời điểm" đã
dùng từ bản 10.79 — **KHÔNG CẦN nguồn mới, không cần hỏi DBA gì thêm**,
chỉ cần thêm đúng 1 điều kiện `WHERE DESCRIPT LIKE '%KM%'`.

⚠️ **GIẢ ĐỊNH CHƯA CHỐT TUYỆT ĐỐI** — lọc "KM" dựa trên mẫu dữ liệu thật
đã xem (5 mô tả), KHÔNG phải xác nhận chính thức của DBA rằng "KM" LUÔN
ĐÚNG = "khuyến mãi" cho MỌI đợt. Nếu sau này phát hiện đợt ghi "KM" nhưng
không phải khuyến mãi thật (hoặc ngược lại), báo lại để sửa điều kiện lọc
ở VIEW.

## 2. Nguồn dữ liệu

Domain MỚI `thaydoigia_bankhuyenmai`, VIEW MỚI `dbo.vw_ThayDoiGiaBanKhuyenMai`
trên CSDL `DSMART16` — **MIRROR TUYỆT ĐỐI** VIEW `vw_ThayDoiGiaTuThoiDiem`
(xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thay đổi giá từ
thời điểm (DSMART16 trung tâm).sql" để hiểu đầy đủ từng cột), **CHỈ THÊM
ĐÚNG 1 điều kiện** `AND p.DESCRIPT LIKE N'%KM%'` vào `WHERE` — xem SQL
đầy đủ tại:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW BC thay đổi GBKM (DSMART16 trung tâm).sql`

KHÔNG đụng VIEW/domain/báo cáo "Thay đổi giá từ thời điểm" hiện có — 2
VIEW hoàn toàn độc lập (dù cùng đọc 1 bảng `RTPRPRG`), đồng bộ bằng 2 job
ETL riêng biệt (dữ liệu bị trùng lặp giữa 2 domain CHO ĐÚNG các đợt KM —
chấp nhận được vì domain KM nhỏ hơn hẳn domain gốc).

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy file `.sql` ở mục 2 trên CSDL `DSMART16` — kiểm tra ngay bằng 3 câu `SELECT` cuối file (mọi dòng `MoTaDot` phải chứa "KM"; tổng số dòng phải nhỏ hơn hẳn `vw_ThayDoiGiaTuThoiDiem`) | DBA |
| 2 | Chạy `node etl/scripts/seedThayDoiGiaBanKmSync.js` (thư mục `etl/`) — tạo job đồng bộ domain `thaydoigia_bankhuyenmai`, tái dùng Nguồn dữ liệu "DSMART16 - Live" đã có | Admin etl-admin / IT-Dev |
| 3 | Chờ job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ → xem "Lần chạy gần nhất") | IT/Dev |
| 4 | Chạy `node rp-server/scripts/seedThayDoiGiaBanKmReport.js [menuCode]` (thư mục `rp-server/`) — tạo báo cáo `bc-thay-doi-gia-ban-km`; mặc định đặt ở menu `reports-mua-hang` ("Báo cáo Mua hàng", mirror các sheet PMH khác — truyền `reports-kinh-doanh` nếu muốn đặt cạnh "Thay đổi giá từ thời điểm") | Admin rp-user / IT-Dev |
| 5 | Vào Hệ thống → Phân quyền, gán quyền xem `bc-thay-doi-gia-ban-km` cho đúng vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin | Admin rp-user |

## 4. Cách kiểm tra sau khi triển khai xong

Mở báo cáo "BC thay đổi GBKM" (menu "Báo cáo Mua hàng") — cột "Mô tả đợt"
PHẢI chứa chữ "KM" ở MỌI dòng (không có dòng nào thiếu).

**Đối chiếu với "Thay đổi giá từ thời điểm"**: lọc CÙNG 1 Mã đợt (cột "Mã
đợt") ở cả 2 báo cáo — phải thấy y hệt Giá cũ/Giá mới/Ngày áp dụng (vì
cùng 1 nguồn `RTPRPRG`, chỉ khác 1 báo cáo hiện TẤT CẢ đợt, 1 báo cáo chỉ
hiện đợt KM).

Tổng số dòng của báo cáo này PHẢI NHỎ HƠN HẲN tổng số dòng "Thay đổi giá
từ thời điểm" (vì chỉ là tập con).

## 5. Bản 11.91/11.92 — THÊM bộ lọc "Khoảng ngày áp dụng" riêng (KHÔNG đổi ý nghĩa "Khoảng ngày báo cáo")

**Theo báo cáo người dùng (bản 11.91)** — lọc "Khoảng ngày báo cáo"
01/07-02/12/2026 ra "Không có dữ liệu", bỏ bộ lọc ngày thì chỉ thấy dữ
liệu "năm cũ". Bản 11.91 ban đầu ĐỔI HẲN `EventDate` sang Ngày áp dụng —
**bản 11.92 (ngay sau đó, theo yêu cầu người dùng) REVERT LẠI**: báo cáo
này cần lọc được CẢ "ngày cải giá" (ngày nhập/sửa) LẪN "Ngày áp dụng",
nên GIỮ NGUYÊN `EventDate = MODI_DATE` ("Khoảng ngày cải giá" — đổi nhãn
cho rõ, không đổi ý nghĩa), THÊM filter MỚI ĐỘC LẬP "Khoảng ngày áp
dụng" (`ngayApDungRange`, cột `NgayApDung` đã có sẵn). Xem chi tiết đầy
đủ ở "bc-thay-doi-gia.md" mục 5 — KHÔNG lặp lại ở đây.

**Triển khai**: chạy lại VIEW "Thiết lập VIEW BC thay đổi GBKM (DSMART16
trung tâm).sql" + `node rp-server/scripts/seedThayDoiGiaBanKmReport.js`
+ resync domain `thaydoigia_bankhuyenmai` (dùng lại
`node etl/scripts/resyncThayDoiGiaWatermark.js --confirm`, script đã
gộp đủ cả 3 domain "thay đổi giá").
