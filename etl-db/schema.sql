/* etl-db/schema.sql — Cấu trúc bảng CSDL HCRC_ETL: tài khoản quản trị ETL
   (admin.AdminUsers), nguồn dữ liệu (etl.DataSources), cấu hình đồng bộ
   (etl.SyncJobs), trạng thái + nhật ký đồng bộ (etl.SyncState/etl.SyncLog).
   TÁCH RIÊNG hoàn toàn khỏi HCRC_RP và HCRC_API — xem tài liệu kiến trúc
   "Quản Trị ETL HCRC". etl.SyncState/etl.SyncLog CHUYỂN từ dwh/schema.sql
   sang đây (đó là trạng thái vận hành ETL, không phải dữ liệu báo cáo) —
   dwh/schema.sql giờ chỉ còn dwh.ReportFacts. Giả định CSDL HCRC_ETL đã
   được tạo sẵn — script này chỉ tạo schema + bảng bên trong, KHÔNG tạo CSDL
   mới. An toàn chạy lại nhiều lần. */

IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = 'admin')
BEGIN
    EXEC('CREATE SCHEMA admin');
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = 'etl')
BEGIN
    EXEC('CREATE SCHEMA etl');
END
GO

-- Tài khoản quản trị etl-admin/. 3 giá trị Role: 'admin' (CRUD nguồn + job
-- đồng bộ, đổi tài khoản), 'viewer' (chỉ xem Dashboard/Log), và
-- 'target_importer' (CHỈ trang "Nhập chỉ tiêu" — xem
-- routes/admin/salesTargets.js, dùng tài khoản CSDL RIÊNG hẹp hơn cả
-- etl_writer, xem dwh/grants.sql — không thấy/sửa được DataSources hay
-- SyncJobs, tách biệt khỏi hạ tầng ETL thật) — cùng mô hình gọn đã dùng cho
-- api-admin, không cần cây menu như HCRC_RP.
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

-- Nhật ký THAO TÁC (ai làm gì) — khác etl.SyncLog (log CHẠY JOB tự động).
-- Ghi qua lib/auditLog.js, gắn ở mọi route sửa dữ liệu trên etl-admin/ +
-- đăng nhập (thành công lẫn thất bại). Cùng khuôn với app.AuditLog bên
-- rp-server (rp-db/schema.sql) — cố ý lặp lại, không dùng chung bảng/service
-- (mỗi hệ thống tự viết vào CSDL riêng của mình, xem etl/lib/auditLog.js).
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
-- Rất nhiều module khác cũng dùng tiếng Việt có dấu làm giá trị Module
-- ("Chiến dịch khuyến mãi", "Phân quyền"...) — cùng bị lỗi này, chỉ là
-- "Đăng nhập" dễ thấy nhất vì ai cũng gặp. ActionType KHÔNG đổi (luôn chữ
-- hoa không dấu + gạch dưới, vd "DANG_NHAP" — an toàn với VARCHAR).
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('admin.AuditLog') AND name = 'Module' AND TYPE_NAME(system_type_id) = 'varchar')
BEGIN
    ALTER TABLE admin.AuditLog ALTER COLUMN Module NVARCHAR(50) NOT NULL;
END
GO

