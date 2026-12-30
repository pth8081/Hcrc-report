# Báo cáo `bc-core-ton-kho-0-mart` / `bc-core-ton-kho-0-minimart` — "Core stock = 0"

Tài liệu triển khai riêng cho ĐÚNG 2 báo cáo này (1 tính năng, 2 báo cáo
song song Mart/Minimart) — dành cho team IT/DBA thực hiện từng bước. Không
cần đọc `hướng_dẫn_báo_cáo.md` (tài liệu tổng) để làm báo cáo này.

## 1. Báo cáo này làm gì

Kiểm tra hằng ngày: trong danh sách mặt hàng **BẮT BUỘC luôn phải có hàng**
("hàng Core") mà admin tự khai, mặt hàng nào ĐANG HẾT HÀNG (tồn kho ước
tính hôm nay ≤ ngưỡng, mặc định 0) ở kho nào.

Khác hẳn báo cáo "Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán
trên chuỗi)" (`bc-ton-kho-0.md`):
- Báo cáo đó **tự xếp hạng** theo doanh số bán, không cần khai danh sách gì.
- Báo cáo NÀY dùng **1 danh sách mặt hàng cố định** do admin tự khai/upload,
  áp dụng CHUNG cho MỌI kho **cùng loại hình** (Mart hoặc Minimart) — không
  khai riêng theo từng kho. Vì Mart và Minimart có ý nghĩa kinh doanh khác
  nhau, đây là **2 báo cáo riêng biệt**, không phải 1 báo cáo + bộ lọc.

Công thức tính tồn kho ước tính hôm nay **DÙNG LẠI Y HỆT** công thức đã
chốt ở báo cáo "Top bán chạy..." (`bc-ton-kho-0.md`):

```
Tồn ước tính hôm nay = Tồn cuối kỳ NGÀY HÔM QUA (dòng gần nhất TRƯỚC hôm nay)
                        − Số lượng bán PHÁT SINH ĐÚNG HÔM NAY
```

KHÔNG cộng lại hàng nhập trong ngày — xem giải thích đầy đủ ở
`bc-ton-kho-0.md` mục 1.

**Không tính Kho (bản 14.67)**: mã kho thuộc Điểm có Loại chuỗi = `KHO` ở "Ánh xạ Điểm - STK_ID" bị loại khỏi danh sách và ô chọn chi nhánh, ở cả 2 báo cáo.

**Không tính cửa hàng đã đóng cửa (bản 14.97)**: mã kho khai ở trang ETL "Cửa hàng đóng cửa" bị loại từ ngày sau ngày đóng cửa, cả ở ô chọn chi nhánh. Tới hết ngày đóng cửa vẫn tính bình thường. Báo cáo tồn kho không có ô chọn "Gồm cửa hàng đã đóng cửa".

**Giờ của số liệu (bản 16.7)**: tiêu đề ghi "Số liệu cập nhật đến HH:mm dd/mm/yyyy", là giờ job bắt đầu đọc DSMART ở lượt gần nhất, không phải giờ mở báo cáo. Quá 24 giờ chưa đồng bộ thì tiêu đề
ghi thêm "ĐÃ QUÁ 24 GIỜ CHƯA CẬP NHẬT" và web có câu cảnh báo. "Hôm nay", "hôm qua" tính theo giờ Việt Nam (trước đó từ 0 giờ tới 7 giờ sáng báo cáo lùi 1 ngày).

**Các cột THAM KHẢO khác (TUỲ CHỌN, xem Bước 4/"Ngày nhập cuối" cho cách
bật)** — KHÔNG ảnh hưởng tới việc lọc "đang hết hàng" ở trên, chỉ hiện
thêm nếu admin đã khai:
- **"Khóa All"/"Khóa theo kho"** — mặt hàng đang bị khoá (toàn chuỗi hoặc
  riêng 1 kho) thì **LOẠI HẲN khỏi báo cáo** (không hiện dòng nào), đúng
  hành vi file mẫu Excel gốc (đã pre-filter "Bỏ khóa").
- **"SL đang đặt"/"Ngày đặt"/"Mã đang đặt"** — số lượng ĐANG ĐẶT NCC (đơn
  còn treo, chưa giao) cho đúng mã hàng/kho đó; "Mã đang đặt" chỉ là cờ
  0/1 tự suy ra từ "SL đang đặt" > 0.
- **"Ngày nhập cuối"** — ngày NHẬP HÀNG (giao hàng thật) GẦN NHẤT của mã
  hàng đó tại đúng kho, không giới hạn trong bao nhiêu ngày gần đây; CHỈ
  tính nhập từ NHÀ CUNG CẤP (NCC) — mã hàng chỉ từng được ĐIỀU CHUYỂN nội
  bộ giữa các kho (không qua NCC) sẽ hiện cột này trống.

## 2. So khớp với file mẫu Excel khách hàng đang dùng

Khách hàng cung cấp file mẫu `Stock_Core_....xlsx` (2 sheet "Core Mart-G"/
"Core mini-G", pre-filter sẵn "Bỏ khóa"+"Lấy tồn = 0"). Báo cáo này XUẤT RA
ĐÚNG CÙNG BỘ CỘT với file mẫu đó (trừ cột "MH" — mã nội bộ chỉ dùng để đối
chiếu danh sách Core, không hiện lại trong kết quả báo cáo vì không có ý
nghĩa nghiệp vụ với người xem báo cáo):

