/* ============================================================================
   VIEW "Doanh thu theo Mã hàng-Ngành hàng" (bản 10.40, DSMART16 trung tâm)

   THEO YÊU CẦU NGƯỜI DÙNG — "Báo cáo nhập hàng theo ngành hàng" đã có bộ
   lọc "Mã hàng" (ảnh chụp thật) nhưng "Doanh thu theo ngành hàng" (HCRC/
   LDTD) THÌ CHƯA, vì VIEW nguồn `V_HCRC_DOANHTHU_NGANHHANG` đã CỘNG GỘP
   SẴN theo (STK_ID, DEPT_ID, ngày) — KHÔNG còn giữ lại mã hàng từng dòng.

   Người dùng đồng ý KHÔNG đụng vào VIEW/2 báo cáo hiện có (để tránh rủi
   ro tăng tải/ảnh hưởng dữ liệu đang chạy) — thay vào đó tạo VIEW + domain
   + báo cáo MỚI HOÀN TOÀN, CÙNG CÔNG THỨC Doanh thu/Lãi gộp đã chốt (xem
   "báo cáo doanh thu-nhập hàng theo ngành hàng.md" mục 2 — nguyên bản
   STRANS/TRANS_CODE/SURPLUS), CHỈ KHÁC: KHÔNG gộp SKU_ID vào GROUP BY —
   giữ lại TỪNG MÃ HÀNG làm 1 dòng riêng, để lọc được theo Mã hàng.

   ⚠️ LƯU Ý QUAN TRỌNG VỀ DUNG LƯỢNG: VIEW gốc cho ra ~1 dòng/(siêu thị,
   ngành hàng, ngày). VIEW này cho ra ~1 dòng/(siêu thị, MÃ HÀNG, ngày) —
   có thể nhiều hơn HÀNG TRĂM/HÀNG NGHÌN LẦN số dòng đồng bộ mỗi ngày (tuỳ
   số mã hàng đang hoạt động) — đã được người dùng xác nhận chấp nhận đánh
   đổi này.

   Bản 10.40/10.41 CHỈ làm "Phase 1 — hệ gốc/trung tâm" (domain
   `doanhthu_sku_nganhhang`, đọc DSMART16 trung tâm/Live) — CHƯA làm bản
   "Lịch sử (DSMART16_EOM)" ở bản đó.

   SỬA bản 12.27 (theo yêu cầu người dùng, phát hiện qua Push Sale — cột
   "Y-1" (cùng kỳ năm trước) trống HOÀN TOÀN cho MỌI chiến dịch, dù đã
   resync watermark job Live nhiều lần) — THÊM Script B bên dưới (VIEW
   TƯƠNG ĐƯƠNG trên `DSMART16_EOM`, mirror đúng kỹ thuật UNION ALL
   ~93 bảng `STRANS_YYYYMM`/`STRANS_EOM` đã dùng ở "Thiết lập VIEW Doanh
   thu-Giao dịch chi nhánh (Script A+B...).sql"/"...Doanh thu theo Thẻ chi
   nhánh (Script A+B...).sql") — nguyên nhân Y-1 trống: domain này trước
   đó CHỈ đọc "DSMART16 - Live" (CSDL chỉ giữ dữ liệu GẦN ĐÂY), KHÔNG có
   job nào đọc "DSMART16 - Lịch sử" (CSDL giữ ĐỦ lịch sử nhiều năm) — nên
   dù reset watermark job Live bao nhiêu lần cũng KHÔNG BAO GIỜ lấy được
   dữ liệu xa như "năm trước". (Thành viên) vẫn CHƯA làm ở bản này.

   Nếu CSDL không đặt tên "DSMART16", sửa lại dòng "USE DSMART16;" cho khớp
   tên thật trước khi chạy.

   SỬA bản 11.65 (theo yêu cầu người dùng — "các mẫu báo cáo của
   marketing loại trừ bán buôn đi, chỉ để bán lẻ thôi") — THÊM cột
   `SoLuongBanLe` (SỐ LƯỢNG bán lẻ riêng, mirror ĐÚNG cách tách
   `DoanhThuBanLe` đã có — chỉ tính `TRANS_CODE = '221'` bán trừ `'222'`
   trả hàng, KHÔNG gồm `'211'/'212'` bán buôn hay `'232'` bán buôn đại
   lý). TRƯỚC bản này, VIEW CHỈ tách được DOANH THU riêng bán lẻ
   (`DoanhThuBanLe`), KHÔNG tách được SỐ LƯỢNG — "BRG Weekly Post" (báo
   cáo DUY NHẤT dùng domain này cần cả Số lượng LẪN Doanh thu thực tế)
   phải dùng tạm số GỘP CHUNG bán lẻ+bán buôn cho CẢ 2 cột để nhất quán
   đơn vị — nay dùng được `SoLuongBanLe`/`DoanhThuBanLe` cho CẢ 2, xem
   `rp-server/lib/brgWeeklyPostCore.js:fetchActualSales()`. KHÔNG đổi 2
   báo cáo đã có `bc-doanh-thu-sku-nganhhang`/`-ldtd` (chỉ THÊM 1 cột
   mới, không đổi/xoá cột cũ nào).

   ⚠️ CẦN RESYNC SAU KHI SỬA VIEW NÀY — domain `doanhthu_sku_nganhhang`
   `KeepHistory=1`, dữ liệu LỊCH SỬ đã đồng bộ trước bản 11.65 KHÔNG có
   sẵn `SoLuongBanLe` (đọc ra sẽ là `undefined`/thiếu, không phải 0 thật)
   — PHẢI chạy `node etl/scripts/resyncDoanhThuSkuNganhHangWatermark.js
   --confirm` sau khi tạo lại VIEW, để job tự quét lại TOÀN BỘ nguồn và
   backfill cột mới cho dữ liệu cũ (đúng quy ước bắt buộc CLAUDE.md bản
   10.37 — sửa VIEW không tự cập nhật lại dữ liệu CŨ đã nằm trong
   `dwh.ReportFacts`).
   ============================================================================ */

