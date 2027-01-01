# Hướng dẫn nghiệp vụ — trang quản trị ETL

Nội dung trang "Hướng dẫn nghiệp vụ" trên etl-admin, được đọc thẳng từ file này.
Thêm trang mới hoặc đổi nghiệp vụ thì sửa ở đây (quy tắc trong `CLAUDE.md`).
Khuôn bắt buộc của mỗi mục: xem đầu file `etl/lib/businessGuide.js`.

## Bắt đầu

### Tổng quan
Quyền xem: `*`

Trang ETL là nơi **chuẩn bị số liệu cho báo cáo**, không phải nơi xem báo cáo.

1. Phần mềm bán hàng DSMART16 ghi giao dịch, tồn kho, giá, nhập hàng.
2. **ETL (trang này)** chạy các job theo lịch, chép số liệu từ DSMART16 về kho dữ liệu chung.
3. **Trang báo cáo** đọc kho dữ liệu chung, ghép với chỉ tiêu và danh mục nhập ở đây.

Trang này có 3 loại việc:

| Việc | Ở đâu | Ai thường làm |
|---|---|---|
| Nhập chỉ tiêu | Nhóm "Chỉ tiêu" | Phòng phụ trách báo cáo |
| Khai danh mục, chiến dịch, ngưỡng tồn | Nhóm "Cấu hình khác" | Phòng phụ trách báo cáo |
| Kết nối, đồng bộ, theo dõi | Nguồn dữ liệu, Đồng bộ, Log... | IT |

**Nhập file có dòng trùng:** hai dòng giống hệt nhau thì hệ thống tự nhận 1 dòng và báo lại. Hai dòng cùng mã, cùng siêu thị (cùng tháng/ngày
với chỉ tiêu) mà nội dung khác nhau thì trang hỏi **"Loại trừ dòng trùng?"** và liệt kê từng cặp dòng:

| Trả lời | Kết quả |
|---|---|
| Đồng ý loại trừ | Trong mỗi cặp giữ dòng ghi trước, bỏ dòng ghi sau. Dòng bị bỏ được liệt kê sau khi nhập |
| Không, nhập hết (chỉ có ở Weekly Post, Push Sale, Forecast Post) | Lưu tất cả các dòng |
| Huỷ | Chưa nhập gì, sửa file rồi nhập lại |

Các trang khác không có "nhập hết" vì mỗi trường hợp chỉ có 1 số, ví dụ 1 siêu thị chỉ có 1 chỉ tiêu cho mỗi tháng. Riêng "Ánh xạ Điểm - STK_ID"
không hỏi: cả file không được nhập, phải sửa, vì loại nhầm 1 dòng là sai doanh thu ở nhiều báo cáo.

**Báo cáo thiếu số thì xem theo thứ tự:**
1. Thiếu cả siêu thị: kiểm tra "Ánh xạ Điểm - STK_ID".
2. Cột chỉ tiêu hoặc % hoàn thành hiện "—": chưa nhập chỉ tiêu cho đúng siêu thị/tháng đó.
3. Thiếu số thực đạt: xem "Log" của job đồng bộ liên quan có chạy thành công không.

### Quy tắc nhập file Excel
Quyền xem: `*`
Tài liệu: `hướng_dẫn_báo_cáo.md#16.1`

Mọi trang nhập file chỉ tiêu/danh mục dùng chung quy tắc:

- **Mặc định**: dòng trùng thì cập nhật, dòng mới thì thêm, dòng không có trong file thì giữ nguyên.
- **File không có hẳn một cột**: giữ giá trị cũ của cột đó. Muốn sửa 1 cột của 1.000 dòng thì chỉ cần
  file gồm cột khoá và cột cần sửa.
- **Có cột nhưng ô để trống**: xoá giá trị cũ của ô đó (có vài ngoại lệ, xem tài liệu chi tiết).
- **"Thay toàn bộ danh sách cũ bằng file này"**: danh sách sẽ đúng bằng file, dòng cũ không có trong
  file bị xoá, kể cả khi file chỉ có 1 dòng (bản 16.9). Chỉ tiêu theo tháng: chỉ thay các tháng có trong file. File nhiều sheet: sheet
  không có dòng nào thì giữ nguyên. Hệ thống luôn hỏi lại trước khi xoá và không cho làm khi file còn dòng lỗi.

**Xoá nhiều dòng**: tích ô ở đầu bảng để chọn hết, nút "Xoá ... đã chọn" hiện ngay trên bảng (bản 16.9). Đang lọc thì chỉ chọn các dòng khớp bộ lọc. "Danh sách hàng Core"
chia nhiều trang: chọn hết mọi trang của tab đang mở. Danh sách thẻ của chương trình tích điểm chỉ hiện một phần nên chỉ chọn các thẻ đang hiện.

**Ô số gõ dạng chữ (bản 14.97)** được đọc theo kiểu Việt Nam ở mọi trang có cột số. Ô số thật của Excel giữ nguyên.

| Gõ trong ô | Hệ thống hiểu |
|---|---|
| `1.500`, `40.000`, `29,900`, `1.234.567` | 1500; 40000; 29900; 1234567 (dấu trước đúng 3 chữ số là dấu ngăn nghìn) |
| `1.234.567,5` hoặc `1,234,567.5` | 1234567,5 |
| `12,5`, `12.5`, `1.5` | 12,5; 12,5; 1,5 |
| `0.125`, `0,125` | 0,125 (bắt đầu bằng 0 thì là số lẻ) |
| `29.900đ`, `29.900 đồng` | 29900 |
| `-` (chỉ 1 dấu gạch) | Ô trống |
| `2.000` | 2000. File xuất từ phần mềm khác có thể ghi số 2 là `2.000`: đổi cột đó sang định dạng Number trước khi nhập |
| `10%` | 0,1 ở cột tỷ lệ (Thuế, Total KM). Cột tiền, số lượng thì báo lỗi |
| `abc`, `1.23.456`, `5 triệu`, ô lỗi `#N/A`, ô đang định dạng ngày tháng | Không đoán: báo lỗi nêu rõ dòng và cột, dòng đó không được nhập. Forecast Post thì cả file chưa nhập, sửa rồi nhập lại |

Nên bấm "Tải file mẫu" hoặc "Xuất" để lấy đúng khuôn cột rồi mới sửa. Tài liệu chi tiết có bảng cột khoá
và phạm vi "Thay toàn bộ" của từng trang.

