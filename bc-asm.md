# Báo cáo `bc-asm` — "Báo cáo ASM"

Tài liệu triển khai riêng cho ĐÚNG 1 báo cáo này — dành cho team IT/DBA
thực hiện từng bước.

## 1. Báo cáo này làm gì

Theo yêu cầu người dùng 18/12/2026 (dựa trên file mẫu thật "Mã quy hoạch
Mở Khê — bản chốt gửi VH — có Tồn min.xlsx"): đối chiếu **Tồn hiện tại**
và **Trạng thái mã hàng** của từng cặp (Mã điểm, Mã hàng) do admin tự
khai Tồn min (`etl.AsmTonMinTargets`, etl-admin → "Tồn min ASM"), áp dụng
**TOÀN HỆ THỐNG** (nhiều siêu thị, mỗi siêu thị có bộ Tồn min RIÊNG cho
cùng 1 mã hàng — vd mã 1001315657 có thể khai Tồn min=20 ở siêu thị 001
nhưng Tồn min=30 ở siêu thị 012).

**KHÁC HẲN** báo cáo "Cảnh báo hàng tồn" (`bc-canh-bao-ton.md`, CHỈ hiện
dòng ĐANG cảnh báo, ẩn dòng an toàn) — "ASM" liệt kê **HẾT** mọi cặp đã
khai Tồn min, kể cả dòng không có vấn đề gì, CHỈ khác nhau ở **MÀU TÔ**.

### Công thức cảnh báo (ĐẦY ĐỦ, cho MỌI dòng)

Với mỗi dòng (Mã điểm, Mã hàng) đã khai:

1. **Điều kiện "Dưới Tồn min"** — `Tồn hiện tại < Tồn min` (chỉ áp dụng
   khi Tồn hiện tại CÓ dữ liệu; dòng CHƯA có dữ liệu tồn kho — mã mới quy
   hoạch, chưa từng nhập/bán ở đúng siêu thị đó — KHÔNG được coi là
   "dưới Tồn min", vì không có số để so sánh).
2. **Điều kiện "Khác trạng thái Hoạt động"** — mã hàng có
   `SKU_DEF.STATUS ≠ '01'` (tức `'02'`=Khoá cả mua và bán, `'03'`=Khoá
   mua, `'04'`=Khoá bán), **HOẶC** mã hàng hoàn toàn KHÔNG có trong danh
   mục `SKU_DEF` (domain `pmh_full_barcode` không có dòng nào khớp Mã
   hàng đó) — cả 2 trường hợp đều coi là "khác Hoạt động".
3. **Màu tô CẢ DÒNG** (áp dụng ĐÚNG 1 trong 4, không chồng màu — đổi
   đậm hơn ở bản 21/12/2026 theo yêu cầu người dùng, xem
   `rp-server/lib/asmRunner.js:FILL_CAM/FILL_XANH/FILL_DO`):
   - **Cả 2 điều kiện cùng đúng** → tô **ĐỎ** (`F47174`).
   - **Chỉ (1) đúng** (dưới Tồn min, vẫn Hoạt động) → tô **CAM**
     (`F4B183`).
   - **Chỉ (2) đúng** (khác Hoạt động, tồn vẫn đủ/chưa rõ) → tô **XANH
     LÁ** (`A9D18E`).
   - **Không điều kiện nào đúng** → KHÔNG tô (nền trắng).
4. **Cột "Cảnh báo"** (chữ, đi kèm màu) — ghép các vế đúng bằng `" VÀ "`
   (vd "Dưới Tồn min VÀ Khác trạng thái Hoạt động"); không vế nào đúng ghi
   `"—"`; dòng CHƯA có dữ liệu tồn kho ghi thêm `"(chưa có dữ liệu tồn kho
   tại siêu thị này)"` nối vào cuối (hoặc đúng y nguyên câu đó nếu không
   có vế nào khác).

### Nguồn từng cột hiển thị (sheet "ASM", 1 dòng = 1 cặp Mã điểm+Mã hàng đã khai)

| Cột | Nguồn |
|---|---|
| Mã điểm | `etl.AsmTonMinTargets.MaDiem` (gõ tay/upload) |
| Tên siêu thị | Tra qua "Ánh xạ Điểm - STK_ID" (`etl.DiemStkMapping`) theo Mã điểm — CHƯA khai tên hiện `"<mã> (chưa khai tên)"` |
| Mã hàng | `etl.AsmTonMinTargets.MaHang` (gõ tay/upload) |
| Tên hàng (hệ thống) | Ưu tiên domain `tonkho_chitiet_sku` (đúng siêu thị đó); KHÔNG có thì dự phòng domain `pmh_full_barcode` (chung toàn chuỗi); KHÔNG CÓ GÌ → `"Không có tên hàng trên hệ thống"` |
| Tên chung TPTS | `etl.AsmTonMinTargets.TenChungTPTS` (gõ tay, hệ thống KHÔNG tự tra được — để trống nếu admin không điền) |
| Mã/Tên ngành hàng | domain `tonkho_chitiet_sku` (đúng siêu thị đó) — CHƯA có dữ liệu tồn kho thì để trống (domain `pmh_full_barcode` không có cột này) |
| Mã/Tên NCC | Ưu tiên domain `tonkho_chitiet_sku`; KHÔNG có thì dự phòng `pmh_full_barcode` |
| Tồn hiện tại | `SUM(SoLuongTon)` domain `tonkho_chitiet_sku`, dòng GẦN NHẤT/mỗi STK_ID khớp Mã điểm (CỘNG DỒN nếu 1 Mã điểm gộp nhiều kho ảo — hiếm) — để TRỐNG nếu không khớp dòng nào |
| Tồn min | `etl.AsmTonMinTargets.TonMin` |
| Trạng thái mã hàng | `pmh_full_barcode.TrangThaiLabel` (dịch từ `SKU_DEF.STATUS`) — KHÔNG có trong danh mục ghi `"Chưa có trong danh mục SKU_DEF"` |
| Cảnh báo | Xem công thức mục trên |

### Sheet "Recap 1" — tổng hợp theo SIÊU THỊ, chia theo NGÀNH HÀNG

**SỬA bản 22/12/2026, theo yêu cầu người dùng** — trước đây sheet có 2
khối tách biệt ("A. Theo SIÊU THỊ trước..." và "B. Theo NGÀNH HÀNG
trước..."). Đã **BỎ HẲN khối B** (và dòng tiêu đề "A. ..." vì không còn
khối thứ 2 để phân biệt) — khi chỉ xem 1 (vài) siêu thị, khối B chỉ lặp
lại Y HỆT số liệu của khối A theo thứ tự khác, không thêm thông tin gì
mới. Giờ sheet chỉ còn ĐÚNG 1 bảng: mỗi siêu thị 1 dòng "TỔNG CỘNG SIÊU
THỊ" (đậm, nền xám), bên dưới là các dòng con theo TỪNG Ngành hàng CÓ mặt
trong siêu thị đó.

Mỗi dòng (tổng lẫn con) có đủ 4 cột đếm:
- **Số mã theo dõi** = tổng số dòng (Mã điểm, Mã hàng) thuộc đúng nhóm đó.
- **Cảnh báo Cam/Xanh lá/Đỏ** = đếm số dòng rơi đúng loại màu đó (xem công
  thức mục trên) trong nhóm.
- **% có cảnh báo** = `(Cam + Xanh lá + Đỏ) / Số mã theo dõi × 100`, làm
  tròn 1 chữ số thập phân — KHÔNG tính nếu Số mã theo dõi = 0.

Mã hàng CHƯA xác định được Ngành hàng (chưa có dữ liệu tồn kho ở đúng
siêu thị đó) được gộp vào nhóm `"(chưa có dữ liệu ngành hàng)"` riêng,
KHÔNG bị bỏ sót khỏi tổng.

### Sheet "Recap 2 - Quy hoạch ngành hàng" (bản mới, 19/12/2026)

Theo yêu cầu người dùng (ảnh mẫu "Mã quy hoạch Mạo Khê") — khác HẲN
"Recap 1": Recap 2 so sánh danh mục **QUY HOẠCH** (= chính các dòng đã
khai ở "Tồn min ASM") với **TOÀN BỘ MÃ HÀNG ĐANG CÓ THẬT** tại siêu thị,
theo TỪNG Nhóm lớn (vd "Tươi sống"/"FMCG") → Ngành hàng, có dòng "Cộng
<Nhóm lớn>" + dòng "TỔNG CỘNG" cuối cùng.

**Dữ liệu cần khai THÊM** (1 cột trong sheet "Ton min ASM" + 1 sheet
mới "Nhom nganh hang" — xem mục 2):
- `LaMaCore` — đánh dấu mã Core, xét RIÊNG từng dòng lúc nhập file (bản 14.62,
  theo yêu cầu người dùng):
  - Đã nhập (1/Có/X = Core, 0 = không) → theo đúng giá trị đã nhập, ở file này hoặc ở
    lần trước nếu file lần này không có cột `LaMaCore`.
  - Chưa nhập → hệ thống tra "Danh sách hàng Core" trên etl-admin (`etl.CoreItemList`,
    gồm cả Core Mart và Core Minimart) và hỏi "Bạn có muốn cập nhật theo danh sách này
    không?":
    - Đồng ý → là Core khi danh sách đó có ĐÚNG mã hàng này ở 1 Mã kho của ĐÚNG siêu thị
      đó (Mã kho mới hoặc cũ, theo "Ánh xạ Điểm - STK_ID"); không có thì không phải Core.
    - Không → để nguyên giá trị đang có (mã mới thì chưa phải Core).
    - Siêu thị chưa có mã nào ở "Danh sách hàng Core" → không hỏi, để nguyên, có báo lại.
  - Chỉ tra lúc nhập: "Danh sách hàng Core" thay đổi sau đó thì phải nhập lại file.
  - File "Xuất tất cả" chỉ ghi giá trị đã gõ, mã điền theo danh sách để trống → nhập lại
    file đó thì mã gõ tay giữ nguyên, mã còn lại được hỏi và tra lại theo danh sách mới nhất.
  - Ô công thức lỗi (#N/A...) ở cột này coi như để trống.
- `etl.AsmNganhHangNhom` — Nhóm lớn (Tươi sống/FMCG, admin tự đặt tên)
  gán cho 1 Ngành hàng TẠI 1 siêu thị cụ thể (xác nhận người dùng: 1
  ngành hàng CÓ THỂ xếp nhóm KHÁC NHAU tuỳ siêu thị — KHÔNG phải thuộc
  tính cố định toàn chuỗi).

**Phạm vi siêu thị**: bộ lọc "Siêu thị" — CHỌN CỤ THỂ 1 hay nhiều siêu
thị thì CHỈ gộp đúng các siêu thị đó; ĐỂ TRỐNG thì tự động lấy **TẤT CẢ**
siêu thị đang có ít nhất 1 dòng quy hoạch.

**Công thức ĐẦY ĐỦ từng cột** (1 dòng = 1 Ngành hàng, gộp CHUNG mọi siêu
thị đang trong phạm vi xem — TRỪ cột "Mã hiện có"):

| Cột | Công thức |
|---|---|
| Mã hiện có \<ST\> | Đếm mã hàng (DISTINCT) CÓ tồn kho (kể cả 0/âm) tại ĐÚNG (siêu thị đó, ngành hàng đó) — domain `tonkho_chitiet_sku` (quét TOÀN BỘ mã hàng hiện có tại siêu thị, KHÔNG giới hạn theo danh sách quy hoạch). **TÁCH THÀNH NHIỀU CỘT, mỗi siêu thị đang trong phạm vi xem 1 cột riêng** (giống bố cục Top 200 Sale). Siêu thị **CHƯA khai STK** ở "Ánh xạ Điểm - STK_ID" (etl-admin) hiện **"(chưa khai STK)"** thay vì số 0 — phân biệt rõ "chưa biết số thật vì thiếu ánh xạ" với "0 THẬT vì ngành hàng đó hết sạch mã tại siêu thị" |
| Mã quy hoạch | Đếm SỐ DÒNG (KHÔNG dedup theo mã — 1 mã khai ở 2 siêu thị tính 2) đã khai ở "Tồn min ASM" cho đúng ngành hàng đó, trong phạm vi siêu thị đang xem |
| Tăng/giảm hệ thống DSM | `Mã quy hoạch − TỔNG "Mã hiện có"` — CHỈ cộng các siêu thị ĐÃ khai STK (bỏ qua siêu thị "(chưa khai STK)", không tính nhầm 0 THẬT) |
| Sku Tăng giảm sau quy hoạch gốc | Trong khoảng ngày đang lọc, với các mã ĐANG quy hoạch (danh sách "Tồn min ASM" trên ETL): `số mã DSMART mở lại − số mã DSMART khoá`. Xem ví dụ và điều kiện ở mục "Cách tính Sku Tăng giảm" bên dưới |
| Doanh số All hệ thống (\<năm\>) | Doanh số thực bán của ĐÚNG các mã hàng đang quy hoạch (danh sách upload ở "Tồn min ASM") thuộc ngành hàng đó, cộng trên **TOÀN chuỗi** Mart + Mini Mart, kể cả siêu thị không quy hoạch mã đó. **Loại Kho**. Không phụ thuộc bộ lọc "Siêu thị" (bộ lọc chỉ quyết định lấy mã quy hoạch của siêu thị nào). 1 mã quy hoạch ở nhiều siêu thị chỉ tính 1 lần. Số lấy từ `DoanhThu` (gồm bán lẻ + bán buôn), domain `doanhthu_sku_nganhhang`, trong khoảng ngày của bộ lọc "Khoảng ngày tính doanh số"; để trống = từ 01/01 năm nay đến hôm nay |
| Doanh số Siêu thị Quy hoạch (\<năm\>) | Cùng nguồn, cùng khoảng ngày. Mỗi dòng quy hoạch (Mã điểm + Mã hàng) lấy doanh số của mã đó tại ĐÚNG siêu thị đó, rồi cộng các siêu thị đang xem. Mã bán ở siêu thị KHÔNG quy hoạch mã đó thì không tính vào cột này |
| Tỷ trọng Doanh số STQH/ Tổng toàn chuỗi | `Doanh số Siêu thị Quy hoạch ÷ Doanh số All hệ thống × 100` — các siêu thị đang xem chiếm bao nhiêu % doanh số toàn chuỗi của chính các mã quy hoạch đó |
| Mã Core trong QH | Đếm SỐ DÒNG quy hoạch là mã Core (`LaMaCore`; cùng cách đếm "DÒNG" như "Mã quy hoạch", không dedup) |
| Doanh số mã Core trong QH (\<năm\>) | Giống "Doanh số Siêu thị Quy hoạch" nhưng CHỈ cộng các dòng quy hoạch là mã Core. "Mã Core trong QH" là SỐ MÃ, cột này là SỐ TIỀN của chính các mã đó |
| % Doanh số Core/Doanh số ngành | `Doanh số mã Core trong QH ÷ Doanh số Siêu thị Quy hoạch × 100` |
| Số mã QH tạo 80% Doanh số | Trong từng ngành hàng: sắp các dòng quy hoạch theo doanh số thực bán của mã đó tại ĐÚNG siêu thị đó, giảm dần, cộng dồn tới khi đạt ≥80% "Doanh số Siêu thị Quy hoạch" của ngành hàng — đếm số dòng tối thiểu cần. Ngành hàng chưa bán được gì: 0. Dòng "Cộng"/"TỔNG CỘNG" cộng số của các ngành hàng |
| QH đang hết hàng | Đếm SỐ DÒNG quy hoạch có Tồn hiện tại **từ 0 trở xuống, gồm cả tồn âm** (người dùng chốt 25/12/2026, trước bản 14.97 chỉ đếm đúng bằng 0). Chưa có dữ liệu tồn kho thì không đếm (không phải "dưới Tồn min" — xem sheet "Cảnh báo tồn kho" cho điều kiện đó) |
| Cần mở lại trạng thái | Đếm MÃ HÀNG PHÂN BIỆT (dedup theo Mã hàng, KHÁC "Mã quy hoạch" ở trên) có Trạng thái mã hàng ≠ "Hoạt động" NHƯNG VẪN CÓ trong SKU_DEF — lý do dedup: đây là HÀNH ĐỘNG xử lý 1 LẦN cho CẢ CHUỖI, 1 mã khai ở nhiều siêu thị không tính thành nhiều việc cần làm |
| Cần khai mã mới | Đếm MÃ HÀNG PHÂN BIỆT (dedup) HOÀN TOÀN KHÔNG có trong SKU_DEF |

**Vì sao các cột này để trống?** (từ bản 14.61, trước đây hiện 0; báo cáo có dòng
cảnh báo nêu siêu thị nào chưa khai mã nào)
- "Mã Core trong QH", "Doanh số mã Core trong QH", "% Doanh số Core/Doanh số ngành": siêu thị chưa có
  mã Core nào ở "Tồn min ASM". Kiểm tra "Danh sách hàng Core" và "Ánh xạ Điểm
  - STK_ID" rồi nhập lại file Tồn min ASM.
- Xem nhiều siêu thị mà chỉ 1 vài siêu thị thiếu: ngành hàng (hoặc dòng tổng) nào không
  siêu thị nào có dữ liệu thì để trống; dòng còn lại vẫn có số nhưng chưa tính siêu thị
  thiếu nên cột % ở dòng đó thấp hơn thực tế. File Excel/PDF ghi ở tiêu đề có bao nhiêu
  siêu thị chưa khai.

**Doanh số lấy từ số thực bán, không nhập tay** (bản 14.64, 22/12/2026): các cột
"Doanh số mã Core trong QH", "% Doanh số Core/Doanh số ngành", "Số mã QH tạo 80% Doanh số" trước đây
chờ nhập tay `DS2026DuKien` nên để trống. Đối chiếu file "Mã quy hoạch Mạo Khê" gốc thì "DS 2026 tại ST"
là doanh số THỰC BÁN, nên nay báo cáo tự tính, không cần nhập doanh số (2 cột Core vẫn cần siêu thị đã có
mã Core). Cột "DS mã quy
hoạch" cũ bỏ hẳn (người dùng chốt 22/12/2026) vì khi tính từ số thực bán thì luôn bằng "Doanh số Siêu thị
Quy hoạch". Hai điểm KHÁC file gốc: (1) file gốc chia "% Doanh số Core/Doanh số ngành" cho doanh số CẢ ngành hàng
của siêu thị, gồm mã chưa quy hoạch; báo cáo chia cho doanh số các mã đang quy hoạch (người dùng chốt
22/12/2026 là chỉ tính mã đang quy hoạch); (2) file gốc đếm "80%" theo từng nhóm hàng nhỏ rồi cộng lại
(vd ngành 1001 ra 88), báo cáo đếm theo cả ngành hàng (ra 54) nên số nhỏ hơn.

Cột "% trên mã quy hoạch" đã bỏ khỏi Recap 2 theo yêu cầu người dùng (bản 14.69, 22/12/2026).

**Nhóm "Cộng \<Nhóm lớn\>"/"TỔNG CỘNG"**: CỘNG DỒN đúng các cột SỐ ở trên
của mọi Ngành hàng trong nhóm (kể cả "Mã hiện có" từng cột siêu thị);
riêng 2 cột % (Tỷ trọng Doanh số STQH/ Tổng toàn chuỗi, % Doanh số Core/Doanh số ngành)
TÍNH LẠI từ tử/mẫu đã cộng dồn (KHÔNG lấy trung bình cộng
% của từng dòng con — tránh sai lệch khi các ngành hàng có quy mô khác
nhau). Ngành hàng CHƯA xác định (chưa có dữ liệu tồn kho) rơi vào nhóm
`"(Chưa gán nhóm)"`.

**Màu Recap 1 và Recap 2** (22/12/2026, lấy đúng từng ô từ file mẫu
`ASM_2.xlsx` người dùng tự tô) — giống nhau trên web, Excel, PDF và email:

| Sheet | Phần | Màu nền | Chữ |
|---|---|---|---|
| Recap 1 | Tiêu đề "Cảnh báo Cam (dưới Tồn min)" | Cam `E46C0A` | Đen |
| Recap 1 | Tiêu đề "Cảnh báo Xanh lá (khác trạng thái)" | Xanh lá `00B050` | Đen |
| Recap 1 | Tiêu đề "Cảnh báo Đỏ (cả 2)" | Đỏ `C0504D` | Đen |
| Recap 1 | Các tiêu đề còn lại | Xanh dương `558ED5` | Đen |
| Recap 1 | Mọi dòng số liệu (Excel có kẻ viền) | Trắng `FFFFFF` | Đậm |
| Recap 2 | Tiêu đề "Sku Tăng giảm sau quy hoạch gốc", "Doanh số Siêu thị Quy hoạch", "Tỷ trọng Doanh số STQH/ Tổng toàn chuỗi" | Xanh lá `00B050` | Trắng |
| Recap 2 | Tiêu đề "QH đang hết hàng" | Cam `F79646` | Đen |
| Recap 2 | Các tiêu đề còn lại (kể cả "Mã ngành/nhóm") | Xanh nhạt `B7DEE8` | Đen |
| Recap 2 | Dòng "Cộng ..." và "TỔNG CỘNG" | Xanh nhạt `B7DEE8` | Đậm |

**Thời gian hiện trên từng sheet** (22/12/2026) — trên web, Excel, PDF, email:
- Recap 2: "Doanh số từ ... đến ..." (đúng bộ lọc khoảng ngày, để trống =
  từ 01/01 năm nay đến hôm nay).
- 5 sheet còn lại: "Tồn kho và trạng thái mã hàng hiện tại". Các sheet này là số liệu
  hiện tại, bộ lọc khoảng ngày KHÔNG áp dụng.
- Sheet nào cũng có "Số liệu cập nhật đến HH:mm dd/mm/yyyy" (bản 16.7), là giờ đọc tồn
  kho từ DSMART ở lượt gần nhất (15 phút 1 lần). Trạng thái mã hàng 4 giờ mới đọc 1
  lần, doanh số 15 phút 1 lần: phần nào cũ hơn tồn kho thì ghi thêm trong ngoặc, ví dụ
  "(trạng thái mã hàng đến 08:00)". Quá 24 giờ chưa cập nhật thì có câu cảnh báo.

**Cách tính "Sku Tăng giảm sau quy hoạch gốc"** (22/12/2026, người dùng chốt):
- Mốc so sánh là danh sách mã đang quy hoạch trên ETL. Mã không có trong danh
  sách thì không tính. Mỗi dòng quy hoạch (Mã điểm + Mã hàng) tính 1 lần,
  giống cột "Mã quy hoạch": 1 mã quy hoạch ở 2 siêu thị bị khoá là −2.
- Trạng thái lấy từ DSMART (`SKU_DEF.STATUS`): `01` = Hoạt động; `02`/`03`/`04`
  = khoá. So trạng thái ĐẦU khoảng ngày với CUỐI khoảng ngày:
  - Hoạt động → khoá: −1.
  - Khoá → Hoạt động: +1.
  - Không đổi, hoặc khoá rồi mở lại trong cùng khoảng ngày: 0.
- Ví dụ: ETL có 100 mã đang hoạt động, DSMART khoá cả 100 → −100. DSMART mở
  lại 200 mã đang quy hoạch → +200. Cả hai trong cùng khoảng → +100.
- Trạng thái là chung toàn chuỗi (DSMART không có trạng thái riêng từng siêu thị).
- **Chỉ có số từ ngày bắt đầu ghi lịch sử** (lượt đồng bộ đầu tiên sau khi lên
  bản 14.59). DSMART không lưu lịch sử nên không lấy lại được thời gian trước
  đó. Khoảng ngày nằm trọn trước mốc này → ô để TRỐNG (không phải 0). Khoảng
  ngày bắt đầu trước mốc → tính từ mốc, dòng thời gian ghi "Sku tăng giảm: ghi
  nhận từ dd/mm/yyyy".
- Trạng thái đồng bộ 4 giờ/lần, nên thay đổi trên DSMART hiện sau tối đa
  khoảng 4 giờ.
- Nguồn: bảng `dwh.SkuStatusHistory`, ETL tự ghi sau mỗi lượt đồng bộ job
  "PMH - Full Barcode" (`etl/lib/skuStatusHistory.js`).

**Doanh số năm cũ của siêu thị đã đổi mã STK** (22/12/2026, người dùng chốt):
"Doanh số All hệ thống" và "Doanh số Siêu thị Quy hoạch" cộng CẢ mã STK mới lẫn
mã STK cũ khai ở "Ánh xạ Điểm - STK_ID", nên xem năm trước vẫn đủ doanh số của
siêu thị đóng rồi mở lại. Mã STK cũ nay đang là mã mới của siêu thị KHÁC thì
không cộng, tránh tính nhầm. Hai cột vẫn loại Kho.

**Tài khoản chỉ được xem một số siêu thị (bản 14.97, quy tắc A12)**: "Doanh số All hệ thống" và "Tỷ trọng Doanh số STQH/ Tổng toàn chuỗi" để trống, có câu nhắc, vì là số toàn chuỗi. Người dùng chốt ngày 25/12/2026: các tài khoản này không được xem.

**Cửa hàng đã đóng cửa vẫn được tính** ở báo cáo ASM, để so sánh với quá khứ (người dùng chốt 25/12/2026). Báo cáo tính theo danh sách siêu thị trong file "Tồn min ASM".

**Doanh số chỉ tính mã đang quy hoạch** (22/12/2026, người dùng chốt; trước đó
tính cả mã chưa quy hoạch của ngành hàng):
- Ví dụ: mã A quy hoạch ở siêu thị 1 và 2. Trong năm bán 70 ở siêu thị 1, 20 ở
  siêu thị 2, 400 ở siêu thị 3. Siêu thị Quy hoạch = 70 + 20 = 90. All hệ thống =
  490. Chỉ lọc siêu thị 1: Siêu thị Quy hoạch = 70, All hệ thống vẫn 490.
- Xem năm cũ: vẫn dùng danh sách mã ĐANG có trên ETL hôm nay, lấy doanh số năm cũ.
- Hai cột này NHỎ HƠN doanh thu ngành hàng ở báo cáo khác vì không gồm mã chưa
  quy hoạch — không phải lỗi.
- Dòng "Cộng"/"TỔNG CỘNG" tính lại từ danh sách mã, 1 mã rơi vào 2 ngành hàng
  (do có siêu thị chưa có tồn của mã đó) chỉ tính 1 lần vào All hệ thống.

### 3 sheet "Cảnh báo" MỚI — bố cục mỗi siêu thị 1 cột (bản mới, 19/12/2026)

Theo yêu cầu người dùng — liệt kê CHI TIẾT từng mã hàng (KHÔNG gộp số
đếm như Recap 1/2), mỗi siêu thị đang trong phạm vi xem là 1 (vài) CỘT
RIÊNG — bố cục giống báo cáo "Top 200 Sale" — để nhìn ngay 1 mã hàng
đang vướng ở ĐÚNG siêu thị nào.

- **"Cảnh báo trạng thái mã hàng"** — liệt kê mã hàng có "Khác trạng
  thái Hoạt động" (xem mục 1) — **1 DÒNG/MÃ HÀNG** (KHÔNG lặp theo siêu
  thị, vì Trạng thái mã hàng CHUNG TOÀN CHUỖI — 1 cột riêng). Mỗi cột
  siêu thị chỉ đánh dấu **"Có"/"—"** = mã đó CÓ dữ liệu tồn kho (dù
  0/âm) tại ĐÚNG siêu thị đó hay không (= "có đang bán tại siêu thị
  này"), KHÔNG lặp lại Trạng thái. Cột "Ghi chú" phân biệt "Cần khai mã
  mới trước" (chưa có trong SKU_DEF) / "Cần mở lại trạng thái để nhập
  thêm" (có trong SKU_DEF nhưng khoá). Tô XANH LÁ cả dòng.
- **"Cảnh báo tồn kho"** — liệt kê mã hàng có "Dưới Tồn min" ở ÍT NHẤT 1
  siêu thị (xem mục 1) — 1 dòng/mã hàng, mỗi siêu thị 2 cột "Tồn
  min"/"Tồn hiện tại" riêng (siêu thị KHÔNG liên quan tới dòng cảnh báo
  đó để trống). Tô CAM cả dòng (mirror cơ chế `__rowFillColor` đã dùng
  cho sheet "ASM" — KHÔNG có cơ chế tô riêng từng Ô trong hệ thống hiện
  tại, nên tô CẢ DÒNG thay vì chỉ đúng ô "Tồn hiện tại" dưới ngưỡng).
- **"Cảnh báo cả 2"** — liệt kê mã hàng vừa "Dưới Tồn min" VỪA "Khác
  trạng thái Hoạt động" TẠI CÙNG 1 siêu thị (đúng điều kiện tô ĐỎ ở sheet
  "ASM") — 1 dòng/mã hàng, có cả cột Trạng thái (chung) LẪN cặp Tồn
  min/Tồn hiện tại theo từng siêu thị. Tô ĐỎ cả dòng.

