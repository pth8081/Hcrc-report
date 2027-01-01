/* rp-db/schema.sql — Cấu trúc bảng CSDL ứng dụng HCRC_RP (người dùng, phân
   quyền, danh mục báo cáo, log, danh mục dùng chung, cấu hình email).
   TÁCH RIÊNG khỏi Data Warehouse (dwh/schema.sql) — đây là cấu hình vận hành
   ứng dụng, không phải dữ liệu nghiệp vụ để báo cáo. Giả định CSDL HCRC_RP đã
   được tạo sẵn — script này chỉ tạo schema "app" + bảng bên trong, KHÔNG tạo
   CSDL mới. An toàn chạy lại nhiều lần. */

IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = 'app')
BEGIN
    EXEC('CREATE SCHEMA app');
END
GO

IF OBJECT_ID('app.Users', 'U') IS NULL
BEGIN
    CREATE TABLE app.Users (
        Id           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Username     NVARCHAR(50)  NOT NULL,
        PasswordHash NVARCHAR(200) NOT NULL,
        FullName     NVARCHAR(200) NOT NULL,
        Email        NVARCHAR(200) NULL,
        IsActive     BIT           NOT NULL DEFAULT 1,
        CreatedAt    DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        LastLoginAt  DATETIME2(3)  NULL,
        CONSTRAINT UX_Users_Username UNIQUE (Username)
    );
END
GO

-- Xác thực hai yếu tố (2FA/TOTP) — BẮT BUỘC cho user có vai trò IsSystemRole=1
-- ("Admin", xem lib/permissions.js) — xem lib/twoFactor.js + routes/twoFactor.js.
-- TwoFactorSecretEncrypted mã hoá bằng RP_ENCRYPTION_KEY (lib/crypto.js) —
-- KHÔNG lưu plaintext. TwoFactorEnabled=0 sau khi tạo tài khoản/bị admin
-- khác "Đặt lại 2FA" -> lần đăng nhập kế tiếp bị chặn ở màn đăng ký 2FA
-- trước khi vào được gì khác.
IF COL_LENGTH('app.Users', 'TwoFactorSecretEncrypted') IS NULL
BEGIN
    ALTER TABLE app.Users ADD
        TwoFactorSecretEncrypted NVARCHAR(500) NULL,
        TwoFactorEnabled         BIT           NOT NULL DEFAULT 0,
        TwoFactorEnrolledAt      DATETIME2(3)  NULL;
END
GO

-- Xác thực ngoài qua "HCRC Workspace" (app.HcrcWorkspaceSettings bên dưới) —
-- AuthSource='local' (mặc định, hành vi cũ) dùng PasswordHash ở đây;
-- 'hcrcWorkspace' KHÔNG có PasswordHash (NULL), lib/auth.js gọi
-- lib/hcrcWorkspaceClient.js xác thực mật khẩu mỗi lần đăng nhập thay vì so
-- hash local. Vai trò Admin (IsSystemRole=1) LUÔN bị ép AuthSource='local' ở
-- routes/users.js — không phụ thuộc uptime hệ thống ngoài để vào được admin.
-- Department/Position/Phone/LastSyncedAt phục vụ "Đồng bộ tài khoản" (POST
-- /api/system/users/sync) — khớp trực tiếp theo Username (API thật GET
-- /api/external/users chỉ có username, không có mã nhân viên riêng nào
-- khác dùng làm khoá đồng bộ ổn định hơn).
IF COL_LENGTH('app.Users', 'AuthSource') IS NULL
BEGIN
    ALTER TABLE app.Users ADD
        AuthSource   VARCHAR(20)   NOT NULL DEFAULT 'local'
            CONSTRAINT CK_Users_AuthSource CHECK (AuthSource IN ('local', 'hcrcWorkspace')),
        Department   NVARCHAR(200) NULL,
        Position     NVARCHAR(200) NULL,
        LastSyncedAt DATETIME2(3)  NULL;
END
GO

-- Bản trước (chưa từng triển khai thật) từng thêm ExternalId làm khoá đồng
-- bộ riêng, giả định HCRC Workspace có mã nhân viên ổn định — tài liệu API
-- thật của họ (GET /api/external/users) không có field này, chỉ có
-- username -> bỏ cột, đồng bộ khớp thẳng theo Username (xem routes/users.js).
IF COL_LENGTH('app.Users', 'ExternalId') IS NOT NULL
BEGIN
    ALTER TABLE app.Users DROP COLUMN ExternalId;
END
GO

IF COL_LENGTH('app.Users', 'Phone') IS NULL
BEGIN
    ALTER TABLE app.Users ADD Phone NVARCHAR(50) NULL;
END
GO

-- "Nơi làm việc" ("Văn phòng"/"Siêu Thị") — field "position" thật của HCRC
-- Workspace (KHÁC cột Position ở trên, vốn lưu "jobTitle"/chức danh — 2 khái
-- niệm khác nhau bên vendor, xem lib/hcrcWorkspaceClient.js). Email KHÔNG
-- còn được "Đồng bộ tài khoản" ghi vào nữa (API HCRC Workspace không cung
-- cấp field này) — cột Email vẫn giữ, chỉ còn sửa được bằng tay.
IF COL_LENGTH('app.Users', 'WorkLocation') IS NULL
BEGIN
    ALTER TABLE app.Users ADD WorkLocation NVARCHAR(50) NULL;
END
GO

-- PasswordHash trước đây NOT NULL (mọi account đều local) — account
-- AuthSource='hcrcWorkspace' không có mật khẩu local nào để lưu.
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('app.Users') AND name = 'PasswordHash' AND is_nullable = 0)
BEGIN
    ALTER TABLE app.Users ALTER COLUMN PasswordHash NVARCHAR(200) NULL;
END
GO

-- Mật khẩu DỰ PHÒNG cho account AuthSource='hcrcWorkspace' (bản 8.47, theo
-- yêu cầu người dùng) — KHÔNG đồng bộ mật khẩu từ HCRC Workspace (API không
-- cung cấp, và chủ động giữ mật khẩu thật ngoài tầm kiểm soát của hệ thống
-- nguồn là rủi ro không cần thiết). Thay vào đó: mỗi lần xác thực ONLINE
-- thành công, lib/auth.js tự băm (bcrypt) lại đúng mật khẩu vừa gõ đúng vào
-- CachedPasswordHash — CHỈ dùng tới khi HCRC Workspace báo lỗi dịch vụ
-- (mạng/timeout/5xx, KHÔNG phải sai mật khẩu — xem lib/hcrcWorkspaceClient.js
-- isServiceUnavailable) VÀ còn trong hạn FallbackMaxAgeDays kể từ
-- CachedPasswordHashAt (xem app.HcrcWorkspaceSettings bên dưới) — quá hạn
-- hoặc chưa từng có lần đăng nhập online nào thành công thì KHÔNG dùng được
-- dự phòng, vẫn báo lỗi dịch vụ như trước bản này. Giới hạn hạn dùng để
-- tránh 1 tài khoản đã nghỉ việc/đổi mật khẩu vẫn đăng nhập được vô thời
-- hạn chỉ vì HCRC Workspace đang sập (xem routes/users.js POST
-- /:id/clear-fallback-password — Admin xoá tay ngay khi cần, không đợi hết
-- hạn).
IF COL_LENGTH('app.Users', 'CachedPasswordHash') IS NULL
BEGIN
    ALTER TABLE app.Users ADD
        CachedPasswordHash   NVARCHAR(200) NULL,
        CachedPasswordHashAt DATETIME2(3)  NULL;
END
GO

-- Thu hồi phiên đăng nhập (JWT) — JWT tự chứa (self-contained), verify chữ
-- ký xong là qua, KHÔNG tự phát hiện được đổi mật khẩu/gỡ 2FA/đổi vai
-- trò/khoá tài khoản cho tới khi token tự hết hạn (TTL 2h, có thể "trượt"
-- dài hơn nếu còn hoạt động). requireAuth()
-- (lib/auth.js) so claim "iat" (issued-at, jsonwebtoken tự gắn) của token
-- với SessionsInvalidatedAt — token phát hành TRƯỚC lần thu hồi gần nhất bị
-- từ chối dù chữ ký còn đúng. Xem lib/sessionRevocation.js.
IF COL_LENGTH('app.Users', 'SessionsInvalidatedAt') IS NULL
BEGIN
    ALTER TABLE app.Users ADD SessionsInvalidatedAt DATETIME2(3) NULL;
END
GO

-- "Chỉ 1 phiên đăng nhập" (bản 10.6, theo yêu cầu người dùng) — mỗi lần
-- issueToken() phát hành phiên ĐẦY ĐỦ (đăng nhập thường/2FA/WebAuthn) đều
-- sinh 1 mã ngẫu nhiên MỚI (claim "sid" trong JWT) VÀ ghi đè CurrentSessionId
-- ở đây — requireAuth() so claim "sid" của token đang dùng với
-- CurrentSessionId hiện tại: KHÁC NHAU nghĩa là đã có lượt đăng nhập MỚI
-- HƠN ở nơi khác, coi như phiên này bị thu hồi (cùng cơ chế với
-- SessionsInvalidatedAt ở trên, xem lib/sessionRevocation.js) — "phiên
-- muộn hơn giữ lại, phiên cũ tự động bị vô hiệu", không cần hành động gì
-- thêm từ người dùng. NULL = chưa từng đăng nhập qua code có cờ này (tài
-- khoản cũ trước khi nâng cấp) — KHÔNG ép đăng xuất ngay, chỉ bắt đầu theo
-- dõi từ lượt đăng nhập tiếp theo.
IF COL_LENGTH('app.Users', 'CurrentSessionId') IS NULL
BEGIN
    ALTER TABLE app.Users ADD CurrentSessionId NVARCHAR(36) NULL;
END
GO

