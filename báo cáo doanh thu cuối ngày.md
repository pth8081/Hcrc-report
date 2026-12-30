# Hướng dẫn từng bước: tạo báo cáo "Báo cáo nhanh doanh thu" cho Lãnh đạo Tập đoàn (LDTD) và HCRC

File này ĐỘC LẬP, đủ để làm từ đầu đến cuối không cần mở file khác — gồm cả
VIEW SQL, thao tác trên giao diện (kèm ảnh), và nguyên khối `DefinitionJson`
để dán thẳng vào rp-user. Phần giải thích kiến trúc/lý do kỹ thuật sâu hơn
(vì sao 2 domain riêng, các domain DSMART16 khác ngoài 2 báo cáo này...) xem
thêm `hướng_dẫn_báo_cáo.md` mục 11/15 — nhưng không bắt buộc phải đọc để
làm theo file này.

**DSMART16 thật ra là 2 CSDL riêng** — `DSMART16` (dữ liệu ĐANG PHÁT SINH
trong tháng hiện tại, "Live") và `DSMART16_EOM` (dữ liệu các tháng ĐÃ ĐÓNG
sổ trong quá khứ — "End Of Month"). Vì cột "Cùng kỳ năm trước"/"Tỷ lệ %
LFL" của báo cáo cần dữ liệu 1 NĂM TRƯỚC — chắc chắn không còn nằm trong
`DSMART16` (DB Live chỉ giữ tháng hiện tại) mà nằm trong `DSMART16_EOM` —
nên phải đọc dữ liệu doanh thu/giao dịch từ **CẢ 2 CSDL**, không phải 1.
May mắn là kiến trúc ETL đã có sẵn cơ chế đúng cho việc này (mục 11
`hướng_dẫn_báo_cáo.md` gọi đây là mô hình "2 nguồn Live + Lịch sử") — chỉ
cần tạo 2 "Nguồn dữ liệu" (1 trỏ `DSMART16`, 1 trỏ `DSMART16_EOM`) rồi tạo
2 Sync Job CÙNG 1 Domain cho mỗi loại số liệu (1 job đọc Live, 1 job đọc
Lịch sử) — dữ liệu 2 nguồn tự động ghép thành 1 dải liên tục khi báo cáo
chạy, không cần cấu hình gì thêm ở phía rp-user. Xem chi tiết ở Bước 2.

> **Lưu ý về ảnh minh hoạ**: ảnh chụp dưới đây lấy từ ĐÚNG giao diện thật
> của etl-admin/rp-user (không phải hình vẽ tay), nhưng dữ liệu hiển thị
> (tên nguồn, số liệu chỉ tiêu, danh sách báo cáo...) là **dữ liệu mẫu**
> dựng trong môi trường thử nghiệm — không phải dữ liệu thật của DSMART16.
> Bố cục nút bấm/ô nhập là chính xác 100%; tên/số bạn thấy khi làm thật sẽ
> khác (đúng theo dữ liệu bạn có).

⚠️ **BẢN 11.5 — SỬA LỖI: KHÔNG THỂ khai `LoaiChuoi='KHO'` được, dù mục
ngay dưới đây (bản 11.3) nói "ĐÃ cho khai thêm từ bản 11.0"**. Phát hiện
khi người dùng hỏi "khai Kho ở chỗ nào" sau khi thấy demo không có nhóm
Kho — kiểm tra lại mới ra: dropdown "Loại chuỗi" ở trang "Ánh xạ Điểm -
STK_ID" (etl-admin) chỉ có 2 lựa chọn `MART`/`MINIMART` (thiếu `KHO`), VÀ
validate phía server (`normalizeLoaiChuoi()`) cũng chặn cứng giá trị
"KHO" — tức là **từ bản 10.99/11.0 tới trước bản này, KHÔNG AI từng khai
được `LoaiChuoi='KHO'` cho bất kỳ mã Điểm nào trên thực tế**, dù tầng báo
cáo (nhóm "CHUỖI KHO", `excludeValues: ['KHO']` ở mục ngay dưới) đã sẵn
sàng từ lâu. Sửa: `etl/lib/diemStkMappingImport.js` thêm `'KHO'` vào
`LOAI_CHUOI_HOP_LE`, `etl-admin/src/pages/DiemStkMappingPage.jsx` thêm
`<option value="KHO">` — xem "VERSION.md" mục bản 11.5. Từ bản này, mọi
hướng dẫn "khai KHO ở Ánh xạ Điểm - STK_ID" trong file này/"bc-doanh-thu-
tong-hop-hcrc.md" mới THỰC SỰ dùng được.

⚠️ **BẢN 11.3 — Mã Điểm khai `LoaiChuoi='KHO'` KHÔNG hiện trong 4 báo cáo
"Doanh thu cuối ngày"**. Từ bản 11.0, trang "Ánh xạ Điểm - STK_ID"
(etl-admin) cho khai thêm giá trị `LoaiChuoi` thứ 3 là `KHO` (dùng cho
"Báo cáo tổng hợp doanh thu siêu thị") — 4 báo cáo "Báo cáo doanh thu
cuối ngày" ở file NÀY chỉ biết đúng 2 nhóm `MART`/`MINIMART` (xem `groupBy`
ở Bước 4), CHỦ Ý **không** nhận biết `KHO`. Người dùng xác nhận: *"báo cáo
doanh thu không hiện kho đâu nhá, hiện kho chỉ ở trong báo cáo tổng hợp
này thôi"* — đã thêm `groupBy.excludeValues: ['KHO']` vào `buildDefinition()`
(`rp-server/scripts/seedLdtdHcrcReports.js`) LOẠI HẲN mã Điểm nào có
`LoaiChuoi='KHO'` khỏi CẢ dòng dữ liệu LẪN dòng "Tổng cộng" của 4 báo cáo
này (xem `lib/compositeReportRunner.js:runCompositeReport()`) — có thể
yên tâm khai `KHO` ở "Ánh xạ Điểm - STK_ID" cho "Báo cáo tổng hợp" mà
KHÔNG ảnh hưởng gì tới 4 báo cáo ở file này. Chạy lại
`node rp-server/scripts/seedLdtdHcrcReports.js` để áp dụng (đã triển khai
trước bản này thì PHẢI chạy lại script để cập nhật `DefinitionJson`, chỉ
`git pull` + restart không đủ).

---

## 0. Báo cáo này làm gì + từng cột tính thế nào (đọc trước, KHÔNG cần hiểu SQL)

**Số liệu cập nhật đến giờ nào (bản 16.7)**: dưới tên báo cáo và trên tiêu đề file xuất có "Số liệu cập nhật đến HH:mm dd/mm/yyyy", là giờ hệ thống bắt đầu đọc
DSMART ở lượt gần nhất (doanh thu 2 phút 1 lần, số giao dịch 15 phút 1 lần). Bill bán sau giờ đó chưa có trong báo cáo. Số giao dịch cũ hơn doanh thu từ 5 phút thì ghi
thêm, ví dụ "(số giao dịch đến 10:45)". Báo cáo Thành viên đọc từng siêu thị: siêu thị nào chậm hơn 30 phút thì ghi "(cả chuỗi có 1 siêu thị cập nhật chậm, cũ nhất đến 09:10)", quá 24 giờ thì có thêm câu cảnh báo.

**Cửa hàng đã đóng cửa (bản 14.71)**: khai ở etl-admin "Cửa hàng đóng cửa" theo mã kho. Mặc định không tính. Chọn ô "Gồm cửa
hàng đã đóng cửa" ở bộ lọc thì tính. Báo cáo hiện thêm nhóm "CỬA HÀNG ĐÃ ĐÓNG CỬA", dòng "Tổng cộng" cuối bảng gồm cả nhóm này. "Top 5" xếp cửa
hàng đã đóng chung với siêu thị cùng loại, không tách nhóm. Xem quy tắc đầy đủ ở `bc-doanh-thu-tong-hop-hcrc.md`, mục 1 "Cửa hàng đã đóng cửa".