Cả 3 sheet đều là báo cáo PHẲNG (không có dòng Tổng/nhóm) nên PHẢI áp
dụng quy tắc 200 dòng trên web (`REPORT_WEB_DISPLAY_CAP`, xem
`lib/reportCellFormat.js`) — xuất Excel/PDF vẫn đầy đủ.

### Loại trừ Kho

Theo đúng quy tắc CLAUDE.md "Mọi báo cáo (TRỪ Báo cáo tổng hợp doanh thu
siêu thị) PHẢI LOẠI TRỪ Kho" — ASM **KHÔNG** nằm trong ngoại lệ đó. Mã
điểm là Kho (`etl.DiemStkMapping.LoaiChuoi = 'KHO'`) bị **CHẶN NGAY LÚC
NHẬP** ở etl-admin (từ chối cả file, không ghi gì) — xem
`etl/lib/asmTonMinTargetsImport.js:rejectKhoMaDiems()`.

## 2. Nguồn dữ liệu

KHÔNG tạo VIEW mới — dùng lại NGUYÊN domain đã có:
- `tonkho_chitiet_sku` (tồn kho + tên/ngành hàng/NCC theo từng siêu thị)
  — xem `bc-ton-kho-chi-tiet.md` — dùng cho CẢ sheet "ASM" (chỉ quét đúng
  mã đã quy hoạch) LẪN "Mã hiện có" của Recap 2 (quét TOÀN BỘ mã hàng,
  KHÔNG giới hạn theo quy hoạch — xem `loadMaHienCoByStore()`).