-- "Hỏi xác nhận trước khi ghi đè phiên" (bản 10.68, theo yêu cầu người
-- dùng — xem ảnh HCRC Workspace minh hoạ: "Tài khoản này có thể đang đăng
-- nhập ở nơi khác... Tiếp tục đăng nhập ở đây sẽ ĐĂNG XUẤT phiên đó ngay.
-- Bạn có muốn tiếp tục?") — ghi lại THỜI ĐIỂM issueToken() phát hành phiên
-- ĐẦY ĐỦ gần nhất (CÙNG lúc với CurrentSessionId ở trên, xem
-- lib/sessionRevocation.js:setCurrentSession()). Lượt đăng nhập MỚI kiểm
-- tra cột này TRƯỚC khi cấp phiên — còn TRONG vòng 8 giờ kể từ lần ghi
-- gần nhất thì DỪNG LẠI, hỏi xác nhận (KHÔNG cấp phiên/KHÔNG đăng xuất
-- phiên cũ ngay) thay vì ghi đè âm thầm như trước (bản 10.6). Đăng xuất
-- thường (nút "Đăng xuất") KHÔNG xoá cột này (JWT tự chứa, không thu hồi
-- được qua logout) — nên hộp thoại CÓ THỂ hiện ra dù phiên cũ đã đăng xuất
-- sạch, CHẤP NHẬN ĐƯỢC (đúng tinh thần "có thể" — không khẳng định chắc
-- chắn còn phiên khác, giống cách HCRC Workspace diễn đạt).
IF COL_LENGTH('app.Users', 'LastLoginAt') IS NULL
BEGIN
    ALTER TABLE app.Users ADD LastLoginAt DATETIME2(3) NULL;
END
GO

-- "Cho phép nhiều phiên cùng lúc" (bản 11.54, theo yêu cầu người dùng —
-- "phân quyền cho phép cấu hình account nào được sử dụng nhiều session
-- cùng một lúc... đăng nhập nhiều thiết bị một lúc") — NGOẠI LỆ theo TỪNG
-- TÀI KHOẢN khỏi 2 cơ chế "chỉ 1 phiên đăng nhập" ở trên
-- (CurrentSessionId/LastLoginAt, bản 10.6/10.68) — admin tick cho tài
-- khoản nào THẬT SỰ cần dùng nhiều thiết bị/trình duyệt cùng lúc (vd tài
-- khoản dùng chung nhiều người, hoặc 1 người dùng cả máy tính lẫn điện
-- thoại thường xuyên) — mặc định TẮT (0, giữ NGUYÊN hành vi "chỉ 1 phiên"
-- cho MỌI tài khoản như trước giờ). Khi BẬT:
--   - lib/sessionRevocation.js:isSessionRevoked() BỎ QUA so khớp
--     CurrentSessionId (nhiều "sid" cùng tồn tại hợp lệ song song) — VẪN
--     áp dụng SessionsInvalidatedAt bình thường (đổi mật khẩu/gỡ 2FA/đổi
--     vai trò/khoá tài khoản vẫn thu hồi NGAY TẤT CẢ phiên của tài khoản
--     đó, không có ngoại lệ).
--   - lib/sessionRevocation.js:wasRecentlyLoggedIn() LUÔN trả `false` —
--     KHÔNG còn hỏi xác nhận "có thể đang đăng nhập nơi khác" khi đăng
--     nhập thêm thiết bị (đúng ý nghĩa "cho phép", hỏi xác nhận mỗi lần sẽ
--     gây khó chịu cho đúng nhóm tài khoản NÀY).
IF COL_LENGTH('app.Users', 'AllowMultipleSessions') IS NULL
BEGIN
    ALTER TABLE app.Users ADD AllowMultipleSessions BIT NOT NULL DEFAULT 0;
END
GO

-- Cấu hình DUY NHẤT (Id=1) cho tích hợp "HCRC Workspace" — cùng khuôn
-- app.EmailSettings (1 dòng, mã hoá khoá bí mật bằng lib/crypto.js). BaseUrl +
-- 2 đường dẫn dưới đây họp thành 2 lời gọi ĐÚNG theo tài liệu API họ công bố
-- (xem lib/hcrcWorkspaceClient.js + hướng_dẫn_báo_cáo.md mục 7):
--   POST {BaseUrl}{VerifyPath}    { account, password } -> { success }
--     — Authorization: Bearer <khoá>. Sai tài khoản/mật khẩu vẫn 200 OK kèm
--     success:false — xác thực đăng nhập cho account AuthSource=
--     'hcrcWorkspace', gọi MỖI LẦN đăng nhập.
--   GET  {BaseUrl}{DirectoryPath} -> [ { username, name, dept, jobTitle,
--     phone, email, active } ] — "Đồng bộ tài khoản" (nút bấm tay ở trang
--     Người dùng, không tự chạy theo giờ).
-- Header Authorization: Bearer <giải mã ApiKeyEncrypted>. IsEnabled=0 (mặc
-- định) -> chặn đăng nhập/đồng bộ ngay ở lib/hcrcWorkspaceClient.js, tránh
-- gọi ra ngoài khi chưa cấu hình xong baseUrl/khoá thật.
IF OBJECT_ID('app.HcrcWorkspaceSettings', 'U') IS NULL
BEGIN
    CREATE TABLE app.HcrcWorkspaceSettings (
        Id              INT           NOT NULL PRIMARY KEY CHECK (Id = 1),
        BaseUrl         NVARCHAR(300) NOT NULL,
        ApiKeyEncrypted NVARCHAR(500) NOT NULL,
        VerifyPath      NVARCHAR(200) NOT NULL DEFAULT '/api/external/verify-credentials',
        DirectoryPath   NVARCHAR(200) NOT NULL DEFAULT '/api/external/users',
        IsEnabled       BIT           NOT NULL DEFAULT 0,
        LastSyncAt      DATETIME2(3)  NULL,
        LastSyncStatus  VARCHAR(20)   NULL,
        LastSyncError   NVARCHAR(1000) NULL,
        UpdatedAt       DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- Số ngày tối đa mật khẩu dự phòng (app.Users.CachedPasswordHash, bản 8.47)
-- còn dùng được kể từ lần cache gần nhất — xem
-- lib/hcrcWorkspaceClient.js:getFallbackMaxAgeDays(). Mặc định 14 ngày,
-- Admin chỉnh được ở trang "Xác thực HCRC Workspace".
IF COL_LENGTH('app.HcrcWorkspaceSettings', 'FallbackMaxAgeDays') IS NULL
BEGIN
    ALTER TABLE app.HcrcWorkspaceSettings ADD FallbackMaxAgeDays INT NOT NULL DEFAULT 14;
END
GO

-- Mã khôi phục dùng 1 lần (10 mã/tài khoản, hash bcrypt, hiện nguyên văn cho
-- user đúng 1 lần lúc bật 2FA) — tự cứu được khi không có admin nào khác để
-- nhờ "Đặt lại 2FA" (xem routes/twoFactor.js).
IF OBJECT_ID('app.UserTwoFactorRecoveryCodes', 'U') IS NULL
BEGIN
    CREATE TABLE app.UserTwoFactorRecoveryCodes (
        Id         INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        UserId     INT          NOT NULL REFERENCES app.Users(Id) ON DELETE CASCADE,
        CodeHash   CHAR(60)     NOT NULL, -- bcrypt
        UsedAt     DATETIME2(3) NULL,
        CreatedAt  DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_UserTwoFactorRecoveryCodes_UserId ON app.UserTwoFactorRecoveryCodes (UserId);
END
GO

-- Thiết bị vân tay/Face ID đã đăng ký qua WebAuthn (bản 8.41, theo yêu cầu
-- người dùng) — dùng để ĐĂNG NHẬP NHANH thay mật khẩu (tài khoản thường)
-- HOẶC thay bước nhập mã 2FA (tài khoản IsSystemRole, xem routes/webauthn.js)
-- — KHÔNG thay thế mật khẩu/2FA hẳn, chỉ thêm đường tắt cho ĐÚNG thiết bị
-- đã đăng ký (WebAuthn gắn chặt 1 khoá riêng/1 thiết bị, không dùng lại
-- được ở máy khác). CredentialId là khoá công khai định danh thiết bị,
-- PublicKeyBase64/Counter dùng để XÁC THỰC chữ ký lúc đăng nhập (Counter
-- tăng dần mỗi lần dùng — phát hiện khoá bị nhân bản nếu counter không
-- tăng, xem verifyAuthenticationResponse() của @simplewebauthn/server).
IF OBJECT_ID('app.UserWebAuthnCredentials', 'U') IS NULL
BEGIN
    CREATE TABLE app.UserWebAuthnCredentials (
        Id               INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        UserId           INT           NOT NULL REFERENCES app.Users(Id) ON DELETE CASCADE,
        CredentialId     VARCHAR(400)  NOT NULL, -- base64url, do authenticator cấp
        PublicKeyBase64  NVARCHAR(800) NOT NULL,
        Counter          BIGINT        NOT NULL DEFAULT 0,
        DeviceLabel      NVARCHAR(200) NOT NULL, -- tên người dùng tự đặt lúc đăng ký (vd "iPhone của Đào Phan Anh")
        CreatedAt        DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        LastUsedAt       DATETIME2(3)  NULL
    );
    CREATE UNIQUE INDEX UX_UserWebAuthnCredentials_CredentialId ON app.UserWebAuthnCredentials (CredentialId);
    CREATE INDEX IX_UserWebAuthnCredentials_UserId ON app.UserWebAuthnCredentials (UserId);
END
GO

-- IsSystemRole = 1 -> vai trò Admin: bỏ qua mọi kiểm tra RoleMenuAccess/
-- RoleReportAccess, luôn đủ quyền (xem lib/permissions.js) — không xoá được.
IF OBJECT_ID('app.Roles', 'U') IS NULL
BEGIN
    CREATE TABLE app.Roles (
        Id           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Code         NVARCHAR(50)  NOT NULL,
        Name         NVARCHAR(200) NOT NULL,
        IsSystemRole BIT           NOT NULL DEFAULT 0,
        CONSTRAINT UX_Roles_Code UNIQUE (Code)
    );
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại, Code còn VARCHAR — bản 11.85,
-- LỖI THẬT phát hiện qua báo cáo người dùng, cùng lớp lỗi app.AuditLog.Module
-- bản 11.84 — "Mã" vai trò cho nhập tự do, có thể chứa chữ có dấu tiếng
-- Việt, VARCHAR cắt thành "?"). Code có CONSTRAINT UNIQUE (UX_Roles_Code)
-- — SQL Server KHÔNG cho ALTER COLUMN đổi kiểu nền khi cột đang tham gia
-- 1 UNIQUE constraint, phải DROP rồi ADD lại.
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('app.Roles') AND name = 'Code' AND TYPE_NAME(system_type_id) = 'varchar')
BEGIN
    ALTER TABLE app.Roles DROP CONSTRAINT UX_Roles_Code;
    ALTER TABLE app.Roles ALTER COLUMN Code NVARCHAR(50) NOT NULL;
    ALTER TABLE app.Roles ADD CONSTRAINT UX_Roles_Code UNIQUE (Code);
END
GO

IF OBJECT_ID('app.UserRoles', 'U') IS NULL
BEGIN
    CREATE TABLE app.UserRoles (
        UserId INT NOT NULL REFERENCES app.Users(Id) ON DELETE CASCADE,
        RoleId INT NOT NULL REFERENCES app.Roles(Id) ON DELETE CASCADE,
        CONSTRAINT PK_UserRoles PRIMARY KEY (UserId, RoleId)
    );
END
GO

-- Cây menu TĨNH, khớp đúng các route thật trong rp-user/ — seed một lần khi
-- cài đặt (xem cuối file), không có route CRUD cho bảng này: menu là code,
-- không phải dữ liệu người dùng tự tạo.
IF OBJECT_ID('app.MenuItems', 'U') IS NULL
BEGIN
    CREATE TABLE app.MenuItems (
        Id        INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Code      VARCHAR(50)   NOT NULL,
        ParentId  INT           NULL REFERENCES app.MenuItems(Id),
        Label     NVARCHAR(200) NOT NULL,
        Path      VARCHAR(200)  NOT NULL,
        SortOrder INT           NOT NULL DEFAULT 0,
        CONSTRAINT UX_MenuItems_Code UNIQUE (Code)
    );
END
GO

IF OBJECT_ID('app.RoleMenuAccess', 'U') IS NULL
BEGIN
    CREATE TABLE app.RoleMenuAccess (
        RoleId     INT NOT NULL REFERENCES app.Roles(Id) ON DELETE CASCADE,
        MenuItemId INT NOT NULL REFERENCES app.MenuItems(Id) ON DELETE CASCADE,
        CONSTRAINT PK_RoleMenuAccess PRIMARY KEY (RoleId, MenuItemId)
    );
END
GO

-- Nguồn dữ liệu bổ sung cho báo cáo — chỉ dùng khi MỘT báo cáo cụ thể cần đọc
-- từ máy chủ khác Data Warehouse mặc định (xem app.ReportCatalog.DataSourceId
-- và rp-server/lib/dataSourcePool.js). PasswordEncrypted mã hoá bằng
-- APP_ENCRYPTION_KEY trong .env (AES-256-GCM) — KHÔNG BAO GIỜ lưu chữ rõ.
IF OBJECT_ID('app.ReportDataSources', 'U') IS NULL
BEGIN
    CREATE TABLE app.ReportDataSources (
        Id                INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name              NVARCHAR(200) NOT NULL,
        Server            NVARCHAR(200) NOT NULL,
        Port              INT           NOT NULL DEFAULT 1433,
        DatabaseName      NVARCHAR(100) NOT NULL,
        Username          NVARCHAR(100) NOT NULL,
        PasswordEncrypted NVARCHAR(500) NOT NULL,
        Encrypt           BIT           NOT NULL DEFAULT 1,
        TrustServerCert   BIT           NOT NULL DEFAULT 0,
        CreatedAt         DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- Kết nối tới API Server — dùng khi một báo cáo lấy dữ liệu QUA API Server
-- thay vì đọc thẳng CSDL (xem app.ReportCatalog.SourceType bên dưới). Lý do
-- có bảng này riêng, không tái dùng app.ReportDataSources: đây là kết nối
-- HTTP + API key, khác hẳn kết nối SQL Server trực tiếp. ApiKeyEncrypted mã
-- hoá cùng cách (APP_ENCRYPTION_KEY, AES-256-GCM) — key gốc lấy từ trang "Đối
-- tác API" (api-admin/), cấp cho consumer tên "rp-server" với scope tương
-- ứng ('reports' và/hoặc 'realtime', xem api-server/lib/apiAuth.js).
IF OBJECT_ID('app.ApiConnections', 'U') IS NULL
BEGIN
    CREATE TABLE app.ApiConnections (
        Id              INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name            NVARCHAR(200) NOT NULL,
        BaseUrl         NVARCHAR(300) NOT NULL,
        ApiKeyEncrypted NVARCHAR(500) NOT NULL,
        CreatedAt       DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- Kết nối tới API do ĐỐI TÁC BÊN NGOÀI xây dựng — khác hẳn app.ApiConnections
-- (đó luôn là API Server CỦA CHÍNH MÌNH). Ở đây rp-server chủ động gọi RA một
-- hệ thống không do HCRC kiểm soát, nên: (1) không giả định API đó theo đúng
-- khuôn X-API-Key/HCRC — AuthType cho phép chọn cách xác thực khớp với API
-- đối tác; (2) không có health endpoint chắc chắn tồn tại để kiểm tra kết
-- nối đáng tin — xem lib/externalApiConnectionPool.js:testConnection().
--   'none'       — không xác thực (API công khai/đã whitelist theo IP).
--   'headerKey'  — 1 header tuỳ tên + giá trị (AuthKeyName/AuthValueEncrypted).
--                  Bao được cả kiểu Bearer token tĩnh: đặt AuthKeyName =
--                  'Authorization', AuthValueEncrypted = 'Bearer xxx'.
--   'queryParam' — 1 tham số query string tuỳ tên + giá trị, cùng 2 cột trên.
--   'basicAuth'  — AuthUsername + AuthPasswordEncrypted, tự dựng header
--                  "Authorization: Basic base64(user:pass)" lúc gọi.
--   'oauth2ClientCredentials' — TÁI DÙNG AuthKeyName/AuthValueEncrypted làm
--                  ClientId/ClientSecret (mã hoá) — thêm TokenUrl (endpoint
--                  đối tác cấp) để rp-server tự đổi lấy access token ngắn
--                  hạn (POST grant_type=client_credentials), tự cache + làm
--                  mới khi hết hạn, xem lib/externalApiConnectionPool.js.
--   'hmacSignature' — TÁI DÙNG AuthKeyName/AuthValueEncrypted làm
--                  KeyId/Secret (mã hoá) — rp-server tự ký mỗi request bằng
--                  HMAC-SHA256, gửi kèm X-Key-Id/X-Timestamp/X-Signature —
--                  ĐÚNG quy ước api-server dùng cho chiều ngược lại (xem
--                  api-server/lib/hmacAuth.js) nên chỉ khớp đối tác nào cũng
--                  theo quy ước này; đối tác có quy ước ký khác (tên header/
--                  thứ tự chuỗi ký khác) CHƯA hỗ trợ, cần code riêng.
IF OBJECT_ID('app.ExternalApiConnections', 'U') IS NULL
BEGIN
    CREATE TABLE app.ExternalApiConnections (
        Id                     INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name                   NVARCHAR(200) NOT NULL,
        BaseUrl                NVARCHAR(300) NOT NULL,
        AuthType               VARCHAR(30)   NOT NULL DEFAULT 'none'
            CONSTRAINT CK_ExternalApiConnections_AuthType CHECK (AuthType IN ('none', 'headerKey', 'queryParam', 'basicAuth', 'oauth2ClientCredentials', 'hmacSignature')),
        AuthKeyName            NVARCHAR(200) NULL,  -- header/query param/ClientId/HMAC KeyId tuỳ AuthType
        AuthValueEncrypted     NVARCHAR(500) NULL,  -- giá trị/ClientSecret/HMAC secret tương ứng, mã hoá
        AuthUsername           NVARCHAR(200) NULL,  -- basicAuth
        AuthPasswordEncrypted  NVARCHAR(500) NULL,  -- basicAuth
        TokenUrl               NVARCHAR(300) NULL,  -- oauth2ClientCredentials — endpoint đối tác cấp token
        CreatedAt              DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại nhưng AuthType chỉ có 4 giá trị,
-- thiếu TokenUrl) — an toàn chạy lại nhiều lần.
IF COL_LENGTH('app.ExternalApiConnections', 'TokenUrl') IS NULL
BEGIN
    ALTER TABLE app.ExternalApiConnections ADD TokenUrl NVARCHAR(300) NULL;
END
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_ExternalApiConnections_AuthType')
BEGIN
    ALTER TABLE app.ExternalApiConnections DROP CONSTRAINT CK_ExternalApiConnections_AuthType;
END
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('app.ExternalApiConnections') AND name = 'AuthType' AND max_length < 30)
BEGIN
    ALTER TABLE app.ExternalApiConnections ALTER COLUMN AuthType VARCHAR(30) NOT NULL;
END
ALTER TABLE app.ExternalApiConnections ADD CONSTRAINT CK_ExternalApiConnections_AuthType
    CHECK (AuthType IN ('none', 'headerKey', 'queryParam', 'basicAuth', 'oauth2ClientCredentials', 'hmacSignature'));
GO

-- Định nghĩa báo cáo ("Biểu mẫu") — CHUYỂN từ dwh.ReportCatalog sang đây (xem
-- ghi chú cuối dwh/schema.sql). SourceType quyết định báo cáo lấy dữ liệu ở
-- đâu, 5 giá trị:
--   'directDb'    — đọc thẳng CSDL (mặc định, hành vi cũ): DataSourceId NULL
--                   = Data Warehouse mặc định (.env của rp-server), khác
--                   NULL = app.ReportDataSources. DefinitionJson.columns
--                   quyết định cột hiển thị.
--   'apiReport'   — gọi api-server GET /v1/reports/{ApiTarget}/run (báo cáo
--                   tổng hợp, không realtime — xem api.ReportCatalog bên
--                   HCRC_API). ApiConnectionId bắt buộc, ApiTarget = ReportId
--                   ĐÃ ĐĂNG KÝ bên api-server (2 danh mục độc lập, không tự
--                   động theo nhau — API Server tự quyết định báo cáo nào lộ
--                   ra ngoài). Cột hiển thị lấy từ response của api-server,
--                   không dùng DefinitionJson.columns.
--   'apiRealtime' — gọi api-server GET /v1/realtime/{ApiTarget}/list (danh
--                   sách realtime, vd tồn kho/điểm thẻ/voucher hiện tại —
--                   xem tài liệu kiến trúc). ApiTarget = tên endpoint
--                   ('inventory'|'loyalty'|'vouchers'). Cũng lấy cột từ
--                   response api-server.
--   'externalApi' — gọi THẲNG một API do đối tác bên ngoài xây dựng (KHÔNG
--                   qua api-server) — ExternalConnectionId bắt buộc (trỏ
--                   app.ExternalApiConnections). DefinitionJson thêm
--                   externalPath (đường dẫn URL, chèn được {field} từ bộ
--                   lọc), externalShape ('lookup' 1 bản ghi | 'list' nhiều
--                   dòng), externalListPath (JSON path tới mảng/object kết
--                   quả trong response, bỏ trống = lấy nguyên response).
--                   columns dùng đường dẫn JSON phẳng (vd "trangThai",
--                   "thongTin.capNhatLuc") hoặc cột công thức {key,label,formula}
--                   giống các SourceType khác — xem lib/externalReportClient.js.
--   'composite'   — ghép NHIỀU khối nguồn (blocks trong DefinitionJson)
--                   thành 1 dòng/thực thể theo entityCode, rồi mới chạy
--                   cột công thức trên dòng đã ghép — dùng khi 1 báo cáo
--                   cần trộn dữ liệu "hôm nay" (directDb hoặc apiRealtime)
--                   với "cùng kỳ năm trước" + "chỉ tiêu" (luôn directDb,
--                   đọc dwh.ReportFacts/dwh.SalesTargets). Xem
--                   lib/compositeReportRunner.js đầu file cho hình dạng
--                   DefinitionJson.blocks đầy đủ. KHÔNG dùng
--                   DefinitionJson.columns dạng field thô đơn giản như
--                   'directDb' — mọi cột nên là công thức tham chiếu
--                   "tenKhoi.field..." (dữ liệu đã lồng theo từng khối).
--   'topZeroStock' — bc riêng "Top bán chạy tồn kho = 0" (tự XẾP HẠNG top N
--                   mặt hàng bán chạy nhất mỗi chi nhánh theo Qty trong 1
--                   khoảng thời gian chọn được, rồi LỌC những mặt hàng đang
--                   tồn kho <= ngưỡng) — không phải SELECT phẳng như
--                   'directDb' nên có bộ máy riêng, xem
--                   lib/topSellingZeroStockRunner.js đầu file cho hình dạng
--                   DefinitionJson đầy đủ (salesDomain/stockDomain/topN/
--                   threshold).
--   'coreZeroStock' — bc "Core stock = 0" — KHÁC 'topZeroStock' ở bước CHỌN
--                   thực thể: không tự xếp hạng theo doanh số, mà dùng ĐÚNG
--                   danh sách mặt hàng "Core" cố định (etl.CoreItemList,
--                   theo LoaiĐiểm MART/MINIMART) do admin tự khai/upload —
--                   CÙNG công thức tồn=0 với 'topZeroStock'. Xem
--                   lib/coreZeroStockRunner.js đầu file cho hình dạng
--                   DefinitionJson đầy đủ (loaiDiem/stockDomain/salesDomain/
--                   chainDomain/threshold).
-- 'apiReport'/'apiRealtime'/'externalApi'/'composite'/'topZeroStock'/
-- 'coreZeroStock' đều KHÔNG cần DataSourceId ở CỘT NÀY — Report Server
-- không tự mở thêm kết nối DB riêng cho các loại này ('composite' có thể tự
-- khai dataSourceId RIÊNG cho từng khối trong DefinitionJson.blocks).
IF OBJECT_ID('app.ReportCatalog', 'U') IS NULL
BEGIN
    CREATE TABLE app.ReportCatalog (
        ReportId       VARCHAR(80)   NOT NULL PRIMARY KEY,
        Title          NVARCHAR(200) NOT NULL,
        Domain         VARCHAR(50)   NOT NULL,
        MenuItemId     INT           NOT NULL REFERENCES app.MenuItems(Id),
        DataSourceId   INT           NULL REFERENCES app.ReportDataSources(Id),
        SourceType     VARCHAR(20)   NOT NULL DEFAULT 'directDb'
            CONSTRAINT CK_ReportCatalog_SourceType CHECK (SourceType IN ('directDb', 'apiReport', 'apiRealtime', 'externalApi', 'composite', 'topZeroStock', 'coreZeroStock')),
        ApiConnectionId INT          NULL REFERENCES app.ApiConnections(Id),
        ApiTarget       NVARCHAR(200) NULL,
        ExternalConnectionId INT     NULL REFERENCES app.ExternalApiConnections(Id),
        DefinitionJson NVARCHAR(MAX) NOT NULL,
        IsActive       BIT           NOT NULL DEFAULT 1
    );
END
GO

-- Nâng cấp từ các bản trước (bảng đã tồn tại nhưng thiếu cột/giá trị mới) —
-- an toàn chạy lại nhiều lần.
IF COL_LENGTH('app.ReportCatalog', 'SourceType') IS NULL
BEGIN
    ALTER TABLE app.ReportCatalog ADD SourceType VARCHAR(20) NOT NULL
        CONSTRAINT DF_ReportCatalog_SourceType DEFAULT 'directDb'
        CONSTRAINT CK_ReportCatalog_SourceType CHECK (SourceType IN ('directDb', 'apiReport', 'apiRealtime', 'externalApi'));
END
IF COL_LENGTH('app.ReportCatalog', 'ApiConnectionId') IS NULL
BEGIN
    ALTER TABLE app.ReportCatalog ADD ApiConnectionId INT NULL REFERENCES app.ApiConnections(Id);
END
IF COL_LENGTH('app.ReportCatalog', 'ApiTarget') IS NULL
BEGIN
    ALTER TABLE app.ReportCatalog ADD ApiTarget NVARCHAR(200) NULL;
END
IF COL_LENGTH('app.ReportCatalog', 'ExternalConnectionId') IS NULL
BEGIN
    ALTER TABLE app.ReportCatalog ADD ExternalConnectionId INT NULL REFERENCES app.ExternalApiConnections(Id);
END
-- Bản cũ tạo CK_ReportCatalog_SourceType chưa đủ giá trị mới nhất — xoá và
-- tạo lại cho đủ, kể cả khi đã đủ (rẻ, an toàn). LỖI THẬT đã phát hiện khi
-- làm bản 8.75: 2 giá trị 'stockThreshold'/'stockAlert' (bản 8.68,
-- scripts/seedStockThresholdReport.js + seedStockAlertReport.js) CHƯA từng
-- được thêm vào đây — mọi lần chạy 2 script đó trên 1 CSDL ĐÃ áp constraint
-- này sẽ bị SQL Server từ chối với lỗi vi phạm CHECK constraint (không rõ
-- ràng, dễ nhầm là lỗi khác) — bổ sung đủ cả 2 cùng lúc với 'purchaseOrder'
-- (bản 8.75, scripts/seedPurchaseOrderReports.js) ở đây.
--
-- Bản 9.71 — CÙNG LỖI LẶP LẠI: 'nganhHangBrg' (bản 9.63/9.67,
-- scripts/seedNganhHangReports.js — 2 báo cáo "Doanh thu theo ngành
-- hàng"/"(LDTD)" định dạng mới 3 khối BRG/LFL/NSO) CŨNG CHƯA từng được
-- thêm vào đây — người dùng thật đã gặp lỗi "UPDATE statement conflicted
-- with the CHECK constraint" khi chạy seedNganhHangReports.js trên CSDL
-- ĐÃ áp constraint cũ (không có dòng nào trong schema.sql ĐỔI constraint
-- này lúc thêm SourceType mới — rút kinh nghiệm: mọi lần thêm SourceType
-- mới PHẢI đồng thời thêm vào constraint này, SOÁT LẠI toàn bộ danh sách
-- SourceType thật đang dùng (grep "sourceType:" ở rp-server/scripts/) chứ
-- không chỉ thêm đúng 1 giá trị mới thêm).
--
-- Bản 10.85 — LẠI LẶP LẠI LẦN THỨ 3 (lỗi thật người dùng gặp khi triển
-- khai bản 10.82 trên server thật): 'doanhThuTongHopHcrc' (bản 10.82,
-- scripts/seedDoanhThuTongHopHcrcReport.js — báo cáo "Báo cáo tổng hợp
-- doanh thu siêu thị hàng ngày") CŨNG CHƯA được thêm vào đây. Đã soát
-- lại TOÀN BỘ danh sách SourceType thật đang dùng (grep "sourceType ===" ở
-- rp-server/lib/reportRunner.js — nơi DUY NHẤT phân nhánh theo SourceType
-- — đáng tin hơn soát từng script seed riêng lẻ) để bổ sung đủ 1 lần.
--
-- Bản 11.24 — THÊM NHIỀU SourceType MỚI cùng lúc (3 báo cáo MKT "theo
-- tuần"/"BRG Weekly Post"): 'kinhDoanhTuan' (scripts/seedKinhDoanhTuanReport.js),
-- 'khachHangTuan' (scripts/seedKhachHangTuanReport.js), 'brgPostByItems'
-- (scripts/seedBrgPostByItemsReport.js), 'brgPostByStore'
-- (scripts/seedBrgPostByStoreReport.js) — RÚT KINH NGHIỆM đúng 3 lần lặp
-- lại trước, soát lại NGAY LÚC THÊM, không chờ gặp lỗi thật trên server.
-- 'brgWeeklyPost' (bản 11.26, theo yêu cầu người dùng — gộp 5 SourceType
-- 'brgPostByItems'/'brgPostByStore'/'brgPostRankings'/'brgPostRecap'/
-- 'brgPostDetail' thành 1 báo cáo DUY NHẤT, chọn "sheet" qua bộ lọc nội bộ
-- thay vì 5 báo cáo riêng trong menu) — GIỮ NGUYÊN 5 giá trị SourceType cũ
-- trong constraint này (không xoá) dù scripts/seedBrgWeeklyPostReport.js đã
-- xoá 5 dòng app.ReportCatalog dùng chúng — tránh rủi ro validate lại toàn
-- bảng khi ALTER CONSTRAINT nếu còn sót dữ liệu cũ ở môi trường nào đó.
--
-- Bản 11.32 — 'dioNganhHang' (báo cáo "DIO theo ngành hàng", báo cáo đầu
-- tiên trong 4 báo cáo "Báo cáo vận hành" mới — scripts/seedDioNganhHangReport.js)
-- — SOÁT NGAY LÚC THÊM theo đúng rút kinh nghiệm các bản trước.
--
-- Bản 11.33 — 'doanhThuMtdKeHoach' (báo cáo "Theo dõi doanh thu MTD theo
-- kế hoạch", báo cáo 2/4 — scripts/seedDoanhThuMtdKeHoachReports.js).
--
-- Bản 11.34 — 'phuHangCoreChiTiet'/'phuHangCoreRecap' (báo cáo "Phủ hàng
-- Core", báo cáo 4/4 — scripts/seedPhuHangCoreReports.js).
--
-- Bản 11.72 — 'doanhThuMtdNHang' (báo cáo "Doanh thu ngành hàng theo
-- MTD", scripts/seedDoanhThuNganhHangMtdKeHoachReport.js) — LẦN LẶP LẠI
-- THỨ 4 CỦA LỖI RIÊNG (khác 3 lần trước là THIẾU giá trị trong whitelist):
-- ban đầu đặt tên 'doanhThuNganhHangMtdKeHoach' (27 ký tự) — VỪA vượt độ
-- dài cột SourceType VARCHAR(20) ở trên VỪA không có trong whitelist này,
-- lỗi thật "String or binary data would be truncated" khi chạy script
-- trên production — đã đổi tên ngắn lại còn 16 ký tự + thêm vào đây.
-- Bản 11.96 — 'voucherThuHoi' (báo cáo "Báo cáo thu hồi Voucher",
-- scripts/seedVoucherThuHoiReport.js) — LẶP LẠI ĐÚNG lỗi đã rút kinh
-- nghiệm ở các bản trên (thêm SourceType mới nhưng QUÊN cập nhật
-- whitelist này) — LỖI THẬT đã xảy ra trên production: chạy
-- seedVoucherThuHoiReport.js báo "The INSERT statement conflicted with
-- the CHECK constraint 'CK_ReportCatalog_SourceType'". Soát lại NGAY
-- LÚC THÊM từ nay, không chờ gặp lỗi thật trên server (đã nhắc đi nhắc
-- lại nhiều lần ở các bản trên).
--
-- Bản 12.4 — 'pushSale' (báo cáo "Báo cáo Push Sale",
-- scripts/seedPushSaleReport.js) — SOÁT NGAY LÚC THÊM theo đúng rút kinh
-- nghiệm các bản trên, tránh lặp lại đúng lỗi CHECK constraint đã gặp thật
-- ở bản 11.96 ('voucherThuHoi').
--
-- Bản 12.8 — 'khachHangChanDung' (báo cáo "Báo cáo chân dung khách hàng",
-- scripts/seedKhachHangChanDungReport.js) — SOÁT NGAY LÚC THÊM theo đúng
-- rút kinh nghiệm các bản trên.
--
-- Bản 12.28 — 'kehoachNhapHang' (báo cáo "Báo cáo Kế hoạch nhập hàng",
-- scripts/seedKeHoachNhapHangReport.js) — SOÁT NGAY LÚC THÊM theo đúng
-- rút kinh nghiệm các bản trên (KHÔNG lặp lại lỗi CHECK constraint đã gặp
-- thật ở bản 11.96).
--
-- Bản 12.65 — 'forecastPost' (báo cáo "Báo cáo Forecast Post",
-- scripts/seedForecastPostReport.js) + bản 12.68 — 'theKhachHang' (báo
-- cáo "Báo cáo thẻ khách hàng", scripts/seedTheKhachHangReport.js) — LẶP
-- LẠI ĐÚNG lỗi đã rút kinh nghiệm nhiều lần ở trên (thêm SourceType mới
-- nhưng QUÊN cập nhật whitelist này) — LỖI THẬT đã xảy ra trên
-- production khi chạy seedForecastPostReport.js: "The INSERT statement
-- conflicted with the CHECK constraint 'CK_ReportCatalog_SourceType'".
-- SOÁT LẠI schema.sql này NGAY LÚC THÊM SourceType mới từ nay — đây đã
-- là lần lặp lại thứ 2 kể từ bản 11.96, dù đã ghi chú "soát ngay" ở MỌI
-- lần thêm từ đó tới giờ.
--
-- Bản 12.80 — 'top200Sale' (báo cáo "Báo cáo Top 200 sale",
-- scripts/seedTop200SaleReport.js) — LẶP LẠI ĐÚNG lỗi lần thứ 3: LỖI
-- THẬT đã xảy ra trên production khi chạy seedTop200SaleReport.js (người
-- dùng báo lại nguyên văn): "The INSERT statement conflicted with the
-- CHECK constraint 'CK_ReportCatalog_SourceType'". Người dùng đã chạy
-- schema.sql cũ (chưa có 'top200Sale') TRƯỚC KHI bản sửa này lên — PHẢI
-- chạy lại schema.sql NÀY (có 'top200Sale') rồi mới chạy lại đúng script
-- seed đó.
--
-- Bản mới (17/12/2026) — 'truyXuatHangHoa' (báo cáo "Báo cáo truy xuất
-- hàng hoá", scripts/seedTruyXuatHangHoaReport.js) — LẶP LẠI ĐÚNG lỗi đã
-- gặp 3 lần trước (xem block 'top200Sale' ở trên).
--
-- Bản 14.34 (18/12/2026) — 'asm' (báo cáo "Báo cáo ASM",
-- scripts/seedAsmReport.js) — LẶP LẠI ĐÚNG lỗi đã gặp 4 lần trước (xem
-- các block 'top200Sale'/'truyXuatHangHoa' ở trên) dù đã ghi "soát ngay
-- lúc thêm" ở MỌI lần trước.
--
-- SỬA LỖI THẬT (21/12/2026, lỗi thật xảy ra trên production khi chạy
-- schema.sql bản 14.43 — "Msg 547 ... The ALTER TABLE statement
-- conflicted with the CHECK constraint 'CK_ReportCatalog_SourceType'"):
-- TRƯỚC ĐÂY mỗi lần thêm SourceType mới (3 lần gần nhất: 'top200Sale',
-- 'truyXuatHangHoa', 'asm') đều viết 1 CẶP DROP+ADD RIÊNG, NỐI TIẾP NHAU,
-- mỗi ADD chỉ liệt kê danh sách CỘNG DỒN ĐẾN ĐÚNG lần đó (vd cặp
-- 'top200Sale' CHƯA có 'truyXuatHangHoa'/'asm' trong danh sách cho phép).
-- Trên 1 CSDL ĐÃ CÓ dữ liệu `app.ReportCatalog.SourceType` = 'asm'/
-- 'truyXuatHangHoa' (đã deploy qua các bản trước), CHẠY LẠI TOÀN BỘ
-- schema.sql NÀY TỪ ĐẦU (đúng cách vẫn làm cho MỌI lần deploy/dựng lại
-- server) sẽ: (1) DROP constraint ĐANG CÓ (danh sách ĐẦY ĐỦ nhất), (2)
-- NGAY LẬP TỨC thử ADD LẠI constraint với danh sách CŨ HƠN (thiếu
-- 'asm'/'truyXuatHangHoa') ở cặp 'top200Sale' — THẤT BẠI vì dữ liệu hiện
-- có đã vi phạm ngay constraint vừa thêm. Comment "AN TOÀN chạy lại
-- nhiều lần" ở các cặp DROP+ADD cũ KHÔNG ĐÚNG trong trường hợp này — chỉ
-- đúng khi chạy đúng 1 LẦN DUY NHẤT theo thứ tự thời gian thật (không
-- đúng tinh thần idempotent — phải AN TOÀN dù chạy lại bao nhiêu lần,
-- theo bất kỳ thứ tự nào). SỬA: XOÁ 2 cặp DROP+ADD cũ ('top200Sale',
-- 'truyXuatHangHoa') — danh sách của chúng đã là TẬP CON của danh sách
-- cuối cùng bên dưới ('asm') nên không mất thông tin gì — CHỈ GIỮ LẠI
-- ĐÚNG 1 cặp DROP+ADD DUY NHẤT (bên dưới) với danh sách ĐẦY ĐỦ NHẤT hiện
-- tại — thật sự idempotent: chạy bao nhiêu lần, ở bất kỳ CSDL nào (mới
-- hay đã có đủ dữ liệu từ các bản sau) đều không lỗi.
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_ReportCatalog_SourceType')
    ALTER TABLE app.ReportCatalog DROP CONSTRAINT CK_ReportCatalog_SourceType;
GO
ALTER TABLE app.ReportCatalog ADD CONSTRAINT CK_ReportCatalog_SourceType
    CHECK (SourceType IN ('directDb', 'apiReport', 'apiRealtime', 'externalApi', 'composite', 'topZeroStock', 'coreZeroStock', 'stockThreshold', 'stockAlert', 'purchaseOrder', 'nganhHangBrg', 'doanhThuTongHopHcrc', 'kinhDoanhTuan', 'khachHangTuan', 'brgPostByItems', 'brgPostByStore', 'brgPostRankings', 'brgPostRecap', 'brgPostDetail', 'brgWeeklyPost', 'dioNganhHang', 'doanhThuMtdKeHoach', 'phuHangCoreChiTiet', 'phuHangCoreRecap', 'doanhThuMtdNHang', 'voucherThuHoi', 'pushSale', 'khachHangChanDung', 'kehoachNhapHang', 'forecastPost', 'theKhachHang', 'top200Sale', 'truyXuatHangHoa', 'asm', 'tichDiem', 'doanhThuMtdSieuThi'));
GO

-- app.ReportCatalogSubGroups (bản 13.2, theo yêu cầu người dùng — trang
-- "Báo cáo" chuyển từ Tab + dropdown phẳng sang menu CÂY, 3 nhóm "Kinh
-- doanh"/"Vận hành"/"Mua hàng" đã có TỚI 23 báo cáo/nhóm, cần thêm 1 lớp
-- "nhóm con" để đỡ cuộn dài) — BẢNG RIÊNG, KHÔNG tái dùng
-- app.MenuItems.ParentId (bảng đó còn phục vụ điều hướng CHUNG của cả hệ
-- thống + app.RoleMenuAccess, trộn thêm 1 tầng "nhóm con báo cáo" vào đó
-- rủi ro ảnh hưởng ngoài ý muốn tới menu/phân quyền các trang KHÁC ngoài
-- báo cáo). 1 nhóm con LUÔN thuộc ĐÚNG 1 nhóm lớn (MenuItemId) — không di
-- chuyển báo cáo RA KHỎI nhóm lớn của chính nhóm con đó (muốn đổi nhóm
-- lớn thì đổi thẳng ReportCatalog.MenuItemId, xem cột SubGroupId dưới).
-- Nhóm nào ít báo cáo (vd "Báo cáo MKT") không cần nhóm con — báo cáo cứ
-- để SubGroupId = NULL, hiện thẳng dưới nhóm lớn như trước đây.
IF OBJECT_ID('app.ReportCatalogSubGroups', 'U') IS NULL
BEGIN
    CREATE TABLE app.ReportCatalogSubGroups (
        Id         INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        MenuItemId INT           NOT NULL REFERENCES app.MenuItems(Id),
        Label      NVARCHAR(150) NOT NULL,
        SortOrder  INT           NOT NULL DEFAULT 0,
        CONSTRAINT UX_ReportCatalogSubGroups_Menu_Label UNIQUE (MenuItemId, Label)
    );
END
GO

-- ON DELETE SET NULL (không phải CASCADE/chặn xoá) — xoá 1 nhóm con KHÔNG
-- xoá báo cáo bên trong, chỉ đưa báo cáo đó về lại trạng thái "lẻ" (hiện
-- thẳng dưới nhóm lớn, giống trước khi có nhóm con) — an toàn, không mất
-- dữ liệu báo cáo dù admin lỡ xoá nhầm nhóm con.
IF COL_LENGTH('app.ReportCatalog', 'SubGroupId') IS NULL
BEGIN
    ALTER TABLE app.ReportCatalog ADD SubGroupId INT NULL
        REFERENCES app.ReportCatalogSubGroups(Id) ON DELETE SET NULL;
END
GO

IF OBJECT_ID('app.RoleReportAccess', 'U') IS NULL
BEGIN
    CREATE TABLE app.RoleReportAccess (
        RoleId   INT         NOT NULL REFERENCES app.Roles(Id) ON DELETE CASCADE,
        ReportId VARCHAR(80) NOT NULL REFERENCES app.ReportCatalog(ReportId) ON DELETE CASCADE,
        CONSTRAINT PK_RoleReportAccess PRIMARY KEY (RoleId, ReportId)
    );
END
GO

-- "Báo cáo tự do" (self-service, hướng Power BI, xem hướng_dẫn_báo_cáo.md) —
-- KHÁC app.RoleReportAccess (đó là quyền xem 1 báo cáo ADMIN ĐÃ ĐỊNH NGHĨA
-- SẴN): bảng này quyết định vai trò nào được TỰ CHỌN Domain nào (dwh.ReportFacts.Domain)
-- để tự dựng báo cáo — không có dòng nào ở đây thì vai trò đó không thấy
-- Domain nào cả (trừ IsSystemRole=1, luôn thấy hết, xem lib/permissions.js).
-- Domain là VARCHAR tự do (không FK) vì Domain sống trong CSDL DWH riêng
-- (dwh.ReportFacts), không phải bảng trong chính CSDL RP này.
IF OBJECT_ID('app.RoleDomainAccess', 'U') IS NULL
BEGIN
    CREATE TABLE app.RoleDomainAccess (
        RoleId INT         NOT NULL REFERENCES app.Roles(Id) ON DELETE CASCADE,
        Domain VARCHAR(50) NOT NULL,
        CONSTRAINT PK_RoleDomainAccess PRIMARY KEY (RoleId, Domain)
    );
END
GO

-- Dashboard (hướng Power BI, Giai đoạn C) — 1 trang gộp NHIỀU báo cáo có sẵn
-- (app.ReportCatalog) thành các "ô" (tiles), xem DefinitionJson.tiles =
-- [{key, reportId, title?, group?, groupLabel?, groupIcon?}]. KHÔNG có
-- MenuItemId riêng — toàn bộ Dashboard chỉ nằm sau ĐÚNG 1 mục menu tĩnh
-- "dashboard" (xem seed app.MenuItems bên dưới, RoleMenuAccess đã đủ để
-- bật/tắt CẢ TRANG). QUYỀN XEM TỪNG Ô vẫn do CHÍNH app.RoleReportAccess của
-- report đó quyết định trước tiên (routes/dashboards.js lọc bớt tile nào
-- role không có quyền trước khi trả về, và mỗi tile khi CHẠY vẫn gọi qua
-- đúng route /api/reports/:id/run đã có sẵn requireReportAccess — không có
-- đường tắt nào bỏ qua kiểm tra đó chỉ vì đi qua dashboard). Tile có khai
-- "group" (bản 8.42) còn bị lọc THÊM theo app.RoleDashboardGroupAccess bên
-- dưới (bản 8.43) — 2 lớp CỘNG DỒN, không thay thế nhau (đủ RoleReportAccess
-- NHƯNG thiếu RoleDashboardGroupAccess.CanView vẫn KHÔNG thấy tile).
IF OBJECT_ID('app.Dashboards', 'U') IS NULL
BEGIN
    CREATE TABLE app.Dashboards (
        DashboardId    VARCHAR(80)   NOT NULL PRIMARY KEY,
        Title          NVARCHAR(200) NOT NULL,
        DefinitionJson NVARCHAR(MAX) NOT NULL,
        IsActive       BIT           NOT NULL DEFAULT 1,
        CreatedAt      DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- Phân quyền Dashboard THEO NHÓM (bản 8.43, theo yêu cầu người dùng: tách
-- riêng "Xem dashboard" và "Xem chi tiết/xuất file") — CHỈ áp dụng cho tile
-- có khai "group" (xem app.Dashboards ở trên); tile KHÔNG khai group không
-- bị lọc thêm ở đây (giữ nguyên hành vi trước bản 8.42, chỉ cần
-- RoleReportAccess). Không có dòng nào cho (RoleId, DashboardId, GroupKey)
-- = KHÔNG thấy nhóm đó (trừ IsSystemRole=1, luôn thấy hết, xem
-- lib/permissions.js) — ĐÚNG quy ước "mặc định từ chối" của RoleReportAccess/
-- RoleDomainAccess ở trên, không phải lỗi thiếu seed.
IF OBJECT_ID('app.RoleDashboardGroupAccess', 'U') IS NULL
BEGIN
    CREATE TABLE app.RoleDashboardGroupAccess (
        RoleId      INT          NOT NULL REFERENCES app.Roles(Id) ON DELETE CASCADE,
        DashboardId VARCHAR(80)  NOT NULL REFERENCES app.Dashboards(DashboardId) ON DELETE CASCADE,
        GroupKey     VARCHAR(80) NOT NULL,
        CanView     BIT          NOT NULL DEFAULT 1,
        CanExport   BIT          NOT NULL DEFAULT 0,
        CONSTRAINT PK_RoleDashboardGroupAccess PRIMARY KEY (RoleId, DashboardId, GroupKey)
    );
END
GO

-- Quyền xem CỘNG DỒN theo TỪNG NGƯỜI DÙNG (bản 8.48, theo yêu cầu người
-- dùng) — CỘNG THÊM vào quyền theo Vai trò ở trên (RoleReportAccess/
-- RoleDashboardGroupAccess), KHÔNG THAY THẾ: 1 người chỉ cần Ở ĐÂY HOẶC qua
-- 1 trong các Vai trò đang giữ là đủ, xem lib/permissions.js (UNION cả 2
-- nguồn). Dùng cho đúng 1 trường hợp: cấp lẻ 1-2 báo cáo cho 1 người cụ
-- thể mà KHÔNG muốn tạo hẳn 1 Vai trò riêng chỉ để gán đúng người đó. Muốn
-- cấp quyền cho CẢ MỘT NHÓM người (vd "nhân viên siêu thị Phố Nối") thì vẫn
-- nên tạo 1 Vai trò (app.Roles — không cần đúng nghĩa "chức danh", chỉ cần
-- là 1 nhãn nhóm) rồi gán nhiều người vào (app.UserRoles đã hỗ trợ 1 người
-- giữ nhiều vai trò) — KHÔNG cần/không nên lặp lại việc gán ở đây cho từng
-- người trong nhóm đó.
IF OBJECT_ID('app.UserReportAccess', 'U') IS NULL
BEGIN
    CREATE TABLE app.UserReportAccess (
        UserId   INT         NOT NULL REFERENCES app.Users(Id) ON DELETE CASCADE,
        ReportId VARCHAR(80) NOT NULL REFERENCES app.ReportCatalog(ReportId) ON DELETE CASCADE,
        CONSTRAINT PK_UserReportAccess PRIMARY KEY (UserId, ReportId)
    );
END
GO

-- Cùng tinh thần UserReportAccess ở trên, áp dụng cho Dashboard THEO NHÓM
-- (cùng khuôn RoleDashboardGroupAccess — "Xem dashboard"/"Xem chi tiết"
-- tách riêng, hợp theo kiểu CỘNG DỒN OR với quyền theo Vai trò, xem
-- lib/permissions.js).
IF OBJECT_ID('app.UserDashboardGroupAccess', 'U') IS NULL
BEGIN
    CREATE TABLE app.UserDashboardGroupAccess (
        UserId      INT          NOT NULL REFERENCES app.Users(Id) ON DELETE CASCADE,
        DashboardId VARCHAR(80)  NOT NULL REFERENCES app.Dashboards(DashboardId) ON DELETE CASCADE,
        GroupKey    VARCHAR(80)  NOT NULL,
        CanView     BIT          NOT NULL DEFAULT 1,
        CanExport   BIT          NOT NULL DEFAULT 0,
        CONSTRAINT PK_UserDashboardGroupAccess PRIMARY KEY (UserId, DashboardId, GroupKey)
    );
END
GO

-- Ánh xạ "Department" (tên phòng ban/siêu thị lấy từ vpdt/HCRC Workspace,
-- xem app.Users.Department) sang "Mã Điểm" chuẩn (etl.DiemStkMapping.MaDiem,
-- CSDL HCRC_ETL) — bản 8.49, theo yêu cầu người dùng (phân quyền DỮ LIỆU
-- theo đúng siêu thị, xem app.UserStoreAccess dự kiến thêm ở bản sau). CHỈ
-- dùng khi Department KHÔNG khớp đúng TenSieuThi đã khai sẵn trong "Ánh xạ
-- Điểm - STK_ID" (rp-server/lib/departmentStoreMapping.js tự thử khớp tên
-- THẲNG trước, bảng này là lớp GHI ĐÈ cho trường hợp lệch chính tả/viết tắt
-- — mirror ĐÚNG tinh thần "cho upload mapping linh hoạt" của Ánh xạ Điểm -
-- STK_ID, không fix cứng so khớp tên). Khác hẳn DiemStkMapping (1 mã Điểm
-- gộp NHIỀU mã kho, tách kỳ cũ/mới) — ở đây CHỈ map 1-1 đơn giản (1 tên
-- Department <-> ĐÚNG 1 mã Điểm) nên không cần kiểm tra trùng STK phức tạp,
-- UNIQUE (DepartmentRaw) là đủ.
IF OBJECT_ID('app.DepartmentStoreMapping', 'U') IS NULL
BEGIN
    CREATE TABLE app.DepartmentStoreMapping (
        Id            INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        DepartmentRaw NVARCHAR(200) NOT NULL,
        MaDiem        NVARCHAR(50)  NOT NULL,
        ImportedAt    DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy    NVARCHAR(50)  NULL,
        CONSTRAINT UX_DepartmentStoreMapping_DepartmentRaw UNIQUE (DepartmentRaw)
    );
END
GO

-- Phạm vi DỮ LIỆU theo siêu thị của TỪNG NGƯỜI (bản 8.50, bước 2 trong lộ
-- trình phân quyền dữ liệu theo đúng siêu thị — xem app.DepartmentStoreMapping
-- ở trên) — KHÔNG CÓ dòng nào = "Toàn bộ" (mặc định AN TOÀN cho rollout:
-- không tự ý khoá bớt quyền xem của ai cho tới khi Admin CHỦ ĐỘNG gán, xem
-- routes/users.js). CÓ ít nhất 1 dòng = CHỈ được xem đúng (các) MaDiem liệt
-- kê ở đây — 1 người có thể gán NHIỀU siêu thị (vd quản lý vùng). MaDiem
-- dùng ĐÚNG khoá chuẩn của "Ánh xạ Điểm - STK_ID" (etl.DiemStkMapping, CSDL
-- khác — không FK được qua CSDL, chỉ validate ở tầng ứng dụng).
-- BẢN 8.50 CHỈ LƯU gán — CHƯA có route/tầng chạy báo cáo nào đọc bảng này
-- để lọc dữ liệu thật (dự kiến bản sau).
IF OBJECT_ID('app.UserStoreAccess', 'U') IS NULL
BEGIN
    CREATE TABLE app.UserStoreAccess (
        UserId INT          NOT NULL REFERENCES app.Users(Id) ON DELETE CASCADE,
        MaDiem NVARCHAR(50) NOT NULL,
        CONSTRAINT PK_UserStoreAccess PRIMARY KEY (UserId, MaDiem)
    );
END
GO

-- StoreScopeManuallySet (bản 12.25, SỬA LỖI THẬT — người dùng báo cáo tài
-- khoản "Siêu Thị" CHƯA được Admin tự tay gán "Phạm vi dữ liệu" vẫn xem
-- được TOÀN BỘ dữ liệu mọi siêu thị, dù Department (đồng bộ từ HCRC
-- Workspace) đã khớp ĐÚNG tên 1 siêu thị trong "Ánh xạ Điểm - STK_ID") —
-- lib/permissions.js giờ TỰ SUY storeScope từ Department khi
-- app.UserStoreAccess CHƯA có dòng nào, NHƯNG cần phân biệt RÕ 2 trường
-- hợp đều cho ra 0 dòng ở app.UserStoreAccess: (1) Admin CHƯA BAO GIỜ đụng
-- tới màn "Phạm vi dữ liệu" của người này (tự suy ĐÚNG ý muốn), và (2)
-- Admin ĐÃ CHỦ ĐỘNG bỏ tick hết + lưu để trả về "Toàn bộ" tường minh (giữ
-- NGUYÊN "Toàn bộ", KHÔNG được tự suy đè lên quyết định của Admin). Cờ
-- này BẬT ở MỌI lượt gọi PUT /users/:id/store-access (routes/users.js),
-- BẤT KỂ maDiems rỗng hay không — lib/permissions.js CHỈ tự suy khi cờ
-- này = 0 (Admin thật sự CHƯA TỪNG lưu màn này cho người dùng đó).
--
-- LƯU Ý KHI TRIỂN KHAI (cột MỚI mặc định = 0 cho MỌI tài khoản ĐÃ CÓ sẵn,
-- không phân biệt được) — CHỈ ảnh hưởng tài khoản "Siêu Thị" nào TRƯỚC ĐÂY
-- đã được Admin CHỦ Ý bấm "Lưu" với 0 siêu thị nào được tick (tường minh
-- "Toàn bộ") MÀ Department của họ LẠI khớp đúng tên 1 siêu thị khác trong
-- "Ánh xạ Điểm - STK_ID" — nhóm này (nếu có) sẽ bị tự suy thu hẹp lại
-- đúng siêu thị đó sau khi deploy bản 12.25, cho tới khi Admin vào lại
-- "Phạm vi dữ liệu" bấm "Lưu" thêm 1 lần (dù vẫn chọn "Toàn bộ") để BẬT
-- lại cờ này tường minh. Theo quan sát thực tế trước bản 12.25 (xem chú
-- thích CREATE TABLE UserStoreAccess ở trên — "bảng này gần như luôn RỖNG
-- trong thực tế"), tính năng "Phạm vi dữ liệu" HẦU NHƯ CHƯA ĐƯỢC DÙNG nên
-- rủi ro này RẤT HIẾM, nhưng IT/Admin NÊN rà soát lại các tài khoản "Siêu
-- Thị" sau khi deploy bản này (cột "Phạm vi dữ liệu" ở trang "Người dùng"
-- — hiện rõ "Giới hạn (tự động theo Phòng ban): ..." cho ca tự suy).
IF COL_LENGTH('app.Users', 'StoreScopeManuallySet') IS NULL
BEGIN
    ALTER TABLE app.Users ADD StoreScopeManuallySet BIT NOT NULL DEFAULT 0;
END
GO

-- CanManageUserAccounts (bản 12.29, theo yêu cầu người dùng 06/12/2026) —
-- cho phép 1 vai trò KHÔNG phải Admin hệ thống (IsSystemRole=0) vẫn được
-- (1) kích hoạt/khoá tài khoản (CHỈ cột IsActive, xem PUT /:id/active) và
-- (2) gán vai trò THƯỜNG cho người khác (PUT /:id/roles, bulk-assign-roles/
-- apply) — TUYỆT ĐỐI KHÔNG được gán vai trò nào có IsSystemRole=1 (chặn ở
-- lib/auth.js:requireAccountManagerActor + kiểm tra riêng trong
-- routes/users.js, không phải cột này tự chặn) — tránh phải tạo hẳn 1 tài
-- khoản Admin hệ thống (bắt buộc 2FA, thấy MỌI thứ) chỉ để giao đúng 2 việc
-- hẹp này cho 1 người quản lý nhóm/bộ phận.
IF COL_LENGTH('app.Roles', 'CanManageUserAccounts') IS NULL
BEGIN
    ALTER TABLE app.Roles ADD CanManageUserAccounts BIT NOT NULL DEFAULT 0;
END
GO

-- Cá nhân hoá Dashboard (bản 8.45, theo yêu cầu người dùng) — MỖI NGƯỜI tự
-- lưu riêng cho mình: Ô nào ẩn/hiện, thứ tự Ô, nhóm/tab đã xem lần trước,
-- số ngày mặc định khi mở lại Dashboard — KHÔNG ảnh hưởng người khác, KHÔNG
-- liên quan RoleDashboardGroupAccess (quyền XEM, ở trên) — 1 người có quyền
-- xem 1 Ô vẫn có thể tự ẩn Ô đó khỏi màn hình CỦA MÌNH. Cùng khuôn
-- app.UserSavedReports (Id identity riêng + UNIQUE theo UserId, không PK kép)
-- để UPSERT đơn giản (SELECT theo UserId+DashboardId rồi UPDATE/INSERT, xem
-- routes/dashboards.js).
IF OBJECT_ID('app.UserDashboardPreferences', 'U') IS NULL
BEGIN
    CREATE TABLE app.UserDashboardPreferences (
        Id              INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        UserId          INT           NOT NULL REFERENCES app.Users(Id) ON DELETE CASCADE,
        DashboardId     VARCHAR(80)   NOT NULL REFERENCES app.Dashboards(DashboardId) ON DELETE CASCADE,
        PreferencesJson NVARCHAR(MAX) NOT NULL,
        UpdatedAt       DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UX_UserDashboardPreferences_User_Dashboard UNIQUE (UserId, DashboardId)
    );
END
GO

-- Cấu hình "Báo cáo tự do" người dùng TỰ LƯU cho CHÍNH MÌNH (domain + field
-- đã chọn + bộ lọc + kiểu hiển thị, xem rp-server/lib/adhocReportEngine.js) —
-- KHÁC MỌI bảng cấu hình khác trong file này (ReportCatalog/Dashboards...,
-- toàn bộ do ADMIN tạo cho người khác dùng): đây là bảng ĐẦU TIÊN người dùng
-- thường tự sở hữu dòng dữ liệu của mình — bắt buộc có UserId, mọi route CRUD
-- phải lọc theo UserId = người đang đăng nhập (không có route admin xem của
-- người khác ở bản đầu, xem routes/adhocReports.js).
IF OBJECT_ID('app.UserSavedReports', 'U') IS NULL
BEGIN
    CREATE TABLE app.UserSavedReports (
        Id          INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        UserId      INT           NOT NULL REFERENCES app.Users(Id) ON DELETE CASCADE,
        Title       NVARCHAR(200) NOT NULL,
        ConfigJson  NVARCHAR(MAX) NOT NULL,
        CreatedAt   DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        UpdatedAt   DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_UserSavedReports_UserId ON app.UserSavedReports (UserId);
END
GO

-- Danh mục dùng chung (Phòng ban, Đơn vị tính, Loại báo cáo...) — một bảng
-- cho nhiều danh mục nhỏ, phân biệt bằng CategoryType, cùng tinh thần
-- dbo.Records của vpdt-pms — tránh tạo hàng chục bảng nhỏ lẻ cho mỗi danh mục.
IF OBJECT_ID('app.Categories', 'U') IS NULL
BEGIN
    CREATE TABLE app.Categories (
        Id           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        CategoryType VARCHAR(50)   NOT NULL,
        Code         NVARCHAR(50)  NOT NULL,
        Name         NVARCHAR(200) NOT NULL,
        ParentId     INT           NULL REFERENCES app.Categories(Id),
        SortOrder    INT           NOT NULL DEFAULT 0,
        IsActive     BIT           NOT NULL DEFAULT 1,
        CONSTRAINT UX_Categories_Type_Code UNIQUE (CategoryType, Code)
    );
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại, Code còn VARCHAR — bản 11.85,
-- LỖI THẬT cùng lớp đã sửa ở app.Roles.Code/admin.AuditLog.Module — "Mã"
-- danh mục cho nhập tự do, có thể chứa chữ có dấu tiếng Việt, VARCHAR cắt
-- thành "?"). CategoryType GIỮ NGUYÊN VARCHAR (luôn mã kỹ thuật chữ hoa
-- không dấu, hệ thống tự gán — KHÔNG phải dữ liệu người dùng nhập). Code
-- nằm trong CONSTRAINT UNIQUE ghép (UX_Categories_Type_Code) — SQL Server
-- KHÔNG cho ALTER COLUMN đổi kiểu nền khi cột đang tham gia constraint
-- này, phải DROP rồi ADD lại.
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('app.Categories') AND name = 'Code' AND TYPE_NAME(system_type_id) = 'varchar')
BEGIN
    ALTER TABLE app.Categories DROP CONSTRAINT UX_Categories_Type_Code;
    ALTER TABLE app.Categories ALTER COLUMN Code NVARCHAR(50) NOT NULL;
    ALTER TABLE app.Categories ADD CONSTRAINT UX_Categories_Type_Code UNIQUE (CategoryType, Code);
END
GO

-- Thiết lập email — CHỈ một dòng (Id luôn = 1). PasswordEncrypted mã hoá cùng
-- cách với app.ReportDataSources.
IF OBJECT_ID('app.EmailSettings', 'U') IS NULL
BEGIN
    CREATE TABLE app.EmailSettings (
        Id                INT NOT NULL PRIMARY KEY CHECK (Id = 1),
        SmtpHost          NVARCHAR(200) NOT NULL,
        SmtpPort          INT           NOT NULL DEFAULT 587,
        Secure            BIT           NOT NULL DEFAULT 0,
        Username          NVARCHAR(200) NULL,
        PasswordEncrypted NVARCHAR(500) NULL,
        FromAddress       NVARCHAR(200) NOT NULL,
        FromName          NVARCHAR(200) NULL,
        UpdatedAt         DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- Protocol/EwsUrl/EwsInsecureTls (bản 8.65) — gửi qua EWS (Exchange Web
-- Services, API HTTPS riêng của Exchange — KHÔNG phải SMTP), cho Exchange
-- CÀI TẠI CHỖ dùng Basic Auth (username/password trực tiếp vào mailbox) —
-- KHÔNG dùng được cho Exchange Online/Office 365 (Microsoft đã chặn Basic
-- Auth cho EWS từ cuối 2022). Protocol='smtp' (mặc định, không đổi hành vi
-- cũ) dùng ĐÚNG SmtpHost/SmtpPort/Secure như trước; Protocol='ews' dùng
-- EwsUrl (URL đầy đủ, vd https://mail.noibo.local/EWS/Exchange.asmx) +
-- Username/PasswordEncrypted/FromAddress/FromName CÓ SẴN, bỏ qua Smtp*.
-- EwsInsecureTls=1 cho phép chứng chỉ TLS tự ký (phổ biến ở Exchange nội
-- bộ dùng CA riêng công ty) — mặc định 0 (vẫn kiểm tra chứng chỉ bình
-- thường), chỉ bật khi admin xác nhận đây là máy chủ nội bộ tin cậy. Xem
-- lib/ewsMailer.js.
IF COL_LENGTH('app.EmailSettings', 'Protocol') IS NULL
BEGIN
    ALTER TABLE app.EmailSettings ADD
        Protocol       NVARCHAR(10) NOT NULL DEFAULT 'smtp' CONSTRAINT CK_EmailSettings_Protocol CHECK (Protocol IN ('smtp', 'ews')),
        EwsUrl         NVARCHAR(500) NULL,
        EwsInsecureTls BIT           NOT NULL DEFAULT 0;
END
GO

-- SmtpInsecureTls (bản 8.67) — THIẾU SÓT phát hiện qua rà soát người dùng:
-- Postfix/Exchange/Gmail qua SMTP (Protocol='smtp') KHÔNG có cờ bỏ qua
-- kiểm tra chứng chỉ TLS tương đương `EwsInsecureTls` ở trên — chứng chỉ
-- TỰ KÝ (không do CA công khai cấp, phổ biến ở Postfix nội bộ công ty) bị
-- `nodemailer` TỪ CHỐI kết nối mặc định ("self signed certificate"), gửi
-- thất bại dù host/port/mật khẩu đều đúng. Mặc định 0 (vẫn kiểm tra chứng
-- chỉ bình thường — an toàn, không tự ý nới lỏng cấu hình đang chạy), chỉ
-- bật khi admin xác nhận gateway là máy chủ nội bộ tin cậy dùng chứng chỉ
-- tự ký. Xem lib/mailer.js.
IF COL_LENGTH('app.EmailSettings', 'SmtpInsecureTls') IS NULL
BEGIN
    ALTER TABLE app.EmailSettings ADD
        SmtpInsecureTls BIT NOT NULL DEFAULT 0;
END
GO

-- Lịch gửi email tự động cho MỘT báo cáo cụ thể (vd "Doanh thu hàng ngày —
-- gửi 07:00 cho Ban GĐ") — dùng cấu hình SMTP chung ở app.EmailSettings.
-- FilterValuesJson lưu bộ lọc áp KHI CHẠY TỰ ĐỘNG, dạng
-- { "<field>": { "kind": "dateRangePreset", "preset": "today" } }  -- lọc
-- 'dateRange' PHẢI dùng preset TƯƠNG ĐỐI (hôm nay/7 ngày qua/...), tính lại
-- mỗi lần chạy — giá trị ngày CỐ ĐỊNH vô nghĩa với báo cáo gửi lặp lại hàng
-- ngày. Các loại lọc khác dùng { "kind": "fixed", "value": "..." } — xem
-- rp-server/lib/reportEmailFilters.js (áp dụng) và
-- rp-server/jobs/reportEmailScheduler.js (chạy lịch, node-cron).
-- CronExpression/LastRunAt/LastStatus/LastError trên CHÍNH bảng này giờ là
-- CỘT CŨ/KHÔNG CÒN LÀ NGUỒN THẬT — từ khi có app.ReportEmailScheduleTimes
-- (1 lịch = NHIỀU giờ gửi, mỗi giờ có CronExpression + LastRunAt/LastStatus/
-- LastError RIÊNG), CronExpression ở đây chỉ còn lưu giờ gửi ĐẦU TIÊN (hiển
-- thị/tương thích ngược, không phải điều etl/rp-server dùng để đặt lịch thật
-- nữa), còn LastRunAt/LastStatus/LastError được CẬP NHẬT SONG SONG bởi MỌI
-- giờ gửi thuộc lịch này — coi là "lần gửi gần nhất bất kỳ giờ nào" cho tiện
-- xem nhanh, muốn biết đúng giờ nào thành công/lỗi thì xem
-- app.ReportEmailScheduleTimes. KHÔNG xoá các cột này (tránh ALTER phá vỡ dữ
-- liệu cũ) — xem rp-server/jobs/reportEmailScheduler.js.
IF OBJECT_ID('app.ReportEmailSchedules', 'U') IS NULL
BEGIN
    CREATE TABLE app.ReportEmailSchedules (
        Id               INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name             NVARCHAR(200) NOT NULL,
        ReportId         VARCHAR(80)   NOT NULL REFERENCES app.ReportCatalog(ReportId),
        CronExpression   VARCHAR(50)   NOT NULL,
        Recipients       NVARCHAR(1000) NOT NULL,
        FilterValuesJson NVARCHAR(MAX) NULL,
        ExportFormat     VARCHAR(10)   NOT NULL DEFAULT 'excel' CHECK (ExportFormat IN ('excel', 'pdf')),
        IsActive         BIT           NOT NULL DEFAULT 1,
        CreatedBy        INT           NULL REFERENCES app.Users(Id),
        CreatedAt        DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        LastRunAt        DATETIME2(3)  NULL,
        LastStatus       VARCHAR(20)   NULL,
        LastError        NVARCHAR(1000) NULL
    );
END
GO

-- 1 lịch gửi = NHIỀU giờ gửi/ngày (vd 07:00 VÀ 17:00) — mỗi giờ 1 dòng ở đây,
-- CronExpression riêng, LastRunAt/LastStatus/LastError RIÊNG (biết chính xác
-- giờ nào thành công/lỗi, không gộp chung như trước). Xoá lịch (app.ReportEmailSchedules)
-- tự xoá hết giờ gửi con (ON DELETE CASCADE).
IF OBJECT_ID('app.ReportEmailScheduleTimes', 'U') IS NULL
BEGIN
    CREATE TABLE app.ReportEmailScheduleTimes (
        Id             INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        ScheduleId     INT            NOT NULL REFERENCES app.ReportEmailSchedules(Id) ON DELETE CASCADE,
        CronExpression VARCHAR(50)    NOT NULL,
        LastRunAt      DATETIME2(3)   NULL,
        LastStatus     VARCHAR(20)    NULL,
        LastError      NVARCHAR(1000) NULL,
        CreatedAt      DATETIME2(3)   NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_ReportEmailScheduleTimes_ScheduleId ON app.ReportEmailScheduleTimes(ScheduleId);
END
GO

-- Di dời dữ liệu CŨ (1 lịch = 1 giờ gửi, lưu ở CronExpression của
-- app.ReportEmailSchedules) sang bảng con mới — idempotent, chỉ chèn cho lịch
-- CHƯA có dòng nào trong app.ReportEmailScheduleTimes (an toàn chạy lại
-- nhiều lần, và không đụng gì tới lịch được tạo mới sau khi đã có bảng con).
INSERT INTO app.ReportEmailScheduleTimes (ScheduleId, CronExpression, LastRunAt, LastStatus, LastError)
SELECT s.Id, s.CronExpression, s.LastRunAt, s.LastStatus, s.LastError
FROM app.ReportEmailSchedules s
WHERE NOT EXISTS (SELECT 1 FROM app.ReportEmailScheduleTimes t WHERE t.ScheduleId = s.Id);
GO

-- Subject riêng theo TỪNG lịch gửi (rỗng = dùng mẫu mặc định
-- "[HCRC] <tên báo cáo> — {ngay}" như trước, xem reportEmailScheduler.js;
-- cho phép chèn placeholder "{ngay}" -> ngày gửi thật, vd
-- "Báo Cáo Nhanh Doanh Thu, Ngày: {ngay}") +
-- chọn gửi FILE ĐÍNH KÈM (như cũ) hay HTML NGAY TRONG BODY EMAIL (báo cáo đọc
-- nhanh dạng bảng màu, không cần mở file — vd "Báo Cáo Nhanh Doanh Thu" so
-- sánh số liệu siêu thị và trung tâm). HighlightColumnKey/HighlightThreshold
-- CHỈ áp dụng khi DeliveryMode='body' (tô đỏ 1 cột khi |giá trị| vượt ngưỡng,
-- vd cột "Chênh lệch" vượt 100.000đ) — rỗng = không tô màu gì. Cố ý để
-- ngưỡng/cột tô màu RIÊNG TỪNG LỊCH (không phải cố định trong DefinitionJson
-- của báo cáo) vì cùng 1 báo cáo có thể gửi cho nhiều lịch khác nhau với mức
-- cảnh báo khác nhau. Xem lib/emailBodyRenderer.js.
IF COL_LENGTH('app.ReportEmailSchedules', 'Subject') IS NULL
BEGIN
    ALTER TABLE app.ReportEmailSchedules ADD Subject NVARCHAR(500) NULL;
END
GO
IF COL_LENGTH('app.ReportEmailSchedules', 'DeliveryMode') IS NULL
BEGIN
    ALTER TABLE app.ReportEmailSchedules ADD DeliveryMode VARCHAR(20) NOT NULL DEFAULT 'attachment';
END
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_ReportEmailSchedules_DeliveryMode')
BEGIN
    ALTER TABLE app.ReportEmailSchedules DROP CONSTRAINT CK_ReportEmailSchedules_DeliveryMode;
END
ALTER TABLE app.ReportEmailSchedules ADD CONSTRAINT CK_ReportEmailSchedules_DeliveryMode
    CHECK (DeliveryMode IN ('attachment', 'body'));
GO
IF COL_LENGTH('app.ReportEmailSchedules', 'HighlightColumnKey') IS NULL
BEGIN
    ALTER TABLE app.ReportEmailSchedules ADD HighlightColumnKey NVARCHAR(100) NULL;
END
GO
IF COL_LENGTH('app.ReportEmailSchedules', 'HighlightThreshold') IS NULL
BEGIN
    ALTER TABLE app.ReportEmailSchedules ADD HighlightThreshold DECIMAL(18, 2) NULL;
END
GO

-- Chọn CÁC CỘT đưa vào bảng khi DeliveryMode='body' (bản 8.96, theo yêu cầu
-- người dùng) — mảng key cột dạng JSON (vd ["stt","tenCuaHang","dt_thucDat"]),
-- NULL/rỗng = lấy TOÀN BỘ cột như hành vi cũ (tương thích ngược lịch gửi tạo
-- trước bản này). Xem lib/emailBodyRenderer.js.
IF COL_LENGTH('app.ReportEmailSchedules', 'BodyColumnKeysJson') IS NULL
BEGIN
    ALTER TABLE app.ReportEmailSchedules ADD BodyColumnKeysJson NVARCHAR(MAX) NULL;
END
GO

-- 1 LỊCH GỬI NHIỀU BÁO CÁO TRONG CÙNG 1 EMAIL (bản 11.1, theo yêu cầu
-- người dùng — "chọn được nhiều bc để gửi... gộp chung 1 email duy nhất"),
-- mỗi báo cáo 1 dòng ở đây, GIỮ RIÊNG bộ lọc cố định/cột hiển thị/ngưỡng tô
-- màu cho ĐÚNG báo cáo đó (2 báo cáo khác nhau có thể có filters/columns
-- khác hẳn nhau, không gộp chung được) — DeliveryMode='attachment' thì mỗi
-- báo cáo xuất 1 file đính kèm riêng (CÙNG 1 email, nhiều file đính kèm);
-- DeliveryMode='body' thì mỗi báo cáo 1 bảng HTML riêng, nối tiếp nhau
-- trong CÙNG 1 nội dung email (xem jobs/reportEmailScheduler.js).
-- ExportFormat/Subject/DeliveryMode/Recipients vẫn ở CẤP LỊCH (app.ReportEmailSchedules)
-- — đó là cấu hình CHUNG của cả email, không phải riêng từng báo cáo.
--
-- 5 cột ReportId/FilterValuesJson/BodyColumnKeysJson/HighlightColumnKey/
-- HighlightThreshold TRÊN app.ReportEmailSchedules TỪ NAY LÀ CỘT CŨ/KHÔNG
-- CÒN LÀ NGUỒN THẬT (cùng lý do CronExpression đã ghi chú ở trên) — CHỈ còn
-- lưu ĐÚNG báo cáo ĐẦU TIÊN của lịch (hiển thị/tương thích ngược), KHÔNG
-- xoá (tránh ALTER phá vỡ dữ liệu cũ/ràng buộc FK) — xem
-- rp-server/routes/reportEmailSchedules.js.
IF OBJECT_ID('app.ReportEmailScheduleReports', 'U') IS NULL
BEGIN
    CREATE TABLE app.ReportEmailScheduleReports (
        Id                 INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        ScheduleId         INT            NOT NULL REFERENCES app.ReportEmailSchedules(Id) ON DELETE CASCADE,
        ReportId           VARCHAR(80)    NOT NULL REFERENCES app.ReportCatalog(ReportId),
        FilterValuesJson   NVARCHAR(MAX)  NULL,
        BodyColumnKeysJson NVARCHAR(MAX)  NULL,
        HighlightColumnKey NVARCHAR(100)  NULL,
        HighlightThreshold DECIMAL(18, 2) NULL,
        SortOrder          INT            NOT NULL DEFAULT 0,
        CreatedAt          DATETIME2(3)   NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_ReportEmailScheduleReports_ScheduleId ON app.ReportEmailScheduleReports(ScheduleId);
END
GO

-- Di dời dữ liệu CŨ (1 lịch = 1 báo cáo, lưu ở các cột cũ của
-- app.ReportEmailSchedules) sang bảng con mới — idempotent, chỉ chèn cho
-- lịch CHƯA có dòng nào trong app.ReportEmailScheduleReports (an toàn chạy
-- lại nhiều lần, không đụng lịch được tạo mới sau khi đã có bảng con).
INSERT INTO app.ReportEmailScheduleReports
    (ScheduleId, ReportId, FilterValuesJson, BodyColumnKeysJson, HighlightColumnKey, HighlightThreshold, SortOrder)
SELECT s.Id, s.ReportId, s.FilterValuesJson, s.BodyColumnKeysJson, s.HighlightColumnKey, s.HighlightThreshold, 0
FROM app.ReportEmailSchedules s
WHERE NOT EXISTS (SELECT 1 FROM app.ReportEmailScheduleReports r WHERE r.ScheduleId = s.Id);
GO

IF OBJECT_ID('app.AuditLog', 'U') IS NULL
BEGIN
    CREATE TABLE app.AuditLog (
        Id           BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        UserId       INT           NULL REFERENCES app.Users(Id),
        Username     NVARCHAR(50)  NOT NULL,
        Module       NVARCHAR(50)  NOT NULL,
        ActionType   VARCHAR(100)  NOT NULL,
        TargetObject NVARCHAR(200) NULL,
        Description  NVARCHAR(MAX) NOT NULL,
        IpAddress    VARCHAR(100)  NULL,
        Status       VARCHAR(20)   NOT NULL DEFAULT 'SUCCESS',
        CreatedAt    DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_AuditLog_CreatedAt ON app.AuditLog (CreatedAt DESC);
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại, Module còn VARCHAR — bản 11.84,
-- LỖI THẬT phát hiện qua báo cáo người dùng: cột "Module" ở trang "Nhật ký
-- thao tác" (rp-user) hiện "??ng nh?p" thay vì "Đăng nhập" — VARCHAR không
-- lưu được chữ có dấu tiếng Việt, dù lib/auditLog.js vẫn TRUYỀN ĐÚNG chuỗi
-- Unicode, bị cắt ngay tại tầng CSDL. ActionType KHÔNG đổi (luôn chữ hoa
-- không dấu + gạch dưới — an toàn với VARCHAR).
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('app.AuditLog') AND name = 'Module' AND TYPE_NAME(system_type_id) = 'varchar')
BEGIN
    ALTER TABLE app.AuditLog ALTER COLUMN Module NVARCHAR(50) NOT NULL;
END
GO

-- Nhật ký VẬN HÀNH chung (kết nối CSDL thành công/thất bại, lỗi request
-- không bắt được ở route cụ thể, lịch gửi email báo cáo/cảnh báo bất thường
-- bắt đầu/thành công/lỗi...) — khác app.AuditLog (AI làm gì, thao tác chủ
-- động qua giao diện). Cùng khuôn etl.SystemLog (etl-db/schema.sql) + trang
-- "Log" của etl-admin — xem rp-server/lib/systemLog.js.
IF OBJECT_ID('app.SystemLog', 'U') IS NULL
BEGIN
    CREATE TABLE app.SystemLog (
        Id        BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Level     VARCHAR(10)   NOT NULL, -- INFO / WARN / ERROR
        Message   NVARCHAR(1000) NOT NULL,
        CreatedAt DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_SystemLog_CreatedAt ON app.SystemLog (CreatedAt DESC);
END
GO

-- Cảnh báo bất thường — 2 CHẾ ĐỘ (AlertMode), theo từng "thực thể" (cột
-- EntityColumnKey, vd chi nhánh) trên MỘT cột số (MetricColumnKey, vd doanh
-- thu/tồn kho) của MỘT báo cáo đã có (app.ReportCatalog) — gửi email CHỈ
-- liệt kê dòng bất thường. KHÔNG hardcode "doanh thu"/domain cụ thể nào —
-- admin tự chọn báo cáo + cột, dùng lại được cho bất kỳ chỉ số nào (đơn
-- hàng, tồn kho...) miễn báo cáo trả về 1 dòng/thực thể có cột số.
--   'periodComparison' (mặc định) — so kỳ hiện tại vs kỳ so sánh (liền
--     trước/cùng kỳ năm trước), lệch quá ThresholdPercent (%) là bất
--     thường. FilterValuesJson CÙNG khuôn app.ReportEmailSchedules.FilterValuesJson
--     — đúng 1 field kind='dateRangePreset' là "kỳ hiện tại".
--   'absoluteThreshold' — so TRỰC TIẾP với 1 giá trị cố định (ThresholdValue),
--     KHÔNG cần kỳ so sánh — phù hợp tồn kho ("dưới X thì báo", không so
--     kỳ trước). ThresholdDirection='below' (giá trị THẤP HƠN ngưỡng là bất
--     thường, vd sắp hết hàng) hoặc 'above' (CAO HƠN ngưỡng, vd tồn kho ứ
--     đọng). FilterValuesJson (nếu có) chỉ áp field cố định, không bắt buộc
--     có field khoảng ngày.
-- Xem lib/anomalyAlertRunner.js + jobs/anomalyAlertScheduler.js.
IF OBJECT_ID('app.AnomalyAlerts', 'U') IS NULL
BEGIN
    CREATE TABLE app.AnomalyAlerts (
        Id               INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name             NVARCHAR(200) NOT NULL,
        ReportId         VARCHAR(80)   NOT NULL REFERENCES app.ReportCatalog(ReportId),
        CronExpression   VARCHAR(50)   NOT NULL,
        FilterValuesJson NVARCHAR(MAX) NULL,
        CompareMode      VARCHAR(20)   NOT NULL DEFAULT 'previousPeriod'
            CONSTRAINT CK_AnomalyAlerts_CompareMode CHECK (CompareMode IN ('previousPeriod', 'samePeriodLastYear')),
        EntityColumnKey  VARCHAR(100)  NOT NULL,
        MetricColumnKey  VARCHAR(100)  NOT NULL,
        ThresholdPercent DECIMAL(9, 2) NOT NULL DEFAULT 20,
        Recipients       NVARCHAR(1000) NOT NULL,
        IsActive         BIT           NOT NULL DEFAULT 1,
        CreatedBy        INT           NULL REFERENCES app.Users(Id),
        CreatedAt        DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        LastRunAt        DATETIME2(3)  NULL,
        LastStatus       VARCHAR(20)   NULL,
        LastError        NVARCHAR(1000) NULL,
        LastAnomalyCount INT           NULL
    );
END
GO

-- Nâng cấp từ bản trước (chỉ có chế độ so kỳ %) — thêm chế độ ngưỡng tuyệt
-- đối, xem chú thích CREATE TABLE ở trên. An toàn chạy lại nhiều lần.
IF COL_LENGTH('app.AnomalyAlerts', 'AlertMode') IS NULL
BEGIN
    ALTER TABLE app.AnomalyAlerts ADD AlertMode VARCHAR(20) NOT NULL
        CONSTRAINT DF_AnomalyAlerts_AlertMode DEFAULT 'periodComparison'
        CONSTRAINT CK_AnomalyAlerts_AlertMode CHECK (AlertMode IN ('periodComparison', 'absoluteThreshold'));
END
IF COL_LENGTH('app.AnomalyAlerts', 'ThresholdDirection') IS NULL
BEGIN
    ALTER TABLE app.AnomalyAlerts ADD ThresholdDirection VARCHAR(10) NULL
        CONSTRAINT CK_AnomalyAlerts_ThresholdDirection CHECK (ThresholdDirection IN ('below', 'above'));
END
IF COL_LENGTH('app.AnomalyAlerts', 'ThresholdValue') IS NULL
BEGIN
    ALTER TABLE app.AnomalyAlerts ADD ThresholdValue DECIMAL(18, 2) NULL;
END
GO

-- Seed cây menu tĩnh — khớp đúng route trong rp-user/src/App.jsx. An toàn
-- chạy lại nhiều lần (kiểm tra Code trước khi insert từng dòng).
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'home')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder) VALUES ('home', NULL, N'Trang chủ', '/', 1);
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'dashboard')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder) VALUES ('dashboard', NULL, N'Dashboard', '/dashboard', 2);
-- Path 3 dòng dưới đây trước đây là 3 ROUTE RIÊNG (mỗi nhóm 1 trang) — nay
-- rp-user/ gộp thành 1 trang "/reports" duy nhất, tab chọn nhóm vẽ BÊN TRONG
-- (xem modules/reports/ReportsPage.jsx) — Path ở đây không còn được frontend
-- đọc tới (chỉ còn Code/Label dùng làm tab), giữ lại cho khớp NOT NULL và dễ
-- đọc nếu ai xem CSDL trực tiếp. Cập nhật cho CSDL ĐÃ CÓ SẴN — an toàn chạy
-- lại nhiều lần.
UPDATE app.MenuItems SET Path = '/reports' WHERE Code IN ('reports-kinh-doanh', 'reports-van-hanh', 'reports-mua-hang') AND Path <> '/reports';
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'reports-kinh-doanh')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder) VALUES ('reports-kinh-doanh', NULL, N'Báo cáo kinh doanh', '/reports', 3);
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'reports-van-hanh')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder) VALUES ('reports-van-hanh', NULL, N'Báo cáo vận hành', '/reports', 4);
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'reports-mua-hang')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder) VALUES ('reports-mua-hang', NULL, N'Báo cáo Mua hàng', '/reports', 5);
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'reports-adhoc')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder) VALUES ('reports-adhoc', NULL, N'Báo cáo MKT', '/reports/adhoc', 6);
-- Đổi tên "Báo cáo tự do" -> "Báo cáo MKT" (bản 11.22, theo yêu cầu người
-- dùng) — UPDATE riêng cho các bản cài đặt ĐÃ CÓ sẵn dòng này từ trước
-- (INSERT ở trên chỉ chạy lần đầu, không tự đổi lại Label đã có).
UPDATE app.MenuItems SET Label = N'Báo cáo MKT' WHERE Code = 'reports-adhoc' AND Label = N'Báo cáo tự do';
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'system')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder) VALUES ('system', NULL, N'Hệ thống', '/system', 7);
-- Mục ROOT riêng (KHÔNG nằm trong "Hệ thống") — bản 8.70, theo yêu cầu
-- người dùng: người dùng báo cáo (siêu thị) tự upload file ngưỡng cảnh báo
-- hàng tồn NGAY trên rp-user, không cần vào etl-admin. Đặt ROOT (không
-- ParentId) để gán quyền menu riêng được cho vai trò "Siêu thị" mà không
-- cần cấp cả nhóm "Hệ thống" (vốn dành cho cấu hình/quản trị) — xem
-- rp-server/routes/stockAlertThresholdsUpload.js.
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'stock-alert-upload')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder) VALUES ('stock-alert-upload', NULL, N'Upload cảnh báo hàng tồn', '/stock-alert-upload', 20);
-- "Phát voucher" (bản 17.0): thu ngân quét voucher giấy và nhập số bill, xem rp-server/routes/voucherIssue.js.
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'phat-voucher')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder) VALUES ('phat-voucher', NULL, N'Phát voucher', '/phat-voucher', 21);
-- Bỏ menu "Hướng dẫn" cũ (người dùng yêu cầu 22/12/2026, chỉ dùng "Hướng dẫn
-- nghiệp vụ" bên dưới). Quyền đã gán cho menu này tự xoá theo (ON DELETE CASCADE).
DELETE FROM app.MenuItems WHERE Code = 'huong-dan';
-- "Báo cáo AI" (bản mới — khung ban đầu, xây dần theo yêu cầu người dùng
-- "xây dựng bộ khung này và học dần") — trang hỏi đáp tự do bằng AI
-- (Claude API) trên Data Warehouse, KHÔNG qua app.ReportCatalog (không có
-- ReportId/DefinitionJson — không phải báo cáo định sẵn cột/bộ lọc như mọi
-- báo cáo khác) — chỉ cần 1 MenuItem để tái dùng NGUYÊN hệ thống phân
-- quyền hiện có (app.RoleMenuAccess), giống "Báo cáo tự do"
-- (routes/adhocReports.js) — xem rp-server/routes/aiReport.js,
-- rp-server/lib/aiReportAgent.js. Phạm vi Domain được hỏi = ĐÚNG
-- req.userContext.domains của người hỏi (app.RoleDomainAccess) — KHÔNG
-- thêm bảng phân quyền domain riêng, dùng lại của "Báo cáo tự do".
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'ai-report')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder) VALUES ('ai-report', NULL, N'Hỏi đáp AI', '/ai-report', 9);
-- "Hướng dẫn nghiệp vụ" (bản 21/12/2026, theo yêu cầu người dùng) — trang này
-- liệt kê MỌI báo cáo người dùng ĐƯỢC CẤP QUYỀN xem, bấm vào 1 báo cáo
-- hiện NGUYÊN VĂN file `bc-*.md` của báo cáo đó (nghiệp vụ/công thức/cột —
-- dành cho NGƯỜI XEM báo cáo, không cần biết kiến trúc kỹ thuật) — xem
-- rp-server/routes/reports.js:GET /:reportId/business-doc,
-- rp-server/lib/reportBusinessDocs.js. Gán quyền XEM y hệt mọi menu
-- top-level khác (app.RoleMenuAccess).
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'huong-dan-nghiep-vu')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder) VALUES ('huong-dan-nghiep-vu', NULL, N'Hướng dẫn nghiệp vụ', '/huong-dan-nghiep-vu', 10);
GO
-- Đổi tên hiển thị (bản 12.60, theo yêu cầu người dùng) — UPDATE riêng cho
-- các bản cài đặt ĐÃ CÓ sẵn dòng này từ bản 12.58 (INSERT ở trên chỉ chạy
-- lần đầu, không tự đổi lại Label đã có). Code/Path giữ nguyên 'ai-report'
-- — không đổi, tránh ảnh hưởng quyền đã gán theo Code cũ.
UPDATE app.MenuItems SET Label = N'Hỏi đáp AI' WHERE Code = 'ai-report' AND Label = N'Báo cáo AI';
GO

