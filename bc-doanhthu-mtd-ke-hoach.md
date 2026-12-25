# Báo cáo `bc-doanhthu-mtd-all` — "Theo dõi doanh thu MTD theo kế hoạch" (nhóm Báo cáo vận hành)

Tài liệu triển khai riêng cho báo cáo (bản 11.33, tạo lần đầu — **GỘP LẠI
THÀNH 1 ReportId duy nhất ở bản 11.52**, theo yêu cầu người dùng — đối
chiếu file mẫu thật đơn vị gửi "0_Thực đạt MTD..."). Đọc file này TRƯỚC
khi sửa `rp-server/lib/doanhThuMtdKeHoachRunner.js`,
`rp-server/scripts/seedDoanhThuMtdKeHoachReports.js`, hoặc router Chỉ tiêu
`etl/server.js` (`/admin/sales-targets-doanhthu-mtd`).

## 1. Báo cáo này làm gì

Tài khoản chỉ được cấp vài siêu thị thì chỉ thấy dòng của các siêu thị đó, và "Tổng toàn chuỗi" là tổng của các siêu thị đó (bản 14.97, `hướng_dẫn_báo_cáo.md` mục 16.5).

**Cửa hàng đã đóng cửa (bản 14.71)**: khai ở etl-admin "Cửa hàng đóng cửa" theo mã kho. Mặc định không tính. Chọn ô "Gồm cửa
hàng đã đóng cửa" ở bộ lọc thì tính. "Tổng toàn chuỗi" gồm cả nhóm này; LFL và NSO không gồm. Xem quy tắc đầy đủ ở `bc-doanh-thu-tong-hop-hcrc.md`, mục 1 "Cửa hàng đã đóng cửa".


So doanh thu **MTD** (tích lũy từ đầu tháng tới ngày đang xem) với **Chỉ
tiêu tháng** của từng siêu thị, **1 báo cáo DUY NHẤT** (`bc-doanhthu-mtd-all`)
hiện LUÔN CẢ 3 góc nhìn cùng lúc — KHÔNG còn cần đổi báo cáo để xem riêng
từng góc (bản 11.52 gộp lại từ 3 ReportId cũ `bc-doanhthu-mtd-all`/`-lfl`/
`-nso`, 2 ReportId sau đã chuyển `IsActive=0`, ẩn khỏi menu):

- **Chi tiết từng siêu thị (mã Điểm)**, rồi **3 dòng tổng hợp Ở CUỐI
  BẢNG** (bản 11.52 ban đầu đặt ở ĐẦU bảng, bản 12.16 đổi xuống CUỐI theo
  yêu cầu người dùng — xem VERSION.md bản 12.16): "Tổng toàn chuỗi" (mọi
  siêu thị) / "NSO" ("New Store Opening" — CHỈ siêu thị trong danh sách
  "Siêu thị NSO") / "LFL" ("Like For Like" — phần CÒN LẠI, = Tổng toàn
  chuỗi trừ NSO).

**Siêu thị nào được hiện (bản 14.74, người dùng chốt 23/12/2026)**: có Thực đạt hoặc Chỉ tiêu trong kỳ, **hoặc** có doanh thu ở
tháng trước (M-1), cùng kỳ năm trước (Y-1), hay khoảng "So sánh tuỳ chỉnh" đang chọn. Siêu thị chỉ có số ở kỳ so sánh (ví dụ tạm
đóng để sửa) thì mọi cột kỳ này và cột % để trống, không phải lỗi. Nhờ vậy 3 dòng tổng ở cột tháng trước, năm trước cộng đủ. Siêu
thị đã đóng cửa hẳn thì khai ở etl-admin "Cửa hàng đóng cửa" để mặc định không tính.

**Mã kho chưa khai (bản 14.97)**: mã kho có doanh thu trong khoảng ngày đang xem mà chưa khai ở etl-admin, trang "Ánh xạ Điểm - STK_ID" thì không thuộc siêu thị nào nên không vào báo cáo.
Báo cáo hiện câu nhắc màu vàng ghi mã kho và số tiền. Cách xử lý: khai mã kho đó vào đúng Mã Điểm. Mã đã khai (kể cả mã cũ, dòng đã khoá) hoặc đã khai ở "Cửa hàng đóng cửa"
thì không nhắc. Người chỉ được xem vài siêu thị không thấy câu nhắc này. Câu nhắc chỉ có trên web, không có trong file xuất.

Mỗi dòng gồm các nhóm cột sau (xem đầy đủ ở
`doanhThuMtdKeHoachRunner.js:describeColumns()`):

| Nhóm | Cột | Nguồn |
|---|---|---|
| Chỉ tiêu | Tổng / Bán lẻ / B2B | Tổng: nhập tay (bắt buộc). Bán lẻ/B2B: nhập tay (TUỲ CHỌN, mới bản 11.52) |
| Thực đạt (MTD) | Tổng | Tự động — domain `doanhthu_chinhanh` |
| Thực đạt (MTD) | Bán lẻ / B2B | Tự động — domain `doanhthu_nganhhang` (mới bản 11.52) |
| Thực đạt (MTD) | CTTV / Horeca / Khách buôn | Tự động — domain `banbuon_chitiet` đã có sẵn, theo `dbo.DEALER.CS_LEVEL` (giải thích đầy đủ ở mục 1.4 — KHÔNG còn nhập tay) |
| Thực đạt (MTD) | Bill | Tự động — domain `giaodich_chinhanh` (mới bản 11.52) |
| — | % hoàn thành (= Thực đạt/Chỉ tiêu) | Tính tự động |
| — | GAP 80% (= Thực đạt − Chỉ tiêu×80%) | Tính tự động (mới bản 11.52) |
| Ước thực hiện cuối tháng | Bán lẻ / Bán buôn / Tổng | Bán lẻ, Bán buôn: nhập tay (TUỲ CHỌN, mới bản 11.52 — số NHẬN ĐỊNH kinh doanh của QLKV, không tính tự động được). Tổng = Bán lẻ + Bán buôn |
| — | GAP vs Ước thực hiện (= Thực đạt − Ước thực hiện Tổng) | Tính tự động (mới bản 11.52) |
| (M-1) | Thực hiện / % +/- | Tự động — domain `doanhthu_chinhanh`, cùng ngày của tháng trước (mục 1.1) |
| (M-1) | Thực hiện bán lẻ / Thực hiện bán buôn | Tự động — domain `doanhthu_nganhhang`, cùng khoảng ngày với "(M-1) Thực hiện" (mục 1.5, bản 14.88) |
| (Y-1) | Thực hiện cùng kỳ / % +/- | Tự động — domain `doanhthu_chinhanh`, lùi 1 năm |
| (Y-1) | Thực hiện cùng kỳ bán lẻ / bán buôn | Tự động — domain `doanhthu_nganhhang`, lùi 1 năm (mục 1.5, bản 14.88) |
| Doanh số B2B trong lẻ | Thực đạt M / M-1 / Y-1 / % +/- (M-1) / % +/- (Y-1) | Tự động — domain MỚI `donhang_sku_caogiatri` (giải thích đầy đủ ở mục 1.2) — đổi tên từ "So sánh sau khi lọc B2B trong lẻ" |
| Thực đạt bán lẻ khi trừ B2B trong lẻ | Thực đạt M / M-1 / Y-1 / % +/- (M-1) / % +/- (Y-1) | Tự động — bán lẻ của từng kỳ trừ B2B trong lẻ của kỳ đó (mục 1.3) |

**Cột "Chỉ tiêu" lấy từ đâu (dành cho người xem báo cáo, không rành
kỹ thuật)** — số Chỉ tiêu KHÔNG tự tính được, do con người tự nhập mỗi
tháng tại etl-admin → **"Chỉ tiêu Doanh thu MTD theo kế hoạch"** (xem
mục 2d bên dưới để biết đúng cột cần điền). Nếu 1 siêu thị/tháng hiện
"—" ở cột Chỉ tiêu/"% hoàn thành"/"GAP 80%" — nghĩa là **CHƯA ai nhập
Chỉ tiêu cho ĐÚNG siêu thị/tháng đó**, KHÔNG phải lỗi báo cáo. Liên hệ
người lập kế hoạch để nhập bổ sung, không cần báo IT/Dev.

**Khoảng ngày MTD (bản 11.35)** — cả khi xem trên web VÀ xuất Excel/PDF,
báo cáo hiện thêm 1 dòng `periodLabel` ngay dưới tiêu đề, ghi rõ khoảng
MTD đang xem + khoảng (M-1)/(Y-1) tương ứng.