- `pmh_full_barcode` (trạng thái mã hàng + tên/NCC dự phòng toàn chuỗi)
  — xem `bc-pmh-full-barcode.md`.
- `doanhthu_sku_nganhhang` (bản mới, dùng cho "Doanh số All hệ thống"/"Doanh số Siêu thị Quy hoạch" ở Recap 2)
  — xem `bc-doanh-thu-sku-nganhhang.md` — CÓ cả job Live lẫn job Lịch sử
  chồng lấn, BẮT BUỘC khử trùng (EntityCode,EventDate) giữ `SyncedAt`
  mới nhất trước khi `SUM(DoanhThu)` (xem `loadDoanhThuTheoMaHang()`).
- "Ánh xạ Điểm - STK_ID" (`etl.DiemStkMapping`) — tra Tên siêu thị + loại
  trừ Kho + STK_ID của từng siêu thị.

**LƯU Ý**: domain `tonkho_sku` (khác hẳn `tonkho_chitiet_sku`) **KHÔNG
dùng được** cho "Mã hiện có" — domain đó THIẾU hẳn dimension
`MaNganhHang` nên không nhóm được theo ngành hàng.

Bảng `etl.AsmTonMinTargets` (xem `etl-db/schema.sql`) — cột
`LaMaCore` dùng cho Recap 2:

```sql
CREATE TABLE etl.AsmTonMinTargets (
    Id             INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
    MaDiem         NVARCHAR(50)  NOT NULL,
    MaHang         NVARCHAR(50)  NOT NULL,
    TenChungTPTS   NVARCHAR(300) NULL,
    TonMin         DECIMAL(18,4) NOT NULL,
    DS2026DuKien   DECIMAL(18,4) NULL,       -- không còn dùng từ bản 14.64
    LaMaCore       BIT           NOT NULL DEFAULT 0, -- MỚI
    LaMaCoreNhapTay BIT          NULL,       -- giá trị gõ trong file, NULL = để trống (14.61)
    ImportedAt     DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
    ImportedBy     NVARCHAR(50)  NULL,
    CONSTRAINT UX_AsmTonMinTargets_MaDiem_MaHang UNIQUE (MaDiem, MaHang)
);
```

Bảng MỚI `etl.AsmNganhHangNhom` (19/12/2026, cho Recap 2) — xem
`etl-db/schema.sql`:

```sql
CREATE TABLE etl.AsmNganhHangNhom (
    Id           INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
    MaDiem       NVARCHAR(50)  NOT NULL,
    MaNganhHang  NVARCHAR(50)  NOT NULL,
    NhomLon      NVARCHAR(100) NOT NULL,
    ImportedAt   DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
    ImportedBy   NVARCHAR(50)  NULL,
    CONSTRAINT UX_AsmNganhHangNhom_MaDiem_MaNganhHang UNIQUE (MaDiem, MaNganhHang)
);
```

