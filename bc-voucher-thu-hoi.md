# Báo cáo `bc-voucher-thu-hoi` — "Báo cáo thu hồi Voucher"

## 1. Báo cáo này làm gì

Liệt kê TỪNG lần 1 voucher (thẻ) được THU HỒI (đã dùng) trên thực tế —
theo yêu cầu người dùng, dựa trên file Excel mẫu "Báo cáo thu hồi
Voucher.xlsx" (5811 dòng mẫu, tháng 11/2026). Mỗi dòng = 1 voucher được
thu hồi trong 1 giao dịch (1 giao dịch có thể thu hồi NHIỀU voucher cùng
lúc — khi đó mỗi voucher là 1 dòng riêng, cùng "Số giao dịch").

Cột hiển thị: Số giao dịch, Mã giao dịch (luôn `221`), Ngày giao dịch,
Trạng thái (giá trị thô `N`/`1` — XÁC NHẬN với người dùng: CẢ HAI giá trị
đều có nghĩa "đã thu hồi", không dịch/lọc gì thêm), BU_ID, STK_ID, Siêu
thị (suy ra từ STK_ID), Mã khách hàng (thường trống), Mã thẻ (mã
voucher), Giá trị (số tiền voucher).

**KHÔNG liên quan tới báo cáo voucher đã có** (mục 13 `hướng_dẫn_báo_cáo.md`
— API check/redeem cho app ngoài, đọc `PMCRDINF.STATUS` + `api.VoucherRedemptions`
— đó là kênh redeem CỦA APP, báo cáo NÀY đọc nhật ký redeem GỐC của
DSMART16, bao gồm CẢ các kênh redeem khác (vd qua POS) không đi qua app
đó).

## 2. Nguồn dữ liệu

Domain `voucher_thu_hoi`, VIEW MỚI `dbo.vw_VoucherThuHoi` trên CSDL
`DSMART16` — đọc THẲNG từ `dbo.PMCRDRCV` (giao dịch nhận/đổi voucher gốc
DSMART16), **KHÔNG cần join `STRANS`** (đã điều tra thật qua
`INFORMATION_SCHEMA.COLUMNS` + dữ liệu thật 03/12/2026 — xem chú thích
đầy đủ trong file VIEW, giải thích lý do không cần STRANS) — xem:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Voucher thu hồi (DSMART16 trung tâm).sql`

**Siêu thị** — suy ra từ `StkId` qua bảng `etl.DiemStkMapping` ("Ánh xạ
Điểm - STK_ID", theo yêu cầu người dùng xác nhận — KHÁC báo cáo "Trạng
thái mã hàng theo kho" dùng tên kho vật lý gốc) — xem
`rp-server/lib/voucherThuHoiRunner.js`.

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy file `.sql` ở mục 2 trên CSDL `DSMART16` — kiểm tra ngay bằng 3 câu `SELECT` cuối file (dữ liệu mẫu + CardId không trùng + đủ giá trị Status) | DBA |
| 2 | Chạy `node etl/scripts/seedVoucherThuHoiSync.js` (thư mục `etl/`) — tạo job đồng bộ domain `voucher_thu_hoi`, tái dùng Nguồn dữ liệu "DSMART16 - Live" đã có | Admin etl-admin / IT-Dev |
| 3 | Chờ job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ → xem "Lần chạy gần nhất") | IT/Dev |
| 4 | Chạy `node rp-server/scripts/seedVoucherThuHoiReport.js [menuCode]` (thư mục `rp-server/`) — tạo báo cáo `bc-voucher-thu-hoi`; mặc định đặt ở menu `reports-adhoc` ("Báo cáo MKT") | Admin rp-user / IT-Dev |
| 5 | `pm2 restart hcrc-rp-server` (nạp code runner mới — `lib/voucherThuHoiRunner.js`) | IT/Dev |
| 6 | Vào Hệ thống → Phân quyền, gán quyền xem `bc-voucher-thu-hoi` cho đúng vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin | Admin rp-user |

**Bảo trì — nếu admin cập nhật "Tên siêu thị" ở "Ánh xạ Điểm - STK_ID"
sau này**: tên hiển thị trên báo cáo này đổi NGAY lượt chạy báo cáo kế
tiếp (resolve tại thời điểm xem báo cáo, KHÔNG lưu cứng tên vào VIEW/ETL)
— không cần resync gì.

## 4. Cách kiểm tra sau khi triển khai xong

Mở "Báo cáo thu hồi Voucher" (menu "Báo cáo MKT") — số dòng, cột "Số
giao dịch"/"Mã thẻ"/"Giá trị" phải khớp đối chiếu với file Excel mẫu
người dùng đã gửi cho cùng khoảng ngày (vd tháng 11/2026).

Cột "Siêu thị" phải hiện tên (hoặc `"<mã> (chưa khai tên)"` nếu admin
chưa khai tên cho mã Điểm tương ứng trong "Ánh xạ Điểm - STK_ID") —
KHÔNG được hiện trống/mã trần không rõ nghĩa.

Lọc "Khoảng ngày báo cáo" 1 ngày cụ thể — đối chiếu số dòng với
`SELECT COUNT(*) FROM dbo.vw_VoucherThuHoi WHERE TranDate = '<ngày đó>'`
chạy trực tiếp trên DSMART16.

**Giới hạn đã biết**: bộ lọc "Kho" (dropdown) hiện mã `STK_ID` thô (chưa
dịch tên) — do cơ chế liệt kê lựa chọn lọc (`optionsSource`) đọc trực
tiếp giá trị đã lưu trong `dwh.ReportFacts`, không qua "Ánh xạ Điểm -
STK_ID" như cột hiển thị trong bảng kết quả. Không ảnh hưởng tới ĐÚNG số
liệu, chỉ là tên hiện trong Ô LỌC chưa thân thiện bằng cột kết quả.
