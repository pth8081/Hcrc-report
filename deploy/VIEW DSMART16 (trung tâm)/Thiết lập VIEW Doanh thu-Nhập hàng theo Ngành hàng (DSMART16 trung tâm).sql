-- Thiết lập VIEW Doanh thu-Nhập hàng theo Ngành hàng (DSMART16 trung tâm)
-- Nguồn: "báo cáo doanh thu-nhập hàng theo ngành hàng.md" mục 2 (VIEW Live)
-- — trích ra thành file .sql riêng (bản 11.74) cho đúng quy ước repo
-- (mọi VIEW DSMART16 trung tâm có file .sql riêng trong thư mục này),
-- trước đó chỉ nằm trong .md nên bị BỎ SÓT khỏi checklist triển khai
-- bản 11.74 — LỖI THẬT gây "VIEW thiếu cột" khi chạy
-- etl/scripts/seedNganhHangSync.js --with-history trên production
-- (01/12/2026).
--
-- Chạy trên CSDL DSMART16 (server Live, xác nhận IP 172.16.70.20).
-- An toàn chạy lại nhiều lần (CREATE OR ALTER).

CREATE OR ALTER VIEW dbo.V_HCRC_DOANHTHU_NGANHHANG AS
SELECT
    s.STK_ID + '_' + d.DEPT_ID AS MaThucThe,
    s.STK_ID, d.DEPT_ID, dl.DEPT_NAME_U AS TenNganhHang,
    CAST(s.TRAN_DATE AS DATE) AS WORK_DATE,
    SUM(CASE WHEN s.TRANS_CODE IN ('211','221','232') THEN s.QTY ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE IN ('212','222') THEN s.QTY ELSE 0 END) AS SoLuongBan,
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
GROUP BY s.STK_ID, d.DEPT_ID, dl.DEPT_NAME_U, CAST(s.TRAN_DATE AS DATE);
GO

-- SỬA bản 11.74 (theo yêu cầu người dùng, 01/12/2026 — "nghiệp vụ báo bị
-- lệch số") — TRƯỚC ĐÂY CHỈ TRANS_CODE='333' (mua chung qua Fuji), THIẾU
-- '133' (mua riêng) — xác nhận bằng dữ liệu thật tháng 11/2026: 133 =
-- 7.847.580.545đ, 333 = 58.129.495.550đ (thiếu ~12% giá trị). MỞ RỘNG
-- WHERE sang CẢ 2 mã, THÊM 4 measure tách riêng 133/333 (GIỮ NGUYÊN
-- GROUP BY — KHÔNG thêm TRANS_CODE vào GROUP BY ở VIEW NÀY, khác hẳn
-- V_HCRC_NHAPHANG_SKU_NGANHHANG — đổi GROUP BY ở ĐÂY sẽ đổi luôn MaThucThe/
-- EntityCode, phá vỡ cơ chế khử trùng (entity,ngày) của
-- compositeReportRunner.js:aggregateDailyRowsByEntity() dùng cho báo cáo
-- "Nhập hàng theo ngành hàng" — xem rp-server/lib/compositeReportRunner.js).
CREATE OR ALTER VIEW dbo.V_HCRC_NHAPHANG_NGANHHANG AS
SELECT
    m.STK_ID + '_' + d.DEPT_ID AS MaThucThe,
    m.STK_ID, d.DEPT_ID, dl.DEPT_NAME_U AS TenNganhHang,
    CAST(m.TRAN_DATE AS DATE) AS WORK_DATE,
    SUM(m.QTY) AS SoLuongNhap, SUM(m.AMOUNT) AS GiaTriNhap,
    SUM(CASE WHEN m.TRANS_CODE = '133' THEN m.QTY ELSE 0 END) AS SoLuongNhap133,
    SUM(CASE WHEN m.TRANS_CODE = '133' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap133,
    SUM(CASE WHEN m.TRANS_CODE = '333' THEN m.QTY ELSE 0 END) AS SoLuongNhap333,
    SUM(CASE WHEN m.TRANS_CODE = '333' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap333
FROM dbo.STRANS m
JOIN dbo.SKU_DEF d ON d.SKU_ID = m.SKU_ID
LEFT JOIN dbo.DEPTLIST dl ON dl.DEPT_ID = d.DEPT_ID
WHERE m.TRANS_CODE IN ('133','333') AND m.STATUS NOT IN ('D','E')
GROUP BY m.STK_ID, d.DEPT_ID, dl.DEPT_NAME_U, CAST(m.TRAN_DATE AS DATE);
GO

-- Kiểm tra sau khi chạy — PHẢI thấy đủ 4 cột mới (không lỗi):
-- SELECT TOP 5 * FROM dbo.V_HCRC_NHAPHANG_NGANHHANG;
