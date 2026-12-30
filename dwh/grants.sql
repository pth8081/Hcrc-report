/* dwh/grants.sql — MẪU quyền hạn chế tối thiểu (least privilege) cho CSDL
   Data Warehouse (HCRC_DWH). KHÔNG tự chạy trong quy trình cài đặt (khác
   schema.sql) — DBA/operator xem lại, ĐỔI MẬT KHẨU thật, rồi mới chạy tay
   trên CSDL HCRC_DWH. An toàn chạy lại nhiều lần (mọi CREATE LOGIN/USER đều
   kiểm tra tồn tại trước).

   5 tài khoản khớp đúng các biến *_USER trong .env.example của 3 service:
     - etl_writer  (etl/.env.example      DWH_USER) — ETL: GHI dwh.ReportFacts
                    (upsert theo SourceSystem+Domain+EntityCode — cần cả
                    SELECT để so khớp trước khi UPDATE/INSERT). CŨNG có
                    quyền ghi dwh.SalesTargets qua GRANT SCHEMA::dwh này
                    (không tách riêng) — nhưng route "Nhập chỉ tiêu" trong
                    etl KHÔNG dùng tài khoản này, dùng dwh_target_importer
                    hẹp hơn bên dưới (phòng thủ chiều sâu, xem etl/README.md
                    mục "Nhập chỉ tiêu"). KHÔNG có quyền ALTER/DDL gì —
                    job bảo trì index (xem dwh_index_maintainer bên dưới)
                    dùng login RIÊNG, KHÔNG mở rộng etl_writer (tài khoản
                    dùng cho MỌI lượt ghi báo cáo thường ngày) thêm quyền
                    ALTER — review độc lập bắt lỗi THẬT: mở rộng etl_writer
                    sẽ làm TĂNG phạm vi rủi ro nếu tài khoản đó rò rỉ/bị
                    lạm dụng (ALTER/DROP COLUMN được trên MỌI bảng dwh,
                    không chỉ đọc/ghi dòng), ngược hẳn tinh thần "least
                    privilege" của file này.
     - rpt_reader  (rp-server/.env.example DWH_USER,
                    api-server/.env.example DWH_USER) — CHỈ ĐỌC, dùng CHUNG
                    cho cả 2 service vì cả 2 chỉ SELECT dwh.ReportFacts +
                    dwh.SalesTargets (GRANT SCHEMA::dwh tự áp cho bảng mới
                    tạo sau), không ghi gì. Nếu muốn tách quyền/nhật ký theo
                    từng service riêng, tạo 2 login CÙNG quyền SELECT thay
                    vì dùng chung.
     - dwh_target_importer (etl/.env.example DWH_TARGET_IMPORTER_USER) —
                    HẸP NHẤT trong 4 tài khoản gốc: CHỈ đọc/ghi ĐÚNG BẢNG
                    dwh.SalesTargets, không đụng được dwh.ReportFacts hay
                    bất kỳ bảng nào khác dù cùng schema dwh — route upload
                    file chỉ tiêu (etl/routes/admin/salesTargets.js) dùng
                    RIÊNG tài khoản này, KHÔNG dùng etl_writer, dù cùng 1
                    tiến trình etl. Gán role etl 'target_importer' cho
                    người CHỈ được nhập chỉ tiêu (không phải admin ETL đầy
                    đủ) — 2 lớp độc lập: ứng dụng (role) + CSDL (login).
     - dwh_index_maintainer (etl/.env.example DWH_INDEX_MAINTAINER_USER,
                    bản mới 21/12/2026) — login RIÊNG CHO đúng
                    `jobs/dwhIndexMaintenance.js` (chạy tự động hàng đêm
                    `deploy/bao-tri-index-data-warehouse.sql`) — CHỈ có
                    ALTER (ALTER INDEX REORGANIZE/REBUILD + UPDATE
                    STATISTICS theo từng bảng — KHÔNG dùng sp_updatestats,
                    xem chú thích chi tiết bên dưới)
                    + VIEW DATABASE STATE (sys.dm_db_index_physical_stats)
                    — KHÔNG có SELECT/INSERT/UPDATE/DELETE trên BẤT KỲ bảng
                    nào (không cần — ALTER INDEX không đọc/ghi DỮ LIỆU
                    dòng, chỉ sắp xếp lại lưu trữ vật lý). Cùng tinh thần
                    "1 login RIÊNG/1 khả năng mới" như dwh_target_importer/
                    dwh_promo_importer, KHÔNG mở rộng etl_writer.

   KHÔNG cấp quyền gì trên các CSDL khác (HCRC_ETL/HCRC_API/HCRC_RP) — mỗi
   service chỉ được biết CSDL của chính mình + CSDL DWH theo đúng vai trò ở
   trên, không có quyền vượt biên. */

