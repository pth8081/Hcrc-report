/* dwh/grants.sql — MẪU quyền hạn chế tối thiểu (least privilege) cho CSDL
   Data Warehouse (HCRC_DWH). KHÔNG tự chạy trong quy trình cài đặt (khác
   schema.sql) — DBA/operator xem lại, ĐỔI MẬT KHẨU thật, rồi mới chạy tay
   trên CSDL HCRC_DWH. An toàn chạy lại nhiều lần (mọi CREATE LOGIN/USER đều
   kiểm tra tồn tại trước).

   4 tài khoản khớp đúng các biến *_USER trong .env.example của 3 service:
     - etl_writer  (etl/.env.example      DWH_USER) — ETL: GHI dwh.ReportFacts
                    (upsert theo SourceSystem+Domain+EntityCode — cần cả
                    SELECT để so khớp trước khi UPDATE/INSERT). CŨNG có
                    quyền ghi dwh.SalesTargets qua GRANT SCHEMA::dwh này
                    (không tách riêng) — nhưng route "Nhập chỉ tiêu" trong
                    etl KHÔNG dùng tài khoản này, dùng dwh_target_importer
                    hẹp hơn bên dưới (phòng thủ chiều sâu, xem etl/README.md
                    mục "Nhập chỉ tiêu").
     - rpt_reader  (rp-server/.env.example DWH_USER,
                    api-server/.env.example DWH_USER) — CHỈ ĐỌC, dùng CHUNG
                    cho cả 2 service vì cả 2 chỉ SELECT dwh.ReportFacts +
                    dwh.SalesTargets (GRANT SCHEMA::dwh tự áp cho bảng mới
                    tạo sau), không ghi gì. Nếu muốn tách quyền/nhật ký theo
                    từng service riêng, tạo 2 login CÙNG quyền SELECT thay
                    vì dùng chung.
     - dwh_target_importer (etl/.env.example DWH_TARGET_IMPORTER_USER) —
                    HẸP NHẤT trong 4 tài khoản: CHỈ đọc/ghi ĐÚNG BẢNG
                    dwh.SalesTargets, không đụng được dwh.ReportFacts hay
                    bất kỳ bảng nào khác dù cùng schema dwh — route upload
                    file chỉ tiêu (etl/routes/admin/salesTargets.js) dùng
                    RIÊNG tài khoản này, KHÔNG dùng etl_writer, dù cùng 1
                    tiến trình etl. Gán role etl 'target_importer' cho
                    người CHỈ được nhập chỉ tiêu (không phải admin ETL đầy
                    đủ) — 2 lớp độc lập: ứng dụng (role) + CSDL (login).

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
GRANT SELECT, INSERT, UPDATE ON dwh.SalesTargets TO dwh_target_importer;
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
GO
