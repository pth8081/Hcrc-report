/* dwh/schema.sql — Cấu trúc bảng Data Warehouse trung tâm HCRC.
   Giả định CSDL Data Warehouse đã được tạo sẵn (ví dụ HCRC_DWH) — script này chỉ
   tạo schema "dwh" + bảng bên trong, KHÔNG tạo CSDL mới. An toàn chạy lại
   nhiều lần (mọi CREATE đều kiểm tra tồn tại trước).

   dwh giờ CHỈ CÒN dwh.ReportFacts — thuần dữ liệu. Mọi cấu hình/trạng thái
   vận hành đã chuyển sang các CSDL quản trị riêng của từng server:
     - app.ReportCatalog (định nghĩa báo cáo)              -> HCRC_RP (rp-db/schema.sql)
     - etl.SyncState / etl.SyncLog / etl.DataSources / etl.SyncJobs
                                                              -> HCRC_ETL (etl-db/schema.sql)
   Lý do: đây là cấu hình/trạng thái vận hành của từng server, không phải dữ
   liệu báo cáo — và mỗi server tự có CSDL quản trị riêng, tách biệt hoàn
   toàn (xem tài liệu kiến trúc "Quản Trị ETL HCRC"). */

/* ===== KHUYẾN NGHỊ VẬN HÀNH: bật READ_COMMITTED_SNAPSHOT (RCSI) =====
   ⚠️ ĐÃ BẬT TRÊN SERVER THẬT (26/11/2026, DBA xác nhận qua SSMS) — CSDL
   `HCRC_DWH` trên server `BRSERVERDTT` đã chạy lệnh dưới đây, kiểm tra lại
   bằng `SELECT is_read_committed_snapshot_on FROM sys.databases WHERE
   name = 'HCRC_DWH'` trả về `1`. GHI LẠI Ở ĐÂY để DBA SAU NÀY không tưởng
   nhầm đây vẫn là việc CHƯA làm rồi chạy lại ALTER DATABASE không cần
   thiết (vô hại nếu chạy lại — SET ON khi đã ON là no-op — nhưng
   `WITH ROLLBACK IMMEDIATE` vẫn huỷ mọi giao dịch đang mở lúc đó, không
   nên làm giữa giờ hành chính nếu không thật sự cần). Dựng server THẬT
   KHÁC/MỚI (CSDL DWH khác) — vẫn cần tự chạy lại ĐÚNG 1 lần theo hướng
   dẫn bên dưới, lệnh này KHÔNG nằm trong file `.sql` nào chạy tự động.

   ALTER DATABASE ... SET READ_COMMITTED_SNAPSHOT ON cần WITH ROLLBACK
   IMMEDIATE để áp dụng ngay (buộc huỷ MỌI giao dịch khác đang mở trên CSDL
   này), không an toàn chạy tự động trong 1 script "chạy lại nhiều lần
   được" như file này — DBA tự chạy 1 lần vào cửa sổ bảo trì, KHÔNG có kết
   nối nào khác đang hoạt động:

     ALTER DATABASE CURRENT SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;

   LÝ DO CẦN: etl/lib/upsert.js ghi dwh.ReportFacts bằng transaction DELETE
   (dọn lịch sử) + MERGE, có thể mang HÀNG NGHÌN dòng/lượt (xem chú thích
   đầu file đó). Mặc định SQL Server dùng khoá dòng kiểu READ COMMITTED —
   khi số khoá dòng giữ trong 1 statement vượt ngưỡng (~5000), SQL Server tự
   ĐỘNG LEO THANG lên khoá cấp TRANG/BẢNG, có thể khoá cả bảng
   dwh.ReportFacts trong suốt transaction ETL — mọi SELECT của rp-server/
   api-server (bất kỳ Domain nào khác, không chỉ domain đang đồng bộ) bị
   CHẶN/timeout đúng lúc chạy ETL (mặc định mỗi job 15 phút/lần, SUỐT NGÀY,
   không chỉ ban đêm — xác nhận qua sự cố thật người dùng gặp "Failed to
   fetch"/"Lỗi 504" ở NHIỀU báo cáo không liên quan nhau cùng lúc, lúc
   19h-20h, khớp đúng cơ chế này trước khi bật RCSI). RCSI cho SELECT đọc
   bản snapshot (không cần khoá, không bị writer chặn) mà KHÔNG đổi bất kỳ
   hành vi ghi nào — writer vẫn khoá như cũ, chỉ reader không còn chờ
   writer nữa. Đánh đổi: tempdb dùng nhiều hơn (lưu version store) — bảng
   dwh.ReportFacts hiện tại không lớn tới mức đáng lo, giám sát dung lượng
   tempdb nếu dữ liệu tăng nhiều về sau. */

IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = 'dwh')
BEGIN
    EXEC('CREATE SCHEMA dwh');
END
GO

