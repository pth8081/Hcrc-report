# Báo cáo `bc-ke-hoach-nhap-hang` — "Báo cáo Kế hoạch nhập hàng"

Tài liệu triển khai riêng cho báo cáo MỚI (bản 12.28, theo yêu cầu người
dùng — gửi kèm file Excel mẫu "Báo cáo đặt hàng" đang dùng thủ công hàng
tháng) — đọc file này TRƯỚC khi sửa
`rp-server/lib/kehoachNhapHangCore.js`/`kehoachNhapHangRunner.js`,
`rp-server/scripts/seedKeHoachNhapHangReport.js`,
`etl/scripts/seedNhapHangChinhanhSync.js`, hoặc VIEW nguồn.

## 1. Báo cáo này làm gì

File Excel mẫu gốc (~40 cột: Tồn đầu kỳ/Tồn Nonmoving/Tồn trưng bày tối
thiểu/Chỉ tiêu bán/Giá vốn tạm tính/lịch sử 6 tháng/"Add in" phân bổ theo
tỷ trọng/cờ điều chỉnh thủ công từng siêu thị...) là 1 bảng KẾ HOẠCH đầy
đủ, PHẦN LỚN các cột là **số liệu nhập tay/định mức thủ công mỗi tháng**
(không phải dữ liệu giao dịch tự động) — xem trao đổi đầy đủ trong phiên
làm việc tạo báo cáo này.

**Theo yêu cầu NGƯỜI DÙNG (đã chốt qua nhiều vòng AskUserQuestion)**, báo
cáo hệ thống này **CHỈ làm đúng 4 cột**, 1 dòng/siêu thị/khoảng ngày báo
cáo:

| Cột | Nguồn | Tự động? |
|---|---|---|
| Kế hoạch | Admin nhập tay/upload Excel mỗi tháng (`dwh.SalesTargets`, domain `sales-targets-kehoach-nhap-hang`) | KHÔNG |
| Đã nhập NCC | Domain MỚI `nhaphang_chinhanh` (STRANS, TRANS_CODE 133+333 trừ 114+115+314+315) | CÓ |
| Nhận từ HUB | CÙNG domain trên (STRANS, TRANS_CODE 310 — điều chuyển nội bộ) | CÓ |
| GT chờ giao (7 ngày QUA) | Domain `don_dat_hang` đã có (đơn CÒN MỞ, TrangThai "Chưa nhập"/"Đã nhập 1 phần", lọc `NgayGiao` trong 7 NGÀY VỪA QUA — **KHÔNG phải 7 ngày tới**, NGƯỜI DÙNG XÁC NHẬN RÕ: đơn TRỄ HẸN chưa nhận, không phải đơn sắp tới) | CÓ |

**TẤT CẢ các cột khác của file mẫu gốc (Tồn đầu/Tồn Nonmoving/Tồn trưng
bày tối thiểu/Chỉ tiêu bán+Giá vốn tạm tính (công thức riêng)/lịch sử 6
tháng/"Add in"/tỷ trọng FF/cờ điều chỉnh thủ công/sheet "DIO MCH2")
**KHÔNG làm** — NGƯỜI DÙNG XÁC NHẬN bỏ qua hẳn, không phải thiếu sót.

**Cột "Kế hoạch" lấy từ đâu (dành cho người xem báo cáo, không rành kỹ
thuật)** — số Kế hoạch KHÔNG tự tính được, do con người tự nhập mỗi tháng
tại etl-admin → **"Kế hoạch nhập hàng"** (xem mục 2b bên dưới để biết
đúng cột cần điền). Nếu 1 siêu thị/tháng hiện trống ở cột "Kế hoạch" —
nghĩa là **CHƯA ai nhập Kế hoạch cho ĐÚNG siêu thị/tháng đó**, KHÔNG phải
lỗi báo cáo. Liên hệ người lập kế hoạch để nhập bổ sung, không cần báo
IT/Dev.

