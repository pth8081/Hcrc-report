/* ============================================================================
   bao-tri-index-data-warehouse.sql — Bảo trì index ĐỊNH KỲ cho CSDL
   HCRC_DWH (Data Warehouse) — theo yêu cầu người dùng (16/12/2026): "cho
   tôi lệnh index lại tất cả các dữ liệu trong data warehouse để tôi có
   thể chạy index thường xuyên".

   TẦN SUẤT CHẠY — theo đúng xác nhận BAN ĐẦU của người dùng (16/12/2026):
   KHOẢNG MỖI 1-2 THÁNG/lần (KHÔNG CẦN hàng tuần — dữ liệu đồng bộ mỗi
   ngày nhưng mức độ phân mảnh index không tăng nhanh tới mức cần xử lý
   sát sao hơn), chạy NGOÀI GIỜ CAO ĐIỂM (tối muộn/cuối tuần).

   TỰ ĐỘNG HOÁ (bản mới, 21/12/2026, theo yêu cầu người dùng — "chạy câu
   lệnh bảo trì dwh hàng ngày... sau 23h hàng ngày") — script NÀY nay
   CÒN được chạy TỰ ĐỘNG mỗi ngày (mặc định 23:30 giờ VN, đổi qua .env
   `DWH_INDEX_MAINTENANCE_CRON`) qua `etl/jobs/dwhIndexMaintenance.js` —
   đọc THẲNG file này (1 NGUỒN SỰ THẬT DUY NHẤT, không chép lại SQL).
   Chạy HÀNG NGÀY an toàn vì script tự giới hạn qua ngưỡng phân mảnh —
   đa số ngày sẽ KHÔNG làm gì hoặc chỉ REORGANIZE nhẹ. Người dùng VẪN có
   thể mở file này chạy tay qua SSMS bất cứ lúc nào nếu cần (vd muốn xem
   trực tiếp tiến độ ở tab Messages, hoặc kiểm tra ngay sau 1 đợt resync
   lớn) — KHÔNG LÀM SAI/HỎNG gì nếu trùng giờ với lượt chạy tự động
   (review độc lập lưu ý: chỉ CÓ THỂ ra 1-2 dòng "!! LỖI" VÔ HẠI do
   LOCK_TIMEOUT 10 giây nếu CẢ 2 lượt tình cờ cùng đụng ĐÚNG 1 index tại
   CÙNG 1 thời điểm — 1 trong 2 lượt tự bỏ qua index đó, không mất/sai dữ
   liệu, xử lý lại đúng index đó ở lượt chạy kế tiếp).

   ĐÂY LÀ SCRIPT CỐ ĐỊNH, CHẠY LẠI ĐƯỢC NHIỀU LẦN — KHÔNG cần sửa tay khi
   hệ thống có thêm domain/báo cáo mới: tự quét MỌI index của MỌI BẢNG
   người dùng trong CSDL đang kết nối (không liệt kê tên bảng cố định).
   (Hệ thống HCRC hiện KHÔNG dùng "indexed view" — nếu sau này có, cần bổ
   sung thêm 1 nhánh quét riêng, script này chỉ quét index của BẢNG.)

   AN TOÀN VỀ DỮ LIỆU — ĐỌC KỸ TRƯỚC KHI CHẠY:
   Thao tác index (REORGANIZE/REBUILD) KHÔNG BAO GIỜ xoá/sửa nội dung
   dữ liệu — chỉ sắp xếp lại cách LƯU TRỮ VẬT LÝ để đọc nhanh hơn, dữ
   liệu trước/sau giống hệt nhau 100%. KHÁC HẲN thao tác reset
   watermark/resync (xoá rồi nạp lại) đã từng gây sự cố thật trên
   production trước đây — script NÀY không có rủi ro mất số liệu, kể cả
   TẠM THỜI, cho BẤT KỲ báo cáo nào (bao gồm 4 báo cáo "Doanh thu cuối
   ngày" — doanhthu_chinhanh/giaodich_chinhanh và 2 domain Thành viên).

   KHÔNG TÁCH ĐƯỢC THEO BÁO CÁO/DOMAIN — mọi báo cáo (kể cả 4 báo cáo
   "Doanh thu cuối ngày") đều lưu CHUNG 1 bảng dwh.ReportFacts, chỉ khác
   giá trị cột Domain — index là cấu trúc CẤP CẢ BẢNG, không có khái
   niệm "đánh index riêng cho 1 domain". Script này do đó áp dụng CHUNG
   cho toàn bộ dữ liệu, không loại trừ domain nào được.

   RỦI RO DUY NHẤT — KHOÁ BẢNG TẠM THỜI khi REBUILD (không phải mất dữ
   liệu): với index phân mảnh NẶNG, REBUILD (nếu không có ONLINE=ON, chỉ
   bản Enterprise/Developer mới dùng được — script tự kiểm tra qua
   SERVERPROPERTY('EngineEdition') bên dưới) giữ khoá độc quyền trong
   lúc chạy, ảnh hưởng chung TẤT CẢ báo cáo đang chạy lúc đó, không
   riêng gì 4 báo cáo "Doanh thu cuối ngày". Thời gian khoá có thể CHỈ
   vài phút với index nhỏ, nhưng LÂU HƠN NHIỀU với index lớn nhất của
   `dwh.ReportFacts` (bảng giữ hàng chục tháng lịch sử) — không đoán
   trước chính xác được, cần tự theo dõi tiến độ bằng câu lệnh
   `sys.dm_exec_requests.percent_complete` (đã gửi trong hội thoại
   trước) ở 1 cửa sổ Query KHÁC trong lúc script này đang chạy. Script
   ƯU TIÊN REORGANIZE (không khoá bảng, luôn chạy "online") — CHỈ
   REBUILD khi mức phân mảnh thật sự cao — đúng tinh thần "chạy cuối
   tuần/ngoài giờ cao điểm" đã định.

   LƯU Ý RIÊNG CHO LƯỢT CHẠY TỰ ĐỘNG HÀNG ĐÊM (xem @DisableRebuild bên
   dưới, bản mới 21/12/2026) — review độc lập bắt đúng rủi ro ở trên
   (khoá bảng REBUILD) có thể CHẶN job đồng bộ "(TV)" chạy mỗi 2 phút ghi
   vào CÙNG `dwh.ReportFacts` (nguồn 4 báo cáo "Doanh thu cuối ngày"), mà
   lượt chạy TỰ ĐỘNG không có người theo dõi/chọn giờ như lượt chạy TAY —
   nên `jobs/dwhIndexMaintenance.js` CHỦ ĐỘNG đặt cờ `SESSION_CONTEXT`
   trước khi chạy script này, ép MỌI index (dù phân mảnh ≥30%) chỉ
   REORGANIZE (không khoá bảng) thay vì REBUILD. Lượt chạy TAY qua SSMS
   KHÔNG bị ảnh hưởng — vẫn REBUILD như thiết kế gốc khi cần, vì
   `SESSION_CONTEXT` chưa từng đặt trong phiên SSMS mới mở.

   Cách chạy: mở SSMS, kết nối đúng server, chọn CSDL HCRC_DWH
   (USE HCRC_DWH ở dưới), chạy F5 toàn bộ script. Theo dõi tab Messages —
   script tự báo tiến độ từng bảng/index đang xử lý.
   ============================================================================ */