## Chỉ tiêu

### Chỉ tiêu Lãnh đạo Tập đoàn
Quyền xem: `sales-targets-corp`
Tài liệu: `báo cáo doanh thu cuối ngày.md`, `báo cáo doanh thu thành viên.md`

**Dùng cho:** "Báo cáo doanh thu cuối ngày LDTD" và bản "(Thành viên)", báo cáo tổng hợp doanh thu siêu thị của
LĐTĐ, và dòng Tổng cộng của "Báo cáo doanh thu theo ngành hàng (LDTD)" khi chọn xem theo siêu thị.
Chỉ tiêu nhập **theo ngày**.

| Cột | Bắt buộc | Ý nghĩa |
|---|---|---|
| Ngày/tháng (hoặc Ngày) | Có | Ngày áp dụng, ghi đủ 8 chữ số: 01/01/2027 là `20270101`. Hoặc dùng ô dạng ngày |
| Điểm | Có | Mã siêu thị |
| Doanh thu, Bill | Có, đủ cả 2 | Chỉ lấy số nguyên |
| Nhóm điểm | Không | Ghi chú, báo cáo không dùng |

Báo cáo hiện "—" ở cột chỉ tiêu hoặc % đạt nghĩa là siêu thị đó chưa có chỉ tiêu, không phải lỗi báo cáo.

**Ngày thiếu số 0 (bản 17.8), áp dụng cho cả "Chỉ tiêu HCRC":** file ghi `2027101` thay vì `20270101` thì hệ thống hỏi "File này là chỉ tiêu tháng 01/2027 đúng không?", kèm
số dòng, ngày đầu và ngày cuối đã hiểu. Bấm "Đúng, nhập file" thì nhập, bấm "Không đúng, để sửa file" thì chưa nhập gì. File chỉ thiếu ở vài dòng thì câu hỏi ghi số dòng đó, ví dụ "9 dòng ghi thiếu số 0 là tháng 10/2027 đúng không?". `2027101` có thể là 01/01 hoặc 01/10, hệ thống chọn theo
tháng của các dòng khác trong file. Cả file không có gì để phân biệt thì hộp hỏi ghi đỏ cả 2 cách hiểu. File có cả tháng 1 và tháng 10 thì dòng đó báo lỗi, phải sửa đủ 8 chữ số.

### Chỉ tiêu HCRC
Quyền xem: `sales-targets-hcrc`
Tài liệu: `báo cáo doanh thu cuối ngày.md`, `báo cáo doanh thu thành viên.md`

**Dùng cho:** "Báo cáo doanh thu cuối ngày HCRC" và bản "(Thành viên)", báo cáo tổng hợp doanh thu siêu thị của
HCRC, và dòng Tổng cộng của "Báo cáo doanh thu theo ngành hàng" khi chọn xem theo siêu thị.
Chỉ tiêu nhập **theo ngày**.

| Cột | Bắt buộc | Ý nghĩa |
|---|---|---|
| Kỳ | Có | Ngày áp dụng, ghi đủ 8 chữ số: 01/01/2027 là `20270101` |
| Mã đối tượng chứa | Có | Mã siêu thị |
| Mã loại chỉ tiêu | Có | `01` = doanh thu, `03` = giao dịch (bill) |
| Giá trị chỉ tiêu | Có | Giá trị của loại chỉ tiêu ở dòng đó |

Mỗi dòng chỉ mang 1 loại chỉ tiêu, hệ thống tự ghép các dòng cùng Kỳ và cùng siêu thị. File chỉ có dòng
doanh thu thì chỉ tiêu giao dịch đang có được giữ nguyên, và ngược lại.

**Chỉ tiêu tháng khác nhau giữa 2 trang (bản 14.97):** cùng siêu thị, cùng tháng mà tổng chỉ tiêu ngày ở "Chỉ tiêu HCRC" lệch từ 1.000đ trở lên so với cột ChiTieuDoanhThu ở "Chỉ
tiêu Doanh thu MTD theo kế hoạch" thì cả 2 trang hiện câu nhắc màu vàng, xét từ tháng trước trở đi. Hệ thống không tự sửa số nào. Chưa nhập đủ các ngày trong tháng thì câu
nhắc ghi rõ đã nhập mấy ngày.

### Chỉ tiêu Doanh thu MTD theo kế hoạch
Quyền xem: `sales-targets-doanhthu-mtd`
Tài liệu: `bc-doanhthu-mtd-ke-hoach.md`

**Dùng cho:** "Theo dõi doanh thu MTD theo kế hoạch". Nhập **theo siêu thị, theo tháng**.

| Cột | Bắt buộc | Ý nghĩa |
|---|---|---|
| MaSieuThi, Thang (`YYYY-MM`) | Có | Siêu thị và tháng |
| ChiTieuDoanhThu | Nên có | Chỉ tiêu **Tổng**. Báo cáo không tự cộng Bán lẻ + B2B, để trống thì cột Tổng và % hoàn thành hiện "—" |
| ChiTieuBanLe, ChiTieuB2B | Không | Chỉ tiêu Bán lẻ, B2B |
| UocThucHienBanLe, UocThucHienBanBuon | Không | Ước thực hiện cuối tháng |

Trang có câu nhắc khi chỉ tiêu tháng ở đây khác "Chỉ tiêu HCRC", xem mục đó.

- Cột CTTV, Horeca, KhachBuon trong file không còn dùng. Số thực đạt 3 nhóm này tự tính theo phân loại
  khách hàng trên DSMART16 (`DEALER.CS_LEVEL`); thấy sai thì sửa phân loại khách trên DSMART16.

### Danh sách B2B trong lẻ
Quyền xem: `b2b-trongle-skus`
Tài liệu: `bc-doanhthu-mtd-ke-hoach.md`

Nằm chung trang với "Chỉ tiêu Doanh thu MTD theo kế hoạch". Là danh sách mã hàng mà khi **một đơn hàng**
mua mã đó với giá trị trên "Giá trị điều kiện" thì coi là khách mua sỉ, dù mua ở quầy bán lẻ.

