# Báo cáo Doanh thu theo ngành hàng / Nhập hàng theo ngành hàng

Tài liệu tham chiếu chính thức cho 3 báo cáo — **đọc file này TRƯỚC khi sửa
bất kỳ logic nào liên quan** (`rp-server/scripts/seedNganhHangReports.js`,
`rp-server/lib/nganhHangBrgRunner.js`, `etl/scripts/seedNganhHangSync.js`,
`etl/lib/salesTargetsImport.js` phần "generic" shape), cùng quy ước với
"báo cáo doanh thu cuối ngày.md"/"bc-don-dat-hang.md":

| ReportId | Tiêu đề | SourceType | Domain Chỉ tiêu riêng |
|---|---|---|---|
| `bc-doanh-thu-nganhhang` | Báo cáo doanh thu theo ngành hàng | `nganhHangBrg` | `sales-targets-nganhhang-dt` |
| `bc-doanh-thu-nganhhang-ldtd` | Báo cáo doanh thu theo ngành hàng (LDTD) | `nganhHangBrg` | `sales-targets-nganhhang-dt-ldtd` |
| `bc-nhap-hang-nganhhang` | Báo cáo nhập hàng theo ngành hàng | `composite` | `sales-targets-nganhhang-nh` |

**Lịch sử quan trọng (bản 9.63 → 9.67, theo yêu cầu người dùng)**: bản 9.63
ban đầu định dựng 1 báo cáo THỨ 3 riêng "(BRGMART)" cho định dạng mới (3
khối + Lãi gộp + hàng hỏng hủy) — người dùng yêu cầu sửa lại ngay ("đừng
tách bc nhé... cần bạn cập nhật hai báo cáo này thôi"): định dạng mới áp
dụng TRỰC TIẾP cho 2 báo cáo "Doanh thu theo ngành hàng"/"(LDTD)" ĐÃ CÓ,
mỗi báo cáo GIỮ NGUYÊN domain Chỉ tiêu riêng của nó (KHÔNG gộp chung, KHÔNG
tạo domain Chỉ tiêu "BRGMART" riêng nào khác) — xem mục 5/6. Báo cáo "Nhập
hàng theo ngành hàng" KHÔNG đổi gì (không có khái niệm Lãi gộp/hàng hỏng
hủy cho nhập hàng).

**Lịch sử quan trọng (bản 9.68, theo yêu cầu người dùng)**: thêm Bán lẻ/
Bán buôn (TRANS_CODE 211/212/221/222 — "Bạn xử lý tiếp báo cáo doanh thu
theo ngành hàng ldtd và hcrc đi nhé") + "Giá trị hàng hỏng hủy" (TRANS_CODE
318) cho 2 báo cáo DOANH THU — GIẢI QUYẾT HẲN mục 8 cũ (🔴 BLOCKED ở bản
9.63-9.67, "chưa có nguồn dữ liệu"): hàng hỏng hủy hoá ra CÙNG nguồn
`STRANS`/VIEW `V_HCRC_DOANHTHU_NGANHHANG` với doanh thu — KHÔNG CẦN domain/
job riêng (`hanghonghuy_nganhhang`/`seedHangHongHuySync.js` đã XOÁ), và vì
có `STK_ID` nên giờ hiện được ở CẢ 3 khối BRG/LFL/NSO (trước chỉ BRG). Cột
"Khối" ĐỔI từ 1 CỘT thường sang 1 DÒNG TIÊU ĐỀ NGANG merge hết cột
(`__isSectionHeader` — tính năng MỚI, opt-in, thêm vào DataTable.jsx/
exportExcel.js/exportPdf.js dùng chung nhưng KHÔNG ảnh hưởng báo cáo nào
khác chưa dùng cờ này) — theo đúng góp ý người dùng. Xem mục 1/2/5/8 MỚI.

## 1. Yêu cầu nghiệp vụ (đã chốt qua nhiều vòng trao đổi với người dùng)

### 1.0. B2B trong bán lẻ, Ước cả tháng, sheet MCH3 và MCH5 (bản 18.0, 2 báo cáo DOANH THU)

**3 sheet**: "Ngành hàng" (mặc định), "MCH3", "MCH5". Có nút xuất gộp cả 3 sheet ra Excel hoặc PDF. Báo cáo nhập hàng không đổi.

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
- Lãi gộp ở cột Ước cũng trừ hàng hỏng hủy như cột "Lãi gộp — Giá trị", và cũng theo ô "Lãi gộp có trừ Giá trị hàng hỏng hủy?".

**Cột nào có 4 phần, cột nào có 3 phần**: Thực đạt, % so M-1, % so cùng kỳ, Tỷ lệ và Giá trị lãi gộp có 4 phần (Tổng, Bán lẻ đã trừ B2B, B2B trong bán lẻ, Bán buôn). Chỉ tiêu, % so
chỉ tiêu và Giá trị hàng hỏng hủy vẫn 3 phần vì không khai chỉ tiêu riêng cho B2B. **% so chỉ tiêu của Bán lẻ dùng số Bán lẻ đã trừ B2B** (người dùng chốt), nên thấp hơn trước bản 18.0.
M-1 và cùng kỳ cũng trừ B2B của chính kỳ đó.

**Sheet MCH3, MCH5**: mỗi dòng 1 nhóm hàng, vẫn chia khối Toàn hệ thống, LFL, NSO (và cửa hàng đã đóng nếu chọn).
- MCH3 = 6 số đầu của mã nhóm hàng trên DSMART, MCH5 = đủ 10 số. Danh mục nhóm lấy từ job "Nhóm hàng theo SKU".
- Chỉ gồm các mã hàng thuộc 12 ngành của báo cáo, nên dòng tổng bằng dòng tổng của sheet "Ngành hàng". Lệch quá 0,5% ở các kỳ đã qua thì báo cáo hiện câu nhắc.
- Không có cột Chỉ tiêu vì chỉ tiêu chỉ khai theo ngành hàng. Nhóm không có số ở kỳ nào thì không hiện dòng.
- Mã hàng chưa có nhóm trên DSMART gom vào dòng "(chưa có nhóm)" và có câu nhắc.
- Đọc nguồn theo mã hàng (`doanhthu_sku_nganhhang`), nên trong ngày hôm nay có thể lệch vài phút so với sheet "Ngành hàng".

Tài khoản chỉ được cấp vài siêu thị thì mọi khối chỉ tính các siêu thị đó. Chỉ tiêu từng ngành hàng khai chung cả công ty nên không hiện, chỉ tiêu ở dòng tổng là của các siêu
thị đó (bản 14.97, `hướng_dẫn_báo_cáo.md` mục 16.5). Báo cáo nhập hàng: ô "Chi nhánh" nay so mã kho bỏ qua dấu cách thừa, để chọn vào không bị trống.

**Cửa hàng đã đóng cửa (bản 14.71)**: khai ở etl-admin "Cửa hàng đóng cửa" theo mã kho. Mặc định không tính. Chọn ô "Gồm cửa
hàng đã đóng cửa" ở bộ lọc thì tính. 2 báo cáo doanh thu theo ngành hàng (HCRC, LĐTĐ) hiện thêm khối "CỬA HÀNG ĐÃ ĐÓNG CỬA", không có chỉ tiêu
riêng; khối toàn hệ thống gồm cả khối này. Báo cáo nhập hàng không đổi. Xem quy tắc đầy đủ ở `bc-doanh-thu-tong-hop-hcrc.md`, mục 1 "Cửa hàng đã đóng cửa".


1. **Mỗi dòng LUÔN là 1 ngành hàng** — khác hẳn báo cáo doanh thu/nhập hàng
   theo chi nhánh (mỗi dòng là 1 siêu thị). Không có khái niệm "dòng =
   siêu thị + ngành hàng".
2. **Danh mục 12 ngành hàng CỐ ĐỊNH, mã tăng dần** (áp dụng cho 2 báo cáo
   DOANH THU — bản 9.63/9.67, theo đúng mẫu Excel `MAU_BAO_CAO_THEO_NGANH_HANG.xlsx`
   người dùng gửi, hiện ĐỦ cả 12 dòng/khối dù ngành hàng đó không phát sinh
   dữ liệu trong kỳ):

   | Mã | Tên |
   |---|---|
   | 1001 | UltraFresh |
   | 1002 | Fresh |
   | 2001 | Bánh kẹo sữa thạch |
   | 2002 | Đồ uống, thuốc lá |
   | 2003 | Thực phẩm công nghệ |
   | 2004 | Nông sản, bột các loại |
   | 2005 | Mỹ phẩm (Cosmetic) |
   | 2006 | Hóa phẩm (Chemical) |
   | 2007 | Giấy và bông (Tissue and diaper) |
   | 3001 | Quần áo, giày dép, bông vải sợi |
   | 3002 | Gia dụng, VPP, đồ chơi |
   | 3003 | Other Nonfood |

   Báo cáo "Nhập hàng theo ngành hàng" KHÔNG áp dụng danh mục cố định này —
   vẫn tự xếp theo dữ liệu thực tế như trước (không đổi).
3. **2 báo cáo DOANH THU chia 3 KHỐI lặp lại cho CÙNG 12 ngành hàng**
   (bản 9.63/9.67): "Toàn hệ thống BRG" (cộng dồn mọi siêu thị) / "LFL"
   ("Like For Like", siêu thị ỔN ĐỊNH) / "NSO" ("New Store Opening", siêu
   thị MỚI MỞ — xem mục 7). Mỗi khối mở đầu bằng **1 DÒNG TIÊU ĐỀ NGANG
   merge hết cột** (bản 9.68, theo yêu cầu người dùng — "Chỗ khối phải quy
   ngang trên dòng đầu tiên của khối và cover all cột theo kiểu merge lại
   thành 1 dòng") + kết bằng 1 dòng "Tổng cộng ..." tô đậm — KHÔNG CÒN là
   1 CỘT "Khối" thường như bản 9.63/9.67 (lúc đó hạ tầng bảng/Excel/PDF
   dùng chung chưa hỗ trợ dòng tiêu đề gộp ngang trong thân bảng — bản 9.68
   THÊM tính năng này qua cờ `__isSectionHeader`, opt-in, không ảnh hưởng
   báo cáo nào khác chưa dùng cờ — xem mục 5). Báo cáo "Nhập hàng theo
   ngành hàng" KHÔNG chia khối — vẫn 1 dòng/ngành hàng phẳng như trước.
4. **Bộ lọc "Chi nhánh" tuỳ chọn** (Báo cáo "Nhập hàng theo ngành hàng" —
   giữ nguyên cơ chế cũ) — không chọn gì = cộng dồn TOÀN HỆ THỐNG (mọi siêu
   thị); chọn 1/vài siêu thị = chỉ cộng dồn đúng (các) siêu thị đó, vẫn ra
   đúng 1 dòng/ngành hàng. 2 báo cáo DOANH THU (định dạng mới) KHÔNG còn bộ
   lọc này — khối "LFL"/"NSO" đã tự động phân theo siêu thị rồi.
5. **Chỉ tiêu nhập THEO TOÀN CÔNG TY** — 1 con số/ngành hàng/tháng, KHÔNG
   tách theo chi nhánh (khác chỉ tiêu LDTD/HCRC vốn theo từng siêu thị).
   Chọn bộ lọc "Chi nhánh" ở báo cáo "Nhập hàng theo ngành hàng" KHÔNG làm
   thay đổi cột "Chỉ tiêu" — chỉ thay đổi cột "Thực đạt"/"Thực nhập" (cộng
   dồn đúng phạm vi đã chọn).

   **Cột "Chỉ tiêu" lấy từ đâu (dành cho người xem báo cáo, không rành kỹ
   thuật)** — số Chỉ tiêu KHÔNG tự tính được, do con người tự nhập mỗi
   tháng tại etl-admin → **"Chỉ tiêu Doanh thu theo ngành hàng"**/**"Chỉ
   tiêu Doanh thu theo ngành hàng (LDTD)"**/**"Chỉ tiêu Nhập hàng theo
   ngành hàng"** (đúng trang ứng với báo cáo đang xem — xem mục 4 bên
   dưới để biết đúng cột cần điền). Nếu 1 ngành hàng/tháng hiện "—" ở cột
   Chỉ tiêu/"% so chỉ tiêu" — nghĩa là **CHƯA ai nhập Chỉ tiêu cho ĐÚNG
   ngành hàng/tháng đó**, KHÔNG phải lỗi báo cáo. Liên hệ người lập kế
   hoạch để nhập bổ sung, không cần báo IT/Dev.
6. **2 báo cáo DOANH THU thêm cụm "Lãi gộp"** (bản 9.63/9.67, SỬA LẠI bản
   9.68) — "Tỷ lệ" (= Giá trị lãi gộp ÷ **Doanh thu cuối** × 100, ÁP DỤNG
   CẢ 3 KHỐI từ bản 9.68 — trước đây CHỈ khối "Toàn hệ thống BRG" vì hàng
   hỏng hủy khi đó chỉ có ở khối đó), "Giá trị" (bản 9.68: ĐÃ TRỪ giá trị
   hàng hỏng hủy — trước đây lấy thẳng KHÔNG trừ), "% so chỉ tiêu", "% so
   cùng kỳ năm trước" — xem công thức đầy đủ ở mục 5.
7. **Bán lẻ/Bán buôn** (bản 9.68, theo yêu cầu người dùng — TRANS_CODE
   211/212=Bán buôn/Trả bán buôn, 221/222=Bán lẻ/Trả bán lẻ) — MỖI 1 trong
   8 chỉ số (4 Doanh thu + 4 Lãi gộp) có 3 CỘT CON "Total"/"Bán lẻ"/"Bán
   buôn" (đúng cấu trúc file mẫu Excel gốc) — xem mục 5 công thức đầy đủ +
   2 giả định đã nêu với người dùng (mã 232 chỉ cộng "Total"; "Chỉ tiêu"
   không tách kênh).
8. **"Giá trị hàng hỏng hủy"** (TRANS_CODE 318, bản 9.63 → GIẢI QUYẾT bản
   9.68) — hiện ở CẢ 3 khối BRG/LFL/NSO (trước đây CHỈ "Toàn hệ thống BRG",
   vì nguồn khi đó không có `STK_ID`) — dùng để tính "Doanh thu cuối"
   (NGẦM, không hiện cột riêng — đúng file mẫu gốc không có cột này) và trừ
   trực tiếp vào "Lãi gộp — Giá trị" kênh "Bán lẻ" (xem mục 5/8 MỚI).
9. **LFL/NSO** phân loại qua trang khai báo "Siêu thị NSO" (mục 7) — mã
   Điểm KHÔNG khai (hoặc đang "Khoá") MẶC ĐỊNH tính là LFL. Danh sách NÀY
   DÙNG CHUNG cho CẢ 2 báo cáo doanh thu (KHÔNG tách riêng theo báo cáo —
   theo yêu cầu người dùng bản 9.67).
10. Phase 1 chỉ làm cho **hệ gốc/trung tâm** (domain `doanhthu_nganhhang`/
   `nhaphang_nganhhang`, đọc trực tiếp CSDL DSMART16 trung tâm) — CHƯA làm
   bản "(Thành viên)" 34 cửa hàng riêng.
