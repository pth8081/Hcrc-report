/* ============================================================================
   bao-tri-index-data-warehouse.sql — Bảo trì index ĐỊNH KỲ cho CSDL
   HCRC_DWH (Data Warehouse) — theo yêu cầu người dùng (16/12/2026): "cho
   tôi lệnh index lại tất cả các dữ liệu trong data warehouse để tôi có
   thể chạy index thường xuyên".

   TẦN SUẤT CHẠY — theo đúng xác nhận của người dùng: KHOẢNG MỖI 1-2
   THÁNG/lần (KHÔNG CẦN hàng tuần — dữ liệu đồng bộ mỗi ngày nhưng mức độ
   phân mảnh index không tăng nhanh tới mức cần xử lý sát sao hơn), chạy
   NGOÀI GIỜ CAO ĐIỂM (tối muộn/cuối tuần). Ghi vào lịch nhắc riêng (vd
   Google Calendar lặp lại 2 tháng/lần) — KHÔNG có cơ chế tự nhắc nào
   trong hệ thống HCRC, người dùng tự nhớ chạy tay script này.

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

   Cách chạy: mở SSMS, kết nối đúng server, chọn CSDL HCRC_DWH
   (USE HCRC_DWH ở dưới), chạy F5 toàn bộ script. Theo dõi tab Messages —
   script tự PRINT tiến độ từng bảng/index đang xử lý.
   ============================================================================ */
USE HCRC_DWH;
SET NOCOUNT ON;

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

-- Enterprise/Developer Edition (EngineEdition 3) mới hỗ trợ ONLINE=ON cho
-- REBUILD (gần như không khoá bảng — chỉ giữ khoá rất ngắn lúc bắt đầu/
-- kết thúc, xem chú thích đầy đủ ở chỗ dùng bên dưới) — tự dò, KHÔNG cần
-- người chạy script tự sửa tay.
DECLARE @SupportsOnlineRebuild BIT = CASE WHEN CAST(SERVERPROPERTY('EngineEdition') AS INT) = 3 THEN 1 ELSE 0 END;
DECLARE @ErrorCount INT = 0;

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
    IF @Fragmentation >= @RebuildThreshold
    BEGIN
        PRINT CONCAT(CONVERT(VARCHAR(19), SYSDATETIME(), 120), ' — REBUILD ',
            QUOTENAME(@SchemaName), '.', QUOTENAME(@TableName), '.', QUOTENAME(@IndexName),
            ' (phân mảnh ', CAST(ROUND(@Fragmentation, 1) AS VARCHAR(20)), '%, ',
            CAST(@PageCount AS VARCHAR(20)), ' trang)');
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
        PRINT CONCAT(CONVERT(VARCHAR(19), SYSDATETIME(), 120), ' — REORGANIZE ',
            QUOTENAME(@SchemaName), '.', QUOTENAME(@TableName), '.', QUOTENAME(@IndexName),
            ' (phân mảnh ', CAST(ROUND(@Fragmentation, 1) AS VARCHAR(20)), '%, ',
            CAST(@PageCount AS VARCHAR(20)), ' trang)');
        SET @Sql = CONCAT('ALTER INDEX ', QUOTENAME(@IndexName), ' ON ',
            QUOTENAME(@SchemaName), '.', QUOTENAME(@TableName), ' REORGANIZE;');
    END

    BEGIN TRY
        EXEC sp_executesql @Sql;
    END TRY
    BEGIN CATCH
        SET @ErrorCount += 1;
        PRINT CONCAT('  !! LỖI khi xử lý ', @IndexName, ': ', ERROR_MESSAGE());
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
-- sp_updatestats tự bỏ qua bảng nào thống kê đã mới, không tốn công
-- quét lại những gì không cần.
-- TRY/CATCH giống mọi ALTER INDEX ở trên — KHÔNG để 1 lỗi ở bước này
-- (vd bị LOCK_TIMEOUT 10 giây đặt ở trên, vẫn còn hiệu lực) làm dừng cả
-- script NGAY TRƯỚC dòng tổng kết cuối cùng, khiến người chạy không biết
-- script đã xong hay chưa.
PRINT CONCAT(CONVERT(VARCHAR(19), SYSDATETIME(), 120), ' — Cập nhật lại thống kê (sp_updatestats)...');
BEGIN TRY
    EXEC sp_updatestats;
END TRY
BEGIN CATCH
    SET @ErrorCount += 1;
    PRINT CONCAT('  !! LỖI khi sp_updatestats: ', ERROR_MESSAGE());
END CATCH

IF @ErrorCount > 0
    PRINT CONCAT(CONVERT(VARCHAR(19), SYSDATETIME(), 120), ' — HOÀN TẤT bảo trì index, NHƯNG CÓ ', @ErrorCount, ' INDEX BỊ LỖI — xem lại các dòng "!! LỖI" ở trên.');
ELSE
    PRINT CONCAT(CONVERT(VARCHAR(19), SYSDATETIME(), 120), ' — HOÀN TẤT bảo trì index, không có lỗi nào.');
