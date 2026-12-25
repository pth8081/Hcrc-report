# Báo cáo `bc-push-sale` — "Báo cáo Push Sale"

## 1. Báo cáo này làm gì

Theo dõi hiệu quả 1 chiến dịch Push Sale (đẩy bán theo mã hàng) — admin
khai danh sách mã hàng tham gia kèm chỉ tiêu CẢ CHUỖI HOẶC theo TỪNG siêu
thị (SL/Doanh số/Lợi nhuận dự kiến, Tổng đầu tư, Đầu tư NCC — xem mục
"Lọc theo siêu thị (bản 12.23)" bên dưới), báo cáo tự đối chiếu với số
liệu BÁN LẺ thực tế đã đồng bộ, so sánh 3 kỳ:
- **M** — kỳ đang xem (= đúng "Khoảng ngày áp dụng" chọn ở bộ lọc — chọn cả
  1 tháng hay 1 khoảng ngày bất kỳ đều dùng CHUNG 1 bộ lọc này).
- **M-1** — kỳ liền TRƯỚC M, CÙNG số ngày (vd M = 26-30/11 (5 ngày) thì
  M-1 = 21-25/11).
- **Y-1** — ĐÚNG khoảng ngày này của NĂM TRƯỚC (vd M = 26-30/11/2026 thì
  Y-1 = 26-30/11/2025).

Xem được 2 sheet (chọn qua bộ lọc "Chọn sheet"), và xuất gộp CẢ 2 sheet vào
1 file Excel (nút "Xuất Excel (tất cả sheet)", giống "BRG Weekly Post"):

- **"Recap (theo Ngành hàng)"** — 1 dòng/Ngành hàng, CỘNG DỒN mọi mã hàng
  tham gia thuộc ngành hàng đó + 1 dòng "Tổng" cuối cùng. **"Ngành hàng"
  KHÔNG nhập tay** — hệ thống tự xác định từ chính dữ liệu bán hàng của
  mã hàng đó (dimension `TenNganhHang` của domain `doanhthu_sku_nganhhang`)
  rồi tự cộng dồn lên — admin chỉ khai theo TỪNG MÃ HÀNG.
- **"Theo mã hàng"** — 1 dòng/mã hàng, đầy đủ chỉ tiêu + thực tế 3 kỳ +
  chênh lệch.

Công thức tỷ lệ (mọi cột `%`) dùng quy ước chia an toàn — mẫu số = 0/rỗng
thì để TRỐNG (không chia cho 0, không hiện `0%` gây hiểu nhầm):
- `% Lợi nhuận KH` (sheet "Recap", tên cột `phanTramLoiNhuanDuKien`) =
  Lợi nhuận kế hoạch ÷ Doanh số kế hoạch.
- `Tỷ lệ đầu tư NCC` = Đầu tư NCC ÷ Tổng đầu tư.
- `% Doanh số M so Kế hoạch`/`% Lợi nhuận M so Kế hoạch` (sheet "Recap",
  bản 12.17, theo yêu cầu người dùng — đối chiếu đúng file mẫu thật) =
  Doanh số M ÷ Doanh số kế hoạch (tương tự Lợi nhuận M ÷ Lợi nhuận kế
  hoạch) — **TỶ LỆ HOÀN THÀNH TRỰC TIẾP**, giống hệt công thức
  `%SL Thực hiện/KH` bên dưới.
- `%Doanh số so M-1`/`so Y-1` (SỬA theo mẫu file Excel người dùng gửi, bản
  mới — ĐỒNG BỘ công thức với sheet "Theo mã hàng") = Doanh số M ÷ Doanh
  số kỳ so sánh (TỶ LỆ ĐƠN GIẢN, KHÔNG còn %-chênh-lệch (Doanh số M −
  Doanh số kỳ so sánh)÷Doanh số kỳ so sánh như bản trước) — tương tự cho
  `%Lợi nhuận so M-1`/`so Y-1`.
- `%SL Thực hiện/KH` (sheet "Recap" — bản 12.17) = Số lượng M ÷ SL dự kiến
  bán. Sheet "Theo mã hàng" (xem mục "Tách M-1/Y-1 theo Bán khuyến mại/Bán
  thường" bên dưới) đổi tên thành khối "So sánh với Kế hoạch" (vẫn CÙNG
  công thức tỷ lệ %, chỉ khác tên cột).

### Tách M-1/Y-1 theo "Bán khuyến mại"/"Bán thường" (bản mới, sheet "Theo mã hàng")

**Theo yêu cầu người dùng** — biết số liệu M-1/Y-1 của 1 mã hàng đến từ
lúc đang CÓ áp dụng giá khuyến mãi hay bán giá THƯỜNG, để so sánh công
bằng hơn với kỳ M (không lẫn lộn "tăng doanh số vì khuyến mãi" với "tăng
doanh số thật sự" khi so với kỳ trước không có khuyến mãi, hoặc ngược
lại). THAY HẲN 6 cột `Số lượng/Doanh số/Lợi nhuận M-1`/`Y-1` cũ (không
giữ song song):