-- app.AiReportLog — ghi lại MỖI câu hỏi/trả lời của "Báo cáo AI" (câu hỏi,
-- danh sách tool đã gọi kèm tham số, câu trả lời cuối) để tra lại khi nghi
-- ngờ AI trả lời sai — KHÔNG lưu toàn bộ payload gửi/nhận Claude API (đã
-- có trong ToolCallsJson/AnswerText là đủ để tra cứu), tránh phình bảng
-- không cần thiết.
IF OBJECT_ID('app.AiReportLog', 'U') IS NULL
BEGIN
    CREATE TABLE app.AiReportLog (
        Id            BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        UserId        INT            NOT NULL REFERENCES app.Users(Id),
        AskedAt       DATETIME2(3)   NOT NULL DEFAULT SYSUTCDATETIME(),
        Question      NVARCHAR(MAX)  NOT NULL,
        ToolCallsJson NVARCHAR(MAX)  NULL,
        AnswerText    NVARCHAR(MAX)  NULL,
        ErrorMessage  NVARCHAR(1000) NULL
    );
    CREATE INDEX IX_AiReportLog_UserId_AskedAt ON app.AiReportLog (UserId, AskedAt DESC);
END
GO

IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'system-permissions')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder)
    SELECT 'system-permissions', Id, N'Phân quyền', '/system/permissions', 1 FROM app.MenuItems WHERE Code = 'system';
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'system-report-catalog')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder)
    SELECT 'system-report-catalog', Id, N'Biểu mẫu', '/system/report-catalog', 2 FROM app.MenuItems WHERE Code = 'system';