**"GT chờ giao" tính thế nào**: với từng mã hàng trong từng đơn có ngày giao dự kiến trong 7 ngày vừa qua, lấy Giá trị đặt trừ Giá trị đã nhận, chỉ giữ phần còn thiếu, rồi cộng theo siêu thị. Từ bản 14.97 mã
kho được cắt dấu cách ở cuối trước khi tìm siêu thị (DSMART lưu "12801       "). Trước đó không khớp nên cột này nhiều khả năng luôn bằng 0. Cột này trừ theo tiền: nhận đủ hàng mà giá nhập
thấp hơn giá đặt thì phần chênh giá vẫn tính là còn chờ.

**Chọn khoảng ngày cũ (bản 14.97)**: "Đã nhập NCC", "Nhận từ HUB" chỉ có số từ ngày hệ thống bắt đầu đồng bộ. Chọn khoảng ngày sớm hơn thì tiêu đề ghi "có số từ ngày dd/mm/yyyy" và web có câu nhắc. Số
bằng 0 ở các ngày trước đó là chưa có dữ liệu, không phải không nhập hàng.

**"Là kho HUB"** — cột THAM KHẢO thêm (không có trong yêu cầu gốc nhưng
cần để người xem tự nhận biết dòng nào là 1 trong 5 siêu thị đóng vai trò
kho trung chuyển) — đọc từ `etl.HubStores` (trang "Siêu thị HUB",
etl-admin), KHÔNG tự động loại trừ/cộng dồn gì dựa trên cờ này.

### ⚠️ CẢNH BÁO QUAN TRỌNG — dòng "Tổng" có thể TRÙNG SỐ cho phần điều chuyển HUB→mini

NGƯỜI DÙNG TỰ PHÁT HIỆN RA VẤN ĐỀ NÀY khi trao đổi tạo báo cáo (không phải
lỗi code): 5 siêu thị HUB mua hàng từ NCC RỒI điều chuyển tiếp xuống các
kho mini. Dòng "Tổng" ở cuối báo cáo **CỘNG THẲNG** cột "Đã nhập NCC" +
"Nhận từ HUB" của **MỌI siêu thị** (gồm cả 5 HUB) — nghĩa là:
- Số **CỦA TỪNG SIÊU THỊ RIÊNG LẺ** (lọc đúng 1 siêu thị) LUÔN ĐÚNG.
- Dòng **"Tổng" (mọi siêu thị cộng lại)** sẽ **CAO HƠN THỰC TẾ hàng đã
  mua từ bên ngoài vào** — vì 1 lô hàng HUB mua từ NCC (tính 1 lần ở cột
  "Đã nhập NCC" của chính HUB đó) RỒI điều chuyển xuống mini (tính THÊM 1
  lần nữa ở cột "Nhận từ HUB" của mini) bị cộng 2 LẦN vào dòng Tổng.

**Đã trao đổi với người dùng (AskUserQuestion)** — ĐÂY LÀ ĐÁNH ĐỔI ĐÃ CHẤP
NHẬN, KHÔNG PHẢI LỖI CẦN SỬA: muốn tránh trùng hoàn toàn cần biết chính
xác bao nhiêu % hàng HUB mua về là ĐỂ TỰ BÁN (không điều chuyển) — dữ liệu
hiện có KHÔNG tách được việc này. Người xem báo cáo cần tự loại trừ 5 dòng
"Là kho HUB = Có" khỏi phép tính "tổng hàng nhập từ bên ngoài vào toàn
chuỗi" nếu cần con số đó — báo cáo KHÔNG tự làm việc này thay.

### ⚠️ CẢNH BÁO QUAN TRỌNG — "Nhận từ HUB" tính TẤT CẢ giao dịch 310, KHÔNG lọc được theo đúng 5 kho HUB

**ĐÃ ĐIỀU TRA KỸ, KHÔNG PHẢI THIẾU SÓT** — ý định BAN ĐẦU (theo đúng yêu
cầu người dùng) là CHỈ tính giao dịch `TRANS_CODE='310'` có NGUỒN (kho đã
chuyển hàng đi) nằm trong đúng 5 siêu thị HUB (`etl.HubStores`), KHÔNG
phải MỌI giao dịch 310 bất kể nguồn. Đã thử NHIỀU cách xác định "kho
nguồn" của 1 dòng 310 trên `dbo.STRANS` (DSMART16) qua SQL thật, TẤT CẢ
ĐỀU KHÔNG RA:
1. `SUPP_ID` của dòng 310 — LUÔN TRỐNG.
2. `REF` của dòng 310 (dạng `"<4 số>-<chuỗi 18 ký tự>"`, vd
   `3079-306003342612000007`) — JOIN phần sau dấu `-` vào `TRANS_NUM` của
   CHÍNH bảng `STRANS` (cả 2 chiều: dòng 310 tham chiếu TỚI, hoặc có dòng
   khác tham chiếu NGƯỢC LẠI) — KHÔNG khớp dòng nào.
