/* ============================================================================
   VIEW "Nhập hàng chi nhánh" (bản 12.28, DSMART16 trung tâm)

   THEO YÊU CẦU NGƯỜI DÙNG — báo cáo "Kế hoạch nhập hàng" MỚI cần 2 số liệu
   THỰC NHẬP theo TỪNG SIÊU THỊ theo THÁNG: "Đã nhập từ NCC" và "Nhận từ
   HUB" (điều chuyển nội bộ từ 5 siêu thị đóng vai trò kho trung chuyển
   xuống các kho mini — xem "etl.HubStores"/"Siêu thị HUB", bc-ke-hoach-nhap-hang.md).

   KHÔNG dùng lại domain `nhaphang_sku_nganhhang`/`nhaphang_nganhhang` đã có
   (VIEW `V_HCRC_NHAPHANG_SKU_NGANHHANG`/`V_HCRC_NHAPHANG_NGANHHANG`) — lý
   do:
   1. Báo cáo MỚI chỉ cần mức TỔNG theo (siêu thị, ngày), KHÔNG cần theo mã
      hàng/ngành hàng/NCC — tạo VIEW MỚI NHẸ HƠN NHIỀU (1 dòng/siêu thị/
      ngày, KHÔNG bùng nổ "hàng trăm/nghìn lần" như domain SKU).
   2. NGƯỜI DÙNG XÁC NHẬN (qua AskUserQuestion) — KHÔNG thêm mã 310 (điều
      chuyển nội bộ từ HUB) vào 2 VIEW/báo cáo "Nhập hàng theo Mã hàng-
      Ngành hàng"/"Nhập hàng theo ngành hàng" ĐANG CHẠY — vì "Tổng toàn
      chuỗi" (không lọc siêu thị) của 2 báo cáo đó sẽ bị TÍNH TRÙNG phần
      hàng điều chuyển HUB->mini (1 lô hàng mua từ NCC về kho HUB tính 1
      lần ở 133/333 tại HUB, rồi điều chuyển tiếp xuống mini tính THÊM 1
      lần nữa ở 310 tại mini) — zero rủi ro cho 2 báo cáo đang tin cậy,
      KHÔNG cần resync lịch sử của chúng.

   NGUỒN TỪNG CỘT:
     - `GiaTriNhapNcc` — `dbo.STRANS`, ĐÚNG công thức đã chốt ở domain
       `nhaphang_sku_nganhhang` (xem "Thiết lập VIEW Nhập hàng theo Mã
       hàng-Ngành hàng..."): `TRANS_CODE IN ('133','333')` (mua riêng/mua
       chung qua Fuji) TRỪ `('114','115','314','315')` (4 mã trả lại
       tương ứng) — NGƯỜI DÙNG XÁC NHẬN dùng ĐÚNG công thức này (không
       thêm mã '113').
     - `GiaTriNhapHub` — CÙNG bảng `STRANS`, `TRANS_CODE = '310'` (nhận
       điều chuyển nội bộ — NGƯỜI DÙNG XÁC NHẬN mã này nguyên văn: "Giá
       trị nhập hàng: 333+133-314-315-114-115+310"). KHÔNG trừ mã trả lại
       nào cho 310 — CHƯA xác nhận có mã "trả lại điều chuyển" riêng hay
       không, nếu phát sinh cần bổ sung sau.
       ⚠️ TÍNH TẤT CẢ giao dịch 310, KHÔNG lọc được theo đúng NGUỒN là 1
       trong 5 siêu thị HUB (`etl.HubStores`) — Ý ĐỊNH BAN ĐẦU là CHỈ tính
       310 có nguồn từ HUB, nhưng đã điều tra kỹ (SUPP_ID trống, REF
       không JOIN được ngược lại TRANS_NUM nào trong STRANS theo cả 2
       chiều, phần số trước dấu "-" của REF không khớp STK_ID nào trong
       dbo.STOCK) và NGƯỜI DÙNG XÁC NHẬN: DSmart chỉ ghi nhận ĐÍCH của
       giao dịch 310, không có cách nào tra cứu được NGUỒN qua SQL — xem
       đầy đủ phần "CẢNH BÁO QUAN TRỌNG — Nhận từ HUB tính TẤT CẢ giao
       dịch 310" trong bc-ke-hoach-nhap-hang.md. CHẤP NHẬN dùng công thức
       RỘNG này làm số liệu XẤP XỈ.
     - `STATUS NOT IN ('D','E')` — loại chứng từ huỷ, ĐÚNG quy ước mọi VIEW
       STRANS khác trong dự án.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.V_HCRC_NHAPHANG_CHINHANH AS
SELECT
    m.STK_ID,
    CAST(m.TRAN_DATE AS DATE) AS WORK_DATE,
    SUM(CASE WHEN m.TRANS_CODE IN ('133','333') THEN m.AMOUNT ELSE 0 END)
      - SUM(CASE WHEN m.TRANS_CODE IN ('114','115','314','315') THEN m.AMOUNT ELSE 0 END) AS GiaTriNhapNcc,
    SUM(CASE WHEN m.TRANS_CODE = '310' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhapHub
FROM dbo.STRANS m
WHERE m.TRANS_CODE IN ('133','333','114','115','314','315','310') AND m.STATUS NOT IN ('D','E')
GROUP BY m.STK_ID, CAST(m.TRAN_DATE AS DATE);
GO

-- Kiểm tra nhanh sau khi tạo — phải thấy đủ cột, GiaTriNhapNcc có số ở hầu
-- hết siêu thị (không NULL/0 hàng loạt); GiaTriNhapHub CHỈ có số khác 0 ở
-- những siêu thị thật sự nhận điều chuyển (kho mini), gần như luôn = 0 ở
-- 5 siêu thị HUB (trừ khi 1 HUB nhận điều chuyển từ HUB khác):
SELECT TOP 20 * FROM dbo.V_HCRC_NHAPHANG_CHINHANH ORDER BY WORK_DATE DESC;
-- Đối chiếu GiaTriNhapNcc với domain nhaphang_sku_nganhhang đã có (PHẢI
-- khớp TUYỆT ĐỐI cho CÙNG 1 ngày + siêu thị, cộng dồn hết mã hàng/NCC):
SELECT STK_ID, CAST(TRAN_DATE AS DATE) AS Ngay,
  SUM(CASE WHEN TRANS_CODE IN ('133','333') THEN AMOUNT ELSE -AMOUNT END) AS TongGiaTriNhapNcc
FROM dbo.STRANS WHERE TRANS_CODE IN ('133','333','114','115','314','315') AND STATUS NOT IN ('D','E')
GROUP BY STK_ID, CAST(TRAN_DATE AS DATE);
-- Kiểm tra riêng mã 310 — liệt kê vài siêu thị nhận điều chuyển nhiều nhất:
SELECT TOP 10 STK_ID, SUM(GiaTriNhapHub) AS TongNhanTuHub
FROM dbo.V_HCRC_NHAPHANG_CHINHANH GROUP BY STK_ID ORDER BY TongNhanTuHub DESC;
