# Báo cáo `bc-truy-xuat-hang-hoa` — "Báo cáo truy xuất hàng hoá"

Tài liệu triển khai riêng cho ĐÚNG 1 báo cáo này — dành cho team IT/DBA thực
hiện từng bước. Không cần đọc `hướng_dẫn_báo_cáo.md` (tài liệu tổng, giải
thích khung kiến trúc chung) để làm báo cáo này, trừ khi cần tra cứu sâu hơn
về cách hệ thống hoạt động.

## 1. Báo cáo này làm gì

Tài khoản chỉ được cấp vài siêu thị thì chỉ thấy bill và khách mua ở các siêu thị đó (bản 14.97, `hướng_dẫn_báo_cáo.md` mục 16.5).

**Theo yêu cầu người dùng 17/12/2026** (phòng Marketing) — với 1 danh sách
Mã hàng MKT tự khai (xem mục "Mã hàng cần theo dõi" bên dưới), truy ngược
lại TỪNG BILL đã bán lẻ đúng Mã hàng đó: mua ở siêu thị nào, giá trị từng
bill, khách hàng nào (nếu có Thẻ/App), Ngành hàng nào, Nhà cung cấp (NCC)
nào.

**3 sheet** (chọn qua ô "Chọn sheet"):

1. **"Mã hàng theo dõi"** — danh sách TOÀN BỘ Mã hàng đang có trong
   watchlist (bất kể dải ngày đang lọc — sheet này KHÔNG đọc bộ lọc
   "Khoảng ngày truy xuất"), mỗi dòng 1 Mã hàng: **STT / Mã hàng / Tên hàng
   / Mã NCC / Tên NCC / Ghi chú / Ngày thêm vào danh sách**.
   - **Tên hàng** = tra TỰ ĐỘNG từ dòng GẦN NHẤT (ngày mới nhất) của chính
     dữ liệu bill-level domain `truy_xuat_hang_hoa` cho đúng Mã hàng đó —
     **KHÔNG lưu sẵn trong watchlist** (tránh 2 nguồn sự thật lệch nhau,
     đúng tinh thần đã áp dụng cho cột NCC ở Forecast Post bản 14.15).
     Mã hàng VỪA thêm vào watchlist, CHƯA từng có bill nào đồng bộ xong →
     cột này để **TRỐNG** (không phải lỗi — chỉ là chưa có dữ liệu để
     tra, xem mục 4 bước 2).
   - **Mã NCC/Tên NCC** = tra từ domain `nhaphang_sku_nganhhang` (ĐÃ dùng
     cho Forecast Post/bc-canh-bao-ton, xem `lib/supplierLookup.js`) —
     cùng cách lấy NCC đã dùng cho 2 báo cáo đó, **lookback 730 ngày**.
     Domain này chỉ có từ ngày hệ thống bắt đầu đồng bộ, nên mã nhập trước đó
     tra tiếp phiếu nhập cũ (mã giao dịch 133, 333) ở domain `don_dat_hang`,
     lấy phiếu gần nhất (bản 16.0). Mã không có phiếu nhập nào trong 730 ngày
     gần nhất → để TRỐNG.