**1. Định nghĩa "Bán khuyến mại"/"Bán thường"** — 1 mã hàng, ở 1 kỳ (M-1
hoặc Y-1), được tính **"Bán khuyến mại"** nếu có **ÍT NHẤT 1 ngày** trong
kỳ đó, tại ÍT NHẤT 1 siêu thị thuộc đúng phạm vi chiến dịch (bộ lọc "Siêu
thị", xem mục dưới), đang có 1 chương trình khuyến mãi THẬT SỰ CÒN HIỆU
LỰC (domain `khuyenmai_sku_diem`, nguồn `dbo.RDISCINF` — xem mục 2 bên
dưới); KHÔNG có ngày nào như vậy → **"Bán thường"**.

⚠️ **SỬA LỖI THẬT (bản mới, 11/12/2026)** — ĐỊNH NGHĨA BAN ĐẦU (đếm NGÀY
GHI NHẬN đổi giá có chữ "KM" trong mô tả, domain `thaydoigia_bankhuyenmai`)
đã SAI HẲN kể từ 2024-03-29 (quy ước mô tả đổi giá ở nguồn DSMART đã đổi,
không còn ghi "KM" — xem chú thích đầy đủ ở "deploy/VIEW DSMART16 (trung
tâm)/Thiết lập VIEW Khuyến mại SKU theo điểm (DSMART16).sql") — khiến cột
"Bán khuyến mại" LUÔN ra 0% cho MỌI mã hàng/kỳ dù thực tế CÓ khuyến mãi.
Domain `khuyenmai_sku_diem` (nguồn `RDISCINF`, bảng CHƯƠNG TRÌNH khuyến
mãi THẬT, khác hẳn bảng cải giá `RTPRPRG` cũ) thay thế hoàn toàn, đồng
thời ĐÚNG HƠN domain cũ ở 2 điểm: (a) có khoảng NGÀY HIỆU LỰC THẬT
(FR_DATE/TO_DATE), không chỉ 1 "ngày ghi nhận" đơn lẻ; (b) đếm ngày ĐÚNG
theo phạm vi SIÊU THỊ của chiến dịch (trước đây không lọc được, áp dụng
chung CẢ CHUỖI). Domain CŨ `thaydoigia_bankhuyenmai` vẫn còn trong hệ
thống (không xoá) nhưng KHÔNG còn được báo cáo này đọc nữa.

**2. Cột SL/Doanh số/Lợi nhuận M-1 (và Y-1) tách thành 2 cột con** —
"Bán khuyến mại"/"Bán thường" — 1 mã hàng chỉ ở ĐÚNG 1 trong 2 trạng thái/
kỳ, nên LUÔN chỉ 1 trong 2 cột con có số, cột kia **ĐỂ TRỐNG** (không phải
"0" — tránh hiểu nhầm "bán được 0" khi thực ra mã hàng đó không ở trạng
thái này trong kỳ).

**3. Khối "So sánh với Kế hoạch"** (3 cột Số lượng/Doanh số/Lợi nhuận, SỬA
theo mẫu file Excel người dùng gửi, bản mới) = **TỶ LỆ %** Thực hiện M ÷
Kế hoạch (vd Thực hiện 17.788, Kế hoạch 100 → hiện "18%") — **KHÔNG còn
chênh lệch tuyệt đối** (Thực hiện M **trừ** Kế hoạch) như bản trước.

**4. Khối "So với M-1 — Bán thường"/"So với Y-1 — Bán thường"** (SỬA theo
mẫu file Excel người dùng gửi, bản mới — ĐƠN GIẢN HOÁ, THAY HẲN "quy đổi
theo số ngày áp dụng bán KM TB" của bản trước):

```
So với M-1 — Bán thường = Thực hiện M ÷ M-1 Bán thường   (TỶ LỆ %)
So với Y-1 — Bán thường = Thực hiện M ÷ Y-1 Bán thường   (TỶ LỆ %)
```

**KHÔNG còn** cột "So với M-1/Y-1 — Bán khuyến mại" (mẫu không có) —
CHỈ còn so với đúng "Bán thường" của M-1/Y-1, và KHÔNG còn quy đổi theo số
ngày áp dụng khuyến mãi nữa (TRỰC TIẾP lấy Thực hiện M chia cho M-1/Y-1 —
Bán thường, dù 2 kỳ có số ngày khuyến mãi khác nhau). Chỉ hiện số khi mã
hàng đó ở trạng thái "Bán thường" trong kỳ M-1/Y-1 tương ứng (mirror đúng
cách tách ở mục 2 — mã hàng đang ở "Bán khuyến mại" kỳ đó thì cột này để
trống, vì không có mẫu số "Bán thường" để so).

**5. Tiêu đề cột ở Excel/web/PDF** — 2 cấp (vd "M-1" → "Bán khuyến mại" →
"Số lượng"/"Doanh số"/"Lợi nhuận" cho khối LỊCH SỬ M-1/Y-1; "So với M-1 —
Bán thường" → "Số lượng"/"Doanh số"/"Lợi nhuận" cho khối SO SÁNH, không
còn banner cha "So với M-1" bọc ngoài vì chỉ còn đúng 1 khối con), dùng cơ
chế `columnSuperGroups`/`columnGroups` ĐÃ CÓ SẴN (xem `lib/exportExcel.js`),
KHÔNG viết thêm code hiển thị mới. 5 khối "Kế hoạch chương trình"/
"Thực hiện"/"So sánh với Kế hoạch"/"So với M-1 — Bán thường"/"So với Y-1 —
Bán thường" là banner ĐƠN (không tách Bán khuyến mại/Bán thường).

### Lọc theo siêu thị (bản 12.23)

**Khai siêu thị nào chỉ tính siêu thị đó (bản 14.97, quy tắc A2)**, áp dụng cả 2 sheet, mọi kỳ (M, M-1, Y-1, so sánh tuỳ chỉnh), kể cả khi không chọn ô "Siêu thị":
- Mã hàng khai "All": hàng bán lấy cả chuỗi, trừ Kho và cửa hàng đã đóng.
- Mã hàng khai theo mã siêu thị: hàng bán chỉ lấy đúng các siêu thị đã khai cho mã đó. Ví dụ kế hoạch 200 cái cho siêu thị 001, siêu thị 001 bán 200, cả chuỗi bán 1.780:
  báo cáo ghi bán 200, đạt 100%. Trước đây ghi 1.780, đạt 890%.
- Mã siêu thị trong chiến dịch chưa có mã kho ở "Ánh xạ Điểm - STK_ID" thì hàng bán bằng 0 và báo cáo có câu nhắc nêu mã.

**Cửa hàng đã đóng cửa (bản 14.97, quy tắc A8)**: khai ở etl-admin "Cửa hàng đóng cửa" theo mã kho. Mặc định không tính cả hàng bán lẫn chỉ tiêu khai riêng cho cửa hàng đó, ở
mọi kỳ. Chọn ô "Gồm cửa hàng đã đóng cửa" ở bộ lọc thì tính. Xét theo ngày cuối của kỳ đang xem, kỳ chưa kết thúc thì xét theo hôm nay: tới hết ngày đóng cửa vẫn tính bình thường.

Bộ lọc **"Siêu thị"** (multiSelect, rỗng = mọi siêu thị trong chiến dịch) cho phép xem báo cáo CHỈ cho 1/nhiều siêu thị cụ thể. Mỗi dòng chỉ
tiêu (`dwh.PushSaleCampaignSkus`) có cột `MaDiem` = 1 **Mã Điểm** cụ thể
HOẶC sentinel `'ALL'` (nhập bằng cách gõ chữ **"All"** ở cột "Mã ST" lúc
upload — không phân biệt hoa/thường, tự bỏ khoảng trắng dư — xem mục 2).

- **Mã hàng khai kiểu "All"** (chỉ tiêu CẢ CHUỖI, không chia nhỏ được theo
  1 siêu thị cụ thể nào — xác nhận với người dùng khi thiết kế tính
  năng): khi CÓ lọc siêu thị, các cột Kế hoạch/Tổng đầu tư/Đầu tư NCC (và
  mọi `%`/Chênh lệch suy ra từ đó) hiện **TRỐNG** (không phải "0" — không
  có dữ liệu để chia nhỏ). Cột Thực đạt M/M-1/Y-1 VẪN hiện đúng số liệu
  bán hàng THẬT của (các) siêu thị đã chọn.
- **Mã hàng khai theo siêu thị cụ thể**: CHỈ tính (và cộng dồn Kế hoạch
  của) các dòng mã hàng đó có Mã ST nằm TRONG bộ lọc đang chọn — mã hàng
  không có dòng nào khớp bộ lọc **bị loại hẳn** khỏi kết quả (không áp
  dụng cho (các) siêu thị đang xem).
- **KHÔNG được trộn** "All" và Mã ST cụ thể cho CÙNG 1 mã hàng trong 1
  chiến dịch — chặn ngay lúc nhập file (xem mục 2).
- **Sheet "Recap (theo Ngành hàng)"** — nếu 1 ngành hàng có BẤT KỲ mã hàng
  "All" nào bị ảnh hưởng (Kế hoạch trống) khi đang lọc siêu thị, CẢ khối
  Kế hoạch/Tổng đầu tư/Đầu tư NCC của ĐÚNG ngành hàng đó (và dòng "Tổng"
  cuối bảng, nếu ngành hàng đó tồn tại) hiện TRỐNG — KHÔNG cộng dồn thành
  1 số TRÔNG như đủ nhưng thực ra ĐÃ BỎ SÓT phần "All" chưa biết (tránh
  hiểu nhầm số liệu thiếu thành số liệu đủ).

**Thứ tự + tên cột sheet "Recap" (bản 12.17)** — đối chiếu ĐÚNG file mẫu
thật đơn vị gửi ("Push-Sale-chiến dịch...xlsx"): khối "Doanh số" gồm ĐỦ
3 cột Doanh số M/M-1/Y-1 RỒI MỚI tới 3 cột `%` (so Kế hoạch/so M-1/so
Y-1) ngay sau — KHÔNG tách 3 cột `%Doanh số` ra cuối bảng như bản 12.4
ban đầu; khối "Lợi nhuận" theo ĐÚNG cấu trúc tương tự. Nhãn cột cũng đổi
theo file mẫu: "Doanh số dự kiến"/"Lợi nhuận dự kiến"/"% Lợi nhuận dự
kiến" (bản 12.4) → "Doanh số kế hoạch"/"Lợi nhuận kế hoạch"/"% Lợi nhuận
KH" (bản 12.17) — CHỈ đổi NHÃN hiển thị, tên field nội bộ
(`doanhSoDuKien`/`loiNhuanDuKien`/`phanTramLoiNhuanDuKien`) giữ nguyên.

### 3 tính năng bổ sung sau này — xem đúng mục ở cuối file

- **Bộ lọc "So sánh tuỳ chỉnh"** (tuỳ chọn, thêm kỳ so sánh tự do ngoài
  3 kỳ M/M-1/Y-1 cố định) — xem mục "Bản 12.46" ở cuối file.
- **Chọn khoảng ngày theo "Chiến dịch" thay vì tự chọn dải ngày** (lấy
  đúng Ngày bắt đầu/kết thúc đã khai ở etl-admin làm kỳ M) — xem mục
  "Bản 12.48" ở cuối file.
- **Dòng "Tổng cộng" ở sheet "Theo mã hàng"** (cộng dồn mọi mã hàng đang
  hiện, giống dòng "Tổng" đã có ở sheet "Recap") — xem mục "Bản mới —
  Thêm dòng Tổng cộng" ở cuối file.

## 2. Nguồn dữ liệu

**Chỉ tiêu** (admin tự khai) — `dwh.PushSaleCampaigns` (1 dòng/chiến dịch)
+ `dwh.PushSaleCampaignSkus` (1 dòng/mã hàng/chiến dịch) — xem CREATE TABLE
trong `dwh/schema.sql` để biết đầy đủ ý nghĩa từng cột, và
`etl/lib/pushSaleImport.js` (đọc file Excel) +
`etl/routes/admin/pushSaleCampaigns.js` (API quản trị, etl-admin → "Chiến
dịch Push Sale").

**Số liệu BÁN LẺ thực tế** — DÙNG CHUNG NGUYÊN domain `doanhthu_sku_nganhhang`
đã có sẵn (VIEW/ETL/job đồng bộ KHÔNG có gì mới) — xem
`bc-doanh-thu-sku-nganhhang.md` để biết đầy đủ VIEW nguồn/cách đồng bộ domain
này. Báo cáo CHỈ đọc, khớp mã hàng qua CẢ 2 cột `MaHang`/`MaHangHienThi` của
domain đó (mã hàng admin nhập thường là SKU_CODE, không phải SKU_ID đầy đủ —
cùng lớp vấn đề đã gặp ở "BRG Weekly Post", xem `lib/pushSaleCore.js`).

**KHÔNG có VIEW/ETL job mới nào cho báo cáo này** — nếu domain
`doanhthu_sku_nganhhang` chưa đồng bộ xong (job lỗi/chưa chạy), báo cáo này
cũng sẽ thiếu số liệu thực tế M/M-1/Y-1 (chỉ tiêu admin nhập vẫn hiện bình
thường, cột thực tế về 0).

**Cột "Bán khuyến mại"/"Bán thường" (M-1/Y-1, sheet "Theo mã hàng") — CÓ**
VIEW/ETL job MỚI — domain `khuyenmai_sku_diem`, VIEW `dbo.vw_KhuyenMaiSkuDiem`
trên DSMART16, nguồn `dbo.RDISCINF` (bảng chương trình khuyến mãi, lọc
`OBJ_CODE='05'` = áp dụng theo mã hàng cụ thể, `STATUS=1` = đang hiệu lực)
JOIN `dbo.vw_VungGiaTheoSieuThi` (VIEW đã có sẵn từ bản 10.73) để DÃN SẴN
1 chương trình ra NHIỀU dòng (1 dòng/siêu thị áp dụng — khớp `NODE_ID` nếu
có, hoặc khớp CẢ vùng giá `ZONE_CODE` nếu `NODE_ID` rỗng). Xem đầy đủ SQL +
lý do sửa tại "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khuyến mại
SKU theo điểm (DSMART16).sql". Job đồng bộ: `node etl/scripts/seedKhuyenMaiSkuDiemSync.js`
(thư mục `etl/`) — domain này KHÔNG có báo cáo riêng, chỉ phục vụ nội bộ
cho báo cáo Push Sale (`lib/pushSaleCore.js`:`fetchPromoDayCounts()`).

**`TrangThai` (đang hiệu lực/đã huỷ) lọc ở TẦNG ĐỌC, KHÔNG lọc ở VIEW** —
SỬA theo review độc lập trước khi merge: VIEW nguồn đồng bộ MỌI chương
trình (bất kể `STATUS`), lưu `TrangThai` làm dimension; `fetchPromoDayCounts()`
(`lib/pushSaleCore.js`) mới lọc `TrangThai='1'` lúc đọc. Lý do — nếu lọc
`STATUS=1` NGAY Ở VIEW (cách làm ban đầu), 1 chương trình bị HUỶ sẽ biến
mất khỏi kết quả VIEW vĩnh viễn, nhưng `upsertReportFacts()` KHÔNG BAO GIỜ
xoá dòng đã đồng bộ trước đó — dòng CŨ (lúc còn hiệu lực) sẽ nằm lại SAI
MÃI MÃI trong `dwh.ReportFacts`, không tự sửa dù resync lại bao nhiêu
lần. Lọc lại đúng lúc ĐỌC giải quyết đúng vấn đề này — 1 chương trình vừa
bị huỷ, miễn còn được QUÉT LẠI (xem hạn chế watermark bên dưới), sẽ tự
cập nhật `TrangThai='0'` vào dòng đã lưu.

**Hạn chế ĐÃ BIẾT** — `RDISCINF` KHÔNG có cột "cập nhật lúc" thật (xem chú
thích đầy đủ ở VIEW nguồn) — job đồng bộ dùng `FR_DATE` (ngày bắt đầu hiệu
lực) làm cả mốc lọc NGÀY lẫn mốc "đã đồng bộ", quét lùi thêm 45 ngày mỗi
lượt để bắt kịp hầu hết chỉnh sửa GẦN ĐÂY. Một chương trình có `FR_DATE`
RẤT CŨ (ngoài 45 ngày) bị HUỶ MUỘN (`STATUS` 1→0) sau đó vẫn có thể KHÔNG
được tự động bắt lại (dòng đó không còn nằm trong cửa sổ quét lại nào
nữa, nên lượt quét không bao giờ "nhìn thấy" lại nó để cập nhật
`TrangThai`) — nếu nghi ngờ cột "Bán khuyến mại" sai cho 1 mã hàng/kỳ CŨ,
cần resync thủ công domain này (chạy lại job, không có script `resync*.js`
riêng — domain mới, dữ liệu KHÔNG nhạy cảm như 4 báo cáo "Doanh thu cuối
ngày").

**⚠️ SỰ CỐ THẬT ĐÃ GẶP — "Bán khuyến mại" LUÔN trống cho M-1/Y-1 (mọi mã
hàng), dù "Bán thường" vẫn ra số đúng** (phát hiện 11/12/2026, qua file
Excel thật của chiến dịch "TPTS L4 SÀI ĐỒNG 04.12-31.12") — NGUYÊN NHÂN:
domain `khuyenmai_sku_diem` CHỈ có 1 job "Live" (ở trên), KHÔNG có job
"Lịch sử (DSMART16_EOM)" đi kèm như mọi domain khác (vd `doanhthu_nganhhang`).
`etl/lib/tableSyncEngine.js:computeScanFrom()` có 1 chặn CHUNG cho MỌI job
"Live" (`RescanLookbackDays>0`, không bật `ExcludeCurrentMonth`) — KHÔNG
BAO GIỜ cho phép quét lùi quá ĐẦU THÁNG HIỆN TẠI (giả định luôn có 1 job
"Lịch sử" khác lo phần tháng trước) — domain này không có job đó, nên job
"Live" KHÔNG BAO GIỜ đọc được 1 dòng `RDISCINF` nào có `FR_DATE` ở tháng
trước trở về trước, dù reset watermark bao nhiêu lần. Bảng nguồn
`dbo.RDISCINF` (DSMART16 — LIVE) được XÁC NHẬN vẫn giữ nguyên các chương
trình đã hết hạn (không bị dọn/xoá), nên KHÔNG cần tạo VIEW/job Lịch sử
(DSMART16_EOM) riêng — chỉ cần lấy lại lịch sử 1 LẦN DUY NHẤT trực tiếp từ
VIEW `vw_KhuyenMaiSkuDiem` (DSMART16 Live). **Khắc phục**: chạy 1 lần duy
nhất (xem đầy đủ trong chính file script):
```
cd etl && node scripts/backfillKhuyenMaiSkuDiemHistory.js           (xem trước lô đầu, không ghi gì)
cd etl && node scripts/backfillKhuyenMaiSkuDiemHistory.js --confirm (thực sự chạy hết, ghi vào dwh.ReportFacts)
```
Script này gọi thẳng `extractTable()`/`transformRow()` (đúng hàm job Live
vẫn dùng) với mốc quét = EPOCH (bỏ qua chặn-đầu-tháng), đọc+ghi THEO TỪNG
CỬA SỔ 180 NGÀY × lô 5.000 dòng (KHÔNG tải cả lịch sử vào bộ nhớ 1 lần —
bản đầu tiên làm vậy đã OOM crash thật trên production vì tổng số dòng lớn
hơn dự kiến nhiều, xem chú thích đầy đủ đầu file script), KHÔNG đụng
`etl.SyncState` của job "Live" — job đó vẫn tiếp tục đồng bộ bình thường
mỗi 15 phút cho dữ liệu gần đây sau đó.

**Checkpoint** — script tự lưu lại cửa sổ đã xong vào file
`etl/.khuyenmai-backfill-checkpoint.json` (không commit vào git) — nếu
`--confirm` bị ngắt giữa chừng (mất mạng VPN...), chạy lại ĐÚNG lệnh cũ sẽ
tự tiếp tục từ cửa sổ dở dang, KHÔNG quét lại từ 1970. Truyền thêm
`--restart` nếu muốn bỏ checkpoint, quét lại toàn bộ từ đầu (hiếm khi cần).
Checkpoint tự xoá khi script chạy xong trọn vẹn.

**Cột "Mã ST" (bản 12.23)** — file Excel nhập chỉ tiêu có thêm 2 cột ở
ĐẦU: "Mã ST" (BẮT BUỘC — chữ "All" hoặc 1 **Mã Điểm**/**mã kho (STK_ID)**
thật đang BẬT trong "Ánh xạ Điểm - STK_ID", etl-admin) và "Tên ST áp dụng"
(CHỈ để tham khảo lúc gõ file, KHÔNG lưu vào hệ thống — tên hiển thị LUÔN
lấy lại từ "Ánh xạ Điểm - STK_ID" theo "Mã ST"). Validate ở
`etl/routes/admin/pushSaleCampaigns.js` (pool `'ADMIN'`, đọc
`etl.DiemStkMapping`).

**Tự nội suy mã kho -> Mã Điểm (bản 12.24, theo yêu cầu người dùng)** — bên
nghiệp vụ mua hàng đôi khi dán NHẦM mã kho (STK_ID) thay vì Mã Điểm vào cột
"Mã ST" (1 siêu thị có thể có NHIỀU mã kho). Thay vì chặn hẳn, hệ thống
TỰ khớp theo thứ tự: (1) Mã Điểm (khớp cả `MaStkCu`/`MaStkMoi` của bảng
"Ánh xạ Điểm - STK_ID" nếu không khớp Mã Điểm nào) (2) mã kho — khớp được
thì TỰ dịch "Mã ST" về đúng Mã Điểm của CHÍNH siêu thị đó trước khi lưu
DB, báo lại cho admin biết đã tự sửa gì (`autoMapped` trong response, hiện
ở etl-admin ngay dưới nút "Nhập file mã hàng") — KHÔNG khớp được CẢ 2 kiểu
mới chặn hẳn toàn bộ file (lỗi cấu hình thật). TRỘN "All" + Mã Điểm cụ thể
cho cùng 1 mã hàng (sau khi đã nội suy) cũng chặn hẳn toàn bộ file, không
lưu dòng nào (quy định riêng, không phải dòng trùng).

Gõ Mã Điểm (hoặc mã kho) KHÔNG đúng hoa/thường như trong "Ánh xạ Điểm -
STK_ID" vẫn được NHẬN (validate không phân biệt hoa/thường) — hệ thống TỰ
dịch lại về ĐÚNG case chuẩn/Mã Điểm chuẩn đang lưu trước khi ghi DB (BẮT
BUỘC làm vậy để cột lọc "Siêu thị" ở báo cáo luôn khớp đúng, xem
`resolveMaDiemRows()`/`loadDiemStkLookup()`). 2 dòng gõ KHÁC NHAU (vd 1
dòng gõ Mã Điểm, 1 dòng gõ mã kho của CHÍNH siêu thị đó) quy về CÙNG 1 Mã
Điểm sau khi nội suy → coi là dòng trùng, xử lý như mục ngay dưới.

**Mã khai trùng (bản 14.80, người dùng chốt 23/12/2026)** — 2 dòng cùng Mã hàng, cùng Mã ST:
- Giống hệt mọi cột: tự bỏ bớt 1 dòng và báo lại.
- Khác bất kỳ cột nào (số lượng, doanh số, đầu tư...): **không chặn**, trang hỏi "Loại trừ dòng trùng?" và liệt kê từng cặp dòng.
  - **Đồng ý loại trừ**: giữ dòng đầu, bỏ các dòng sau. Dòng thừa của đúng các mã đó đang lưu trong hệ thống cũng bị bỏ.
  - **Không, nhập hết**: lưu tất cả. Báo cáo vẫn hiện mỗi mã 1 dòng, **chỉ tiêu và đầu tư = tổng các dòng**, hàng bán M/M-1/Y-1 chỉ tính 1 lần.
  - **Huỷ**: không nhập gì.
- Mã tạm (không phải toàn chữ số, ví dụ "Hàng mới") mà khác tên hàng là 2 mặt hàng khác nhau: nhập đủ, không hỏi.

**Từ bản 12.23 chỉ tiêu khai theo (Mã hàng, Mã ST)**; bản 14.80 bỏ ràng buộc
duy nhất của cặp này trong CSDL (xem mục trên) — 1 mã hàng giờ có thể có NHIỀU dòng (mỗi dòng 1 siêu thị khác nhau),
hoặc dòng "All". Lọc Thực đạt theo siêu thị đọc cột **`StkId`**
MỚI trên `dwh.ReportFacts` (computed-không-PERSISTED, trích từ
`Dimensions.$.STK_ID` — ĐÃ có sẵn trong domain `doanhthu_sku_nganhhang`,
KHÔNG cần đổi VIEW/ETL) — xem `dwh/schema.sql`. Dịch Mã Điểm người dùng
chọn sang (các) mã kho STK_ID thật qua
`rp-server/lib/diemStkMapping.js:resolveStoreScopeStkIds()` (dùng CHUNG
cơ chế đã có, không viết lại).

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` (tạo `dwh.PushSaleCampaigns`/`PushSaleCampaignSkus`, an toàn chạy lại — bản 12.23 thêm cột `MaDiem` lên `PushSaleCampaignSkus` + cột `StkId` lên `ReportFacts`, tự migrate idempotent nếu bảng đã tồn tại) + `dwh/grants.sql` (cấp quyền cho login `dwh_promo_importer` — tái dùng, không tạo login mới) | DBA |
| 2 | Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` (cập nhật whitelist `CK_ReportCatalog_SourceType` thêm `pushSale` — xem bản 12.4, chạy thiếu bước này sẽ lỗi "CHECK constraint" ở bước 5) | DBA |
| 3 | `cd etl-admin && npm run build`, copy `dist/` mới (bản 12.23 — cột "Siêu thị" mới ở bảng Mã hàng) rồi `pm2 restart hcrc-etl` (nạp CẢ route mới `etl/routes/admin/pushSaleCampaigns.js` LẪN frontend etl-admin mới build) | IT/Dev |
| 4 | Vào etl-admin → "Chiến dịch Push Sale" — tạo 1 chiến dịch + "Tải file mẫu" (bản 12.23 — file mẫu có thêm cột "Mã ST"/"Tên ST áp dụng", xem mục 2), điền mã hàng/chỉ tiêu rồi "Nhập file mã hàng" | Admin etl-admin |
| 5 | Chạy `node rp-server/scripts/seedPushSaleReport.js [menuCode]` (thư mục `rp-server/`) — tạo/CẬP NHẬT báo cáo `bc-push-sale` (bản 12.23 — thêm bộ lọc "Siêu thị"); mặc định đặt ở menu `reports-mua-hang` ("Báo cáo Mua hàng") | Admin rp-user / IT-Dev |
| 6 | `pm2 restart hcrc-rp-server` (nạp code runner mới — `lib/pushSaleCore.js`/`lib/pushSaleRunner.js`) | IT/Dev |
| 7 | Vào Hệ thống → Phân quyền, gán quyền xem `bc-push-sale` cho đúng vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin | Admin rp-user |

**Nhập lại file (bản 14.62)**: trùng Mã hàng + Mã ST thì cập nhật (mã có nhiều
dòng thì ghép dòng giống hệt trước, còn lại theo thứ tự dòng), dòng mới
thì thêm, dòng không có trong file giữ nguyên; file thiếu cột nào thì giữ giá
trị cũ của cột đó. Đổi 1 mã từ "All" sang từng siêu thị (hoặc ngược lại) thì
xoá dòng cũ trước, hoặc chọn "Thay toàn bộ". Quy tắc chung: mục 16.1 của
`hướng_dẫn_báo_cáo.md`.

**Lưu ý quyền etl-admin** — trang "Chiến dịch Push Sale" dùng `MenuCode`
MỚI `push-sale-campaigns` (admin.RoleMenuAccess) — tài khoản vai trò hệ
thống (IsSystemRole) tự động qua được, tài khoản vai trò THƯỜNG cần được
gán thêm quyền này ở Vai trò (etl-admin → "Vai trò") nếu cần nhập liệu.

**Server ĐÃ triển khai báo cáo này TRƯỚC bản 12.23** (đã có chiến dịch/
dữ liệu) — CHỈ cần làm lại bước 1, 3, 5, 6 ở trên (bước 1 TỰ migrate cột
`MaDiem` cho mọi dòng chỉ tiêu CŨ về `'ALL'` — đúng hành vi "cả chuỗi"
chúng đang có, KHÔNG mất dữ liệu đã nhập) — KHÔNG cần tạo lại chiến dịch/
nhập lại file.

## 4. Cách kiểm tra sau khi triển khai xong

Mở "Báo cáo Push Sale" (menu "Báo cáo Mua hàng") — chọn đúng chiến dịch
vừa tạo + 1 khoảng ngày đã có dữ liệu bán hàng thật trong
`doanhthu_sku_nganhhang` cho (các) mã hàng đã khai.

Sheet "Theo mã hàng" — đối chiếu cột "Số lượng M"/"Doanh số M"/"Lợi nhuận
M" với truy vấn trực tiếp domain đó cho đúng mã hàng + khoảng ngày:
```sql
SELECT SUM(JSON_VALUE(Measures,'$.SoLuongBanLe')), SUM(JSON_VALUE(Measures,'$.DoanhThuBanLe')), SUM(JSON_VALUE(Measures,'$.LaiGopBanLe'))
FROM dwh.ReportFacts
WHERE Domain = 'doanhthu_sku_nganhhang' AND EventDate BETWEEN '<from>' AND '<to>'
  AND (MaHang = '<mã hàng>' OR MaHangHienThi = '<mã hàng>');
```

Sheet "Recap (theo Ngành hàng)" — tổng từng ngành hàng phải khớp tổng cộng
dồn các mã hàng thuộc đúng ngành hàng đó ở sheet "Theo mã hàng"; dòng
"Tổng" cuối bảng phải khớp tổng tất cả ngành hàng.

Sheet "Theo mã hàng" (bản mới) — dòng "Tổng cộng" cuối bảng (xem mục
"Dòng Tổng cộng" bên dưới) phải khớp ĐÚNG dòng "Tổng" của sheet "Recap
(theo Ngành hàng)" ở các cột trùng tên (Doanh số/Lợi nhuận M/M-1/N-1) —
2 dòng Tổng này cộng dồn CÙNG 1 tập mã hàng, chỉ khác góc nhìn (theo mã
hàng phẳng vs theo ngành hàng).

Đổi "Khoảng ngày áp dụng (M)" sang 1 khoảng khác — cột M-1/Y-1 phải tự đổi
theo đúng công thức ở mục 1 (M-1 = liền trước cùng số ngày, Y-1 = đúng
ngày này năm trước), KHÔNG đổi theo M.

Nút "Xuất Excel (tất cả sheet)" phải ra 1 file `.xlsx` có ĐỦ 2 sheet
"Recap (theo Ngành hàng)"/"Theo mã hàng".

**Lọc theo siêu thị (bản 12.23)**:
- Nhập file mẫu mới với 1 mã hàng khai "All" + 1 mã hàng khai theo 2 Mã
  Điểm cụ thể khác nhau (vd "001"/"002") — nhập file CÓ cả "All" và 1 Mã
  Điểm cụ thể cho CÙNG 1 mã hàng phải bị TỪ CHỐI (không lưu dòng nào), báo
  lỗi rõ tên mã hàng vi phạm.
- Mở báo cáo KHÔNG chọn "Siêu thị" — kết quả giống hệt trước bản 12.23
  (Kế hoạch cộng dồn CẢ mã hàng "All" và mã hàng theo siêu thị cụ thể).
- Chọn "Siêu thị" = đúng Mã Điểm "001" — mã hàng "All" phải hiện CỘT Kế
  hoạch/Tổng đầu tư/Đầu tư NCC TRỐNG (không phải 0), cột Thực đạt M vẫn có
  số; mã hàng khai "002" (không khai "001") phải BIẾN MẤT khỏi bảng; mã
  hàng khai "001" vẫn hiện ĐẦY ĐỦ Kế hoạch + Thực đạt đúng của riêng siêu
  thị "001".
- Đối chiếu Thực đạt đã lọc với truy vấn trực tiếp (thêm `AND StkId IN (<các
  mã kho THẬT của Mã Điểm "001", xem "Ánh xạ Điểm - STK_ID">)` vào câu SQL
  ở trên).

## Bản 12.46 — Bộ lọc "So sánh tuỳ chỉnh" (theo yêu cầu người dùng)

Thêm 1 bộ lọc TUỲ CHỌN "So sánh tuỳ chỉnh (tuỳ chọn — để trống dùng mặc
định)" — KHÔNG chọn thì báo cáo chạy ĐÚNG như trước (3 kỳ M/M-1/Y-1 cố
định không đổi gì). CÓ chọn (điền khoảng ngày tự do) → tự thêm 2 cột mới
"Doanh số kỳ so sánh"/"% so kỳ so sánh" (chỉ áp dụng cho Doanh số thực
đạt, không nhân bản cho Lợi nhuận/SL) ở CẢ 2 sheet Recap/Theo mã hàng,
ĐẶT CẠNH nhóm cột so sánh cố định, tô màu xanh đậm hơn 1 chút, và thêm
dòng giải thích vào periodLabel (giữ nguyên `displayTitle` tên chiến
dịch, bản 12.45). Hạ tầng dùng chung ở
`rp-server/lib/customComparisonHelper.js` (áp dụng đồng thời cho 8 báo
cáo khác có so sánh kỳ cố định — xem VERSION.md bản 12.46).

## Bản 12.48 — Thêm chế độ "Theo chiến dịch" cho "Khoảng ngày áp dụng (M)" (theo yêu cầu người dùng)

Theo yêu cầu người dùng (*"tôi muốn bạn có thêm start date và enddate khi
khai báo và khi chọn chiến dịch nó sẽ ra đúng ngày bắt đầu và ngày kết
thúc, tuy nhiên tôi vẫn muốn giữ dải ngày... nếu chọn theo dải ngày thì
sẽ hiện ra dải ngày để chọn và lấy theo đúng dải ngày"*) — mirror 1 phần
cơ chế `StartDate`/`EndDate` của "BRG Weekly Post" (`dwh.PromoCampaigns`)
nhưng **TUỲ CHỌN** (khác HẲN ở đó — BẮT BUỘC):

- **etl-admin → "Chiến dịch Push Sale"**: form tạo/sửa chiến dịch có
  thêm 2 ô "Ngày bắt đầu"/"Ngày kết thúc" — **KHÔNG BẮT BUỘC**, để trống
  cả 2 vẫn lưu được (chỉ không cho khai NỬA VỜI — có 1 thiếu 1). Chiến
  dịch tạo TRƯỚC bản này (chưa có ngày) vẫn dùng báo cáo bình thường, chỉ
  không dùng được chế độ "Theo chiến dịch" cho tới khi bổ sung đủ 2 ngày.
- **Báo cáo "Báo cáo Push Sale"**: thêm 1 bộ lọc MỚI **"Chọn khoảng ngày
  theo"** (2 lựa chọn, mặc định **"Theo dải ngày (tự chọn)"** — GIỮ
  NGUYÊN hành vi cũ tuyệt đối, không đổi gì nếu không đụng vào bộ lọc
  này):
  - **"Theo dải ngày (tự chọn)"** (mặc định) — hiện đúng ô "Khoảng ngày
    áp dụng (M)" như trước, tự chọn khoảng ngày bất kỳ, không gắn với
    chiến dịch nào — 1 chiến dịch vẫn xem lại được NHIỀU kỳ khác nhau mà
    không cần tạo lại, giữ nguyên tinh thần gốc của báo cáo này.
  - **"Theo chiến dịch (ngày bắt đầu/kết thúc đã khai)"** — ẨN HẲN ô
    "Khoảng ngày áp dụng (M)" (không cần tự chọn), lấy ĐÚNG khoảng
    `StartDate`–`EndDate` đã khai ở etl-admin làm kỳ "M" (và M-1/Y-1 tự
    suy ra như cũ — CÙNG công thức, chỉ đổi NGUỒN của "M"). Chiến dịch
    CHƯA khai đủ 2 ngày → báo lỗi rõ ràng ngay khi chạy báo cáo (không
    âm thầm rơi về "Theo dải ngày").
  - `periodLabel` tự thêm "(theo khoảng ngày chiến dịch)" khi dùng chế
    độ này, để phân biệt với "Theo dải ngày" trên tiêu đề Excel/PDF.

**Hạ tầng dùng chung MỚI** (có thể tái dùng cho báo cáo khác sau này):
`rp-user/src/components/FilterForm.jsx` thêm cơ chế `visibleWhen:
{field, equals}` trên 1 filter — ẨN filter đó khi giá trị HIỆN TẠI của 1
filter KHÁC không khớp (KHÔNG xoá giá trị đã chọn, chỉ ẩn/hiện). KHÔNG
khai `visibleWhen` → LUÔN hiện (mọi báo cáo khác không đổi gì).

**Kiểm chứng**: 2 bộ test mô phỏng độc lập (các nhánh của hàm chọn
khoảng ngày + cơ chế ẩn/hiện filter) đều khớp đúng kỳ vọng. Review độc
lập (`/code-review`, high effort) 3 vòng — tìm 1 vấn đề (gọi 2 lần
`loadCampaign()` không cần thiết khi dùng "Theo chiến dịch"), đã sửa
(truyền thẳng object đã tải sẵn, không tải lại).

## Bản mới — Thêm dòng "Tổng cộng" cho sheet "Theo mã hàng" (theo yêu cầu người dùng)

Sheet "Theo mã hàng" (trước đây CHỈ liệt kê từng mã hàng, KHÔNG có dòng
tổng) giờ có thêm 1 dòng **"Tổng cộng"** ở cuối bảng, cộng dồn mọi mã hàng
đang hiện — ĐÚNG mẫu dòng "Tổng" đã có sẵn ở sheet "Recap (theo Ngành
hàng)":
- Mọi cột SỐ (Kế hoạch/Thực hiện M/M-1/N-1 — cả 2 bộ "Bán khuyến mại"/
  "Bán thường") CỘNG DỒN b́nh thường (null coi như 0).
- Mọi cột **%** TÍNH LẠI từ tử/mẫu đã cộng dồn — KHÔNG lấy trung bình
  cộng % từng mã hàng (sai về mặt toán học khi các mã hàng có quy mô
  khác nhau).
- Cột Kế hoạch (Số lượng/Doanh số/Lợi nhuận/Tổng đầu tư/Đầu tư NCC) hiện
  **"—" (trống) cho CẢ dòng Tổng** nếu có ÍT NHẤT 1 mã hàng đang hiện
  thuộc diện "mã hàng dùng chung nhiều siêu thị (khai 'All') + đang lọc
  theo 1 vài siêu thị cụ thể" (không chia nhỏ được Kế hoạch theo đúng
  siêu thị đang lọc, xem mục "Lọc theo siêu thị") — tránh cộng dồn ra 1
  số TRÔNG ĐẦY ĐỦ nhưng thực ra ĐÃ BỎ SÓT phần chưa biết của mã hàng đó.
- Áp dụng cho **cả 3 nơi xuất báo cáo** (xem trên web, "Xuất Excel", "Xuất
  PDF") — dùng CHUNG 1 cơ chế đánh dấu dòng Tổng (`__isSubtotal`/
  `__isGrandTotal`) đã có sẵn cho mọi báo cáo khác trong hệ thống, KHÔNG
  cần code riêng cho từng kiểu xuất.
- Dòng "Tổng cộng" này LUÔN hiện đủ dù báo cáo có nhiều mã hàng bị cắt
  trang (phân trang chỉ cắt bớt DÒNG DỮ LIỆU, không cắt dòng Tổng).

**Kiểm tra**: dòng "Tổng cộng" ở sheet "Theo mã hàng" phải khớp đúng dòng
"Tổng" ở sheet "Recap (theo Ngành hàng)" (xem mục 4).

## Bản mới, 21/12/2026 — SỬA LỖI THẬT: mã hàng "Áp dụng = ALL" có thể lẫn doanh thu Kho

**Theo yêu cầu người dùng (quy tắc nhắc lại trực tiếp, kèm ảnh "Ánh xạ
Điểm - STK_ID")**: *"Quy tắc không tính kho vào doanh thu nhé, báo cáo
nào tôi yêu cầu đặc thù mới tính còn các báo cáo tính theo quy tắc ở
file stk là chuỗi siêu thị đã định nghĩa là Mart và Mini Mart rồi nhé,
Chuỗi định nghĩa 'Kho' không tính"*.

**Lỗi thật phát hiện qua rà soát chủ động**: mã hàng khai "Áp dụng" =
ALL (không giới hạn siêu thị cụ thể, `actualMaDiem = null`) trước đây
khiến `resolveStkIds()` trả thẳng `null` — `fetchActuals()`/
`fetchPromoDayCounts()` (`lib/pushSaleCore.js`) KHÔNG thêm điều kiện lọc
STK_ID nào vào SQL, đọc MỌI STK_ID có doanh số mã hàng đó, KỂ CẢ mã
Điểm khai `LoaiChuoi='KHO'` nếu Kho lỡ có giao dịch bán lẻ (221) ghi
nhận ở domain `doanhthu_sku_nganhhang`.

**Đã sửa**: thêm `resolveKhoStkIds()` — khi `actualMaDiem` là `null`
(ALL), thêm điều kiện **LOẠI TRỪ** (`AND StkId NOT IN (...)`/`AND
MaDiem NOT IN (...)`, tuỳ hàm) đúng danh sách STK_ID của mã Điểm khai
`LoaiChuoi='KHO'` (gồm cả `maStkMoi` lẫn `maStkCu`, dùng chung cho cả 3
kỳ M/M-1/Y-1). **CHỦ Ý dùng danh sách LOẠI TRỪ (blacklist), KHÔNG dùng
danh sách CHO PHÉP (whitelist liệt kê mọi mã KHÔNG phải Kho)** — bản sửa
đầu tiên dùng whitelist đã bị review độc lập bắt lỗi: whitelist sẽ vô
tình loại LUÔN mã Điểm MỚI MỞ chưa kịp khai "Ánh xạ Điểm - STK_ID"
(giống hệt Kho ở tầng SQL — không nằm trong whitelist), trong khi đúng ý
muốn CHỈ loại Kho, giữ nguyên mọi mã khác kể cả mã chưa khai ánh xạ.
Blacklist không có rủi ro này — mã chưa khai ánh xạ đơn giản không nằm
trong danh sách loại trừ (chỉ gồm đúng Kho) nên vẫn được tính như cũ.
Danh sách Kho dựng qua `buildKhoStkIdSet()` (DÙNG CHUNG với
`nganhHangBrgRunner.js`/`voucherThuHoiRunner.js`, xem
`lib/diemStkMapping.js`) — không tự dựng lại ở file này nữa. Mệnh đề
`NOT IN` viết dạng `(StkId NOT IN (...) OR StkId IS NULL)` (không chỉ
`NOT IN (...)` trần) — review độc lập bắt lỗi THẬT: SQL Server,
`NULL NOT IN (list)` = UNKNOWN (không phải TRUE), nên nếu thiếu
`OR ... IS NULL` sẽ ÂM THẦM loại bỏ LUÔN mọi dòng có StkId/MaDiem NULL
(vd Dimensions JSON thiếu/parse lỗi) ngay khi danh sách loại trừ Kho
không rỗng.

Có fallback AN TOÀN tự nhiên (không cần xử lý riêng): nếu CSDL phụ
`ETL_DIEM_STK` tạm mất kết nối (`loadDiemStkMapping()` trả Map rỗng —
xem chú thích hàm đó ở `lib/diemStkMapping.js`), danh sách loại trừ tính
ra RỖNG (không tìm thấy mã Kho nào) — KHÔNG thêm điều kiện `NOT IN` nào
— rơi về ĐÚNG hành vi CŨ (không lọc gì) — tránh biến 1 lỗi kết nối CSDL
PHỤ thành "Thực đạt" trống trơn cho CẢ báo cáo (đánh đổi: đúng lúc đó
báo cáo tạm lẫn Kho trở lại, tự hết khi CSDL phụ kết nối lại).

**Bản 14.67**: Kho luôn bị loại, kể cả khi chọn đích danh Kho ở bộ lọc "Siêu thị" (ô chọn cũng không còn hiện Kho).
Chỉ tiêu khai cho Mã Điểm là Kho cũng không tính.

**KHÔNG đổi schema CSDL, KHÔNG đổi công thức tính nào khác.**

**Cách kiểm tra**: nếu Kho có phát sinh doanh thu bán lẻ của 1 mã hàng
khai "Áp dụng = ALL" trong kỳ đang xem, "Thực đạt" của mã hàng đó PHẢI
giảm (hoặc giữ nguyên nếu Kho không có doanh thu mã đó) sau khi deploy
— đúng bằng phần doanh thu Kho đã bị loại.