-- Bảng sự kiện trung tâm: mọi domain báo cáo nằm trong một bảng, phân biệt bằng
-- cột Domain. Dimensions/Measures lưu JSON để linh hoạt theo từng loại báo cáo;
-- SourceSystem + Domain + EntityCode + EventDate là khoá nghiệp vụ dùng để
-- upsert (xem etl/lib/upsert.js). EventDate NẰM TRONG khoá (khác thiết kế cũ
-- chỉ 3 cột đầu) để job có bật KeepHistory (etl.SyncJobs, xem etl-db/schema.sql)
-- giữ được 1 dòng RIÊNG mỗi ngày, không bị ngày sau ghi đè — job KHÔNG bật
-- KeepHistory vẫn chỉ có đúng 1 dòng/thực thể như trước, do
-- etl/lib/upsert.js tự dọn dòng khác EventDate trước khi MERGE (invariant
-- "1 dòng/thực thể" giờ đảm bảo ở TẦNG ỨNG DỤNG thay vì tầng CSDL, để 1
-- bảng phục vụ được cả 2 kiểu domain). Thêm cột trích xuất PERSISTED từ
-- JSON khi có báo cáo thực sự cần lọc/nhóm nhanh theo trường đó — không
-- thêm trước khi cần.
IF OBJECT_ID('dwh.ReportFacts', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.ReportFacts (
        Id            BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        SourceSystem  VARCHAR(50)   NOT NULL,
        Domain        VARCHAR(50)   NOT NULL,
        EntityCode    NVARCHAR(100) NULL,
        EventDate     DATE          NOT NULL,
        Dimensions    NVARCHAR(MAX) NOT NULL,
        Measures      NVARCHAR(MAX) NULL,
        SyncedAt      DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UX_ReportFacts_Source_Domain_Entity_Date
            UNIQUE (SourceSystem, Domain, EntityCode, EventDate)
    );
    CREATE INDEX IX_ReportFacts_Domain_Date
        ON dwh.ReportFacts (Domain, EventDate DESC) INCLUDE (SourceSystem, EntityCode);
END
GO

-- IX_ReportFacts_Domain_Entity_Date (bản 9.87, theo sự cố thật người dùng
-- gặp 20-21/10/2026 — báo cáo "Core stock = 0" (Mart/Minimart) VÀ "Top bán
-- chạy đang tồn kho = 0" VẪN Timeout/cạn connection pool (tarn/PendingOperation.js)
-- SAU KHI đã bound quét domain lớn còn 35 ngày ở bản 9.83 — chẩn đoán lại kỹ
-- hơn phát hiện bản 9.83 CHỈ sửa đúng 1 hàm (loadLatestDimensionsForDomain,
-- quét TOÀN domain không lọc EntityCode), trong khi 4 hàm CÒN LẠI ở
-- rp-server/lib/reportFactsHelpers.js (loadLatestMeasureBefore/
-- loadLatestMeasure/loadLatestMeasureWithDate/loadSumOnDate — dùng cho CẢ
-- "Core stock = 0" lẫn "Top bán chạy tồn kho = 0" để tra tồn kho/bán hàng
-- theo ĐÚNG danh sách EntityCode đã biết) đều lọc
-- "WHERE Domain = @domain AND EntityCode IN (...)" nhưng KHÔNG CÓ INDEX NÀO
-- seek được theo cặp (Domain, EntityCode): UX_ReportFacts_Source_Domain_Entity_Date
-- có SourceSystem làm cột ĐẦU (không xuất hiện trong WHERE của 4 hàm trên);
-- IX_ReportFacts_Domain_Date chỉ sort theo (Domain, EventDate), EntityCode
-- CHỈ nằm ở INCLUDE (không seek được) — SQL Server phải quét TOÀN BỘ dòng
-- của Domain đó (lọc EventDate gần như không giảm được bao nhiêu vì
-- "before hôm nay"/"đúng hôm nay" vẫn khớp hầu hết lịch sử) rồi mới lọc
-- EntityCode trong bộ nhớ — với domain tồn kho 5-11 triệu dòng
-- (tonkho_sku/tonkho_chitiet_sku, xem bc-core-ton-kho-0.md), MỖI lô tối đa
-- 1900 EntityCode (ENTITY_CODE_CHUNK_SIZE) gọi SONG SONG (Promise.all) giữ
-- connection CSDL rất lâu — vài báo cáo chạy cùng lúc cạn hết pool. Index
-- MỚI cho SQL Server SEEK thẳng đúng vài trăm/nghìn EntityCode cần, INCLUDE
-- Measures để khỏi lookup lại bảng gốc (4 hàm trên chỉ cần EntityCode/
-- EventDate — đã là cột khoá — và Measures).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_Domain_Entity_Date' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_Domain_Entity_Date
        ON dwh.ReportFacts (Domain, EntityCode, EventDate DESC) INCLUDE (Measures);
END
GO

-- Nâng cấp từ bản trước: khoá UNIQUE cũ (SourceSystem, Domain, EntityCode,
-- KHÔNG có EventDate) khiến MỌI domain đều bị ghi đè, không job nào giữ
-- được lịch sử dù bật KeepHistory. An toàn đổi cho job KeepHistory=0 (xem
-- etl/lib/upsert.js) vì code tự dọn dòng khác EventDate trước khi MERGE —
-- hành vi "1 dòng/thực thể" giữ nguyên, chỉ chuyển từ CSDL sang ứng dụng.
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UX_ReportFacts_Source_Domain_Entity')
BEGIN
    ALTER TABLE dwh.ReportFacts DROP CONSTRAINT UX_ReportFacts_Source_Domain_Entity;
END
IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UX_ReportFacts_Source_Domain_Entity_Date')
BEGIN
    ALTER TABLE dwh.ReportFacts ADD CONSTRAINT UX_ReportFacts_Source_Domain_Entity_Date
        UNIQUE (SourceSystem, Domain, EntityCode, EventDate);
END
GO

-- CHECK chống chuỗi rỗng/toàn khoảng trắng lọt vào khoá nghiệp vụ (etl job
-- cấu hình sai SourceSystem/Domain = '' vẫn PASS NOT NULL nhưng vô nghĩa,
-- vỡ mọi truy vấn lọc theo domain phía report). Không CHECK theo danh sách
-- domain cố định (enum) vì domain là do từng job etl tự đặt, không có danh
-- mục tập trung để đối chiếu — chỉ chặn rỗng, không đoán giá trị nghiệp vụ.
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_ReportFacts_SourceSystem_NotEmpty')
BEGIN
    ALTER TABLE dwh.ReportFacts WITH CHECK ADD CONSTRAINT CK_ReportFacts_SourceSystem_NotEmpty
        CHECK (LEN(LTRIM(RTRIM(SourceSystem))) > 0);
END
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_ReportFacts_Domain_NotEmpty')
BEGIN
    ALTER TABLE dwh.ReportFacts WITH CHECK ADD CONSTRAINT CK_ReportFacts_Domain_NotEmpty
        CHECK (LEN(LTRIM(RTRIM(Domain))) > 0);
END
GO

-- EntityCode NULL-able (khác SalesTargets.EntityCode NOT NULL bên dưới) —
-- CÓ CHỦ ĐÍCH: một số Domain là số liệu tổng hợp toàn công ty/không gắn 1
-- thực thể cụ thể (vd tổng doanh thu toàn hệ thống theo ngày), lúc đó
-- EntityCode để NULL hợp lệ. SQL Server coi 2 giá trị NULL là TRÙNG NHAU khi
-- kiểm tra UNIQUE (khác chuẩn ANSI/Postgres coi NULL<>NULL) — nên khoá
-- UX_ReportFacts_Source_Domain_Entity_Date phía trên vẫn chỉ cho phép ĐÚNG 1
-- dòng/ngày khi EntityCode NULL, invariant "1 dòng/thực thể" (etl/lib/upsert.js)
-- không hề bị nới lỏng bởi cột nullable này.
-- KHÔNG có FK từ EntityCode tới 1 bảng dimension tập trung — thiết kế hiện
-- tại CHƯA có bảng dimension liệt kê mọi mã thực thể hợp lệ theo từng
-- SourceSystem (mỗi job etl tự biết mã thực thể của nguồn nó đồng bộ), nên
-- CSDL không tự kiểm tra được EntityCode có "thật" hay không — rủi ro nhập
-- sai mã bị đẩy hết sang tầng ứng dụng (etl job + validate phía nhập tay
-- dwh.SalesTargets). Muốn khoá chặt hơn cần thêm 1 bảng dimension trung tâm
-- (thay đổi kiến trúc lớn, chưa làm ở đây vì chưa có yêu cầu nghiệp vụ cụ thể).

-- Chỉ tiêu (target/KPI) nhập tay theo tháng, TÁCH BẢNG RIÊNG khỏi
-- dwh.ReportFacts (không chung Domain) — để có thể GRANT quyền GHI ở mức
-- ĐÚNG BẢNG này cho 1 tài khoản hẹp (vd "dwh_target_importer", xem
-- dwh/grants.sql), không đụng gì tới dwh.ReportFacts. SQL Server không giới
-- hạn GRANT theo từng dòng/Domain trong 1 bảng, nên tách bảng là cách duy
-- nhất đạt least-privilege thật ở đây.
--
-- Domain khớp với dwh.ReportFacts.Domain của báo cáo áp dụng chỉ tiêu này
-- (vd cùng domain doanh thu chi nhánh) — dùng để phân biệt khi nhiều báo
-- cáo khác nhau đều cần chỉ tiêu riêng. PeriodMonth LUÔN là ngày 1 của
-- tháng áp dụng (vd '2026-08-01' cho chỉ tiêu tháng 8/2026) — nhập cuối
-- tháng trước, dùng suốt tháng đó. TargetsJson linh hoạt (giống Measures
-- bên ReportFacts) — mỗi lần nhập, tên cột trong file Excel (ngoài mã siêu
-- thị + tháng) trở thành đúng tên khoá trong JSON này, không cố định trước
-- trong code (xem etl/lib/salesTargetsImport.js).
IF OBJECT_ID('dwh.SalesTargets', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.SalesTargets (
        Id            BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Domain        VARCHAR(50)   NOT NULL,
        EntityCode    NVARCHAR(100) NOT NULL,
        PeriodMonth   DATE          NOT NULL,
        TargetsJson   NVARCHAR(MAX) NOT NULL,
        ImportedAt    DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy    NVARCHAR(50)  NULL,
        CONSTRAINT UX_SalesTargets_Domain_Entity_Period
            UNIQUE (Domain, EntityCode, PeriodMonth)
    );
    CREATE INDEX IX_SalesTargets_Domain_Period
        ON dwh.SalesTargets (Domain, PeriodMonth DESC) INCLUDE (EntityCode);
END
GO

-- Cùng lý do CK_ReportFacts_*_NotEmpty phía trên: chặn chuỗi rỗng/toàn
-- khoảng trắng lọt vào khoá nghiệp vụ khi nhập chỉ tiêu tay (etl/lib/salesTargetsImport.js).
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_SalesTargets_Domain_NotEmpty')
BEGIN
    ALTER TABLE dwh.SalesTargets WITH CHECK ADD CONSTRAINT CK_SalesTargets_Domain_NotEmpty
        CHECK (LEN(LTRIM(RTRIM(Domain))) > 0);
END
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_SalesTargets_EntityCode_NotEmpty')
BEGIN
    ALTER TABLE dwh.SalesTargets WITH CHECK ADD CONSTRAINT CK_SalesTargets_EntityCode_NotEmpty
        CHECK (LEN(LTRIM(RTRIM(EntityCode))) > 0);
END
GO

/* ===== Tối ưu lọc theo Dimensions =====
   Lọc báo cáo theo bất kỳ field nào NGOÀI entityCode/eventDate/sourceSystem
   đều dịch thành JSON_VALUE(Dimensions, '$.field') (xem
   rp-server/lib/reportEngine.js và api-server/lib/reportEngine.js —
   resolveColumn()) — không index được, SQL Server phải quét + parse JSON
   của TỪNG DÒNG trong Domain đó mỗi lần lọc. Với Domain còn ít dữ liệu
   không đáng bận tâm; khi ĐÃ XÁC ĐỊNH RÕ một báo cáo cụ thể chậm vì lọc theo
   1 field Dimensions cố định, thêm CỘT TRÍCH XUẤT PERSISTED + INDEX cho
   đúng field đó (không thêm hàng loạt "phòng khi cần" — mỗi cột persisted
   tốn thêm chỗ lưu + chi phí tính lại mỗi lần ETL upsert dòng đó).

   Mẫu (đổi 'deptCode' + NVARCHAR(100) cho đúng field/kiểu dữ liệu thật):

     ALTER TABLE dwh.ReportFacts
       ADD DeptCode AS CAST(JSON_VALUE(Dimensions, '$.deptCode') AS NVARCHAR(100)) PERSISTED;
     CREATE INDEX IX_ReportFacts_DeptCode
       ON dwh.ReportFacts (DeptCode) INCLUDE (Domain, EventDate);

   Sau đó khai thêm đúng 1 dòng vào PERSISTED_DIMENSION_COLUMNS trong CẢ 2
   bản reportEngine.js (rp-server VÀ api-server — bản sao cố ý trùng lặp,
   xem chú thích đầu file đó) để câu lọc TỰ ĐỘNG chuyển sang dùng cột mới
   này thay vì JSON_VALUE(...) — không cần sửa gì khác. */

-- MaNCC/MaHang (bản 11.15, theo báo cáo người dùng — lọc/mở dropdown
-- "Nhà cung cấp"/"Mã hàng" ở báo cáo "Đơn đặt hàng"/"Đơn nhập hàng" (domain
-- don_dat_hang, nhiều năm lịch sử + nhánh ON_ORDER/FN_ORDER — xem
-- bc-don-dat-hang.md) tải rất chậm — ÁP DỤNG ĐÚNG mẫu "Tối ưu lọc theo
-- Dimensions" ở trên, lần đầu dùng tới cơ chế này. Cùng 2 field name này
-- cũng được domain tonkho_chitiet_sku/doanhthu_sku_nganhhang dùng lại
-- (cùng ý nghĩa Mã NCC/Mã hàng) nên được lợi LUÔN, không cần thêm cột
-- riêng cho từng domain.
--
-- SỬA bản 11.16 (sự cố thật trên CSDL production — ALTER TABLE ... ADD ...
-- PERSISTED buộc SQL Server tính + GHI VẬT LÝ giá trị mới cho TOÀN BỘ dòng
-- hiện có trong dwh.ReportFacts, trong ĐÚNG 1 transaction — bảng lớn nên
-- log transaction tràn giữa chừng, lỗi "The transaction log for database
-- ... is full due to 'ACTIVE_TRANSACTION'", SQL Server tự huỷ/rollback,
-- CẢ 2 CỘT ĐỀU CHƯA ĐƯỢC TẠO dù lệnh chạy "xong"/không báo đỏ ở khung chọn
-- lệnh — phải đọc kỹ tab Messages mới thấy lỗi thật): BỎ `PERSISTED` — vẫn
-- là cột TÍNH TỪ Dimensions (đọc/lọc/đánh index y hệt, KHÔNG đổi API/code
-- JS nào), nhưng ALTER TABLE lúc này CHỈ đổi metadata (gần như tức thì,
-- KHÔNG rewrite dữ liệu từng dòng) — phần "nặng" dồn hẳn sang CREATE INDEX
-- (vốn ít tốn log hơn 1 ALTER TABLE ADD PERSISTED, nhất là với
-- SORT_IN_TEMPDB = ON để đẩy bớt I/O/log sắp xếp sang tempdb thay vì log
-- CSDL chính).
IF COL_LENGTH('dwh.ReportFacts', 'MaNCC') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD MaNCC AS CAST(JSON_VALUE(Dimensions, '$.MaNCC') AS NVARCHAR(50));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_MaNCC' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_MaNCC ON dwh.ReportFacts (MaNCC) INCLUDE (Domain, EventDate)
      WITH (SORT_IN_TEMPDB = ON);
END
GO

IF COL_LENGTH('dwh.ReportFacts', 'MaHang') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD MaHang AS CAST(JSON_VALUE(Dimensions, '$.MaHang') AS NVARCHAR(50));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_MaHang' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_MaHang ON dwh.ReportFacts (MaHang) INCLUDE (Domain, EventDate)
      WITH (SORT_IN_TEMPDB = ON);
END
GO

-- MaNganhHang (bản 11.19 — sự cố thật, log lỗi timeout 90000ms của người
-- dùng cả /run lẫn /filter-options/nganhHang ở báo cáo "Đơn đặt hàng" —
-- NGANH_HANG_FILTER trước đây field 'nganhHang' KHÔNG khớp tên cột THẬT
-- 'MaNganhHang' lưu trong Dimensions, đã sửa thêm `column: 'MaNganhHang'`
-- ở seedPurchaseOrderReports.js; thêm cột persisted-như-không-PERSISTED +
-- index này để câu lọc NHANH LUÔN, đúng mẫu đã sửa ở MaNCC/MaHang bản
-- 11.16 — KHÔNG dùng PERSISTED để tránh lặp lại sự cố tràn log transaction
-- production đã gặp).
IF COL_LENGTH('dwh.ReportFacts', 'MaNganhHang') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD MaNganhHang AS CAST(JSON_VALUE(Dimensions, '$.MaNganhHang') AS NVARCHAR(50));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_MaNganhHang' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_MaNganhHang ON dwh.ReportFacts (MaNganhHang) INCLUDE (Domain, EventDate)
      WITH (SORT_IN_TEMPDB = ON);
END
GO

-- MaHangHienThi (bản 11.38, SỬA LỖI HIỆU NĂNG THẬT — báo cáo người dùng
-- "BRG Weekly Post xuất file bị treo") — lib/brgWeeklyPostCore.js:fetchCurrentStock()
-- lọc tồn kho domain 'tonkho_chitiet_sku' bằng `JSON_VALUE(Dimensions,
-- '$.MaHangHienThi') IN (...)` KHÔNG qua index nào (hàm JSON_VALUE() không
-- SARGable nếu gọi trực tiếp trong WHERE) — domain này là "1 dòng/(chi
-- nhánh, mã hàng)" cho TOÀN BỘ danh mục hàng của CẢ CHUỖI (xem
-- "bc-ton-kho-chi-tiet.md" mục 3), dù đã giới hạn ĐÚNG 1 ngày (EventDate =
-- ngày đồng bộ gần nhất) vẫn có thể hàng trăm nghìn dòng (số siêu thị ×
-- số mã hàng CẢ danh mục, không riêng SKU khuyến mãi) — SQL Server phải
-- QUÉT HẾT + tính JSON_VALUE() từng dòng mới biết có khớp hay không, khác
-- hẳn các báo cáo "đọc CSDL trực tiếp" KHÁC trong hệ thống (luôn lọc qua
-- cột persisted-như-không-PERSISTED + index riêng như MaHang/MaNCC/
-- MaNganhHang ở trên) — đây là lý do DUY NHẤT đúng domain/hàm này chậm,
-- không phải lỗi chung của mọi báo cáo đọc thẳng Data Warehouse. Thêm cột
-- + index theo ĐÚNG mẫu đã dùng cho 3 cột trên, rồi SỬA lại câu truy vấn ở
-- fetchCurrentStock() lọc THẲNG theo cột này thay vì gọi JSON_VALUE() —
-- chuyển từ QUÉT TOÀN BẢNG sang TÌM THEO INDEX (index seek), nhanh như mọi
-- báo cáo khác. KHÔNG dùng PERSISTED (cùng lý do đã ghi ở MaNganhHang —
-- tránh lặp lại sự cố tràn log transaction production đã gặp ở bản 11.16).
IF COL_LENGTH('dwh.ReportFacts', 'MaHangHienThi') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD MaHangHienThi AS CAST(JSON_VALUE(Dimensions, '$.MaHangHienThi') AS NVARCHAR(50));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_MaHangHienThi' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    -- Khoá index = ĐÚNG mẫu 3 cột trên (MaHang/MaNCC/MaNganhHang) — seek
    -- RIÊNG từng mã hàng (rất chọn lọc: 1 mã hàng chỉ có vài chục dòng/
    -- ngày, mỗi siêu thị 1 dòng), Domain/EventDate lọc tiếp qua INCLUDE
    -- (không cần lookup thêm) — khác hẳn khoá (Domain, Mã, Ngày) sẽ seek
    -- theo Domain TRƯỚC (kém chọn lọc hơn nhiều, cả domain cộng dồn nhiều
    -- ngày).
    CREATE INDEX IX_ReportFacts_MaHangHienThi ON dwh.ReportFacts (MaHangHienThi) INCLUDE (Domain, EventDate)
      WITH (SORT_IN_TEMPDB = ON);
END
GO

-- MaChiNhanh (bản 11.51, SỬA LỖI HIỆU NĂNG THẬT — theo báo cáo người dùng
-- "các báo cáo vận hành khác cũng tải rất chậm, có thể cùng lỗi với MKT")
-- — lib/topSellingZeroStockRunner.js ("Top bán chạy đang tồn kho = 0") lọc
-- theo chi nhánh người dùng chọn bằng `JSON_VALUE(Dimensions,
-- '$.MaChiNhanh') IN (...)` NGAY TRONG WHERE của câu truy vấn TÍNH TỔNG Qty
-- bán mỗi thực thể (quét domain `salesDomain` cả khoảng ngày xếp hạng) —
-- ĐÚNG lớp lỗi đã sửa ở MaHangHienThi (bản 11.38): JSON_VALUE() không
-- SARGable, không qua được index nào, buộc QUÉT HẾT domain trong khoảng
-- ngày rồi mới loại bỏ chi nhánh không khớp — thay vì SEEK thẳng theo chi
-- nhánh đã chọn. Thêm cột + index ĐÚNG mẫu 4 cột trên, sửa lại câu lọc ở
-- topSellingZeroStockRunner.js dùng cột này thay vì JSON_VALUE().
IF COL_LENGTH('dwh.ReportFacts', 'MaChiNhanh') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD MaChiNhanh AS CAST(JSON_VALUE(Dimensions, '$.MaChiNhanh') AS NVARCHAR(50));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_MaChiNhanh' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_MaChiNhanh ON dwh.ReportFacts (MaChiNhanh) INCLUDE (Domain, EventDate)
      WITH (SORT_IN_TEMPDB = ON);
END
GO

-- LoaiGiaoDich/SoDon/MaDiem (bản 11.51, SỬA LỖI HIỆU NĂNG THẬT — CÙNG đợt
-- điều tra "báo cáo vận hành chậm" ở trên) — lib/donDatHangTonKhoHelper.js
-- (dùng CHUNG cho "Core stock = 0 (Mart/Minimart)" VÀ "Top bán chạy đang
-- tồn kho = 0" khi bật `useDonDatHangForNcc`, xem bc-ton-kho-0.md/
-- bc-core-ton-kho-0.md) đọc domain `don_dat_hang` — domain này BẬT "Giữ
-- lịch sử theo ngày" (KeepHistory=1), tích luỹ RẤT NHIỀU dòng qua nhiều
-- năm — CẢ 3 câu truy vấn ở file đó lọc/JOIN/GROUP BY hoàn toàn bằng
-- `JSON_VALUE(Dimensions, '$.LoaiGiaoDich'/'$.SoDon'/'$.MaDiem')` KHÔNG qua
-- index nào — ĐẶC BIỆT `loadLatestNccReceivedByEntity()` (dùng cho "Core
-- stock = 0") quét KHÔNG GIỚI HẠN NGÀY (đúng yêu cầu nghiệp vụ — mặt hàng
-- Core có thể lâu chưa nhập lại), và `queryChoNhapNcc()`'s CTE `PerOrder`
-- JOIN lại `dwh.ReportFacts` theo `JSON_VALUE(...)='$.SoDon'`/`'$.MaDiem'`
-- CŨNG không giới hạn ngày phía nhận hàng (333) — đã ghi chú trước ở
-- donDatHangTonKhoHelper.js bản 10.3/9.95 là "CHƯA áp dụng giới hạn, cần bổ
-- sung index sau nếu gặp chậm thật" — ĐÃ xảy ra, bổ sung ở đây. Thêm 3 cột
-- + index ĐÚNG mẫu trên, sửa lại 3 hàm ở donDatHangTonKhoHelper.js lọc/JOIN
-- THẲNG theo các cột này thay vì JSON_VALUE() — JOIN giữa 2 tập dữ liệu
-- của CÙNG domain giờ là JOIN giữa 2 CỘT THẬT (SoDon/MaDiem), SQL Server
-- seek được qua index thay vì phải tính JSON_VALUE() cho TOÀN BỘ dòng của
-- domain để so khớp.
IF COL_LENGTH('dwh.ReportFacts', 'LoaiGiaoDich') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD LoaiGiaoDich AS CAST(JSON_VALUE(Dimensions, '$.LoaiGiaoDich') AS NVARCHAR(20));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_LoaiGiaoDich' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_LoaiGiaoDich ON dwh.ReportFacts (LoaiGiaoDich) INCLUDE (Domain, EventDate)
      WITH (SORT_IN_TEMPDB = ON);
END
GO
IF COL_LENGTH('dwh.ReportFacts', 'SoDon') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD SoDon AS CAST(JSON_VALUE(Dimensions, '$.SoDon') AS NVARCHAR(50));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_SoDon' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_SoDon ON dwh.ReportFacts (SoDon) INCLUDE (Domain, EventDate)
      WITH (SORT_IN_TEMPDB = ON);
END
GO
IF COL_LENGTH('dwh.ReportFacts', 'MaDiem') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD MaDiem AS CAST(JSON_VALUE(Dimensions, '$.MaDiem') AS NVARCHAR(50));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_MaDiem' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_MaDiem ON dwh.ReportFacts (MaDiem) INCLUDE (Domain, EventDate)
      WITH (SORT_IN_TEMPDB = ON);
END
GO

-- IX_ReportFacts_LoaiGiaoDich_MaDiem_MaHangHienThi (bản 11.64, SỬA LỖI
-- HIỆU NĂNG THẬT — người dùng báo "Core stock = 0 (Mart/Minimart)" VÀ
-- "Top bán chạy đang tồn kho = 0" chậm/timeout trên production sau khi
-- triển khai bản 11.61) — bản 11.61 thêm hàm
-- `loadLatestReceivedDateByEntity()` (lib/donDatHangTonKhoHelper.js, cho
-- cột "Ngày nhập cuối") lọc `Domain + LoaiGiaoDich='333'` rồi
-- `PARTITION BY MaDiem, MaHangHienThi ORDER BY EventDate DESC` — ĐÚNG
-- hàm MỚI, quét KHÔNG GIỚI HẠN NGÀY (đúng yêu cầu nghiệp vụ, không bounded
-- được — mặt hàng Core có thể lâu chưa nhập lại) trên domain `don_dat_hang`
-- (`KeepHistory=1`, tích luỹ nhiều năm) — nhưng 3 index đơn cột hiện có
-- (`IX_ReportFacts_LoaiGiaoDich`/`MaDiem`/`MaHangHienThi`, mỗi cái CHỈ
-- INCLUDE Domain/EventDate) không đủ để SQL Server seek thẳng + lấy đủ
-- MaDiem/MaHangHienThi cho window function — buộc phải tra lại qua
-- clustered index (key lookup) cho MỖI dòng khớp LoaiGiaoDich='333', có
-- thể RẤT CHẬM nếu domain lớn — ĐÚNG lớp lỗi đã sửa ở bản 9.87 (xem
-- IX_ReportFacts_Domain_Entity_Date ở trên — chỗ ĐÚNG, SỬA LẠI theo review
-- độc lập bản 11.64: lúc đầu ghi nhầm "bản 11.51", đó là lớp lỗi KHÁC —
-- JSON_VALUE() không SARGable, đã sửa trước đó, không phải lỗi đang sửa ở
-- đây), nhưng hàm `loadLatestReceivedDateByEntity()` (bản 11.61) MỚI thêm
-- SAU bản 9.87, chưa được xét lúc đó. Thêm 1 index composite khớp ĐÚNG
-- mẫu lọc/PARTITION BY/ORDER BY của hàm này — ĐƯA LUÔN `EventDate DESC`
-- vào KEY (không chỉ INCLUDE) để SQL Server seek thẳng VÀ đọc đã có sẵn
-- thứ tự ORDER BY EventDate DESC trong mỗi nhóm, không cần Sort thêm cho
-- window function (ĐÚNG mẫu IX_ReportFacts_Domain_Entity_Date ở trên).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_LoaiGiaoDich_MaDiem_MaHangHienThi' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_LoaiGiaoDich_MaDiem_MaHangHienThi
        ON dwh.ReportFacts (LoaiGiaoDich, MaDiem, MaHangHienThi, EventDate DESC) INCLUDE (Domain)
      WITH (SORT_IN_TEMPDB = ON);
END
GO

-- MaKho (bản 11.70, theo yêu cầu người dùng — "Doanh thu, nhập hàng đều về
-- kho nên sẽ tính theo mã kho") — STK_ID thô của domain `don_dat_hang`
-- (xem VIEW `dbo.vw_DonDatHangChiNhanh`), khoá CHÍNH MỚI cho "Ngày nhập
-- cuối"/"Chờ nhập"/"Đã nhập hôm nay" (lib/donDatHangTonKhoHelper.js) +
-- dịch tên hiển thị trong lib/purchaseOrderRunner.js, THAY cho đường dịch
-- qua BU_ID (yêu cầu khai "BuId" tường minh, loại dòng nếu chưa khai —
-- SAI với dữ liệu nhập hàng, xem chú thích "quy tắc mã BU_ID và
-- STK_ID.md"). Cột computed-không-PERSISTED + index, ĐÚNG mẫu MaDiem ở
-- trên — BẮT BUỘC có cột này TRƯỚC khi chạy code bản 11.70 (lib/donDatHangTonKhoHelper.js
-- tham chiếu thẳng cột `MaKho` trong câu SQL, không qua JSON_VALUE()).
IF COL_LENGTH('dwh.ReportFacts', 'MaKho') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD MaKho AS CAST(JSON_VALUE(Dimensions, '$.MaKho') AS NVARCHAR(50));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_MaKho' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_MaKho ON dwh.ReportFacts (MaKho) INCLUDE (Domain, EventDate)
      WITH (SORT_IN_TEMPDB = ON);
END
GO

-- StkId (bản 12.23, theo yêu cầu nghiệp vụ mua hàng — báo cáo Push Sale cần
-- lọc "Thực đạt" theo từng siêu thị) — STK_ID thô đã có sẵn trong Dimensions
-- của domain `doanhthu_sku_nganhhang` (xem dimensionColumns ở
-- etl/scripts/seedDoanhThuSkuNganhHangSync.js, KHÔNG cần đổi VIEW/ETL) —
-- Cột computed-không-PERSISTED + index, ĐÚNG mẫu MaKho ở trên, để
-- lib/pushSaleCore.js lọc theo mã kho KHÔNG qua JSON_VALUE() không SARGable
-- trong WHERE (lỗi hiệu năng thật đã gặp nhiều lần — xem bản 9.95/10.3/
-- 11.38/11.50/11.51). Map STK_ID → Mã Điểm (đơn vị lọc thật người dùng
-- chọn) vẫn làm ở tầng ứng dụng qua etl.DiemStkMapping, KHÔNG làm trong VIEW.
IF COL_LENGTH('dwh.ReportFacts', 'StkId') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD StkId AS CAST(JSON_VALUE(Dimensions, '$.STK_ID') AS NVARCHAR(50));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_StkId' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_StkId ON dwh.ReportFacts (StkId) INCLUDE (Domain, EventDate)
      WITH (SORT_IN_TEMPDB = ON);
END
GO

-- IX_ReportFacts_LoaiGiaoDich_MaKho_MaDiem_MaHangHienThi (bản 11.70) —
-- loadLatestReceivedDateByEntity() giờ PARTITION BY (MaKho, MaDiem,
-- MaHangHienThi) thay vì (MaDiem, MaHangHienThi) — index composite CŨ
-- (IX_ReportFacts_LoaiGiaoDich_MaDiem_MaHangHienThi, bản 11.64) KHÔNG còn
-- khớp ĐỦ mẫu lọc mới (thiếu MaKho trong key) — THÊM index MỚI khớp đúng,
-- GIỮ NGUYÊN index cũ (vẫn có ích cho truy vấn khác lọc theo MaDiem trước
-- MaKho, không xoá để tránh rủi ro, chấp nhận dư 1 index).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_LoaiGiaoDich_MaKho_MaDiem_MaHangHienThi' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_LoaiGiaoDich_MaKho_MaDiem_MaHangHienThi
        ON dwh.ReportFacts (LoaiGiaoDich, MaKho, MaDiem, MaHangHienThi, EventDate DESC) INCLUDE (Domain)
      WITH (SORT_IN_TEMPDB = ON);
END
GO

-- CardId (bản 12.8, "Báo cáo chân dung khách hàng") — lib/customerProfileCore.js
-- cần tra "ngày giao dịch đầu tiên/gần nhất" CỦA ĐÚNG 1 TẬP Mã thẻ (thuộc
-- các khách hàng đã lọc ra trong kỳ báo cáo — vài trăm/vài nghìn thẻ,
-- KHÔNG PHẢI toàn bộ domain `khach_hang_giao_dich` — xem đọc ĐẦU TOÀN file
-- này về vì sao field CHƯA có nhu cầu KHÔNG được thêm "phòng khi cần") —
-- domain này là nhật ký giao dịch (có thể nhiều năm lịch sử, giống
-- don_dat_hang), lọc qua JSON_VALUE(...) sẽ lặp lại ĐÚNG lớp lỗi hiệu năng
-- đã sửa ở MaNCC/MaHang (bản 11.15/11.16) — thêm cột + index CÙNG MẪU
-- ngay từ đầu, không đợi gặp lỗi thật trên production.
IF COL_LENGTH('dwh.ReportFacts', 'CardId') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD CardId AS CAST(JSON_VALUE(Dimensions, '$.CardId') AS NVARCHAR(100));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_CardId' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_CardId ON dwh.ReportFacts (CardId) INCLUDE (Domain, EventDate)
      WITH (SORT_IN_TEMPDB = ON);
END
GO

-- NgayBatDau/NgayKetThuc (bản mới — SỬA LỖI THẬT domain Push Sale "Bán
-- khuyến mại", xem chú thích đầy đủ ở rp-server/lib/pushSaleCore.js hằng
-- số PROMO_DOMAIN) — domain MỚI `khuyenmai_sku_diem` (VIEW nguồn
-- `vw_KhuyenMaiSkuDiem`) cần LỌC THEO KHOẢNG (overlap test
-- NgayBatDau<=@to AND NgayKetThuc>=@from, xem fetchPromoDayCounts()) —
-- 2 cột computed kiểu DATE THẬT (KHÔNG phải NVARCHAR như MaHang/MaDiem ở
-- trên — so sánh < <= > >= trên NVARCHAR vẫn ĐÚNG vì định dạng ISO
-- 'YYYY-MM-DD', nhưng ép kiểu DATE ngay từ computed column giúp tối ưu
-- hoá truy vấn tốt hơn và tránh nhầm lẫn khi dùng tham số sql.Date) —
-- CÙNG mẫu MaHangHienThi/MaDiem ở trên, thêm cột + index ngay từ đầu vì
-- domain này cũng là "liệt kê theo khoảng ngày", lọc qua JSON_VALUE() sẽ
-- lặp lại đúng lớp lỗi hiệu năng đã sửa ở MaNCC/MaHang.
--
-- ⚠️ SỬA LỖI THẬT 3 LẦN LIÊN TIẾP (11/12/2026) trước khi ra đúng nguyên
-- nhân gốc — LẦN 1: dùng `TRY_CAST` (khác `CAST` thường dùng ở
-- MaHangHienThi/MaDiem/StkId) — SQL Server coi TRY_CAST LUÔN LUÔN
-- KHÔNG XÁC ĐỊNH (non-deterministic, không phụ thuộc kiểu đích), báo lỗi
-- "Msg 2729 ... cannot be used in an index". LẦN 2: thêm `PERSISTED`
-- tưởng lách được — SAI, PERSISTED CHỈ cho phép với computed column đã
-- xác định SẴN, báo tiếp "Msg 4936 ... cannot be persisted because the
-- column is non-deterministic". LẦN 3: quay lại `CAST` thường (bỏ
-- PERSISTED) — VẪN báo "Msg 2729" y hệt lần 1 — NGUYÊN NHÂN THẬT (khác
-- hẳn 2 lần trước): ép kiểu CHUỖI SANG DATE (CAST/CONVERT style ngầm
-- định = 0) LUÔN không xác định vì KẾT QUẢ PHỤ THUỘC cài đặt
-- DATEFORMAT/LANGUAGE của phiên kết nối (vd '01/02/2026' hiểu khác nhau
-- tuỳ ngôn ngữ máy chủ) — ĐÂY LÀ LÝ DO THẬT, không liên quan gì tới
-- TRY_CAST hay PERSISTED. KHÁC HẲN MaHangHienThi/MaDiem (ép sang
-- NVARCHAR — không phụ thuộc định dạng, luôn xác định).
-- SỬA ĐÚNG: `CONVERT(DATE, ..., 127)` — chỉ định RÕ style (KHÔNG nằm
-- trong danh sách style "không xác định" 0/100/9/109 của SQL Server) nên
-- deterministic + precise, index được NGAY, không cần PERSISTED. DÙNG
-- STYLE 127 (ISO8601 CÓ giờ+'Z', vd "2026-12-11T00:00:00.000Z") — KHÔNG
-- PHẢI 23 (chỉ "yyyy-mm-dd" thuần) — vì giá trị JSON THẬT ghi xuống là
-- CẢ CHUỖI ISO ĐẦY ĐỦ: cột nguồn ở VIEW là kiểu DATE, nhưng driver mssql
-- đọc về thành đối tượng JS `Date`, và `JSON.stringify()` (xem
-- etl/lib/upsert.js, KHÔNG có replacer riêng) tự gọi `.toISOString()`
-- cho MỌI `Date` — LUÔN ra dạng đầy đủ kèm giờ+`Z`, KHÔNG BAO GIỜ ra
-- "yyyy-mm-dd" trần — dùng nhầm style 23 ở đây sẽ ném lỗi "Msg 241:
-- Conversion failed when converting date ... from character string" vì
-- chuỗi thật không khớp đúng khuôn style 23.
IF COL_LENGTH('dwh.ReportFacts', 'NgayBatDau') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD NgayBatDau AS CONVERT(DATE, JSON_VALUE(Dimensions, '$.NgayBatDau'), 127);
END
GO
IF COL_LENGTH('dwh.ReportFacts', 'NgayKetThuc') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD NgayKetThuc AS CONVERT(DATE, JSON_VALUE(Dimensions, '$.NgayKetThuc'), 127);
END
GO
-- TrangThai (SỬA theo review độc lập — xem chú thích đầy đủ ở VIEW nguồn
-- "Thiết lập VIEW Khuyến mại SKU theo điểm (DSMART16).sql": domain
-- `khuyenmai_sku_diem` KHÔNG lọc STATUS ở VIEW nữa — nếu lọc ở VIEW, 1
-- chương trình bị huỷ sẽ để lại dòng CŨ sai mãi mãi trong bảng này vì
-- upsertReportFacts() không bao giờ xoá dòng. Lọc LẠI đúng TrangThai='1'
-- ở TẦNG ỨNG DỤNG lúc đọc — xem fetchPromoDayCounts(), lib/pushSaleCore.js)
-- — cột computed THẬT (không qua JSON_VALUE mỗi lần đọc) vì đây là điều
-- kiện WHERE nóng, mirror đúng lớp lỗi hiệu năng đã sửa ở MaNCC/MaHang.
IF COL_LENGTH('dwh.ReportFacts', 'TrangThai') IS NULL
BEGIN
    ALTER TABLE dwh.ReportFacts
      ADD TrangThai AS CAST(JSON_VALUE(Dimensions, '$.TrangThai') AS VARCHAR(1));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_NgayBatDau_NgayKetThuc' AND object_id = OBJECT_ID('dwh.ReportFacts'))
BEGIN
    CREATE INDEX IX_ReportFacts_NgayBatDau_NgayKetThuc
        ON dwh.ReportFacts (Domain, MaHangHienThi, MaDiem, TrangThai, NgayBatDau, NgayKetThuc)
      WITH (SORT_IN_TEMPDB = ON);
END
GO

-- ============================================================================
-- Báo cáo 3 MKT — "BRG Weekly Post" (bản 11.24, theo yêu cầu đội MKT, dựa
-- trên file mẫu thật "BRG_Weekly_Post_T6K1_BC1.xlsx") — xem
-- "bc-brg-weekly-post.md" cho đầy đủ nghiệp vụ/công thức. 3 bảng MỚI lưu
-- "dữ liệu gốc" (master data) của TỪNG chiến dịch khuyến mãi — ADMIN TỰ
-- UPLOAD lại mỗi khi có chiến dịch mới (mirror tinh thần dwh.SalesTargets
-- ở trên — chỉ tiêu/giá riêng của 1 khoảng thời gian, không có ở DSMART16)
-- — số liệu THỰC TẾ (bán hàng/tồn kho) đọc từ domain ĐÃ CÓ SẴN
-- (`doanhthu_sku_nganhhang`/`tonkho_chitiet_sku`), KHÔNG lưu lại ở đây.
IF OBJECT_ID('dwh.PromoCampaigns', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.PromoCampaigns (
        Id                  INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name                NVARCHAR(200) NOT NULL,
        StartDate           DATE          NOT NULL,
        EndDate             DATE          NOT NULL,
        -- "Thời gian cập nhật số liệu" trong file mẫu (vd "16/6/2026 -
        -- 17/6/2026") — mốc NGÀY CUỐI admin tự khai mỗi lần xem báo cáo
        -- muốn tính "thực tế" tới đâu (KHÁC EndDate — chiến dịch có thể
        -- CHƯA kết thúc nhưng vẫn muốn xem báo cáo tạm tính giữa kỳ) —
        -- lưu Ở ĐÂY làm giá trị NGẦM ĐỊNH, báo cáo cho phép ghi đè qua bộ
        -- lọc ngày nếu cần xem tại 1 mốc khác.
        DataUpdatedThrough  DATE          NULL,
        IsActive            BIT           NOT NULL DEFAULT 1,
        CreatedAt           DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        CreatedBy           NVARCHAR(50)  NULL
    );
END
GO

-- 1 dòng/mã hàng/chiến dịch — ĐÚNG khuôn cột sheet "By items" file mẫu,
-- CHỈ phần "dữ liệu gốc" (giá/scope/chỉ tiêu KHAI SẴN cho CẢ CHUỖI) —
-- KHÔNG lưu "Số lượng thực tế"/"Doanh thu thực tế"/"Tồn kho" (luôn tính
-- lại từ domain thực tế, không bao giờ để lệch dữ liệu tĩnh/động).
-- SoLuongKeHoachTotal/DoanhThuKeHoachTotal là CHỈ TIÊU CẢ CHUỖI — chia về
-- từng siêu thị theo trọng số ở dwh.PromoCampaignStoreWeights (xem bảng
-- dưới), KHÔNG nhập riêng theo từng siêu thị (admin chỉ có 1 số/mã hàng).
IF OBJECT_ID('dwh.PromoCampaignSkus', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.PromoCampaignSkus (
        Id                    BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        CampaignId            INT           NOT NULL,
        -- MaHang = "Mã 10 số" admin nhập (vd "2002216367") — SỬA LẠI bản
        -- 11.49, SAU KHI PHÁT HIỆN LỖI THẬT: đây THỰC RA LÀ SKU_CODE trên
        -- DSMART16 (dbo.SKU_DEF.SKU_CODE), KHÔNG PHẢI SKU_ID đầy đủ như
        -- ghi SAI ở đây trước đó — SKU_ID thật là số 12 chữ số HOÀN TOÀN
        -- KHÁC (vd "292544720000" cho cùng 1 SKU có SKU_CODE
        -- "1001254472" — xác nhận bằng SQL thật, xem VERSION.md bản
        -- 11.49). Domain `doanhthu_sku_nganhhang` khớp cột này qua
        -- DIMENSION `MaHangHienThi` (= SKU_CODE, KHÔNG PHẢI `MaHang` =
        -- SKU_ID thật như trước giờ tưởng) — xem
        -- lib/brgWeeklyPostCore.js:fetchActualSales(). SkuCode (cột NGAY
        -- DƯỚI) = 6 số cuối của giá trị NÀY (`=RIGHT(MaHang,6)` ở file
        -- Excel nhập liệu), dùng khớp domain `tonkho_chitiet_sku`.
        MaHang                NVARCHAR(50)  NOT NULL,
        SkuCode                NVARCHAR(50)  NULL,
        SkuName               NVARCHAR(300) NULL,
        DeptName              NVARCHAR(100) NULL,
        GiaBanLe              DECIMAL(18,2) NULL,
        GiaKmMart             DECIMAL(18,2) NULL,
        GiaKmMini             DECIMAL(18,2) NULL,
        -- "Key"/"Note" file mẫu — mô tả hình thức KM dạng CHỮ (vd "Mua 1
        -- tặng 1") khi KHÔNG áp dụng được % giảm giá đơn giản — giữ
        -- NGUYÊN VĂN, KHÔNG phân tích/tính toán gì từ chuỗi này.
        PromoNote             NVARCHAR(300) NULL,
        -- PercentKm = "Total KM" (vd 0.04 = giảm 4%) — CHỈ mang tính hiển
        -- thị/tham khảo, KHÔNG dùng để tính lại Doanh thu/Giá (giá KM
        -- thật đã có sẵn ở GiaKmMart/GiaKmMini).
        PercentKm             DECIMAL(9,6)  NULL,
        TaxRate               DECIMAL(9,6)  NULL,
        -- ApplyScope: 'All' (áp dụng CẢ Mart và Mini Mart) / 'Mart' /
        -- 'MiniMart' — ĐÚNG cột "Áp dụng" file mẫu.
        ApplyScope            VARCHAR(20)   NOT NULL DEFAULT 'All',
        SoLuongKeHoachTotal   DECIMAL(18,3) NULL,
        DoanhThuKeHoachTotal  DECIMAL(18,2) NULL,
        ImportedAt            DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy            NVARCHAR(50)  NULL,
        CONSTRAINT FK_PromoCampaignSkus_Campaign FOREIGN KEY (CampaignId)
            REFERENCES dwh.PromoCampaigns (Id)
    );
    CREATE INDEX IX_PromoCampaignSkus_Campaign ON dwh.PromoCampaignSkus (CampaignId);
END
GO

-- Bản 14.80: 1 mã hàng được có nhiều dòng (quy tắc C4: chỉ bỏ dòng giống hệt 100%). Phải chạy TRƯỚC khi lên code.
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UX_PromoCampaignSkus_Campaign_MaHang' AND parent_object_id = OBJECT_ID('dwh.PromoCampaignSkus'))
BEGIN
    ALTER TABLE dwh.PromoCampaignSkus DROP CONSTRAINT UX_PromoCampaignSkus_Campaign_MaHang;
END
GO

-- SoLuongKeHoachMart/DoanhThuKeHoachMart/SoLuongKeHoachMini/DoanhThuKeHoachMini
-- (bản 14.32, theo yêu cầu người dùng 18/12/2026 — 1 mã hàng có CHỈ TIÊU
-- RIÊNG KHÁC NHAU cho Mart và MiniMart, KHÔNG chỉ khác GIÁ như GiaKmMart/
-- GiaKmMini đã có sẵn) — khi file nhập có 2 dòng CÙNG "Mã 10 số" nhưng
-- KHÁC "Áp dụng" (1 dòng Mart, 1 dòng MiniMart), import GỘP lại thành 1
-- dòng CSDL DUY NHẤT (ApplyScope='All'), đổ chỉ tiêu riêng từng dòng vào
-- ĐÚNG 4 cột này — SoLuongKeHoachTotal/DoanhThuKeHoachTotal (cột cũ) lúc
-- đó = TỔNG Mart + MiniMart (dùng để hiển thị "cả chuỗi" ở sheet "Ma
-- hang", KHÔNG dùng để phân bổ về siêu thị nữa — xem
-- lib/brgWeeklyPostCore.js:allocateSkuTargetToStores()). Mã hàng KHÔNG bị
-- tách (chỉ 1 dòng trong file, "Áp dụng"='All'/'Mart'/'MiniMart' như
-- trước giờ) thì 4 cột này để NULL, hành vi phân bổ GIỮ NGUYÊN như cũ
-- (dùng SoLuongKeHoachTotal/DoanhThuKeHoachTotal + ApplyScope, chia theo
-- trọng số TRONG ĐÚNG phạm vi ApplyScope). Xem "bc-brg-weekly-post.md"
-- mục ghi chú SKU tách Mart/MiniMart.
IF COL_LENGTH('dwh.PromoCampaignSkus', 'SoLuongKeHoachMart') IS NULL
BEGIN
    ALTER TABLE dwh.PromoCampaignSkus ADD
        SoLuongKeHoachMart   DECIMAL(18,3) NULL,
        DoanhThuKeHoachMart  DECIMAL(18,2) NULL,
        SoLuongKeHoachMini   DECIMAL(18,3) NULL,
        DoanhThuKeHoachMini  DECIMAL(18,2) NULL;
END
GO

-- 1 dòng/mã Điểm/chiến dịch — trọng số CHIA chỉ tiêu cả chuỗi (ở bảng
-- trên) VỀ từng siêu thị: tỉ lệ siêu thị X = StoreWeight(X) / TỔNG
-- StoreWeight mọi siêu thị CÓ trong chiến dịch này. Admin UPLOAD KÈM số
-- này mỗi chiến dịch (KHÔNG suy ra từ dwh.SalesTargets hay domain nào có
-- sẵn — số "Doanh số chỉ tiêu theo kế hoạch công ty" trong file mẫu có
-- vẻ do bộ phận Vận Hành tự tính/gửi riêng cho từng chiến dịch, không
-- khớp theo công thức cố định nào suy luận được — xem "bc-brg-weekly-post.md"
-- mục ghi chú giả định CẦN NGƯỜI DÙNG XÁC NHẬN LẠI).
IF OBJECT_ID('dwh.PromoCampaignStoreWeights', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.PromoCampaignStoreWeights (
        Id          BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        CampaignId  INT           NOT NULL,
        MaDiem      NVARCHAR(50)  NOT NULL,
        StoreWeight DECIMAL(18,4) NOT NULL,
        ImportedAt  DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy  NVARCHAR(50)  NULL,
        CONSTRAINT UX_PromoCampaignStoreWeights_Campaign_MaDiem UNIQUE (CampaignId, MaDiem),
        CONSTRAINT FK_PromoCampaignStoreWeights_Campaign FOREIGN KEY (CampaignId)
            REFERENCES dwh.PromoCampaigns (Id)
    );
    CREATE INDEX IX_PromoCampaignStoreWeights_Campaign ON dwh.PromoCampaignStoreWeights (CampaignId);
END
GO

-- ============================================================================
-- Báo cáo Push Sale (bản 12.4, theo yêu cầu người dùng — menu "Báo cáo Mua
-- hàng") — xem "bc-push-sale.md". 2 bảng MỚI lưu "dữ liệu gốc" (chỉ tiêu)
-- của TỪNG chiến dịch Push Sale — mirror ĐÚNG tinh thần dwh.PromoCampaigns/
-- PromoCampaignSkus ở trên (admin tự nhập/upload, số liệu THỰC TẾ đọc từ
-- domain `doanhthu_sku_nganhhang` đã có sẵn, KHÔNG lưu lại ở đây).
--
-- KHÁC dwh.PromoCampaigns ở 2 điểm:
--   1. StartDate/EndDate TUỲ CHỌN (bản 12.48, theo yêu cầu người dùng —
--      xem migration ADD StartDate/EndDate ngay dưới CREATE TABLE này),
--      KHÁC HẲN dwh.PromoCampaigns.StartDate/EndDate (BẮT BUỘC ở đó) —
--      khoảng ngày "M" của báo cáo Push Sale VẪN mặc định chọn NGAY LÚC
--      XEM qua bộ lọc "Khoảng ngày áp dụng (M)" như trước (chế độ "Theo
--      dải ngày", filter `periodMode`='custom', xem
--      lib/pushSaleRunner.js:resolveCampaignAndRange()) — StartDate/
--      EndDate ở ĐÂY CHỈ phục vụ chế độ TUỲ CHỌN "Theo chiến dịch"
--      (`periodMode`='campaign', tự lấy ĐÚNG khoảng ngày này làm "M",
--      KHÔNG cần tự gõ lại mỗi lần xem) — 1 chiến dịch vẫn xem lại được
--      NHIỀU kỳ khác nhau bằng cách đổi sang "Theo dải ngày" bất kỳ lúc
--      nào, không mất khả năng này như trước bản 12.48. Chiến dịch CŨ
--      (tạo trước bản 12.48, StartDate/EndDate NULL) vẫn dùng được bình
--      thường ở "Theo dải ngày" — CHỈ KHÔNG dùng được "Theo chiến dịch"
--      cho tới khi admin bổ sung đủ 2 ngày ở etl-admin.
--   2. KHÔNG có bảng "trọng số siêu thị" — Push Sale CHỈ có số liệu CẢ CHUỖI
--      (không phân bổ/xem riêng theo từng siêu thị như BRG Weekly Post).
IF OBJECT_ID('dwh.PushSaleCampaigns', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.PushSaleCampaigns (
        Id         INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name       NVARCHAR(200) NOT NULL,
        IsActive   BIT           NOT NULL DEFAULT 1,
        CreatedAt  DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        CreatedBy  NVARCHAR(50)  NULL
    );
END
GO

-- 1 dòng/mã hàng/chiến dịch — chỉ tiêu Push Sale (Số lượng/Doanh số/Lợi
-- nhuận dự kiến + Tổng đầu tư/Đầu tư NCC). KHÔNG lưu "Ngành hàng" (tự suy ra
-- từ domain `doanhthu_sku_nganhhang` lúc chạy báo cáo, KHÔNG nhập tay — theo
-- yêu cầu người dùng: "nhập theo từng mã hàng, hệ thống tự cộng dồn lên
-- Ngành hàng") — SkuName CHỈ dùng làm tên hiển thị DỰ PHÒNG khi mã hàng CHƯA
-- có dữ liệu bán hàng trong domain (SKU mới, chưa phát sinh giao dịch).
IF OBJECT_ID('dwh.PushSaleCampaignSkus', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.PushSaleCampaignSkus (
        Id               BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        CampaignId       INT           NOT NULL,
        -- MaHang = SKU_CODE (mã hiển thị người dùng thật nhập/dán, KHÁC
        -- SKU_ID nội bộ — cùng quy ước đã dùng ở dwh.PromoCampaignSkus.MaHang,
        -- xem chú thích đầy đủ tại đó) — khớp sang domain
        -- `doanhthu_sku_nganhhang` qua CẢ 2 cột MaHang/MaHangHienThi (mirror
        -- lib/brgWeeklyPostCore.js:fetchActualSales, bản 11.49/11.50).
        MaHang           NVARCHAR(50)  NOT NULL,
        -- MaDiem (bản 12.23, theo yêu cầu nghiệp vụ mua hàng — chỉ tiêu Push
        -- Sale giờ có thể khai RIÊNG theo từng siêu thị) — BẮT BUỘC là Mã
        -- Điểm thật (etl.DiemStkMapping.MaDiem, validate ở etl/lib/pushSaleImport.js),
        -- KHÔNG BAO GIỜ là mã kho/STK_ID thô (1 siêu thị có thể có NHIỀU mã
        -- kho — xem CLAUDE.md mục "Tên hiển thị... PHẢI lấy từ đúng bảng danh
        -- mục nguồn"). Sentinel 'ALL' = chỉ tiêu CẢ CHUỖI cho mã hàng này
        -- (hành vi cũ, mặc định — KHÔNG được trộn 'ALL' và mã điểm cụ thể
        -- trong cùng 1 Mã hàng/chiến dịch, validate ở tầng import).
        MaDiem           NVARCHAR(10)  NOT NULL CONSTRAINT DF_PushSaleCampaignSkus_MaDiem DEFAULT 'ALL',
        SkuName          NVARCHAR(300) NULL,
        SoLuongKeHoach   DECIMAL(18,3) NULL,
        DoanhThuKeHoach  DECIMAL(18,2) NULL,
        LoiNhuanKeHoach  DECIMAL(18,2) NULL,
        TongDauTu        DECIMAL(18,2) NULL,
        DauTuNcc         DECIMAL(18,2) NULL,
        ImportedAt       DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy       NVARCHAR(50)  NULL,
        CONSTRAINT FK_PushSaleCampaignSkus_Campaign FOREIGN KEY (CampaignId)
            REFERENCES dwh.PushSaleCampaigns (Id)
    );
    CREATE INDEX IX_PushSaleCampaignSkus_Campaign ON dwh.PushSaleCampaignSkus (CampaignId);
END
GO

-- Migrate đã deploy TRƯỚC bản 12.23 (bảng đã tồn tại, chưa có cột MaDiem) —
-- thêm cột với DEFAULT 'ALL' (= coi mọi dòng cũ là "cả chuỗi", ĐÚNG hành vi
-- hiện tại của chúng trước khi có tính năng này), rồi bỏ UNIQUE
-- constraint cũ (CampaignId, MaHang).
IF COL_LENGTH('dwh.PushSaleCampaignSkus', 'MaDiem') IS NULL
BEGIN
    ALTER TABLE dwh.PushSaleCampaignSkus
      ADD MaDiem NVARCHAR(10) NOT NULL CONSTRAINT DF_PushSaleCampaignSkus_MaDiem DEFAULT 'ALL' WITH VALUES;
END
GO
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UX_PushSaleCampaignSkus_Campaign_MaHang' AND parent_object_id = OBJECT_ID('dwh.PushSaleCampaignSkus'))
BEGIN
    ALTER TABLE dwh.PushSaleCampaignSkus DROP CONSTRAINT UX_PushSaleCampaignSkus_Campaign_MaHang;
END
GO
-- Bản 14.80: 1 mã hàng ở cùng 1 siêu thị được có nhiều dòng nếu người dùng chọn "nhập hết". Phải chạy TRƯỚC khi lên code.
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UX_PushSaleCampaignSkus_Campaign_MaHang_MaDiem' AND parent_object_id = OBJECT_ID('dwh.PushSaleCampaignSkus'))
BEGIN
    ALTER TABLE dwh.PushSaleCampaignSkus DROP CONSTRAINT UX_PushSaleCampaignSkus_Campaign_MaHang_MaDiem;
END
GO

-- StartDate/EndDate (bản 12.48, theo yêu cầu người dùng — thêm chế độ TUỲ
-- CHỌN "Theo chiến dịch" cho báo cáo Push Sale, xem chú thích đầy đủ ở
-- CREATE TABLE dwh.PushSaleCampaigns phía trên) — NULLABLE, KHÔNG ép buộc
-- chiến dịch cũ phải khai lại mới dùng được báo cáo (vẫn dùng "Theo dải
-- ngày" bình thường, chỉ chế độ "Theo chiến dịch" cần đủ 2 ngày này).
IF COL_LENGTH('dwh.PushSaleCampaigns', 'StartDate') IS NULL
BEGIN
    ALTER TABLE dwh.PushSaleCampaigns ADD StartDate DATE NULL;
END
GO
IF COL_LENGTH('dwh.PushSaleCampaigns', 'EndDate') IS NULL
BEGIN
    ALTER TABLE dwh.PushSaleCampaigns ADD EndDate DATE NULL;
END
GO

-- ============================================================================
-- "Hạng khách hàng" (bản 12.6, theo yêu cầu người dùng — báo cáo "Chân dung
-- khách hàng", menu "Báo cáo MKT") — danh sách hạng phân khúc khách hàng DO
-- ADMIN TỰ ĐỊNH NGHĨA (tên tuỳ ý + ngưỡng Doanh số/Số bill), KHÔNG phải 1 bộ
-- cố định — mỗi hạng ĐANG BẬT (IsActive=1) tự thành 1 sheet "Hạng - <Name>"
-- trong báo cáo (runner/registration của báo cáo này làm ở lần khác, xem
-- hướng_dẫn_báo_cáo.md mục "Danh mục báo cáo" khi đã có).
--
-- 4 cột ngưỡng (DoanhSoMin/Max, SoBillMin/Max) ĐỀU cho phép NULL = "không
-- giới hạn" — mirror ĐÚNG ngữ nghĩa filter 'numberMin'/'numberMax' đã dùng ở
-- các báo cáo khác (xem rp-server/scripts/seedTonKhoChiTietReport.js) — CHỈ
-- khai Min = "từ X" (BAO GỒM đúng giá trị X — khách Doanh số = X VẪN khớp,
-- xem matchesTier() ở lib/customerProfileRunner.js: `row.doanhSo <
-- tier.DoanhSoMin` mới bị loại, nghĩa là >= Min thì khớp), chỉ Max = "đến Y"
-- (tương tự, BAO GỒM đúng Y), khai CẢ 2 = "từ...đến...". KHÔNG xây bộ máy
-- điều kiện/toán tử tổng quát — đúng 2 chỉ số (Doanh số/Số bill) + Kenh
-- (bản 12.35, xem dưới) là đủ theo yêu cầu người dùng.
--
-- Kenh (bản 12.35, theo yêu cầu người dùng — lọc Hạng theo "Dùng App"/"Chỉ
-- dùng thẻ"; bản 12.51 THÊM 'VangLai' — xem chú thích ngay dưới) — NULL =
-- không giới hạn kênh (hành vi CŨ, mọi hạng tạo trước bản 12.35 đều NULL);
-- 'App' = CHỈ khớp khách hàng có ÍT NHẤT 1 bill qua App trong kỳ; 'The' =
-- CHỈ khớp khách hàng CÒN LẠI (có thẻ, không bill nào qua App).
--
-- 'VangLai' (bản 12.51, theo yêu cầu người dùng — "chân dung khách hàng
-- vãng lai thực sự") — sheet "Tổng hợp"/"Hạng-X" THƯỜNG (Kenh khác
-- 'VangLai') vẫn loại bỏ khách không có thẻ như cũ (requireCardId mặc
-- định true, xem lib/customerProfileCore.js:loadTransactionsInRange()) —
-- 1 Hạng có Kenh='VangLai' đi theo NHÁNH RIÊNG HẲN (xem
-- runCustomerProfileVangLaiTier() ở lib/customerProfileRunner.js): dữ
-- liệu per-BILL (không gộp theo khách hàng, vì vãng lai không có mã thẻ
-- để gộp), CHỈ xét điều kiện Doanh số (SoBillMin/Max KHÔNG áp dụng — luôn
-- đúng 1 bill/dòng, xem runCustomerProfileVangLaiTier()).
IF OBJECT_ID('dwh.CustomerTiers', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.CustomerTiers (
        Id           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name         NVARCHAR(100) NOT NULL,
        DoanhSoMin   DECIMAL(18,2) NULL,
        DoanhSoMax   DECIMAL(18,2) NULL,
        SoBillMin    INT           NULL,
        SoBillMax    INT           NULL,
        Kenh         NVARCHAR(10)  NULL CONSTRAINT CK_CustomerTiers_Kenh CHECK (Kenh IN ('App', 'The', 'VangLai')),
        -- Thứ tự hiển thị danh sách + thứ tự sheet "Hạng - X" trong báo cáo.
        SortOrder    INT           NOT NULL DEFAULT 0,
        IsActive     BIT           NOT NULL DEFAULT 1,
        CreatedAt    DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        CreatedBy    NVARCHAR(50)  NULL,
        UpdatedAt    DATETIME2(3)  NULL,
        UpdatedBy    NVARCHAR(50)  NULL
    );
END
GO

-- Nâng cấp từ bản TRƯỚC 12.35 (bảng đã tồn tại nhưng thiếu cột Kenh) — an
-- toàn chạy lại nhiều lần.
IF COL_LENGTH('dwh.CustomerTiers', 'Kenh') IS NULL
BEGIN
    ALTER TABLE dwh.CustomerTiers ADD Kenh NVARCHAR(10) NULL
        CONSTRAINT CK_CustomerTiers_Kenh CHECK (Kenh IN ('App', 'The', 'VangLai'));
END
GO

-- Nâng cấp từ bản 12.35-12.50 (cột Kenh đã tồn tại nhưng CHECK constraint
-- CŨ chỉ cho 'App'/'The', chưa có 'VangLai') — bản 12.51. KHÔNG thể ALTER
-- CHECK trực tiếp (SQL Server không hỗ trợ sửa biểu thức 1 constraint có
-- sẵn), phải DROP rồi ADD lại — AN TOÀN chạy lại nhiều lần (nếu
-- constraint không tồn tại thì bỏ qua DROP; danh sách giá trị cho phép
-- chỉ MỞ RỘNG thêm, không có dữ liệu Kenh cũ nào (NULL/'App'/'The') có
-- thể vi phạm constraint MỚI rộng hơn).
--
-- Điều kiện NGOÀI (definition NOT LIKE '%VangLai%') — SỬA theo review độc
-- lập: TRÁNH DROP+ADD THỪA trên database MỚI TẠO (CREATE TABLE ở trên đã
-- có sẵn 'VangLai' trong CÙNG lần chạy schema.sql) — khối này CHỈ thật sự
-- cần chạy khi constraint ĐANG CÓ (database CŨ, bản 12.35-12.50) còn là
-- bản CŨ (chưa có 'VangLai'). Đọc THẲNG cột `definition` có sẵn trên
-- sys.check_constraints (KHÔNG dùng OBJECT_ID('CK_CustomerTiers_Kenh') —
-- SỬA LỖI THẬT phát hiện qua review độc lập, vòng 2: OBJECT_ID không
-- schema-qualify sẽ phân giải theo schema MẶC ĐỊNH của connection đang
-- chạy script — vd `sqlcmd` nối với schema mặc định `dbo` thay vì `dwh` —
-- trả về NULL, khiến OBJECT_DEFINITION(NULL) = NULL, điều kiện AND thành
-- UNKNOWN/false, khối DROP+ADD KHÔNG BAO GIỜ chạy trên production đang
-- nâng cấp — Hạng Kenh='VangLai' admin tạo sẽ bị CHECK constraint CŨ
-- chặn, lỗi 500 ngay đúng lúc dùng tính năng mới này).
IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = 'CK_CustomerTiers_Kenh'
      AND definition NOT LIKE '%VangLai%'
)
BEGIN
    ALTER TABLE dwh.CustomerTiers DROP CONSTRAINT CK_CustomerTiers_Kenh;
    ALTER TABLE dwh.CustomerTiers ADD CONSTRAINT CK_CustomerTiers_Kenh
        CHECK (Kenh IN ('App', 'The', 'VangLai'));
END
GO

-- ============================================================================
-- Báo cáo "Forecast Post" (bản 12.65, theo yêu cầu người dùng 12/12/2026) —
-- xem "bc-forecast-post.md" cho đầy đủ nghiệp vụ/công thức. 3 bảng, mirror
-- ĐÚNG mẫu dwh.PushSaleCampaigns(Skus) — KHÁC ở chỗ Chỉ tiêu cấp mã hàng
-- (ForecastPostTargets) dùng cặp "Mã điểm áp dụng/loại trừ" (mirror
-- etl.B2BTrongLeSkus.MaDiemApDung/MaDiemLoaiTru, xem lib/b2bTrongLeSkus.js)
-- THAY VÌ kiểu "All hoặc 1 dòng/siêu thị" của PushSaleCampaignSkus — theo
-- đúng yêu cầu người dùng: "siêu thị áp dụng... siêu thị loại trừ thì họ
-- sẽ nhập mã điểm loại trừ thì chỉ lấy những siêu thị còn lại".
IF OBJECT_ID('dwh.ForecastPostCampaigns', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.ForecastPostCampaigns (
        Id         INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name       NVARCHAR(200) NOT NULL,
        -- StartDate/EndDate NOT NULL (KHÁC PushSaleCampaigns — ở đó tuỳ
        -- chọn vì có chế độ "Theo dải ngày" độc lập hoàn toàn; Forecast
        -- Post CŨNG có chế độ "Theo dải ngày" riêng, nhưng 1 chiến dịch
        -- Forecast Post LUÔN gắn với 1 kỳ cụ thể để tính "Kỳ trước liền
        -- kề"/"Kỳ trước nữa" đúng độ dài kỳ — xem lib/forecastPostCore.js).
        StartDate  DATE          NOT NULL,
        EndDate    DATE          NOT NULL,
        IsActive   BIT           NOT NULL DEFAULT 1,
        CreatedAt  DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        CreatedBy  NVARCHAR(50)  NULL
    );
END
GO

-- Chỉ tiêu cấp MÃ HÀNG (sheet "Ma hang") — 1 dòng/mã hàng/chiến dịch. Giống
-- hệt khuôn etl.B2BTrongLeSkus (MaDiemApDung mặc định 'All', MaDiemLoaiTru
-- CHỈ có ý nghĩa khi MaDiemApDung='All' — xem lib/b2bTrongLeSkus.js:matchesScope()
-- VÀ lib/forecastPostCore.js dùng LẠI chính logic này).
IF OBJECT_ID('dwh.ForecastPostTargets', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.ForecastPostTargets (
        Id               BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        CampaignId       INT           NOT NULL,
        MaHang           NVARCHAR(50)  NOT NULL,
        SkuName          NVARCHAR(300) NULL,
        MaDiemApDung     NVARCHAR(500) NOT NULL DEFAULT 'All',
        MaDiemLoaiTru    NVARCHAR(500) NULL,
        SoLuongKeHoach   DECIMAL(18,3) NULL,
        DoanhThuKeHoach  DECIMAL(18,2) NULL,
        LoiNhuanKeHoach  DECIMAL(18,2) NULL,
        ImportedAt       DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy       NVARCHAR(50)  NULL,
        CONSTRAINT UX_ForecastPostTargets_Campaign_MaHang UNIQUE (CampaignId, MaHang),
        CONSTRAINT FK_ForecastPostTargets_Campaign FOREIGN KEY (CampaignId)
            REFERENCES dwh.ForecastPostCampaigns (Id)
    );
    CREATE INDEX IX_ForecastPostTargets_Campaign ON dwh.ForecastPostTargets (CampaignId);
END
GO

-- Chỉ tiêu cấp MÃ ĐIỂM + MÃ HÀNG (sheet "Chi tiết theo siêu thị") — Giá
-- bán/Giá KM/Scheme KM nhập tay TRƯỚC khi IT cài khuyến mãi thật lên
-- DSMART16 (giai đoạn LẬP KẾ HOẠCH — xem bc-forecast-post.md mục 1). 1
-- dòng/(MaDiem, MaHang)/chiến dịch — MaDiem CHẤP NHẬN sentinel 'ALL' (giá/
-- scheme giống nhau toàn chuỗi, khỏi phải gõ lặp lại từng siêu thị) HOẶC 1
-- Mã Điểm cụ thể (mirror PushSaleCampaignSkus.MaDiem — KHÔNG dùng cặp áp
-- dụng/loại trừ ở bảng này vì đây là GIÁ TRỊ nhập theo từng điểm, không
-- phải cờ bật/tắt phạm vi).
IF OBJECT_ID('dwh.ForecastPostPricing', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.ForecastPostPricing (
        Id             BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        CampaignId     INT           NOT NULL,
        MaDiem         NVARCHAR(10)  NOT NULL DEFAULT 'ALL',
        MaHang         NVARCHAR(50)  NOT NULL,
        GiaBan         DECIMAL(18,2) NULL,
        GiaKM          DECIMAL(18,2) NULL,
        SchemeKM       NVARCHAR(500) NULL,
        -- MaHangTangKem (bản mới, theo phân tích file mẫu "HOT_KY_2.xlsx"
        -- cột "Core Mini" — mã hàng TẶNG KÈM trong scheme "Mua 1 tặng 1"...)
        MaHangTangKem  NVARCHAR(50)  NULL,
        ImportedAt     DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        ImportedBy     NVARCHAR(50)  NULL,
        CONSTRAINT UX_ForecastPostPricing_Campaign_MaDiem_MaHang UNIQUE (CampaignId, MaDiem, MaHang),
        CONSTRAINT FK_ForecastPostPricing_Campaign FOREIGN KEY (CampaignId)
            REFERENCES dwh.ForecastPostCampaigns (Id)
    );
    CREATE INDEX IX_ForecastPostPricing_Campaign ON dwh.ForecastPostPricing (CampaignId);
END
GO

-- dwh.ForecastPostTargets — thêm 6 cột "Chỉ tiêu" CẤP MÃ HÀNG (bản 12.85,
-- theo yêu cầu người dùng 14/12/2026 — file mẫu "Demo-Forecast-Post-2-sheet"
-- bỏ hẳn 3 cột SL/Doanh số/Lợi nhuận dự kiến (ước lượng tay, đã thay bằng
-- 2 cột TB 15 ngày/TB 15 ngày cao nhất tự tính từ bản 12.77) — thay bằng
-- Giá bán/Giá KM/Scheme KM/Mã hàng tặng kèm/HOT/Đơn vị sản phẩm, mirror Y
-- HỆT 4 cột đã có ở dwh.ForecastPostPricing (Giá bán/Giá KM/Scheme KM/Mã
-- hàng tặng kèm) NHƯNG ở CẤP MÃ HÀNG (không theo từng siêu thị — người
-- dùng xác nhận "nhập tay THÊM, riêng 1 bộ cho CHỈ 1 Mã hàng, không theo
-- siêu thị") — admin nhập ĐỘC LẬP với Pricing (2 bảng, 2 bộ giá trị RIÊNG,
-- không đồng bộ/copy qua lại tự động). %KM KHÔNG lưu cột riêng — tính lại
-- từ GiaBan/GiaKM giống hệt dwh.ForecastPostPricing (xem
-- lib/forecastPostRunner.js:pctOrNull()).
IF COL_LENGTH('dwh.ForecastPostTargets', 'GiaBan') IS NULL
BEGIN
    ALTER TABLE dwh.ForecastPostTargets ADD
        GiaBan         DECIMAL(18,2) NULL,
        GiaKM          DECIMAL(18,2) NULL,
        SchemeKM       NVARCHAR(500) NULL,
        MaHangTangKem  NVARCHAR(50)  NULL,
        -- Hot (cờ "mặt hàng HOT") — NOT NULL DEFAULT 0 để dòng Targets ĐÃ
        -- NHẬP từ trước bản 12.85 (chưa có cột này) tự hiểu là "không HOT"
        -- thay vì NULL mơ hồ (checkbox trên etl-admin cần giá trị rõ ràng).
        Hot            BIT           NOT NULL DEFAULT 0,
        DonViSanPham   NVARCHAR(50)  NULL;
END
GO

-- dwh.ForecastPostTargets.Hot: BIT -> NVARCHAR(50) (bản mới 21/12/2026,
-- theo yêu cầu người dùng — "cột HOT ra đúng thông tin chuỗi ký tự khi
-- nhập ở chỉ tiêu và ko tự đổi sang x"). TRƯỚC ĐÂY "Hot" chỉ là CỜ boolean
-- (bất kỳ ký tự nào khác rỗng -> 1) — mỗi lần xuất/hiển thị lại LUÔN ép
-- về chữ "x" cố định, XOÁ MẤT nguyên văn admin đã gõ (vd gõ "Hot cao điểm"
-- chỉ còn lại "x"). Giờ lưu NGUYÊN VĂN chuỗi đã nhập.
-- KHÔNG dùng thẳng ALTER COLUMN (ép kiểu BIT->NVARCHAR mặc định của SQL
-- Server cho ra '0'/'1' — SAI Ý NGHĨA: '0' là chuỗi KHÔNG RỖNG nên JS
-- `r.Hot || null` sẽ hiểu NHẦM mọi dòng TRƯỚC ĐÂY "không HOT" (Hot=0)
-- thành ĐANG HOT với nội dung "0") — thêm cột mới, tự quy đổi ĐÚNG Ý
-- NGHĨA cũ (1 -> 'x' cho khớp đúng những gì report đã hiển thị trước khi
-- sửa bản này; 0 -> NULL = không HOT), rồi xoá cột cũ, đổi tên lại.
-- PHẢI tự tìm + xoá đúng constraint DEFAULT (0) của "Hot" TRƯỚC khi DROP
-- COLUMN (SỬA LỖI THẬT qua review độc lập) — `DROP COLUMN` chỉ TỰ ĐỘNG
-- xoá default constraint không tên khi CSDL đang ở compatibility level
-- >= 130 (SQL Server 2016+); CSDL `HCRC_DWH` của dự án này đã XÁC NHẬN
-- THẬT đang ở mức CŨ hơn (xem VERSION.md bản 10.16, lý do khác hẳn —
-- `sys.dm_db_log_space_usage()` không nhận diện được) — nếu mức này vẫn
-- chưa nâng, `DROP COLUMN` sẽ báo lỗi "object đang được tham chiếu", bỏ
-- dở giữa chừng (đã thêm HotText nhưng chưa đổi tên lại).
IF EXISTS (
    SELECT 1 FROM sys.columns c
    JOIN sys.types t ON c.user_type_id = t.user_type_id
    WHERE c.object_id = OBJECT_ID('dwh.ForecastPostTargets') AND c.name = 'Hot' AND t.name = 'bit'
)
BEGIN
    DECLARE @HotDefaultConstraint SYSNAME;
    SELECT @HotDefaultConstraint = dc.name
    FROM sys.default_constraints dc
    JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id
    WHERE dc.parent_object_id = OBJECT_ID('dwh.ForecastPostTargets') AND c.name = 'Hot';
    IF @HotDefaultConstraint IS NOT NULL
        EXEC('ALTER TABLE dwh.ForecastPostTargets DROP CONSTRAINT [' + @HotDefaultConstraint + ']');

    ALTER TABLE dwh.ForecastPostTargets ADD HotText NVARCHAR(50) NULL;
    EXEC('UPDATE dwh.ForecastPostTargets SET HotText = CASE WHEN Hot = 1 THEN N''x'' ELSE NULL END');
    ALTER TABLE dwh.ForecastPostTargets DROP COLUMN Hot;
    EXEC sp_rename 'dwh.ForecastPostTargets.HotText', 'Hot', 'COLUMN';
END
GO

-- dwh.ForecastPostTargets — BỎ HẲN UNIQUE constraint (CampaignId, MaHang)
-- (bản mới 21/12/2026, theo yêu cầu người dùng — "mã trùng nhau nhưng áp
-- dụng cho mart hoặc minimart phải giữ nguyên, chỉ loại trừ khi 1 hàng
-- giống hệt nhau"). TRƯỚC ĐÂY constraint cũ chỉ cho phép ĐÚNG 1 dòng/mã
-- hàng/chiến dịch — giờ 1 mã hàng CÓ THỂ có nhiều dòng Target nếu PHẠM VI
-- áp dụng khác nhau (vd 1 dòng chỉ Mart giá X, 1 dòng chỉ Minimart giá Y),
-- mỗi dòng giữ bộ Giá/Scheme/HOT RIÊNG. Xem etl/lib/forecastPostImport.js
-- (parseTargetSheet() dedup theo phạm vi + MERGE_TARGET_SQL khớp theo
-- phạm vi) và rp-server/lib/forecastPostRunner.js (findTargetsForPricing()
-- tra ĐÚNG dòng Target khớp phạm vi cho từng dòng Pricing, thay vì Map
-- 1-mã-hàng-1-giá-trị cũ).
-- KHÔNG thay bằng 1 UNIQUE constraint RỘNG HƠN gồm đủ 6 cột phạm vi (ý
-- định BAN ĐẦU, SỬA LỖI THẬT qua review độc lập) — 4 trong 6 cột đó là
-- NVARCHAR(500) (MaDiemApDung/MaDiemLoaiTru/MaDiemLoaiTruMart/
-- MaDiemLoaiTruMinimart, mỗi cột có thể chứa danh sách DÀI nhiều Mã
-- Điểm) — SQL Server giới hạn ĐỘ DÀI THẬT của 1 khoá UNIQUE/INDEX ở mức
-- 900-1700 byte tuỳ compatibility level; cộng dồn NHIỀU cột NVARCHAR(500)
-- (mỗi cột tối đa 1000 byte) dễ VƯỢT giới hạn này ở ĐÚNG những dòng khai
-- NHIỀU Mã Điểm cụ thể (chuỗi lớn, siêu thị nhiều) — gây lỗi SQL 1946
-- "exceeds the maximum length" ngay LÚC GHI (không phải lúc ALTER TABLE
-- — ALTER TABLE vẫn chạy "thành công", lỗi chỉ lộ ra khi có dòng DÀI đủ
-- để vượt ngưỡng, khó phát hiện lúc kiểm thử với dữ liệu mẫu ngắn). Thu
-- hẹp constraint chỉ còn vài cột NGẮN (vd bỏ 4 cột NVARCHAR(500)) cũng
-- KHÔNG đúng — sẽ CHẶN NHẦM 2 dòng hợp lệ chỉ khác nhau ở ĐÚNG 1 trong 4
-- cột dài đó (vd 2 dòng cùng để trống Mart/Minimart, chỉ khác danh sách
-- "Mã điểm áp dụng" cụ thể). dwh.ForecastPostPricing (bảng tương tự,
-- cũng có cột NVARCHAR(500) MaDiemLoaiTru) ĐÃ theo đúng tinh thần này từ
-- trước — UNIQUE constraint của nó (UX_ForecastPostPricing_Campaign_
-- MaDiem_MaHang) KHÔNG gồm MaDiemLoaiTru. KẾT LUẬN: bỏ hẳn ràng buộc
-- UNIQUE ở cấp CSDL cho Targets, dựa HOÀN TOÀN vào dedup tầng ứng dụng
-- (parseTargetSheet() + dupeTargetAfterResolve ở routes/admin/
-- forecastPostCampaigns.js, ĐÃ chuẩn hoá thứ tự danh sách + coi NULL là
-- TRÙNG qua ISNULL(...,'')) — AN TOÀN vì dwh.ForecastPostTargets CHỈ
-- được ghi qua ĐÚNG 1 đường (upsertForecastPostBoth(), không có route/
-- script nào khác INSERT/UPDATE trực tiếp bảng này).
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UX_ForecastPostTargets_Campaign_MaHang' AND parent_object_id = OBJECT_ID('dwh.ForecastPostTargets'))
BEGIN
    ALTER TABLE dwh.ForecastPostTargets DROP CONSTRAINT UX_ForecastPostTargets_Campaign_MaHang;
END
GO

-- dwh.ForecastPostPricing — thêm cột MaDiemLoaiTru (bản mới, theo yêu cầu
-- người dùng 15/12/2026: "người dùng áp dụng 32 siêu thị thì người ta
-- không thể ghi 32 điểm nữa, người ta chỉ ghi all là loại trừ [vài] siêu
-- thị thôi") — mirror ĐÚNG cơ chế "Mã điểm áp dụng"="All" + "Mã điểm loại
-- trừ" đã có ở dwh.ForecastPostTargets (xem ALTER phía trên), NHƯNG CHỈ
-- thêm cột LOẠI TRỪ — Pricing KHÔNG cần thêm "Mã ST áp dụng" (cột "Mã ST"
-- có sẵn TỪ ĐẦU đã làm đúng vai trò đó: "All" hoặc 1 Mã Điểm cụ thể, chỉ
-- thiếu lựa chọn trung gian "All trừ vài điểm"). CHỈ CÓ Ý NGHĨA khi
-- MaDiem='ALL' (xem lib/forecastPostCore.js:matchesMaDiemFilter()) — 1
-- dòng MaDiem cụ thể không cần loại trừ gì (tự nó đã là 1 điểm duy nhất).
IF COL_LENGTH('dwh.ForecastPostPricing', 'MaDiemLoaiTru') IS NULL
BEGIN
    ALTER TABLE dwh.ForecastPostPricing ADD MaDiemLoaiTru NVARCHAR(500) NULL;
END
GO

-- dwh.ForecastPostTargets/ForecastPostPricing — thêm 4 cột lọc theo LOẠI
-- CHUỖI (bản mới 16/12/2026, theo yêu cầu người dùng — "thêm các cột áp
-- dụng mini mart, loại trừ mini mart, áp dụng mart, loại trừ mart để có
-- thêm nhiều điều kiện lọc") — LỚP LỌC THÊM, GIAO (AND) với "Mã điểm/ST
-- áp dụng/loại trừ" đã có (người dùng xác nhận qua AskUserQuestion), KHÔNG
-- thay thế cơ chế cũ — xem lib/forecastPostCore.js:matchesChainTypeScope().
-- ApDungMart/ApDungMinimart — để trống (trục KHÔNG kích hoạt, mặc định
-- cũ) hoặc "All" (kích hoạt, CHỈ tính đúng Mã Điểm có
-- etl.DiemStkMapping.LoaiChuoi='MART'/'MINIMART' tương ứng) — KHÔNG có
-- khái niệm "danh sách cụ thể" như "Mã điểm áp dụng" (chỉ lọc theo LOẠI
-- CHUỖI, không theo từng điểm). MaDiemLoaiTruMart/MaDiemLoaiTruMinimart —
-- CHỈ có ý nghĩa khi ApDungMart/ApDungMinimart tương ứng đang = "All" —
-- loại các Mã Điểm này khỏi trục Mart/Minimart (mirror ĐÚNG
-- MaDiemApDung/MaDiemLoaiTru cũ).
IF COL_LENGTH('dwh.ForecastPostTargets', 'ApDungMart') IS NULL
BEGIN
    ALTER TABLE dwh.ForecastPostTargets ADD
        ApDungMart             NVARCHAR(10)  NULL,
        MaDiemLoaiTruMart      NVARCHAR(500) NULL,
        ApDungMinimart         NVARCHAR(10)  NULL,
        MaDiemLoaiTruMinimart  NVARCHAR(500) NULL;
END
GO

IF COL_LENGTH('dwh.ForecastPostPricing', 'ApDungMart') IS NULL
BEGIN
    ALTER TABLE dwh.ForecastPostPricing ADD
        ApDungMart             NVARCHAR(10)  NULL,
        MaDiemLoaiTruMart      NVARCHAR(500) NULL,
        ApDungMinimart         NVARCHAR(10)  NULL,
        MaDiemLoaiTruMinimart  NVARCHAR(500) NULL;
END
GO

-- dwh.ForecastPostPricing — BỎ HẲN UNIQUE constraint (CampaignId, MaDiem,
-- MaHang) (bản mới 21/12/2026, SỬA LỖI THẬT phát hiện qua review độc lập
-- + người dùng báo cáo thật "mã hàng điền rất nhiều minimart nhưng ra
-- chi tiết minimart lại có ít mã" — xem etl/lib/forecastPostImport.js:
-- parsePricingSheet()). Nguyên văn yêu cầu người dùng xác nhận: "trùng
-- lặp tôi xác nhận phải đúng 100% trên 1 dòng mới loại trừ nhé (quy tắc
-- cho tất cả báo cáo) vì áp dụng họ có thể áp dụng nhiều siêu thị khác
-- nhau với giá bán khác nhau" — ĐÚNG tinh thần đã áp dụng cho
-- dwh.ForecastPostTargets (xem ALTER phía trên, bản 21/12/2026) nhưng
-- lúc đó CHƯA áp dụng cho Pricing (constraint NÀY bị BỎ SÓT): dedup tầng
-- ứng dụng (parsePricingSheet() + dupeAfterResolve ở routes/admin/
-- forecastPostCampaigns.js) đã được sửa để CHO PHÉP 1 mã hàng có NHIỀU
-- dòng Pricing nếu khác phạm vi (vd 1 dòng chỉ Mart giá X, 1 dòng chỉ
-- Minimart giá Y, CÙNG "Mã ST"=All) — nhưng UNIQUE constraint CŨ
-- (CampaignId, MaDiem, MaHang) vẫn CHẶN đúng combo này ở tầng CSDL, gây
-- lỗi "Violation of UNIQUE KEY constraint" lúc INSERT/MERGE, khiến CẢ
-- GIAO DỊCH bị rollback (import thất bại HOÀN TOÀN, NẶNG HƠN hẳn lỗi
-- "âm thầm mất 113/115 dòng" ban đầu). KHÔNG thay bằng 1 UNIQUE constraint
-- RỘNG HƠN gồm đủ các cột phạm vi — CÙNG lý do đã giải thích cho
-- dwh.ForecastPostTargets ở trên (MaDiemLoaiTru/MaDiemLoaiTruMart/
-- MaDiemLoaiTruMinimart đều NVARCHAR(500), cộng dồn dễ vượt giới hạn độ
-- dài khoá UNIQUE/INDEX của SQL Server) — dựa HOÀN TOÀN vào dedup tầng
-- ứng dụng, AN TOÀN vì dwh.ForecastPostPricing CHỈ được ghi qua ĐÚNG 1
-- đường (upsertForecastPostBoth(), không có route/script nào khác
-- INSERT/UPDATE trực tiếp bảng này). ĐỒNG THỜI đã mở rộng ON clause của
-- MERGE_PRICING_SQL (etl/lib/forecastPostImport.js) để khớp theo ĐỦ các
-- cột phạm vi (không chỉ CampaignId/MaDiem/MaHang như trước) — nếu không
-- mở rộng ON clause, 2 dòng khác phạm vi (Mart/Minimart) upload LẦN SAU
-- sẽ bị MERGE coi là "cùng 1 dòng" rồi GHI ĐÈ NHẦM lẫn nhau.
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UX_ForecastPostPricing_Campaign_MaDiem_MaHang' AND parent_object_id = OBJECT_ID('dwh.ForecastPostPricing'))
BEGIN
    ALTER TABLE dwh.ForecastPostPricing DROP CONSTRAINT UX_ForecastPostPricing_Campaign_MaDiem_MaHang;
END
GO

-- dwh.SkuStatusHistory (bản 14.59) — mỗi dòng = 1 lần 1 mã hàng đổi trạng thái
-- trên DSMART (SKU_DEF.STATUS: '01'=Hoạt động, '02'/'03'/'04'=khoá), do ETL ghi
-- sau mỗi lượt đồng bộ domain pmh_full_barcode (etl/lib/skuStatusHistory.js).
-- Dùng cho cột "Sku Tăng giảm sau quy hoạch gốc" ở báo cáo ASM, sheet Recap 2.
IF NOT EXISTS (SELECT 1 FROM sys.tables t JOIN sys.schemas s ON t.schema_id = s.schema_id WHERE s.name = 'dwh' AND t.name = 'SkuStatusHistory')
BEGIN
    CREATE TABLE dwh.SkuStatusHistory (
        Id         BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        MaHang     NVARCHAR(50)  NOT NULL,
        TrangThai  NVARCHAR(20)  NOT NULL,
        ChangedAt  DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_SkuStatusHistory_MaHang ON dwh.SkuStatusHistory (MaHang, Id) INCLUDE (TrangThai, ChangedAt);
END
GO

-- dwh.LoyaltyPrograms, dwh.LoyaltyLedger (bản 15.0) — "Chương trình tặng voucher - tích điểm khách hàng" (bc-tich-diem.md). Programs: chương trình khai ở etl-admin.
-- Ledger: sổ điểm từng bill, job etl/jobs/loyaltyPoints.js ghi. Loai: T = tích, R = bill trả hàng, H = bill gốc bị huỷ.
-- TrangThaiGhi = 'TINH_THU': mới tính, CHƯA ghi điểm vào DSMART.
IF OBJECT_ID('dwh.LoyaltyPrograms', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.LoyaltyPrograms (
        Id           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Name         NVARCHAR(200)  NOT NULL,
        StartDate    DATE           NOT NULL,
        EndDate      DATE           NOT NULL,
        PhamVi       VARCHAR(10)    NOT NULL DEFAULT 'ALL',   -- ALL | MART | MINIMART | STORES
        MaDiemList   NVARCHAR(MAX)  NULL,                     -- PhamVi = STORES: mã điểm cách nhau bằng dấu phẩy
        DieuKienJson NVARCHAR(MAX)  NOT NULL,                 -- [{"tu":500000,"den":1000000,"phanTram":3}]
        PhanTramDsmart DECIMAL(5,2) NULL DEFAULT 1,           -- % DSMART đang tự tích, chương trình chỉ cộng phần còn lại; NULL = lấy đúng số DSMART đã tích ở từng bill
        DiemToiDa    INT            NULL,                     -- điểm tối đa 1 bill, NULL = không giới hạn
        Emails       NVARCHAR(1000) NOT NULL,
        SoNgayTra    INT            NOT NULL DEFAULT 7,       -- bill trả hàng trong chừng này ngày sau khi mua thì trừ điểm
        IsActive     BIT            NOT NULL DEFAULT 1,       -- 0 = tạm dừng, không tính bill mới
        KetThucLuc   DATETIME2(0)   NULL,                     -- giờ Việt Nam bấm "Kết thúc chương trình"; NULL = tự đóng lúc 24h ngày EndDate
        DaMo         BIT            NOT NULL DEFAULT 0,       -- đã tới 5h sáng ngày bắt đầu và đã bật job đồng bộ
        DaChot       BIT            NOT NULL DEFAULT 0,       -- đã đóng và đã đọc xong các bill cuối cùng, không tích thêm nữa
        PhienBan     INT            NOT NULL DEFAULT 1,       -- tăng mỗi lần sửa phần ảnh hưởng tới điểm
        PhienBanDaTinh INT          NOT NULL DEFAULT 0,       -- khác PhienBan = job phải tính lại từ đầu chương trình
        LastRunAt    DATETIME2(3)   NULL,
        LastError    NVARCHAR(1000) NULL,
        CreatedAt    DATETIME2(3)   NOT NULL DEFAULT SYSUTCDATETIME(),
        CreatedBy    NVARCHAR(50)   NULL
    );
END
GO
IF OBJECT_ID('dwh.LoyaltyLedger', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.LoyaltyLedger (
        Id              BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        ProgramId       INT           NOT NULL CONSTRAINT FK_LoyaltyLedger_Program REFERENCES dwh.LoyaltyPrograms (Id),
        Loai            CHAR(1)       NOT NULL,
        TransNum        VARCHAR(20)   NOT NULL,
        BillGoc         VARCHAR(20)   NULL,
        CardId          VARCHAR(20)   NOT NULL,   -- '' = khách không quẹt thẻ (chỉ có ở chương trình tặng voucher, bản 17.0)
        CustId          VARCHAR(20)   NULL,
        StkId           VARCHAR(20)   NOT NULL,
        MaDiem          NVARCHAR(20)  NULL,
        Ngay            DATE          NOT NULL,
        Gio             VARCHAR(5)    NOT NULL,
        GiaTri          BIGINT        NOT NULL,
        DieuKien        INT           NOT NULL,
        PhanTram        DECIMAL(5,2)  NOT NULL,
        DiemChuongTrinh BIGINT        NOT NULL,   -- tổng điểm khách được hưởng = DiemDsmart + DiemCongThem
        DiemDsmart      BIGINT        NOT NULL,   -- DSMART đã tự tích hoặc tự trừ
        DiemCongThem    BIGINT        NOT NULL,   -- phần chương trình phải cộng thêm hoặc trừ thêm
        TraHet          BIT           NOT NULL DEFAULT 0,
        TrangThaiGhi    VARCHAR(10)   NOT NULL DEFAULT 'TINH_THU',
        GhiLuc          DATETIME2(3)  NULL,
        CapNhatLuc      DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UX_LoyaltyLedger_Bill UNIQUE (TransNum, Loai)
    );
    CREATE INDEX IX_LoyaltyLedger_Program ON dwh.LoyaltyLedger (ProgramId, Ngay);
    CREATE INDEX IX_LoyaltyLedger_BillGoc ON dwh.LoyaltyLedger (BillGoc);
    CREATE INDEX IX_LoyaltyLedger_Ngay ON dwh.LoyaltyLedger (Ngay);
END
GO
-- Bản 15.3: số dư thẻ trên DSMART ngay trước khi tích điểm của bill (đã trừ điểm khách tiêu ở bill đó), và số điểm khách tiêu ở bill. NULL = chưa đọc được.
IF COL_LENGTH('dwh.LoyaltyLedger', 'SoDuTruoc') IS NULL ALTER TABLE dwh.LoyaltyLedger ADD SoDuTruoc BIGINT NULL;
IF COL_LENGTH('dwh.LoyaltyLedger', 'DiemTieu') IS NULL ALTER TABLE dwh.LoyaltyLedger ADD DiemTieu BIGINT NULL;
GO
-- Bản 15.4: chương trình chỉ áp dụng cho danh sách thẻ. 1 dòng = 1 thẻ trong 1 khoảng ngày; TuNgay NULL = từ đầu chương trình, DenNgay NULL = đang áp dụng.
-- PhanTram NULL = theo điều kiện chung của chương trình; có số thì mọi bill của thẻ được hưởng đúng % đó.
IF COL_LENGTH('dwh.LoyaltyPrograms', 'TheoDanhSach') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD TheoDanhSach BIT NOT NULL CONSTRAINT DF_LoyaltyPrograms_TheoDanhSach DEFAULT 0;
GO
IF OBJECT_ID('dwh.LoyaltyProgramCards', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.LoyaltyProgramCards (
        Id        BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        ProgramId INT          NOT NULL CONSTRAINT FK_LoyaltyProgramCards_Program REFERENCES dwh.LoyaltyPrograms (Id),
        CardId    VARCHAR(20)  NOT NULL,
        PhanTram  DECIMAL(5,2) NULL,
        TuNgay    DATE         NULL,
        DenNgay   DATE         NULL
    );
    CREATE INDEX IX_LoyaltyProgramCards_Card ON dwh.LoyaltyProgramCards (ProgramId, CardId) INCLUDE (PhanTram, TuNgay, DenNgay);
    CREATE UNIQUE INDEX UX_LoyaltyProgramCards_DangApDung ON dwh.LoyaltyProgramCards (ProgramId, CardId) WHERE DenNgay IS NULL;
END
GO
-- Bản 15.9: chương trình TẶNG VOUCHER theo mệnh giá (HinhThuc = 'VOUCHER'), bên cạnh tích điểm % (HinhThuc = 'DIEM'). DieuKienJson của voucher: [{"tu":500000,"den":1000000,"menhGia":50000}].
-- Sổ điểm: dòng voucher để mọi cột điểm = 0, tiền voucher nằm ở VoucherTruoc -> VoucherSau (bán: 0 -> 50000; trả hàng: 100000 -> 50000; huỷ: 50000 -> 0).
IF COL_LENGTH('dwh.LoyaltyPrograms', 'HinhThuc') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD HinhThuc VARCHAR(10) NOT NULL CONSTRAINT DF_LoyaltyPrograms_HinhThuc DEFAULT 'DIEM';
IF COL_LENGTH('dwh.LoyaltyLedger', 'HinhThuc') IS NULL ALTER TABLE dwh.LoyaltyLedger ADD HinhThuc VARCHAR(10) NOT NULL CONSTRAINT DF_LoyaltyLedger_HinhThuc DEFAULT 'DIEM';
IF COL_LENGTH('dwh.LoyaltyLedger', 'VoucherTruoc') IS NULL ALTER TABLE dwh.LoyaltyLedger ADD VoucherTruoc BIGINT NULL;
IF COL_LENGTH('dwh.LoyaltyLedger', 'VoucherSau') IS NULL ALTER TABLE dwh.LoyaltyLedger ADD VoucherSau BIGINT NULL;
IF COL_LENGTH('dwh.LoyaltyLedger', 'MucVoucherJson') IS NULL ALTER TABLE dwh.LoyaltyLedger ADD MucVoucherJson VARCHAR(2000) NULL; -- các mức voucher LÚC TẶNG (dòng T), để khách trả hàng thì xét theo đúng mức đó dù chương trình đã sửa
IF COL_LENGTH('dwh.LoyaltyProgramCards', 'MenhGia') IS NULL ALTER TABLE dwh.LoyaltyProgramCards ADD MenhGia INT NULL; -- mệnh giá voucher riêng của thẻ; NULL = theo điều kiện chung
GO
-- Bản 17.0: chương trình tặng voucher có phát voucher ở quầy. DaiVoucherJson: các dải mã voucher của chương trình, [{"tu":"E00000000001","den":"E00000000500"}],
-- NULL = chưa khai. SoNgayNhan: không dùng nữa từ bản 17.7, thay bằng SoPhutNhan. BatBuocBill = 1: thu ngân phải nhập số bill mới phát được voucher.
IF COL_LENGTH('dwh.LoyaltyPrograms', 'DaiVoucherJson') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD DaiVoucherJson NVARCHAR(MAX) NULL;
IF COL_LENGTH('dwh.LoyaltyPrograms', 'SoNgayNhan') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD SoNgayNhan INT NOT NULL CONSTRAINT DF_LoyaltyPrograms_SoNgayNhan DEFAULT 7;
IF COL_LENGTH('dwh.LoyaltyPrograms', 'BatBuocBill') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD BatBuocBill BIT NOT NULL CONSTRAINT DF_LoyaltyPrograms_BatBuocBill DEFAULT 0;
-- Bản 17.7: SoPhutNhan = khách được nhận voucher trong chừng này phút sau giờ mua (người dùng chốt 30/12/2026), thay cho SoNgayNhan (không dùng nữa).
IF COL_LENGTH('dwh.LoyaltyPrograms', 'SoPhutNhan') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD SoPhutNhan INT NOT NULL CONSTRAINT DF_LoyaltyPrograms_SoPhutNhan DEFAULT 60;
-- DaDocMoiBill = 1: đã đọc bill mua và bill trả không quẹt thẻ từ đầu chương trình (chương trình tạo trước bản 17.0 chỉ có bill quẹt thẻ, job phải đọc bù 1 lần).
IF COL_LENGTH('dwh.LoyaltyPrograms', 'DaDocMoiBill') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD DaDocMoiBill BIT NOT NULL CONSTRAINT DF_LoyaltyPrograms_DaDocMoiBill DEFAULT 0;
-- DoiSoatTuNgay: chỉ đối soát phát voucher từ ngày này, NULL = từ ngày bắt đầu. Chương trình đang chạy lúc lên bản 17.0 thì lấy ngày lên bản, vì trước đó chưa có sổ phát.
IF COL_LENGTH('dwh.LoyaltyPrograms', 'DoiSoatTuNgay') IS NULL
BEGIN
    ALTER TABLE dwh.LoyaltyPrograms ADD DoiSoatTuNgay DATE NULL;
    EXEC('UPDATE dwh.LoyaltyPrograms SET DoiSoatTuNgay = CAST(DATEADD(HOUR, 7, SYSUTCDATETIME()) AS DATE) WHERE HinhThuc = ''VOUCHER'' AND StartDate < CAST(DATEADD(HOUR, 7, SYSUTCDATETIME()) AS DATE)');
END
GO
-- 1 bill được hưởng cả 1 chương trình tích điểm lẫn 1 chương trình voucher chạy cùng lúc, nên khoá của sổ điểm có thêm HinhThuc.
IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UX_LoyaltyLedger_BillHinhThuc')
    ALTER TABLE dwh.LoyaltyLedger ADD CONSTRAINT UX_LoyaltyLedger_BillHinhThuc UNIQUE (TransNum, Loai, HinhThuc);
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UX_LoyaltyLedger_Bill')
    ALTER TABLE dwh.LoyaltyLedger DROP CONSTRAINT UX_LoyaltyLedger_Bill;
-- Quy tắc A16: voucher KHÔNG BAO GIỜ đồng bộ sang DSMART. CSDL tự từ chối dòng voucher có điểm, hoặc có trạng thái ghi khác KHONG_GHI.
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_LoyaltyLedger_VoucherKhongGhi')
    ALTER TABLE dwh.LoyaltyLedger ADD CONSTRAINT CK_LoyaltyLedger_VoucherKhongGhi
        CHECK (HinhThuc = 'DIEM' OR (HinhThuc = 'VOUCHER' AND TrangThaiGhi = 'KHONG_GHI' AND GhiLuc IS NULL AND DiemChuongTrinh = 0 AND DiemDsmart = 0 AND DiemCongThem = 0));
GO
-- Bản 17.9: ghi điểm chương trình sang DSMART (quy tắc A15). Mặc định TẮT ở mọi chương trình, chỉ IT bật. GhiDiemLyDo: vì sao đang tắt.
-- GhiThuJson: phạm vi chạy thử {"cardId","maDiem","ngay"}, NULL = mọi bill. NguongDuyet: bill được cộng quá số này phải chờ IT duyệt. HoanDiem = 1: thu lại toàn bộ điểm đã ghi.
IF COL_LENGTH('dwh.LoyaltyPrograms', 'GhiDiem') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD GhiDiem BIT NOT NULL CONSTRAINT DF_LoyaltyPrograms_GhiDiem DEFAULT 0;
IF COL_LENGTH('dwh.LoyaltyPrograms', 'GhiDiemLuc') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD GhiDiemLuc DATETIME2(0) NULL;
IF COL_LENGTH('dwh.LoyaltyPrograms', 'GhiDiemBoi') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD GhiDiemBoi NVARCHAR(50) NULL;
IF COL_LENGTH('dwh.LoyaltyPrograms', 'GhiDiemLyDo') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD GhiDiemLyDo NVARCHAR(300) NULL;
IF COL_LENGTH('dwh.LoyaltyPrograms', 'GhiThuJson') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD GhiThuJson NVARCHAR(300) NULL;
IF COL_LENGTH('dwh.LoyaltyPrograms', 'NguongDuyet') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD NguongDuyet BIGINT NOT NULL CONSTRAINT DF_LoyaltyPrograms_NguongDuyet DEFAULT 1000000;
IF COL_LENGTH('dwh.LoyaltyPrograms', 'HoanDiem') IS NULL ALTER TABLE dwh.LoyaltyPrograms ADD HoanDiem BIT NOT NULL CONSTRAINT DF_LoyaltyPrograms_HoanDiem DEFAULT 0;
GO
-- CSDL tự từ chối bật ghi điểm cho chương trình voucher (quy tắc A16).
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_LoyaltyPrograms_VoucherKhongGhi')
    ALTER TABLE dwh.LoyaltyPrograms ADD CONSTRAINT CK_LoyaltyPrograms_VoucherKhongGhi CHECK (HinhThuc = 'DIEM' OR GhiDiem = 0);
GO
-- 1 dòng = 1 lần cộng hoặc trừ điểm trên DSMART. Loai: T tích, R trả hàng, H huỷ, D điều chỉnh. TrangThai: CHO, CHO_DUYET, LOI, DA_GHI. Dòng DA_GHI không bao giờ sửa.
IF OBJECT_ID('dwh.LoyaltyPosts', 'U') IS NULL
BEGIN
    CREATE TABLE dwh.LoyaltyPosts (
        Id        BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        ProgramId INT          NOT NULL CONSTRAINT FK_LoyaltyPosts_Program REFERENCES dwh.LoyaltyPrograms (Id),
        Loai      CHAR(1)      NOT NULL,
        Lan       INT          NOT NULL DEFAULT 1,
        TransNum  VARCHAR(20)  NOT NULL,
        BillGoc   VARCHAR(20)  NOT NULL,   -- bill mua; dòng T thì bằng TransNum
        CardId    VARCHAR(20)  NOT NULL,
        StkId     VARCHAR(20)  NOT NULL,
        Ngay      DATE         NOT NULL,
        Gio       VARCHAR(5)   NOT NULL,
        Diem      BIGINT       NOT NULL,   -- âm = trừ
        TrangThai VARCHAR(10)  NOT NULL DEFAULT 'CHO',
        SoLan     INT          NOT NULL DEFAULT 0,   -- đã gọi DSMART bao nhiêu lần
        Loi       NVARCHAR(500) NULL,
        DuyetDiem BIGINT       NULL,       -- IT đã duyệt tới số điểm này
        DuyetBoi  NVARCHAR(50) NULL,
        TaoLuc    DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        ThuLuc    DATETIME2(3) NULL,
        GhiLuc    DATETIME2(3) NULL,
        CONSTRAINT UX_LoyaltyPosts_MaGhi UNIQUE (TransNum, Loai, Lan)
    );
    CREATE INDEX IX_LoyaltyPosts_Program ON dwh.LoyaltyPosts (ProgramId, TrangThai) INCLUDE (Diem);
    CREATE INDEX IX_LoyaltyPosts_BillGoc ON dwh.LoyaltyPosts (BillGoc);
    CREATE INDEX IX_LoyaltyPosts_Card ON dwh.LoyaltyPosts (CardId, Ngay) INCLUDE (ProgramId, TrangThai, Diem);
END
GO
