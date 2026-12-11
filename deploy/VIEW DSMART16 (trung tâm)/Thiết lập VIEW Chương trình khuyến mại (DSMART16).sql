/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Chương trình khuyến mại (DSMART16).sql
   ============================================================================
   BẢN MỚI — THIẾT KẾ LẠI báo cáo "BC thay đổi GBKM" (bc-thay-doi-gia-ban-km,
   bản 11.67) — CÙNG gốc sửa lỗi với domain `khuyenmai_sku_diem` của Push
   Sale (xem "Thiết lập VIEW Khuyến mại SKU theo điểm (DSMART16).sql" để
   biết đầy đủ bối cảnh: VIEW cũ `vw_ThayDoiGiaBanKhuyenMai` lọc
   `RTPRPRG.DESCRIPT LIKE '%KM%'` đã KHÔNG còn khớp dữ liệu thật từ
   2024-03-29 — KHÔNG lặp lại ở đây).

   KHÁC `vw_KhuyenMaiSkuDiem` (domain `khuyenmai_sku_diem`, Push Sale) Ở
   CHỖ: VIEW NÀY KHÔNG dãn theo từng siêu thị — 1 DÒNG = 1 CHƯƠNG TRÌNH
   khuyến mại (đúng 1 dòng/`DISC_CODE`+`IDX`+SKU), giữ nguyên `ZONE_CODE`/
   `NODE_ID` THÔ như trong `RDISCINF`, KHÔNG JOIN `vw_VungGiaTheoSieuThi` —
   báo cáo này cần hiển thị GỌN đúng 1 dòng/đợt (giống cách báo cáo cũ
   hiển thị 1 dòng/đợt cải giá), không cần đếm/so ngày theo từng siêu thị
   như Push Sale.

   ⚠️ KHÔNG CÒN CỘT "Giá cũ"/"Giá mới"/"Mô tả đợt" (theo xác nhận DBA,
   11-12/12/2026) — RDISCINF lưu khuyến mãi qua `CHG_TYPE`/`CHG_VALUE`
   (loại giảm giá + mức giảm, KHÔNG phải giá tuyệt đối như `RTPRPRG.
   RTPRICE`/`A_RTPR`), nhưng KHÔNG CÓ bảng mã chính thức nào (`ALLCODE`
   rỗng cho nhóm này) để tra ý nghĩa từng mã `CHG_TYPE` (01-05) — DBA xác
   nhận: BỎ QUA 2 cột này, KHÔNG đoán/ước lượng ý nghĩa (đoán sai sẽ hiện
   SAI % giảm giá mà nhìn vẫn hợp lý, NGUY HIỂM HƠN báo cáo thiếu cột).
   `USERDEF1`-`USERDEF9` (kiểm tra mẫu thật) cũng TRỐNG hoàn toàn — không
   có cột mô tả tự do nào thay thế được "Mô tả đợt" cũ. Báo cáo mới CHỈ
   còn: Mã hàng/Tên hàng/Ngành hàng, Vùng giá/Điểm áp dụng, Ngày bắt đầu/
   Ngày kết thúc, Mã đợt, Trạng thái.

   KHÔNG lọc `r.STATUS = 1` ở VIEW (mirror ĐÚNG lý do đã sửa ở
   `vw_KhuyenMaiSkuDiem` — xem chú thích đầy đủ ở đó) — `upsertReportFacts()`
   không bao giờ xoá dòng, lọc STATUS ở VIEW sẽ khiến 1 chương trình bị
   huỷ để lại dòng CŨ sai mãi mãi. Đồng bộ MỌI chương trình, lưu `TrangThai`
   làm dimension, báo cáo tự lọc/hiển thị ở tầng ứng dụng.

   `MaThucThe` = DISC_CODE + '_' + IDX — KHÔNG dãn theo điểm nên không cần
   ghép STK_ID (khác `vw_KhuyenMaiSkuDiem`).

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_ChuongTrinhKhuyenMai AS
SELECT
    RTRIM(r.DISC_CODE) + '_' + CAST(r.IDX AS VARCHAR(20)) AS MaThucThe,
    -- EventDate/UpdatedAtColumn = FR_DATE (mirror đúng kỹ thuật đã dùng ở
    -- vw_KhuyenMaiSkuDiem — RDISCINF không có cột "cập nhật lúc" thật).
    CAST(r.FR_DATE AS DATE)      AS EventDate,
    k.SKU_CODE                   AS MaHangHienThi,
    k.FULL_NAME_U                AS TenHang,
    k.DEPT_ID                    AS MaNganhHang,
    dl.DEPT_NAME_U                AS TenNganhHang,
    RTRIM(r.ZONE_CODE)            AS MaVungGia,
    -- MaDiemApDung — RỖNG = áp dụng CẢ vùng giá MaVungGia (xem giải thích
    -- đầy đủ ở vw_KhuyenMaiSkuDiem); NULLIF để hiện đúng "trống"/NULL
    -- thay vì chuỗi rỗng khi KHÔNG áp dụng riêng 1 điểm.
    NULLIF(RTRIM(r.NODE_ID), '') AS MaDiemApDung,
    CAST(r.FR_DATE AS DATE)      AS NgayBatDau,
    CAST(r.TO_DATE AS DATE)      AS NgayKetThuc,
    RTRIM(r.DISC_CODE)            AS MaChuongTrinh,
    CAST(r.STATUS AS VARCHAR(1)) AS TrangThai
FROM dbo.RDISCINF r
JOIN dbo.SKU_DEF k ON k.SKU_ID = r.OBJ_VALUE
LEFT JOIN dbo.DEPTLIST dl ON dl.DEPT_ID = k.DEPT_ID
WHERE r.OBJ_CODE = '05';
GO

-- Kiểm tra nhanh sau khi tạo:
SELECT TOP 50 * FROM dbo.vw_ChuongTrinhKhuyenMai ORDER BY NgayBatDau DESC;
SELECT COUNT(*) AS TongSoDong, SUM(CASE WHEN TrangThai = '1' THEN 1 ELSE 0 END) AS SoDangApDung
FROM dbo.vw_ChuongTrinhKhuyenMai;
