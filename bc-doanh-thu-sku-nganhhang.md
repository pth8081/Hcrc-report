# Báo cáo `bc-doanh-thu-sku-nganhhang`/`bc-doanh-thu-sku-nganhhang-ldtd` — "Doanh thu theo ngành hàng - theo mã hàng"

Tài liệu triển khai riêng cho 2 báo cáo MỚI (bản 10.41, theo yêu cầu người
dùng) — đọc file này TRƯỚC khi sửa
`rp-server/scripts/seedDoanhThuSkuNganhHangReports.js`,
`etl/scripts/seedDoanhThuSkuNganhHangSync.js`, hoặc VIEW nguồn.

## 1. Báo cáo này làm gì

### 1.0. 4 sheet, B2B trong bán lẻ, Ước cả tháng (bản 18.0)

| Sheet | Mỗi dòng là | Có cột Ước |
|---|---|---|
| Theo mã hàng (mặc định) | 1 siêu thị + 1 mã hàng, cộng cả khoảng ngày | Có |
| MCH3 | 1 siêu thị + 1 nhóm MCH3 (6 số đầu mã nhóm) | Có |
| MCH5 | 1 siêu thị + 1 nhóm MCH5 (10 số mã nhóm) | Có |
| Chi tiết từng ngày | 1 ngày + 1 mã kho + 1 mã hàng, như trước bản 18.0 | Không, vì 1 dòng chỉ là 1 ngày |

Các ô lọc Mã hàng, Ngành hàng, Siêu thị, "Gồm cửa hàng đã đóng cửa" dùng cho cả 4 sheet. Có nút xuất gộp 4 sheet ra Excel hoặc PDF.

**B2B trong bán lẻ (người dùng chốt 31/12/2026)**. Là hàng mua sỉ nhưng tính tiền ở quầy bán lẻ:
- Mã hàng và "Giá trị điều kiện" khai ở etl-admin, trang "Chỉ tiêu Doanh thu MTD theo kế hoạch + B2B trong lẻ", dùng chung với các báo cáo MTD vận hành. Chỉ tính phần của 1 mã
  trong 1 bill khi giá trị phần đó **lớn hơn** "Giá trị điều kiện" của mã, và siêu thị nằm trong phạm vi áp dụng của mã.
- **Bán lẻ = bán lẻ gốc (mã giao dịch 221 trừ 222) trừ B2B trong bán lẻ.** Vì vậy Tổng = Bán lẻ + B2B trong bán lẻ + Bán buôn (mã 232 chỉ nằm trong Tổng, như trước).
- Lãi gộp cũng tách như vậy: lãi gộp B2B lấy từ chính các bill đó, lãi gộp Bán lẻ là phần còn lại.
- Cột B2B bằng 0: siêu thị không có bill nào đủ điều kiện, hoặc mã hàng chưa khai. Không phải lỗi báo cáo.
- Ô lãi gộp Bán lẻ và B2B để trống kèm câu nhắc: có đơn cũ chưa đồng bộ lãi gộp, báo IT quét lại job "Đơn hàng SKU giá trị cao". Lãi gộp Tổng vẫn đúng.

**Ước cả tháng (người dùng chốt 31/12/2026)** = số từ ngày 1 của tháng đến hết **hôm qua**, chia số ngày đó, nhân số ngày của tháng. **Không tính hôm nay** vì chưa bán hết ngày,
tiêu đề nhóm cột và dòng thời gian đều ghi rõ "chỉ tính số bán đến hết hôm qua".
- Tháng là tháng của **ngày cuối** đang chọn. Chọn ngày cuối trước hôm qua thì tính đến ngày cuối đó. Ví dụ hôm nay 31/12, chọn 10/12 đến 25/12: Ước = tổng 01/12 đến 25/12 chia 25, nhân 31.
- Tháng đã qua và chọn đến ngày cuối tháng thì Ước bằng đúng số thật của tháng.
- Ngày 1 hằng tháng cột Ước để trống vì chưa có ngày nào bán trọn.
- Có 8 cột: Tổng doanh thu, Bán lẻ (trừ B2B), B2B trong bán lẻ, Bán buôn, và 4 cột lãi gộp tương ứng.
- Ở sheet "Theo mã hàng", MCH3, MCH5: mã có bán trong tháng nhưng không bán trong khoảng ngày đang chọn vẫn có dòng, cột Doanh thu bằng 0 và cột Ước có số. Chọn từ đầu tháng thì không gặp.

