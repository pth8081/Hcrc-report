# Báo cáo `bc-voucher-thu-hoi` — "Báo cáo thu hồi Voucher"

## 1. Báo cáo này làm gì

Liệt kê TỪNG lần 1 voucher (thẻ) được THU HỒI (đã dùng) trên thực tế —
theo yêu cầu người dùng, dựa trên file Excel mẫu "Báo cáo thu hồi
Voucher.xlsx" (5811 dòng mẫu, tháng 11/2026). Mỗi dòng = 1 voucher được
thu hồi trong 1 giao dịch (1 giao dịch có thể thu hồi NHIỀU voucher cùng
lúc — khi đó mỗi voucher là 1 dòng riêng, cùng "Số voucher").

Cột hiển thị (bản 12.25 — đổi nhãn "Số giao dịch"/"Mã giao dịch"/"Ngày
giao dịch" thành "Số voucher"/"Mã voucher"/"Ngày voucher" theo yêu cầu
người dùng, tránh nhầm với domain giao dịch BÁN HÀNG thật
`giaodich_chinhanh` — CHỈ đổi nhãn hiển thị, tên field nội bộ
`soGiaoDich`/`maGiaoDich`/`ngayGiaoDich` giữ nguyên, xem
`rp-server/lib/voucherThuHoiRunner.js`): Số voucher, Mã voucher (luôn
`221`), Ngày voucher, Trạng thái (giá trị thô `N`/`1` — XÁC NHẬN với
người dùng: CẢ HAI giá trị đều có nghĩa "đã thu hồi" — xem mục "Lọc Trạng
thái" ngay dưới đây về các giá trị KHÁC đã bị loại khỏi báo cáo), BU_ID,
STK_ID, Siêu thị (suy ra từ STK_ID), Mã khách hàng (thường trống), Mã thẻ
(mã voucher), Giá trị (số tiền voucher).

**Lọc Trạng thái — bản 12.0 (LỖI THẬT phát hiện qua dữ liệu lưu trữ
thật)**: ngoài `N`/`1`, bảng nguồn còn có `D` (giao dịch ĐÃ BỊ HUỶ —
quan sát thật: nguyên 1 "Số voucher" có NHIỀU voucher cùng bị đánh dấu
`D` đồng loạt), `R` (giao dịch ĐÃ HOÀN LẠI) và trống/NULL (dữ liệu thiếu
trạng thái) — người dùng xác nhận CẢ 3 loại này KHÔNG tính là "đã thu
hồi thật". VIEW (cả Live lẫn Lịch sử) CHỈ lấy dòng `STATUS IN ('N','1')`
— `D`/`R`/trống KHÔNG BAO GIỜ xuất hiện trong báo cáo.

**KHÔNG liên quan tới báo cáo voucher đã có** (mục 13 `hướng_dẫn_báo_cáo.md`
— API check/redeem cho app ngoài, đọc `PMCRDINF.STATUS` + `api.VoucherRedemptions`
— đó là kênh redeem CỦA APP, báo cáo NÀY đọc nhật ký redeem GỐC của
DSMART16, bao gồm CẢ các kênh redeem khác (vd qua POS) không đi qua app
đó).

**Đã khử trùng "double voucher" — bản 12.75 (LỖI THẬT người dùng phát hiện,
báo cáo hiện 2 dòng cho CÙNG 1 lần thu hồi thật)**: domain `voucher_thu_hoi`
có 2 job ETL cùng ghi vào CÙNG domain này — "Live" (đọc DSMART16, dữ liệu
gần đây) và "Lịch sử" (đọc DSMART16_EOM, dữ liệu đã lưu trữ) — phân biệt
nhau bằng `SourceSystem` khác nhau, KHÔNG đè lên nhau. Khi DSMART16
archive 1 giai đoạn dữ liệu sang DSMART16_EOM, CÙNG 1 voucher (CÙNG "Mã
thẻ"/CARD_ID + CÙNG ngày) có thể đã được job Live đồng bộ 1 lần TRƯỚC
khi archive, rồi job Lịch sử đồng bộ LẠI chính voucher đó SAU khi archive
— tạo ra 2 dòng vật lý cho đúng 1 lần thu hồi thật. Đã sửa bằng cách khử
trùng (giữ đúng 1 dòng/Mã thẻ+Ngày, ưu tiên bản ghi đồng bộ gần nhất)
TRƯỚC khi liệt kê/cộng dồn "Tổng cộng" (xem `dedupeRowsByEntityDate()` ở
`rp-server/lib/voucherThuHoiRunner.js`) — **báo cáo này LUÔN đọc CẢ "Live"
LẪN "Lịch sử"**, không phải chỉ "Live" như một số người dùng từng hiểu
nhầm.

**Đơn đã huỷ (bản 14.93)**: voucher đã huỷ trên DSMART thì không tính, kể cả huỷ sau khi đã lên báo cáo. Huỷ trong hôm nay hoặc hôm qua thì hết trên báo cáo sau khoảng 15 đến 30 phút, ngày
cũ hơn trong tháng thì trễ nhất sáng hôm sau. Chi tiết: `hướng_dẫn_báo_cáo.md` mục 16.3.

## 2. Nguồn dữ liệu

Domain `voucher_thu_hoi`, VIEW MỚI `dbo.vw_VoucherThuHoi` trên CSDL
`DSMART16` — đọc THẲNG từ `dbo.PMCRDRCV` (giao dịch nhận/đổi voucher gốc
DSMART16), **KHÔNG cần join `STRANS`** (đã điều tra thật qua
`INFORMATION_SCHEMA.COLUMNS` + dữ liệu thật 03/12/2026 — xem chú thích
đầy đủ trong file VIEW, giải thích lý do không cần STRANS) — xem:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Voucher thu hồi (DSMART16 trung tâm).sql`

**Siêu thị** — suy ra từ `StkId` qua bảng `etl.DiemStkMapping` ("Ánh xạ
Điểm - STK_ID", theo yêu cầu người dùng xác nhận — KHÁC báo cáo "Trạng
thái mã hàng theo kho" dùng tên kho vật lý gốc) — xem
`rp-server/lib/voucherThuHoiRunner.js`.

**Dữ liệu LỊCH SỬ (bản 11.99)** — `dbo.PMCRDRCV` trên `DSMART16` (Live)
CHỈ giữ giao dịch GẦN ĐÂY — dữ liệu cũ hơn (đã "đóng tháng") bị DSMART tự
chuyển sang CSDL `DSMART16_EOM`, bảng `dbo.PMCRDRCV_ARC` (1 bảng DUY
NHẤT, cùng khuôn cột — ĐÃ xác nhận thật qua `INFORMATION_SCHEMA`, KHÔNG
tách theo tháng như domain "Đơn đặt hàng"). VIEW thứ 2 CÙNG TÊN
`vw_VoucherThuHoi` trên `DSMART16_EOM` + job đồng bộ "Lịch sử" THỨ 2
(cùng domain `voucher_thu_hoi`) — xem:
`deploy/VIEW DSMART16_EOM/Thiết lập VIEW Voucher thu hồi Lịch sử (DSMART16_EOM).sql`

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy file `.sql` ở mục 2 trên CSDL `DSMART16` — kiểm tra ngay bằng 3 câu `SELECT` cuối file (dữ liệu mẫu + CardId không trùng + đủ giá trị Status) | DBA |
| 2 | Chạy `node etl/scripts/seedVoucherThuHoiSync.js` (thư mục `etl/`) — tạo job đồng bộ domain `voucher_thu_hoi`, tái dùng Nguồn dữ liệu "DSMART16 - Live" đã có | Admin etl-admin / IT-Dev |
| 3 | Chờ job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ → xem "Lần chạy gần nhất") | IT/Dev |
| 4 | Chạy file `.sql` ở mục "Dữ liệu LỊCH SỬ" trên CSDL `DSMART16_EOM` — kiểm tra ngay bằng 3 câu `SELECT` cuối file | DBA |
| 5 | Chạy `node etl/scripts/seedVoucherThuHoiHistorySync.js` (thư mục `etl/`) — tạo job đồng bộ "Lịch sử" (tái dùng Nguồn dữ liệu "DSMART16 - Lịch sử" nếu đã có). Lần chạy ĐẦU TIÊN quét TOÀN BỘ `PMCRDRCV_ARC`, có thể mất khá lâu | Admin etl-admin / IT-Dev |
| 6 | Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` nếu dựng server MỚI/CSDL CHƯA có SourceType `voucherThuHoi` trong whitelist `CK_ReportCatalog_SourceType` (xem bản 11.98 — chạy thiếu bước này sẽ lỗi "CHECK constraint" khi chạy bước 7) | DBA |
| 7 | Chạy `node rp-server/scripts/seedVoucherThuHoiReport.js [menuCode]` (thư mục `rp-server/`) — tạo báo cáo `bc-voucher-thu-hoi`; mặc định đặt ở menu `reports-adhoc` ("Báo cáo MKT") | Admin rp-user / IT-Dev |
| 8 | `pm2 restart hcrc-rp-server` (nạp code runner mới — `lib/voucherThuHoiRunner.js`) | IT/Dev |
| 9 | Vào Hệ thống → Phân quyền, gán quyền xem `bc-voucher-thu-hoi` cho đúng vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin | Admin rp-user |

**Bảo trì — nếu admin cập nhật "Tên siêu thị" ở "Ánh xạ Điểm - STK_ID"
sau này**: tên hiển thị trên báo cáo này đổi NGAY lượt chạy báo cáo kế
tiếp (resolve tại thời điểm xem báo cáo, KHÔNG lưu cứng tên vào VIEW/ETL)
— không cần resync gì.

## 4. Cách kiểm tra sau khi triển khai xong

Mở "Báo cáo thu hồi Voucher" (menu "Báo cáo MKT") — số dòng, cột "Số
voucher"/"Mã thẻ"/"Giá trị" phải khớp đối chiếu với file Excel mẫu
người dùng đã gửi cho cùng khoảng ngày (vd tháng 11/2026).

Cột "Siêu thị" phải hiện tên (hoặc `"<mã> (chưa khai tên)"` nếu admin
chưa khai tên cho mã Điểm tương ứng trong "Ánh xạ Điểm - STK_ID") —
KHÔNG được hiện trống/mã trần không rõ nghĩa.

Lọc "Khoảng ngày báo cáo" 1 ngày cụ thể — đối chiếu số dòng với
`SELECT COUNT(*) FROM dbo.vw_VoucherThuHoi WHERE TranDate = '<ngày đó>'`
chạy trực tiếp trên DSMART16.

Bộ lọc "Kho" (dropdown) phải hiện ĐÚNG tên siêu thị (qua
`translateStkViaDiemStkMapping`, bản 10.39 — xem
`rp-server/scripts/seedVoucherThuHoiReport.js`), KHÔNG hiện mã `STK_ID`
trần — giống mọi bộ lọc "Kho"/"Chi nhánh" khác trong hệ thống.

**Bộ lọc "Tìm theo Số voucher"** (ô nhập text, bản mới theo yêu cầu người
dùng) — tìm GẦN ĐÚNG (chứa, không phân biệt hoa/thường) trên cột "Số
voucher" (KHÁC "Mã voucher" — cột đó luôn cố định 1 giá trị, không dùng để
tìm kiếm). Để trống = không lọc gì thêm (giữ nguyên hành vi cũ).

**Phân quyền theo siêu thị (bản 11.97)** — đăng nhập bằng 1 tài khoản đã
gán "Hệ thống → Phân quyền → Tài khoản → nút 'Phạm vi dữ liệu'"
(`app.UserStoreAccess`) giới hạn đúng 1/vài siêu thị — mở báo cáo này
CHỈ được thấy đúng các siêu thị đó (`__storeScope`, SERVER tự gắn theo
tài khoản đang đăng nhập, KHÔNG tin client tự khai — xem
`rp-server/lib/voucherThuHoiRunner.js`), giống hệt cơ chế đã áp dụng cho
các báo cáo doanh thu/tồn kho khác. KHÔNG tick siêu thị nào = "Toàn bộ"
(xem được mọi siêu thị, như cũ).

## Bản mới, 21/12/2026 — SỬA LỖI THẬT: loại Kho khỏi danh sách chi tiết + "Tổng cộng"

**Theo yêu cầu người dùng (quy tắc nhắc lại trực tiếp, kèm ảnh "Ánh xạ
Điểm - STK_ID")**: *"Quy tắc không tính kho vào doanh thu nhé, báo cáo
nào tôi yêu cầu đặc thù mới tính còn các báo cáo tính theo quy tắc ở
file stk là chuỗi siêu thị đã định nghĩa là Mart và Mini Mart rồi nhé,
Chuỗi định nghĩa 'Kho' không tính"*.

**Lỗi thật phát hiện qua rà soát chủ động**: trước đây TOÀN BỘ dòng
khớp bộ lọc (kể cả mã Điểm khai `LoaiChuoi='KHO'` ở "Ánh xạ Điểm -
STK_ID") đều hiện ra VÀ được cộng vào dòng "Tổng cộng (N voucher)" —
voucher là giao dịch bán lẻ cho khách hàng cuối tại quầy, Kho KHÔNG phải
điểm bán lẻ nên KHÔNG hợp lý để lẫn vào (KHÁC
`lib/purchaseOrderRunner.js`, nơi Kho là bên nhận hàng HỢP LỆ nên CỐ Ý
giữ lại — đơn đặt hàng là nghiệp vụ khác hẳn).

**Đã sửa**: loại HẲN các dòng có STK_ID thuộc mã Điểm `LoaiChuoi='KHO'`
ngay trong vòng lặp xây `rows` (trước khi tính "Tổng cộng") — Kho không
còn xuất hiện ở cả danh sách chi tiết lẫn mọi dòng tổng hợp của báo cáo
này, áp dụng LUÔN dù người dùng có chọn bộ lọc "Kho" (`maKho`) hay
không. Tra qua `buildKhoStkIdSet()` (dùng chung với
`nganhHangBrgRunner.js`/`pushSaleCore.js`, xem `lib/diemStkMapping.js`)
— **SỬA LẠI LẦN 2** sau khi review độc lập bắt lỗi ở bản đầu (tra
NGƯỢC `stkIdLookup` → `diemMapping` CHỈ khớp `MaStkMoi`, bỏ sót STK_ID
CŨ nếu 1 Kho từng đổi mã, có thể lọt qua khi người dùng chọn lọc khoảng
ngày LỊCH SỬ — báo cáo này cho phép chọn bất kỳ khoảng ngày nào) — nay
gồm CẢ `MaStkCu` LẪN `MaStkMoi`.

**KHÔNG đổi schema CSDL.**

**Lưu ý**: dropdown bộ lọc "Kho" VẪN có thể liệt kê mã Điểm Kho như
trước (danh sách lựa chọn này lấy qua cơ chế DÙNG CHUNG
`optionsSource.translateStkViaDiemStkMapping` ở `routes/reports.js`,
KHÔNG đổi trong bản này — sửa cơ chế dùng chung này ảnh hưởng nhiều báo
cáo khác, cần audit riêng) — nếu người dùng CHỦ Ý chọn đúng Kho trong bộ
lọc đó, báo cáo sẽ LUÔN ra "Không có dữ liệu" (Kho bị loại VÔ ĐIỀU KIỆN
ở tầng tính toán, kể cả khi được chọn tường minh) — đây là HÀNH VI ĐÚNG
(không phải lỗi), không phải dropdown "quên" lọc Kho.

**Cách kiểm tra**: nếu Kho có bất kỳ giao dịch voucher nào trong kỳ đang
xem (hiếm, nhưng có thể do dữ liệu nguồn ghi nhận nhầm), dòng "Tổng cộng
(N voucher)" PHẢI giảm đúng N dòng/giá trị của Kho sau khi deploy (không
cần chọn gì ở bộ lọc "Kho" — mặc định đã loại).