-- Máy chủ/CSDL nguồn — thay cho các biến SRC_*_... trong .env cũ.
-- PasswordEncrypted mã hoá bằng ETL_ENCRYPTION_KEY (AES-256-GCM, xem
-- etl/lib/crypto.js) — khoá RIÊNG của ETL, không dùng chung với Report/API
-- Server. Engine quyết định adapter nào xử lý nguồn này (xem etl/lib/dbAdapters/)
-- — 'mysql' dùng chung cho cả MySQL và MariaDB (cùng driver, cùng adapter).
IF OBJECT_ID('etl.DataSources', 'U') IS NULL
BEGIN
    CREATE TABLE etl.DataSources (
        Id                INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name              NVARCHAR(200) NOT NULL,
        Engine            VARCHAR(20)   NOT NULL DEFAULT 'mssql', -- 'mssql' | 'mysql'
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

-- Một job = một bảng nguồn đồng bộ vào dwh.ReportFacts (Type='table',
-- KHÔNG cần code — chọn qua duyệt schema thật, xem etl/lib/schemaBrowser.js),
-- HOẶC một connector viết tay trong etl/sources/ (Type='custom' — chỉ tham
-- chiếu bằng CustomConnectorKey, không tự sinh câu SQL).
--
-- Bảng liên kết (Join*) TUỲ CHỌN — tối đa 1, bắt buộc CÙNG DataSourceId (SQL
-- Server/MySQL không nối xuyên máy chủ trong 1 câu lệnh). NULL = không nối.
IF OBJECT_ID('etl.SyncJobs', 'U') IS NULL
BEGIN
    CREATE TABLE etl.SyncJobs (
        Id                         INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name                       NVARCHAR(200) NOT NULL,
        Type                       VARCHAR(10)   NOT NULL,   -- 'table' | 'custom' | 'push' (xem DestinationDataSourceId bên dưới + etl/jobs/pushCsPointSync.js)
        DataSourceId               INT           NOT NULL REFERENCES etl.DataSources(Id),

        SourceSchema               NVARCHAR(100) NULL,
        SourceTable                NVARCHAR(100) NULL,
        KeyColumn                  NVARCHAR(100) NULL,       -- -> EntityCode
        DateColumn                 NVARCHAR(100) NULL,       -- -> EventDate
        UpdatedAtColumn            NVARCHAR(100) NULL,       -- watermark đồng bộ tăng dần
        DimensionColumnsJson       NVARCHAR(MAX) NULL,       -- mảng tên cột (bảng chính) -> Dimensions
        MeasureColumnsJson         NVARCHAR(MAX) NULL,       -- mảng tên cột -> Measures

        JoinSchema                 NVARCHAR(100) NULL,
        JoinTable                  NVARCHAR(100) NULL,
        JoinType                   VARCHAR(5)    NULL,       -- 'LEFT' | 'INNER'
        MainJoinColumn             NVARCHAR(100) NULL,
        LookupJoinColumn           NVARCHAR(100) NULL,
        LookupDimensionColumnsJson NVARCHAR(MAX) NULL,       -- mảng tên cột (bảng liên kết) -> Dimensions

        CustomConnectorKey         VARCHAR(50)   NULL,       -- khớp source.key trong etl/sources/ nếu Type='custom'

        TargetDomain               VARCHAR(50)   NOT NULL,   -- dwh.ReportFacts.Domain
        CronExpression             VARCHAR(50)   NOT NULL DEFAULT '*/15 * * * *',
        -- Số NGÀY quét lại thêm mỗi lượt chạy, TÍNH LÙI từ ngày watermark
        -- hiện tại (bản 10.33, theo yêu cầu người dùng — phát hiện thật
        -- 28-29/10/2026: STRANS.SURPLUS của 1 ngày ĐÃ ĐÓNG vẫn tiếp tục bị
        -- DSMART điều chỉnh sau đó, nhưng job chỉ quét lại ĐÚNG ngày
        -- watermark hiện tại — ngày cũ bị "đóng băng" vĩnh viễn ngay khi
        -- watermark nhảy sang ngày mới, dù dữ liệu gốc vẫn còn đổi). 0 (mặc
        -- định, tương thích ngược) = hành vi CŨ, chỉ quét đúng ngày watermark.
        -- KHÔNG ảnh hưởng watermark LƯU LẠI (vẫn tiến bình thường theo
        -- updatedCol lớn nhất của dòng đã quét) — chỉ MỞ RỘNG biên dưới của
        -- câu quét, xem etl/lib/tableSyncEngine.js:extractTable().
        RescanLookbackDays         INT           NOT NULL DEFAULT 0,
        IsActive                   BIT           NOT NULL DEFAULT 1,
        -- TẮT mặc định — dwh.ReportFacts vẫn ghi đè (1 dòng/thực thể) y hệt
        -- trước đây. BẬT khi domain này cần giữ lịch sử nhiều ngày (vd báo
        -- cáo cần so cùng kỳ năm trước) — mỗi EventDate khác nhau tự nhiên
        -- thành 1 dòng riêng, không bị ngày sau ghi đè. Xem etl/lib/upsert.js
        -- + dwh/schema.sql (mục nâng cấp khoá UNIQUE dwh.ReportFacts).
        KeepHistory                BIT           NOT NULL DEFAULT 0,
        -- TẮT mặc định (bản 11.81, LỖI THẬT phát hiện trên production —
        -- job "PMH - Trạng thái mã hàng theo kho - Live" chỉ ra đúng 2/97
        -- kho dù không báo lỗi lần nào). Nguyên nhân gốc:
        -- requestTimeoutFor() (jobs/runSync.js) chỉ cấp timeout DÀI (10
        -- phút) cho lượt chạy ĐẦU TIÊN (watermark cách hiện tại > 365
        -- ngày) — MỌI lượt SAU đều chỉ có 90 giây, giả định đúng cho job
        -- "incremental" thông thường (mỗi lượt chỉ vài dòng mới). Job NÀY
        -- (và các domain "snapshot" tương tự — DateColumn/UpdatedAtColumn
        -- = ngày HIỆN TẠI cho MỌI dòng, vd CAST(GETDATE() AS DATE)) KHÔNG
        -- BAO GIỜ thực sự "incremental" — MỖI lượt chạy đều phải quét lại
        -- TOÀN BỘ VIEW nguồn (ở đây 841.671 dòng, 2 lần OUTER APPLY/dòng,
        -- RẤT nặng) vì watermark luôn = "hôm nay", không bao giờ vượt quá
        -- 365 ngày để được coi là "lượt đầu". 90 giây không đủ cho 1 lượt
        -- quét đầy đủ — job bị dừng ngang (lỗi mạng/timeout được xử lý
        -- như transient, thử lại rồi vẫn timeout) sau khi chỉ kịp ghi vài
        -- lô đầu (2 kho đầu theo thứ tự ORDER BY), KHÔNG BAO GIỜ tiến xa
        -- hơn vì mỗi lượt chạy mới lại bắt đầu lại offset=0 quét full. BẬT
        -- cờ này cho job nào biết trước luôn cần timeout DÀI (snapshot,
        -- không có watermark thật) — xem requestTimeoutFor() ở
        -- jobs/runSync.js.
        ForceLongTimeout           BIT           NOT NULL DEFAULT 0,
        -- Số NGÀY mỗi "khung" quét (bản mới — SỬA LỖI THẬT, sự cố job "Doanh
        -- thu theo Mã hàng-Ngành hàng - Lịch sử (DSMART16_EOM)" đứng yên
        -- NHIỀU NGÀY ở watermark 2020-04-02, xác nhận qua log thật: 3 lượt
        -- chạy liên tiếp — cron 03:05, 07:30, "Chạy thử" tay 08:31 — ĐỀU gặp
        -- lỗi mạng (ECONNRESET/"Connection is closed") TRƯỚC KHI xong dù 1 lô
        -- 5000 dòng, dù đã có cột LastOffset/LastOffsetWindowStart (bản
        -- trước) lưu lại tiến độ GIỮA các lượt chạy — vì KHÔNG lượt nào có
        -- tiến độ nào để lưu lại. Nguyên nhân thật: extractTable() (xem
        -- etl/lib/tableSyncEngine.js) build "WHERE updatedCol >= scanFrom"
        -- KHÔNG GIỚI HẠN TRÊN — trên VIEW "Lịch sử" (gộp UNION ALL ~93 bảng
        -- lưu trữ theo tháng, không index hỗ trợ ORDER BY/OFFSET), SQL
        -- Server phải SẮP XẾP TOÀN BỘ phần còn lại của lịch sử (có thể hàng
        -- chục triệu dòng) cho MỖI lô, bất kể OFFSET nhỏ/lớn — quá nặng để
        -- hoàn thành dù 1 lô trước khi kết nối bị cắt.
        --
        -- 0 (mặc định, TƯƠNG THÍCH NGƯỢC HOÀN TOÀN) = hành vi CŨ, không giới
        -- hạn trên — KHÔNG đổi gì cho mọi job khác (kể cả job "Lịch sử" của
        -- domain khác chưa gặp sự cố này). > 0 = jobs/runSync.js:runTableJob()
        -- chia việc quét thành nhiều "khung" liên tiếp, mỗi khung chỉ quét
        -- đúng N ngày (scanFrom tới scanFrom+N ngày) rồi mới tiến sang khung
        -- kế — giảm mạnh số dòng phải SẮP XẾP mỗi câu truy vấn (vẫn phải quét
        -- đủ ~93 bảng do UNION ALL không có cách lọc bảng theo tên/khoảng
        -- ngày bằng CHECK CONSTRAINT, nhưng KHÔNG còn phải sắp toàn bộ phần
        -- còn lại của lịch sử). Tái dùng NGUYÊN cơ chế lưu/tiếp tục offset đã
        -- có (etl.SyncState.LastOffset/LastOffsetWindowStart) — mỗi khung
        -- coi là 1 "cửa sổ" riêng, lưu/tiếp tục đúng như trước, chỉ khác là
        -- khung tiếp theo có GIỚI HẠN TRÊN hẹp hơn "vô hạn".
        ChunkWindowDays            INT           NOT NULL DEFAULT 0,
        -- ExcludeCurrentMonth (bản mới) — CHỈ bật cho job "Lịch sử
        -- (DSMART16_EOM)" (RescanLookbackDays>0, mirror dữ liệu từ CSDL
        -- LƯU TRỮ/ARCHIVE). 0 (mặc định) = hành vi CŨ, không đổi gì.
        --
        -- LÝ DO (LỖI THẬT phát hiện qua đối chiếu số liệu thật — báo cáo
        -- "Doanh thu theo ngành hàng (LDTD)" 01-08/12/2026 chỉ ra
        -- 14.957.557.929đ, TRONG KHI "Báo cáo nhanh doanh thu" (domain
        -- khác, cùng kỳ) ra 16.305.213.071đ — lệch ~1,35 tỷ): domain có
        -- CẢ job "Live" lẫn job "Lịch sử (DSMART16_EOM)" cùng ghi (xem
        -- etl.DataSources — Lịch sử trỏ CSDL DSMART16_EOM, Live trỏ
        -- DSMART16) — mọi nơi ĐỌC dữ liệu (lib/reportEngine.js,
        -- lib/compositeReportRunner.js, lib/reportFactsHelpers.js...) khử
        -- trùng (EntityCode,EventDate) bằng cách giữ dòng SyncedAt MỚI
        -- NHẤT (coi 2 nguồn "số liệu gần như nhau" — ĐÚNG với THÁNG ĐÃ
        -- ĐÓNG SỔ, vì Lịch sử là bản sửa đúng sau khi đóng sổ). Job
        -- "Lịch sử" có RescanLookbackDays>0 QUÉT LẠI N ngày gần nhất MỖI
        -- ĐÊM (kể cả ngày thuộc THÁNG ĐANG MỞ) — SyncedAt của nó LUÔN mới
        -- hơn job Live (chỉ ghi 1 lần khi watermark đi qua, KHÔNG tự quét
        -- lại — xem cột RescanLookbackDays của job Live, mirror sự cố
        -- này cùng bản) — nên bị CHỌN NHẦM, dù CSDL DSMART16_EOM cho
        -- THÁNG CHƯA ĐÓNG SỔ CHƯA CHẮC đã mirror đầy đủ từ DSMART16 (xác
        -- nhận qua SQL thật: thiếu đúng ~1,35 tỷ cho 3 ngày đầu tháng
        -- 12/2026 lúc CSDL DSMART16 đã có đủ).
        --
        -- SỬA (cách tiếp cận GỐC RỄ, KHÔNG sửa từng nơi ĐỌC — tránh rủi
        -- ro bỏ sót 1 trong hơn 6 hàm/file đang đọc dwh.ReportFacts theo
        -- cách riêng): job "Lịch sử" BẬT cờ này sẽ KHÔNG BAO GIỜ ghi dữ
        -- liệu cho ngày thuộc THÁNG HIỆN TẠI (chặn trên ở
        -- lib/tableSyncEngine.js:startOfCurrentMonthUTC(), áp dụng ở
        -- jobs/runSync.js:runTableJob()) — không còn 2 nguồn CHỒNG LẤN
        -- THẬT cho tháng đang mở, nên mọi nơi đọc ở trên tự động đúng mà
        -- KHÔNG cần sửa gì. Tháng đã đóng sổ (trước tháng hiện tại) GIỮ
        -- NGUYÊN hành vi cũ — Lịch sử vẫn tự do rescan/sửa lại như trước.
        --
        -- LƯU Ý (theo người dùng xác nhận — "Thường sẽ chốt sổ từ mùng 6
        -- đến mùng 10 hàng tháng") — "tháng hiện tại" ở đây KHÔNG LUÔN
        -- LUÔN là lịch dương mùng 1: lib/tableSyncEngine.js:
        -- startOfCurrentMonthUTC() CÓ THỂ lùi thêm 1 tháng trong khoảng
        -- mùng 1-10 (tháng NGAY TRƯỚC coi như CHƯA CHẮC đóng sổ xong, chỉ
        -- tính là "đã đóng" từ mùng 11 trở đi) — NHƯNG CHỈ khi job này
        -- CÓ bật thêm cột `StrictClosingLag` (bản 12.44, xem chú thích
        -- đầy đủ ở định nghĩa cột đó NGAY DƯỚI ĐÂY) — mặc định (cột đó
        -- =0) KHÔNG còn lùi thêm nữa, "tháng hiện tại" là ĐÚNG lịch dương
        -- mùng 1 như tên gọi. Xem chú thích đầy đủ ở hàm
        -- startOfCurrentMonthUTC().
        ExcludeCurrentMonth         BIT           NOT NULL DEFAULT 0,
        -- StrictClosingLag (bản 12.44, theo yêu cầu người dùng) — CHỈ có ý
        -- nghĩa khi ExcludeCurrentMonth=1 (job "Lịch sử"). 0 (mặc định) =
        -- startOfCurrentMonthUTC() BỎ QUA độ trễ an toàn mùng 6-10 ở trên,
        -- luôn trả về ĐÚNG đầu THÁNG HIỆN TẠI — job được đọc lại THÁNG VỪA
        -- ĐÓNG (tháng trước) NGAY TỪ MÙNG 1, không cần đợi tới mùng 11 (an
        -- toàn gốc "không đọc tháng ĐANG MỞ" của ExcludeCurrentMonth VẪN
        -- giữ nguyên, không đổi). 1 = áp dụng ĐÚNG độ trễ mùng 6-10 như
        -- trước (lùi thêm 1 tháng trong khoảng mùng 1-10).
        --
        -- LÝ DO: phát hiện qua domain MỚI `donhang_sku_caogiatri` (báo cáo
        -- "Theo dõi doanh thu MTD theo kế hoạch", khối B2B trong lẻ) —
        -- job "Lịch sử" của domain này mới tạo, CHƯA từng có dữ liệu tháng
        -- trước từ TRƯỚC khi bản 12.42 triển khai (khác các domain cũ đã
        -- tự tích luỹ dần qua nhiều tháng) — độ trễ mùng 6-10 khiến cột
        -- "% so cùng M-1" trống HẲN đúng 10 ngày đầu mỗi tháng, người dùng
        -- xác nhận "như này là bị miss báo cáo 10 ngày". Người dùng yêu
        -- cầu: CHỈ giữ độ trễ mùng 6-10 cho ĐÚNG 4 domain "Doanh thu cuối
        -- ngày" (doanhthu_chinhanh/giaodich_chinhanh/2 domain Thành viên —
        -- báo cáo đó chủ yếu so Y-1, không gấp cần M-1, và ĐÂY ĐÚNG LÀ 4
        -- domain từng xảy ra sự cố thật DSMART16_EOM chưa dọn xong khiến
        -- cần độ trễ này) — MỌI domain khác (so M-1/tuần trước-tuần sau)
        -- để StrictClosingLag=0, đọc lại tháng/tuần vừa đóng ngay mùng 1.
        -- Xem chú thích đầy đủ ở lib/tableSyncEngine.js:startOfCurrentMonthUTC().
        -- Bản 14.97: domain để 0 mà đã có đủ số Live của tháng trước thì vẫn chờ qua mùng 10, xem historyCap() cùng file.
        StrictClosingLag           BIT           NOT NULL DEFAULT 0,
        CreatedAt                  DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại nhưng thiếu cột KeepHistory) — an
-- toàn chạy lại nhiều lần.
IF COL_LENGTH('etl.SyncJobs', 'KeepHistory') IS NULL
BEGIN
    ALTER TABLE etl.SyncJobs ADD KeepHistory BIT NOT NULL DEFAULT 0;
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại nhưng thiếu cột ForceLongTimeout,
-- bản 11.81) — an toàn chạy lại nhiều lần, DEFAULT 0 giữ nguyên hành vi cũ
-- cho mọi job đã có sẵn (chỉ job nào admin/seed script chủ động bật mới bị
-- ảnh hưởng).
IF COL_LENGTH('etl.SyncJobs', 'ForceLongTimeout') IS NULL
BEGIN
    ALTER TABLE etl.SyncJobs ADD ForceLongTimeout BIT NOT NULL DEFAULT 0;
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại nhưng thiếu cột
-- ForceSinglePassExtract, bản 11.95) — an toàn chạy lại nhiều lần,
-- DEFAULT 0 giữ nguyên hành vi cũ cho mọi job đã có sẵn (chỉ job nào
-- admin/seed script chủ động bật mới bị ảnh hưởng).
--
-- LÝ DO (LỖI THẬT production — báo cáo "Trạng thái mã hàng theo kho"
-- (pmh_trangthai_makho) lên rất chậm, chỉ 5/97 kho sau thời gian dài, dù
-- ForceLongTimeout (bản 11.81) ĐÃ đúng — ForceLongTimeout chỉ giải quyết
-- việc job KHÔNG BỊ TIMEOUT giữa chừng, KHÔNG giải quyết việc TỪNG LÔ
-- CÀNG VỀ SAU CÀNG CHẬM): job đọc theo lô bằng `OFFSET ... FETCH NEXT`
-- (xem lib/dbAdapters/mssql.js, lib/tableSyncEngine.js) — cú pháp này ĐÒI
-- HỎI SQL Server sắp xếp TOÀN BỘ kết quả theo ORDER BY TRƯỚC KHI bỏ qua
-- (OFFSET) để lấy đúng lô kế tiếp, và vì mỗi lô là 1 câu SELECT RIÊNG
-- (không có cursor giữ trạng thái giữa 2 lượt gọi), SQL Server phải LÀM
-- LẠI TOÀN BỘ việc sắp xếp đó MỖI LÔ. Với domain "snapshot" (DateColumn/
-- UpdatedAtColumn = ngày HIỆN TẠI cho MỌI dòng — watermark không bao giờ
-- lọc bớt được dòng nào giữa các lô) + khoá sắp xếp là BIỂU THỨC TÍNH RA
-- từ VIEW (không có index hỗ trợ, vd `MaThucThe = STK_ID + '_' + SKU_ID`
-- ở VIEW pmh_trangthai_makho) + VIEW nặng (2 OUTER APPLY/dòng) — tổng chi
-- phí ETL ≈ (số lô) × (chi phí quét+sắp toàn bộ 1 lần), có thể chậm hơn
-- hàng trăm lần so với 1 câu SELECT KHÔNG phân lô (đúng như người dùng
-- phản ánh: tra trực tiếp theo SKU thì nhanh, ETL thì bò rất chậm).
--
-- Job nào BẬT `ForceSinglePassExtract` sẽ đọc dữ liệu nguồn 1 LẦN DUY
-- NHẤT (KHÔNG OFFSET/FETCH — SQL Server chỉ sắp xếp 1 lần), rồi mới chia
-- nhỏ ở phía Node để ghi vào dwh.ReportFacts theo từng lô như cũ (xem
-- runTableJob() ở jobs/runSync.js) — KHÔNG đổi cách ghi/lưu watermark.
-- Đánh đổi: toàn bộ kết quả nằm tạm trong bộ nhớ Node 1 lúc trước khi ghi
-- — CHỈ bật cho job biết trước tổng số dòng ở mức vừa phải (hàng trăm
-- nghìn, không phải hàng chục triệu — job "Lịch sử" KHÔNG dùng cờ này).
IF COL_LENGTH('etl.SyncJobs', 'ForceSinglePassExtract') IS NULL
BEGIN
    ALTER TABLE etl.SyncJobs ADD ForceSinglePassExtract BIT NOT NULL DEFAULT 0;
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại nhưng thiếu cột RescanLookbackDays,
-- bản 10.33) — an toàn chạy lại nhiều lần, DEFAULT 0 giữ nguyên hành vi cũ
-- cho mọi job đã có sẵn.
IF COL_LENGTH('etl.SyncJobs', 'RescanLookbackDays') IS NULL
BEGIN
    ALTER TABLE etl.SyncJobs ADD RescanLookbackDays INT NOT NULL DEFAULT 0;
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại nhưng thiếu cột ChunkWindowDays,
-- bản mới) — an toàn chạy lại nhiều lần, DEFAULT 0 giữ nguyên hành vi cũ
-- (không giới hạn trên) cho mọi job đã có sẵn — chỉ job nào admin/seed
-- script chủ động đặt > 0 mới bị ảnh hưởng. Xem chú thích đầy đủ ở định
-- nghĩa cột trong CREATE TABLE etl.SyncJobs phía trên.
IF COL_LENGTH('etl.SyncJobs', 'ChunkWindowDays') IS NULL
BEGIN
    ALTER TABLE etl.SyncJobs ADD ChunkWindowDays INT NOT NULL DEFAULT 0;
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại nhưng thiếu cột
-- ExcludeCurrentMonth, bản mới) — an toàn chạy lại nhiều lần, DEFAULT 0
-- giữ nguyên hành vi cũ cho mọi job đã có sẵn — chỉ job nào admin/seed
-- script chủ động đặt = 1 mới bị ảnh hưởng. Xem chú thích đầy đủ ở định
-- nghĩa cột trong CREATE TABLE etl.SyncJobs phía trên.
IF COL_LENGTH('etl.SyncJobs', 'ExcludeCurrentMonth') IS NULL
BEGIN
    ALTER TABLE etl.SyncJobs ADD ExcludeCurrentMonth BIT NOT NULL DEFAULT 0;