-- ============================================================================
-- SCRIPT A — chạy trên CSDL `DSMART16` (Live)
-- ============================================================================
USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.V_HCRC_DOANHTHU_SKU_NGANHHANG AS
SELECT
    s.STK_ID + '_' + s.SKU_ID AS MaThucThe,
    s.STK_ID,
    s.SKU_ID                   AS MaHang,
    d.SKU_CODE                 AS MaHangHienThi,     -- mã hàng hiển thị (khớp quy ước domain banhang_sku/tonkho_sku)
    d.FULL_NAME_U               AS TenHang,           -- tên thật, Unicode (xem "giá vốn dsmart.md" mục 5, bản 8.9)
    d.DEPT_ID                   AS MaNganhHang,
    dl.DEPT_NAME_U               AS TenNganhHang,     -- Unicode, KHÔNG dùng DEPT_NAME (lỗi font)
    CAST(s.TRAN_DATE AS DATE)  AS WORK_DATE,
    SUM(CASE WHEN s.TRANS_CODE IN ('211','221','232') THEN s.QTY ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE IN ('212','222') THEN s.QTY ELSE 0 END) AS SoLuongBan,
    SUM(CASE WHEN s.TRANS_CODE = '221' THEN s.QTY ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '222' THEN s.QTY ELSE 0 END) AS SoLuongBanLe,
    SUM(CASE WHEN s.TRANS_CODE IN ('211','221','232') THEN s.AMOUNT + s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE IN ('212','222') THEN s.AMOUNT + s.SURPLUS ELSE 0 END) AS DoanhThu,
    SUM(CASE WHEN s.TRANS_CODE = '221' THEN s.AMOUNT + s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '222' THEN s.AMOUNT + s.SURPLUS ELSE 0 END) AS DoanhThuBanLe,
    SUM(CASE WHEN s.TRANS_CODE = '211' THEN s.AMOUNT + s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '212' THEN s.AMOUNT + s.SURPLUS ELSE 0 END) AS DoanhThuBanBuon,
    SUM(CASE WHEN s.TRANS_CODE IN ('211','221','232') THEN s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE IN ('212','222') THEN s.SURPLUS ELSE 0 END) AS LaiGop,
    SUM(CASE WHEN s.TRANS_CODE = '221' THEN s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '222' THEN s.SURPLUS ELSE 0 END) AS LaiGopBanLe,
    SUM(CASE WHEN s.TRANS_CODE = '211' THEN s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '212' THEN s.SURPLUS ELSE 0 END) AS LaiGopBanBuon,
    SUM(CASE WHEN s.TRANS_CODE = '318' THEN s.AMOUNT + s.SURPLUS ELSE 0 END) AS GiaTriHongHuy