## 3. Các bước triển khai (theo ĐÚNG thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy `etl-db/schema.sql` (tạo/CẬP NHẬT `etl.AsmTonMinTargets` + bảng mới `etl.AsmNganhHangNhom`, CSDL `HCRC_ETL`) | IT/DBA |
| 2 | Chạy `etl-db/grants.sql` (GRANT SELECT cho `etl_diem_stk_reader`, CSDL `HCRC_ETL`) | IT/DBA |
| 3 | Chạy `rp-db/schema.sql` (thêm `'asm'` vào whitelist `CK_ReportCatalog_SourceType`, CSDL `HCRC_RP`) | IT/DBA |
| 4 | Chạy `dwh/schema.sql` (bảng `dwh.SkuStatusHistory`, CSDL `HCRC_DWH`) | IT/DBA |
| 4b | `git pull` + restart `hcrc-etl` (route admin mới) + restart `hcrc-rp-server` (báo cáo mới) + build lại `etl-admin` | IT/Dev |
| 4c | etl-admin: chạy job "PMH - Full Barcode - Live (DSMART16)" 1 lần để ghi mốc trạng thái ban đầu | IT/Dev |
| 5 | Chạy lại script tạo báo cáo (thêm filter MỚI "Khoảng ngày tính doanh số (All hệ thống/Siêu thị Quy hoạch)") | IT/Dev |
| 6 | Admin khai/upload Tồn min ASM (2 sheet) | Admin etl-admin |
| 7 | Gán quyền xem báo cáo + quyền sửa menu "Tồn min ASM" | Admin rp-user/etl-admin |
| 8 | Kiểm tra báo cáo có số liệu (cả Recap 2 + 3 sheet cảnh báo mới) | IT/Dev |

