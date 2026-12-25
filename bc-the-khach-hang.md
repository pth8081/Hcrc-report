# Báo cáo `bc-the-khach-hang` — "Báo cáo thẻ khách hàng"

## 1. Báo cáo này làm gì

Tài khoản chỉ được cấp vài siêu thị thì chỉ thấy thẻ đã từng mua hàng ở các siêu thị đó (bản 14.97, `hướng_dẫn_báo_cáo.md` mục 16.5).

Danh sách phẳng, **1 dòng/1 THẺ** (`CardId`) — khác "Chân dung khách hàng"
(1 dòng/giao dịch hoặc 1 dòng/khách hàng) — phục vụ tra cứu/lọc nhanh
theo nhiều điều kiện cùng lúc:

- Ngày đăng ký thẻ (khoảng ngày)
- Ngày tích điểm gần nhất (= ngày mua/phát sinh điểm gần nhất, khoảng ngày)
- Số dư điểm (lớn hơn/nhỏ hơn 1 mốc, hoặc cả 2 để ra "trong khoảng")
- Mã thẻ, Mã khách hàng (tìm ĐÚNG, không phải tìm gần đúng)
- Kênh — "Dùng App" hay "Dùng Thẻ" (dựa theo lịch sử xác nhận tài khoản
  qua app, xem mục 2)

Cột hiển thị: Mã thẻ, Mã khách hàng, Tên khách hàng, Số điện thoại, Kênh,
Ngày đăng ký thẻ, Ngày hết hạn, Ngày tích điểm gần nhất, Số dư điểm —
kèm dòng "Tổng cộng" (tổng số dư điểm toàn bộ thẻ khớp bộ lọc).

**Đây là danh sách SNAPSHOT** (trạng thái thẻ tại thời điểm đồng bộ gần
nhất, đồng bộ hàng tuần) — KHÔNG phải báo cáo theo khoảng thời gian giao
dịch như đa số báo cáo khác trong hệ thống; "Ngày đăng ký"/"Ngày tích
điểm gần nhất" là THUỘC TÍNH của thẻ, không phải bộ lọc "xem số liệu
trong khoảng ngày X-Y" như các báo cáo doanh thu.

## 2. Nguồn dữ liệu

Domain MỚI `the_khach_hang_so_du_diem`, VIEW MỚI `dbo.vw_TheKhachHangSoDuDiem`
trên CSDL `DSMART16` — xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập
VIEW Thẻ khách hàng - Số dư điểm (DSMART16 trung tâm).sql".

**KHÁC domain `the_khach_hang` đã có** (dùng cho "Chân dung khách hàng",
xem `bc-chan-dung-khach-hang.md`) — domain đó CHỈ tra Tên/SĐT (không đổi
theo thời gian), còn domain NÀY thêm các trường THAY ĐỔI THEO TỪNG DÒNG/
KỲ tích điểm của `dbo.CRD_INFO`. 2 domain TÁCH BIỆT HOÀN TOÀN (không gộp
chung) vì cách gộp dữ liệu khác nhau — xem chú thích đầy đủ trong file
VIEW.

**Điều tra thật đã xác nhận (13-14/12/2026)**:
- **Ngày đăng ký thẻ** = `dbo.CSCARD.ISS_DATE` (bảng GỐC thẻ, 1 dòng/thẻ)
  — **KHÔNG PHẢI** `CRD_INFO.OPEN_DATE` như nghĩ ban đầu (cột đó đổi gần
  như MỖI DÒNG/KỲ tích điểm của `CRD_INFO`, không phải ngày mở thẻ 1 lần
  — kiểm tra thật: 1 thẻ 87 dòng có tới 80 giá trị `OPEN_DATE` khác
  nhau, trải từ 2018 đến 2025).