**⚠️ PHẠM VI v1 (bản 11.52) — CHƯA làm, có cân nhắc rõ lý do** (xem
VERSION.md bản 11.52 cho đầy đủ):
- **"Ước thực hiện theo trend"** (KHÁC "Ước thực hiện cuối tháng" ở trên —
  trend = trung bình Bán lẻ/ngày thực hiện × 30 ngày, cần thêm "Buôn trong
  lẻ" + số ngày thực hiện thực tế trong kỳ) — CHƯA làm, vì giá trị thông
  tin tăng thêm không nhiều so với "Ước thực hiện cuối tháng" (đã có) +
  "GAP 80%" (đã có), trong khi độ phức tạp thêm đáng kể.
- **"Buôn trong lẻ" — ĐÃ LÀM (bản mới, gọi là "B2B trong lẻ")** — xem mục
  2f. Tách doanh thu của 1 danh sách mã hàng (admin tự khai/upload qua
  etl-admin) ra khỏi "Bán lẻ" khi 1 đơn hàng có dòng mã hàng đó giá trị
  vượt "Giá trị điều kiện" khai RIÊNG cho mã hàng đó (mặc định 5 triệu,
  ĐỔI ĐƯỢC qua etl-admin, không cố định) — khớp đúng ý "Buôn trong lẻ" đã
  nêu ở bản 11.52, làm ở bản này theo yêu cầu người dùng cụ thể hơn (danh
  sách mã hàng + ngưỡng rõ ràng, có thể đổi ngưỡng mà không cần sửa code).
- **"Sữa 3A đợt 1"/"Sữa đã thực hiện đợt 1"** — theo dõi RIÊNG 1 đợt
  khuyến mãi sữa cụ thể trong file mẫu gốc, KHÔNG phải khái niệm chung của
  báo cáo MTD — KHÔNG đưa vào báo cáo này (nếu cần theo dõi lại, nên làm
  như 1 "Chiến dịch khuyến mãi" riêng, xem `bc-brg-weekly-post.md`, không
  trộn vào đây).

### 1.1. "(M-1)" so với cùng ngày của tháng trước (bản 14.97)

Người dùng chốt 25/12/2026: mọi cột (M-1) lấy **cùng ngày của tháng trước**, giống báo cáo "Doanh thu theo ngành hàng". "(Y-1)" lấy cùng ngày của năm trước.

| Đang xem | (M-1) | (Y-1) |
|---|---|---|
| 01 đến 25/12/2026 | 01 đến 25/11/2026 | 01 đến 25/12/2025 |
| 01 đến 31/12/2026 | 01 đến 30/11/2026 | 01 đến 31/12/2025 |
| 01 đến 30/03/2026 | 01 đến 28/02/2026 | 01 đến 30/03/2025 |
| 01 đến 29/02/2028 | 01 đến 29/01/2028 | 01 đến 28/02/2027 |

Ngày 29, 30, 31 không có ở tháng đích thì lấy ngày cuối của tháng đó, nên (M-1) không bao giờ lấn sang kỳ đang xem. Khi đó số ngày của 2 kỳ khác nhau (31 ngày so với
30 ngày). Dòng thời gian dưới tiêu đề luôn ghi rõ 2 khoảng ngày. Trước bản 14.97, (M-1) là khoảng liền trước cùng số ngày (01 đến 25/12 so với 06 đến 30/11).

### 1.2. Khối "Doanh số B2B trong lẻ"

Một số mã hàng (dầu ăn, bia, hoá mỹ phẩm số lượng lớn...) khi bán qua quầy
bán lẻ với SỐ LƯỢNG LỚN thực ra là khách mua sỉ (quán ăn/cửa hàng nhỏ),
không phải khách lẻ thật — "núp" trong doanh thu Bán lẻ, làm sai lệch các
chỉ số theo dõi Bán lẻ/tăng trưởng cùng kỳ. Báo cáo tự phát hiện + tách
riêng phần này dựa trên 2 điều kiện: **mã hàng nằm trong danh sách admin
khai** (etl-admin → "Chỉ tiêu Doanh thu MTD theo kế hoạch + B2B trong lẻ")
VÀ **giá trị mã hàng đó TRONG 1 ĐƠN HÀNG vượt "Giá trị điều kiện" đã khai
RIÊNG cho đúng mã hàng đó** (mặc định 5.000.000đ, admin tự đổi được theo
từng mã hàng, không cố định — xem mục 2f để biết cách đổi). Đơn hàng đạt
cả 2 điều kiện hiện ở khối "Doanh số B2B trong lẻ" để theo dõi độ
lớn/xu hướng qua các kỳ.

⚠️ **SỬA bản 17/12/2026 (theo yêu cầu người dùng)** — TRƯỚC bản này, phần
"B2B trong lẻ" này bị TRỪ khỏi "Thực đạt (MTD) — Bán lẻ" và CỘNG vào
"Thực đạt (MTD) — B2B" ở đầu bảng. **TỪ bản 17/12/2026, KHÔNG còn
trừ/cộng vào 2 cột đó nữa** — "Thực đạt (MTD) — Bán lẻ"/"— B2B" ở đầu
bảng nay lấy THẲNG số thô của domain `doanhthu_nganhhang` (TRANS_CODE
221/222 cho Bán lẻ, 211/212 cho B2B/Bán buôn — xem mục 2b), KHÔNG qua
điều chỉnh nào — nguyên văn người dùng: *"Chỉ cần bán lẻ không trừ B2B
trong bán lẻ và Bán buôn B2B không cộng thêm B2B trong bán lẻ là được vì
đã tách bán lẻ B2B để nhận biết"*. Khối "Doanh số B2B trong lẻ" này vẫn
GIỮ NGUYÊN (để nhận biết/theo dõi riêng độ lớn), chỉ KHÔNG còn trộn vào 2
cột GỐC nữa.

**Đơn đã huỷ (bản 14.93)**: bill đã huỷ trên DSMART thì không tính, kể cả huỷ sau khi đã lên báo cáo. Huỷ trong hôm nay hoặc hôm qua thì hết trên báo cáo sau khoảng 15 đến 30 phút, ngày
cũ hơn trong tháng thì trễ nhất sáng hôm sau. Chi tiết: `hướng_dẫn_báo_cáo.md` mục 16.3. Áp dụng cho khối B2B trong lẻ và sheet "Mã hàng B2B trong bán lẻ".
Sheet "Mã hàng B2B trong bán lẻ": mỗi đơn chỉ hiện 1 lần (bản 14.97). Trước đó đơn của tháng đã đóng hiện 2 lần và cộng gấp đôi ở dòng tổng; sheet "Theo dõi doanh thu" không bị.

### 1.3. Khối "Thực đạt bán lẻ khi trừ B2B trong lẻ"

Gộp sẵn phép trừ cho người xem khỏi phải tự tính. Cả 3 cột M, M-1, Y-1 cùng một công thức:

**Bán lẻ của kỳ đó − Doanh số B2B trong lẻ (mục 1.2) của kỳ đó.**

- Cột M khác cột "Thực đạt (MTD) — Bán lẻ" ở đầu bảng: cột đầu bảng là bán lẻ gốc, chưa trừ B2B trong lẻ. Cột M không để số âm khi bán lẻ gốc
  không âm (2 nguồn có thể lệch nhịp trong ngày).
- Bản 14.88 (người dùng chốt 24/12/2026): M-1 và Y-1 lấy từ cột bán lẻ của kỳ đó (mục 1.5). Trước đó lấy từ tổng doanh thu nên lẫn cả bán buôn,
  làm % sai ở siêu thị bán buôn nhiều (ví dụ ST Thanh Xuân, ST Phạm Ngọc Thạch).
- Kỳ nào chưa có số bán lẻ thì ô để trống.

2 cột "% +/- (M-1)"/"% +/- (Y-1)" của
khối này tính GIỐNG Y HỆT mọi cột %+/- khác trong báo cáo: `(M − M-1 hoặc
Y-1) ÷ (M-1 hoặc Y-1) × 100`, không có công thức riêng nào khác.

### 1.4a. Công thức CHÍNH XÁC của 4 nhóm "Thực đạt (MTD)" (TRANS_CODE)

**Ghi đủ chi tiết để đối chiếu lại không cần hỏi Dev** (theo quy định bắt
buộc CLAUDE.md — mục này bổ sung sau khi người dùng hỏi trực tiếp "Báo
cáo MTD bán lẻ và bán B2B bạn lấy các giao dịch nào" và phát hiện câu trả
lời trong chat CHƯA được ghi vào tài liệu).

Tất cả 4 nhóm dưới đây đều đọc từ `dbo.STRANS` (CSDL DSMART16), lọc
`STATUS <> 'D'` (loại giao dịch đã Huỷ), đo bằng `AMOUNT + SURPLUS`
(SURPLUS = lãi gộp POS tự tính) trừ khi ghi chú khác:

1. **"Thực đạt (MTD) — Tổng"** (domain `doanhthu_chinhanh`) — TRANS_CODE
   **211 + 221 + 232** (bán — 211=bán buôn, 221=bán lẻ, 232=chưa xác
   nhận rõ nghĩa cụ thể) **TRỪ 212 + 222** (trả hàng tương ứng).
2. **"Thực đạt (MTD) — Bán lẻ"** (domain `doanhthu_nganhhang`) — CHỈ
   TRANS_CODE **221 trừ 222** (KHÔNG gồm 211/212/232) — công thức con
   của domain `doanhthu_nganhhang` (gộp theo Mã hàng/Ngành hàng, KHÁC
   bảng nguồn với cột "Tổng" ở trên nhưng CÙNG công thức 221/222, nên về
   lý thuyết luôn ra CÙNG 1 SỐ như tính trực tiếp 221/222 trên
   `doanhthu_chinhanh` — nếu lệch, nguyên nhân là ĐỘ TRỄ đồng bộ khác
   nhau giữa 2 job ETL, không phải khác công thức).
3. **"Thực đạt (MTD) — B2B"** (domain `doanhthu_nganhhang`, cột
   `DoanhThuBanBuon`) — CHỈ TRANS_CODE **211 trừ 212** — là SỐ THÔ bán
   buôn CHUNG, KHÔNG phân biệt khách hàng, KHÁC HẲN 2 khái niệm sau.
4. **"Thực đạt (MTD) — CTTV"/"Horeca"/"Khách buôn"** (domain
   `banbuon_chitiet`) — CŨNG TRANS_CODE **211 trừ 212**, nhưng nối sang
   `dbo.DEALER` qua `OSTK_ID` (`OSTK_TYPE` là '04' hoặc trống) để biết ĐÚNG khách hàng,
   chia nhóm theo `DEALER.CS_LEVEL` (1=Horeca, 2=CTTV, 3=Khách buôn) —
   xem mục 1.4 ngay dưới.
5. **Khối "Doanh số B2B trong lẻ"** (mục 1.2) — KHÁC HẲN cả 4 nhóm trên
   — CHỈ TRANS_CODE **221** (bán lẻ), lọc tiếp theo mã hàng + ngưỡng giá
   trị đơn hàng riêng từng mã (`etl.B2BTrongLeSkus`), xem mục 1.2.

**Lưu ý quan trọng khi đối chiếu**: nhóm 4 (CTTV + Horeca + Khách buôn) cộng lại phải bằng nhóm 3 (B2B), trừ phần khách chưa phân hạng CS_LEVEL
mà báo cáo đã cảnh báo (xem mục 1.4). Riêng "Doanh số B2B trong lẻ" (nhóm 5, mã 221) nằm trong Bán lẻ, không cộng trừ với nhóm 3 và 4.

### 1.4b. Kho PHẢI LOẠI TRỪ khỏi TOÀN BỘ báo cáo này (bản mới, 21/12/2026 — SỬA LỖI THẬT)

**Lỗi đã xảy ra**: người dùng đối chiếu card "Tổng doanh thu toàn hệ
thống" của "Báo cáo doanh thu cuối ngày" (36.092.684.223đ Khối Mart +
6.437.334.643đ Khối Minimart = 42.530.018.866đ) với dòng "Tổng toàn
chuỗi" của báo cáo NÀY CÙNG kỳ (42.646.901.866đ) — lệch
**116.883.000đ**, đúng bằng doanh thu của các mã Điểm khai
`LoaiChuoi='KHO'` ở "Ánh xạ Điểm - STK_ID" đã bị LẪN vào.