File này tạo ra **4 báo cáo** (gốc Lãnh đạo Tập đoàn, gốc HCRC — xem file
"báo cáo doanh thu thành viên.md" cho 2 bản "Thành viên") giúp Lãnh đạo
Tập đoàn/HCRC xem NHANH doanh thu bán hàng CUỐI NGÀY của từng siêu thị,
so với Chỉ tiêu đã giao và cùng kỳ năm trước — không cần đợi báo cáo kế
toán đầy đủ. Mỗi dòng = 1 siêu thị, nhóm theo **MART**/**MINIMART** (siêu
thị khai `LoaiChuoi='KHO'` ở "Ánh xạ Điểm - STK_ID" KHÔNG hiện ở đây — xem
cảnh báo bản 11.3 phía trên), có dòng "Tổng cộng" mỗi nhóm + Tổng cộng
chung.

**Ý nghĩa từng cột** (đủ cho người xem báo cáo, không rành kỹ thuật — xem
công thức SQL đầy đủ ở Bước 1 nếu cần tra lại):

- **"Thực đạt" (Doanh thu)** — tổng tiền bán hàng THẬT trong ngày (gồm CẢ
  bán buôn lẫn bán lẻ, trừ đi đúng phần trả hàng tương ứng cùng ngày) —
  KHÔNG phải số tiền khách trả tại quầy đơn thuần, mà CỘNG THÊM phần
  "SURPLUS" (phần chênh POS tự tính cho từng giao dịch) vào số tiền gốc.
- **"Thực đạt" (Giao dịch)** — ĐẾM SỐ HOÁ ĐƠN/LƯỢT BÁN thật trong ngày
  (không phải số dòng hàng), cũng đã trừ đi các hoá đơn trả hàng tương
  ứng cùng ngày.
- **"Lãi gộp" (Giá trị)** — phần lãi gộp hệ thống POS đã tự tính SẴN cho
  từng giao dịch tại đúng thời điểm bán (KHÔNG phải Doanh thu trừ giá vốn
  tính lại ở đâu khác) — cũng đã trừ đúng phần trả hàng tương ứng.
  **"Lãi gộp" (Tỷ lệ %)** = Lãi gộp ÷ Thực đạt (Doanh thu) × 100.
- **"Chỉ tiêu"** (Doanh thu/Giao dịch) — số do CON NGƯỜI tự nhập MỖI
  NGÀY ở 1 trong 2 trang etl-admin "Chỉ tiêu Lãnh đạo Tập đoàn"/"Chỉ tiêu
  HCRC" (xem Bước 3) — KHÔNG tự tính được. 1 ngày hiện "—"/`0` ở cột Chỉ
  tiêu/"Tỉ lệ đạt (%)" nghĩa là **CHƯA ai nhập Chỉ tiêu cho đúng ngày đó**,
  KHÔNG phải lỗi báo cáo — liên hệ đội Lãnh đạo Tập đoàn/HCRC để nhập bổ
  sung, không cần báo IT/Dev.
  **"Tỉ lệ đạt (%)"** = Thực đạt ÷ Chỉ tiêu × 100.
- **"Cùng kỳ năm 2025"** — SỐ THẬT của đúng cùng ngày/kỳ đang xem nhưng
  LÙI ĐÚNG 1 NĂM (không phải trung bình hay suy luận gì) — vì dữ liệu 1
  năm trước luôn nằm ở CSDL "Lịch sử" (`DSMART16_EOM`, xem đoạn đầu file),
  cột này có thể tạm trống/thiếu trong lúc job đồng bộ Lịch sử đang chạy
  lại (xem các cảnh báo "ĐÍNH CHÍNH"/bản 8.10 phía dưới) — không phải lỗi,
  tự khớp lại khi job chạy xong.
- **Giao dịch chỉ tính ngày siêu thị có doanh thu** theo mã kho mới (bản 14.87), cho cả Thực đạt và Cùng kỳ. Siêu thị đổi kho thì giao dịch ở kho
  cũ không tính, giống doanh thu.
- **"Tỷ lệ % LFL"** ("like-for-like") = Thực đạt ÷ "Cùng kỳ năm 2025" ×
  100 — tăng trưởng thật so với đúng cùng kỳ, CÙNG áp dụng cho cả Doanh
  thu lẫn Giao dịch (2 cột LFL riêng). Năm trên tên cột tự theo ngày đang
  xem (bản 14.97): xem ngày của năm 2027 thì cột là "Cùng kỳ năm 2026".
- **"Trung bình GD"** = Thực đạt (Doanh thu) ÷ Thực đạt (Giao dịch) — giá
  trị trung bình 1 hoá đơn trong ngày.
- **"Doanh thu/m2"** = Thực đạt (Doanh thu) ÷ Diện tích siêu thị (khai ở
  "Ánh xạ Điểm - STK_ID").
- **Bộ lọc "Chế độ so sánh"** — chọn "So sánh quá khứ" để ẩn hẳn 2 cột
  "Cùng kỳ"/"Tỷ lệ % LFL" (dùng khi xem 1 ngày quá khứ xa, lúc đó so với
  "cùng kỳ năm trước nữa" không còn nhiều ý nghĩa) — mặc định luôn hiện
  đủ ("Đầy đủ").

## Tổng quan các bước

1. Tạo 2 VIEW — **trên CẢ 2 CSDL** `DSMART16` và `DSMART16_EOM` (làm ở SQL
   Server Management Studio hoặc công cụ quản trị CSDL — KHÔNG phải trên
   giao diện web).
2. etl-admin → **Nguồn dữ liệu**: khai 2 kết nối (Live + Lịch sử) →
   **Đồng bộ**: tạo 4 job đồng bộ (Doanh thu × 2 nguồn, Giao dịch × 2
   nguồn — mỗi cặp CÙNG 1 Domain để tự ghép).
3. etl-admin → **Chỉ tiêu Lãnh đạo Tập đoàn** / **Chỉ tiêu HCRC**: nhập file
   chỉ tiêu tháng cho từng bên.
4. rp-user → **Hệ thống → Biểu mẫu**: tạo 2 báo cáo (LDTD, HCRC) bằng
   `DefinitionJson`.
5. rp-user → **Hệ thống → Phân quyền**: gán quyền xem đúng báo cáo cho đúng
   nhóm.
6. rp-user → **Hệ thống → Lịch gửi email báo cáo**: đặt lịch gửi tự động
   (không bắt buộc).
7. Kiểm tra lại.

---

## Bước 1 — Tạo VIEW trên CẢ 2 CSDL DSMART16 (làm trước, ngoài giao diện web)

> **Đã kiểm chứng lại bằng dữ liệu THẬT (không còn là dự đoán theo tên
> cột)** — bản trước của mục này dùng bảng `DSTK_INFO` cho VIEW "Doanh
> thu", nhưng thực tế `DSTK_INFO` HOÀN TOÀN TRỐNG (0 dòng) trên cả
> `DSMART16` lẫn `DSMART16_EOM` — không phải bảng chứa dữ liệu bán hàng
> thật. Bảng đúng là **`STRANS`** (Live) / **`STRANS_EOM`** + các bảng
> `STRANS_YYYYMM` theo tháng (Lịch sử). Xem lại toàn bộ script bên dưới —
> ĐÃ đổi khác hẳn bản trước, không chỉ sửa 2 dòng như cũ.

"Ngoài giao diện web" nghĩa là chạy trực tiếp trên CSDL DSMART16 bằng 1
công cụ quản trị SQL Server — KHÔNG phải vào etl-admin/rp-user (2 trang đó
cố tình không có chỗ gõ SQL tuỳ ý, chỉ duyệt bảng/cột có sẵn, vì lý do an
toàn).

**Công cụ**: SQL Server Management Studio (SSMS — phổ biến nhất, tải miễn
phí từ Microsoft) hoặc Azure Data Studio. Dùng bản IT/DBA đã cài sẵn nếu có.

**Các bước cụ thể — LẶP LẠI CHO CẢ 2 CSDL** (`DSMART16` rồi `DSMART16_EOM`
— 2 lượt Connect + New Query + Execute riêng, VIEW là object CỦA TỪNG CSDL,
tạo ở CSDL này không tự có ở CSDL kia dù cùng 1 máy chủ `172.16.70.20`).
Tên VIEW **giống hệt nhau** ở cả 2 CSDL (`V_HCRC_DOANHTHU_CHINHANH`/
`V_HCRC_GIAODICH_CHINHANH`) — nhưng nội dung câu lệnh **khác nhau khá
nhiều** ở VIEW Doanh thu (2 CSDL dùng 2 bảng nguồn khác cấu trúc — xem giải
thích ở Script B, đã dựng sẵn thành 2 script riêng ngay dưới đây, không
cần tự sửa tay):

1. Mở SSMS → hộp thoại "Connect to Server" hiện ra:
   - **Server name**: địa chỉ máy chủ SQL Server đang chạy DSMART16 (hỏi
     DBA/IT nếu chưa biết — thường dạng `192.168.x.x` hoặc
     `tenmaychu\SQLEXPRESS`). Thường CẢ 2 CSDL nằm CHUNG 1 máy chủ, chỉ
     khác tên Database — nếu vậy chỉ cần Connect 1 lần, đổi CSDL ở bước 2.
   - **Authentication**: SQL Server Authentication → nhập Username/Password
     của **tài khoản có quyền tạo VIEW** trên CSDL đó.
   - Bấm **Connect**.
2. Cây bên trái (Object Explorer) → mở rộng **Databases** → chọn CSDL
   `DSMART16` (lượt đầu) hoặc `DSMART16_EOM` (lượt sau).
3. Bấm **New Query** (hoặc `Ctrl+N`) — mở cửa sổ soạn thảo trống, đang trỏ
   đúng CSDL vừa chọn ở bước 2 (kiểm tra lại ô chọn Database ở thanh công
   cụ phía trên cửa sổ Query, ngay cạnh nút Execute — chọn NHẦM CSDL sẽ
   tạo VIEW vào sai chỗ mà không báo lỗi gì).
4. Dán nguyên **Script A** (đang ở CSDL `DSMART16`) hoặc **Script B**
   (đang ở CSDL `DSMART16_EOM`) — 2 script khác nhau, xem ngay dưới đây.
   Cả 2 script đã điền sẵn mã MART/MINIMART thật (`STOCK.TYPE = '01'`/`'02'`)
   — KHÔNG cần điền gì thêm, dán chạy thẳng.
5. Bấm **Execute** (hoặc phím `F5`). Không có dòng lỗi đỏ ở khung kết quả
   phía dưới là thành công.
6. Kiểm tra: mở rộng CSDL đó → mục **Views** → thấy đủ
   `V_HCRC_DOANHTHU_CHINHANH` và `V_HCRC_GIAODICH_CHINHANH` trong danh sách.
7. Lặp lại đúng bước 2-6 cho CSDL còn lại.

**Về quyền — ai nên làm bước này**: tài khoản chạy `CREATE VIEW` ở đây
KHÁC tài khoản sẽ khai ở etl-admin (mục "Nguồn dữ liệu", Bước 2 dưới) —
tài khoản khai ở etl-admin chỉ nên **CHỈ ĐỌC** (SELECT), không đủ quyền tạo
VIEW. Vì vậy bước này thường là việc của **DBA/IT quản trị DSMART16** — gửi
2 đoạn SQL này cho họ chạy giúp nếu bạn không có tài khoản quyền cao hơn.
Sau khi VIEW đã tồn tại, tài khoản chỉ-đọc dùng ở etl-admin cần được cấp
thêm quyền `SELECT` trên đúng 2 VIEW đó (DBA cấp quyền, không cần quyền tạo
VIEW).

**VIEW có tồn tại mãi mãi không?** Có — `CREATE VIEW` tạo ra 1 object lưu
CỐ ĐỊNH trong CSDL (giống như tạo 1 bảng), KHÔNG tự hết hạn, KHÔNG mất khi
khởi động lại máy chủ SQL Server, KHÔNG cần chạy lại. VIEW chỉ mất đi nếu
có ai đó chủ động chạy `DROP VIEW <tên>`. Cần lưu ý 2 điều:

- VIEW **không lưu dữ liệu riêng** — nó chỉ là 1 câu `SELECT` đã lưu sẵn
  tên. Mỗi lần job đồng bộ (Bước 2) đọc VIEW, SQL Server tự chạy LẠI câu
  `SELECT` đó trên dữ liệu THẬT MỚI NHẤT của `STRANS`/`TRANSHDR`/`STOCK`/
  `COSTPRICE` (Live) hoặc `STRANS_YYYYMM`/`STRANS_EOM`/`TRANSHDR_ARC`
  (Lịch sử) — không phải đọc số liệu cũ đã "chụp" từ lúc tạo VIEW.
- Nếu sau này DBA đổi cấu trúc 1 trong 4 bảng nguồn (đổi tên cột, xoá cột
  đang dùng trong VIEW...), VIEW sẽ báo lỗi khi chạy — cần sửa lại câu
  `CREATE VIEW` (dùng `ALTER VIEW` để sửa, không cần xoá tạo lại) cho khớp
  cấu trúc mới. Việc này hiếm khi xảy ra với 1 hệ thống đã ổn định như
  DSMART16.

### Script A — chạy trên CSDL `DSMART16` (Live)

```sql
-- VIEW 1: Doanh thu + Lãi gộp + Diện tích + Nhóm chuỗi, gộp theo (chi nhánh, ngày)
-- STRANS = bảng CHI TIẾT giao dịch thật. STOCK.TYPE (KHÔNG phải STYPE_ID —
-- cột đó luôn trống) phân loại '01'=MART, '02'=MINIMART, đã xác nhận qua
-- tên chi nhánh thật.
--
-- ĐÍNH CHÍNH LỚN (bản 8.10) — thay HẲN cách tính cũ, cả DOANH THU lẫn LÃI
-- GỘP, theo công thức DBA DSMART16 cung cấp trực tiếp:
--   1. Bản 7.6/8.1/8.8 (đã loại bỏ): JOIN COSTPRICE, rồi STK_INFO tự tính,
--      rồi STK_INFO.AVERIMPPR — cả 3 đều dựa trên giả định "Lãi gộp = Doanh
--      thu - (Số lượng × Giá vốn/đơn vị)", đọc giá vốn từ NGUỒN NGOÀI
--      STRANS. Cả 3 đều cho giá vốn ≈ giá bán ở diện rộng mã hàng — không
--      dùng được (xem "giá vốn dsmart.md" mục 1, 6).
--   2. Bản 8.10 — DBA chỉ ra STRANS có sẵn cột `SURPLUS`, chính là LÃI GỘP
--      hệ thống POS đã tự tính SẴN cho TỪNG DÒNG giao dịch tại thời điểm
--      bán — KHÔNG cần tra cứu/tính giá vốn từ đâu khác nữa. `AMOUNT` (cột
--      trước đây coi là doanh thu đầy đủ) thực ra KHÔNG bao gồm phần
--      `SURPLUS` — doanh thu đúng = `AMOUNT + SURPLUS`.
--   3. `TRANS_CODE` phân loại giao dịch: `211/221/232` = giao dịch bán,
--      `212/222` = giao dịch TRẢ HÀNG tương ứng (ghi AMOUNT DƯƠNG, phải TRỪ
--      RIÊNG chứ không tự netting qua SUM — đã xác nhận bằng dữ liệu thật:
--      TRANS_CODE 222 luôn có AMOUNT dương). VIEW chỉ lấy 5 mã này — các mã
--      khác (vd `333`, chiếm hơn nửa doanh thu 1 ngày mẫu, `SURPLUS` luôn
--      = 0) bị LOẠI HẲN khỏi "Doanh thu" — nghi là loại giao dịch khác (bán
--      sỉ/chuyển kho nội bộ...), CHƯA XÁC ĐỊNH được nghĩa chính xác — xem
--      "giá vốn dsmart.md" mục 8. HỆ QUẢ: "Doanh thu" báo cáo GIẢM đáng kể
--      so với công thức cũ (vd 1 ngày mẫu: giảm từ 364 triệu còn 164 triệu,
--      ~55%) — ĐÃ CẢNH BÁO người dùng trước khi deploy, người dùng xác nhận
--      dùng đúng công thức này.
--
--      **XÁC NHẬN THÊM nghĩa từng mã** (nguồn: anh Dương, Brg Retail,
--      04/11/2026, qua Zalo): `211` = **bán buôn**, `221` = **bán lẻ**,
--      `222` = **trả lại bán lẻ**, `212` = **trả lại bán buôn**. Vậy VIEW
--      hiện ĐANG tính CẢ bán buôn (211/212) LẪN bán lẻ (221/222) vào
--      "Doanh thu" — ĐÚNG ý đồ ban đầu (gộp chung mọi kênh bán), không cần
--      sửa gì. `232` vẫn CHƯA xác nhận nghĩa cụ thể (có thể 1 kênh bán
--      khác — chưa hỏi).
--   4. `STATUS` đọc THẲNG từ `STRANS` (bảng này tự có cột `STATUS`, không
--      cần JOIN `TRANSHDR` nữa) — cùng áp dụng cho VIEW 2 bên dưới.
CREATE OR ALTER VIEW V_HCRC_DOANHTHU_CHINHANH AS
SELECT
    d.STK_ID, CAST(d.TRAN_DATE AS DATE) AS WORK_DATE,
    SUM(CASE WHEN d.TRANS_CODE IN ('211','221','232') THEN d.QTY ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN ('212','222') THEN d.QTY ELSE 0 END) AS SoLuongBan,
    SUM(CASE WHEN d.TRANS_CODE IN ('211','221','232') THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN ('212','222') THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS doanhThu,
    -- doanhThuBanLe (bản 11.68, theo yêu cầu người dùng — phát hiện lỗi
    -- thật: "Tổng doanh thu bán lẻ thực tế" ở BRG Weekly Post đang lấy
    -- NHẦM cột doanhThu Ở TRÊN (gộp cả 211/232 bán buôn) — xem
    -- "bc-brg-weekly-post.md" bản 11.68) — CHỈ 221 (bán lẻ) trừ 222 (trả
    -- hàng bán lẻ), KHÔNG gồm 211/232 (bán buôn):
    SUM(CASE WHEN d.TRANS_CODE = '221' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = '222' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS doanhThuBanLe,
    SUM(CASE WHEN d.TRANS_CODE IN ('211','221','232') THEN d.VAT_AMT ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN ('212','222') THEN d.VAT_AMT ELSE 0 END) AS TienVAT,
    SUM(CASE WHEN d.TRANS_CODE IN ('211','221','232') THEN d.DISCOUNT ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN ('212','222') THEN d.DISCOUNT ELSE 0 END) AS TienGiamGia,
    SUM(CASE WHEN d.TRANS_CODE IN ('211','221','232') THEN d.COMM_AMT ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN ('212','222') THEN d.COMM_AMT ELSE 0 END) AS HoaHong,
    SUM(CASE WHEN d.TRANS_CODE IN ('211','221','232') THEN d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN ('212','222') THEN d.SURPLUS ELSE 0 END) AS laiGop,
    MAX(s.DIMENSION) AS dienTich,
    MAX(CASE WHEN s.TYPE = '01' THEN 'MART'
             WHEN s.TYPE = '02' THEN 'MINIMART'
             ELSE s.TYPE END) AS chain
FROM STRANS d
JOIN STOCK s ON s.STK_ID = d.STK_ID
WHERE d.STATUS <> 'D' -- 'D' = Huỷ; cột có sẵn trong STRANS, không cần JOIN TRANSHDR
  AND d.TRANS_CODE IN ('211','221','232','212','222')
GROUP BY d.STK_ID, CAST(d.TRAN_DATE AS DATE);
GO

-- VIEW 2: Số giao dịch, gộp theo (chi nhánh, ngày) — bản 8.10 CŨNG chuyển
-- hẳn sang STRANS (BU_ID có sẵn TRỰC TIẾP trong STRANS, không cần TRANSHDR
-- nữa), đếm SoGiaoDich = COUNT(DISTINCT TRANS_NUM) thay vì COUNT(*) dòng
-- header — cùng lọc TRANS_CODE/trừ trả hàng như VIEW 1. BU_ID GIỮ NGUYÊN
-- ĐẦY ĐỦ (KHÔNG rút gọn LEFT(BU_ID,3) dù câu mẫu DBA dùng cách này để gộp
-- theo chi nhánh — dự án đã CHỦ ĐỘNG BỎ hẳn kiểu tự cắt/suy đoán BU_ID từ
-- bản 7.3, từng gây lỗi thật) làm EntityCode, khớp đúng
-- `etl.DiemStkMapping.MaDiem` như trước giờ.
CREATE OR ALTER VIEW V_HCRC_GIAODICH_CHINHANH AS
SELECT BU_ID, CAST(TRAN_DATE AS DATE) AS TRAN_DATE,
    COUNT(DISTINCT CASE WHEN TRANS_CODE IN ('211','221','232') THEN TRANS_NUM ELSE NULL END)
      - COUNT(DISTINCT CASE WHEN TRANS_CODE IN ('212','222') THEN TRANS_NUM ELSE NULL END) AS SoGiaoDich,
    -- SoGiaoDichBanLe (bản 11.68) — CHỈ 221 trừ 222, xem ghi chú đầy đủ ở
    -- doanhThuBanLe phía trên:
    COUNT(DISTINCT CASE WHEN TRANS_CODE = '221' THEN TRANS_NUM ELSE NULL END)
      - COUNT(DISTINCT CASE WHEN TRANS_CODE = '222' THEN TRANS_NUM ELSE NULL END) AS SoGiaoDichBanLe,
    SUM(CASE WHEN TRANS_CODE IN ('211','221','232') THEN AMOUNT + SURPLUS ELSE 0 END)
      - SUM(CASE WHEN TRANS_CODE IN ('212','222') THEN AMOUNT + SURPLUS ELSE 0 END) AS TongTien,
    SUM(CASE WHEN TRANS_CODE IN ('211','221','232') THEN DISCOUNT ELSE 0 END)
      - SUM(CASE WHEN TRANS_CODE IN ('212','222') THEN DISCOUNT ELSE 0 END) AS TongGiamGia,
    SUM(CASE WHEN TRANS_CODE IN ('211','221','232') THEN VAT_AMT ELSE 0 END)
      - SUM(CASE WHEN TRANS_CODE IN ('212','222') THEN VAT_AMT ELSE 0 END) AS TongVAT
FROM STRANS
WHERE STATUS <> 'D' -- 'D' = Huỷ
  AND TRANS_CODE IN ('211','221','232','212','222')
GROUP BY BU_ID, CAST(TRAN_DATE AS DATE);
GO
```

> **Đã kiểm chứng bằng dữ liệu thật trước khi chốt công thức này** (ST HÀNG
> TRỐNG, STK_ID `10011`, 17 ngày đầu tháng 9/2026): tỷ lệ `Lãi/DoanhThu`
> theo `SURPLUS` ra **15-25%** ở gần như mọi ngày/chi nhánh đã kiểm — lần
> ĐẦU TIÊN trong toàn bộ quá trình điều tra ra một con số hợp lý cho bán lẻ
> (xem lịch sử đầy đủ ở "giá vốn dsmart.md" mục 6-8). Vài ngày cá biệt ra
> Lãi ÂM kèm doanh thu tăng vọt bất thường (nghi giao dịch điều chỉnh/đặc
> biệt) — chưa điều tra sâu, không chặn việc áp dụng công thức chung.
>
> **ĐÃ ĐIỀU TRA (04/11/2026, theo yêu cầu người dùng — "tháng 8 doanh số
> đột biến")**: đúng là hiện tượng này — rà `STRANS_202608` (DSMART16_EOM)
> cho 7 cặp chi nhánh/ngày "Lãi gộp ÂM nặng" của tháng 8/2026, tìm ra 2
> nguyên nhân ĐỘC LẬP:
> 1. **Giao dịch bán buôn (mã `211`, số lượng RẤT lớn — hàng trăm/nghìn
>    đơn vị/lần) tính giá vốn SAI** → `SURPLUS` ra âm nặng (vd 1 đơn
>    184.662.000đ/1000 đơn vị ra Lãi gộp -34.662.000đ) — NGƯỜI DÙNG ĐÃ XÁC
>    NHẬN đây LÀ DOANH THU THẬT (bán buôn thật), chỉ riêng cách tính GIÁ
>    VỐN cho loại bán buôn này bị sai ở nguồn — KHÔNG ảnh hưởng số
>    "Doanh thu", chỉ ảnh hưởng "Lãi gộp"/"Tỷ lệ lãi gộp" hiển thị. DBA
>    DSMART16 cần xem lại cách tính giá vốn riêng cho giao dịch bán buôn
>    (SURPLUS) — không cần sửa VIEW/code báo cáo.
> 2. **Giao dịch bị ghi "song sinh" dưới 2 mã khác nhau** (cùng STK_ID+
>    ngày+QTY+AMOUNT, 1 lần mã `211`/`221`/`232` kèm SURPLUS âm TÍNH vào
>    Doanh thu, 1 lần mã `333` SURPLUS=0 KHÔNG tính) — lỗi dữ liệu nguồn
>    thật (đúng kiểu "giao dịch bị sửa ghi thêm dòng mới thay vì UPDATE"
>    đã xác nhận ở bản 9.29 VERSION.md cho domain khác). Quét CẢ tháng
>    8/2026, TOÀN hệ thống: chỉ 657 giao dịch, tổng ~179 triệu đồng doanh
>    thu bị cộng khống — so với tổng doanh thu tháng (126,4 tỷ) là
>    **~0,14%, không đáng kể** — và gần như TOÀN BỘ (~87%, 155/179 triệu)
>    dồn vào ĐÚNG 1 trường hợp: chi nhánh `10021`, ngày 17/08/2026 (2 giao
>    dịch TRANS_NUM `002002112608000006`). Quyết định: KHÔNG sửa VIEW (ảnh
>    hưởng quá nhỏ, rủi ro sửa sai lớn hơn lợi ích) — để DBA tự xử lý
>    riêng dữ liệu nguồn của ca 10021/17-08 nếu muốn, không chặn gì ở
>    tầng báo cáo.

**Mã `STATUS` đã xác nhận với người quản trị DSMART16** (bảng `TRANSHDR`,
áp dụng chung cho cả `STRANS`/`STRANS_EOM`/`TRANSHDR_ARC`): `N` = Mới,
`M` = Sửa (vẫn là giao dịch hợp lệ, tính vào doanh thu), `D` = Huỷ (LOẠI
khỏi doanh thu/giao dịch). Trước đây bản hướng dẫn dùng nhầm `STATUS <>
'X'` — mã `'X'` KHÔNG tồn tại trong dữ liệu thật, không lọc được gì.

### Script B — chạy trên CSDL `DSMART16_EOM` (Lịch sử)

**KHÁC HẲN Script A, không chỉ đổi 2 dòng như dự đoán ban đầu** — 2 điều
đã xác nhận bằng dữ liệu thật:

1. `DSMART16_EOM` KHÔNG có 1 bảng `STRANS_EOM` duy nhất chứa đủ lịch sử —
   dữ liệu bị chia thành **93 bảng theo tháng** (`STRANS_201812` …
   `STRANS_202608`, cùng cấu trúc HỆT `STRANS_EOM`, đã đối chiếu từng cột
   bằng file schema thật) + `STRANS_EOM` (vùng đệm ~1-2 tháng gần nhất).
   Phải `UNION ALL` hết các bảng này mới đủ dữ liệu cho "Cùng kỳ năm
   trước" (dùng script sinh SQL tự động bên dưới, KHÔNG gõ tay 93 tên
   bảng).
2. **`TRANS_NUM` giữa `STRANS_EOM` và `TRANSHDR_ARC` sinh theo 2 QUY TẮC
   KHÁC NHAU** (vd `STRANS_EOM` có dạng `004AB2212609001203` xen chữ cái,
   `TRANSHDR_ARC` thuần số) — **JOIN qua `TRANS_NUM` như Script A KHÔNG
   khớp được** ở CSDL này (đã kiểm chứng: JOIN ra 0 dòng dù cả 2 bảng đều
   có dữ liệu riêng). Vì vậy VIEW "Doanh thu" ở `DSMART16_EOM` dùng THẲNG
   cột `STATUS` có sẵn TRONG chính `STRANS_EOM`/`STRANS_YYYYMM` (không
   JOIN sang `TRANSHDR_ARC`) — đã đối chiếu số liệu 1 ngày/1 chi nhánh
   trùng giữa Live và EOM, chênh lệch < 0.5%, đủ tin cậy.

`STOCK` vẫn CHỈ có ở `DSMART16` (không có ở EOM, đúng dự đoán ban đầu) —
tham chiếu chéo `DSMART16.dbo.STOCK` như cũ (chỉ để lấy `DIMENSION`/`TYPE`
cho 2 cột `dienTich`/`chain`, không còn liên quan tới giá vốn — xem ngay
dưới).

> **ĐÍNH CHÍNH (bản 8.12) — Script B ĐÃ ĐỔI SANG `SURPLUS`/`TRANS_CODE`,
> KHÔNG còn "cố ý giữ nguyên COSTPRICE sai" như trước nữa.** Ghi chú cũ ở
> đây (giữ nguyên `COSTPRICE` vì không có nguồn giá vốn lịch sử đáng tin)
> đã HẾT HIỆU LỰC — DBA xác nhận `STRANS_YYYYMM`/`STRANS_EOM` (dữ liệu quá
> khứ) có ĐỦ 2 cột `SURPLUS`/`TRANS_CODE` giống hệt `STRANS` (Live), và gửi
> thẳng câu lệnh mẫu họ dùng nội bộ trên `STRANS_202510` — cùng công thức
> `SURPLUS`/`TRANS_CODE` đã áp dụng ở Script A bản 8.10, không cần chờ
> "nguồn giá vốn lịch sử" nào khác vì `SURPLUS` vốn đã lưu SẴN theo từng
> dòng giao dịch, không cần tra cứu giá vốn ở đâu nữa. Script B GIỜ dùng
> ĐÚNG công thức Script A, chỉ khác nguồn (UNION ALL nhiều bảng thay vì 1
> bảng `STRANS` duy nhất).
>
> **2 điểm CỐ Ý KHÁC câu lệnh mẫu DBA gửi** (đã hỏi lại người dùng, xác
> nhận giữ nguyên logic đã chốt ở Script A thay vì theo đúng 100% mẫu DBA):
> KHÔNG `LEFT(BU_ID,3)` (giữ `BU_ID` đầy đủ — quyết định từ bản 7.3, áp
> dụng nhất quán Live/Lịch sử) và KHÔNG thêm `BU_ID<>'10000'` (người dùng
> xác nhận không thêm ở cả 2 Script, giữ đúng phạm vi bản 8.10 đã deploy).

```sql
-- Cả 2 VIEW (Doanh thu + Giao dịch) dùng CHUNG 1 nguồn: UNION ALL toàn bộ
-- bảng STRANS_YYYYMM + STRANS_EOM — sinh TỰ ĐỘNG từ sys.tables (không gõ
-- tay ~93 tên bảng). Lọc TRANS_CODE/STATUS NGAY TRONG từng bảng con (khác
-- Script A lọc ở ngoài) — tối ưu riêng cho Script B, giảm khối lượng quét
-- TRƯỚC khi UNION ALL ~93 bảng (Script A chỉ có 1 bảng nên không cần).
-- WITH (NOLOCK) theo đúng mẫu câu lệnh DBA gửi (dùng thật ở STRANS_202510)
-- — tránh khoá bảng khi quét nhiều bảng lịch sử cùng lúc.
-- Chạy NGUYÊN KHỐI (không chèn GO giữa các dòng) — biến @sql dùng chung
-- cho cả 2 VIEW, GO sẽ xoá biến giữa chừng.
DECLARE @sql NVARCHAR(MAX);

-- archivedMonths (bản mới — theo yêu cầu người dùng, phát hiện sự cố thật
-- tháng 12/2026: DSMART archival dữ liệu tháng 11/2026 từ STRANS_EOM sang
-- STRANS_202611 nhưng QUÊN XOÁ khỏi STRANS_EOM, khiến VIEW UNION ALL cả 2
-- bảng, CỘNG TRÙNG gần như nguyên tháng 11 — xác nhận qua SQL thật, đối
-- chiếu doanhThu từng bảng khớp chính xác tới từng đồng) — PHÒNG NGỪA tái
-- diễn: tự loại khỏi STRANS_EOM mọi THÁNG ĐÃ CÓ SẴN bảng STRANS_YYYYMM
-- riêng (đã archival xong), dù DSMART có quên dọn bảng đệm lần sau cũng
-- không còn trùng. Tháng CHƯA archival (chưa có bảng riêng) vẫn lấy đủ từ
-- STRANS_EOM như trước, không mất dữ liệu "đang chờ archival".
-- LƯU Ý (review độc lập): filter này GIẢ ĐỊNH "đã có bảng STRANS_YYYYMM"
-- nghĩa là "tháng đó đã archival ĐẦY ĐỦ" — nếu DSMART tạo bảng tháng mới
-- TRƯỚC khi archival xong hẳn (bảng rỗng/thiếu dữ liệu), filter sẽ VÔ TÌNH
-- loại dữ liệu đó khỏi STRANS_EOM dù chưa kịp archival, gây THIẾU thay vì
-- TRÙNG — rủi ro ngược lại sự cố đang sửa, CHƯA xác nhận DSMART có tạo
-- bảng tháng mới sớm hay không, cần theo dõi nếu gặp báo cáo thiếu số liệu
-- tháng mới archival.
DECLARE @archivedMonths NVARCHAR(MAX);
-- CAST(...AS NVARCHAR(MAX)) — ĐÚNG lý do đã ghi ở STRING_AGG xây @sql bên
-- dưới (QUOTENAME() trả kiểu NVARCHAR(258) "hẹp", STRING_AGG ngầm suy luận
-- theo kiểu đó nếu không ép, có thể tràn 8000 byte nếu rất nhiều tháng).
SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
SET @archivedMonths = COALESCE(@archivedMonths, '''000000'''); -- chưa có bảng tháng nào -> giá trị giả, không loại trừ gì

-- CAST(... AS NVARCHAR(MAX)) BẮT BUỘC — xem chú thích gốc: thiếu ép kiểu
-- này STRING_AGG suy luận nhầm kiểu ngắn, lỗi "aggregation result exceeded
-- the limit of 8000 bytes" khi ghép đủ ~93 bảng (đã gặp thật khi chạy).
SELECT @sql = STRING_AGG(
    CAST('SELECT STK_ID, SKU_ID, BU_ID, TRAN_DATE, TRANS_NUM, TRANS_CODE, QTY, AMOUNT, SURPLUS, VAT_AMT, DISCOUNT, COMM_AMT FROM '
    + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''211'',''221'',''232'',''212'',''222'')'
    + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
    ' UNION ALL '
)
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

-- VIEW 1: Doanh thu — công thức GIỐNG HỆT Script A bản 8.10 (AMOUNT+SURPLUS
-- = doanh thu đúng, SURPLUS riêng = lãi gộp, trừ theo TRANS_CODE trả hàng).
DECLARE @sqlDoanhThu NVARCHAR(MAX) = N'
CREATE OR ALTER VIEW V_HCRC_DOANHTHU_CHINHANH AS
SELECT
    d.STK_ID, CAST(d.TRAN_DATE AS DATE) AS WORK_DATE,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.QTY ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.QTY ELSE 0 END) AS SoLuongBan,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS doanhThu,
    SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS doanhThuBanLe,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.VAT_AMT ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.VAT_AMT ELSE 0 END) AS TienVAT,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.DISCOUNT ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.DISCOUNT ELSE 0 END) AS TienGiamGia,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.COMM_AMT ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.COMM_AMT ELSE 0 END) AS HoaHong,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.SURPLUS ELSE 0 END) AS laiGop,
    MAX(s.DIMENSION) AS dienTich,
    MAX(CASE WHEN s.TYPE = ''01'' THEN ''MART''
             WHEN s.TYPE = ''02'' THEN ''MINIMART''
             ELSE s.TYPE END) AS chain
FROM (' + @sql + N') d
JOIN DSMART16.dbo.STOCK s ON s.STK_ID = d.STK_ID
GROUP BY d.STK_ID, CAST(d.TRAN_DATE AS DATE);';

EXEC sp_executesql @sqlDoanhThu;

-- VIEW 2: Giao dịch — trước bản 8.12 đọc bảng `TRANSHDR_ARC` riêng (không
-- cần UNION ALL). ĐÃ ĐỔI sang đọc CHUNG nguồn STRANS_YYYYMM/STRANS_EOM như
-- VIEW 1 (giống thay đổi đã làm ở Script A bản 8.10 — Giao dịch cũng
-- chuyển từ TRANSHDR sang STRANS vì đã có sẵn STATUS/BU_ID, không cần JOIN
-- bảng khác — TRANS_NUM giữa STRANS_EOM/TRANSHDR_ARC sinh khác quy tắc nên
-- JOIN 2 bảng này KHÔNG khớp được, xem mục 2 phía trên).
DECLARE @sqlGiaoDich NVARCHAR(MAX) = N'
CREATE OR ALTER VIEW V_HCRC_GIAODICH_CHINHANH AS
SELECT d.BU_ID, CAST(d.TRAN_DATE AS DATE) AS TRAN_DATE,
    COUNT(DISTINCT CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.TRANS_NUM ELSE NULL END)
      - COUNT(DISTINCT CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.TRANS_NUM ELSE NULL END) AS SoGiaoDich,
    COUNT(DISTINCT CASE WHEN d.TRANS_CODE = ''221'' THEN d.TRANS_NUM ELSE NULL END)
      - COUNT(DISTINCT CASE WHEN d.TRANS_CODE = ''222'' THEN d.TRANS_NUM ELSE NULL END) AS SoGiaoDichBanLe,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS TongTien,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.DISCOUNT ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.DISCOUNT ELSE 0 END) AS TongGiamGia,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.VAT_AMT ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.VAT_AMT ELSE 0 END) AS TongVAT
FROM (' + @sql + N') d
GROUP BY d.BU_ID, CAST(d.TRAN_DATE AS DATE);';

EXEC sp_executesql @sqlGiaoDich;
GO
```

> **Bảo trì lâu dài — QUAN TRỌNG**: đoạn tạo CẢ 2 VIEW ở trên phải **CHẠY
> LẠI mỗi khi có thêm bảng `STRANS_YYYYMM` mới** (hệ thống DSMART16 tự tạo
> thêm bảng tháng mới định kỳ) — vì `CREATE VIEW` chỉ chụp danh sách bảng
> tại THỜI ĐIỂM chạy, không tự nhận bảng phát sinh sau đó. Dùng
> `CREATE OR ALTER` nên chạy lại bao nhiêu lần cũng an toàn (không tạo
> trùng).

**Tự động chạy lại hàng tháng — dùng SQL Server Agent (khuyên dùng, đỡ
phải nhớ tay)**: gói đoạn sinh VIEW ở trên thành 1 stored procedure trên
`DSMART16_EOM` (chạy 1 lần — NGUYÊN VĂN đoạn `DECLARE...EXEC sp_executesql`
đã chạy tay ở trên, chỉ bọc thêm `CREATE OR ALTER PROCEDURE ... AS BEGIN
... END`, không đổi logic bên trong nên không cần lồng thêm dấu nháy đơn).
**Giữ NGUYÊN tên procedure** `sp_HCRC_RebuildDoanhThuView` dù giờ dựng lại
CẢ 2 VIEW (không chỉ "Doanh thu" như tên gọi) — Job SQL Server Agent đã tạo
sẵn (xem ngay dưới) chỉ gọi ĐÚNG tên này, đổi tên sẽ phải sửa lại Job:

```sql
CREATE OR ALTER PROCEDURE dbo.sp_HCRC_RebuildDoanhThuView AS
BEGIN
    DECLARE @sql NVARCHAR(MAX);

    -- archivedMonths — ĐÚNG mẫu đã sửa ở Script B phía trên (xem chú thích
    -- đầy đủ ở đó) — PROCEDURE này là bản chạy TỰ ĐỘNG hàng tháng của cùng
    -- logic, PHẢI sửa đồng thời để lần rebuild VIEW tự động kế tiếp không
    -- đánh mất cơ chế phòng ngừa trùng dữ liệu STRANS_EOM.
    DECLARE @archivedMonths NVARCHAR(MAX);
    SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
    SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');

    -- CAST(... AS NVARCHAR(MAX)) BẮT BUỘC — xem chú thích ở Script B (cùng
    -- lỗi "STRING_AGG aggregation result exceeded the limit of 8000 bytes").
    SELECT @sql = STRING_AGG(
        CAST('SELECT STK_ID, SKU_ID, BU_ID, TRAN_DATE, TRANS_NUM, TRANS_CODE, QTY, AMOUNT, SURPLUS, VAT_AMT, DISCOUNT, COMM_AMT FROM '
        + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''211'',''221'',''232'',''212'',''222'')'
        + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
        ' UNION ALL '
    )
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

    DECLARE @sqlDoanhThu NVARCHAR(MAX) = N'
    CREATE OR ALTER VIEW V_HCRC_DOANHTHU_CHINHANH AS
    SELECT
        d.STK_ID, CAST(d.TRAN_DATE AS DATE) AS WORK_DATE,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.QTY ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.QTY ELSE 0 END) AS SoLuongBan,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS doanhThu,
        SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS doanhThuBanLe,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.VAT_AMT ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.VAT_AMT ELSE 0 END) AS TienVAT,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.DISCOUNT ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.DISCOUNT ELSE 0 END) AS TienGiamGia,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.COMM_AMT ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.COMM_AMT ELSE 0 END) AS HoaHong,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.SURPLUS ELSE 0 END) AS laiGop,
        MAX(s.DIMENSION) AS dienTich,
        MAX(CASE WHEN s.TYPE = ''01'' THEN ''MART''
                 WHEN s.TYPE = ''02'' THEN ''MINIMART''
                 ELSE s.TYPE END) AS chain
    FROM (' + @sql + N') d
    JOIN DSMART16.dbo.STOCK s ON s.STK_ID = d.STK_ID
    GROUP BY d.STK_ID, CAST(d.TRAN_DATE AS DATE);';

    EXEC sp_executesql @sqlDoanhThu;

    DECLARE @sqlGiaoDich NVARCHAR(MAX) = N'
    CREATE OR ALTER VIEW V_HCRC_GIAODICH_CHINHANH AS
    SELECT d.BU_ID, CAST(d.TRAN_DATE AS DATE) AS TRAN_DATE,
        COUNT(DISTINCT CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.TRANS_NUM ELSE NULL END)
          - COUNT(DISTINCT CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.TRANS_NUM ELSE NULL END) AS SoGiaoDich,
        COUNT(DISTINCT CASE WHEN d.TRANS_CODE = ''221'' THEN d.TRANS_NUM ELSE NULL END)
          - COUNT(DISTINCT CASE WHEN d.TRANS_CODE = ''222'' THEN d.TRANS_NUM ELSE NULL END) AS SoGiaoDichBanLe,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS TongTien,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.DISCOUNT ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.DISCOUNT ELSE 0 END) AS TongGiamGia,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.VAT_AMT ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.VAT_AMT ELSE 0 END) AS TongVAT
    FROM (' + @sql + N') d
    GROUP BY d.BU_ID, CAST(d.TRAN_DATE AS DATE);';

    EXEC sp_executesql @sqlGiaoDich;
END
GO
```

Stored procedure trên đã điền sẵn mã MART/MINIMART thật, KHÔNG cần sửa gì
thêm. Chạy thử ngay: `EXEC dbo.sp_HCRC_RebuildDoanhThuView;` — không lỗi là
xong bước này.

Sau đó tạo Job gọi lại ĐÚNG stored procedure này vào ngày 2 mỗi tháng
(chừa 1 ngày sau khi bảng tháng mới thường được tạo) — @command ở đây chỉ
1 dòng gọi procedure, không lồng dấu nháy phức tạp:

```sql
USE msdb;
GO
EXEC dbo.sp_add_job
    @job_name = N'HCRC - Cap nhat lai VIEW V_HCRC_DOANHTHU_CHINHANH';
GO
EXEC dbo.sp_add_jobstep
    @job_name = N'HCRC - Cap nhat lai VIEW V_HCRC_DOANHTHU_CHINHANH',
    @step_name = N'Goi stored procedure sinh lai VIEW',
    @database_name = N'DSMART16_EOM',
    @subsystem = N'TSQL',
    @command = N'EXEC dbo.sp_HCRC_RebuildDoanhThuView;';
GO
EXEC dbo.sp_add_schedule
    @schedule_name = N'Hang thang - ngay 2',
    @freq_type = 16,              -- Hàng tháng
    @freq_interval = 2,           -- Ngày 2
    @freq_recurrence_factor = 1,  -- BẮT BUỘC khi @freq_type=16 — số tháng
                                   -- giữa 2 lần chạy (1 = mỗi tháng); thiếu
                                   -- dòng này SQL Server báo lỗi
                                   -- "@freq_recurrence_factor must be at
                                   -- least 1" (đã gặp thật khi chạy).
    @active_start_time = 30000; -- 03:00:00
GO
EXEC dbo.sp_attach_schedule
    @job_name = N'HCRC - Cap nhat lai VIEW V_HCRC_DOANHTHU_CHINHANH',
    @schedule_name = N'Hang thang - ngay 2';
GO
EXEC dbo.sp_add_jobserver
    @job_name = N'HCRC - Cap nhat lai VIEW V_HCRC_DOANHTHU_CHINHANH';
GO
```

Cần quyền `SQLAgentOperatorRole` trở lên để chạy đoạn tạo Job này — nếu
không có, nhờ DBA chạy giúp. Sau khi tạo, kiểm tra lại: SQL Server Agent →
Jobs → thấy đúng tên job, chuột phải → "Start Job at Step..." để chạy thử
ngay 1 lần (không cần đợi tới ngày 2).

**Không có SQL Server Agent (bản Express) hoặc không có quyền tạo Job** —
bỏ qua phần Job, chỉ cần tạo stored procedure ở trên rồi đặt lịch nhắc
(Outlook/Google Calendar/lịch nhắc việc nội bộ) cho DBA tự chạy tay
`EXEC dbo.sp_HCRC_RebuildDoanhThuView;` mỗi đầu tháng, hoặc bất cứ khi nào
thấy cột "Cùng kỳ năm trước" thiếu dữ liệu của tháng gần đây (xem Bước 7).

**Đã xác nhận đầy đủ bằng dữ liệu thật** (không còn placeholder nào trong
2 script trên):

1. `STOCK.TYPE` (KHÔNG phải `STYPE_ID` — cột đó luôn trống ở mọi dòng, đã
   xác nhận `SELECT DISTINCT STYPE_ID FROM STOCK` chỉ ra 1 giá trị trống) là
   cột phân loại MART/MINIMART thật: `'01'` = MART (118 chi nhánh, tên
   "Siêu thị BRGMart..."), `'02'` = MINIMART (168 chi nhánh) — đã xác nhận
   qua tên chi nhánh thật và người quản trị DSMART16. *Lưu ý nhỏ*: trong mẫu
   `TYPE='02'` có vài dòng tên "Kho hàng..." (không phải branding MiniMart
   bán lẻ) — nhiều khả năng là kho trung chuyển được xếp chung nhóm `02`;
   không ảnh hưởng báo cáo nếu các kho này không phát sinh giao dịch bán lẻ
   (STRANS).
2. `COSTPRICE.MEC_YM` — định dạng `YYYYMM` (vd `'202609'`) đã xác nhận đúng
   qua dữ liệu thật, không cần sửa.
3. **Phát hiện thêm, ĐÍNH CHÍNH bản trước**: `COSTPRICE.STK_ID` LUÔN TRỐNG
   ở 100% dòng (đã xác nhận: số dòng trống = tổng số dòng bảng) — nếu JOIN
   theo cả `STK_ID` (như bản gốc từng giả định) thì KHÔNG BAO GIỜ khớp.
   NHƯNG COSTPRICE **KHÔNG PHẢI** "dùng chung toàn hệ thống" như bản trước
   ghi nhầm — `COSTPRICE.NODE_ID` mới là cột giữ giá vốn RIÊNG theo từng mã
   Điểm (đã xác nhận bằng dữ liệu thật: 1 SKU/1 tháng có tới ~38 dòng, mỗi
   dòng ứng với 1 `NODE_ID` — đúng số mã Điểm đang hoạt động — khác nhau,
   `COSTPRICE` chênh lệch nhẹ giữa các dòng, KHÔNG phải dữ liệu trùng lặp
   copy-paste). JOIN CHỈ theo `SKU_ID + MEC_YM` như 2 script ở trên TỪNG
   VIẾT (thiếu `NODE_ID`) khiến 1 dòng giao dịch khớp với TẤT CẢ ~38 dòng
   giá vốn của mọi mã Điểm khác nhau — nhân dòng, `SUM(AMOUNT)` ở "doanhThu"
   và "laiGop" bị cộng dồn sai lệch hàng chục lần (đã phát hiện qua số liệu
   báo cáo thật lệch 28–115 lần giữa "Thực đạt" và "Cùng kỳ năm trước" ở
   HẦU HẾT các mã Điểm). **2 script ở trên đã sửa đúng (tại thời điểm bản
   7.6)**: JOIN COSTPRICE theo `SKU_ID + MEC_YM + NODE_ID` (nối `NODE_ID`
   qua `STOCK.NODE_ID`, đã JOIN sẵn theo `STK_ID`).

> **ĐÃ SUPERSEDE (bản 8.1)** — dù đã sửa đúng `NODE_ID`, đối chiếu tiếp
> bằng dữ liệu thật cho thấy `COSTPRICE.COSTPRICE` KHÔNG PHẢI giá vốn
> nhập hàng thật (gần trùng khớp tuyệt đối với giá bán) — xem "giá vốn
> dsmart.md" mục 1. Script A (Live, phía trên trong bài) đã BỎ HẲN JOIN
> `COSTPRICE`, thay bằng giá vốn bình quân gia quyền tự tính từ
> `STK_INFO`. Script B (Lịch sử) CỐ Ý GIỮ NGUYÊN JOIN `COSTPRICE` cũ —
> xem ghi chú ngay sau Script B phía trên bài này.

> **Đã tạo VIEW theo bản CŨ (thiếu `NODE_ID`) trước phiên bản 7.6** — VIEW
> đang chạy sai, "Thực đạt" doanh thu bị thổi phồng hàng chục lần. Chạy lại
> NGUYÊN VĂN đúng đoạn `CREATE OR ALTER VIEW`/stored procedure ở Script A
> và Script B phía trên (an toàn chạy lại nhiều lần, không mất dữ liệu vì
> đây là VIEW, không phải bảng).
>
> **ĐÍNH CHÍNH (bản 7.8) — BẮT BUỘC đồng bộ lại ETL, KHÔNG tự hết sau khi
> sửa VIEW**: `dwh.ReportFacts` (bảng CACHE báo cáo đọc trực tiếp) chỉ được
> job đồng bộ kéo phần "MỚI từ watermark" (xem `etl/lib/tableSyncEngine.js`)
> — sửa VIEW ở DSMART16 KHÔNG tự làm lại dữ liệu NGÀY CŨ đã đồng bộ trước
> đó, số "Thực đạt" SAI (nhân dòng) vẫn còn nguyên trong `dwh.ReportFacts`
> cho tới khi xoá cache + đồng bộ lại từ đầu. Chạy (an toàn, mặc định chỉ
> xem trước, không xoá gì):
> ```
> cd etl
> node scripts/resyncDoanhThuChinhanh.js           # xem trước, không đổi gì
> node scripts/resyncDoanhThuChinhanh.js --confirm # thực sự xoá + reset đồng bộ lại
> ```
> Sau khi `--confirm`, job "Doanh thu chi nhánh - Live"/"- Lịch sử" tự kéo
> lại toàn bộ dữ liệu theo đúng lịch (Live vài phút, Lịch sử có thể mất vài
> giờ tuỳ khối lượng — theo dõi qua etl-admin → Log). Trong lúc đang đồng
> bộ lại, cột "Thực đạt"/"Lãi gộp"/"Cùng kỳ năm trước" sẽ tạm trống hoặc
> thiếu — BÌNH THƯỜNG, không phải lỗi mới.

> **ĐÍNH CHÍNH (bản 8.5) — vì sao "chờ job Live chạy lại ~15 phút" KHÔNG đủ
> để "Lãi gộp" tự cập nhật sau bản 8.1**: khác với đợt 7.6 (NODE_ID) — đợt
> đó, những ngày CHƯA từng đồng bộ vẫn còn nằm sau watermark nên job Live tự
> kéo đúng khi tới lượt — đợt 8.1 chỉ đổi CÔNG THỨC tính "Lãi gộp" cho những
> ngày **ĐÃ đồng bộ rồi** (hôm nay/vài hôm gần đây), mà job "Doanh thu chi
> nhánh - Live" lại dùng chính `WORK_DATE` làm "Cột thời gian cập nhật"
> (xem bảng ở mục 2.2 dưới đây) — câu truy vấn đồng bộ thực chất là
> `WHERE WORK_DATE > mốc_đã_đồng_bộ`. Vì `WORK_DATE` của 1 dòng không đổi
> theo thời gian, một khi mốc đã vượt qua `WORK_DATE` của 1 ngày, **job sẽ
> KHÔNG BAO GIỜ tự kéo lại đúng ngày đó nữa** — dù chạy lại bao nhiêu lần đi
> nữa — cho tới khi mốc đồng bộ được reset về trước ngày đó. Đây là lý do
> "Lãi gộp" vẫn hiện đúng số CŨ (trước 8.1) trong báo cáo dù VIEW ở DSMART16
> đã sửa đúng và đã kiểm chứng lại bằng SQL trực tiếp cho ra số đúng — lỗi
> nằm ở cơ chế watermark của job Live, không phải VIEW, không phải app chưa
> deploy code mới. Khắc phục — CHỈ đụng tới job Live, KHÔNG đụng job Lịch sử
> (script `resyncDoanhThuChinhanh.js` phía trên xoá + reset CẢ 2 job, không
> dùng ở đây vì sẽ vô tình bắt job Lịch sử kéo lại từ đầu, mất tiến độ đang
> có):
> ```
> cd etl
> node scripts/resyncDoanhThuChinhanhLive.js           # xem trước, không đổi gì
> node scripts/resyncDoanhThuChinhanhLive.js --confirm # thực sự xoá + reset đồng bộ lại (chỉ job Live)
> ```
> Sau `--confirm`, job Live (`*/15 * * * *`) tự kéo lại toàn bộ dữ liệu của
> nó (chỉ vài phút vì job Live không giữ dữ liệu nhiều năm như job Lịch sử)
> với công thức giá vốn mới từ `STK_INFO`.

> **ĐÍNH CHÍNH (bản 8.10)** — đổi hẳn công thức Doanh thu/Lãi gộp sang
> `STRANS.SURPLUS`/`TRANS_CODE` (xem chú thích đầu Script A) — **CẢ 2
> VIEW đều đổi** (Doanh thu lẫn Giao dịch), nên cần resync watermark job
> Live của **CẢ 2 domain**, không chỉ `doanhthu_chinhanh` như đợt 8.5:
> ```
> cd etl
> node scripts/resyncDoanhThuChinhanhLive.js --confirm
> node scripts/resyncGiaodichChinhanhLive.js --confirm
> ```
> (script thứ 2 mới thêm ở bản 8.10, mirror y hệt script thứ 1, chỉ đổi
> domain/tên job — xem chú thích đầu file đó). Cả 2 đều CHỈ đụng job Live,
> không đụng job Lịch sử. **LƯU Ý QUAN TRỌNG**: công thức mới CHỈ tính
> "Doanh thu" từ đúng 5 `TRANS_CODE` (`211/221/232` bán, `212/222` trả) —
> các mã khác (vd `333`) bị LOẠI HẲN, khiến "Doanh thu" báo cáo GIẢM đáng
> kể so với trước (~55% ở 1 ngày mẫu đã kiểm) — đã cảnh báo và người dùng
> xác nhận trước khi deploy, xem "giá vốn dsmart.md" mục 8.

> **ĐÍNH CHÍNH (bản 8.12)** — Script B (Lịch sử) GIỜ CŨNG đổi sang
> `SURPLUS`/`TRANS_CODE` giống hệt Script A (DBA xác nhận `STRANS_YYYYMM`/
> `STRANS_EOM` có đủ 2 cột này, gửi thẳng câu lệnh mẫu dùng trên
> `STRANS_202510` — xem chú thích đầu Script B). **LẦN NÀY cần resync CẢ
> job Lịch sử** (khác 2 đợt trước — 8.5/8.10 CHỦ Ý chỉ đụng job Live, giữ
> nguyên tiến độ job Lịch sử vì công thức Script B lúc đó CHƯA đổi):
> ```
> cd etl
> node scripts/resyncDoanhThuChinhanhHistory.js --confirm
> node scripts/resyncGiaodichChinhanhHistory.js --confirm
> ```
> (2 script mới thêm ở bản 8.12, mirror 2 script Live — chỉ khác tên job
> nhắm tới, xem chú thích đầu mỗi file). **LƯU Ý QUAN TRỌNG VỀ THỜI GIAN**:
> khác job Live (chỉ vài phút), job Lịch sử giữ dữ liệu ~93 tháng — sau
> `--confirm`, job tự kéo lại TOÀN BỘ dữ liệu đó theo lịch đồng bộ (có thể
> mất VÀI GIỜ tuỳ khối lượng, theo dõi qua etl-admin → Log) — nên chạy vào
> giờ thấp điểm. Trong lúc đang đồng bộ lại, cột "Cùng kỳ năm trước"/"Tỷ lệ
> % LFL" sẽ tạm trống hoặc thiếu dữ liệu các tháng cũ — BÌNH THƯỜNG, không
> phải lỗi mới. Vì Script B GIỜ dùng ĐÚNG cùng phạm vi `TRANS_CODE` như
> Script A, "Cùng kỳ năm trước" sẽ nhất quán trở lại với "Thực đạt" kỳ hiện
> tại (trước bản 8.12, 2 kỳ này lệch phạm vi — kỳ hiện tại đã loại mã `333`
> từ bản 8.10, kỳ trước đó chưa loại).

---

## Bước 2 — etl-admin: khai 2 Nguồn dữ liệu + tạo 4 job đồng bộ

Vì DSMART16 là **2 CSDL riêng** (`DSMART16` Live + `DSMART16_EOM` Lịch sử
— xem giải thích ở đầu file), mỗi loại số liệu (Doanh thu, Giao dịch) cần
**2 job** — 1 đọc CSDL Live, 1 đọc CSDL Lịch sử, CÙNG 1 Domain để tự ghép
lại thành 1 dải liên tục khi báo cáo chạy. Tổng cộng **4 job**, không phải
2.

> **Có cách làm nhanh hơn bấm tay 4 lần**: sau khi tạo xong 2 VIEW ở Bước 1,
> chạy `node etl/scripts/seedLdtdHcrcSync.js` (điền `DSMART16_SERVER`/
> `DSMART16_USER`/`DSMART16_PASSWORD` vào `.env` trước — xem chú thích đầu
> file script) — script tự tạo/CẬP NHẬT đúng 2 Nguồn dữ liệu + 4 job dưới
> đây (chạy lại nhiều lần AN TOÀN, tự nhận diện job/nguồn đã có để sửa thay
> vì tạo trùng), tự kiểm tra VIEW đã tồn tại trước khi tạo job. Đọc tiếp
> mục dưới nếu muốn hiểu rõ từng ô trên giao diện, hoặc muốn tự bấm tay.

### 2.1 — Khai 2 "Nguồn dữ liệu"

Vào etl-admin, menu **"Nguồn dữ liệu"** (sidebar bên trái). Điền form 2
lần, mỗi lần 1 kết nối:

**Nguồn 1 — Live**:
- **Tên nguồn**: "DSMART16 - Live".
- **Loại**: SQL Server.
- **Server**: địa chỉ máy chủ SQL Server (giống bước 1).
- **Database**: `DSMART16`.
- **Username/Password**: tài khoản **CHỈ ĐỌC** (SELECT) — KHÔNG dùng tài
  khoản đã tạo VIEW ở Bước 1 (tài khoản đó quyền rộng hơn cần thiết).
- Bấm **"Kiểm tra kết nối"** trước, thấy ✅ mới bấm **"Lưu nguồn dữ liệu"**.

**Nguồn 2 — Lịch sử**: y hệt, chỉ đổi **Tên nguồn**: "DSMART16 - Lịch sử",
**Database**: `DSMART16_EOM`. Tên này PHẢI khớp đúng chữ với tên script
`etl/scripts/seedLdtdHcrcSync.js` tìm/cập nhật theo (xem hộp "cách làm
nhanh hơn" ở trên) — nếu đã tự tạo nguồn này qua giao diện với tên khác,
đổi lại đúng "DSMART16 - Lịch sử" (nút "Sửa") trước khi chạy script, để
script chỉ CẬP NHẬT thay vì tạo thêm 1 nguồn trùng.

Sau khi lưu cả 2, danh sách hiện như sau:

![Trang Nguồn dữ liệu — 2 nguồn Live + Lịch sử](hinh-huong-dan-ldtd-hcrc/11-nguon-du-lieu-danh-sach.png)

### 2.2 — Tạo 4 job đồng bộ

Vào menu **"Đồng bộ"**. Tạo lần lượt 4 job — form giống hệt nhau, chỉ khác
**Chọn nguồn dữ liệu**/**Domain**/**Lịch chạy** theo bảng dưới:

| # | Tên job (gợi ý) | Nguồn dữ liệu | Bảng/view chính | Cột khoá | Cột ngày | Domain | Lịch chạy |
|---|---|---|---|---|---|---|---|
| 1 | Doanh thu chi nhánh - Live | DSMART16 - Live | `dbo.V_HCRC_DOANHTHU_CHINHANH` | `STK_ID` | `WORK_DATE` | `doanhthu_chinhanh` | `*/15 * * * *` |
| 2 | Doanh thu chi nhánh - Lịch sử | DSMART16 - Lịch sử | `dbo.V_HCRC_DOANHTHU_CHINHANH` | `STK_ID` | `WORK_DATE` | `doanhthu_chinhanh` | `0 3 * * *` |
| 3 | Giao dịch chi nhánh - Live | DSMART16 - Live | `dbo.V_HCRC_GIAODICH_CHINHANH` | `BU_ID` | `TRAN_DATE` | `giaodich_chinhanh` | `*/15 * * * *` |
| 4 | Giao dịch chi nhánh - Lịch sử | DSMART16 - Lịch sử | `dbo.V_HCRC_GIAODICH_CHINHANH` | `BU_ID` | `TRAN_DATE` | `giaodich_chinhanh` | `0 3 * * *` |

Cả 4 job đều: **Cột thời gian cập nhật (watermark)** = giống Cột ngày;
job 1-2 tick Dimensions `dienTich`/`chain` + Measures `doanhThu`/`laiGop`;
job 3-4 tick Measures `SoGiaoDich`; **BẬT "Giữ lịch sử theo ngày"** ở CẢ 4
job (bắt buộc, không riêng job Live — thiếu ở job nào thì domain đó mất
dữ liệu ngày cũ của đúng nguồn đó); KHÔNG tick "Thêm bảng/view liên kết"
(VIEW đã tự JOIN sẵn).

**Vì sao lịch chạy job Lịch sử thưa hơn (`0 3 * * *` = 3h sáng/ngày thay vì
15 phút/lần)**: CSDL `DSMART16_EOM` là kho lưu trữ tháng ĐÃ ĐÓNG SỔ, không
phát sinh giao dịch mới trong ngày — chạy dày như job Live chỉ tốn tải CSDL
vô ích. Job Live vẫn cần chạy dày vì dữ liệu HÔM NAY đang phát sinh liên
tục.

**Vì sao domain của job 1 và job 2 phải TRÙNG NHAU (`doanhthu_chinhanh`)**
— đây là điểm khác với lý do tách domain doanh thu/giao dịch: 2 job cùng
đọc CÙNG 1 VIEW (`V_HCRC_DOANHTHU_CHINHANH`), CÙNG khoá `STK_ID` — không hề
xung đột ghi đè như trường hợp doanh thu-vs-giao dịch (khác bảng/khác
khoá). Mỗi `Nguồn dữ liệu` tự có 1 `SourceSystem` riêng (etl tự sinh, không
phải gõ tay), nên khoá ghi thật sự vào Data Warehouse là
`(SourceSystem, Domain, EntityCode, EventDate)` — 2 job Live/Lịch sử khác
nhau ở `SourceSystem` (2 nguồn khác nhau), nên KHÔNG BAO GIỜ ghi đè lên
nhau dù có cùng `EventDate` — dữ liệu 2 nguồn xếp cạnh nhau thành 1 dải
liên tục theo thời gian.

**Lưu ý đã xác nhận với DBA — `DSMART16_EOM` NHẬN THÊM dữ liệu mỗi khi hết
tháng** (không phải đổ 1 lần rồi thôi) — nghĩa là đúng những ngày quanh lúc
đóng sổ tháng, có khả năng 1 chi nhánh/1 ngày tồn tại dữ liệu Ở CẢ 2 nguồn
cùng lúc (bản Live "đóng băng" trước khi bị dọn khỏi `DSMART16`, VÀ bản mới
chép sang `DSMART16_EOM`) — 2 dòng khác `SourceSystem` như trên, KHÔNG ghi
đè nhau, nhưng CÓ trùng `EntityCode`+`EventDate`. Báo cáo composite
(`rp-server/lib/compositeReportRunner.js`) đã có sẵn cơ chế an toàn cho
đúng trường hợp này: phát hiện 1 chi nhánh có >1 dòng trong cùng 1 khối ở
cùng 1 ngày → **loại hẳn chi nhánh đó khỏi báo cáo ngày hôm đó** (ghi cảnh
báo ở Log/console, KHÔNG hiện số sai/số gấp đôi). Quyết định đã chốt: CHẤP
NHẬN hiện trạng này (không sửa code để tự chọn nguồn nào đúng hơn) — ảnh
hưởng chỉ đúng 1-2 ngày/tháng, các ngày còn lại bình thường. Xem cách phát
hiện việc này xảy ra ở Bước 7.

Điền xong cả 4 job (job 1 minh hoạ, các job sau đổi đúng bảng trên):

![Form tạo job — điền đầy đủ (job Doanh thu - Live)](hinh-huong-dan-ldtd-hcrc/02-dong-bo-form-day-du.png)

Sau khi tạo đủ 4 job, trang "Đồng bộ" hiện như sau — 2 job đầu cùng domain
`doanhthu_chinhanh`, 2 job sau cùng domain `giaodich_chinhanh`:

![Trang Đồng bộ — đủ 4 job](hinh-huong-dan-ldtd-hcrc/12-dong-bo-4-job.png)

> **CHỈ áp dụng nếu bạn đang NÂNG CẤP từ bản đã từng bật "Ánh xạ mã chi
> nhánh"** (đã bỏ tính năng này, xem VERSION.md) — dữ liệu domain
> `giaodich_chinhanh` đã đồng bộ TRƯỚC ĐÓ mang EntityCode đã bị dịch (không
> phải BU_ID gốc), không tương thích với dữ liệu đồng bộ MỚI (giữ nguyên
> BU_ID) — chạy 1 lần:
> ```
> cd etl
> node scripts/resyncGiaodichChinhanh.js            # xem trước, chưa đổi gì
> node scripts/resyncGiaodichChinhanh.js --confirm  # xoá dữ liệu cũ + cho job tự đồng bộ lại
> ```
> Sau lệnh `--confirm`, job "Live"/"Lịch sử" (job 3-4) tự đồng bộ lại TOÀN
> BỘ theo lịch — không cần chạy tay, nhưng job "Lịch sử" có thể mất vài giờ
> nếu nhiều dữ liệu, theo dõi ở etl-admin → Log. Cài đặt MỚI (chưa từng bật
> "Ánh xạ mã chi nhánh") thì KHÔNG cần chạy script này.

### 2.3 — "Ánh xạ Điểm - STK_ID" (chỉ cần nếu 1 mã Điểm có NHIỀU mã kho)

**ĐÍNH CHÍNH (từ bản 6.99, xem VERSION.md)**: đoạn dưới đây TỪNG ghi nhầm
"`BU_ID` chính là mã Điểm, GIỮ NGUYÊN không dịch mã" — SAI, đã xác nhận lại
bằng dữ liệu thật (`SELECT DISTINCT BU_ID/STK_ID` qua `STRANS JOIN
TRANSHDR`, xem "quy tắc mã BU_ID và STK_ID.md" — nguồn tham chiếu chính
thức). `BU_ID` là mã DSMART RIÊNG (không tự đoán được, kể cả bằng mẫu
"+00"), KHÔNG PHẢI mã Điểm — domain `giaodich_chinhanh` (job 3-4) vẫn GIỮ
NGUYÊN `BU_ID` thô lúc ĐỒNG BỘ (không dịch mã ở tầng này), nhưng rp-server
tự DỊCH `BU_ID` → mã Điểm LÚC CHẠY BÁO CÁO qua cột **BuId** khai TƯỜNG MINH
ở mục "Ánh xạ Điểm - STK_ID" bên dưới (`buildBuIdLookup()`,
`rp-server/lib/diemStkMapping.js`) — BẮT BUỘC khai đúng giá trị thật (qua
DBA/SQL) thì mã Điểm đó mới có dữ liệu ở cột "Giao dịch"; để trống = cột đó
trống (an toàn hơn đoán sai), KHÔNG phải lỗi.

Domain `doanhthu_chinhanh` (job 1-2, khoá gốc `STK_ID`) cũng cần ánh xạ
riêng: file chỉ tiêu dùng "mã Điểm", nhưng 1 mã Điểm có thể ứng với NHIỀU mã
kho `STK_ID` khác nhau trong `dwh.ReportFacts`, và bộ mã kho đó có thể ĐỔI
giữa kỳ trước/kỳ này (kho là khái niệm ẢO trong phần mềm, không phải 1 khái
niệm vật lý — 1 siêu thị vẫn chỉ có 1 mặt bằng thật). Không quy đổi thì báo
cáo (Bước 4) không ghép được thực đạt doanh thu (theo `STK_ID`) với chỉ
tiêu (theo mã Điểm) — mục **"Ánh xạ Điểm - STK_ID"** giải quyết CẢ 2 vấn đề
này (STK_ID lẫn BU_ID) trong CÙNG 1 bảng.

Vào menu **"Ánh xạ Điểm - STK_ID"**. File nhập gồm 7 cột (2 cột cuối TUỲ
CHỌN, thêm ở bản 7.9):

| STT | MaDiem | MaStkCu | MaStkMoi | TenSieuThi | BuId | LoaiChuoi |
|---|---|---|---|---|---|---|
| 1 | 001 | 10001,10002 | 13061 | BRG Mart Cầu Giấy | 00100 | MART |
| 2 | 002 | | 13051,13052 | BRG Mart Long Biên | | MINIMART |

- **MaDiem** — mã Điểm dùng trong file chỉ tiêu, duy nhất mỗi dòng.
- **MaStkCu** — MỌI mã kho dùng để tính **cùng kỳ năm trước**, cách nhau
  bằng dấu phẩy nếu nhiều kho. Để trống nếu kỳ trước không có dữ liệu (báo
  cáo sẽ hiện "không có dữ liệu", KHÔNG phải số 0).
- **MaStkMoi** — tương tự, dùng để tính **thực đạt kỳ hiện tại**. Để trống
  nếu điểm đã đóng, không còn kho nào hoạt động.
- **TenSieuThi** (tuỳ chọn) — TÊN CHUẨN dùng để hiện cột "Siêu thị/Cửa
  hàng" cho mọi báo cáo có bật cơ chế này (xem Bước 4).
- **BuId** (tuỳ chọn về cột, BẮT BUỘC về giá trị nếu muốn có dữ liệu Giao
  dịch) — mã `BU_ID` THẬT trong `TRANSHDR` của mã Điểm này, CHỈ 1 giá trị
  DUY NHẤT dùng chung cho cả 2 kỳ (không tách cũ/mới như MaStkCu/MaStkMoi —
  BU_ID không đổi theo thời gian). Nhờ DBA chạy SQL đối chiếu
  `TRANSHDR.BU_ID` qua `STRANS` (cùng cách xác định MaStkCu/MaStkMoi) rồi
  điền đúng giá trị thật — KHÔNG tự đoán theo mẫu "+00" hay bất kỳ quy tắc
  nào khác.
- **LoaiChuoi** (tuỳ chọn, mới thêm bản 7.9) — khai `MART` hoặc `MINIMART`
  để báo cáo "Báo cáo nhanh doanh thu" nhóm đúng dòng Tổng cộng MART/
  MINIMART riêng — GHI ĐÈ giá trị tự động lấy từ `STOCK.TYPE`. Để trống thì
  dùng nguyên giá trị tự động (không đổi hành vi cũ).

**Ràng buộc BẮT BUỘC**: 1 mã `STK_ID` chỉ được xuất hiện ở ĐÚNG 1 mã Điểm
trong TOÀN BỘ bảng (dù ở cột "cũ" hay "mới", ở bất kỳ dòng nào) — vì `BU_ID`
sinh ra `STK_ID` nên về nguyên tắc không bao giờ trùng thật. Nhập file có
`STK_ID` trùng nhau giữa 2 mã Điểm khác nhau sẽ bị **TỪ CHỐI TOÀN BỘ FILE**
(khác mọi mục nhập khác trong hệ thống này chỉ bỏ qua đúng dòng lỗi) —
thông báo lỗi liệt kê rõ những `STK_ID` nào trùng ở đâu để sửa lại. Trang
này cũng có nút **"Tải file mẫu"**/**"Xuất tất cả (Excel)"** như các mục
trên.

**Quan trọng**: `STK_ID` khai ở đây phải là mã STK_ID THẬT đang được ghi
vào `dwh.ReportFacts` cho domain `doanhthu_chinhanh` (đọc trực tiếp từ
DSMART16, không qua bước dịch mã nào) — gõ sai/nhầm mã sẽ khiến cột "Thực
đạt" của mã Điểm đó trống dù job đồng bộ chạy đúng. Dùng
`etl/scripts/exportEntityCodesReport.js` (chạy tay, chỉ đọc) để đối chiếu
mã `STK_ID` thật đang có trong dữ liệu với mã đã khai ở đây nếu nghi ngờ
lệch mã.

---

## Bước 3 — etl-admin: nhập chỉ tiêu

**Ngày thiếu số 0 (bản 17.8)**: ngày phải đủ 8 chữ số, 01/01/2027 là `20270101`. File ghi thiếu số 0 (`2027101`)
thì trang hỏi "File này là chỉ tiêu tháng 01/2027 đúng không?" (file chỉ thiếu ở vài dòng thì hỏi theo số dòng đó), đồng ý mới nhập. Cách hiểu
(`etl/lib/shortDates.js`): 7 chữ số là thiếu 0 ở tháng hoặc ở ngày, 6 chữ số là thiếu cả hai; số có 2 cách hiểu thì
chọn cách trùng tháng với các dòng chắc chắn trong cùng file. Không phân biệt được thì hỏi kèm cả 2 cách hiểu; file có
cả 2 tháng, hoặc số 6 chữ số không có dòng nào khác làm căn cứ, thì báo lỗi dòng đó.

**Chỉ tiêu ở đây là chỉ tiêu THEO NGÀY** (không phải chia đều cả tháng) —
khớp đúng 2 mẫu file Excel thật đội Lãnh đạo Tập đoàn/HCRC đang dùng để
tính chỉ tiêu ngày từ tỷ lệ N-1/LFL. Hệ thống TỰ NHẬN DIỆN định dạng file
theo tên cột (xem chi tiết trong `etl/lib/salesTargetsImport.js`) — tải
NGUYÊN VĂN file mẫu thật lên, không cần đổi tên cột gì cả. Cả 2 trang
"Chỉ tiêu Lãnh đạo Tập đoàn"/"Chỉ tiêu HCRC" đều có nút **"Tải file mẫu"**
(đúng khuôn cột của trang đó, kèm dòng ví dụ mã "VIDU" cần xoá trước khi
nhập) và **"Xuất Excel"** (tải về đúng chỉ tiêu đang lưu, đúng khuôn cột
gốc — kể cả mẫu HCRC dạng bảng "dài" — để sửa tiếp rồi nhập lại).

**Dành cho người xem báo cáo, không rành kỹ thuật**: số Chỉ tiêu KHÔNG tự
tính được, do con người tự nhập MỖI NGÀY tại đúng 1 trong 2 trang etl-admin
nêu trên. Nếu 1 ngày hiện "—"/0 ở cột "Chỉ tiêu"/"% hoàn thành" — nghĩa là
**CHƯA ai nhập Chỉ tiêu cho ĐÚNG ngày đó**, KHÔNG phải lỗi báo cáo. Liên
hệ đội Lãnh đạo Tập đoàn/HCRC (tuỳ đúng báo cáo) để nhập bổ sung, không
cần báo IT/Dev.

### Chỉ tiêu Lãnh đạo Tập đoàn

Vào menu **"Chỉ tiêu Lãnh đạo Tập đoàn"** (sidebar). Trang KHÔNG có ô nhập
Domain — đã khoá cứng sẵn `sales-targets-ldtd`, không lo trùng với bên kia:

![Trang Chỉ tiêu Lãnh đạo Tập đoàn](hinh-huong-dan-ldtd-hcrc/03-chi-tieu-ldtd.png)

1. File Excel (.xlsx) đúng mẫu thật đội Lãnh đạo Tập đoàn gửi ("Mẫu Target
   TĐ ...xlsx") — dòng 1 là tiêu đề (bỏ qua), TIÊU ĐỀ CỘT trải trên 2 DÒNG
   LIỀN KỀ (dòng 2 ghi "Ngày"/"Doanh thu"/"Bill", dòng 3 ghi "Điểm"/"Nhóm
   điểm" — hệ thống tự GHÉP 2 dòng này lại, không cần gộp tay), dữ liệu từ
   dòng 4:

   | (dòng 2) | | | | Ngày | | | | | Doanh thu | Bill |
   |---|---|---|---|---|---|---|---|---|---|---|
   | (dòng 3) | vV | TONG | Điểm | Nhóm điểm | | | | | | |
   | (dòng 4+) | 20260901 | 01 | 001 | Mart | | | | | 212013820.47 | 831.43 |
   | | 20260902 | 02 | 001 | Mart | | | | | 215404906.78 | 844.73 |

   Bảng trên minh hoạ ĐÚNG cách các ô rải trong file thật (nhiều ô trống xen
   giữa) — không cần hiểu hết, chỉ cần biết hệ thống DÒ theo TÊN cột chứ
   không theo VỊ TRÍ cột, nên thứ tự/số cột thừa (`vV`, `TONG`) không ảnh
   hưởng gì. File cũ hơn có thể vẫn ghi "Ngày/tháng" (thay vì "Ngày") và
   toàn bộ tiêu đề gọn trong 1 dòng duy nhất — hệ thống chấp nhận CẢ 2 kiểu.
   Nếu file có NHIỀU SHEET (bảng tổng hợp/pivot tham khảo kèm theo), hệ
   thống tự dò qua TỪNG SHEET để tìm đúng sheet dữ liệu, không cần xoá bớt
   sheet thừa trước khi tải lên.

   `Ngày`/`Ngày/tháng` = ngày áp dụng (chấp nhận số YYYYMMDD hoặc ô định
   dạng ngày thật — ngày không có thật trong tháng, vd 31/09, bị TỪ CHỐI rõ
   ràng thay vì âm thầm lưu sai). `Điểm` = mã siêu thị (EntityCode). `Nhóm
   điểm` (Mart/Mini) — ghi thêm vào TargetsJson để tham khảo, báo cáo hiện
   tại không dùng field này. `Doanh thu`/`Bill` — 2 chỉ tiêu, hệ thống TỰ
   CẮT phần thập phân (không làm tròn), lưu thành
   `ChiTieuDoanhThu`/`ChiTieuGiaoDich` — khớp sẵn công thức trong
   DefinitionJson Bước 4, không cần đổi gì. Phải điền ĐỦ CẢ 2 cột Doanh thu
   và Bill ở 1 dòng (không điền riêng lẻ 1 trong 2).
2. Bấm **"Choose File"**, chọn file → bấm **"Nhập chỉ tiêu"**.
3. Bảng "Chỉ tiêu đã nhập" cập nhật ngay — mỗi dòng có nút "Sửa" để chỉnh
   riêng 1 siêu thị/1 ngày (mở/đóng cửa giữa tháng, hoặc chỉnh tay 1 ngày)
   mà không cần chuẩn bị lại cả file.

### Chỉ tiêu HCRC

Vào menu **"Chỉ tiêu HCRC"** (domain khoá cứng `sales-targets-hcrc` — độc
lập hoàn toàn với trang trên). File Excel đúng mẫu thật đội HCRC gửi lại
khác hẳn về hình dạng — dòng 1 là header, mỗi dòng là 1 CẶP (ngày, chi
nhánh, loại chỉ tiêu) thay vì 1 dòng/1 cột cho mỗi chỉ tiêu:

![Trang Chỉ tiêu HCRC](hinh-huong-dan-ldtd-hcrc/04-chi-tieu-hcrc.png)

| Kỳ | Loại đối tượng chứa | Mã đối tượng chứa | Mã loại chỉ tiêu | Giá trị chỉ tiêu |
|---|---|---|---|---|
| 20260901 | 02 | 203 | 01 | 58855013 |
| 20260901 | 02 | 203 | 03 | 258 |

Hệ thống tự GHÉP các dòng cùng (`Kỳ`, `Mã đối tượng chứa`) thành 1 dòng chỉ
tiêu, ánh xạ `Mã loại chỉ tiêu` → tên field theo bảng cố định trong
`etl/lib/salesTargetsImport.js` (`HCRC_TARGET_TYPE_MAP`): `"01"` →
`ChiTieuDoanhThu`, `"03"` → `ChiTieuGiaoDich`.

> **Bảng ánh xạ mã "01"/"03" ở trên là SUY LUẬN từ độ lớn số liệu mẫu**
> (file mẫu thật không có cột chú giải "Tên loại chỉ tiêu" điền sẵn) — XÁC
> NHẬN LẠI với đội kế hoạch HCRC bằng dữ liệu thật trước khi coi là chính
> thức. Nếu mã sai hoặc phát sinh mã loại chỉ tiêu mới, sửa hằng số
> `HCRC_TARGET_TYPE_MAP` trong `etl/lib/salesTargetsImport.js` (mã lạ không
> có trong bảng sẽ bị TỪ CHỐI rõ ràng khi nhập, không âm thầm bỏ qua).

**Lưu ý chung cho cả 2 mẫu** — không có cột đánh dấu "đã đóng cửa" như mẫu
tổng quát cũ (`TrangThai`): siêu thị đóng cửa giữa tháng thì đơn giản là
KHÔNG gửi dòng của những ngày sau khi đóng, không cần đánh dấu gì thêm.

**Cảnh báo tự động mã gõ sai/nhầm** — sau khi nhập file, hệ thống đối chiếu
mọi `Điểm`/`Mã đối tượng chứa` trong file với danh sách EntityCode ĐANG CÓ
THẬT trong dữ liệu đồng bộ (domain `doanhthu_chinhanh`) — mã nào không khớp
bất kỳ chi nhánh nào đang có dữ liệu sẽ hiện cảnh báo ngay dưới kết quả
nhập, dạng "N mã KHÔNG khớp bất kỳ chi nhánh nào...". **Đây chỉ là CẢNH
BÁO, không chặn nhập** — dòng chỉ tiêu đó vẫn được lưu bình thường, tự bỏ
qua nếu siêu thị mới mở chưa kịp có dữ liệu đồng bộ (chưa có gì để đối
chiếu thì không cảnh báo gì). Cảnh báo này giúp bắt sớm lỗi gõ nhầm mã siêu
thị — trước đây nhập vẫn thành công nhưng dòng chỉ tiêu đó ÂM THẦM không
bao giờ ghép được vào báo cáo (không có lỗi/cảnh báo gì khác báo hiệu).

> **Lưu ý đã biết, CHƯA sửa** — cảnh báo trên so `Điểm`/`Mã đối tượng chứa`
> (mã Điểm/`BU_ID`) TRỰC TIẾP với `EntityCode` thật trong
> `dwh.ReportFacts` — domain `doanhthu_chinhanh` dùng `STK_ID` (khác mã
> Điểm, sau khi khai "Ánh xạ Điểm - STK_ID" ở mục 2.3) nên cảnh báo này có
> thể báo "N mã KHÔNG khớp" cho HẦU HẾT mọi dòng doanh thu dù mã Điểm hoàn
> toàn đúng và đã khai đủ. Domain `giaodich_chinhanh` thì KHÔNG bị ảnh hưởng
> (`EntityCode` = `BU_ID` = mã Điểm trực tiếp, luôn khớp). Đây CHỈ là cảnh
> báo (không chặn nhập, xem đoạn trên) nên không ảnh hưởng số liệu — coi
> cảnh báo này là tham khảo phụ cho phần doanh thu, không phải bằng chứng
> lỗi.

---

## Bước 4 — rp-user: tạo báo cáo

> **`requireTargetMatch: true`** (mới) — báo cáo CHỈ hiện thực thể CÓ dòng
> chỉ tiêu trong khoảng ngày đang xem (loại mã "rác"/mã test có dữ liệu thực
> đạt từ nguồn nhưng chưa từng được nhập chỉ tiêu) — khác hành vi mặc định
> của composite report (hiện MỌI mã có thực đạt, kể cả thiếu chỉ tiêu, xem
> `rp-server/lib/compositeReportRunner.js`). Nếu 1 siêu thị THẬT bị "biến
> mất" khỏi báo cáo, kiểm tra lại đã nhập đủ chỉ tiêu cho đúng entityCode đó
> chưa (mục "Chỉ tiêu đã nhập" ở etl-admin) trước khi nghi ngờ lỗi khác.
>
> **`useDiemStkMapping: true`** (CHỈ 2 khối doanh thu — `current`/
> `lastYear`) — bắt buộc phải bật vì `EntityCode` thật trong
> `dwh.ReportFacts` cho domain `doanhthu_chinhanh` là `STK_ID` (mã kho, có
> thể nhiều mã/1 điểm, đổi theo thời gian) còn chỉ tiêu (Bước 3) dùng mã
> Điểm (`BU_ID`, không đổi) — không bật thì khối này không bao giờ ghép
> được với khối `target`. Khai đủ dữ liệu ở mục 2.3 **"Ánh xạ Điểm - STK_ID"**
> TRƯỚC khi bật cờ này thật trên báo cáo (chưa khai/khai thiếu → mã Điểm đó
> hiện "không có dữ liệu" ở phần thực đạt/cùng kỳ, KHÔNG lỗi/KHÔNG số 0 —
> xem `rp-server/lib/diemStkMapping.js`). Cần cấu hình thêm biến môi trường
> `ETL_DIEM_STK_*` cho rp-server (xem `rp-server/.env.example`) TRƯỚC khi
> chạy lại script seed bên dưới — thiếu cấu hình không làm sập báo cáo/đăng
> nhập, chỉ khiến phần doanh thu của 2 báo cáo này tạm "không có dữ liệu"
> cho tới khi cấu hình xong.
>
> **2 khối giao dịch (`currentGD`/`lastYearGD`) KHÔNG bật `useDiemStkMapping`**
> — domain `giaodich_chinhanh` giữ nguyên `EntityCode = BU_ID` từ lúc đồng
> bộ (đã bỏ tính năng "Ánh xạ mã chi nhánh", xem VERSION.md), và `BU_ID`
> CHÍNH LÀ mã Điểm nên khớp trực tiếp với khối `target`, không cần remap gì.
>
> **Cột "Siêu thị/Cửa hàng" hiện TÊN thay vì MÃ** — đọc
> `current.dimensions.tenSieuThi`. Tên NÀY LẤY TỪ cột "Tên siêu thị" trong
> **"Ánh xạ Điểm - STK_ID"** (mục 2.3) — khai cùng lúc với việc khai mã kho.
> Chưa khai (mã Điểm đó chưa có trong "Ánh xạ Điểm - STK_ID", hoặc có dòng
> nhưng để trống cột "Tên siêu thị") thì cột này rơi về hiện đúng mã Điểm
> như trước (`||` trong formula), không để trống.
>
> **Từ bản 9.70**: Tên/`LoaiChuoi` LUÔN hiện đúng dù mã Điểm đó CHƯA có
> dòng doanh thu nào trong ngày (vd siêu thị đang kiểm kê, chưa bắt đầu
> bán) — TRƯỚC bản này, `remapRowsToDiem()` (`rp-server/lib/diemStkMapping.js`)
> bỏ qua HẲN mã Điểm nào không có dòng doanh thu khớp (`matchedRows` rỗng),
> khiến khối `current` biến mất hoàn toàn cho mã Điểm đó — cột Tên rơi về
> hiện MÃ (do `current` không tồn tại, không phải do cột "Tên siêu thị" bị
> bỏ trống), dù dòng đó vẫn hiện trên báo cáo (nhờ có dòng Chỉ tiêu). Giờ
> Tên/`LoaiChuoi` (dữ liệu TĨNH từ bảng ánh xạ, không phụ thuộc hôm đó có
> doanh thu hay chưa) luôn được gán, còn các cột đo lường (`doanhThu`,...)
> vẫn hiện "không có dữ liệu" như cũ (không đổi hành vi "chưa có dữ liệu ≠
> số 0").
>
> **Cách làm nhanh**: chạy `node rp-server/scripts/seedLdtdHcrcReports.js`
> — script tự tạo/CẬP NHẬT đúng 2 báo cáo `bc-doanh-thu-ldtd`/
> `bc-doanh-thu-hcrc` với nguyên khối `DefinitionJson` dưới đây (chạy lại
> nhiều lần an toàn, không tạo trùng). Script CHƯA gán quyền xem — vẫn cần
> làm Bước 5 (giao diện) sau đó. Đọc tiếp mục dưới nếu muốn tự dán tay qua
> giao diện hoặc muốn hiểu rõ từng ô.
>
> **Xuất Excel/PDF (và file đính kèm gửi email tự động) đúng khuôn báo cáo
> cũ** (tiêu đề gộp nhóm cột màu Doanh thu/Lãi gộp/Giao dịch, cột "TT" đếm
> riêng theo từng nhóm MART/MINIMART) — từ bản 6.82, chạy lại ĐÚNG script ở
> trên (đã cập nhật sẵn `columnGroups`/cột `stt`/`format` cho 2 báo cáo này)
> là có ngay, không cần làm gì thêm. Bảng xem TRÊN WEB (rp-user) KHÔNG đổi
> gì (vẫn bảng phẳng như cũ) — chỉ file xuất Excel/PDF/email mới có màu.
>
> **Từ bản 10.21** — thêm khối 3 thẻ "Tổng doanh thu toàn hệ thống"/"Doanh
> thu khối MART"/"Doanh thu khối MINIMART" (số doanh thu thực đạt to, rõ,
> kèm % đạt chỉ tiêu + mũi tên so cùng kỳ — màu navy/vàng đồng "kiểu báo cáo
> tài chính quốc tế") phía TRÊN bảng chi tiết, để xem tổng quan không phải
> cộng tay từng dòng "Tổng cộng MART"/"Tổng cộng MINIMART" trong bảng. Đọc
> trực tiếp khối `summaryCards` trong `DefinitionJson` (xem
> `rp-server/lib/reportCellFormat.js:computeSummaryCards()`), do script
> `seedLdtdHcrcReports.js` tự khai — chạy lại script này (như trên) là có
> ngay, không cần sửa gì thêm. Áp dụng:
> - **Web + Excel + email** — CẢ 4 báo cáo (LDTD/HCRC gốc + "(Thành viên)").
> - **PDF** — CHỈ 2 báo cáo GỐC (`bc-doanh-thu-ldtd`/`bc-doanh-thu-hcrc`).
>   2 báo cáo "(Thành viên)" (`bc-doanh-thu-ldtd-thanh-vien`/
>   `bc-doanh-thu-hcrc-thanh-vien`) **CỐ Ý giữ nguyên PDF như cũ** (chưa có
>   khối thẻ) — theo đúng yêu cầu người dùng, sẽ làm sau. Nếu muốn bật thêm
>   cho 2 báo cáo "(Thành viên)", đổi `pdfSummaryCards: true` ở mảng
>   `REPORTS` trong `seedLdtdHcrcReports.js` rồi chạy lại script.
>
> **Từ bản 10.22** (SỬA bản 10.21 — người dùng chỉ ra PDF 2 báo cáo GỐC
> phải đổi HẲN sang bảng màu CORPORATE giống web/Excel, không chỉ thêm
> khối thẻ lên bảng màu cũ): `legacyPdfColors` giờ gắn liền với
> `pdfSummaryCards` (`legacyPdfColors: !pdfSummaryCards`) — 2 báo cáo GỐC
> PDF dùng bảng màu CORPORATE (navy/vàng đồng) y hệt web/Excel; 2 báo cáo
> "(Thành viên)" PDF giữ NGUYÊN bảng màu cũ (xanh lá/cam/vàng/tím). Đồng
> thời 2 báo cáo "(Thành viên)" được tăng nhẹ độ đậm chữ dữ liệu (font
> Inter weight 500 thay vì 400) cho "nét hơn", không đổi gì khác.
>
> Không cần sửa gì ở VIEW SQL/ETL/Chỉ tiêu — tính năng này THUẦN tính lại
> từ các dòng "Tổng cộng"/"Tổng cộng MART"/"Tổng cộng MINIMART" đã có sẵn
> trong báo cáo (không truy vấn gì thêm).
>
> **Từ bản 10.23** (theo yêu cầu người dùng — bật nốt mẫu PDF mới cho 2
> báo cáo "(Thành viên)" còn lại): `pdfSummaryCards` đổi từ `false` sang
> `true` cho CẢ `bc-doanh-thu-hcrc-thanh-vien` VÀ
> `bc-doanh-thu-ldtd-thanh-vien` trong `seedLdtdHcrcReports.js` — PDF cả
> 4 báo cáo "Doanh thu cuối ngày" giờ ĐỀU dùng mẫu mới (bảng màu CORPORATE
> navy/vàng đồng + khối 3 thẻ tổng doanh thu), không còn báo cáo nào giữ
> mẫu cũ. Chạy lại script `seedLdtdHcrcReports.js` (như trên) là có ngay,
> không cần sửa gì thêm ở code.

Vào rp-user, menu **"Hệ thống → Biểu mẫu"**, tab **"Báo cáo"** (mặc định).

**Tên field cần đối chiếu lại theo đúng tên bạn đặt khi tạo Sync Job/nhập
chỉ tiêu** (`dienTich`, `doanhThu`, `laiGop`, `SoGiaoDich`,
`ChiTieuDoanhThu`, `ChiTieuGiaoDich`) — JSON dưới đây khớp đúng tên đã dùng
xuyên suốt file này (Bước 2/3), không cần sửa nếu bạn làm đúng theo trên.

### Báo cáo Lãnh đạo Tập đoàn

Điền form:

- **Mã báo cáo**: `bc-doanh-thu-ldtd`
- **Tiêu đề**: `Báo cáo nhanh doanh thu - Lãnh đạo Tập đoàn`
- **Domain**: `doanhthu_chinhanh`
- **Trang báo cáo**: chọn 1 trang (vd "Báo cáo kinh doanh")
- **SourceType**: chọn **"Ghép nhiều nguồn (composite)"**
- **DefinitionJson**: dán nguyên khối sau:

```json
{
  "title": "Báo cáo nhanh doanh thu - Lãnh đạo Tập đoàn",
  "domain": "doanhthu_chinhanh",
  "filters": [
    { "field": "eventDate", "type": "dateRange", "label": "Khoảng ngày báo cáo" },
    {
      "field": "cheDoSoSanh", "type": "select", "label": "Chế độ so sánh", "default": "full",
      "options": [
        { "value": "full", "label": "Đầy đủ (kèm Cùng kỳ năm trước)" },
        { "value": "past", "label": "So sánh quá khứ (ẩn Cùng kỳ, chỉ Doanh thu/Giao dịch vs Chỉ tiêu)" }
      ]
    }
  ],
  "blocks": [
    { "key": "current", "sourceType": "directDb", "domain": "doanhthu_chinhanh" },
    { "key": "currentGD", "sourceType": "directDb", "domain": "giaodich_chinhanh" },
    { "key": "lastYear", "sourceType": "directDb", "domain": "doanhthu_chinhanh", "dateOffsetYears": -1, "skipWhen": { "field": "cheDoSoSanh", "equals": "past" } },
    { "key": "lastYearGD", "sourceType": "directDb", "domain": "giaodich_chinhanh", "dateOffsetYears": -1, "skipWhen": { "field": "cheDoSoSanh", "equals": "past" } },
    { "key": "target", "isTarget": true, "targetDomain": "sales-targets-ldtd", "targetGranularity": "day" }
  ],
  "requireTargetMatch": true,
  "columns": [
    { "key": "tenCuaHang", "label": "Siêu thị/Cửa hàng", "formula": "current.dimensions.tenSieuThi || entityCode" },
    { "key": "dienTich", "label": "Diện tích", "formula": "current.dimensions.dienTich" },

    { "key": "dt_chiTieu", "label": "Doanh thu - Chỉ tiêu", "formula": "target.ChiTieuDoanhThu" },
    { "key": "dt_thucDat", "label": "Doanh thu - Thực đạt", "formula": "current.measures.doanhThu" },
    { "key": "dt_tyLeDat", "label": "Doanh thu - Tỉ lệ đạt (%)", "formula": "ROUND(current.measures.doanhThu / target.ChiTieuDoanhThu * 100, 1)" },
    { "key": "dt_cungKy", "label": "Doanh thu - Cùng kỳ năm 2025", "formula": "lastYear.measures.doanhThu", "hideWhen": { "field": "cheDoSoSanh", "equals": "past" } },
    { "key": "dt_lfl", "label": "Doanh thu - Tỷ lệ % LFL", "formula": "ROUND(current.measures.doanhThu / lastYear.measures.doanhThu * 100, 1)", "hideWhen": { "field": "cheDoSoSanh", "equals": "past" } },

    { "key": "lg_tyLe", "label": "Lãi gộp - Tỷ lệ (%)", "formula": "ROUND(current.measures.laiGop / current.measures.doanhThu * 100, 1)" },
    { "key": "lg_giaTri", "label": "Lãi gộp - Giá trị", "formula": "current.measures.laiGop" },

    { "key": "gd_chiTieu", "label": "Giao dịch - Chỉ tiêu", "formula": "target.ChiTieuGiaoDich" },
    { "key": "gd_thucDat", "label": "Giao dịch - Thực đạt", "formula": "currentGD.measures.SoGiaoDich" },
    { "key": "gd_tyLeDat", "label": "Giao dịch - Tỷ lệ đạt (%)", "formula": "ROUND(currentGD.measures.SoGiaoDich / target.ChiTieuGiaoDich * 100, 1)" },
    { "key": "gd_cungKy", "label": "Giao dịch - Cùng kỳ năm 2025", "formula": "lastYearGD.measures.SoGiaoDich", "hideWhen": { "field": "cheDoSoSanh", "equals": "past" } },
    { "key": "gd_lfl", "label": "Giao dịch - Tỷ lệ % LFL", "formula": "ROUND(currentGD.measures.SoGiaoDich / lastYearGD.measures.SoGiaoDich * 100, 1)", "hideWhen": { "field": "cheDoSoSanh", "equals": "past" } },

    { "key": "trungBinhGD", "label": "Trung bình GD", "formula": "ROUND(current.measures.doanhThu / currentGD.measures.SoGiaoDich, 0)" },
    { "key": "doanhThuTrenM2", "label": "Doanh thu/m2", "formula": "ROUND(current.measures.doanhThu / current.dimensions.dienTich, 0)" }
  ],
  "groupBy": {
    "field": "current.dimensions.chain",
    "groups": [
      { "value": "MART", "label": "Tổng cộng MART" },
      { "value": "MINIMART", "label": "Tổng cộng MINIMART" }
    ],
    "grandTotalLabel": "Tổng cộng",
    "labelColumn": "tenCuaHang"
  }
}
```

Form lúc đang dán JSON (khung cuộn xuống thấy phần cuối, khối `target`):

![Form tạo báo cáo — DefinitionJson](hinh-huong-dan-ldtd-hcrc/05-bao-cao-form.png)

Bấm **"Tạo báo cáo"**. Danh sách bên dưới cập nhật ngay:

![Danh sách báo cáo sau khi tạo](hinh-huong-dan-ldtd-hcrc/06-bao-cao-danh-sach.png)

### Báo cáo HCRC

Lặp lại y hệt, đổi:

- **Mã báo cáo**: `bc-doanh-thu-hcrc`
- **Tiêu đề**: `Báo cáo nhanh doanh thu - HCRC`
- **DefinitionJson**: HỆT khối trên, chỉ đổi `title` và `targetDomain` của
  khối `target`:

```json
{
  "title": "Báo cáo nhanh doanh thu - HCRC",
  "domain": "doanhthu_chinhanh",
  "filters": [
    { "field": "eventDate", "type": "dateRange", "label": "Khoảng ngày báo cáo" },
    {
      "field": "cheDoSoSanh", "type": "select", "label": "Chế độ so sánh", "default": "full",
      "options": [
        { "value": "full", "label": "Đầy đủ (kèm Cùng kỳ năm trước)" },
        { "value": "past", "label": "So sánh quá khứ (ẩn Cùng kỳ, chỉ Doanh thu/Giao dịch vs Chỉ tiêu)" }
      ]
    }
  ],
  "blocks": [
    { "key": "current", "sourceType": "directDb", "domain": "doanhthu_chinhanh" },
    { "key": "currentGD", "sourceType": "directDb", "domain": "giaodich_chinhanh" },
    { "key": "lastYear", "sourceType": "directDb", "domain": "doanhthu_chinhanh", "dateOffsetYears": -1, "skipWhen": { "field": "cheDoSoSanh", "equals": "past" } },
    { "key": "lastYearGD", "sourceType": "directDb", "domain": "giaodich_chinhanh", "dateOffsetYears": -1, "skipWhen": { "field": "cheDoSoSanh", "equals": "past" } },
    { "key": "target", "isTarget": true, "targetDomain": "sales-targets-hcrc", "targetGranularity": "day" }
  ],
  "requireTargetMatch": true,
  "columns": [
    { "key": "tenCuaHang", "label": "Siêu thị/Cửa hàng", "formula": "current.dimensions.tenSieuThi || entityCode" },
    { "key": "dienTich", "label": "Diện tích", "formula": "current.dimensions.dienTich" },

    { "key": "dt_chiTieu", "label": "Doanh thu - Chỉ tiêu", "formula": "target.ChiTieuDoanhThu" },
    { "key": "dt_thucDat", "label": "Doanh thu - Thực đạt", "formula": "current.measures.doanhThu" },
    { "key": "dt_tyLeDat", "label": "Doanh thu - Tỉ lệ đạt (%)", "formula": "ROUND(current.measures.doanhThu / target.ChiTieuDoanhThu * 100, 1)" },
    { "key": "dt_cungKy", "label": "Doanh thu - Cùng kỳ năm 2025", "formula": "lastYear.measures.doanhThu", "hideWhen": { "field": "cheDoSoSanh", "equals": "past" } },
    { "key": "dt_lfl", "label": "Doanh thu - Tỷ lệ % LFL", "formula": "ROUND(current.measures.doanhThu / lastYear.measures.doanhThu * 100, 1)", "hideWhen": { "field": "cheDoSoSanh", "equals": "past" } },

    { "key": "lg_tyLe", "label": "Lãi gộp - Tỷ lệ (%)", "formula": "ROUND(current.measures.laiGop / current.measures.doanhThu * 100, 1)" },
    { "key": "lg_giaTri", "label": "Lãi gộp - Giá trị", "formula": "current.measures.laiGop" },

    { "key": "gd_chiTieu", "label": "Giao dịch - Chỉ tiêu", "formula": "target.ChiTieuGiaoDich" },
    { "key": "gd_thucDat", "label": "Giao dịch - Thực đạt", "formula": "currentGD.measures.SoGiaoDich" },
    { "key": "gd_tyLeDat", "label": "Giao dịch - Tỷ lệ đạt (%)", "formula": "ROUND(currentGD.measures.SoGiaoDich / target.ChiTieuGiaoDich * 100, 1)" },
    { "key": "gd_cungKy", "label": "Giao dịch - Cùng kỳ năm 2025", "formula": "lastYearGD.measures.SoGiaoDich", "hideWhen": { "field": "cheDoSoSanh", "equals": "past" } },
    { "key": "gd_lfl", "label": "Giao dịch - Tỷ lệ % LFL", "formula": "ROUND(currentGD.measures.SoGiaoDich / lastYearGD.measures.SoGiaoDich * 100, 1)", "hideWhen": { "field": "cheDoSoSanh", "equals": "past" } },

    { "key": "trungBinhGD", "label": "Trung bình GD", "formula": "ROUND(current.measures.doanhThu / currentGD.measures.SoGiaoDich, 0)" },
    { "key": "doanhThuTrenM2", "label": "Doanh thu/m2", "formula": "ROUND(current.measures.doanhThu / current.dimensions.dienTich, 0)" }
  ],
  "groupBy": {
    "field": "current.dimensions.chain",
    "groups": [
      { "value": "MART", "label": "Tổng cộng MART" },
      { "value": "MINIMART", "label": "Tổng cộng MINIMART" }
    ],
    "grandTotalLabel": "Tổng cộng",
    "labelColumn": "tenCuaHang"
  }
}
```

---

## Bước 5 — rp-user: gán quyền xem

Vào **"Hệ thống → Phân quyền"**, bấm tab **"Vai trò"** (mặc định trang mở
ra tab "Người dùng" — nhớ bấm sang tab này):

![Tab Vai trò](hinh-huong-dan-ldtd-hcrc/07-phan-quyen-vai-tro.png)

Nếu chưa có 2 vai trò "Lãnh đạo Tập đoàn"/"HCRC", tạo mới bằng form phía
trên (Mã + Tên). Sau đó với từng vai trò, bấm **"Gán quyền"**:

1. **Menu được thấy** — tick trang chứa báo cáo (vd "Báo cáo kinh doanh").
2. **Báo cáo được chạy** — tick ĐÚNG báo cáo của nhóm đó (`Lãnh đạo Tập
   đoàn` tick `bc-doanh-thu-ldtd`, `HCRC` tick `bc-doanh-thu-hcrc` —
   KHÔNG tick chéo).
3. Bấm **"Lưu"**.

![Modal Gán quyền — đã tick menu + báo cáo](hinh-huong-dan-ldtd-hcrc/08-phan-quyen-gan-quyen.png)

Lặp lại cho vai trò còn lại (chọn đúng báo cáo tương ứng).

---

## Bước 6 — rp-user: đặt lịch gửi email tự động (không bắt buộc, nhưng thường cần cho báo cáo cuối ngày)

Vào **"Hệ thống → Lịch gửi email báo cáo"**. Trang này gửi tự động MỘT báo
cáo cho danh sách người nhận theo lịch — dùng cấu hình SMTP chung đã khai ở
trang "Thiết lập email" (khai 1 lần cho cả hệ thống, không nằm trong phạm
vi file này).

Điền form "Thêm đồng bộ mới" (phần trên trang):

1. **Tên lịch**: đặt tên dễ nhận, vd "Doanh thu ngày - Lãnh đạo Tập đoàn".
2. **Báo cáo**: chọn đúng `bc-doanh-thu-ldtd` vừa tạo ở Bước 4.
3. Tab **"Đơn giản"** (mặc định) → **Tần suất**: "Hàng ngày". **Giờ gửi**:
   mặc định 1 dòng `07:00` — bấm **"+ Thêm giờ gửi"** nếu cần gửi nhiều lần
   trong ngày (vd thêm dòng `17:00` để gửi cả sáng lẫn chiều — mỗi giờ theo
   dõi thành công/lỗi riêng).
4. **Người nhận**: gõ danh sách email, phân tách dấu phẩy (vd
   `bangiamdoc@hcrc.vn, ketoantruong@hcrc.vn`).
5. **Tiêu đề email (Subject)**: gõ `{ngay}` ở chỗ muốn chèn ngày gửi, vd
   `Báo Cáo Nhanh Doanh Thu, Ngày: {ngay}`. Để trống thì dùng mẫu mặc định.
6. **Cách gửi**: giữ **"File đính kèm (Excel/PDF)"** (đơn giản nhất) rồi
   chọn **Định dạng xuất** — Excel hoặc PDF. (Có tuỳ chọn khác "Bảng ngay
   trong nội dung email" kèm tô màu cảnh báo theo ngưỡng — không bắt buộc,
   xem thêm ở `hướng_dẫn_báo_cáo.md` mục 4 nếu cần).
7. Bấm **"Tạo lịch"**.

Form lúc đã điền đủ (2 giờ gửi 09:00 và 17:00):

![Form tạo lịch gửi email — điền đầy đủ](hinh-huong-dan-ldtd-hcrc/09-lich-gui-email-form.png)

Sau khi tạo, lịch xuất hiện trong bảng bên dưới — bấm **"Gửi ngay"** để thử
gửi ngay lập tức (không cần đợi tới giờ đã đặt), kiểm tra hộp thư người
nhận có tới không:

![Danh sách lịch — đã gửi thử thành công](hinh-huong-dan-ldtd-hcrc/10-lich-gui-email-da-gui.png)

Lặp lại y hệt cho báo cáo HCRC (`bc-doanh-thu-hcrc`) — đặt tên lịch, người
nhận riêng theo đúng nhóm HCRC.

---

## Bước 7 — Kiểm tra

1. **etl-admin → Đồng bộ** — đối chiếu cả **4 job** đã chạy ít nhất 1 lần
   (xem menu "Log"), không báo lỗi — kể cả 2 job "Lịch sử" (chạy lần đầu
   có thể mất thời gian hơn Live vì kéo nguyên lịch sử nhiều tháng/năm).
2. Mở báo cáo LDTD ở rp-user, chọn "Khoảng ngày báo cáo" là **hôm nay**
   (điền CÙNG 1 ngày ở cả 2 ô từ/đến), bấm chạy — kiểm tra:
   - Đủ số siêu thị đang hoạt động, đúng nhóm MART/MINIMART.
   - Cột "Lãi gộp - Tỷ lệ (%)" KHÔNG phải 100% ở mọi siêu thị (nếu đúng
     100% ở mọi dòng — kiểm tra lại VIEW có JOIN `COSTPRICE` nhầm theo cả
     `STK_ID` không, xem lại Bước 1).
   - Cột Giao dịch có số liệu (không trống toàn bộ — nếu trống, kiểm tra
     lại job "Giao dịch chi nhánh" ở etl-admin → Đồng bộ đã chạy thành công
     chưa, xem menu "Log").
   - Cột Doanh thu có số liệu (nếu trống, đối chiếu mã `STK_ID` khai ở
     "Ánh xạ Điểm - STK_ID" với mã `STK_ID` thật đang có trong dữ liệu —
     dùng `node etl/scripts/exportEntityCodesReport.js` để xuất Excel đối
     chiếu, xem mục 2.3).
   - **Cột "Cùng kỳ năm 2025" và "Tỷ lệ % LFL" có số liệu** (không trống)
     — đây là cột lấy từ CSDL Lịch sử (`DSMART16_EOM`), nếu trống nghĩa là
     2 job "Lịch sử" (Doanh thu + Giao dịch) chưa chạy được hoặc VIEW ở
     `DSMART16_EOM` chưa tạo đúng — quay lại kiểm tra Bước 1/2.2.
   - **Thử chọn 1 khoảng nhiều ngày** (vd 3 ngày gần nhất, ô từ khác ô đến)
     — mọi cột số liệu (Doanh thu, Giao dịch, Chỉ tiêu, Lãi gộp, Cùng kỳ
     năm trước) phải CỘNG DỒN đúng theo 3 ngày đó; riêng Diện tích/nhóm
     MART-MINIMART KHÔNG đổi (không cộng dồn, xem
     `rp-server/lib/compositeReportRunner.js`).
4. Đối chiếu 1 siêu thị bất kỳ: mở lại báo cáo, đổi "Khoảng ngày báo cáo"
   sang **đúng ngày này năm ngoái** (1 ngày, from=to) — số ở cột "Thực đạt"
   của lần chạy đó phải KHỚP với số ở cột "Cùng kỳ năm 2025" khi chạy báo
   cáo cho ngày hôm nay (cùng 1 số liệu, chỉ khác đọc từ domain `directDb`
   bình thường hay từ khối `lastYear`/`dateOffsetYears: -1`) — xác nhận dữ
   liệu Lịch sử đúng, không bị lệch ngày.
   > **Cả 2 cột Giao dịch VÀ Doanh thu: CHỈ đúng cho mã Điểm CHƯA từng đổi
   > mã kho** (từ bản 6.85/6.86) — cả 2 domain đều CHỦ ĐỘNG chặn tường minh
   > bằng `stkListsMatch(MaStkCu, MaStkMoi)`, KHÔNG suy luận từ việc "tìm
   > không thấy dữ liệu" nữa. Domain `giaodich_chinhanh` không dùng
   > `useDiemStkMapping` (EntityCode = `BU_ID` = mã Điểm trực tiếp, nguồn
   > `TRANSHDR` không có cột mã kho để phân biệt) nên khối "Cùng kỳ năm
   > trước" (`lastYearGD`) có `requireStkStability: true` — TỰ ẨN (coi như
   > không có dữ liệu) cho mã Điểm nào có "Ánh xạ Điểm - STK_ID" khai
   > `MaStkCu` KHÁC `MaStkMoi` (đã đổi kho — đóng cửa/mở lại), DÙ `TRANSHDR`
   > vẫn ghi liên tục theo BU_ID không đổi. Domain `doanhthu_chinhanh`
   > (`useDiemStkMapping: true`, hàm `remapRowsToDiem()` trong
   > `lib/diemStkMapping.js`) từ bản 6.86 CŨNG tự loại mã Điểm đã đổi kho
   > khỏi khối `lastYear` NGAY CẢ KHI `dwh.ReportFacts` vẫn có dữ liệu doanh
   > thu thật dưới mã kho CŨ (trước 6.86, trường hợp này vẫn lỡ hiện số —
   > đã sửa) — vì nghiệp vụ coi kho CŨ (kỳ so sánh) và kho MỚI (kỳ hiện tại)
   > là 2 điểm bán KHÁC NHAU, không được dùng dữ liệu bên nào để "so cùng
   > kỳ" với bên kia dù dữ liệu đó có tồn tại hay không.
   >
   > Vì vậy, cách đối chiếu tay này (chạy báo cáo cho "ngày này năm ngoái"
   > như 1 ngày bình thường rồi so với cột "Cùng kỳ") CHỈ khớp đúng khi mã
   > Điểm đó có khai CẢ 2 danh sách kho (`MaStkCu`/`MaStkMoi`) GIỐNG NHAU
   > (chưa từng đổi kho) — mã Điểm nào có 2 danh sách KHÁC nhau thì cột
   > "Cùng kỳ năm 2025" (cả Giao dịch lẫn Doanh thu) LUÔN TRỐNG dù đối chiếu
   > tay theo BU_ID/mã kho cũ vẫn ra số thật — đó không phải lỗi, chỉ là
   > cách đối chiếu tay này không áp dụng được cho đúng mã Điểm đó (không có
   > thao tác "chọn dùng kho cũ/mới" nào từ giao diện chạy báo cáo).
5. Sửa thử 1 dòng chỉ tiêu ở trang "Chỉ tiêu Lãnh đạo Tập đoàn", xác nhận
   báo cáo HCRC KHÔNG đổi theo (và ngược lại) — xác nhận đúng 2 domain chỉ
   tiêu độc lập.
6. Ở trang Phân quyền, đăng nhập thử bằng 1 tài khoản chỉ có vai trò "HCRC"
   — xác nhận CHỈ thấy báo cáo `bc-doanh-thu-hcrc`, không thấy báo cáo
   LDTD.
6b. **Riêng "Ánh xạ Điểm - STK_ID"** (mục 2.3) — kiểm tra:
   - Mọi mã Điểm ĐANG hoạt động đã có dòng ánh xạ, cột "Mã STK_ID (Điểm
     mới)" khai ĐỦ mọi kho hiện đang phát sinh giao dịch của điểm đó (thiếu
     1 kho → doanh thu "Thực đạt" của mã Điểm đó bị HỤT, không có lỗi/cảnh
     báo nào khác báo hiệu ngoài số liệu thấp bất thường).
   - Thử nhập lại 1 file có 1 mã `STK_ID` xuất hiện ở 2 mã Điểm khác nhau —
     xác nhận hệ thống TỪ CHỐI TOÀN BỘ FILE (không nhập được dù chỉ 1 dòng)
     kèm thông báo rõ 2 mã Điểm nào đang tranh chấp `STK_ID` nào.
   - Mã Điểm đã đóng (không còn kho nào trong "Mã STK_ID (Điểm mới)") vẫn
     hiện trong báo cáo (nhờ `requireTargetMatch` + còn chỉ tiêu) nhưng cột
     "Thực đạt" trống — KHÔNG phải số 0.
7. **Đúng vào ngày/vài ngày quanh lúc hết tháng** (khi `DSMART16_EOM` vừa
   nhận thêm dữ liệu tháng mới đóng sổ — xem lưu ý ở Bước 2.2) — kiểm tra
   Log của etl (hoặc console rp-server) có dòng cảnh báo
   `"trả về NHIỀU HƠN 1 dòng cho entityCode"` không. Có dòng này nghĩa là
   đúng chi nhánh/ngày đó tạm thời BỊ THIẾU trên báo cáo composite (hành vi
   ĐÃ BIẾT, chấp nhận được — xem giải thích Bước 2.2) — không phải lỗi cấu
   hình, tự hết sau khi qua ngày giao thời (dữ liệu Live phía đó không còn
   nữa, chỉ còn đúng 1 dòng từ Lịch sử).

8. **Chỉ tiêu là THEO NGÀY** (Bước 3) — đổi "Khoảng ngày báo cáo" sang 1
   ngày khác đã nhập chỉ tiêu, xác nhận cột "Chỉ tiêu" đổi số ĐÚNG theo
   ngày đó (khác số của ngày hôm nay), không phải 1 số cố định lặp lại suốt
   tháng. Nếu cột "Chỉ tiêu" trống ở ngày đã có nhập liệu — kiểm tra lại
   `"targetGranularity": "day"` có trong DefinitionJson của khối `target`
   không (Bước 4), thiếu dòng này báo cáo sẽ tra sai theo ngày 1 đầu tháng.
9. **Chọn khoảng nhiều ngày có xen 1 siêu thị đóng cửa giữa chừng** (đánh
   dấu `TrangThai=DaDong` ở 1 ngày trong khoảng, xem "Nhập chỉ tiêu") — xác
   nhận siêu thị đó VẪN xuất hiện trong báo cáo với "Chỉ tiêu" chỉ tính
   NHỮNG NGÀY còn mở (không cộng nhầm chỉ tiêu ngày đã đóng) — khác trường
   hợp đóng cửa CẢ khoảng đã chọn (khi đó siêu thị mới bị loại hẳn).

Xong — 2 báo cáo cuối ngày độc lập cho Lãnh đạo Tập đoàn và HCRC đã sẵn
sàng, cùng 1 format cột, chỉ khác nguồn chỉ tiêu.