"Theo dõi doanh thu MTD theo kế hoạch" hiện phần này ở 2 khối riêng: "Doanh số B2B trong lẻ" và "Thực đạt bán lẻ khi trừ B2B trong lẻ".
"Theo dõi doanh thu MTD theo siêu thị" dùng chung danh sách này: phần B2B trong lẻ trừ khỏi cột "Bán lẻ" và cộng vào "Tổng bán buôn".
Ở "Theo dõi doanh thu MTD theo kế hoạch", cột "Bán lẻ" và "B2B" chính **giữ nguyên số gốc**, không bị trừ hay cộng thêm.
4 báo cáo Mua hàng "Doanh thu theo ngành hàng" và "theo mã hàng" (HCRC, LDTD) cũng dùng danh sách này: "B2B trong bán lẻ" là cột riêng, cột "Bán lẻ" đã trừ phần đó.

| Cột | Bắt buộc | Ý nghĩa |
|---|---|---|
| Mã hàng | Có | |
| Tên hàng | Không | |
| Mã Điểm áp dụng | Không | `All` hoặc để trống = mọi siêu thị; hoặc các mã Điểm cách nhau dấu phẩy |
| Mã Điểm loại trừ | Không | Chỉ dùng khi áp dụng = `All` |
| Giá trị điều kiện | Không | Ngưỡng của 1 đơn hàng, riêng từng mã, thấp nhất 1.000.000đ. Mã mới để trống = 5.000.000đ; mã đã có để trống = giữ ngưỡng cũ |

Một mã hàng có nhiều dòng ở các siêu thị khác nhau: hệ thống gộp siêu thị lại thành 1 dòng và báo đã gộp. Nếu các dòng
đó ghi 2 "Giá trị điều kiện" khác nhau thì trang hỏi có loại trừ không, vì mỗi mã hàng chỉ có 1 giá trị điều kiện. Đồng ý thì giữ ngưỡng của dòng đầu; dòng ghi ngưỡng khác bị bỏ, kể cả siêu thị của dòng đó.

### Chỉ tiêu Doanh thu theo ngành hàng (HCRC và LDTD)
Quyền xem: `sales-targets-nganhhang-dt`, `sales-targets-nganhhang-dt-ldtd`
Tài liệu: `báo cáo doanh thu-nhập hàng theo ngành hàng.md`

Hai trang riêng, cùng khuôn file: bản HCRC dùng cho "Báo cáo doanh thu theo ngành hàng", bản LDTD dùng cho
"Báo cáo doanh thu theo ngành hàng (LDTD)". Chỉ tiêu tính **cho toàn công ty**, không tách siêu thị.

| Cột | Bắt buộc | Ý nghĩa |
|---|---|---|
| Thang (`YYYY-MM`), MaNganhHang | Có | |
| ChiTieuDoanhThuBanLe, ChiTieuDoanhThuBanBuon | Không | Chỉ tiêu doanh thu, khối toàn hệ thống |
| ChiTieuLaiGopBanLe, ChiTieuLaiGopBanBuon | Không | Chỉ tiêu lãi gộp, khối toàn hệ thống |
| 4 cột trên thêm đuôi `_LFL` và 4 cột thêm đuôi `_NSO` | Không | Khối siêu thị ổn định và khối siêu thị mới mở |

- Cột "Total" trên báo cáo = Bán lẻ + Bán buôn, không cần nhập. **Phải nhập đủ cả Bán lẻ và Bán buôn**: chỉ nhập
  1 trong 2 thì Total lấy số còn thiếu là 0, nên "% so chỉ tiêu" của Total cao hơn thật.
- 3 khối độc lập, hệ thống **không** tự cộng Toàn hệ thống = LFL + NSO. Khối nào chưa nhập gì thì
  "% so chỉ tiêu" của khối đó hiện "—".

### Chỉ tiêu Nhập hàng theo ngành hàng
Quyền xem: `sales-targets-nganhhang-nh`
Tài liệu: `báo cáo doanh thu-nhập hàng theo ngành hàng.md`

**Dùng cho:** "Báo cáo nhập hàng theo ngành hàng". Tính cho toàn công ty, không tách siêu thị.
Cột bắt buộc: `Thang` (`YYYY-MM`), `MaNganhHang`. Cột chỉ tiêu: `ChiTieuGiaTriNhap` (giá trị nhập trong tháng).

### Chỉ tiêu Doanh thu ngành hàng theo MTD
Quyền xem: `sales-targets-doanhthu-nganhhang-mtd`
Tài liệu: `bc-doanhthu-nganhhang-mtd.md`

**Dùng cho:** "Doanh thu ngành hàng theo MTD". Nhập **theo siêu thị và ngành hàng**, báo cáo cộng mọi siêu thị
thành 1 dòng cho mỗi ngành hàng.

| Cột | Bắt buộc | Ý nghĩa |
|---|---|---|
| MaSieuThi, Thang (`YYYY-MM`), MaNganhHang | Có | |
| ChiTieuBanLe, ChiTieuBanBuon | Không | "Tổng" trên báo cáo = Bán lẻ + Bán buôn |
| UocThucHienBanLe, UocThucHienBanBuon | Không | Ước thực hiện cuối tháng |

### Kế hoạch nhập hàng
Quyền xem: `sales-targets-kehoach-nhap-hang`
Tài liệu: `bc-ke-hoach-nhap-hang.md`

**Dùng cho:** "Báo cáo Kế hoạch nhập hàng". Cột bắt buộc: `MaSieuThi`, `Thang` (`YYYY-MM`). Cột chỉ tiêu:
`KeHoachNhap` (giá trị kế hoạch nhập trong tháng của siêu thị đó).

## Chiến dịch và khách hàng

### Chiến dịch khuyến mãi (BRG Weekly Post)
Quyền xem: `promo-campaigns`
Tài liệu: `bc-brg-weekly-post.md`

**Dùng cho:** báo cáo "BRG Weekly Post". Mỗi chiến dịch nhập 1 file Excel có 2 sheet:

- **"Ma hang"**: mã 10 số, giá bán lẻ, giá khuyến mại MART/Mini, thuế, áp dụng, số lượng kế hoạch cả chuỗi.
  Một mã có thể có 2 dòng (Mart và MiniMart) với giá và số lượng khác nhau. Hai dòng cùng mã, có chung siêu thị (cùng "Áp dụng",
  hoặc 1 dòng là `All`) mà khác giá hay khác cột nào: trang hỏi loại trừ hay nhập hết. Nhập hết thì báo cáo cộng chỉ tiêu của các dòng,
  còn hàng bán và tồn kho chỉ tính 1 lần, giá trị tồn theo giá thấp nhất. Chỉ dòng giống hệt 100% mới bị bỏ bớt.
  Với mã khai đúng 1 dòng Mart và 1 dòng MiniMart: "Giá bán lẻ", "Total KM", "Thuế", "Note" dùng chung cho cả Mart và MiniMart: 2 dòng ghi khác nhau thì hệ thống lấy
  theo dòng Mart và cảnh báo. "Doanh thu kế hoạch" hệ thống tự tính = Số lượng × Giá khuyến mại ÷ (1 + Thuế).
