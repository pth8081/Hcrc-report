# Báo cáo khách hàng theo tuần

Bản 11.24, theo yêu cầu đội MKT — dựa trên file mẫu thật đội MKT gửi
("Form báo cáo hàng tuần thứ 6.xlsx"). **Dùng CHUNG domain/VIEW với "Báo
cáo kinh doanh theo tuần"** (`bc-kinh-doanh-theo-tuan`) — đọc file
`bc-kinh-doanh-theo-tuan.md` mục 1/2 trước (công thức Doanh số/Số Bill/
"qua thẻ"/"TOTAL = bán lẻ, loại hẳn bán buôn", VIEW `V_HCRC_DOANHTHU_THE_CHINHANH`,
domain `doanhthu_the_chinhanh`) — file này CHỈ nêu điểm KHÁC.

## 1. Khác gì "Báo cáo kinh doanh theo tuần"

**Cửa hàng đã đóng cửa (bản 14.71)**: khai ở etl-admin "Cửa hàng đóng cửa" theo mã kho. Mặc định không tính. Chọn ô "Gồm cửa
hàng đã đóng cửa" ở bộ lọc thì tính. Báo cáo hiện thêm nhóm "CỬA HÀNG ĐÃ ĐÓNG CỬA" và cộng vào tổng. Xem quy tắc đầy đủ ở `bc-doanh-thu-tong-hop-hcrc.md`, mục 1 "Cửa hàng đã đóng cửa".

**Mã kho chưa khai (bản 14.97)**: mã kho có doanh thu trong tuần đang xem (W) mà chưa khai ở etl-admin, trang "Ánh xạ Điểm - STK_ID" thì không thuộc siêu thị nào nên không vào báo cáo.
Trên web hiện câu nhắc màu vàng ghi mã kho và số tiền, khai mã kho vào đúng Mã Điểm là hết. Xem thêm `bc-doanhthu-mtd-ke-hoach.md` mục 1.


- **KHÔNG có MTD/MTD-1**, thay bằng **LFL** = tổng Số Bill, Doanh số của **đúng các ngày đang xem (W), lùi 1 năm** (người dùng chốt 25/12/2026, bản 14.99, quy tắc A13). Ví dụ
  xem 01/01/2026 đến 17/02/2026 thì LFL là 01/01/2025 đến 17/02/2025; xem tuần 11/01 đến 17/01/2026 thì LFL là 11/01 đến 17/01/2025. Ngày 29/02 thì năm trước lấy 28/02. Khoảng ngày của LFL
  ghi ngay ở dòng thời gian của báo cáo.
  Trước bản 14.99, LFL là trung bình 1 tuần của cả tháng cùng kỳ năm trước (theo file mẫu MKT): chọn 48 ngày vẫn so với 1 tuần nên "Tỷ lệ W/LFL" ra hơn 600%. Số LFL của báo cáo tuần xuất
  trước bản này vì vậy khác bây giờ một chút.
- **LFL trống hoặc bằng 0**: siêu thị chưa mở cùng kỳ năm trước, hoặc đã đổi mã kho nên không so được với kho cũ.
- **AOV LFL** = Doanh số LFL ÷ Số Bill LFL.
- **2 loại Tỷ lệ**: "Tỷ lệ W/W-1" (như báo cáo kia) và **"Tỷ lệ W/LFL"**
  = (W − LFL) ÷ LFL × 100, so với cùng kỳ năm trước. LFL bằng 0 thì để trống.
- **Thứ tự nhóm/cột** theo đúng file mẫu: Bill tổng → Bill qua thẻ Elite
  → AOV tổng → AOV qua thẻ Elite → Doanh số tổng → Doanh số qua thẻ (mỗi
  nhóm 5 cột: W, W-1, LFL, Tỷ lệ W/W-1, Tỷ lệ W/LFL).
- **Cột định danh dòng**: TT, Mã CH (= mã kho MaStkMoi), Mã điểm, Hình
  thức (Mart/Mini Mart), Tên CH — **Mã CH đứng TRƯỚC Mã điểm** (khác
  thứ tự MĐ-trước-MK của "Báo cáo kinh doanh theo tuần").