-- ĐÍNH CHÍNH (bản 8.6): trang này đọc app.AuditLog (AI làm gì, thao tác chủ
-- động), tên "Log" gây nhầm với trang "Log" MỚI bên dưới (app.SystemLog,
-- nhật ký vận hành) — đổi tên hiển thị đúng bản chất, khớp tên etl-admin/
-- api-admin đã dùng cho đúng loại trang này ("Nhật ký thao tác"). UPDATE cho
-- CSDL ĐÃ CÓ SẴN — an toàn chạy lại nhiều lần (chỉ đổi khi còn tên cũ).
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'system-audit-log')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder)
    SELECT 'system-audit-log', Id, N'Nhật ký thao tác', '/system/audit-log', 3 FROM app.MenuItems WHERE Code = 'system';
UPDATE app.MenuItems SET Label = N'Nhật ký thao tác' WHERE Code = 'system-audit-log' AND Label = N'Log';
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'system-categories')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder)
    SELECT 'system-categories', Id, N'Danh mục', '/system/categories', 4 FROM app.MenuItems WHERE Code = 'system';
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'system-email-settings')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder)
    SELECT 'system-email-settings', Id, N'Thiết lập email', '/system/email-settings', 5 FROM app.MenuItems WHERE Code = 'system';
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'system-email-schedules')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder)
    SELECT 'system-email-schedules', Id, N'Lịch gửi email báo cáo', '/system/email-schedules', 6 FROM app.MenuItems WHERE Code = 'system';
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'system-anomaly-alerts')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder)
    SELECT 'system-anomaly-alerts', Id, N'Cảnh báo bất thường', '/system/anomaly-alerts', 7 FROM app.MenuItems WHERE Code = 'system';
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'system-hcrc-workspace')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder)
    SELECT 'system-hcrc-workspace', Id, N'Xác thực HCRC Workspace', '/system/hcrc-workspace', 8 FROM app.MenuItems WHERE Code = 'system';
