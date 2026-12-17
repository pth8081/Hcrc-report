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

   ‼️ THÊM 01/12/2026 (bản 11.74, theo yêu cầu người dùng — "nghiệp vụ báo
   bị lệch số") ‼️ — TRƯỚC ĐÂY VIEW này CHỈ lấy `TRANS_CODE='333'` (mua
   chung qua Fuji), THIẾU HẲN `133` (mua riêng) — xác nhận bằng dữ liệu
   thật (tháng 11/2026): `133` = 7,847,580,545đ (25.799 dòng), `333` =
   58,129,495,550đ (103.400 dòng) — thiếu khoảng 12% giá trị, 20% số dòng.
   SỬA: `WHERE TRANS_CODE IN ('133','333')` (thay vì `= '333'`), THÊM cột
   `LoaiGiaoDich` (= TRANS_CODE thô, '133'/'333') VÀO GROUP BY — 1 dòng
   trước đây ("STK_ID, SKU_ID, SUPP_ID, ngày") giờ TÁCH thành 2 dòng nếu
   CÙNG lúc có cả 133 lẫn 333 (đúng ý — người dùng cần lọc/xem riêng từng
   kênh) — `MaThucThe` (khoá chính) THÊM `TRANS_CODE` vào cuối để KHÔNG
   trùng khoá giữa 2 dòng mới tách ra (xem SELECT bên dưới).
   ⚠️ ẢNH HƯỞNG RESYNC: đổi công thức `MaThucThe` nghĩa là MỌI dòng dữ liệu
   CŨ đã đồng bộ trước bản 11.74 có khoá KHÁC hẳn dòng mới — PHẢI resync lại
   TOÀN BỘ domain `nhaphang_sku_nganhhang` (xem hướng dẫn triển khai) để dữ
   liệu lịch sử không bị trùng/thiếu.

   NGUỒN TỪNG CỘT:
     - Nhập hàng (SoLuongNhap/GiaTriNhap) — `dbo.STRANS`, `TRANS_CODE IN
       ('133','333')`, `STATUS NOT IN ('D','E')` — nguồn đã xác nhận ở
       "báo cáo doanh thu-nhập hàng theo ngành hàng.md" (KHÔNG phải
       `RV_ORDER`). SỬA bản 11.74 — MỞ RỘNG từ chỉ `333` (mua chung qua
       Fuji) sang CẢ `133` (mua riêng), ĐÚNG CÙNG phạm vi mới của VIEW gốc
       `V_HCRC_NHAPHANG_NGANHHANG` (cũng sửa đồng thời ở bản 11.74, xem
       "báo cáo doanh thu-nhập hàng theo ngành hàng.md") — tổng số 2 báo
       cáo VẪN khớp nhau khi đối chiếu (cả 2 cùng mở rộng phạm vi).
     - "Kênh mua" (`LoaiGiaoDich` = TRANS_CODE thô, '133'/'330' không bao
       giờ xuất hiện ở VIEW này vì WHERE chỉ cho qua '133'/'333') — cột
       MỚI bản 11.74, để báo cáo lọc/hiện riêng từng kênh.
     - Mã hàng/Tên hàng/Mã ngành hàng/Tên ngành hàng — `dbo.SKU_DEF`
       (SKU_CODE/FULL_NAME_U/DEPT_ID) JOIN `dbo.DEPTLIST` (DEPT_NAME_U,
       Unicode — KHÔNG dùng DEPT_NAME, lỗi font).
     - Mã NCC/Tên NCC — ƯU TIÊN `dbo.STRANS.SUPP_ID` TRỰC TIẾP trên
       CHÍNH dòng giao dịch nhập (mỗi dòng NHẬP THƯỜNG tự mang đúng NCC
       của chính lần nhập đó) JOIN `dbo.SUPPLIER` lấy `SUPP_NAME_U`
       (Unicode). `SUPP_ID` CÓ THỂ NULL/rỗng ở vài dòng (LEFT JOIN, giống
       mẫu "Đơn đặt hàng-Nhập hàng-So sánh") — KHÔNG loại các dòng này,
       GROUP BY vẫn gộp đúng (NULL tự thành 1 nhóm riêng). **ĐÍNH CHÍNH
       bản 14.20** (xem chi tiết đầy đủ ở mục riêng bên dưới) — dòng mã
       `317` THƯỜNG thiếu `SUPP_ID` thật (DSMART không ghi) nên đã THÊM 1
       `OUTER APPLY` fallback (suy đoán NCC từ lần nhập 133/333 gần nhất
       — KHÁC các VIEW PMH ở điểm NÀY, KHÔNG còn đúng câu "không cần
       OUTER APPLY" như mô tả gốc ở đây).

   NGƯỜI DÙNG XÁC NHẬN (29/11/2026, qua AskUserQuestion) — cột "Mã kho"
   (STK_ID) hiển thị MÃ TRẦN, KHÔNG dịch sang tên siêu thị thật (rp-server
   hiện CHƯA có cơ chế dịch STK_ID -> tên siêu thị cho CỘT KẾT QUẢ, chỉ
   dịch được cho dropdown bộ lọc — ĐÚNG mẫu đã chấp nhận ở
   "bc-doanh-thu-sku-nganhhang.md"/"bc-ban-buon-chi-tiet.md"). Bộ lọc
   "Siêu thị" vẫn chọn được theo tên thật qua "Ánh xạ Điểm - STK_ID".

   ‼️ THÊM bản 11.88 (theo yêu cầu người dùng, 02/12/2026) ‼️ — mở rộng
   WHERE sang CẢ 4 mã "trả lại" (`114`/`115` = trả lại MUA RIÊNG, `314`/
   `315` = trả lại MUA CHUNG qua Fuji — xác nhận qua AskUserQuestion với
   người dùng, `315` trùng đúng mã RV_ORDER đã xác nhận ở
   "bc-check-lech-thue-rvorder.md"). THEO YÊU CẦU NGƯỜI DÙNG NGUYÊN VĂN:
   "tổng giá trị bạn lấy hai giao dịch (133+333) - (114,115,314,315) nếu
   tôi chọn hết các giao dịch này... Còn bộ lọc filter giao dịch nào thì
   tổng của giao dịch đó" — nghĩa là: (1) chọn ĐỦ cả 6 mã ở bộ lọc "Kênh
   mua" → "SL nhập"/"Giá trị nhập" PHẢI RA ĐÚNG (133+333) trừ đi
   (114+115+314+315); (2) chọn RIÊNG 1 mã bất kỳ → vẫn ra ĐÚNG tổng của
   riêng mã đó, không bị trộn số của mã khác.
   CÁCH GIẢI QUYẾT — ĐỔI DẤU `SoLuongNhap`/`GiaTriNhap` thành ÂM cho 4 mã
   "trả lại" NGAY TẠI VIEW (mỗi dòng VẪN ĐÚNG 1 mã giao dịch, vì
   `TRANS_CODE` đã có sẵn trong GROUP BY từ bản 11.74) — nhờ vậy, bộ lọc
   "Kênh mua"/dòng "Tổng" (`showGrandTotal`, cơ chế `SUM()` thuần, xem
   `rp-server/lib/reportEngine.js:fetchGrandTotal()`) tự động CỘNG DỒN ra
   ĐÚNG số NET mà KHÔNG CẦN sửa code báo cáo — chọn mã trả lại RIÊNG LẺ sẽ
   thấy "SL nhập"/"Giá trị nhập" ÂM (đúng bản chất: dòng đó LÀM GIẢM số
   nhập ròng), chọn ĐỦ 6 mã tự nhiên ra kết quả NET đúng công thức trên.
   KHÔNG đổi `MaThucThe`/GROUP BY — mỗi mã giao dịch MỚI chỉ sinh THÊM
   dòng mới (TRANS_CODE khác nhau → MaThucThe khác nhau), KHÔNG trùng/đụng
   dữ liệu 133/333 cũ đã đồng bộ trước đó.
   ⚠️ ẢNH HƯỞNG RESYNC: dữ liệu LỊCH SỬ (các ngày ĐÃ đồng bộ trước bản
   11.88) sẽ KHÔNG tự có 4 mã trả lại mới này (watermark chỉ quét TIẾN) —
   PHẢI resync lại domain `nhaphang_sku_nganhhang` sau khi triển khai (xem
   hướng dẫn triển khai — `node etl/scripts/resyncNhapHangSkuNganhHangLive.js
   --confirm`, script NÀY ĐÃ CÓ SẴN từ bản 11.74, dùng lại NGUYÊN VẸN).

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.

   ‼️ THÊM bản 14.11 (theo yêu cầu người dùng, 17/12/2026) ‼️ — thêm
   `TRANS_CODE '317'` ("nhập khuyến mại giá 0 đồng" — nguyên văn người
   dùng: "cho thêm giao dịch 317 là lấy các mã hàng có giá khuyến mại 0
   đồng nên bạn phải cho vào để báo cáo nhập hàng chính xác hơn"). CỘNG
   DƯƠNG giống `133`/`333` (KHÔNG có mã "trả lại" riêng cho `317` — người
   dùng xác nhận qua AskUserQuestion). `AMOUNT` của giao dịch này THƯỜNG =
   0 THẬT (đúng bản chất hàng khuyến mại giá 0đ), `QTY` mới là số có ý
   nghĩa (số lượng THỰC đã nhập về dù không mất tiền) — KHÔNG coi 0 này là
   lỗi/thiếu dữ liệu.
   ⚠️ ẢNH HƯỞNG RESYNC: `317` là mã MỚI THÊM vào WHERE — dữ liệu LỊCH SỬ
   (các ngày ĐÃ đồng bộ trước bản 14.11) sẽ KHÔNG tự có dòng `317` này
   (watermark chỉ quét TIẾN) — PHẢI resync lại domain
   `nhaphang_sku_nganhhang` sau khi triển khai (xem hướng dẫn triển khai —
   `node etl/scripts/resyncNhapHangSkuNganhHangLive.js --confirm`, script
   NÀY ĐÃ CÓ SẴN từ bản 11.74, dùng lại NGUYÊN VẸN).

   ‼️ THÊM bản 14.20 (theo yêu cầu người dùng, 17/12/2026, phát hiện lỗi
   thật — "sao hàng khuyến mại bạn ko cho tên nhà cung cấp vào... đây có
   phải chủ ý của bạn ko?") ‼️ — XÁC NHẬN qua SQL thật: các giao dịch
   `317` ("nhập khuyến mại giá 0 đồng") THƯỜNG KHÔNG có `SUPP_ID` ngay
   trên CHÍNH dòng đó (DSMART không ghi NCC cho loại giao dịch này) —
   KHÔNG PHẢI lỗi VIEW/code cố tình loại trừ (VIEW luôn lấy SUPP_ID thẳng
   từ CHÍNH dòng STRANS, áp dụng ĐỒNG NHẤT cho mọi mã giao dịch). SỬA:
   thêm 1 OUTER APPLY "lần nhập BÌNH THƯỜNG (133/333) GẦN NHẤT của ĐÚNG
   mã hàng + ĐÚNG kho đó" (mirror ĐÚNG mẫu OUTER APPLY "giao dịch gần
   nhất" đã dùng ở "Thiết lập VIEW Tồn kho Chi tiết theo SKU") làm NGUỒN
   DỰ PHÒNG cho Mã NCC/Tên NCC — CHỈ áp dụng khi CHÍNH dòng gốc thiếu
   SUPP_ID (dòng đã có SUPP_ID thật giữ NGUYÊN, không bị ghi đè) VÀ CHỈ
   chạy cho `TRANS_CODE='317'` (2 điều kiện này đặt NGAY TRONG subquery
   để SQL Server có thể bỏ qua sớm cho tuyệt đại đa số dòng 133/333/trả
   lại vốn đã có SUPP_ID thật, giảm chi phí OUTER APPLY).
   ⚠️ LƯU Ý — đây là NCC SUY ĐOÁN (NCC của lần nhập thường gần nhất),
   KHÔNG PHẢI NCC THẬT của chính giao dịch khuyến mại đó (DSMART không
   lưu) — nếu mã hàng CHƯA TỪNG có lần nhập 133/333 nào tại đúng kho đó
   trước ngày phát sinh 317, cột vẫn hiện TRỐNG (không có gì để suy đoán
   từ) — KHÔNG PHẢI lỗi.
   ⚠️ KHÔNG ĐỔI `MaThucThe`/GROUP BY theo khoá mới — Mã NCC/Tên NCC chỉ
   ĐỔI GIÁ TRỊ hiển thị khi dòng gốc thiếu SUPP_ID, KHÔNG đổi SỐ LƯỢNG
   dòng/cách gộp.
   ⚠️ ẢNH HƯỞNG RESYNC: job đồng bộ (`seedNhapHangSkuNganhHangSync.js`,
   `cronExpression: '*/15 * * * *'`) KHÔNG khai `RescanLookbackDays` —
   chỉ quét TIẾN theo watermark (`WORK_DATE`), KHÔNG tự quét lại các ngày
   ĐÃ đồng bộ trước đó — dòng `317` LỊCH SỬ (đã đồng bộ trước bản 14.20)
   sẽ KHÔNG tự có Mã NCC/Tên NCC mới này. Lượt đồng bộ TIẾP THEO (ngày
   MỚI, từ lúc deploy VIEW trở đi) tự có đúng NCC suy đoán ngay — CHỈ cần
   resync nếu muốn BACKFILL cho các ngày CŨ đã qua. PHẢI chạy
   `node etl/scripts/resyncNhapHangSkuNganhHangLive.js --confirm` (script
   ĐÃ CÓ SẴN từ bản 11.74, dùng lại NGUYÊN VẸN, chỉ domain Live — vài
   phút) nếu cần đủ số liệu NCC cho dữ liệu 317 cũ.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG AS
SELECT
    m.STK_ID + '_' + CAST(m.SKU_ID AS VARCHAR(50)) + '_' + ISNULL(RTRIM(m.SUPP_ID), 'KHONGCO') + '_' + m.TRANS_CODE AS MaThucThe,
    m.STK_ID,
    m.SKU_ID                   AS MaHang,
    d.SKU_CODE                 AS MaHangHienThi,
    d.FULL_NAME_U               AS TenHang,
    d.DEPT_ID                   AS MaNganhHang,
    dl.DEPT_NAME_U               AS TenNganhHang,
    -- MaNCC/TenNCC (ĐÍNH CHÍNH bản 14.20 — xem chú thích đầy đủ ở đầu
    -- file) — ƯU TIÊN SUPP_ID thật của CHÍNH dòng giao dịch; CHỈ khi dòng
    -- đó thiếu (thường gặp ở `317`) mới rơi về `fallbackNcc` (NCC của
    -- lần nhập 133/333 GẦN NHẤT cùng kho+mã hàng, xem OUTER APPLY bên
    -- dưới) — dòng ĐÃ có SUPP_ID thật GIỮ NGUYÊN, không bị ghi đè.
    -- `CASE WHEN s2.SUPP_NAME_U IS NOT NULL THEN ...` (phát hiện qua
    -- review độc lập) — CHỈ dùng `fallbackNcc.SUPP_ID` khi mã đó THỰC SỰ
    -- tra được tên trong SUPPLIER; nếu là khoá NGOẠI MỒ CÔI (NCC đã bị
    -- xoá/vô hiệu hoá khỏi danh mục) thì COALESCE rơi về NULL thay vì
    -- hiện "mã trần không có tên" (đúng quy ước "Tên hiển thị KHÔNG để
    -- mã trần" của dự án).
    COALESCE(NULLIF(RTRIM(m.SUPP_ID), ''), CASE WHEN s2.SUPP_NAME_U IS NOT NULL THEN fallbackNcc.SUPP_ID END) AS MaNCC,
    COALESCE(s.SUPP_NAME_U, s2.SUPP_NAME_U)                     AS TenNCC,
    -- MỚI bản 11.74 — '133'=mua riêng, '333'=mua chung qua Fuji. THÊM bản
    -- 11.88 — '114'/'115'=trả lại mua riêng, '314'/'315'=trả lại mua chung.
    -- THÊM bản 14.11 — '317'=nhập khuyến mại giá 0 đồng (không có mã trả
    -- lại riêng).
    m.TRANS_CODE                AS LoaiGiaoDich,
    CAST(m.TRAN_DATE AS DATE)  AS WORK_DATE,
    -- Bản 11.88 — ĐỔI DẤU ÂM cho 4 mã trả lại (xem chú thích đầu file) để
    -- SUM() (dòng Tổng/grand total) tự netting đúng mà không cần sửa code.
    -- Bản 14.11 — THÊM '317' vào nhánh CỘNG DƯƠNG (cùng nhóm '133'/'333').
    CASE WHEN m.TRANS_CODE IN ('133','333','317') THEN SUM(m.QTY) ELSE -SUM(m.QTY) END AS SoLuongNhap,
    CASE WHEN m.TRANS_CODE IN ('133','333','317') THEN SUM(m.AMOUNT) ELSE -SUM(m.AMOUNT) END AS GiaTriNhap,
    -- GiaVonDonVi (bản 14.11, theo yêu cầu người dùng — "cột giá vốn lấy
    -- từ dsmart") — ĐƠN GIÁ NHẬP THẬT của ĐÚNG lần giao dịch này (= Giá
    -- trị nhập / Số lượng nhập của CHÍNH dòng đó), KHÔNG phải "giá vốn
    -- bình quân" (AVERIMPPR/COSTPRICE/PREFPR — xem "giá vốn dsmart.md",
    -- ĐÃ XÁC NHẬN các cột đó không đáng tin, ra ≈ giá bán lẻ). Với `317`,
    -- AMOUNT thường = 0 nên GiaVonDonVi cũng ra 0 — ĐÚNG bản chất, không
    -- phải lỗi. NULLIF tránh chia 0 khi QTY = 0 (ra NULL thay vì lỗi).
    CASE WHEN m.TRANS_CODE IN ('133','333','317') THEN SUM(m.AMOUNT) ELSE -SUM(m.AMOUNT) END
      / NULLIF(CASE WHEN m.TRANS_CODE IN ('133','333','317') THEN SUM(m.QTY) ELSE -SUM(m.QTY) END, 0) AS GiaVonDonVi
FROM dbo.STRANS m
JOIN dbo.SKU_DEF d ON d.SKU_ID = m.SKU_ID
LEFT JOIN dbo.DEPTLIST dl ON dl.DEPT_ID = d.DEPT_ID
LEFT JOIN dbo.SUPPLIER s ON s.SUPP_ID = m.SUPP_ID
-- fallbackNcc (bản 14.20) — NCC của lần nhập BÌNH THƯỜNG (133/333) GẦN
-- NHẤT cùng kho (STK_ID) + mã hàng (SKU_ID) — mirror ĐÚNG mẫu OUTER
-- APPLY "giao dịch gần nhất" ở "Thiết lập VIEW Tồn kho Chi tiết theo
-- SKU", CHỈ KHÁC 1 điểm: VIEW đó phản ánh tồn kho HIỆN TẠI (không cần
-- giới hạn thời gian), còn VIEW NÀY gắn theo TỪNG NGÀY LỊCH SỬ
-- (`WORK_DATE`) — nên THÊM điều kiện `x.TRAN_DATE <= m.TRAN_DATE` để
-- KHÔNG gán NCC của 1 lần nhập xảy ra SAU ngày phát sinh 317 (tránh suy
-- đoán ngược thời gian). ⚠️ So theo CAST(...AS DATE) — tức CHỈ đảm bảo
-- "cùng ngày hoặc trước đó", KHÔNG đảm bảo chính xác tới GIỜ/PHÚT (1
-- giao dịch 133/333 xảy ra SAU vài giờ nhưng CÙNG ngày với dòng 317 vẫn
-- có thể được chọn) — chấp nhận được vì GROUP BY của VIEW này cũng chỉ
-- gộp theo NGÀY (`WORK_DATE`), không theo giờ/phút.
-- 2 điều kiện `m.TRANS_CODE = '317'` + `m.SUPP_ID rỗng` đặt NGAY TRONG
-- subquery (không phải WHERE ngoài) để SQL Server có thể bỏ qua sớm cho
-- ĐẠI ĐA SỐ dòng 133/333/trả lại vốn đã có SUPP_ID thật — NHƯNG đây chỉ
-- là GIẢ ĐỊNH về cách tối ưu hoá của SQL Server, KHÔNG được đảm bảo
-- tuyệt đối — nên THÊM `x.TRAN_DATE >= DATEADD(YEAR, -2, m.TRAN_DATE)`
-- để GIỚI HẠN CỨNG phạm vi self-join (mirror đúng `SUPPLIER_LOOKBACK_DAYS`
-- = 730 ngày đã dùng ở `lib/supplierLookup.js`) — tránh quét lại TOÀN
-- BỘ lịch sử STRANS (nhiều năm dữ liệu) cho MỖI dòng, dù optimizer có
-- short-circuit đúng dự kiến hay không (phát hiện qua review độc lập —
-- domain này đã có lịch sử timeout SQL thật ở các báo cáo "theo mã
-- hàng" khác cùng quy mô, xem VERSION.md bản 12.98/13.3).
OUTER APPLY (
    -- RTRIM ngay ở đây (bản 14.20, phát hiện qua review độc lập) — nhánh
    -- "SUPP_ID thật" ở COALESCE bên dưới dùng RTRIM(m.SUPP_ID), nếu
    -- fallbackNcc.SUPP_ID KHÔNG được trim giống hệt, 2 giá trị tưởng
    -- giống nhau (vd "01  " khoảng trắng đệm vs "01") có thể bị ứng dụng
    -- coi là 2 mã khác nhau (lặp lại đúng lớp lỗi khoảng trắng STK_ID đã
    -- gặp ở bản 12.96) — vd hiện trùng tên NCC 2 lần khác nhau ở bộ lọc
    -- "Mã NCC" đa lựa chọn của rp-user.
    SELECT TOP 1 RTRIM(x.SUPP_ID) AS SUPP_ID
    FROM dbo.STRANS x
    WHERE x.STK_ID = m.STK_ID AND x.SKU_ID = m.SKU_ID
      AND x.TRANS_CODE IN ('133','333')
      AND x.STATUS NOT IN ('D','E')
      AND x.SUPP_ID IS NOT NULL AND RTRIM(x.SUPP_ID) <> ''
      AND CAST(x.TRAN_DATE AS DATE) <= CAST(m.TRAN_DATE AS DATE)
      -- So theo CAST(...AS DATE) CẢ 2 VẾ (không phải m.TRAN_DATE trần) —
      -- phát hiện qua review độc lập: GROUP BY chỉ gộp theo
      -- CAST(m.TRAN_DATE AS DATE), KHÔNG theo m.TRAN_DATE trần — nếu so
      -- lệch chuẩn này, 2 dòng CÙNG ngày nhưng khác giờ/phút lý thuyết
      -- có thể rơi vào/ra khỏi mốc 2 năm KHÁC NHAU, ra fallbackNcc KHÁC
      -- NHAU dù CÙNG 1 nhóm GROUP BY — tách nhầm 1 dòng thành 2.
      AND CAST(x.TRAN_DATE AS DATE) >= DATEADD(YEAR, -2, CAST(m.TRAN_DATE AS DATE))
      AND m.TRANS_CODE = '317'
      AND (m.SUPP_ID IS NULL OR RTRIM(m.SUPP_ID) = '')
    -- TRANS_NUM/IDX (bản 14.20, phát hiện qua review độc lập) — tiebreak
    -- XÁC ĐỊNH khi 2 giao dịch 133/333 trùng NGUYÊN VĂN TRAN_DATE (chỉ
    -- ORDER BY TRAN_DATE không đủ, SQL Server có thể chọn NGẪU NHIÊN
    -- giữa 2 dòng trùng giờ — khiến NCC suy đoán ĐỔI QUA LẠI giữa các
    -- lần resync không vì lý do nghiệp vụ nào) — TRANS_NUM/IDX là khoá
    -- tự nhiên "1 hoá đơn = 1 TRANS_NUM, IDX = số thứ tự dòng trong hoá
    -- đơn" (xem "Thiết lập VIEW PMH Giá nhập khuyến mãi"), LUÔN duy nhất.
    ORDER BY x.TRAN_DATE DESC, x.TRANS_NUM DESC, x.IDX DESC
) fallbackNcc
-- s2 — PHẢI GIỮ LEFT JOIN (KHÔNG đổi sang JOIN/INNER JOIN — fallbackNcc
-- là NULL ở TUYỆT ĐẠI ĐA SỐ dòng (133/333/trả lại, hoặc 317 đã có
-- SUPP_ID thật), INNER JOIN với SUPPLIER sẽ XOÁ SẠCH các dòng đó khỏi
-- VIEW vì `SUPP_ID = NULL` không bao giờ khớp — LỖI THẬT đã phát hiện
-- VÀ SỬA NGAY trong lúc review độc lập bản 14.20, trước khi merge).
LEFT JOIN dbo.SUPPLIER s2 ON s2.SUPP_ID = fallbackNcc.SUPP_ID
WHERE m.TRANS_CODE IN ('133','333','114','115','314','315','317') AND m.STATUS NOT IN ('D','E')
-- LƯU Ý — `m.SUPP_ID` TRẦN vẫn PHẢI có trong GROUP BY (dù đã có
-- COALESCE(...) bên dưới) vì `MaThucThe` ở đầu SELECT tham chiếu TRỰC
-- TIẾP `m.SUPP_ID` trần (ISNULL(RTRIM(m.SUPP_ID), 'KHONGCO')), KHÔNG
-- qua COALESCE — thiếu dòng này SQL Server báo lỗi 8120 "không nằm
-- trong GROUP BY" (phát hiện qua review độc lập trước khi merge).
GROUP BY m.STK_ID, m.SKU_ID, d.SKU_CODE, d.FULL_NAME_U, d.DEPT_ID, dl.DEPT_NAME_U,
         m.SUPP_ID,
         COALESCE(NULLIF(RTRIM(m.SUPP_ID), ''), CASE WHEN s2.SUPP_NAME_U IS NOT NULL THEN fallbackNcc.SUPP_ID END),
         COALESCE(s.SUPP_NAME_U, s2.SUPP_NAME_U),
         m.TRANS_CODE, CAST(m.TRAN_DATE AS DATE);
GO

-- Kiểm tra nhanh sau khi tạo — phải thấy đủ cột, Giá trị nhập/Số lượng
-- nhập có số (không NULL/0 hàng loạt):
SELECT TOP 20 * FROM dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG;
-- Đối chiếu TỔNG với VIEW gốc (PHẢI khớp TUYỆT ĐỐI cho CÙNG 1 ngày — nếu
-- lệch nghĩa là có lỗi, vì cùng 1 nguồn STRANS/TRANS_CODE IN
-- ('133','333','114','115','314','315'), chỉ khác mức độ gộp — lưu ý
-- GiaTriNhap ở VIEW đã ÂM cho 4 mã trả lại nên SUM() tự netting, trong khi
-- câu dưới cộng thẳng AMOUNT KHÔNG đổi dấu — ĐỂ KHỚP phải tự trừ tay):
SELECT CAST(m.TRAN_DATE AS DATE) AS Ngay,
  SUM(CASE WHEN m.TRANS_CODE IN ('133','333') THEN m.AMOUNT ELSE -m.AMOUNT END) AS TongGiaTriNhapNet
FROM dbo.STRANS m WHERE m.TRANS_CODE IN ('133','333','114','115','314','315') AND m.STATUS NOT IN ('D','E')
GROUP BY CAST(m.TRAN_DATE AS DATE);
SELECT WORK_DATE, SUM(GiaTriNhap) AS TongGiaTriNhapNet
FROM dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG GROUP BY WORK_DATE;
-- Kiểm tra riêng 1 mã trả lại (vd '114') — PHẢI thấy GiaTriNhap ÂM:
SELECT TOP 10 * FROM dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG WHERE LoaiGiaoDich = '114';
-- Đối chiếu riêng 133 vs 333 (bản 11.74) — phải thấy 2 dòng/ngày (1/kênh)
-- nếu ngày đó có cả 2 kênh phát sinh:
SELECT WORK_DATE, LoaiGiaoDich, SUM(GiaTriNhap) AS TongGiaTriNhap
FROM dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG GROUP BY WORK_DATE, LoaiGiaoDich ORDER BY WORK_DATE DESC;
-- Đối chiếu 1 mã hàng từng nhập từ NHIỀU NCC trong CÙNG 1 ngày — phải
-- thấy NHIỀU dòng riêng (1 dòng/NCC), không gộp chung:
SELECT * FROM dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG WHERE MaHangHienThi = (
  SELECT TOP 1 MaHangHienThi FROM dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG
  GROUP BY MaHangHienThi, WORK_DATE HAVING COUNT(DISTINCT MaNCC) > 1
);
-- Kiểm tra bản 14.20 (NCC suy đoán cho mã 317) — phải thấy MaNCC/TenNCC
-- CÓ GIÁ TRỊ (không còn NULL) ở các dòng 317 của mã hàng đã TỪNG nhập
-- 133/333 trước đó tại CÙNG kho đó:
SELECT TOP 20 STK_ID, MaHangHienThi, TenHang, LoaiGiaoDich, MaNCC, TenNCC, WORK_DATE
FROM dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG
WHERE LoaiGiaoDich = '317'
ORDER BY WORK_DATE DESC;
-- So sánh TỶ LỆ dòng 317 còn thiếu NCC TRƯỚC/SAU bản 14.20 — phải GIẢM
-- RÕ RỆT (không bắt buộc về 0 — mã hàng CHƯA TỪNG nhập 133/333 tại kho
-- đó trước ngày phát sinh 317 thì vẫn hợp lý để trống):
SELECT LoaiGiaoDich, COUNT(*) AS TongSoDong,
  SUM(CASE WHEN MaNCC IS NULL THEN 1 ELSE 0 END) AS SoDongThieuNCC
FROM dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG
WHERE LoaiGiaoDich = '317'
GROUP BY LoaiGiaoDich;