**Nguyên nhân**: 4 nhóm "Thực đạt (MTD)" ở mục 1.4a đều cộng dồn theo MÃ
ĐIỂM qua `lib/diemStkMapping.js` (`remapRowsToDiem()`/`buildStkIdLookup()`/
`buildBuIdLookup()`) — các hàm DÙNG CHUNG này duyệt **TOÀN BỘ**
`etl.DiemStkMapping` đang `IsActive=1`, KHÔNG tự loại mã Điểm nào khai
Kho (đúng thiết kế — nhiều báo cáo khác CẦN thấy Kho như 1 dòng dữ liệu
riêng, vd domain `tonkho_sku`). Vòng lặp CHÍNH của báo cáo này
(`runDoanhThuMtdKeHoach()`, `lib/doanhThuMtdKeHoachRunner.js`) trước đây
duyệt thẳng `actualByDiem.values()` KHÔNG lọc Kho — khác hẳn "Báo cáo
doanh thu cuối ngày" (đã lọc đúng qua `groupBy.excludeValues: ['KHO']` ở
`lib/compositeReportRunner.js` từ bản 11.3) — nên dòng "Tổng toàn chuỗi"/
"NSO"/"LFL" VÀ từng dòng siêu thị của báo cáo NÀY đều LẪN cả doanh thu
Kho, trong khi "Báo cáo doanh thu cuối ngày" đã đúng từ trước.

**Theo ĐÚNG quy tắc CLAUDE.md** "Mọi báo cáo (TRỪ 'Báo cáo tổng hợp
doanh thu siêu thị' HCRC/LĐTĐ) PHẢI LOẠI TRỪ Kho — chỉ tính Mart/
Minimart" — báo cáo "Theo dõi doanh thu MTD theo kế hoạch" KHÔNG nằm
trong 2 ngoại lệ đó, nên PHẢI loại Kho giống "Báo cáo doanh thu cuối
ngày".

**Cách sửa** — thêm hàm `isKhoMaDiem(diemMapping, maDiem)` dùng CHUNG,
áp dụng ở ĐỦ 4 nơi gộp theo mã Điểm trong file:
1. `fetchActualTotalMap()` — lọc Kho NGAY TỪ ĐÂY, loại Kho khỏi
   `actualByDiem`/`lastYearMap`/`lastMonthMap`/`customMap` → vòng lặp
   chính (chỉ duyệt `actualByDiem.values()`) tự động KHÔNG còn thấy Kho
   nữa → dòng "Tổng toàn chuỗi"/"NSO"/"LFL" (tính từ `rows` đã lọc) tự
   đúng theo, không cần sửa thêm ở `buildGroupRow()`.
2. `fetchBanBuonByMaDiem()` (CTTV/Horeca/Khách buôn) — loại Kho NGAY khi
   gặp, **KHÔNG cộng vào `unclassifiedTotal`** (khác hẳn STK_ID chưa ánh
   xạ/CapKhach chưa phân hạng — đó là CẢNH BÁO "thiếu dữ liệu", còn Kho
   là CỐ Ý không tính, gộp chung sẽ khiến admin tưởng nhầm đang thiếu ánh
   xạ DEALER).
3. `fetchB2BTrongLeByMaDiem()` (B2B trong lẻ cộng theo mã Điểm) — lọc Kho
   CHỈ LÀ PHÒNG VỆ, hiện KHÔNG load-bearing: kết quả hàm này chỉ được
   đọc (`b2bByMaDiem.get(maDiem)`) BÊN TRONG vòng lặp chính, vòng lặp đó
   CHỈ duyệt `actualByDiem.values()` (đã lọc Kho ở bước 1) nên Kho không
   bao giờ được tra tới giá trị này dù có lọc ở đây hay không. VẪN lọc
   tại nguồn cho nhất quán VÀ để không trở thành lỗi ẩn nếu sau này có ai
   đổi vòng lặp chính sang duyệt theo nguồn khác — nếu sửa vòng lặp chính
   theo hướng đó, PHẢI kiểm tra lại đúng điểm này có còn đủ hay không.
4. `fetchB2BTrongLeChiTiet()` (sheet "Mã hàng B2B trong bán lẻ", liệt kê
   TỪNG đơn hàng) — đây là **SỬA THẬT CẦN THIẾT**, không phải phòng vệ:
   sheet này KHÔNG đi qua vòng lặp chính nên nếu Kho có đơn bán lẻ
   (221) đủ điều kiện B2B trong lẻ, nó sẽ lọt thẳng vào sheet này nếu
   không lọc riêng.

**Cách kiểm tra sau khi triển khai**: mở lại "Báo cáo doanh thu cuối
ngày" và "Theo dõi doanh thu MTD theo kế hoạch" CÙNG 1 khoảng ngày —
dòng "Tổng toàn chuỗi" (báo cáo MTD) phải khớp ĐÚNG (Khối Mart + Khối
Minimart) của báo cáo doanh thu cuối ngày (chỉ lệch vài chục đồng do làm
tròn thập phân, KHÔNG còn lệch hàng chục/trăm triệu như trước).

### 1.4. Cột "Thực đạt (MTD) — CTTV"/"Horeca"/"Khách buôn"

TÍNH TỰ ĐỘNG (không còn nhập tay) từ đúng dữ liệu khách hàng bán buôn đã
phân hạng trên DSMART16 — mỗi khách bán buôn có 1 "Cấp khách" (1 = Horeca,
2 = CTTV, 3 = Khách buôn), cộng dồn doanh thu theo đúng cấp đó, theo đúng
khoảng MTD đang xem (CHỈ kỳ hiện tại, không có M-1/Y-1 cho 3 cột này).
Siêu thị không có giao dịch bán buôn nào trong kỳ → hiện **`0`** (không
phải "—", vì đó là trạng thái bình thường của 1 siêu thị thuần bán lẻ).
**CTTV + Horeca + Khách buôn phải bằng cột "Thực đạt (MTD) — B2B"** (bản 14.91). Cả hai đều là bán buôn (mã giao dịch 211 trừ 212), không tính
phiếu đã huỷ. Chỉ được lệch khi:
- Phiếu không gắn khách, hoặc khách chưa khai Cấp khách trên DSMART16: 3 cột cộng lại **thấp hơn** B2B, báo cáo hiện cảnh báo kèm số tiền.
- 2 job đồng bộ chưa chạy cùng lúc: lệch nhỏ ở số hôm nay, hết sau khoảng 15 đến 30 phút.
- Vừa huỷ phiếu bán buôn: 3 cột cập nhật sau khoảng 30 phút tới 2 giờ, vì hệ thống chờ để chắc phiếu đã huỷ thật, không phải DSMART đang thiếu số. Phiếu của tháng trước thì chờ khoảng
  24 giờ.
- Phiếu **cũ hơn 7 ngày** bị sửa hoặc huỷ: 3 cột cập nhật trong đêm, còn B2B và Bán lẻ thì không, vì nguồn `doanhthu_nganhhang` chỉ đọc lại 7 ngày
  gần nhất. Nguồn đó cũng không tự bỏ số khi 1 ngành hàng của siêu thị bị huỷ hết phiếu trong ngày.

Trước bản 14.91, 3 cột này tính cả phiếu bán buôn đã huỷ và không cập nhật lại phiếu sửa, huỷ, trả hàng của các ngày trước, nên cộng lại **cao hơn** B2B.
Trước bản 14.92, phiếu có khách thật nhưng ô loại đối tượng (`OSTK_TYPE`) để trống bị bỏ sót khỏi 3 cột mà không có cảnh báo.