-- Trang "Log" MỚI (bản 8.6) — app.SystemLog, nhật ký vận hành (kết nối CSDL,
-- lỗi request, lịch gửi email/cảnh báo bất thường...), KHÁC "Nhật ký thao
-- tác" ở trên (app.AuditLog, ai làm gì) — xem rp-server/routes/systemLog.js.
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'system-log')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder)
    SELECT 'system-log', Id, N'Log', '/system/log', 9 FROM app.MenuItems WHERE Code = 'system';
-- Ánh xạ "Department" (vpdt/HCRC Workspace) -> "Mã Điểm" chuẩn (bản 8.49) —
-- xem app.DepartmentStoreMapping bên dưới.
IF NOT EXISTS (SELECT 1 FROM app.MenuItems WHERE Code = 'system-department-mapping')
    INSERT INTO app.MenuItems (Code, ParentId, Label, Path, SortOrder)
    SELECT 'system-department-mapping', Id, N'Ánh xạ Phòng ban → Siêu thị', '/system/department-mapping', 10 FROM app.MenuItems WHERE Code = 'system';
GO

-- Seed vai trò Admin (IsSystemRole=1) — luôn cần tồn tại để gán cho tài khoản
-- quản trị đầu tiên (xem rp-server/scripts/seedAdmin.js).
IF NOT EXISTS (SELECT 1 FROM app.Roles WHERE Code = 'admin')
    INSERT INTO app.Roles (Code, Name, IsSystemRole) VALUES ('admin', N'Quản trị hệ thống', 1);
