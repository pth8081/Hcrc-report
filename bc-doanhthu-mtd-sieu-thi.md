# Báo cáo "Theo dõi doanh thu MTD theo siêu thị"

ReportId `bc-doanhthu-mtd-sieu-thi`, nhóm "Báo cáo vận hành", có từ bản 16.3. Làm theo file mẫu "Báo cáo cùng kỳ MTD 30.11.2026" của người dùng.

## 1. Báo cáo này làm gì

Xem doanh thu từ đầu tháng tới ngày đang chọn (MTD), so với tháng trước và cùng kỳ năm trước, theo từng siêu thị và từng cấp hàng hoá. Báo cáo không có Chỉ tiêu và số bill
(người dùng chốt 29/12/2026). Cần xem Chỉ tiêu thì mở "Theo dõi doanh thu MTD theo kế hoạch".

### 1.1. Tám sheet

| Sheet | Mỗi dòng là |
|---|---|
| ST - Ngành hàng | 1 siêu thị, 1 ngành hàng (mã 4 số) |
| ST - MCH3 | 1 siêu thị, 1 MCH3 (mã 6 số) |
| ST - MCH5 | 1 siêu thị, 1 nhóm hàng (mã 10 số) |
| ST - Mã hàng | 1 siêu thị, 1 mã hàng |
| Chuỗi - Ngành hàng, MCH3, MCH5, Mã hàng | Như trên nhưng cộng mọi siêu thị đang chọn, không tách siêu thị |

Cả 8 sheet cộng lên từ cùng một nguồn nên dòng "Tổng cộng" luôn bằng nhau. Dòng mà cả 3 kỳ đều bằng 0 thì không hiện.

### 1.2. Bộ lọc

- **Khoảng ngày**: bỏ trống là từ đầu tháng tới hôm nay.
- **Siêu thị**: chọn 1, nhiều, hoặc bỏ trống là tất cả.
- **Nhóm siêu thị**: Tất cả (mặc định), LFL, NSO. NSO là siêu thị khai ở etl-admin, trang "Siêu thị NSO". LFL là phần còn lại, không gồm cửa hàng đã đóng cửa.
- **Gồm cửa hàng đã đóng cửa**: mặc định không tính. Quy tắc: `bc-doanh-thu-tong-hop-hcrc.md` mục 1.
- **Chọn sheet**: để xem trên web. Nút "Xuất Excel gộp" và "Xuất PDF gộp" lấy đủ 8 sheet theo đúng bộ lọc đang chọn.

### 1.3. Ba kỳ

| Kỳ | Lấy ngày nào | Ví dụ chọn 01 đến 25/12/2026 |
|---|---|---|
| M | Đúng khoảng đang chọn | 01 đến 25/12/2026 |
| M-1 | Cùng ngày của tháng trước | 01 đến 25/11/2026 |
| Y-1 | Cùng ngày của năm trước | 01 đến 25/12/2025 |

Ngày không có ở tháng đích thì lấy ngày cuối tháng đó, giống `bc-doanhthu-mtd-ke-hoach.md` mục 1.1. Khoảng ngày của từng kỳ ghi ngay trên đầu cột và ở dòng thời gian.

### 1.4. Công thức từng cột

Mỗi kỳ có 5 cột tiền. Doanh thu là AMOUNT + SURPLUS trên DSMART, phiếu đã huỷ không tính.

| Cột | Công thức |
|---|---|
| Tổng doanh số | Mã giao dịch 211 + 221 + 232, trừ hàng trả lại 212 + 222 |
| Bán lẻ (đã trừ B2B trong lẻ) | (221 − 222) − B2B trong lẻ |
| Trong đó: B2B trong lẻ | Tổng giá trị của mã hàng trong danh sách B2B, chỉ tính bill mà giá trị mã đó lớn hơn "Giá trị điều kiện" |
| Trong đó: Bán buôn | 211 − 212 |
| Tổng bán buôn | B2B trong lẻ + Bán buôn |

Vì vậy Tổng doanh số = Bán lẻ + Tổng bán buôn. Nếu kỳ đó có giao dịch mã 232 thì Tổng doanh số lớn hơn đúng bằng số tiền đó, và báo cáo có câu nhắc ghi số tiền.

6 cột %, để trống khi kỳ so sánh bằng 0:

- % M so với M-1 = (M − M-1) ÷ M-1 × 100, cho Tổng doanh số, Bán lẻ, Tổng bán buôn.
- % M so với Y-1 = (M − Y-1) ÷ Y-1 × 100, cho 3 cột như trên.

**B2B trong lẻ dùng chung danh sách với "Theo dõi doanh thu MTD theo kế hoạch"** (người dùng chốt 29/12/2026): mã hàng, siêu thị áp dụng, siêu thị loại trừ và "Giá trị điều kiện"
khai một lần ở etl-admin, trang "Chỉ tiêu Doanh thu MTD theo kế hoạch + B2B trong lẻ". Sửa ở đó thì cả 2 báo cáo đổi theo. Chi tiết: `bc-doanhthu-mtd-ke-hoach.md` mục 1.2.

**Khác với báo cáo MTD theo kế hoạch**: cột "Bán lẻ" ở đây ĐÃ trừ B2B trong lẻ, đúng file mẫu. Cột "Thực đạt — Bán lẻ" ở báo cáo kia CHƯA trừ. Muốn so 2 báo cáo thì so cột "Bán lẻ" ở đây với
cột "Thực đạt bán lẻ khi trừ B2B trong lẻ" ở báo cáo kia. Hai nguồn đồng bộ lệch nhau vài phút nên số hôm nay có thể chênh nhẹ.

### 1.5. Mã và tên hàng hoá