USE HCRC_DWH;
GO

-- ===== etl_writer — ETL ghi dwh.ReportFacts =====
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = 'etl_writer')
BEGIN
    CREATE LOGIN etl_writer WITH PASSWORD = 'DOI-MAT-KHAU-NAY-THANH-GIA-TRI-NGAU-NHIEN-THAT';
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = 'etl_writer')
BEGIN
    CREATE USER etl_writer FOR LOGIN etl_writer;
END
GO
GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::dwh TO etl_writer;
GO

-- ===== rpt_reader — rp-server + api-server chỉ đọc =====
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = 'rpt_reader')
BEGIN
    CREATE LOGIN rpt_reader WITH PASSWORD = 'DOI-MAT-KHAU-NAY-THANH-GIA-TRI-NGAU-NHIEN-THAT';
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = 'rpt_reader')
BEGIN
    CREATE USER rpt_reader FOR LOGIN rpt_reader;
END
GO
GRANT SELECT ON SCHEMA::dwh TO rpt_reader;
GO

-- ===== dwh_target_importer — CHỈ nhập chỉ tiêu, CHỈ đúng 1 bảng =====
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = 'dwh_target_importer')
BEGIN
    CREATE LOGIN dwh_target_importer WITH PASSWORD = 'DOI-MAT-KHAU-NAY-THANH-GIA-TRI-NGAU-NHIEN-THAT';
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = 'dwh_target_importer')
BEGIN
    CREATE USER dwh_target_importer FOR LOGIN dwh_target_importer;
END
GO
-- CỐ Ý GRANT theo TỪNG BẢNG, KHÔNG theo SCHEMA::dwh như 2 tài khoản trên —
-- tài khoản này KHÔNG ĐƯỢC GHI dwh.ReportFacts (chỉ SalesTargets), đúng
-- tinh thần "chỉ nhập chỉ tiêu, không hơn".
-- DELETE (bản 14.62): nút "Xoá" từng dòng và tuỳ chọn "Thay toàn bộ" khi nhập file.
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.SalesTargets TO dwh_target_importer;
-- Bổ sung SAU (bản chỉ tiêu THEO NGÀY LDTD/HCRC) — CHỈ ĐỌC dwh.ReportFacts,
-- để route nhập chỉ tiêu đối chiếu EntityCode trong file với EntityCode
-- THẬT đang có dữ liệu đồng bộ, cảnh báo mã gõ sai/nhầm chính tả trước khi
-- nó âm thầm "mồ côi" không khớp được vào báo cáo (xem
-- etl/lib/salesTargetsImport.js findUnknownEntityCodes()). Đây là NỚI LỎNG
-- có chủ đích so với ghi chú "không được phép chạm dwh.ReportFacts dù chỉ
-- để đọc" ở bản gốc — cân nhắc lại: rủi ro ban đầu muốn chặn là GHI nhầm/
-- GHI ác ý vào ReportFacts từ 1 route hẹp quyền, còn quyền ĐỌC không mở ra
-- rủi ro đó (tài khoản này vẫn KHÔNG THỂ ghi bất kỳ gì ngoài SalesTargets).
GRANT SELECT ON dwh.ReportFacts TO dwh_target_importer;
GO

