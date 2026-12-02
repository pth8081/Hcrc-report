/* api-db/schema.sql — Cấu trúc bảng CSDL HCRC_API: tài khoản quản trị API
   (admin.AdminUsers), đối tác gọi API (api.ApiConsumers), nhật ký request
   (api.RequestLog), nguồn dữ liệu OLTP cho các endpoint realtime tự định
   nghĩa (api.DataSources, api.RealtimeEndpointDefs — thay hẳn OLTP_* tĩnh
   trong .env, xem tài liệu kiến trúc "Cổng Đăng Nhập HCRC", mục 01, điểm 4).
   TÁCH RIÊNG hoàn toàn khỏi HCRC_RP và HCRC_DWH — xem tài liệu kiến trúc
   "Quản Trị API HCRC", mục 02, cho lý do tách. Giả định CSDL HCRC_API đã
   được tạo sẵn — script này chỉ tạo schema + bảng bên trong, KHÔNG tạo CSDL
   mới. An toàn chạy lại nhiều lần. */

IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = 'admin')
BEGIN
    EXEC('CREATE SCHEMA admin');
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = 'api')
BEGIN
    EXEC('CREATE SCHEMA api');
END
GO

-- Tài khoản quản trị trang api-admin/. Chỉ 2 giá trị Role: 'admin' (CRUD đối
-- tác, đổi cài đặt) và 'viewer' (chỉ xem thống kê) — không cần cây menu như
-- app.MenuItems bên HCRC_RP, quy mô trang quản trị API nhỏ hơn nhiều.
IF OBJECT_ID('admin.AdminUsers', 'U') IS NULL
BEGIN
    CREATE TABLE admin.AdminUsers (
        Id           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Username     NVARCHAR(50)  NOT NULL,
        PasswordHash NVARCHAR(200) NOT NULL,
        FullName     NVARCHAR(200) NOT NULL,
        Role         VARCHAR(20)   NOT NULL DEFAULT 'viewer',
        IsActive     BIT           NOT NULL DEFAULT 1,
        CreatedAt    DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        LastLoginAt  DATETIME2(3)  NULL,
        CONSTRAINT UX_AdminUsers_Username UNIQUE (Username)
    );
END
GO

-- Nhật ký THAO TÁC (ai làm gì) — khác api.RequestLog (log GỌI API của đối
-- tác ngoài). Ghi qua lib/auditLog.js, gắn ở mọi route sửa dữ liệu trên
-- api-admin/ + đăng nhập (thành công lẫn thất bại). Cùng khuôn với
-- app.AuditLog bên rp-server (rp-db/schema.sql) — cố ý lặp lại, không dùng
-- chung bảng/service (mỗi hệ thống tự viết vào CSDL riêng của mình, xem
-- api-server/lib/auditLog.js).
IF OBJECT_ID('admin.AuditLog', 'U') IS NULL
BEGIN
    CREATE TABLE admin.AuditLog (
        Id           BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        UserId       INT           NULL REFERENCES admin.AdminUsers(Id),
        Username     NVARCHAR(50)  NOT NULL,
        Module       NVARCHAR(50)  NOT NULL,
        ActionType   VARCHAR(100)  NOT NULL,
        TargetObject NVARCHAR(200) NULL,
        Description  NVARCHAR(MAX) NOT NULL,
        IpAddress    VARCHAR(100)  NULL,
        Status       VARCHAR(20)   NOT NULL DEFAULT 'SUCCESS',
        CreatedAt    DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_AuditLog_CreatedAt ON admin.AuditLog(CreatedAt DESC);
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại, Module còn VARCHAR — bản 11.84,
-- LỖI THẬT phát hiện qua báo cáo người dùng: cột "Module" hiện "??ng nh?p"
-- thay vì "Đăng nhập" — VARCHAR không lưu được chữ có dấu tiếng Việt, dù
-- lib/auditLog.js vẫn TRUYỀN ĐÚNG chuỗi Unicode, bị cắt ngay tại tầng CSDL.
-- ActionType KHÔNG đổi (luôn chữ hoa không dấu + gạch dưới — an toàn với
-- VARCHAR).
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('admin.AuditLog') AND name = 'Module' AND TYPE_NAME(system_type_id) = 'varchar')
BEGIN
    ALTER TABLE admin.AuditLog ALTER COLUMN Module NVARCHAR(50) NOT NULL;
END
GO