- **"Trong so sieu thi"**: mã điểm và trọng số, dùng để **chia chỉ tiêu cả chuỗi về từng siêu thị** theo tỷ lệ.
  Trọng số tự tính lại theo doanh thu N ngày gần nhất (chọn N trước khi nhập).
  Siêu thị không có trong sheet này, hoặc trọng số bằng 0, thì chỉ tiêu trên báo cáo bằng 0. Trang có câu nhắc màu vàng nêu tên các siêu thị đó ở bảng "Trọng số siêu thị".
  Mã hàng áp dụng MiniMart mà không siêu thị MiniMart nào có trọng số thì báo cáo mất toàn bộ chỉ tiêu của mã đó ở các dòng siêu thị.

Số bán thật và tồn kho báo cáo tự lấy, trong khoảng "Ngày bắt đầu" đến "Ngày kết thúc" của chiến dịch.
Chiến dịch đã đóng chỉ xem được, bấm "Mở lại" nếu cần sửa.

### Chiến dịch Push Sale
Quyền xem: `push-sale-campaigns`
Tài liệu: `bc-push-sale.md`

**Dùng cho:** "Báo cáo Push Sale". File liệt kê mã hàng tham gia và chỉ tiêu:
`Mã ST`, `Mã hàng`, `Tên hàng`, `SL dự kiến bán`, `Doanh số dự kiến`, `Lợi nhuận dự kiến`, `Tổng đầu tư`, `Đầu tư NCC`.

- `Mã ST` = `All` là chỉ tiêu cả chuỗi, hoặc ghi 1 mã Điểm cụ thể.
- Một mã hàng **không được vừa có dòng `All` vừa có dòng mã Điểm**.
- Gõ nhầm mã kho thay cho mã Điểm thì hệ thống tự đổi về mã Điểm và báo lại.
- **Hai dòng cùng `Mã hàng`, cùng `Mã ST` mà khác số liệu**: trang hỏi "Loại trừ dòng trùng?". **Đồng ý loại trừ** là giữ dòng đầu, bỏ các
  dòng sau. **Không, nhập hết** là lưu tất cả, báo cáo cộng chỉ tiêu của các dòng. Dòng giống hệt 100% tự bỏ bớt, không hỏi.
- Ngành hàng và số bán thật báo cáo tự lấy, không nhập.

### Chiến dịch Forecast Post
Quyền xem: `forecast-post-campaigns`
Tài liệu: `bc-forecast-post.md`

**Dùng cho:** báo cáo "Forecast Post". Lập giá và chương trình khuyến mại **trước khi** cài thật lên DSMART16.
Ngày bắt đầu và kết thúc chiến dịch là bắt buộc. File có 2 sheet độc lập:

- **"Ma hang"**: giá bán, giá KM, scheme, mã tặng kèm, HOT, đơn vị sản phẩm theo phạm vi áp dụng.
- **"Chi tiet sieu thi"**: giá bán, giá KM, scheme, mã tặng kèm theo siêu thị.

Phạm vi áp dụng:
- Mã điểm áp dụng `All` và để trống 2 cột "Áp dụng Mart"/"Áp dụng Minimart" = mọi siêu thị (trừ Kho).
- Ghi `All` ở "Áp dụng Mart" = chỉ Mart; ở "Áp dụng Minimart" = chỉ Minimart.
- Cùng mã, khác siêu thị (hoặc Mart và Minimart): giá khác nhau vẫn nhập bình thường.
- **Chỉ dòng giống hệt nhau ở mọi cột mới tự bị bỏ bớt.** Cùng mã mà khác siêu thị, khác tên hàng (mã tạm như "Hàng mới", "MM"), khác
  đơn vị (lon, thùng) đều được nhập đủ, không hỏi, báo cáo hiện mỗi dòng 1 dòng.
- Cùng mã, cùng đơn vị, cùng siêu thị (mã tạm thì cùng cả tên) mà khai khác nhau (ví dụ 2 giá KM): trang hỏi loại trừ hay nhập hết, ghi rõ từng cặp
  dòng. Nhập hết thì báo cáo hiện đủ các dòng.
- Sửa file rồi nhập lại mà bớt đi 1 dòng, đổi đơn vị, hoặc đổi tên mã tạm: dòng cũ vẫn còn trong hệ thống và vẫn hiện trên báo cáo, trang sẽ liệt kê ra. Muốn bỏ thì
  xoá dòng đó, hoặc nhập lại và chọn "Thay toàn bộ".
- File thiếu cột mà mã có nhiều dòng cùng siêu thị: vẫn nhập, không rõ sửa dòng nào thì ghép theo thứ tự dòng và cảnh báo mã đó. Để
  chắc chắn đúng dòng, bấm "Xuất Excel" lấy file đủ cột rồi sửa trên đó.
- Mã tạm: giá ở sheet "Chi tiet sieu thi" phải giống giá ở sheet "Ma hang", vì báo cáo dựa vào giá để biết là mặt hàng nào.
- Đổi phạm vi của mã thì thành dòng mới, dòng cũ vẫn còn,
  cần xoá tay hoặc nhập bằng "Thay toàn bộ".

### Truy xuất hàng hoá — Mã hàng theo dõi
Quyền xem: `truy-xuat-hang-hoa-targets`
Tài liệu: `bc-truy-xuat-hang-hoa.md`

**Dùng cho:** "Báo cáo truy xuất hàng hoá" (mã bán ở siêu thị nào, bill nào, khách nào). File chỉ cần cột
`Mã hàng`; `Ghi chú` tuỳ chọn. Mã và tên nhà cung cấp tự tra theo lần nhập hàng gần nhất trong 2 năm, kể cả
các tháng cũ. Mã không có phiếu nhập nào trong 2 năm thì hiện "—".

Mã mới thêm: số liệu phát sinh từ lúc thêm có sau khoảng 15 phút; bill cũ hệ thống tự lấy về một mạch, có thể mất vài chục
phút đến vài giờ, 12 tháng gần nhất về trước rồi lùi dần về năm cũ. Trong lúc chờ, 2 sheet "Chi tiết truy xuất" và "Top khách theo mã hàng" có thể trống, báo
cáo có câu nhắc nêu mã nào chưa có bill. Nếu trang báo tự lấy lịch sử bị lỗi thì nhờ IT chạy lệnh ghi trong thông báo.

