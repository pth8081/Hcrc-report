# Báo cáo `bc-doanhthu-nganhhang-mtd` — "Doanh thu ngành hàng theo MTD" (nhóm Báo cáo vận hành)

Tài liệu triển khai riêng cho báo cáo MỚI (bản 11.72, theo yêu cầu người
dùng — "Thêm phần báo cáo doanh thu ngành hàng theo TMD của vận hành").
**MIRROR CẤU TRÚC** báo cáo "Theo dõi doanh thu MTD theo kế hoạch"
(`bc-doanhthu-mtd-all`, xem `bc-doanhthu-mtd-ke-hoach.md` — ĐỌC file đó
TRƯỚC để hiểu bối cảnh/công thức MTD/so M-1/Y-1 đầy đủ, tài liệu này chỉ
nêu ĐIỂM KHÁC), **CHỈ ĐỔI TRỤC** từ SIÊU THỊ sang NGÀNH HÀNG.

## 1. Báo cáo này làm gì

Tài khoản chỉ được cấp vài siêu thị thì Thực đạt và Chỉ tiêu chỉ tính các siêu thị đó (bản 14.97, `hướng_dẫn_báo_cáo.md` mục 16.5).

**Cửa hàng đã đóng cửa (bản 14.71)**: khai ở etl-admin "Cửa hàng đóng cửa" theo mã kho. Mặc định không tính. Chọn ô "Gồm cửa
hàng đã đóng cửa" ở bộ lọc thì tính. Mỗi dòng là 1 ngành hàng nên doanh thu cửa hàng đã đóng cộng thẳng vào từng ngành, dưới dòng tổng có dòng
"Trong đó: cửa hàng đã đóng cửa", chỉ gồm các ngành hàng đang hiện. Xem quy tắc đầy đủ ở `bc-doanh-thu-tong-hop-hcrc.md`, mục 1 "Cửa hàng đã đóng cửa".


So doanh thu **MTD** (tích lũy từ đầu tháng tới ngày đang xem) với **Chỉ
tiêu tháng** — mỗi dòng là **1 NGÀNH HÀNG** (CỘNG DỒN qua MỌI siêu thị),
thay vì 1 dòng/siêu thị như báo cáo gốc. 1 dòng tổng hợp **"Tổng toàn
ngành hàng"** (= tổng mọi ngành hàng) Ở CUỐI bảng (bản 11.72 ban đầu đặt
ĐẦU bảng, bản 12.16 đổi xuống CUỐI theo yêu cầu người dùng — xem
VERSION.md bản 12.16).

**Ngành hàng nào được hiện (bản 14.73, người dùng chốt 23/12/2026)**: có Thực đạt hoặc Chỉ tiêu trong kỳ, **hoặc** có doanh thu
ở tháng trước (M-1), cùng kỳ năm trước (Y-1), hay khoảng "So sánh tuỳ chỉnh" đang chọn. Ngành hàng chỉ có số ở kỳ so sánh thì
các cột kỳ này và cột % để trống, nghĩa là kỳ này ngành đó không bán, không phải lỗi. Nhờ vậy "Tổng toàn ngành hàng" ở cột
tháng trước, năm trước cộng đủ mọi ngành. Trước bản 14.73 các ngành này bị ẩn nên 2 tổng đó thiếu và % tăng trưởng cao hơn thật.

**KHÁC báo cáo gốc** (xem `bc-doanhthu-mtd-ke-hoach.md` mục 1 cho đầy đủ ý
nghĩa từng cột còn lại — Chỉ tiêu/Thực đạt/% hoàn thành/GAP 80%/Ước thực
hiện cuối tháng/so M-1-Y-1):
- **KHÔNG có NSO/LFL** — khái niệm phân loại SIÊU THỊ, không áp dụng cho
  trục ngành hàng.
- **KHÔNG có "Bill"** — số giao dịch (domain `giaodich_chinhanh`) không có
  Dimension ngành hàng (1 giao dịch có thể gồm NHIỀU ngành hàng khác
  nhau), không tách được theo ngành hàng.
- **KHÔNG có CTTV/Horeca/Khách buôn** — 3 thành phần B2B riêng của báo cáo
  theo siêu thị (đối chiếu file mẫu gốc "0_Thực đạt MTD..."), không có
  khái niệm tương đương theo ngành hàng — báo lại nếu sau này cần.
