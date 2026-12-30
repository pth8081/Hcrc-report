# Báo cáo `bc-phu-hang-core-chi-tiet`/`-recap` — "Phủ hàng Core" (nhóm Báo cáo vận hành)

Tài liệu triển khai riêng cho báo cáo mới (bản 11.34, theo yêu cầu người
dùng — báo cáo 4/4 trong 4 báo cáo "Báo cáo vận hành" mới, xem phương án
đã gửi "phuong-an-4-bao-cao-van-hanh.md" mục 1). **Người dùng xác nhận
(26/11/2026, kèm ảnh 2 tab Excel gốc): CHỈ làm đúng 2 sheet "Chi
tiết"/"Recap ST"** — KHÔNG làm sheet "So sánh" (biểu đồ xu hướng 7 tuần),
"Sheet1" (danh mục lý do lỗi đặt hàng), "Nguyên tắc tính tỷ lệ phủ" (text)
— và CHƯA làm quy trình xét duyệt ngoại lệ tuần (ST đề xuất lý do thiếu
hàng → MH duyệt "mã không tính phủ"). Đọc file này TRƯỚC khi sửa
`rp-server/lib/phuHangCoreRunner.js`,
`rp-server/scripts/seedPhuHangCoreReports.js`.

## 1. Báo cáo này làm gì

Kiểm tra mỗi siêu thị MART có đủ hàng ("phủ") cho danh mục SKU "Core" bắt
buộc phải có không. 2 sheet:

- **"Chi tiết"** (`bc-phu-hang-core-chi-tiet`) — 1 dòng/mã hàng Core ×
  siêu thị: SL bán/Doanh số kỳ W và W-1, SL tồn ước tính hiện tại, cờ "Có
  hàng" (tồn ≥ 5).
- **"Recap ST"** (`bc-phu-hang-core-recap`) — 1 dòng/siêu thị: % phủ (=
  số mã Core có hàng ÷ số mã Core quy hoạch), Doanh số Core/toàn ST (kỳ
  W-1), tỷ trọng, tăng trưởng Doanh số Core W/W-1.

**Không tính Kho (bản 14.67)**: mã kho thuộc Điểm có Loại chuỗi = `KHO` ở "Ánh xạ Điểm - STK_ID" bị loại khỏi cả 2 sheet, kể cả khi mã đó nằm trong nhóm Mart.

**Không tính cửa hàng đã đóng cửa (bản 14.97)**: mã kho khai ở trang ETL "Cửa hàng đóng cửa" bị loại từ ngày sau ngày đóng cửa, cả ở % phủ, doanh số Core và dòng Tổng cộng. Tới hết ngày đóng cửa vẫn tính bình thường. Báo cáo tồn kho không có ô chọn "Gồm cửa hàng đã đóng cửa".

**Xem lại tuần cũ thì tồn kho vẫn là của hôm nay (bản 14.97)**: chọn "Ngày neo" cũ thì SL bán, Doanh số là của tuần đó, còn "SL tồn", "Có hàng", "% phủ" luôn là số hiện tại vì hệ thống không tính lại
tồn của ngày cũ. Tiêu đề ghi rõ cả 2: "Tuần này (W): ... · Tuần trước (W-1): ... · Số liệu cập nhật đến HH:mm dd/mm/yyyy". Giờ này là giờ đọc tồn kho từ DSMART ở lượt gần nhất; quá 24 giờ thì ghi
thêm "ĐÃ QUÁ 24 GIỜ CHƯA CẬP NHẬT". "Hôm nay" tính theo giờ Việt Nam.

**⚠️ PHẠM VI "KHUNG" (bổ sung sau nếu cần)**: % phủ tính THẲNG trên số
liệu thật, KHÔNG trừ các mã có lý do chính đáng (hết hàng từ NCC, đang
chờ giao...) — quy trình xét duyệt ngoại lệ tuần của file gốc (sheet
"Chi tiết" cột 38-49 + "Sheet1") CHƯA làm.

**Vài điểm dễ hiểu nhầm khi đối chiếu số**:
- **"W"/"W-1"** = 7 NGÀY LIÊN TIẾP kết thúc đúng "Ngày neo" đã chọn ở bộ
  lọc (mặc định hôm nay) — vd neo = hôm nay thì W = 7 ngày gần nhất tính
  tới hôm nay, W-1 = 7 ngày liền trước đó. KHÔNG phải tuần dương lịch
  Thứ Hai → Chủ Nhật.
- **"SL tồn" (cột "Có hàng")** là số ƯỚC TÍNH tại thời điểm chạy báo cáo
  (= Tồn kho hôm qua − Số lượng đã bán hôm nay), KHÔNG phải đúng mốc
  "14h thứ Sáu" như quy trình gốc — không có cách lấy đúng mốc giờ đó từ
  dữ liệu đã đồng bộ. "Có hàng" = tồn ước tính ≥ **5** (ngưỡng cố định
  cho siêu thị MART).
- **"Doanh số toàn ST"** (mẫu số tính tỷ trọng ở sheet "Recap ST") ĐÃ LOẠI
  ngành Ultra Fresh ra khỏi tổng — nếu tự cộng tay doanh số TOÀN BỘ ngành
  hàng của 1 siêu thị để đối chiếu, số đó sẽ CAO HƠN cột này đúng bằng
  phần doanh số Ultra Fresh, không phải lỗi báo cáo.