**Lãi gộp ở báo cáo này không trừ hàng hỏng hủy** (giữ như trước), khác báo cáo "Doanh thu theo ngành hàng". Giá trị hàng hỏng hủy hiện ở cột riêng.

**Bỏ trống ô ngày**: 3 sheet tổng hợp lấy từ đầu tháng đến hôm nay và ghi rõ ở dòng thời gian. Sheet "Chi tiết từng ngày" bỏ trống là lấy mọi ngày, như trước.

**1 siêu thị có nhiều mã kho**: 3 sheet tổng hợp cộng vào 1 dòng của siêu thị. Mã kho chưa khai ở "Ánh xạ Điểm - STK_ID" vẫn được tính, hiện "<mã kho> (chưa khai tên)".

**Xuất gộp nhiều ngày**: sheet "Chi tiết từng ngày" trong file gộp lấy tối đa 500.000 dòng, quá thì tiêu đề sheet ghi rõ; dòng Tổng vẫn là tổng đủ. Muốn đủ từng dòng thì chọn riêng sheet này rồi bấm
"Xuất Excel". PDF gộp quá 50.000 dòng thì báo cáo nhắc xuất Excel.

**Lịch gửi email và dashboard đã đặt trước bản 18.0** không chọn sheet nên nhận sheet "Theo mã hàng". Muốn nhận từng ngày thì sửa lịch, chọn sheet "Chi tiết từng ngày".
Cảnh báo tự động đã đặt trên báo cáo này cũng chạy theo sheet "Theo mã hàng": phải mở ra chọn lại cột theo dõi, vì tên cột đã khác. Chưa sửa thì cảnh báo báo lỗi rõ, không im lặng.

Code: `rp-server/lib/reportSheets.js` (chọn cách chạy theo sheet), `lib/doanhThuSkuSheets.js`, `lib/nganhHangSkuData.js`, `lib/b2bTrongLeSales.js`, `lib/uocThang.js`. Triển khai nguồn lãi gộp B2B: cuối file
"báo cáo doanh thu-nhập hàng theo ngành hàng.md".

### 1.1. Quy định chung

**Cửa hàng đã đóng cửa (bản 14.71)**: khai ở etl-admin "Cửa hàng đóng cửa" theo mã kho. Mặc định không tính. Chọn ô "Gồm cửa
hàng đã đóng cửa" ở bộ lọc thì tính. Doanh thu cộng thẳng vào các dòng, không tách nhóm. "Đã đóng" xét theo ngày cuối của bộ lọc ngày, bỏ trống
thì xét theo hôm nay. Xem quy tắc đầy đủ ở `bc-doanh-thu-tong-hop-hcrc.md`, mục 1 "Cửa hàng đã đóng cửa".

**Số liệu cập nhật đến giờ nào (bản 16.7)**: dòng thời gian trên web và tiêu đề file xuất có "Số liệu cập nhật đến HH:mm dd/mm/yyyy", là giờ hệ thống bắt đầu đọc
DSMART ở lượt gần nhất. Bill bán sau giờ đó chưa có trong báo cáo. Quá 24 giờ chưa cập nhật thì có câu nhắc báo quản trị.

**Vì sao số hôm nay khác "Doanh thu cuối ngày"**: 2 báo cáo cùng công thức, nhưng báo cáo này lấy số 15 phút 1 lần, "Doanh thu cuối ngày" 2 phút 1 lần. Trong giờ bán
hàng luôn có thể lệch vài chục triệu. Muốn đối chiếu thì chọn đến hết hôm qua (kiểm tra 30/12/2026: 29 ngày đầu tháng 12 khớp với nhau và khớp DSMART).

**Số dòng ở sheet "Chi tiết từng ngày" (bản 16.4)**: mỗi dòng là 1 ngày + 1 kho + 1 mã hàng nên chọn 1 tháng, tất cả siêu thị có thể ra hàng triệu dòng. Web chỉ hiện 200 dòng đầu và ghi
rõ tổng số dòng. Muốn lấy đủ thì bấm "Xuất Excel": quá 1 triệu dòng thì file tự chia sheet "Phần 1", "Phần 2"..., dòng Tổng nằm ở sheet cuối. Quá 5 triệu dòng
thì báo cáo nhắc chọn ít ngày hoặc ít siêu thị hơn. Trước bản 16.4 file bị cắt ở 200.000 dòng nên thiếu số.