END
GO

-- Nâng cấp từ bản trước (bảng đã tồn tại nhưng thiếu cột
-- StrictClosingLag, bản 12.44) — an toàn chạy lại nhiều lần, DEFAULT 0
-- giữ nguyên hành vi "bỏ qua độ trễ mùng 6-10" cho mọi job đã có sẵn —
-- chỉ job nào admin/seed script chủ động đặt = 1 (4 domain "Doanh thu
-- cuối ngày") mới áp dụng lại đúng độ trễ cũ. Xem chú thích đầy đủ ở
-- định nghĩa cột trong CREATE TABLE etl.SyncJobs phía trên.
IF COL_LENGTH('etl.SyncJobs', 'StrictClosingLag') IS NULL
BEGIN
    ALTER TABLE etl.SyncJobs ADD StrictClosingLag BIT NOT NULL DEFAULT 0;
END
GO

-- ĐÃ NGỪNG DÙNG (từ bản gỡ tính năng "Ánh xạ mã chi nhánh" — xem VERSION.md)
-- — etl/jobs/runSync.js/etl/lib/tableSyncEngine.js KHÔNG còn đọc cột này
-- nữa, EntityCode luôn giữ nguyên mã gốc từ nguồn. Giữ lại cột (không ALTER
-- DROP) chỉ để không phải đụng dữ liệu cũ trên các bản cài đã chạy trước
-- đây — an toàn để bỏ qua/NULL hoá, không ảnh hưởng gì tới đồng bộ.
IF COL_LENGTH('etl.SyncJobs', 'BranchCodeMapType') IS NULL
BEGIN
    ALTER TABLE etl.SyncJobs ADD BranchCodeMapType VARCHAR(50) NULL;
END
GO

-- ĐÃ NGỪNG DÙNG (từ bản gỡ tính năng "Ánh xạ mã chi nhánh" — xem VERSION.md)
-- — không còn route/UI/code nào đọc hoặc ghi bảng này nữa (thay bằng
-- etl.DiemStkMapping bên dưới, áp dụng ở TẦNG BÁO CÁO thay vì lúc đồng bộ).
-- Giữ lại bảng (không DROP) chỉ để không mất dữ liệu lịch sử trên các bản
-- cài đã dùng tính năng này trước đây — an toàn để trống, không cần dọn.
--
-- (Lịch sử: từng dùng để quy đổi 1 chi nhánh có NHIỀU mã khác nhau tuỳ bảng
-- nguồn — vd DSMART16: bảng doanh thu/tồn kho dùng STK_ID, bảng giao dịch
-- dùng BU_ID — về cùng 1 EntityCode chuẩn trước khi ghi dwh.ReportFacts. Bị
-- bỏ vì chỉ giữ được ĐÚNG 1 mã chuẩn/mã gốc, không phân biệt được theo thời
-- điểm — sai khi 1 chi nhánh đổi mã kho theo thời gian.)
IF OBJECT_ID('etl.BranchCodeMap', 'U') IS NULL
BEGIN
    CREATE TABLE etl.BranchCodeMap (
        Id          INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
        LoaiMaKhac  VARCHAR(50)   NOT NULL,
        MaKhac      NVARCHAR(50)  NOT NULL,
        MaChuan     NVARCHAR(100) NOT NULL,
        TenSieuThi  NVARCHAR(200) NULL,
        TrangThai   VARCHAR(20)   NULL,
        ImportedAt  DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy  NVARCHAR(50)  NULL,
        CONSTRAINT UX_BranchCodeMap_Loai_MaKhac UNIQUE (LoaiMaKhac, MaKhac)
    );
END
GO

-- Ánh xạ "mã Điểm" (BU_ID, dùng NGUYÊN VẸN trong file chỉ tiêu LDTD/HCRC —
-- KHÔNG đổi gì file chỉ tiêu) sang 1 hoặc NHIỀU mã kho STK_ID thật trong
-- dwh.ReportFacts — khác hẳn etl.BranchCodeMap ở trên (1 mã gốc <-> ĐÚNG 1
-- mã chuẩn): 1 mã Điểm có thể gộp NHIỀU kho STK_ID (kho là khái niệm ẢO
-- trong phần mềm, không phải vật lý — 1 siêu thị vẫn CHỈ 1 diện tích), và
-- tập kho DÙNG ĐỂ TÍNH THAY ĐỔI THEO KỲ: "MaStkCu" cho kỳ QUÁ KHỨ/cùng kỳ
-- năm trước, "MaStkMoi" cho kỳ HIỆN TẠI — do mã kho có thể đổi theo thời
-- gian trong lúc mã Điểm (BU_ID) không đổi (rp-server/lib/compositeReportRunner.js
-- dùng đúng tập nào theo dateOffsetYears của từng khối, xem
-- lib/diemStkMapping.js phía rp-server). NHIỀU mã trong 1 ô, cách nhau dấu
-- phẩy (KHÔNG dấu cách) — theo đúng yêu cầu người dùng để dễ khai/dễ đọc
-- trong Excel hơn là tách nhiều dòng.
--
-- MaStkCu/MaStkMoi CÓ THỂ để trống (siêu thị mới mở chưa từng có kho cũ,
-- hoặc đã đóng không còn kho mới) — rp-server coi là "không có dữ liệu" cho
-- đúng kỳ đó, KHÔNG báo lỗi/không hiện số 0.
--
-- RÀNG BUỘC NGHIỆP VỤ (đã xác nhận với người dùng): 1 mã STK_ID chỉ thuộc
-- ĐÚNG 1 mã Điểm — vì mã Điểm SINH RA mã STK_ID nên về lý thuyết KHÔNG BAO
-- GIỜ trùng giữa 2 mã Điểm khác nhau — ràng buộc này không diễn tả được
-- bằng UNIQUE CONSTRAINT thường (giá trị nằm trong chuỗi cách-nhau-dấu-phẩy),
-- nên etl/lib/diemStkMappingImport.js tự kiểm tra và CHẶN HẲN (từ chối toàn
-- bộ file, không nhập phần nào) nếu phát hiện trùng — xem chú thích ở đó.
IF OBJECT_ID('etl.DiemStkMapping', 'U') IS NULL
BEGIN
    CREATE TABLE etl.DiemStkMapping (
        Id          INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
        MaDiem      NVARCHAR(50)  NOT NULL,
        MaStkCu     NVARCHAR(500) NULL,
        MaStkMoi    NVARCHAR(500) NULL,
        TenSieuThi  NVARCHAR(200) NULL,
        ImportedAt  DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy  NVARCHAR(50)  NULL,
        CONSTRAINT UX_DiemStkMapping_MaDiem UNIQUE (MaDiem)
    );
END
GO

-- BuId — mã BU_ID THẬT trong TRANSHDR (DSMART16) của mã Điểm này, dùng để
-- ghép dữ liệu domain giaodich_chinhanh (rp-server đọc trực tiếp qua
-- lib/diemStkMapping.js:buildBuIdLookup()) — xem VERSION.md và "quy tắc mã
-- BU_ID và STK_ID.md" (nguồn tham chiếu chính thức, đối chiếu TRƯỚC khi
-- sửa bất kỳ gì ở đây). CHỈ 1 CỘT DUY NHẤT — KHÔNG tách theo kỳ cũ/mới như
-- MaStkCu/MaStkMoi: đã xác nhận với người dùng "Mã BU_ID là mã điểm, KHÔNG
-- THAY ĐỔI theo thời gian" — dùng CHUNG cho cả khối hiện tại lẫn "cùng kỳ
-- năm trước". BẮT BUỘC khai GIÁ TRỊ THẬT (qua DBA/SQL, giống cách khai
-- MaStkCu/MaStkMoi) để mã Điểm đó có dữ liệu ở cột "Giao dịch" — rp-server
-- KHÔNG tự suy "MaDiem + 00" (đã bỏ hẳn quy tắc mặc định này: người dùng
-- chỉ rõ hậu tố "00" quan sát được qua vài mẫu SQL KHÔNG phải quy ước
-- DSMART áp dụng chung, tự suy có rủi ro gộp sai dữ liệu vào nhầm mã Điểm
-- mà không ai biết để kiểm tra lại — CỘT ĐỂ TRỐNG = mã Điểm đó KHÔNG có dữ
-- liệu Giao dịch, an toàn hơn đoán sai).
IF COL_LENGTH('etl.DiemStkMapping', 'BuId') IS NULL
BEGIN
    ALTER TABLE etl.DiemStkMapping ADD BuId NVARCHAR(20) NULL;
END
GO

-- LoaiChuoi ('MART'/'MINIMART', TUỲ CHỌN) — người dùng tự khai để phân
-- nhóm MART/MINIMART cho báo cáo "Báo cáo nhanh doanh thu" (nhóm + dòng
-- Tổng cộng MART/MINIMART riêng, xem VERSION.md bản thêm cột này), THAY vì
-- chỉ dựa vào STOCK.TYPE tự động đồng bộ qua dimension "chain" (domain
-- doanhthu_chinhanh) — đáng tin hơn vì: (1) không phụ thuộc job etl-admin
-- có tick đúng Dimension "chain" hay không, (2) dữ liệu DSMART có thể có
-- ngoại lệ (đã ghi nhận vài dòng TYPE='02' là "Kho hàng..." không phải
-- MiniMart bán lẻ thật, xem "báo cáo doanh thu cuối ngày.md" Bước 1). Để
-- TRỐNG = dùng nguyên giá trị tự động từ STOCK.TYPE như trước (KHÔNG đổi
-- hành vi cũ) — điền giá trị ở đây LUÔN ƯU TIÊN GHI ĐÈ giá trị tự động, xem
-- rp-server/lib/diemStkMapping.js:remapRowsToDiem().
IF COL_LENGTH('etl.DiemStkMapping', 'LoaiChuoi') IS NULL
BEGIN
    ALTER TABLE etl.DiemStkMapping ADD LoaiChuoi NVARCHAR(20) NULL;
END
GO

-- MaQLKV (TUỲ CHỌN) — mã quản lý khu vực, phục vụ 1 báo cáo doanh thu cuối
-- ngày tổng hợp (composite) MỚI đang làm thêm, cần nhóm/hiện theo khu vực
-- quản lý. Admin TỰ KHAI ở đây (giống TenSieuThi/LoaiChuoi phía trên) —
-- KHÔNG đọc từ DSMART16 (CSDL nguồn KHÔNG có khái niệm "khu vực quản lý",
-- đây là cách tổ chức nội bộ riêng của HCRC/LDTD, không phải dữ liệu
-- DSMART). Để trống = mã Điểm đó chưa gán khu vực.
IF COL_LENGTH('etl.DiemStkMapping', 'MaQLKV') IS NULL
BEGIN
    ALTER TABLE etl.DiemStkMapping ADD MaQLKV NVARCHAR(50) NULL;
END
GO

-- Mien/VungQL (bản 11.24, theo đúng cột "Miền"/"Vùng QL" trong file mẫu
-- MKT thật "BÁO CÁO KINH DOANH THEO TUẦN") — Admin TỰ KHAI (giống
-- TenSieuThi/LoaiChuoi/MaQLKV phía trên), KHÔNG đọc từ DSMART16 (CSDL
-- nguồn KHÔNG có khái niệm "Miền"/"người quản lý vùng" — cách tổ chức nội
-- bộ riêng của HCRC/MKT). Mien = "Miền Bắc"/"Miền Nam"... VungQL = tên
-- người quản lý vùng (vd "Chị Thạch", "Anh Kiên"). Để trống = chưa khai,
-- báo cáo hiện ô trống (KHÔNG suy đoán).
IF COL_LENGTH('etl.DiemStkMapping', 'Mien') IS NULL
BEGIN
    ALTER TABLE etl.DiemStkMapping ADD Mien NVARCHAR(50) NULL;
END
GO
IF COL_LENGTH('etl.DiemStkMapping', 'VungQL') IS NULL
BEGIN
    ALTER TABLE etl.DiemStkMapping ADD VungQL NVARCHAR(100) NULL;
END
GO