| Cột trong báo cáo | Cột trong file mẫu | Ghi chú |
|---|---|---|
| Mã điểm | Mã điểm | Tuỳ chọn — tự tra qua "Ánh xạ Điểm - STK_ID", để trống nếu kho chưa khai ánh xạ |
| Mã kho | Mã kho | STK_ID thật |
| Tên kho | Tên kho | |
| Mã hàng | Mã hàng | Khoá đối chiếu với danh sách Core |
| Tên hàng | Tên hàng | |
| Đvt | Đvt | Tuỳ chọn — khai khi upload danh sách Core |
| Mã ngành | Mã ngành | Tuỳ chọn — khai khi upload danh sách Core |
| Tên ngành | Tên ngành | Tuỳ chọn — khai khi upload danh sách Core |
| — (đã lọc, không hiện cột) | Khóa All | Mặt hàng đang khoá bị LOẠI HẲN khỏi báo cáo, không hiện cột 0/1 (đúng hành vi file mẫu, vốn đã pre-filter "Bỏ khóa") |
| — (đã lọc, không hiện cột) | Khóa theo kho | Như trên |
| Tồn Kho | Tồn Kho | |
| Ngày bán cuối | Ngày bán cuối | LUÔN hiện (không tuỳ chọn) |
| Ngày nhập cuối | Ngày nhập cuối | Tuỳ chọn — cần bật `useDonDatHangForNgayNhapCuoi` (bản 11.61, dùng domain `don_dat_hang` đã có sẵn, KHÔNG cần VIEW/job riêng) |
| SL đang đặt | SL đang đặt | Tuỳ chọn — cần khai `pendingOrderDomain` |
| Ngày đặt | Ngày đặt | Tuỳ chọn — đi kèm SL đang đặt |
| Mã đang đặt | Mã đang đặt | Tuỳ chọn — tự suy ra = 1 nếu SL đang đặt > 0 |

Khác biệt CÓ CHỦ ĐÍCH duy nhất: "Khóa All"/"Khóa theo kho" trong file mẫu
là 2 cột dữ liệu (đã pre-filter = 0 hết vì file mẫu tự lọc trước khi xuất);
báo cáo này áp dụng ĐÚNG cùng logic lọc đó NGAY TRONG HỆ THỐNG (mặt hàng
đang khoá bị loại khỏi kết quả), nên không cần hiện lại 2 cột đó — kết quả
cuối cùng người xem thấy là như nhau.

Pivot tổng hợp ở cột S–W của file mẫu (Row Labels/Tên kho/Count of Mã
hàng/Sum of Mã đang đặt) là bảng tự tổng hợp riêng của người dùng (Excel
PivotTable) — CHƯA có trong báo cáo này (có thể làm sau nếu cần, không nằm
trong yêu cầu ban đầu).

## 3. Việc cần làm (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Đã có 2 job `banhang_sku`/`tonkho_sku` chưa? — chạy `node scripts/seedZeroStockSkuSync.js` (thư mục `etl`) nếu chưa có | Admin etl-admin / IT-Dev (dùng lại từ `bc-ton-kho-0.md`, KHÔNG tạo job mới) |
| 2 | Đã có job doanh thu chi nhánh với Dimension `chain` chưa? | Admin etl-admin (dùng lại, KHÔNG tạo job mới) |
| 3 | Khai danh sách hàng Core (Mart + Minimart) | Admin etl-admin |
| 4 | (Tuỳ chọn) Khóa All/Khóa theo kho/SL đang đặt | DBA + Admin etl-admin |
| 5 | Chạy script tạo 2 báo cáo | IT/Dev |
| 6 | Gán quyền xem 2 báo cáo + quyền Sửa trang "Danh sách hàng Core" | Admin rp-user/etl-admin |
| 7 | Kiểm tra báo cáo có số liệu | IT/Dev |

Thiếu BẤT KỲ mục nào trong 1-3 thì báo cáo tương ứng **luôn trả về TRỐNG**
— không phải lỗi, chỉ là chưa đủ dữ liệu để đối chiếu.

## Bước 1+2 — Dùng lại hạ tầng đã có (KHÔNG tạo job mới)

Báo cáo này **KHÔNG cần VIEW/job riêng cho phần bắt buộc**:
- 2 job `banhang_sku`/`tonkho_sku` — dùng lại NGUYÊN VẸN từ báo cáo "Top
  bán chạy tồn kho=0" (xem `bc-ton-kho-0.md` Bước 1+2 — có sẵn script
  `etl/scripts/seedZeroStockSkuSync.js` tạo tự động). Nếu server chưa
  từng làm báo cáo đó, làm theo đúng 2 bước đó TRƯỚC.