- **"Chỉ tiêu" CHỈ CÓ 2 ô nhập: Bán lẻ/Bán buôn** (THEO YÊU CẦU NGƯỜI DÙNG,
  xác nhận qua AskUserQuestion bản 11.72) — "Tổng" KHÔNG nhập tay riêng,
  LUÔN tự cộng = Bán lẻ + Bán buôn (KHÁC báo cáo gốc có `ChiTieuDoanhThu`
  — Chỉ tiêu Tổng — nhập tay riêng, Bán lẻ/B2B chỉ là chi tiết tuỳ chọn).
- **"Thực đạt — Tổng" = Bán lẻ + Bán buôn tự cộng** (KHÁC báo cáo gốc lấy
  "Tổng" làm số GỐC từ domain `doanhthu_chinhanh` riêng) — domain đó khoá
  BU_ID/mã Điểm, KHÔNG có Dimension ngành hàng nên không dùng được ở đây;
  domain `doanhthu_nganhhang` (CÓ ngành hàng) là nguồn DUY NHẤT.
- **Chỉ tiêu nhập THEO TỪNG SIÊU THỊ + ngành hàng** (KHÔNG phải company-
  wide như domain `sales-targets-nganhhang-dt` — xác nhận qua
  AskUserQuestion bản 11.72: "theo siêu thị thôi nhé") — report CỘNG DỒN
  mọi siêu thị đã nhập chỉ tiêu về 1 dòng/ngành hàng khi hiển thị.

**Cột "Chỉ tiêu" lấy từ đâu (dành cho người xem báo cáo, không rành
kỹ thuật)** — số Chỉ tiêu KHÔNG tự tính được, do con người tự nhập mỗi
tháng tại etl-admin → **"Chỉ tiêu Doanh thu ngành hàng theo MTD"** (xem
mục 2b bên dưới để biết đúng cột cần điền). Nếu 1 ngành hàng/tháng hiện
"—" ở cột Chỉ tiêu/"% hoàn thành"/"GAP" — nghĩa là **CHƯA ai nhập Chỉ
tiêu cho ĐÚNG siêu thị + ngành hàng đó**, KHÔNG phải lỗi báo cáo. Liên hệ
người lập kế hoạch để nhập bổ sung, không cần báo IT/Dev.

**Bộ lọc tuỳ chọn "So sánh tuỳ chỉnh"** (bản 12.46) — ngoài 2 cột so sánh
cố định "(M-1)"/"(Y-1)", có thể chọn THÊM 1 khoảng ngày tự do bất kỳ
(không cần bằng độ dài khoảng MTD đang xem) để báo cáo tính thêm 2 cột
"Thực đạt kỳ so sánh"/"% so kỳ so sánh" — để trống thì báo cáo chạy đúng
như mặc định, không đổi gì. Xem đầy đủ ở phần "Bản 12.46" cuối file này.

**Không tính Kho (bản 14.67)**: mã kho thuộc Điểm có Loại chuỗi = `KHO` ở "Ánh xạ Điểm - STK_ID" bị loại khỏi Thực đạt, tháng trước (M-1), cùng kỳ năm trước (Y-1), khoảng so sánh tuỳ chọn và dòng Tổng. Chỉ tiêu nhập cho Kho cũng không cộng.
Loại cả mã kho cũ lẫn mới (`MaStkCu`, `MaStkMoi`). Mã kho chưa khai ánh xạ thì vẫn giữ nguyên như trước.

## 2. Nguồn dữ liệu

### 2a. "Thực đạt" (Bán lẻ/Bán buôn/Tổng) + so (M-1)/(Y-1) — domain ĐÃ CÓ `doanhthu_nganhhang`

CÙNG domain đang phục vụ `bc-doanhthu-mtd-all` mục 2b (xem
`bc-doanhthu-mtd-ke-hoach.md`) — KHÔNG cần VIEW/job mới. 1 dòng/siêu thị/
NGÀNH HÀNG/ngày, measure `DoanhThuBanLe`/`DoanhThuBanBuon` — CỘNG DỒN theo
`DEPT_ID` (bỏ `STK_ID`, NGƯỢC chiều cộng dồn của báo cáo gốc).

### 2b. "Chỉ tiêu" + "Ước thực hiện cuối tháng" — domain MỚI `sales-targets-doanhthu-nganhhang-mtd`

1 dòng/siêu thị/ngành hàng/tháng, nhập qua etl-admin trang **"Chỉ tiêu
Doanh thu ngành hàng theo MTD"** (`/sales-targets-doanhthu-nganhhang-mtd`,
mount ở `etl/server.js`, dùng lại NGUYÊN component `SalesTargetsPage.jsx`
+ cơ chế "generic shape" đã có ở
`etl/lib/salesTargetsImport.js:parseGenericShape()` — **KHÔNG viết code
import mới**, cơ chế này ĐÃ SẴN hỗ trợ 3 cột khoá `MaSieuThi`+`Thang`+
`MaNganhHang` từ trước — `EntityCode` ghép = `"<MaSieuThi>_<MaNganhHang>"`,
đồng thời ghi NGUYÊN `MaSieuThi`/`MaNganhHang` vào `TargetsJson` để report
đọc thẳng `target.MaNganhHang`, không cần tự tách chuỗi EntityCode).

