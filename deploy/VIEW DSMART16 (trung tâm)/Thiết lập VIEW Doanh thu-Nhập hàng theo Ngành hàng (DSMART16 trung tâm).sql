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
--
-- SỬA bản 11.88 (theo yêu cầu người dùng, 02/12/2026) — "tổng giá trị bạn
-- lấy hai giao dịch (133+333) - (114,115,314,315)" — MỞ RỘNG WHERE thêm 4
-- mã trả lại ('114'/'115'=trả lại mua riêng, '314'/'315'=trả lại mua
-- chung qua Fuji — xác nhận qua AskUserQuestion với người dùng), TRỪ TRỰC
-- TIẾP vào `SoLuongNhap`/`GiaTriNhap` (y hệt công thức
-- V_HCRC_DOANHTHU_NGANHHANG đã làm cho hàng bán/trả hàng — SUM(CASE...
-- nhập...) - SUM(CASE...trả lại...)), THÊM 4 measure breakdown
-- SoLuongTraMuaRieng/GiaTriTraMuaRieng/SoLuongTraMuaChung/GiaTriTraMuaChung
-- để báo cáo hiện được số trả lại thật (không chỉ số đã trừ) — xem cột
-- MỚI trong "báo cáo doanh thu-nhập hàng theo ngành hàng.md" mục 6.
-- Báo cáo này KHÔNG có bộ lọc "Kênh mua" (kiến trúc `composite` không hỗ
-- trợ công thức đổi theo filter) nên việc trừ áp dụng CỐ ĐỊNH, không theo
-- lựa chọn người dùng — khác với V_HCRC_NHAPHANG_SKU_NGANHHANG (có bộ lọc
-- thật, netting qua đổi dấu từng dòng).
-- ⚠️ ẢNH HƯỞNG RESYNC: KHÁC bản 11.74 (chỉ thêm dòng/cột mới) — bản NÀY
-- ĐỔI GIÁ TRỊ của `GiaTriNhap`/`SoLuongNhap` cho MỌI ngày đã đồng bộ
-- trước đó (từ "chỉ cộng 133+333" sang "133+333 trừ trả lại") — PHẢI
-- resync lại domain `nhaphang_nganhhang` sau khi triển khai (xem hướng
-- dẫn triển khai — `node etl/scripts/resyncNhapHangNganhHangLive.js
-- --confirm`, script NÀY ĐÃ CÓ SẴN từ bản 11.74, dùng lại NGUYÊN VẸN).
--
-- THÊM bản 14.11 (theo yêu cầu người dùng, 17/12/2026) — `TRANS_CODE
-- '317'` ("nhập khuyến mại giá 0 đồng", không có mã trả lại riêng — xác
-- nhận qua AskUserQuestion) — CỘNG DƯƠNG vào `SoLuongNhap`/`GiaTriNhap`
-- giống `133`/`333`, THÊM 2 measure breakdown riêng
-- `SoLuongNhap317`/`GiaTriNhap317` (mirror ĐÚNG mẫu 133/333). KHÔNG thêm
-- cột "Giá vốn" ở VIEW NÀY — mỗi dòng gộp NHIỀU mã hàng khác nhau trong
-- CÙNG 1 ngành hàng, chia Giá trị nhập/Số lượng nhập ở mức NÀY ra 1 "đơn
-- giá bình quân trộn lẫn nhiều mã hàng" KHÔNG có ý nghĩa thật — "Giá vốn"
-- (đơn giá ĐÚNG 1 mã hàng) CHỈ thêm ở VIEW/báo cáo "Nhập hàng theo Mã
-- hàng-Ngành hàng" (xem file .sql riêng), nơi mỗi dòng ĐÚNG 1 mã hàng.
-- ⚠️ ẢNH HƯỞNG RESYNC: `317` là mã MỚI THÊM vào WHERE — dữ liệu LỊCH SỬ
-- (các ngày ĐÃ đồng bộ trước bản 14.11) sẽ KHÔNG tự có dòng/giá trị `317`
-- này (watermark chỉ quét TIẾN) — PHẢI resync lại domain
-- `nhaphang_nganhhang` sau khi triển khai (dùng lại ĐÚNG script
-- `resyncNhapHangNganhHangLive.js --confirm` đã có).
CREATE OR ALTER VIEW dbo.V_HCRC_NHAPHANG_NGANHHANG AS
SELECT
    m.STK_ID + '_' + d.DEPT_ID AS MaThucThe,
    m.STK_ID, d.DEPT_ID, dl.DEPT_NAME_U AS TenNganhHang,
    CAST(m.TRAN_DATE AS DATE) AS WORK_DATE,
    SUM(CASE WHEN m.TRANS_CODE IN ('133','333','317') THEN m.QTY ELSE -m.QTY END) AS SoLuongNhap,
    SUM(CASE WHEN m.TRANS_CODE IN ('133','333','317') THEN m.AMOUNT ELSE -m.AMOUNT END) AS GiaTriNhap,
    SUM(CASE WHEN m.TRANS_CODE = '133' THEN m.QTY ELSE 0 END) AS SoLuongNhap133,
    SUM(CASE WHEN m.TRANS_CODE = '133' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap133,
    SUM(CASE WHEN m.TRANS_CODE = '333' THEN m.QTY ELSE 0 END) AS SoLuongNhap333,
    SUM(CASE WHEN m.TRANS_CODE = '333' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap333,
    SUM(CASE WHEN m.TRANS_CODE = '317' THEN m.QTY ELSE 0 END) AS SoLuongNhap317,
    SUM(CASE WHEN m.TRANS_CODE = '317' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap317,
    SUM(CASE WHEN m.TRANS_CODE IN ('114','115') THEN m.QTY ELSE 0 END) AS SoLuongTraMuaRieng,
    SUM(CASE WHEN m.TRANS_CODE IN ('114','115') THEN m.AMOUNT ELSE 0 END) AS GiaTriTraMuaRieng,
    SUM(CASE WHEN m.TRANS_CODE IN ('314','315') THEN m.QTY ELSE 0 END) AS SoLuongTraMuaChung,
    SUM(CASE WHEN m.TRANS_CODE IN ('314','315') THEN m.AMOUNT ELSE 0 END) AS GiaTriTraMuaChung
FROM dbo.STRANS m
JOIN dbo.SKU_DEF d ON d.SKU_ID = m.SKU_ID
LEFT JOIN dbo.DEPTLIST dl ON dl.DEPT_ID = d.DEPT_ID
WHERE m.TRANS_CODE IN ('133','333','114','115','314','315','317') AND m.STATUS NOT IN ('D','E')
GROUP BY m.STK_ID, d.DEPT_ID, dl.DEPT_NAME_U, CAST(m.TRAN_DATE AS DATE);
GO

-- Kiểm tra sau khi chạy — PHẢI thấy đủ 12 cột đo lường nhập hàng (SoLuongNhap/
-- GiaTriNhap + 5 cặp breakdown 133/333/317/TraMuaRieng/TraMuaChung, không lỗi),
-- GiaTriNhap = GiaTriNhap133 + GiaTriNhap333 + GiaTriNhap317 - GiaTriTraMuaRieng - GiaTriTraMuaChung:
-- SELECT TOP 5 * FROM dbo.V_HCRC_NHAPHANG_NGANHHANG;