-- ===== dwh_index_maintainer — CHỈ bảo trì index (bản mới, 21/12/2026,
-- jobs/dwhIndexMaintenance.js chạy tự động hàng đêm
-- deploy/bao-tri-index-data-warehouse.sql) =====
-- Review độc lập bắt lỗi THẬT: KHÔNG mở rộng etl_writer (dùng cho MỌI
-- lượt ghi báo cáo thường ngày) thêm quyền ALTER — tạo login RIÊNG, CHỈ
-- đúng 2 quyền cần cho job này, KHÔNG có SELECT/INSERT/UPDATE/DELETE
-- trên bất kỳ bảng nào (ALTER INDEX không đọc/ghi dữ liệu dòng).
-- LƯU Ý QUAN TRỌNG (review độc lập vòng 2, 21/12/2026) — "KHÔNG có
-- SELECT/INSERT/UPDATE/DELETE" KHÔNG có nghĩa tài khoản này hoàn toàn
-- không đụng được dữ liệu: quyền ALTER cấp SCHEMA trong SQL Server CÒN
-- cho phép TRUNCATE TABLE (xoá sạch dữ liệu 1 bảng, chỉ cần quyền ALTER
-- trên bảng đó, KHÔNG cần DELETE) và ALTER TABLE DROP COLUMN/DROP trên
-- MỌI bảng trong schema dwh (kể cả dwh.ReportFacts — nguồn 4 báo cáo
-- "Doanh thu cuối ngày"), KHÔNG CHỈ "ALTER INDEX"/"UPDATE STATISTICS"
-- như tên thủ tục job gợi ý. Đây là ĐÁNH ĐỔI CÓ Ý THỨC, KHÔNG PHẢI sơ
-- suất: SQL Server không có quyền nào hẹp hơn ALTER mà vẫn cho phép
-- ALTER INDEX/UPDATE STATISTICS trên MỌI bảng hiện có LẪN bảng mới thêm
-- sau này (đúng tinh thần "KHÔNG cần sửa tay khi có domain mới" của
-- script .sql) — cách thu hẹp triệt để (procedure KÝ bằng certificate/
-- EXECUTE AS OWNER, để login này CHỈ có EXECUTE chứ không có ALTER trực
-- tiếp) là khả thi về mặt kỹ thuật nhưng đưa thêm 1 PATTERN HOÀN TOÀN
-- MỚI (stored procedure) chưa từng dùng ở bất kỳ đâu khác trong hệ
-- thống HCRC — CHỦ ĐỘNG KHÔNG làm ở bản này, chờ người dùng xác nhận có
-- muốn đầu tư thêm độ phức tạp đó không. Rủi ro thực tế hiện tại: y hệt
-- rủi ro ĐÃ CHẤP NHẬN từ trước với `etl_writer` (tài khoản dùng cho MỌI
-- job ETL hàng ngày, có sẵn INSERT/UPDATE/DELETE toàn bộ schema dwh —
-- rộng hơn hẳn) nếu mật khẩu trong `etl/.env` bị lộ — bảo vệ bằng ĐÚNG 1
-- cơ chế duy nhất hệ thống đang có cho MỌI tài khoản CSDL: giữ kín file
-- `.env` trên server, không commit vào git.
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = 'dwh_index_maintainer')
BEGIN
    CREATE LOGIN dwh_index_maintainer WITH PASSWORD = 'DOI-MAT-KHAU-NAY-THANH-GIA-TRI-NGAU-NHIEN-THAT';
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = 'dwh_index_maintainer')
BEGIN
    CREATE USER dwh_index_maintainer FOR LOGIN dwh_index_maintainer;
END
GO
-- ALTER ON SCHEMA::dwh — cho ALTER INDEX REORGANIZE/REBUILD + UPDATE
-- STATISTICS (theo TỪNG bảng, KHÔNG dùng sp_updatestats — thủ tục đó đòi
-- quyền db_owner/db_ddladmin/sysadmin, rộng hơn hẳn mức cần cho job này;
-- UPDATE STATISTICS theo bảng chỉ cần đúng quyền ALTER trên bảng đó, đã
-- có sẵn qua GRANT này) trên MỌI bảng dwh (script quét toàn bộ, không
-- giới hạn 1 bảng — xem deploy/bao-tri-index-data-warehouse.sql). VIEW
-- DATABASE STATE — cho sys.dm_db_index_physical_stats (đọc mức phân
-- mảnh). sp_set_session_context KHÔNG cần quyền riêng (mọi user tự quản
-- session của chính mình).
GRANT ALTER ON SCHEMA::dwh TO dwh_index_maintainer;
GRANT VIEW DATABASE STATE TO dwh_index_maintainer;
GO

-- ===== dwh_promo_importer — CHỈ quản lý "dữ liệu gốc" chiến dịch khuyến
-- mãi (Báo cáo 3 MKT "BRG Weekly Post", bản 11.24), CHỈ đúng 3 bảng =====
-- Cùng tinh thần dwh_target_importer ở trên — route etl-admin (quản lý
-- chiến dịch, upload SKU/trọng số siêu thị) dùng tài khoản RIÊNG này,
-- KHÔNG đụng được dwh.ReportFacts/dwh.SalesTargets.
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = 'dwh_promo_importer')
BEGIN
    CREATE LOGIN dwh_promo_importer WITH PASSWORD = 'DOI-MAT-KHAU-NAY-THANH-GIA-TRI-NGAU-NHIEN-THAT';
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = 'dwh_promo_importer')
BEGIN
    CREATE USER dwh_promo_importer FOR LOGIN dwh_promo_importer;