11. **"Lãi gộp — Chỉ tiêu" (số tiền Total/Bán lẻ/Bán buôn)** — bản 9.99,
    đứng TRƯỚC "Lãi gộp — % so chỉ tiêu" (mirror đúng vị trí "Doanh thu —
    Chỉ tiêu" đứng trước "Doanh thu — % so chỉ tiêu") — hiện LẠI chính số
    tiền Chỉ tiêu Lãi gộp đã nhập (xem mục 4), không chỉ hiện % so sánh —
    xem đầy đủ ở mục 18.
12. **"% so cùng M-1"** (Doanh thu VÀ Lãi gộp, bản 12.40 — CHỈ 2 báo cáo
    "Doanh thu theo ngành hàng"/"(LDTD)", KHÔNG áp dụng cho 2 báo cáo
    "...theo mã hàng" khác hẳn kiến trúc, xem "bc-doanh-thu-sku-nganhhang.md")
    = Thực đạt (hoặc Lãi gộp, đã trừ hàng hỏng hủy) kỳ đang xem ÷ CHÍNH
    chỉ số đó của kỳ **liền trước LÙI ĐÚNG 1 THÁNG THEO LỊCH** (vd kỳ
    01/11-08/12 thì M-1 là 01/10-08/11 — KHÁC cách tính "M-1" ở Push Sale
    là lùi cùng SỐ NGÀY) × 100 — xem đầy đủ ở mục 21.
13. **Dòng "Tổng cộng" — Chỉ tiêu ĐỔI NGUỒN khi lọc theo siêu thị** (bản
    10.17/10.18, dễ gây hiểu nhầm là lỗi nếu không biết trước): KHÔNG
    chọn siêu thị nào ở bộ lọc của 1 khối (BRG/LFL/NSO) — Chỉ tiêu dòng
    "Tổng cộng" = cộng các dòng ngành hàng phía trên (như bình thường).
    **Chọn 1 hoặc nhiều siêu thị cụ thể** — Chỉ tiêu dòng "Tổng cộng" của
    ĐÚNG khối đó ĐỔI sang lấy từ Chỉ tiêu Doanh thu HÀNG NGÀY theo từng
    siêu thị (nguồn khác hẳn Chỉ tiêu ngành hàng ở điểm 5) — báo cáo
    "Doanh thu theo ngành hàng" (HCRC) lấy "Chỉ tiêu HCRC", báo cáo
    "(LDTD)" lấy "Chỉ tiêu Lãnh đạo Tập đoàn" — 2 nguồn ĐỘC LẬP, không
    lẫn nhau. Khi đó 2 cột "Chỉ tiêu — Bán lẻ"/"Chỉ tiêu — Bán buôn" của
    dòng Tổng cộng tự về "—" (nguồn mới chỉ có 1 số Total/siêu thị/ngày,
    không tách kênh) — KHÔNG phải lỗi. Các dòng ngành hàng phía trên
    KHÔNG bị ảnh hưởng bởi quy tắc này — xem đầy đủ ở mục 19/20.

**Đơn đã huỷ (bản 14.93)**: phiếu nhập đã huỷ trên DSMART thì không tính, kể cả huỷ sau khi đã lên báo cáo. Huỷ trong hôm nay hoặc hôm qua thì hết trên báo cáo sau khoảng 15 đến 30 phút, ngày
cũ hơn trong tháng thì trễ nhất sáng hôm sau. Ngành hàng bị huỷ hết phiếu
nhập của 1 ngày ở 1 siêu thị thì chờ khoảng 24 giờ. Chi tiết: `hướng_dẫn_báo_cáo.md` mục 16.3. Áp dụng cho phần NHẬP HÀNG. Phần doanh thu đã bỏ phiếu huỷ, nhưng chỉ đọc lại 7 ngày
gần nhất nên phiếu cũ hơn 7 ngày mới huỷ thì chưa cập nhật trong tháng.

## 2. Nguồn dữ liệu DSMART16

Xác nhận qua SQL thật (không đoán):

- **Doanh thu theo ngành hàng** — cùng công thức VIEW
  `V_HCRC_DOANHTHU_CHINHANH` đã chốt (STRANS, TRANS_CODE
  `211/221/232`=bán, `212/222`=trả hàng, `STATUS<>'D'`, doanh thu =
  `AMOUNT+SURPLUS`, lãi gộp = `SURPLUS`), CHỈ GỘP THÊM theo ngành hàng
  (`SKU_DEF.DEPT_ID` → `DEPTLIST.DEPT_NAME_U`, cột Unicode tránh lỗi font —
  cùng pattern đã sửa cho `SUPP_NAME`/`SUPP_NAME_U` ở bc-don-dat-hang.md).
  View này ĐÃ sẵn `STK_ID` (dimension, cho phép tách LFL/NSO theo siêu thị
  ở 2 báo cáo doanh thu — mục 5) và `LaiGop` (giá trị lãi gộp tuyệt đối)
  ngay từ khi tạo ở bản 9.41, KHÔNG cần đồng bộ mới cho cụm Lãi gộp.
- **Bán lẻ/Bán buôn/Hàng hỏng hủy** (bản 9.68, theo yêu cầu người dùng —
  "Bảng trans có cột trans_code để phân biệt bán buôn và bán lẻ. Bán buôn
  là mã 211, trả lại bán buôn 212 và bán lẻ mã 221, trả lại bán lẻ 222,
  hỏng hủy ở giao dịch 318 cũng cột trans_code"): CÙNG `STRANS`/
  `V_HCRC_DOANHTHU_NGANHHANG`, THÊM 5 cột `DoanhThuBanLe`/`DoanhThuBanBuon`/
  `LaiGopBanLe`/`LaiGopBanBuon`/`GiaTriHongHuy` — xem SQL đầy đủ bên dưới.
  GIẢI QUYẾT hẳn mục 8 cũ (trước đây 🔴 BLOCKED, tưởng cần nguồn/VIEW riêng
  `V_HCRC_HANGHONGHUY_NGANHHANG` — hoá ra KHÔNG CẦN, cùng nguồn STRANS/
  STK_ID với doanh thu).
- **Nhập hàng theo ngành hàng** — nguồn là **`STRANS`** (KHÔNG phải
  `RV_ORDER`), `TRANS_CODE IN ('133','333')` (SỬA bản 11.74 — TRƯỚC ĐÂY
  chỉ `'333'`, thiếu `133`, xem chú thích VIEW bên dưới), `STATUS NOT IN
  ('D','E')` — ĐÃ XÁC NHẬN lại qua bc-don-dat-hang.md (từng giả định sai
  là `RV_ORDER` ở bản nháp đầu, đã sửa).
- Join ngành hàng: `SKU_DEF.SKU_ID` → `DEPT_ID`, `DEPTLIST.DEPT_ID` →
  `DEPT_NAME_U` (tên Unicode, KHÔNG dùng `DEPT_NAME` — cột garbled font cũ).

### VIEW Live (CSDL `DSMART16`)

```sql
CREATE OR ALTER VIEW dbo.V_HCRC_DOANHTHU_NGANHHANG AS
SELECT
    s.STK_ID + '_' + d.DEPT_ID AS MaThucThe,
    s.STK_ID, d.DEPT_ID, dl.DEPT_NAME_U AS TenNganhHang,
    CAST(s.TRAN_DATE AS DATE) AS WORK_DATE,
    SUM(CASE WHEN s.TRANS_CODE IN ('211','221','232') THEN s.QTY ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE IN ('212','222') THEN s.QTY ELSE 0 END) AS SoLuongBan,
    SUM(CASE WHEN s.TRANS_CODE IN ('211','221','232') THEN s.AMOUNT + s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE IN ('212','222') THEN s.AMOUNT + s.SURPLUS ELSE 0 END) AS DoanhThu,
    -- Bản 9.68 — tách riêng Bán lẻ (221/222) / Bán buôn (211/212). Mã 232
    -- (không rõ kênh) CHỈ cộng vào "DoanhThu"/"LaiGop" (Total) ở trên,
    -- KHÔNG cộng vào 2 cột Bán lẻ/Bán buôn dưới đây (giả định đã nêu với
    -- người dùng, đang để ngỏ nếu 232 thực ra thuộc 1 trong 2 kênh).
    SUM(CASE WHEN s.TRANS_CODE = '221' THEN s.AMOUNT + s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '222' THEN s.AMOUNT + s.SURPLUS ELSE 0 END) AS DoanhThuBanLe,
    SUM(CASE WHEN s.TRANS_CODE = '211' THEN s.AMOUNT + s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '212' THEN s.AMOUNT + s.SURPLUS ELSE 0 END) AS DoanhThuBanBuon,
    SUM(CASE WHEN s.TRANS_CODE IN ('211','221','232') THEN s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE IN ('212','222') THEN s.SURPLUS ELSE 0 END) AS LaiGop,
    SUM(CASE WHEN s.TRANS_CODE = '221' THEN s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '222' THEN s.SURPLUS ELSE 0 END) AS LaiGopBanLe,
    SUM(CASE WHEN s.TRANS_CODE = '211' THEN s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '212' THEN s.SURPLUS ELSE 0 END) AS LaiGopBanBuon,
    -- "Giá trị hàng hỏng hủy" (TRANS_CODE 318) — KHÔNG trừ trả hàng (không
    -- có mã "trả hàng hỏng hủy" riêng); GIẢ ĐỊNH cùng công thức AMOUNT+
    -- SURPLUS như các mã khác (chưa có xác nhận riêng của DBA về ý nghĩa 2
    -- cột này cho giao dịch 318 — báo lại nếu số ra sai với thực tế).
    SUM(CASE WHEN s.TRANS_CODE = '318' THEN s.AMOUNT + s.SURPLUS ELSE 0 END) AS GiaTriHongHuy
FROM dbo.STRANS s
JOIN dbo.SKU_DEF d ON d.SKU_ID = s.SKU_ID
LEFT JOIN dbo.DEPTLIST dl ON dl.DEPT_ID = d.DEPT_ID
WHERE s.STATUS <> 'D' AND s.TRANS_CODE IN ('211','221','232','212','222','318')
GROUP BY s.STK_ID, d.DEPT_ID, dl.DEPT_NAME_U, CAST(s.TRAN_DATE AS DATE);

-- SỬA bản 11.74 (theo yêu cầu người dùng, 01/12/2026 — "nghiệp vụ báo bị
-- lệch số") — TRƯỚC ĐÂY CHỈ TRANS_CODE='333' (mua chung qua Fuji), THIẾU
-- '133' (mua riêng) — xác nhận bằng dữ liệu thật tháng 11/2026: 133 =
-- 7.847.580.545đ, 333 = 58.129.495.550đ (thiếu ~12% giá trị). MỞ RỘNG
-- WHERE sang CẢ 2 mã, THÊM 4 measure tách riêng 133/333 (GIỮ NGUYÊN
-- GROUP BY — KHÔNG thêm TRANS_CODE vào GROUP BY ở VIEW NÀY, khác hẳn
-- V_HCRC_NHAPHANG_SKU_NGANHHANG — đổi GROUP BY ở ĐÂY sẽ đổi luôn MaThucThe/
-- EntityCode, phá vỡ cơ chế khử trùng (entity,ngày) của
-- compositeReportRunner.js:aggregateDailyRowsByEntity() dùng cho báo cáo
-- "Nhập hàng theo ngành hàng" — xem rp-server/lib/compositeReportRunner.js).
--
-- SỬA bản 11.88 (theo yêu cầu người dùng, 02/12/2026 — "tổng giá trị bạn
-- lấy hai giao dịch (133+333) - (114,115,314,315)") — MỞ RỘNG WHERE thêm
-- 4 mã trả lại ('114'/'115'=trả lại mua riêng, '314'/'315'=trả lại mua
-- chung qua Fuji, xác nhận qua AskUserQuestion), TRỪ TRỰC TIẾP vào
-- SoLuongNhap/GiaTriNhap (y hệt công thức V_HCRC_DOANHTHU_NGANHHANG đã
-- làm cho bán/trả hàng), THÊM 4 measure breakdown
-- SoLuongTraMuaRieng/GiaTriTraMuaRieng/SoLuongTraMuaChung/GiaTriTraMuaChung.
-- Báo cáo "Nhập hàng theo ngành hàng" KHÔNG có bộ lọc "Kênh mua" (kiến
-- trúc `composite` không hỗ trợ công thức đổi theo filter) nên việc trừ
-- áp dụng CỐ ĐỊNH — khác "...theo mã hàng" (`V_HCRC_NHAPHANG_SKU_NGANHHANG`,
-- có bộ lọc thật, netting qua đổi dấu từng dòng, xem
-- "bc-nhap-hang-sku-nganhhang.md"). ⚠️ ĐỔI GIÁ TRỊ `GiaTriNhap`/
-- `SoLuongNhap` của MỌI ngày đã đồng bộ trước đó (khác bản 11.74 chỉ
-- thêm cột mới) — PHẢI resync domain `nhaphang_nganhhang` (xem mục 3).
CREATE OR ALTER VIEW dbo.V_HCRC_NHAPHANG_NGANHHANG AS
SELECT
    m.STK_ID + '_' + d.DEPT_ID AS MaThucThe,
    m.STK_ID, d.DEPT_ID, dl.DEPT_NAME_U AS TenNganhHang,
    CAST(m.TRAN_DATE AS DATE) AS WORK_DATE,
    SUM(CASE WHEN m.TRANS_CODE IN ('133','333') THEN m.QTY ELSE -m.QTY END) AS SoLuongNhap,
    SUM(CASE WHEN m.TRANS_CODE IN ('133','333') THEN m.AMOUNT ELSE -m.AMOUNT END) AS GiaTriNhap,
    SUM(CASE WHEN m.TRANS_CODE = '133' THEN m.QTY ELSE 0 END) AS SoLuongNhap133,
    SUM(CASE WHEN m.TRANS_CODE = '133' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap133,
    SUM(CASE WHEN m.TRANS_CODE = '333' THEN m.QTY ELSE 0 END) AS SoLuongNhap333,
    SUM(CASE WHEN m.TRANS_CODE = '333' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap333,
    SUM(CASE WHEN m.TRANS_CODE IN ('114','115') THEN m.QTY ELSE 0 END) AS SoLuongTraMuaRieng,
    SUM(CASE WHEN m.TRANS_CODE IN ('114','115') THEN m.AMOUNT ELSE 0 END) AS GiaTriTraMuaRieng,
    SUM(CASE WHEN m.TRANS_CODE IN ('314','315') THEN m.QTY ELSE 0 END) AS SoLuongTraMuaChung,
    SUM(CASE WHEN m.TRANS_CODE IN ('314','315') THEN m.AMOUNT ELSE 0 END) AS GiaTriTraMuaChung
FROM dbo.STRANS m
JOIN dbo.SKU_DEF d ON d.SKU_ID = m.SKU_ID
LEFT JOIN dbo.DEPTLIST dl ON dl.DEPT_ID = d.DEPT_ID
WHERE m.TRANS_CODE IN ('133','333','114','115','314','315') AND m.STATUS NOT IN ('D','E')
GROUP BY m.STK_ID, d.DEPT_ID, dl.DEPT_NAME_U, CAST(m.TRAN_DATE AS DATE);
```

Đã chạy thật, kết quả hợp lý (danh mục ngành hàng gặp thật: Thực phẩm
tươi, Hoá phẩm, Tạp hoá, Đồ uống/Thuốc lá, Mỹ phẩm, Hoá chất, Giấy vệ
sinh, Nông sản, Gia dụng, Thời trang, Phi thực phẩm khác, Vận chuyển).

**File .sql riêng** (bản 11.74, trích ra cho đúng quy ước — trước đó CHỈ
nằm ở đây dạng markdown, khiến checklist triển khai bản 11.74 BỎ SÓT
không bảo chạy, gây lỗi "VIEW thiếu cột" thật trên production):
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu-Nhập hàng theo Ngành hàng (DSMART16 trung tâm).sql`
— SQL ở 2 file giống nhau, chạy 1 trong 2 đều được.

### VIEW Lịch sử (CSDL `DSMART16_EOM`)

`SKU_DEF`/`DEPTLIST` **KHÔNG có** trên `DSMART16_EOM` (xác nhận qua
`INFORMATION_SCHEMA.TABLES`, kết quả rỗng) — mirror kỹ thuật "Script B"
(báo cáo doanh thu cuối ngày.md) + VIEW Đơn đặt hàng Lịch sử: UNION ALL
toàn bộ bảng `STRANS_YYYYMM`/`STRANS_EOM` (sinh SQL tự động từ
`sys.tables`), JOIN CHÉO `DSMART16.dbo.SKU_DEF`/`DEPTLIST` (cùng 1 SQL
Server instance, có tiền lệ hoạt động thật với `STOCK`/`SUPPLIER`). Xem
file đầy đủ: `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Doanh thu-Nhập hàng theo Ngành hàng Lịch sử (DSMART16_EOM).sql`.

## 3. Đồng bộ (ETL)

`etl/scripts/seedNganhHangSync.js` — tạo/cập nhật 2 (hoặc 4 với
`--with-history`) job đồng bộ, domain MỚI hoàn toàn
(`doanhthu_nganhhang`/`nhaphang_nganhhang`), KHÔNG đụng domain
`doanhthu_chinhanh` hiện có:

```
node etl/scripts/seedNganhHangSync.js                  # 2 job Live
node etl/scripts/seedNganhHangSync.js --with-history    # + 2 job Lịch sử (sau khi đã chạy VIEW Lịch sử)
```

Tái dùng NGUYÊN VẸN 2 "Nguồn dữ liệu" đã có sẵn từ
`seedLdtdHcrcSync.js` ("DSMART16 - Live"/"DSMART16 - Lịch sử") — không tạo
nguồn dữ liệu mới.

**⚠️ Resync bắt buộc 1 lần sau bản 11.74** (thêm cột 133/333) — job Live
dùng `WORK_DATE` làm watermark (quét TIẾN, không tự quay lại), nên dữ
liệu ngày ĐÃ đồng bộ TRƯỚC bản 11.74 sẽ KHÔNG BAO GIỜ tự có đủ cột
133/333 dù chạy lại `seedNganhHangSync.js` bao nhiêu lần — xem comment
đầy đủ trong `etl/scripts/resyncNhapHangNganhHangLive.js`/
`resyncNhapHangSkuNganhHangLive.js` (mirror đúng mẫu
`resyncDoanhThuNganhHangLive.js` bản 9.68 — dry-run mặc định, `--confirm`
mới thực sự xoá+resync, CHỈ job Live, vài phút, KHÔNG đụng job Lịch sử).
CHẠY XÁC NHẬN với người dùng TRƯỚC (thao tác xoá dữ liệu đã đồng bộ, dù
phạm vi hẹp) — không tự ý chạy `--confirm`.

**⚠️ Resync bắt buộc 1 lần sau bản 11.88** (THÊM 4 mã trả lại, TRỪ TRỰC
TIẾP vào `GiaTriNhap`/`SoLuongNhap` của domain `nhaphang_nganhhang` VÀ
`nhaphang_sku_nganhhang`) — DÙNG LẠI NGUYÊN VẸN 2 script resync ở trên
(KHÔNG cần script mới, generic theo domain/tên job, không hardcode tên
cột) — CHẠY CẢ 2:
```
node etl/scripts/resyncNhapHangNganhHangLive.js --confirm
node etl/scripts/resyncNhapHangSkuNganhHangLive.js --confirm
```
🛑 **Cảnh báo bản 14.97**: KHÔNG chạy lại dòng thứ 2. Nó xoá hết số nhập hàng theo mã hàng, nguồn này không có job Lịch sử nên tháng DSMART16 không còn giữ sẽ mất hẳn. Xem cảnh báo ở `bc-nhap-hang-sku-nganhhang.md` mục 1.

KHÁC bản 11.74 (chỉ thêm cột mới, dữ liệu cũ vẫn ĐÚNG) — bản 11.88 ĐỔI
GIÁ TRỊ `GiaTriNhap`/`SoLuongNhap` của domain `nhaphang_nganhhang` cho
MỌI ngày đã đồng bộ trước đó (từ "chỉ cộng 133+333" sang "đã trừ trả
lại") — KHÔNG resync thì báo cáo "Nhập hàng theo ngành hàng" hiện SỐ SAI
(thiếu phần trừ) cho mọi ngày lịch sử, không chỉ thiếu cột mới như bản
11.74. CHẠY XÁC NHẬN với người dùng TRƯỚC (thao tác xoá dữ liệu đã đồng
bộ) — không tự ý chạy `--confirm`.

**"Giá trị hàng hỏng hủy" + Bán lẻ/Bán buôn** (bản 9.63 → GIẢI QUYẾT bản
9.68) — KHÔNG CÒN domain/job riêng (`hanghonghuy_nganhhang`/
`seedHangHongHuySync.js` đã XOÁ bỏ) — GỘP LUÔN vào `measureColumns` của 2
job doanh thu ở trên (`DoanhThuBanLe`/`DoanhThuBanBuon`/`LaiGopBanLe`/
`LaiGopBanBuon`/`GiaTriHongHuy`, xem mục 2), vì cùng 1 VIEW nguồn — chạy
LẠI `seedNganhHangSync.js` (không cần script riêng nào khác) sau khi VIEW
đã có đủ cột mới là tự đồng bộ đủ cả hàng hỏng hủy lẫn Bán lẻ/Bán buôn.

## 4. Chỉ tiêu "theo toàn công ty"

Khác hẳn chỉ tiêu LDTD/HCRC (theo từng siêu thị, `EntityCode = MaSieuThi`)
— chỉ tiêu ngành hàng dùng `EntityCode = MaNganhHang` (= `DEPT_ID`),
**KHÔNG tách chi nhánh**. Cơ chế nhập (xem
`etl/lib/salesTargetsImport.js:parseGenericShape()`): file Excel shape
"generic" — để **TRỐNG** `MaSieuThi`, CHỈ điền `MaNganhHang` = chỉ tiêu
theo toàn công ty cho đúng ngành hàng đó.

**Bản 9.73** (theo yêu cầu người dùng — "tách chỉ tiêu bán buôn, bán lẻ
... không cần mã siêu thị đâu") — RIÊNG 2 domain **Chỉ tiêu Doanh thu
theo ngành hàng**/**(LDTD)** dưới đây: file mẫu/nhập/xuất **BỎ HẲN cột
`MaSieuThi`** (không chỉ để trống — domain này LUÔN "theo toàn công ty",
không bao giờ có khái niệm siêu thị), và `ChiTieuDoanhThu`/`ChiTieuLaiGop`
(1 số Total duy nhất) **TÁCH thành 2 cột mỗi bên**
(`ChiTieuDoanhThuBanLe`/`BanBuon`, `ChiTieuLaiGopBanLe`/`BanBuon`) — cột
"Total" trên báo cáo (`lib/nganhHangBrgRunner.js`) tự CỘNG 2 cột lại,
không nhập riêng. Cơ chế opt-in qua tham số `genericNoStoreCode=true`
truyền vào `createSalesTargetsRouter(...)` (xem `etl/server.js`) —
`matchShape()`/`parseGenericShape()` giờ nhận dạng ĐƯỢC CẢ file có
`MaSieuThi` (hành vi cũ, domain Nhập hàng vẫn dùng) LẪN file CHỈ có
`Thang`+`MaNganhHang` (domain này, không có cột `MaSieuThi` nào cả).
Domain **Chỉ tiêu Nhập hàng theo ngành hàng** (`sales-targets-nganhhang-nh`)
**KHÔNG đổi** — vẫn giữ cột `MaSieuThi` (để trống) + `ChiTieuGiaTriNhap`
1 cột duy nhất như cũ, không có yêu cầu tách Bán lẻ/Bán buôn cho nhập hàng.

**Bản 9.89** (theo yêu cầu người dùng — tách thêm chỉ tiêu theo khối Toàn
hệ thống BRG/LFL/NSO, KHÔNG dùng chung 1 bộ 4 cột Total cho cả 3 khối như
trước) — 4 cột ở trên GIỜ LÀ chỉ tiêu khối "Toàn hệ thống BRG" (Total)
riêng, thêm 8 cột MỚI hậu tố `_LFL`/`_NSO` cho 2 khối còn lại (tổng 12
cột) — xem mục 12 bên dưới.

3 trang etl-admin (router `createSalesTargetsRouter(..., shape='generic', genericTargetColumns, genericNoStoreCode)`):

- **Chỉ tiêu Doanh thu theo ngành hàng** (`/sales-targets-nganhhang-dt`,
  domain `sales-targets-nganhhang-dt`, cột `ChiTieuDoanhThuBanLe`/
  `ChiTieuDoanhThuBanBuon` + `ChiTieuLaiGopBanLe`/`ChiTieuLaiGopBanBuon`
  — bản 9.73, xem trên; `genericNoStoreCode=true`).
- **Chỉ tiêu Doanh thu theo ngành hàng (LDTD)** (`/sales-targets-nganhhang-dt-ldtd`,
  domain `sales-targets-nganhhang-dt-ldtd`, cùng 4 cột trên — trang RIÊNG
  của đội Lãnh đạo Tập đoàn, KHÔNG ghi đè Chỉ tiêu của trang trên).
- **Chỉ tiêu Nhập hàng theo ngành hàng** (`/sales-targets-nganhhang-nh`,
  domain `sales-targets-nganhhang-nh`, cột `ChiTieuGiaTriNhap` — KHÔNG đổi,
  vẫn còn cột `MaSieuThi`, `genericNoStoreCode` mặc định `false`).

KHÔNG đối chiếu `findUnknownEntityCodes` (actualDataDomain bỏ trống) — mã
ngành hàng (`DEPT_ID`) khác hẳn granularity entityCode của domain thực đạt
(`<STK_ID>_<DEPT_ID>`), so khớp chuỗi CHÍNH XÁC ở đây sẽ báo sai cho MỌI
dòng.

## 5. Cơ chế tính — 2 báo cáo DOANH THU (`SourceType='nganhHangBrg'`, bản 9.63/9.67/9.68)

Dedicated runner `rp-server/lib/nganhHangBrgRunner.js` (mirror
`lib/purchaseOrderRunner.js`) — KHÔNG dùng `SourceType='composite'` vì hình
dạng đặc thù (nhân 3 khối cho CÙNG 1 lần đọc domain, điều cơ chế composite
(mục "Cơ chế ghép" bên dưới, vẫn dùng cho "Nhập hàng theo ngành hàng")
không hỗ trợ sẵn). Tái dùng các hàm đọc/gộp `dwh.ReportFacts` đã có
(`fetchAllReportRows`, `remapEntityCode`, `aggregateDailyRowsByEntity`,
`resolveRequestedRange` — lộ thêm từ `compositeReportRunner.js`, additive,
không đổi báo cáo khác).

**`targetDomain` đọc từ `definition.targetDomain`** (KHÔNG hardcode trong
runner) — MỖI ReportId trỏ đúng domain Chỉ tiêu RIÊNG của nó (bảng đầu
file). Thiếu `targetDomain` trong `DefinitionJson` → runner throw lỗi rõ
ràng ngay, không âm thầm chạy sai.

**Luồng xử lý mỗi lần chạy**:

1. Đọc `doanhthu_nganhhang` 2 lần (kỳ hiện tại + cùng kỳ năm trước, dịch
   đúng 1 năm) — CHỈ 1 domain, Bán lẻ/Bán buôn/hàng hỏng hủy đã nằm SẴN
   trong đó từ bản 9.68 (KHÔNG còn fetch thêm domain `hanghonghuy_nganhhang`
   riêng nữa như bản 9.63/9.67).
2. Tra `targetMap` theo `MaNganhHang`, từ ĐÚNG `targetDomain` của báo cáo
   đang chạy.
3. Với MỖI `STK_ID` xuất hiện trong dữ liệu — phân loại LFL/NSO (mục 7),
   gộp vào 1 trong 2 tập `lflStkIds`/`nsoStkIds`.
4. Với MỖI khối (BRG = không lọc, LFL = lọc theo `lflStkIds`, NSO = lọc
   theo `nsoStkIds`) — gộp dữ liệu theo `DEPT_ID`, PUSH 1 dòng
   `__isSectionHeader` (tiêu đề ngang mở đầu khối) + 1 dòng/ngành hàng
   ĐÃ CÓ Chỉ tiêu HOẶC CÓ doanh thu thật ở kỳ đang xem hoặc 1 trong các
   kỳ so sánh (bản 9.77 + 10.10 + 14.74, xem dưới — KHÔNG còn cố định đủ 12 dòng) + 1 dòng "Tổng cộng"
   (`__isSubtotal`).

**Bản 9.77** (theo yêu cầu người dùng — "up ngành hàng nào chỉ hiện ra
được báo cáo ngành hàng đó"): DANH SÁCH 12 ngành hàng ở `NGANH_HANG_LIST`
(`rp-server/lib/nganhHangBrgRunner.js`) là danh mục ĐẦY ĐỦ tối đa, nhưng
MỖI LẦN CHẠY báo cáo chỉ hiện dòng cho ngành hàng NÀO ĐÃ CÓ Chỉ tiêu nhập
trong ĐÚNG kỳ/khoảng ngày đang xem — lọc ban đầu bằng
`NGANH_HANG_LIST.filter(item => targetMap.has(item.code))` (`targetMap`
dựng từ `loadNganhHangTargetsProportional()`, ĐÃ cộng dồn theo
`entityCode` cho khoảng `[range.from, range.to]` của kỳ báo cáo).

**Bản 10.10** (theo yêu cầu người dùng — "muốn lấy được thông tin doanh
thu ngay cả khi không có dữ liệu chỉ tiêu"): MỞ RỘNG điều kiện trên —
ngành hàng CÓ DOANH THU THẬT (kỳ hiện tại HOẶC cùng kỳ năm trước, ở BẤT
KỲ `STK_ID` nào trong toàn hệ thống, không lọc theo khối) **CŨNG** hiện
dòng dù CHƯA có Chỉ tiêu kỳ đó — trước bản này bị ẩn hẳn (dù phát sinh
doanh thu thật).

**Bản 14.74 (người dùng chốt 23/12/2026)**: thêm ngành hàng chỉ có doanh thu tháng trước (M-1) hoặc ở khoảng "So sánh tuỳ
chỉnh" đang chọn; cột Thực đạt kỳ này của ngành đó là 0. Trước đây các ngành này bị ẩn nên "% so cùng M-1" ở dòng Tổng cộng cao
hơn thật. Điều kiện đầy đủ, chỉ cần 1 trong 5: có Chỉ tiêu; có doanh thu kỳ đang xem; cùng kỳ năm trước (Y-1); tháng trước (M-1);
khoảng so sánh tuỳ chỉnh.

Ngành hàng CHƯA nhập Chỉ tiêu VÀ CHƯA phát sinh doanh thu ở kỳ nào (cả hệ
thống) — vẫn KHÔNG có dòng riêng, tránh hiện 12 dòng trắng mỗi kỳ không
ai cần xem. Dòng nào thiếu Chỉ tiêu, cột "Chỉ tiêu"/"% so chỉ tiêu" hiện
"—" (`null`), cột "Thực đạt" (doanh thu) vẫn hiện ĐÚNG số thật.

Cả 2 bản đều áp dụng: **"Tổng cộng" mỗi khối = tổng CHỈ các dòng ĐANG
hiển thị**, để luôn khớp đúng số cộng người xem thấy trên báo cáo (từ
bản 10.10, dòng doanh thu mới được hiện thêm cũng được cộng vào Tổng
cộng — ĐÚNG ý người dùng, khác hẳn trước đây bị loại cả khỏi Tổng cộng).
Áp dụng ĐỒNG NHẤT cả 3 khối BRG/LFL/NSO (dùng CHUNG 1 danh sách
`nganhHangToShow`, không phân biệt theo khối — 1 khối có thể hiện
"Thực đạt = 0" cho ngành hàng đó nếu khối đó thật sự không phát sinh gì,
vẫn đúng số liệu thật của riêng khối). Muốn 1 ngành hàng CHẮC CHẮN hiện
trong báo cáo dù chưa có doanh thu — vẫn nhập Chỉ tiêu như trước (ÍT
NHẤT 1 trong 4 cột Bán lẻ/Bán buôn của Doanh thu hoặc Lãi gộp, đúng kỳ —
xem `etl/lib/salesTargetsImport.js`/trang "Chỉ tiêu theo ngành hàng" ở
etl-admin).

**Từ bản 18.0, "Bán lẻ" ở bảng dưới là bán lẻ đã trừ B2B trong bán lẻ, và có thêm cột B2B cùng nhóm cột Ước: xem mục 1.0.**

**Công thức từng cột** — bản 9.68, SỬA LẠI cột "Chỉ tiêu" ở bản 9.73: MỖI
1 trong 8 chỉ số (4 Doanh thu + 4 Lãi gộp) có 3 CỘT CON "Total"/"Bán lẻ"/
"Bán buôn" (đúng cấu trúc file mẫu Excel gốc, mọi tỷ lệ làm tròn 1 chữ số
thập phân; thiếu mẫu số → `null`, hiển thị "—", KHÔNG phải `0`/lỗi):

| Cột | Total | Bán lẻ | Bán buôn |
|---|---|---|---|
| Chỉ tiêu | = Bán lẻ + Bán buôn (kênh nào CHƯA nhập coi như 0 khi cộng — "có dữ liệu" khi ÍT NHẤT 1 trong 2 kênh có số, bản 9.73) | `target.ChiTieuDoanhThuBanLe` | `target.ChiTieuDoanhThuBanBuon` |
| Thực đạt | `current.measures.DoanhThu` | `current.measures.DoanhThuBanLe` | `current.measures.DoanhThuBanBuon` |
| % so chỉ tiêu | Thực đạt Total ÷ Chỉ tiêu Total × 100 | Thực đạt Bán lẻ ÷ Chỉ tiêu Bán lẻ × 100 (bản 9.73, trước đây luôn `null`) | tương tự, theo Bán buôn |
| % so cùng kỳ năm trước | Thực đạt Total ÷ Thực đạt Total cùng kỳ × 100 | Thực đạt Bán lẻ ÷ Thực đạt Bán lẻ cùng kỳ × 100 | tương tự, theo Bán buôn |
| **Giá trị hàng hỏng hủy** | = Bán lẻ + Bán buôn | `current.measures.GiaTriHongHuy` TOÀN BỘ (giả định — "bán buôn thường không có hàng hỏng hủy") | luôn `0` |
| Lãi gộp — Tỷ lệ | Lãi gộp Giá trị Total ÷ **Doanh thu cuối** (= Thực đạt Total − Giá trị hàng hỏng hủy Total) × 100 — ÁP DỤNG CẢ 3 KHỐI từ bản 9.68 | Lãi gộp Giá trị Bán lẻ ÷ Thực đạt Bán lẻ × 100 | Lãi gộp Giá trị Bán buôn ÷ Thực đạt Bán buôn × 100 |
| Lãi gộp — Giá trị | = Bán lẻ + Bán buôn (ĐÃ trừ hàng hỏng hủy — KHÁC bản 9.63/9.67 lấy thẳng KHÔNG trừ) | `current.measures.LaiGopBanLe` − Giá trị hàng hỏng hủy Bán lẻ | `current.measures.LaiGopBanBuon` − Giá trị hàng hỏng hủy Bán buôn (= không đổi, vì luôn 0) |
| Lãi gộp — % so chỉ tiêu | Lãi gộp Giá trị Total ÷ Chỉ tiêu Lãi gộp Total × 100 | Lãi gộp Giá trị Bán lẻ ÷ `target.ChiTieuLaiGopBanLe` × 100 (bản 9.73, trước đây luôn `null`) | tương tự, theo Bán buôn |
| Lãi gộp — % so cùng kỳ năm trước | Lãi gộp Giá trị Total ÷ Lãi gộp Giá trị Total cùng kỳ (đã trừ hàng hỏng hủy cùng kỳ) × 100 | tương tự, theo Bán lẻ | tương tự, theo Bán buôn |

**Chọn vài siêu thị (bản 14.97)**: ở dòng Tổng cộng của khối đang chọn siêu thị, "Lãi gộp — Chỉ tiêu" và "Lãi gộp — % so chỉ tiêu" để trống, vì chỉ tiêu lãi gộp chỉ nhập cho cả
công ty. Trước đây lấy lãi gộp của vài siêu thị chia cho chỉ tiêu cả công ty nên ra % rất thấp. Chỉ tiêu doanh thu ở dòng này vẫn lấy theo siêu thị đã chọn (mục 19).

**Ngành hàng ngoài danh mục (bản 14.97)**: báo cáo chỉ có 12 ngành (1001, 1002, 2001 đến 2007, 3001 đến 3003). Ngành khác có doanh thu thì không có dòng và không vào tổng; web hiện
câu nhắc màu vàng nêu mã ngành, tên và số tiền. Vì vậy tổng ở đây có thể thấp hơn báo cáo khác đúng bằng số tiền trong câu nhắc.

**Cấp banner thứ 3 "Doanh thu"/"Giá trị hàng hỏng hủy"/"Lãi gộp"**
(`definition.columnSuperGroups`, bản 9.73 — theo yêu cầu người dùng, khớp
đúng 3 CẤP tiêu đề của file mẫu Excel gốc: "Doanh thu" gộp ngang 4 nhóm
con Chỉ tiêu/Thực đạt/%CT/%CK, "Lãi gộp" gộp 4 nhóm con còn lại. "Giá trị
hàng hỏng hủy" (cột MỚI THÊM bản 9.68, không có trong file mẫu gốc) —
bản 9.73 ban đầu để KHÔNG thuộc super-group nào, tạo khoảng trắng đứt
quãng giữa "Doanh thu"/"Lãi gộp"; bản 9.74 (theo phản hồi người dùng —
"merge cái dòng ở trên cho đồng bộ liền mạch... nhìn nó đẹp") đổi sang
TỰ CÓ banner riêng (`groupLabels` chỉ 1 phần tử, tự thành 1 "super-group"
của chính nó) — màu HEX riêng `8B2E2E` (không dùng tên màu `red` có sẵn,
vì tên đó trùng đúng màu nhạt của dòng nhóm con bên dưới — mất phân cấp
đậm/nhạt như 2 bên cạnh) — cơ chế dùng chung opt-in mới ở CẢ 3 nơi xuất/hiển thị
(`rp-server/lib/exportExcel.js`/`lib/exportPdf.js`/
`rp-user/src/components/DataTable.jsx`), thêm ĐÚNG 1 dòng tiêu đề MỚI phía
TRÊN dòng `columnGroups` hiện có — KHÔNG đổi báo cáo nào khác (không khai
field này thì vẽ như cũ, 2 dòng tiêu đề). `routes/reports.js`:/export VÀ
`jobs/reportEmailScheduler.js` (gửi email tự động) TRƯỚC ĐÂY chỉ đọc
`definition.columnGroups`/`standaloneColumnColors` TĨNH từ DefinitionJson
— lỗi THẬT đã gặp: báo cáo này tính 2 field đó (và `columnSuperGroups`)
ĐỘNG lúc chạy (`lib/nganhHangBrgRunner.js`, không lưu tĩnh), nên Excel/PDF
xuất ra (cả nút "Xuất" lẫn email tự động) LUÔN mất hẳn màu/3 khối
BRG-LFL-NSO dù xem trên web vẫn đúng — đã sửa đọc từ KẾT QUẢ
`runDefinition()` (ưu tiên hơn `definition.*` tĩnh, AN TOÀN cho mọi báo
cáo khác vì 2 giá trị đó LUÔN giống hệt nhau ở mọi SourceType khác).

Dòng "Tổng cộng" mỗi khối: CỘNG DỒN giá trị tuyệt đối của 12 dòng (bao gồm
3 kênh) rồi tính LẠI % từ tổng (không lấy trung bình cộng % từng dòng) —
`__isSubtotal: true`; riêng dòng Tổng cộng khối "Toàn hệ thống BRG" thêm
`__isGrandTotal: true` (tô màu đồng nhất, xem `lib/reportCellFormat.js`).

**Dòng tiêu đề ngang mở đầu mỗi khối** (`__isSectionHeader: true` +
`__sectionLabel`/`__sectionColor`) — tính năng MỚI bản 9.68 (theo yêu cầu
người dùng — "Khối phải quy ngang trên dòng đầu tiên... cover all cột
theo kiểu merge lại thành 1 dòng"): render 1 Ô duy nhất MERGE hết số cột
(`colSpan`/`mergeCells`/vẽ 1 hình chữ nhật trải hết bề rộng, tuỳ nơi
render), nền màu `__sectionColor` (hex 6 ký tự), chữ trắng đậm. Đã thêm
opt-in vào CẢ 3 nơi hiển thị/xuất dùng chung —
`rp-user/src/components/DataTable.jsx`, `rp-server/lib/exportExcel.js`,
`rp-server/lib/exportPdf.js` — và vào `lib/reportCellFormat.js`
(`computeSttValues`/`computeZebraFlags` bỏ qua dòng này, không đánh STT,
không tính vào đếm xen kẽ zebra). KHÔNG ảnh hưởng báo cáo nào khác (chỉ áp
dụng khi `row.__isSectionHeader === true`, không báo cáo nào khác đặt cờ
này).

`columnGroups`: 9 nhóm, mỗi nhóm 3 cột con Total/Bán lẻ/Bán buôn — 4 nhóm
"Doanh thu — ..." (xanh lá), 1 nhóm "Giá trị hàng hỏng hủy" (đỏ — bản 9.74
có thử đổi ngắn gọn thành "Hàng hỏng hủy" rồi ĐỔI LẠI theo yêu cầu người
dùng, giữ nguyên "Giá trị hàng hỏng hủy"), 4 nhóm "Lãi gộp — ..." (cam).
Từ bản 9.73 CÒN THÊM `columnSuperGroups` — 1 dòng tiêu đề CAO HƠN gộp
"Doanh thu" (4 nhóm Doanh thu) và "Lãi gộp" (4 nhóm Lãi gộp) — bản 9.74
THÊM "Giá trị hàng hỏng hủy" làm super-group thứ 3 (tự nó 1 nhóm, trước
đó để trống dòng này tạo khoảng trắng đứt quãng giữa "Doanh thu"/"Lãi
gộp", theo phản hồi người dùng "merge cho đồng bộ liền mạch"). Bản 9.75
(cùng phản hồi người dùng, ý tiếp theo — "total/bán lẻ/bán buôn merge
thành 2 dòng luôn") sửa tiếp: super-group CHỈ CÓ ĐÚNG 1 nhóm con (như
"Giá trị hàng hỏng hủy") GỘP LUÔN với dòng nhãn nhóm (CẤP 2) ngay bên
dưới thành 1 Ô duy nhất cao gấp đôi (`rowSpan`/merge dọc Excel, màu/chữ
TRẮNG của chính super-group) — TRƯỚC ĐÓ vẫn vẽ 2 Ô CHỒNG NHAU cùng 1 chữ
lặp lại (banner CẤP 1 riêng + nhãn nhóm CẤP 2 riêng, dù cùng 1 nội dung).
Dòng Total/Bán lẻ/Bán buôn (CẤP 3, lá) GIỮ NGUYÊN màu NHẠT của chính
nhóm, không đổi theo màu đậm của banner gộp phía trên. KHÔNG còn
`standaloneColumnColors` ("Doanh thu cuối" không còn là cột hiển thị
riêng — chỉ dùng NGẦM để tính mẫu số Tỷ lệ lãi gộp Total, đúng file mẫu
gốc không có cột này).

**2 giả định đã nêu rõ với người dùng lúc demo, CHƯA có xác nhận cuối
cùng** (nếu sai, chỉ cần sửa `rp-server/lib/nganhHangBrgRunner.js`, không
đụng VIEW/ETL):

1. Mã 232 (gộp sẵn vào Total từ trước, không rõ kênh) CHỈ cộng vào
   "Total", KHÔNG cộng vào "Bán lẻ"/"Bán buôn" — 2 cột đó có thể KHÔNG
   cộng đúng bằng Total nếu 232 khác 0 trong kỳ.
2. "Giá trị hàng hỏng hủy" GÁN HẾT cho kênh "Bán lẻ" ("bán buôn thường
   không có hàng hỏng hủy" — theo người dùng) — mã 318 không tự phân biệt
   kênh trong `STRANS`, không có cách tách thật nếu giả định này sai.

## 5b. Cơ chế ghép trong báo cáo — "Nhập hàng theo ngành hàng" (`SourceType='composite'`, KHÔNG đổi)

Entity thực đạt (domain `nhaphang_nganhhang`) ở khoá chi tiết
`<STK_ID>_<DEPT_ID>` (để LỌC được theo chi nhánh), còn chỉ tiêu ở khoá thô
`DEPT_ID`. 2 khối LỆCH khoá — cơ chế ghép-theo-entityCode thường (Map
trong `runCompositeReport()`) không tự khớp được. Giải quyết bằng
`block.remapEntityCode` — áp dụng NGAY SAU khi khối trả rows thô (TRƯỚC
bước ghép giữa các khối): lọc rows theo `filterField`/`filterValuesField`
(vd `STK_ID`/`branches` — bộ lọc "Chi nhánh" người dùng chọn), rồi gộp lại
theo `field` (vd `DEPT_ID`) thành entityCode MỚI, CỘNG DỒN measures. Xem
chú thích đầy đủ (code + lý do) ở `rp-server/lib/compositeReportRunner.js`.

## 6. Định nghĩa báo cáo

`rp-server/scripts/seedNganhHangReports.js` — cả 3 `ReportId`:

- `bc-doanh-thu-nganhhang`/`bc-doanh-thu-nganhhang-ldtd`: `SourceType =
  'nganhHangBrg'`, `DefinitionJson` CHỈ cần `title`/`exportTitle`/
  `exportFileCode`/`domain`/`targetDomain`/`filters` — cột/khối/công thức
  KHÔNG khai ở đây, runner tự khai trong code (mục 5), không đọc từ
  `DefinitionJson`.
- `bc-nhap-hang-nganhhang`: `SourceType = 'composite'`, giữ nguyên 3 khối
  `current`/`lastYear`/`target` + `columns` như trước (không đổi).
  **Bản 11.73** (theo yêu cầu người dùng — "thêm dòng tổng tiền ở cuối") —
  thêm `DefinitionJson.groupBy` với `groups: []` (KHÔNG nhóm gì thật —
  dùng CHỈ để có dòng "Tổng" cuối bảng MIỄN PHÍ từ cơ chế
  `lib/compositeReportRunner.js` đã có sẵn, xem chú thích đầy đủ trong
  `seedNganhHangReports.js`) — "Chỉ tiêu"/"Thực nhập"/"Cùng kỳ năm trước"
  cộng dồn, "Tỷ lệ đạt"/"Tỷ lệ % LFL" TÍNH LẠI từ tổng (không cộng %). Thứ
  tự sắp xếp (entityCode tăng dần) chuyển từ `definition.sortBy` cũ sang
  `groupBy.sortBy` (nhánh groupBy không đọc `definition.sortBy` nữa).
  **Bản 11.74** (SỬA LỖI THẬT — "nghiệp vụ báo bị lệch số", xem VERSION.md
  mục 11.74) — VIEW nguồn mở rộng `TRANS_CODE IN ('133','333')` (trước đó
  chỉ `333`), thêm 2 cột MỚI "Thực nhập — Mua riêng (133)"/"...Mua chung
  (333)" (`current.measures.GiaTriNhap133`/`GiaTriNhap333`) + dòng ghi
  chú `definition.note`. KHÔNG có bộ lọc "Kênh mua" cho báo cáo này (kiến
  trúc `composite` không hỗ trợ công thức cột đổi theo filter — xem chú
  thích đầy đủ trong `seedNganhHangReports.js`); báo cáo "...theo mã
  hàng" (`bc-nhap-hang-sku-nganhhang`, `directDb`) CÓ bộ lọc thật — xem
  "bc-nhap-hang-sku-nganhhang.md".
  **Bản 11.88** (theo yêu cầu người dùng, 02/12/2026) — VIEW nguồn THÊM 4
  mã trả lại, TRỪ TRỰC TIẾP vào `GiaTriNhap`/`SoLuongNhap` ("Thực nhập —
  Tổng" từ bản này là số ĐÃ TRỪ trả lại, CỐ ĐỊNH — không có bộ lọc để bật/
  tắt, vì lý do kiến trúc `composite` đã nêu trên), thêm 2 cột MỚI "Trả
  lại — Mua riêng (114/115)"/"...Mua chung (314/315)"
  (`current.measures.GiaTriTraMuaRieng`/`GiaTriTraMuaChung`) để đối
  chiếu + cập nhật `definition.note`.

```
node rp-server/scripts/seedNganhHangReports.js [menuCode]   # mặc định reports-mua-hang
```

## 7. Siêu thị NSO — phân loại LFL/NSO cho 2 báo cáo doanh thu (bản 9.63)

Bảng `etl.NsoStores` (`etl-db/schema.sql`): `MaDiem` (NVARCHAR, UNIQUE),
`TenSieuThi` (tuỳ chọn), `IsActive`, `ImportedAt`/`ImportedBy`. Trang
etl-admin "Siêu thị NSO" (menu `nso-stores`, mirror ĐẦY ĐỦ bộ nút trang
"Ánh xạ Điểm - STK_ID": tải file mẫu, nhập Excel, sửa/thêm 1 dòng, khoá/
kích hoạt, xuất Excel, chọn nhiều + xoá hàng loạt). **DÙNG CHUNG đúng 1
danh sách cho CẢ 2 báo cáo doanh thu** (gốc + LDTD) — KHÔNG tách riêng
theo báo cáo, theo yêu cầu người dùng bản 9.67 ("mã NSO sẽ được cập nhật
chung từ file upload vào báo cáo này").

Phân loại 1 `STK_ID` cụ thể đi qua 2 bước tra cứu:

1. `STK_ID` → `MaDiem` (qua "Ánh xạ Điểm - STK_ID" đã có, dùng `MaStkMoi`
   — xem `rp-server/lib/diemStkMapping.js:buildStkIdLookup()`).
2. `MaDiem` → có trong `etl.NsoStores` (IsActive=1) không? CÓ → NSO; KHÔNG
   (hoặc `STK_ID` không tra được `MaDiem` nào) → LFL.

`etl-db/grants.sql` — `GRANT SELECT ON etl.NsoStores TO
etl_diem_stk_reader;` (đọc qua pool `ETL_DIEM_STK` của `rp-server`, cùng
cơ chế với "Ánh xạ Điểm - STK_ID" — xem `rp-server/lib/nsoStores.js`, cache
60s, lỗi kết nối trả `Set` rỗng, KHÔNG làm sập báo cáo).

## 8. "Giá trị hàng hỏng hủy" + Bán lẻ/Bán buôn — ✅ GIẢI QUYẾT bản 9.68

**Lịch sử**: mục này TỪNG 🔴 BLOCKED (bản 9.63-9.67) — lúc đó tưởng cần 1
VIEW/nguồn RIÊNG `V_HCRC_HANGHONGHUY_NGANHHANG` mà DSMART không có. Người
dùng sau đó xác nhận (18/10/2026): hàng hỏng hủy nằm NGAY TRONG `STRANS`
(TRANS_CODE **318**, cùng bảng dùng cho doanh thu) — KHÔNG CẦN VIEW/domain
riêng. CÙNG lúc, người dùng cũng cung cấp mã TRANS_CODE phân biệt Bán lẻ/
Bán buôn (**211**=Bán buôn, **212**=Trả bán buôn, **221**=Bán lẻ,
**222**=Trả bán lẻ) — gộp XỬ LÝ chung 1 lần vì cùng ảnh hưởng tới VIEW/
runner này.

**Nguồn dữ liệu** — xem công thức VIEW đầy đủ ở mục 2 (`GiaTriHongHuy`,
`DoanhThuBanLe`/`DoanhThuBanBuon`, `LaiGopBanLe`/`LaiGopBanBuon`, tất cả
trong `V_HCRC_DOANHTHU_NGANHHANG`). KHÔNG cần `NganhHang`/`NgayGhiNhan`
riêng như dự kiến cũ (mục này trước đây đoán sai hình dạng nguồn, do chưa
biết nó cùng bảng `STRANS`) — `DEPT_ID`/`STK_ID`/`WORK_DATE` đã có sẵn
trong VIEW, join/group giống hệt các cột doanh thu khác.

**2 giả định CHƯA xác nhận cuối cùng với DBA/người dùng** (đã nêu rõ ở
mục 5, lặp lại ở đây để dễ tìm):

1. Mã 232 không tách được Bán lẻ/Bán buôn — chỉ cộng vào "Total".
2. Hàng hỏng hủy (318) gán HẾT cho kênh "Bán lẻ" (bán buôn thường không
   có, theo người dùng) — mã 318 không tự phân biệt kênh.

Nếu DBA xác nhận khác (vd 318 cũng có thể thuộc Bán buôn trong 1 số
trường hợp, hoặc 232 thực ra luôn thuộc 1 kênh cố định) — CHỈ cần sửa
`rp-server/lib/nganhHangBrgRunner.js` (hàm `computeRowFields()`), KHÔNG
cần đổi VIEW/ETL.

**Việc còn lại khi deploy** (xem `deploy/Nhật ký triển khai (từ bản
8.31).md` mục 9.68 để biết đầy đủ các bước, kể cả cho server ĐÃ chạy bản
9.67 trước đó):

1. Chạy lại VIEW `V_HCRC_DOANHTHU_NGANHHANG` (mục 2) trên `DSMART16` — và
   VIEW Lịch sử (`deploy/VIEW DSMART16_EOM/Thiết lập VIEW Doanh thu-Nhập hàng theo Ngành hàng Lịch sử (DSMART16_EOM).sql`) nếu server đã có job Lịch sử.
2. Chạy lại `node etl/scripts/seedNganhHangSync.js` (và `--with-history`
   nếu có job Lịch sử) — cập nhật `MeasureColumnsJson` của 2 job doanh thu
   đã có, KHÔNG tạo job mới.
3. KHÔNG cần chạy `etl/scripts/seedHangHongHuySync.js` nữa (đã XOÁ) — nếu
   server trước đó ĐÃ tạo job/domain `hanghonghuy_nganhhang` (không có
   trong thực tế vì domain đó luôn rỗng — chưa từng chạy được), không cần
   dọn gì thêm.
4. Vào etl-admin → Đồng bộ → "Chạy thử" 2 job Live đã cập nhật, xác nhận
   đồng bộ xong không lỗi, kiểm tra vài dòng có số ở `DoanhThuBanLe`/
   `DoanhThuBanBuon`/`GiaTriHongHuy`.
5. Mở lại 2 báo cáo doanh thu — kiểm tra 24 cột giá trị mới + nhóm "Giá
   trị hàng hỏng hủy" hiện đúng số, dòng tiêu đề ngang mỗi khối hiện đúng
   (web/Excel/PDF).

## 9. "Cùng kỳ năm trước" — ĐÃ XÁC ĐỊNH VIEW Lịch sử chạy đúng, còn 1 bước

VIEW Lịch sử (mục 2) đã chạy thật trên `DSMART16_EOM`, kết quả đúng (ngày
2026-10-05 — dữ liệu quá khứ thật, tên ngành hàng Unicode đúng, số liệu hợp
lý). **KHÔNG cần sửa gì** ở `rp-server/scripts/seedNganhHangReports.js` —
cả 3 báo cáo chỉ khai `domain` (KHÔNG khai `historicalDomain`, khác báo
cáo "(Thành viên)"), vì `etl/scripts/seedNganhHangSync.js` cho CẢ 2 job
Live VÀ Lịch sử (`--with-history`) cùng ghi vào CHUNG 1 `TargetDomain`
(`doanhthu_nganhhang`/`nhaphang_nganhhang`), chỉ khác `SourceSystem` (theo
`DataSourceId`) — `dwh.ReportFacts` cho phép 2 dòng cùng entityCode+ngày
miễn khác SourceSystem, và `compositeReportRunner.js:aggregateDailyRowsByEntity()`
(tái dùng ở `nganhHangBrgRunner.js` qua `aggregateDailyRowsByEntity`) tự
khử trùng theo (entityCode, ngày) nếu có chồng lấn. Vì vậy chỉ cần `domain`
đơn thuần là đã đọc được CẢ dữ liệu Live lẫn Lịch sử.

**Việc còn lại**:

1. Chạy `node etl/scripts/seedNganhHangSync.js --with-history` trên server
   ETL thật — tạo 2 job đồng bộ "Lịch sử (DSMART16_EOM)" (script tự kiểm
   tra VIEW/cột trước khi ghi job, báo lỗi rõ nếu thiếu).
2. Vào etl-admin → Đồng bộ → "Chạy thử" 2 job Lịch sử vừa tạo, xác nhận
   đồng bộ xong không lỗi.
3. Chạy lại báo cáo (web/Excel) với 1 khoảng ngày của NĂM TRƯỚC (vd đúng
   ngày 2026-10-05 ở kết quả test trên) — xác nhận cột "% so cùng kỳ năm
   trước" đã có số.
4. Vào Hệ thống → Phân quyền gán quyền xem 3 báo cáo cho đúng vai trò.

## 10. Bán lẻ/Bán buôn chỉ đúng từ ngày deploy bản 9.68 trở đi — lỗi watermark job Live (đã có script sửa)

**Hiện tượng người dùng báo cáo (bản 9.86, xem báo cáo tháng 10/2026)**:
"Doanh thu — Thực đạt" cột **Total đúng cho CẢ THÁNG**, nhưng cột **Bán
lẻ/Bán buôn chỉ đúng như của 1-2 NGÀY gần nhất** (những ngày job Live chạy
SAU KHI VIEW đã có 5 cột mới) — các ngày đầu tháng Bán lẻ/Bán buôn gần như
= 0, khiến Bán lẻ + Bán buôn lệch xa Total (vd lệch ~6 tỷ/~6,5 tỷ Total 1
ngành hàng, không thể do riêng giả định "mã 232 không tách kênh" ở mục 8 —
giả định đó chỉ gây lệch NHỎ, không gây lệch gần hết số).

**Nguyên nhân — ĐÚNG lỗi cơ chế watermark đã gặp ở bản 8.1 cho job "Doanh
thu chi nhánh - Live" (xem `etl/scripts/resyncDoanhThuChinhanhLive.js` —
comment đầu file giải thích đầy đủ cơ chế, mirror y hệt ở đây)**:
job "Doanh thu theo ngành hàng - Live (DSMART16)" dùng `WORK_DATE` làm CẢ
`DateColumn` LẪN `UpdatedAtColumn` (xem mục 3 + `etl/scripts/seedNganhHangSync.js`),
tức câu đồng bộ là `WHERE WORK_DATE >= mốc_đã_đồng_bộ` (mốc = watermark
LƯU Ở LẦN CHẠY TRƯỚC, xem `etl/lib/tableSyncEngine.js`). `WORK_DATE` của 1
dòng nguồn KHÔNG đổi theo thời gian — nên khi VIEW `V_HCRC_DOANHTHU_NGANHHANG`
được thêm 5 cột `DoanhThuBanLe`/`DoanhThuBanBuon`/`LaiGopBanLe`/
`LaiGopBanBuon`/`GiaTriHongHuy` ở bản 9.68, watermark của job Live **đã
vượt qua** các ngày đầu tháng từ lâu (cột `DoanhThu`/Total đã đồng bộ
đúng cho các ngày đó từ VIEW CŨ) — job sẽ KHÔNG BAO GIỜ tự quét lại các
ngày đó để lấy 5 cột MỚI, dù chạy lại bao nhiêu lần/đợi bao lâu. Chỉ các
ngày có `WORK_DATE >= watermark hiện tại` (tức từ lúc job chạy lần đầu
SAU KHI VIEW đã đổi, ~ngày deploy bản 9.68 trở đi) mới có đủ 5 cột mới —
khớp đúng hiện tượng "như đang lấy Bán lẻ/Bán buôn ngày today".

**Cách sửa (CHẠY 1 LẦN, KHÔNG cần sửa code/VIEW gì thêm — VIEW và
`measureColumns` đã đúng từ bản 9.68, chỉ cần BẮT JOB QUÉT LẠI)**:

```bash
cd etl
node scripts/resyncDoanhThuNganhHangLive.js            # xem trước, KHÔNG đổi gì
node scripts/resyncDoanhThuNganhHangLive.js --confirm  # thực sự xoá dữ liệu Live cũ + reset mốc đồng bộ về epoch
```

Script tự xoá đúng các dòng `dwh.ReportFacts` mà job "Live" (không phải
job "Lịch sử") đã ghi (lọc theo `SourceSystem`), rồi reset mốc đồng bộ
(`etl.SyncState.LastSyncedAt`) của job đó về `1970-01-01` — lượt chạy kế
tiếp (tối đa 15 phút sau, theo lịch `*/15 * * * *`) sẽ tự quét lại TOÀN BỘ
dữ liệu còn trong nguồn Live (idempotent, không tạo trùng — xem comment
đầu file script) với đủ 8 cột đo. KHÔNG đụng tới job "Nhập hàng theo ngành
hàng - Live" (measureColumns job đó không đổi, không có lỗi này) và KHÔNG
đụng tới job "Lịch sử (DSMART16_EOM)" (SourceSystem khác, đang chạy dở
kéo lịch sử nhiều năm — không bị ảnh hưởng).

**Kiểm tra sau khi chạy**: etl-admin → Đồng bộ → Log, xác nhận job "Doanh
thu theo ngành hàng - Live (DSMART16)" chạy xong không lỗi (vài phút, vì
job Live chỉ còn dữ liệu gần đây, không phải nhiều năm). Sau đó mở lại báo
cáo "Doanh thu theo ngành hàng"/"(LDTD)" với khoảng ngày đầu tháng — cột
Bán lẻ + Bán buôn phải cộng lại gần khớp Total (chỉ lệch nhỏ do mã 232,
xem mục 8), không còn gần như 0 ở các ngày đầu tháng.

**Lưu ý — câu hỏi "Total có PHẢI bằng Bán lẻ + Bán buôn + hàng hỏng hủy
không?"**: KHÔNG — theo đúng thiết kế đã xác nhận ở mục 8:
- Doanh thu Total = Bán lẻ + Bán buôn **+ phần mã 232 không tách được
  kênh** (232 chỉ cộng vào Total, không cộng riêng Bán lẻ/Bán buôn) — vì
  vậy Total có thể LỚN HƠN (Bán lẻ + Bán buôn) một chút nếu mã 232 khác 0
  trong kỳ, đây là CHÊNH LỆCH NHỎ đã biết, không phải lỗi.
- "Giá trị hàng hỏng hủy" KHÔNG trừ vào Doanh thu Total hiển thị (cột
  riêng) — chỉ trừ vào "Lãi gộp" (mẫu số "Tỷ lệ lãi gộp" dùng "Doanh thu
  cuối" = Total − hàng hỏng hủy, xem mục 8), không liên quan tới công thức
  Doanh thu Total/Bán lẻ/Bán buôn.
- Sau khi chạy script ở trên, chênh lệch Total vs (Bán lẻ + Bán buôn) chỉ
  còn ở mức NHỎ (do 232) — nếu vẫn lệch LỚN như trước thì có nghĩa script
  chưa chạy/job Live chưa chạy xong lượt tiếp theo, kiểm tra lại Log.

## 11. Job "Lịch sử (DSMART16_EOM)" Timeout liên tục, không bao giờ kéo được dữ liệu quá khứ — ✅ ĐÃ SỬA bản 9.88

**Hiện tượng người dùng báo cáo**: job "Doanh thu theo ngành hàng - Lịch
sử (DSMART16_EOM)" chạy (tự động theo lịch `0 3 * * *`, hoặc bấm "Chạy
thử") liên tục báo lỗi trong pm2 log (`hcrc-etl-error`):
```
Lỗi mạng khi trích xuất lô dữ liệu (lần 1/2): Timeout: Request failed to
complete in 90000ms — chi tiết: mã lỗi: ETIMEOUT — làm mới kết nối, thử
lại sau 5s...
Lỗi đồng bộ: Timeout: Request failed to complete in 90000ms
```
Tìm dữ liệu quá khứ (vd năm 2019) ở báo cáo luôn KHÔNG có, dù job đã
"Chạy thử"/tự chạy theo lịch nhiều lần.

**Nguyên nhân — LỖI TRONG CHÍNH ENGINE ETL dùng chung cho MỌI job "Lịch
sử" (`etl/jobs/runSync.js`), không riêng domain này**: engine có 2 mức
`requestTimeout` cho mỗi câu truy vấn trích xuất 1 lô dữ liệu — DÀI (10
phút, dành cho job "Lịch sử" đọc VIEW gộp UNION ALL hàng chục bảng lưu trữ
nhiều năm, KHÔNG có index hỗ trợ sắp xếp/phân trang — 1 lô 5000 dòng có
thể mất vài phút để trả về) và NGẮN (90 giây, dành cho job "Live" hằng
ngày — phát hiện treo nhanh, không chiếm connection lâu, bản 8.86). Engine
TRƯỚC ĐÂY chọn mức nào CHỈ dựa vào "`lastSyncedAt` (mốc đồng bộ) có đúng
bằng epoch `1970-01-01` hay không" — coi đó là "lượt chạy đầu tiên". Nhưng
mốc đồng bộ được LƯU TẠM SAU MỖI LÔ (bản 9.26) — nên NGAY KHI job "Lịch
sử" xử lý xong dù chỉ 1 LÔ ĐẦU TIÊN (rất dễ xảy ra, job tự chạy mỗi đêm
theo lịch), mốc đồng bộ không còn = epoch nữa → MỌI lượt chạy SAU ĐÓ (dù
job vẫn còn cách "bắt kịp hiện tại" NHIỀU NĂM dữ liệu) bị coi NHẦM là
"lượt incremental nhỏ hằng ngày" → dùng timeout NGẮN 90 giây → timeout
ngay lô kế tiếp, vĩnh viễn không tiến xa hơn được.

**Đã sửa** (`etl/jobs/runSync.js`, bản 9.88): đổi tiêu chí chọn timeout
dài từ "mốc đồng bộ = epoch chính xác" sang "mốc đồng bộ còn cách hiện tại
quá XA (> 365 ngày)" — job "Lịch sử" giữ được timeout dài XUYÊN SUỐT nhiều
lượt chạy cho tới khi thật sự bắt kịp gần hiện tại (không chỉ đúng 1 lượt
đầu tiên), job "Live" vận hành bình thường (mốc đồng bộ luôn trong vài
ngày gần đây) không bị ảnh hưởng, giữ nguyên hành vi timeout ngắn như bản
8.86.

**Việc cần làm trên server**: `git pull origin main` rồi
`pm2 restart hcrc-etl` (KHÔNG cần đổi CSDL/chạy script gì thêm — thuần sửa
code). Sau đó vào etl-admin → Đồng bộ → "Chạy thử" job "Doanh thu theo
ngành hàng - Lịch sử (DSMART16_EOM)" (và job "Nhập hàng theo ngành hàng -
Lịch sử" nếu có) — theo dõi Log, lần này sẽ KHÔNG còn timeout ở 90 giây
(sẽ đợi tới 10 phút/lô nếu lô đó thật sự chậm) — job có thể mất NHIỀU GIỜ
chạy nền (không cần ngồi chờ, cron tự tiếp tục lượt sau mỗi đêm) để kéo
hết nhiều năm lịch sử, nhưng sẽ KHÔNG còn bị "kẹt cứng" ở timeout nữa.
Kiểm tra sau vài ngày: mở báo cáo với khoảng ngày năm trước, xác nhận đã
có dữ liệu.

## 12. Chỉ tiêu RIÊNG theo từng khối Toàn hệ thống BRG/LFL/NSO — ✅ SỬA bản 9.89

**Hiện tượng người dùng báo cáo**: "Doanh thu ngành hàng HCRC và LDTD
muốn nhập file chỉ tiêu có tách doanh thu tổng, doanh thu theo LFL và
doanh thu NSO, hiện tại upload chỉ tiêu đang chỉ theo tổng nên số liệu
tính chưa đúng."

**Nguyên nhân**: báo cáo có 3 khối lặp lại (mục 5 — "Toàn hệ thống BRG"/
"LFL"/"NSO", LFL/NSO là 2 TẬP CON siêu thị tách theo `etl.NsoStores`),
nhưng TRƯỚC bản này `runNganhHangBrgReport()` chỉ đọc ĐÚNG 1 `targetMap`
(không hậu tố) rồi dùng CHUNG cho CẢ 3 khối — "% so chỉ tiêu" của khối LFL
và NSO vì vậy lấy đúng Thực đạt của khối đó chia cho Chỉ tiêu TOÀN HỆ
THỐNG (sai, vì LFL/NSO chỉ là 1 phần siêu thị, không bao giờ nên so với
chỉ tiêu của TOÀN BỘ).

**Đã sửa**:

1. **Nguồn dữ liệu — KHÔNG có VIEW/domain mới**, chỉ thêm CỘT vào file
   Excel chỉ tiêu đã có (cơ chế "generic" ở `etl/lib/salesTargetsImport.js`
   tự nhận MỌI tên cột, không cần sửa code parser). Mỗi 1 trong 4 chỉ số
   (`ChiTieuDoanhThuBanLe`/`ChiTieuDoanhThuBanBuon`/`ChiTieuLaiGopBanLe`/
   `ChiTieuLaiGopBanBuon`) giờ có **3 BẢN ĐỘC LẬP**:
   - Không hậu tố — chỉ tiêu khối **"Toàn hệ thống BRG"** (Total).
   - Hậu tố `_LFL` (vd `ChiTieuDoanhThuBanLe_LFL`) — chỉ tiêu khối **LFL**.
   - Hậu tố `_NSO` (vd `ChiTieuDoanhThuBanLe_NSO`) — chỉ tiêu khối **NSO**.

   Tổng **12 cột chỉ tiêu** (xem `etl/server.js:NGANH_HANG_DOANH_THU_TARGET_COLUMNS`,
   dùng chung cho cả 2 trang Chỉ tiêu Doanh thu theo ngành hàng gốc/LDTD).
   **3 số HOÀN TOÀN ĐỘC LẬP** (người dùng xác nhận khi được hỏi) — hệ
   thống KHÔNG tự kiểm tra/ép buộc Tổng = LFL + NSO, admin tự nhập đúng 3
   số theo kế hoạch kinh doanh thật (có thể công ty đặt mục tiêu Tổng khác
   phép cộng đơn thuần 2 nhóm siêu thị).

2. **Các bước triển khai** (ĐÚNG thứ tự):
   1. `git pull origin main` rồi `pm2 restart hcrc-etl` (đổi
      `etl/server.js`, cần restart để route `/template`/`/export` trả
      đúng 12 cột mới).
   2. `cd rp-server && pm2 restart hcrc-rp-server` (đổi
      `lib/nganhHangBrgRunner.js` — nơi thực sự ĐỌC đúng bộ cột theo từng
      khối lúc chạy báo cáo).
   3. Vào etl-admin → "Chỉ tiêu Doanh thu theo ngành hàng"/"(LDTD)" → "Tải
      file mẫu" — xác nhận file mẫu MỚI có đủ 12 cột (`Thang`,
      `MaNganhHang`, 4 cột không hậu tố, 4 cột `_LFL`, 4 cột `_NSO`).
   4. Điền chỉ tiêu riêng cho CẢ 3 khối (đặc biệt `_LFL`/`_NSO` — trước
      đây CHƯA TỪNG có 2 bộ cột này, nếu bỏ trống thì khối đó hiện "—" ở
      "% so chỉ tiêu", KHÔNG dùng tạm số của khối khác nữa) rồi nhập lại
      file qua "Nhập chỉ tiêu" (ghi đè đúng dòng/tháng đã có — dữ liệu Chỉ
      tiêu "Total" (không hậu tố) đã nhập từ trước vẫn giữ nguyên, không
      mất, chỉ cần BỔ SUNG thêm 8 cột `_LFL`/`_NSO` còn thiếu).

3. **Cách kiểm tra sau khi triển khai xong**: mở báo cáo (web/Excel/PDF),
   kiểm tra cột "% so chỉ tiêu" (cả Doanh thu VÀ Lãi gộp) ở khối LFL và
   NSO — phải khác số ở khối "Toàn hệ thống BRG" (trước đây 3 khối luôn ra
   CÙNG 1 tỷ lệ % nếu Thực đạt mỗi khối khác nhau nhưng Chỉ tiêu lại y hệt
   nhau — dấu hiệu rõ nhất của lỗi cũ). Khối nào CHƯA kịp nhập chỉ tiêu
   `_LFL`/`_NSO` sẽ hiện "—" (dấu gạch ngang) thay vì 1 con số sai.

## 13. Bộ lọc "Siêu thị" riêng theo từng khối + "Bỏ hàng hỏng hủy" — bản 9.90

**Theo yêu cầu người dùng**: "3 filter theo Total: chọn siêu thị, LFL:
Chọn siêu thị, NSO: chọn siêu thị trong NSO. Và thêm lọc Bỏ Hàng hỏng hủy:
không đưa hàng hỏng hủy vào và lãi theo doanh thu không trừ hàng hỏng
hủy."

**4 bộ lọc mới** (áp dụng cho CẢ 2 báo cáo "Doanh thu theo ngành hàng"/
"(LDTD)", xem `rp-server/scripts/seedNganhHangReports.js`):

1. **"Siêu thị — khối Toàn hệ thống BRG"** (multiSelect) — không chọn =
   mọi siêu thị (hành vi CŨ, không đổi); có chọn = CHỈ cộng dồn đúng (các)
   siêu thị đã chọn vào khối này.
2. **"Siêu thị — khối LFL"** (multiSelect, dropdown CHỈ liệt kê siêu thị
   thuộc LFL) — không chọn = mọi siêu thị LFL (hành vi CŨ); có chọn = thu
   hẹp xuống đúng tập đã chọn (GIAO với tập LFL thật — lỡ chọn nhầm 1 siêu
   thị thực ra thuộc NSO sẽ KHÔNG có tác dụng gì, an toàn).
3. **"Siêu thị — khối NSO"** (multiSelect, cùng cơ chế trên, đảo lại cho
   NSO).
4. **"Lãi gộp có trừ Giá trị hàng hỏng hủy?"** (select, mặc định "Có trừ"
   — GIỮ NGUYÊN công thức cũ) — chọn "Không trừ" thì:
   - Lãi gộp (Giá trị VÀ Tỷ lệ, cả % so chỉ tiêu/% so cùng kỳ năm trước,
     CẢ 3 khối) = margin THÔ theo Doanh thu, KHÔNG trừ Giá trị hàng hỏng
     hủy nữa (mẫu số "Tỷ lệ Lãi gộp Total" dùng thẳng Thực đạt Total thay
     vì "Doanh thu cuối").
   - Cột **"Giá trị hàng hỏng hủy" VẪN hiện đúng số THẬT** (không ẩn,
     không về 0) — chỉ đổi cách nó ảnh hưởng Lãi gộp, không đổi số liệu
     hiển thị của chính cột đó (minh bạch, người xem vẫn biết có bao
     nhiêu hàng hỏng hủy).
   - Báo cáo tự hiện 1 dòng cảnh báo (⚠️) nhắc đang bật bộ lọc này, tránh
     hiểu nhầm số Lãi gộp cao hơn bình thường là do dữ liệu sai.

**KHÔNG đổi hành vi mặc định** — không chọn bất kỳ bộ lọc nào trong 4 bộ
lọc trên (mặc định khi mở báo cáo) cho ra **ĐÚNG Y HỆT** kết quả trước bản
9.90 (đã verify qua mock test: không lọc → BRG/LFL/NSO ra đúng số như
công thức cũ).

**Nguồn dữ liệu — KHÔNG có VIEW/domain/cột CSDL mới**:
- Dropdown "Siêu thị" theo từng khối đọc TRỰC TIẾP domain
  `doanhthu_nganhhang` đã có (quét mọi STK_ID từng có dữ liệu, phân loại
  LFL/NSO bằng ĐÚNG cơ chế "Ánh xạ Điểm - STK_ID" + "Siêu thị NSO" đã dùng
  cho 3 khối — xem `lib/nganhHangBrgRunner.js:resolveNganhHangBranchOptions()`).
- "Bỏ hàng hỏng hủy" THUẦN đổi công thức tính ở tầng ứng dụng
  (`computeRowFields()`), không đụng gì tới dữ liệu đã đồng bộ.

**Các bước triển khai** (ĐÚNG thứ tự):
1. `git pull origin main` rồi `pm2 restart hcrc-rp-server` (áp dụng code
   mới của `lib/nganhHangBrgRunner.js`/`routes/reports.js`).
2. `cd rp-server && node scripts/seedNganhHangReports.js` — BẮT BUỘC chạy
   lại để ghi 4 bộ lọc mới vào `DefinitionJson` của 2 báo cáo (CSDL
   `HCRC_RP`, bảng `app.ReportCatalog`) — thiếu bước này, code đã deploy
   nhưng giao diện/API KHÔNG hiện 4 ô lọc mới (vẫn đọc definition CŨ trong
   CSDL).
3. Kiểm tra: mở báo cáo "Doanh thu theo ngành hàng" — thấy đủ 4 ô lọc mới
   dưới "Khoảng ngày báo cáo". Bấm "Lọc" KHÔNG chọn gì cả — số liệu phải
   GIỐNG HỆT trước khi deploy (xác nhận không phá vỡ báo cáo cũ). Chọn thử
   1-2 siêu thị ở ô "Siêu thị — khối LFL" — số Thực đạt khối LFL phải THU
   HẸP lại đúng (các) siêu thị đã chọn, 2 khối BRG/NSO không đổi. Chọn
   "Không trừ" ở ô "Lãi gộp có trừ..." — số Lãi gộp (Giá trị) phải TĂNG
   lên đúng bằng Giá trị hàng hỏng hủy đang hiện, kèm 1 dòng cảnh báo phía
   trên bảng.

## 14. Khối NSO ra 0 dù đã khai đủ "Siêu thị NSO" + "Ánh xạ Điểm - STK_ID" — ✅ SỬA bản 9.91

**Hiện tượng người dùng báo cáo**: đã khai đủ 4 siêu thị ở "Siêu thị NSO"
(etl.NsoStores, đúng Mã Điểm) VÀ đã có dòng tương ứng ở "Ánh xạ Điểm -
STK_ID" (etl.DiemStkMapping, đúng `MaStkMoi` khớp mã kho THẬT đang có
trong `dwh.ReportFacts` domain `doanhthu_nganhhang` — đã đối chiếu kỹ qua
SQL, khớp hoàn toàn) — nhưng khối "NSO" trên báo cáo vẫn hiện Thực đạt =
0 cho mọi ngành hàng (trong khi Chỉ tiêu vẫn hiện đúng số vì nhập trực
tiếp, không qua chuỗi tra này).

**Nguyên nhân — ĐÚNG lỗi đã gặp 1 lần trước đó ở chỗ KHÁC trong hệ thống
(bản 9.58, xem `rp-server/lib/reportFactsHelpers.js`)**: cột `STK_ID` ở
nguồn DSMART là kiểu CHAR cố định độ dài, SQL Server tự động đệm khoảng
trắng phía sau cho đủ độ dài cột — mắt thường nhìn qua SSMS KHÔNG thấy
được (SSMS hiển thị `"12782"` y hệt `"12782 "`), nhưng so sánh chuỗi
trong JavaScript coi 2 giá trị đó KHÁC NHAU. `rp-server/lib/nganhHangBrgRunner.js`
đọc `STK_ID` thẳng từ `JSON.parse(row.Dimensions)` (qua
`lib/reportEngine.js`/`lib/compositeReportRunner.js`) — ĐƯỜNG DỮ LIỆU
KHÁC với `reportFactsHelpers.js:loadLatestDimensionsForDomain()` (nơi đã
được vá `.trim()` ở bản 9.58) — nên lỗi y hệt vẫn còn NGUYÊN ở đường này,
chưa từng được vá. Trong khi đó `MaStkMoi` đọc từ "Ánh xạ Điểm - STK_ID"
(`lib/diemStkMapping.js:parseStkList()`) ĐÃ trim sẵn — 2 bên lệch nhau
đúng 1 khoảng trắng, so khớp luôn SAI, STK_ID "không tra được Mã Điểm" →
mặc định rơi về khối LFL (xem chú thích đầu file) — ĐÚNG lý do khối NSO
không BAO GIỜ nhận được dù khai đúng mọi thứ ở 2 trang quản trị (lỗi này
âm thầm, không lộ ra ở khối LFL vì LFL VỐN LÀ khối "mặc định" khi tra
không khớp — chỉ lộ rõ ở khối NSO vì khối đó bắt buộc phải tra khớp mới
nhận được).

**Đã sửa**: thêm `.trim()` khi đọc `STK_ID` từ Dimensions ở 2 chỗ còn
thiếu trong `nganhHangBrgRunner.js` (vòng lặp phân loại LFL/NSO VÀ
`groupByDeptId()` lọc theo khối) — khớp đúng cách `diemStkMapping.js` đã
trim `MaStkMoi`. Đã verify qua mock test: STK_ID có khoảng trắng thừa giả
lập vẫn khớp đúng sau khi sửa.

**Việc cần làm trên server**: `git pull origin main` rồi
`pm2 restart hcrc-rp-server` (thuần sửa code, KHÔNG cần đổi dữ liệu đã
khai ở "Siêu thị NSO"/"Ánh xạ Điểm - STK_ID" — những gì đã nhập trước đó
vẫn đúng, chỉ là trước đây code so sánh sai). Mở lại báo cáo, xác nhận
khối NSO đã ra số Thực đạt > 0.

## 15. Dropdown "Siêu thị — khối ..." hiện mã số thay vì tên — bản 9.92 (làm rõ nhãn, KHÔNG phải lỗi)

**Hiện tượng người dùng báo cáo**: mở 1 trong 3 dropdown "Siêu thị" mới
(bản 9.90), nhiều mục hiện thẳng mã số (vd `20081`, `24001`) thay vì tên
siêu thị. **Cùng hiện tượng này CŨNG gặp ở dropdown "Chi nhánh" của báo
cáo "Core stock = 0" (Mart/Minimart)** — 2 báo cáo KHÔNG liên quan nhau
nhưng dùng CHUNG 1 nguồn lấy tên.

**Nguyên nhân — KHÔNG phải lỗi, là THIẾU DỮ LIỆU KHAI BÁO** (hành vi đã
có từ bản 9.56 cho "Core stock = 0", nay áp dụng mirror cho dropdown mới
ở bản 9.90): tên siêu thị hiển thị CHỈ lấy được từ cột `TenSieuThi` khai
tay ở **"Ánh xạ Điểm - STK_ID"** — domain `doanhthu_nganhhang` (VIEW
nguồn, xem mục 2) KHÔNG có cột tên siêu thị nào khác để dự phòng. Mã kho
nào CHƯA được khai ở "Ánh xạ Điểm - STK_ID" thì không có tên để hiện —
TRƯỚC bản 9.92, trường hợp này hiện THẲNG mã số (dễ hiểu nhầm là lỗi).

**Đã sửa (bản 9.92)**: đổi cách hiện cho RÕ NGHĨA hơn — mã CHƯA khai tên
giờ hiện dạng `<mã> (chưa khai tên)` (vd `20081 (chưa khai tên)`) thay vì
`20081` trần trụi — áp dụng ĐỒNG NHẤT cho CẢ 2 nơi
(`lib/nganhHangBrgRunner.js:resolveNganhHangBranchOptions()` VÀ
`lib/coreZeroStockRunner.js:resolveEligibleBranchOptions()`). KHÔNG đổi
`value` gửi lên khi lọc (vẫn đúng mã kho thật) — CHỈ đổi chữ hiển thị,
không ảnh hưởng gì tới việc lọc báo cáo.

**Cách có TÊN ĐẦY ĐỦ ở mọi dropdown**: vào etl-admin → "Ánh xạ Điểm -
STK_ID" → bổ sung đủ dòng cho các mã kho còn thiếu (cột `TenSieuThi`) —
đây là việc khai dữ liệu, KHÔNG cần deploy code gì thêm, tên sẽ tự hiện
đúng ngay khi khai xong (cache 60 giây, xem `lib/diemStkMapping.js`).

**Việc cần làm trên server (cho phần đổi nhãn)**: `git pull origin main`
rồi `pm2 restart hcrc-rp-server`.

## 16. "% so cùng kỳ năm trước" — cột Bán lẻ/Bán buôn trống, Total vẫn có số — bản 9.96

**Hiện tượng người dùng báo cáo** (ảnh chụp thật): cột "Doanh thu — % so
cùng kỳ năm trước"/"Lãi gộp — % so cùng kỳ năm trước" — `Total` vẫn ra số
bình thường (vd 14%, 13%, 11%), nhưng `Bán lẻ`/`Bán buôn` TRỐNG 100%.

**Nguyên nhân — ĐÃ XÁC NHẬN qua SQL thật (KHÔNG phải watermark/tốc độ
đồng bộ như mục 10/11)**: job **"Doanh thu theo ngành hàng - Lịch sử
(DSMART16_EOM)"** đang chạy với `MeasureColumnsJson =
["SoLuongBan","DoanhThu","LaiGop"]` — cấu hình CŨ, **từ lần đầu job này
được tạo ở mục 9, TRƯỚC KHI bản 9.68 thêm 5 cột mới vào VIEW** — và CHƯA
BAO GIỜ được chạy lại `seedNganhHangSync.js --with-history` sau bản 9.68
để cập nhật cấu hình. Vì vậy job này **CHƯA BAO GIỜ lấy**
`DoanhThuBanLe`/`DoanhThuBanBuon`/`LaiGopBanLe`/`LaiGopBanBuon`/
`GiaTriHongHuy` cho BẤT KỲ ngày nào nó đã đồng bộ — kể cả khi watermark đã
chạy rất xa (xác nhận SQL: `LastSyncedAt` đã tới 2026-10-05, dữ liệu
2025-10 có `DoanhThu`/`LaiGop` nhưng Measures JSON KHÔNG CÓ `DoanhThuBanLe`
v.v.). `Total` vẫn đúng vì `DoanhThu` là field GỐC, có từ trước bản 9.68.

**Khác mục 10/11 (lỗi watermark khiến job KHÔNG BAO GIỜ quay lại ngày cũ)**
— ở đây job VẪN đi qua đúng mọi ngày, chỉ là CHƯA TỪNG yêu cầu đủ cột ngay
từ đầu — 2 lớp lỗi khác nhau, cùng 1 hậu quả (thiếu dữ liệu), cách sửa
khác nhau.

**Cách sửa (bản 9.96, đã chốt với người dùng — nạp lại TOÀN BỘ lịch sử,
chấp nhận chậm thay vì build thêm script nạp ưu tiên theo khoảng ngày)**:

1. `cd etl && node scripts/seedNganhHangSync.js --with-history` — cập
   nhật `MeasureColumnsJson` của job lên đủ 8 số đo (AN TOÀN, chạy lại
   nhiều lần được, KHÔNG tự xoá dữ liệu cũ).
2. `node scripts/resyncDoanhThuNganhHangLichSu.js` (xem trước, KHÔNG đổi
   gì — script tự kiểm tra Bước 1 đã làm chưa, báo lỗi rõ nếu chưa đủ 8
   số đo) rồi `node scripts/resyncDoanhThuNganhHangLichSu.js --confirm`
   (thực sự xoá dữ liệu Lịch sử cũ + reset watermark về đầu).

**‼️ CẢNH BÁO đã báo trước với người dùng, KHÔNG phải lỗi phát sinh mới**:
job "Lịch sử" quét ~93 bảng nhiều năm — nạp lại TỪ ĐẦU có thể mất **NHIỀU
TUẦN** (lần đầu tiên cũng mất nhiều ngày/tuần, xem mục 11). Trong lúc đang
nạp lại: cột "% so cùng kỳ năm trước" sẽ **TRỐNG HẲN** (kể cả `Total` đang
có số cũng tạm mất), cho tới khi job quét tới đúng ngày cần so sánh —
XẤU HƠN tạm thời so với hiện trạng (chỉ thiếu Bán lẻ/Bán buôn), nhưng là
đánh đổi cần thiết để có dữ liệu ĐÚNG VÀ ĐỦ lâu dài, thay vì vá tạm.

**Theo dõi tiến độ**: SQL giống mục 11 —
```sql
SELECT j.Name, s.LastSyncedAt
FROM etl.SyncJobs j JOIN etl.SyncState s ON s.SyncJobId = j.Id
WHERE j.Name = N'Doanh thu theo ngành hàng - Lịch sử (DSMART16_EOM)';
```
Khi `LastSyncedAt` tiến tới đúng ngày "cùng kỳ năm trước" cần xem, báo
cáo tự có đủ số — không cần làm gì thêm, không cần deploy lại.

**KHÔNG đụng tới**: job "Live" (đã đúng từ bản 9.86), job "Nhập hàng theo
ngành hàng - Lịch sử" (measureColumns riêng, không liên quan lỗi này).

## 17. "Lãi gộp — % so chỉ tiêu" đổi vị trí — bản 9.98

**Theo yêu cầu người dùng**: cột "Lãi gộp — % so chỉ tiêu" (`ChiTieuLaiGopBanLe`/
`ChiTieuLaiGopBanBuon` so với Lãi gộp thực đạt — đã có công thức từ bản
9.73/9.74, KHÔNG phải tính năng mới) nằm Ở CUỐI nhóm "Lãi gộp" (ngay trước
"% so cùng kỳ năm trước"), người dùng muốn nó đứng NGAY SAU "Giá trị hàng
hỏng hủy" và TRƯỚC "Lãi gộp — Tỷ lệ" — dễ đối chiếu Lãi gộp đạt được so
kế hoạch TRƯỚC KHI xem chi tiết Tỷ lệ/Giá trị.

**Đã sửa**: đổi thứ tự trong `COLUMNS`/`COLUMN_GROUPS`/
`COLUMN_SUPER_GROUPS` ở `rp-server/lib/nganhHangBrgRunner.js` — THUẦN đổi
VỊ TRÍ HIỂN THỊ, KHÔNG đổi field/công thức tính nào (đã kiểm tra khớp đúng
key giữa 3 mảng sau khi đổi). Thứ tự MỚI của nhóm "Lãi gộp": % so chỉ tiêu
→ Tỷ lệ → Giá trị → % so cùng kỳ năm trước.

**Lưu ý nếu cột vẫn hiện trống sau khi deploy**: cột này chỉ có số khi
Chỉ tiêu Lãi gộp (`ChiTieuLaiGopBanLe`/`ChiTieuLaiGopBanBuon`, xem mục 4 —
12 cột Chỉ tiêu bản 9.89) ĐÃ ĐƯỢC NHẬP cho đúng kỳ đang xem (qua etl-admin
→ "Chỉ tiêu theo ngành hàng" → Nhập Excel) — nếu chưa nhập, cột hiện "—"
(không phải lỗi, đúng hành vi "chưa có dữ liệu" của mọi cột Chỉ tiêu
khác). Kiểm tra đã nhập đúng kỳ (`Thang` dạng `YYYY-MM`) chưa trước khi
báo lỗi.

**Việc cần làm trên server**: `git pull origin main` rồi `pm2 restart`
đúng tiến trình `rp-server` (code nằm ở backend, KHÔNG cần build lại
`rp-user`).

## 18. Thêm cột "Lãi gộp — Chỉ tiêu" (số tiền) — bản 9.99

**Theo yêu cầu người dùng** (sau bản 9.98): "% so chỉ tiêu" đúng vị trí
rồi, nhưng còn thiếu CHÍNH số tiền Chỉ tiêu Lãi gộp (Total/Bán lẻ/Bán
buôn) — người dùng ĐÃ nhập số này vào file Chỉ tiêu (`ChiTieuLaiGopBanLe`/
`ChiTieuLaiGopBanBuon`, xem mục 4) nhưng báo cáo chỉ hiện % so sánh, không
hiện lại con số gốc — khác "Doanh thu — Chỉ tiêu" (ĐÃ hiện số tiền gốc từ
trước, đứng TRƯỚC "% so chỉ tiêu" của Doanh thu).

**Đã sửa**: thêm nhóm cột MỚI **"Lãi gộp — Chỉ tiêu"** (Total/Bán lẻ/Bán
buôn) — đứng NGAY SAU "Giá trị hàng hỏng hủy", TRƯỚC "Lãi gộp — % so chỉ
tiêu" (mirror đúng cấu trúc "Doanh thu — Chỉ tiêu" đứng trước "Doanh thu
— % so chỉ tiêu"). Biến `chiTieuLaiGopTotal`/`hasChiTieuLaiGop*` ĐÃ được
tính sẵn trong `computeRowFields()` từ trước (dùng cho % so chỉ tiêu, bản
9.73/9.74) — bản 9.99 CHỈ thêm vào object trả về, không tính lại/không
đổi công thức % so chỉ tiêu. Verify qua mock test trực tiếp
`computeRowFields()` (có chỉ tiêu -> đúng Total=Bán lẻ+Bán buôn; chưa nhập
chỉ tiêu -> null, không phải 0, giữ nguyên quy ước "chưa có dữ liệu" của
mọi cột Chỉ tiêu khác trong báo cáo).

Thứ tự nhóm "Lãi gộp" sau bản 9.99: **Chỉ tiêu → % so chỉ tiêu → Tỷ lệ →
Giá trị → % so cùng kỳ năm trước**.

**Việc cần làm trên server**: `git pull origin main` rồi `pm2 restart`
đúng tiến trình `rp-server`.

## 19. Dòng "Tổng cộng" lấy Chỉ tiêu từ "Chỉ tiêu HCRC" khi chọn siêu thị — bản 10.17

**Theo yêu cầu người dùng** (tiếp nối yêu cầu lớn đã tạm dừng ở bản 10.1,
mục 2 — "chọn siêu thị thì sẽ lấy chỉ tiêu theo siêu thị ở phần chỉ tiêu
doanh thu hàng ngày của siêu thị theo lãnh đạo tập đoàn và HCC"): khi
người dùng chọn 1 hoặc nhiều siêu thị cụ thể ở bộ lọc "Siêu thị" của 1
khối (BRG/LFL/NSO — xem mục 13), dòng "Tổng cộng" của ĐÚNG khối đó lấy
Chỉ tiêu từ Chỉ tiêu doanh thu hàng ngày THEO TỪNG SIÊU THỊ/NGÀY (khác
hẳn `sales-targets-nganhhang-dt` theo NGÀNH HÀNG dùng cho các dòng ngành
hàng phía trên) — thay vì cộng các dòng ngành hàng đã nhập Chỉ tiêu
riêng. **QUAN TRỌNG (sửa ở bản 10.18, xem mục 20 bên dưới)**: báo cáo
"Doanh thu theo ngành hàng" (HCRC) lấy đúng nguồn "Chỉ tiêu HCRC"
(`sales-targets-hcrc`), còn "Doanh thu theo ngành hàng (LDTD)" lấy đúng
nguồn "Chỉ tiêu Lãnh đạo Tập đoàn" (`sales-targets-ldtd`) — 2 nguồn ĐỘC
LẬP, bản 10.17 ban đầu lỡ dùng CHUNG 1 nguồn HCRC cho cả 2 báo cáo (SAI).

**Lý do cần tính năng này**: Chỉ tiêu theo ngành hàng do 1 nhóm nhập,
theo TỪNG NGÀNH HÀNG (không theo siêu thị) — khi người dùng chỉ muốn xem
1 siêu thị cụ thể, không có cách nào đối chiếu Chỉ tiêu của ĐÚNG siêu thị
đó, vì Chỉ tiêu ngành hàng vốn là số TOÀN CÔNG TY. Chỉ tiêu HCRC (đã có
sẵn, nhập theo từng siêu thị/ngày cho báo cáo "Doanh thu hàng ngày") cho
phép đối chiếu đúng mục tiêu của RIÊNG siêu thị đang xem.

**Giới hạn đã xác nhận với người dùng (quan trọng)**: Chỉ tiêu HCRC CHỈ
có 1 số TỔNG doanh thu/siêu thị/ngày — KHÔNG tách Bán lẻ/Bán buôn như Chỉ
tiêu ngành hàng. Vì vậy khi override kích hoạt, 2 cột "Chỉ tiêu — Bán lẻ"/
"Chỉ tiêu — Bán buôn" của dòng Tổng cộng về "—" (không giữ số CŨ — sẽ
không còn khớp Total mới, gây hiểu lầm).

**Quy tắc chính xác**:
- **KHÔNG chọn siêu thị nào** ở bộ lọc của khối đó (mặc định = toàn bộ
  siêu thị trong khối, màn hình phổ biến nhất) — **GIỮ NGUYÊN hành vi
  CŨ** (Chỉ tiêu Tổng cộng = cộng các dòng ngành hàng phía trên như trước
  giờ) — người dùng xác nhận không muốn đổi số liệu màn hình mặc định.
- **Chọn ĐÚNG 1 siêu thị** — Chỉ tiêu Tổng cộng = Chỉ tiêu HCRC của ĐÚNG
  siêu thị đó, trong khoảng ngày đang xem.
- **Chọn NHIỀU siêu thị** — Chỉ tiêu Tổng cộng = CỘNG DỒN Chỉ tiêu HCRC
  của TẤT CẢ siêu thị đã chọn.
- **Chỉ áp dụng ở dòng "Tổng cộng"** — các dòng ngành hàng phía trên
  KHÔNG bị ảnh hưởng (giữ nguyên Chỉ tiêu đã nhập riêng cho ngành hàng
  đó, hoặc "—" nếu chưa nhập).
- Áp dụng **độc lập theo từng khối** — chọn siêu thị ở bộ lọc khối BRG
  không ảnh hưởng Tổng cộng khối LFL/NSO, và ngược lại.
- Siêu thị đã chọn nhưng CHƯA khai "Ánh xạ Điểm - STK_ID" (không tra
  được mã Điểm chuẩn) bị BỎ QUA khi cộng (không đóng góp gì vào tổng,
  không chặn cả báo cáo) — báo cáo hiện cảnh báo riêng (`warnings`) cho
  người dùng tự biết số có thể thấp hơn thực tế.

**Đã sửa**: `rp-server/lib/nganhHangBrgRunner.js` — đọc thêm Chỉ tiêu
hàng ngày theo siêu thị qua hàm dùng chung
`lib/salesTargetsReader.js:runSalesTargetsBlockRange()` (đã có sẵn, dùng
cho báo cáo "Doanh thu hàng ngày" HCRC/Lãnh đạo Tập đoàn — tái dùng
nguyên, không viết lại). EntityCode của domain này LÀ mã Điểm chuẩn
(MaDiem) — KHÁC STK_ID thô của domain doanh thu ngành hàng — nên dịch
qua `stkLookup` (đã có sẵn trong file, dùng để phân loại LFL/NSO) trước
khi so khớp. Domain đọc (HCRC hay LDTD) được chọn đúng theo báo cáo đang
chạy — xem SỬA ở mục 20.

Verify: mock test (giả lập 2 siêu thị, 1 ngành hàng, Chỉ tiêu riêng cho
từng siêu thị) — 9 assertion: không chọn gì giữ nguyên "—" như cũ; chọn 1
siêu thị ra đúng Chỉ tiêu của siêu thị đó, Bán lẻ/Bán buôn về "—", % so
chỉ tiêu tính lại đúng mẫu số mới; chọn 2 siêu thị cộng dồn đúng; dòng
ngành hàng không bị ảnh hưởng — PASS 9/9; `node --check` qua.

**Việc cần làm trên server**: `git pull origin main` rồi `pm2 restart`
đúng tiến trình `rp-server`. Không cần đổi CSDL/ETL gì thêm (Chỉ tiêu
HCRC đã đồng bộ sẵn cho báo cáo "Doanh thu hàng ngày" từ trước).

## 20. SỬA mục 19: báo cáo HCRC/LDTD phải lấy đúng Chỉ tiêu hàng ngày theo TỪNG nguồn riêng — bản 10.18

**Theo yêu cầu người dùng**: "Cái này phải áp dụng cho phần báo cáo doanh
thu ngành hàng HCRC và báo cáo doanh thu ngành hàng lãnh đạo tập đoàn.
Nếu chọn theo doanh thu ngành hàng lãnh đạo tập đoàn thì phải lấy thông
tin từ cái chỉ tiêu doanh thu hàng ngày của lãnh đạo tập đoàn. Nếu chọn
là doanh thu ngành hàng HCRC thì phải lấy cái chỉ tiêu doanh thu hàng
ngày của HCRC đã nhập vào khi mà chọn từng siêu thị thôi".

**Lỗi ở bản 10.17**: mục 19 ở trên lỡ đọc CỐ ĐỊNH domain "Chỉ tiêu HCRC"
(`sales-targets-hcrc`) cho dòng "Tổng cộng" của CẢ 2 báo cáo — báo cáo
"Doanh thu theo ngành hàng (LDTD)" chọn 1 siêu thị sẽ ra NHẦM số Chỉ tiêu
HCRC của siêu thị đó thay vì số Chỉ tiêu Lãnh đạo Tập đoàn đúng ra phải
có.

**Đã sửa**: `rp-server/lib/nganhHangBrgRunner.js` — thêm bảng ánh xạ
`DAILY_STORE_TARGET_DOMAIN_MAP` khớp đúng `targetDomain` của ĐỊNH NGHĨA
báo cáo ĐANG CHẠY sang domain Chỉ tiêu hàng ngày tương ứng:
- Báo cáo "Doanh thu theo ngành hàng" (`targetDomain='sales-targets-nganhhang-dt'`)
  → đọc "Chỉ tiêu HCRC" (`sales-targets-hcrc`).
- Báo cáo "Doanh thu theo ngành hàng (LDTD)" (`targetDomain='sales-targets-nganhhang-dt-ldtd'`)
  → đọc "Chỉ tiêu Lãnh đạo Tập đoàn" (`sales-targets-ldtd`).

2 nguồn này DÙNG CHUNG 1 bảng `dwh.SalesTargets`, cùng cấu trúc EntityCode
= mã Điểm chuẩn, cùng field `ChiTieuDoanhThu` — chỉ khác `Domain` — nên
không cần đổi gì ở `lib/salesTargetsReader.js`/ETL, chỉ cần tra đúng
domain theo báo cáo.

Verify: demo PDF (xuất bằng ĐÚNG hàm thật đã sửa + ĐÚNG `lib/exportPdf.js`
thật, dữ liệu giả lập) — chọn CÙNG 1 siêu thị ở 2 báo cáo cho ra 2 số Chỉ
tiêu Tổng cộng KHÁC NHAU đúng theo từng nguồn (170.000.000 ở báo cáo HCRC
vs 200.000.000 ở báo cáo LDTD, 2 số test cố tình đặt khác nhau để lộ ngay
nếu runner đọc nhầm domain) — đã gửi người dùng xác nhận trước khi merge.
Mock test cập nhật thêm 2 case LDTD (chọn 1 siêu thị, chọn 2 siêu thị) —
tổng 11/11 PASS; `node --check` qua.

**Việc cần làm trên server**: `git pull origin main` rồi `pm2 restart`
đúng tiến trình `rp-server`. Không cần đổi CSDL/ETL gì thêm.

## 21. Thêm "% so cùng M-1" cho Doanh thu VÀ Lãi gộp — bản 12.40

**Theo yêu cầu người dùng** (gửi kèm 1 file Excel tham khảo của hệ thống
KHÁC "BRGMART" — chỉ dùng để đối chiếu CẤU TRÚC cột cần thêm, KHÔNG phải
định dạng chính thức của HCRC): thêm đúng 2 cụm cột MỚI — "Doanh thu — %
so cùng M-1" và "Lãi gộp — % so M-1" — vào **2 báo cáo** "Doanh thu theo
ngành hàng"/"(LDTD)" (`bc-doanh-thu-nganhhang`/`-ldtd`, runner
`lib/nganhHangBrgRunner.js`).

⚠️ **KHÔNG áp dụng cho 2 báo cáo "...theo mã hàng"**
(`bc-doanh-thu-sku-nganhhang`/`-ldtd`, xem "bc-doanh-thu-sku-nganhhang.md")
— ĐÃ KIỂM TRA kỹ thuật: 2 báo cáo đó `SourceType='directDb'`, bảng PHẲNG 1
dòng/(siêu thị, mã hàng, ngày), KHÔNG có Chỉ tiêu/khối BRG-LFL-NSO/"% so
cùng kỳ năm trước" nào cả (khác HẲN 2 báo cáo "ngành hàng" ở mục này) —
thêm "% so M-1" theo ĐÚNG kiểu cột phần trăm như ở đây sẽ cần THIẾT KẾ LẠI
hẳn kiến trúc báo cáo đó (đổi SourceType, thêm đọc nhiều kỳ, nhóm theo
siêu thị/ngành hàng thay vì phẳng theo mã hàng...), KHÔNG đơn thuần "thêm
cột" — CẦN XÁC NHẬN LẠI RÕ RÀNG với người dùng trước khi làm (có thể người
dùng chỉ nhầm tên 2 cặp báo cáo với nhau), chưa làm ở bản này.

**Công thức "% so cùng M-1"** — mirror HOÀN TOÀN công thức "% so cùng kỳ
năm trước" đã có (xem mục 5), CHỈ khác kỳ so sánh:
- **"Doanh thu — % so cùng M-1"** = Thực đạt (Total/Bán lẻ/Bán buôn) kỳ
  hiện tại ÷ Thực đạt CÙNG kênh đó của kỳ **M-1** (LÙI ĐÚNG 1 THÁNG THEO
  LỊCH — vd kỳ đang xem 01/11-08/12 thì M-1 là 01/10-08/11, KHÔNG PHẢI
  "lùi 38 ngày" — khác hẳn cách tính "M-1" ở `bc-push-sale.md`/
  `lib/pushSaleCore.js:computePeriods()`, nơi M-1 = cùng SỐ NGÀY ngay
  trước kỳ M, phù hợp cho báo cáo đó nhưng SAI Ý NGHĨA ở đây — xem
  `shiftMonthMinus1()`) × 100.
- **"Lãi gộp — % so M-1"** = Lãi gộp Giá trị (ĐÃ TRỪ hàng hỏng hủy đúng
  kỳ đang xem) ÷ Lãi gộp Giá trị CÙNG kênh đó của kỳ M-1 (CŨNG ĐÃ TRỪ hàng
  hỏng hủy của ĐÚNG kỳ M-1, không phải trừ hàng hỏng hủy kỳ hiện tại) ×
  100.
- Làm tròn 1 chữ số thập phân; thiếu mẫu số (kỳ M-1 không có dữ liệu Thực
  đạt/Lãi gộp cho ngành hàng đó) → `null`, hiển thị "—", giống HỆT quy ước
  "% so cùng kỳ năm trước".
- Áp dụng ĐỒNG NHẤT cả 3 khối BRG/LFL/NSO, dòng "Tổng cộng" mỗi khối tính
  LẠI từ tổng (không lấy trung bình cộng %) — mirror đúng cách "% so cùng
  kỳ năm trước" đã làm.

**Vị trí cột** (theo đúng chỉ định người dùng, đối chiếu file tham khảo):
- "Doanh thu — % so cùng M-1" (Total/Bán lẻ/Bán buôn) — đứng NGAY SAU
  "Doanh thu — % so chỉ tiêu", TRƯỚC "Doanh thu — % so cùng kỳ năm
  trước".
- "Lãi gộp — % so M-1" (Total/Bán lẻ/Bán buôn) — đứng NGAY SAU "Lãi gộp —
  Giá trị", TRƯỚC "Lãi gộp — % so cùng kỳ năm trước" (cột cuối nhóm).

**Nguồn dữ liệu — KHÔNG có VIEW/ETL/schema mới**: đọc THÊM 1 lần domain
`doanhthu_nganhhang` đã có sẵn (dịch `range` lùi 1 tháng qua
`shiftMonthMinus1()`), CÙNG cách đã đọc cho "cùng kỳ năm trước" (dịch 1
năm) — 3 lần đọc domain chạy song song (`Promise.all`), không tăng thêm
round-trip tuần tự nào. Màu cột dùng ĐÚNG màu của cụm liền kề (`green` cho
nhóm Doanh thu, `orange` cho nhóm Lãi gộp) — nhất quán với MỌI cụm con
khác trong CÙNG 1 super-group, không có cụm nào tự ý đổi màu riêng.

**Việc cần làm trên server**: `git pull origin main` rồi `pm2 restart`
đúng tiến trình `rp-server`. Không cần đổi CSDL/ETL gì thêm (thuần đọc
thêm dữ liệu đã có sẵn trong `dwh.ReportFacts`, không cần resync/VIEW
mới).

**Cách kiểm tra**: mở lại 2 báo cáo "Doanh thu theo ngành hàng"/"(LDTD)"
— phải thấy 2 cụm cột mới "Doanh thu — % so cùng M-1"/"Lãi gộp — % so
M-1" (3 cột con Total/Bán lẻ/Bán buôn mỗi cụm) ở ĐÚNG vị trí trên — số
liệu hiện ra khi tháng liền trước có phát sinh doanh thu/lãi gộp cho đúng
ngành hàng đó, "—" nếu tháng đó chưa có dữ liệu. Đối chiếu nhanh: chọn
khoảng ngày TRÙNG hẳn 1 tháng (vd cả tháng 12) — % so cùng M-1 của 1 ngành
hàng bất kỳ phải = Thực đạt tháng 12 ÷ Thực đạt NGUYÊN THÁNG 11 × 100 (xem
lại báo cáo CHÍNH báo cáo này với khoảng ngày tháng 11 để đối chiếu đúng
mẫu số).

## Bản 12.46 — Bộ lọc "So sánh tuỳ chỉnh" (theo yêu cầu người dùng)

Áp dụng cho CẢ 2 báo cáo "Doanh thu theo ngành hàng" (HCRC/LDTD, cùng
runner `nganhHangBrgRunner.js`) — KHÔNG áp dụng cho "Nhập hàng theo
ngành hàng" (runner khác, `compositeReportRunner.js`). Thêm 1 bộ lọc
TUỲ CHỌN "So sánh tuỳ chỉnh (tuỳ chọn — để trống dùng mặc định)" — KHÔNG
chọn thì báo cáo chạy ĐÚNG như trước (% so M-1/% so cùng kỳ năm trước
không đổi gì). CÓ chọn (điền khoảng ngày tự do) → tự thêm 2 cột mới
"Doanh thu — Thực đạt Total kỳ so sánh"/"% so kỳ so sánh" (CHỈ áp dụng
cho khối "Total", KHÔNG nhân bản cho Bán lẻ/Bán buôn/Lãi gộp riêng — để
hàm tính cột không phình quá mức cần thiết), ĐẶT CẠNH nhóm cột so sánh
cố định ở CẢ 3 khối Total/LFL/NSO, tô màu xanh đậm hơn 1 chút, và thêm
dòng giải thích vào periodLabel. Hạ tầng dùng chung ở
`rp-server/lib/customComparisonHelper.js` (áp dụng đồng thời cho 8 báo
cáo khác có so sánh kỳ cố định — xem VERSION.md bản 12.46).

## Bản 14.11 — Thêm `TRANS_CODE '317'` (nhập khuyến mại giá 0 đồng)

**Theo yêu cầu người dùng (17/12/2026)** — nguyên văn: "cho thêm giao
dịch 317 là lấy các mã hàng có giá khuyến mại 0 đồng nên bạn phải cho
vào để báo cáo nhập hàng chính xác hơn". Áp dụng cho CẢ 2 VIEW/domain
"Nhập hàng":

- `V_HCRC_NHAPHANG_NGANHHANG` (domain `nhaphang_nganhhang`, báo cáo gốc
  "Nhập hàng theo ngành hàng") — MỞ RỘNG `WHERE` thêm `'317'`, CỘNG DƯƠNG
  vào `SoLuongNhap`/`GiaTriNhap` giống `133`/`333` (KHÔNG có mã trả lại
  riêng cho `317` — xác nhận qua AskUserQuestion với người dùng), THÊM 2
  measure breakdown `SoLuongNhap317`/`GiaTriNhap317` (mirror mẫu
  133/333). Xem SQL đầy đủ ở "Thiết lập VIEW Doanh thu-Nhập hàng theo
  Ngành hàng (DSMART16 trung tâm).sql" (file này giữ bản sao y hệt).
- `V_HCRC_NHAPHANG_SKU_NGANHHANG` (domain `nhaphang_sku_nganhhang`, báo
  cáo "Nhập hàng theo ngành hàng - theo mã hàng") — CÙNG thay đổi + THÊM
  cột `GiaVonDonVi` (= `GiaTriNhap`/`SoLuongNhap` của đúng dòng đó —
  theo yêu cầu người dùng "cột giá vốn lấy từ dsmart") — xem đầy đủ ở
  "bc-nhap-hang-sku-nganhhang.md" mục 1.2.

**KHÔNG thêm "Giá vốn" ở `V_HCRC_NHAPHANG_NGANHHANG`** — mỗi dòng VIEW
này gộp NHIỀU mã hàng khác nhau trong cùng 1 ngành hàng, chia Giá trị
nhập/Số lượng nhập ở mức này ra 1 "đơn giá bình quân trộn lẫn nhiều mã
hàng" không có ý nghĩa thật — "Giá vốn" (đơn giá ĐÚNG 1 mã hàng) CHỈ có
ở domain `nhaphang_sku_nganhhang` (mỗi dòng đúng 1 mã hàng).

⚠️ **ẢNH HƯỞNG RESYNC** — `317` là mã MỚI thêm vào `WHERE` của cả 2 VIEW
— dữ liệu LỊCH SỬ đã đồng bộ trước bản 14.11 sẽ KHÔNG tự có dòng/giá trị
`317` (watermark chỉ quét TIẾN). **PHẢI resync lại CẢ 2 domain** sau khi
triển khai:
```
node etl/scripts/resyncNhapHangNganhHangLive.js --confirm
node etl/scripts/resyncNhapHangSkuNganhHangLive.js --confirm
```
🛑 **Cảnh báo bản 14.97**: KHÔNG chạy lại dòng thứ 2, tháng DSMART16 không còn giữ sẽ mất hẳn. Xem `bc-nhap-hang-sku-nganhhang.md` mục 1.

(2 script NÀY ĐÃ CÓ SẴN từ bản 11.74/11.88, dùng lại NGUYÊN VẸN — CHẠY
XÁC NHẬN với người dùng TRƯỚC, thao tác xoá dữ liệu đã đồng bộ).

**Việc cần làm trên server (đầy đủ, đúng thứ tự)**:
1. DBA chạy LẠI 2 file VIEW (CREATE OR ALTER, an toàn chạy lại nhiều
   lần): "Thiết lập VIEW Doanh thu-Nhập hàng theo Ngành hàng (DSMART16
   trung tâm).sql" + "Thiết lập VIEW Nhập hàng theo Mã hàng-Ngành hàng
   (DSMART16 trung tâm).sql".
2. `git pull origin main` + `pm2 restart hcrc-etl` + `pm2 restart hcrc-rp-server`.
3. Chạy `node etl/scripts/seedNganhHangSync.js` VÀ
   `node etl/scripts/seedNhapHangSkuNganhHangSync.js` (cập nhật lại
   `MeasureColumnsJson` của 2 job đã có — an toàn chạy lại, KHÔNG tạo
   job trùng).
4. Chạy `node rp-server/scripts/seedNganhHangReports.js` VÀ
   `node rp-server/scripts/seedNhapHangSkuNganhHangReport.js [menuCode]`
   (cập nhật lại `DefinitionJson` — thêm cột/bộ lọc mới vào 2 báo cáo).
5. Chạy 2 lệnh resync ở trên (SAU KHI xác nhận với người dùng).

**Cách kiểm tra**: mở "Nhập hàng theo ngành hàng" — phải thấy cột "Thực
nhập — KM giá 0đ (317)" mới; mở "Nhập hàng theo ngành hàng - theo mã
hàng" — phải thấy "Kênh mua" có thêm lựa chọn "Nhập khuyến mại giá 0
đồng (317)" và cột "Giá vốn" mới (ra 0 ở các dòng mã 317, đúng bản
chất). Đối chiếu tổng "Giá trị nhập" giữa 2 báo cáo cho CÙNG 1 ngày vẫn
PHẢI khớp TUYỆT ĐỐI như trước (cả 2 VIEW cùng mở rộng phạm vi).

## Bản mới, 21/12/2026 — SỬA LỖI THẬT: lẫn doanh thu Kho vào "Tổng cộng toàn hệ thống BRG"

**Theo yêu cầu người dùng (quy tắc nhắc lại trực tiếp, kèm ảnh "Ánh xạ
Điểm - STK_ID")**: *"Quy tắc không tính kho vào doanh thu nhé, báo cáo
nào tôi yêu cầu đặc thù mới tính còn các báo cáo tính theo quy tắc ở
file stk là chuỗi siêu thị đã định nghĩa là Mart và Mini Mart rồi nhé,
Chuỗi định nghĩa 'Kho' không tính"*.

**Lỗi thật phát hiện qua rà soát chủ động** (sau khi sửa lỗi tương tự ở
`bc-doanhthu-mtd-ke-hoach.md` mục 1.4b, bản 14.49): `groupByDeptId(rows,
stkIdFilterSet)` trong `lib/nganhHangBrgRunner.js` khi gọi với
`stkIdFilterSet = null` (segment **"Toàn hệ thống BRG"** — dòng "Tổng
cộng toàn hệ thống BRG", VÀ `globalCurrentMap`/`globalLastYearMap` dùng
để quyết định ngành hàng nào hiện ra) KHÔNG lọc STK_ID nào cả — nếu mã
Điểm khai `LoaiChuoi='KHO'` (vd "BRG Retail Center") có bất kỳ doanh thu
nào ở domain `doanhthu_nganhhang`, nó LẪN THẲNG vào dòng "Tổng cộng toàn
hệ thống BRG" mà người xem hiểu là tổng DOANH THU BÁN LẺ (không phải
tổng gồm cả kho trung tâm).

**Đã sửa**: thêm hàm `isKhoStk(stk)` — tra THẲNG 1 Set dùng chung
`khoStkIdSet` (hàm `buildKhoStkIdSet()`, mới thêm ở
`lib/diemStkMapping.js`, DÙNG CHUNG với `voucherThuHoiRunner.js`/
`pushSaleCore.js` — cùng đợt rà soát Kho), gồm **CẢ MaStkCu LẪN
MaStkMoi** của mọi mã Điểm khai `LoaiChuoi='KHO'` — **SỬA LẠI LẦN 2**
(bản đầu, review độc lập đã bắt lỗi: tra qua `stkLookup.get(stk).maDiem`
rồi `diemMapping.get(maDiem).loaiChuoi` CHỈ khớp `MaStkMoi`, bỏ sót mã
STK CŨ của 1 Kho nếu từng đổi mã — khiến doanh thu Kho ở KỲ CŨ/cùng-kỳ-
năm-trước vẫn lọt qua). Truyền `isKhoStk` vào MỌI lần gọi
`groupByDeptId()` (cả 2 khối LFL/NSO lẫn khối BRG/global) VÀ vào
`sumDailyStoreTargetForStks()` (loại Kho khỏi Chỉ tiêu ghi đè dòng "Tổng
cộng" nếu lỡ có mã Kho trong danh sách siêu thị đã chọn thủ công) — Kho
KHÔNG BAO GIỜ lọt vào bất kỳ tổng/chỉ tiêu nào của báo cáo này nữa, dù
`stkIdFilterSet` là gì. Đồng thời loại Kho khỏi dropdown "Siêu thị —
khối BRG" (`resolveNganhHangBranchOptions()`) — Kho KHÔNG được chọn thủ
công, nhất quán với việc báo cáo này không thuộc 2 ngoại lệ "Báo cáo
tổng hợp doanh thu siêu thị" (HCRC/LĐTĐ).

**KHÔNG đổi schema CSDL, KHÔNG đổi công thức tính của MỌI ngành hàng
khác** — chỉ loại đúng các dòng doanh thu có STK_ID thuộc mã Điểm Kho.

**Cách kiểm tra**: nếu Kho có phát sinh doanh thu ở domain
`doanhthu_nganhhang` trong kỳ đang xem, dòng "Tổng cộng toàn hệ thống
BRG" sau khi deploy PHẢI nhỏ hơn (hoặc bằng, nếu Kho không có doanh thu)
so với trước khi sửa — đúng bằng phần doanh thu Kho đã bị loại. Dropdown
"Siêu thị — khối BRG" không còn liệt kê mã Điểm Kho nào.

## Triển khai và kiểm tra bản 18.0 (B2B trong bán lẻ, Ước tháng, MCH3, MCH5)

Dựng trên server mới thì sau các bước ở trên cần thêm:
1. Nguồn B2B `donhang_sku_caogiatri`: VIEW `V_HCRC_DONHANG_SKU_CAOGIATRI` trên cả `DSMART16` và `DSMART16_EOM` (file "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị
   cao (Script A+B, DSMART16 + DSMART16_EOM).sql", bản 18.0 có thêm cột `LaiGop`), rồi `node etl/scripts/seedDonHangSkuCaoGiaTriSync.js --with-history`.
2. Đơn đã đồng bộ trước bản 18.0 chưa có lãi gộp: `node etl/scripts/resyncDonHangSkuCaoGiaTriWatermark.js --from=2025-01-01 --confirm`. Lệnh này chỉ đọc lại nguồn B2B, không xoá dòng
   cũ, không đụng nguồn của 4 báo cáo "Doanh thu cuối ngày".
3. Nguồn theo mã hàng và nhóm hàng cho sheet MCH3, MCH5: xem `bc-doanh-thu-sku-nganhhang.md` mục 3 và `bc-doanhthu-mtd-sieu-thi.md`.
4. `node rp-server/scripts/seedNganhHangReports.js`.

Kiểm tra: ở sheet "Ngành hàng", Bán lẻ + B2B + Bán buôn bằng Tổng (trừ khi có mã giao dịch 232); dòng tổng của 3 sheet bằng nhau khi chọn đến hết hôm qua; cột B2B của cả hệ thống bằng "Doanh
số B2B trong lẻ" ở "Theo dõi doanh thu MTD theo kế hoạch" cùng khoảng ngày (khác khi 1 siêu thị từng đổi mã kho: báo cáo này tính cả mã kho cũ).

Code: `rp-server/lib/nganhHangBrgRunner.js`, `lib/nganhHangSkuData.js`, `lib/b2bTrongLeSales.js`, `lib/uocThang.js`.