### Chương trình tích điểm
Quyền xem: `loyalty-programs`
Tài liệu: `bc-tich-diem.md`

**Dùng cho:** "Chương trình tặng voucher - tích điểm khách hàng" (menu Báo cáo MKT). **Bản này mới tính thử, chưa ghi điểm vào DSMART.** Tích điểm chỉ tính bill bán lẻ có quẹt thẻ. Tặng voucher tính mọi bill bán lẻ, kể cả khách không có thẻ. Không tính bill bán buôn.

| Ô | Ý nghĩa |
|---|---|
| Từ ngày, Đến ngày | Tự mở lúc 5h sáng ngày bắt đầu, tự đóng lúc 24h ngày kết thúc |
| Siêu thị áp dụng | Tất cả, chỉ Mart, chỉ Mini Mart, hoặc chọn từng siêu thị. Không tính Kho |
| Hình thức tặng | **Tích điểm theo %**, hoặc **Tặng voucher theo mệnh giá**. Chương trình đã bắt đầu thì không đổi được, phải kết thúc rồi nhân bản |
| Điều kiện | Bill từ X đến dưới Y được hưởng p%, hoặc được 1 voucher mệnh giá đã khai. Để trống Y là "trở lên". Các khoảng tiền không được chồng nhau |
| Khách áp dụng | Tất cả khách (tích điểm: khách có thẻ; tặng voucher: cả khách không có thẻ), hoặc chỉ các thẻ trong danh sách. Chọn danh sách thì lưu chương trình trước, rồi thêm thẻ ở khung bên dưới |
| % DSMART đang tự tích | **Nên để trống**: hệ thống tự nhận DSMART đã tích bao nhiêu % ở từng bill và cộng cho đủ, thẻ 1% hay 2% đều đúng tổng đã khai. Nhập số thì mọi thẻ được cộng thêm như nhau |
| Khách được hưởng % | **Tổng điểm khách nhận, đã gồm phần DSMART.** Khai 5%, DSMART 1% thì chương trình cộng 4%. Khách trả hàng thì chương trình chỉ trừ 4%, còn 1% DSMART tự trừ. 1 điểm = 1 đồng |
| Điểm tối đa 1 bill | Để trống là không giới hạn |
| Cho trả hàng trong bao nhiêu ngày | Khách trả hàng trong số ngày này, tính từ ngày mua, thì tự trừ điểm đã tích. Mặc định 7 |
| Dải mã voucher | Chỉ có ở tặng voucher. Không bắt buộc. Mã đầu và mã cuối của các tờ dành cho chương trình này. Không khai thì báo cáo vẫn hiện đủ bill đạt điều kiện và đối chiếu với voucher đã phát, chỉ không tìm ra voucher bị tiêu mà không có người phát |
| Khách được nhận voucher trong bao nhiêu phút sau khi mua | Chỉ có ở tặng voucher. Tính từ giờ in trên bill, mặc định 60, 1 ngày là 1.440. Trong số phút này thì trang "Phát voucher" cho phát, quá thì chỉ hiện bill và chặn. Chưa tìm thấy bill thì vẫn phát theo 6 số cuối. Bill về, hệ thống đối chiếu cũng theo số phút này (bản 18.1): số càng nhỏ thì càng ít trùng bill của quầy khác. Chỉ có bill quá giờ thì báo cáo ghi "Phát quá 60 phút" |
| Đối soát phát voucher từ ngày | Chỉ có ở tặng voucher. Để trống là từ ngày bắt đầu. Trước đó đã phát mà chưa nhập vào hệ thống thì chọn ngày thu ngân bắt đầu dùng trang "Phát voucher", và chỉ khai dải mã của các tờ chưa phát tính tới ngày đó. Tờ đã phát trước mà nằm trong dải thì khi khách tiêu sẽ bị báo đỏ |
| Bắt buộc thu ngân nhập số bill khi phát voucher | Chỉ có ở tặng voucher, **mặc định không bắt buộc**. Không bắt buộc thì voucher phát không có số bill không đối chiếu được, báo cáo có cột đếm riêng |
| Email người quản lý | Nhận báo cáo ngày hôm trước lúc 7h30 sáng, và thông báo khi chương trình đóng. Chương trình tặng voucher: thư là kết quả đối soát phát voucher |

- **"Tính thử, dự phóng điểm phải trả"**: chọn dải ngày lấy bill, chọn được các tháng cũ, ví dụ cùng đợt này năm trước. Có số điểm trung bình 1 ngày và dự phóng cho cả chương trình đang khai. Báo thiếu số liệu ngày nào thì ngày đó không nằm trong số tính.
  Cho xem trước bao nhiêu bill đạt, bao nhiêu điểm, trên bill thật, và DSMART thực tế đang tích bao nhiêu %. Không lưu gì.
- **Danh sách thẻ**: gõ mã thẻ, hoặc nhập file Excel có cột `MaThe` (bắt buộc) và `PhanTram` (không bắt buộc). Có % riêng thì mọi bill của thẻ được hưởng đúng % đó; để trống thì theo điều kiện chung.
  Thêm, đổi %, bỏ thẻ khi chương trình đang chạy thì có hiệu lực từ hôm nay; thêm và đổi % chọn được "Đầu chương trình" để tính lại các bill trong tháng.
- **Chương trình tặng voucher** (bản 15.9): mỗi bill đạt điều kiện được 1 voucher. **Không đồng bộ gì sang DSMART, hệ thống luôn chặn**, voucher chỉ lên báo cáo. Bill nằm trong cả chương trình tích điểm và chương trình voucher thì được cả hai.
  Khách trả 1 phần thì xét lại theo số tiền còn lại: bill 2.150.000 được voucher 100.000, trả 1.300.000 còn 850.000 thì chỉ còn voucher 50.000, cột "Tiền voucher tặng thay đổi" ghi -50.000. Trả hết hoặc huỷ bill thì không còn được tặng. Không thu lại tờ voucher nào.
  Danh sách thẻ dùng cột `MenhGia` thay cho `PhanTram`: thẻ có mệnh giá riêng thì mọi bill của thẻ được đúng mệnh giá đó. Không có ô "% DSMART đang tự tích" và "Điểm tối đa 1 bill".
