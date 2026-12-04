# Báo cáo `bc-chan-dung-khach-hang` — "Báo cáo chân dung khách hàng"

## 1. Báo cáo này làm gì

Phân tích khách hàng CÓ THẺ THÀNH VIÊN (Mã thẻ/CARD_ID) mua hàng bán lẻ,
theo yêu cầu người dùng — gồm 2 sheet CỐ ĐỊNH + N sheet ĐỘNG theo "Hạng
khách hàng" (etl-admin tự định nghĩa, xem mục 2.3):

- **"Chi tiết"** — PHẲNG, 1 dòng/BILL trong khoảng ngày báo cáo: Mã khách
  hàng, Mã thẻ, Tên khách hàng, Số điện thoại, Siêu thị, Ngày giao dịch,
  Số chứng từ, Doanh số. Web giới hạn hiển thị ~200 dòng đầu (theo đúng
  quy tắc giới hạn hiển thị chung của hệ thống — xem
  `lib/reportCellFormat.js:applyDisplayCap`), "Xuất Excel" luôn đủ.
- **"Tổng hợp"** — 1 dòng/KHÁCH HÀNG (gộp TẤT CẢ thẻ của cùng 1 khách hàng
  — xem mục "Mã khách hàng vs Mã thẻ" bên dưới), các chỉ số kiểu RFM:
  - Siêu thị mua chính (doanh số cao nhất trong kỳ) + Số siêu thị đã mua.
  - Ngày giao dịch đầu tiên/gần nhất — **ALL-TIME**, KHÔNG giới hạn theo
    khoảng ngày báo cáo đang chọn (khác mọi số liệu khác trong sheet này).
  - Số bill/Doanh số **trong kỳ** đang chọn + Giá trị bill trung bình
    (= Doanh số ÷ Số bill).
  - Doanh số kỳ trước (= khoảng NGAY TRƯỚC, CÙNG số ngày, mirror
    `lib/pushSaleCore.js:computePeriods`) + %Tăng/giảm so kỳ trước.
  - Số lần dùng voucher trong kỳ (đọc domain `voucher_thu_hoi` đã có sẵn).
- **"Hạng - `<Tên hạng>`"** — ĐỘNG, 1 sheet/hạng ĐANG BẬT trong
  `dwh.CustomerTiers` (etl-admin → "Hạng khách hàng") — CÙNG cột/số liệu
  với "Tổng hợp", CHỈ lọc thêm theo ngưỡng Doanh số/Số bill của đúng hạng
  đó (Min/Max, để trống = không giới hạn phía đó). Thêm/sửa/xoá hạng ở
  etl-admin → sheet trong báo cáo này tự cập nhật theo, KHÔNG cần sửa
  code/chạy lại script seed.

**CHƯA LÀM (phạm vi ngoài bản 12.8)** — "Ngành hàng ưu tiên" (đề xuất
trong lúc phân tích ban đầu, người dùng tạm đồng ý nhưng chưa chốt thiết
kế chi tiết): cần 1 VIEW CHI TIẾT TỪNG DÒNG HÀNG (`STRANS` JOIN
`SKU_DEF`/`DEPTLIST`) để biết khách mua ngành hàng nào — khác hẳn VIEW
`vw_KhachHangGiaoDich` (đã GOM theo bill, mất thông tin từng dòng hàng).
KHÔNG có stub/code dở dang nào cho phần này — làm ở bản sau nếu người
dùng xác nhận cần.

## 2. Nguồn dữ liệu

### 2.1. Danh tính khách hàng — domain `the_khach_hang`

VIEW MỚI `dbo.vw_TheKhachHang` trên `DSMART16` — JOIN `dbo.PMCRDCODE`
(Mã thẻ -> Mã khách hàng) với `dbo.CUSTOMER` (Tên/SĐT) — xem:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng (DSMART16 trung tâm).sql`

**KHÔNG JOIN trực tiếp lúc chạy báo cáo** — `PMCRDCODE.CARD_ID` KHÔNG CÓ
INDEX trên DSMART16 (đã xác nhận qua `sys.indexes` thật, chỉ có khoá
chính CLUSTERED trên `PASSCODE`), nên JOIN lọc theo 1 CARD_ID cụ thể (vd
nối với giao dịch) quét toàn bộ ~1 triệu+ dòng, treo hàng phút (đã tái
hiện thật). VIEW này đồng bộ ĐỊNH KỲ (1 lần/tuần, snapshot — xem
`etl/scripts/seedTheKhachHangSync.js`) về `dwh.ReportFacts` CỦA HỆ THỐNG
MÌNH (tự đánh index được) — báo cáo tra cứu CardId -> CustId/Tên/SĐT qua
ĐÓ (xem `rp-server/lib/customerLookup.js`), không đụng PMCRDCODE/CUSTOMER
lúc chạy báo cáo.

**KHÔNG có VIEW "Lịch sử" (DSMART16_EOM) cho phần này** — PMCRDCODE/
CUSTOMER là bảng DANH MỤC/THAM CHIẾU, KHÔNG lưu trữ theo tháng như
STRANS — 1 nguồn Live là đủ.

### 2.2. Giao dịch — domain `khach_hang_giao_dich`

VIEW MỚI `dbo.vw_KhachHangGiaoDich` — GOM `dbo.STRANS` (bảng CHI TIẾT
từng dòng hàng, có cột `IDX`) về ĐÚNG 1 DÒNG/BILL (`GROUP BY TRANS_NUM`)
— xem:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng giao dịch (DSMART16 trung tâm).sql`