## 2. Nguồn dữ liệu (TÁI DÙNG HOÀN TOÀN, không VIEW/ETL mới)

- **Danh mục Core theo TỪNG SIÊU THỊ** — `etl.CoreItemList`
  (`lib/coreItemList.js:loadCoreItemListByKho('MART')`). Phát hiện khi
  điều tra lỗi "SELECT permission denied" (26/11/2026): bảng này **ĐÃ hỗ
  trợ sẵn Core theo từng mã kho cụ thể** từ bản 9.46 — KHÔNG cần sửa
  schema (khác giả định ban đầu ở phương án gốc).
- **SL bán/Doanh số theo (kho, mã hàng), kỳ W/W-1** — domain ĐÃ CÓ
  `doanhthu_sku_nganhhang` (bản 10.41), qua hàm MỚI
  `reportFactsHelpers.js:loadSumOverRange()` (bản 11.34, generalize
  `loadSumOnDate()` cho 1 khoảng ngày + nhiều measure cùng lúc).
- **SL tồn hiện tại** — domain ĐÃ CÓ `tonkho_sku`/`banhang_sku` (dùng
  chung 3 báo cáo "hết hàng"/"Core stock=0") — công thức ước tính (xem
  mục 1) dùng lại NGUYÊN VẸN công thức đã chốt ở
  `lib/topSellingZeroStockRunner.js`.
- **"Doanh số toàn ST"** (mẫu số tỷ trọng — xem mục 1 cho ý nghĩa) — LOẠI
  ngành Ultra Fresh (`DEPT_ID='1001'`, đúng "Nguyên tắc tính tỷ lệ phủ"
  trong file mẫu) — domain ĐÃ CÓ `doanhthu_nganhhang` (nhỏ hơn nhiều
  `doanhthu_sku_nganhhang` — tránh quét domain SKU rất lớn cho số này).

**"W"/"W-1"** (ý nghĩa — xem mục 1) — implement ĐÚNG định nghĩa đã dùng ở
`lib/kinhDoanhTuanRunner.js`: `[neo-6, neo]`/`[neo-13, neo-7]`.

**Ngưỡng "có hàng"** — HARDCODE = 5, hằng số `STOCK_THRESHOLD_MART` ở
`lib/phuHangCoreRunner.js` (chưa làm UI khai báo được, sửa hằng số này
nếu cần đổi).

**Khoảng ngày W/W-1 (bản 11.35, theo yêu cầu người dùng)** — cả khi xem
trên web VÀ xuất Excel/PDF (2 sheet), báo cáo hiện thêm 1 dòng
`periodLabel` ngay dưới tiêu đề, ghi rõ khoảng ngày W/W-1 ở trên.

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Xác nhận đã upload "Danh sách hàng Core" (etl-admin) cho LoaiDiem=MART | Người phụ trách Core |
| 2 | Xác nhận 2 job `banhang_sku`/`tonkho_sku` đã chạy ổn (xem bc-ton-kho-0.md Bước 1+2) | — |
| 3 | Xác nhận domain `doanhthu_sku_nganhhang`/`doanhthu_nganhhang` đã chạy ổn — KHÔNG cần làm gì thêm nếu đã có | — |
| 4 | `cd rp-server && node scripts/seedPhuHangCoreReports.js` | IT/Dev |
| 5 | `pm2 restart rp-server` (SourceType mới) | IT/Dev |
| 6 | Gán quyền xem cả 2 ReportId (Hệ thống → Phân quyền) | Admin rp-user |

**Không có bước DBA, không cần VIEW mới.**

## 4. Kiểm tra sau khi triển khai

1. Mở "Phủ hàng Core - Chi tiết" — mỗi dòng có đủ Mã điểm/Tên kho/Mã
   hàng/Tên hàng/SL bán W-W-1/Doanh số W-W-1/SL tồn/Có hàng.
2. Mở "Phủ hàng Core - Recap ST" — % phủ hợp lý (0-100%), đối chiếu vài
   siêu thị với file Excel mẫu người dùng gửi.
3. Báo lại nếu số lệch nhiều so với file mẫu — các điểm GIẢ ĐỊNH (ngưỡng
   5, tồn ước tính thay vì đúng 14h thứ 6, doanh số kỳ W-1) có thể cần
   điều chỉnh.

## Bản 12.46 — Bộ lọc "So sánh tuỳ chỉnh" (theo yêu cầu người dùng)

Thêm 1 bộ lọc TUỲ CHỌN "So sánh tuỳ chỉnh (tuỳ chọn — để trống dùng mặc
định)" — KHÔNG chọn thì báo cáo chạy ĐÚNG như trước (cột W-1 không đổi
gì). CÓ chọn (điền khoảng ngày tự do) → tự thêm 2 cột mới "Doanh số kỳ so
sánh"/"% so kỳ so sánh" ở CẢ 2 sheet Chi tiết/Recap ST, ĐẶT CẠNH cột
W-1, tô màu xanh đậm hơn 1 chút, và thêm dòng giải thích vào periodLabel.
Hạ tầng dùng chung ở `rp-server/lib/customComparisonHelper.js` (áp dụng
đồng thời cho 8 báo cáo khác có so sánh kỳ cố định — xem VERSION.md bản
12.46).
