/* deploy/VIEW BRSERV-DBTG (Loyalty_SYNC)/Tạo tài khoản chỉ đọc cho etl (Loyalty_SYNC).sql
   ============================================================================
   BẢN 12.34 — Tạo tài khoản SQL Server CHỈ ĐỌC để dùng cho "Nguồn dữ liệu"
   mới trên etl-admin (tên gợi ý `BRSERV-DBTG - Loyalty_SYNC`, xem
   bc-chan-dung-khach-hang.md mục 3.3 bước 29).

   CHỈ cấp quyền SELECT trên ĐÚNG VIEW `dbo.vw_HCRC_TheSuDungApp` (đã tạo ở
   "Thiết lập VIEW Thẻ sử dụng App (Loyalty_SYNC).sql") — KHÔNG cấp quyền
   trực tiếp trên bảng gốc `dbo.CRM_CSCARD`. VIEW và bảng gốc CÙNG schema
   `dbo`, SQL Server áp dụng "ownership chaining" — user chỉ cần quyền trên
   VIEW là đọc được dữ liệu qua đó, KHÔNG cần thêm quyền trên CRM_CSCARD
   (ít quyền hơn = an toàn hơn, user này không đọc được GÌ KHÁC ngoài đúng
   cột CardId/DaSuDungApp của VIEW).

   PHẢI tạo VIEW TRƯỚC (chạy file kia trước) — script này GRANT trên 1 VIEW
   CHƯA TỒN TẠI sẽ báo lỗi.

   TÊN LOGIN `etl_reader` — ĐÚNG quy ước username đã dùng cho các Nguồn dữ
   liệu DSMART16 khác (xem etl-admin → "Nguồn dữ liệu", vd "DSMART16 - BRG
   Mart L4 Sài Đồng") — `BRSERV-DBTG` là MÁY CHỦ KHÁC (IP khác), login
   level server nên login "etl_reader" ở ĐÓ hoàn toàn độc lập, KHÔNG liên
   quan/KHÔNG trùng với login "etl_reader" trên máy chủ DSMART16.

   ĐỔI mật khẩu ở dòng `CREATE LOGIN` trước khi chạy thật — KHÔNG dùng
   nguyên mật khẩu mẫu trong file này.

   AN TOÀN CHẠY LẠI NHIỀU LẦN (kiểm tra tồn tại trước khi tạo).
   ============================================================================ */

USE Loyalty_SYNC;
GO

-- 1. Tạo login mức SERVER (chỉ tạo nếu chưa có) — ĐỔI MẬT KHẨU dòng dưới.
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = 'etl_reader')
BEGIN
    CREATE LOGIN etl_reader WITH PASSWORD = N'Doi-Mat-Khau-Nay-Truoc-Khi-Chay!2026', CHECK_POLICY = ON;
END
GO

-- 2. Tạo user trong CSDL Loyalty_SYNC, gắn với login trên (chỉ tạo nếu chưa có).
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = 'etl_reader')
BEGIN
    CREATE USER etl_reader FOR LOGIN etl_reader;
END
GO

-- 3. CHỈ cấp SELECT trên đúng VIEW cần đọc (không cấp gì thêm, không cấp
--    quyền trên CRM_CSCARD hay bất kỳ bảng nào khác trong Loyalty_SYNC).
GRANT SELECT ON dbo.vw_HCRC_TheSuDungApp TO etl_reader;
GO

-- Kiểm tra nhanh sau khi chạy — PHẢI thấy đúng 1 dòng, đúng VIEW, quyền SELECT:
SELECT
    dp.name AS TenUser,
    o.name AS DoiTuong,
    p.permission_name AS Quyen
FROM sys.database_permissions p
JOIN sys.database_principals dp ON dp.principal_id = p.grantee_principal_id
JOIN sys.objects o ON o.object_id = p.major_id
WHERE dp.name = 'etl_reader';

-- Kiểm tra login/user ĐỌC ĐƯỢC VIEW nhưng KHÔNG đọc được bảng gốc (chạy
-- thử bằng chính login etl_reader, vd EXECUTE AS hoặc kết nối riêng):
--   SELECT * FROM dbo.vw_HCRC_TheSuDungApp;  -- phải chạy được
--   SELECT * FROM dbo.CRM_CSCARD;            -- phải báo lỗi "The SELECT permission was denied..."