### 1.5. "(M-1)", "(Y-1)" tách bán lẻ và bán buôn (bản 14.88)

4 cột: "(M-1) Thực hiện bán lẻ", "(M-1) Thực hiện bán buôn", "(Y-1) Thực hiện cùng kỳ bán lẻ", "(Y-1) Thực hiện cùng kỳ bán buôn".

- **Bán lẻ** = mã giao dịch 221 trừ 222. **Bán buôn** = 211 trừ 212. Giống hệt cột "Bán lẻ" và "B2B" của kỳ này, chỉ khác khoảng ngày (mục 1.1).
- Bán lẻ gồm cả phần "B2B trong lẻ". Bán buôn là bán buôn khai đúng mã giao dịch.
- Bán lẻ + bán buôn có thể lệch nhẹ so với cột "Thực hiện" của kỳ đó: tổng tính cả mã 232, và 2 nguồn đồng bộ riêng (mục 2b). Siêu thị nào
  có doanh thu theo ngành hàng lệch hơn 0,5% so với cột "Thực hiện" thì báo cáo hiện cảnh báo kèm tên, vì có thể thiếu ngày đồng bộ.
- **Ô để trống**: kỳ đó siêu thị không có doanh thu, hoặc dữ liệu quá khứ chưa có số tách bán lẻ, bán buôn. Có siêu thị thiếu số tách thì dòng tổng
  cũng để trống, không cộng thiếu, và báo cáo hiện cảnh báo kèm tên siêu thị. File Excel, PDF không in cảnh báo.
- Các cột "% +/-" ngay sau vẫn so theo tổng doanh thu.

## 2. Nguồn dữ liệu

### 2a. "Thực đạt" Tổng + so (M-1)/(Y-1) — domain ĐÃ CÓ `doanhthu_chinhanh`

Dùng CHUNG domain gốc đang phục vụ 4 báo cáo "Doanh thu cuối ngày"
LDTD/HCRC (xem "báo cáo doanh thu cuối ngày.md") — KHÔNG cần VIEW/job mới.
Cộng dồn đúng khoảng ngày yêu cầu (MTD/lùi 1 tháng/lùi 1 năm), remap theo
mã Điểm qua `lib/diemStkMapping.js:remapRowsToDiem()` (tái dùng nguyên
vẹn).

### 2b. "Thực đạt" tách Bán lẻ/B2B — domain ĐÃ CÓ `doanhthu_nganhhang` (bản 11.52)

1 dòng/siêu thị/NGÀNH HÀNG/ngày, có sẵn 2 measure `DoanhThuBanLe`/
`DoanhThuBanBuon` (dùng CHUNG domain đang phục vụ "Doanh thu tổng hợp theo
siêu thị HCRC", xem `lib/doanhThuTongHopHcrcRunner.js`) — cộng dồn theo
STK_ID (bỏ DEPT_ID) rồi remap về mã Điểm. Từ bản 14.88 đọc thêm khoảng ngày M-1 và Y-1 của domain này (mục 1.5).

⚠️ "Thực đạt — Tổng" LUÔN lấy từ `doanhthu_chinhanh` (mục 2a, nguồn đã qua
kiểm chứng) làm số GỐC — "Bán lẻ"/"B2B" ở đây CHỈ để hiển thị chi tiết,
có thể lệch vài đồng so với Tổng do 2 VIEW nguồn khác nhau (làm tròn/thời
điểm đồng bộ) — KHÔNG coi Bán lẻ + B2B phải khớp tuyệt đối Tổng.

### 2c. "Bill" — domain ĐÃ CÓ `giaodich_chinhanh` (bản 11.52)

Khoá BU_ID (= mã Điểm gốc) — dịch qua
`lib/closedStores.js:sumTransactionsByStore()`, measure `SoGiaoDich`.

**Cách đếm**: số bill bán (mã giao dịch 211, 221, 232) trừ số bill trả (212, 222), gồm cả bán lẻ lẫn bán buôn, theo từng ngày rồi cộng lại.

**Chỉ đếm ngày mà siêu thị có doanh thu được tính vào báo cáo (bản 14.86)**, cho cả 3 cột Bill (kỳ này, M-1, Y-1). Nguồn chỉ ghi bill theo mã
điểm, còn doanh thu tính theo mã kho đang khai ở "Ánh xạ Điểm - STK_ID". Siêu thị đã đổi kho thì doanh thu ở kho cũ không được tính, nên bill
của kho cũ cũng không được đếm và ô để trống. Riêng ngày mà cả kho cũ lẫn kho mới cùng bán thì không tách được, đếm hết bill của ngày đó. Trước
bản này, điểm 278 làm số bill cùng kỳ 01-23/12/2025 dư 2.797.

### 2d. "Chỉ tiêu" + các cột nhập tay mới — domain ĐÃ CÓ `sales-targets-doanhthu-mtd`

1 dòng/siêu thị/tháng, nhập qua etl-admin trang **"Chỉ tiêu Doanh thu MTD
theo kế hoạch"** (`/sales-targets-doanhthu-mtd`, mount ở `etl/server.js`,
dùng lại NGUYÊN component `SalesTargetsPage.jsx` + cơ chế "generic shape"
đã có ở `etl/lib/salesTargetsImport.js:parseGenericShape()`).

**Cách thêm cột mới (bản 11.52) — KHÔNG cần sửa code import**: định dạng
"generic" chỉ bắt buộc 2 cột `MaSieuThi`/`Thang` (dạng `YYYY-MM`), MỌI cột
khác trong file Excel tự động trở thành 1 "chỉ tiêu"/giá trị riêng, lưu
NGUYÊN tên cột vào `TargetsJson` (xem `parseGenericShape()`). Các cột MỚI
TUỲ CHỌN mà `doanhThuMtdKeHoachRunner.js` tự đọc nếu có — thêm ĐÚNG tên cột
sau vào file Excel nhập (không bắt buộc, để trống cột/dòng nào thì báo
cáo hiện "—" đúng dòng đó, không lỗi):

| Tên cột trong Excel | Field đọc trong code | Ý nghĩa |
|---|---|---|
| `ChiTieuDoanhThu` | `target.ChiTieuDoanhThu` | Chỉ tiêu TỔNG (đã có từ bản 11.33, BẮT BUỘC nếu muốn có cột "Chỉ tiêu"/% hoàn thành) |
| `ChiTieuBanLe` | `target.ChiTieuBanLe` | Chỉ tiêu Bán lẻ (TUỲ CHỌN) |
| `ChiTieuB2B` | `target.ChiTieuB2B` | Chỉ tiêu B2B (TUỲ CHỌN) |
| `CTTV`/`Horeca`/`KhachBuon` | ~~`target.CTTV`/`.Horeca`/`.KhachBuon`~~ | **KHÔNG CÒN ĐƯỢC ĐỌC** (từ bản mới, xem mục 2j) — báo cáo nay TÍNH TỰ ĐỘNG 3 cột này từ domain `banbuon_chitiet`. Vẫn có thể upload (hạ tầng import KHÔNG đổi), nhưng giá trị nhập vào 3 cột này bị BỎ QUA hoàn toàn, không ảnh hưởng báo cáo. |
| `UocThucHienBanLe` | `target.UocThucHienBanLe` | "Ước thực hiện cuối tháng" — Bán lẻ (TUỲ CHỌN, QLKV tự ước) |
| `UocThucHienBanBuon` | `target.UocThucHienBanBuon` | "Ước thực hiện cuối tháng" — Bán buôn (TUỲ CHỌN, QLKV tự ước) |

Giá trị KHÔNG phải số (ô trống, chữ) bị bỏ qua (coi như chưa nhập, hiện
"—"), không làm lỗi cả dòng.

### 2e. LFL/NSO — `etl.NsoStores` (ĐÃ CÓ SẴN)

Dùng CHUNG danh sách "Siêu thị NSO" đang phục vụ 2 báo cáo "Doanh thu theo
ngành hàng" (`lib/nsoStores.js:loadNsoMaDiemSet()`) — KHÔNG tạo bảng/trang
quản lý mới. Mã Điểm KHÔNG có trong danh sách (hoặc đã "Khoá") → mặc định
LFL.

### 2f. "B2B trong lẻ" — domain MỚI `donhang_sku_caogiatri` (bản mới)

**Nghiệp vụ (giải thích đầy đủ bằng lời) — xem mục 1.2.** Phần dưới đây
CHỈ liệt kê nguồn/kỹ thuật.