END
GO
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.PromoCampaigns TO dwh_promo_importer;
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.PromoCampaignSkus TO dwh_promo_importer;
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.PromoCampaignStoreWeights TO dwh_promo_importer;
-- Push Sale (bản 12.4) — TÁI DÙNG NGUYÊN login dwh_promo_importer (cùng
-- pool DWH_PROMO_IMPORTER, etl/routes/admin/pushSaleCampaigns.js) thay vì
-- tạo login riêng — cùng tinh thần "admin tự nhập dữ liệu gốc 1 chiến
-- dịch" như PromoCampaigns*, không cần tách biệt thêm.
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.PushSaleCampaigns TO dwh_promo_importer;
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.PushSaleCampaignSkus TO dwh_promo_importer;
-- "Hạng khách hàng" (bản 12.6) — TÁI DÙNG NGUYÊN login dwh_promo_importer
-- (etl/routes/admin/customerTiers.js) — cùng tinh thần "bảng cấu hình báo
-- cáo admin tự quản lý" như PromoCampaigns*/PushSaleCampaigns* ở trên,
-- không cần login riêng cho 1 bảng cấu hình nhỏ. dwh.ReportFacts KHÔNG liên
-- quan bảng này (không cần thêm GRANT nào) — xem dwh.CustomerTiers ở
-- dwh/schema.sql. rpt_reader đã có sẵn GRANT SELECT ON SCHEMA::dwh (xem
-- mục "rpt_reader" ở trên trong chính file này) nên tự động đọc được bảng
-- này, không cần khai riêng.
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.CustomerTiers TO dwh_promo_importer;
-- SELECT-ONLY dwh.ReportFacts (bản 11.44, theo yêu cầu người dùng — "Trọng
-- số siêu thị" tự tính từ doanh thu thật thay vì bắt gõ tay) — MIRROR ĐÚNG
-- lý do/cách làm đã áp dụng cho dwh_target_importer ở trên: route
-- "/:id/store-weights/auto-calculate" (etl/routes/admin/promoCampaigns.js)
-- CHỈ ĐỌC domain `doanhthu_chinhanh` (domain NHỎ, KHÔNG phải domain SKU
-- lớn) để tính tổng doanh thu từng siêu thị — login này VẪN KHÔNG có
-- quyền GHI vào ReportFacts (phòng thủ chiều sâu, lỗi ở route hẹp quyền
-- này không thể chạm được dữ liệu đồng bộ thật).
GRANT SELECT ON dwh.ReportFacts TO dwh_promo_importer;
-- Forecast Post (bản 12.65) — TÁI DÙNG NGUYÊN login dwh_promo_importer
-- (cùng pool DWH_PROMO_IMPORTER, etl/routes/admin/forecastPostCampaigns.js)
-- — LỖI THẬT đã xảy ra trên production: tạo 3 bảng mới ở dwh/schema.sql
-- nhưng QUÊN thêm GRANT ở đây (login này được cấp quyền THEO TỪNG BẢNG,
-- KHÔNG có GRANT SCHEMA::dwh rộng như etl_writer/rpt_reader) — trang
-- "Chiến dịch Forecast Post" báo "Lỗi máy chủ" ngay khi mở (GET
-- /forecast-post-campaigns bị từ chối quyền SELECT trên
-- dwh.ForecastPostCampaigns). Soát lại NGAY LÚC THÊM bảng mới dùng login
-- này từ nay, đúng tinh thần đã rút kinh nghiệm ở
-- rp-db/schema.sql:CK_ReportCatalog_SourceType (bản 12.69).
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.ForecastPostCampaigns TO dwh_promo_importer;
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.ForecastPostTargets TO dwh_promo_importer;
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.ForecastPostPricing TO dwh_promo_importer;
-- Chương trình tích điểm (bản 15.0): trang etl-admin (routes/admin/loyaltyPrograms.js) dùng chung login này. Sổ điểm: chỉ xem và xoá theo chương trình.
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.LoyaltyPrograms TO dwh_promo_importer;
GRANT SELECT, DELETE ON dwh.LoyaltyLedger TO dwh_promo_importer;
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.LoyaltyProgramCards TO dwh_promo_importer;
-- Bản 17.9: IT duyệt bill lớn, cho ghi lại dòng lỗi. Không có quyền thêm: dòng ghi điểm chỉ do job tạo. Quyền xoá để xoá được chương trình chưa ghi điểm nào.
GRANT SELECT, UPDATE, DELETE ON dwh.LoyaltyPosts TO dwh_promo_importer;
GO
