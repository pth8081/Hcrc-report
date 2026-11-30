/* ============================================================================
   VIEW "Nhập hàng theo Mã hàng-Ngành hàng" (bản 11.66, DSMART16 trung tâm)

   THEO YÊU CẦU NGƯỜI DÙNG — "Bc nhập theo ngành hàng cần thêm siêu thị
   nhập và mã ncc và mã hàng (theo quy tắc vẫn là copy nhiều mã ncc và mã
   hàng tự tìm kiếm) và có lọc theo mã ncc và mã hàng theo kiểu copy
   nhiều mã để tìm kiếm" — báo cáo "Báo cáo nhập hàng theo ngành hàng"
   (`bc-nhap-hang-nganhhang`) đã có từ trước đọc VIEW `V_HCRC_NHAPHANG_NGANHHANG`
   CỘNG GỘP SẴN theo (STK_ID, DEPT_ID, ngày) — KHÔNG còn giữ Mã hàng/Mã
   NCC từng dòng để lọc được. ĐÚNG mẫu đã làm cho "Doanh thu theo ngành
   hàng" (bản 10.40/10.41, xem "bc-doanh-thu-sku-nganhhang.md") — người
   dùng xác nhận lại cách làm: tạo VIEW + domain + báo cáo MỚI HOÀN TOÀN,
   CÙNG CÔNG THỨC Nhập hàng đã chốt (xem "báo cáo doanh thu-nhập hàng
   theo ngành hàng.md" mục 2 — nguyên bản STRANS/TRANS_CODE='333'), CHỈ
   KHÁC: KHÔNG gộp SKU_ID/SUPP_ID vào GROUP BY — giữ lại TỪNG MÃ HÀNG +
   TỪNG NCC làm 1 dòng riêng, để lọc được theo Mã hàng VÀ Mã NCC. KHÔNG
   đụng VIEW/báo cáo "Nhập hàng theo ngành hàng" hiện có — zero rủi ro
   cho báo cáo đang chạy.

   ⚠️ LƯU Ý QUAN TRỌNG VỀ DUNG LƯỢNG (giống hệt cảnh báo của VIEW "Doanh
   thu theo Mã hàng-Ngành hàng"): VIEW gốc cho ra ~1 dòng/(siêu thị, ngành
   hàng, ngày). VIEW này cho ra ~1 dòng/(siêu thị, MÃ HÀNG, NCC, ngày) —
   có thể nhiều hơn HÀNG TRĂM/HÀNG NGHÌN LẦN số dòng đồng bộ mỗi ngày (tuỳ
   số mã hàng/NCC đang hoạt động).

   NGUỒN TỪNG CỘT:
     - Nhập hàng (SoLuongNhap/GiaTriNhap) — `dbo.STRANS`, `TRANS_CODE='333'`,
       `STATUS NOT IN ('D','E')` — ĐÚNG xác nhận đã chốt ở
       "báo cáo doanh thu-nhập hàng theo ngành hàng.md" (KHÔNG phải
       `RV_ORDER`). CHỈ `333` (nhập hàng mua chung qua Fuji) — GIỮ NGUYÊN
       phạm vi y hệt VIEW gốc `V_HCRC_NHAPHANG_NGANHHANG` (không mở rộng
       thêm `133`), để tổng số 2 báo cáo khớp nhau khi đối chiếu.
     - Mã hàng/Tên hàng/Mã ngành hàng/Tên ngành hàng — `dbo.SKU_DEF`
       (SKU_CODE/FULL_NAME_U/DEPT_ID) JOIN `dbo.DEPTLIST` (DEPT_NAME_U,
       Unicode — KHÔNG dùng DEPT_NAME, lỗi font).
     - Mã NCC/Tên NCC — `dbo.STRANS.SUPP_ID` TRỰC TIẾP trên CHÍNH dòng
       giao dịch nhập (KHÁC các VIEW PMH — ở đây KHÔNG cần OUTER APPLY
       "giao dịch gần nhất", vì mỗi dòng NHẬP đã tự mang đúng NCC của
       chính lần nhập đó) JOIN `dbo.SUPPLIER` lấy `SUPP_NAME_U` (Unicode).
       `SUPP_ID` CÓ THỂ NULL/rỗng ở vài dòng (LEFT JOIN, giống mẫu "Đơn
       đặt hàng-Nhập hàng-So sánh") — KHÔNG loại các dòng này, GROUP BY
       vẫn gộp đúng (NULL tự thành 1 nhóm riêng).

   NGƯỜI DÙNG XÁC NHẬN (29/11/2026, qua AskUserQuestion) — cột "Mã kho"
   (STK_ID) hiển thị MÃ TRẦN, KHÔNG dịch sang tên siêu thị thật (rp-server
   hiện CHƯA có cơ chế dịch STK_ID -> tên siêu thị cho CỘT KẾT QUẢ, chỉ
   dịch được cho dropdown bộ lọc — ĐÚNG mẫu đã chấp nhận ở
   "bc-doanh-thu-sku-nganhhang.md"/"bc-ban-buon-chi-tiet.md"). Bộ lọc
   "Siêu thị" vẫn chọn được theo tên thật qua "Ánh xạ Điểm - STK_ID".

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG AS
SELECT
    m.STK_ID + '_' + CAST(m.SKU_ID AS VARCHAR(50)) + '_' + ISNULL(RTRIM(m.SUPP_ID), 'KHONGCO') AS MaThucThe,
    m.STK_ID,
    m.SKU_ID                   AS MaHang,
    d.SKU_CODE                 AS MaHangHienThi,
    d.FULL_NAME_U               AS TenHang,
    d.DEPT_ID                   AS MaNganhHang,
    dl.DEPT_NAME_U               AS TenNganhHang,
    m.SUPP_ID                   AS MaNCC,
    s.SUPP_NAME_U                AS TenNCC,
    CAST(m.TRAN_DATE AS DATE)  AS WORK_DATE,
    SUM(m.QTY)                  AS SoLuongNhap,
    SUM(m.AMOUNT)                AS GiaTriNhap
FROM dbo.STRANS m
JOIN dbo.SKU_DEF d ON d.SKU_ID = m.SKU_ID
LEFT JOIN dbo.DEPTLIST dl ON dl.DEPT_ID = d.DEPT_ID
LEFT JOIN dbo.SUPPLIER s ON s.SUPP_ID = m.SUPP_ID
WHERE m.TRANS_CODE = '333' AND m.STATUS NOT IN ('D','E')
GROUP BY m.STK_ID, m.SKU_ID, d.SKU_CODE, d.FULL_NAME_U, d.DEPT_ID, dl.DEPT_NAME_U, m.SUPP_ID, s.SUPP_NAME_U, CAST(m.TRAN_DATE AS DATE);
GO

-- Kiểm tra nhanh sau khi tạo — phải thấy đủ cột, Giá trị nhập/Số lượng
-- nhập có số (không NULL/0 hàng loạt):
SELECT TOP 20 * FROM dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG;
-- Đối chiếu TỔNG với VIEW gốc (PHẢI khớp TUYỆT ĐỐI cho CÙNG 1 ngày — nếu
-- lệch nghĩa là có lỗi, vì cùng 1 nguồn STRANS/TRANS_CODE='333', chỉ khác
-- mức độ gộp):
SELECT CAST(m.TRAN_DATE AS DATE) AS Ngay, SUM(m.AMOUNT) AS TongGiaTriNhap
FROM dbo.STRANS m WHERE m.TRANS_CODE = '333' AND m.STATUS NOT IN ('D','E')
GROUP BY CAST(m.TRAN_DATE AS DATE);
SELECT WORK_DATE, SUM(GiaTriNhap) AS TongGiaTriNhap
FROM dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG GROUP BY WORK_DATE;
-- Đối chiếu 1 mã hàng từng nhập từ NHIỀU NCC trong CÙNG 1 ngày — phải
-- thấy NHIỀU dòng riêng (1 dòng/NCC), không gộp chung:
SELECT * FROM dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG WHERE MaHangHienThi = (
  SELECT TOP 1 MaHangHienThi FROM dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG
  GROUP BY MaHangHienThi, WORK_DATE HAVING COUNT(DISTINCT MaNCC) > 1
);
