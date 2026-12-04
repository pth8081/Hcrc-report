# Báo cáo `bc-push-sale` — "Báo cáo Push Sale"

## 1. Báo cáo này làm gì

Theo dõi hiệu quả 1 chiến dịch Push Sale (đẩy bán theo mã hàng) — admin
khai danh sách mã hàng tham gia kèm chỉ tiêu CẢ CHUỖI (SL/Doanh số/Lợi
nhuận dự kiến, Tổng đầu tư, Đầu tư NCC), báo cáo tự đối chiếu với số liệu
BÁN LẺ thực tế đã đồng bộ, so sánh 3 kỳ:
- **M** — kỳ đang xem (= đúng "Khoảng ngày áp dụng" chọn ở bộ lọc — chọn cả
  1 tháng hay 1 khoảng ngày bất kỳ đều dùng CHUNG 1 bộ lọc này).
- **M-1** — kỳ liền TRƯỚC M, CÙNG số ngày (vd M = 26-30/11 (5 ngày) thì
  M-1 = 21-25/11).
- **Y-1** — ĐÚNG khoảng ngày này của NĂM TRƯỚC (vd M = 26-30/11/2026 thì
  Y-1 = 26-30/11/2025).

Xem được 2 sheet (chọn qua bộ lọc "Chọn sheet"), và xuất gộp CẢ 2 sheet vào
1 file Excel (nút "Xuất Excel (tất cả sheet)", giống "BRG Weekly Post"):

- **"Recap (theo Ngành hàng)"** — 1 dòng/Ngành hàng, CỘNG DỒN mọi mã hàng
  tham gia thuộc ngành hàng đó + 1 dòng "Tổng" cuối cùng. **"Ngành hàng"
  KHÔNG nhập tay** — hệ thống tự xác định từ chính dữ liệu bán hàng của
  mã hàng đó (dimension `TenNganhHang` của domain `doanhthu_sku_nganhhang`)
  rồi tự cộng dồn lên — admin chỉ khai theo TỪNG MÃ HÀNG.
- **"Theo mã hàng"** — 1 dòng/mã hàng, đầy đủ chỉ tiêu + thực tế 3 kỳ +
  chênh lệch.

Công thức tỷ lệ (mọi cột `%`) dùng quy ước chia an toàn — mẫu số = 0/rỗng
thì để TRỐNG (không chia cho 0, không hiện `0%` gây hiểu nhầm):
- `% Lợi nhuận KH` (sheet "Recap", tên cột `phanTramLoiNhuanDuKien`) =
  Lợi nhuận kế hoạch ÷ Doanh số kế hoạch.
- `Tỷ lệ đầu tư NCC` = Đầu tư NCC ÷ Tổng đầu tư.
- `% Doanh số M so Kế hoạch`/`% Lợi nhuận M so Kế hoạch` (sheet "Recap",
  bản 12.17, theo yêu cầu người dùng — đối chiếu đúng file mẫu thật) =
  Doanh số M ÷ Doanh số kế hoạch (tương tự Lợi nhuận M ÷ Lợi nhuận kế
  hoạch) — **TỶ LỆ HOÀN THÀNH TRỰC TIẾP**, giống hệt công thức
  `%SL Thực hiện/KH` bên dưới, KHÁC HẲN 2 cột `%so M-1`/`so Y-1` ngay sau
  đây (so sánh CHÊNH LỆCH kỳ, không phải % hoàn thành kế hoạch).
- `%Doanh số so M-1`/`so Y-1` = (Doanh số M − Doanh số kỳ so sánh) ÷ Doanh
  số kỳ so sánh (tương tự cho `%Lợi nhuận so M-1`/`so Y-1`).
- `%SL Thực hiện/KH` (sheet "Theo mã hàng") = Số lượng M ÷ SL dự kiến bán.
- 4 cột "Chênh lệch ..." (sheet "Theo mã hàng") là **hiệu số thường** (M
  trừ kỳ so sánh), KHÔNG phải tỷ lệ.

**Thứ tự + tên cột sheet "Recap" (bản 12.17)** — đối chiếu ĐÚNG file mẫu
thật đơn vị gửi ("Push-Sale-chiến dịch...xlsx"): khối "Doanh số" gồm ĐỦ
3 cột Doanh số M/M-1/Y-1 RỒI MỚI tới 3 cột `%` (so Kế hoạch/so M-1/so
Y-1) ngay sau — KHÔNG tách 3 cột `%Doanh số` ra cuối bảng như bản 12.4
ban đầu; khối "Lợi nhuận" theo ĐÚNG cấu trúc tương tự. Nhãn cột cũng đổi
theo file mẫu: "Doanh số dự kiến"/"Lợi nhuận dự kiến"/"% Lợi nhuận dự
kiến" (bản 12.4) → "Doanh số kế hoạch"/"Lợi nhuận kế hoạch"/"% Lợi nhuận
KH" (bản 12.17) — CHỈ đổi NHÃN hiển thị, tên field nội bộ
(`doanhSoDuKien`/`loiNhuanDuKien`/`phanTramLoiNhuanDuKien`) giữ nguyên.

## 2. Nguồn dữ liệu