GO

-- app.LoyaltyMailLog (bản 15.0) — email hằng ngày của "Chương trình tặng voucher - tích điểm khách hàng" (rp-server/jobs/loyaltyMailer.js): 1 dòng cho mỗi chương trình, mỗi ngày số liệu.
IF OBJECT_ID('app.LoyaltyMailLog', 'U') IS NULL
BEGIN
    CREATE TABLE app.LoyaltyMailLog (
        ProgramId INT            NOT NULL,
        NgaySoLieu DATE          NOT NULL,
        Status    VARCHAR(10)    NOT NULL,   -- SUCCESS | FAILED | SKIPPED (ngày không có gì để gửi)
        Attempts  INT            NOT NULL DEFAULT 1,
        LastError NVARCHAR(1000) NULL,
        SentAt    DATETIME2(3)   NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_LoyaltyMailLog PRIMARY KEY (ProgramId, NgaySoLieu)
    );
END
GO

-- app.VoucherIssues (bản 17.0) — sổ phát voucher giấy ở quầy thu ngân, trang "Phát voucher" (bc-tich-diem.md mục 1.13). 1 dòng = 1 lần đưa 1 tờ cho khách.
-- Trang chỉ phát và ghi nhận, không thu hồi (người dùng chốt 30/12/2026). Lần lưu nhầm: IT ghi ThuLaiLuc, không xoá dòng (câu SQL ở bc-tich-diem.md mục 1.13).
-- QUOTED_IDENTIFIER ON: index có điều kiện WHERE cần nó, chạy file này bằng sqlcmd thì mặc định đang tắt.
SET QUOTED_IDENTIFIER ON;
GO
IF OBJECT_ID('app.VoucherIssues', 'U') IS NULL
BEGIN
    CREATE TABLE app.VoucherIssues (
        Id          BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        ProgramId   INT            NOT NULL,   -- dwh.LoyaltyPrograms.Id (HCRC_DWH)
        MaVoucher   VARCHAR(24)    NOT NULL,   -- PMCRDINF.CARD_ID, không có chữ C mà máy quét đọc thừa
        MenhGia     BIGINT         NOT NULL,
        TransNum    VARCHAR(20)    NULL,       -- NULL = lần phát trước bản 18.1 không nhập số bill, hoặc bill chưa về (xem SoBillNhap)
        BillNgay    DATE           NULL,
        BillGio     VARCHAR(5)     NULL,
        GiaTriBill  BIGINT         NULL,
        CardId      VARCHAR(20)    NOT NULL DEFAULT '',   -- '' = khách không quẹt thẻ, hoặc không nhập số bill
        StkId       VARCHAR(20)    NOT NULL,
        MaDiem      NVARCHAR(20)   NOT NULL,
        SoDienThoai VARCHAR(15)    NULL,       -- không bắt buộc; báo cáo chỉ hiện 3 số cuối
        MucTang     NVARCHAR(MAX)  NULL,       -- các mức tặng LÚC PHÁT, {"muc":[...]} hoặc {"the": mệnh giá riêng của thẻ}: MKT sửa điều kiện sau đó thì vẫn xét theo mức này
        UserId      INT            NOT NULL,
        Username    NVARCHAR(100)  NOT NULL,
        FullName    NVARCHAR(200)  NULL,
        PhatLuc     DATETIME2(3)   NOT NULL DEFAULT SYSUTCDATETIME(),
        ThuLaiLuc   DATETIME2(3)   NULL,       -- NULL = lần phát có hiệu lực; có giờ = IT đã huỷ lần phát này
        ThuLaiBoi   NVARCHAR(100)  NULL,
        LyDoThuLai  NVARCHAR(100)  NULL
    );
    CREATE INDEX IX_VoucherIssues_Program ON app.VoucherIssues (ProgramId, PhatLuc);
    CREATE INDEX IX_VoucherIssues_User ON app.VoucherIssues (UserId, PhatLuc);