File Excel nhập cần ĐỦ 3 cột khoá + cột chỉ tiêu:

| Tên cột trong Excel | Field đọc trong code | Bắt buộc? |
|---|---|---|
| `MaSieuThi` | — (chỉ dùng ghép EntityCode) | BẮT BUỘC |
| `Thang` | — (dạng `YYYY-MM`) | BẮT BUỘC |
| `MaNganhHang` | `target.MaNganhHang` | BẮT BUỘC (thiếu = dòng đó bị BỎ QUA khi tính báo cáo, không đoán bừa) |
| `ChiTieuBanLe` | `target.ChiTieuBanLe` | TUỲ CHỌN (không có thì "Chỉ tiêu"/%/GAP của ngành hàng đó hiện "—") |
| `ChiTieuBanBuon` | `target.ChiTieuBanBuon` | TUỲ CHỌN |
| `UocThucHienBanLe` | `target.UocThucHienBanLe` | TUỲ CHỌN |
| `UocThucHienBanBuon` | `target.UocThucHienBanBuon` | TUỲ CHỌN |

**LƯU Ý — file mẫu CŨ (`mau-sales-targets-doanhthu-mtd.xlsx`, cột
`MaSieuThi, Thang, MaNganhHang, ChiTieuDoanhThu`, để trống `MaSieuThi`)
KHÔNG DÙNG ĐƯỢC cho domain này** — đó là mẫu "theo toàn công ty" (giống
`sales-targets-nganhhang-dt`), KHÁC domain `sales-targets-doanhthu-
nganhhang-mtd` (bắt buộc điền `MaSieuThi` + đổi `ChiTieuDoanhThu` thành 2
cột `ChiTieuBanLe`/`ChiTieuBanBuon`) — tải file mẫu MỚI ngay trên trang
etl-admin (nút "Tải file mẫu"), KHÔNG dùng lại file cũ.

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Xác nhận domain `doanhthu_nganhhang` đã chạy ổn (dùng chung báo cáo khác) — KHÔNG cần làm gì thêm nếu đã có | — |
| 2 | `git pull origin main` | IT/Dev |
| 3 | `cd etl && pm2 restart hcrc-etl` (mount route `/admin/sales-targets-doanhthu-nganhhang-mtd` mới ở `server.js`) | IT/Dev |
| 4 | `cd rp-server && pm2 restart hcrc-rp-server` (nạp `lib/doanhThuNganhHangMtdKeHoachRunner.js` + case mới trong `lib/reportRunner.js`) | IT/Dev |
| 5 | `cd rp-server && node scripts/seedDoanhThuNganhHangMtdKeHoachReport.js` — tạo báo cáo `bc-doanhthu-nganhhang-mtd` trong menu "Báo cáo vận hành" | IT/Dev |
| 6 | Vào Hệ thống → Phân quyền (rp-user), gán quyền xem `bc-doanhthu-nganhhang-mtd` cho đúng vai trò — mặc định KHÔNG ai xem được | Admin rp-user |
| 7 | Vào etl-admin → Vai trò, gán quyền SỬA menu `sales-targets-doanhthu-nganhhang-mtd` cho đúng vai trò người lập kế hoạch | Admin etl-admin |
| 8 | Vào etl-admin → "Chỉ tiêu Doanh thu ngành hàng theo MTD", tải file mẫu MỚI (KHÔNG dùng file cũ, xem mục 2b), điền Chỉ tiêu Bán lẻ/Bán buôn theo từng siêu thị + ngành hàng, upload | Người lập kế hoạch |

## 4. Cách kiểm tra sau khi triển khai xong

1. Mở báo cáo "Doanh thu ngành hàng theo MTD" — không chọn bộ lọc, phải
   thấy chi tiết từng ngành hàng, rồi 1 dòng "Tổng toàn ngành hàng" Ở
   CUỐI bảng (bản 12.16 — trước đó ở ĐẦU bảng) — số MTD (đầu tháng hiện
   tại → hôm nay).
2. Cột "Thực đạt — Bán lẻ/Bán buôn" phải tự có số NGAY (không cần nhập gì
   thêm) — nếu ra "—"/0 toàn bộ, kiểm tra lại domain `doanhthu_nganhhang`
   đã đồng bộ đủ chưa.