**Quy tắc lọc/công thức — MIRROR ĐÚNG domain `doanhthu_the_chinhanh`**
(đã xác nhận với đội MKT trước đó, xem
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu theo Thẻ chi nhánh (Script A+B, DSMART16 + DSMART16_EOM).sql`
— ĐỐI CHIẾU file đó nếu sửa công thức ở đây):
- `TRANS_CODE IN ('221','222')` — 221 bán lẻ, 222 trả hàng bán lẻ. LOẠI
  HẲN bán buôn (211/212/232) — báo cáo MKT, chỉ đo khách cá nhân.
- `STATUS <> 'D'` — loại giao dịch huỷ.
- `CARD_ID IS NOT NULL` — chỉ giao dịch gắn thẻ (không thẻ = không có
  danh tính để gắn "chân dung").
- "Doanh số" = `AMOUNT + SURPLUS + VAT_AMT` (GỒM VAT, quy ước MKT đã
  chốt ở `doanhthu_the_chinhanh` — KHÁC "Doanh thu" CHƯA gồm VAT của
  domain `doanhthu_chinhanh` KHÔNG LIÊN QUAN) — 222 trừ đi.

**Dữ liệu LỊCH SỬ** — `STRANS` (Live) chỉ giữ giao dịch gần đây, dữ liệu
cũ hơn nằm ở `DSMART16_EOM` (~93 bảng `STRANS_YYYYMM`/`STRANS_EOM`) —
VIEW thứ 2 CÙNG TÊN + job đồng bộ "Lịch sử" THỨ 2 (cùng domain
`khach_hang_giao_dich`) — xem:
`deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql`

### 2.3. "Hạng khách hàng" — `dwh.CustomerTiers`

Admin tự thêm/sửa/xoá qua etl-admin → "Hạng khách hàng" (bản 12.6, xem
VERSION.md mục đó) — Tên tuỳ ý + ngưỡng Doanh số/Số bill (Min/Max, để
trống = không giới hạn phía đó).

### 2.4. Mã khách hàng vs Mã thẻ

1 khách hàng (CUST_ID) có thể có NHIỀU thẻ (CARD_ID) — ĐÃ xác nhận thật
(5 CARD_ID liên tiếp cùng 1 CUST_ID trong dữ liệu mẫu). Sheet "Tổng hợp"/
"Hạng - X" gộp TẤT CẢ thẻ về đúng 1 dòng/khách hàng; cột "Mã thẻ" hiển thị
đúng 1 thẻ — chọn thẻ có GIAO DỊCH GẦN NHẤT trong kỳ (lựa chọn đơn giản
nhất khi 1 khách hàng dùng nhiều thẻ trong cùng kỳ, xem
`rp-server/lib/customerProfileCore.js:aggregateByCustomer`).

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng (DSMART16 trung tâm).sql` trên `DSMART16` | DBA |
| 2 | Chạy `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng giao dịch (DSMART16 trung tâm).sql` trên `DSMART16` | DBA |
| 3 | Chạy `dwh/schema.sql` trên `HCRC_DWH` — thêm cột+index `CardId` persisted-như-không-PERSISTED (cần cho tra "ngày giao dịch đầu/cuối" nhanh — xem mục "Tối ưu lọc theo Dimensions") | DBA |
| 4 | `node etl/scripts/seedTheKhachHangSync.js` (thư mục `etl/`) — tạo job đồng bộ `the_khach_hang`. Lượt đầu quét ~1 triệu+ dòng, có thể mất vài phút | Admin etl-admin / IT-Dev |
| 5 | `node etl/scripts/seedKhachHangGiaoDichSync.js` (thư mục `etl/`) — tạo job đồng bộ Live `khach_hang_giao_dich` | Admin etl-admin / IT-Dev |
| 6 | **(Tuỳ chọn, cho dữ liệu lịch sử)** Chạy `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql` trên `DSMART16_EOM` | DBA |
| 7 | **(Tuỳ chọn, tiếp bước 6)** `node etl/scripts/seedKhachHangGiaoDichHistorySync.js` — lượt đầu quét TOÀN BỘ ~93 bảng lưu trữ, có thể mất NHIỀU GIỜ, theo dõi ở etl-admin → Đồng bộ → "Lịch sử" | Admin etl-admin / IT-Dev |
| 8 | `pm2 restart hcrc-etl` (nạp route mới `/admin/customer-tiers` nếu CHƯA restart ở bản 12.6, + 3 job mới) | IT/Dev |
| 9 | Chạy `rp-db/schema.sql` trên `HCRC_RP` nếu dựng server MỚI/CSDL CHƯA có SourceType `khachHangChanDung` trong whitelist `CK_ReportCatalog_SourceType` — BẮT BUỘC trước bước 10 | DBA |
| 10 | `node rp-server/scripts/seedKhachHangChanDungReport.js [menuCode]` (thư mục `rp-server/`) — tạo báo cáo `bc-chan-dung-khach-hang`, mặc định menu `reports-adhoc` ("Báo cáo MKT") | Admin rp-user / IT-Dev |
| 11 | `pm2 restart hcrc-rp-server` (nạp `lib/customerProfileCore.js`/`lib/customerProfileRunner.js`/`lib/customerLookup.js` + thay đổi tổng quát hoá route `/:reportId/export-sheets`) | IT/Dev |
| 12 | Vào etl-admin → "Hạng khách hàng", tạo thử ít nhất 1 hạng (nếu CHƯA tạo ở bản 12.6) | Admin etl-admin |
| 13 | Vào Hệ thống → Phân quyền (rp-user), gán quyền xem `bc-chan-dung-khach-hang` — mặc định KHÔNG ai xem được | Admin rp-user |

## 4. Cách kiểm tra sau khi triển khai xong

Mở "Báo cáo chân dung khách hàng" (menu "Báo cáo MKT") — sheet "Chi tiết"
phải ra đúng số dòng/khách hàng/doanh số khớp đối chiếu thử với
`SELECT COUNT(*), SUM(DoanhSo) FROM dbo.vw_KhachHangGiaoDich WHERE TranDate BETWEEN ... AND ...`
chạy trực tiếp trên DSMART16 cho cùng khoảng ngày.

Sheet "Tổng hợp" — chọn 1 khách hàng bất kỳ, đối chiếu "Ngày giao dịch
đầu tiên" với lần mua ĐẦU TIÊN thật của khách đó (không phụ thuộc khoảng
ngày đang lọc).

Tạo 1 "Hạng khách hàng" thử với ngưỡng RÕ RÀNG (vd "Doanh số > 10 triệu")
— mở sheet "Hạng - X" tương ứng, xác nhận MỌI dòng đều có Doanh số > 10
triệu, KHÔNG khách hàng nào ngoài ngưỡng lọt vào.

**Phân quyền theo siêu thị** — đăng nhập bằng tài khoản đã giới hạn
"Phạm vi dữ liệu" (`app.UserStoreAccess`) — mở báo cáo này (cả 3 loại
sheet) CHỈ thấy đúng khách hàng có giao dịch ở các siêu thị được phép,
giống hệt cơ chế đã áp dụng cho báo cáo Voucher thu hồi.
