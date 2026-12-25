# Báo cáo `bc-pmh-gianhap-km` + `bc-pmh-gianhap-thuong` — "BC thay đổi GN KM" / "BC thay đổi GN thường"

Tài liệu triển khai riêng cho 2 báo cáo MỚI (bản 11.87, Phòng Mua Hàng,
theo yêu cầu người dùng), là 2 sheet CUỐI CÙNG còn thiếu của file mẫu
thật "Mẫu Báo Cáo PMH.xlsx" — trước đây đánh dấu "THẬT SỰ CHƯA CÓ — cần
hỏi DBA" trong `bc-pmh-full-barcode.md` vì tưởng cần bảng `HISIMPPR` (đã
xác nhận RỖNG HOÀN TOÀN 2 lần). 2 báo cáo này DÙNG CHUNG domain gốc
STRANS/`TRANS_CODE IN ('133','333')` đã dùng cho các báo cáo "Nhập hàng
theo ngành hàng"/"...theo mã hàng" (xem "bc-nhap-hang-sku-nganhhang.md"
cho ngữ cảnh/quy ước chung — `SKU_DEF`/`SUPPLIER` JOIN, "Mã kho" giữ mã
thô trong kết quả), nên tài liệu này viết GỘP + NGẮN GỌN cho phần dùng
chung, chỉ nêu điểm khác riêng từng báo cáo.

## 1. Báo cáo này làm gì

**Phát hiện mới (02/12/2026, theo người dùng) — KHÔNG CẦN `HISIMPPR`**:
`dbo.STRANS` (CÙNG nguồn `TRANS_CODE IN ('133','333')`) đã có sẵn cột
`MDISC_CODE` (mã đợt khuyến mãi)/`MDISC_AMT` (số tiền giảm THẬT, không
phải %) NGAY TRÊN TỪNG DÒNG giao dịch nhập. Không có bảng "giá cũ→giá
mới" sẵn như "Thay đổi giá bán" — thay vào đó TỰ TÍNH từ chính 1 dòng
giao dịch:
- Giá nhập SAU khuyến mãi (giá THẬT đã trả) = `AMOUNT / QTY`.
- Giá nhập TRƯỚC khuyến mãi (giá gốc, suy ra) = `(AMOUNT + MDISC_AMT) / QTY`.
- Mức giảm/đơn vị = `MDISC_AMT / QTY`; % giảm = `MDISC_AMT / (AMOUNT + MDISC_AMT)`.

2 báo cáo chia nhau CHÍNH XÁC toàn bộ giao dịch nhập (`TRANS_CODE IN
('133','333')`, `STATUS NOT IN ('D','E')`) theo CÓ/KHÔNG `MDISC_CODE`,
không trùng không thiếu dòng nào:

- **`bc-pmh-gianhap-km` ("BC thay đổi GN KM")** — CHỈ các dòng CÓ
  `MDISC_CODE` (có khuyến mãi) — hiện đủ Giá nhập trước KM/Mức giảm/Tổng
  tiền giảm/Giá nhập sau KM/% giảm + Mã khuyến mãi.
- **`bc-pmh-gianhap-thuong` ("BC thay đổi GN thường")** — CHỈ các dòng
  KHÔNG có `MDISC_CODE` (không khuyến mãi) — không có khái niệm "giá
  trước/sau" (không có gì để so sánh), chỉ hiện đúng 1 cột "Giá nhập" =
  `AMOUNT / QTY`.

**Chọn khoảng ngày cũ (bản 14.97)**: 2 báo cáo chỉ có số từ ngày hệ thống bắt đầu đồng bộ. Chọn khoảng ngày sớm hơn thì tiêu đề ghi "Có số từ ngày dd/mm/yyyy" và web có câu nhắc. Trống ở các ngày trước đó là chưa có dữ
liệu, không phải không nhập hàng. 2 nguồn này không có job Lịch sử: không xoá để đồng bộ lại, tháng DSMART16 không còn giữ sẽ mất hẳn.

⚠️ **GIẢ ĐỊNH CHƯA CHỐT TUYỆT ĐỐI** (giống cảnh báo ở "BC thay đổi GBKM")
— dựa trên ĐÚNG 1 mẫu dữ liệu thật đã xem, TOÀN BỘ dòng mẫu đều
`TRANS_CODE='133'` — CHƯA xác nhận `'333'` có bao giờ mang `MDISC_CODE`
hay không. Cả 2 VIEW vẫn để `TRANS_CODE IN ('133','333')` cho ĐỦ phạm vi
như các báo cáo nhập hàng khác — nếu sau này phát hiện `'333'` không bao
giờ có khuyến mãi thì `bc-pmh-gianhap-km` tự nhiên không có dòng nào
thuộc kênh đó, không sai gì (không cần sửa VIEW).