-- Nhật ký VẬN HÀNH chung (kết nối CSDL thành công/thất bại, lỗi request
-- không bắt được ở route cụ thể...) — khác admin.AuditLog (AI làm gì, thao
-- tác chủ động) và api.RequestLog (log GỌI API của đối tác ngoài). Cùng
-- khuôn etl.SystemLog (etl-db/schema.sql) + trang "Log" của etl-admin — xem
-- api-server/lib/systemLog.js.
IF OBJECT_ID('admin.SystemLog', 'U') IS NULL
BEGIN
    CREATE TABLE admin.SystemLog (
        Id        BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Level     VARCHAR(10)   NOT NULL, -- INFO / WARN / ERROR
        Message   NVARCHAR(1000) NOT NULL,
        CreatedAt DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_SystemLog_CreatedAt ON admin.SystemLog(CreatedAt DESC);
END
GO

-- Đối tác gọi API — 3 cách xác thực chọn MỘT theo AuthMethod, cột của 2
-- cách kia luôn NULL:
--   'apiKey' (mặc định, hành vi cũ) — ApiKeyHash = SHA-256 (hex, 64 ký tự)
--             của key thật — KHÔNG lưu key gốc, chỉ hiện MỘT LẦN DUY NHẤT
--             lúc tạo/luân chuyển (xem api-server/lib/adminAuth.js vì sao
--             SHA-256 chứ không phải bcrypt như mật khẩu — key bị so khớp
--             trên MỖI lượt gọi).
--   'oauth2'  — OAuth2 Client Credentials (RFC 6749 mục 4.4): đối tác đổi
--             ClientId + client secret lấy access token ngắn hạn tại
--             POST /api/v1/oauth/token (xem lib/oauthTokens.js — JWT tự
--             chứa scopes/allowedIps, KHÔNG cần tra CSDL mỗi request có
--             token), rồi gọi API thật kèm "Authorization: Bearer <token>".
--             ClientSecretHash cùng cách băm với ApiKeyHash (ít bị so khớp
--             hơn — chỉ lúc đổi token — nhưng dùng chung hàm cho gọn).
--   'hmac'    — Đối tác tự ký từng request bằng HmacSecret (chuẩn phổ biến
--             ở cổng thanh toán/ngân hàng — VNPay/MoMo...), gửi kèm 3 header
--             X-Key-Id/X-Timestamp/X-Signature (xem lib/hmacAuth.js).
--             HmacSecretEncrypted PHẢI giải mã lại được để tính chữ ký so
--             sánh (AES-256-GCM, API_ENCRYPTION_KEY) — khác ApiKeyHash/
--             ClientSecretHash (băm một chiều, chỉ so khớp được).
-- ClientId/HmacKeyId là định danh CÔNG KHAI đối tác gửi kèm mỗi lần gọi để
-- ta biết dùng đúng secret nào — không phải bí mật, khác ClientSecret/
-- HmacSecret.
--
-- AllowedIps: danh sách IP/dải CIDR phân tách dấu phẩy (vd
-- "203.0.113.10,198.51.100.0/24") — RỖNG/NULL = không giới hạn IP. Kiểm tra
-- SAU KHI đã xác thực hợp lệ theo ĐÚNG AuthMethod (xem lib/apiAuth.js,
-- lib/ipMatch.js) — khác adminIpAllowlist.js (đó là cho /admin/*, áp dụng
-- CHUNG mọi người, còn đây là RIÊNG từng đối tác, áp dụng cho cả 3 AuthMethod).
IF OBJECT_ID('api.ApiConsumers', 'U') IS NULL
BEGIN
    CREATE TABLE api.ApiConsumers (
        Id                   INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name                 NVARCHAR(200) NOT NULL,
        AuthMethod           VARCHAR(20)   NOT NULL DEFAULT 'apiKey'
            CONSTRAINT CK_ApiConsumers_AuthMethod CHECK (AuthMethod IN ('apiKey', 'oauth2', 'hmac')),
        ApiKeyHash           CHAR(64)      NULL,
        ClientId             VARCHAR(64)   NULL,
        ClientSecretHash     CHAR(64)      NULL,
        HmacKeyId            VARCHAR(64)   NULL,
        HmacSecretEncrypted  NVARCHAR(500) NULL,
        Scopes               NVARCHAR(200) NOT NULL,
        RateLimitPerMinute   INT           NOT NULL DEFAULT 120,
        AllowedIps           NVARCHAR(500) NULL,
        IsActive             BIT           NOT NULL DEFAULT 1,
        CreatedAt            DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        LastUsedAt           DATETIME2(3)  NULL
    );
    -- INDEX LỌC (không phải UNIQUE constraint thường) — SQL Server coi NHIỀU
    -- NULL là trùng nhau trong UNIQUE constraint thường, sẽ chặn ngay đối
    -- tác oauth2/hmac thứ 2 (ApiKeyHash luôn NULL với họ). WHERE ... IS NOT
    -- NULL mới cho phép nhiều dòng NULL cùng lúc, chỉ ép trùng khi CÓ giá trị.
    CREATE UNIQUE INDEX UX_ApiConsumers_ApiKeyHash ON api.ApiConsumers (ApiKeyHash) WHERE ApiKeyHash IS NOT NULL;
    CREATE UNIQUE INDEX UX_ApiConsumers_ClientId ON api.ApiConsumers (ClientId) WHERE ClientId IS NOT NULL;
    CREATE UNIQUE INDEX UX_ApiConsumers_HmacKeyId ON api.ApiConsumers (HmacKeyId) WHERE HmacKeyId IS NOT NULL;
END
GO

-- Nâng cấp từ các bản trước (bảng đã tồn tại nhưng thiếu cột/ràng buộc mới)
-- — an toàn chạy lại nhiều lần.
IF COL_LENGTH('api.ApiConsumers', 'AllowedIps') IS NULL
BEGIN
    ALTER TABLE api.ApiConsumers ADD AllowedIps NVARCHAR(500) NULL;
END
-- "Danh sách voucher đã thu hồi (feed cho đối tác)" (bản 10.7, theo yêu
-- cầu người dùng) — trường nào trả về cho ĐÚNG đối tác này ở
-- GET /api/v1/vouchers/[:configKey/]redeemed/since (xem
-- lib/voucherRedeemedFeedService.js) — JSON mảng tên trường, vd
-- ["Barcode","ValueAmt","RedeemedAt"]. NULL/rỗng = TRẢ ĐỦ bộ mặc định
-- (Barcode/ValueAmt/StkId/TransNum/RedeemedAt) — KHÔNG ảnh hưởng đối tác
-- chưa dùng tính năng này (chỉ có hiệu lực khi đối tác CÓ scope
-- 'voucherRedeemedFeed').
IF COL_LENGTH('api.ApiConsumers', 'VoucherRedeemedFeedFieldsJson') IS NULL
BEGIN
    ALTER TABLE api.ApiConsumers ADD VoucherRedeemedFeedFieldsJson NVARCHAR(500) NULL;
END
IF COL_LENGTH('api.ApiConsumers', 'AuthMethod') IS NULL
BEGIN
    ALTER TABLE api.ApiConsumers ADD AuthMethod VARCHAR(20) NOT NULL
        CONSTRAINT DF_ApiConsumers_AuthMethod DEFAULT 'apiKey'
        CONSTRAINT CK_ApiConsumers_AuthMethod CHECK (AuthMethod IN ('apiKey', 'oauth2', 'hmac'));
END
IF COL_LENGTH('api.ApiConsumers', 'ClientId') IS NULL
BEGIN
    ALTER TABLE api.ApiConsumers ADD ClientId VARCHAR(64) NULL;
END
IF COL_LENGTH('api.ApiConsumers', 'ClientSecretHash') IS NULL
BEGIN
    ALTER TABLE api.ApiConsumers ADD ClientSecretHash CHAR(64) NULL;
END
IF COL_LENGTH('api.ApiConsumers', 'HmacKeyId') IS NULL
BEGIN
    ALTER TABLE api.ApiConsumers ADD HmacKeyId VARCHAR(64) NULL;
END
IF COL_LENGTH('api.ApiConsumers', 'HmacSecretEncrypted') IS NULL
BEGIN
    ALTER TABLE api.ApiConsumers ADD HmacSecretEncrypted NVARCHAR(500) NULL;
END
-- Bản cũ: ApiKeyHash NOT NULL + UNIQUE constraint thường — nới lỏng để đối
-- tác oauth2/hmac (không có ApiKeyHash) chèn được, và đổi UNIQUE constraint
-- (chặn nhiều NULL) sang UNIQUE INDEX LỌC (chỉ ép trùng khi có giá trị).
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('api.ApiConsumers') AND name = 'ApiKeyHash' AND is_nullable = 0)
BEGIN
    ALTER TABLE api.ApiConsumers ALTER COLUMN ApiKeyHash CHAR(64) NULL;
END
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UX_ApiConsumers_ApiKeyHash' AND parent_object_id = OBJECT_ID('api.ApiConsumers'))
BEGIN
    ALTER TABLE api.ApiConsumers DROP CONSTRAINT UX_ApiConsumers_ApiKeyHash;
END
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ApiConsumers_ApiKeyHash' AND object_id = OBJECT_ID('api.ApiConsumers'))
BEGIN
    CREATE UNIQUE INDEX UX_ApiConsumers_ApiKeyHash ON api.ApiConsumers (ApiKeyHash) WHERE ApiKeyHash IS NOT NULL;
END
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ApiConsumers_ClientId' AND object_id = OBJECT_ID('api.ApiConsumers'))
BEGIN
    CREATE UNIQUE INDEX UX_ApiConsumers_ClientId ON api.ApiConsumers (ClientId) WHERE ClientId IS NOT NULL;
END
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ApiConsumers_HmacKeyId' AND object_id = OBJECT_ID('api.ApiConsumers'))
BEGIN
    CREATE UNIQUE INDEX UX_ApiConsumers_HmacKeyId ON api.ApiConsumers (HmacKeyId) WHERE HmacKeyId IS NOT NULL;
END
GO

-- Một dòng = một lượt gọi /api/v1/*. Ghi KHÔNG CHỜ (fire-and-forget, xem
-- lib/requestLogger.js) — không được chặn đường phản hồi cho hệ thống ngoài.
-- Sẽ lớn nhanh — có job dọn định kỳ theo REQUEST_LOG_RETENTION_DAYS (xem
-- jobs/cleanupRequestLog.js).
IF OBJECT_ID('api.RequestLog', 'U') IS NULL
BEGIN
    CREATE TABLE api.RequestLog (
        Id          BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        ConsumerId  INT           NULL REFERENCES api.ApiConsumers(Id),
        Endpoint    VARCHAR(200)  NOT NULL,
        Method      VARCHAR(10)   NOT NULL,
        StatusCode  INT           NOT NULL,
        DurationMs  INT           NOT NULL,
        IpAddress   VARCHAR(100)  NULL,
        RequestedAt DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_RequestLog_RequestedAt ON api.RequestLog (RequestedAt DESC);
    CREATE INDEX IX_RequestLog_Consumer_Requested ON api.RequestLog (ConsumerId, RequestedAt DESC);
    CREATE INDEX IX_RequestLog_Endpoint_Requested ON api.RequestLog (Endpoint, RequestedAt DESC);
END
GO

-- Nguồn dữ liệu bổ sung cho các endpoint realtime (tồn kho/điểm thẻ/voucher)
-- — thay hẳn OLTP_* tĩnh trong .env. PasswordEncrypted mã hoá bằng
-- API_ENCRYPTION_KEY (AES-256-GCM, xem api-server/lib/crypto.js) — khoá
-- RIÊNG của API Server, không dùng chung với Report Server/ETL. Chỉ hỗ trợ
-- SQL Server (đúng phạm vi 3 endpoint realtime hiện tại, không cần đa
-- engine như etl.DataSources).
IF OBJECT_ID('api.DataSources', 'U') IS NULL
BEGIN
    CREATE TABLE api.DataSources (
        Id                INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name              NVARCHAR(200) NOT NULL,
        Server            NVARCHAR(200) NOT NULL,
        Port              INT           NOT NULL DEFAULT 1433,
        DatabaseName      NVARCHAR(100) NOT NULL,
        Username          NVARCHAR(100) NOT NULL,
        PasswordEncrypted NVARCHAR(500) NOT NULL,
        Encrypt           BIT           NOT NULL DEFAULT 1,
        TrustServerCert   BIT           NOT NULL DEFAULT 0,
        IsActive          BIT           NOT NULL DEFAULT 1,
        CreatedAt         DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- StoreCode (TUỲ CHỌN) — Mã Điểm/Mã Siêu Thị CHUẨN (đúng mã dùng xuyên
-- suốt hệ thống báo cáo/vận hành HCRC, vd "001"/"217" — xem
-- etl.DiemStkMapping bên rp-report) — gắn cho 1 dòng Nguồn dữ liệu khi dòng
-- đó LÀ kết nối tới ĐÚNG 1 siêu thị cụ thể (vd phục vụ API ghi ngược dữ
-- liệu xuống từng siêu thị, như API "Giá bán buôn"). Để trống cho các
-- nguồn KHÔNG gắn với 1 siêu thị cụ thể (vd nguồn dùng chung/HO, hoặc
-- nguồn phục vụ mục đích khác không theo siêu thị như voucher) — ý nghĩa
-- "để trống" GIỐNG hệt cách Name/TenSieuThi để trống ở các bảng tương tự
-- trong repo, không bắt buộc mọi dòng phải có.
IF COL_LENGTH('api.DataSources', 'StoreCode') IS NULL
BEGIN
    ALTER TABLE api.DataSources ADD StoreCode NVARCHAR(50) NULL;
END
GO

-- ĐÃ THAY BẰNG api.RealtimeEndpointDefs bên dưới (chỉ gán nguồn là chưa đủ —
-- mỗi endpoint giờ còn cần biết bảng/cột/khoá cụ thể). An toàn xoá: bảng này
-- chỉ lưu ánh xạ Endpoint->DataSourceId, không có dữ liệu nghiệp vụ.
IF OBJECT_ID('api.RealtimeEndpoints', 'U') IS NOT NULL
BEGIN
    DROP TABLE api.RealtimeEndpoints;
END
GO

-- Định nghĩa MỘT endpoint realtime — admin tự tạo qua api-admin/ (chọn nguồn
-- trong api.DataSources rồi duyệt bảng/cột THẬT, không gõ tay — xem
-- api-server/lib/schemaBrowser.js), không cần lập trình viên viết route mới
-- mỗi khi thêm một loại dữ liệu realtime (xem api-server/lib/realtimeEngine.js
-- cho phần chạy query động dựa vào định nghĩa này). Endpoint = 'inventory'
-- | 'loyalty' | 'vouchers' | bất kỳ tên nào khác admin đặt (chữ thường/số/
-- gạch ngang). ColumnsJson = mảng JSON tên cột hiển thị (SELECT + trả về);
-- KeyColumn dùng cho GET /v1/realtime/{endpoint}/{key} (tra 1 khoá),
-- OrderColumn dùng cho GET /v1/realtime/{endpoint}/list (phân trang).
IF OBJECT_ID('api.RealtimeEndpointDefs', 'U') IS NULL
BEGIN
    CREATE TABLE api.RealtimeEndpointDefs (
        Endpoint         VARCHAR(50)   NOT NULL PRIMARY KEY,
        Label            NVARCHAR(200) NOT NULL,
        DataSourceId     INT           NOT NULL REFERENCES api.DataSources(Id),
        SchemaName       NVARCHAR(128) NOT NULL,
        TableName        NVARCHAR(128) NOT NULL,
        KeyColumn        NVARCHAR(128) NOT NULL,
        ColumnsJson      NVARCHAR(MAX) NOT NULL,
        OrderColumn      NVARCHAR(128) NOT NULL,

        -- Bảng/view liên kết TUỲ CHỌN, TỐI ĐA 1 (cùng DataSourceId — không nối
        -- xuyên máy chủ trong 1 câu lệnh) — cùng mẫu etl.SyncJobs.Join* (xem
        -- etl-db/schema.sql). Dùng khi dữ liệu trả về cần ghép từ 2 bảng (vd
        -- Vouchers.CustomerId -> Customers.CustomerName) mà KHÔNG muốn báo
        -- cáo/client tự ghép — api-server xử lý xong mới trả 1 dòng phẳng.
        -- NULL = không có bảng liên kết (hành vi cũ, 1 bảng).
        JoinSchema       NVARCHAR(128) NULL,
        JoinTable        NVARCHAR(128) NULL,
        JoinType         VARCHAR(5)    NULL,   -- 'LEFT' | 'INNER'
        MainJoinColumn   NVARCHAR(128) NULL,   -- cột nối ở bảng chính
        LookupJoinColumn NVARCHAR(128) NULL,   -- cột nối ở bảng liên kết
        JoinColumnsJson  NVARCHAR(MAX) NULL,   -- mảng tên cột LẤY TỪ bảng liên kết, thêm vào kết quả

        IsActive     BIT           NOT NULL DEFAULT 1,
        CreatedAt    DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

IF COL_LENGTH('api.RealtimeEndpointDefs', 'JoinSchema') IS NULL
BEGIN
    ALTER TABLE api.RealtimeEndpointDefs ADD
        JoinSchema       NVARCHAR(128) NULL,
        JoinTable        NVARCHAR(128) NULL,
        JoinType         VARCHAR(5)    NULL,
        MainJoinColumn   NVARCHAR(128) NULL,
        LookupJoinColumn NVARCHAR(128) NULL,
        JoinColumnsJson  NVARCHAR(MAX) NULL;
END
GO

-- KeyStripLeadingChar/Filter* (bản 9.62, theo yêu cầu người dùng) — 2 nhu
-- cầu chung cho nhiều endpoint realtime, KHÔNG riêng voucher: (1) mã khách
-- quét/gửi lên THỪA 1 ký tự đầu so với giá trị lưu CSDL (đã gặp ở voucher —
-- lib/voucherRedeemService.js:normalizeCardId() — giờ tổng quát hoá thành
-- cấu hình cho MỌI endpoint, không hard-code riêng voucher trong
-- lib/realtimeEngine.js); (2) chỉ cho xem các dòng thoả 1 điều kiện đơn giản
-- (vd STATUS = 0 "đã dùng") mà KHÔNG lộ các dòng còn lại qua cả tra 1 khoá
-- lẫn danh sách. Cả 4 cột NULL = giữ ĐÚNG hành vi cũ (không strip, không
-- lọc) — KHÔNG ảnh hưởng bất kỳ endpoint đã tạo trước đó.
IF COL_LENGTH('api.RealtimeEndpointDefs', 'KeyStripLeadingChar') IS NULL
BEGIN
    ALTER TABLE api.RealtimeEndpointDefs ADD
        KeyStripLeadingChar CHAR(1)      NULL,
        FilterColumn        NVARCHAR(128) NULL,
        FilterOperator       VARCHAR(2)   NULL,  -- '=' hoặc '<>' — validate ở routes/admin/realtimeEndpoints.js
        FilterValue          NVARCHAR(100) NULL;
END
GO

-- Danh mục báo cáo tổng hợp lộ ra qua GET /api/v1/reports/{ReportId}/run
-- (đọc dwh.ReportFacts, xem routes/v1/reports.js) — CSDL RIÊNG của API
-- Server, tự quản lý qua api-admin/, KHÔNG dùng chung với app.ReportCatalog
-- bên HCRC_RP (Report Server): API Server không đọc được HCRC_RP (cô lập DB
-- theo đúng nguyên tắc kiến trúc), và danh sách báo cáo lộ ra cho hệ thống
-- ngoài/nội bộ khác cần do admin API Server tự quyết định, không tự động
-- theo Report Server. Report Server khi cấu hình một báo cáo lấy "Qua API
-- Server" (app.ReportCatalog.SourceType = 'apiReport') phải trỏ đúng
-- ReportId đã đăng ký tại đây (ApiTarget bên app.ReportCatalog).
IF OBJECT_ID('api.ReportCatalog', 'U') IS NULL
BEGIN
    CREATE TABLE api.ReportCatalog (
        ReportId       VARCHAR(80)   NOT NULL PRIMARY KEY,
        Title          NVARCHAR(200) NOT NULL,
        Domain         VARCHAR(50)   NOT NULL,
        DefinitionJson NVARCHAR(MAX) NOT NULL,
        IsActive       BIT           NOT NULL DEFAULT 1,
        CreatedAt      DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- Đối tác nào được gọi báo cáo nào — MẶC ĐỊNH KHÔNG được gọi báo cáo nào cho
-- tới khi admin gán rõ ràng ở đây (qua trang "Đối tác" trên api-admin/), dù
-- API key có scope 'reports' hợp lệ. Cùng khuôn với app.RoleReportAccess đã
-- có bên rp-server (Report Server) — chỉ đổi chủ thể từ vai trò sang đối tác
-- API. Đây là lớp kiểm soát AI ĐƯỢC GỌI CÁI GÌ; ?fields= trên
-- GET /v1/reports/:reportId/run là lớp khác — HỌ THẤY GÌ TRONG ĐÓ — 2 lớp
-- độc lập, không thay được nhau (xem routes/v1/reports.js).
IF OBJECT_ID('api.ConsumerReportAccess', 'U') IS NULL
BEGIN
    CREATE TABLE api.ConsumerReportAccess (
        ConsumerId INT         NOT NULL REFERENCES api.ApiConsumers(Id) ON DELETE CASCADE,
        ReportId   VARCHAR(80) NOT NULL REFERENCES api.ReportCatalog(ReportId) ON DELETE CASCADE,
        CONSTRAINT PK_ConsumerReportAccess PRIMARY KEY (ConsumerId, ReportId)
    );
END
GO

-- Đối tác nào CHỈ được lấy dữ liệu của NHỮNG SIÊU THỊ nào (bản 10.54, theo
-- yêu cầu người dùng — "tôi muốn đối tác chỉ được lấy một tồn kho của một
-- siêu thị") — ÁP DỤNG CHO báo cáo nào đã khai `translateStkToStore` trong
-- DefinitionJson (hiện tại là "ton-kho", xem routes/v1/reports.js) — KHÔNG
-- có khái niệm "siêu thị" ở các báo cáo khác nên bảng này không áp dụng.
-- MaDiem tham chiếu `etl.DiemStkMapping` ("Ánh xạ Điểm - STK_ID") — nằm ở
-- CSDL KHÁC (CSDL ETL), KHÔNG tạo FOREIGN KEY xuyên CSDL được (SQL Server
-- không hỗ trợ) — admin tick chọn từ danh sách THẬT lấy qua
-- GET /admin/consumers/store-options (đọc `etl.DiemStkMapping` qua pool
-- `ETL_DIEM_STK`, xem lib/diemStkMapping.js), không gõ tay nên khó sai mã.
--
-- ‼️ KHÁC HẲN api.ConsumerReportAccess/RealtimeAccess ở trên về MẶC ĐỊNH ‼️
-- — những bảng đó "rỗng = KHÔNG được gọi gì" (gate 1 TÍNH NĂNG hoàn toàn
-- MỚI, chưa ai từng dùng trước khi có bảng). Bảng NÀY ngược lại — "rỗng =
-- TOÀN BỘ siêu thị" (KHÔNG giới hạn) — vì đây là lớp RÀNG BUỘC THÊM lên 1
-- tính năng ĐÃ CHẠY THẬT từ bản 10.46 (API "ton-kho" đã trả đủ mọi siêu
-- thị cho đối tác đã được cấp quyền gọi báo cáo) — nếu đổi mặc định thành
-- "rỗng = chặn hết" thì NGAY LÚC TRIỂN KHAI bảng này, đối tác ĐANG DÙNG
-- THẬT sẽ đột ngột mất hết dữ liệu dù admin chưa làm gì — SAI nguyên tắc
-- "không phá vỡ hành vi đang chạy". Mirror đúng quy ước `app.UserStoreAccess`
-- bên rp-server (Report Server, cho NGƯỜI DÙNG nội bộ — xem
-- rp-server/lib/diemStkMapping.js:resolveStoreScopeStkIds(), "storeScope...
-- null = Toàn bộ") — CÙNG Ý NGHĨA, chỉ khác CHỦ THỂ (đối tác API thay vì
-- người dùng nội bộ).
IF OBJECT_ID('api.ConsumerStoreAccess', 'U') IS NULL
BEGIN
    CREATE TABLE api.ConsumerStoreAccess (
        ConsumerId INT         NOT NULL REFERENCES api.ApiConsumers(Id) ON DELETE CASCADE,
        MaDiem     VARCHAR(20) NOT NULL,
        CONSTRAINT PK_ConsumerStoreAccess PRIMARY KEY (ConsumerId, MaDiem)
    );
END
GO

-- Đối tác nào được gọi ENDPOINT REALTIME nào — CÙNG khuôn với
-- api.ConsumerReportAccess ở trên, áp cho /api/v1/realtime/* thay vì
-- /api/v1/reports/*. Trước đây scope 'realtime' hợp lệ là gọi được MỌI
-- endpoint realtime đã tạo, bất kể nguồn dữ liệu (api.DataSources) nào đứng
-- sau — với nhiều chi nhánh/siêu thị dùng chung API Server (mỗi chi nhánh 1
-- DataSources riêng), 1 đối tác chỉ nên được cấp đúng endpoint realtime của
-- CHI NHÁNH họ, không phải toàn bộ. MẶC ĐỊNH KHÔNG được gọi endpoint nào cho
-- tới khi admin gán rõ ràng (trang "Đối tác"), dù API key có scope
-- 'realtime' hợp lệ — xem routes/v1/realtime.js.
IF OBJECT_ID('api.ConsumerRealtimeAccess', 'U') IS NULL
BEGIN
    CREATE TABLE api.ConsumerRealtimeAccess (
        ConsumerId INT         NOT NULL REFERENCES api.ApiConsumers(Id) ON DELETE CASCADE,
        Endpoint   VARCHAR(50) NOT NULL REFERENCES api.RealtimeEndpointDefs(Endpoint) ON DELETE CASCADE,
        CONSTRAINT PK_ConsumerRealtimeAccess PRIMARY KEY (ConsumerId, Endpoint)
    );
END
GO

-- Định nghĩa MỘT endpoint GHI ngược lại nguồn dữ liệu vận hành (vd đối tác
-- ngoài báo "voucher đã dùng" -> đổi thẳng STATUS trên bảng voucher gốc,
-- xem hướng_dẫn_báo_cáo.md mục 13) — ĐƯỜNG DUY NHẤT trong toàn hệ thống
-- được UPDATE ngược lại nguồn (mọi engine khác — ETL, Realtime đọc, báo cáo
-- — CHỈ ĐỌC), nên tách hẳn bảng/route/scope riêng ('realtimeWrite', khác
-- 'realtime' đọc — xem api-server/lib/apiAuth.js), không lẫn với
-- RealtimeEndpointDefs (đọc) dù cùng dùng chung lib/schemaBrowser.js để
-- admin chọn bảng/cột qua dropdown (xem
-- api-server/lib/realtimeWriteEngine.js).
--
-- Chỉ hỗ trợ ĐÚNG 1 kiểu thao tác: đổi 1 CỘT TRẠNG THÁI (StatusColumn) của
-- ĐÚNG 1 dòng (khớp KeyColumn) sang giá trị cố định (UsedValue) — đủ cho
-- "voucher dùng 1 lần là thu luôn" (xác nhận với người dùng) — KHÔNG phải
-- engine ghi tổng quát (không cập nhật nhiều cột, không trừ dần số dư).
-- UPDATE có điều kiện StatusColumn <> UsedValue (hoặc NULL) ngay trong
-- WHERE — atomic ở tầng CSDL, gọi trùng (đối tác thử lại do timeout) không
-- ghi đè/kích hoạt side-effect (trigger nguồn) lần 2, xem runRedeem().
IF OBJECT_ID('api.RealtimeWriteEndpointDefs', 'U') IS NULL
BEGIN
    CREATE TABLE api.RealtimeWriteEndpointDefs (
        Endpoint     VARCHAR(50)   NOT NULL PRIMARY KEY,
        Label        NVARCHAR(200) NOT NULL,
        DataSourceId INT           NOT NULL REFERENCES api.DataSources(Id),
        SchemaName   NVARCHAR(128) NOT NULL,
        TableName    NVARCHAR(128) NOT NULL,
        KeyColumn    NVARCHAR(128) NOT NULL,
        StatusColumn NVARCHAR(128) NOT NULL,
        UsedValue    NVARCHAR(50)  NOT NULL,
        IsActive     BIT           NOT NULL DEFAULT 1,
        CreatedAt    DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- Đối tác nào được gọi ENDPOINT GHI nào — CÙNG khuôn với
-- api.ConsumerRealtimeAccess nhưng RIÊNG BẢNG (khác quyền đọc/ghi hoàn
-- toàn) — MẶC ĐỊNH KHÔNG được gọi endpoint ghi nào dù API key có scope
-- 'realtimeWrite' hợp lệ, phải admin gán rõ ràng từng endpoint (trang "Đối
-- tác") — xem routes/v1/realtimeWrite.js.
IF OBJECT_ID('api.ConsumerRealtimeWriteAccess', 'U') IS NULL
BEGIN
    CREATE TABLE api.ConsumerRealtimeWriteAccess (
        ConsumerId INT         NOT NULL REFERENCES api.ApiConsumers(Id) ON DELETE CASCADE,
        Endpoint   VARCHAR(50) NOT NULL REFERENCES api.RealtimeWriteEndpointDefs(Endpoint) ON DELETE CASCADE,
        CONSTRAINT PK_ConsumerRealtimeWriteAccess PRIMARY KEY (ConsumerId, Endpoint)
    );
END
GO

-- Xác thực hai yếu tố (2FA/TOTP) — BẮT BUỘC cho Role='admin' (xem
-- lib/twoFactor.js + routes/admin/twoFactor.js). TwoFactorSecretEncrypted mã
-- hoá bằng API_ENCRYPTION_KEY (lib/crypto.js) — KHÔNG lưu plaintext.
-- TwoFactorEnabled=0 sau khi tạo tài khoản/bị admin khác "Đặt lại 2FA" ->
-- lần đăng nhập kế tiếp bị chặn ở màn đăng ký 2FA trước khi vào được gì khác.
IF COL_LENGTH('admin.AdminUsers', 'TwoFactorSecretEncrypted') IS NULL
BEGIN
    ALTER TABLE admin.AdminUsers ADD
        TwoFactorSecretEncrypted NVARCHAR(500) NULL,
        TwoFactorEnabled         BIT           NOT NULL DEFAULT 0,
        TwoFactorEnrolledAt      DATETIME2(3)  NULL;
END
GO

-- Thu hồi phiên đăng nhập (JWT) — JWT tự chứa (self-contained), verify chữ
-- ký xong là qua, KHÔNG tự phát hiện được đổi mật khẩu/gỡ 2FA/đổi vai
-- trò/khoá tài khoản cho tới khi token tự hết hạn. requireAdminAuth()
-- (lib/adminAuth.js) so claim "iat" (issued-at) của token với
-- SessionsInvalidatedAt — token phát hành TRƯỚC lần thu hồi gần nhất bị từ
-- chối dù chữ ký còn đúng. Xem lib/sessionRevocation.js.
IF COL_LENGTH('admin.AdminUsers', 'SessionsInvalidatedAt') IS NULL
BEGIN
    ALTER TABLE admin.AdminUsers ADD SessionsInvalidatedAt DATETIME2(3) NULL;
END
GO

-- "Chỉ 1 phiên đăng nhập" (bản 10.6, theo yêu cầu người dùng) — mỗi lần
-- issueToken() phát hành phiên ĐẦY ĐỦ đều sinh 1 mã ngẫu nhiên MỚI (claim
-- "sid" trong JWT) VÀ ghi đè CurrentSessionId ở đây — requireAdminAuth() so
-- claim "sid" của token đang dùng với CurrentSessionId hiện tại: KHÁC NHAU
-- nghĩa là đã có lượt đăng nhập MỚI HƠN ở nơi khác, coi như phiên này bị
-- thu hồi (cùng cơ chế SessionsInvalidatedAt ở trên, xem
-- lib/sessionRevocation.js) — "phiên muộn hơn giữ lại, phiên cũ tự động bị
-- vô hiệu". NULL = chưa từng đăng nhập qua code có cờ này — KHÔNG ép đăng
-- xuất ngay, chỉ bắt đầu theo dõi từ lượt đăng nhập tiếp theo.
IF COL_LENGTH('admin.AdminUsers', 'CurrentSessionId') IS NULL
BEGIN
    ALTER TABLE admin.AdminUsers ADD CurrentSessionId NVARCHAR(36) NULL;
END
GO

-- "Hỏi xác nhận trước khi ghi đè phiên" (bản 10.68) — mirror rp-db/schema.sql,
-- xem chú thích đầy đủ ở đó.
IF COL_LENGTH('admin.AdminUsers', 'LastLoginAt') IS NULL
BEGIN
    ALTER TABLE admin.AdminUsers ADD LastLoginAt DATETIME2(3) NULL;
END
GO

-- Email (bản 8.94, theo yêu cầu người dùng) — trước đây admin.AdminUsers
-- KHÔNG có cột Email nào, nút "Sửa" chỉ sửa được FullName. Thêm cột (NULL,
-- không ràng buộc UNIQUE — giống app.Users ở rp-db) để trang "Sửa" sửa
-- được cả Email, KHÔNG ảnh hưởng tài khoản cũ (mặc định NULL).
IF COL_LENGTH('admin.AdminUsers', 'Email') IS NULL
BEGIN
    ALTER TABLE admin.AdminUsers ADD Email NVARCHAR(200) NULL;
END
GO

-- Mã khôi phục dùng 1 lần (10 mã/tài khoản, hash bcrypt, hiện nguyên văn cho
-- admin đúng 1 lần lúc bật 2FA) — tự cứu được khi không có admin nào khác
-- trong api-admin/ để nhờ "Đặt lại 2FA" (xem routes/admin/twoFactor.js).
IF OBJECT_ID('admin.AdminTwoFactorRecoveryCodes', 'U') IS NULL
BEGIN
    CREATE TABLE admin.AdminTwoFactorRecoveryCodes (
        Id          INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        AdminUserId INT          NOT NULL REFERENCES admin.AdminUsers(Id) ON DELETE CASCADE,
        CodeHash    CHAR(60)     NOT NULL, -- bcrypt
        UsedAt      DATETIME2(3) NULL,
        CreatedAt   DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_AdminTwoFactorRecoveryCodes_AdminUserId ON admin.AdminTwoFactorRecoveryCodes (AdminUserId);
END
GO

-- Thiết bị vân tay/Face ID đã đăng ký qua WebAuthn (bản 8.78, theo yêu cầu
-- người dùng — mirror app.UserWebAuthnCredentials bên rp-server, xem
-- rp-db/schema.sql) — THAY HẲN bước nhập mã 2FA khi dùng (không bắt gõ
-- thêm mã 6 số), KHÔNG thay thế mật khẩu — xem routes/admin/webauthn.js.
-- CredentialId là khoá công khai định danh thiết bị, PublicKeyBase64/Counter
-- dùng để XÁC THỰC chữ ký lúc đăng nhập (Counter tăng dần mỗi lần dùng —
-- phát hiện khoá bị nhân bản nếu counter không tăng, xem
-- verifyAuthenticationResponse() của @simplewebauthn/server).
IF OBJECT_ID('admin.AdminWebAuthnCredentials', 'U') IS NULL
BEGIN
    CREATE TABLE admin.AdminWebAuthnCredentials (
        Id               INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        AdminUserId      INT           NOT NULL REFERENCES admin.AdminUsers(Id) ON DELETE CASCADE,
        CredentialId     VARCHAR(400)  NOT NULL, -- base64url, do authenticator cấp
        PublicKeyBase64  NVARCHAR(800) NOT NULL,
        Counter          BIGINT        NOT NULL DEFAULT 0,
        DeviceLabel      NVARCHAR(200) NOT NULL, -- tên admin tự đặt lúc đăng ký (vd "iPhone của Đào Phan Anh")
        CreatedAt        DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        LastUsedAt       DATETIME2(3)  NULL
    );
    CREATE UNIQUE INDEX UX_AdminWebAuthnCredentials_CredentialId ON admin.AdminWebAuthnCredentials (CredentialId);
    CREATE INDEX IX_AdminWebAuthnCredentials_AdminUserId ON admin.AdminWebAuthnCredentials (AdminUserId);
END
GO

-- Chống PHÁT LẠI (replay) chữ ký HMAC — CẤP CSDL (không phải bộ nhớ tiến
-- trình) để đúng dưới PM2 cluster mode (nhiều worker Node cùng service, mỗi
-- worker bộ nhớ RIÊNG — 1 request bị chặn bắt gửi lại có thể rơi vào worker
-- KHÁC worker đã thấy chữ ký gốc, Map trong bộ nhớ 1 tiến trình sẽ KHÔNG
-- phát hiện được, xem api-server/lib/hmacAuth.js). Signature là
-- hex(HMAC-SHA256(...)) — CHAR(64) đủ; PRIMARY KEY tự là ràng buộc UNIQUE,
-- chèn trùng ném lỗi #2627/#2601 -> ứng dụng coi là "đã thấy" (replay thật).
-- ExpiresAt = hết hiệu lực cửa sổ TOLERANCE_SECONDS (5 phút) — dọn định kỳ
-- (jobs/cleanupHmacSignatures.js, chỉ instance leader) để bảng không phình.
IF OBJECT_ID('admin.HmacUsedSignatures', 'U') IS NULL
BEGIN
    CREATE TABLE admin.HmacUsedSignatures (
        Signature CHAR(64)     NOT NULL PRIMARY KEY,
        ExpiresAt DATETIME2(3) NOT NULL
    );
    CREATE INDEX IX_HmacUsedSignatures_ExpiresAt ON admin.HmacUsedSignatures(ExpiresAt);
END
GO

-- ===== Nhóm quyền (thay mô hình 2 Role cố định 'admin'/'viewer' bằng nhóm
-- quyền admin tự tạo tuỳ ý — mirror app.Roles/app.RoleMenuAccess bên
-- rp-server, xem rp-db/schema.sql; ĐỒNG BỘ CHỦ Ý với etl-db/schema.sql —
-- 2 service tự chứa code/schema riêng, không dùng chung) =====
--
-- admin.AdminUsers.Role (cột cũ ở trên) VẪN GIỮ NGUYÊN, không xoá — từ nay
-- CHỈ còn là nhãn hiển thị/lịch sử, KHÔNG còn được đọc để quyết định quyền
-- (nguồn sự thật DUY NHẤT từ đây là admin.AdminUserRoles/RoleMenuAccess, xem
-- lib/adminPermissions.js).
IF OBJECT_ID('admin.Roles', 'U') IS NULL
BEGIN
    CREATE TABLE admin.Roles (
        Id           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Code         NVARCHAR(50)  NOT NULL,
        Name         NVARCHAR(200) NOT NULL,
        IsSystemRole BIT           NOT NULL DEFAULT 0,
        CONSTRAINT UX_Roles_Code UNIQUE (Code)
    );
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại, Code còn VARCHAR — bản 11.85,
-- LỖI THẬT phát hiện qua báo cáo người dùng, cùng lớp lỗi admin.AuditLog.Module
-- bản 11.84 — "Mã" vai trò cho nhập tự do, có thể chứa chữ có dấu tiếng
-- Việt, VARCHAR cắt thành "?"). Code có CONSTRAINT UNIQUE (UX_Roles_Code)
-- — SQL Server KHÔNG cho ALTER COLUMN đổi kiểu nền khi cột đang tham gia
-- 1 UNIQUE constraint, phải DROP rồi ADD lại.
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('admin.Roles') AND name = 'Code' AND TYPE_NAME(system_type_id) = 'varchar')
BEGIN
    ALTER TABLE admin.Roles DROP CONSTRAINT UX_Roles_Code;
    ALTER TABLE admin.Roles ALTER COLUMN Code NVARCHAR(50) NOT NULL;
    ALTER TABLE admin.Roles ADD CONSTRAINT UX_Roles_Code UNIQUE (Code);
END
GO

IF OBJECT_ID('admin.AdminUserRoles', 'U') IS NULL
BEGIN
    CREATE TABLE admin.AdminUserRoles (
        AdminUserId INT NOT NULL REFERENCES admin.AdminUsers(Id) ON DELETE CASCADE,
        RoleId      INT NOT NULL REFERENCES admin.Roles(Id) ON DELETE CASCADE,
        CONSTRAINT PK_AdminUserRoles PRIMARY KEY (AdminUserId, RoleId)
    );
END
GO

-- MenuCode = 1 trong 10 trang CỐ ĐỊNH của api-admin/ (khai trong code —
-- lib/adminPermissions.js). CanEdit phân biệt "chỉ xem" (mặc định, đúng
-- vai trò `viewer` cũ — xem MỌI trang nhưng không tạo/sửa/xoá được gì) với
-- "xem + thêm/sửa/xoá".
IF OBJECT_ID('admin.RoleMenuAccess', 'U') IS NULL
BEGIN
    CREATE TABLE admin.RoleMenuAccess (
        RoleId   INT         NOT NULL REFERENCES admin.Roles(Id) ON DELETE CASCADE,
        MenuCode VARCHAR(50) NOT NULL,
        CanEdit  BIT         NOT NULL DEFAULT 0,
        CONSTRAINT PK_RoleMenuAccess PRIMARY KEY (RoleId, MenuCode)
    );
END
GO

-- Seed 2 nhóm quyền mặc định — khớp CHÍNH XÁC hành vi 2 Role cũ (không đổi
-- quyền tài khoản đang chạy khi nâng cấp) — an toàn chạy lại nhiều lần.
IF NOT EXISTS (SELECT 1 FROM admin.Roles WHERE Code = 'admin')
    INSERT INTO admin.Roles (Code, Name, IsSystemRole) VALUES ('admin', N'Admin hệ thống', 1);
IF NOT EXISTS (SELECT 1 FROM admin.Roles WHERE Code = 'viewer')
    INSERT INTO admin.Roles (Code, Name, IsSystemRole) VALUES ('viewer', N'Chỉ xem', 0);
GO

-- viewer (cũ): xem được TOÀN BỘ 10 trang, KHÔNG tạo/sửa/xoá được gì (trước
-- đây không route GET nào bị chặn với viewer — chỉ các route ghi mới đòi
-- requireAdminRole).
IF NOT EXISTS (SELECT 1 FROM admin.RoleMenuAccess rma JOIN admin.Roles r ON rma.RoleId = r.Id WHERE r.Code = 'viewer')
BEGIN
    DECLARE @viewerRoleId INT = (SELECT Id FROM admin.Roles WHERE Code = 'viewer');
    INSERT INTO admin.RoleMenuAccess (RoleId, MenuCode, CanEdit)
    SELECT @viewerRoleId, v.MenuCode, 0
    FROM (VALUES
        ('consumers'), ('data-sources'), ('realtime-endpoints'), ('realtime-write-endpoints'),
        ('report-catalog'), ('live'), ('history'), ('stats'), ('audit-log'), ('users')
    ) AS v(MenuCode);
END
GO

-- Migrate dữ liệu CŨ: mỗi tài khoản admin.AdminUsers đã có -> gán đúng nhóm
-- quyền tương ứng theo cột Role cũ (idempotent — chỉ thêm dòng CHƯA có).
INSERT INTO admin.AdminUserRoles (AdminUserId, RoleId)
SELECT u.Id, r.Id
FROM admin.AdminUsers u
JOIN admin.Roles r ON r.Code = u.Role
WHERE NOT EXISTS (SELECT 1 FROM admin.AdminUserRoles aur WHERE aur.AdminUserId = u.Id AND aur.RoleId = r.Id);
GO

-- ===== Voucher check/redeem (app quét mã HCRC Voucher Redemption gọi API
-- Server thay vì "Core API" riêng của app đó — xem
-- deploy/api/api-voucher-check-redeem.md) =====
--
-- Ghi lại MỖI lượt redeem thành công qua POST /api/v1/vouchers/redeem —
-- KHÔNG ghi gì thêm vào PMCRDRCV (bảng redeem gốc DSMART16, xem
-- hướng_dẫn_báo_cáo.md mục 13 — quyết định cũ "chỉ đổi STATUS, không tạo
-- bảng riêng" vẫn giữ nguyên PHÍA DSMART16). Bảng NÀY là của HCRC, lý do tồn
-- tại DUY NHẤT: PMCRDINF không có cột "ngày đã dùng" (chỉ có STATUS 0/1),
-- nên không cách nào biết 1 voucher chuyển sang "đã dùng" NGÀY NÀO nếu
-- không tự ghi lại — đây là nguồn DUY NHẤT cho phần "đã dùng" của báo cáo
-- voucher (bc-voucher.md khối C). Xác nhận với người dùng: hiện tại CHỈ CÓ
-- 1 kênh redeem (app này) — nếu sau này có thêm kênh khác (vd tại quầy POS,
-- ghi PMCRDRCV thật), báo cáo phải gộp thêm nguồn đó, xem ghi chú ở
-- bc-voucher.md.
IF OBJECT_ID('api.VoucherRedemptions', 'U') IS NULL
BEGIN
    CREATE TABLE api.VoucherRedemptions (
        Id         BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Barcode    VARCHAR(24)   NOT NULL,
        StkId      VARCHAR(50)   NULL,   -- STK_ID (chi nhánh) đọc từ PMCRDINF lúc redeem, có thể NULL nếu cột trống ở nguồn
        ValueAmt   DECIMAL(18,2) NULL,
        TransNum   VARCHAR(50)   NOT NULL,
        ConsumerId INT           NULL REFERENCES api.ApiConsumers(Id),
        ConfigKey  VARCHAR(50)   NULL,   -- api.VoucherSettings.ConfigKey đã redeem qua (bản 9.59 — nhiều server) — NULL cho dòng CŨ trước khi có nhiều cấu hình
        RedeemedAt DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_VoucherRedemptions_RedeemedAt ON api.VoucherRedemptions (RedeemedAt);
    CREATE INDEX IX_VoucherRedemptions_Barcode ON api.VoucherRedemptions (Barcode);
END
GO

IF COL_LENGTH('api.VoucherRedemptions', 'ConfigKey') IS NULL
BEGIN
    ALTER TABLE api.VoucherRedemptions ADD ConfigKey VARCHAR(50) NULL;
END
GO

-- DANH SÁCH cấu hình (bản 9.59, theo yêu cầu người dùng — nhiều máy chủ
-- DSMART khác nhau, vd thêm chi nhánh "Fuji", app voucher cần tự chọn gọi
-- đúng server nào) — TRƯỚC ĐÂY chỉ 1 dòng DUY NHẤT (Id=1, CHECK (Id=1)).
-- ConfigKey là mã NGẮN admin tự đặt (vd 'default', 'fuji'), dùng THẲNG trên
-- URL (POST /api/v1/vouchers/:configKey/redeem — xem routes/v1/vouchers.js)
-- — cùng kiểu khoá chuỗi như api.RealtimeEndpointDefs.Endpoint ở trên, KHÔNG
-- dùng Id số để URL dễ đọc/dễ đối chiếu với tài liệu gửi đối tác. ConfigKey
-- = 'default' LUÔN tồn tại (seed bên dưới) — route KHÔNG có :configKey
-- (POST /vouchers/redeem — hành vi CŨ, đối tác hiện tại không cần đổi gì)
-- LUÔN trỏ vào đúng dòng này, code còn chặn CỨNG không cho xoá dòng
-- 'default' (xem routes/admin/voucherSettings.js). Bảng/cột PMCRDINF vẫn CỐ
-- ĐỊNH trong code — ở đây CHỈ chọn "Nguồn dữ liệu" (api.DataSources) nào
-- trỏ đúng server DSMART16 cho TỪNG cấu hình.
IF OBJECT_ID('api.VoucherSettings', 'U') IS NOT NULL AND COL_LENGTH('api.VoucherSettings', 'ConfigKey') IS NULL
BEGIN
    EXEC sp_rename 'api.VoucherSettings', 'VoucherSettings_Old_9_59';
END
GO

IF OBJECT_ID('api.VoucherSettings', 'U') IS NULL
BEGIN
    CREATE TABLE api.VoucherSettings (
        ConfigKey    VARCHAR(50)   NOT NULL PRIMARY KEY,
        Name         NVARCHAR(200) NOT NULL,
        DataSourceId INT           NULL REFERENCES api.DataSources(Id),
        CreatedAt    DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- Chuyển DỮ LIỆU CŨ (nếu có, bảng vừa đổi tên ở trên) sang đúng dòng
-- 'default' của cấu trúc mới, rồi xoá bảng tạm — giữ NGUYÊN Nguồn dữ liệu
-- đối tác hiện tại đang dùng, không gián đoạn redeem sau khi deploy.
IF OBJECT_ID('api.VoucherSettings_Old_9_59', 'U') IS NOT NULL
BEGIN
    INSERT INTO api.VoucherSettings (ConfigKey, Name, DataSourceId)
    SELECT 'default', N'Mặc định', old.DataSourceId
    FROM api.VoucherSettings_Old_9_59 old
    WHERE old.Id = 1 AND NOT EXISTS (SELECT 1 FROM api.VoucherSettings WHERE ConfigKey = 'default');
    DROP TABLE api.VoucherSettings_Old_9_59;
END
GO

-- Cài đặt LẦN ĐẦU (chưa từng có dữ liệu cũ) — vẫn cần sẵn 1 dòng 'default'
-- để admin có ngay 1 dòng sửa (chọn Nguồn dữ liệu) thay vì phải tự "Tạo mới"
-- trước, giữ đúng trải nghiệm "1 cấu hình sẵn có" như bản cũ.
IF NOT EXISTS (SELECT 1 FROM api.VoucherSettings WHERE ConfigKey = 'default')
BEGIN
    INSERT INTO api.VoucherSettings (ConfigKey, Name, DataSourceId) VALUES ('default', N'Mặc định', NULL);
END
GO

-- Đối tác nào được gọi CẤU HÌNH VOUCHER nào ngoài 'default' — CÙNG khuôn
-- api.ConsumerRealtimeAccess. ConfigKey='default' KHÔNG cần dòng ở đây (vẫn
-- gọi được chỉ cần có scope voucherCheck/voucherRedeem, giữ ĐÚNG hành vi cũ,
-- không phải migrate quyền cho đối tác hiện tại) — bảng này CHỈ chặn các
-- ConfigKey MỚI (vd 'fuji'): đối tác phải được gán rõ ràng mới gọi được,
-- tránh đối tác A vô tình redeem nhầm sang server của đối tác B (xem
-- routes/v1/vouchers.js).
IF OBJECT_ID('api.ConsumerVoucherAccess', 'U') IS NULL
BEGIN
    CREATE TABLE api.ConsumerVoucherAccess (
        ConsumerId INT         NOT NULL REFERENCES api.ApiConsumers(Id) ON DELETE CASCADE,
        ConfigKey  VARCHAR(50) NOT NULL REFERENCES api.VoucherSettings(ConfigKey) ON DELETE CASCADE,
        CONSTRAINT PK_ConsumerVoucherAccess PRIMARY KEY (ConsumerId, ConfigKey)
    );
END
GO

-- "Trạng thái kết nối" (bản 8.57, theo yêu cầu người dùng) — mirror ĐÚNG
-- etl.DataSourceConnectionStatus (xem etl-db/schema.sql), áp dụng cho
-- api.DataSources. MenuCode 'connection-status' CHƯA gán sẵn cho vai trò
-- nào — admin tự gán qua trang "Vai trò" (MENU_CATALOG, routes/admin/roles.js).
IF OBJECT_ID('api.DataSourceConnectionStatus', 'U') IS NULL
BEGIN
    CREATE TABLE api.DataSourceConnectionStatus (
        DataSourceId  INT           NOT NULL PRIMARY KEY REFERENCES api.DataSources(Id) ON DELETE CASCADE,
        IsConnected   BIT           NOT NULL,
        ErrorMessage  NVARCHAR(500) NULL,
        LastCheckedAt DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO
