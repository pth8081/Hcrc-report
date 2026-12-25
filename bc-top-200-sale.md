# Báo cáo `bc-top-200-sale` — "Báo cáo Top 200 sale"

Tài liệu triển khai riêng cho ĐÚNG 1 báo cáo này — dành cho team IT/DBA thực
hiện từng bước. Không cần đọc `hướng_dẫn_báo_cáo.md` (tài liệu tổng, giải
thích khung kiến trúc chung) để làm báo cáo này, trừ khi cần tra cứu sâu hơn
về cách hệ thống hoạt động.

## 1. Báo cáo này làm gì

Tài khoản chỉ được cấp vài siêu thị thì xếp hạng trong các siêu thị đó, và điều kiện "bán ở tối thiểu 8 siêu thị" giảm theo số siêu thị được cấp (bản 14.97, `hướng_dẫn_báo_cáo.md` mục 16.5).

**4 sheet** (chọn qua ô "Chọn sheet", xuất gộp 1 file qua "Xuất Excel gộp
nhiều sheet") — **SỬA bản 17/12/2026, theo yêu cầu người dùng** ("chia
làm 4 [sheet] cho mart, mini mart riêng"): TRƯỚC bản này chỉ có 2 sheet,
xếp hạng GỘP CHUNG Mart + Minimart vào 1 bảng duy nhất; từ bản này, Mart
và Minimart có bảng xếp hạng **RIÊNG, ĐỘC LẬP**:
1. **"Top 200 doanh thu cao nhất — Mart"** — Top 200 **Mã hàng** có TỔNG
   DOANH THU cao nhất **TOÀN CHUỖI MART** (CỘNG DỒN doanh thu của CÙNG 1
   Mã hàng qua MỌI siêu thị Mart, KHÔNG tính Minimart) trong khoảng ngày
   đang lọc (mặc định hôm nay nếu không chọn gì) — sắp xếp CAO ĐẾN THẤP
   (giống đúng cách xếp hạng toàn chuỗi đã sửa ở báo cáo `bc-ton-kho-0`
   bản 12.78 — KHÔNG xếp hạng riêng từng siêu thị).
2. **"Top 200 doanh thu cao nhất — Minimart"** — y hệt sheet 1 nhưng chỉ
   tính các siêu thị Minimart.
3. **"Top số 200 SL cao nhất — Mart"** — y hệt sheet 1 nhưng xếp theo
   TỔNG SỐ LƯỢNG BÁN thay vì doanh thu (chỉ tính Mart).
4. **"Top số 200 SL cao nhất — Minimart"** — y hệt sheet 3 nhưng chỉ
   tính các siêu thị Minimart.

**Chỉ tính bán lẻ (bản 14.97, người dùng chốt 25/12/2026)**: cả 4 sheet xếp hạng, đếm số siêu thị có bán và hiện số đều theo số lượng bán lẻ, doanh thu bán lẻ (đã trừ
trả hàng bán lẻ, chưa gồm VAT), giống Forecast Post, Weekly Post, Push Sale. Trước đó gồm cả bán buôn, nên mã bán buôn nhiều có thể đứng đầu dù ít khách lẻ mua. Tên cột đổi
thành "Doanh thu bán lẻ toàn chuỗi", "Số lượng bán lẻ toàn chuỗi".

Mỗi sheet là 1 bảng: **STT / Mã hàng / Tên mặt hàng / <cột chỉ số CHÍNH
đang xếp hạng> / <cột chỉ số đối chiếu>**, rồi **1 cột cho MỖI siêu thị
bán lẻ THẬT đang hoạt động ĐÚNG LOẠI CHUỖI của sheet đó** (chỉ Mart ở 2
sheet "— Mart", chỉ Minimart ở 2 sheet "— Minimart" — tự thêm cột khi có
siêu thị mới thuộc đúng loại, không cần sửa code) — ô ở mỗi cột siêu thị
là **TỒN KHO hiện tại** của đúng Mã hàng đó ở đúng siêu thị đó (tính đến
lúc chạy báo cáo, KHÔNG phụ thuộc khoảng ngày đang lọc doanh thu/SL):

**Cột chỉ số CHÍNH đang xếp hạng (bản mới, SỬA LỖI THẬT theo báo cáo
người dùng 21/12/2026 — "top 200 doanh thu mart lại lấy thành số
lượng")**: TRƯỚC bản này, mỗi sheet CHỈ có đúng 1 cột số liệu (cột đối
chiếu mô tả ngay dưới đây) — sheet "Top 200 doanh thu cao nhất" KHÔNG hề
có cột nào hiện số DOANH THU, chỉ thấy cột "Số lượng bán toàn chuỗi",
khiến người xem hiểu NHẦM là báo cáo lấy nhầm số liệu (việc XẾP HẠNG vẫn
luôn đúng theo đúng doanh thu/số lượng của từng sheet — chỉ THIẾU cột
hiển thị đúng chỉ số đó). Từ bản này, mỗi sheet có THÊM 1 cột đứng NGAY
TRƯỚC cột đối chiếu: sheet "Top 200 doanh thu cao nhất" → cột **"Doanh
thu bán toàn chuỗi"**; sheet "Top số 200 SL cao nhất" → cột **"Số lượng
bán toàn chuỗi"** — đúng chỉ số đang dùng để xếp hạng (sort) của chính
sheet đó.

**Cột chỉ số đối chiếu (bản 14.4/14.5, theo yêu cầu người dùng
16/12/2026)**: sheet "Top 200 doanh thu cao nhất" (xếp theo doanh
thu) có thêm cột **"Số lượng bán toàn chuỗi"**; sheet "Top số 200 SL cao
nhất" (xếp theo số lượng) có thêm cột **"Doanh thu bán toàn chuỗi"** —
mỗi sheet
chỉ thêm ĐÚNG 1 cột đối chiếu, là chỉ số NGƯỢC LẠI với tiêu chí đang xếp
hạng của chính sheet đó, để người xem biết luôn cả 2 chỉ số (doanh thu VÀ
số lượng) mà không cần mở sheet kia đối chiếu. Giá trị (CẢ cột chính lẫn
cột đối chiếu) lấy từ TỔNG CỘNG DỒN toàn chuỗi (mọi siêu thị) trong ĐÚNG
khoảng ngày đang lọc — y hệt số đã dùng để xếp hạng, không phải số liệu
riêng từng siêu thị.
- Tồn kho **≤ 0** → tô **NỀN ĐỎ, chữ trắng đậm**.
- Tồn kho **> 0** → hiện số bình thường, không tô màu.
- Siêu thị đó **CHƯA TỪNG có dữ liệu tồn kho** cho Mã hàng này (khác hẳn
  "có dữ liệu = 0") → để **TRỐNG**, không tô đỏ (tránh hiểu nhầm "đang hết
  hàng" khi thực ra chỉ là chưa từng bán/nhập mặt hàng đó ở siêu thị này).

**Loại hẳn KHO khỏi báo cáo (bản 12.91, theo yêu cầu người dùng 15/12/2026
— "siêu thị chỉ có 34 thôi, stk chỉ ra là mart, mini mart, kho. Nên chỉ
tính mart và mini mart")**: trong số các mã Điểm `IsActive=1`, có vài mã
thực chất là **KHO** (vd "Kho Trung tâm BRG", "BRG Retail Center" —
`etl.DiemStkMapping.LoaiChuoi = 'KHO'`), KHÔNG phải siêu thị bán lẻ —
KHÔNG có cột riêng, KHÔNG tính vào "số siêu thị có bán" ở điều kiện dưới
đây, và doanh thu/SL ghi nhận dưới mã kho của Kho (nếu có) cũng KHÔNG
được cộng vào tổng dùng để xếp hạng Top 200 — Kho là nơi trung chuyển
hàng hoá nội bộ, không phải điểm bán cho khách, đưa vào báo cáo "Top
200 sale" (vốn đo hiệu quả bán lẻ) sẽ sai bản chất.

**Điều kiện loại khỏi Top 200 (áp dụng cho CẢ 4 sheet)**: Mã hàng chỉ **CÓ
BÁN (SL>0)** ở **DƯỚI N siêu thị** trong khoảng ngày đang lọc thì bị LOẠI,
dù tổng doanh thu/SL cộng dồn có cao đến đâu — tránh 1 Mã hàng chỉ bán tập
trung ở vài siêu thị (vd 1 chương trình riêng/1 đơn hàng lớn bất thường)
giả vờ là "bán chạy toàn chuỗi".

⚠️ **SỬA bản 17/12/2026** — N siêu thị này ĐẾM **RIÊNG trong ĐÚNG loại
chuỗi của sheet đang xem** (vd sheet "— Mart" chỉ đếm trong số siêu thị
Mart, KHÔNG cộng cả Minimart) — TRƯỚC bản này đếm GỘP CHUNG cả 34 siêu
thị Mart+Minimart. Nếu 1 loại chuỗi có TỔNG SỐ siêu thị ÍT HƠN ngưỡng
đang chọn, sheet đó sẽ ra "Không có dữ liệu" hoàn toàn — không phải lỗi,
hạ ngưỡng qua ô lọc bên dưới để xem.

**N mặc định = 8, TỰ ĐIỀU CHỈNH được**
qua ô lọc **"Mã hàng phải bán ở tối thiểu bao nhiêu siêu thị..."** (bản
12.84, theo yêu cầu người dùng) — để trống = 8; nhập 5/4/3/2... để hạ
ngưỡng (hữu ích khi xem dữ liệu CHỈ 1 NGÀY, hoặc khi 1 loại chuỗi có ít
siêu thị — xem cảnh báo trên); nhập **0** = tắt hẳn điều kiện này (không loại mã hàng nào vì "bán ở quá
ít siêu thị" nữa — mã hàng chỉ có SL≤0 ở MỌI siêu thị, vd hàng toàn bị
trả lại, vẫn không lọt Top 200 vì xếp hạng cuối theo doanh thu/SL). Ngưỡng ĐANG ÁP DỤNG LUÔN
hiện trong dòng tiêu đề (web lẫn Excel/PDF) — vd "...— Tối thiểu 8 siêu
thị có bán" — người xem biết ngay không cần hỏi lại.

**Cột siêu thị lấy theo Mã Điểm (etl.DiemStkMapping), KHÔNG theo STK_ID
thô** — theo đúng quy định CLAUDE.md ("Tên hiển thị PHẢI lấy từ đúng bảng
danh mục nguồn") và xác nhận của người dùng sau khi phát hiện 1 Mã Điểm có
thể ánh xạ NHIỀU STK_ID cùng lúc (siêu thị gộp nhiều kho): 1 cột = 1 Mã
Điểm (tiêu đề = "Tên siêu thị (Mã Điểm)", vd "120 Hàng Trống (001)" —
KHÔNG hiện STK_ID), tồn kho của mọi STK_ID hiện tại thuộc Mã Điểm đó được
**CỘNG DỒN**
thành đúng 1 số. CHỈ lấy STK_ID **hiện tại** (`MaStkMoi`) — STK_ID cũ đã
nghỉ hoạt động (chỉ còn trong lịch sử) bị bỏ qua hoàn toàn, kể cả ở bước
tính doanh thu/SL xếp hạng (1 dòng doanh thu phát sinh ở STK_ID cũ không
khớp Mã Điểm nào đang hoạt động thì KHÔNG được tính). Cột xếp theo Mã Điểm
tăng dần.

**Bộ lọc khoảng ngày** (Khoảng ngày — từ/đến) **mặc định hôm nay** nếu
không chọn gì — ảnh hưởng tới: (a) tổng doanh thu/SL dùng để xếp hạng Top
200, (b) điều kiện "≥ N siêu thị có bán" ở trên. KHÔNG ảnh hưởng tới cột
tồn kho (luôn là tồn kho hiện tại, bất kể khoảng ngày đang lọc).

## 2. Nguồn dữ liệu

TÁI SỬ DỤNG HOÀN TOÀN — KHÔNG tạo VIEW/domain mới:
- **Doanh thu + Số lượng bán**: domain `doanhthu_sku_nganhhang` (đã dùng
  cho Push Sale/Forecast Post — xem `bc-push-sale.md`/`bc-forecast-post.md`
  mục 2 để biết VIEW nguồn gốc). Dimensions dùng: `STK_ID`, `MaHang` (mã
  hàng nội bộ), `MaHangHienThi` (mã hàng hiển thị), `TenHang`. Measures
  dùng: `SoLuongBanLe`, `DoanhThuBanLe` (từ bản 14.97, trước đó `SoLuongBan`, `DoanhThu`).
  - **QUAN TRỌNG**: domain này có 2 job đồng bộ chồng lắp (Live +
    "Lịch sử (DSMART16_EOM)") ghi cùng `dwh.ReportFacts` — runner BẮT BUỘC
    khử trùng theo (EntityCode, EventDate) ưu tiên `SyncedAt` mới nhất
    TRƯỚC khi cộng dồn (đúng kỹ thuật `lib/reportFactsHelpers.js:loadSumOverRange()`,
    đúng lớp lỗi "double voucher" đã sửa ở bản 12.75/12.76) — thiếu bước
    này sẽ ra doanh thu/SL gấp đôi.
- **Tồn kho**: domain `tonkho_sku` (đã dùng cho `bc-ton-kho-0`). Dimensions
  dùng: `STK_ID`\* gián tiếp qua Mã Điểm (xem mục 1), `MaHang`. Measures
  dùng: `SoLuongTon` — lấy dòng GẦN NHẤT tính đến lúc chạy báo cáo (KHÁC
  `bc-ton-kho-0` cố ý lùi 1 ngày — báo cáo NÀY lấy đúng tồn "tại thời điểm
  lấy báo cáo", kể cả dữ liệu đồng bộ TRONG NGÀY nếu đã chạy).
- **Danh mục siêu thị**: `etl.DiemStkMapping` qua
  `lib/diemStkMapping.js:loadDiemStkMapping()`/`buildStkIdToDiemLookup()`
  (hàm riêng trong `lib/top200SaleRunner.js`, cùng tinh thần
  `buildStkIdLookup()` có sẵn — CHỈ dùng `MaStkMoi`). `buildActiveStores()`
  LOẠI HẲN mã Điểm có `LoaiChuoi = 'KHO'` (bản 12.91) — không đưa vào
  danh sách cột LẪN không đưa vào `stkIdToDiem` lookup (xem
  `buildStkIdToDiemLookup()`), nên STK_ID của Kho tự động KHÔNG khớp được
  ở `buildChainTotals()` — dòng doanh thu/SL dưới mã kho của Kho (nếu có)
  bị loại khỏi CẢ tổng xếp hạng lẫn phép đếm "số siêu thị có bán", không
  chỉ ẩn cột hiển thị.
  - **LỖI THẬT đã gặp (bản 12.96, khiến CẢ báo cáo ra "Không có dữ liệu"
    dù dữ liệu nguồn hoàn toàn đúng)**: cột `STK_ID` lấy qua
    `JSON_VALUE(Dimensions, '$.STK_ID')` của domain `doanhthu_sku_nganhhang`
    KHÔNG được VIEW nguồn RTRIM (lưu nguyên dạng CHAR có đệm khoảng trắng,
    vd `"12171       "`), khác hẳn `etl.DiemStkMapping.MaStkMoi` (đã gọn
    sẵn) — so sánh chuỗi JS (`Map.get()`) coi 2 giá trị này KHÁC NHAU dù
    nhìn bằng mắt giống hệt. Đã sửa bằng `.trim()` ngay khi đọc `StkId` ở
    `buildChainTotals()` (`lib/top200SaleRunner.js`) — mirror ĐÚNG lỗi đã
    gặp trước đó ở `lib/doanhThuTongHopHcrcRunner.js` (bản 10.89). **LƯU
    Ý cho báo cáo mới dùng domain này sau này**: PHẢI `.trim()` STK_ID đọc
    từ `Dimensions` TRƯỚC khi so sánh với bất kỳ danh sách "sạch" nào
    (etl.DiemStkMapping, danh mục tự nhập tay...) — không riêng báo cáo
    này mới cần. (So sánh TRONG SQL qua `EntityCode IN (...)` KHÔNG bị lỗi
    này — SQL Server tự bỏ qua khoảng trắng cuối chuỗi khi so sánh CHAR/
    VARCHAR/NVARCHAR, CHỈ so sánh trong JavaScript mới cần tự `.trim()`.)

Code: `rp-server/lib/top200SaleRunner.js` (toàn bộ logic),
`rp-server/scripts/seedTop200SaleReport.js` (đăng ký báo cáo). Cơ chế tô
đỏ ô tồn kho ≤0 (`col.highlightNonPositive`) là capability DÙNG CHUNG mới
thêm ở `rp-server/lib/exportExcel.js`/`rp-server/lib/exportPdf.js`/
`rp-user/src/components/DataTable.jsx` — báo cáo khác sau này cần tô đỏ
tương tự chỉ cần khai `highlightNonPositive: true` (+ `highlightThreshold`
tuỳ chọn, mặc định 0) trên đúng cột cần tô, không cần sửa 3 file đó nữa.

## 3. Các bước triển khai (ĐÚNG THỨ TỰ)

**CÓ đổi schema CSDL** — `app.ReportCatalog.SourceType` cần thêm giá trị
`'top200Sale'` vào CHECK constraint `CK_ReportCatalog_SourceType` (xem
`rp-db/schema.sql`). BẮT BUỘC chạy schema.sql TRƯỚC khi chạy script đăng
ký báo cáo ở bước 3 — sai thứ tự sẽ gặp lỗi `The INSERT statement
conflicted with the CHECK constraint 'CK_ReportCatalog_SourceType'` (lỗi
THẬT đã gặp khi triển khai bản 12.80, do bản đầu ghi nhầm "không đổi
schema").

1. `git pull origin main`.
2. Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` (an toàn chạy lại nhiều
   lần — chỉ thêm giá trị còn thiếu vào CHECK constraint, không đụng dữ
   liệu đã có).
3. `cd rp-server && node scripts/seedTop200SaleReport.js` — tạo báo cáo
   `bc-top-200-sale` vào menu "Vận hành" (đổi menu: truyền tham số, vd
   `node scripts/seedTop200SaleReport.js reports-mkt`). **Từ bản 12.84**
   (thêm bộ lọc "Mã hàng phải bán ở tối thiểu bao nhiêu siêu thị...") —
   script này tự UPDATE `DefinitionJson` nếu báo cáo đã tồn tại, KHÔNG cần
   đổi schema CSDL thêm — chỉ cần chạy lại bước này + bước 4 (`pm2
   restart`), bỏ qua bước 2 (CHECK constraint đã đủ từ bản 12.81).
4. `pm2 restart hcrc-rp-server`.
5. Build lại `rp-user` (`npm run build`, hoặc quy trình deploy frontend đã
   có) rồi deploy — cơ chế tô đỏ `highlightNonPositive` nằm trong
   `DataTable.jsx`.
6. Vào Hệ thống → Phân quyền, gán quyền xem báo cáo `bc-top-200-sale` cho
   đúng vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin.
7. Kiểm tra `etl.DiemStkMapping` đã khai đủ `MaStkMoi` cho MỌI siêu thị
   đang hoạt động (etl-admin → "Ánh xạ Điểm - STK_ID") — siêu thị nào
   chưa khai `MaStkMoi` sẽ KHÔNG hiện cột trong báo cáo này.

## 4. Cách kiểm tra sau khi triển khai

1. Mở báo cáo, không chọn gì ở "Khoảng ngày" — xác nhận tiêu đề/periodLabel
   hiện đúng "Dữ liệu ngày <hôm nay>".
2. Đếm số cột siêu thị trong sheet "— Mart" = đúng số dòng `IsActive=1`,
   CÓ khai `MaStkMoi`, VÀ `LoaiChuoi = 'MART'` trong `etl.DiemStkMapping`
   (bản 17/12/2026 — mỗi sheet CHỈ hiện cột ĐÚNG loại chuỗi của sheet đó,
   xem mục 1) — làm tương tự với sheet "— Minimart" (đếm `LoaiChuoi =
   'MINIMART'`) — tổng 2 con số này PHẢI = đúng tổng số siêu thị KHÔNG
   phải Kho (vd 34, bản 12.91).
3. Chọn 1 siêu thị CÓ GỘP NHIỀU KHO (STK_ID, vd cột `MaStkMoi` có dấu
   phẩy) — đối chiếu số tồn kho hiện trong báo cáo = TỔNG tồn kho của
   TẤT CẢ STK_ID đó cho đúng Mã hàng, tra trực tiếp qua `tonkho_sku`
   (hoặc query `dwh.ReportFacts`).
4. Lấy 1 dòng có ô tồn kho ≤ 0 — xác nhận ô đó NỀN ĐỎ/chữ trắng trên CẢ web
   lẫn file Excel/PDF xuất ra.
5. Đối chiếu 1-2 Mã hàng bán rất nhiều nhưng CHỈ tập trung ở vài siêu thị
   (ít hơn 8, CÙNG LOẠI CHUỖI) — xác nhận KHÔNG xuất hiện ở sheet đúng
   loại chuỗi đó khi để ngưỡng mặc định.
5b. (Bản 17/12/2026) Chọn 1 Mã hàng ĐANG lọt Top 200 ở sheet "— Mart" —
   xác nhận các cột siêu thị của sheet đó CHỈ hiện Mart, KHÔNG lẫn cột
   Minimart nào; làm tương tự ngược lại ở sheet "— Minimart". Đối chiếu
   1 Mã hàng CÓ bán cả ở Mart lẫn Minimart — tổng doanh thu/SL "toàn
   chuỗi" ở sheet "— Mart" PHẢI nhỏ hơn tổng CẢ 2 loại cộng lại (vì chỉ
   tính riêng Mart).
6. Bấm "Xuất Excel gộp nhiều sheet" — xác nhận ra đúng 1 file `.xlsx` có
   ĐỦ 4 sheet, mỗi sheet có tiêu đề + khoảng ngày riêng ở dòng đầu.
7. (Bản 12.84) Để trống ô "Mã hàng phải bán ở tối thiểu bao nhiêu siêu
   thị..." — tiêu đề phải hiện thêm "— Tối thiểu 8 siêu thị có bán". Nhập
   `2` vào ô đó rồi bấm "Lọc" — tiêu đề đổi thành "...— Tối thiểu 2 siêu
   thị có bán" và số dòng (nếu trước đó "Không có dữ liệu") phải xuất hiện
   nhiều hơn — xác nhận đúng ngưỡng đã áp dụng.