- **Ngày hết hạn** = `dbo.CSCARD.DUE_DATE`.
- **Số dư điểm** = `SUM(RFN_AMT)` theo `CARD_ID`, **Ngày tích điểm gần
  nhất** = `MAX(LAST_DATE)` theo `CARD_ID` — trên TOÀN BỘ các dòng/kỳ
  của `dbo.CRD_INFO` (1 thẻ có NHIỀU dòng, mỗi dòng 1 kỳ tích điểm) —
  ĐÚNG công thức đã chốt ở "Đồng bộ Điểm khách hàng - Push (Loyalty_SYNC)"
  (xem "deploy/VIEW BRSERV-DBTG (Loyalty_SYNC)/Thiết lập đồng bộ Điểm
  khách hàng - Push (Loyalty_SYNC).md").

**Tên khách hàng/Số điện thoại/Kênh — KHÔNG lấy lại từ đầu** (tránh 2
nguồn sự thật lệch nhau), báo cáo tự JOIN ở tầng ứng dụng với 2 domain
ĐÃ CÓ sẵn:
- `the_khach_hang` (Tên/SĐT) — qua `rp-server/lib/customerLookup.js`.
- `the_su_dung_app` (Kênh App/Thẻ, CSDL `Loyalty_SYNC` — máy chủ KHÁC
  DSMART16) — qua `rp-server/lib/customerProfileCore.js:loadAppUsageFlagByCardIds()`.

**Vì sao PHẢI tạo domain/VIEW MỚI thay vì thêm cột vào `vw_TheKhachHang`
có sẵn**: cột "Số dư điểm"/"Ngày tích điểm gần nhất" cần `GROUP BY`
TOÀN BỘ lịch sử `CRD_INFO` của mỗi thẻ (có thể tới 80+ dòng/thẻ) — nếu
thêm vào domain `the_khach_hang` hiện có, MỌI lần "Chân dung khách hàng"
tra Tên/SĐT (đang RẤT NHANH, chỉ `ROW_NUMBER()` lấy 1 dòng) sẽ CHẬM HẲN
đi không cần thiết, ảnh hưởng 1 báo cáo đang chạy tốt.

## 3. Các bước triển khai (ĐÚNG THỨ TỰ)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy VIEW "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng - Số dư điểm (DSMART16 trung tâm).sql" trên `DSMART16` | DBA |
| 2 | `git pull origin main` | IT/Dev |
| 3 | `cd etl && node scripts/seedTheKhachHangSoDuDiemSync.js` — tạo job đồng bộ (quét ~500 nghìn+ thẻ, lần đầu có thể mất vài phút) | IT/Dev |
| 4 | `pm2 restart hcrc-rp-server` | IT/Dev |
| 5 | `cd rp-server && node scripts/seedTheKhachHangReport.js` — đăng ký báo cáo vào menu "Báo cáo MKT" | IT/Dev |
| 6 | Vào rp-user → Hệ thống → Phân quyền, gán quyền xem báo cáo `bc-the-khach-hang` cho nhóm cần dùng (mặc định KHÔNG ai xem được) | Admin rp-user |
| 7 | Đợi job đồng bộ chạy xong lượt đầu (etl-admin → "Đồng bộ", xem tiến độ) | IT/Dev |

**Lưu ý quyền dữ liệu cá nhân**: domain `the_khach_hang_so_du_diem` đã
được thêm vào `PII_EXCLUDED_DOMAINS` (`rp-server/lib/aiReportKnowledge.js`)
— "Hỏi đáp AI" KHÔNG BAO GIỜ truy vấn được domain này, dù admin lỡ cấp
quyền "Báo cáo tự do" cho mục đích khác (theo đúng quy định CLAUDE.md về
dữ liệu khách hàng cá nhân).

## 4. Cách kiểm tra sau khi triển khai

1. Vào báo cáo "Báo cáo thẻ khách hàng" (menu "Báo cáo MKT") — không lọc
   gì, phải ra danh sách thẻ (có thể đạt trần an toàn 200.000 dòng nếu
   không lọc, báo cảnh báo rõ ràng — thu hẹp bộ lọc để xem đủ).
2. Lọc "Mã thẻ" = `X10000004704` (thẻ đã kiểm tra thật lúc điều tra) —
   phải ra ĐÚNG 1 dòng, "Ngày đăng ký thẻ" = `2016-11-13`.
3. Đối chiếu trực tiếp trên DSMART16:
   ```sql
   SELECT * FROM dbo.vw_TheKhachHangSoDuDiem WHERE CardId = 'X10000004704';
   ```
   So khớp đúng `NgayDangKy`/`SoDuDiem`/`NgayTichDiemGanNhat` với dòng
   trên báo cáo.
4. Thử lọc "Số dư điểm — lớn hơn" = 1000000, xác nhận mọi dòng ra đều có
   Số dư điểm > 1.000.000.
5. Thử lọc "Kênh" = "Dùng App" — đối chiếu vài thẻ với báo cáo "Chân dung
   khách hàng" (sheet "So sánh Thẻ/App/Vãng lai") cùng kỳ, phải khớp
   kênh.