3. Xác nhận "Tổng toàn ngành hàng" = tổng CỘNG DỒN đúng mọi dòng ngành
   hàng bên dưới ở MỌI cột số.
4. Sau khi nhập Chỉ tiêu cho 1 vài (siêu thị, ngành hàng) — mở lại báo
   cáo, xác nhận ĐÚNG ngành hàng đó có "Chỉ tiêu"/"% hoàn thành"/"GAP 80%"
   = TỔNG chỉ tiêu đã nhập của MỌI siêu thị cho ngành hàng đó (nhập thêm 1
   siêu thị khác CÙNG ngành hàng → số phải TĂNG THÊM đúng phần mới nhập).
5. Xác nhận cột "(M-1) Thực hiện"/"% +/-" có số (so với cùng khoảng ngày
   tháng trước) và "(Y-1)" tương tự so cùng kỳ năm trước.

**Bản 11.94 — SỬA LỖI THẬT: note file mẫu Chỉ tiêu sai "để trống
MaSieuThi"** — domain này (`sales-targets-doanhthu-nganhhang-mtd`) BẮT
BUỘC điền CẢ `MaSieuThi` (mã Điểm) LẪN `MaNganhHang` (chỉ tiêu theo TỪNG
SIÊU THỊ + NGÀNH HÀNG, KHÔNG phải theo toàn công ty) — nhưng file mẫu
tải về TRƯỚC ĐÂY ghi note "để TRỐNG MaSieuThi... theo toàn công ty" (SAI,
copy nhầm từ domain "theo ngành hàng gốc/LDTD" — domain đó MỚI thật sự
"theo toàn công ty"). Phát hiện qua người dùng tải file mẫu thật, thấy
note ngược với tên domain. Đã sửa `buildGenericTemplate()` (xem
`etl/lib/salesTargetsImport.js`) — note giờ đúng "điền ĐỦ CẢ MaSieuThi
VÀ MaNganhHang".

## Bản 12.46 — Bộ lọc "So sánh tuỳ chỉnh" (theo yêu cầu người dùng)

Thêm 1 bộ lọc TUỲ CHỌN "So sánh tuỳ chỉnh (tuỳ chọn — để trống dùng mặc
định)" — KHÔNG chọn thì báo cáo chạy ĐÚNG như trước (cột "(M-1)"/"(Y-1)"
không đổi gì). CÓ chọn (điền khoảng ngày tự do, độ dài KHÔNG cần bằng
khoảng ngày MTD đang xem) → tự thêm 2 cột mới "Thực đạt kỳ so sánh"/"%
so kỳ so sánh" ĐẶT CẠNH nhóm cột so sánh cố định, tô màu xanh đậm hơn 1
chút, và thêm dòng giải thích vào periodLabel. Hạ tầng dùng chung ở
`rp-server/lib/customComparisonHelper.js` (áp dụng đồng thời cho 8 báo
cáo khác có so sánh kỳ cố định — xem VERSION.md bản 12.46) — CHƯA áp
dụng cho 4 báo cáo "Doanh thu cuối ngày" (domain nhạy cảm, làm đợt sau).

## Bản mới — Sửa lỗi THẬT "M-1 lùi lệch ngày"

**CÙNG lỗi, CÙNG cách sửa** với báo cáo "Doanh thu MTD theo kế hoạch" —
xem đầy đủ nguyên nhân/cách sửa ở `bc-doanhthu-mtd-ke-hoach.md` mục 2i
(hàm `shiftMonthISO()` ở 2 file này giống hệt nhau, copy từ cùng 1 gốc).

Tóm tắt: chọn dải ngày đủ 1 tháng (vd 01-31/12) từng ra "So tháng trước"
lấn 1 ngày sang đúng ngày đầu của kỳ đang xem khi tháng trước NGẮN HƠN
(vd tháng 11 chỉ 30 ngày) — khiến "(M-1) Thực hiện" tính dư 1 ngày, cộng
TRÙNG với M. Đã sửa ở bản đó: M-1 cùng SỐ NGÀY với khoảng đang xem.

**Bản 14.97 (người dùng chốt 25/12/2026)**: M-1 là **cùng ngày của tháng trước**: 01 đến 25/12 so với 01 đến 25/11, 01 đến 31/12 so với 01 đến 30/11. Ngày không có ở
tháng trước thì lấy ngày cuối tháng nên không lấn sang kỳ đang xem. Y-1 cũng vậy: 29/02/2028 so với 28/02/2027. Bảng ví dụ: `bc-doanhthu-mtd-ke-hoach.md` mục 1.1.