**VIEW nguồn** — `V_HCRC_DONHANG_SKU_CAOGIATRI` trên CẢ DSMART16 (Live)
VÀ DSMART16_EOM (Lịch sử) — xem SQL đầy đủ + lý do công thức ở
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị cao
(Script A+B, DSMART16 + DSMART16_EOM).sql`. VIEW CHỈ lọc theo 1 "SÀN KỸ
THUẬT" cố định 1.000.000đ (`WHERE x.AMOUNT > 1000000`) — KHÔNG lọc cứng
theo mã hàng nào (để danh sách mã hàng tự quản lý được qua etl-admin mà
không cần sửa VIEW) VÀ KHÔNG áp ngưỡng kinh doanh thật (5tr/6tr...) nữa —
mỗi dòng ra đúng 1 ĐƠN HÀNG riêng (`MaThucThe` = STK_ID+SKU_ID+NGÀY+TRANS_NUM
— PHẢI có NGÀY, TRANS_NUM riêng lẻ không duy nhất qua các ngày khác nhau,
xem chú thích đầy đủ ở VIEW nguồn), kèm 2 cột đo lường `AmountSoNguong`
(=AMOUNT, CHỈ dùng để so ngưỡng) và `GiaTriDonHang` (=AMOUNT+SURPLUS, dùng
để cộng dồn hiển thị) — việc so ngưỡng kinh doanh thật làm Ở TẦNG
rp-server (xem bước 3 dưới).

**⚠️ SỬA LỖI THẬT (bản mới) — VIEW thiếu `MaHangHienThi` (SKU_CODE)** —
phát hiện qua người dùng báo cáo "nghiệp vụ thấy nhiều B2B trong lẻ mỗi
tháng nhưng báo cáo M/M-1 đều ra 0", xác nhận bằng SQL thật đối chiếu
`SKU_DEF`: cột `MaHang` của VIEW xuất `SKU_ID` (mã nội bộ DSMART, vd
"292163670000"), trong khi `etl.B2BTrongLeSkus.MaHang` (mã admin khai, vd
"2002216367") là `SKU_CODE` — 2 ID KHÁC HẲN NHAU, không bao giờ khớp được
dù dữ liệu KM thật rất nhiều mỗi ngày (ĐÚNG lớp lỗi "SKU_ID vs SKU_CODE"
đã gặp ở domain `doanhthu_sku_nganhhang`). Đã thêm JOIN `SKU_DEF` + cột
MỚI `MaHangHienThi` (=SKU_CODE, ĐÃ RTRIM) vào VIEW (giữ nguyên `MaHang`),
thêm vào `dimensionColumns` của job đồng bộ
(`etl/scripts/seedDonHangSkuCaoGiaTriSync.js`), và sửa
`fetchB2BTrongLeByMaDiem()` (`lib/doanhThuMtdKeHoachRunner.js`) khớp qua
CẢ 2 cột `MaHang`/`MaHangHienThi`. **BẮT BUỘC chạy
`etl/scripts/resyncDonHangSkuCaoGiaTriWatermark.js --confirm` SAU KHI**
chạy lại VIEW — dữ liệu ĐÃ đồng bộ trước đó KHÔNG tự có `MaHangHienThi`
(không resync thì (M)/(M-1)/(Y-1) vẫn ra 0 dù VIEW đã sửa đúng).

**Ngưỡng cấu hình được (bản mới, theo yêu cầu người dùng)** — ngưỡng kinh
doanh KHÔNG còn cố định "5 triệu" trong VIEW/code nữa, mà nằm ở cột
`GiaTriDieuKien` của BẢNG `etl.B2BTrongLeSkus` — **RIÊNG TỪNG MÃ HÀNG**
(không phải 1 số chung cho cả danh sách). Muốn đổi ngưỡng (vd "6 triệu"
thay cho "5 triệu") — CHỈ cần sửa số ở cột "Giá trị điều kiện" trong file
upload rồi nhập lại ở etl-admin, KHÔNG cần ai sửa/chạy lại VIEW hay deploy
code. Giá trị này PHẢI ≥ "sàn kỹ thuật" 1.000.000đ của VIEW nguồn (thấp
hơn sẽ bị từ chối ngay ở bước nhập file — xem
`etl/lib/b2bTrongLeSkusImport.js:SAN_KY_THUAT`) — muốn đặt ngưỡng kinh
doanh THẤP HƠN 1.000.000đ (hiếm) mới cần hạ sàn này, lúc đó MỚI cần sửa
VIEW như cách cũ.

**Danh sách mã hàng "B2B trong lẻ"** — bảng `etl.B2BTrongLeSkus`, quản lý
qua etl-admin trang **"Chỉ tiêu Doanh thu MTD theo kế hoạch + B2B trong
lẻ"** (`/sales-targets-doanhthu-mtd` — bản 12.67, gộp GIAO DIỆN với trang
"Chỉ tiêu Doanh thu MTD theo kế hoạch" ở trên vì cùng phục vụ 1 báo cáo;
2 bảng đích vẫn tách biệt hoàn toàn, chỉ gộp màn hình — xem
`etl-admin/src/pages/MtdKeHoachChiTieuPage.jsx`; URL cũ `/b2b-trongle-skus`
vẫn hoạt động, tự chuyển hướng sang trang gộp) — admin tự upload/bổ sung
(cập nhật/thêm theo Mã hàng, chỉ xoá mã không có trong file khi chọn "Thay toàn bộ"). Cách nhập lại file (cập nhật, giữ cột thiếu, "Thay toàn bộ"): xem mục 16.1 của `hướng_dẫn_báo_cáo.md`. Mỗi mã hàng khai phạm vi áp dụng theo mã Điểm:
`MaDiemApDung` = "All" (mọi siêu thị, mặc định) hoặc danh sách mã Điểm cụ
thể; `MaDiemLoaiTru` (CHỈ có ý nghĩa khi `MaDiemApDung`="All") = danh sách
mã Điểm bị loại khỏi phạm vi "All" — xem
`rp-server/lib/b2bTrongLeSkus.js:matchesScope()` — và `GiaTriDieuKien`
(ngưỡng RIÊNG, xem mục trên).

**Cách tính trong `doanhThuMtdKeHoachRunner.js`**:
1. Đọc domain `donhang_sku_caogiatri` (1 dòng/mã kho/mã hàng/ĐƠN HÀNG) cho
   CẢ 3 khoảng ngày (hiện tại/M-1/Y-1, giống domain `doanhthu_chinhanh`).
2. Dịch mã kho (STK_ID) → mã Điểm qua `buildStkIdLookup()`.
3. Đối chiếu từng (mã Điểm, mã hàng) với danh sách `etl.B2BTrongLeSkus` +
   phạm vi áp dụng — mã hàng KHÔNG khớp danh sách/phạm vi bị loại (vẫn
   tính nguyên vào Bán lẻ như trước, KHÔNG coi là B2B trong lẻ) — RỒI so
   `AmountSoNguong` của ĐÚNG đơn hàng đó với `GiaTriDieuKien` của ĐÚNG mã
   hàng đó, đơn hàng KHÔNG vượt ngưỡng cũng bị loại.
4. Tổng `GiaTriDonHang` của các đơn hàng ĐẠT (bước 3) mỗi mã Điểm/kỳ —
   **TRỪ khỏi "Thực đạt — Bán lẻ"**, **CỘNG vào "Thực đạt — B2B"** hiện có
   (xác nhận người dùng) + hiện ở khối cột RIÊNG "So sánh sau khi lọc B2B
   trong lẻ" (theo dõi độ lớn/xu hướng B2B trong lẻ qua các kỳ, ĐỘC LẬP
   với cột Bán lẻ/B2B đã điều chỉnh).

⚠️ Domain này dùng CHUNG `useCu=false` (mã kho hiện tại) cho CẢ 3 kỳ hiện
tại/M-1/Y-1 — ĐÚNG quy ước đã có sẵn của báo cáo này (xem
`fetchActualTotalMap()`), KHÔNG áp dụng kiểm tra "đổi mã kho" riêng cho
Y-1 như 1 số báo cáo khác (vd "Doanh thu cuối ngày").

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Xác nhận domain `doanhthu_chinhanh`/`doanhthu_nganhhang`/`giaodich_chinhanh` đã chạy ổn (dùng chung báo cáo khác) — KHÔNG cần làm gì thêm nếu đã có | — |
| 2 | `git pull origin main` | IT/Dev |
| 3 | `cd rp-server && pm2 restart hcrc-rp-server` (sửa `lib/doanhThuMtdKeHoachRunner.js`) | IT/Dev |
| 4 | `cd rp-server && node scripts/seedDoanhThuMtdKeHoachReports.js` — gộp về 1 ReportId, ẩn 2 ReportId cũ | IT/Dev |
| 5 | Kiểm tra quyền xem ReportId `bc-doanhthu-mtd-all` (Hệ thống → Phân quyền) — GIỮ NGUYÊN nếu đã gán trước đó, không cần gán lại | Admin rp-user |
| 6 | (TUỲ CHỌN) Vào etl-admin → "Chỉ tiêu Doanh thu MTD theo kế hoạch", tải lại file Excel THÊM các cột mới ở mục 2d nếu muốn có đủ CTTV/Horeca/Khách buôn/Ước thực hiện/Chỉ tiêu Bán lẻ-B2B | Người lập kế hoạch |
| 7 | Vào etl-admin → "Siêu thị NSO", xác nhận đã khai đủ mã Điểm mới mở | Admin etl-admin |
| 8 | Chạy `etl-db/schema.sql` (tạo bảng `etl.B2BTrongLeSkus`) — **CÓ ĐỔI SCHEMA, chạy TRƯỚC bước 2/3** | DBA |
| 9 | Chạy `etl-db/grants.sql` (GRANT SELECT thêm cho `etl_diem_stk_reader`) | DBA |
| 10 | Chạy Script A (`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị cao (Script A+B, DSMART16 + DSMART16_EOM).sql`) trên `DSMART16` | DBA |
| 11 | (TUỲ CHỌN, cho "(M-1)"/"(Y-1)" của khối B2B trong lẻ) — chạy Script B (CÙNG file trên) trên `DSMART16_EOM` + thêm 1 step gọi `sp_HCRC_RebuildDonHangSkuCaoGiaTriView` vào job SQL Agent đã có (xem chú thích cuối file SQL) | DBA |
| 12 | `node etl/scripts/seedDonHangSkuCaoGiaTriSync.js` (hoặc `--with-history` nếu đã làm bước 11) | IT/Dev |
| 13 | Vào etl-admin → "Vai trò", gán quyền xem/sửa menu "Danh sách B2B trong lẻ" cho nhóm cần dùng | Admin etl-admin |
| 14 | Vào etl-admin → "Danh sách B2B trong lẻ", upload file danh sách mã hàng B2B trong lẻ (tải file mẫu, điền Mã hàng + phạm vi áp dụng/loại trừ + "Giá trị điều kiện" nếu muốn khác 5.000.000đ mặc định) | Người lập kế hoạch |

## 4. Kiểm tra sau khi triển khai

1. Mở báo cáo "Theo dõi doanh thu MTD theo kế hoạch" — không chọn bộ lọc,
   phải thấy chi tiết từng siêu thị, rồi 3 dòng tổng hợp "Tổng toàn
   chuỗi"/"NSO"/"LFL" Ở CUỐI bảng (bản 12.16 — trước đó ở ĐẦU bảng) — số
   MTD (đầu tháng hiện tại → hôm nay).
2. Xác nhận "Tổng toàn chuỗi" = "NSO" + "LFL" ở MỌI cột số (cộng dồn đúng).
3. Cột "Bán lẻ"/"B2B" (Thực đạt) + "Bill" phải tự có số NGAY (không cần
   nhập gì thêm) — nếu ra "—"/0 toàn bộ, kiểm tra lại domain
   `doanhthu_nganhhang`/`giaodich_chinhanh` đã đồng bộ đủ chưa.
4. Sau khi nhập Chỉ tiêu cho 1 vài siêu thị — mở lại báo cáo, xác nhận
   cột "Chỉ tiêu"/"% hoàn thành"/"GAP 80%" của ĐÚNG các siêu thị đó có số
   (siêu thị chưa nhập hiện "—", không phải 0/lỗi).
5. Sau khi nhập thêm Ước thực hiện cho 1 vài siêu thị — xác nhận ĐÚNG cột
   đó + "GAP vs Ước thực hiện" có số ở ĐÚNG siêu thị vừa nhập, các siêu
   thị khác vẫn "—". **CTTV/Horeca/Khách buôn KHÔNG còn liên quan tới việc
   nhập Excel ở bước này** — 3 cột đó nay TÍNH TỰ ĐỘNG (xem mục 2j, bản
   mới, VÀ mục kiểm tra 11c bên dưới) — dù có/không nhập CTTV/Horeca/
   KhachBuon vào Excel, báo cáo vẫn ra số tự động như nhau.
6. Xác nhận cột "(M-1) Thực hiện"/"% +/-" có số (so với cùng khoảng ngày
   tháng trước) và "(Y-1)" vẫn đúng như trước (không bị đổi do refactor).
6b. Xác nhận 4 cột bán lẻ, bán buôn của (M-1), (Y-1) có số, và bán lẻ + bán buôn gần bằng cột "Thực hiện" cùng kỳ. Để trống cả
   cột nghĩa là dữ liệu quá khứ chưa có số tách (mục 1.5).
7. Vào "Siêu thị NSO", thêm 1 mã Điểm mới — mở lại báo cáo, xác nhận mã đó
   chuyển từ dòng "LFL" sang được TÍNH vào dòng "NSO" (và dòng "LFL" giảm
   tương ứng).
8. Đối chiếu vài dòng với file Excel mẫu người dùng gửi ("0_Thực đạt
   MTD...") cho các cột ĐÃ LÀM — báo lại nếu số lệch nhiều (ngoài phần
   CHƯA LÀM đã nêu ở mục 1).
9. Vào etl-admin → "Chỉ tiêu Doanh thu MTD theo kế hoạch + B2B trong lẻ"
   (bản 12.67 — menu gộp, phần "Danh sách B2B trong lẻ" nằm ở nửa dưới
   trang) — upload thử file mẫu (nút "Tải file mẫu"), xác nhận hiện đúng
   danh sách vừa nhập + xoá được
   từng dòng/xoá hàng loạt.
10. Mở báo cáo "Theo dõi doanh thu MTD theo kế hoạch" — xác nhận có khối
    cột MỚI "Doanh số B2B trong lẻ" (banner riêng, 5 cột: Thực đạt
    M/M-1/Y-1 + 2 cột %) ở CUỐI bảng — nếu danh sách B2B trong
    lẻ vừa upload có mã hàng + siêu thị nào thật sự có đơn hàng vượt
    "Giá trị điều kiện" đã khai cho mã hàng đó trong kỳ đang xem, cột
    "Thực đạt M" phải có số >0 ở đúng siêu thị đó.
11b. Xác nhận 4 cột MỚI "(M-1) Thực hiện - bill"/"% +/-"/"(Y-1) Thực
    hiện - bill"/"% +/-" (bản mới, mục 2g bên dưới) đã có số NGAY (không
    cần nhập gì thêm, cùng nguồn tự động `giaodich_chinhanh` như cột
    "Bill" hiện tại) — đặt NGAY SAU "% +/- (M-1)"/"% +/- (Y-1)" của Thực
    đạt, TRƯỚC khối "Doanh số B2B trong lẻ".
11c. Xác nhận 3 cột "Thực đạt (MTD) — CTTV"/"Horeca"/"Khách buôn" (TỰ ĐỘNG
    từ bản mới, xem mục 2j bên dưới) ra đúng số — đối chiếu 1 mã Điểm bất
    kỳ bằng cách mở báo cáo "Bán buôn chi tiết theo khách hàng" (cùng
    domain gốc `banbuon_chitiet`), bộ lọc "Siêu thị" ở báo cáo đó lọc theo
    RAW `STK_ID` (KHÔNG phải mã Điểm) — ⚠️ nếu mã Điểm đang kiểm tra có
    NHIỀU HƠN 1 STK_ID (đổi mã kho qua các kỳ), PHẢI CHỌN ĐỦ TẤT CẢ các
    dòng STK_ID cùng hiện tên siêu thị đó trong danh sách lọc, chọn thiếu
    sẽ ra số THẤP HƠN đúng tổng của báo cáo MTD (không phải lỗi, chỉ là
    lọc chưa đủ). Lọc đúng khoảng ngày MTD đang xem, cộng tay cột "Doanh
    thu" theo đúng "Cấp khách" (1=Horeca/2=CTTV/3=Khách buôn) — phải khớp
    đúng 3 cột này. Siêu thị KHÔNG có giao dịch bán buôn nào trong kỳ ra 0
    (không phải "—").
11. Xác nhận cột "Thực đạt (MTD) — Bán lẻ"/"— B2B" ở ĐÚNG siêu thị có
    B2B trong lẻ đã TỰ GIẢM/TĂNG tương ứng (so với trước khi có danh sách
    B2B trong lẻ) — Bán lẻ + B2B trong lẻ phải cộng lại = Bán lẻ cũ (chưa
    trừ), B2B mới = B2B cũ + B2B trong lẻ. **Lưu ý**: domain
    `doanhthu_nganhhang` (Bán lẻ/B2B gốc) và `donhang_sku_caogiatri` (B2B
    trong lẻ) đồng bộ ĐỘC LẬP (2 job khác nhau) — ngay SAU LẦN ĐẦU chạy
    job mới, hoặc hiếm khi lệch nhịp đồng bộ, số có thể TẠM KHÔNG cộng
    khớp tuyệt đối (code tự kẹp "Bán lẻ" về 0, không hiện số âm) — đợi vài
    phút cho cả 2 job đồng bộ xong rồi kiểm tra lại mới kết luận là lỗi.
12. Thử đổi "Giá trị điều kiện" của 1 mã hàng đã khai (vd từ 5.000.000đ
    lên 6.000.000đ) — upload lại file, chờ tối đa 60 giây (cache TTL ở
    `lib/b2bTrongLeSkus.js`) rồi mở lại báo cáo — xác nhận số ở khối "So
    sánh sau khi lọc B2B trong lẻ" của mã hàng đó thay đổi tương ứng mà
    KHÔNG cần ai đụng tới VIEW/restart gì — đây CHÍNH LÀ mục đích của thay
    đổi kiến trúc bản này (xem phần "Ngưỡng cấu hình được" ở mục 2f).

## 2g. Bản mới — Thêm "Bill" M-1/Y-1 + tạm để trống CTTV/Horeca/Khách buôn

> ⚠️ Phần "tạm để trống CTTV/Horeca/Khách buôn" ở mục này ĐÃ ĐƯỢC THAY THẾ
> bởi mục **2j** bên dưới (3 cột này nay TÍNH TỰ ĐỘNG, không còn luôn "—")
> — mục này GIỮ LẠI nguyên văn làm LỊCH SỬ (lý do từng tắt tính năng), xem
> 2j để biết hành vi HIỆN TẠI.

**Thêm cột "(M-1) Thực hiện - bill" / "(Y-1) Thực hiện - bill"** (theo yêu
cầu người dùng, kèm 2 cột "% +/-" tương ứng) — ĐẾM SỐ GIAO DỊCH (không
phải doanh thu), cùng nguồn/cách tính với cột "Bill" hiện có (domain
`giaodich_chinhanh`, khoá BU_ID dịch qua `buildBuIdLookup()` — xem mục 2),
chỉ khác khoảng ngày (tháng trước/cùng kỳ năm trước, giống hệt cách tính
"(M-1) Thực hiện"/"(Y-1) Thực hiện cùng kỳ" của Thực đạt). Vị trí: ngay
sau "% +/- (M-1)"/"% +/- (Y-1) cùng kỳ" của khối Thực đạt, TRƯỚC khối "So
sánh sau khi lọc B2B trong lẻ" — tự động có số ngay, không cần nhập gì
thêm. Công thức % +/-: `(Bill kỳ hiện tại − Bill kỳ so sánh) ÷ Bill kỳ so
sánh × 100`, làm tròn 1 chữ số thập phân — thiếu mẫu số (0 giao dịch kỳ
so sánh) → "—".

**TẠM ĐỂ TRỐNG 3 cột "Thực đạt (MTD) — CTTV"/"Horeca"/"Khách buôn"**
(luôn hiện "—") — phát hiện qua sự cố THẬT: 1 mã Điểm có "Thực đạt (MTD)
— B2B" (tính tự động) chỉ 610 triệu nhưng CTTV nhập tay 1,7 tỷ + Horeca
3,8 tỷ. **Nguyên nhân gốc (không phải lỗi code)**: `CTTV`/`Horeca`/
`KhachBuon` là 3 SỐ NHẬP TAY qua Excel (domain `sales-targets-doanhthu-mtd`,
xem mục 2d) — KHÔNG CÓ nguồn DSMART16 nào tách được 3 thành phần này (xác
nhận từ bản 11.52), nên 2 bên (nhập tay vs "Thực đạt — B2B" tính tự động)
HOÀN TOÀN ĐỘC LẬP, không có cách đối chiếu đáng tin cậy — người nhập Excel
gõ sai số/nhầm kỳ sẽ ra số vô lý mà KHÔNG AI BIẾT cho tới khi Lãnh đạo Tập
đoàn xem báo cáo.

**Cách xử lý (theo đúng yêu cầu người dùng)**: "Không phải tạm ẩn mà vẫn
để 3 cột đó nhưng dữ liệu để trống nhé, ko người dùng lại tưởng mấy thông
tin báo cáo [bị mất]" — **GIỮ NGUYÊN cấu trúc 3 cột** trong báo cáo (vị
trí, tiêu đề y hệt trước) để người xem KHÔNG hiểu nhầm là báo cáo đã MẤT
hẳn 3 chỉ số này — CHỈ đổi phần TÍNH GIÁ TRỊ: `rp-server/lib/doanhThuMtdKeHoachRunner.js`
không còn đọc `target.CTTV`/`.Horeca`/`.KhachBuon` nữa, LUÔN gán `null`
(hiện "—", đúng quy ước "thiếu dữ liệu" đã dùng khắp báo cáo này). **Hạ
tầng nhập tay (domain `sales-targets-doanhthu-mtd`, trang etl-admin upload
Excel) KHÔNG đổi gì** — người dùng vẫn upload được bình thường, chỉ là
báo cáo TẠM KHÔNG ĐỌC 3 trường đó nữa. Đây là trạng thái TẠM THỜI — chờ
người dùng cung cấp điều kiện CSDL đúng để tính tự động 3 thành phần này
(bật lại chỉ cần đổi 3 dòng gán giá trị về lại đọc từ `target`, không cần
đổi cấu trúc cột).

**Bản 11.94 — SỬA LỖI THẬT: file mẫu/xuất Chỉ tiêu thừa cột "MaNganhHang" +
note sai** — domain này (`sales-targets-doanhthu-mtd`) KHÔNG có khái niệm
ngành hàng, chỉ theo TỪNG SIÊU THỊ (bắt buộc điền `MaSieuThi` = mã Điểm) —
nhưng `buildGenericTemplate()`/`buildGenericExport()` (dùng CHUNG cho
nhiều domain "generic" khác) trước đây LUÔN thêm cột "MaNganhHang" + ghi
note "để TRỐNG MaSieuThi... theo toàn công ty" (SAI cho domain này — bản
copy từ domain "theo ngành hàng" khác). Phát hiện qua người dùng tải file
mẫu thật, thấy cột thừa + note ngược. Đã thêm tham số
`includeNganhHang=false` cho domain này (xem
`etl/lib/salesTargetsImport.js`/`etl/server.js`) — file mẫu/xuất giờ
CHỈ còn `MaSieuThi`/`Thang`/các cột chỉ tiêu, note đúng "điền MaSieuThi".

## 2h. Bản 12.46 — Bộ lọc "So sánh tuỳ chỉnh" (theo yêu cầu người dùng)

Thêm 1 bộ lọc TUỲ CHỌN "So sánh tuỳ chỉnh (tuỳ chọn — để trống dùng mặc
định)" — KHÔNG chọn thì báo cáo chạy ĐÚNG như trước (các cột "(M-1)"/
"(Y-1)" không đổi gì). CÓ chọn (điền khoảng ngày tự do, độ dài KHÔNG cần
bằng khoảng ngày MTD đang xem) → tự thêm 2 cột mới "Thực đạt (MTD) kỳ so
sánh"/"% so kỳ so sánh" ĐẶT CẠNH nhóm cột so sánh cố định, tô màu xanh
đậm hơn 1 chút, và thêm dòng giải thích vào periodLabel. Hạ tầng dùng
chung ở `rp-server/lib/customComparisonHelper.js` (áp dụng đồng thời cho
8 báo cáo khác có so sánh kỳ cố định — xem VERSION.md bản 12.46) — CHƯA
áp dụng cho 4 báo cáo "Doanh thu cuối ngày" (domain nhạy cảm, làm đợt sau).

## 2i. Bản mới — Sửa lỗi THẬT "M-1 lùi lệch ngày" + thêm khối "Thực đạt bán lẻ khi trừ B2B trong lẻ"

**Sự cố phát hiện (qua báo cáo người dùng, đối chiếu file xuất thật)**:
chọn dải ngày tự chọn 01/12 → 31/12/2026 (31 ngày), `periodLabel` hiện
"So tháng trước: 01/11/2026 – 01/12/2026" — **SAI**, lấn 1 ngày sang đúng
ngày đầu của kỳ đang xem (01/12). Nguyên nhân: hàm `shiftMonthISO()` cũ
lùi THÁNG theo lịch (vd 31/12 lùi 1 tháng → "31/11" không tồn tại, JS tự
đẩy thành "01/12") thay vì lùi ĐÚNG SỐ NGÀY đã chọn — sai mỗi khi tháng
trước NGẮN HƠN tháng đang xem (tháng 11 chỉ 30 ngày). Hậu quả: cột
"(M-1) Thực hiện" tính dư 1 ngày (ngày 01/12, vốn đã tính Ở M) → M-1 bị
CỘNG TRÙNG dữ liệu ngày đó so với M.

**Cách sửa dưới đây đã được thay ở bản 14.97, xem mục 1.1.**

**Đã sửa**: thay `shiftMonthISO()` bằng cơ chế "lùi ĐÚNG SỐ NGÀY" (ĐÚNG
mẫu `computePeriods()` đã dùng ở báo cáo Push Sale — `lib/pushSaleCore.js`)
— M-1 LUÔN cùng SỐ NGÀY với khoảng MTD đang xem, lùi liền kề ngay trước
ngày bắt đầu, KHÔNG còn phụ thuộc tháng dương lịch dài/ngắn. Áp dụng
CÙNG LÚC cho cả báo cáo này VÀ báo cáo "Doanh thu theo ngành hàng MTD
theo kế hoạch" (`bc-doanhthu-nganhhang-mtd.md`) — CÙNG lỗi, CÙNG hàm
copy từ file này. Y-1 (lùi 1 năm) KHÔNG đổi gì (không gặp lỗi này — cùng
tháng/ngày 2 năm hầu như luôn cùng số ngày, trừ 29/2 năm nhuận — rủi ro
biên đã CHẤP NHẬN từ trước).

**Thêm khối cột MỚI "Thực đạt bán lẻ khi trừ B2B trong lẻ"** (5 cột, màu
ĐỎ — đặt NGAY SAU khối "Doanh số B2B trong lẻ", đã đổi tên từ "So sánh
sau khi lọc B2B trong lẻ" cho gọn) — theo yêu cầu người dùng, gộp 2 khối
"Thực đạt"/"Doanh số B2B trong lẻ" lại 1 chỗ để không phải tự trừ tay.
**Giải thích công thức đầy đủ bằng lời — xem mục 1.3.**

Không cần chạy script/SQL gì thêm — chỉ đổi code tính toán, dùng LẠI đúng
dữ liệu/domain đã đồng bộ sẵn.

## 2j. Bản mới — Khôi phục CTTV/Horeca/Khách buôn TỰ ĐỘNG (thay nhập tay)

**Bối cảnh**: mục 2g (ở trên) đã TẮT hẳn 3 cột này (luôn "—") vì số nhập
tay không đáng tin (CTTV+Horeca nhập tay 5,5 tỷ, "Thực đạt — B2B" tính tự
động chỉ 610 triệu). Người dùng sau đó hỏi "chưa chạy job đồng bộ nào để
có CTTV/Horeca/Khách buôn" — phát hiện ra 1 nguồn DSMART16 ĐÃ CÓ SẴN,
ĐANG CHẠY mà trước đây CHƯA ai nối vào báo cáo này: domain
`banbuon_chitiet` (phục vụ báo cáo "Bán buôn chi tiết theo khách hàng",
bản 10.81 — xem `bc-ban-buon-chi-tiet.md`/"deploy/VIEW DSMART16 (trung
tâm)/Thiết lập VIEW Bán buôn chi tiết theo khách hàng (DSMART16 trung
tâm).sql"), đồng bộ mỗi 15 phút, đã JOIN SẴN `dbo.DEALER.CS_LEVEL` và đã
XÁC NHẬN khớp đúng số liệu thật (đối chiếu file Excel mẫu, khách hàng
"Công ty TNHH Maersk").

**Nguồn/công thức (giải thích đầy đủ bằng lời — xem mục 1.4)**:
`rp-server/lib/doanhThuMtdKeHoachRunner.js:fetchBanBuonByMaDiem()` — lọc
domain `banbuon_chitiet` theo đúng khoảng MTD đang xem, dịch `STK_ID`
sang mã Điểm (CHUNG `stkIdLookup` với "B2B trong lẻ"), cộng dồn measure
`DoanhThu` (CHƯA gồm VAT, đúng đơn vị "Thực đạt" dùng xuyên suốt báo cáo)
theo `CapKhach` (= `DEALER.CS_LEVEL`: 1=Horeca, 2=CTTV, 3=Khách buôn).
Nguồn thật là `STRANS.TRANS_CODE` 211/212 (có khách hàng cụ thể trên
`dbo.DEALER`).

**Cảnh báo tự động**: nếu có khách bán buôn với `CS_LEVEL` KHÁC 1/2/3
(hoặc để trống, chưa phân hạng) trong kỳ, báo cáo hiện 1 dòng cảnh báo
("Có ... đồng doanh thu bán buôn ... CHƯA phân hạng đúng ...") thay vì
âm thầm bỏ qua số tiền đó — tránh lặp lại đúng lớp lỗi "số liệu không
đáng tin" đã khiến tính năng này từng bị tắt.

**Trên server ĐÃ CÓ báo cáo "Bán buôn chi tiết theo khách hàng" (bản
10.81) chạy rồi**: không cần chạy script/SQL/VIEW gì thêm — domain
`banbuon_chitiet` đã đồng bộ sẵn, chỉ đổi code tính toán của báo cáo này.

⚠️ **Dựng lại trên server HOÀN TOÀN MỚI** (chưa từng có domain
`banbuon_chitiet`) — PHẢI làm đủ các bước của báo cáo "Bán buôn chi tiết
theo khách hàng" TRƯỚC (xem `bc-ban-buon-chi-tiet.md` — chạy VIEW
`dbo.vw_BanBuonChiTiet` trên DSMART16 + `node etl/scripts/
seedBanBuonChiTietSync.js` tạo job "Bán buôn chi tiết theo khách hàng -
Live (DSMART16)"), RỒI MỚI deploy bản này — thiếu bước đó, domain
`banbuon_chitiet` rỗng, CTTV/Horeca/Khách buôn sẽ hiện 0 ở MỌI siêu thị
mà KHÔNG CÓ cảnh báo nào (0 dòng dữ liệu nguồn = không phát hiện được gì
bất thường để báo).

## 2k. Bản 14.6 — Thêm sheet "Mã hàng B2B trong bán lẻ" (theo yêu cầu người dùng)

**Dành cho người xem báo cáo (không cần biết kỹ thuật)**: báo cáo
`bc-doanhthu-mtd-all` giờ có **2 sheet** (chọn qua bộ lọc "Chọn sheet"):
1. **"Theo dõi doanh thu"** — sheet gốc đã có từ trước (các mục 1-2j ở
   trên) — chỉ hiện TỔNG số "B2B trong lẻ" đã trừ khỏi Bán lẻ, không hiện
   từng đơn hàng cụ thể.
2. **"Mã hàng B2B trong bán lẻ"** (MỚI) — liệt kê ĐẦY ĐỦ từng đơn hàng
   bán lẻ ĐÃ ĐỦ điều kiện tính là "B2B trong lẻ" (đúng mã hàng + đúng
   siêu thị + giá trị đơn vượt ngưỡng, theo danh sách khai ở etl-admin →
   "B2B trong lẻ"), cho CẢ 3 kỳ: Hiện tại (M), Kỳ trước (M-1), Cùng kỳ
   năm trước (Y-1) — cột "Kỳ" phân biệt dòng nào thuộc kỳ nào. Nếu 1 mã
   hàng "lẽ ra phải là B2B trong lẻ" mà KHÔNG xuất hiện ở sheet này —
   kiểm tra lại scope (Mã điểm áp dụng/loại trừ) hoặc ngưỡng giá trị
   (`GiaTriDieuKien`) đã khai cho đúng mã hàng đó ở etl-admin, KHÔNG phải
   lỗi báo cáo.

**Dòng "Tổng cộng" cuối sheet (bản mới, theo yêu cầu người dùng)** — sau
toàn bộ dòng chi tiết là **3 dòng "Tổng cộng" RIÊNG cho từng kỳ** (Hiện
tại (M)/Kỳ trước (M-1)/Cùng kỳ năm trước (Y-1)), cộng dồn đúng "Số
lượng"/"Giá trị" của TOÀN BỘ đơn hàng B2B-trong-lẻ thuộc đúng kỳ đó
(KHÔNG gộp chung 3 kỳ thành 1 số — 3 khoảng thời gian khác nhau cộng lại
không có ý nghĩa). Nếu 1 kỳ KHÔNG có đơn hàng B2B-trong-lẻ nào, dòng
Tổng của kỳ đó vẫn hiện, với "Số lượng"/"Giá trị" = **0** (không phải
lỗi/thiếu dữ liệu).

**Nguồn dữ liệu (kỹ thuật)**: CÙNG domain `donhang_sku_caogiatri` đã dùng
cho sheet gốc (xem mục 2) — `lib/doanhThuMtdKeHoachRunner.js:
fetchB2BTrongLeChiTiet()` lọc ĐÚNG scope/ngưỡng y hệt
`fetchB2BTrongLeByMaDiem()`, nhưng KHÔNG cộng dồn theo mã Điểm — giữ
nguyên 1 dòng/1 đơn hàng. VIEW nguồn
`V_HCRC_DONHANG_SKU_CAOGIATRI` (xem "deploy/VIEW DSMART16 (trung
tâm)/Thiết lập VIEW Đơn hàng SKU giá trị cao (Script A+B, DSMART16 +
DSMART16_EOM).sql") **ĐÃ THÊM 3 CỘT MỚI** ở bản này: `TenHang` (=
`SKU_DEF.FULL_NAME_U`, JOIN SẴN từ trước), `SoBill` (= `TRANS_NUM`, ĐÃ CÓ
SẴN trong khoá `MaThucThe`, chỉ thiếu chọn ra riêng), `SoLuong` (=
`SUM(QTY)` của đúng đơn hàng đó).

⚠️ **BẮT BUỘC chạy lại VIEW + resync** — THIẾU 1 TRONG 2 BƯỚC NÀY, sheet
mới sẽ hiện "Tên mặt hàng"/"Số bill"/"Số lượng" TRỐNG (dù vẫn ra đúng
"Mã hàng"/"Giá trị" vì 2 cột đó đã có từ trước):
1. Chạy lại **CẢ Script A (DSMART16) VÀ Script B (DSMART16_EOM)** của
   "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị
   cao (Script A+B, DSMART16 + DSMART16_EOM).sql" — file ĐÃ SỬA cả 2
   script + stored procedure `sp_HCRC_RebuildDonHangSkuCaoGiaTriView`
   (Script B gọi lại định kỳ, nhưng VIEW cũ chỉ thật sự đổi cột khi chạy
   lại Script B ít nhất 1 lần ngay sau khi sửa file — không đợi tới lượt
   gọi định kỳ tiếp theo nếu muốn có số liệu ngay).
2. Chạy lại ETL sync job (đổi `DIMENSION_COLUMNS`/`MEASURE_COLUMNS` ở
   `etl/scripts/seedDonHangSkuCaoGiaTriSync.js`, đã thêm `TenHang`/
   `SoBill` vào dimension và `SoLuong` vào measure):
   ```
   node etl/scripts/seedDonHangSkuCaoGiaTriSync.js [--with-history]
   ```
   Sau đó **resync lại domain `donhang_sku_caogiatri`** để backfill 3
   cột mới vào dữ liệu ĐÃ đồng bộ trước đó (sửa VIEW không tự cập nhật dữ
   liệu CŨ đã nằm trong `dwh.ReportFacts`):
   ```
   node etl/scripts/resyncDonHangSkuCaoGiaTriWatermark.js --confirm
   ```
   Domain này KHÔNG thuộc nhóm "doanh thu cuối ngày" được bảo vệ đặc
   biệt ở CLAUDE.md (không phải `doanhthu_chinhanh`/`giaodich_chinhanh`),
   nhưng VẪN NÊN chạy ngoài giờ cao điểm — resync xoá/quét lại toàn bộ
   lịch sử domain này, tạm trống "B2B trong lẻ" ở CẢ 2 sheet trong lúc
   quét lại (vài phút tới vài chục phút tuỳ khối lượng, KHÔNG ảnh hưởng
   báo cáo nào khác).

**Cách kiểm tra**: mở `bc-doanhthu-mtd-all` → đổi "Chọn sheet" sang "Mã
hàng B2B trong bán lẻ" → kiểm tra 1 mã hàng đã biết chắc có đơn B2B
trong lẻ thật trong tháng — phải thấy đủ Tên mặt hàng/Số bill/Siêu thị
giao dịch/Mã siêu thị, không để trống (trừ khi đơn đó đồng bộ TRƯỚC khi
resync xong).