- **Phát voucher ở quầy** (bản 17.0): thu ngân vào trang báo cáo, menu "Phát voucher", quét voucher bằng máy quét hoặc camera (gõ tay thì báo cáo ghi "Gõ tay") và nhập 6 số cuối của bill (bản 18.1), kể cả bill của khách không có thẻ; không cần bấm "Tìm bill" trước; chưa thấy bill thì so lại 6 số cuối rồi xác nhận, bill về hệ thống tự ghép (bản 17.6). Trang chỉ phát và ghi nhận, không thu hồi voucher. Kết quả đối soát ở báo cáo "Chương trình tặng voucher - tích điểm khách hàng", sheet "Đối chiếu phát voucher" và "Theo người phát". Số voucher từng siêu thị đã phát theo mệnh giá và theo ngày: sheet "Tổng hợp voucher đã phát" (bản 17.9). Chi tiết: `bc-tich-diem.md` mục 1.13, 1.14.
- **"Kết thúc chương trình"**: đóng ngay, không mở lại được. **"Tạm dừng"**: chạy tiếp được và tính bù.
- Đóng rồi thì bill mua sau giờ đóng không được tích, chỉ trừ điểm bill trả trong số ngày đã khai. Bill mua trước giờ đóng mà về máy chủ chậm thì vẫn được tích trong 2 ngày.
- **Job đồng bộ tự bật khi chương trình mở, tự tắt khi không còn chương trình nào cần chạy.** Muốn dừng hẳn bằng tay: vào trang "Đồng bộ", tắt job "Tích điểm theo chương trình".
- Sửa điều kiện khi đang chạy thì các bill đã tích được tính lại. Chương trình bắt đầu từ tháng trước thì không sửa điều kiện được: kết thúc rồi nhân bản.
- "Nhân bản" tạo bản sao đang tạm dừng. Sửa ngày rồi bấm "Chạy tiếp".

### Hạng khách hàng
Quyền xem: `customer-tiers`
Tài liệu: `bc-chan-dung-khach-hang.md`

**Dùng cho:** "Báo cáo chân dung khách hàng". Mỗi hạng đang bật thành 1 sheet `Hạng - <Tên>`.
Khai tên và ít nhất 1 điều kiện: **Doanh số**, **Số bill** trong kỳ, hoặc **Kênh** (Dùng App/Chỉ dùng thẻ/Khách
vãng lai). Ô từ/đến tính cả đúng giá trị nhập; để trống là không giới hạn. Kênh "Khách vãng lai" ra
mỗi dòng 1 bill, không áp dụng điều kiện Số bill. Số bill là số bill mua trừ số bill trả hàng.

## Danh mục dùng chung

### Ánh xạ Điểm - STK_ID
Quyền xem: `diem-stk-mapping`
Tài liệu: `quy tắc mã BU_ID và STK_ID.md`, `báo cáo doanh thu cuối ngày.md`

Danh mục siêu thị gốc của cả hệ thống. **Mã Điểm** là mã siêu thị không đổi theo thời gian; **STK_ID** là mã kho
trong DSMART16, 1 siêu thị có thể có nhiều mã và có thể đổi. Trang này nối 2 loại mã, báo cáo cộng mọi kho
về đúng siêu thị. **Siêu thị chưa khai thì báo cáo doanh thu không hiện siêu thị đó.**

| Cột | Bắt buộc | Ý nghĩa |
|---|---|---|
| MaDiem | Có | Mã siêu thị |
| MaStkCu | Không | Các mã kho dùng tính **cùng kỳ năm trước**, cách nhau dấu phẩy |
| MaStkMoi | Không | Các mã kho dùng tính **hiện tại** |
| TenSieuThi | Không | Tên hiện trên báo cáo |
| BuId | Không | Dùng cho cột **Giao dịch**. Để trống thì siêu thị đó không có số giao dịch |
| LoaiChuoi | Không | `MART`, `MINIMART` hoặc `KHO` |
| MaQLKV, Mien, VungQL | Không | Khu vực, miền, quản lý vùng |

- **Kho không phải điểm bán lẻ**: mã Điểm có LoaiChuoi = `KHO` không tính vào báo cáo doanh thu, tồn kho, khách hàng và
  không hiện ở ô chọn siêu thị. Vẫn tính Kho: 2 báo cáo tổng hợp doanh thu siêu thị (HCRC và LĐTĐ) và các báo cáo đặt
  hàng, nhập hàng, vì hàng có nhập về Kho.
- 1 mã STK_ID chỉ thuộc 1 mã Điểm. File có mã trùng thì cả lượt nhập bị huỷ để tránh cộng 2 lần doanh thu.
- **Siêu thị đổi kho** (MaStkCu khác MaStkMoi): 4 báo cáo "Doanh thu cuối ngày" và báo cáo theo tuần (kinh doanh, khách hàng)
  không so cùng kỳ năm trước cho siêu thị đó, cột hiện "—". Đây là chủ ý, vì kho cũ và kho mới được coi là 2 điểm bán
  khác nhau. Các báo cáo khác có thể vẫn lấy số năm trước của kho còn dùng chung.
- "Khoá": báo cáo coi như chưa khai siêu thị đó, cấu hình vẫn giữ để bật lại.
- Trang này cần quyền Sửa mới vào xem được.

### Cửa hàng đóng cửa
Quyền xem: `closed-stores`
Tài liệu: `bc-doanh-thu-tong-hop-hcrc.md`

Danh sách **cửa hàng đã đóng cửa**, dùng cho mọi báo cáo doanh thu. Khai ở đây rồi thì báo cáo mặc định không tính các cửa hàng
này; người xem chọn ô "Gồm cửa hàng đã đóng cửa" thì hiện thành nhóm riêng và cộng vào tổng.

Báo cáo tồn kho cũng dùng danh sách này: Tồn kho, Top 50 tồn từ 0 trở xuống, Core stock = 0, Cảnh báo hàng tồn, Tồn kho theo ngưỡng, DIO, Phủ hàng Core. Cửa hàng bị loại từ ngày sau ngày đóng cửa, không có ô chọn để
hiện lại. Báo cáo ASM thì không loại, vì mã và siêu thị là do file "Tồn min ASM" khai.

