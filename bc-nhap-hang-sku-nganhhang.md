# Báo cáo `bc-nhap-hang-sku-nganhhang` — "Báo cáo nhập hàng theo ngành hàng - theo mã hàng"

Tài liệu triển khai riêng cho báo cáo MỚI (bản 11.66, theo yêu cầu người
dùng — "Bc nhập theo ngành hàng cần thêm siêu thị nhập và mã ncc và mã
hàng (theo quy tắc vẫn là copy nhiều mã ncc và mã hàng tự tìm kiếm) và có
lọc theo mã ncc và mã hàng theo kiểu copy nhiều mã để tìm kiếm"). Mirror
ĐÚNG kiến trúc đã làm cho "Doanh thu theo ngành hàng - theo mã hàng" (xem
"bc-doanh-thu-sku-nganhhang.md") — đọc file đó trước nếu cần hiểu bối
cảnh chung của mẫu "domain gốc gộp sẵn → domain mới giữ chi tiết".

## 1. Báo cáo này làm gì

Báo cáo **"Báo cáo nhập hàng theo ngành hàng"** đã có từ trước
(`bc-nhap-hang-nganhhang`, xem "báo cáo doanh thu-nhập hàng theo ngành
hàng.md") CỘNG GỘP SẴN theo (siêu thị, ngành hàng, ngày) — KHÔNG lọc được
theo Mã hàng/Mã NCC (dữ liệu đã mất khi gộp).

Báo cáo MỚI này là bản XEM CHI TIẾT TỪNG MÃ HÀNG + TỪNG NHÀ CUNG CẤP (1
dòng = 1 siêu thị + 1 mã hàng + 1 NCC + 1 ngày) của ĐÚNG domain Nhập hàng
theo ngành hàng — cho phép lọc thêm theo **Mã hàng** và **Mã NCC** (đa
chọn + tìm kiếm + dán danh sách nhiều mã cùng lúc, giống các báo cáo mua
hàng/đơn đặt hàng đã có), ngoài Ngành hàng/Siêu thị/Khoảng ngày sẵn có.
Đây là báo cáo HOÀN TOÀN MỚI, KHÔNG sửa/ảnh hưởng báo cáo gốc
`bc-nhap-hang-nganhhang` (vẫn chạy y nguyên, không đổi gì).

**Chọn khoảng ngày cũ (bản 14.97)**: báo cáo chỉ có số từ ngày hệ thống bắt đầu đồng bộ. Chọn khoảng ngày sớm hơn thì tiêu đề ghi "Có số từ ngày dd/mm/yyyy" và web có câu nhắc. Báo cáo "Nhập hàng theo ngành hàng"
có đủ lịch sử nên tháng cũ 2 báo cáo lệch nhau là đúng.

🛑 **KHÔNG chạy `node etl/scripts/resyncNhapHangSkuNganhHangLive.js --confirm` như 1 bước triển khai thường (cảnh báo bản 14.97).** Script này xoá HẾT số của nguồn `nhaphang_sku_nganhhang` rồi đọc lại từ
DSMART16. Nguồn này không có job Lịch sử. **Tháng nào DSMART16 không còn giữ thì mất hẳn, không lấy lại được.** Các báo cáo bị ảnh hưởng: Nhập hàng theo mã hàng, và cột Nhà cung cấp ở Forecast Post,
Cảnh báo tồn, Truy xuất hàng hoá. Bắt buộc phải chạy thì hỏi người dùng trước và so 2 ngày này: `SELECT MIN(EventDate) FROM dwh.ReportFacts WHERE Domain='nhaphang_sku_nganhhang'` (HCRC_DWH) và
`SELECT MIN(TRAN_DATE) FROM dbo.STRANS` (DSMART16). Ngày ở DSMART16 muộn hơn thì KHÔNG chạy. Các câu "vài phút, dùng lại nguyên vẹn" ở dưới là ghi chép cũ, theo cảnh báo này.

**Công thức Nhập hàng**: NGUYÊN BẢN giống báo cáo gốc — `dbo.STRANS`,
`TRANS_CODE='333'` (nhập hàng mua chung qua Fuji — ĐÚNG phạm vi đã chốt ở
"báo cáo doanh thu-nhập hàng theo ngành hàng.md", KHÔNG mở rộng thêm
`133`), `STATUS NOT IN ('D','E')`. CHỈ KHÁC: KHÔNG gộp `SKU_ID`/`SUPP_ID`
vào `GROUP BY` — giữ lại từng mã hàng + từng NCC làm 1 dòng riêng.

⚠️ **Đánh đổi dung lượng** (giống hệt "Doanh thu theo ngành hàng - theo
mã hàng"): VIEW gốc ra ~1 dòng/(siêu thị, ngành hàng, ngày); VIEW này ra
~1 dòng/(siêu thị, MÃ HÀNG, NCC, ngày) — nhiều hơn hàng trăm/hàng nghìn
lần số dòng đồng bộ mỗi ngày.

⚠️ **Cột "Mã kho" hiện MÃ TRẦN (STK_ID), KHÔNG dịch tên siêu thị thật**
(xác nhận với người dùng qua câu hỏi trực tiếp lúc làm bản này) —
rp-server hiện CHƯA có cơ chế dịch STK_ID → tên siêu thị cho CỘT KẾT QUẢ
hiển thị trong bảng (chỉ dịch được cho dropdown bộ lọc "Siêu thị", qua
`translateStkViaDiemStkMapping`) — ĐÚNG giới hạn đã chấp nhận ở
"bc-doanh-thu-sku-nganhhang.md"/`seedBanBuonChiTietReport.js`. Muốn xem
đúng siêu thị nào, dùng bộ lọc "Siêu thị" (chọn theo tên thật) thay vì
đọc cột "Mã kho". Nếu sau này cần cột tên siêu thị thật, đây là tính năng
MỚI cần xây thêm ở `rp-server/lib/reportEngine.js` (áp dụng chung cho mọi
báo cáo `directDb`), không phải riêng báo cáo này.

### 1.1. "Kênh mua"/"Trạng thái giao dịch" và cách tính dòng "Tổng" (NGUYÊN NHÂN có số ÂM)

Mỗi dòng giao dịch nhập hàng mang 1 trong 7 mã, chia làm 2 nhóm:
- **Nhập hàng THẬT** — `133` ("Mua riêng"), `333` ("Mua chung qua Fuji"),
  `317` ("Nhập khuyến mại giá 0 đồng" — bản 14.11, xem chi tiết bên dưới).
- **Trả lại/hủy** — `114`/`115` (trả lại của "Mua riêng"), `314`/`315`
  (trả lại của "Mua chung qua Fuji"). **Mã `317` KHÔNG có mã "trả lại"
  riêng** (đã xác nhận với người dùng) — nếu phát sinh trả lại hàng
  khuyến mại giá 0đ sau này, cần xác nhận lại mã giao dịch tương ứng để
  bổ sung, hiện tại VIEW CHƯA xử lý trường hợp này.

Cột **"Kênh mua"** hiện ĐÚNG 1 trong 7 nhãn trên (biết chính xác dòng đó
thuộc loại nào). Cột **"Trạng thái giao dịch"** (bản 11.89) gộp đơn giản
hơn — chỉ còn 2 giá trị: **"Nhập hàng"** (133/333/317) hoặc **"Trả lại"**
(114/115/314/315) — dễ quét mắt hơn khi đang lọc nhiều mã "Kênh mua" cùng
lúc.

Dòng **"Tổng"** cuối bảng (bản 11.73, web/Excel/PDF) CỘNG THẲNG mọi dòng
đang lọc — SL nhập/Giá trị nhập của 4 mã TRẢ LẠI đã được VIEW nguồn tự
đổi dấu ÂM sẵn (bản 11.88), nên:
- Chọn ĐỦ cả 7 mã "Kênh mua" (mặc định) → dòng "Tổng" = (Mua riêng + Mua
  chung + KM giá 0đ) TRỪ (các khoản trả lại) — đúng số NHẬP RÒNG thật sự.
- Chỉ lọc RIÊNG 1 mã (vd chỉ "114") → dòng "Tổng" là tổng CỦA ĐÚNG mã đó
  — với 4 mã trả lại, số sẽ hiện **ÂM** (ĐÚNG bản chất — dòng đó LÀM GIẢM
  nhập ròng — KHÔNG phải lỗi).

### 1.2. "Giá nhập" / "Giá vốn hàng nhập" (bản 14.11, ĐỔI TÊN + TÁCH 2
CỘT bản 14.19) — CÔNG THỨC CHO NGƯỜI XEM BÁO CÁO

**ĐỔI TÊN bản 14.19** (theo yêu cầu người dùng 17/12/2026, phát hiện
SAI THUẬT NGỮ — nguyên văn: *"nếu tính bình quân gia quyền thì mới đúng
là giá vốn còn nếu tính bình quân theo số lượng từng hàng thì lại là giá
nhập"*) — ĐÚNG, dự án đã chốt quy ước "giá vốn" = bình quân gia quyền từ
trước (xem "giá vốn dsmart.md", hiện dùng `STRANS.SURPLUS` cho "Lãi
gộp"). Cột trước đây gọi "Giá vốn" (chỉ là đơn giá 1 dòng, KHÔNG phải
bình quân gia quyền) nay đổi tên đúng bản chất thành **"Giá nhập"**, và
có thêm cột MỚI **"Giá vốn hàng nhập"** = bình quân gia quyền THẬT. Đặt
tên "... HÀNG NHẬP" (KHÔNG chỉ "Giá vốn" trần — theo yêu cầu người dùng
ngay sau khi merge: *"nó sẽ khác giá vốn của toàn hệ thống. Vì giá vốn
của hệ thống nó liên quan đến cái phần tồn kho nữa"*) — ĐÚNG, cột này
CHỈ gộp các lần NHẬP của báo cáo này, KHÔNG cộng thêm tồn ĐẦU KỲ như
công thức "giá vốn bình quân gia quyền" ĐẦY ĐỦ ở toàn hệ thống (xem giải
thích đầy đủ cuối mục này). 2 cột:

**a) "Giá nhập"** = **Giá trị nhập ÷ Số lượng nhập của ĐÚNG DÒNG ĐÓ**
(đơn giá THỰC TẾ đã trả cho đúng 1 lần nhập hàng cụ thể — 1 tổ hợp
ngày/kho/NCC/kênh mua — lấy thẳng từ VIEW nguồn).

- Mã hàng nhập theo `133`/`333` (mua bình thường) — Giá nhập = đơn giá
  mua thật, ra số dương bình thường.
- Mã hàng nhập theo `317` ("Nhập khuyến mại giá 0 đồng") — Giá nhập
  THƯỜNG = **0** (đúng bản chất là hàng khuyến mại không mất tiền) —
  **KHÔNG PHẢI LỖI/THIẾU DỮ LIỆU** khi thấy cột này = 0 ở các dòng mã
  317; nếu DSMART ghi nhận 1 giao dịch 317 có `AMOUNT` khác 0 (hiếm, có
  thể là giao dịch làm tròn/giảm giá một phần), cột này sẽ hiện ĐÚNG số
  đó, không phải lỗi hiển thị.
- Mã hàng nhập theo 4 mã "trả lại" (`114`/`115`/`314`/`315`) — Giá nhập
  hiện ĐƠN GIÁ DƯƠNG bình thường (= giá trị trả lại/số lượng trả lại,
  KHÔNG bị đổi dấu âm như 2 cột SL nhập/Giá trị nhập ở cùng dòng) — vì
  đơn giá của 1 món hàng luôn là số dương dù giao dịch đó là trả lại hay
  mua vào; **KHÔNG PHẢI LỖI** khi thấy Giá nhập dương trong khi SL
  nhập/Giá trị nhập ở CÙNG dòng lại âm.
- Nếu Số lượng nhập = 0 (hiếm, trường hợp dữ liệu bất thường) — Giá nhập
  hiện trống ("—"), không chia cho 0.
- Dòng **"Tổng"** cuối bảng KHÔNG hiện số ở cột này — cộng dồn nhiều đơn
  giá của các mã hàng/lần nhập KHÁC NHAU là phép tính không có ý nghĩa
  (vd cộng đơn giá của "Táo" với đơn giá của "Gạo" ra 1 con số vô nghĩa).

**b) "Giá vốn hàng nhập"** (MỚI bản 14.19, theo yêu cầu người dùng —
nguyên văn: *"giá vốn chính là bình quân gia quyền giá trị tổng các lần
nhập của 1 mã bao gồm khuyến mại không đồng và lấy tổng giá trị chia cho
tổng số lượng bao gồm cả sl khuyến mãi, đó mới giá giá vốn cho mặt hàng
đó toàn siêu thị"*) = **SUM(Giá trị nhập) ÷ SUM(Số lượng nhập)**, GỘP
MỌI DÒNG CÙNG 1 MÃ HÀNG đang khớp bộ lọc hiện tại (mọi siêu thị + mọi
NCC + mọi kênh mua, kể cả `317` khuyến mại 0 đồng) — ra 1 con số DUY
NHẤT cho mỗi mã hàng (lặp lại y hệt ở mọi dòng của mã hàng đó), KHÁC HẲN
"Giá nhập" (khác nhau theo từng dòng/lần nhập).

**TÊN GỌI "... HÀNG NHẬP"** (theo yêu cầu người dùng ngay sau khi merge
bản 14.19, nguyên văn: *"ghi là giá vốn hàng nhập nhé. Tại vì nó sẽ khác
giá vốn của toàn hệ thống. Vì giá vốn của hệ thống nó liên quan đến cái
phần tồn kho nữa"*) — ĐÚNG, cột này CHỈ tính từ Σ các lần NHẬP (mua vào)
đang khớp bộ lọc của báo cáo NÀY, KHÁC HẲN "giá vốn bình quân gia quyền"
ĐẦY ĐỦ của TOÀN HỆ THỐNG (công thức chuẩn: (tồn đầu kỳ × giá vốn đầu kỳ +
Σ nhập trong kỳ × giá nhập) / (tồn đầu kỳ + Σ SL nhập trong kỳ) — PHẢI
cộng thêm tồn kho ĐẦU KỲ, xem "giá vốn dsmart.md") — cột ở báo cáo NÀY
KHÔNG có dữ liệu tồn đầu kỳ nên KHÔNG tính được công thức đầy đủ đó,
CHỈ là 1 phần "giá vốn hàng NHẬP" (không tính tồn kho).

- **Tính trong ĐÚNG phạm vi bộ lọc đang áp dụng** — khoảng ngày, Mã
  NCC, Kênh mua, Siêu thị (nếu có chọn). Thu hẹp bộ lọc (vd chỉ 1 ngày,
  hoặc chỉ 1 siêu thị) sẽ ra "Giá vốn hàng nhập" tính HẸP theo đúng
  phạm vi đó — KHÔNG PHẢI 1 con số cố định "toàn bộ lịch sử bất kể bộ
  lọc".
- Các dòng "trả lại" (`114`/`115`/`314`/`315`, đã đổi dấu ÂM sẵn trong
  VIEW nguồn) **tự động trừ (netting) đúng** vào cả tử số lẫn mẫu số qua
  phép `SUM()` — KHÔNG loại trừ riêng, giống hệt cách dòng "Tổng" của
  "SL nhập"/"Giá trị nhập" đã netting từ trước.
- Nếu TỔNG Số lượng nhập của mã hàng đó = 0 (hiếm — vd netting trả lại
  ra đúng 0) — "Giá vốn hàng nhập" hiện trống ("—"), không chia cho 0.
- Dòng "Tổng" cuối bảng CŨNG KHÔNG hiện số ở cột này — cộng dồn "giá vốn
  hàng nhập bình quân" của NHIỀU mã hàng KHÁC NHAU cũng vô nghĩa như
  "Giá nhập".
- Tính qua 1 câu SQL `SUM()...GROUP BY` RIÊNG trên TOÀN BỘ dữ liệu khớp
  bộ lọc (không phụ thuộc trang/giới hạn hiển thị đang xem trên web) —
  xem `lib/reportEngine.js:fetchGroupedWeightedAverage()`.

**Giải thích kỹ thuật (vì sao KHÔNG dùng các cột "giá vốn" khác)** — dự
án đã có 1 lần điều tra riêng ("giá vốn dsmart.md") xác nhận các cột
`COSTPRICE`/`STK_INFO.AVERIMPPR`/`SKU_DEF.PREFPR` trong DSMART đều KHÔNG
đáng tin cho mục đích "giá vốn" (ra số ≈ giá BÁN LẺ, không phải giá đã
trả NCC lúc nhập) — nên CẢ 2 cột "Giá nhập"/"Giá vốn hàng nhập" ở báo
cáo NÀY **KHÔNG dùng bất kỳ cột nào trong số đó**, mà tính trực tiếp từ
chính 2 cột Số lượng/Giá trị nhập đã có sẵn của ĐÚNG giao dịch — luôn
đáng tin vì không qua nguồn nào khác đã biết là sai.

**Đơn đã huỷ (bản 14.93)**: phiếu nhập, phiếu trả đã huỷ trên DSMART thì không tính, kể cả huỷ sau khi đã lên báo cáo. Huỷ trong hôm nay hoặc hôm qua thì hết trên báo cáo sau khoảng 15 đến 30 phút, ngày
cũ hơn trong tháng thì trễ nhất sáng hôm sau. Chi tiết: `hướng_dẫn_báo_cáo.md` mục 16.3.

## 2. Nguồn dữ liệu

Domain `nhaphang_sku_nganhhang`, VIEW MỚI `dbo.V_HCRC_NHAPHANG_SKU_NGANHHANG`
trên CSDL `DSMART16` — xem đầy đủ chú thích nguồn từng cột tại:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Nhập hàng theo Mã hàng-Ngành hàng (DSMART16 trung tâm).sql`

Mã NCC ƯU TIÊN lấy TRỰC TIẾP từ `STRANS.SUPP_ID` trên CHÍNH dòng giao
dịch nhập (mỗi dòng NHẬP THƯỜNG tự mang đúng NCC của chính lần nhập đó).

**Mã NCC/Tên NCC ở dòng mã `317` ("nhập khuyến mại giá 0 đồng") — bản
14.20** (theo yêu cầu người dùng 17/12/2026, phát hiện lỗi thật — xem
file Excel thật cho thấy dòng mã 317 trống cả Mã NCC/Tên NCC, trong khi
dòng mã 133/333 cùng mã hàng đó ở ngay bên cạnh vẫn có NCC bình thường):
XÁC NHẬN qua SQL thật — DSMART **KHÔNG ghi `SUPP_ID`** cho giao dịch loại
này (không phải lỗi VIEW/code cố tình loại trừ). SỬA: fallback sang NCC
của **lần nhập BÌNH THƯỜNG (133/333) GẦN NHẤT TÍNH ĐẾN NGÀY ĐÓ** của
ĐÚNG mã hàng + ĐÚNG kho (qua `OUTER APPLY`, CHỈ áp dụng khi dòng gốc THỰC
SỰ thiếu `SUPP_ID`) — đây là **NCC SUY ĐOÁN**, không phải NCC thật của
chính giao dịch khuyến mại đó (DSMART không lưu); nếu mã hàng CHƯA TỪNG
nhập 133/333 tại đúng kho đó TRƯỚC ngày phát sinh 317, cột vẫn hiện
TRỐNG — KHÔNG PHẢI lỗi, không có gì để suy đoán từ.

**Giới hạn tìm kiếm: CHỈ tìm trong vòng 2 NĂM (730 ngày) trước ngày phát
sinh dòng 317** (mốc cụ thể, phát hiện qua review độc lập — cần ghi rõ ở
đây thay vì chỉ trong comment SQL, theo đúng quy định CLAUDE.md "viết rõ
mọi ngưỡng cụ thể") — nếu lần nhập 133/333 GẦN NHẤT của mã hàng đó tại
đúng kho đó CŨ HƠN 2 năm so với ngày phát sinh 317, cột Mã NCC/Tên NCC
vẫn hiện TRỐNG dù trên lý thuyết DSMART có dữ liệu 133/333 cũ hơn — đây
là giới hạn CỐ Ý (tránh quét toàn bộ lịch sử STRANS nhiều năm cho mỗi
dòng, gây chậm/timeout như các báo cáo "theo mã hàng" khác đã từng gặp),
không phải lỗi.

`SUPP_ID` vẫn có thể NULL ở vài dòng khác (LEFT JOIN `SUPPLIER`) — vẫn
giữ lại dòng đó, không loại bỏ.

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy file `.sql` ở mục 2 trên CSDL `DSMART16` — kiểm tra ngay bằng 3 câu `SELECT` cuối file (tốc độ + đối chiếu TỔNG khớp với VIEW gốc + 1 mã hàng nhập từ nhiều NCC) | DBA |
| 2 | Chạy `node etl/scripts/seedNhapHangSkuNganhHangSync.js` (thư mục `etl/`) — tạo job đồng bộ domain `nhaphang_sku_nganhhang`, tái dùng Nguồn dữ liệu "DSMART16 - Live" đã có | Admin etl-admin / IT-Dev |
| 3 | Chờ job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ → xem "Lần chạy gần nhất") | IT/Dev |
| 4 | Chạy `node rp-server/scripts/seedNhapHangSkuNganhHangReport.js [menuCode]` (thư mục `rp-server/`) — tạo báo cáo `bc-nhap-hang-sku-nganhhang` trong danh mục; mặc định đặt ở menu `reports-mua-hang` ("Báo cáo Mua hàng") | Admin rp-user / IT-Dev |
| 5 | Vào Hệ thống → Phân quyền, gán quyền xem `bc-nhap-hang-sku-nganhhang` cho đúng vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin | Admin rp-user |

**Bản 11.73** (theo yêu cầu người dùng — "cho tôi thêm dòng tổng tiền ở
bên dưới", áp dụng cả web/Excel/PDF) — thêm `DefinitionJson.showGrandTotal:
{ sumColumns: ['soLuongNhap','giaTriNhap'], labelColumn: 'tenHang', label:
'Tổng' }` — 1 dòng "Tổng" cuối bảng, cộng SL nhập + Giá trị nhập qua TOÀN
BỘ dòng khớp bộ lọc (không chỉ 200 dòng đang xem trên web — tính riêng
qua SQL `SUM()`, xem `lib/reportEngine.js:fetchGrandTotal()`). Cơ chế
chung `showGrandTotal` (`lib/reportRunner.js`) áp dụng được cho BẤT KỲ
báo cáo `SourceType='directDb'` nào khác cần dòng Tổng tương tự — chỉ cần
thêm field này vào `DefinitionJson`, không cần sửa code.

**Bản 11.74** (SỬA LỖI THẬT, theo báo cáo người dùng — "nghiệp vụ báo bị
lệch số", xem VERSION.md mục 11.74 cho đầy đủ) — VIEW nguồn mở rộng
`TRANS_CODE` từ chỉ `333` sang CẢ `133`/`333` — thêm cột "Kênh mua" + bộ
lọc "Kênh mua" (lọc thật qua `LoaiGiaoDich` — ý nghĩa đầy đủ xem mục
1.1) + dòng ghi chú trên đầu báo cáo. ⚠️ **`MaThucThe` (khoá chính) ĐỔI
CÔNG THỨC** (thêm `TRANS_CODE`) — dữ liệu CŨ đã đồng bộ trước bản này có
khoá KHÁC hẳn, **PHẢI resync lại TOÀN BỘ domain `nhaphang_sku_nganhhang`**
sau khi triển khai, không chỉ chạy lại VIEW/job là đủ.

**Bản 11.88** (theo yêu cầu người dùng, 02/12/2026 — nguyên văn: "Hai báo
cáo này bộ lọc bạn thêm cac giao dịch 114,115,314,315 và tổng giá trị bạn
lấy hai giao dịch (133+333) - (114,115,314,315) nếu tôi chọn hết các
giao dịch này nhé...") — bộ lọc "Kênh mua" THÊM 4 mã "trả lại" (xác nhận
qua AskUserQuestion với người dùng — `315` trùng đúng mã RV_ORDER đã xác
nhận ở "bc-check-lech-thue-rvorder.md"). VIEW nguồn MỞ RỘNG `WHERE` sang
cả 6 mã + ĐỔI DẤU ÂM cho "SL nhập"/"Giá trị nhập" của 4 mã trả lại, để
dòng "Tổng" (cơ chế `SUM()` thuần có sẵn) tự netting đúng — xem công
thức đầy đủ (bằng lời) ở mục 1.1.

⚠️ **ẢNH HƯỞNG RESYNC**: dữ liệu LỊCH SỬ đã đồng bộ trước bản 11.88 sẽ
KHÔNG tự có 4 mã trả lại mới (watermark chỉ quét TIẾN) — PHẢI chạy
`node etl/scripts/resyncNhapHangSkuNganhHangLive.js --confirm` (script
ĐÃ CÓ SẴN từ bản 11.74, dùng lại NGUYÊN VẸN, chỉ domain Live — vài phút)
sau khi triển khai VIEW mới.

## 4. Cách kiểm tra sau khi triển khai xong

Mở báo cáo "Báo cáo nhập hàng theo ngành hàng - theo mã hàng" (menu "Báo
cáo Mua hàng") — phải thấy đủ cột (Mã kho, Mã hàng, Tên hàng, Ngành
hàng, Mã NCC, Tên NCC, **Kênh mua**, SL nhập, Giá trị nhập), có số liệu
(không rỗng toàn bộ), VÀ 1 dòng "Tổng" ở cuối bảng (web/Excel/PDF) cộng
đúng SL nhập/Giá trị nhập của TOÀN BỘ dòng đang lọc. Lọc "Kênh mua" =
"Mua riêng (133)" — phải CHỈ còn các dòng mã 133.

**Đối chiếu tổng với báo cáo gốc** "Báo cáo nhập hàng theo ngành hàng"
(`bc-nhap-hang-nganhhang`) — chọn ĐÚNG 1 ngày, cộng TẤT CẢ dòng "Giá trị
nhập" của báo cáo MỚI này PHẢI khớp TUYỆT ĐỐI tổng "Thực nhập" của báo
cáo gốc cho CÙNG ngày đó (cùng 1 nguồn `STRANS`/`TRANS_CODE='333'`, chỉ
khác mức độ gộp — lệch số nghĩa là có lỗi).

**Kiểm tra bộ lọc**: gõ/dán nhiều mã vào ô "Mã hàng" hoặc "Mã NCC" (thử
copy 1 danh sách mã từ Excel, dán thẳng vào ô tìm kiếm) — phải tự tách
đúng từng mã và lọc đúng CHỈ những dòng khớp 1 trong các mã đã dán, đúng
hành vi `SearchableSelect.jsx` đã dùng ở các báo cáo "Đơn đặt hàng".

**LỖI THẬT đã gặp (bản 12.2)**: dán mã hàng copy từ cột "Mã hàng" của
chính báo cáo này (hoặc từ Excel/hệ thống khác, đều là `MaHangHienThi`/
SKU_CODE) KHÔNG khớp được gì — nguyên nhân: dropdown trước đó chỉ so
khớp theo `SKU_ID` nội bộ (khác hẳn mã hiển thị). Đã sửa (thêm
`labelField: 'MaHangHienThi'` ở `MA_HANG_FILTER`, xem
`seedNhapHangSkuNganhHangReport.js`) — dán ĐÚNG mã lấy từ cột "Mã hàng"
của báo cáo (KHÔNG phải mã SKU_ID nội bộ) để kiểm tra lại.

Lọc theo "Siêu thị" (chọn theo tên thật trong dropdown) — kết quả CHỈ
còn đúng Mã kho (STK_ID) tương ứng với siêu thị đã chọn.

**Kiểm tra bản 11.88 (netting trả lại)**: bộ lọc "Kênh mua" chọn ĐỦ cả 6
mã (133/333/114/115/314/315) — dòng "Tổng" ở cuối bảng PHẢI = tổng
"Giá trị nhập" của báo cáo gốc "Nhập hàng theo ngành hàng" cho CÙNG ngày
(VIEW gốc đã trừ sẵn — xem bản 11.88 ở "báo cáo doanh thu-nhập hàng theo
ngành hàng.md"). Lọc RIÊNG mã "114" (hoặc 115/314/315) — cột "Giá trị
nhập"/"SL nhập" PHẢI hiện số ÂM ở MỌI dòng.

**Bản 11.89** (theo yêu cầu người dùng — "phải cho tôi một cột trạng
thái giao dịch... để tôi biết cái nào là cái trả lại") — THÊM cột MỚI
"Trạng thái giao dịch" (ý nghĩa đầy đủ xem mục 1.1). Kiểm tra: lọc "Kênh
mua" chọn cả 2 mã trả lại mua riêng (114/115) — cột "Trạng thái giao
dịch" PHẢI hiện "Trả lại" ở MỌI dòng.

**Bản 14.11** (theo yêu cầu người dùng, 17/12/2026 — nguyên văn: "cho
thêm giao dịch 317 là lấy các mã hàng có giá khuyến mại 0 đồng nên bạn
phải cho vào để báo cáo nhập hàng chính xác hơn", và "cột giá vốn lấy từ
dsmart") — VIEW nguồn MỞ RỘNG thêm mã `317` (cộng dương như 133/333,
không có mã trả lại riêng — ý nghĩa đầy đủ xem mục 1.1) + THÊM cột MỚI
"Giá vốn" (= Giá trị nhập / Số lượng nhập của đúng dòng đó — ý nghĩa đầy
đủ xem mục 1.2).

⚠️ **ẢNH HƯỞNG RESYNC**: `317` là mã MỚI THÊM vào `WHERE` của VIEW —
dữ liệu LỊCH SỬ đã đồng bộ trước bản 14.11 sẽ KHÔNG tự có dòng `317` này
(watermark chỉ quét TIẾN) — **PHẢI chạy**
`node etl/scripts/resyncNhapHangSkuNganhHangLive.js --confirm` (script
ĐÃ CÓ SẴN từ bản 11.74, dùng lại NGUYÊN VẸN, chỉ domain Live — vài phút)
sau khi triển khai VIEW mới. Cột "Giá nhập" KHÔNG cần resync riêng — VIEW
tự tính lại cho MỌI dòng (kể cả dòng cũ) ngay khi `etl/scripts/seedNhapHangSkuNganhHangSync.js`
chạy lại (đã thêm `GiaVonDonVi` vào `measureColumns`).

**Bản 14.19** (theo yêu cầu người dùng, 17/12/2026, phát hiện SAI THUẬT
NGỮ qua file Excel thật — xem mục 1.2 đầy đủ) — ĐỔI TÊN cột "Giá vốn"
→ "Giá nhập" (giữ nguyên công thức), THÊM cột MỚI "Giá vốn hàng nhập" =
bình quân gia quyền SUM(Giá trị nhập)/SUM(Số lượng nhập) gộp theo Mã
hàng (tên gọi "... HÀNG NHẬP" theo yêu cầu người dùng ngay sau khi merge
— để KHÔNG hiểu nhầm với "giá vốn" toàn hệ thống có tính cả tồn kho, xem
mục 1.2), tính qua `DefinitionJson.groupedWeightedAverageColumn` (MỚI,
cơ chế dùng chung — xem `lib/reportEngine.js:fetchGroupedWeightedAverage()`
+ `lib/reportRunner.js:runDefinition()`). **KHÔNG đổi schema CSDL, KHÔNG
cần resync** — chỉ cần `node rp-server/scripts/seedNhapHangSkuNganhHangReport.js`
chạy lại (ghi đè `DefinitionJson` mới vào `app.ReportCatalog`) sau khi
deploy code, xem mục 3 bước 4.

**Bản 14.20** (theo yêu cầu người dùng, 17/12/2026, phát hiện lỗi thật
qua ảnh chụp thật — "sao hàng khuyến mại bạn ko cho tên nhà cung cấp
vào... đây có phải chủ ý của bạn ko?" — xem mục 2 đầy đủ) — VIEW nguồn
THÊM `OUTER APPLY` suy đoán Mã NCC/Tên NCC cho dòng mã `317` khi dòng
gốc thiếu `SUPP_ID` thật. **KHÔNG đổi schema CSDL** — NHƯNG **CÓ đổi 1
file code** `lib/supplierLookup.js` (phát hiện qua review độc lập —
hàm "Tra Mã NCC/Tên NCC THẬT" dùng chung cho Forecast Post/Cảnh báo tồn
kho/Truy xuất hàng hoá PHẢI loại trừ NCC suy đoán mới này, không coi nó
là NCC xác nhận) — **PHẢI `pm2 restart hcrc-rp-server`** sau khi `git
pull`, không chỉ sửa VIEW là đủ (xem mục 3 bước đầy đủ).

⚠️ **ẢNH HƯỞNG RESYNC (CHỈ CẦN NẾU MUỐN BACKFILL DỮ LIỆU CŨ)**: job đồng
bộ chỉ quét TIẾN theo watermark — dòng `317` của các ngày ĐÃ đồng bộ
trước bản 14.20 sẽ KHÔNG tự có NCC mới này; ngày MỚI (từ lúc deploy VIEW
trở đi) tự động có ngay. Nếu cần NCC cho dữ liệu 317 cũ, chạy
`node etl/scripts/resyncNhapHangSkuNganhHangLive.js --confirm` (script
ĐÃ CÓ SẴN từ bản 11.74, chỉ domain Live — vài phút).

⚠️ **CẢNH BÁO QUAN TRỌNG (phát hiện qua review độc lập, bản 14.20) —
script resync trên KHÔNG CHỈ ảnh hưởng báo cáo này**: domain
`nhaphang_sku_nganhhang` là domain DÙNG CHUNG — script XOÁ TOÀN BỘ dữ
liệu domain này rồi đặt lại watermark về EPOCH để quét lại từ đầu (đúng
cơ chế resync watermark chung, xem mục "Bất kỳ thao tác nào ảnh hưởng dữ
liệu LỊCH SỬ..." ở `CLAUDE.md`). Trong lúc quét lại (vài phút), Mã
NCC/Tên NCC đọc qua hàm dùng chung `supplierLookup.js` sẽ TẠM TRỐNG
không chỉ ở báo cáo "Nhập hàng theo Mã hàng-Ngành hàng", mà CẢ Ở 3 BÁO
CÁO KHÁC đang dùng CHUNG hàm này: **Forecast Post** (Mã/Tên NCC ở sheet
"Ma hang"/"Chi tiết theo siêu thị"), **Cảnh báo tồn kho**
(`stockAlertRunner.js`), và **Truy xuất hàng hoá**
(`truyXuatHangHoaRunner.js`). Nên chạy NGOÀI GIỜ CAO ĐIỂM và báo trước
cho người xem 3 báo cáo đó, không chạy tuỳ ý như 1 bước deploy thường.

## 5. Dành cho người xem báo cáo — "Kênh mua"/"Giá nhập"/"Giá vốn hàng nhập" hiểu thế nào?

- Thấy mã hàng với **"Kênh mua" = "Nhập khuyến mại giá 0 đồng (317)"** và
  **"Giá nhập" = 0** — đây là ĐÚNG, không phải báo cáo lỗi: đây là hàng
  NCC tặng kèm/khuyến mại, nhập về KHÔNG mất tiền, nên Số lượng nhập vẫn
  có số thật (biết đã nhập về bao nhiêu), nhưng Giá trị nhập/Giá nhập đúng
  bản chất = 0.
- Dòng "Tổng" không hiện số ở cột "Giá nhập"/"Giá vốn hàng nhập" — đây
  cũng là ĐÚNG, không phải thiếu sót: 2 cột này đều là đơn giá/bình quân
  riêng theo TỪNG mã hàng, cộng dồn qua nhiều mã hàng khác nhau không có
  ý nghĩa gì.
- **"Giá nhập" khác nhau giữa các dòng CÙNG 1 mã hàng, "Giá vốn hàng
  nhập" GIỐNG NHAU ở mọi dòng của mã đó** — đây là ĐÚNG THIẾT KẾ: "Giá
  nhập" là đơn giá của ĐÚNG lần nhập đó (có thể khác nhau theo ngày/NCC/
  siêu thị), còn "Giá vốn hàng nhập" là 1 con số bình quân DUY NHẤT cho
  cả mã hàng, tính gộp TẤT CẢ các lần nhập của mã đó đang hiện trong kết
  quả báo cáo (ĐÚNG phạm vi bộ lọc đang áp dụng).
- **"Giá vốn hàng nhập" KHÁC "giá vốn" của toàn hệ thống** — cột này CHỈ
  gộp Σ các lần NHẬP (mua vào) trong báo cáo, KHÔNG cộng thêm tồn kho
  ĐẦU KỲ như công thức "giá vốn bình quân gia quyền" đầy đủ (xem mục
  1.2) — không dùng để đối chiếu với cột "giá vốn"/"lãi gộp" ở các báo
  cáo doanh thu khác (nguồn khác, công thức khác).
- Thấy mã hàng với **"Kênh mua" = "Nhập khuyến mại giá 0 đồng (317)"** có
  Mã NCC/Tên NCC — đây là NCC **SUY ĐOÁN** (lần nhập 133/333 gần nhất
  tính đến ngày đó, xem mục 2) — KHÔNG PHẢI NCC thật của chính giao dịch
  khuyến mại đó (DSMART không ghi). Nếu CÒN để trống — mã hàng đó CHƯA
  TỪNG nhập 133/333 tại đúng kho đó trước ngày phát sinh 317 — KHÔNG
  PHẢI lỗi, không có gì để suy đoán từ.