**Đơn đã huỷ (bản 14.93)**: phiếu nhập đã huỷ trên DSMART thì không tính, kể cả huỷ sau khi đã lên báo cáo. Huỷ trong hôm nay hoặc hôm qua thì hết trên báo cáo sau khoảng 15 đến 30 phút, ngày
cũ hơn trong tháng thì trễ nhất sáng hôm sau. Chi tiết: `hướng_dẫn_báo_cáo.md` mục 16.3.

## 2. Nguồn dữ liệu

2 VIEW MỚI, độc lập, trên CSDL `DSMART16`:
- `dbo.vw_PMH_GiaNhapKhuyenMai` — xem SQL đầy đủ (+ chú thích nguồn từng
  cột, giả định) tại `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH
  Giá nhập khuyến mãi (DSMART16 trung tâm).sql`.
- `dbo.vw_PMH_GiaNhapThuong` — mirror VIEW trên, chỉ đổi điều kiện lọc
  `MDISC_CODE`, xem `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH
  Giá nhập thường (DSMART16 trung tâm).sql`.

Cả 2 VIEW dùng chung khoá `MaThucThe` = `STK_ID + TRANS_NUM + IDX` (khoá
tự nhiên chi tiết từng dòng STRANS, ĐÚNG quy ước đã dùng ở các VIEW chi
tiết khác). "Mã kho" (`STK_ID`) giữ RAW trong kết quả — chỉ bộ lọc "Siêu
thị" dịch tên qua "Ánh xạ Điểm - STK_ID" (`translateStkViaDiemStkMapping:
true`), đúng mẫu `bc-nhap-hang-sku-nganhhang.md`.

Domain đồng bộ: `pmh_gianhap_km` (nhỏ — chỉ giao dịch CÓ khuyến mãi) và
`pmh_gianhap_thuong` (LỚN — phần lớn giao dịch nhập hàng, xem cảnh báo
dung lượng trong file sync script tương ứng).

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy file `.sql` "Thiết lập VIEW PMH Giá nhập khuyến mãi (DSMART16 trung tâm).sql" — kiểm tra bằng các câu `SELECT` cuối file | DBA |
| 2 | Chạy file `.sql` "Thiết lập VIEW PMH Giá nhập thường (DSMART16 trung tâm).sql" — kiểm tra bằng câu `SELECT` đối chiếu tổng số dòng 2 VIEW = tổng STRANS gốc | DBA |
| 3 | Chạy `node etl/scripts/seedPmhGiaNhapKmSync.js` (thư mục `etl/`) — tạo job đồng bộ `pmh_gianhap_km`, tái dùng Nguồn dữ liệu "DSMART16 - Live" đã có | Admin etl-admin / IT-Dev |
| 4 | Chạy `node etl/scripts/seedPmhGiaNhapThuongSync.js` (thư mục `etl/`) — tạo job đồng bộ `pmh_gianhap_thuong` | Admin etl-admin / IT-Dev |
| 5 | Chờ 2 job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ → xem "Lần chạy gần nhất") — job `pmh_gianhap_thuong` có thể CHẬM vì dữ liệu lớn | IT/Dev |
| 6 | Chạy `node rp-server/scripts/seedPmhGiaNhapKmReport.js [menuCode]` (thư mục `rp-server/`) — tạo báo cáo `bc-pmh-gianhap-km`; mặc định menu `reports-mua-hang` | Admin rp-user / IT-Dev |
| 7 | Chạy `node rp-server/scripts/seedPmhGiaNhapThuongReport.js [menuCode]` (thư mục `rp-server/`) — tạo báo cáo `bc-pmh-gianhap-thuong` | Admin rp-user / IT-Dev |
| 8 | Vào Hệ thống → Phân quyền, gán quyền xem `bc-pmh-gianhap-km`/`bc-pmh-gianhap-thuong` cho đúng vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin | Admin rp-user |

## 4. Cách kiểm tra sau khi triển khai xong

- Mở "BC thay đổi GN KM" — mọi dòng PHẢI có "Mã khuyến mãi", "Giá nhập
  trước KM" ≥ "Giá nhập sau KM", "% giảm" trong khoảng 0–100.
- Mở "BC thay đổi GN thường" — không có dòng nào trùng Mã thực thể với
  báo cáo trên (2 báo cáo chia nhau CHÍNH XÁC, không trùng không thiếu).
- Đối chiếu tổng SL nhập của CẢ 2 báo cáo (cộng lại, cùng khoảng ngày,
  cùng kho/mã hàng) với tổng SL của báo cáo "Nhập hàng theo mã hàng-ngành
  hàng" (`bc-nhap-hang-sku-nganhhang`) — PHẢI KHỚP TUYỆT ĐỐI (cùng nguồn
  STRANS, chỉ khác cách tách theo khuyến mãi).
