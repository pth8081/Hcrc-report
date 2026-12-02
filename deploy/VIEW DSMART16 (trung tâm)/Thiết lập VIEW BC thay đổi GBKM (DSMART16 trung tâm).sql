/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW BC thay đổi GBKM (DSMART16 trung tâm).sql
   ============================================================================
   BẢN 11.67 — Báo cáo MỚI "BC thay đổi GBKM" (giá bán khuyến mãi, Phòng
   Mua Hàng, theo yêu cầu người dùng, dựa trên sheet "BC thay đổi GBKM"
   của file mẫu thật "Mẫu Báo Cáo PMH.xlsx") — xem "bc-thay-doi-gia-ban-km.md".

   PHÁT HIỆN QUA ĐIỀU TRA THẬT (29/11-01/12/2026) — ban đầu tưởng sheet
   này cần nguồn/VIEW HOÀN TOÀN MỚI (nghi ngờ `RTPRPRG.RS_CODE` phân biệt
   đợt khuyến mãi/thường — SAI, `RS_CODE` có ĐÚNG 1 giá trị DUY NHẤT cho
   TOÀN BỘ 644.485 dòng, không phân biệt được gì). Dò tiếp qua
   `RS_CODE`/tiền tố `PR_DOC` (`100`/`400`/`000`/`300`) VÀ cột `DESCRIPT`
   ("Mô tả đợt") — xác nhận bằng dữ liệu thật: `DESCRIPT` CÓ SẴN các đợt
   ghi rõ chữ "KM" (vd "KM gia ban NCC 54070", "TDG hung KM Fuji - L1"),
   TRỘN LẪN với các đợt giá thường trong CÙNG 1 bảng `RTPRPRG` — ĐÚNG
   nguồn đã dùng cho "Thay đổi giá từ thời điểm" (`vw_ThayDoiGiaTuThoiDiem`,
   bản 10.79), KHÔNG CẦN nguồn mới nào — chỉ cần LỌC THÊM `DESCRIPT LIKE
   '%KM%'`.

   VIEW NÀY = MIRROR TUYỆT ĐỐI `vw_ThayDoiGiaTuThoiDiem` (xem "Thiết lập
   VIEW Thay đổi giá từ thời điểm (DSMART16 trung tâm).sql" — ĐỌC file đó
   TRƯỚC nếu cần hiểu đầy đủ ý nghĩa từng cột/giả định đã chốt: GiaCu/
   GiaMoi/NgayApDung/MaDotThayDoi...), CHỈ THÊM ĐÚNG 1 điều kiện WHERE lọc
   riêng đợt khuyến mãi — ngoài ra KHÔNG đổi gì khác (không đổi JOIN,
   không đổi công thức, không đổi khoá `MaThucThe`). KHÔNG đụng VIEW/báo
   cáo "Thay đổi giá từ thời điểm" hiện có — zero rủi ro cho báo cáo đang
   chạy, 2 VIEW hoàn toàn độc lập (dù CÙNG đọc 1 bảng `RTPRPRG`).

   ⚠️ GIẢ ĐỊNH CHƯA CHỐT TUYỆT ĐỐI — lọc theo `DESCRIPT LIKE N'%KM%'` dựa
   trên ĐÚNG 5 mẫu mô tả đã xem qua dữ liệu thật (`SELECT DISTINCT
   LEFT(PR_DOC,3), DESCRIPT FROM RTPRPRG WHERE DESCRIPT LIKE '%KM%' ...`),
   KHÔNG phải xác nhận CHÍNH THỨC của DBA rằng "KM" LUÔN LUÔN đồng nghĩa
   "khuyến mãi" cho MỌI đợt — nếu sau này phát hiện đợt nào ghi "KM" mà
   KHÔNG phải khuyến mãi thật (hoặc ngược lại, đợt khuyến mãi thật không
   ghi "KM"), cần sửa lại điều kiện lọc này.

   BẢN 11.91 (02/12/2026) — ĐÃ THỬ đổi `EventDate` sang `A_DATE` (Ngày
   áp dụng). BẢN 11.92 (NGAY SAU ĐÓ, theo yêu cầu người dùng) — REVERT
   HẲN: `EventDate` TRỞ LẠI = `MODI_DATE` (ngày cải giá) — MIRROR ĐÚNG
   revert ở `vw_ThayDoiGiaTuThoiDiem` (xem chú thích đầy đủ "Thiết lập
   VIEW Thay đổi giá từ thời điểm (DSMART16 trung tâm).sql"). Báo cáo
   này ("BC thay đổi GBKM") cần lọc được CẢ ngày cải giá LẪN ngày áp
   dụng — giải quyết bằng 2 bộ lọc khoảng ngày ĐỘC LẬP ở tầng báo cáo
   (`eventDate` = ngày cải giá, `ngayApDungRange` = Ngày áp dụng — cột
   `NgayApDung` đã có sẵn, KHÔNG đổi gì thêm ở VIEW), KHÔNG đổi ý nghĩa
   `EventDate`.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_ThayDoiGiaBanKhuyenMai AS
SELECT
    RTRIM(p.PR_DOC) + '_' + RTRIM(p.SKU_ID) + '_' + RTRIM(p.ZONE_CODE) AS MaThucThe,
    CAST(p.MODI_DATE AS DATE)   AS EventDate,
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
WHERE RTRIM(p.ZONE_CODE) <> '' AND p.DESCRIPT LIKE N'%KM%';
GO

-- Kiểm tra nhanh sau khi tạo — phải thấy đủ cột, cột MoTaDot PHẢI chứa
-- chữ "KM" ở MỌI dòng:
SELECT TOP 20 * FROM dbo.vw_ThayDoiGiaBanKhuyenMai ORDER BY CapNhatLuc DESC;
-- Đối chiếu nhanh: tổng số dòng VIEW này PHẢI NHỎ HƠN HẲN tổng số dòng
-- vw_ThayDoiGiaTuThoiDiem (vì chỉ là tập con lọc theo "KM"):
SELECT COUNT(*) AS SoDongGBKM FROM dbo.vw_ThayDoiGiaBanKhuyenMai;
SELECT COUNT(*) AS SoDongTuThoiDiem FROM dbo.vw_ThayDoiGiaTuThoiDiem;