3. Phần `"<4 số>"` trước dấu `-` trong `REF` — THỬ xem có phải mã kho
   (`STK_ID`) bị mất số 0 đầu không (`RTRIM(STK_ID) LIKE '%3079'`...) —
   KHÔNG khớp dòng nào trong `dbo.STOCK`.

**NGƯỜI DÙNG XÁC NHẬN SAU KHI THẤY KẾT QUẢ ĐIỀU TRA TRÊN** (nguyên văn):
"Chọn 1 [tính TẤT CẢ giao dịch 310] vì ncc ghi thẳng về khi đích nên chọn
hub để biết nguồn hub tổng là bao nhiêu nhé. Dsmart có đích giao dịch
310" — tức DSmart CHỈ ghi nhận ĐÍCH (kho nhận) của giao dịch 310, KHÔNG
ghi nhận nguồn theo cách có thể tra cứu được qua SQL — vậy KHÔNG THỂ lọc
theo nguồn ở tầng VIEW/dữ liệu. **CHẤP NHẬN** dùng công thức RỘNG (tính
MỌI giao dịch 310 ở MỌI siêu thị, không phân biệt nguồn) làm con số XẤP
XỈ "tổng điều chuyển nội bộ nhận được" — cột "Là kho HUB" (`etl.HubStores`)
CHỈ còn ý nghĩa THAM KHẢO (biết siêu thị nào đóng vai trò HUB để tự loại
trừ khi tính Tổng, xem cảnh báo phía trên), KHÔNG dùng để lọc giao dịch
310 theo nguồn (không làm được).

Nếu SAU NÀY bên vận hành/triển khai DSmart xác định được đúng bảng/cột
lưu "kho nguồn" của giao dịch điều chuyển nội bộ — có thể sửa lại
`V_HCRC_NHAPHANG_CHINHANH` để lọc chính xác hơn, không cần đổi cấu trúc gì
khác (chỉ thêm điều kiện `WHERE` cho `GiaTriNhapHub`).

**Đơn đã huỷ (bản 14.93)**: phiếu nhập, đơn đặt hàng đã huỷ trên DSMART thì không tính, kể cả huỷ sau khi đã lên báo cáo. Huỷ trong hôm nay hoặc hôm qua thì hết trên báo cáo sau khoảng 15 đến 30 phút, ngày
cũ hơn trong tháng thì trễ nhất sáng hôm sau. Siêu thị bị huỷ hết phiếu nhập
của 1 ngày thì chờ khoảng 24 giờ. Chi tiết: `hướng_dẫn_báo_cáo.md` mục 16.3.

## 2. Nguồn dữ liệu

### 2a. "Đã nhập NCC" / "Nhận từ HUB"

VIEW MỚI `dbo.V_HCRC_NHAPHANG_CHINHANH` trên CSDL `DSMART16` — xem SQL đầy
đủ tại "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Nhập hàng chi
nhánh (DSMART16 trung tâm).sql". Mức TỔNG theo (siêu thị, ngày) — KHÔNG
theo mã hàng/ngành hàng/NCC (nhẹ hơn nhiều domain `nhaphang_sku_nganhhang`
đã có, vì báo cáo này không cần chi tiết đó).