Thiếu bước 1-2 → etl-admin báo lỗi "SELECT permission denied"/"Invalid
object name" khi mở trang "Tồn min ASM". **Thiếu bước 3 → chạy script
Bước 5 báo lỗi "The INSERT statement conflicted with the CHECK
constraint 'CK_ReportCatalog_SourceType'"** (`app.ReportCatalog` CHỈ
nhận các giá trị `SourceType` đã khai sẵn trong whitelist này — `'asm'`
là giá trị MỚI, PHẢI chạy `rp-db/schema.sql` TRƯỚC). Thiếu bước 6 → báo
cáo "ASM" luôn hiện RỖNG (không phải lỗi, chỉ là chưa khai gì). **Thiếu
bước 5 (quên chạy lại script sau khi thêm filter mới)** → bộ lọc "Khoảng
ngày tính doanh số (All hệ thống/Siêu thị Quy hoạch) ở Recap 2" KHÔNG hiện trên web (vẫn chạy mặc
định cả năm, không phải lỗi nhưng thiếu tuỳ chọn).

## Bước 5 — Tạo báo cáo

```bash
cd rp-server
node scripts/seedAsmReport.js [menuCode]   # mặc định reports-mua-hang
```

Tạo `ReportId = bc-asm`, `SourceType = 'asm'`. Chạy lại an toàn
(idempotent, khớp theo `ReportId`).