END
GO
-- Bản 17.2: mã voucher nhập bằng MAY_QUET, CAMERA hay GO_TAY. NULL = phát trước bản 17.2, không biết.
IF COL_LENGTH('app.VoucherIssues', 'CachNhap') IS NULL
    ALTER TABLE app.VoucherIssues ADD CachNhap VARCHAR(10) NULL;
GO
-- Bản 17.4: số bill thu ngân nhập khi bill CHƯA VỀ DSMART trung tâm: 6 số cuối (trước bản 18.1 là 8 số), hoặc đủ 18 ký tự nếu quét. TransNum còn trống = đang chờ, lib/voucherIssuePending.js ghép bill rồi điền TransNum. Trong lúc chờ, MucTang = {"lucPhat":[{"id":chương trình,"muc":[...]}],"khongPhai":[bill trùng số mà thu ngân nói không phải]}.
IF COL_LENGTH('app.VoucherIssues', 'SoBillNhap') IS NULL
    ALTER TABLE app.VoucherIssues ADD SoBillNhap VARCHAR(20) NULL;
GO
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_VoucherIssues_SoBillNhap' AND object_id = OBJECT_ID('app.VoucherIssues'))
    DROP INDEX UX_VoucherIssues_SoBillNhap ON app.VoucherIssues;