Công thức (NGƯỜI DÙNG XÁC NHẬN nguyên văn: *"Giá trị nhập hàng:
333+133-314-315-114-115+310"*):
- `GiaTriNhapNcc` = SUM(133+333) − SUM(114+115+314+315) — ĐÚNG công thức
  đã chốt ở domain `nhaphang_sku_nganhhang` (xem "báo cáo doanh thu-nhập
  hàng theo ngành hàng.md" mục 2) — KHÔNG gồm mã `113` (NGƯỜI DÙNG XÁC
  NHẬN dùng đúng domain cũ, không cần thêm 113).
- `GiaTriNhapHub` = SUM(310) — mã "nhận điều chuyển nội bộ từ HUB".

**NGƯỜI DÙNG XÁC NHẬN RIÊNG (qua AskUserQuestion) — KHÔNG thêm mã 310 vào
2 VIEW/báo cáo "Nhập hàng theo Mã hàng-Ngành hàng"/"Nhập hàng theo ngành
hàng" ĐANG CHẠY** (domain `nhaphang_sku_nganhhang`/`nhaphang_nganhhang`) —
lý do đúng y hệt cảnh báo "Tổng" ở mục 1: thêm 310 vào đó sẽ làm "Tổng
toàn chuỗi" (không lọc siêu thị) của 2 báo cáo ĐANG TIN CẬY bị tính trùng.
KHÔNG đụng, KHÔNG resync lịch sử của 2 domain đó.

### 2b. "Kế hoạch"

`dwh.SalesTargets`, domain `sales-targets-kehoach-nhap-hang`, định dạng
"generic" (`MaSieuThi` + `Thang` + cột `KeHoachNhap`) — DÙNG LẠI NGUYÊN
hạ tầng đã có (`etl/lib/salesTargetsImport.js`/`etl/routes/admin/salesTargets.js`),
KHÔNG viết import/schema riêng. Admin upload qua etl-admin trang "Kế
hoạch nhập hàng" (menu `sales-targets-kehoach-nhap-hang`).

⚠️ **SỬA LỖI THẬT phát hiện qua review độc lập** — `dwh.SalesTargets` lưu
`PeriodMonth` = NGÀY 1 của tháng. Nếu truyền thẳng khoảng ngày báo cáo
(có thể là khoảng NGẮN giữa tháng, vd 7 ngày của cột "GT chờ giao") vào
`runSalesTargetsBlockRange(..., range.from, range.to)` thì
`PeriodMonth BETWEEN @from AND @to` sẽ KHÔNG khớp được dòng
`PeriodMonth`=ngày-1 của tháng đó → cột "Kế hoạch" hiện TRỐNG SAI dù
admin ĐÃ upload chỉ tiêu tháng đó. Đã sửa: đưa `range.from`/`range.to` về
đầu tháng (`firstOfMonth()`) TRƯỚC khi gọi `runSalesTargetsBlockRange()`
— mirror đúng cách `lib/doanhThuMtdKeHoachRunner.js`/
`lib/doanhThuNganhHangMtdKeHoachRunner.js` đã làm khi đọc CÙNG định dạng
"generic" này.

### 2c. "GT chờ giao"

Domain `don_dat_hang` ĐÃ CÓ (xem "bc-don-dat-hang.md"). **SỬA LẠI qua
review độc lập, 2 VÒNG**:
- Vòng 1: bản ĐẦU lọc theo dimension `TrangThai` ('C'/'P') rồi
  `SUM(ThanhTien)` thẳng là SAI (1 đơn "Đã nhập 1 phần" có CẢ dòng ĐẶT lẫn
  dòng NHẬN cùng mang `TrangThai` đó, cộng chung ra GẤP ĐÔI).
- Vòng 2: bản sửa lần 1 gộp theo ĐÚNG 1 đơn (`MaKho`+`SoDon`, bỏ qua
  `MaHang`) vẫn SAI với đơn CÓ NHIỀU MÃ HÀNG — 1 mã hàng giao THỪA
  (`GiaTriNhap` > `GiaTriDat` của riêng mã đó) bị cộng gộp CHUNG với mã
  hàng khác còn THIẾU trong CÙNG đơn trước khi trừ, gây BÙ TRỪ ẢO giữa 2
  mã hàng khác nhau → ẩn bớt phần còn thiếu thật của mã hàng kia (ĐÚNG
  cảnh báo PHẢI trừ ở cấp MÃ HÀNG rồi mới cộng phần dương, KHÔNG cộng dồn
  trước rồi mới trừ ở cấp đơn — ghi rõ trong `lib/purchaseOrderRunner.js`
  tại `aggregateByOrder()`).

Công thức ĐÚNG (bản hiện tại), mirror Y HỆT
`lib/purchaseOrderRunner.js:aggregateByOrder()` ("So sánh đặt–nhận", đã
chốt với người dùng bản 10.12) — gộp theo ĐÚNG TỪNG MÃ HÀNG trong đơn:
- Gộp theo (`MaKho` + `SoDon` + `MaHang`, dimension `LoaiGiaoDich`).
- `GiaTriDat` = SUM(`ThanhTien`) của dòng ĐẶT (`LoaiGiaoDich` 130/330)
  CỦA ĐÚNG MÃ HÀNG đó trong đơn.
- `GiaTriNhap` = SUM(`ThanhTien`) của dòng NHẬN (`LoaiGiaoDich` 133/333)
  CỦA ĐÚNG MÃ HÀNG đó trong đơn.
- "Còn thiếu của mã hàng" = `GiaTriDat − GiaTriNhap` (CHỈ giữ > 0 — mã
  hàng đã nhận ĐỦ hoặc nhận THỪA không tính là "còn chờ"), rồi CỘNG các
  phần còn thiếu (đã lọc dương) của MỌI mã hàng trong đơn/siêu thị lên
  thành "GT chờ giao" — KHÔNG cộng `GiaTriDat`/`GiaTriNhap` thô ở cấp đơn
  trước khi trừ.
- `NgayGiao` (= `DUE_DATE`, ngày giao DỰ KIẾN) lấy từ DÒNG ĐẶT của mã
  hàng đó trong đơn — lọc trong khoảng [ngày "đến" của bộ lọc báo cáo trừ
  7, ngày "đến" đó] — **7 NGÀY VỪA QUA (quá khứ)**, KHÔNG phải 7 ngày tới.

⚠️ **SỬA LỖI THẬT phát hiện qua review độc lập** — bản ĐẦU chỉ chặn ĐẦU
DƯỚI của `EventDate` (`>= eventDateBound`), KHÔNG chặn đầu trên. Khi chạy
báo cáo cho 1 kỳ QUÁ KHỨ, dòng NHẬN (133/333) phát sinh SAU ngày "đến"
của kỳ đó (nhưng trước lúc chạy báo cáo) vẫn bị cộng vào `GiaTriNhap`,
làm "Còn thiếu của mã hàng" GIẢM ẢO — đơn THẬT SỰ còn chờ giao tại đúng
thời điểm "đến ngày" biến mất khỏi báo cáo vì sau đó mới nhận. Đã sửa:
thêm `AND EventDate <= @toDate` vào điều kiện lọc domain `don_dat_hang`
TRƯỚC khi khử trùng/gộp theo mã hàng — chỉ tính đúng các dòng ĐÃ PHÁT
SINH tại/trước thời điểm báo cáo.

⚠️ `don_dat_hang` có **2 SourceSystem chồng lấn** (job Live + "Lịch sử
(DSMART16_EOM)", xem `etl/scripts/seedDonDatHangHistorySync.js`) — PHẢI
khử trùng (EntityCode,EventDate) TRƯỚC khi lọc/cộng dồn (xem
`lib/kehoachNhapHangCore.js:fetchChoGiao()`, cùng kỹ thuật
`lib/reportEngine.js:DEDUP_PARTITION_KEY` đã sửa ở bản 12.27) — nếu KHÔNG
khử trùng, "GT chờ giao" sẽ TÍNH GẤP ĐÔI cho những đơn rơi vào vùng đệm
chồng lấn. **Vòng 3 review độc lập** phát hiện bản ĐẦU `PARTITION BY
EntityCode, EventDate` dùng thẳng cột gốc (KHÔNG qua CASE NULL-safe của
`DEDUP_PARTITION_KEY`) — SQL Server coi MỌI dòng `EntityCode` NULL cùng 1
nhóm, ROW_NUMBER() chỉ giữ 1 dòng/ngày cho TẤT CẢ đơn có `EntityCode`
NULL (dữ liệu lịch sử cũ/lỗi), làm MẤT dữ liệu thật thay vì nhân đôi —
sửa lại IMPORT trực tiếp hằng số `DEDUP_PARTITION_KEY` từ
`lib/reportEngine.js` (không copy tay biểu thức) để tránh lệch nhau về
sau nếu công thức NULL-safe đó đổi.

`lib/purchaseOrderRunner.js` (các báo cáo Đơn đặt hàng, Đơn nhập hàng) đọc cùng nguồn `don_dat_hang` và từng cộng trùng như trên; đã sửa ở bản 14.97.

### 2d. "Là kho HUB"

`etl.HubStores` (trang "Siêu thị HUB", etl-admin) — mirror Y HỆT
`etl.NsoStores`/"Siêu thị NSO" đã có, xem `etl-db/schema.sql`.

### 2e. Phạm vi siêu thị theo người dùng (`__storeScope`)

⚠️ **SỬA LỖI THẬT phát hiện qua review độc lập** — bản ĐẦU
`loadKeHoachNhapHangData()` bỏ sót hoàn toàn `filterValues.__storeScope`
(SERVER tự gắn theo `app.UserStoreAccess` của người đang gọi, xem
`routes/reports.js`, KHÔNG tin client tự khai — null = "Toàn bộ" (HO),
mảng MaDiem = CHỈ xem đúng các siêu thị đó) — khiến người dùng bị giới
hạn chỉ xem 1/vài siêu thị vẫn thấy ĐỦ số liệu MỌI siêu thị trong báo
cáo này (cả trên màn hình lẫn khi xuất Excel/PDF) — RÒ RỈ dữ liệu. Đã
sửa: dữ liệu báo cáo này đã ở ĐÚNG cấp mã Điểm chuẩn
(`for (const [maDiem, ...] of diemMapping)`) — lọc TRỰC TIẾP
`storeScope.has(maDiem)` ngay trong vòng lặp, KHÔNG cần
`resolveStoreScopeStkIds()` (hàm đó dùng cho báo cáo hiển thị ở cấp
STK_ID như `lib/voucherThuHoiRunner.js`, KHÁC báo cáo này).

### 2f. Nhóm "Mart"/"Minimart" + dòng "TỔNG LFL"/"Tổng chuỗi" (bản 12.32)

**Theo yêu cầu người dùng** (gửi kèm file Excel mẫu "Báo cáo nhập hàng" có
cấu trúc 3 cấp Vùng QL > Mart/Minimart > siêu thị) — **NGƯỜI DÙNG XÁC
NHẬN qua AskUserQuestion**: CHỈ làm 2 cấp (Mart/Minimart), BỎ cấp Vùng QL.

- **Nhóm Mart/Minimart/Kho** — đọc `LoaiChuoi` ('MART'/'MINIMART'/'KHO',
  admin tự khai ở etl-admin → "Ánh xạ Điểm - STK_ID") — DÙNG LẠI NGUYÊN
  cột đã có sẵn trong hệ thống (đã dùng cho nhiều báo cáo khác, vd "Báo
  cáo kinh doanh theo tuần", "Core stock = 0"), KHÔNG tạo cột/bảng mới.
  Mã Điểm khai `LoaiChuoi='KHO'` (kho tổng/kho trung chuyển, vd 5 siêu
  thị HUB) hiện ở NHÓM RIÊNG "KHO" — **KHÁC** `lib/kinhDoanhTuanRunner.js`/
  `lib/khachHangTuanRunner.js` (2 báo cáo DOANH THU, LOẠI HẲN 'KHO' ra
  khỏi báo cáo vì kho không có doanh thu bán lẻ) — báo cáo NÀY là "Kế
  hoạch NHẬP HÀNG", kho/HUB VẪN có "Đã nhập NCC" thật (chính là tiền đề
  của cột "Nhận từ HUB"/"Là kho HUB") nên KHÔNG loại bỏ, chỉ tách nhóm
  riêng đúng tên. Siêu thị CHƯA khai `LoaiChuoi` (khác với ĐÃ khai
  `KHO`) mới rơi vào nhóm "CHƯA PHÂN LOẠI MART/MINIMART" (không bị ẩn/
  loại bỏ).
- **"TỔNG LFL"** — dùng ĐÚNG quy ước "LFL" đã có sẵn trong hệ thống: Tổng
  chuỗi TRỪ các siêu thị nằm trong danh sách "Siêu thị NSO" (`etl.NsoStores`,
  admin tự khai ở etl-admin — siêu thị mới mở/chưa ổn định, không so sánh
  được) — mirror `lib/doanhThuMtdKeHoachRunner.js`/`lib/nganhHangBrgRunner.js`,
  KHÔNG tự nghĩ định nghĩa LFL riêng cho báo cáo này.
- **Vị trí 2 dòng tổng hợp** — đặt Ở CUỐI bảng (không phải đầu như file
  mẫu gốc) — theo ĐÚNG quyết định đã chốt trước đó cho báo cáo khác
  (`lib/doanhThuMtdKeHoachRunner.js` bản 12.16: người dùng xem trên web dễ
  tưởng nhầm dòng tổng hợp là dữ liệu đầu tiên, nên chuyển xuống cuối).

Cấu trúc cuối cùng (từ trên xuống): tiêu đề nhóm "MART" → các siêu thị
Mart → "TỔNG MART" → tiêu đề nhóm "MINIMART" → các siêu thị Minimart →
"TỔNG MINIMART" → (nhóm "KHO" nếu có → "TỔNG KHO") → (nhóm "CHƯA PHÂN
LOẠI..." nếu có) → "TỔNG LFL" → "Tổng chuỗi (N siêu thị)" (dòng Tổng cuối
cùng, thay cho dòng "Tổng" đơn giản trước đây).

⚠️ **SỬA LỖI THẬT phát hiện qua review độc lập** — bản ĐẦU dùng
`applyDisplayCap()` (cơ chế cắt bớt số dòng hiện trên web khi bộ lọc quá
rộng) TRƯỚC khi gộp nhóm — SAI, vì `lib/reportCellFormat.js` ghi RÕ hàm
đó "DÙNG CHUNG cho MỌI runner PHẲNG (không có dòng
`__isSectionHeader`/`__isSubtotal`)" — cắt trước rồi mới gộp nhóm khiến
"TỔNG MART"/"TỔNG MINIMART" chỉ cộng đúng phần ĐÃ BỊ CẮT, trong khi "TỔNG
LFL"/"Tổng chuỗi" vẫn cộng ĐỦ — 2 khối số không khớp nhau, gây hiểu nhầm.
Đã sửa: BỎ HẲN `applyDisplayCap()` — mirror ĐÚNG mọi báo cáo có nhóm/
subtotal khác trong dự án (`lib/kinhDoanhTuanRunner.js`/
`lib/khachHangTuanRunner.js`...), KHÔNG báo cáo nào trong số đó dùng cơ
chế cắt này (số siêu thị thực tế của 1 chuỗi bán lẻ không đủ lớn để cần
cắt khi hiển thị web).

Không cần đổi schema/API — CHỈ đổi `lib/kehoachNhapHangCore.js`
(thêm `loaiChuoi`/`isNso` vào mỗi dòng, đọc từ `loadDiemStkMapping()`/
`lib/nsoStores.js:loadNsoMaDiemSet()` đã có sẵn) và
`lib/kehoachNhapHangRunner.js` (gộp nhóm + 2 dòng tổng hợp cuối bảng).

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` — thêm giá trị `'kehoachNhapHang'` vào CHECK constraint `CK_ReportCatalog_SourceType` | DBA |
| 2 | Chạy `etl-db/schema.sql` trên CSDL `HCRC_ETL` — tạo bảng `etl.HubStores` | DBA |
| 3 | Chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Nhập hàng chi nhánh (DSMART16 trung tâm).sql" trên CSDL `DSMART16` | DBA |
| 4 | `git pull origin main` | IT/Dev |
| 5 | `pm2 restart hcrc-etl` (nạp route `/admin/hub-stores`, `/admin/sales-targets-kehoach-nhap-hang` mới) | IT/Dev |
| 6 | `cd etl-admin && npm run build`, copy `dist/` mới (2 trang mới "Siêu thị HUB"/"Kế hoạch nhập hàng") | IT/Dev |
| 7 | Chạy `node etl/scripts/seedNhapHangChinhanhSync.js` (thư mục `etl/`) — tạo job đồng bộ domain `nhaphang_chinhanh` | Admin etl-admin / IT-Dev |
| 8 | Vào etl-admin → "Siêu thị HUB", khai đúng 5 Mã Điểm là kho HUB | Admin nghiệp vụ |
| 9 | Vào etl-admin → "Kế hoạch nhập hàng", upload Excel kế hoạch tháng hiện tại (MaSieuThi/Thang/KeHoachNhap) — có thể làm SAU, báo cáo vẫn chạy được, chỉ thiếu cột "Kế hoạch" | Admin nghiệp vụ |
| 10 | `pm2 restart hcrc-rp-server` (nạp SourceType `kehoachNhapHang` mới) | IT/Dev |
| 11 | Chạy `node rp-server/scripts/seedKeHoachNhapHangReport.js [menuCode]` (thư mục `rp-server/`, mặc định `reports-van-hanh` — "Báo cáo vận hành", đổi từ `reports-mua-hang` theo yêu cầu người dùng 07/12/2026 SAU KHI đã lên production ở menu cũ) — tạo/CẬP NHẬT báo cáo (chạy lại idempotent để CHUYỂN menu cho báo cáo đã có) | IT/Dev |
| 12 | Gán quyền xem báo cáo `bc-ke-hoach-nhap-hang` (Hệ thống → Phân quyền) | Admin rp-user |
| 13 | Kiểm tra theo mục 4 dưới đây | IT/Dev |

Bước 7 tự kiểm tra VIEW đã tồn tại đúng cột cần thiết trước khi tạo job —
báo lỗi rõ ràng nếu chưa chạy bước 3.

## 4. Cách kiểm tra sau khi triển khai

1. Mở menu đã chọn ở bước 11 (mặc định "Báo cáo Mua hàng") → phải thấy
   "Báo cáo Kế hoạch nhập hàng".
2. Chọn "Khoảng ngày báo cáo" (1 tháng bất kỳ đã có dữ liệu nhập hàng) →
   bấm "Lọc" — phải thấy nhiều dòng (1 dòng/siêu thị), cột "Đã nhập NCC"
   có số (nếu tháng đó siêu thị có hoạt động nhập hàng thật).
3. Với 1 trong 5 siêu thị đã khai "Là kho HUB" — cột "Là kho HUB" phải
   hiện "Có".
4. Đối chiếu "Đã nhập NCC" của 1 siêu thị bất kỳ với TỔNG cột "Giá trị
   nhập" của báo cáo "Nhập hàng theo Mã hàng-Ngành hàng" (lọc đúng siêu
   thị đó + cùng khoảng ngày + chọn ĐỦ 6 mã Kênh mua) — 2 số PHẢI KHỚP
   TUYỆT ĐỐI (cùng công thức, chỉ khác mức chi tiết).
5. Nếu đã upload Kế hoạch (bước 9) — cột "Kế hoạch" phải hiện đúng số đã
   nhập cho đúng siêu thị/tháng đó.
6. Bảng phải hiện tiêu đề nhóm "MART"/"MINIMART" (+ "KHO" nếu có mã Điểm
   khai `LoaiChuoi='KHO'`; siêu thị CHƯA khai `LoaiChuoi` ở "Ánh xạ Điểm -
   STK_ID" mới rơi vào nhóm "CHƯA PHÂN LOẠI MART/MINIMART") + 1 dòng
   "TỔNG MART"/"TỔNG MINIMART"/"TỔNG KHO" ngay sau mỗi nhóm, và 2 dòng
   CUỐI BẢNG "TỔNG LFL"/"Tổng chuỗi (N siêu thị)".
7. "TỔNG LFL" phải NHỎ HƠN HOẶC BẰNG "Tổng chuỗi" (bằng nhau khi KHÔNG có
   siêu thị nào trong "Siêu thị NSO" ở khoảng ngày đang xem).
8. Mở 1 siêu thị có đơn đặt hàng trễ hẹn thật (NgayGiao đã qua, chưa nhận
   đủ) trong 7 ngày gần đây — cột "GT chờ giao" phải có số khác 0.
9. Dòng "Tổng chuỗi" ở cuối — xem lại CẢNH BÁO ở mục 1 TRƯỚC khi dùng số
   này báo cáo lên cấp trên (có thể cao hơn thực tế nếu có siêu thị HUB
   trong kỳ đang xem).
