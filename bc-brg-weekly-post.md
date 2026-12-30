# BRG Weekly Post (1 báo cáo, 5 sheet nội bộ)

Bản 11.24, theo yêu cầu đội MKT — dựa trên file mẫu thật
"BRG_Weekly_Post_T6K1_BC1.xlsx" (10 sheet). Khác hẳn 2 báo cáo "theo
tuần" (`bc-kinh-doanh-theo-tuan`/`bc-khach-hang-theo-tuan`) — báo cáo
này theo dõi hiệu quả 1 **chiến dịch khuyến mãi cụ thể** (danh sách SKU/
giá/chỉ tiêu riêng cho từng chiến dịch), KHÔNG dùng domain
`doanhthu_the_chinhanh`.

**SỬA bản 11.26 (theo yêu cầu người dùng — "Weekly post vào 1 file chia
nhiều sheet mà bạn", sau khi thấy 5 báo cáo riêng ở bản 11.24 hiện thành
5 dòng trong menu "Báo cáo MKT" gây nhầm lẫn "sao có nhiều báo cáo thế
này?")**: GỘP 5 báo cáo/5 `ReportCatalog` riêng của bản 11.24 thành
**ĐÚNG 1 báo cáo DUY NHẤT** — `bc-brg-weekly-post` (SourceType=
`brgWeeklyPost`) — có thêm bộ lọc **"Chọn sheet"** để chuyển qua lại
giữa 5 phần, mirror đúng tinh thần "nhiều sheet trong 1 file" của file
Excel mẫu gốc. 5 ReportId cũ (`bc-brg-post-by-items`/`-by-store`/
`-rankings`/`-recap`/`-detail`) **ĐÃ BỊ XOÁ** khỏi `app.ReportCatalog`
(xem mục 3) — KHÔNG CÒN dùng được, chỉ còn lại trong lịch sử Git/nhật ký
triển khai. Logic tính của cả 5 phần GIỮ NGUYÊN 100% (vẫn 5 file
`lib/brgPost*Runner.js` riêng như cũ, không viết lại công thức) — chỉ
thêm 1 lớp điều phối mới `lib/brgWeeklyPostRunner.js` chọn đúng hàm nào
chạy theo bộ lọc `sheet`.

## 1. Báo cáo này làm gì

Tài khoản chỉ được cấp vài siêu thị thì chỉ thấy số của các siêu thị đó; chỉ tiêu của mã là phần đã chia theo trọng số cho các siêu thị đó (bản 14.97, `hướng_dẫn_báo_cáo.md` mục 16.5).

5 "sheet" (chọn qua bộ lọc **"Chọn sheet"**, gộp lại từ 10 sheet file
mẫu gốc — sheet nào chỉ là 1 cách lọc/pivot khác của CÙNG 1 bảng thì gộp
thành 1 phần, xem mục ghi chú ở từng mục dưới đây), đều lọc theo **bộ
lọc "Chiến dịch khuyến mãi"** (dùng CHUNG cho mọi sheet, đổi sheet không
mất lựa chọn chiến dịch đang xem):

1. **"Tổng hợp (Recap)"** (sheet "Recap", mặc định khi mở báo cáo) —
   Tổng quan Toàn chuỗi/Mart/Mini Mart + theo Ngành hàng: Doanh số Post,
   Kế hoạch, Xu hướng dự kiến đến cuối kỳ, Doanh số thiếu hụt.
2. **"Theo mã hàng"** (sheet "By items") — 1 dòng/SKU: giá/scope/chỉ
   tiêu (cả chuỗi) + thực tế (Số lượng/Doanh thu) + **Dự kiến** (ngoại
   suy hết kỳ) + Tồn kho/Giá trị tồn.
3. **"Theo siêu thị"** (sheet "By Store") — 1 dòng/siêu thị: tổng thực
   tế của CÁC SKU trong chiến dịch TẠI siêu thị đó + chỉ tiêu ĐÃ PHÂN BỔ
   (xem mục 2), nhóm Mart/Mini Mart + dòng Tổng. **Từ bản 11.42**: thêm
   "Số lượng Bill bán lẻ"/"Tổng doanh thu bán lẻ thực tế"/"Tỷ trọng DS
   KM/Tổng DS bán lẻ" — số liệu CẢ SIÊU THỊ (mọi mặt hàng, không riêng
   SKU khuyến mãi), xem mục ghi chú bên dưới.
4. **"Xếp hạng sản phẩm"** (GỘP 4 sheet nhỏ "Top SL"/"Top DS"/"Top KH"/
   "Vượt KH" — cùng 1 bộ cột, khác nhau ở sắp xếp/lọc) — Top 20 SL thực
   tế cao nhất, Top 20 DT thực tế cao nhất, Top 20 DT kế hoạch cao
   nhất, và danh sách SKU có **DT dự kiến** (không phải thực tế) vượt
   kế hoạch.
5. **"Chi tiết (Siêu thị x Sản phẩm)"** (GỘP 2 sheet "Từng ST.CH"/"Từng
   sản phẩm" — file mẫu dùng slicer Excel để lọc xem theo 1 chiều, ở
   đây trả thẳng toàn bộ, lọc/sắp xếp trực tiếp trên bảng web) — 1
   dòng/(siêu thị, SKU), có thể vài nghìn dòng, KHÔNG phân trang. **Từ
   bản 11.42**: thêm cột "Tình trạng tồn kho" — xem mục ghi chú bên
   dưới.

**Nút "Xuất Excel đủ 5 sheet" (bản 11.26)** — ngoài nút "Xuất Excel"
thường (chỉ xuất ĐÚNG 1 sheet đang xem), trang báo cáo có thêm nút RIÊNG
chạy lại CẢ 5 sheet (cùng chiến dịch đang chọn) rồi gộp vào 1 file
`.xlsx` có 5 tab, mirror đúng cấu trúc nhiều-sheet-trong-1-file của file
Excel mẫu gốc — xem `routes/reports.js:POST /:reportId/export-sheets`.

**Tiêu đề theo tên chiến dịch + khoảng ngày (bản 11.35, theo yêu cầu
người dùng)** — cả khi xem trên web VÀ xuất Excel/PDF (mỗi sheet), tiêu
đề hiện đúng dạng `BRG Weekly Post — <tên chiến dịch>` kèm 1 dòng khoảng
ngày chiến dịch (`<ngày bắt đầu> – <ngày kết thúc>`, lấy NGUYÊN kỳ chiến
dịch) — xem `lib/brgWeeklyPostCore.js:buildCampaignHeader()`.

**SỬA bản 11.47 (theo yêu cầu người dùng, đối chiếu file mẫu gốc có 3
dòng "Thời gian CTKM"/"Thời gian lấy số liệu"/"Tồn kho ngày" hiện NGAY
trên báo cáo)** — dòng khoảng ngày ở trên (`periodLabel`) giờ hiện ĐỦ CẢ
3 mốc, cách nhau bằng `·`:
- **Thời gian CTKM**: `<StartDate>` – `<EndDate>` (NGUYÊN kỳ chiến dịch,
  như cũ).