USE HCRC_DWH;
SET NOCOUNT ON;

-- Login thiếu quyền ALTER thì sys.tables trả về RỖNG chứ không báo lỗi: không chặn ở
-- đây sẽ kết thúc "thành công" mà chưa bảo trì được gì.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE schema_id = SCHEMA_ID('dwh'))
    THROW 50000, N'Login đang dùng không thấy bảng nào trong schema dwh — thiếu quyền ALTER, chạy lại dwh/grants.sql.', 1;

-- Ngưỡng phân mảnh theo đúng khuyến nghị chuẩn của Microsoft:
--   < 5%          : bỏ qua, chưa đáng xử lý.
--   5% - 30%      : REORGANIZE (không khoá bảng, an toàn chạy giờ nào cũng được).
--   >= 30%        : REBUILD (nặng hơn, nên chạy ngoài giờ cao điểm).
-- Chỉ xét index có từ 1000 trang (~8MB) trở lên — index nhỏ phân mảnh
-- bao nhiêu cũng không ảnh hưởng tốc độ đọc đáng kể, rebuild chỉ tốn
-- công vô ích.
DECLARE @ReorganizeThreshold FLOAT = 5.0;
DECLARE @RebuildThreshold FLOAT = 30.0;
DECLARE @MinPageCount INT = 1000;