-- IsActive (theo yêu cầu người dùng) — nút "Khoá"/"Kích hoạt" 1 dòng ánh xạ
-- mà KHÔNG xoá hẳn (khác nút "Xoá" sẵn có) — dùng khi admin TẠM MUỐN ẨN 1
-- mã Điểm khỏi báo cáo (vd cấu hình trước nhưng chưa dùng ngay) nhưng vẫn
-- muốn giữ nguyên MaStkCu/MaStkMoi/BuId/... để bật lại sau, không phải gõ
-- lại từ đầu. Mặc định 1 (đang hoạt động) — mọi dòng đã có trước khi thêm
-- cột này coi như đang hoạt động, không đổi hành vi cũ. 0 = ĐANG KHOÁ —
-- rp-server (lib/diemStkMapping.js:loadDiemStkMapping()) BỎ QUA HẲN dòng
-- này khi đọc, coi như không tồn tại trong bảng ánh xạ — hiệu ứng với báo
-- cáo Y HỆT xoá dòng, nhưng etl-admin vẫn giữ nguyên cấu hình để "Kích
-- hoạt" lại bất kỳ lúc nào.
IF COL_LENGTH('etl.DiemStkMapping', 'IsActive') IS NULL
BEGIN
    ALTER TABLE etl.DiemStkMapping ADD IsActive BIT NOT NULL DEFAULT 1;
END
GO

-- Danh sách "Siêu thị NSO" (bản 9.63, theo yêu cầu người dùng) — admin tự
-- khai/upload mã Điểm nào đang ở trạng thái NSO ("New Store Opening", mới
-- mở) — dùng CHUNG cho 2 báo cáo "Doanh thu theo ngành hàng"/"(LDTD)"
-- tách riêng khối "Tổng cộng nhóm siêu thị NSO" khỏi khối "LFL" (siêu thị
-- ổn định, "Like For Like"). Mã Điểm KHÔNG có trong bảng này (hoặc có
-- nhưng IsActive=0) mặc định coi là LFL — KHÔNG cần khai danh sách LFL
-- riêng. Mirror NGUYÊN cấu trúc/quy ước etl.DiemStkMapping ở trên (cùng
-- UNIQUE theo MaDiem, cùng cột IsActive cho nút Khoá/Kích hoạt) nhưng đơn
-- giản hơn — không có khái niệm kho cũ/mới hay BU_ID ở đây.
IF OBJECT_ID('etl.NsoStores', 'U') IS NULL
BEGIN
    CREATE TABLE etl.NsoStores (
        Id          INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
        MaDiem      NVARCHAR(50)  NOT NULL,
        TenSieuThi  NVARCHAR(200) NULL,
        IsActive    BIT           NOT NULL DEFAULT 1,
        ImportedAt  DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy  NVARCHAR(50)  NULL,
        CONSTRAINT UX_NsoStores_MaDiem UNIQUE (MaDiem)
    );
END
GO

-- "Cửa hàng đóng cửa" (bản 14.71, theo yêu cầu người dùng), khai theo MÃ KHO vì mã Điểm được siêu thị mới dùng lại.
-- Tới hết NgayDongCua cửa hàng vẫn tính bình thường; sau đó mọi báo cáo doanh thu mặc định loại, chỉ tính khi người xem
-- chọn "Gồm cửa hàng đã đóng cửa". Nơi đọc: rp-server/lib/closedStores.js (cần quyền SELECT ở grants.sql).
IF OBJECT_ID('etl.ClosedStores', 'U') IS NULL
BEGIN
    CREATE TABLE etl.ClosedStores (
        Id          INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
        MaKho       NVARCHAR(50)  NOT NULL,
        TenCuaHang  NVARCHAR(200) NULL,
        LoaiChuoi   NVARCHAR(20)  NULL,
        NgayDongCua DATE          NOT NULL,
        IsActive    BIT           NOT NULL DEFAULT 1,
        ImportedAt  DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy  NVARCHAR(50)  NULL,
        CONSTRAINT UX_ClosedStores_MaKho UNIQUE (MaKho)
    );
END
GO

-- Danh sách "Siêu thị HUB" (bản 12.28, theo yêu cầu người dùng — báo cáo
-- "Kế hoạch nhập hàng" mới) — admin tự khai 5 siêu thị đóng vai trò kho
-- trung chuyển ("HUB"), nhận hàng từ NCC rồi điều chuyển nội bộ (TRANS_CODE
-- '310') xuống các kho mini — xem "bc-ke-hoach-nhap-hang.md". Mirror Y HỆT
-- etl.NsoStores ở trên (cùng cấu trúc, cùng cột IsActive cho nút Khoá/Kích
-- hoạt) — KHÔNG dùng CHUNG bảng NsoStores dù giống cấu trúc, vì 2 khái
-- niệm nghiệp vụ HOÀN TOÀN khác nhau (NSO = siêu thị mới mở, HUB = kho
-- trung chuyển) — gộp chung dễ nhầm lẫn khi 1 mã Điểm vừa là NSO vừa
-- KHÔNG phải HUB hoặc ngược lại. Mã Điểm không có trong bảng này (hoặc
-- IsActive=0) coi là kho mini thường — KHÔNG ảnh hưởng domain
-- `nhaphang_chinhanh` (VIEW tính GiaTriNhapNcc/GiaTriNhapHub cho MỌI kho
-- như nhau, bảng này CHỈ dùng để báo cáo hiển thị thêm cột "Là kho HUB"
-- tham khảo, không tự động loại trừ/cộng dồn gì).
IF OBJECT_ID('etl.HubStores', 'U') IS NULL
BEGIN
    CREATE TABLE etl.HubStores (
        Id          INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
        MaDiem      NVARCHAR(50)  NOT NULL,
        TenSieuThi  NVARCHAR(200) NULL,
        IsActive    BIT           NOT NULL DEFAULT 1,
        ImportedAt  DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy  NVARCHAR(50)  NULL,
        CONSTRAINT UX_HubStores_MaDiem UNIQUE (MaDiem)
    );
END
GO