- Dimension `chain` (giá trị `MART`/`MINIMART`) — dùng lại từ job doanh thu
  chi nhánh (`doanhthu_chinhanh`) đã tạo cho báo cáo LDTD/HCRC (xem
  `hướng_dẫn_báo_cáo.md` mục 1, Bước 1 — "Tick vào Dimensions ít nhất:
  `chain`"). Nếu job đó CHƯA tick Dimension `chain`, vào etl-admin sửa lại
  job (tick thêm `chain`), không cần tạo job mới.

Đây là cách để mỗi kho biết mình thuộc Mart hay Minimart, mà không cần bất
kỳ VIEW/job mới nào riêng cho báo cáo này.

## Bước 3 — Admin etl-admin khai danh sách hàng Core

Vào trang **"Danh sách hàng Core"** (yêu cầu quyền Sửa cho MỌI thao tác kể
cả xem — cùng nguyên tắc trang "Ánh xạ Điểm - STK_ID"):

1. Bấm **"Tải file mẫu"** — tải về file `.xlsx` đúng khuôn 2 sheet cố định
   **"Core Mart"** và **"Core Minimart"**.
2. Điền dữ liệu theo đúng cột (xem bảng dưới) — CÓ THỂ dùng lại trực tiếp
   file `Stock_Core_....xlsx` khách hàng đang có, chỉ cần đổi tên 2 sheet
   thành đúng **"Core Mart"**/**"Core Minimart"** (file gốc đặt tên
   "Core Mart-G"/"Core mini-G") và xoá các cột không dùng (Mã điểm, Mã kho,
   Tên kho, Khóa All, Khóa theo kho, Tồn Kho, Ngày bán cuối, Ngày nhập
   cuối, SL đang đặt, Ngày đặt, Mã đang đặt, và toàn bộ khối pivot — báo
   cáo TỰ TÍNH LẠI những cột này, chỉ cần giữ đúng khoá `MaHang` + vài cột
   tham khảo).
3. Upload lại file qua nút **"Nhập file danh sách Core"**.

| Cột | Bắt buộc? | Ý nghĩa |
|---|---|---|
| `MaHang` | **BẮT BUỘC** | Phải khớp ĐÚNG mã hàng (SKU_CODE) đã đồng bộ ở domain `banhang_sku`/`tonkho_sku` (cột "Mã hàng" trong file mẫu khách hàng, KHÔNG phải cột "MH") |
| `MH` | Tuỳ chọn | Mã hàng/mã vạch nội bộ khác — CHỈ lưu để đối chiếu, KHÔNG dùng để lọc dữ liệu |
| `TenHang` | Tuỳ chọn | Tên hàng — tham khảo (báo cáo tự lấy TenHang thật từ domain `tonkho_sku`, cột này ở danh sách Core chỉ để đối chiếu khi xem) |
| `Dvt` | Tuỳ chọn | Đơn vị tính — hiện trong cột "Đvt" của báo cáo |
| `MaNganh` | Tuỳ chọn | Hiện trong cột "Mã ngành" của báo cáo |
| `TenNganh` | Tuỳ chọn | Hiện trong cột "Tên ngành" của báo cáo |

**Cách nhập lại (bản 14.62)**: mặc định mã đã có (theo Mã kho + mã hàng) thì cập
nhật, mã mới thì thêm, mã không có trong file VẪN là hàng Core; file thiếu cột nào
thì giữ giá trị cũ của cột đó. Muốn bỏ mã khỏi danh sách: xoá dòng đó, hoặc chọn
"Thay toàn bộ" khi nhập → danh sách của loại điểm có trong file đúng bằng file (có
hỏi lại trước khi xoá). Sheet KHÔNG có trong file (hoặc không có dòng nào) thì danh
sách của loại điểm đó GIỮ NGUYÊN. Trước bản 14.62 mỗi lần nhập luôn là thay hẳn.

Có nút **"Xuất tất cả (Excel)"** để tải lại đúng danh sách đang lưu (cùng
khuôn file mẫu) — dùng để đối chiếu/chỉnh sửa rồi upload lại.

## Bước 4 (TUỲ CHỌN) — Khóa All / Khóa theo kho / SL đang đặt

Bỏ qua bước này thì 2 báo cáo VẪN CHẠY BÌNH THƯỜNG, chỉ là không lọc được
mặt hàng đang khoá và không có các cột tham khảo "SL đang đặt"/"Ngày
đặt"/"Mã đang đặt".

**"Ngày nhập cuối" KHÔNG còn ở bước này** (bản 11.61 — xem mục "Ngày nhập
cuối tự động" bên dưới, dùng domain `don_dat_hang` đã có sẵn, không cần
VIEW/job riêng nữa).

```sql
-- "Khóa All"/"Khóa theo kho" — Measures = 1 nghĩa là ĐANG khoá (mặt hàng bị
-- LOẠI KHỎI báo cáo hoàn toàn, không hiện dòng), 0/NULL nghĩa là KHÔNG
-- khoá. EventDate = ngày đồng bộ (snapshot tính lại mỗi lần chạy job).
CREATE VIEW dbo.vw_KhoaAllTheoSKU AS
SELECT
    STK_ID + '_' + CAST(SKU_ID AS VARCHAR(50)) AS MaThucThe,
    CAST(GETDATE() AS DATE) AS EventDate,
    CASE WHEN LOCK_ALL_FLAG = 1 THEN 1 ELSE 0 END AS KhoaAll,  -- CHỈ VÍ DỤ — đối chiếu đúng cột với DBA
    GETDATE() AS UpdatedAt
FROM dbo.SKU_LOCK_INFO;

CREATE VIEW dbo.vw_KhoaTheoKhoTheoSKU AS
SELECT
    STK_ID + '_' + CAST(SKU_ID AS VARCHAR(50)) AS MaThucThe,
    CAST(GETDATE() AS DATE) AS EventDate,
    CASE WHEN LOCK_BY_STORE_FLAG = 1 THEN 1 ELSE 0 END AS KhoaTheoKho,  -- CHỈ VÍ DỤ
    GETDATE() AS UpdatedAt
FROM dbo.SKU_LOCK_INFO;

-- "SL đang đặt" — THAM KHẢO, KHÔNG ảnh hưởng việc lọc tồn=0. "Ngày đặt"
-- trong báo cáo lấy từ chính EventDate của dòng gần nhất (không cần cột
-- riêng). "Mã đang đặt" (0/1) báo cáo TỰ SUY RA = 1 khi SL đang đặt > 0,
-- không cần VIEW tính sẵn.
CREATE VIEW dbo.vw_DangDatTheoSKU AS
SELECT
    STK_ID + '_' + CAST(SKU_ID AS VARCHAR(50)) AS MaThucThe,
    CAST(ORDER_DT AS DATE) AS EventDate,   -- ngày đặt hàng thật
    SUM(QTY) AS SoLuongDangDat,
    MAX(UPDATED) AS UpdatedAt
FROM dbo.RV_ORDER
WHERE STATUS <> 'X'
GROUP BY STK_ID, SKU_ID, CAST(ORDER_DT AS DATE);

```

**etl-admin**: tạo job "Theo bảng" (nếu dùng) trỏ đúng VIEW trên, EntityCode
= `MaThucThe`, Measures tick đúng `KhoaAll`/`KhoaTheoKho`/`SoLuongDangDat`
(ĐÚNG TÊN — hệ thống đọc cố định các tên Measures này), KHÔNG cần
Dimensions (đã có sẵn từ `banhang_sku`/`tonkho_sku`). Domain đặt tên tuỳ
ý, ví dụ `core_khoa_all`/`core_khoa_theo_kho`/`core_dang_dat`. **CẢ 3
domain này ĐỀU TUỲ CHỌN** (bật/tắt "Giữ lịch sử theo ngày" đều được, chỉ
đọc dòng mới nhất).

## Ngày nhập cuối (tự động, không cần VIEW/job riêng)

**SỬA bản 11.61** (theo yêu cầu người dùng, kèm file Excel export thật —
cột "Ngày nhập cuối" LUÔN RỖNG vì cơ chế cũ `lastReceivedDomain:
'core_ngay_nhap_cuoi'` chỉ khai SẴN TÊN domain nhưng CHƯA TỪNG có DBA xây
VIEW/job thật nào đồng bộ nó) — ĐỔI sang dùng domain `don_dat_hang` ĐÃ CÓ
SẴN (đã đồng bộ cho 6 báo cáo "Đơn đặt hàng"/"Đơn nhập hàng", xem
`bc-don-dat-hang.md`), ĐÚNG mẫu cơ chế "Mã NCC tự động" (bản 10.3) đã
dùng trước đây cho báo cáo này — lấy NGÀY của lần NHẬP GẦN NHẤT TRONG SỐ
ĐÃ CÓ cho đúng mã hàng đó, KHÔNG giới hạn khung ngày gần đây (xem
`lib/donDatHangTonKhoHelper.js:loadLatestReceivedDateMapByEntity()`).

**SỬA LỖI THẬT (bản 11.69, theo yêu cầu người dùng, kèm file Excel export
thật — "Ngày nhập cuối" vẫn THIẾU/sai sau bản 11.61/11.64, người dùng xác
nhận "Ngày nhập cuối theo mã hàng là ở STRANS, loại GD là 133 và 333")**
— bản 11.61 CHỈ lọc `LoaiGiaoDich = '333'` (nhập hàng mua CHUNG qua Fuji),
BỎ SÓT `'133'` (nhập hàng mua RIÊNG — xem `bc-don-dat-hang.md`:
`130`=Đặt hàng mua riêng, `133`=NHẬP HÀNG mua riêng, `330`=Đặt hàng mua
chung, `333`=NHẬP HÀNG mua chung) — ĐÃ SỬA thành `LoaiGiaoDich IN
('133','333')`, mirror ĐÚNG `transCode: ['133','333']` đã dùng cho báo
cáo "Đơn nhập hàng" (`bc-don-nhap-hang`). Mã hàng CHỈ TỪNG nhập qua kênh
"mua riêng" (133) — trước bản này LUÔN hiện trống dù đã nhập thật — nay
đã hiện đúng.

**SỬA LỖI THẬT (bản 11.70, theo yêu cầu người dùng, nguyên văn: "Doanh
thu, nhập hàng đều về kho nên sẽ tính theo mã kho, còn BU_ID và mã điểm
dùng để hiển thị...")** — bản 11.69 sửa đúng mã `133`/`333` nhưng VẪN còn
trống với nhiều mã hàng, vì `loadLatestReceivedDateMapByEntity()` dịch
BU_ID → mã Điểm qua cột `BuId` tường minh trong "Ánh xạ Điểm - STK_ID",
BỎ QUA HẲN dòng nào BU_ID chưa khai ánh xạ đó — SAI với quy tắc "nhập
hàng tính theo mã kho" (xem `bc-don-dat-hang.md` mục 4). VIEW
`vw_DonDatHangChiNhanh` nay thêm cột `MaKho` (STK_ID) — helper đổi sang
ghép entityCode TRỰC TIẾP `${MaKho}_${SkuCode}`, KHÔNG CÒN cần dịch qua
mã Điểm/BuId nữa (dự phòng BU_ID chỉ cho dòng CŨ chưa resync) — "Ngày
nhập cuối" nay hiện đúng cho MỌI mã kho có dữ liệu nhập thật, không phụ
thuộc "Ánh xạ Điểm - STK_ID" đã khai `BuId` hay chưa.

Bật bằng cấu hình `"useDonDatHangForNgayNhapCuoi": true` trong
`DefinitionJson` — KHÔNG cần tạo VIEW/job `core_ngay_nhap_cuoi` nào cả
(đã bỏ hẳn cơ chế cũ). Cùng giới hạn như "Mã NCC tự động" cũ: domain
`don_dat_hang` CHỈ có dữ liệu từ NHÀ CUNG CẤP (NCC), KHÔNG có "Điều
chuyển" nội bộ — mã hàng CHỈ TỪNG được điều chuyển nội bộ (không qua NCC)
sẽ hiện "Ngày nhập cuối" trống.

## Bước 5 — Tạo 2 báo cáo (IT/Dev)

Chạy 1 lệnh — tạo LUÔN CẢ 2 báo cáo Mart/Minimart, an toàn chạy lại nhiều
lần:

```bash
cd rp-server
node scripts/seedCoreZeroStockReports.js
```

Mặc định gán vào menu "Báo cáo vận hành". Muốn đổi menu:
`node scripts/seedCoreZeroStockReports.js <menuCode>`.

Script tạo báo cáo `bc-core-ton-kho-0-mart` với `DefinitionJson`:

```json
{
  "title": "Core stock = 0 (Mart)",
  "loaiDiem": "MART",
  "salesDomain": "banhang_sku",
  "stockDomain": "tonkho_sku",
  "chainDomain": "doanhthu_chinhanh",
  "lockAllDomain": "core_khoa_all",
  "lockByStoreDomain": "core_khoa_theo_kho",
  "pendingOrderDomain": "core_dang_dat",
  "threshold": 0,
  "useDonDatHangForNgayNhapCuoi": true,
  "filters": [
    {
      "field": "branches",
      "type": "multiSelect",
      "label": "Chi nhánh",
      "optionsSource": { "domain": "banhang_sku", "valueField": "MaChiNhanh", "labelField": "TenChiNhanh" }
    }
  ]
}
```

(Báo cáo `bc-core-ton-kho-0-minimart` giống hệt, chỉ đổi `loaiDiem:
"MINIMART"` và `title`.) Muốn đổi ngưỡng hoặc tên domain khác mặc định:
sửa tay qua rp-user (Hệ thống → Biểu mẫu) hoặc sửa script rồi chạy lại.

## Bước 6 — Gán quyền

1. Vào rp-user → Hệ thống → Phân quyền, gán quyền xem 2 báo cáo
   `bc-core-ton-kho-0-mart`/`bc-core-ton-kho-0-minimart` cho đúng vai trò
   (script Bước 5 KHÔNG tự gán).
2. Vào etl-admin → Hệ thống → Vai trò, gán quyền **Sửa** trang "Danh sách
   hàng Core" cho vai trò admin cần khai/cập nhật danh sách — trang này
   KHÔNG có mức "chỉ xem" riêng.

## Bước 7 — Kiểm tra

1. Theo dõi etl-admin → Log cho tới khi mọi job liên quan (Bước 1/2/4)
   chạy THÀNH CÔNG.
2. Vào "Danh sách hàng Core" — xác nhận đã có danh sách cho ĐÚNG loại điểm
   muốn xem báo cáo.
3. Mở 2 báo cáo trên rp-user — kiểm tra:
   - Chỉ mặt hàng thuộc danh sách Core mới xuất hiện.
   - Cột "Tồn Kho" luôn ≤ 0 (hoặc ≤ ngưỡng đã đặt).
   - Nếu đã khai Bước 4: mặt hàng đang khoá KHÔNG xuất hiện; "SL đang
     đặt"/"Ngày đặt"/"Mã đang đặt"/"Ngày nhập cuối" hiện đúng.
4. Thử xuất Excel/PDF — so khớp cột với bảng ở mục 2.

## Hỏi & đáp

**Báo cáo trống trơn?**
Kiểm tra theo đúng thứ tự: (1) đã upload danh sách hàng Core cho ĐÚNG loại
điểm (Mart/Minimart) chưa; (2) job `banhang_sku`/`tonkho_sku` đã chạy
xong chưa; (3) job doanh thu chi nhánh đã tick Dimension `chain` và chạy
xong chưa.

**1 mặt hàng chắc chắn hết hàng nhưng KHÔNG thấy trong báo cáo?**
Kiểm tra: (1) mã hàng đó có TRONG danh sách Core của ĐÚNG loại điểm không
(kiểm tra chính tả/khoảng trắng — phải khớp CHÍNH XÁC cột `MaHang`); (2)
kho đó có Dimension `chain` đúng loại điểm (MART/MINIMART) không; (3) mặt
hàng đó có bị "Khóa All"/"Khóa theo kho" không (nếu có khai Bước 4) —
đang khoá thì LOẠI HẲN, đây là hành vi ĐÚNG THIẾT KẾ, không phải lỗi.

**"Mã NCC"/"Nhà cung cấp"/"Luồng giao hàng" không còn thấy trong báo cáo?**
ĐÃ BỎ HẲN theo yêu cầu người dùng (bản 11.61, không nằm trong khuôn file
mẫu Excel gốc — xem mục 2) — không phải lỗi, mặc định mới của báo cáo
KHÔNG còn 3 cột này. Trang "Danh sách hàng Core" VẪN cho khai các cột
`MaNCC`/`TenNCC`/`LuongGiaoHang` khi upload (không đụng tới cơ chế upload)
— chỉ là báo cáo không còn HIỂN THỊ lại 3 cột đó nữa.

**"Ngày nhập cuối" vẫn trống?** (bản 11.61 đã sửa cơ chế lấy dữ liệu, bản
11.69 sửa tiếp — lọc thiếu mã `133`, bản 11.70 đổi khoá BU_ID→STK_ID — xem
mục "Ngày nhập cuối (tự động...)" ở trên)

**BUG THẬT đã tìm ra và SỬA ở bản 11.71** (người dùng báo kèm ảnh chụp
thật production — "Ngày nhập cuối"/"SL đang đặt"/"Ngày đang đặt" VẪN
trống dù đã lên đủ bản 11.61/11.64/11.69/11.70) — NGUYÊN NHÂN THẬT, khác
HẲN mọi giả thuyết trước đó (domain sai tên/thiếu mã giao dịch/khoá sai
BU_ID): `lib/coreZeroStockRunner.js`/`lib/topSellingZeroStockRunner.js`
tra `ngayNhapCuoiByEntity`/`choNhapNccByEntity`/`daNhapNccByEntity` (từ
`lib/donDatHangTonKhoHelper.js`) BẰNG `entityCode`/`EntityCode` của domain
`tonkho_sku`/`banhang_sku` — đúng khoá `"<STK_ID>_<SKU_ID>"` (SKU_ID THÔ,
số nội bộ SKU_DEF, xem `MaThucThe` trong VIEW nguồn domain đó). Nhưng
domain `don_dat_hang` KHÔNG có cột SKU_ID thô ở đâu cả — chỉ có
`MaHangHienThi = SKU_DEF.SKU_CODE` (mã hàng HIỂN THỊ, vd "1002321389") —
nên `lib/donDatHangTonKhoHelper.js` chỉ dựng được khoá
`"<STK_ID>_<SKU_CODE>"`. SKU_ID và SKU_CODE là 2 cột HOÀN TOÀN KHÁC NHAU
trong `SKU_DEF` (JOIN qua SKU_ID nhưng giá trị khác hẳn) — 2 khoá này
KHÔNG BAO GIỜ khớp nhau, nên `.get(entityCode)` LUÔN trả `undefined` ở
MỌI dòng, bất kể dữ liệu nguồn đã đồng bộ đủ hay chưa — giải thích đúng
vì sao 4 lần sửa trước (11.61/11.64/11.69/11.70), dù mỗi lần đều sửa
ĐÚNG 1 lỗi thật khác trong luồng dữ liệu, "Ngày nhập cuối" vẫn trống
100% số dòng không trừ dòng nào.

**Cách sửa**: đổi khoá tra cứu ở 2 nơi gọi sang ĐÚNG không gian
`"<STK_ID>_<SKU_CODE>"` — dùng thẳng `MaChiNhanh`/`MaHangHienThi` (đã có
sẵn trên mỗi dòng tồn kho/bán hàng, cùng nguồn STK_ID/SKU_CODE với
`donDatHangTonKhoHelper.js`) thay vì `entityCode`/`EntityCode`. KHÔNG cần
sửa VIEW/schema/ETL gì — chỉ sửa code JS 2 file trên, `pm2 restart
hcrc-rp-server` là đủ, domain `don_dat_hang` đã có sẵn dữ liệu từ trước.

Nếu "Ngày nhập cuối"/"Chờ nhập (NCC)"/"Đã nhập hôm nay (NCC)" VẪN trống
sau khi lên bản 11.71 (restart đủ), kiểm tra tiếp theo đúng thứ tự: (1)
job "Đơn đặt hàng - nhập hàng (DSMART16)" đã từng đồng bộ dòng NHẬP (133
hoặc 333) cho ĐÚNG mã hàng/kho đó chưa (chưa từng nhập qua NCC thì KHÔNG
có dữ liệu để tra, không phải lỗi — mã hàng CHỈ từng "Điều chuyển" nội bộ
không qua NCC cũng rơi vào trường hợp này); (2) job đó đã đồng bộ VỚI cột
`MaKho` (bản 11.70)/`MaHangHienThi` (bản 9.95) chưa — job CŨ cần resync
lại (xem bc-don-dat-hang.md). Công thức/khoá nối chi tiết: xem
`rp-server/lib/donDatHangTonKhoHelper.js` hàm
`loadLatestReceivedDateMapByEntity()`/`expandToEntityMap()`.

**"SL đang đặt"/"Ngày đặt"/"Mã đang đặt" trống?** KHÔNG liên quan bug
11.71 ở trên — xem mục riêng "SL đang đặt"/"Ngày đặt"/"Mã đang đặt" trống
hết?" ngay dưới đây (tính năng CHƯA TỪNG được dựng xong, cần DBA xây VIEW
mới từ đầu, không phải lỗi code).

**"SL đang đặt"/"Ngày đặt"/"Mã đang đặt" trống hết?** TÍNH NĂNG CHƯA TỪNG
ĐƯỢC DỰNG XONG, không phải lỗi phát sinh mới. 3 cột này đọc từ
`pendingOrderDomain` (domain `core_dang_dat`, xem Bước 4 ở trên) — nhưng
CHƯA CÓ VIEW/job thật nào cho domain này — khung cột đã khai sẵn trên báo
cáo nhưng chưa từng có dữ liệu đổ vào. Khắc phục: cần DBA xác nhận lại
đúng bảng/cột thật (mẫu SQL ở Bước 4 dùng `RV_ORDER` CHỈ LÀ VÍ DỤ, ghi rõ
trong chính SQL đó — PHẢI đối chiếu lại với DBA xem đúng bảng nào mới
dùng được), viết VIEW thật trên DSMART16, rồi admin tạo job "Theo bảng"
tương ứng ở etl-admin theo đúng hướng dẫn Bước 4 — việc này CHƯA ai làm
từ trước tới nay, cần làm mới hoàn toàn. (Tương tự "Khóa All"/"Khóa theo
kho" nếu muốn lọc mặt hàng đang khoá.)

**Cột "Mã điểm" luôn trống?**
Kho đó CHƯA khai "Ánh xạ Điểm - STK_ID" — không bắt buộc phải khai (báo
cáo vẫn chạy đúng, chỉ là không hiện Mã điểm cho kho đó).

**Muốn đổi ngưỡng?**
Sửa `threshold` trong `DefinitionJson` qua rp-user, không cần sửa code.

**Chạy báo cáo bị lỗi Timeout (bản 9.81, theo sự cố thật người dùng gặp
19/10/2026 — "Lỗi request POST /api/reports/bc-core-ton-kho-0-minimart/run:
Timeout: Request failed to complete in 30000ms")?**
2 nguyên nhân THẬT đã xác định qua log `.pm2/logs/hcrc-rp-server-error.log`
(mã lỗi `ETIMEOUT`, đúng 30000ms = `DWH_REQUEST_TIMEOUT_MS` mặc định ở
`rp-server/db.js`) + `.pm2/logs/hcrc-etl-error.log` cùng thời điểm:

1. **Job đồng bộ "Tồn kho Chi tiết theo SKU - Live (DSMART16)"** — ĐÚNG
   domain mà báo cáo này đọc (`stockDomain`) — đang bị kẹt/lỗi liên tục
   ("bỏ qua lượt chạy này — lượt trước chưa xong", "Connection is closed
   — mã lỗi: ECONNCLOSED") NGAY LÚC báo cáo chạy. `etl/lib/upsert.js` ghi
   `dwh.ReportFacts` bằng transaction DELETE+MERGE có thể mang hàng nghìn
   dòng — nếu CSDL DWH CHƯA bật RCSI (`READ_COMMITTED_SNAPSHOT`, xem cảnh
   báo đầu `dwh/schema.sql`), SQL Server tự động LEO THANG khoá dòng lên
   khoá BẢNG trong lúc ETL đang ghi, chặn/làm treo MỌI SELECT khác (kể cả
   domain/báo cáo không liên quan) tới khi ETL ghi xong — đúng khớp báo
   cáo bị treo tới hết 30s rồi timeout.
2. Log cũng cho thấy nguồn "HaproFood 198 Lò Đúc" (172.16.74.45:1433,
   SERVER RIÊNG của đúng cửa hàng đó — KHÔNG chung với "BRG Mart L4 Sài
   Đồng", server 172.16.74.103, đã đính chính qua ảnh người dùng gửi)
   không kết nối được — đây là sự cố MẠNG/tường lửa phía server đó, KHÔNG
   liên quan trực tiếp tới báo cáo này (domain khác, và sau đó đã tự kết
   nối lại được), nhưng là dấu hiệu hạ tầng đang có vấn đề cùng lúc.

**Xử lý**:
- Ngay lập tức (không cần DBA): `pm2 restart hcrc-etl` — thoát trạng
  thái "đang chạy" bị kẹt trong bộ nhớ của job Tồn kho, rồi thử chạy lại
  báo cáo.
- Kiểm tra kết nối mạng/VPN/tường lửa tới 172.16.74.45:1433 (nếu vẫn báo
  lỗi) — việc của team hạ tầng/mạng, không phải lỗi phần mềm HCRC.
- **Khuyến nghị DBA (xử lý TRIỆT ĐỂ nguyên nhân gốc)** — kiểm tra CSDL
  DWH đã bật RCSI chưa (`SELECT is_read_committed_snapshot_on FROM
  sys.databases WHERE name = '<tên CSDL DWH>'`); nếu `0` (chưa bật), bật
  vào khung giờ bảo trì, KHÔNG có kết nối nào khác đang mở:
  ```sql
  ALTER DATABASE CURRENT SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;
  ```
  (`WITH ROLLBACK IMMEDIATE` huỷ MỌI giao dịch khác đang chạy trên CSDL
  đó — DBA tự chọn thời điểm, KHÔNG tự động chạy trong script triển khai
  vì đây là thay đổi cấu hình CSDL sản xuất). Sau khi bật, SELECT đọc bản
  snapshot (không chờ khoá của ETL ghi) — hết hẳn kiểu treo này.
- Tuỳ chọn (giải pháp tạm trong lúc chờ DBA xử lý RCSI) — tăng
  `DWH_REQUEST_TIMEOUT_MS` trong `.env` của rp-server (vd `60000`) rồi
  `pm2 restart hcrc-rp-server`, để chịu được query chậm hơn 1 chút —
  KHÔNG giải quyết gốc rễ nếu job ETL thật sự bị KẸT (không phải chỉ
  chậm), chỉ hữu ích nếu CSDL chỉ chậm hơn bình thường chứ không bị khoá
  hẳn.

**Bật RCSI rồi vẫn lỗi (bản 9.83 — SỬA CODE, nguyên nhân THẬT KHÁC, nặng
hơn RCSI)?** Người dùng bật RCSI xong báo cáo vẫn lỗi, lần này đổi sang
`TimeoutError: operation timed out for an unknown reason` tại
`node_modules/tarn/dist/PendingOperation.js` — hết hẳn connection pool
(không phải khoá bảng nữa), 3 việc cùng lúc đều fail kiểu này (báo cáo
Mart, Minimart, VÀ 1 job gửi email báo cáo theo lịch). Chẩn đoán bằng
`SELECT Domain, COUNT(*) FROM dwh.ReportFacts GROUP BY Domain ORDER BY
COUNT(*) DESC` — domain `tonkho_sku`/`tonkho_chitiet_sku` có
**5-11 TRIỆU dòng** (giữ lịch sử MỖI NGÀY, khác domain doanh thu TV chỉ
1 dòng/thực thể "cập nhật tại chỗ"). `loadLatestDimensionsForDomain()`
(`rp-server/lib/reportFactsHelpers.js`, dùng ở Bước 3 runner này +
`lib/stockThresholdRunner.js`/`lib/stockAlertRunner.js`) trước đây quét
KHÔNG giới hạn ngày (`ROW_NUMBER() OVER (PARTITION BY EntityCode ORDER
BY EventDate DESC)` trên TOÀN BỘ domain) để lấy đúng 1 dòng GẦN NHẤT/
thực thể — với domain triệu dòng, việc này giữ connection CSDL rất lâu;
vài báo cáo/job chạy cùng lúc là cạn hết pool (mặc định 10 connection,
xem `DWH_POOL_MAX` trong `.env`).

**Đã sửa**: thêm tham số tuỳ chọn `sinceDate` cho
`loadLatestDimensionsForDomain()` — CHỈ quét dữ liệu từ 35 ngày gần đây
trở lại (`daysAgoUTC(35)`, đủ dư so với chu kỳ đồng bộ hằng ngày, qua cả
đợt mất đồng bộ vài ngày liên tục) — áp dụng cho CẢ 3 nơi gọi quét
`stockDomain` (domain lớn); KHÔNG áp dụng cho lệnh gọi quét `chainDomain`
(domain nhỏ hơn hẳn, không nằm trong danh sách domain triệu dòng). Không
đổi kết quả đúng (dòng gần nhất/thực thể vẫn luôn nằm trong 35 ngày với
dữ liệu đồng bộ bình thường), chỉ bớt quét dữ liệu CŨ không cần tới.

**Sửa bản 9.83 rồi VẪN Timeout/cạn pool (bản 9.87 — chẩn đoán lại SÂU HƠN,
tìm ra lỗi THIẾU INDEX, không phải lỗi "quét thiếu bound" như 9.83)?**
Người dùng chạy script `resyncDoanhThuNganhHangLive.js` (mục không liên
quan) xong báo lại CẢ "bc-ton-kho-0" (Top bán chạy tồn kho=0) LẪN
"bc-core-ton-kho-0-mart" (báo cáo này, khối Mart) vẫn `TimeoutError...
tarn/PendingOperation.js` y hệt trước. Xem lại kỹ: bản 9.83 CHỈ sửa 1 hàm
(`loadLatestDimensionsForDomain` — quét TOÀN domain không lọc EntityCode,
dùng ở Bước 3 báo cáo này). Nhưng Bước 4 (VÀ "Top bán chạy tồn kho=0")
còn gọi 4 hàm KHÁC trong `reportFactsHelpers.js`
(`loadLatestMeasureBefore`/`loadLatestMeasure`/`loadLatestMeasureWithDate`/
`loadSumOnDate`) — các hàm này lọc `WHERE Domain = @domain AND EntityCode
IN (...)`, tưởng đã "hẹp" vì chỉ hỏi đúng vài trăm/nghìn mã hàng đang cần
(không phải TOÀN domain) — nhưng kiểm tra `dwh/schema.sql` phát hiện
**KHÔNG CÓ INDEX NÀO seek được theo cặp (Domain, EntityCode)**: khoá UNIQUE
có sẵn bắt đầu bằng `SourceSystem` (không có trong WHERE của 4 hàm này);
`IX_ReportFacts_Domain_Date` chỉ sort theo `(Domain, EventDate)`,
`EntityCode` CHỈ nằm ở phần INCLUDE (không seek được) — SQL Server vẫn
phải QUÉT TOÀN BỘ dòng của domain đó (lọc EventDate gần như không giảm gì
vì "trước hôm nay"/"đúng hôm nay" khớp hầu hết lịch sử) rồi mới lọc
EntityCode TRONG BỘ NHỚ. Với domain triệu dòng (`tonkho_sku`/
`tonkho_chitiet_sku`), mỗi lô tối đa 1900 mã hàng (`ENTITY_CODE_CHUNK_SIZE`)
chạy SONG SONG (`Promise.all`) — mỗi lô đều quét lại gần hết domain, giữ
connection rất lâu — vài báo cáo/job chạy cùng lúc cạn hết pool y hệt lỗi
9.83, dù ĐÃ bound 35 ngày ở bước khác.

**Đã sửa**: thêm index MỚI `IX_ReportFacts_Domain_Entity_Date` trên
`dwh.ReportFacts (Domain, EntityCode, EventDate DESC) INCLUDE (Measures)`
(xem `dwh/schema.sql`) — cho SQL Server SEEK thẳng đúng vài trăm/nghìn
EntityCode cần, không quét cả domain nữa. Áp dụng chung cho CẢ 4 hàm trên
→ sửa luôn CẢ báo cáo "Core stock = 0" LẪN "Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)"
(2 báo cáo cùng dùng chung `reportFactsHelpers.js`).

**Việc cần làm trên server**: chạy lại `dwh/schema.sql` trên `HCRC_DWH`
(script AN TOÀN chạy lại nhiều lần — mọi `CREATE`/`ALTER` đều có
`IF NOT EXISTS`, không đụng dữ liệu, không khoá bảng lâu vì chỉ TẠO INDEX
MỚI chứ không đổi dữ liệu hiện có). KHÔNG cần restart rp-server (chỉ đổi
CSDL, không đổi code application) — nhưng SAU KHI tạo index xong, chạy
lại thử báo cáo ngay để xác nhận hết Timeout.

**Chậm/timeout TRỞ LẠI sau bản 11.61 (bản 11.64 — ĐÚNG LỚP LỖI như bản
9.87, lần này do hàm MỚI chưa có index)**: người dùng báo "Core stock = 0
(Mart/Minimart)" VÀ "Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)" chậm/timeout trên
production. Nguyên nhân: bản 11.61 thêm hàm
`loadLatestReceivedDateByEntity()` (`lib/donDatHangTonKhoHelper.js`, cho
cột "Ngày nhập cuối") — lọc `Domain + LoaiGiaoDich='333'` rồi
`PARTITION BY MaDiem, MaHangHienThi ORDER BY EventDate DESC` trên domain
`don_dat_hang` (`KeepHistory=1`, tích luỹ nhiều năm, KHÔNG giới hạn ngày —
đúng yêu cầu nghiệp vụ, không bounded được). Lúc thêm hàm, CHƯA thêm
index composite đúng mẫu lọc/PARTITION BY của nó — 3 index đơn cột sẵn có
(`LoaiGiaoDich`/`MaDiem`/`MaHangHienThi`) không đủ, SQL Server phải
key-lookup lại cho MỖI dòng khớp `LoaiGiaoDich='333'` (có thể rất nhiều
dòng, tích luỹ nhiều năm) — y hệt cách lỗi bản 9.87 đã xảy ra, chỉ khác ở
hàm/truy vấn cụ thể.

**Đã sửa**: thêm index MỚI `IX_ReportFacts_LoaiGiaoDich_MaDiem_MaHangHienThi`
trên `dwh.ReportFacts (LoaiGiaoDich, MaDiem, MaHangHienThi, EventDate DESC)
INCLUDE (Domain)` (xem `dwh/schema.sql`) — SQL Server seek thẳng theo
đúng 3 cột lọc/PARTITION BY, không cần key-lookup nữa, VÀ đã sẵn đúng thứ
tự `ORDER BY EventDate DESC` nên không cần Sort thêm cho window function.

**Việc cần làm trên server**: chạy lại `dwh/schema.sql` trên `HCRC_DWH`
(an toàn, chỉ tạo thêm 1 index mới, không đụng dữ liệu/index cũ). KHÔNG
cần restart rp-server. Chạy lại thử "Core stock = 0" và "Top bán chạy
đang tồn kho = 0" ngay sau khi tạo index xong để xác nhận hết chậm/timeout.

## Ghi chú kỹ thuật (cho ai cần đọc code)

- Bộ máy tính toán: `rp-server/lib/coreZeroStockRunner.js`
  (`SourceType='coreZeroStock'`).
- Đọc danh sách Core: `rp-server/lib/coreItemList.js` (đọc
  `etl.CoreItemList` qua pool `ETL_DIEM_STK`, cache 60s).
- Tra ngược "Mã điểm": dùng lại `rp-server/lib/diemStkMapping.js` (không
  cần job/cấu hình riêng).
- Các hàm đọc `dwh.ReportFacts` dùng chung với báo cáo "Top bán chạy tồn
  kho=0": `rp-server/lib/reportFactsHelpers.js`.
- "Ngày nhập cuối" tự động (bản 11.61, domain `don_dat_hang`):
  `rp-server/lib/donDatHangTonKhoHelper.js` (hàm
  `loadLatestReceivedDateMapByEntity()`, dùng CHUNG khoá nối với cơ chế
  "Chờ nhập/Đã nhập (NCC)" ở `bc-ton-kho-0.md`) — xem `bc-don-dat-hang.md`
  cho VIEW/job nguồn.
- Import/xuất danh sách Core: `etl/lib/coreItemListImport.js`,
  `etl/routes/admin/coreItemList.js`.
- Script tạo báo cáo: `rp-server/scripts/seedCoreZeroStockReports.js`.