| Cột | Bắt buộc | Ý nghĩa |
|---|---|---|
| `MaKho` | Có | Mã kho (STK_ID) của cửa hàng đã đóng. Nhiều mã kho thì cách nhau bằng dấu phẩy, ví dụ `12171,12172` |
| `NgayDongCua` | Có | **Ngày bán cuối cùng**, dạng 15/05/2026. Tới hết ngày này vẫn tính như bình thường |
| `TenCuaHang` | Không | Tên hiện trên báo cáo. Nên điền khi mã điểm đã giao cho cửa hàng mới, vì "Ánh xạ Điểm - STK_ID" lúc đó chỉ còn tên mới |
| `LoaiChuoi` | Không | `MART`, `MINIMART` hoặc `KHO`. Để trống thì lấy theo "Ánh xạ Điểm - STK_ID" |

- Khai theo **mã kho**, không theo mã điểm: mã điểm được cửa hàng mới dùng lại, mã kho thì không.
- Ghi nhiều mã kho trong 1 ô thì hệ thống lưu mỗi mã kho 1 dòng, cùng tên và ngày đóng, để sửa, khoá riêng được từng kho. Báo
  cáo gộp thành 1 cửa hàng nếu các mã kho cùng mã điểm ở trang Ánh xạ, hoặc cùng tên đã khai ở đây. Mã kho
  chưa có ở trang Ánh xạ thì phải điền tên mới gộp được. Các kho đóng khác ngày thì
  khai riêng từng dòng.
- Cột `MaKho` nên để kiểu Text như file mẫu. Excel tiếng Việt coi dấu phẩy là dấu thập phân, gõ `12171,12172` vào ô thường sẽ
  thành số lẻ; gặp trường hợp này hệ thống báo lỗi dòng đó.
- Cứ giữ nguyên dòng ở "Ánh xạ Điểm - STK_ID" (kể cả đang khoá) để báo cáo lấy được chỉ tiêu và đủ số bill. Cửa hàng không có ở trang đó thì báo cáo
  đếm bill bán lẻ theo mã kho, không có chỉ tiêu.
- Đóng 1 kho mà siêu thị vẫn bán ở kho khác: **không gỡ** mã kho đó khỏi trang Ánh xạ, gỡ thì bill bị đếm 2 lần.
- "Khoá" 1 dòng: báo cáo coi như cửa hàng đó chưa khai ở đây. Sửa hoặc nhập lại file không tự mở khoá, phải bấm "Kích hoạt".
- Khai nhầm mã kho thì xoá dòng đó rồi thêm dòng mới, vì sửa dòng không đổi được mã kho.
- Trang này cần quyền Sửa mới vào xem được.
- Báo cáo nhận thay đổi sau khoảng 1 phút.
- Không áp dụng cho "Báo cáo tự do", "Hỏi đáp AI", báo cáo tồn kho, mua hàng và báo cáo theo chiến dịch.

### Siêu thị NSO
Quyền xem: `nso-stores`
Tài liệu: `báo cáo doanh thu-nhập hàng theo ngành hàng.md`, `bc-doanhthu-mtd-ke-hoach.md`, `bc-ke-hoach-nhap-hang.md`

Danh sách siêu thị **mới mở** (New Store Opening). Báo cáo doanh thu theo ngành hàng, MTD kế hoạch và Kế hoạch nhập hàng
dùng danh sách này để tách siêu thị mới mở khỏi nhóm LFL (siêu thị ổn định). Mã Điểm không có trong danh sách, hoặc đang "Khoá", được coi là LFL. Cột bắt buộc: `MaDiem`.

### Siêu thị HUB
Quyền xem: `hub-stores`
Tài liệu: `bc-ke-hoach-nhap-hang.md`

Danh sách điểm làm **kho trung chuyển**: nhận hàng từ nhà cung cấp rồi chuyển xuống kho mini. Dùng cho báo cáo
"Kế hoạch nhập hàng". Không có trong danh sách thì coi là kho thường. Cột bắt buộc: `MaDiem`.

### Danh sách hàng Core
Quyền xem: `core-item-list`
Tài liệu: `bc-core-ton-kho-0.md`, `bc-phu-hang-core.md`, `bc-asm.md`

Mã hàng **bắt buộc luôn phải có hàng**, khai riêng **theo từng kho**. File có 2 sheet "Core Mart" và "Core Minimart",
cột bắt buộc `MaKho`, `MaHang`. File chỉ có 1 sheet thì sheet kia giữ nguyên.

**Dùng cho:** "Core stock = 0", "Phủ hàng Core", và để điền mã Core khi nhập file "Tồn min ASM". Vì vậy đổi danh sách
Core thì cần nhập lại file Tồn min ASM.

## Ngưỡng tồn kho

### Cảnh báo hàng tồn
Quyền xem: `stock-alert-thresholds`
Tài liệu: `bc-canh-bao-ton.md`

Khai ngưỡng riêng cho từng cặp mã hàng và siêu thị. Tồn kho **nhỏ hơn ngưỡng** thì lên báo cáo "Cảnh báo hàng tồn";
mã chưa khai ngưỡng thì không được theo dõi. Cột bắt buộc: `MaHang`, `MaDiem`, `NguongCanhBao`.

Siêu thị có nhiều mã kho thì cộng tồn các kho rồi mới so với ngưỡng. Khi khai ngưỡng hãy tính cho cả siêu thị, không tính riêng từng kho.

Tên hàng và nhà cung cấp báo cáo tự tra. Tài khoản chỉ quản lý một số siêu thị thì file cũng chỉ được chứa các
siêu thị đó.

### Tồn min ASM
Quyền xem: `asm-ton-min-targets`
Tài liệu: `bc-asm.md`

**Dùng cho:** "Báo cáo ASM". Danh sách mã quy hoạch và tồn tối thiểu theo từng siêu thị (chỉ Mart/Minimart).

| Sheet | Cột | Ý nghĩa |
|---|---|---|
| Ton min ASM | MaDiem, MaHang (bắt buộc) | Siêu thị và mã quy hoạch |
| | TonMin | Tồn hiện tại nhỏ hơn số này thì cảnh báo. Bắt buộc với mã mới |
| | TenChungTPTS | Tên nhóm sản phẩm, tuỳ chọn |
| | LaMaCore | 1/Có/X = mã Core, 0 = không |
| Nhom nganh hang (tuỳ chọn) | MaDiem, MaNganhHang, NhomLon | Gộp ngành hàng thành nhóm lớn ở Recap 2 |

