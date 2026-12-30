/* api-db/grants-dsmart16-voucher.sql — MẪU quyền hạn chế tối thiểu (least
   privilege) cho tài khoản SQL Server kết nối tới DSMART16 (Live) dùng
   riêng cho API check/redeem voucher (api-server/lib/voucherRedeemService.js
   — xem deploy/api/api-voucher-check-redeem.md).

   KHÁC api-db/schema.sql/grants.sql: file NÀY chạy trên CSDL DSMART16
   (hệ POS, KHÔNG do repo này quản lý schema), KHÔNG PHẢI trên HCRC_API —
   DBA phía DSMART16 xem lại, ĐỔI MẬT KHẨU theo đúng chính sách công ty
   (mẫu dưới đây CHỈ LÀ VÍ DỤ, không dùng nguyên văn cho môi trường thật),
   rồi chạy tay trên CSDL DSMART16. An toàn chạy lại nhiều lần.

   1 tài khoản DUY NHẤT: hcrc_voucher_svc — SELECT + UPDATE trên
   dbo.PMCRDINF, và từ bản 17.0 thêm quyền CHỈ ĐỌC trên TRANSHDR, STRANS,
   CRDTRANS cho trang "Phát voucher" (không GRANT theo SCHEMA::dbo — tài
   khoản này KHÔNG được đọc/ghi bảng nào khác trong DSMART16). KHÔNG cấp INSERT/DELETE (voucherRedeemService.js
   chỉ cần UPDATE STATUS, không bao giờ thêm/xoá dòng PMCRDINF).

   Điền đúng tài khoản này vào api-server/.env (VOUCHER_DSMART16_USER/
   VOUCHER_DSMART16_PASSWORD) rồi chạy `npm run seed:voucher-datasource`
   (xem deploy/api/api-voucher-check-redeem.md Bước 4). NẾU cần đổi tên bảng schema
   thật (vd không phải "dbo" — DBA xác nhận), sửa lại GRANT bên dưới cho
   đúng, KHÔNG cần sửa gì ở code (bảng/schema chỉ ảnh hưởng câu GRANT ở
   đây, code voucherRedeemService.js dùng nguyên `PMCRDINF` không schema,
   SQL Server tự phân giải theo default schema của login — an toàn nhất
   là gán default schema = dbo cho login này, đã làm ở dưới). */

USE DSMART16;
GO

IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = 'hcrc_voucher_svc')
BEGIN
    CREATE LOGIN hcrc_voucher_svc WITH PASSWORD = 'DOI-MAT-KHAU-NAY-THANH-GIA-TRI-NGAU-NHIEN-THAT', CHECK_POLICY = ON;
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = 'hcrc_voucher_svc')
BEGIN
    CREATE USER hcrc_voucher_svc FOR LOGIN hcrc_voucher_svc WITH DEFAULT_SCHEMA = dbo;
END
GO
-- CỐ Ý GRANT theo TỪNG BẢNG, KHÔNG theo SCHEMA::dbo.
GRANT SELECT, UPDATE ON dbo.PMCRDINF TO hcrc_voucher_svc;
GO
-- Bản 17.0, trang "Phát voucher" ở quầy: tìm bill bán lẻ và bill trả hàng. CHỈ ĐỌC 3 bảng này. Tài khoản đã có sẵn thì chạy
-- deploy/cap-quyen-doc-dsmart16-phat-voucher.sql.
GRANT SELECT ON dbo.TRANSHDR TO hcrc_voucher_svc;
GRANT SELECT ON dbo.STRANS TO hcrc_voucher_svc;
GRANT SELECT ON dbo.CRDTRANS TO hcrc_voucher_svc;
GO