- **Thời gian lấy số liệu** (trước bản 16.7 ghi "Thời gian cập nhật số liệu"): `<periodFrom>` – `<periodTo>` (khoảng
  NGÀY THỰC TẾ đang dùng để tính "thực đạt"/"dự kiến" — CÓ THỂ ngắn hơn
  hẳn CTKM nếu chiến dịch mới chạy vài ngày).

  ⚠️ **SỬA bản 14.27** (theo yêu cầu người dùng — "báo cáo weekly post
  theo ngày bắt đầu và ngày kết thúc nhập theo chiến dịch giống push
  sale") — `periodFrom/periodTo` giờ LUÔN = `[StartDate, MIN(hôm nay,
  EndDate)]`, mirror ĐÚNG Push Sale. Đã **BỎ HẲN** ô "Cập nhật số liệu
  tới ngày" (etl-admin, trước đây có thể ghi đè `periodTo` sang 1 ngày
  BẤT KỲ) — chính ô này gây ra sự cố thật: chiến dịch "K02T12Y26 Happy
  New Year 2027" đặt "Cập nhật số liệu tới" = 12/12/2026, SỚM HƠN "Bắt
  đầu CTKM" = 16/12/2026, khiến `[periodFrom, periodTo]` = [16/12, 12/12]
  RỖNG (đầu > cuối) → "Doanh số/Số lượng thực tế" LUÔN ra 0 không rõ lý
  do (xem dòng "Thời gian lấy số liệu" trên chính báo cáo — nếu
  thấy 2 mốc này NGƯỢC THỨ TỰ nhau là dấu hiệu lỗi dữ liệu campaign,
  KHÔNG phải lỗi code). Không còn ô nào để giới hạn ngày khác ngoài
  Ngày bắt đầu/Kết thúc CTKM đã khai.
- **Tồn kho**: `cập nhật tới <snapshotDate>` (ngày đã đồng bộ đủ gần nhất
  của domain `tonkho_chitiet_sku`, xem `bc-ton-kho-chi-tiet.md` mục 6 —
  "chưa có dữ liệu" nếu domain rỗng hẳn).

`buildCampaignHeader()` ĐỔI THAM SỐ — nhận THẲNG `data` (kết quả đầy đủ
`loadCampaignData()`), KHÔNG CÒN CHỈ `data.campaign` như bản 11.35 — ĐÃ
SỬA cả 5 nơi gọi (`brgPostRecapRunner.js`, `brgPostByItemsRunner.js`,
`brgPostByStoreRunner.js`, `brgPostDetailRunner.js`,
`brgPostRankingsRunner.js`).

**Sửa lỗi "Toàn chuỗi" (bản 11.35)** — sheet "Tổng hợp (Recap)", dòng
"Toàn chuỗi" trước đây TÍNH SAI (gồm cả siêu thị `LoaiChuoi='KHO'`/chưa
phân loại ngoài Mart/Mini Mart) — đã sửa đúng quy tắc "Toàn chuỗi = TỔNG
Mart + Mini Mart" (xem `lib/brgPostRecapRunner.js`).

### Công thức cốt lõi (dùng chung mọi báo cáo trên)

- **Dự kiến** = Thực tế × (tổng số ngày kỳ CTKM ÷ số ngày ĐÃ QUA tính tới
  `periodTo`, = MIN(hôm nay, Ngày kết thúc CTKM) — bản 14.27, xem mục 2)
  — đã dò ngược khớp ĐÚNG số liệu mẫu thật (ví dụ hệ số 15 ngày ÷ 2 ngày
  = 7.5).
- **Giá trị tồn** = Tồn kho × Giá khuyến mại MART ÷ (1 + Thuế) — dò
  ngược khớp ĐÚNG số liệu mẫu thật (vd Bia 333: 207985 × 12000 ÷ 1.1 =
  2,268,927,272.73, khớp tuyệt đối). Cột "Thuế" PHẢI nhập dạng PHÂN SỐ
  (0.1 = 10%, KHÔNG nhập "10") lúc upload file chiến dịch — từ bản
  11.35, nhập ≥ 1 sẽ hiện cảnh báo (dòng vẫn được nhập, không chặn) vì
  rất có thể nhầm số nguyên, gây sai lệch ~9 lần công thức này.
- **Chỉ tiêu theo siêu thị** = Chỉ tiêu CẢ CHUỖI của 1 SKU × (Trọng số
  siêu thị đó ÷ tổng trọng số CÁC SIÊU THỊ CÓ ÁP DỤNG SKU đó — SKU chỉ
  áp dụng Mart thì KHÔNG chia cho Mini Mart) — xem mục 2.

  ⚠️ **SỬA LỖI THẬT (bản 14.26)** — "Áp dụng" (Mart/MiniMart/All, cột
  `ApplyScope` khai lúc nhập SKU) PHẢI giới hạn CẢ 3 cột "Số lượng/Doanh
  thu thực tế"/"Tồn kho", KHÔNG CHỈ "Chỉ tiêu theo siêu thị" — TRƯỚC ĐÂY
  `storeMatchesApplyScope()` (lúc đó còn viết trực tiếp trong
  `allocateSkuTargetToStores()`, chưa tách hàm dùng chung) CHỈ được gọi
  khi phân bổ chỉ tiêu, khiến 1 SKU khai "Áp dụng = Mart" vẫn CỘNG CẢ
  doanh số/tồn kho của Mini Mart bán được mã đó vào MỌI sheet (Mã hàng,
  Theo siêu thị, Chi tiết) — phát hiện qua đối chiếu trực tiếp file mẫu
  chiến dịch "K02T12Y26 Happy New Year 2027" (SKU + Trọng số siêu thị CHỈ
  khai mã Điểm loại MART, nhưng báo cáo vẫn hiện doanh thu Mini Mart). Đã
  sửa: `storeMatchesApplyScope()` tách thành hàm dùng CHUNG, áp dụng cho
  CẢ 4 chỗ cộng dồn (chỉ tiêu, Số lượng/Doanh thu thực tế ở
  `buildStoreRows()`/`buildDetailRows()`/`skuRows` — xem
  `lib/brgWeeklyPostCore.js:sumScopedSales()`/`sumScopedStock()`). Đã rà
  soát 2 báo cáo khác có khái niệm "Áp dụng Mart/MiniMart" tương tự
  (Forecast Post, Push Sale) — CẢ 2 đã lọc đúng từ đầu (lọc ngay trong
  câu SQL/dùng chung 1 hàm phạm vi cho cả lịch sử bán hàng lẫn chỉ tiêu),
  KHÔNG dính lỗi này, CHỈ Weekly Post bị sót.
- ⚠️ **Mục ghi chú SKU tách Mart/MiniMart (bản 14.32)** — theo yêu cầu
  người dùng 18/12/2026 ("mã hàng này cần up và áp dụng ở minimart với
  giá khác nhau... mã đã áp dụng mini mart là các siêu thị khác nhau rồi
  và mart là các siêu thị khác nhau"), đối chiếu file mẫu thật
  "mau-sku-chien-dich-km_18_12-1.xlsx": 1 mã hàng có 2 dòng trong sheet
  "Ma hang" — 1 dòng "Áp dụng"=Mart với CHỈ TIÊU RIÊNG (vd 829 cái/37
  triệu), 1 dòng "Áp dụng"=MiniMart với CHỈ TIÊU RIÊNG KHÁC (vd 44.5
  cái/2 triệu) — KHÁC hẳn khác GIÁ đơn thuần (cột `GiaKmMart`/`GiaKmMini`
  đã hỗ trợ từ trước), mà CẢ số lượng/doanh thu KẾ HOẠCH cũng khác nhau
  giữa Mart và MiniMart.

  **Không tính Kho (bản 14.67)**: mã Điểm có Loại chuỗi = `KHO` không có dòng nào ở sheet "Theo siêu thị" và "Chi tiết",
  không cộng vào "Tổng doanh thu bán lẻ thực tế", "Số lượng Bill bán lẻ", dòng Tổng cộng. Siêu thị đã khoá ở "Ánh xạ Điểm -
  STK_ID" mà còn trong sheet trọng số thì bỏ qua, chỉ tiêu chia cho các siêu thị còn lại.
  **Siêu thị thiếu trọng số (bản 14.97)**: siêu thị chưa có trọng số (hoặc bằng 0) thì kế hoạch bằng 0. Nếu cả loại chuỗi mà mã hàng áp dụng không có trọng số nào thì kế hoạch
  của mã đó mất khỏi các dòng siêu thị, Mart, Mini Mart, Toàn chuỗi, trong khi dòng ngành hàng và mã hàng vẫn đủ. Ví dụ: mã áp dụng MiniMart kế hoạch 1.000đ, chỉ khai trọng
  số cho Mart: Toàn chuỗi ghi 0, ngành hàng ghi 1.000. Hệ thống không tự chia thay, chỉ nhắc: câu nhắc màu vàng ở 3 sheet Recap, Theo siêu thị, Chi tiết và ở etl-admin,
  trang "Chiến dịch khuyến mãi", bảng "Trọng số siêu thị".

  **Quy tắc dòng trùng khi nhập file (quy tắc C4, bản 14.80, người dùng chốt 23/12/2026)** — xem
  `etl/lib/promoCampaignImport.js:buildSkuRows()` và `etl/lib/promoSkuRows.js`:
  - **Giống hệt MỌI cột** → bỏ bớt 1 dòng và báo lại. Đây là trường hợp duy nhất tự bị bỏ.
  - **Cùng mã, có chung siêu thị (cùng "Áp dụng", hoặc 1 dòng là "All") mà khác giá hay khác bất kỳ cột nào** → trang hỏi
    "Loại trừ dòng trùng?" (bản 14.81). **Đồng ý loại trừ**: trong mỗi cặp giữ dòng ghi trước, dòng đang lưu trùng với dòng được giữ cũng bị
    bỏ. **Không, nhập hết**: nhập đủ, mỗi dòng lưu riêng, có cảnh báo. File không có cột "Áp dụng" thì mã mới coi là "All".
  - Báo cáo tính mã có nhiều dòng như sau, để không cộng lặp:
    - **Chỉ tiêu** (số lượng, doanh thu kế hoạch) = tổng các dòng, doanh thu mỗi dòng tính theo giá của dòng đó. Ví dụ Mart giá
      90.000 kế hoạch 100, Mart giá 80.000 kế hoạch 50: kế hoạch của mã = 150.
    - **Số lượng bán, doanh thu, tồn kho** là của cả mã hàng, không tách được theo từng giá. Ở mỗi siêu thị chỉ tính 1 lần dù có bao
      nhiêu dòng áp dụng.
    - **Giá trị tồn** tại mỗi siêu thị = Tồn kho × **giá thấp nhất** trong các dòng áp dụng cho siêu thị đó ÷ (1 + Thuế của dòng đó).
    - Sheet "Theo mã hàng": mỗi dòng trong file là 1 dòng, số bán và tồn hiện giống nhau ở các dòng cùng phạm vi; % thực hiện = doanh
      thu của cả mã ÷ tổng kế hoạch các dòng. Dòng Tổng cộng chỉ tính mỗi mã 1 lần và ghi rõ điều này.
    - Sheet xếp hạng và "Chi tiết": mỗi mã 1 dòng (mỗi siêu thị). Giá hiện ở bảng xếp hạng là giá thấp nhất.
  - **Nhập lại file**: dòng trong file được ghép với đúng dòng đang lưu (theo giá, tên, rồi thứ tự dòng). Dòng đang lưu mà file không có
    thì giữ nguyên và được liệt kê ra; muốn bỏ thì xoá dòng đó hoặc chọn "Thay toàn bộ". File thiếu cột, không rõ sửa dòng nào thì ghép
    theo thứ tự dòng và cảnh báo. Đổi "Áp dụng" của 1 mã (từ "All" sang "Mart"...) thì dòng cũ được thay, có cảnh báo. Mã đang có cả
    dòng "All" và dòng "Mart" mà file chỉ có dòng "Mart" thì dòng "All" được giữ.
  - **Hai trường hợp vẫn phải bỏ qua mã đó và báo lại** (từ bản 14.62), vì không biết số lượng thuộc Mart hay MiniMart: mã đang có chỉ tiêu riêng
    Mart và MiniMart mà file chỉ có 1 dòng, có số lượng, không có cột "Áp dụng"; mã đang là "All" mà file tách thành Mart và MiniMart
    nhưng không có cột số lượng.
  - **CÙNG Mã 10 số + KHÁC "Áp dụng", ĐÚNG 2 phạm vi {Mart, MiniMart}** =
    KHÔNG loại trừ — **GỘP** thành 1 dòng CSDL DUY NHẤT (`ApplyScope`
    đổi thành `'All'`, giữ nguyên format file mẫu 2 dòng/mã hàng như
    người dùng yêu cầu — KHÔNG đổi khuôn cột upload), chỉ hiện **CẢNH
    BÁO** riêng (mục "cảnh báo — KHÔNG loại trừ" ở etl-admin, KHÁC hẳn
    khối "bị bỏ qua") báo đã gộp.
  - **"All" lẫn với "Mart"/"MiniMart"** cho cùng 1 mã hàng: hỏi như trên.
  - Khi GỘP, nếu "Giá bán lẻ"/"Total KM"/"Thuế"/"Note" (các cột KHÔNG
    tách riêng Mart/MiniMart) ghi KHÁC NHAU giữa dòng Mart và dòng
    MiniMart — **CHỈ giữ giá trị của dòng Mart**, dòng MiniMart bị bỏ
    qua phần này — **CẢNH BÁO RÕ** để admin tự sửa lại cho khớp (nhất là
    "Thuế", vì sai sẽ lan sang sai luôn "Giá trị tồn" của CẢ Mart lẫn
    MiniMart — xem công thức "Giá trị tồn" bên dưới). Lưu ý:
    `DoanhThuKeHoachMart`/`DoanhThuKeHoachMini` TỰ TÍNH (bản 21/12/2026,
    xem mục "Mã sản phẩm/Doanh thu kế hoạch TỰ TÍNH" phía trên) sử dụng
    ĐÚNG "Giá bán lẻ"/"Giá khuyến mại MART"/"Giá khuyến mại Mini"/"Thuế"
    đã gõ ở CHÍNH dòng đó (TRƯỚC bước gộp/cảnh báo mismatch này, tính
    cho từng dòng trong `buildSkuRows()`) — nên nếu 2 dòng ghi
    "Giá bán lẻ"/"Thuế" khác nhau, Doanh thu kế hoạch Mart/Mini VẪN tính
    ĐÚNG theo giá/Thuế RIÊNG của từng dòng đó, KHÔNG bị ảnh hưởng bởi quy
    tắc "chỉ giữ giá trị dòng Mart" ở trên — quy tắc đó CHỈ ảnh hưởng tới
    "Giá trị tồn" (tính SAU, ở báo cáo, dùng giá/Thuế ĐÃ GỘP của dòng
    CSDL cuối cùng, không phải giá/Thuế riêng từng dòng gốc).

  **Schema** (`dwh.PromoCampaignSkus`, xem `dwh/schema.sql`) — 4 cột mới
  `SoLuongKeHoachMart`/`DoanhThuKeHoachMart`/`SoLuongKeHoachMini`/
  `DoanhThuKeHoachMini` (NULL khi mã hàng KHÔNG bị tách) — cột cũ
  `SoLuongKeHoachTotal`/`DoanhThuKeHoachTotal` sau khi gộp = TỔNG Mart +
  MiniMart (dùng hiển thị "cả chuỗi" ở sheet "Ma hang" — xem thêm 4 cột
  "SL/DT kế hoạch MART/Mini (nếu tách riêng)" mới thêm vào sheet này để
  đối chiếu lại đúng 2 chỉ tiêu riêng đã nhập).

  **Phân bổ chỉ tiêu về từng siêu thị** (xem
  `lib/brgWeeklyPostCore.js:allocateSkuTargetToStores()`) — SKU bị tách
  KHÔNG gộp chung 1 pool rồi chia theo trọng số như SKU thường — chỉ
  tiêu Mart CHỈ chia cho các siêu thị Mart (theo trọng số RIÊNG trong
  đúng nhóm Mart), chỉ tiêu MiniMart CHỈ chia cho các siêu thị MiniMart —
  2 pool HOÀN TOÀN TÁCH BIỆT (qua hàm `allocateScopedPart()` gọi 2 lần).

  ⚠️ **Sửa lỗi THẬT phát hiện qua `/code-review` ngay trong bản 14.32** —
  `storeMatchesApplyScope('All', maDiem, ...)` TRƯỚC ĐÂY trả `true` cho
  MỌI mã Điểm, KỂ CẢ Kho (lỗi CŨ, có từ trước bản này — chỉ "Mart"/
  "MiniMart" tình cờ loại được Kho vì Kho không khớp 2 giá trị đó, "All"
  thì không loại gì cả) — vi phạm quy tắc CLAUDE.md "Mọi báo cáo (TRỪ
  Báo cáo tổng hợp doanh thu siêu thị) PHẢI LOẠI TRỪ Kho". Bản 14.32 GỘP
  SKU tách thành `ApplyScope='All'` khiến lỗi này DỄ GẶP HƠN HẲN (SKU
  trước đó khai riêng Mart/MiniMart không dính, gộp xong thành 'All' là
  dính ngay) — ĐÃ SỬA: `storeMatchesApplyScope()` loại Kho VÔ ĐIỀU KIỆN
  TRƯỚC mọi nhánh khác (`loaiChuoi === 'KHO'` → luôn `false`), áp dụng
  CHUNG cho cả 4 chỗ dùng hàm này (chỉ tiêu, Doanh số/Tồn kho thực tế) —
  không chỉ ảnh hưởng SKU tách, mà sửa luôn cho MỌI SKU khai thẳng
  "Áp dụng"="All" trước giờ.

  **Giá trị tồn theo đúng loại siêu thị** (xem
  `lib/brgWeeklyPostCore.js:resolveStoreValuationPrice()`, sửa ngay khi
  code-review phát hiện lỗi thật) — công thức "Giá trị tồn" ở sheet
  "Theo siêu thị"/"Chi tiết" (KHÁC sheet "Ma hang" — xem ngay dưới) dùng
  ĐÚNG giá khuyến mại theo loại chuỗi của TỪNG siêu thị: siêu thị
  MiniMart dùng `GiaKmMini` (rơi về `GiaKmMart`/`GiaBanLe` nếu mã hàng đó
  không tách giá riêng Mini), siêu thị Mart (và các trường hợp còn lại)
  vẫn dùng `GiaKmMart`/`GiaBanLe` như cũ — TRƯỚC KHI sửa, tồn kho ở
  MiniMart bị định giá NHẦM theo giá Mart cho mọi mã hàng tách Mart/Mini.
  Riêng dòng TỔNG CẢ CHUỖI ở sheet "Ma hang" (`skuRows`) **GIỮ NGUYÊN**
  dùng `GiaKmMart` (đã dò khớp ĐÚNG số liệu mẫu thật từ bản 11.24, xem
  công thức "Giá trị tồn" ở mục ngay trên) — KHÔNG đổi công thức tổng cả
  chuỗi, chỉ đổi 2 sheet tính RIÊNG theo từng siêu thị.

  ⚠️ **Hệ quả CHẤP NHẬN ĐƯỢC, cần biết trước** — với mã hàng TÁCH
  Mart/MiniMart có `GiaKmMart` KHÁC `GiaKmMini` rõ rệt: "Giá trị tồn" ở
  sheet "Ma hang" (tính CẢ CHUỖI theo `GiaKmMart`) sẽ KHÔNG khớp tuyệt
  đối với TỔNG "Giá trị tồn" cộng lại từ sheet "Theo siêu thị"/"Chi tiết"
  (tính ĐÚNG giá riêng Mart/MiniMart từng siêu thị) — CHÊNH LỆCH đúng
  bằng phần tồn kho ở MiniMart định giá theo `GiaKmMart` (sheet "Ma
  hang") so với `GiaKmMini` (2 sheet kia). KHÔNG coi đây là lỗi nếu thấy
  2 sheet ra số khác nhau ở đúng mã hàng tách này — do CHỦ Ý giữ nguyên
  công thức "Ma hang" đã dò khớp số liệu mẫu thật, không đổi để tránh
  lệch lại số liệu các mã hàng KHÔNG tách (đa số).
- **Số lượng/Doanh thu thực tế dùng ĐÚNG số BÁN LẺ** (bản 11.65, theo yêu
  cầu người dùng — "mẫu báo cáo marketing loại trừ bán buôn, chỉ bán
  lẻ") — measures `SoLuongBanLe`/`DoanhThuBanLe` của domain
  `doanhthu_sku_nganhhang` (xem `lib/brgWeeklyPostCore.js:fetchActualSales()`),
  ĐỒNG BỘ với quy ước "loại trừ bán buôn" đã áp cho 2 báo cáo "theo tuần"
  (`bc-kinh-doanh-theo-tuan`/`bc-khach-hang-theo-tuan`) — cả 3 báo cáo
  MKT giờ CÙNG quy ước bán lẻ. TRƯỚC bản 11.65, domain CHỈ tách được
  DOANH THU riêng bán lẻ (chưa tách được SỐ LƯỢNG), nên dùng tạm số GỘP
  CHUNG bán lẻ+bán buôn cho CẢ 2 cột để nhất quán đơn vị — đã thêm cột
  `SoLuongBanLe` vào VIEW nguồn (mirror cách tách `DoanhThuBanLe`) để sửa
  dứt điểm, xem "bc-doanh-thu-sku-nganhhang.md".
- **KHÔNG replicate** khối "TRỪ DS BÁN BUÔN BIA 333" (sheet Recap) —
  xác nhận qua đối chiếu số liệu đây là điều chỉnh TAY, MỘT LẦN, CHỈ
  riêng SKU "Bia 333" của ĐÚNG chiến dịch mẫu đó, không có quy tắc chung
  để tự động hoá.
- **"Tình trạng tồn kho"** (sheet "Chi tiết", bản 11.42) — công thức THẬT
  dò được từ sheet "Data chi tiết" của file mẫu gốc (người dùng gửi lại
  đúng file có công thức, trước đây chỉ có số liệu không có công thức):
  ```
  =IF(AND(OR(NH="ultra fresh",NH="NKTT UF"),(Tồn-KH/số ngày)<0),"chưa đảm bảo",
    IF(AND(NH="Fresh",(Tồn-KH*3/số ngày)<0),"chưa đảm bảo",
      IF(AND((thiếu hụt/2+Tồn)<0,OR(NH="Bánh kẹo",NH="Đồ uống",NH="Hóa mỹ phẩm",NH="Thực phẩm")),"chưa đảm bảo",0)))
  ```
  **CHỈ triển khai 2 nhánh đầu** (`computeTinhTrangTon()` ở
  `lib/brgWeeklyPostCore.js`) — Ultra Fresh/NKTT UF: Tồn < Kế hoạch ÷ số
  ngày CTKM (giao hàng 1 ngày/lần); Fresh: Tồn < Kế hoạch × 3 ÷ số ngày
  CTKM (giao hàng 3 ngày/lần) — 2 nhánh này hợp lý về đơn vị (so SỐ
  LƯỢNG với SỐ LƯỢNG). **CỐ Ý KHÔNG làm nhánh thứ 3** (Bánh kẹo/Đồ uống/
  Hóa mỹ phẩm/Thực phẩm) — công thức gốc `(DS thiếu hụt/2 + Tồn) < 0`
  cộng thẳng "DS thiếu hụt" (ĐƠN VỊ TIỀN, thường âm hàng triệu/tỷ đồng
  khi SKU chưa đạt đủ kế hoạch — chuyện bình thường giữa kỳ CTKM) với
  "Tồn" (ĐƠN VỊ SỐ LƯỢNG, chỉ vài/vài chục) — **sai thứ nguyên ngay từ
  chính file mẫu gốc**, khiến nhánh này gần như luôn ra "chưa đảm bảo"
  cho mọi SKU chưa đạt đủ kế hoạch bất kể tồn kho thật còn bao nhiêu —
  không có giá trị tham khảo thật, không replicate 1 công thức đã sai.
  4 ngành hàng này để trống ở cột "Tình trạng tồn kho".
- **3 cột doanh thu/giao dịch CẢ SIÊU THỊ** (sheet "Theo siêu thị", bản
  11.42) — "Số lượng Bill bán lẻ"/"Tổng doanh thu bán lẻ thực tế"/"Tỷ
  trọng DS KM/Tổng DS bán lẻ" — tái dùng NGUYÊN 2 domain đã có sẵn
  (`doanhthu_chinhanh`/`giaodich_chinhanh`, dùng chung với "Báo cáo tổng
  hợp doanh thu HCRC") — xem `lib/brgWeeklyPostCore.js:fetchStoreWideTotals()`.

  ⚠️ **SỬA LỖI THẬT (bản 11.46)** — 2 cột "Tổng doanh thu bán lẻ thực
  tế"/"Tỷ trọng DS KM/Tổng DS bán lẻ" ĐÃ RA 0 TOÀN BỘ từ bản 11.42 tới
  trước bản 11.46 — nguyên nhân: domain `doanhthu_chinhanh` lưu measure
  khoá `"doanhThu"` (chữ "d" THƯỜNG, xem `measureColumns` ở
  `etl/scripts/seedLdtdHcrcSync.js`), nhưng code đọc nhầm thành
  `"DoanhThu"` (chữ "D" HOA — ĐÚNG cho domain KHÁC,
  `doanhthu_sku_nganhhang`, không phải domain này) — 2 domain dùng 2
  quy ước viết hoa/thường khác nhau cho cùng khái niệm "doanh thu". Đã
  sửa đúng khoá `measures.doanhThu`.

  ⚠️ **SỬA LỖI THẬT (bản 11.68, theo yêu cầu người dùng — rà soát lại
  toàn bộ chỗ loại trừ bán buôn trong báo cáo MKT, phát hiện qua đọc trực
  tiếp 3 lần CREATE VIEW `V_HCRC_DOANHTHU_CHINHANH`/`V_HCRC_GIAODICH_CHINHANH`
  trong "báo cáo doanh thu cuối ngày.md")** — measure `doanhThu`
  (domain `doanhthu_chinhanh`) và `SoGiaoDich` (domain `giaodich_chinhanh`)
  **ĐỀU LÀ SỐ GỘP CHUNG bán lẻ (221/222) + bán buôn (211/212/232)**, dù
  tên biến/nhãn cột ở đây ghi "bán lẻ" — khác hẳn 2 domain khác trong
  cùng hệ thống (`doanhthu_the_chinhanh`/`doanhthu_sku_nganhhang`) vốn
  CHỈ tính 221/222 ngay từ VIEW nguồn. Đã THÊM 2 measure MỚI
  `doanhThuBanLe`/`SoGiaoDichBanLe` (CHỈ 221 trừ 222) vào 2 VIEW gốc —
  KHÔNG đổi 2 measure cũ `doanhThu`/`SoGiaoDich` (vẫn GỘP CHUNG như cũ,
  vì NHIỀU báo cáo KHÁC — "Báo cáo tổng hợp doanh thu HCRC", "Doanh thu
  MTD kế hoạch", "Top 5 chi nhánh"... — đang dùng ĐÚNG số gộp chung này
  cho mục đích khác, KHÔNG được đụng). `fetchStoreWideTotals()` đổi sang
  đọc `measures.doanhThuBanLe`/`measures.SoGiaoDichBanLe`.
  Từ bản 14.87 chỉ đếm bill của ngày siêu thị có doanh thu theo mã kho mới.

  **VẪN KHÔNG LÀM** "Doanh số chỉ tiêu theo kế hoạch công ty tháng..."
  (2 cột + 2 cột phụ thuộc) — số liệu phòng Vận Hành (VH) TỰ NHẬP TAY
  hàng tháng, KHÔNG nằm trong bất kỳ domain nào hệ thống đồng bộ được —
  xác nhận qua chính file mẫu gốc: 1 trong 2 cột tháng LUÔN ĐỂ TRỐNG mọi
  dòng, khiến công thức trung bình tự chia đôi SAI số liệu thật (vd
  3.971.666.223 ÷ 2 = 1.985.833.112, dù cột kia = 0) — xác nhận đây là
  lỗi/giới hạn của chính quy trình Excel gốc (VH chưa nộp đủ 2 tháng),
  không phải thiếu sót ở hệ thống này. Đây CHÍNH LÀ lý do "Trọng số phân
  bổ chỉ tiêu" của báo cáo này để admin TỰ NHẬP (xem mục 2) thay vì tự
  tính — không có nguồn hệ thống nào đáng tin cậy hơn.
- **SỬA LỖI THẬT (bản 11.42)** — 3 dòng "Tổng Mart"/"Tổng Mini Mart"/
  "Tổng cộng" ở sheet "Theo siêu thị" trước đây hiện SAI 100 LẦN ở cột
  "% Thực hiện doanh số" (vd "0.15%" thay vì "15%") — do
  `buildSubtotalRow()` tính riêng, không đi qua bước nhân 100 áp dụng cho
  dòng dữ liệu thường. Đã sửa nhân 100 ngay trong hàm đó.

## 2. Nguồn dữ liệu

**3 bảng MỚI** lưu "dữ liệu gốc" từng chiến dịch (admin tự upload qua
etl-admin → "Chiến dịch khuyến mãi (BRG Weekly Post)", KHÔNG phải file
báo cáo MKT gửi — file đó là ĐẦU RA):

- `dwh.PromoCampaigns` — 1 chiến dịch (tên, ngày bắt đầu/kết thúc, ngày
  "cập nhật số liệu tới").

  **Đóng/Mở lại chiến dịch (bản 11.40, theo câu hỏi người dùng — "đóng
  chiến dịch thì có xem báo cáo được không?")** — nút "Đóng"/"Mở lại" ở
  danh sách chiến dịch (etl-admin, route `PUT /:id/status`), đổi
  `IsActive`. **Đóng KHÔNG ẩn báo cáo** — chiến dịch đã đóng VẪN hiện
  trong dropdown "Chiến dịch khuyến mãi" của báo cáo (thêm nhãn "— Đã
  đóng"), vẫn chọn/xem/xuất bình thường — CHỈ chặn sửa tên/ngày
  (`PUT /:id`) và nhập/xoá thêm SKU/trọng số siêu thị cho tới khi mở lại
  (tránh sửa nhầm số liệu của chiến dịch đã chốt).
- `dwh.PromoCampaignSkus` — 1 dòng/SKU: giá/scope/**chỉ tiêu CẢ CHUỖI**
  (`SoLuongKeHoachTotal`/`DoanhThuKeHoachTotal`) — admin upload qua sheet
  **"Ma hang"** trong file Excel GỘP (bản 14.25 — xem "⚠️ File upload bản
  14.25" bên dưới; bấm "Tải file mẫu" ở trang "Chiến dịch khuyến mãi" để
  lấy đúng khuôn).
  **SỬA bản 11.28** (theo yêu cầu người dùng — "file mẫu với các trường
  thông tin giống như trong file excel [báo cáo MKT gốc]... để người
  dùng có thể xử lý được ngay") — tên cột trong file mẫu đổi sang tiếng
  Việt, CỐ Ý đặt GIỐNG HỆT (phần còn giữ, xem bản 21/12/2026 ngay dưới)
  các cột ĐẦU VÀO tương ứng của sheet "By items" (file báo cáo MKT gốc),
  cho quen mắt người nhập liệu — field nội bộ (DB/code) GIỮ NGUYÊN tên
  (xem `etl/lib/promoCampaignImport.js:SKU_FIELDS`), chỉ đổi NHÃN hiển
  thị trên file Excel. File mẫu có thêm sheet "Hướng dẫn" (sheet 2) nêu
  rõ KHÔNG dán 12 cột ĐẦU RA (Số lượng/Doanh thu thực tế/dự kiến, % Thực
  hiện, Tồn kho, Giá trị tồn) của sheet "By items" gốc vào đây — các cột
  đó báo cáo TỰ TÍNH, không phải thứ admin cung cấp.

  **"Mã sản phẩm"/"Doanh thu kế hoạch (cả chuỗi)" KHÔNG còn là cột cần
  NHẬP TAY (bản mới, 21/12/2026, theo yêu cầu người dùng)** — file mẫu từ
  bản này CHỈ CÒN 11 cột ĐẦU VÀO: `Mã 10 số, Tên sản phẩm, Ngành hàng,
  Giá bán lẻ, Giá khuyến mại MART, Giá khuyến mại Mini, Note, Total KM,
  Thuế, Áp dụng, Số lượng kế hoạch (cả chuỗi)`. 2 field nội bộ
  `SkuCode`/`DoanhThuKeHoachTotal` (và `DoanhThuKeHoachMart`/
  `DoanhThuKeHoachMini` khi SKU tách Mart/MiniMart, xem mục "SKU tách
  Mart/MiniMart" bên dưới) VẪN TỒN TẠI nguyên schema CSDL, nhưng từ bản
  này KHÔNG còn đọc từ ô Excel nữa — `etl/lib/promoCampaignImport.js:
  buildSkuRows()` TỰ TÍNH NGAY lúc nhập file:
  - `SkuCode` = 6 số cuối của `MaHang` (`maHang.slice(-6)`, đúng quy tắc
    `RIGHT(MaHang, 6)` đã dùng ở MỌI nơi khác trong hệ thống) — loại bỏ
    hẳn rủi ro gõ sai 6 số cuối (trước đây là 1 cột nhập tay riêng, dễ
    lệch so với "Mã 10 số" mà không báo lỗi gì, khiến tra tồn kho/Mã NCC
    SAI một cách âm thầm vì 2 cột này dùng `SkuCode` làm khoá tra cứu).
  - `DoanhThuKeHoachTotal` (và `...Mart`/`...Mini` khi tách phạm vi) =
    Số lượng kế hoạch × Giá khuyến mại ÷ (1 + Thuế) — ĐÚNG công thức/thứ
    tự ưu tiên giá của "Giá trị tồn" đã dùng (hàm
    `resolveStoreValuationPrice()` ở `lib/brgWeeklyPostCore.js`): dòng
    "Áp dụng"=MiniMart ưu tiên Giá khuyến mại Mini (rồi mới tới Giá
    khuyến mại MART, rồi Giá bán lẻ nếu cả 2 đều trống); dòng "Mart"/
    "All" ưu tiên Giá khuyến mại MART (rồi Giá bán lẻ nếu trống). SKU
    tách Mart/MiniMart (2 dòng, xem mục bên dưới) — MỖI dòng tự tính
    theo ĐÚNG giá riêng của phạm vi đó TRƯỚC khi gộp, rồi
    `DoanhThuKeHoachTotal` = tổng 2 giá trị đã tính riêng đó.
  - ⚠️ **CỐ Ý KHÁC** công thức "Giá trị tồn" CẢ CHUỖI ở sheet "Mã hàng"
    (`skuRows.giaTriTon`, dùng CỐ ĐỊNH Giá khuyến mại MART → Giá bán lẻ,
    KHÔNG BAO GIỜ nhìn tới Giá khuyến mại Mini dù dòng đó "Áp dụng"=
    MiniMart) — 2 công thức này PHỤC VỤ 2 MỤC ĐÍCH khác nhau: "Giá trị
    tồn" CẢ CHUỖI định giá TỒN KHO hiện có (không tách được theo
    Mart/MiniMart vì tồn kho không có khái niệm "tồn kho của riêng
    Mart"), còn "Doanh thu kế hoạch" LUÔN biết RÕ phạm vi của ĐÚNG dòng
    đang tính (cột "Áp dụng" của dòng đó — áp dụng cho CẢ 2 trường hợp:
    SKU tách Mart/MiniMart làm 2 dòng RIÊNG dùng `SoLuongKeHoachMart`/
    `Mini` lẫn 1 SKU khai ĐÚNG 1 dòng duy nhất "Áp dụng"=MiniMart —
    KHÔNG tách Mart — vẫn dùng Giá khuyến mại Mini cho ĐÚNG dòng đó) nên
    dùng ĐÚNG giá của phạm vi đó mới chính xác — theo xác nhận của người
    dùng ngày 21/12/2026 ("mỗi dòng dùng đúng giá của phạm vi đó"). KHÔNG
    coi đây là lỗi/thiếu nhất quán nếu thấy 2 số liệu này lệch nhau ở
    cùng 1 mã hàng có dòng/phạm vi "Áp dụng"=MiniMart có Giá khuyến mại
    Mini riêng — DÙ SKU đó có tách Mart/MiniMart hay không.
  - File CŨ (bản trước 21/12/2026) còn 2 cột này trong sheet "Ma hang"
    vẫn nhập được bình thường — 2 cột bị BỎ QUA hoàn toàn (không đọc,
    không báo lỗi thiếu cột), không gây lỗi gì khi nhập.

  **Nhập lại file (bản 14.62)**: mã đã có thì cập nhật, mã mới thì thêm, mã
  không có trong file giữ nguyên; file thiếu cột nào thì giữ giá trị cũ của
  cột đó, "Doanh thu kế hoạch" vẫn tính lại theo giá/thuế/số lượng mới nhất.
  Mã khai theo Mart/MiniMart:
  - Mã đang có chỉ tiêu Mart, file chỉ có dòng MiniMart (hoặc ngược lại) →
    chỉ tiêu đang có giữ nguyên, mã đó có cả 2 chỉ tiêu riêng, có cảnh báo.
  - Mã đang tách 2 chỉ tiêu, file không có cột "Áp dụng" (hoặc ghi "All" mà không có cột Số lượng) →
    giữ 2 chỉ tiêu số lượng riêng, chỉ sửa các cột có trong file.
  - File không có cột "Áp dụng" mà 1 mã có từ 2 dòng: 2 dòng giống hệt nhau thì dùng 1 dòng; khác nhau thì
    không biết dòng nào của Mart/MiniMart nên báo lỗi, KHÔNG nhập dòng nào của mã đó, giá trị cũ giữ nguyên.
  - File không có cột "Áp dụng" nhưng có cột Số lượng → không biết số lượng
    của phạm vi nào nên dòng đó bị bỏ qua, có báo lỗi.
  - MiniMart không có "Giá khuyến mại Mini" thì Doanh thu kế hoạch vẫn theo
    đúng loại giá đã dùng lúc nhập lần đầu (Giá khuyến mại MART hoặc Giá bán lẻ).
  Chọn "Thay toàn bộ" thì chiến dịch chỉ còn đúng các dòng trong file (có hỏi
  lại trước khi xoá, kể cả khi chỉ mất chỉ tiêu của 1 trong 2 phạm vi). Quy tắc chung: mục 16.1 của `hướng_dẫn_báo_cáo.md`.

  **"Tên sản phẩm" KHÔNG BẮT BUỘC + "Mã NCC"/"Tên NCC" TỰ ĐỘNG (bản mới,
  21/12/2026, theo yêu cầu người dùng — "Weekly Post chỉ cần điền mã
  hàng, báo cáo tự lấy tên hàng/NCC từ hệ thống")**: CỘT DUY NHẤT BẮT
  BUỘC về định danh mã hàng là "Mã 10 số" — mọi thông tin hiển thị khác
  tự tra như sau:
  - **Tên hàng** — ƯU TIÊN tên THẬT từ dimension `TenHang` của domain
    `doanhthu_sku_nganhhang`, tra qua hàm RIÊNG
    `lib/brgWeeklyPostCore.js:fetchSkuDisplayNames()` — quét lookback
    **730 ngày tính tới hôm nay** (hằng số `SKU_NAME_LOOKBACK_DAYS`, lấy
    ĐÚNG giá trị `SUPPLIER_LOOKBACK_DAYS` của `lib/supplierLookup.js` cho
    nhất quán), **ĐỘC LẬP HOÀN TOÀN với khoảng [periodFrom, periodTo] của
    chiến dịch đang xem** (CỐ Ý KHÔNG dùng khoảng hẹp đó — SỬA LỖI THẬT
    phát hiện qua review độc lập: bản đầu định tra tên NGAY TRONG
    `fetchActualSales()`, bị trói vào đúng kỳ CTKM hiện tại, khiến mã
    hàng QUEN THUỘC nhưng CHƯA kịp bán lại trong vài ngày đầu 1 CTKM mới
    hiện sai "Không có tên hàng trên hệ thống"); CHỈ fallback về giá trị
    admin tự gõ ở cột "Tên sản phẩm" khi mã hàng đó CHƯA TỪNG bán trong
    730 ngày qua (SKU thật sự mới/campaign tương lai); CẢ 2 đều trống →
    hiện "Không có tên hàng trên hệ thống". Nói cách khác: cột "Tên sản
    phẩm" trong file upload chỉ còn Ý NGHĨA DỰ PHÒNG cho mã hàng MỚI,
    không bắt buộc điền cho mã đã có doanh số thật.
  - **Mã NCC/Tên NCC** — tra qua `lib/supplierLookup.js:fetchSupplierInfoByMaHang()`
    (DÙNG CHUNG với Forecast Post/"Cảnh báo hàng tồn", xem file đó để
    biết đầy đủ nguồn `nhaphang_sku_nganhhang`/phiếu nhập cũ ở
    `don_dat_hang` (bản 16.0)/giới hạn 730 ngày/loại trừ giao dịch 317) — KHÔNG có cột tương ứng trong file upload, admin
    KHÔNG cần (và không thể) điền tay 2 cột này.
  - Áp dụng cho CẢ 3 sheet có liệt kê theo mã hàng (xem mục 1): "Theo mã
    hàng"/"By items" (mục 1.2) và "Xếp hạng sản phẩm" (mục 1.4) — thêm 2
    cột "Mã NCC"/"Tên NCC" ngay sau "Tên sản phẩm"; "Chi tiết"/"Từng
    ST.CH-Từng sản phẩm" (mục 1.5) — thêm ngay sau "Mã sản phẩm" (thứ tự
    cột của sheet này vốn đã là Tên sản phẩm → Mã sản phẩm, khác 2 sheet
    kia). Sheet "Theo siêu thị"/"Tổng hợp (Recap)" (tổng hợp theo siêu
    thị/ngành hàng, không có định danh mã hàng) KHÔNG áp dụng.

  ⚠️ **LƯU Ý NHẬP LIỆU (LỊCH SỬ, hết hiệu lực từ bản 21/12/2026) — cột
  "Mã sản phẩm" KHÔNG dùng công thức Excel** (bản 11.38, SỬA LỖI THẬT —
  người dùng từng upload file dùng `=RIGHT(A2,6)` để tự tính từ "Mã 10
  số", khiến cột "Mã hiển thị" trên etl-admin hiện literal
  `"[object Object]"` VÀ khiến Tồn kho KM/Giá trị tồn KM ở báo cáo Recap
  luôn ra 0, vì không còn khớp được mã hàng thật nào — xem
  `resolveCellValue()` ở `etl/lib/promoCampaignImport.js`). **TỪ BẢN
  21/12/2026, cột "Mã sản phẩm" KHÔNG CÒN trong file upload nữa** (xem
  mục ngay trên — hệ thống tự tính `=RIGHT(MaHang,6)` trong code, không
  còn đọc ô Excel nào cho cột này) — lưu ý này GIỮ LẠI chỉ để biết LÝ DO
  lịch sử (và `resolveCellValue()` vẫn còn dùng cho các cột khác), không
  còn áp dụng được nữa cho cột đã bị bỏ. AN TOÀN NHẤT với MỌI cột khác
  vẫn là **gõ/dán GIÁ TRỊ THẬT (Paste Special → Values), không để lại
  công thức** trong file upload.
- `dwh.PromoCampaignStoreWeights` — 1 dòng/mã Điểm: **trọng số** dùng
  để CHIA chỉ tiêu cả chuỗi của mỗi SKU về từng siêu thị — admin upload
  qua sheet **"Trong so sieu thi"** trong CÙNG file Excel GỘP ở trên (bản
  14.25), 2 cột `Mã điểm, Trọng số` (bản 11.28, đổi nhãn tiếng Việt —
  field nội bộ vẫn `MaDiem`/`StoreWeight`).

  ⚠️ **File upload bản 14.25** (theo yêu cầu người dùng — "nhập file của
  weekly post phải nhập 2 file bạn cho gộp vào nhập 1 file được không?")
  — TRƯỚC ĐÂY 2 file Excel RIÊNG (2 nút "Tải file mẫu"/"Xuất file"/"Nhập
  file" khác nhau cho SKU và Trọng số); giờ CHỈ còn **1 file Excel, 2
  sheet tên CỐ ĐỊNH "Ma hang" + "Trong so sieu thi"**, đọc/ghi qua ĐÚNG 1
  bộ nút GỘP (etl-admin → "Chiến dịch khuyến mãi" → mở chiến dịch →
  "Nhập/xuất file") — route `GET /sku-store-weights/template`,
  `GET /:id/sku-store-weights/export`, `POST /:id/sku-store-weights/import`
  ở `etl/routes/admin/promoCampaigns.js`, đọc bằng `parsePromoCampaignCombinedFile()`
  ở `etl/lib/promoCampaignImport.js` (tra sheet THEO TÊN, không theo thứ
  tự). 2 bảng CSDL KHÔNG đổi schema — chỉ gộp bước đóng gói file. Nhập
  file gộp cũng TỰ ĐỘNG kích hoạt "Tính tự động" trọng số ngay sau khi
  nhập xong (mirror đúng hành vi bản 11.45 bên dưới, dùng số ngày admin
  chọn trên chính form nhập file gộp).

  "Trọng số" KHÔNG suy ra từ `dwh.SalesTargets`/domain chỉ tiêu nào có
  sẵn trong hệ thống (file mẫu thật có cột "Doanh số chỉ tiêu theo kế
  hoạch công ty" nhìn giống vai trò "trọng số", nhưng công thức TÍNH RA
  cột đó — trung bình 2 cột "tháng 2/2026 - VH gửi"/"tháng 6/2026 - VH
  gửi" — không suy luận được đầy đủ, 1 trong 2 cột LUÔN để trống ở chính
  file mẫu gốc, xác nhận đây là số liệu NGOÀI hệ thống, VH tự nhập tay
  hàng tháng, không phải thiếu sót code).

  ⚠️ **"Tính tự động" (bản 11.44, theo yêu cầu người dùng)** — admin
  KHÔNG bắt buộc gõ tay giá trị Trọng số nữa. Nhập file "Mã điểm" như cũ
  (cột "Trọng số" điền tạm số nào cũng được, vd 1), sau đó bấm nút
  **"Tính tự động"** (etl-admin → "Chiến dịch khuyến mãi" → mở chiến
  dịch → "Trọng số siêu thị") — nhập số ngày gần nhất (mặc định 90, 1-3
  tháng là hợp lý, KHÔNG cần khớp đúng số ngày chiến dịch, xem phần
  "Lưu ý vận hành" bên dưới) — hệ thống TỰ TÍNH lại Trọng số = TỔNG
  doanh thu CẢ SIÊU THỊ (domain `doanhthu_chinhanh`, domain NHỎ — KHÔNG
  phải domain SKU lớn) trong đúng khoảng ngày đó, GHI ĐÈ mọi Trọng số
  hiện có cho TẤT CẢ mã Điểm ĐANG CÓ trong bảng. Backend:
  `computeStoreRevenueByMaDiem()` ở `etl/lib/promoCampaignImport.js`,
  route `POST /:id/store-weights/auto-calculate` ở
  `etl/routes/admin/promoCampaigns.js` — đọc `dwh.ReportFacts` qua pool
  `DWH_PROMO_IMPORTER` (SELECT-ONLY, xem `dwh/grants.sql` — cần DBA chạy
  lại script này 1 lần để cấp quyền, mirror đúng cách đã làm cho
  `dwh_target_importer`). Mã Điểm nào không có dòng doanh thu trong
  khoảng ngày đã chọn (siêu thị mới mở/chưa có dữ liệu) → Trọng số = 0
  (không nhận phân bổ chỉ tiêu cho tới lần "Tính tự động" kế tiếp).

  **Lưu ý vận hành** (đã tư vấn người dùng): nên chọn khoảng 60-90 ngày
  gần nhất — đủ dài để phản ánh ĐÚNG quy mô ổn định của từng siêu thị,
  KHÔNG cần khớp đúng số ngày của chiến dịch (Trọng số chỉ là tỉ lệ
  PHÂN BỔ tĩnh, không phụ thuộc ngày bắt đầu/kết thúc CTKM). Nếu sau
  này cần thay đổi tiêu chí (vd theo doanh thu CHỈ đúng ngành hàng đang
  khuyến mãi thay vì CẢ siêu thị), sửa `computeStoreRevenueByMaDiem()`,
  không đụng tới `allocateSkuTargetToStores()` (lib/brgWeeklyPostCore.js,
  bên rp-server — chỉ ĐỌC lại Trọng số đã lưu, không quan tâm Trọng số
  đó tính thủ công hay tự động).

**Số liệu THỰC TẾ — tái dùng NGUYÊN domain đã có sẵn, KHÔNG tạo ETL
mới**:
- Bán hàng: `doanhthu_sku_nganhhang` (xem `bc-doanh-thu-sku-nganhhang.md`)
  — join theo `MaHang`.

  ⚠️ **SỬA LỖI GỐC RỄ (bản 11.49)** — "Mã 10 số" trong file chiến dịch
  (`dwh.PromoCampaignSkus.MaHang`) TRƯỚC GIỜ bị hiểu NHẦM là `SKU_ID`
  đầy đủ — đối chiếu trực tiếp `dbo.SKU_DEF` xác nhận đây THỰC RA LÀ
  `SKU_CODE` (1 cột KHÁC, chỉ TRÙNG HỢP có 10 chữ số ở phần lớn SKU);
  `SKU_ID` thật là số 12 chữ số hoàn toàn khác. Domain
  `doanhthu_sku_nganhhang` lọc `MaHang` = SKU_ID thật (12 số) — campaign
  gửi SKU_CODE (10 số) không khớp được, khiến "SL/DS thực đạt" LUÔN RA
  0 dù doanh thu thật có tồn tại — đây là nguyên nhân CHÍNH của sự cố
  "BRG Weekly Post không ra số liệu" đã điều tra qua nhiều lượt.
  `fetchActualSales()` giờ lọc CẢ 2 cột đã có sẵn index (`MaHang` VÀ
  `MaHangHienThi` = SKU_CODE), dịch ngược về đúng khoá canonical — xem
  chú thích đầy đủ ở `lib/brgWeeklyPostCore.js:fetchActualSales()`.
  KHÔNG cần đổi gì ở file nhập liệu/quy trình admin — vẫn nhập "Mã 10
  số" bình thường như cũ.
- Tồn kho: `tonkho_chitiet_sku` (xem `bc-ton-kho-chi-tiet.md`) — join
  theo `MaHangHienThi` (mã hiển thị 6 số, domain này KHÔNG có SKU_ID đầy
  đủ) — lấy snapshot ngày đồng bộ **gần nhất** (1 mốc giờ chung, mirror
  "Tồn kho: 17h00 - ngày X" trong file mẫu).

  ⚠️ **SỬA LỖI THẬT (bản 11.48)** — đối chiếu trực tiếp `dwh.ReportFacts`
  phát hiện: với 1 số SKU, cột `MaHangHienThi` lưu NGUYÊN 10 số đầy đủ
  (trùng `MaHang`) thay vì đúng 6 số, do nguồn DSMART16 (`SKU_CODE`) bị
  nhập tay trùng `SKU_ID` ở những SKU đó — KHÔNG có cách nào biết trước
  SKU nào rơi vào trường hợp này. `fetchCurrentStock()` giờ lọc
  `IN (...)` với CẢ 2 ứng viên (6 số + 10 số đầy đủ, vẫn SARGable), rồi
  chuẩn hoá khoá kết quả về đúng 6 số cuối (`.slice(-6)`) — khớp đúng dù
  SKU rơi vào trường hợp bình thường hay bất thường này.

**Mã Điểm/Siêu thị**: dịch STK_ID thô sang mã Điểm chuẩn qua
`etl.DiemStkMapping` (`lib/diemStkMapping.js`), đúng quy ước bắt buộc
CLAUDE.md — admin PHẢI khai `LoaiChuoi` (MART/MINIMART) đúng cho mọi mã
Điểm để báo cáo nhóm được, và `TenSieuThi` để hiện tên thật.

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Đảm bảo domain `doanhthu_sku_nganhhang`/`tonkho_chitiet_sku` ĐÃ chạy (xem `bc-doanh-thu-sku-nganhhang.md`/`bc-ton-kho-chi-tiet.md`) | DBA/IT |
| 2 | `node rp-db/schema.sql` (hoặc chạy lại toàn bộ schema — tạo `dwh.PromoCampaigns`/`PromoCampaignSkus`/`PromoCampaignStoreWeights` + cập nhật `CK_ReportCatalog_SourceType`) | DBA |
| 3 | `node dwh/grants.sql` trên CSDL `HCRC_DWH` (tạo tài khoản `dwh_promo_importer`, ĐỔI mật khẩu thật) | DBA |
| 4 | Thêm `DWH_PROMO_IMPORTER_SERVER/_DATABASE/_USER/_PASSWORD` vào `etl/.env` (trỏ đúng CSDL `HCRC_DWH`, tài khoản `dwh_promo_importer`) | IT/Dev |
| 5 | Vào etl-admin → "Chiến dịch khuyến mãi (BRG Weekly Post)" → Tạo 1 chiến dịch + bấm "Tải file mẫu" lấy file Excel GỘP (2 sheet "Ma hang"/"Trong so sieu thi") rồi nhập lại qua đúng 1 nút "Nhập file" (bản 14.25 — xem mục 2) | Admin MKT/etl-admin |
| 6 | Khai `LoaiChuoi`/`TenSieuThi` cho MỌI mã Điểm (etl-admin → "Ánh xạ Điểm - STK_ID") nếu chưa đủ | Admin etl-admin |
| 7 | `node rp-server/scripts/seedBrgWeeklyPostReport.js` (tạo 1 báo cáo gộp `bc-brg-weekly-post` + TỰ ĐỘNG xoá 5 báo cáo cũ `bc-brg-post-*` nếu còn — xem cảnh báo bên dưới) | IT/Dev |
| 8 | Gán quyền xem báo cáo `bc-brg-weekly-post` (Hệ thống → Phân quyền) — quyền của 5 báo cáo cũ ĐÃ MẤT theo cascade xoá ở bước 7, PHẢI gán lại | Admin rp-user |
| 9 | Kiểm tra theo mục 4 dưới đây | IT/Dev |

⚠️ **Nếu đang nâng cấp từ bản 11.24 lên 11.26** (đã từng chạy 5 script
seed cũ `seedBrgPostByItemsReport.js`/...) — bước 7 ở trên sẽ XOÁ hẳn 5
dòng `app.ReportCatalog` cũ đó (cascade xoá luôn mọi quyền đã gán cho
chúng) — không cần chạy gì thêm để dọn, script tự lo, chỉ cần làm lại
bước 8 (gán quyền MỚI cho báo cáo gộp).

⚠️ **Nếu đang nâng cấp lên bản 11.65** (thêm cột `SoLuongBanLe`, loại trừ
bán buôn khỏi "Số lượng/Doanh thu thực tế")**:
1. DBA chạy lại "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh
   thu theo Mã hàng-Ngành hàng (DSMART16 trung tâm).sql" (`CREATE OR
   ALTER`, an toàn).
2. Chạy `node etl/scripts/resyncDoanhThuSkuNganhHangWatermark.js --confirm`
   (backfill `SoLuongBanLe` cho dữ liệu lịch sử — xem
   "bc-doanh-thu-sku-nganhhang.md").
3. `pm2 restart hcrc-rp-server` (nạp lại `lib/brgWeeklyPostCore.js`).
KHÔNG cần chạy lại bước 2/3/5/6/7/8 ở trên (không đổi schema/chiến dịch/
báo cáo, chỉ đổi nguồn số liệu).

⚠️ **Nếu đang nâng cấp lên bản 11.68** (sửa lỗi thật — "Tổng doanh thu
bán lẻ thực tế"/"Số lượng Bill bán lẻ" ở sheet "Theo siêu thị" trước đó
đang lấy nhầm số GỘP CHUNG bán lẻ+bán buôn)**:
1. DBA chạy lại "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh
   thu-Giao dịch chi nhánh (Script A+B, DSMART16 + DSMART16_EOM).sql" —
   chạy **Script A** (phần đầu file, `USE DSMART16`) trên CSDL `DSMART16`
   (an toàn, `CREATE OR ALTER`, chỉ thêm cột mới).
2. DBA chạy TIẾP **Script B + khối "BẢO TRÌ LÂU DÀI"** (cập nhật lại CODE
   lưu trong `sp_HCRC_RebuildDoanhThuView`) rồi
   `EXEC dbo.sp_HCRC_RebuildDoanhThuView;` trên CSDL `DSMART16_EOM` —
   **BẮT BUỘC làm NGAY ở bước này, KHÔNG để "sau"/"đợi job Lịch sử tự gọi
   lại theo lịch"**: bước 3 dưới đây (`seedLdtdHcrcSync.js`) gọi
   `assertViewReady()` kiểm tra schema LIVE (không cache) của CẢ 4 job
   TRƯỚC KHI ghi job nào — nếu `DSMART16_EOM` chưa có 2 cột mới (vì bước
   này chưa chạy), script sẽ lỗi ngay ở job "Lịch sử" và DỪNG LẠI, khiến
   CẢ 2 job "Live" (dù VIEW trên `DSMART16` ở bước 1 đã đúng) cũng KHÔNG
   được cập nhật — bỏ qua bước này làm bước 3 không áp dụng được gì hết,
   không chỉ riêng phần EOM.
3. `cd etl && node scripts/seedLdtdHcrcSync.js` (cập nhật lại 4 job đồng
   bộ domain `doanhthu_chinhanh`/`giaodich_chinhanh`, thêm 2 measure mới
   `doanhThuBanLe`/`SoGiaoDichBanLe` vào `DimensionColumnsJson`).
4. `pm2 restart hcrc-rp-server` (nạp lại `lib/brgWeeklyPostCore.js`).

**Resync thủ công**: CHỈ 3/4 job có `RescanLookbackDays` > 0 ("Doanh thu
chi nhánh - Live": 7 ngày; cả 2 job "Lịch sử (DSMART16_EOM)": 40 ngày) —
3 job này TỰ quét lại đúng khoảng đó MỖI LẦN CHẠY (không chỉ 1 lần), 2
measure mới tự xuất hiện trong vài ngày tới mà không cần làm gì thêm.
RIÊNG job **"Giao dịch chi nhánh - Live (DSMART16)"** KHÔNG có
`RescanLookbackDays` (mặc định 0) — measure mới `SoGiaoDichBanLe` sẽ
KHÔNG tự backfill cho dữ liệu gần đây đã đồng bộ trước đó; nếu cần số
liệu "Số lượng Bill bán lẻ" đúng NGAY, chạy thêm riêng job này:
```
node etl/scripts/resyncGiaodichChinhanhLive.js --confirm
```
Nếu cần SỐ LIỆU CHIẾN DỊCH CŨ (ngoài ~40 ngày gần nhất) ngay lập tức,
chạy thêm (CHẬM, có thể mất VÀI GIỜ, tạm trống số liệu "Doanh thu tổng
hợp HCRC"/"Top 5 chi nhánh" khác trong lúc chạy — xem cảnh báo ngay
trong 2 file này):
```
node etl/scripts/resyncDoanhThuChinhanh.js --confirm
node etl/scripts/resyncGiaodichChinhanh.js --confirm
```

## 4. Cách kiểm tra sau khi triển khai

1. Mở menu "Báo cáo MKT" — CHỈ còn ĐÚNG 1 dòng "BRG Weekly Post" (không
   còn 5 dòng riêng như bản 11.24).
2. Chọn đúng chiến dịch vừa tạo ở bộ lọc "Chiến dịch khuyến mãi" — phải
   CÓ dữ liệu (không lỗi "Thiếu bộ lọc Chiến dịch khuyến mãi") ở MỌI
   lựa chọn của bộ lọc "Chọn sheet".
3. "Theo mã hàng": đối chiếu 1-2 SKU — Số lượng/Doanh thu thực tế phải
   khớp số bán hàng thật (so với `bc-doanh-thu-sku-nganhhang`, lọc đúng
   mã hàng + khoảng ngày chiến dịch), Tồn kho khớp `bc-ton-kho-chi-tiet`.
   **Từ bản 11.65**: đối chiếu đúng cột "Số lượng BÁN LẺ"/"Doanh thu BÁN
   LẺ" ở `bc-doanh-thu-sku-nganhhang` (KHÔNG so với tổng gộp chung) — nếu
   SKU đó có cả bán buôn, 2 số này phải NHỎ HƠN tổng gộp chung.
4. "Theo siêu thị": TỔNG "Doanh thu thực tế" của mọi siêu thị PHẢI khớp
   TUYỆT ĐỐI tổng "Doanh thu thực tế" ở sheet "Theo mã hàng" (cùng 1 số
   liệu, 2 cách cộng dồn khác nhau — lệch số nghĩa là có lỗi). **Từ bản
   11.68**: cột "Tổng doanh thu bán lẻ thực tế"/"Số lượng Bill bán lẻ"
   PHẢI NHỎ HƠN HẲN (không bằng) tổng doanh thu/số bill ở "Báo cáo tổng
   hợp doanh thu HCRC" cùng siêu thị/khoảng ngày (báo cáo đó là số GỘP
   CHUNG bán lẻ+bán buôn) — nếu bằng nhau TUYỆT ĐỐI ở siêu thị có giao
   dịch bán buôn thật, nghĩa là vẫn chưa lọc đúng.
5. "Xếp hạng sản phẩm": Top SL/DS/KH đúng 20 dòng (hoặc ít hơn nếu
   chiến dịch có dưới 20 SKU), sắp xếp giảm dần đúng cột tương ứng.
6. "Tổng hợp (Recap)": dòng "Toàn chuỗi" = TỔNG dòng "Mart" + "Mini
   Mart" — kiểm tra cộng đúng.
7. "Chi tiết": tổng theo 1 siêu thị bất kỳ (lọc/sắp xếp trên bảng web)
   phải khớp đúng dòng của siêu thị đó ở sheet "Theo siêu thị".
8. Bấm "Xuất Excel đủ 5 sheet" — file `.xlsx` tải về phải có ĐỦ 5 tab
   (Tổng hợp/Theo mã hàng/Theo siêu thị/Xếp hạng sản phẩm/Chi tiết),
   mỗi tab đúng số liệu như xem trên web ở sheet tương ứng.