2 báo cáo "Doanh thu theo ngành hàng" (HCRC) và "(LDTD)" đã có
(`bc-doanh-thu-nganhhang`/`bc-doanh-thu-nganhhang-ldtd`, xem "báo cáo
doanh thu-nhập hàng theo ngành hàng.md") đọc VIEW `V_HCRC_DOANHTHU_NGANHHANG`
— VIEW đó CỘNG GỘP SẴN theo (siêu thị, ngành hàng, ngày), nên KHÔNG thể
lọc theo Mã hàng (dữ liệu mã hàng đã mất khi gộp).

2 báo cáo MỚI này là bản XEM CHI TIẾT TỪNG MÃ HÀNG (1 dòng = 1 siêu thị +
1 mã hàng + 1 ngày) của ĐÚNG domain Doanh thu theo ngành hàng — cho phép
lọc thêm theo **Mã hàng** (đa chọn + tìm kiếm + dán danh sách, giống các
báo cáo mua hàng/đơn đặt hàng), ngoài Ngành hàng/Siêu thị/Khoảng ngày sẵn
có. Đây là 2 báo cáo HOÀN TOÀN MỚI, KHÔNG sửa/ảnh hưởng 2 báo cáo gốc.

**Công thức Doanh thu/Lãi gộp**: NGUYÊN BẢN giống 2 báo cáo gốc — xem
"báo cáo doanh thu-nhập hàng theo ngành hàng.md" mục 2 (dựa trên
`STRANS.TRANS_CODE`/`AMOUNT`/`SURPLUS`, 211/221/232 = bán, 212/222 = trả,
318 = hàng hỏng hủy tách riêng). CHỈ KHÁC: KHÔNG gộp `SKU_ID` vào `GROUP
BY` — giữ lại từng mã hàng làm 1 dòng riêng.

⚠️ **Đánh đổi dung lượng đã xác nhận với người dùng**: VIEW gốc ra ~1
dòng/(siêu thị, ngành hàng, ngày); VIEW này ra ~1 dòng/(siêu thị, MÃ
HÀNG, ngày) — nhiều hơn hàng trăm/hàng nghìn lần số dòng đồng bộ mỗi
ngày, tuỳ số mã hàng đang hoạt động.

**Bản 10.41 — CHỈ "Phase 1 — hệ gốc/trung tâm"**: domain `doanhthu_sku_nganhhang`
ban đầu chỉ đọc DSMART16 trung tâm (Live) — "(Thành viên)" vẫn CHƯA làm,
có thể thêm sau nếu cần (mirror `seedThanhVienHistorySync.js`).

**Bản 12.27 — ĐÃ THÊM "Lịch sử (DSMART16_EOM)"** (theo yêu cầu người dùng,
phát hiện qua Push Sale — cột "Y-1" trống HOÀN TOÀN cho MỌI chiến dịch, dù
đã resync job Live nhiều lần). Nguyên nhân: domain này trước đó CHỈ đọc
"DSMART16 - Live" (CSDL chỉ giữ dữ liệu GẦN ĐÂY) — KHÔNG job nào đọc
"DSMART16 - Lịch sử" (CSDL giữ ĐỦ lịch sử nhiều năm), nên Y-1 KHÔNG BAO GIỜ
có dữ liệu dù reset watermark job Live bao nhiêu lần — đây là 1 phần CHƯA
LÀM từ bản 10.41, KHÔNG phải lỗi code Push Sale (hàm tính Y-1 đã đúng, chỉ
thiếu nguồn dữ liệu). Đã thêm Script B (VIEW tương đương trên
`DSMART16_EOM`) + job đồng bộ Lịch sử — xem mục 2/3 bên dưới.

⚠️ **Vị trí menu — khác với yêu cầu ban đầu của người dùng**: người dùng
đề nghị đặt ở "Báo cáo tự do" — ĐÃ KIỂM TRA kỹ thuật: `reports-adhoc`
(menu "Báo cáo tự do") route sang HẲN 1 trang khác
(`rp-user/src/pages/AdhocReportPage.jsx`, self-service kiểu Power-BI, bộ
lọc theo mã chỉ là `<select multiple>` đơn giản, KHÔNG hỗ trợ
SearchableSelect tìm kiếm+dán danh sách) — KHÔNG đặt được 1 báo cáo
admin-định-nghĩa (`app.ReportCatalog`, có bộ lọc Mã hàng kiểu
SearchableSelect) vào đó. Ban đầu tạm đặt ở "Báo cáo kinh doanh" (bản
10.41), người dùng xác nhận chuyển hẳn sang menu **"Báo cáo Mua hàng"**
(`reports-mua-hang`, bản 10.43 — mặc định hiện tại của
`seedDoanhThuSkuNganhHangReports.js`) — đổi tham số `menuCode` khi chạy
lại script nếu muốn đặt ở menu khác (`reports-kinh-doanh`/
`reports-van-hanh`).

**Không tính Kho (bản 14.67)**: mã kho thuộc Điểm có Loại chuỗi = `KHO` ở "Ánh xạ Điểm - STK_ID" bị loại khỏi từng dòng, dòng Tổng, file Excel/PDF và ô chọn Siêu thị, ở cả 2 báo cáo (HCRC và LDTD).
Loại cả mã kho cũ lẫn mới (`MaStkCu`, `MaStkMoi`). Mã kho chưa khai ánh xạ thì vẫn giữ nguyên như trước.

## 2. Nguồn dữ liệu

VIEW `dbo.V_HCRC_DOANHTHU_SKU_NGANHHANG` — xem SQL đầy đủ tại "deploy/VIEW
DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu theo Mã hàng-Ngành hàng
(Script A+B, DSMART16 + DSMART16_EOM).sql":
- **Script A** — chạy trên CSDL `DSMART16` (Live, đã tạo + merge ở bản
  10.40, báo cáo dùng nó mới thêm ở bản 10.41).
- **Script B** (bản 12.27) — VIEW TƯƠNG ĐƯƠNG trên `DSMART16_EOM` (Lịch
  sử) — UNION ALL ~93 bảng `STRANS_YYYYMM`/`STRANS_EOM`, JOIN chéo sang
  `DSMART16.dbo.SKU_DEF`/`DSMART16.dbo.DEPTLIST` (2 bảng danh mục này
  không có trên EOM) — cần cho "Cùng kỳ năm trước" (Y-1).

Cột quan trọng: `MaThucThe` (khoá, `STK_ID + '_' + SKU_ID`), `STK_ID`,
`MaHang` (=`SKU_ID`), `MaHangHienThi` (=`SKU_CODE`, mã hiển thị),
`TenHang` (=`SKU_DEF.FULL_NAME_U`), `MaNganhHang` (=`DEPT_ID`),
`TenNganhHang` (=`DEPTLIST.DEPT_NAME_U`), `WORK_DATE`, và các cột đo
(`SoLuongBan`/`SoLuongBanLe`/`DoanhThu`/`DoanhThuBanLe`/`DoanhThuBanBuon`/
`LaiGop`/`LaiGopBanLe`/`LaiGopBanBuon`/`GiaTriHongHuy`).

**Bản 11.65** (theo yêu cầu người dùng — "mẫu báo cáo marketing loại trừ
bán buôn, chỉ bán lẻ") — thêm cột `SoLuongBanLe` (mirror cách tách
`DoanhThuBanLe` đã có: chỉ `TRANS_CODE='221'` bán trừ `'222'` trả hàng) —
phục vụ "BRG Weekly Post" (xem "bc-brg-weekly-post.md"), KHÔNG đổi gì ở 2
báo cáo `bc-doanh-thu-sku-nganhhang`/`-ldtd` (chỉ THÊM cột, 2 báo cáo đó
không dùng cột mới). Sau khi tạo lại VIEW, PHẢI chạy
`node etl/scripts/resyncDoanhThuSkuNganhHangWatermark.js --confirm` để
backfill cột mới cho dữ liệu lịch sử đã đồng bộ trước đó.

**Siêu thị**: báo cáo lọc theo `STK_ID` thô của VIEW, dịch sang tên thật
qua "Ánh xạ Điểm - STK_ID" (`etl.DiemStkMapping`, `lib/diemStkMapping.js`
— KHÔNG đọc tên trực tiếp từ STOCK/VIEW, theo đúng quy ước bắt buộc ở
`CLAUDE.md`) — dùng lại NGUYÊN cơ chế `translateStkViaDiemStkMapping`
(bản 10.39, xem `bc-nhap-hang-nganhhang` trong "báo cáo doanh thu-nhập
hàng theo ngành hàng.md"), KHÔNG lặp lại giải thích ở đây.

### 2.1. Đồng bộ số bán gần đây (bản 14.90)

Từ bản 14.91, job "Bán buôn chi tiết theo khách hàng" cũng dùng cách này (xem `bc-ban-buon-chi-tiet.md`). Từ bản 14.93 thêm mọi nguồn theo phiếu và theo mã
hàng, danh sách ở `hướng_dẫn_báo_cáo.md` mục 16.3.

Job Live chạy 15 phút/lần và **đối soát từng ngày với DSMART** (`etl/lib/salesDayReconcile.js`), không quét lại cả 7 ngày như trước:

| Ngày | Bao lâu đối soát 1 lần |
|---|---|
| Hôm nay (đọc đầu tiên), hôm qua | Mỗi lượt chạy |
| Các ngày còn lại trong 7 ngày gần nhất, trong tháng đang mở | Khoảng 1 giờ |
| Cả tháng đang mở | 1 lần mỗi đêm, từ 1 giờ tới 5 giờ sáng |

- Chỉ ghi dòng có thay đổi. Bán thêm, trả hàng, huỷ bill, đổi tên hàng đều cập nhật theo DSMART.
- Mã đã bán rồi bị huỷ hết giao dịch: đưa mọi số của dòng đó về 0, sau khi vắng mặt trên DSMART ở **2 lượt liên tiếp**: khoảng
  15 phút với hôm nay và hôm qua, khoảng 1 giờ với ngày cũ hơn. Trước bản này số cũ còn nguyên.
- Thiếu cả loạt thì có thể DSMART đang nạp lại hoặc bảo trì, nên **tạm giữ số cũ** và ghi cảnh báo vào Log. DSMART đủ lại thì lượt sau tự khớp.
  Vẫn thiếu thì coi là huỷ thật và đưa về 0:
  - Chỉ 1 kho (thiếu trên 30% số mã và trên 5 mã): sau 1 giờ.
  - Nhiều kho cùng lúc (từ 2 kho như trên, hoặc cả ngày thiếu trên 5% số mã và trên 10 mã rải ở nhiều kho): sau 24 giờ.
  - Cả ngày DSMART không có dòng nào: luôn giữ số cũ.
- Ngày có mã đang chờ xác nhận thì được đọc tiếp khoảng 1 giờ/lần cho tới khi xong, kể cả ngày của tháng trước.
- Trong lúc tạm giữ, `capNhatLuc` của API vẫn chạy tiếp, nên với kho đang bị giữ thì giờ này chưa đúng.
- ETL tắt vài ngày rồi bật lại: lượt đầu đối soát mọi ngày từ lần đồng bộ thành công gần nhất.
- Mốc đồng bộ cũ hơn 7 ngày (job mới tạo, đặt lại mốc, ETL tắt lâu): chạy 1 lượt theo cách quét cũ, rồi quay lại đối soát. Cách
  cũ chỉ quét từ ngày 1, các ngày của tháng trước chờ job Lịch sử.
- Tháng trước: mùng 1 đến mùng 5 job Live soát lại cả tháng mỗi đêm. Mùng 6 đến mùng 10 DSMART chốt sổ, không soát.
- Từ ngày 11 (bản 16.8), mỗi đêm job Lịch sử soát lại cả tháng trước (mùng 1 đến mùng 10: soát tháng trước nữa). Mã không còn ở DSMART16_EOM 2 đêm liền được đưa về 0, khi tổng của siêu thị, ngày đó ở DSMART16_EOM bằng
  "Doanh thu cuối ngày" và không thiếu cả loạt. Không đủ điều kiện thì giữ số cũ và ghi cảnh báo ở trang "Log". Chi tiết: `hướng_dẫn_báo_cáo.md` mục 16.3.
- Các tháng trước nữa không tự sửa lại. 1 tháng cũ cao hơn "Doanh thu cuối ngày" vì còn phiếu đã huỷ thì chạy `deploy/sua-dong-thua-doanh-thu-theo-ma-hang.sql` trên HCRC_DWH: lần đầu chỉ xem trước,
  đổi `@ThucHien = 1` mới sửa.

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy Script A trong "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu theo Mã hàng-Ngành hàng (Script A+B, DSMART16 + DSMART16_EOM).sql" trên CSDL `DSMART16` | DBA |
| 2 | Chạy `node etl/scripts/seedDoanhThuSkuNganhHangSync.js` (thư mục `etl/`) — tạo job đồng bộ Live `doanhthu_sku_nganhhang`, tái dùng Nguồn dữ liệu "DSMART16 - Live" đã có | Admin etl-admin / IT-Dev |
| 3 | Chờ job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ → xem "Lần chạy gần nhất") | IT/Dev |
| 4 | Chạy `node rp-server/scripts/seedDoanhThuSkuNganhHangReports.js [menuCode]` (thư mục `rp-server/`, mặc định `reports-kinh-doanh` nếu không truyền tham số) — tạo 2 báo cáo | IT/Dev |
| 5 | Gán quyền xem 2 báo cáo (Hệ thống → Phân quyền → đúng vai trò) | Admin rp-user |
| 6 | Kiểm tra theo mục 4 dưới đây | IT/Dev |

Script ETL (bước 2) tự kiểm tra VIEW đã tồn tại đúng cột cần thiết trước
khi tạo job — báo lỗi rõ ràng nếu chưa chạy bước 1.

### 3b. Các bước BỔ SUNG để có "Cùng kỳ năm trước" (Y-1) — bản 12.27

Làm SAU khi đã xong mục 3 ở trên (không bắt buộc ngay, báo cáo vẫn chạy
bình thường nếu bỏ qua phần này — chỉ Y-1 tạm trống):

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy Script B (CÙNG file SQL trên) trên CSDL `DSMART16_EOM` — tạo VIEW `V_HCRC_DOANHTHU_SKU_NGANHHANG` trên EOM + stored procedure `sp_HCRC_RebuildDoanhThuSkuNganhHangView` (bảo trì khi EOM tự sinh thêm bảng `STRANS_YYYYMM` mới — xem ghi chú "BẢO TRÌ LÂU DÀI" trong file SQL) | DBA |
| 2 | Chạy `node etl/scripts/seedDoanhThuSkuNganhHangSync.js --with-history` (thư mục `etl/`) — tạo THÊM job đồng bộ Lịch sử, tái dùng Nguồn dữ liệu "DSMART16 - Lịch sử" đã có | Admin etl-admin / IT-Dev |
| 3 | Chạy `node etl/scripts/resyncDoanhThuSkuNganhHangWatermark.js --confirm` — reset watermark CẢ 2 job (Live + Lịch sử) để quét lại từ đầu, lấy dữ liệu Y-1 cho MỌI ngày đã có | IT/Dev |
| 4 | Theo dõi tiến độ qua `etl-admin → Log` — domain ra nhiều dòng/(siêu thị, mã hàng, ngày), quét lại Lịch sử có thể mất lâu hơn Live | IT/Dev |

## 4. Cách kiểm tra sau khi triển khai

1. Mở "Báo cáo kinh doanh" (hoặc menu đã chọn ở bước 4) → phải thấy 2
   báo cáo mới: "Báo cáo doanh thu theo ngành hàng - theo mã hàng" và
   "Báo cáo doanh thu theo ngành hàng (LDTD) - theo mã hàng".
2. Mở bộ lọc "Mã hàng" → phải hiện đúng MÃ hàng hiển thị (`MaHangHienThi`/
   SKU_CODE — bản 12.2, KHÔNG phải mã SKU_ID nội bộ, cũng KHÔNG phải tên
   hàng đầy đủ — xem chú thích MA_HANG_FILTER trong script) — thử dán 1
   danh sách nhiều MÃ HÀNG THẬT (copy từ cột "Mã hàng" của chính báo cáo
   này, mỗi mã 1 dòng) vào ô tìm kiếm → phải tự chọn đúng các mã khớp.
3. Mở bộ lọc "Siêu thị" → phải hiện tên siêu thị thật (không phải mã
   kho trần/`"(chưa khai tên)"` cho mã ĐÃ khai tên trong Ánh xạ Điểm -
   STK_ID).
4. Chạy báo cáo với 1 khoảng ngày + 1 vài mã hàng cụ thể → đối chiếu
   Doanh thu/Lãi gộp của TỔNG các mã hàng đó, so với báo cáo gốc
   "Doanh thu theo ngành hàng" lọc cùng ngành hàng/siêu thị/khoảng ngày —
   2 số liệu PHẢI khớp (cùng công thức, chỉ khác mức chi tiết).
5. (Sau khi làm mục 3b) — mở "Push Sale" (`bc-push-sale.md`, báo cáo DUY
   NHẤT hiện dùng Y-1 của domain này) với 1 chiến dịch có khoảng ngày cách
   đây hơn 1 năm → cột "Y-1" (Số lượng/Doanh số/Lợi nhuận) phải có số liệu
   khác 0 (trước đây LUÔN = 0 do domain chỉ đọc Live).