- Màu trên báo cáo: **cam** = tồn dưới Tồn min; **xanh lá** = mã khác trạng thái "Hoạt động"; **đỏ** = cả hai.
- Mã chưa nhập `LaMaCore`: hệ thống tra "Danh sách hàng Core" rồi hỏi có điền không.
- Doanh số ở Recap 2 báo cáo tự lấy từ số bán thật, không nhập.

## Đồng bộ dữ liệu

### Dashboard
Quyền xem: `dashboard`

Xem nhanh tình trạng đồng bộ: job đang chạy, nguồn kết nối, lỗi gần đây.

### Nguồn dữ liệu
Quyền xem: `data-sources`

Mỗi CSDL cần lấy số liệu khai 1 dòng (máy chủ, tên CSDL, tài khoản, mật khẩu). Hệ thống thử kết nối khi lưu.

- Nhiều chi nhánh cùng cấu trúc: dùng "Nhập hàng loạt". File đó chứa mật khẩu thật nên xoá sau khi nhập xong.
- Sao lưu hoặc chuyển máy chủ: dùng file mã hoá `.hcrcenc`. Máy chủ mới phải có cùng khoá mã hoá
  (`ETL_ENCRYPTION_KEY`) mới đọc được, nên nhờ IT chuyển cả khoá này.
- "Nhân bản" chép nguyên cấu hình và mật khẩu đã mã hoá, chỉ đổi tên.

### Đồng bộ
Quyền xem: `sync-jobs`

Mỗi job đọc 1 bảng/view của nguồn và ghi vào kho dữ liệu theo lịch. Các khái niệm chính:

| Ô khai | Ý nghĩa |
|---|---|
| Domain | Tên nhóm dữ liệu, báo cáo tìm số liệu theo tên này |
| Cột khoá | Mã định danh 1 dòng (thường là mã siêu thị, hoặc siêu thị + mã hàng) |
| Cột ngày | Ngày phát sinh của số liệu, không phải ngày chạy job |
| Cột watermark | Mốc để lần sau chỉ lấy phần mới |
| Dimensions / Measures | Cột để hiện và lọc / cột số để tính |
| Giữ lịch sử theo ngày | Bật khi báo cáo cần so sánh nhiều ngày. Tắt thì chỉ còn dòng mới nhất. Job giá bán và vùng giá luôn để tắt |
| Quét lại N ngày | Dùng khi DSMART16 còn chỉnh số của ngày đã qua. Job "Lịch sử" để 40 ngày |

- Job nhân bản luôn ở trạng thái **tắt**, kiểm tra xong mới bật.
- **Không xoá hay đặt lại mốc của job doanh thu, giao dịch lịch sử** khi chưa thống nhất: 4 báo cáo "Doanh thu cuối
  ngày" sẽ trống số cùng kỳ năm trước trong lúc quét lại.

### Trạng thái kết nối
Quyền xem: `connection-status`

Cho biết CSDL nào đang kết nối được. Tự kiểm tra 15 phút một lần, bấm "Kiểm tra lại ngay" nếu cần biết tức thì.

### Giám sát cấu trúc CSDL
Quyền xem: `schema-monitor`

6h sáng mỗi ngày hệ thống so cấu trúc các bảng nguồn với hôm trước. Mất cột hoặc đổi kiểu dữ liệu thì gửi email
cảnh báo, vì job đọc bảng đó có thể lỗi hoặc ra số sai.

### Log
Quyền xem: `log`

Nhật ký từng lượt đồng bộ: thành công hay lỗi, bao nhiêu dòng, nội dung lỗi. Đây là nơi xem đầu tiên khi báo cáo thiếu số.

Mỗi đêm job "Lịch sử" tự bỏ số của phiếu đã huỷ còn sót ở tháng đã chốt sổ gần nhất (từ ngày 11 là tháng trước). Cảnh báo "có dòng không còn ở DSMART16_EOM nhưng chưa chắc là phiếu huỷ"
nghĩa là hệ thống chưa chắc đó là phiếu huỷ nên không bỏ: báo IT kiểm tra siêu thị và ngày ghi trong cảnh báo.

### Giám sát Log CSDL
Quyền xem: `log-space-status`

Theo dõi dung lượng file log giao dịch của SQL Server, kiểm tra 15 phút một lần. File này đầy ổ đĩa thì CSDL ngừng ghi,
nên hệ thống gửi email khi vượt ngưỡng (nếu đã cấu hình email).

### Bảo trì DWH
Quyền xem: `dwh-maintenance`

Mỗi đêm (mặc định 23:30) hệ thống sắp xếp lại index và cập nhật thống kê của HCRC_DWH để báo cáo chạy nhanh.
Việc này **không sửa, không xoá số liệu**. Trang báo đỏ nếu lượt đêm không chạy. "Chạy ngay" nên bấm ngoài giờ cao điểm.

## Quản trị hệ thống

### Phân quyền và Vai trò
Quyền xem: `users`, `roles`

- **Vai trò**: gom quyền Xem hoặc Sửa/Xoá theo từng trang.
- **Phân quyền**: tạo tài khoản, gán một hoặc nhiều vai trò. Tài khoản mới chưa có vai trò thì không thấy trang nào.
- Gán siêu thị cho tài khoản: **chỉ có tác dụng ở trang "Cảnh báo hàng tồn" và "Tồn min ASM"**. Không chọn = mọi siêu thị.
  Các trang khác (chỉ tiêu, ánh xạ điểm, hàng Core...) không giới hạn theo siêu thị, có quyền Sửa là sửa được tất cả.
- Các trang trong nhóm "Chỉ tiêu" và phần lớn "Cấu hình khác" cần quyền **Sửa** mới hiện trên menu.

### Xác thực HCRC Workspace
Quyền xem: `system-hcrc-workspace`

Cho phép tài khoản đăng nhập bằng HCRC Workspace thay cho mật khẩu riêng, và đồng bộ họ tên, phòng ban. Vai trò hệ
thống luôn dùng mật khẩu riêng để vẫn vào được khi HCRC Workspace gặp sự cố. Chỉ vai trò hệ thống sửa được cấu hình.

### Nhật ký thao tác
Quyền xem: `audit-log`

Ghi ai đã thêm, sửa, xoá gì và lúc nào. Khác trang "Log" là nhật ký của job tự động.

### Chứng chỉ TLS
Quyền xem: `system`

Tải chứng chỉ để ETL chạy HTTPS trực tiếp. Chỉ dùng khi không có Nginx đứng trước.
