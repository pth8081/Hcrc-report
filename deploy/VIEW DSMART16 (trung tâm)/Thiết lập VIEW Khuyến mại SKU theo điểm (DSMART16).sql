/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khuyến mại SKU theo điểm (DSMART16).sql
   ============================================================================
   BẢN MỚI — SỬA LỖI THẬT: cột "Bán khuyến mại"/"Bán thường" của báo cáo
   Push Sale (sheet "Theo mã hàng", bản 12.49/12.51, xem lib/pushSaleCore.js)
   luôn ra 100% "Bán thường", 0% "Bán khuyến mại" cho MỌI mã hàng/kỳ —
   XÁC NHẬN qua điều tra thật (11/12/2026, nhiều vòng SQL người dùng tự
   chạy trên production):

     1. Job đồng bộ domain `thaydoigia_bankhuyenmai` (Id=104) CHẠY ĐÚNG mỗi
        15 phút, KHÔNG lỗi — nhưng VIEW nguồn `vw_ThayDoiGiaBanKhuyenMai`
        (lọc `RTPRPRG.DESCRIPT LIKE '%KM%'`, xem "Thiết lập VIEW BC thay đổi
        GBKM (DSMART16 trung tâm).sql") đã KHÔNG còn khớp dòng nào kể từ
        2024-03-29 — xác nhận bằng SELECT TRỰC TIẾP trên DSMART16 (bỏ qua
        ETL hoàn toàn): `MAX(EventDate)`/`MAX(NgayApDung)` của VIEW đó đứng
        yên ở 2024, trùng khớp 100% với dữ liệu ETL đã đồng bộ (ETL không hề
        bỏ sót gì — lỗi nằm Ở VIEW/giả định nghiệp vụ, không phải ETL).
     2. Khảo sát `RTPRPRG.DESCRIPT` của các đợt cải giá THẬT, GẦN ĐÂY
        (12/2026) — KHÔNG đợt nào còn ghi chữ "KM" (quy ước mô tả đã đổi ở
        nguồn từ sau 2024) — ĐÚNG như cảnh báo "⚠️ GIẢ ĐỊNH CHƯA CHỐT TUYỆT
        ĐỐI" đã ghi sẵn trong VIEW `vw_ThayDoiGiaBanKhuyenMai` từ bản 11.67.
     3. Người dùng tự xác định bảng NGUỒN THẬT của "chương trình khuyến mãi"
        là `dbo.RDISCINF` (HOÀN TOÀN KHÁC bảng cải giá thường `RTPRPRG`) —
        xác nhận qua dữ liệu thật + trả lời trực tiếp của người dùng:
          - `OBJ_CODE = '05'` → đối tượng áp dụng là 1 MÃ HÀNG CỤ THỂ,
            `OBJ_VALUE` = SKU_ID.
          - `STATUS = 1` → chương trình ĐANG hiệu lực (0 = đã tắt/huỷ).
          - `NODE_ID` = mã ĐIỂM (CÙNG không gian mã với `STK_ID` đã dùng ở
            `etl.DiemStkMapping`/`vw_VungGiaTheoSieuThi` — khớp THẲNG, không
            cần bảng dịch) — có giá trị = chương trình CHỈ áp dụng ĐÚNG 1
            điểm đó; RỖNG = áp dụng CẢ VÙNG GIÁ `ZONE_CODE` (mọi siêu thị
            thuộc đúng vùng giá đó).
          - `FR_DATE`/`TO_DATE` = khoảng NGÀY HIỆU LỰC của chương trình (một
            KHOẢNG, KHÁC HẲN `RTPRPRG` chỉ có 1 ngày áp dụng duy nhất) — một
            số chương trình có `TO_DATE` rất xa trong tương lai (vd năm
            2217) — coi là "chưa có ngày kết thúc xác định", KHÔNG phải lỗi
            dữ liệu, ứng dụng đọc VIEW này tự xử lý đúng (chỉ cắt theo đúng
            khoảng ngày báo cáo đang xét, không hiển thị nguyên ngày 2217).

   VIEW NÀY ĐÃ DÃN SẴN THEO TỪNG SIÊU THỊ (1 dòng = 1 chương trình × 1 SKU ×
   1 ĐIỂM cụ thể đang áp dụng nó) — JOIN `dbo.vw_VungGiaTheoSieuThi` (VIEW
   ĐÃ CÓ SẴN từ bản 10.73, sửa đúng lỗi MODI_DATE NULL — xem "Thiết lập VIEW
   Vùng giá theo siêu thị (DSMART16).sql", KHÔNG join thẳng `dbo.STOCK`) để:
     - `NODE_ID` có giá trị → khớp ĐÚNG 1 điểm `STK_ID = NODE_ID`.
     - `NODE_ID` rỗng → khớp MỌI điểm có CÙNG `ZONE_CODE`.
   Mục đích: tầng ứng dụng (lib/pushSaleCore.js) chỉ cần lọc thẳng
   `MaDiem IN (danh sách STK_ID của chiến dịch)` — KHÔNG cần tự tra cứu vùng
   giá ở tầng Node.js (đã làm sẵn ở đây, đúng 1 lần, dùng lại cho mọi báo
   cáo sau này nếu cần).

   DÙNG RIÊNG cho Push Sale đếm NGÀY ÁP DỤNG khuyến mại theo ĐÚNG phạm vi
   siêu thị chiến dịch — KHÔNG dùng domain này cho báo cáo "BC thay đổi
   GBKM" (báo cáo đó cần 1 dòng/chương trình, KHÔNG dãn theo điểm — xem
   domain RIÊNG `chuong_trinh_khuyen_mai`, "Thiết lập VIEW Chương trình
   khuyến mại (DSMART16).sql").

   KHÔNG đụng domain/VIEW `thaydoigia_bankhuyenmai` cũ (bản 11.67) — để
   nguyên, không gây lỗi gì nếu cần đối chiếu/rollback. Báo cáo "BC thay đổi
   GBKM" sẽ chuyển sang domain MỚI ở 1 bản riêng (đang chờ xác nhận thêm ý
   nghĩa CHG_TYPE/CHG_VALUE với DBA trước khi đổi).

   LƯU Ý QUY MÔ — mỗi chương trình ÁP DỤNG CẢ VÙNG GIÁ có thể "nở" ra hàng
   chục dòng (1 dòng/siêu thị thuộc vùng đó) — CHẤP NHẬN ĐƯỢC (vẫn hữu hạn,
   không phải 1 dòng/ngày), đổi lại tầng ứng dụng không cần tự dựng lại
   logic vùng giá→siêu thị.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_KhuyenMaiSkuDiem AS
SELECT
    RTRIM(r.DISC_CODE) + '_' + CAST(r.IDX AS VARCHAR(20)) + '_' + z.STK_ID AS MaThucThe,
    -- EventDate/watermark = FR_DATE (ngày bắt đầu hiệu lực) — bảng RDISCINF
    -- KHÔNG có cột "cập nhật lúc" thật (xem etl/lib/tableSyncEngine.js,
    -- floorToDay() — cùng kỹ thuật đã áp dụng cho các domain tương tự:
    -- khai UpdatedAtColumn TRÙNG DateColumn, dựa vào MERGE idempotent của
    -- upsertReportFacts() để an toàn khi quét lại). RescanLookbackDays đặt
    -- đủ rộng ở job đồng bộ (xem seed script) để bắt lại hầu hết chỉnh sửa
    -- GẦN ĐÂY.
    CAST(r.FR_DATE AS DATE)   AS EventDate,
    k.SKU_CODE                AS MaHangHienThi,
    k.FULL_NAME_U              AS TenHang,
    z.STK_ID                   AS MaDiem,
    CAST(r.FR_DATE AS DATE)   AS NgayBatDau,
    CAST(r.TO_DATE AS DATE)   AS NgayKetThuc,
    RTRIM(r.DISC_CODE)         AS MaChuongTrinh,
    -- TrangThai (SỬA theo review độc lập — KHÔNG lọc STATUS=1 ở ĐÂY nữa,
    -- xem lý do đầy đủ dưới WHERE) — '1' = đang hiệu lực, '0' = đã huỷ/tắt
    -- — tầng ứng dụng (lib/pushSaleCore.js:fetchPromoDayCounts()) tự lọc
    -- LẠI đúng TrangThai='1' lúc ĐỌC, KHÔNG lọc ở VIEW.
    CAST(r.STATUS AS VARCHAR(1)) AS TrangThai
FROM dbo.RDISCINF r
JOIN dbo.SKU_DEF k
  ON k.SKU_ID = r.OBJ_VALUE
JOIN dbo.vw_VungGiaTheoSieuThi z
  ON (RTRIM(r.NODE_ID) <> '' AND RTRIM(r.NODE_ID) = z.STK_ID)
  OR (RTRIM(r.NODE_ID) = ''  AND z.ZONE_CODE = RTRIM(r.ZONE_CODE) AND RTRIM(r.ZONE_CODE) <> '')
-- KHÔNG lọc `r.STATUS = 1` ở VIEW (SỬA theo review độc lập, phát hiện lỗi
-- THẬT) — upsertReportFacts() (etl/lib/upsert.js) CHỈ insert/update dòng
-- VIEW TRẢ VỀ, KHÔNG BAO GIỜ xoá dòng đã đồng bộ trước đó mà nay VIEW
-- không còn trả về nữa. Nếu lọc STATUS=1 NGAY Ở ĐÂY, 1 chương trình bị
-- HUỶ (STATUS 1→0) sẽ biến mất khỏi kết quả VIEW VĨNH VIỄN — dòng ĐÃ
-- đồng bộ trước đó (lúc còn STATUS=1) tiếp tục nằm lại trong
-- dwh.ReportFacts MÃI MÃI, dù job có quét lại đúng cửa sổ ngày đó bao
-- nhiêu lần (vì câu truy vấn trích xuất không còn thấy dòng này để UPDATE
-- nữa) — "Bán khuyến mại" sẽ hiện SAI (coi 1 chương trình đã huỷ là vẫn
-- đang áp dụng) MÃI MÃI, không tự sửa dù RescanLookbackDays rộng bao
-- nhiêu. Thay vào đó: LUÔN đồng bộ MỌI dòng OBJ_CODE='05' (bất kể
-- STATUS), lưu `TrangThai` làm dimension — khi 1 chương trình bị huỷ,
-- lượt quét lại TIẾP THEO (trong phạm vi RescanLookbackDays) VẪN THẤY
-- ĐÚNG dòng đó (chỉ khác `STATUS` đã đổi), UPDATE lại `TrangThai='0'` vào
-- dòng đã lưu — fetchPromoDayCounts() lọc `TrangThai='1'` LÚC ĐỌC sẽ tự
-- động hết tính dòng đó từ thời điểm đó trở đi. HẠN CHẾ CÒN LẠI (đã chấp
-- nhận được, có giới hạn rõ ràng): 1 chương trình có FR_DATE CŨ (ngoài
-- phạm vi RescanLookbackDays) bị huỷ MUỘN vẫn có thể KHÔNG được bắt lại
-- tự động cho tới khi resync thủ công toàn bộ domain — CHỈ ảnh hưởng
-- chương trình bị huỷ RẤT LÂU sau khi tạo, không phải mọi lần huỷ.
WHERE r.OBJ_CODE = '05';
GO

-- Kiểm tra nhanh sau khi tạo:
-- 1. Phải CÓ dòng (nếu rỗng — kiểm tra lại OBJ_CODE hoặc liên hệ DBA xác
--    nhận lại ý nghĩa cột này với dữ liệu hiện tại):
SELECT TOP 50 * FROM dbo.vw_KhuyenMaiSkuDiem ORDER BY NgayBatDau DESC;
-- 2. Đối chiếu nhanh 1 chương trình CỤ THỂ đã biết (thay DISC_CODE thật từ
--    SQL điều tra trước đó) — phải thấy ĐÚNG số siêu thị áp dụng (vùng giá
--    thì ra nhiều dòng, 1 điểm cụ thể thì ra ĐÚNG 1 dòng):
-- SELECT * FROM dbo.vw_KhuyenMaiSkuDiem WHERE MaChuongTrinh = '<DISC_CODE>';
-- 3. Tổng số dòng (để DBA ước lượng khối lượng đồng bộ ban đầu):
SELECT COUNT(*) AS TongSoDong FROM dbo.vw_KhuyenMaiSkuDiem;
