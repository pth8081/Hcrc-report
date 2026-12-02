/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thay đổi giá từ thời điểm (DSMART16 trung tâm).sql
   ============================================================================
   BẢN 10.79 — Báo cáo MỚI "Thay đổi giá từ thời điểm" (theo yêu cầu người
   dùng, dựa trên file mẫu thật "Price_Changes...xlsx" — sheet "Thay đổi
   giá từ thời điểm" có ghi chú ngay trong file: nguồn là bảng `RTPRPRG`
   kết hợp `SKU_DEF`, cột `A_RTPR` = Giá mới, `A_DATE` = Ngày áp dụng, lọc
   theo `MODI_DATE`).

   ĐÃ XÁC NHẬN BẰNG DỮ LIỆU THẬT (17/11/2026) — `RTPRPRG` là bảng các ĐỢT
   THAY ĐỔI GIÁ ĐƯỢC LÊN LỊCH TRƯỚC (chưa áp dụng ngay, áp dụng vào đúng
   ngày `A_DATE` trong tương lai) — khác hẳn `HISRTPR` (ghi log thay đổi
   NGAY LÚC xảy ra). `RTPRICE` ở bảng này là giá HIỆN TẠI (trước khi đổi) =
   "Giá cũ", `A_RTPR` là giá SẼ ÁP DỤNG = "Giá mới". 1 "đợt" (`PR_DOC`) có
   thể gồm NHIỀU mã hàng/vùng giá cùng lúc — mẫu test thật 17/11/2026 thấy
   đợt "100261117004"/"TDG 002 12.12.26" đổi giá CÙNG LÚC 8 mã hàng ở vùng
   002, áp dụng rải rác 19/11 hoặc 10/12/2026 tuỳ mã hàng.

   `MaThucThe` ghép `PR_DOC + SKU_ID + ZONE_CODE` (KHÔNG dùng cột `IDX` —
   đã xác nhận `IDX` KHÔNG phải số thứ tự duy nhất trong 1 đợt, nhiều mã
   hàng khác nhau cùng đợt có thể trùng `IDX`).

   ‼️ SỬA bản 11.91 (02/12/2026, theo yêu cầu người dùng, phát hiện lỗi
   thật qua báo cáo người dùng — lọc "Khoảng ngày báo cáo" 01/07-02/12/2026
   ra "Không có dữ liệu", bỏ hẳn bộ lọc ngày thì chỉ thấy dữ liệu "năm cũ")
   ‼️ — `EventDate` TRƯỚC ĐÂY = `MODI_DATE` (ngày đợt giá được NHẬP/SỬA
   vào DSMART — quyết định đã chốt ở bản 11.11, dùng cho 3 nút preset
   "Ngày hôm trước"/"Trong ngày"/"Trong tháng"), khiến bộ lọc "Khoảng ngày
   báo cáo" (lọc theo `EventDate`) KHÔNG thể tìm theo "đợt sẽ ÁP DỤNG
   trong khoảng ngày X" — đúng nhu cầu thật của người dùng — mà chỉ tìm
   được "đợt được NHẬP/SỬA trong khoảng ngày X" (ý nghĩa cũ, ít dùng hơn
   hẳn). SỬA LẠI: `EventDate` ĐỔI sang = `A_DATE` (Ngày áp dụng, TRÙNG
   với cột `NgayApDung` sẵn có bên dưới) — "Khoảng ngày báo cáo" giờ lọc
   ĐÚNG theo Ngày áp dụng. `CapNhatLuc` (= MODI_DATE, cột "Lên lịch lúc")
   GIỮ NGUYÊN không đổi — vẫn dùng làm `UpdatedAtColumn` (mốc đồng bộ
   watermark, KHÔNG liên quan tới `EventDate`/bộ lọc ngày — xem
   `etl/lib/tableSyncEngine.js`, `WHERE updatedCol >= lastSyncedAt` dùng
   RIÊNG `UpdatedAtColumn`, hoàn toàn tách biệt cột `DateColumn`/`EventDate`
   dùng để LƯU/LỌC hiển thị) — đổi `EventDate` KHÔNG ảnh hưởng gì tới cách
   job đồng bộ tăng dần, chỉ đổi GIÁ TRỊ cột lưu vào `dwh.ReportFacts`.
   ⚠️ ẢNH HƯỞNG RESYNC: dữ liệu ĐÃ đồng bộ trước bản 11.91 vẫn giữ
   `EventDate` CŨ (=MODI_DATE) cho tới khi resync lại — xem hướng dẫn
   triển khai (`node etl/scripts/resyncThayDoiGiaWatermark.js --confirm`,
   script NÀY ĐÃ CÓ SẴN từ bản 11.21, chỉ THÊM domain
   `thaydoigia_bankhuyenmai` vào danh sách, dùng lại NGUYÊN VẸN).

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_ThayDoiGiaTuThoiDiem AS
SELECT
    RTRIM(p.PR_DOC) + '_' + RTRIM(p.SKU_ID) + '_' + RTRIM(p.ZONE_CODE) AS MaThucThe,
    CAST(p.A_DATE AS DATE)       AS EventDate,
    p.MODI_DATE                  AS CapNhatLuc,
    RTRIM(p.ZONE_CODE)          AS MaVungGia,
    k.SKU_CODE                  AS MaHangHienThi,
    k.FULL_NAME_U                AS TenHang,
    k.DEPT_ID                   AS MaNganhHang,
    dl.DEPT_NAME_U                AS TenNganhHang,
    p.RTPRICE                   AS GiaCu,
    p.A_RTPR                    AS GiaMoi,
    CAST(p.A_DATE AS DATE)      AS NgayApDung,
    RTRIM(p.PR_DOC)             AS MaDotThayDoi,
    p.DESCRIPT                  AS MoTaDot
FROM dbo.RTPRPRG p
JOIN dbo.SKU_DEF k ON k.SKU_ID = p.SKU_ID
LEFT JOIN dbo.DEPTLIST dl ON dl.DEPT_ID = k.DEPT_ID
WHERE RTRIM(p.ZONE_CODE) <> '';
GO

-- Kiểm tra nhanh sau khi tạo:
SELECT TOP 20 * FROM dbo.vw_ThayDoiGiaTuThoiDiem ORDER BY CapNhatLuc DESC;
-- Kiểm tra bản 11.91 — EventDate PHẢI LUÔN khớp TUYỆT ĐỐI NgayApDung (0 dòng lệch):
SELECT COUNT(*) AS SoDongLech FROM dbo.vw_ThayDoiGiaTuThoiDiem WHERE EventDate <> NgayApDung;