FROM dbo.STRANS s
JOIN dbo.SKU_DEF d ON d.SKU_ID = s.SKU_ID
LEFT JOIN dbo.DEPTLIST dl ON dl.DEPT_ID = d.DEPT_ID
WHERE s.STATUS <> 'D' AND s.TRANS_CODE IN ('211','221','232','212','222','318')
GROUP BY s.STK_ID, s.SKU_ID, d.SKU_CODE, d.FULL_NAME_U, d.DEPT_ID, dl.DEPT_NAME_U, CAST(s.TRAN_DATE AS DATE);
GO

-- Bản 11.65 — kiểm tra cột SoLuongBanLe mới: phải <= SoLuongBan (bán lẻ
-- là tập con của gộp chung), và với SKU có cả bán buôn lẫn bán lẻ thì
-- SoLuongBanLe PHẢI NHỎ HƠN HẲN SoLuongBan (nếu bằng nhau ở MỌI dòng —
-- nghĩa là chưa có giao dịch bán buôn nào trong dữ liệu đang xem, không
-- phải lỗi):
SELECT TOP 20 MaHangHienThi, TenHang, SoLuongBan, SoLuongBanLe, DoanhThu, DoanhThuBanLe
FROM dbo.V_HCRC_DOANHTHU_SKU_NGANHHANG
WHERE SoLuongBan <> SoLuongBanLe
ORDER BY WORK_DATE DESC;


-- ============================================================================
-- SCRIPT B — chạy trên CSDL `DSMART16_EOM` (Lịch sử) — CHẠY TAY 1 LẦN
-- ============================================================================
-- Mirror ĐÚNG kỹ thuật UNION ALL tự động ~93 bảng STRANS_YYYYMM + STRANS_EOM
-- đã dùng ở "Thiết lập VIEW Doanh thu-Giao dịch chi nhánh (Script A+B...).sql"
-- — xem file đó để biết đầy đủ lý do kỹ thuật (STATUS đọc THẲNG từ
-- STRANS_YYYYMM/STRANS_EOM, KHÔNG JOIN TRANSHDR_ARC).
--
-- KHÁC các Script B đã có (Giao dịch/Thẻ chi nhánh — chỉ cần STOCK) — VIEW
-- NÀY còn cần `SKU_DEF`/`DEPTLIST` để lấy MaHangHienThi/TenHang/TenNganhHang
-- (giống Script A) — 2 bảng danh mục này CŨNG CHỈ CÓ trên `DSMART16`
-- (không nhân bản sang `DSMART16_EOM`), nên tham chiếu chéo
-- `DSMART16.dbo.SKU_DEF`/`DSMART16.dbo.DEPTLIST`, CÙNG CÁCH
-- `DSMART16.dbo.STOCK` đã dùng ở Script B "Doanh thu-Giao dịch chi
-- nhánh" — xác nhận 2 CSDL nằm CÙNG 1 instance SQL Server (không cần
-- Linked Server).
--
-- ⚠️ DUNG LƯỢNG: VIEW NÀY GROUP BY theo (STK_ID, SKU_ID, ngày) qua TOÀN
-- BỘ ~93 bảng STRANS_YYYYMM lịch sử — nặng hơn NHIỀU so với Script B
-- "Giao dịch chi nhánh" (chỉ GROUP BY theo STK_ID) — job Lịch sử đọc VIEW
-- này (xem `etl/scripts/seedDoanhThuSkuNganhHangSync.js --with-history`)
-- chỉ chạy 1 lần/đêm (3h sáng) + RescanLookbackDays=40 (không quét lại
-- toàn bộ mỗi lần), không ảnh hưởng tải ban ngày.
--
-- Chạy NGUYÊN KHỐI (không chèn GO giữa các dòng) — biến @sql dùng chung.
DECLARE @sql NVARCHAR(MAX);