2. **"Chi tiết truy xuất"** — 1 dòng/(bill, Mã hàng) trong khoảng ngày
   đang lọc ở ô "Khoảng ngày truy xuất" (**bỏ trống mặc định HÔM NAY** —
   KHÁC quy ước "bỏ trống = không lọc, hiện mọi dữ liệu" của báo cáo
   `directDb` thường, vì đây là dữ liệu BILL-LEVEL không giới hạn độ lớn
   theo thời gian nếu để trống thật sự lấy TOÀN BỘ lịch sử): **STT / Ngày
   / Mã hàng / Tên hàng / Mã ngành hàng / Tên ngành hàng / Mã NCC / Tên
   NCC / Mã điểm / Siêu thị / Số bill / Loại giao dịch / Mã thẻ / Mã khách
   hàng / Tên khách hàng / Số điện thoại / Loại khách hàng / Số lượng /
   Giá trị**.
   - **Phạm vi giao dịch**: CHỈ **bán lẻ** (`TRANS_CODE` 221/222) — theo
     xác nhận người dùng "chỉ bán lẻ" — KHÔNG lấy bán buôn (211/212).
   - **LOẠI TRỪ Kho**: theo đúng quy định CLAUDE.md ("Mọi báo cáo TRỪ Báo
     cáo tổng hợp doanh thu siêu thị PHẢI LOẠI TRỪ Kho") — bất kỳ dòng nào
     có `STK_ID` thuộc 1 mã Điểm `etl.DiemStkMapping.LoaiChuoi = 'KHO'`
     đều bị loại khỏi CẢ Sheet 2 lẫn Sheet 3 (lọc VÔ ĐIỀU KIỆN ở tầng
     ứng dụng, không phụ thuộc giả định "Kho không phát sinh bán lẻ").
   - **Điều kiện lấy dòng**: CÓ phát sinh giao dịch (bất kỳ Số lượng nào,
     kể cả rất nhỏ) là lấy — **KHÔNG CÓ sàn giá trị/số lượng tối thiểu**
     nào cả (theo đúng yêu cầu người dùng "ko cần tiêu chí trí và SL, cứ
     có phát sinh giao dịch là lấy" — an toàn vì phạm vi đã được bù lại
     bằng danh sách Mã hàng HẸP, có chủ đích ở watchlist, không phải vì
     VIEW nguồn tự giới hạn).
   - **"Loại giao dịch"**: `TRANS_CODE = '221'` → **"Bán lẻ"**;
     `TRANS_CODE = '222'` → **"Trả hàng bán lẻ"**.
   - **"Số lượng"** = `QTY` của bill đó — **ÂM** khi "Loại giao dịch" =
     "Trả hàng bán lẻ" (222).
   - **"Giá trị"** = `AMOUNT + SURPLUS` của bill đó (**CHƯA GỒM VAT** —
     cùng quy ước "GiaTriDonHang" đã dùng ở báo cáo "Đơn hàng SKU giá trị
     cao"/B2B trong lẻ, KHÁC quy ước "DoanhSo" GỒM VAT của báo cáo "Khách
     hàng giao dịch" — chọn quy ước đơn giản hơn vì đây là báo cáo truy
     xuất/đối chiếu bill, không phải báo cáo tài chính) — **ÂM** khi "Loại
     giao dịch" = "Trả hàng bán lẻ" (222).
   - **"Loại khách hàng"**: nếu dòng KHÔNG có Mã thẻ (`CardId` rỗng — bán
     hàng không quẹt thẻ) → **"Khách vãng lai"**. Nếu CÓ Mã thẻ: tra tiếp
     domain `the_su_dung_app` (đã dùng cho "Chân dung khách hàng") — ĐÃ
     từng dùng App → **"Khách lẻ — App"**; CHƯA từng dùng App (hoặc không
     tra được) → **"Khách lẻ — Thẻ"**.
   - **Mã khách hàng/Tên khách hàng/Số điện thoại**: tra từ domain
     `the_khach_hang` (đã dùng cho "Chân dung khách hàng") theo đúng Mã
     thẻ của dòng đó. Không tra được (thẻ mới chưa kịp đồng bộ snapshot
     tuần, hoặc không có Mã thẻ) → để TRỐNG (KHÔNG suy đoán/bịa tên).
   - **An toàn SQL**: chặn tối đa **500.000 dòng/lượt** (`SAFETY_CAP`,
     lấy 500.000 dòng MỚI NHẤT nếu vượt — hiện cảnh báo rõ trên báo cáo)
     — tránh 1 Mã hàng cực phổ biến + dải ngày quá rộng kéo về hàng triệu
     dòng làm tràn bộ nhớ. Thu hẹp dải ngày nếu gặp cảnh báo này.
3. **"Top khách theo mã hàng"** — gộp dữ liệu Sheet 2 (CÙNG dải ngày đang
   lọc) theo **(Mã hàng, Mã thẻ)**, **LOẠI** dòng không có Mã thẻ (khách
   vãng lai — không nhận diện được để xếp "mua nhiều"): **STT / Mã hàng /
   Tên hàng / Mã ngành hàng / Tên ngành hàng / Mã NCC / Tên NCC / Mã thẻ /
   Mã khách hàng / Tên khách hàng / Số điện thoại / Loại khách hàng / Số
   bill / Số lượng / Giá trị**.
   - **Sắp xếp**: theo **Mã hàng TĂNG dần**, rồi trong ĐÚNG mỗi Mã hàng,
     theo **Giá trị GIẢM dần** (xác nhận người dùng — "sắp xếp từ trên cao
     xuống thấp theo doanh thu từng mã hàng").
   - **KHÔNG cộng dồn nhiều Mã hàng cho 1 khách hàng** (xác nhận người
     dùng rõ ràng — "không cộng dồn nhiều mã cho 1 khách hàng... nếu vậy
     sẽ ko ra được ngành hàng, mã ncc và tên ncc") — 1 khách mua NHIỀU Mã
     hàng trong watchlist sẽ xuất hiện ở NHIỀU dòng RIÊNG, mỗi dòng đúng
     1 Mã hàng, KHÔNG gộp lại thành 1 dòng duy nhất.
   - **"Số bill"** = số BILL (`SoBill`, tức `TRANS_NUM`) KHÁC NHAU của
     đúng (Mã hàng, Mã thẻ) đó trong dải ngày — KHÔNG phải tổng số dòng.
   - **"Số lượng"/"Giá trị"** = CỘNG DỒN đúng (Mã hàng, Mã thẻ) đó, dùng
     ĐÚNG công thức Số lượng/Giá trị đã nêu ở Sheet 2 (gồm cả dấu ÂM của
     dòng trả hàng, nếu có).

**Bộ lọc "Mã hàng"/"Mã nhà cung cấp"** (bản 14.23, theo yêu cầu người dùng
18/12/2026 — "thêm bộ lọc mã hàng, mã nhà cung cấp cho phép copy paste
nhiều mã hoặc chọn nhiều mã") — ÁP DỤNG CẢ 3 SHEET, bỏ trống = không lọc
(giữ nguyên hành vi cũ):
- **"Mã hàng"** — dropdown đọc THẲNG watchlist (KHÔNG đọc domain bill-level
  `truy_xuat_hang_hoa` — mã hàng MỚI thêm, CHƯA có bill nào đồng bộ, vẫn
  PHẢI hiện trong danh sách lựa chọn). Hỗ trợ dán cả danh sách mã (nhiều mã
  cách nhau bằng dấu phẩy/xuống dòng) hoặc tích chọn từng mã.
- **"Mã nhà cung cấp"** — dropdown CHỈ liệt kê NCC của ĐÚNG các Mã hàng
  đang có trong watchlist (KHÔNG liệt kê TOÀN BỘ NCC công ty — tránh danh
  sách dài vô ích, không liên quan tới phạm vi hẹp của báo cáo này).
- Lọc "Mã NCC" diễn ra SAU khi đã JOIN dữ liệu (NCC chỉ có được sau bước
  tra `lib/supplierLookup.js`, không có sẵn ở dữ liệu bill-level thô) —
  cảnh báo "vượt quá 500.000 dòng" (SAFETY_CAP) ở Sheet 2 xét số dòng
  TRƯỚC khi lọc Mã NCC (nên vẫn hiện đúng dù sau khi lọc Mã NCC số dòng
  hiển thị ít hơn nhiều) — **LƯU Ý**: con số này đã bị loại Kho (xem mục
  "LOẠI TRỪ Kho" ở trên) nên KHÔNG hẳn là số dòng SQL thô thật sự quét
  được — nếu phần lớn dòng bị cắt ở SAFETY_CAP lại là Kho, cảnh báo có
  thể KHÔNG hiện dù SQL thật đã bị cắt (hạn chế đã biết, có từ trước bản
  14.23, chưa sửa).

**Báo cáo chứa dữ liệu khách hàng cá nhân** (Mã thẻ/Mã khách hàng/Tên/Số
điện thoại ở Sheet 2, 3) — mặc định **KHÔNG ai xem được, kể cả admin**
(giống "Chân dung khách hàng"/"Báo cáo thẻ khách hàng") — admin PHẢI tự
cấp quyền đúng người cần qua "Hệ thống → Phân quyền" (xem mục 3 bước
cuối). Đồng thời domain `truy_xuat_hang_hoa` được chặn HOÀN TOÀN khỏi
"Hỏi đáp AI" (xem `PII_EXCLUDED_DOMAINS` ở `rp-server/lib/aiReportKnowledge.js`)
— AI KHÔNG BAO GIỜ đọc được dữ liệu domain này, dù admin lỡ cấp quyền
"Báo cáo tự do" cho domain này vì mục đích khác.

### Mã hàng cần theo dõi (nhập ở etl-admin, dành cho người KHÔNG biết code)

Vào etl-admin → menu "Truy xuất hàng hoá — Mã hàng theo dõi" — tải file
mẫu, điền cột **"Mã hàng"** (bắt buộc) + **"Ghi chú"** (tuỳ chọn, vd lý do
theo dõi mã này), tải lên. **KHÔNG cần điền Tên hàng/NCC** — hệ thống tự
tra khi chạy báo cáo (xem mục 1). Watchlist RỖNG → CẢ 3 sheet báo cáo đều
rỗng (job đồng bộ cũng tự bỏ qua, không quét gì, xem mục 2).

**Vì sao sheet "Chi tiết truy xuất" và "Top khách theo mã hàng" trống dù mã có bán?** Mã vừa thêm phải chờ hệ thống lấy bill cũ về. Các báo cáo doanh
thu theo mã hàng có số nhiều năm nhưng chỉ lưu tổng bán theo ngày và siêu thị; báo cáo này cần từng bill, từng thẻ, nên chỉ lấy cho đúng các mã trong
danh sách theo dõi.

- Nhập file có mã mới là hệ thống TỰ lấy lại toàn bộ bill cũ, từ tháng cũ nhất có trong DSMART16_EOM, chạy một mạch tới hết (bản 16.1). Tuỳ số mã và số
  bill, có thể mất vài chục phút tới vài giờ. Đang lấy dở mà nhập thêm mã khác thì hệ thống tự lấy lại từ đầu cho đủ, không cần làm gì.
- Bill của 12 tháng gần nhất về trước, rồi lùi dần từng năm về năm cũ (bản 16.5). Trước bản 16.5 thì ngược lại, năm nay về sau cùng.
- Đang lấy dở mà gặp lỗi mạng hoặc DSMART trả lời quá chậm: tự chạy tiếp từ chỗ dở sau 5 phút, tối đa 6 lần liền; vẫn lỗi thì chờ tới 3 giờ sáng.
- Trong lúc chờ, báo cáo trên web có câu nhắc màu vàng (bản 16.1):
  - Mã nhập danh sách trong 3 ngày qua mà chưa có bill nào của các tháng đã qua: nêu số mã. Mã đó thật sự chưa từng bán thì câu nhắc vẫn hiện tới hết 3 ngày.
  - Các mã nhập cùng 1 lần mà bill cũ nhất đang có còn cách ngày bắt đầu xem hơn 14 ngày: nhắc bill mới có từ ngày nào, số trước ngày đó có thể còn thiếu.
  - Nhập lại file có mã đã theo dõi thì mã đó giữ nguyên "Ngày thêm vào danh sách" cũ, chỉ mã thêm mới mới tính 3 ngày (bản 16.5).
  - 2 câu trên chỉ hiện khi xem khoảng ngày có tháng đã qua, và từ bản 16.5 cũng ghi ngắn gọn trên tiêu đề file Excel, PDF.
  - Mã chưa có bill nào: chờ qua đêm mà vẫn còn thì mã đó chưa từng bán lẻ, hoặc job Lịch sử đang lỗi: xem trang "Log" ở etl-admin.
- Khởi động lại ETL giữa chừng không mất yêu cầu: sau khoảng 2 phút tự lấy tiếp từ chỗ đang dở (bản 16.5).
- Bản 16.0 trở về trước: mỗi đêm chỉ lấy được 1 năm và đếm từ năm 1970, nên phải khoảng 59 đêm mới có số của năm nay (sự cố 28/12/2026).
- `node etl/scripts/resyncTruyXuatHangHoaWatermark.js --confirm` chỉ dùng khi trang báo tự lấy lịch sử bị lỗi.

**Đơn đã huỷ (bản 14.93)**: bill đã huỷ trên DSMART thì không tính, kể cả huỷ sau khi đã lên báo cáo. Huỷ trong hôm nay hoặc hôm qua thì hết trên báo cáo sau khoảng 15 đến 30 phút, ngày
cũ hơn trong tháng thì trễ nhất sáng hôm sau. Chi tiết: `hướng_dẫn_báo_cáo.md` mục 16.3. Riêng báo cáo này chỉ tự bỏ được bill huỷ trong khoảng 7 ngày gần nhất
của tháng đang mở, vì chỉ đọc lại 7 ngày.

**Có số hôm nay (bản 14.97)**: job Live chạy 15 phút 1 lần và lấy cả bill của hôm nay, nên bill mới lên báo cáo sau tối đa khoảng 15 phút. Bản trước chỉ lấy tới hết
hôm qua, trong khi báo cáo mặc định xem hôm nay nên mở ra luôn trống. Job Lịch sử vẫn chỉ đọc các tháng đã đóng.

## 2. Nguồn dữ liệu

**VIEW MỚI** — xem SQL đầy đủ ở "deploy/VIEW DSMART16 (trung tâm)/Thiết
lập VIEW Truy xuất hàng hoá - Chi tiết bán lẻ (Script A+B, DSMART16 +
DSMART16_EOM).sql" — tạo `dbo.V_HCRC_TRUYXUAT_HANGHOA` trên CẢ 2 CSDL
(Script A = `DSMART16` Live, Script B = `DSMART16_EOM` Lịch sử, UNION ALL
động qua mọi bảng `STRANS_YYYYMM`/`STRANS_EOM`, mirror đúng cấu trúc VIEW
"Đơn hàng SKU giá trị cao"). Gộp theo `(STK_ID, SKU_ID, TRAN_DATE,
TRANS_NUM, CARD_ID)` — 1 dòng/(bill, Mã hàng, siêu thị) — lọc
`STATUS <> 'D'` và `TRANS_CODE IN ('221','222')`, JOIN `SKU_DEF` (lấy
`SKU_CODE`/`FULL_NAME_U`/`DEPT_ID`) + `LEFT JOIN DEPTLIST` (lấy
`DEPT_NAME_U`).

**`EntityCode` (= `MaThucThe`)** = `RTRIM(STK_ID) + '_' + RTRIM(SKU_ID) +
'_' + ngày + '_' + TRANS_NUM + '_' + RTRIM(CARD_ID)` — **PHẢI `RTRIM()`
cả STK_ID/SKU_ID/CARD_ID TRƯỚC KHI nối chuỗi** (STRANS lưu các cột này
dạng CHAR cố định độ dài, đệm khoảng trắng bên phải) — cùng lớp lỗi đã
gặp thật ở Top 200 Sale (bản 12.96) nếu bỏ sót bước này; VIEW này đã làm
đúng ngay từ đầu, không cần sửa gì thêm.

**Domain đồng bộ**: `truy_xuat_hang_hoa` (MỚI, custom connector — xem
`etl/sources/truyXuatHangHoa.js`). Vì `EntityCode` đã DUY NHẤT theo
(STK_ID, SKU_ID, ngày, TRANS_NUM, CardId) VÀ cả 2 job (Live + Lịch sử)
dùng CHUNG 1 `SourceSystem` (`'truyXuatHangHoa'`) → UNIQUE constraint của
`dwh.ReportFacts` (`SourceSystem, Domain, EntityCode, EventDate`) tự đảm
bảo **1 bill-line chỉ có ĐÚNG 1 dòng**, KHÔNG cần khử trùng theo
`SyncedAt` như domain `doanhthu_sku_nganhhang` (domain đó tổng hợp theo
ngày, không có khoá bill-level).

**Kiến trúc đồng bộ CÓ CHỦ ĐÍCH KHÁC mọi domain khác** — KHÔNG đồng bộ
TOÀN BỘ danh mục SKU liên tục (sẽ là MỌI giao dịch bán lẻ TOÀN HỆ THỐNG,
không giới hạn, quá lớn) — connector đọc `etl.TruyXuatHangHoaTargets`
(watchlist, MỚI — xem schema ở `etl-db/schema.sql`) TƯƠI MỚI mỗi lượt
chạy, lọc `WHERE SKU_ID IN (...)` ĐỘNG theo đúng danh sách admin đang
khai. Mỗi lượt quét lại `effectiveSince = since - 7 ngày` (MERGE idempotent,
AN TOÀN chạy lại) thay vì theo dõi watermark chính xác tới giây — đơn
giản hơn hẳn cơ chế 2 chế độ catch-up/live đã làm cho đồng bộ điểm khách
hàng (bản 14.16, báo cáo này KHÔNG cần độ chính xác tới giây như đối
soát điểm với đối tác ngoài). **`KeepHistory = 1` BẮT BUỘC** (xem comment
đầy đủ ở `etl/scripts/seedTruyXuatHangHoaSync.js`) — nếu để `0`, cơ chế
xoá-dòng-cũ-không-khớp-batch (`etl/lib/upsert.js`) sẽ XOÁ MẤT mọi bill cũ
hơn cửa sổ 7 ngày mỗi lần chạy, vì job này KHÔNG BAO GIỜ quét lại TOÀN BỘ
lịch sử trong 1 lượt chạy thường.

2 job: **"Truy xuất hàng hoá - Live (DSMART16)"** (15 phút/lần) và
**"Truy xuất hàng hoá - Lịch sử (DSMART16_EOM)"** (1 lần/đêm, 03:00) —
cùng dùng connector `truyXuatHangHoa`, chỉ khác `DataSourceId` ("DSMART16
- Live"/"DSMART16 - Lịch sử", TÁI SỬ DỤNG nguồn dữ liệu đã có sẵn trong
etl-admin, không tạo tài khoản SQL riêng). Từ bản 14.93, job Lịch sử chỉ đọc
các tháng đã đóng; tháng đang mở chỉ do job Live đọc, vì DSMART16_EOM có số
tháng đang mở nhưng thiếu. Từ bản 16.8, từ ngày 11 mỗi đêm job Lịch sử đọc lại
cả tháng vừa chốt sổ (trước là 7 ngày cuối) và bỏ bill đã huỷ không còn ở
DSMART16_EOM, sau khi vắng mặt 2 đêm liền.

- **Mã/Tên NCC**: domain `nhaphang_sku_nganhhang` (đã dùng cho Forecast
  Post/`bc-canh-bao-ton.md`) qua `lib/supplierLookup.js:fetchSupplierInfoByMaHang()`,
  không có thì tra domain `don_dat_hang` (phiếu nhập các tháng cũ).
- **Khách hàng (Mã KH/Tên/SĐT)**: domain `the_khach_hang` qua
  `lib/customerLookup.js:loadCustomerInfoByCardIds()`.
- **Đã dùng App chưa**: domain `the_su_dung_app` (Loyalty_SYNC) qua
  `lib/customerProfileCore.js:loadAppUsageFlagByCardIds()`.
- **Siêu thị**: `etl.DiemStkMapping` qua `lib/diemStkMapping.js:buildStkIdLookup()`.

Code: `rp-server/lib/truyXuatHangHoaRunner.js` (toàn bộ logic 3 sheet),
`rp-server/lib/truyXuatHangHoaTargets.js` (tra watchlist, cache 60s),
`rp-server/scripts/seedTruyXuatHangHoaReport.js` (đăng ký báo cáo),
`etl/sources/truyXuatHangHoa.js` (connector), `etl/lib/truyXuatHangHoaTargetsImport.js`
(import/export file mẫu), `etl/routes/admin/truyXuatHangHoaTargets.js` +
`etl-admin/src/pages/TruyXuatHangHoaTargetsPage.jsx` (trang quản lý
watchlist).

## 3. Các bước triển khai (ĐÚNG THỨ TỰ)

**CÓ đổi schema CSDL** — thêm bảng `etl.TruyXuatHangHoaTargets` (CSDL
`HCRC_ETL`) VÀ thêm giá trị `'truyXuatHangHoa'` vào CHECK constraint
`CK_ReportCatalog_SourceType` (CSDL `HCRC_RP`) — BẮT BUỘC chạy CẢ 2 file
schema TRƯỚC khi chạy script seed ở bước 4/5.

1. `git pull origin main`.
2. Chạy `etl-db/schema.sql` trên CSDL `HCRC_ETL` (an toàn chạy lại nhiều
   lần — chỉ tạo bảng còn thiếu).
3. Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` (an toàn chạy lại nhiều
   lần — chỉ thêm giá trị còn thiếu vào CHECK constraint).
4. Chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Truy xuất hàng
   hoá - Chi tiết bán lẻ (Script A+B, DSMART16 + DSMART16_EOM).sql" — cả
   Script A (trên `DSMART16`) VÀ Script B (trên `DSMART16_EOM`).
5. `cd etl && node scripts/seedTruyXuatHangHoaSync.js` — tạo 2 job đồng
   bộ (Live + Lịch sử).
6. `cd rp-server && node scripts/seedTruyXuatHangHoaReport.js` — tạo báo
   cáo `bc-truy-xuat-hang-hoa` vào menu "Báo cáo MKT" (đổi menu: truyền
   tham số, vd `node scripts/seedTruyXuatHangHoaReport.js reports-adhoc`).
7. `pm2 restart hcrc-etl hcrc-rp-server`.
8. Build lại `etl-admin` (`npm run build`) rồi deploy — trang MỚI "Truy
   xuất hàng hoá — Mã hàng theo dõi".
9. Vào etl-admin → "Vai trò" → gán quyền `truy-xuat-hang-hoa-targets` cho
   vai trò admin/IT phụ trách nhập watchlist (menu code MỚI, PHẢI gán thủ
   công — trang sẽ KHÔNG hiện checkbox phân quyền nếu bỏ qua bước này,
   đúng lỗi đã gặp ở `push-sale-campaigns`/`forecast-post-campaigns`
   trước đây).
10. Vào etl-admin → "Truy xuất hàng hoá — Mã hàng theo dõi" → tải lên
    danh sách Mã hàng cần theo dõi (xem mục 1) — BẮT BUỘC, báo cáo rỗng
    nếu bỏ qua bước này.
11. Vào rp-user → Hệ thống → Phân quyền, gán quyền xem báo cáo
    `bc-truy-xuat-hang-hoa` cho đúng vai trò cần dùng (phòng MKT) — mặc
    định KHÔNG ai xem được, kể cả admin.
12. Từ bản 14.22, bước 10 (tải lên watchlist LẦN ĐẦU) đã TỰ ĐỘNG kích
    hoạt quét lại lịch sử (xem mục 1) — chỉ cần chờ (vài chục phút tới vài
    giờ tuỳ khối lượng, bản 16.1 chạy một mạch tới hết). Nếu etl-admin báo lỗi tự động backfill (xem trang
    "Log"), chạy tay `node etl/scripts/resyncTruyXuatHangHoaWatermark.js
    --confirm` để khắc phục.

## 3b. ⚠️ SỬA LỖI bản 14.28 — thiếu GRANT khiến báo cáo RỖNG dù dữ liệu đã đúng

**Sự cố thật đã xảy ra trên production (18/12/2026)**: báo cáo hiện
"Không có dữ liệu" ở CẢ 3 sheet, 2 dropdown lọc "Mã hàng"/"Mã nhà cung
cấp" cũng rỗng ("Không có lựa chọn nào") — dù `etl.TruyXuatHangHoaTargets`
có đủ 165 mã hàng VÀ `dwh.ReportFacts` đã có hàng nghìn dòng dữ liệu
đúng. **Nguyên nhân**: `etl-db/grants.sql` (bước 2 ở trên) được viết KHI
bảng `etl.TruyXuatHangHoaTargets` CHƯA tồn tại — login `etl_diem_stk_reader`
(rp-server dùng để đọc watchlist) chưa từng được cấp quyền SELECT trên
bảng này. `loadTruyXuatHangHoaTargets()` (rp-server/lib/
truyXuatHangHoaTargets.js) nhận lỗi "SELECT permission was denied", bị
try/catch nuốt lỗi (cố ý, để 1 nguồn phụ không chặn đứng cả báo cáo), âm
thầm trả về watchlist RỖNG — vì vậy Sheet 2/3 (lọc theo watchlist) VÀ cả 2
dropdown đều rỗng, dù chính dữ liệu đó hoàn toàn đúng.

**Khắc phục** (chỉ cần chạy 1 lần, bất kỳ lúc nào, không ảnh hưởng gì
khác): chạy trên CSDL `HCRC_ETL` bằng tài khoản có quyền GRANT (vd `sa`/
`etl_admin`):

```sql
GRANT SELECT ON etl.TruyXuatHangHoaTargets TO etl_diem_stk_reader;
```

(file `etl-db/grants.sql` đã cập nhật dòng này từ bản 14.28 — nếu dựng
server MỚI hoàn toàn, chạy lại TOÀN BỘ `grants.sql` là đủ, không cần chạy
riêng câu trên).

**Sau khi chạy GRANT xong**: KHÔNG cần restart `hcrc-rp-server` (SQL Server
tự áp dụng quyền mới ngay cho MỌI kết nối SAU ĐÓ của login này — pool kết
nối hiện có của rp-server cũng tự dùng được quyền mới ở lần truy vấn kế
tiếp, không cần mở kết nối mới) — bấm "Lọc" lại trên báo cáo là thấy dữ
liệu ngay.

## 3c. ⚠️ SỬA LỖI bản 14.30 — job "Lịch sử" FAILED "Maximum call stack size exceeded" khi quét bù lịch sử

**Sự cố thật đã xảy ra trên production (18/12/2026)**: ngay sau khi chạy
`resyncTruyXuatHangHoaWatermark.js --confirm` (reset watermark về EPOCH
để quét bù lịch sử cho mã hàng mới thêm), job "Truy xuất hàng hoá - Lịch
sử (DSMART16_EOM)" FAILED ở MỌI lượt chạy với lỗi "Maximum call stack
size exceeded" — watermark đứng nguyên ở 1970-01-01, KHÔNG BAO GIỜ có
dữ liệu lịch sử thật (chỉ có dữ liệu 18 ngày gần đây từ job "Live").

**Nguyên nhân**: `extract()` (`etl/sources/truyXuatHangHoa.js`) quét
NGUYÊN 8 năm lịch sử trong 1 câu SQL duy nhất khi watermark = EPOCH, trả
về hàng trăm nghìn dòng — rồi `rows.push(...result.recordset)` (spread)
tràn ngăn xếp vì gọi `push()` với hàng trăm nghìn tham số cùng lúc.

**Đã sửa** (bản 14.30) — `extract()` giờ tự chia cửa sổ 1 năm/lượt gọi,
watermark tự tiến dần qua nhiều lượt chạy thay vì cố quét hết 1 lần.

**Từ bản 16.1** không phải bấm "Chạy thử" nhiều lần nữa: 1 lượt chạy là lấy hết lịch sử, đoạn này nối đoạn kia, không
đếm từ năm 1970. Từ bản 16.5 lấy từ năm gần nhất lùi về bảng tháng cũ nhất. Job Live chen vào giữa thì job Lịch sử chờ rồi chạy tiếp.

## 4. Cách kiểm tra sau khi triển khai

1. Mở báo cáo, sheet "Mã hàng theo dõi" — xác nhận hiện ĐÚNG số dòng =
   số Mã hàng đã tải lên ở bước 10.
2. Ngay sau bước 12 (job Live vừa chạy xong) — mở lại sheet "Mã hàng theo
   dõi": Mã hàng CÓ bán trong 15 phút qua phải hiện ĐÚNG Tên hàng (tra
   được từ bill mới đồng bộ) — Mã hàng CHƯA có bill nào trong hệ thống báo
   cáo thì để trống Tên hàng, kèm câu nhắc màu vàng ở đầu bảng (bản 16.1).
3. Sheet "Chi tiết truy xuất", để trống "Khoảng ngày truy xuất" — xác
   nhận tiêu đề/periodLabel hiện đúng "Dữ liệu ngày <hôm nay>", và mỗi
   dòng có đủ Siêu thị/Loại giao dịch/Loại khách hàng hợp lý (không rỗng
   bất thường).
4. Lấy 1 bill THẬT trong DSMART (tra trực tiếp `STRANS`/`STRANS_EOM` theo
   đúng `TRANS_NUM` + Mã hàng trong watchlist) — đối chiếu đúng Số
   lượng/Giá trị hiện trong báo cáo (nhớ: Giá trị CHƯA gồm VAT).
5. Lấy 1 khách hàng CÓ Thẻ, đã dùng App — xác nhận "Loại khách hàng" hiện
   "Khách lẻ — App" (không phải "Khách lẻ — Thẻ"/"Khách vãng lai").
6. Sheet "Top khách theo mã hàng" — lấy 1 khách mua từ 2 Mã hàng trong
   watchlist trở lên — xác nhận khách đó xuất hiện ở NHIỀU dòng RIÊNG
   (mỗi dòng đúng 1 Mã hàng), KHÔNG gộp Giá trị của 2 Mã hàng vào 1 dòng.
   Trong ĐÚNG 1 Mã hàng, xác nhận các dòng xếp Giá trị GIẢM DẦN.
7. Thử để trống watchlist (xoá hết ở etl-admin) — xác nhận CẢ 3 sheet báo
   cáo đều ra "Không có dữ liệu", không lỗi gì.
8. Thêm vào watchlist 1 Mã hàng CÓ bán ở Kho (nếu DSMART có — tra
   `etl.DiemStkMapping` lấy 1 `MaStkMoi` thuộc `LoaiChuoi = 'KHO'`, rồi
   kiểm tra trực tiếp `STRANS`/`STRANS_EOM` xem STK_ID đó có dòng
   `TRANS_CODE IN ('221','222')` nào không) — nếu có, xác nhận dòng đó
   KHÔNG xuất hiện ở sheet "Chi tiết truy xuất"/"Top khách theo mã hàng".
9. (bản 14.21) Mở etl-admin → "Truy xuất hàng hoá — Mã hàng theo dõi" —
   bảng "Danh sách đã khai" PHẢI hiện cột "Mã NCC"/"Tên NCC" NGAY (không
   cần mở báo cáo) cho các Mã hàng đã TỪNG nhập hàng (133/333) trong 730
   ngày gần nhất — Mã hàng chưa từng nhập trong khoảng đó hiện "—", không
   phải lỗi.
10. (bản 14.23) Mở báo cáo trên web — ô lọc "Mã hàng" PHẢI hiện đủ danh
    sách TOÀN BỘ watchlist (kể cả Mã hàng vừa thêm, chưa có bill nào), ô
    lọc "Mã nhà cung cấp" PHẢI hiện đúng NCC của các Mã hàng trong
    watchlist — KHÔNG hiện cả danh mục NCC toàn công ty. Chọn 1 Mã hàng cụ
    thể ở sheet "Chi tiết truy xuất" — xác nhận MỌI dòng hiện ra đều đúng
    1 Mã hàng đã chọn, không lẫn Mã hàng khác.
11. (bản 14.23) Bấm "Xuất Excel gộp tất cả sheet"/"Xuất PDF gộp tất cả
    sheet" — nút này PHẢI hiện và xuất ra file gồm ĐỦ cả 3 sheet trong 1
    lần xuất (trước bản 14.23 nút này KHÔNG hiện dù backend đã hỗ trợ sẵn
    từ bản 14.21 — thiếu đúng 1 dòng ở frontend).