-- Danh sách "hàng Core" (mặt hàng BẮT BUỘC luôn phải có hàng) do admin tự
-- khai/upload — dùng cho báo cáo "Core stock = 0" (SourceType='coreZeroStock',
-- xem rp-server/lib/coreZeroStockRunner.js + hướng_dẫn_báo_cáo.md mục 14).
-- KHÁC HẲN báo cáo "Top bán chạy đang tồn kho = 0" (bc-ton-kho-0, mục 12) ở
-- chỗ danh sách mặt hàng ở ĐÂY LÀ CỐ ĐỊNH (do admin định nghĩa mặt hàng nào
-- là "Core", không tự xếp hạng theo doanh số) — áp dụng CHUNG cho MỌI kho
-- cùng loại hình (LoaiDiem='MART' hay 'MINIMART'), không khai riêng theo
-- từng kho (xác nhận của người dùng — xem VERSION.md).
--
-- MaHang (BẮT BUỘC, khớp ĐÚNG cột "Mã hàng"/SKU_CODE — CHÍNH LÀ giá trị
-- Dimensions.MaHangHienThi đã đồng bộ ở domain banhang_sku/tonkho_sku, xem
-- mục 12) là khoá dùng để LỌC dữ liệu thật — MH (mã hàng/mã vạch nội bộ
-- khác trong file nguồn DSMART16, nếu có) chỉ lưu để ĐỐI CHIẾU/tham khảo,
-- KHÔNG dùng để join dữ liệu (tránh sai nếu chưa xác nhận đúng ý nghĩa cột
-- này với DBA).
-- MaKho (bản 9.46, theo yêu cầu người dùng, kèm file mẫu thật đang dùng
-- "Core thg 08.2024 Loại bỏ SKU ko hiệu quả") — TRƯỚC ĐÂY (UX_CoreItemList_
-- LoaiDiem_MaHang) danh sách Core áp dụng CHUNG cho MỌI kho cùng LoaiDiem,
-- không phân biệt từng kho. File mẫu thật của người dùng có "Mã kho" RIÊNG
-- từng dòng — 1 mã hàng có thể là Core ở kho NÀY nhưng KHÔNG PHẢI Core ở
-- kho KHÁC cùng loại điểm — đổi khoá duy nhất sang (MaKho, MaHang). MaKho
-- khớp ĐÚNG Dimensions.MaChiNhanh (STK_ID) đã đồng bộ, so khớp TRỰC TIẾP
-- (không qua "Ánh xạ Điểm - STK_ID" — file người dùng tự xuất đã có đúng mã
-- kho thật theo từng dòng). MaDiem (tham khảo, lấy thẳng từ file) + MaNCC/
-- TenNCC/LuongGiaoHang (tham khảo, theo yêu cầu người dùng — "lưu thêm để
-- hiện trong danh sách Core/báo cáo") — xem rp-server/lib/coreItemList.js.
IF OBJECT_ID('etl.CoreItemList', 'U') IS NULL
BEGIN
    CREATE TABLE etl.CoreItemList (
        Id            INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
        LoaiDiem      VARCHAR(20)   NOT NULL,
        MaKho         NVARCHAR(50)  NOT NULL,
        MaDiem        NVARCHAR(50)  NULL,
        MaHang        NVARCHAR(50)  NOT NULL,
        MH            NVARCHAR(50)  NULL,
        TenHang       NVARCHAR(300) NULL,
        Dvt           NVARCHAR(50)  NULL,
        MaNganh       NVARCHAR(50)  NULL,
        TenNganh      NVARCHAR(200) NULL,
        MaNCC         NVARCHAR(50)  NULL,
        TenNCC        NVARCHAR(300) NULL,
        LuongGiaoHang NVARCHAR(100) NULL,
        ImportedAt    DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy    NVARCHAR(50)  NULL,
        CONSTRAINT UX_CoreItemList_MaKho_MaHang UNIQUE (MaKho, MaHang),
        CONSTRAINT CK_CoreItemList_LoaiDiem CHECK (LoaiDiem IN ('MART', 'MINIMART'))
    );
END
GO

-- Nâng cấp từ bản 6.89 (bảng đã tồn tại nhưng thiếu cột Dvt — thêm sau khi
-- đối chiếu file mẫu "Stock_Core_....xlsx" của khách hàng có cột "Đvt").
IF COL_LENGTH('etl.CoreItemList', 'Dvt') IS NULL
BEGIN
    ALTER TABLE etl.CoreItemList ADD Dvt NVARCHAR(50) NULL;
END
GO

-- Nâng cấp bản 9.46 (đổi khoá duy nhất LoaiDiem+MaHang -> MaKho+MaHang, xem
-- chú thích đầu bảng) — CHỈ chạy trên deployment CŨ (bảng đã tồn tại TRƯỚC
-- khi có cột MaKho). Cấu trúc bảng đổi hẳn Ý NGHĨA (từ "áp dụng chung theo
-- loại điểm" sang "theo từng kho"), dữ liệu CŨ không có Mã kho nên không
-- map được sang cấu trúc mới — XOÁ SẠCH, BẮT BUỘC upload lại file Core mới
-- (có cột "Mã kho") ngay sau khi chạy script này (xem VERSION.md bản 9.46).
IF COL_LENGTH('etl.CoreItemList', 'MaKho') IS NULL
BEGIN
    TRUNCATE TABLE etl.CoreItemList;
    ALTER TABLE etl.CoreItemList DROP CONSTRAINT UX_CoreItemList_LoaiDiem_MaHang;
    ALTER TABLE etl.CoreItemList ADD MaKho NVARCHAR(50) NULL;
    ALTER TABLE etl.CoreItemList ADD MaDiem NVARCHAR(50) NULL;
    ALTER TABLE etl.CoreItemList ADD MaNCC NVARCHAR(50) NULL;
    ALTER TABLE etl.CoreItemList ADD TenNCC NVARCHAR(300) NULL;
    ALTER TABLE etl.CoreItemList ADD LuongGiaoHang NVARCHAR(100) NULL;
    -- Bảng vừa TRUNCATE (rỗng) nên ALTER COLUMN sang NOT NULL an toàn.
    ALTER TABLE etl.CoreItemList ALTER COLUMN MaKho NVARCHAR(50) NOT NULL;
    ALTER TABLE etl.CoreItemList ADD CONSTRAINT UX_CoreItemList_MaKho_MaHang UNIQUE (MaKho, MaHang);
END
GO

-- Danh sách mã hàng "B2B trong lẻ" (bản mới, theo yêu cầu người dùng —
-- báo cáo "Doanh thu MTD theo kế hoạch" cần tách riêng doanh thu của các
-- mã hàng này ra khỏi "Bán lẻ" khi 1 ĐƠN HÀNG có dòng mã hàng đó với giá
-- trị VƯỢT "GiaTriDieuKien" của ĐÚNG mã hàng đó (xem CREATE TABLE dưới —
-- ngưỡng ĐỔI ĐƯỢC qua etl-admin, KHÔNG cố định/không cần sửa VIEW — VIEW
-- nguồn "Thiết lập VIEW Đơn hàng SKU giá trị cao...sql" chỉ còn giữ 1 sàn
-- kỹ thuật thấp cố định) — những mã hàng này về bản chất là mua sỉ (quán
-- ăn/cửa hàng nhỏ mua số lượng lớn qua quầy bán lẻ thay vì kênh B2B chính
-- thức), xem rp-server/lib/b2bTrongLeSkus.js.
--
-- MaDiemApDung (BẮT BUỘC) — ĐÚNG mẫu dwh.PushSaleCampaignSkus.MaDiem: giá
-- trị "All" (không phân biệt hoa/thường) = áp dụng MỌI mã Điểm, HOẶC danh
-- sách mã Điểm thật (etl.DiemStkMapping.MaDiem) cách nhau dấu phẩy = CHỈ
-- áp dụng đúng các mã Điểm đó.
-- MaDiemLoaiTru (TUỲ CHỌN) — CHỈ có ý nghĩa khi MaDiemApDung="All": danh
-- sách mã Điểm (cách nhau dấu phẩy) bị LOẠI khỏi phạm vi "All" — tránh
-- phải liệt kê tay hết các mã Điểm còn lại khi chỉ cần loại trừ vài siêu
-- thị (vd theo đúng file mẫu người dùng gửi — 1 nhóm mã hàng áp dụng mọi
-- siêu thị TRỪ "ST THANH XUÂN"/"ST 120 HÀNG TRỐNG"). Để trống khi
-- MaDiemApDung KHÔNG phải "All" (không có ý nghĩa loại trừ khi đã liệt kê
-- đích danh mã Điểm áp dụng).
IF OBJECT_ID('etl.B2BTrongLeSkus', 'U') IS NULL
BEGIN
    CREATE TABLE etl.B2BTrongLeSkus (
        Id            INT           NOT NULL IDENTITY(1,1) PRIMARY KEY,
        MaHang        NVARCHAR(50)  NOT NULL,
        TenHang       NVARCHAR(300) NULL,
        MaDiemApDung  NVARCHAR(500) NOT NULL DEFAULT 'All',
        MaDiemLoaiTru NVARCHAR(500) NULL,
        -- GiaTriDieuKien (bản mới, theo yêu cầu người dùng — "nhỡ sau này họ
        -- muốn đổi 5 triệu thành 6 triệu thì chỉ cần điền vào file upload") —
        -- NGƯỠNG GIÁ TRỊ/1 ĐƠN HÀNG để coi mã này là "B2B trong lẻ", áp dụng
        -- RIÊNG từng mã hàng, đọc + so sánh HOÀN TOÀN ở tầng rp-server (xem
        -- lib/b2bTrongLeSkus.js + lib/doanhThuMtdKeHoachRunner.js) — KHÔNG
        -- cần sửa/chạy lại VIEW trên DSMART16 khi đổi số này. VIEW nguồn chỉ
        -- còn giữ 1 "SÀN KỸ THUẬT" 1.000.000đ cố định (xem "deploy/VIEW
        -- DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị cao...sql")
        -- để không đồng bộ thừa — GiaTriDieuKien CHỈ được đặt >= sàn đó,
        -- validate ở etl/lib/b2bTrongLeSkusImport.js lúc nhập file.
        GiaTriDieuKien DECIMAL(18,0) NOT NULL DEFAULT 5000000,
        ImportedAt    DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy    NVARCHAR(50)  NULL,
        CONSTRAINT UX_B2BTrongLeSkus_MaHang UNIQUE (MaHang)
    );
END
GO

-- etl.TruyXuatHangHoaTargets (bản mới, theo yêu cầu người dùng — báo cáo
-- "Truy xuất hàng hoá", phòng MKT) — danh sách MÃ HÀNG MKT đang theo dõi
-- (upload qua file mẫu ở etl-admin), dùng làm "watchlist" lọc cho job ETL
-- Type='custom' quét chi tiết từng bill bán lẻ của ĐÚNG các mã hàng này
-- (xem etl/sources/truyXuatHangHoa.js) — KHÔNG đồng bộ liên tục cho TOÀN
-- BỘ danh mục (sẽ phình khổng lồ — mọi bill lẻ toàn hệ thống, vĩnh viễn),
-- CHỈ quét đúng phạm vi mã hàng admin đã khai ở bảng này.
--
-- KHÔNG lưu TenHang/MaNCC/TenNCC ở đây (tránh 2 nguồn sự thật lệch nhau) —
-- báo cáo tự tra LIVE lúc hiển thị: Tên hàng/Ngành hàng từ chính domain dữ
-- liệu đã đồng bộ (SKU_DEF/DEPTLIST đã JOIN sẵn trong VIEW nguồn), Mã NCC/
-- Tên NCC qua `fetchSupplierInfoByMaHang()` (lib/supplierLookup.js, CÙNG
-- cơ chế Forecast Post đang dùng).
--
-- Thêm 1 mã hàng MỚI vào bảng này KHÔNG tự có ngay lịch sử cũ — PHẢI chạy
-- `node scripts/resyncTruyXuatHangHoaWatermark.js --confirm` 1 lần (xem
-- "bc-truy-xuat-hang-hoa.md" mục 3) để quét bù lịch sử của ĐÚNG mã đó.
IF OBJECT_ID('etl.TruyXuatHangHoaTargets', 'U') IS NULL
BEGIN
    CREATE TABLE etl.TruyXuatHangHoaTargets (
        Id          INT           NOT NULL IDENTITY(1,1) PRIMARY KEY,
        MaHang      NVARCHAR(50)  NOT NULL,
        GhiChu      NVARCHAR(500) NULL,
        ImportedAt  DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy  NVARCHAR(50)  NULL,
        CONSTRAINT UX_TruyXuatHangHoaTargets_MaHang UNIQUE (MaHang)
    );
END
GO

-- Ngưỡng cảnh báo tồn kho do admin tự khai/upload (bản 8.68, theo yêu cầu
-- người dùng) — dùng cho báo cáo "Cảnh báo hàng tồn"
-- (SourceType='stockAlert', xem rp-server/lib/stockAlertRunner.js). KHÁC
-- etl.CoreItemList ở trên (1 ngưỡng chung, áp cho mọi kho cùng LoaiĐiểm) —
-- ở ĐÂY mỗi dòng có ngưỡng RIÊNG cho ĐÚNG 1 cặp (MaHang, MaDiem).
--
-- MaHang (BẮT BUỘC, khớp ĐÚNG Dimensions.MaHangHienThi đã đồng bộ ở domain
-- banhang_sku/tonkho_sku — xem bc-ton-kho-0.md) là khoá LỌC dữ liệu thật.
-- MaDiem (BẮT BUỘC, khớp "Ánh xạ Điểm - STK_ID" — etl.DiemStkMapping) xác
-- định ĐÚNG siêu thị nào áp ngưỡng này — rp-server tự tra MaDiem -> (các)
-- STK_ID thật qua bảng đó (lib/diemStkMapping.js), KHÔNG lưu STK_ID trực
-- tiếp ở đây để không phải sửa lại khi 1 siêu thị đổi kho (MaStkMoi).
-- NguongCanhBao (BẮT BUỘC, số lượng) — tồn kho ước tính hôm nay NHỎ HƠN
-- giá trị này thì bị đưa vào báo cáo cảnh báo.
-- TenHang/NhaCungCap (TUỲ CHỌN) — THUẦN THÔNG TIN hiển thị/lọc trên báo
-- cáo, KHÔNG đối chiếu với bất kỳ dữ liệu đồng bộ nào khác (hệ thống hiện
-- CHƯA đồng bộ dữ liệu nhà cung cấp thật từ nguồn nào — xem VERSION.md bản
-- 8.68).
IF OBJECT_ID('etl.StockAlertThresholds', 'U') IS NULL
BEGIN
    CREATE TABLE etl.StockAlertThresholds (
        Id             INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
        MaHang         NVARCHAR(50)  NOT NULL,
        MaDiem         NVARCHAR(50)  NOT NULL,
        NguongCanhBao  DECIMAL(18,4) NOT NULL,
        TenHang        NVARCHAR(300) NULL,
        NhaCungCap     NVARCHAR(200) NULL,
        ImportedAt     DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy     NVARCHAR(50)  NULL,
        CONSTRAINT UX_StockAlertThresholds_MaHang_MaDiem UNIQUE (MaHang, MaDiem)
    );
END
GO

-- etl.AsmTonMinTargets (18/12/2026, theo yêu cầu người dùng — "Báo cáo
-- ASM", thuộc Mua hàng) — danh sách Tồn min TOÀN HỆ THỐNG do admin tự
-- khai/upload theo từng cặp (Mã điểm, Mã hàng), mirror ĐÚNG mẫu
-- etl.StockAlertThresholds ở trên nhưng KHÁC Ở CHỖ: (1) KHÔNG lọc ẩn dòng
-- an toàn — báo cáo "ASM" liệt kê HẾT mọi dòng đã khai (tô màu cảnh báo,
-- không phải danh sách cảnh báo thuần); (2) có thêm cảnh báo THEO TRẠNG
-- THÁI MÃ HÀNG (SKU_DEF.STATUS, xem domain `pmh_full_barcode`), KHÔNG chỉ
-- theo tồn kho; (3) có thêm "Tên chung TPTS" (tên nhóm sản phẩm gõ tay
-- theo file tên chung TPTS của Hải Dương, hệ thống KHÔNG tự tra được).
-- MaDiem lưu Mã ĐIỂM (3 số, tra qua "Ánh xạ Điểm - STK_ID" —
-- lib/diemStkMapping.js — ĐÚNG mẫu StockAlertThresholds, KHÔNG lưu STK_ID
-- trực tiếp). TonMin (BẮT BUỘC) — Tồn hiện tại (domain `tonkho_chitiet_sku`)
-- NHỎ HƠN giá trị này thì bị tô cảnh báo (cam, hoặc đỏ nếu CÙNG LÚC mã
-- hàng khác trạng thái Hoạt động) — xem công thức đầy đủ ở
-- "bc-asm.md" + lib/asmRunner.js.
IF OBJECT_ID('etl.AsmTonMinTargets', 'U') IS NULL
BEGIN
    CREATE TABLE etl.AsmTonMinTargets (
        Id             INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
        MaDiem         NVARCHAR(50)  NOT NULL,
        MaHang         NVARCHAR(50)  NOT NULL,
        TenChungTPTS   NVARCHAR(300) NULL,
        TonMin         DECIMAL(18,4) NOT NULL,
        ImportedAt     DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy     NVARCHAR(50)  NULL,
        CONSTRAINT UX_AsmTonMinTargets_MaDiem_MaHang UNIQUE (MaDiem, MaHang)
    );
END
GO

-- etl.CsPointLastPushed (bản 17/12/2026, SỬA LỖI THẬT phát hiện trong lúc
-- điều tra đồng bộ Điểm khách hàng — xem jobs/pushCsPointSync.js) — lưu
-- ĐIỂM LẦN CUỐI đã đẩy thành công sang Loyalty_SYNC.HCRC_CSPOINT cho ĐÚNG
-- 1 khách (CustId). Bảng này THAY CHO watermark theo thời gian (LAST_DATE)
-- để quyết định "khách này có cần đẩy lại không" — LÝ DO: cột nguồn
-- `dbo.CRD_INFO.LAST_DATE` (DSMART16) tuy kiểu `datetime` nhưng GIÁ TRỊ
-- THẬT luôn bị DSMART ghi đúng 00:00:00.000 (đã xác nhận qua SQL thật,
-- 17/12/2026 — 687 dòng đổi "hôm nay" nhưng KHÔNG dòng nào có giờ khác
-- 0h), tức ĐỘ CHI TIẾT THẬT của cột này chỉ ở mức NGÀY, không phải
-- giờ/giây như thiết kế watermark cũ giả định — dùng `LAST_DATE >
-- watermark` (watermark cũng đứng ở đúng nửa đêm hôm nay sau khi đã quét
-- kịp ngày) khiến MỌI khách đổi điểm THÊM trong CHÍNH ngày hôm đó không
-- bao giờ được bắt (LAST_DATE của họ CŨNG đúng = nửa đêm hôm đó, không
-- > watermark) — mất dữ liệu thật, không phải hiện tượng bình thường.
--
-- Cơ chế MỚI: mỗi lượt chạy, với NGÀY HIỆN TẠI (luôn quét lại TOÀN BỘ thẻ
-- có LAST_DATE = hôm nay, không chỉ dựa `>` watermark), job tính lại điểm
-- cho MỌI khách bị ảnh hưởng rồi SO SÁNH với đúng dòng của khách đó trong
-- bảng NÀY — CHỈ đẩy (INSERT 1 dòng mới sang HCRC_CSPOINT) + CẬP NHẬT
-- bảng này khi điểm THẬT SỰ khác lần đẩy trước (hoặc khách đó CHƯA từng
-- có dòng ở đây) — khách không đổi điểm thêm trong ngày sẽ bị tính lại
-- nhiều lần (vô hại, chỉ tốn chút CPU) nhưng KHÔNG bị đẩy trùng lặp sang
-- đối tác, giữ đúng tinh thần "1 dòng mới/1 lần đổi điểm thật" đối tác
-- yêu cầu (xem chú thích "CHỈ INSERT" ở pushCsPointSync.js).
IF OBJECT_ID('etl.CsPointLastPushed', 'U') IS NULL
BEGIN
    CREATE TABLE etl.CsPointLastPushed (
        CustId   CHAR(12)      NOT NULL PRIMARY KEY,
        CardId   CHAR(12)      NULL,
        Point    DECIMAL(18,4) NOT NULL,
        PushedAt DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- Chuyển từ dwh.SyncState — khoá theo SyncJobId thay vì chuỗi SourceSystem tự do.
IF OBJECT_ID('etl.SyncState', 'U') IS NULL
BEGIN
    CREATE TABLE etl.SyncState (
        SyncJobId    INT          NOT NULL PRIMARY KEY REFERENCES etl.SyncJobs(Id),
        LastSyncedAt DATETIME2(3) NOT NULL
    );
END
GO

-- LastOffset/LastOffsetWindowStart (bản mới — SỬA LỖI THẬT, sự cố job
-- "Doanh thu theo Mã hàng-Ngành hàng - Lịch sử (DSMART16_EOM)" kẹt ở
-- watermark tháng 4/2020 nhiều ngày liền, log thật cho thấy 1 lượt chạy
-- giữ khoá sp_getapplock liên tục 6+ tiếng rồi thất bại vì ECONNRESET khi
-- trích xuất lô dữ liệu ở OFFSET lớn — xem jobs/runSync.js:runTableJob()).
-- Job "Lịch sử" đọc VIEW gộp UNION ALL ~93 bảng (KHÔNG có index hỗ trợ
-- ORDER BY/OFFSET) theo từng lô 5.000 dòng bằng OFFSET...FETCH — TRƯỚC ĐÂY
-- biến offset CHỈ tồn tại trong bộ nhớ 1 lượt chạy, KHÔNG lưu lại — lượt
-- chạy đêm sau (cron job "Lịch sử" chỉ chạy 1 lần/đêm) luôn phải bắt đầu
-- lại offset=0, quét lại TOÀN BỘ phần ĐÃ XONG của cùng cửa sổ (vô hại vì
-- MERGE idempotent, nhưng RẤT TỐN THỜI GIAN — OFFSET càng lớn SQL Server
-- càng phải sắp lại toàn bộ kết quả từ đầu) rồi MỚI tới được dữ liệu MỚI —
-- nếu lại gặp lỗi mạng ở gần ĐÚNG offset như lần trước (khả năng cao, vì
-- cùng khối lượng việc phải làm lại mỗi lần), job gần như KHÔNG BAO GIỜ
-- tiến xa hơn được. 2 cột MỚI này lưu lại CHÍNH XÁC vị trí (offset) +
-- "cửa sổ" (mốc floor(ngày) của watermark lúc offset đó được ghi) đã quét
-- xong của LƯỢT CHẠY GẦN NHẤT — lượt chạy SAU chỉ dùng lại offset đã lưu
-- NẾU cửa sổ (LastOffsetWindowStart) vẫn khớp watermark hiện tại (chưa
-- đổi ngày) — nếu đã đổi cửa sổ (watermark sang ngày khác, hoặc job khác
-- loại/ForceSinglePassExtract không dùng offset) thì bắt đầu lại offset=0
-- như cũ, AN TOÀN tuyệt đối (không bao giờ bỏ sót dòng, chỉ có thể quét
-- lại NHIỀU HƠN mức cần thiết trong trường hợp xấu nhất, không bao giờ ÍT
-- hơn). NULL ở CẢ 2 cột = chưa có gì cần tiếp tục (hành vi offset=0 y hệt
-- trước khi có bản này).
--
-- ⚠️ LƯU Ý cho AI/người viết SAU NÀY — mọi script etl/scripts/resync*.js
-- hiện có đều reset LastSyncedAt về EPOCH (1970) khi cần quét lại từ đầu —
-- KHÔNG đụng tới 2 cột LastOffset/LastOffsetWindowStart này, AN TOÀN vì
-- floor(EPOCH) không bao giờ trùng 1 cửa sổ thật còn sót lại. Nếu VIẾT
-- MỚI 1 script resync KIỂU HẸP (reset về "N ngày trước" thay vì EPOCH hẳn
-- — đúng kiểu CLAUDE.md khuyến khích để giảm rủi ro, xem các script
-- resync*Live.js) — PHẢI tự UPDATE etl.SyncState SET LastOffset = NULL,
-- LastOffsetWindowStart = NULL cho ĐÚNG job đó TRONG CÙNG script, nếu
-- không, 1 offset "mồ côi" còn sót từ trước có thể TRÙNG NGÀY với mốc mới
-- hẹp đó và bị dùng nhầm, bỏ sót dữ liệu vừa reset.
IF COL_LENGTH('etl.SyncState', 'LastOffset') IS NULL
BEGIN
    ALTER TABLE etl.SyncState ADD LastOffset INT NULL;
END
GO
IF COL_LENGTH('etl.SyncState', 'LastOffsetWindowStart') IS NULL
BEGIN
    -- Job Type='custom' (bản 16.5) dùng cột này cho việc khác: ngày đã lùi tới khi lấy bill cũ từ năm gần nhất về năm cũ, NULL = đã lấy hết.
    ALTER TABLE etl.SyncState ADD LastOffsetWindowStart DATETIME2(3) NULL;
END
GO

-- Chuyển từ dwh.SyncLog.
IF OBJECT_ID('etl.SyncLog', 'U') IS NULL
BEGIN
    CREATE TABLE etl.SyncLog (
        Id           BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        SyncJobId    INT           NOT NULL REFERENCES etl.SyncJobs(Id),
        Status       VARCHAR(20)   NOT NULL,   -- 'SUCCESS' | 'FAILED'
        RowsProcessed INT          NOT NULL DEFAULT 0,   -- "RowCount" là từ khoá dành riêng của T-SQL, không đặt tên cột trùng
        ErrorMessage NVARCHAR(MAX) NULL,
        StartedAt    DATETIME2(3)  NOT NULL,
        FinishedAt   DATETIME2(3)  NOT NULL
    );
    CREATE INDEX IX_SyncLog_Job_StartedAt ON etl.SyncLog (SyncJobId, StartedAt DESC);
END
GO

-- Nhật ký VẬN HÀNH chung, KHÔNG gắn với 1 lượt chạy job cụ thể — kết nối
-- pool cố định (RP/DWH/ADMIN/DWH_TARGET_IMPORTER — xem db.js) thành công/
-- thất bại, kết nối Nguồn dữ liệu tự khai thành công/thất bại (xem
-- lib/dataSourcePool.js), cảnh báo cấu hình thiếu (vd chưa khai SMTP) —
-- những dòng trước giờ CHỈ in ra console/pm2 log, không xem lại được qua
-- web (xem lib/systemLog.js, hiển thị ở routes/admin/log.js mục "Nhật ký
-- hệ thống"). KHÁC etl.SyncLog (log CHẠY JOB, có SyncJobId/Status/
-- RowsProcessed riêng) — bảng này chỉ 3 cột phẳng, ghi TỰ DO từ bất kỳ đâu
-- trong code, không ràng buộc khoá ngoại.
IF OBJECT_ID('etl.SystemLog', 'U') IS NULL
BEGIN
    CREATE TABLE etl.SystemLog (
        Id        BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Level     VARCHAR(10)   NOT NULL,   -- 'INFO' | 'WARN' | 'ERROR'
        Message   NVARCHAR(1000) NOT NULL,
        CreatedAt DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_SystemLog_CreatedAt ON etl.SystemLog (CreatedAt DESC);
END
GO

-- Xác thực hai yếu tố (2FA/TOTP) — BẮT BUỘC cho Role='admin' (xem
-- lib/twoFactor.js + routes/admin/twoFactor.js). TwoFactorSecretEncrypted mã
-- hoá bằng ETL_ENCRYPTION_KEY (lib/crypto.js) — KHÔNG lưu plaintext.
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
-- trong etl-admin/ để nhờ "Đặt lại 2FA" (xem routes/admin/twoFactor.js).
IF OBJECT_ID('admin.AdminTwoFactorRecoveryCodes', 'U') IS NULL
BEGIN
    CREATE TABLE admin.AdminTwoFactorRecoveryCodes (
        Id         INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        AdminUserId INT          NOT NULL REFERENCES admin.AdminUsers(Id) ON DELETE CASCADE,
        CodeHash   CHAR(60)     NOT NULL, -- bcrypt
        UsedAt     DATETIME2(3) NULL,
        CreatedAt  DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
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

-- ===== Nhóm quyền (thay mô hình 3 Role cố định ở trên bằng nhóm quyền admin
-- tự tạo tuỳ ý — mirror app.Roles/app.RoleMenuAccess bên rp-server, xem
-- rp-db/schema.sql) =====
--
-- admin.AdminUsers.Role (cột cũ ở trên) VẪN GIỮ NGUYÊN, không xoá — từ nay
-- CHỈ còn là nhãn hiển thị/lịch sử, KHÔNG còn được đọc để quyết định quyền
-- (nguồn sự thật DUY NHẤT từ đây là admin.AdminUserRoles/RoleMenuAccess, xem
-- lib/adminPermissions.js) — seedAdmin.js/route tạo tài khoản vẫn ghi cột
-- này (tương thích ngược, tránh phải dò sửa mọi chỗ khác có thể còn đọc nó)
-- nhưng ghi ĐỒNG THỜI cả AdminUserRoles.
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
-- LỖI THẬT phát hiện qua báo cáo người dùng: vai trò "Cấu hình báo cáo"
-- hiện cột "Mã" thành "C?u hình cao cáo" — VARCHAR cắt chữ có dấu tiếng
-- Việt, đúng lớp lỗi đã sửa ở admin.AuditLog.Module bản 11.84. "Mã" vai
-- trò KHÔNG bắt buộc ASCII thuần (giao diện cho nhập tự do, admin có thể
-- gõ tiếng Việt). Code có CONSTRAINT UNIQUE (UX_Roles_Code) — SQL Server
-- KHÔNG cho ALTER COLUMN đổi kiểu nền (varchar -> nvarchar) khi cột đang
-- tham gia 1 UNIQUE constraint, phải DROP rồi ADD lại.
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

-- Phạm vi dữ liệu theo siêu thị cho 1 tài khoản etl-admin (bản 8.69, theo
-- yêu cầu người dùng) — mirror ĐÚNG app.UserStoreAccess (rp-db/schema.sql)
-- nhưng khoá theo MaDiem (không phải STK_ID — STK_ID là ánh xạ nội bộ của
-- rp-server, etl-admin chỉ cần biết "siêu thị nào"). Không có dòng nào =
-- "Toàn bộ" (HO, mặc định AN TOÀN — xem lib/adminPermissions.js), có ít
-- nhất 1 dòng = CHỈ được xem/sửa dữ liệu đúng (các) siêu thị đó. KHÔNG áp
-- dụng cho IsSystemRole (luôn thấy hết, bất kể có dòng gán nhầm hay
-- không — phòng thủ chiều sâu, giống cách loadContext() bỏ qua hẳn
-- RoleMenuAccess cho vai trò này).
IF OBJECT_ID('admin.AdminUserStoreAccess', 'U') IS NULL
BEGIN
    CREATE TABLE admin.AdminUserStoreAccess (
        AdminUserId INT          NOT NULL REFERENCES admin.AdminUsers(Id) ON DELETE CASCADE,
        MaDiem      NVARCHAR(50) NOT NULL,
        CONSTRAINT PK_AdminUserStoreAccess PRIMARY KEY (AdminUserId, MaDiem)
    );
END
GO

-- MenuCode = 1 trong các trang CỐ ĐỊNH của etl-admin/ (khai trong code —
-- lib/adminPermissions.js — KHÔNG có bảng MenuItems riêng như rp-db: số
-- trang ít, cố định theo route thật, không có CRUD thêm trang mới). CanEdit
-- phân biệt "chỉ xem" (mặc định) với "xem + thêm/sửa/xoá" — giữ ĐÚNG khả
-- năng vai trò `viewer` cũ đang có (xem được nhưng không sửa), khác hẳn
-- app.RoleMenuAccess bên rp-server (ở đó chỉ có "thấy trang hay không", vì
-- rp-server không có khái niệm 1 trang vừa xem vừa sửa cho người không phải
-- admin).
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

-- Seed 3 nhóm quyền mặc định — khớp CHÍNH XÁC hành vi 3 Role cũ (không đổi
-- quyền của tài khoản đang chạy khi nâng cấp) — an toàn chạy lại nhiều lần.
IF NOT EXISTS (SELECT 1 FROM admin.Roles WHERE Code = 'admin')
    INSERT INTO admin.Roles (Code, Name, IsSystemRole) VALUES ('admin', N'Admin hệ thống', 1);
IF NOT EXISTS (SELECT 1 FROM admin.Roles WHERE Code = 'viewer')
    INSERT INTO admin.Roles (Code, Name, IsSystemRole) VALUES ('viewer', N'Chỉ xem', 0);
IF NOT EXISTS (SELECT 1 FROM admin.Roles WHERE Code = 'target_importer')
    INSERT INTO admin.Roles (Code, Name, IsSystemRole) VALUES ('target_importer', N'Nhập chỉ tiêu', 0);
GO

-- viewer (cũ): xem được Nguồn dữ liệu/Đồng bộ dữ liệu/Log/Nhật ký thao
-- tác/Dashboard/Tài khoản quản trị (đúng danh sách route dùng
-- blockTargetImporter cũ) — KHÔNG xem được Nhập chỉ tiêu/Ánh xạ mã chi
-- nhánh (2 trang đó trước đây chặn cả viewer, không phải chỉ target_importer).
IF NOT EXISTS (SELECT 1 FROM admin.RoleMenuAccess rma JOIN admin.Roles r ON rma.RoleId = r.Id WHERE r.Code = 'viewer')
BEGIN
    DECLARE @viewerRoleId INT = (SELECT Id FROM admin.Roles WHERE Code = 'viewer');
    INSERT INTO admin.RoleMenuAccess (RoleId, MenuCode, CanEdit)
    SELECT @viewerRoleId, v.MenuCode, 0
    FROM (VALUES ('data-sources'), ('sync-jobs'), ('log'), ('audit-log'), ('dashboard'), ('users')) AS v(MenuCode);
END
GO

-- target_importer (cũ): CHỈ trang Nhập chỉ tiêu, có sửa (đúng
-- requireTargetImporterRole cũ cho phép admin HOẶC target_importer ghi) —
-- seed CŨ, giữ nguyên để không ghi lại nếu DB đã chạy qua bản trước (dòng
-- 'sales-targets' được TÁCH thành 'sales-targets-corp'/'sales-targets-hcrc'
-- ở khối migrate NGAY DƯỚI ĐÂY, không sửa lại seed gốc này).
IF NOT EXISTS (SELECT 1 FROM admin.RoleMenuAccess rma JOIN admin.Roles r ON rma.RoleId = r.Id WHERE r.Code = 'target_importer')
BEGIN
    DECLARE @targetImporterRoleId INT = (SELECT Id FROM admin.Roles WHERE Code = 'target_importer');
    INSERT INTO admin.RoleMenuAccess (RoleId, MenuCode, CanEdit) VALUES (@targetImporterRoleId, 'sales-targets', 1);
END
GO

-- Tách trang "Nhập chỉ tiêu" (MenuCode cũ 'sales-targets') thành 2 trang ĐỘC
-- LẬP theo đúng 2 báo cáo tiêu thụ chỉ tiêu — "Lãnh đạo Tập đoàn" và "HCRC"
-- (xem routes/admin/roles.js MENU_CATALOG + routes/admin/salesTargets.js).
-- Theo YÊU CẦU RÕ của người dùng: 2 báo cáo này KHÔNG được gộp chung vai
-- trò với nhau (kể cả vai trò `target_importer` cũ) — mỗi báo cáo có 1 NHÓM
-- NGHIỆP VỤ RIÊNG quản lý/nhập liệu, không liên quan/không cùng IT quản lý
-- — nên KHÔNG tự động copy quyền cũ sang CẢ 2 trang mới (khác cách làm ban
-- đầu — xem lịch sử Git nếu cần đối chiếu). Thay vào đó: xoá sạch mọi dòng
-- RoleMenuAccess còn giữ MenuCode cũ đã hết hiệu lực, và seed 2 vai trò MỚI
-- HOÀN TOÀN, mỗi vai trò CHỈ gắn ĐÚNG 1 trong 2 trang mới.
--
-- Vai trò `target_importer` cũ giữ nguyên (không xoá, tránh vỡ tài khoản
-- đang gán) nhưng từ nay KHÔNG còn trang nào cả — admin PHẢI chủ động vào
-- "Vai trò" gán lại từng tài khoản đang có vai trò này sang ĐÚNG 1 trong 2
-- vai trò mới bên dưới theo đúng nhóm nghiệp vụ họ phụ trách (không đoán hộ
-- vì không có cơ sở để tự chọn đúng).
DELETE FROM admin.RoleMenuAccess WHERE MenuCode = 'sales-targets';

-- Đổi tên Code 'target_importer_corp' -> 'target_importer_LDTD' (viết tắt
-- "Lãnh Đạo Tập Đoàn", theo yêu cầu người dùng cho dễ phân biệt) — UPDATE
-- thay vì xoá+tạo lại để KHÔNG mất admin.AdminUserRoles/RoleMenuAccess đã
-- gán nếu DB đã chạy qua bản seed 'target_importer_corp' cũ (6.31). Chỉ
-- chạy nếu Code cũ còn tồn tại và Code mới CHƯA có (an toàn chạy lại nhiều lần).
IF EXISTS (SELECT 1 FROM admin.Roles WHERE Code = 'target_importer_corp')
   AND NOT EXISTS (SELECT 1 FROM admin.Roles WHERE Code = 'target_importer_LDTD')
    UPDATE admin.Roles SET Code = 'target_importer_LDTD' WHERE Code = 'target_importer_corp';
GO

IF NOT EXISTS (SELECT 1 FROM admin.Roles WHERE Code = 'target_importer_LDTD')
    INSERT INTO admin.Roles (Code, Name, IsSystemRole) VALUES ('target_importer_LDTD', N'Nhập chỉ tiêu - Lãnh đạo Tập đoàn', 0);
IF NOT EXISTS (SELECT 1 FROM admin.Roles WHERE Code = 'target_importer_hcrc')
    INSERT INTO admin.Roles (Code, Name, IsSystemRole) VALUES ('target_importer_hcrc', N'Nhập chỉ tiêu - HCRC', 0);
GO

IF NOT EXISTS (SELECT 1 FROM admin.RoleMenuAccess rma JOIN admin.Roles r ON rma.RoleId = r.Id WHERE r.Code = 'target_importer_LDTD')
BEGIN
    DECLARE @targetImporterLDTDRoleId INT = (SELECT Id FROM admin.Roles WHERE Code = 'target_importer_LDTD');
    INSERT INTO admin.RoleMenuAccess (RoleId, MenuCode, CanEdit) VALUES (@targetImporterLDTDRoleId, 'sales-targets-corp', 1);
END
IF NOT EXISTS (SELECT 1 FROM admin.RoleMenuAccess rma JOIN admin.Roles r ON rma.RoleId = r.Id WHERE r.Code = 'target_importer_hcrc')
BEGIN
    DECLARE @targetImporterHcrcRoleId INT = (SELECT Id FROM admin.Roles WHERE Code = 'target_importer_hcrc');
    INSERT INTO admin.RoleMenuAccess (RoleId, MenuCode, CanEdit) VALUES (@targetImporterHcrcRoleId, 'sales-targets-hcrc', 1);
END
GO

-- Bản 10.92 từng thêm 2 trang "Chỉ tiêu cả năm" (sales-targets-hcrc-year/
-- sales-targets-ldtd-year), cấp quyền cho 2 vai trò ở trên — ĐÃ BỎ Ở BẢN
-- 10.94 (theo yêu cầu người dùng, "KH doanh thu" khối năm giờ cộng dồn
-- Chỉ tiêu THÁNG đã có, không cần trang riêng nữa) — dọn sạch 2 dòng
-- quyền thừa nếu server ĐÃ chạy qua bản 10.92 (an toàn chạy lại nhiều lần,
-- DELETE không lỗi nếu chưa từng có dòng nào).
DELETE FROM admin.RoleMenuAccess WHERE MenuCode IN ('sales-targets-hcrc-year', 'sales-targets-ldtd-year');
GO

-- Migrate dữ liệu CŨ: mỗi tài khoản admin.AdminUsers đã có -> gán đúng nhóm
-- quyền tương ứng theo cột Role cũ (idempotent — chỉ thêm dòng CHƯA có).
INSERT INTO admin.AdminUserRoles (AdminUserId, RoleId)
SELECT u.Id, r.Id
FROM admin.AdminUsers u
JOIN admin.Roles r ON r.Code = u.Role
WHERE NOT EXISTS (SELECT 1 FROM admin.AdminUserRoles aur WHERE aur.AdminUserId = u.Id AND aur.RoleId = r.Id);
GO

-- ===== Bản 8.57 (theo yêu cầu người dùng): "Trạng thái kết nối" + "Giám
-- sát cấu trúc CSDL" — xem lib/connectionHealthChecker.js + lib/schemaMonitor.js
-- + routes/admin/connectionStatus.js + routes/admin/schemaMonitor.js. 2
-- MenuCode mới 'connection-status'/'schema-monitor' — CHƯA gán sẵn cho
-- vai trò nào (kể cả 'viewer' cũ) — admin tự gán qua trang "Vai trò" (xem
-- MENU_CATALOG, routes/admin/roles.js), đúng nguyên tắc "không tự cấp
-- quyền mới cho ai" đã áp dụng xuyên suốt dự án. =====

-- Kết quả kiểm tra kết nối THẬT gần nhất tới từng etl.DataSources — job nền
-- (etl/server.js, mỗi 15 phút) GHI ĐÈ lại mỗi lần chạy, KHÔNG phải lịch sử
-- (chỉ cần biết trạng thái NGAY BÂY GIỜ, không cần xem lại quá khứ kết nối
-- được/mất bao nhiêu lần).
IF OBJECT_ID('etl.DataSourceConnectionStatus', 'U') IS NULL
BEGIN
    CREATE TABLE etl.DataSourceConnectionStatus (
        DataSourceId  INT           NOT NULL PRIMARY KEY REFERENCES etl.DataSources(Id) ON DELETE CASCADE,
        IsConnected   BIT           NOT NULL,
        ErrorMessage  NVARCHAR(500) NULL,
        LastCheckedAt DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- "Giám sát Log CSDL" (bản 10.5, theo yêu cầu người dùng, sau sự cố thật
-- HCRC_DWH: transaction log phình to ~329GB chiếm gần hết ổ đĩa, không ai
-- biết tới khi admin tình cờ phát hiện) — kết quả kiểm tra dung lượng
-- transaction log gần nhất của MỌI kết nối SQL Server hệ thống biết tới
-- (CSDL lõi DWH/ADMIN/RP/API + mọi etl.DataSources Engine='mssql') — job
-- nền (etl/server.js, mỗi 15 phút, xem lib/logSpaceMonitor.js) GHI ĐÈ lại
-- mỗi lần chạy, KHÔNG phải lịch sử (chỉ cần biết tình trạng NGAY BÂY GIỜ).
-- ConnectionKey KHÔNG có khoá ngoại (khác DataSourceConnectionStatus ở
-- trên) vì gồm CẢ "core:DWH"/"core:ADMIN"/... (CSDL lõi, không có dòng
-- trong etl.DataSources) LẪN "ds:<Id>" (tham chiếu lỏng tới
-- etl.DataSources — nguồn bị xoá thì dòng trạng thái cũ tự nhiên không còn
-- cập nhật nữa, không cần ON DELETE CASCADE). LastAlertedAt dùng chống gửi
-- email cảnh báo lặp lại mỗi 15 phút khi vẫn còn vượt ngưỡng (xem
-- LOG_SPACE_ALERT_COOLDOWN_MINUTES).
IF OBJECT_ID('etl.LogSpaceStatus', 'U') IS NULL
BEGIN
    CREATE TABLE etl.LogSpaceStatus (
        ConnectionKey   NVARCHAR(100) NOT NULL PRIMARY KEY,
        DisplayName     NVARCHAR(200) NOT NULL,
        IsOk            BIT           NOT NULL,
        ErrorMessage    NVARCHAR(500) NULL,
        TotalLogSizeMB  DECIMAL(18,1) NULL,
        UsedLogPercent  DECIMAL(5,1)  NULL,
        IsOverThreshold BIT           NOT NULL DEFAULT 0,
        LastCheckedAt   DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        LastAlertedAt   DATETIME2(3)  NULL
    );
END
GO

-- Cấu trúc cột MỚI NHẤT (tên + kiểu dữ liệu) của mỗi bảng nguồn đang được
-- giám sát (xem lib/schemaMonitor.js:collectMonitoredTables — suy ra từ
-- etl.SyncJobs đang bật, KHÔNG phải danh sách khai tay riêng) — LUÔN GHI ĐÈ
-- mỗi lần chạy, dùng để SO SÁNH ở lần chạy KẾ TIẾP, không phải lịch sử (xem
-- etl.SchemaChangeLog bên dưới cho lịch sử thật).
IF OBJECT_ID('etl.SchemaSnapshots', 'U') IS NULL
BEGIN
    CREATE TABLE etl.SchemaSnapshots (
        DataSourceId INT           NOT NULL REFERENCES etl.DataSources(Id) ON DELETE CASCADE,
        SchemaName   NVARCHAR(100) NOT NULL,
        TableName    NVARCHAR(100) NOT NULL,
        ColumnsJson  NVARCHAR(MAX) NOT NULL,
        CapturedAt   DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_SchemaSnapshots PRIMARY KEY (DataSourceId, SchemaName, TableName)
    );
END
GO

-- Lịch sử MỌI thay đổi cấu trúc từng phát hiện được (cộng dồn, KHÔNG ghi
-- đè) — DetectedAt khớp ĐÚNG CapturedAt của SchemaSnapshots tại lần chạy
-- phát hiện ra thay đổi đó, nhờ vậy GET /schema-monitor nhận biết được thay
-- đổi nào thuộc "lần chạy gần nhất" (so khớp DetectedAt = CapturedAt hiện
-- tại) so với thay đổi của các lần chạy trước (vẫn giữ lại để xem/kiểm
-- toán, chỉ không còn hiện ở trạng thái "hiện tại" nữa).
IF OBJECT_ID('etl.SchemaChangeLog', 'U') IS NULL
BEGIN
    CREATE TABLE etl.SchemaChangeLog (
        Id           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        DataSourceId INT           NOT NULL REFERENCES etl.DataSources(Id) ON DELETE CASCADE,
        SchemaName   NVARCHAR(100) NOT NULL,
        TableName    NVARCHAR(100) NOT NULL,
        ChangeType   VARCHAR(20)   NOT NULL, -- 'added' | 'removed' | 'typeChanged'
        ColumnName   NVARCHAR(200) NOT NULL,
        OldValue     NVARCHAR(200) NULL,
        NewValue     NVARCHAR(200) NULL,
        DetectedAt   DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_SchemaChangeLog_Table ON etl.SchemaChangeLog (DataSourceId, SchemaName, TableName, DetectedAt);
END
GO

-- ===== Xác thực ngoài qua "HCRC Workspace" cho admin.AdminUsers — GIỐNG HỆT
-- cơ chế đã có ở rp-server/rp-db (app.Users/app.HcrcWorkspaceSettings), chỉ
-- đổi bảng/pool sang của etl ('ADMIN', etl/lib/hcrcWorkspaceClient.js). Xem
-- chú thích đầy đủ tại rp-db/schema.sql (app.Users: cột AuthSource/
-- CachedPasswordHash/app.HcrcWorkspaceSettings) — không lặp lại ở đây,
-- không khác gì về Ý NGHĨA từng cột. =====
IF COL_LENGTH('admin.AdminUsers', 'AuthSource') IS NULL
BEGIN
    ALTER TABLE admin.AdminUsers ADD
        AuthSource   VARCHAR(20)   NOT NULL DEFAULT 'local'
            CONSTRAINT CK_AdminUsers_AuthSource CHECK (AuthSource IN ('local', 'hcrcWorkspace')),
        Phone        NVARCHAR(50)  NULL,
        Department   NVARCHAR(200) NULL,
        Position     NVARCHAR(200) NULL,
        WorkLocation NVARCHAR(50)  NULL,
        LastSyncedAt DATETIME2(3)  NULL;
END
GO

-- PasswordHash trước đây NOT NULL (mọi tài khoản đều local) — tài khoản
-- AuthSource='hcrcWorkspace' (tạo qua "Đồng bộ tài khoản") không có mật khẩu
-- local nào để lưu — mirror rp-db/schema.sql.
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('admin.AdminUsers') AND name = 'PasswordHash' AND is_nullable = 0)
BEGIN
    ALTER TABLE admin.AdminUsers ALTER COLUMN PasswordHash NVARCHAR(200) NULL;
END
GO

-- Mật khẩu DỰ PHÒNG cho tài khoản AuthSource='hcrcWorkspace' — mirror
-- rp-db/schema.sql app.Users.CachedPasswordHash/CachedPasswordHashAt, xem
-- chú thích đầy đủ ở đó + etl/lib/adminAuth.js:verifyCredentials().
IF COL_LENGTH('admin.AdminUsers', 'CachedPasswordHash') IS NULL
BEGIN
    ALTER TABLE admin.AdminUsers ADD
        CachedPasswordHash   NVARCHAR(200) NULL,
        CachedPasswordHashAt DATETIME2(3)  NULL;
END
GO

-- Cấu hình DUY NHẤT (Id=1) cho tích hợp "HCRC Workspace" phía etl-admin —
-- mirror app.HcrcWorkspaceSettings (rp-db/schema.sql) Y HỆT, kể cả
-- FallbackMaxAgeDays NGAY TRONG CREATE TABLE (bảng MỚI hoàn toàn ở đây,
-- không cần mirror lại bước ALTER lịch sử riêng của rp-db cho cột đó). Xem
-- etl/lib/hcrcWorkspaceClient.js + etl/routes/admin/hcrcWorkspaceSettings.js.
IF OBJECT_ID('admin.HcrcWorkspaceSettings', 'U') IS NULL
BEGIN
    CREATE TABLE admin.HcrcWorkspaceSettings (
        Id                 INT            NOT NULL PRIMARY KEY CHECK (Id = 1),
        BaseUrl            NVARCHAR(300)  NOT NULL,
        ApiKeyEncrypted    NVARCHAR(500)  NOT NULL,
        VerifyPath         NVARCHAR(200)  NOT NULL DEFAULT '/api/external/verify-credentials',
        DirectoryPath      NVARCHAR(200)  NOT NULL DEFAULT '/api/external/users',
        IsEnabled          BIT            NOT NULL DEFAULT 0,
        LastSyncAt         DATETIME2(3)   NULL,
        LastSyncStatus     VARCHAR(20)    NULL,
        LastSyncError      NVARCHAR(1000) NULL,
        FallbackMaxAgeDays INT            NOT NULL DEFAULT 14,
        UpdatedAt          DATETIME2(3)   NOT NULL DEFAULT SYSUTCDATETIME()
    );
END
GO

-- DestinationDataSourceId (bản mới, theo yêu cầu người dùng — "Đồng bộ
-- điểm khách hàng" sang Loyalty_SYNC.dbo.HCRC_CSPOINT) — CHỈ dùng cho job
-- Type='push' (ĐẦU TIÊN của hệ thống ĐẨY dữ liệu RA 1 CSDL bên ngoài thay
-- vì chỉ đọc VÀO dwh.ReportFacts, xem etl/jobs/pushCsPointSync.js):
-- DataSourceId (cột ĐÃ CÓ) vẫn đóng vai NGUỒN (DSMART16 - Live) đúng như
-- job Type='table'; cột MỚI này trỏ ĐÍCH (vd "BRSERV-DBTG - Loyalty_SYNC")
-- — NULL cho mọi job Type='table'/'custom' hiện có (không ảnh hưởng gì).
-- An toàn chạy lại nhiều lần.
IF COL_LENGTH('etl.SyncJobs', 'DestinationDataSourceId') IS NULL
BEGIN
    ALTER TABLE etl.SyncJobs ADD DestinationDataSourceId INT NULL REFERENCES etl.DataSources(Id);
END
GO

-- Sheet "Recap 2" MỚI của báo cáo ASM (19/12/2026, theo yêu cầu người
-- dùng — "quy hoạch ngành hàng", xem bc-asm.md mục Recap 2 + lib/asmRunner.js)
-- — 2 cột MỚI nhập tay NGAY TRONG file "Tồn min ASM" hiện có (sheet "Ton
-- min ASM"), CÙNG 1 dòng (MaDiem, MaHang) đã khai — KHÔNG đổi ý nghĩa
-- TonMin/TenChungTPTS đã có:
--     (Bản 14.64: báo cáo KHÔNG còn dùng DS2026DuKien, doanh số ở Recap 2 lấy từ số thực bán.)
--   - DS2026DuKien — Doanh số DỰ KIẾN (nhập tay, theo đúng năm đang quy
--     hoạch — KHÔNG hardcode năm 2026 trong tên cột, chỉ là tên gọi quen
--     theo thời điểm làm tính năng) cho ĐÚNG mã này tại ĐÚNG siêu thị này
--     — dùng tính "DS mã quy hoạch"/Pareto 80% ở Recap 2. NULL = mã đó
--     KHÔNG tính vào các cột doanh số/Pareto của Recap 2 (không báo lỗi).
--   - LaMaCore — cờ đánh dấu mã Core (nhập tay) — dùng tính "Mã Core trong
--     QH"/"DS mã Core trong QH" ở Recap 2. Ô để trống trong file thì lúc
--     nhập tự tra etl.CoreItemList (bản 14.61).
IF COL_LENGTH('etl.AsmTonMinTargets', 'DS2026DuKien') IS NULL
BEGIN
    ALTER TABLE etl.AsmTonMinTargets ADD
        DS2026DuKien DECIMAL(18,4) NULL,
        LaMaCore     BIT           NOT NULL DEFAULT 0;
END
GO

-- LaMaCoreNhapTay (bản 14.61) — đúng giá trị người dùng gõ ở cột LaMaCore trong file
-- (NULL = để trống); LaMaCore là giá trị đang dùng (gõ tay, hoặc tự tra từ
-- etl.CoreItemList). Tách 2 cột để file xuất ra rồi nhập lại không biến mã tự tra thành
-- mã gõ tay và không mất số 0 đã gõ.
IF COL_LENGTH('etl.AsmTonMinTargets', 'LaMaCoreNhapTay') IS NULL
BEGIN
    ALTER TABLE etl.AsmTonMinTargets ADD LaMaCoreNhapTay BIT NULL;
    -- Trước bản này LaMaCore = 1 chỉ có thể do người dùng gõ.
    EXEC('UPDATE etl.AsmTonMinTargets SET LaMaCoreNhapTay = 1 WHERE LaMaCore = 1');
END
GO

-- etl.AsmNganhHangNhom — sheet MỚI "Nhom nganh hang" trong CÙNG file nhập
-- "Tồn min ASM" (xem etl/lib/asmTonMinTargetsImport.js) — gán "Nhóm lớn"
-- (vd "Tươi sống"/"FMCG", gõ tay TUỲ Ý — KHÔNG enum cứng, admin tự đặt
-- tên nhóm) cho ĐÚNG 1 ngành hàng TẠI 1 siêu thị cụ thể (xác nhận người
-- dùng: 1 ngành hàng CÓ THỂ xếp nhóm KHÁC NHAU tuỳ siêu thị, KHÔNG phải
-- thuộc tính cố định toàn chuỗi của ngành hàng đó — khoá UNIQUE theo
-- (MaDiem, MaNganhHang), KHÔNG chỉ MaNganhHang). Dùng để Recap 2 nhóm/gộp
-- dòng theo đúng Nhóm lớn → Ngành hàng trước khi liệt kê, có dòng "Cộng"
-- theo từng nhóm + dòng Tổng cuối cùng (giống ảnh mẫu người dùng gửi).
IF OBJECT_ID('etl.AsmNganhHangNhom', 'U') IS NULL
BEGIN
    CREATE TABLE etl.AsmNganhHangNhom (
        Id           INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
        MaDiem       NVARCHAR(50)  NOT NULL,
        MaNganhHang  NVARCHAR(50)  NOT NULL,
        NhomLon      NVARCHAR(100) NOT NULL,
        ImportedAt   DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy   NVARCHAR(50)  NULL,
        CONSTRAINT UX_AsmNganhHangNhom_MaDiem_MaNganhHang UNIQUE (MaDiem, MaNganhHang)
    );
END
GO

-- etl.DwhMaintenanceRuns / DwhMaintenanceSteps (bản 14.60) — lịch sử job bảo trì
-- index HCRC_DWH (etl/jobs/dwhIndexMaintenance.js), hiện ở trang "Bảo trì DWH".
-- 1 dòng Runs = 1 lượt chạy; 1 dòng Steps = 1 index hoặc 1 bảng thống kê đã xử lý.
IF OBJECT_ID('etl.DwhMaintenanceRuns', 'U') IS NULL
BEGIN
    CREATE TABLE etl.DwhMaintenanceRuns (
        Id           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        TriggeredBy  NVARCHAR(50)   NULL,      -- NULL = tự chạy theo lịch, có giá trị = tài khoản bấm "Chạy ngay"
        Status       VARCHAR(10)    NOT NULL,  -- 'RUNNING' | 'SUCCESS' | 'WARNING' (xong nhưng có index lỗi) | 'FAILED'
        ErrorMessage NVARCHAR(1000) NULL,
        StartedAt    DATETIME2(3)   NOT NULL,
        FinishedAt   DATETIME2(3)   NULL
    );
    CREATE INDEX IX_DwhMaintenanceRuns_StartedAt ON etl.DwhMaintenanceRuns (StartedAt DESC);
END
GO

IF OBJECT_ID('etl.DwhMaintenanceSteps', 'U') IS NULL
BEGIN
    CREATE TABLE etl.DwhMaintenanceSteps (
        Id            BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        RunId         INT            NOT NULL REFERENCES etl.DwhMaintenanceRuns(Id) ON DELETE CASCADE,
        StepType      VARCHAR(12)    NOT NULL,  -- 'REORGANIZE' | 'REBUILD' | 'STATISTICS'
        ObjectName    NVARCHAR(400)  NOT NULL,
        Fragmentation DECIMAL(5,1)   NULL,      -- % phân mảnh TRƯỚC khi xử lý
        PageCount     BIGINT         NULL,
        ErrorMessage  NVARCHAR(1000) NULL,
        StartedAt     DATETIME2(3)   NOT NULL,
        FinishedAt    DATETIME2(3)   NULL
    );
    CREATE INDEX IX_DwhMaintenanceSteps_RunId ON etl.DwhMaintenanceSteps (RunId, Id);
END
GO