**Chỉ tiêu** (admin tự khai) — `dwh.PushSaleCampaigns` (1 dòng/chiến dịch)
+ `dwh.PushSaleCampaignSkus` (1 dòng/mã hàng/chiến dịch) — xem CREATE TABLE
trong `dwh/schema.sql` để biết đầy đủ ý nghĩa từng cột, và
`etl/lib/pushSaleImport.js` (đọc file Excel) +
`etl/routes/admin/pushSaleCampaigns.js` (API quản trị, etl-admin → "Chiến
dịch Push Sale").

**Số liệu BÁN LẺ thực tế** — DÙNG CHUNG NGUYÊN domain `doanhthu_sku_nganhhang`
đã có sẵn (VIEW/ETL/job đồng bộ KHÔNG có gì mới) — xem
`bc-doanh-thu-sku-nganhhang.md` để biết đầy đủ VIEW nguồn/cách đồng bộ domain
này. Báo cáo CHỈ đọc, khớp mã hàng qua CẢ 2 cột `MaHang`/`MaHangHienThi` của
domain đó (mã hàng admin nhập thường là SKU_CODE, không phải SKU_ID đầy đủ —
cùng lớp vấn đề đã gặp ở "BRG Weekly Post", xem `lib/pushSaleCore.js`).

**KHÔNG có VIEW/ETL job mới nào cho báo cáo này** — nếu domain
`doanhthu_sku_nganhhang` chưa đồng bộ xong (job lỗi/chưa chạy), báo cáo này
cũng sẽ thiếu số liệu thực tế M/M-1/Y-1 (chỉ tiêu admin nhập vẫn hiện bình
thường, cột thực tế về 0).

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` (tạo `dwh.PushSaleCampaigns`/`PushSaleCampaignSkus`, an toàn chạy lại) + `dwh/grants.sql` (cấp quyền cho login `dwh_promo_importer` — tái dùng, không tạo login mới) | DBA |
| 2 | Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` (cập nhật whitelist `CK_ReportCatalog_SourceType` thêm `pushSale` — xem bản 12.4, chạy thiếu bước này sẽ lỗi "CHECK constraint" ở bước 5) | DBA |
| 3 | `pm2 restart hcrc-etl` (nạp route mới `etl/routes/admin/pushSaleCampaigns.js`) | IT/Dev |
| 4 | Vào etl-admin → "Chiến dịch Push Sale" — tạo 1 chiến dịch + "Tải file mẫu", điền mã hàng/chỉ tiêu rồi "Nhập file mã hàng" | Admin etl-admin |
| 5 | Chạy `node rp-server/scripts/seedPushSaleReport.js [menuCode]` (thư mục `rp-server/`) — tạo báo cáo `bc-push-sale`; mặc định đặt ở menu `reports-mua-hang` ("Báo cáo Mua hàng") | Admin rp-user / IT-Dev |
| 6 | `pm2 restart hcrc-rp-server` (nạp code runner mới — `lib/pushSaleCore.js`/`lib/pushSaleRunner.js`) | IT/Dev |
| 7 | Vào Hệ thống → Phân quyền, gán quyền xem `bc-push-sale` cho đúng vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin | Admin rp-user |

**Lưu ý quyền etl-admin** — trang "Chiến dịch Push Sale" dùng `MenuCode`
MỚI `push-sale-campaigns` (admin.RoleMenuAccess) — tài khoản vai trò hệ
thống (IsSystemRole) tự động qua được, tài khoản vai trò THƯỜNG cần được
gán thêm quyền này ở Vai trò (etl-admin → "Vai trò") nếu cần nhập liệu.

## 4. Cách kiểm tra sau khi triển khai xong

Mở "Báo cáo Push Sale" (menu "Báo cáo Mua hàng") — chọn đúng chiến dịch
vừa tạo + 1 khoảng ngày đã có dữ liệu bán hàng thật trong
`doanhthu_sku_nganhhang` cho (các) mã hàng đã khai.

Sheet "Theo mã hàng" — đối chiếu cột "Số lượng M"/"Doanh số M"/"Lợi nhuận
M" với truy vấn trực tiếp domain đó cho đúng mã hàng + khoảng ngày:
```sql
SELECT SUM(JSON_VALUE(Measures,'$.SoLuongBanLe')), SUM(JSON_VALUE(Measures,'$.DoanhThuBanLe')), SUM(JSON_VALUE(Measures,'$.LaiGopBanLe'))
FROM dwh.ReportFacts
WHERE Domain = 'doanhthu_sku_nganhhang' AND EventDate BETWEEN '<from>' AND '<to>'
  AND (MaHang = '<mã hàng>' OR MaHangHienThi = '<mã hàng>');
```

Sheet "Recap (theo Ngành hàng)" — tổng từng ngành hàng phải khớp tổng cộng
dồn các mã hàng thuộc đúng ngành hàng đó ở sheet "Theo mã hàng"; dòng
"Tổng" cuối bảng phải khớp tổng tất cả ngành hàng.

Đổi "Khoảng ngày áp dụng (M)" sang 1 khoảng khác — cột M-1/Y-1 phải tự đổi
theo đúng công thức ở mục 1 (M-1 = liền trước cùng số ngày, Y-1 = đúng
ngày này năm trước), KHÔNG đổi theo M.

Nút "Xuất Excel (tất cả sheet)" phải ra 1 file `.xlsx` có ĐỦ 2 sheet
"Recap (theo Ngành hàng)"/"Theo mã hàng".
