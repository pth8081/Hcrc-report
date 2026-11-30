/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Full Barcode (DSMART16 trung tâm).sql
   ============================================================================
   BẢN 11.57, SỬA bản 11.58 — Nguồn dữ liệu cho báo cáo "Full Barcode"
   (bc-pmh-full-barcode, Phòng Mua Hàng, theo yêu cầu người dùng, dựa trên
   file mẫu thật "Mẫu Báo Cáo PMH.xlsx") — xem "bc-pmh-full-barcode.md".
   (Bản 11.57 ban đầu gọi đây là "sheet" của 1 báo cáo "PMH" gộp nhiều
   sheet — bản 11.58 đổi thành báo cáo RIÊNG theo yêu cầu người dùng, VIEW
   này KHÔNG đổi gì, chỉ đổi tài liệu/báo cáo dùng nó.)

   MỤC ĐÍCH: liệt kê TOÀN BỘ barcode đã đăng ký cho mỗi mã hàng (1 mã hàng
   có thể có NHIỀU barcode) + thông tin cơ bản/giá đi kèm.

   NGUỒN TỪNG CỘT — ĐÃ XÁC NHẬN qua các VIEW khác ĐANG CHẠY THẬT trong hệ
   thống (không đoán mới):
     - Barcode/SKU_ID — `dbo.BARCODE` (bảng RIÊNG, KHÔNG phải
       `SKU_DEF.BARCODE` — cột đó CHỈ giữ ĐÚNG 1 mã vạch MẶC ĐỊNH/SKU, xem
       domain `mavach_mahang` đã có sẵn — ĐÚNG mẫu VIEW
       `dbo.vw_MaVachTheoSKU`, "Thiết lập VIEW Mã vạch theo SKU
       (DSMART16).sql").
     - Mã hàng/Tên hàng/Mã nhóm — `dbo.SKU_DEF` (SKU_CODE, FULL_NAME_U,
       GRP_ID — đã xác nhận có sẵn, xem "bc-thay-doi-gia.md" mục ghi chú
       GRP_ID/GRP_NAME). KHÔNG có cột "Tên nhóm" — xem ghi chú bản 11.63
       bên dưới (GRP_NAME không Unicode, GRP_NAME_U không tồn tại).
     - Mã NCC/Tên NCC/Đơn vị/Giá nhập — ĐÚNG mẫu
       `dbo.vw_TonKhoChiTietTheoSKU` ("Thiết lập VIEW Tồn kho Chi tiết theo
       SKU (DSMART16).sql") — DSMART16 KHÔNG có khái niệm "NCC mặc định
       của mã hàng" ở bảng danh mục (đã xác nhận ở VIEW đó) — lấy NCC/đơn
       giá của GIAO DỊCH MUA GẦN NHẤT (OUTER APPLY `dbo.STRANS`,
       TRANS_CODE IN ('130','133','330','333') = mua riêng/mua chung, đặt/
       nhập — cùng 4 mã đã xác nhận ở "bc-don-dat-hang.md"). KHÁC VIEW gốc
       ở chỗ KHÔNG lọc theo STK_ID (view gốc theo TỪNG CHI NHÁNH, view này
       theo TOÀN CHUỖI — "Full Barcode" là danh mục cấp công ty, không có
       khái niệm chi nhánh) — lấy giao dịch gần nhất BẤT KỲ CHI NHÁNH NÀO.
     - Giá bán lẻ — `dbo.RTPRICE` (ĐÚNG mẫu `dbo.vw_GiaBanTheoSKU`, "Thiết
       lập VIEW Giá bán theo SKU (DSMART16).sql") — ⚠️ GIẢ ĐỊNH CHƯA CHỐT:
       RTPRICE khoá theo (ZONE_CODE, SKU_ID) — 1 mã hàng có thể có NHIỀU
       giá bán khác nhau theo TỪNG VÙNG GIÁ, nhưng sheet mẫu "Full Barcode"
       KHÔNG có cột vùng giá (chỉ 1 giá/dòng) — TẠM lấy giá của vùng giá
       CÓ MÃ NHỎ NHẤT (ORDER BY ZONE_CODE ASC) làm đại diện, CHƯA CHỐT với
       người dùng — nếu cần giá CHÍNH XÁC theo từng vùng, dùng riêng báo
       cáo "Giá bán theo SKU" (API đối tác) hoặc báo lại để tách thêm cột
       "Vùng giá" ở đây.
     - Giá Vốn chỉ định — `dbo.STK_INFO.AVERIMPPR` (ĐÃ xác nhận DBA thật,
       xem "Thiết lập VIEW Tồn kho Giá trị theo Ngành hàng (DSMART16).sql"
       — "AVERIMPPR là lựa chọn ĐÃ có xác nhận DBA thật") — ⚠️ GIẢ ĐỊNH
       CHƯA CHỐT: STK_INFO khoá theo (STK_ID, SKU_ID) — giá vốn bình quân
       có thể khác nhau giữa các chi nhánh (nhập hàng khác đợt/khác giá) —
       "Full Barcode" không có khái niệm chi nhánh nên lấy TRUNG BÌNH
       CỘNG giá vốn bình quân của TẤT CẢ chi nhánh đang có mã hàng đó
       (AVG(AVERIMPPR)) làm đại diện — CHƯA CHỐT, có thể lệch so với giá
       vốn THẬT tại 1 chi nhánh cụ thể.

   SỬA bản 11.59 (theo yêu cầu người dùng, DBA xác nhận bằng dữ liệu thật
   29-30/11/2026 — dump đủ 96 cột `dbo.SKU_DEF`, đối chiếu tên cột với
   value theo ĐÚNG thứ tự cột) — THÊM 2 cột:
     - Trạng Thái — `dbo.SKU_DEF.STATUS` (char(2), KHÁC HẲN `STRANS.STATUS`
       — đó là trạng thái CHỨNG TỪ, cột này mới đúng là trạng thái MÃ HÀNG).
       Người dùng xác nhận 4 giá trị: '01'=Hoạt động, '02'=Khoá cả mua và
       bán, '03'=Khoá mua (vẫn bán được), '04'=Khoá bán (vẫn mua được) —
       thêm `TrangThaiLabel` dịch sẵn, mirror mẫu `TrangThaiLabel` đã có ở
       "Thiết lập VIEW Đơn đặt hàng-Nhập hàng-So sánh (DSMART16 trung
       tâm).sql". CỘT NÀY LÀ THUỘC TÍNH CHUNG CHO CẢ CHUỖI (SKU_DEF không
       có cột STK_ID nào — đã xác nhận qua dump đủ 96 cột) — 1 mã hàng chỉ
       có ĐÚNG 1 trạng thái, không khác nhau theo từng kho/chi nhánh.
     - Ngày mở mã (OPEN_DATE) — `dbo.SKU_DEF.OPEN_DATE` (cũng thấy trong
       dump 96 cột, SKU_DEF đã JOIN sẵn, không JOIN thêm bảng nào).

   SỬA bản 11.60 (theo yêu cầu người dùng — "Bảng spprice có thuế nhập
   nhé bạn", rồi xác nhận đúng cột "Tax_code đây nhé") — THÊM cột Thuế
   Nhập — `dbo.SPPRICE.TAX_CODE` (char, giá trị mẫu `T5` — lấy NGUYÊN
   dạng mã, KHÔNG dịch sang số % — chưa có bảng tra TAX_CODE -> tỷ lệ %
   nào được xác nhận). Lấy đúng dòng SPPRICE của NCC đã dùng ở
   `latest.SUPP_ID` (NCC đã xác định ở OUTER APPLY STRANS phía trên), ĐỂ
   KHÔNG tự chọn lại 1 NCC khác (tránh Mã NCC/Giá nhập theo NCC và Thuế
   Nhập lệch nhau giữa 2 nguồn khác nhau cho CÙNG 1 dòng).

   SỬA bản 11.63 (BUG THẬT phát hiện trên production 30/11/2026 — người
   dùng báo cột "Tên nhóm" hiện sai font, vd "B¸nh biscuit, cracker" thay
   vì "Bánh biscuit, cracker") — BỎ HẲN cột `TenNhom` (`k.GRP_NAME`).
   NGUYÊN NHÂN: `GRP_NAME` là cột KHÔNG Unicode (đã thử `GRP_NAME_U` trên
   `SKU_DEF` — DBA xác nhận bằng lỗi SQL thật "Invalid column name
   'GRP_NAME_U'" — KHÔNG tồn tại). Đối chiếu "bc-thay-doi-gia.md" (bản
   10.84) — báo cáo "Thay đổi giá bán tức thời" trước đó CHỈ thêm
   `MaNhomHang` (mã `GRP_ID`), KHÔNG thêm tên — đúng cách né lỗi này.
   VIEW này lỡ thêm CẢ `TenNhom` khi mới tạo (bản 11.59), lọt qua review
   độc lập (lỗi font chỉ thấy được khi nhìn DỮ LIỆU THẬT, không phải đọc
   code) — nay bỏ lại cho ĐÚNG, giữ nguyên `MaNhom` (`GRP_ID`, vẫn đúng,
   không phải cột text nên không lỗi font). CHƯA tìm ra bảng danh mục
   Unicode nào khác cho "Nhóm hàng" — nếu sau này cần lại cột "Tên nhóm",
   phải hỏi DBA xác nhận ĐÚNG bảng/cột trước (không đoán).

   ⚠️ GIẢ ĐỊNH CHƯA CHỐT (SPPRICE) — mẫu dữ liệu thật đã xem (5 dòng) đều
   có `STK_ID`/`ZONE_CODE` RỖNG (không phải NULL — khả năng SPPRICE là
   giá mua CẤP CÔNG TY, không theo từng kho) — CHƯA XÁC NHẬN đây có phải
   LUÔN ĐÚNG cho MỌI dòng hay chỉ RIÊNG 5 dòng mẫu (có thể có dòng khác
   SPPRICE RIÊNG theo từng kho/vùng). TẠM ưu tiên dòng `STK_ID` RỖNG (cấp
   công ty) nếu CÓ, nếu KHÔNG mới lấy dòng MỚI SỬA GẦN NHẤT (`MODI_DATE`
   giảm dần) BẤT KỲ kho nào — xem OUTER APPLY `tax` bên dưới. Nếu DBA xác
   nhận SPPRICE CÓ giá theo từng kho, "Full Barcode" (danh mục cấp công
   ty, không có khái niệm kho) vẫn cần 1 đại diện duy nhất nên GIẢ ĐỊNH
   này vẫn hợp lý — "Trạng thái mã hàng theo kho" (CÓ khái niệm kho) có
   thể cần sửa lại để lấy ĐÚNG dòng theo từng kho thay vì đại diện này.

   ⚠️ VẪN CHƯA CÓ NGUỒN XÁC NHẬN khác (xem "bc-pmh-full-barcode.md" mục
   "Chưa có nguồn"): `SKU_DEF.TAX_RATE` (dump 96 cột, giá trị mẫu `8.0`)
   CÓ THỂ là tỷ lệ % THẬT ứng với `TAX_CODE` (hoặc là VAT bán ra, khác
   hẳn thuế nhập khẩu) — CHƯA xác nhận, CHƯA dùng cho cột Thuế Nhập này
   (chỉ dùng mã `TAX_CODE` thô theo đúng yêu cầu người dùng).

   ‼️ LƯU Ý HIỆU NĂNG ‼️ — OUTER APPLY tìm giao dịch gần nhất chạy 1 lần/
   dòng `dbo.BARCODE` (91.260 dòng, xem domain `mavach_mahang` đã đồng bộ)
   — KHÁC `vw_TonKhoChiTietTheoSKU` ở chỗ KHÔNG lọc STK_ID (quét
   `dbo.STRANS` CẢ CHUỖI thay vì 1 chi nhánh) — CÓ THỂ CHẬM HƠN view gốc.
   Chạy thử `SELECT TOP 20 * FROM dbo.vw_PMH_FullBarcode` TRƯỚC khi tạo
   job đồng bộ — báo lại NGAY nếu quá chậm (vài giây bình thường, vài
   chục giây/treo thì cần thêm INDEX trên `STRANS(SKU_ID, TRANS_CODE,
   TRAN_DATE)` nếu chưa có, hoặc đổi cách lấy NCC/đơn giá sang nguồn khác.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_PMH_FullBarcode AS
SELECT
    RTRIM(b.BARCODE) + '_' + CAST(b.SKU_ID AS VARCHAR(50)) AS MaThucThe,
    RTRIM(b.BARCODE)                AS MaVach,
    CAST(b.SKU_ID AS VARCHAR(50))   AS SkuId,
    k.SKU_CODE                      AS MaHangHienThi,
    k.FULL_NAME_U                   AS TenHang,
    k.GRP_ID                        AS MaNhom,
    latest.SUPP_ID                   AS MaNCC,
    s.SUPP_NAME_U                    AS TenNCC,
    RTRIM(latest.UNIT_SYMB)          AS DonVi,
    latest.DonGia                    AS GiaNhapTheoNCC,
    price.RTPRICE                    AS GiaBanLe,
    vonAvg.GiaVonBinhQuan             AS GiaVonChiDinh,
    k.STATUS                         AS TrangThai,
    CASE k.STATUS
        WHEN '01' THEN N'Hoạt động'
        WHEN '02' THEN N'Khoá cả mua và bán'
        WHEN '03' THEN N'Khoá mua, vẫn bán được'
        WHEN '04' THEN N'Khoá bán, vẫn mua được'
        ELSE k.STATUS
    END                               AS TrangThaiLabel,
    CAST(k.OPEN_DATE AS DATE)        AS NgayMoMa,
    tax.TAX_CODE                     AS ThueNhap,
    CAST(GETDATE() AS DATE)          AS EventDate
FROM dbo.BARCODE b
JOIN dbo.SKU_DEF k ON k.SKU_ID = b.SKU_ID
OUTER APPLY (
    SELECT TOP 1 x.SUPP_ID, x.UNIT_SYMB, x.AMOUNT / NULLIF(x.QTY, 0) AS DonGia
    FROM dbo.STRANS x
    WHERE x.SKU_ID = b.SKU_ID
      AND x.TRANS_CODE IN ('130','133','330','333')
      AND x.STATUS NOT IN ('D','E')
    ORDER BY x.TRAN_DATE DESC
) latest
LEFT JOIN dbo.SUPPLIER s ON s.SUPP_ID = latest.SUPP_ID
OUTER APPLY (
    SELECT TOP 1 RTRIM(sp.TAX_CODE) AS TAX_CODE
    FROM dbo.SPPRICE sp
    WHERE sp.SUPP_ID = latest.SUPP_ID AND sp.SKU_ID = b.SKU_ID
    ORDER BY CASE WHEN RTRIM(sp.STK_ID) = '' THEN 0 ELSE 1 END, sp.MODI_DATE DESC
) tax
OUTER APPLY (
    SELECT TOP 1 p.RTPRICE
    FROM dbo.RTPRICE p
    WHERE p.SKU_ID = b.SKU_ID AND RTRIM(p.ZONE_CODE) <> ''
    ORDER BY p.ZONE_CODE ASC
) price
OUTER APPLY (
    SELECT AVG(v.AVERIMPPR) AS GiaVonBinhQuan
    FROM dbo.STK_INFO v
    WHERE v.SKU_ID = b.SKU_ID
) vonAvg
WHERE RTRIM(b.BARCODE) <> '';
GO

-- Kiểm tra nhanh sau khi tạo — phải thấy đủ cột, Giá bán lẻ/Giá Vốn chỉ
-- định/Giá nhập theo NCC có số (không NULL hàng loạt trừ mã hàng thật sự
-- chưa từng bán/nhập/chưa có giá):
SELECT TOP 20 * FROM dbo.vw_PMH_FullBarcode;
-- Đối chiếu 1 mã hàng CÓ NHIỀU barcode (đúng mục đích sheet):
SELECT * FROM dbo.vw_PMH_FullBarcode WHERE MaHangHienThi = (
  SELECT TOP 1 MaHangHienThi FROM dbo.vw_PMH_FullBarcode GROUP BY MaHangHienThi HAVING COUNT(*) > 1
);
-- Bản 11.59 — kiểm tra cột TrangThai/TrangThaiLabel mới, phải thấy đủ 4
-- giá trị '01'/'02'/'03'/'04' map đúng nhãn, KHÔNG có mã lạ nào khác rơi
-- vào nhánh ELSE (nếu có, báo lại — nghĩa là còn mã trạng thái CHƯA xác
-- nhận ý nghĩa):
SELECT TrangThai, TrangThaiLabel, COUNT(*) AS SoLuong FROM dbo.vw_PMH_FullBarcode GROUP BY TrangThai, TrangThaiLabel;
-- Bản 11.60 — kiểm tra cột ThueNhap mới, phải thấy vài dòng có mã (vd
-- "T5"), vài dòng NULL (mã hàng chưa xác định được NCC/giá SPPRICE — vẫn
-- bình thường, không phải lỗi):
SELECT TOP 20 MaHangHienThi, TenHang, MaNCC, ThueNhap FROM dbo.vw_PMH_FullBarcode WHERE ThueNhap IS NOT NULL;