-- @DisableRebuild (bản mới, 21/12/2026, review độc lập bắt lỗi THẬT lúc
-- tự động hoá script này chạy hàng đêm qua jobs/dwhIndexMaintenance.js —
-- xem chú thích đầy đủ ở file đó) — REBUILD (không ONLINE, tuỳ edition
-- SQL Server) giữ khoá ĐỘC QUYỀN trong lúc chạy, có thể CHẶN job đồng bộ
-- "(TV)" chạy mỗi 2 phút ghi thẳng vào CÙNG bảng `dwh.ReportFacts` (nguồn
-- của 4 báo cáo "Doanh thu cuối ngày" — xem quy định CLAUDE.md "Bất kỳ
-- thao tác nào ảnh hưởng dữ liệu LỊCH SỬ... PHẢI CẢNH BÁO RÕ RÀNG"). Lượt
-- chạy TAY (SSMS, người dùng tự chọn giờ ít rủi ro) KHÔNG đặt cờ này —
-- `SESSION_CONTEXT` chưa từng được set trong phiên SSMS mới mở nên luôn
-- đọc ra NULL -> `ISNULL(...,0)` = 0 = hành vi CŨ, KHÔNG đổi gì. CHỈ lượt
-- chạy TỰ ĐỘNG (dwhIndexMaintenance.js gọi `sp_set_session_context` trước
-- khi chạy script này, CÙNG 1 connection) mới đặt = 1, ép dùng
-- REORGANIZE (không khoá bảng, an toàn chạy bất kỳ giờ nào) thay cho
-- REBUILD dù phân mảnh đã vượt @RebuildThreshold — KHÔNG bỏ qua xử lý,
-- chỉ đổi PHƯƠNG PHÁP, vẫn giảm phân mảnh (REORGANIZE nhiều đêm liên tiếp
-- bù lại được phần REBUILD làm tốt hơn 1 lần).
DECLARE @DisableRebuild BIT = ISNULL(CAST(SESSION_CONTEXT(N'HCRC_DisableIndexRebuild') AS BIT), 0);

-- Enterprise/Developer Edition (EngineEdition 3) mới hỗ trợ ONLINE=ON cho
-- REBUILD (gần như không khoá bảng — chỉ giữ khoá rất ngắn lúc bắt đầu/
-- kết thúc, xem chú thích đầy đủ ở chỗ dùng bên dưới) — tự dò, KHÔNG cần
-- người chạy script tự sửa tay.
DECLARE @SupportsOnlineRebuild BIT = CASE WHEN CAST(SERVERPROPERTY('EngineEdition') AS INT) = 3 THEN 1 ELSE 0 END;
DECLARE @ErrorCount INT = 0;
-- Báo tiến độ bằng RAISERROR ... WITH NOWAIT thay cho PRINT: PRINT bị SQL Server giữ
-- lại tới khi đầy bộ đệm nên không thấy ngay đang làm tới đâu. Mức 0 = chỉ là thông
-- báo, không phải lỗi. Chữ tiếng Việt PHẢI có N'...', thiếu N thì "LỖI" có thể thành "L?I". LƯU Ý: trang "Bảo trì DWH" (etl-admin) đọc các dòng này để ghi
-- lịch sử — đổi chữ thì sửa cả etl/lib/dwhMaintenanceHistory.js:parseMessage().
DECLARE @Msg NVARCHAR(2000);

DECLARE @SchemaName SYSNAME, @TableName SYSNAME, @IndexName SYSNAME,
        @Fragmentation FLOAT, @PageCount BIGINT, @IndexType TINYINT, @Sql NVARCHAR(MAX);

-- MAX(fragmentation)/SUM(page_count) theo (schema, bảng, index) — PHÒNG
-- trường hợp bảng được partition sau này (mỗi partition ra 1 dòng riêng
-- ở 'LIMITED' scan): ALTER INDEX không có PARTITION = ... sẽ luôn xử lý
-- NGUYÊN index (mọi partition), nên (a) xét mức phân mảnh CAO NHẤT trong
-- các partition để quyết định REBUILD hay REORGANIZE (tránh lặp lại
-- thao tác trên CÙNG 1 index nhiều lần), và (b) PHẢI SUM (không phải
-- MAX) số trang để biết đúng TỔNG kích thước thật của index — MAX sẽ
-- đánh giá thấp 1 index lớn bị chia nhỏ thành nhiều partition, khiến
-- @MinPageCount loại nhầm cả index đó dù thực tế cần xử lý.
DECLARE IndexCursor CURSOR LOCAL FAST_FORWARD FOR
    SELECT SchemaName, TableName, IndexName, MaxFragmentation, TotalPageCount, IndexType
    FROM (
        SELECT
            s.name AS SchemaName,
            t.name AS TableName,
            i.name AS IndexName,
            i.type AS IndexType,
            MAX(ps.avg_fragmentation_in_percent) AS MaxFragmentation,
            SUM(ps.page_count) AS TotalPageCount
        FROM sys.dm_db_index_physical_stats(DB_ID(), NULL, NULL, NULL, 'LIMITED') ps
        JOIN sys.indexes i ON i.object_id = ps.object_id AND i.index_id = ps.index_id
        JOIN sys.tables t ON t.object_id = ps.object_id
        JOIN sys.schemas s ON s.schema_id = t.schema_id
        WHERE i.name IS NOT NULL          -- bỏ qua heap (bảng không có index cụm)
          AND i.is_disabled = 0
          AND t.is_ms_shipped = 0         -- chỉ bảng của hệ thống HCRC, không đụng bảng nội bộ SQL Server
        GROUP BY s.name, t.name, i.name, i.type
    ) agg
    WHERE TotalPageCount >= @MinPageCount
      AND MaxFragmentation >= @ReorganizeThreshold
    ORDER BY MaxFragmentation DESC;

-- LOCK_TIMEOUT 10 giây — PHÒNG trường hợp 1 báo cáo/job khác đang giữ
-- khoá trên đúng bảng này: mặc định SQL Server CHỜ VÔ HẠN (-1), khiến cả
-- cursor bị TREO ở đúng 1 ALTER INDEX thay vì báo lỗi (bắt được ở TRY/
-- CATCH bên dưới) rồi chuyển sang xử lý index tiếp theo. Lượt chạy sau
-- (tháng sau) sẽ tự thử lại đúng index đó.
SET LOCK_TIMEOUT 10000;

OPEN IndexCursor;
FETCH NEXT FROM IndexCursor INTO @SchemaName, @TableName, @IndexName, @Fragmentation, @PageCount, @IndexType;

WHILE @@FETCH_STATUS = 0
BEGIN
    IF @Fragmentation >= @RebuildThreshold AND @DisableRebuild = 0
    BEGIN
        SET @Msg = CONCAT(CONVERT(VARCHAR(19), SYSDATETIME(), 120), N' — REBUILD ',
            QUOTENAME(@SchemaName), '.', QUOTENAME(@TableName), '.', QUOTENAME(@IndexName),
            N' (phân mảnh ', CAST(ROUND(@Fragmentation, 1) AS VARCHAR(20)), '%, ',
            CAST(@PageCount AS VARCHAR(20)), ' trang)');
        RAISERROR('%s', 0, 1, @Msg) WITH NOWAIT;
        -- SORT_IN_TEMPDB = ON — đẩy bớt I/O/log sắp xếp sang tempdb thay vì
        -- log CSDL chính (đúng quy ước đã dùng cho mọi index phụ trong
        -- dwh/schema.sql, tránh lặp lại sự cố tràn transaction log bản
        -- 11.16) — CHỈ áp dụng cho index clustered/nonclustered THƯỜNG
        -- (type=1,2,3,4 — gồm cả XML/spatial), KHÔNG áp dụng cho
        -- columnstore (type=5,6): SQL Server TỪ CHỐI tuỳ chọn này cho
        -- columnstore, thêm vào sẽ luôn báo lỗi dù index đó rất đáng xử
        -- lý (bảng fact lớn kiểu dwh.ReportFacts là ứng viên dễ gặp nhất
        -- nếu sau này có columnstore).
        -- ONLINE = ON (nếu bản Enterprise/Developer, đã tự dò ở trên) — gần
        -- như không khoá bảng (CHỈ giữ khoá rất ngắn lúc bắt đầu/kết thúc,
        -- không phải "không khoá gì cả"). KHÔNG áp dụng cho index loại XML
        -- (type=3)/spatial (type=4)/columnstore (type=5,6) — SQL Server
        -- KHÔNG hỗ trợ ONLINE cho các loại này ở BẤT KỲ edition nào —
        -- index thường (clustered/nonclustered, type=1,2) mới dùng được.
        -- type IN (1,2,3,4) luôn đi kèm SORT_IN_TEMPDB; ONLINE chỉ cộng
        -- thêm khi type IN (1,2) — tập (1,2) là TẬP CON của (1,2,3,4) nên
        -- hễ có ONLINE thì chắc chắn đã có SORT_IN_TEMPDB, dấu phẩy nối
        -- 2 tuỳ chọn luôn hợp lệ, không cần tính điều kiện dấu phẩy riêng.
        SET @Sql = CONCAT('ALTER INDEX ', QUOTENAME(@IndexName), ' ON ',
            QUOTENAME(@SchemaName), '.', QUOTENAME(@TableName), ' REBUILD',
            CASE WHEN @IndexType IN (1, 2, 3, 4) THEN
                CONCAT(' WITH (SORT_IN_TEMPDB = ON',
                    CASE WHEN @SupportsOnlineRebuild = 1 AND @IndexType IN (1, 2) THEN ', ONLINE = ON' ELSE '' END,
                    ')')
            ELSE '' END, ';');
    END
    ELSE
    BEGIN
        SET @Msg = CONCAT(CONVERT(VARCHAR(19), SYSDATETIME(), 120), N' — REORGANIZE ',
            QUOTENAME(@SchemaName), '.', QUOTENAME(@TableName), '.', QUOTENAME(@IndexName),
            N' (phân mảnh ', CAST(ROUND(@Fragmentation, 1) AS VARCHAR(20)), '%, ',
            CAST(@PageCount AS VARCHAR(20)), ' trang',
            -- Ghi rõ lý do nếu phân mảnh ĐÃ vượt ngưỡng REBUILD nhưng vẫn
            -- chỉ REORGANIZE — tránh người đọc log thắc mắc sao không thấy
            -- REBUILD dù % cao (xem @DisableRebuild ở trên).
            CASE WHEN @Fragmentation >= @RebuildThreshold THEN N', ép REORGANIZE do lượt chạy tự động hàng đêm' ELSE '' END,
            ')');
        RAISERROR('%s', 0, 1, @Msg) WITH NOWAIT;
        SET @Sql = CONCAT('ALTER INDEX ', QUOTENAME(@IndexName), ' ON ',
            QUOTENAME(@SchemaName), '.', QUOTENAME(@TableName), ' REORGANIZE;');
    END

    BEGIN TRY
        EXEC sp_executesql @Sql;
    END TRY
    BEGIN CATCH
        SET @ErrorCount += 1;
        SET @Msg = CONCAT(N'  !! LỖI khi xử lý ', @IndexName, ': ', ERROR_MESSAGE());
        RAISERROR('%s', 0, 1, @Msg) WITH NOWAIT;
        -- Không dừng cả script vì 1 index lỗi — tiếp tục xử lý index khác,
        -- nhưng ĐẾM lại để dòng tổng kết cuối script không báo "HOÀN TẤT"
        -- êm xuôi nếu thật ra có index bị bỏ sót.
    END CATCH

    FETCH NEXT FROM IndexCursor INTO @SchemaName, @TableName, @IndexName, @Fragmentation, @PageCount, @IndexType;
END

CLOSE IndexCursor;
DEALLOCATE IndexCursor;

-- Cập nhật lại thống kê (statistics) — REBUILD tự cập nhật thống kê của
-- CHÍNH index đó, nhưng REORGANIZE thì KHÔNG; thống kê cũ/sai khiến SQL
-- Server chọn execution plan kém ngay cả khi index đã hết phân mảnh.
-- DÙNG UPDATE STATISTICS theo TỪNG BẢNG (KHÔNG dùng sp_updatestats cả
-- CSDL) — review độc lập phát hiện sp_updatestats đòi hỏi quyền
-- db_owner/db_ddladmin/sysadmin (không thoả mãn chỉ bằng ALTER cấp
-- schema), trong khi UPDATE STATISTICS theo bảng CHỈ cần đúng quyền
-- ALTER trên bảng đó — account dwh_index_maintainer đã có sẵn qua GRANT
-- ALTER ON SCHEMA::dwh (xem dwh/grants.sql), KHÔNG cần cấp thêm quyền
-- rộng hơn. QUÉT CÙNG PHẠM VI với IndexCursor ở trên (MỌI schema, chỉ
-- loại bảng hệ thống SQL Server qua is_ms_shipped=0 — KHÔNG giới hạn
-- riêng schema dwh) — review độc lập vòng 2 chỉ ra: giới hạn CHỈ dwh ở
-- đây trong khi IndexCursor vẫn quét MỌI schema sẽ tạo ra 2 phạm vi
-- KHÔNG khớp nhau trong CÙNG 1 script, âm thầm bỏ sót thống kê nếu sau
-- này có bảng user ở schema khác dwh — giữ ĐÚNG NGUYÊN phạm vi
-- sp_updatestats cũ (toàn CSDL) để không đổi hành vi so với trước đây.
-- (Lượt chạy TỰ ĐỘNG qua dwh_index_maintainer sẽ tự báo "!! LỖI" vô hại
-- ở TRY/CATCH bên dưới nếu gặp bảng ngoài schema dwh — do tài khoản đó
-- chỉ có ALTER trong phạm vi dwh — không dừng cả script; lượt chạy TAY
-- qua tài khoản DBA đầy đủ quyền vẫn chạy được HẾT như thiết kế gốc.)
--
-- CHỈ xử lý bảng CÓ THAY ĐỔI THẬT (review độc lập vòng 3 bắt lỗi THẬT) —
-- bản đầu VIẾT SAI: tưởng `UPDATE STATISTICS <bảng>` tự bỏ qua bảng
-- chưa đổi GIỐNG `sp_updatestats` — SAI, `UPDATE STATISTICS` LUÔN quét
-- lại TOÀN BỘ dù không có gì thay đổi, KHÁC HẲN `sp_updatestats` (chỉ
-- xử lý bảng có `rowmodctr` > 0). Không tự lọc thì mỗi đêm quét lại thống kê của
-- MỌI bảng dù phần lớn không đổi. Bỏ dòng indid = 0 (bảng không có clustered index):
-- UPDATE STATISTICS không đưa bộ đếm của dòng đó về 0.
-- Đọc `sys.sysindexes.rowmodctr`, KHÔNG dùng `sys.dm_db_stats_properties` (SỬA LỖI
-- THẬT, bản 14.60): hàm đó đòi quyền SELECT trên cột của bảng, login
-- dwh_index_maintainer chỉ có ALTER nên nhận về RỖNG mà không báo lỗi — job ban đêm
-- vì vậy chưa từng cập nhật thống kê bảng nào.
-- TRY/CATCH mỗi bảng giống mọi ALTER INDEX ở trên — 1 bảng lỗi (vd bị
-- LOCK_TIMEOUT 10 giây đặt ở trên, vẫn còn hiệu lực) không làm dừng cả
-- vòng lặp hay dòng tổng kết cuối cùng.
SET @Msg = CONCAT(CONVERT(VARCHAR(19), SYSDATETIME(), 120), N' — Cập nhật lại thống kê (UPDATE STATISTICS theo từng bảng CÓ THAY ĐỔI)...');
RAISERROR('%s', 0, 1, @Msg) WITH NOWAIT;
DECLARE @StatsSchemaName SYSNAME, @StatsTableName SYSNAME;
DECLARE StatsCursor CURSOR LOCAL FAST_FORWARD FOR
    SELECT s.name, t.name
    FROM sys.tables t
    JOIN sys.schemas s ON s.schema_id = t.schema_id
    WHERE t.is_ms_shipped = 0
      AND EXISTS (SELECT 1 FROM sys.sysindexes i WHERE i.id = t.object_id AND i.indid > 0 AND i.rowmodctr > 0);

OPEN StatsCursor;
FETCH NEXT FROM StatsCursor INTO @StatsSchemaName, @StatsTableName;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @Msg = CONCAT(CONVERT(VARCHAR(19), SYSDATETIME(), 120), N' — UPDATE STATISTICS ', QUOTENAME(@StatsSchemaName), '.', QUOTENAME(@StatsTableName));
    RAISERROR('%s', 0, 1, @Msg) WITH NOWAIT;
    BEGIN TRY
        SET @Sql = N'UPDATE STATISTICS ' + QUOTENAME(@StatsSchemaName) + N'.' + QUOTENAME(@StatsTableName) + N';';
        EXEC sp_executesql @Sql;
    END TRY
    BEGIN CATCH
        SET @ErrorCount += 1;
        SET @Msg = CONCAT(N'  !! LỖI khi UPDATE STATISTICS ', @StatsSchemaName, '.', @StatsTableName, ': ', ERROR_MESSAGE());
        RAISERROR('%s', 0, 1, @Msg) WITH NOWAIT;
    END CATCH
    FETCH NEXT FROM StatsCursor INTO @StatsSchemaName, @StatsTableName;
END
CLOSE StatsCursor;
DEALLOCATE StatsCursor;

IF @ErrorCount > 0
    SET @Msg = CONCAT(CONVERT(VARCHAR(19), SYSDATETIME(), 120), N' — HOÀN TẤT bảo trì index, NHƯNG CÓ ', @ErrorCount, N' INDEX BỊ LỖI — xem lại các dòng "!! LỖI" ở trên.');
ELSE
    SET @Msg = CONCAT(CONVERT(VARCHAR(19), SYSDATETIME(), 120), N' — HOÀN TẤT bảo trì index, không có lỗi nào.');
RAISERROR('%s', 0, 1, @Msg) WITH NOWAIT;