-- Bản 18.1: thu ngân nhập 6 số cuối, số này lặp lại hằng tháng ở từng quầy nên không khoá duy nhất được nữa. Chặn phát trùng theo số phút được nhận nằm ở lib/voucherIssueStore.js:insertIssue().
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_VoucherIssues_ChoBill' AND object_id = OBJECT_ID('app.VoucherIssues'))
    DROP INDEX UX_VoucherIssues_ChoBill ON app.VoucherIssues;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_VoucherIssues_ChoBill' AND object_id = OBJECT_ID('app.VoucherIssues'))
    CREATE INDEX IX_VoucherIssues_ChoBill ON app.VoucherIssues (MaDiem, SoBillNhap) WHERE ThuLaiLuc IS NULL AND SoBillNhap IS NOT NULL AND TransNum IS NULL;
GO
-- CSDL tự chặn 1 tờ phát 2 lần và 1 bill nhận 2 tờ, kể cả khi 2 quầy bấm cùng lúc.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_VoucherIssues_Voucher' AND object_id = OBJECT_ID('app.VoucherIssues'))
    CREATE UNIQUE INDEX UX_VoucherIssues_Voucher ON app.VoucherIssues (MaVoucher) WHERE ThuLaiLuc IS NULL;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_VoucherIssues_Bill' AND object_id = OBJECT_ID('app.VoucherIssues'))
    CREATE UNIQUE INDEX UX_VoucherIssues_Bill ON app.VoucherIssues (TransNum) WHERE ThuLaiLuc IS NULL AND TransNum IS NOT NULL;
GO