## Bước 6 — etl-admin: khai Tồn min ASM

Vào **"Tồn min ASM"** (menu `asm-ton-min-targets`, yêu cầu quyền SỬA
ngay cả để xem — `editOnly`, mirror "Cảnh báo hàng tồn") — file .xlsx có
**2 SHEET** (bản mới, 19/12/2026 — mirror cách BRG Weekly Post gộp SKU +
Trọng số vào 1 file):

1. Sheet **"Ton min ASM"** — cột `MaDiem` (BẮT BUỘC, Mã điểm 3 số,
   KHÔNG được là Kho), `MaHang` (BẮT BUỘC), `TenChungTPTS` (TUỲ CHỌN, gõ
   tay), `TonMin` (số, BẮT BUỘC với mã mới), `LaMaCore` (TUỲ CHỌN, 1/Có/X — cho Recap 2; để trống thì
   hỏi có tra "Danh sách hàng Core" không).
2. Sheet **"Nhom nganh hang"** (TUỲ CHỌN — có thể để trống/không có
   trong file nếu chưa cần Recap 2) — cột `MaDiem`, `MaNganhHang`,
   `NhomLon` (gõ tay tuỳ ý, vd "Tươi sống"/"FMCG").

Bấm **"Tải file mẫu"** để lấy đúng khung 2 sheet này → điền → **"Nhập
file Tồn min ASM"**. Mặc định: mã đã có thì cập nhật, mã mới thì thêm, mã
không có trong file giữ nguyên; file thiếu cột nào thì giữ giá trị cũ của cột đó.
Chọn "Thay toàn bộ" thì danh sách của từng sheet đúng bằng file, kể cả file 1 dòng: Mã điểm
không có trong file cũng bị xoá (có hỏi lại, bản 16.9); sheet không có dòng nào thì giữ nguyên. Chi tiết: mục 16.1 của
`hướng_dẫn_báo_cáo.md`.

