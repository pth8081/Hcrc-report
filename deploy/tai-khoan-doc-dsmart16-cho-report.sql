-- Bản 17.1. Máy chủ 172.16.70.20, CSDL DSMART16. Chạy bằng tài khoản DBA. Chạy lại nhiều lần không sao.
-- Tạo tài khoản rp_voucher_reader cho trang "Phát voucher" của hệ thống báo cáo, CHỈ ĐỌC 4 bảng. Không sửa dữ liệu.
-- TRƯỚC KHI CHẠY: thay chữ DOI-MAT-KHAU ở dưới bằng mật khẩu bạn tự đặt. Mật khẩu này chỉ khai trong rp-server/.env, không gửi qua chat.
-- Không dùng dấu nháy đơn trong mật khẩu.
USE DSMART16;
SET NOCOUNT ON;
DECLARE @matKhau NVARCHAR(100) = N'DOI-MAT-KHAU';
DECLARE @report SYSNAME = N'rp_voucher_reader';
DECLARE @etl SYSNAME = N'etl_reader'; -- tài khoản của nguồn "DSMART16 - Live" ở etl-admin, "Nguồn dữ liệu". Đang dùng tên khác thì sửa ở đây

DECLARE @kq TABLE (Id INT IDENTITY(1,1), TaiKhoan NVARCHAR(128), Bang NVARCHAR(60), KetQua NVARCHAR(400));
DECLARE @s NVARCHAR(MAX), @tk SYSNAME, @bang SYSNAME, @co INT;

IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = @report)
BEGIN
  IF @matKhau = N'DOI-MAT-KHAU' OR LEN(@matKhau) < 10
  BEGIN
    SELECT N'CHƯA CHẠY: thay DOI-MAT-KHAU ở đầu file bằng mật khẩu bạn tự đặt, ít nhất 10 ký tự, rồi chạy lại' AS KetQua;
    RETURN;
  END
  SET @s = N'CREATE LOGIN ' + QUOTENAME(@report) + N' WITH PASSWORD = ' + QUOTENAME(@matKhau, '''') + N', CHECK_POLICY = ON, CHECK_EXPIRATION = OFF';
  EXEC (@s);
END
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = @report)
BEGIN
  SET @s = N'CREATE USER ' + QUOTENAME(@report) + N' FOR LOGIN ' + QUOTENAME(@report) + N' WITH DEFAULT_SCHEMA = dbo';
  EXEC (@s);
END

DECLARE c CURSOR LOCAL STATIC FOR
  SELECT @report, 'PMCRDINF' UNION ALL SELECT @report, 'TRANSHDR' UNION ALL SELECT @report, 'STRANS' UNION ALL SELECT @report, 'CRDTRANS'
  UNION ALL SELECT @etl, 'STRANS' UNION ALL SELECT @etl, 'TRANSHDR' UNION ALL SELECT @etl, 'CRDTRANS';
OPEN c; FETCH NEXT FROM c INTO @tk, @bang;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = @tk)
    INSERT @kq VALUES (@tk, @bang, N'KHÔNG THẤY tài khoản này trong DSMART16. Sửa tên ở đầu file rồi chạy lại');
  ELSE
  BEGIN TRY
    IF @tk <> N'dbo'
    BEGIN
      SET @s = N'GRANT SELECT ON dbo.' + QUOTENAME(@bang) + N' TO ' + QUOTENAME(@tk);
      EXEC (@s);
    END
    SET @s = N'EXECUTE AS USER = ' + QUOTENAME(@tk, '''') + N'; SET @co = HAS_PERMS_BY_NAME(''dbo.' + @bang + N''', ''OBJECT'', ''SELECT''); REVERT;';
    SET @co = 0;
    EXEC sp_executesql @s, N'@co INT OUTPUT', @co OUTPUT;
    INSERT @kq VALUES (@tk, @bang, CASE WHEN @co = 1 THEN N'OK, đọc được' ELSE N'CHƯA ĐỌC ĐƯỢC, chụp gửi lại' END);
  END TRY
  BEGIN CATCH
    INSERT @kq VALUES (@tk, @bang, N'LỖI: ' + ERROR_MESSAGE());
  END CATCH
  FETCH NEXT FROM c INTO @tk, @bang;
END
CLOSE c; DEALLOCATE c;
SELECT TaiKhoan, Bang, KetQua FROM @kq ORDER BY Id; -- 7 dòng đều phải là "OK, đọc được"