- Vẫn nhóm theo Hình thức (I. CHUỖI MART/II. CHUỖI MINIMART) + dòng
  "TỔNG <nhóm>"/"Tổng cộng" — giống báo cáo kia. **KHÔNG hiện mã Điểm
  `LoaiChuoi = 'KHO'`** (bản 11.27 — GIỐNG HỆT "Báo cáo kinh doanh theo
  tuần", xem `bc-kinh-doanh-theo-tuan.md` mục 1).
- **KHÔNG dùng** cột Miền/Vùng QL (file mẫu báo cáo này không có 2 cột
  đó — chỉ "Báo cáo kinh doanh theo tuần" dùng).
- **Bộ lọc "Từ ngày - Đến ngày" (`customRange`, bản 11.25, tuỳ chọn)** —
  GIỐNG HỆT cơ chế của "Báo cáo kinh doanh theo tuần" (xem
  `bc-kinh-doanh-theo-tuan.md` mục 1, đoạn "Từ ngày - Đến ngày") — điền đủ
  2 ô thì "W" đổi thành tổng cộng dồn khoảng đã chọn, "W-1" = khoảng liền
  trước cùng số ngày. "LFL" là đúng khoảng đó của năm trước (bản 14.99).
- **Bộ lọc "So sánh tuỳ chỉnh" (bản 12.46, tuỳ chọn, field `comparisonRange`
  — KHÁC field `customRange` ở trên, 2 cơ chế độc lập không liên quan
  nhau)** — để trống thì chạy đúng như mô tả ở trên. Điền thêm 1 khoảng
  ngày tự do vào đây → báo cáo thêm 2 cột mới "Doanh số kỳ so sánh"/"%
  so kỳ so sánh" (chỉ áp dụng Doanh số, không nhân bản cho Số Bill/AOV),
  đặt cạnh nhóm cột so sánh cố định — dùng khi MKT muốn so với 1 khoảng
  ngày bất kỳ khác ngoài W-1/LFL cố định.

Ghi chú "(không bao gồm 07 Siêu thị chuyển đổi sang FujiMart)" trong file
mẫu — KHÔNG cần xử lý riêng: siêu thị đã chuyển đổi/ngừng dùng DSMART16
tự nhiên không còn dữ liệu mới, tự "biến mất" khỏi số liệu.

**Đơn đã huỷ (bản 14.93)**: hoá đơn đã huỷ trên DSMART thì không tính, kể cả huỷ sau khi đã lên báo cáo. Huỷ trong hôm nay hoặc hôm qua thì hết trên báo cáo sau khoảng 15 đến 30 phút, ngày
cũ hơn trong tháng thì trễ nhất sáng hôm sau. Siêu thị bị huỷ hết hoá đơn
của 1 ngày thì chờ khoảng 24 giờ. Chi tiết: `hướng_dẫn_báo_cáo.md` mục 16.3.

**2 nhóm cột "Giá trị hoá đơn" theo khoảng tiền** (bản 11.47; ghi đủ công thức ở bản 14.98). Nhóm 1 là mọi hoá đơn bán lẻ, nhóm 2 chỉ gồm hoá đơn có thẻ BRG Elite/app BRGMart. Chỉ có
kỳ đang xem (W), không có W-1 và LFL.

- **Giá trị 1 hoá đơn** = tổng tiền hàng + phụ thu + VAT của mọi dòng cùng số hoá đơn (`AMOUNT + SURPLUS + VAT_AMT`), cùng cách với Doanh số. Chỉ lấy hoá đơn bán lẻ (mã 221), không lấy hoá
  đơn trả hàng (222), không lấy hoá đơn đã huỷ.
- **SL** = số hoá đơn rơi vào khoảng. **GT** = tổng giá trị của các hoá đơn đó.
- **14 khoảng không chồng nhau**, cận dưới là cận trên của cột liền trước: dưới 50.000; từ 50.000 đến dưới 100.000; rồi tới 150.000; 200.000; 250.000; 300.000; 350.000; 400.000; 500.000;
  1.000.000; 1.500.000; 2.000.000; 3.000.000; cột cuối là từ 3.000.000 trở lên. Ví dụ cột "HĐ <100.000đ" không gồm hoá đơn dưới 50.000đ.
- Cộng 14 cột SL ra số hoá đơn bán, thường lớn hơn "Bill tổng" một chút vì "Bill tổng" có trừ hoá đơn trả hàng.
- **Xem ngày cũ (bản 14.98)**: có số từ tháng 01/2025. Trước bản này 2 nhóm cột ra 0 khi xem các tháng trước 11/2026. Ngày nào chưa có số thì dòng thời gian của báo cáo ghi "thiếu ... ngày"
  hoặc "chưa có số của khoảng ngày này" và ô để trống, không phải là không có hoá đơn. Quản trị lấy bù theo mục 3, bước 5.

## 1b. Sheet "Biểu đồ" khi "Xuất Excel" (bản 11.26)

**Theo yêu cầu người dùng** (phát hiện qua đối chiếu lại file mẫu gốc —
"Form báo cáo hàng tuần thứ 6.xlsx" có 1 sheet "Biểu đồ" RIÊNG, tách
khỏi sheet "Báo cáo", với 4 biểu đồ cột minh hoạ). File `.xlsx` tải về
từ nút "Xuất Excel" của báo cáo này giờ có THÊM 1 sheet "Biểu đồ" ngay
sau sheet dữ liệu, chứa **3 ẢNH TĨNH** (không phải biểu đồ Excel "sống"
— không sửa lại được trong Excel như biểu đồ gốc, do thư viện xuất Excel
dùng (`exceljs`) không hỗ trợ tạo chart Excel thật):

1. **"Biểu đồ tổng số Bill"** — 2 nhóm cột Mart/Mini Mart, mỗi nhóm 3
   cột Cùng kỳ năm trước (LFL)/Tuần trước/Tuần này — lấy
   ĐÚNG số ở dòng "TỔNG Mart"/"TỔNG Mini Mart" của sheet dữ liệu.
2. **"Biểu đồ AOV — Chuỗi Mart"** — 2 nhóm cột AOV tổng/AOV qua thẻ,
   cùng 3 cột LFL/Tuần trước/Tuần này, từ dòng "TỔNG Mart".
3. **"Biểu đồ AOV — Chuỗi Mini Mart"** — tương tự, từ dòng "TỔNG Mini
   Mart".

**KHÔNG làm biểu đồ thứ 4 của file mẫu** ("Thực trạng sử dụng thẻ" — Số
lần TB thẻ active/tháng, Số lần KH sử dụng thẻ, Tỷ lệ) — xác nhận với
người dùng: dữ liệu này đến từ 1 file Excel KHÁC ("Data tổng hợp.xlsx",
liên kết ngoài trong file mẫu gốc), nhóm MKT tự tổng hợp tay, KHÔNG có
trong DSMART16/hệ thống báo cáo này. Nếu sau này xác nhận được nguồn dữ
liệu thật (vd đồng bộ được từ app Elite/CRM), có thể bổ sung thêm 1 ảnh
nữa ở `lib/khachHangTuanRunner.js:buildChartImages()`.

Kỹ thuật: vẽ TRỰC TIẾP bằng `@napi-rs/canvas` (Canvas 2D, build sẵn theo
nền tảng, KHÔNG cần công cụ build hệ thống như gói `canvas` cũ) — xem
`lib/chartImage.js`. Font tiếng Việt TÁI DÙNG font đã có sẵn cho xuất PDF
(`@openfonts/inter_vietnamese`), KHÔNG phụ thuộc font cài trên server.

**Màu + thứ tự cột (bản 11.35, sửa lỗi THẬT — đối chiếu ảnh mẫu người
dùng gửi)** — `lib/chartImage.js:SERIES_COLORS` trước đây dùng màu KHÔNG
khớp quy ước ảnh mẫu, đã sửa đúng: **LFL = xanh lá, Tuần này (W) = cam,
Tuần trước (W-1) = xanh dương**. Đồng thời sửa thứ tự vẽ cột ở
`buildChartImages()` (mảng `seriesDef`, trước đây vẽ `[lfl, w1, w]` —
SAI thứ tự "Tuần trước" vẽ trước "Tuần này") thành đúng `[lfl, w, w1]`.

**Khoảng ngày W/W-1 (bản 11.35, theo yêu cầu người dùng)** — cả khi xem
trên web VÀ xuất Excel/PDF, báo cáo hiện thêm 1 dòng `periodLabel` ngay
dưới tiêu đề, ghi rõ "Tuần này (W): <từ ngày> – <đến ngày> · Tuần trước
(W-1): <từ ngày> – <đến ngày>" — khớp đúng cách tính W/W-1 đã có (mục 1),
kể cả khi chọn "khoảng ngày cộng dồn" (`customRange`) thay vì 1 ngày
neo.

## 2. Nguồn dữ liệu

Y HỆT "Báo cáo kinh doanh theo tuần" — xem `bc-kinh-doanh-theo-tuan.md`
mục 2, cho 6 nhóm Bill/AOV/Doanh số.

2 nhóm "Giá trị hoá đơn" dùng nguồn riêng, domain `hoadon_khoanggia_chinhanh`:

| Phần | VIEW | File tạo VIEW | Cách lấy |
|---|---|---|---|
| Tháng đang mở | `V_HCRC_HOADON_KHOANGGIA_CHINHANH`, CSDL `DSMART16`, 172.16.70.20 | `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Hoá đơn theo khoảng giá trị (Script A, DSMART16).sql` | Job "Hoá đơn theo khoảng giá trị - Live (DSMART16)", 15 phút 1 lần. Tháng đóng sổ rồi thì số vẫn được giữ |
| Tháng đã đóng trước khi có job (bản 14.98) | `V_HCRC_HOADON_KHOANGGIA_CHINHANH_LICHSU`, CSDL `DSMART16_EOM`, 172.16.70.20 | `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Hoá đơn theo khoảng giá trị Lịch sử (DSMART16_EOM).sql` | Lệnh chạy 1 lần `etl/scripts/backfillHoaDonKhoangGiaHistory.js` |

## 3. Các bước triển khai

1. Đã làm xong bước 1-2 ở `bc-kinh-doanh-theo-tuan.md` (VIEW + job đồng
   bộ domain `doanhthu_the_chinhanh`). Riêng 2 nhóm "Giá trị hoá đơn": tạo VIEW
   trên `DSMART16` theo bảng ở mục 2, rồi `cd etl && node scripts/seedHoaDonKhoangGiaSync.js`.
2. **(bản 11.26) `cd rp-server && npm install`** — thêm gói mới
   `@napi-rs/canvas` (vẽ sheet "Biểu đồ" khi "Xuất Excel", xem mục 1b) —
   BẮT BUỘC chạy lại `npm install` trước khi `pm2 restart rp-server`,
   nếu không báo cáo khác vẫn chạy bình thường nhưng "Xuất Excel" của
   ĐÚNG báo cáo này sẽ lỗi (thiếu module).
3. **Tạo báo cáo** — `node rp-server/scripts/seedKhachHangTuanReport.js`
   (đưa vào menu `reports-adhoc` = "Báo cáo MKT").
4. **Gán quyền xem** — Hệ thống → Phân quyền, gán quyền cho
   `bc-khach-hang-theo-tuan` (mặc định KHÔNG ai xem được).
5. **Lấy bù "Giá trị hoá đơn" của các tháng đã đóng (bản 14.98, chạy 1 lần)** — chạy file VIEW trên
   `DSMART16_EOM` ở mục 2, rồi `cd etl && node scripts/backfillHoaDonKhoangGiaHistory.js --confirm`
   (từ 01/2025; lấy xa hơn thì thêm `--tu-thang=2024-01`). Không xoá gì, chạy lại được. Job Live từng
   dừng nhiều ngày cuối 1 tháng thì sau mùng 10 tháng sau chạy lại cả 2 lệnh để bù tháng đó.

## 4. Cách kiểm tra sau khi triển khai

Mở báo cáo "Báo cáo khách hàng theo tuần" (menu "Báo cáo MKT") — chọn 1
ngày đã có dữ liệu, đối chiếu Bill/AOV/Doanh số (TOTAL + qua thẻ) của 1-2
siêu thị với số liệu đội MKT đang tự tổng hợp tay. Lưu ý LFL chỉ CÓ SỐ
nếu domain đã có dữ liệu Lịch sử (DSMART16_EOM) của đúng các ngày đó
năm trước — nếu LFL luôn trống, kiểm tra lại job "...- Lịch sử
(DSMART16_EOM)" đã tạo/chạy xong chưa (xem `bc-kinh-doanh-theo-tuan.md`
mục 3, bước 1 — cần `--with-history`).

Bấm "Xuất Excel", mở file tải về — phải thấy ĐỦ 2 sheet ("Báo cáo" +
"Biểu đồ"), sheet "Biểu đồ" có 3 ảnh biểu đồ cột hiện ĐÚNG số khớp dòng
"TỔNG Mart"/"TỔNG Mini Mart" ở sheet "Báo cáo", chữ tiếng Việt hiển thị
đúng (không ô vuông/dấu hỏi — nếu lỗi font, kiểm tra lại bước 2 ở mục 3
đã `npm install` đủ gói `@napi-rs/canvas` chưa).

## Bản 12.46 — Bộ lọc "So sánh tuỳ chỉnh" (theo yêu cầu người dùng)

Ý nghĩa nghiệp vụ xem mục 1. Kỹ thuật: tô màu đậm hơn 1 chút, thêm dòng
giải thích vào `periodLabel`. Hạ tầng dùng chung ở
`rp-server/lib/customComparisonHelper.js` (áp dụng đồng thời cho 8 báo
cáo khác có so sánh kỳ cố định — xem VERSION.md bản 12.46).