- MCH5 là mã nhóm 10 số trên DSMART. MCH3 là 6 số đầu, ngành hàng là 4 số đầu của mã nhóm. Lấy theo mã nhóm chứ không theo 4 số đầu của mã hàng, vì có mã hàng khác ngành với 4 số đầu của nó.
- Tên và nhóm lấy theo danh mục hiện tại. Mã hàng đổi tên hay đổi nhóm giữa năm vẫn chỉ có 1 dòng, số cũ tính vào nhóm hiện tại. File mẫu tách 831 mã thành nhiều dòng nên % của các mã đó sai.
- Mã hàng mới tạo trong ngày có thể chưa có nhóm, khi đó hiện "(chưa có nhóm)" và tự đúng sau lượt đồng bộ danh mục kế tiếp (05:25 và 12:25).

### 1.6. Siêu thị nào được tính

- Không tính Kho. Tài khoản chỉ được cấp vài siêu thị thì chỉ thấy số của các siêu thị đó, kể cả ở sheet "Chuỗi".
- Siêu thị đổi mã kho: chỉ tính mã kho mới, ở cả 3 kỳ, giống báo cáo MTD theo kế hoạch.
- Mã kho có doanh thu mà chưa khai ở "Ánh xạ Điểm - STK_ID" thì không vào báo cáo và có câu nhắc trên web.

### 1.7. Câu nhắc trên web

| Câu nhắc | Ý nghĩa, cách xử lý |
|---|---|
| "doanh thu theo mã hàng lệch hơn 0,5% so với doanh thu của siêu thị" | Số theo mã hàng của kỳ đó thiếu ngày hoặc bị cộng trùng. Báo cáo tự so với nguồn "Doanh thu cuối ngày", không tính hôm nay. Báo IT |
| "chưa tách được bán lẻ, bán buôn" | Số cũ đồng bộ trước khi có 2 cột này. Các cột đó để trống thay vì hiện số sai |
| "mã hàng chưa có nhóm hàng" | Xem mục 1.5. Nếu là mọi mã hàng thì job danh mục chưa chạy |
| "không thuộc bán lẻ hay bán buôn (mã giao dịch 232)" | Xem mục 1.4 |

### 1.8. Số dòng

Web hiện 200 dòng đầu và dòng "Tổng cộng" của toàn bộ. File Excel đủ dòng, tối đa 1.000.000 dòng mỗi sheet vì giới hạn của Excel; quá thì tiêu đề ghi rõ. PDF tối đa 50.000 dòng cho cả file:
xuất PDF gộp nên chọn vài siêu thị, muốn đủ mọi siêu thị thì xuất Excel.

## 2. Nguồn dữ liệu

| Số liệu | Domain ở HCRC_DWH | Ghi chú |
|---|---|---|
| Doanh thu theo mã hàng | `doanhthu_sku_nganhhang` | Đã có, xem `bc-doanh-thu-sku-nganhhang.md` |
| B2B trong lẻ | `donhang_sku_caogiatri` | Đã có, xem `bc-doanhthu-mtd-ke-hoach.md` mục 2f |
| Nhóm hàng, MCH3, ngành hàng | `nhomhang_sku` | MỚI ở bản 16.3 |
| Đối chiếu đủ ngày | `doanhthu_chinhanh` | Chỉ đọc để so tổng |

VIEW mới: `dbo.vw_NhomHangTheoSKU`, máy chủ 172.16.70.20, CSDL DSMART16, file `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Nhóm hàng theo SKU (DSMART16).sql`.
VIEW đọc `SKU_DEF` (mã nhóm `GRP_ID`), `GOODSGRP` (tên Unicode `GRP_NAME_U`) và `DEPTLIST` (tên ngành).

Code: `rp-server/lib/doanhThuMtdSieuThiRunner.js`, SourceType `doanhThuMtdSieuThi`.

## 3. Các bước triển khai

1. Máy chủ 172.16.70.20, CSDL DSMART16: chạy file VIEW ở mục 2.
2. Máy chủ 172.16.70.33, CSDL HCRC_RP: chạy `rp-db/schema.sql` để thêm SourceType mới.
3. Up code, rồi `cd /opt/Hcrc-report/etl && node scripts/seedNhomHangSync.js`.
4. `cd /opt/Hcrc-report/rp-server && node scripts/seedDoanhThuMtdSieuThiReport.js`.
5. `cd /opt/Hcrc-report/rp-user && npm run build`.
6. Nginx: thêm `bc-doanhthu-mtd-sieu-thi` vào dòng `location ~ ^/api/reports/(...)/run$` như ở `deploy/nginx.conf`, rồi `sudo nginx -t && sudo systemctl reload nginx`.
7. `sudo -u hcrc -H pm2 restart hcrc-etl hcrc-rp-server`.
8. etl-admin, trang "Đồng bộ": bấm "Chạy thử" job "Nhóm hàng theo SKU - Live (DSMART16)".
9. rp-user, "Phân quyền": cấp quyền xem báo cáo.

Máy chủ dựng mới hoàn toàn thì trước đó phải có các job của `bc-doanh-thu-sku-nganhhang.md` (cả lịch sử) và `bc-doanhthu-mtd-ke-hoach.md`.

## 4. Cách kiểm tra

1. Chọn 1 siêu thị, 1 tháng đã xong. Dòng "Tổng cộng" cột "Tổng doanh số" phải bằng "Thực đạt — Tổng" của siêu thị đó ở "Theo dõi doanh thu MTD theo kế hoạch".
2. Đổi qua các sheet: "Tổng cộng" không đổi.
3. Cột "B2B trong lẻ" bằng cột "Doanh số B2B trong lẻ" ở báo cáo MTD theo kế hoạch.
4. Không có câu nhắc lệch 0,5%.