-- CAST(... AS NVARCHAR(MAX)) BẮT BUỘC — thiếu ép kiểu này STRING_AGG suy
-- luận nhầm kiểu ngắn, lỗi "aggregation result exceeded the limit of 8000
-- bytes" khi ghép đủ ~93 bảng.
-- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
-- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
DECLARE @archivedMonths NVARCHAR(MAX);
SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
SELECT @sql = STRING_AGG(
    CAST('SELECT STK_ID, SKU_ID, TRAN_DATE, TRANS_CODE, QTY, AMOUNT, SURPLUS FROM '
    + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''211'',''221'',''232'',''212'',''222'',''318'')'
    + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
    ' UNION ALL '
)
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

DECLARE @sqlView NVARCHAR(MAX) = N'
CREATE OR ALTER VIEW dbo.V_HCRC_DOANHTHU_SKU_NGANHHANG AS
SELECT
    d.STK_ID + ''_'' + d.SKU_ID AS MaThucThe,
    d.STK_ID,
    d.SKU_ID                   AS MaHang,
    sk.SKU_CODE                AS MaHangHienThi,
    sk.FULL_NAME_U              AS TenHang,
    sk.DEPT_ID                  AS MaNganhHang,
    dl.DEPT_NAME_U               AS TenNganhHang,
    CAST(d.TRAN_DATE AS DATE)  AS WORK_DATE,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.QTY ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.QTY ELSE 0 END) AS SoLuongBan,
    SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.QTY ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.QTY ELSE 0 END) AS SoLuongBanLe,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThu,
    SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThuBanLe,
    SUM(CASE WHEN d.TRANS_CODE = ''211'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''212'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThuBanBuon,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.SURPLUS ELSE 0 END) AS LaiGop,
    SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.SURPLUS ELSE 0 END) AS LaiGopBanLe,
    SUM(CASE WHEN d.TRANS_CODE = ''211'' THEN d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''212'' THEN d.SURPLUS ELSE 0 END) AS LaiGopBanBuon,
    SUM(CASE WHEN d.TRANS_CODE = ''318'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS GiaTriHongHuy
FROM (' + @sql + N') d
JOIN DSMART16.dbo.SKU_DEF sk ON sk.SKU_ID = d.SKU_ID
LEFT JOIN DSMART16.dbo.DEPTLIST dl ON dl.DEPT_ID = sk.DEPT_ID
GROUP BY d.STK_ID, d.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, sk.DEPT_ID, dl.DEPT_NAME_U, CAST(d.TRAN_DATE AS DATE);';

EXEC sp_executesql @sqlView;
GO

-- Kiểm tra: mở rộng DSMART16_EOM → Views → thấy V_HCRC_DOANHTHU_SKU_NGANHHANG.
-- SELECT TOP 20 MaHangHienThi, TenHang, TenNganhHang, SoLuongBanLe, DoanhThuBanLe
-- FROM dbo.V_HCRC_DOANHTHU_SKU_NGANHHANG ORDER BY WORK_DATE DESC;


-- ============================================================================
-- BẢO TRÌ LÂU DÀI (DSMART16_EOM) — QUAN TRỌNG, KHÔNG BỎ QUA
-- ============================================================================
-- Giống hệt lý do ở "Thiết lập VIEW Doanh thu-Giao dịch chi nhánh..."/
-- "...Doanh thu theo Thẻ chi nhánh..." — Script B phải chạy lại mỗi khi
-- DSMART16 tự tạo thêm bảng STRANS_YYYYMM mới. Đóng gói thành stored
-- procedure, gọi THÊM 1 step vào CHÍNH job "HCRC - Cap nhat lai VIEW
-- V_HCRC_DOANHTHU_CHINHANH" đã có sẵn thay vì tạo job mới.
CREATE OR ALTER PROCEDURE dbo.sp_HCRC_RebuildDoanhThuSkuNganhHangView AS
BEGIN
    DECLARE @sql NVARCHAR(MAX);
    -- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
    -- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
    DECLARE @archivedMonths NVARCHAR(MAX);
    SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
    FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
    SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
    SELECT @sql = STRING_AGG(
        CAST('SELECT STK_ID, SKU_ID, TRAN_DATE, TRANS_CODE, QTY, AMOUNT, SURPLUS FROM '
        + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''211'',''221'',''232'',''212'',''222'',''318'')'
        + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
        ' UNION ALL '
    )
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

    DECLARE @sqlView NVARCHAR(MAX) = N'
    CREATE OR ALTER VIEW V_HCRC_DOANHTHU_SKU_NGANHHANG AS
    SELECT
        d.STK_ID + ''_'' + d.SKU_ID AS MaThucThe,
        d.STK_ID,
        d.SKU_ID                   AS MaHang,
        sk.SKU_CODE                AS MaHangHienThi,
        sk.FULL_NAME_U              AS TenHang,
        sk.DEPT_ID                  AS MaNganhHang,
        dl.DEPT_NAME_U               AS TenNganhHang,
        CAST(d.TRAN_DATE AS DATE)  AS WORK_DATE,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.QTY ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.QTY ELSE 0 END) AS SoLuongBan,
        SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.QTY ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.QTY ELSE 0 END) AS SoLuongBanLe,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThu,
        SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThuBanLe,
        SUM(CASE WHEN d.TRANS_CODE = ''211'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''212'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThuBanBuon,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.SURPLUS ELSE 0 END) AS LaiGop,
        SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.SURPLUS ELSE 0 END) AS LaiGopBanLe,
        SUM(CASE WHEN d.TRANS_CODE = ''211'' THEN d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''212'' THEN d.SURPLUS ELSE 0 END) AS LaiGopBanBuon,
        SUM(CASE WHEN d.TRANS_CODE = ''318'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS GiaTriHongHuy
    FROM (' + @sql + N') d
    JOIN DSMART16.dbo.SKU_DEF sk ON sk.SKU_ID = d.SKU_ID
    LEFT JOIN DSMART16.dbo.DEPTLIST dl ON dl.DEPT_ID = sk.DEPT_ID
    GROUP BY d.STK_ID, d.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, sk.DEPT_ID, dl.DEPT_NAME_U, CAST(d.TRAN_DATE AS DATE);';

    EXEC sp_executesql @sqlView;
END
GO

-- Chạy thử ngay: EXEC dbo.sp_HCRC_RebuildDoanhThuSkuNganhHangView; — không lỗi là xong.

-- Thêm 1 step gọi procedure trên vào job "HCRC - Cap nhat lai VIEW
-- V_HCRC_DOANHTHU_CHINHANH" đã có sẵn (SQL Server Agent → Jobs → đúng tên
-- job → Steps → New Step):
--   Step name: Goi stored procedure sinh lai VIEW SKU-Nganh hang
--   Database:  DSMART16_EOM
--   Command:   EXEC dbo.sp_HCRC_RebuildDoanhThuSkuNganhHangView;
-- Nếu CHƯA có job đó, xem mẫu đầy đủ "sp_add_job"/"sp_add_jobstep" ở file
-- "Thiết lập VIEW Doanh thu-Giao dịch chi nhánh (Script A+B...).sql".