File có dòng MaDiem là Kho (ở BẤT KỲ sheet nào) → bị từ chối CẢ FILE
(400, không ghi gì), thông báo rõ (các) Mã điểm nào là Kho.

Người dùng bị giới hạn phạm vi siêu thị (`storeScope`) chỉ khai/thấy được
dữ liệu của ĐÚNG các siêu thị trong phạm vi được gán (áp dụng cho CẢ 2
sheet).

Trang etl-admin có thêm khối **"Nhóm ngành hàng — Recap 2"** (chỉ
xem/xoá, sửa/thêm qua sheet "Nhom nganh hang" ở trên) để kiểm tra lại
đã gán nhóm đúng chưa.

## Bước 7 — Gán quyền

1. Hệ thống → Phân quyền (rp-user): tick `bc-asm` cho đúng vai trò cần
   xem.
2. Vai trò (etl-admin): tick `asm-ton-min-targets` (kèm quyền Sửa) cho
   đúng vai trò cần khai Tồn min.

## Bước 8 — Kiểm tra

1. Mở báo cáo "ASM" trên rp-user, sheet "ASM (chi tiết)" — đủ mọi dòng
   ĐÃ khai ở bước 5 (kể cả dòng không cảnh báo, không bị ẩn) — đối chiếu
   1 dòng CÓ tồn thấp hơn Tồn min (tô CAM, mã vẫn Hoạt động), 1 dòng mã
   hàng đã biết bị khoá (tô XANH LÁ), và nếu có cả 2 cùng lúc thì tô ĐỎ.
2. Chuyển sheet "Recap 1" — xác nhận chỉ còn ĐÚNG 1 bảng theo Siêu thị
   (không còn khối "B. Theo NGÀNH HÀNG trước..." — đã bỏ bản 22/12/2026),
   mỗi siêu thị có dòng "TỔNG CỘNG SIÊU THỊ" đậm + các dòng con theo
   Ngành hàng, số đếm Cam/Xanh lá/Đỏ ở dòng tổng = TỔNG các dòng con
   tương ứng (đối chiếu tay 1 nhóm nhỏ).
3. Xác nhận KHÔNG CÓ Mã điểm nào là Kho xuất hiện trong báo cáo (đã chặn
   từ bước nhập).
4. Chuyển sheet "Recap 2 - Quy hoạch ngành hàng" — thử CẢ 2 trường hợp:
   (a) chọn 2-3 siêu thị cụ thể ở bộ lọc "Siêu thị" → xác nhận có đúng
   số CỘT "Mã hiện có" tương ứng (đúng tên siêu thị), các cột khác GỘP
   CHUNG; (b) để TRỐNG bộ lọc → xác nhận tự động hiện CỘT cho TẤT CẢ
   siêu thị đang có quy hoạch. Đối chiếu tay 1 ngành hàng: "Mã quy
   hoạch" = đúng số dòng đã khai cho ngành hàng đó trong phạm vi đang
   xem; "Doanh số All hệ thống"/"Doanh số Siêu thị Quy hoạch" đổi đúng
   theo năm nếu đổi bộ lọc "Khoảng ngày tính doanh số (All hệ thống/Siêu thị Quy hoạch)"; thử chọn
   CHỈ 1 siêu thị → "Doanh số Siêu thị Quy hoạch" phải NHỎ HƠN HOẶC BẰNG
   "Doanh số All hệ thống" (không bao giờ lớn hơn).
5. Chuyển lần lượt 3 sheet "Cảnh báo trạng thái mã hàng"/"Cảnh báo tồn
   kho"/"Cảnh báo cả 2" — xác nhận mỗi mã hàng chỉ hiện ĐÚNG 1 dòng (dù
   quy hoạch ở nhiều siêu thị), các cột siêu thị không liên quan để
   trống, màu tô đúng (xanh lá/cam/đỏ theo đúng thứ tự 3 sheet).
6. Cột "Sku Tăng giảm sau quy hoạch gốc": chạy trên CSDL `HCRC_DWH`
   `SELECT COUNT(*), MIN(ChangedAt) FROM dwh.SkuStatusHistory` — phải có dòng.
   Khoá thử 1 mã đang quy hoạch trên DSMART, chạy lại job PMH Full Barcode, mở
   Recap 2 → ngành hàng của mã đó giảm 1 cho mỗi siêu thị quy hoạch mã đó.
7. Bấm nút "Xuất gộp" (Excel + PDF) — xác nhận file xuất có ĐỦ CẢ 6 sheet
   (ASM, Recap 1, Recap 2, 3 sheet Cảnh báo).
