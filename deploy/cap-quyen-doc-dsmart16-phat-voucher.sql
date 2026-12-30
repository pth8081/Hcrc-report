-- Bản 17.0. Máy chủ 172.16.70.20, CSDL DSMART16. Chạy bằng tài khoản DBA. Chạy lại nhiều lần không sao.
-- Chỉ cấp quyền ĐỌC (SELECT) thêm vài bảng cho 2 tài khoản đang có. Không tạo tài khoản, không đổi mật khẩu, không sửa dữ liệu.
USE DSMART16;
SET NOCOUNT ON;
-- Sửa 2 tên này nếu máy chủ đang dùng tên khác:
--   @voucher: api-admin, "Nguồn dữ liệu", ô tài khoản của nguồn đang chọn ở "Cấu hình Voucher", dòng default.
--   @etl:     etl-admin, "Nguồn dữ liệu", ô tài khoản của nguồn "DSMART16 - Live".
DECLARE @voucher SYSNAME = N'hcrc_voucher_svc', @etl SYSNAME = N'etl_reader';

DECLARE @kq TABLE (Id INT IDENTITY(1,1), TaiKhoan NVARCHAR(128), Bang NVARCHAR(60), KetQua NVARCHAR(400));
DECLARE @tk SYSNAME, @bang SYSNAME, @s NVARCHAR(MAX), @co INT;
DECLARE c CURSOR LOCAL STATIC FOR
  SELECT @voucher, 'PMCRDINF' UNION ALL SELECT @voucher, 'TRANSHDR' UNION ALL SELECT @voucher, 'STRANS' UNION ALL SELECT @voucher, 'CRDTRANS'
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
