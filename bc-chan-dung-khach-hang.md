# Báo cáo `bc-chan-dung-khach-hang` — "Báo cáo chân dung khách hàng"

## 1. Báo cáo này làm gì

Phân tích khách hàng mua hàng bán lẻ — theo yêu cầu người dùng — gồm 3
sheet CỐ ĐỊNH ("Chi tiết"/"Tổng hợp"/"So sánh Thẻ/App/Vãng lai", bản 12.34)
+ N sheet ĐỘNG theo "Hạng khách hàng" (etl-admin tự định nghĩa, xem mục
2.4):

- **"Chi tiết"** — PHẲNG, 1 dòng/BILL trong khoảng ngày báo cáo: **Kênh**
  (bản 12.35 — "Dùng thẻ"/"Dùng App"/"Khách vãng lai", xem `classifyKenh()`
  ở `lib/customerProfileCore.js`), Mã khách hàng, Mã thẻ, Tên khách hàng,
  Số điện thoại, Siêu thị, Ngày giao dịch, Số chứng từ, Doanh số. TỪ bản
  12.35, sheet này GỒM CẢ bill "Khách vãng lai" (không gắn thẻ — TRƯỚC ĐÓ
  chỉ gồm bill có thẻ) — bill vãng lai có Mã khách hàng/Mã thẻ/SĐT = trống,
  Tên khách hàng = "Khách vãng lai". Web giới hạn hiển thị ~200 dòng đầu
  (theo đúng quy tắc giới hạn hiển thị chung của hệ thống — xem
  `lib/reportCellFormat.js:applyDisplayCap`), "Xuất Excel" luôn đủ.
  **Giới hạn "Khoảng ngày báo cáo" quá rộng** — CÙNG lý do đã ghi ở mục 2.5
  cho sheet "So sánh Thẻ/App/Vãng lai" (sheet này TỪ bản 12.35 cũng đọc CẢ
  bill vãng lai lẫn bill có thẻ, dùng CHUNG trần an toàn `SAFETY_CAP` —
  chọn khoảng ngày QUÁ RỘNG có thể âm thầm cắt mất NGÀY CŨ NHẤT trong
  khoảng đang xem) — "Chi tiết" thường xem theo ngày/vài ngày nên ít gặp
  hơn, nhưng vẫn nên thu hẹp khoảng ngày nếu thấy thiếu dữ liệu ở biên.
- **"Tổng hợp"** — 1 dòng/KHÁCH HÀNG (gộp TẤT CẢ thẻ của cùng 1 khách hàng
  — xem mục "Mã khách hàng vs Mã thẻ" bên dưới), các chỉ số kiểu RFM:
  - **Kênh** (bản 12.35 — "Dùng App"/"Dùng thẻ", KHÔNG có "Khách vãng lai"
    ở sheet này — xem mục 2.4) — khách hàng có ÍT NHẤT 1 bill qua App
    trong kỳ (dù dùng nhiều thẻ) tính là "Dùng App".
  - Siêu thị mua chính (doanh số cao nhất trong kỳ) + Số siêu thị đã mua.
  - **Ngành hàng mua nhiều nhất trong kỳ** (bản 12.12 — doanh số cao nhất,
    hoà ngang nhau chọn tên ngành hàng xếp trước theo chữ cái — xem mục
    2.5 nguồn dữ liệu).
  - Ngày giao dịch đầu tiên/gần nhất — **ALL-TIME**, KHÔNG giới hạn theo
    khoảng ngày báo cáo đang chọn (khác mọi số liệu khác trong sheet này).
  - Số bill/Doanh số **trong kỳ** đang chọn + Giá trị bill trung bình
    (= Doanh số ÷ Số bill).
  - **Lợi nhuận trong kỳ** (bản 12.12, = SURPLUS, "Lãi gộp" — KHÔNG gồm
    AMOUNT/VAT_AMT, khác "Doanh số") + **%Tỷ lệ lợi nhuận** (= Lợi nhuận ÷
    Doanh số, trong kỳ).
  - Doanh số kỳ trước (= khoảng NGAY TRƯỚC, CÙNG số ngày, mirror
    `lib/pushSaleCore.js:computePeriods`) + %Tăng/giảm so kỳ trước.
  - Số lần dùng voucher trong kỳ (đọc domain `voucher_thu_hoi` đã có sẵn).
- **"Hạng - `<Tên hạng>`"** — ĐỘNG, 1 sheet/hạng ĐANG BẬT trong
  `dwh.CustomerTiers` (etl-admin → "Hạng khách hàng") — CÙNG cột/số liệu
  với "Tổng hợp", CHỈ lọc thêm theo ngưỡng Doanh số/Số bill (từ/đến, BAO
  GỒM đúng giá trị biên) VÀ/HOẶC Kênh (bản 12.35) của đúng hạng đó — xem
  mục 2.4. Thêm/sửa/xoá hạng ở etl-admin → sheet trong báo cáo này tự cập
  nhật theo, KHÔNG cần sửa code/chạy lại script seed.
- **"So sánh Thẻ/App/Vãng lai"** (bản 12.34) — xu hướng doanh số THEO TUẦN,
  xem mục 2.5.

### 2 tính năng bổ sung sau này — xem đúng mục ở cuối file

- **Bộ lọc "So sánh tuỳ chỉnh"** (chỉ áp dụng sheet "Tổng hợp"/"Hạng - X",
  thêm kỳ so sánh tự do cạnh "Doanh số kỳ trước" cố định) — xem mục
  "Bản 12.46" ở cuối file.
- **Cảnh báo khi vượt trần an toàn 200.000 dòng** (khoảng ngày báo cáo
  chọn QUÁ RỘNG có thể âm thầm thiếu dữ liệu ngày cũ nhất — từ bản 12.47
  báo cáo tự cảnh báo rõ thay vì chỉ ghi log server) — xem mục "Bản 12.47"
  ở cuối file; sheet "Tổng hợp"/"Hạng - X" gần như không còn gặp giới hạn
  này nữa nhờ cách cộng dồn mới, "Chi tiết"/"So sánh Thẻ/App/Vãng lai"
  vẫn còn áp dụng.

**Không tính Kho (bản 14.67)**: mã kho thuộc Điểm có Loại chuỗi = `KHO` ở "Ánh xạ Điểm - STK_ID" bị loại khỏi mọi sheet: bill, doanh số, lợi nhuận, số bill, ngày giao dịch đầu/cuối, số lần dùng voucher, ngành hàng mua nhiều nhất và xếp hạng khách.
Loại cả mã kho cũ lẫn mới (`MaStkCu`, `MaStkMoi`). Mã kho chưa khai ánh xạ thì vẫn giữ nguyên như trước.

**Đơn đã huỷ (bản 14.93)**: bill, voucher đã huỷ trên DSMART thì không tính, kể cả huỷ sau khi đã lên báo cáo. Huỷ trong hôm nay hoặc hôm qua thì hết trên báo cáo sau khoảng 15 đến 30 phút, ngày
cũ hơn trong tháng thì trễ nhất sáng hôm sau. Chi tiết: `hướng_dẫn_báo_cáo.md` mục 16.3.

## 2. Nguồn dữ liệu

### 2.1. Danh tính khách hàng — domain `the_khach_hang`

VIEW `dbo.vw_TheKhachHang` trên `DSMART16` — JOIN `dbo.CRD_INFO`
(Mã thẻ -> Mã khách hàng) với `dbo.CUSTOMER` (Tên/SĐT) — xem:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng (DSMART16 trung tâm).sql`

⚠️ **SỬA LẠI BẢN 12.14** — nguồn CARD_ID->CUST_ID ban đầu (bản 12.8) dùng
`dbo.PMCRDCODE`, nhưng sau khi lên production phát hiện 99,98% khách hàng
không tra ra được Tên/SĐT — điều tra thật (chạy SQL trực tiếp trên
DSMART16) xác nhận `PMCRDCODE` **0% JOIN được** với mã thẻ thật dùng ở
quầy thu ngân (`dbo.STRANS.CARD_ID`), kể cả giao dịch từ 2020 — PMCRDCODE
là 1 bảng/chương trình thẻ KHÁC, không liên quan hệ thống bán lẻ đang
chạy. Đổi sang `dbo.CRD_INFO` (xác nhận **100% JOIN được** qua test thật)
— đọc chú thích đầy đủ ngay trong file VIEW ở trên (có ghi lại toàn bộ
quá trình điều tra + bài học, KHÔNG lặp lại nhầm lẫn này cho domain khác).

**KHÔNG JOIN trực tiếp lúc chạy báo cáo** — `CRD_INFO.CARD_ID` không đảm
bảo tốc độ khi lọc theo 1 CARD_ID cụ thể nối với giao dịch khối lượng
lớn. VIEW này đồng bộ ĐỊNH KỲ (1 lần/tuần, snapshot — xem
`etl/scripts/seedTheKhachHangSync.js`) về `dwh.ReportFacts` CỦA HỆ THỐNG
MÌNH (tự đánh index được) — báo cáo tra cứu CardId -> CustId/Tên/SĐT qua
ĐÓ (xem `rp-server/lib/customerLookup.js`), không đụng CRD_INFO/CUSTOMER
lúc chạy báo cáo.

**KHÔNG có VIEW "Lịch sử" (DSMART16_EOM) cho phần này** — CRD_INFO/
CUSTOMER là bảng DANH MỤC/THAM CHIẾU, KHÔNG lưu trữ theo tháng như
STRANS — 1 nguồn Live là đủ.

**Không tra được danh tính** (thẻ thật sự mới chưa kịp đồng bộ snapshot
tuần, hoặc khách hàng không có Tên/SĐT trong CUSTOMER) — báo cáo hiện rõ
"(Chưa xác định)" (Tên/SĐT, đúng khuôn dấu ngoặc đã có sẵn ở
`lib/pushSaleCore.js`) và tạm dùng Mã thẻ làm Mã khách hàng (cả 2 sheet
Chi tiết/Tổng hợp, nhất quán — DÙNG CHUNG 1 hàm
`resolveCustomerIdentity()` ở `rp-server/lib/customerProfileCore.js`,
không lặp lại logic ở 2 nơi) — KHÔNG để trống trơn gây hiểu nhầm là lỗi.

### 2.2. Giao dịch — domain `khach_hang_giao_dich`

VIEW MỚI `dbo.vw_KhachHangGiaoDich` — GOM `dbo.STRANS` (bảng CHI TIẾT
từng dòng hàng, có cột `IDX`) về ĐÚNG 1 DÒNG/BILL (`GROUP BY TRANS_NUM`)
— xem:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng giao dịch (DSMART16 trung tâm).sql`

**Quy tắc lọc/công thức — MIRROR ĐÚNG domain `doanhthu_the_chinhanh`**
(đã xác nhận với đội MKT trước đó, xem
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu theo Thẻ chi nhánh (Script A+B, DSMART16 + DSMART16_EOM).sql`
— ĐỐI CHIẾU file đó nếu sửa công thức ở đây):
- `TRANS_CODE IN ('221','222')` — 221 bán lẻ, 222 trả hàng bán lẻ. LOẠI
  HẲN bán buôn (211/212/232) — báo cáo MKT, chỉ đo khách cá nhân.
- `STATUS <> 'D'` — loại giao dịch huỷ.
- ~~`CARD_ID IS NOT NULL`~~ — **BỎ ở bản 12.34** (xem mục 2.5) — trước đây
  VIEW chỉ giữ giao dịch gắn thẻ; từ bản 12.34 giữ CẢ giao dịch không gắn
  thẻ (CardId NULL = "khách vãng lai") để sheet "So sánh Thẻ/App/Vãng lai"
  tính được doanh số không dùng thẻ. 3 sheet "Chi tiết"/"Tổng hợp"/
  "Hạng - X" KHÔNG đổi gì (vẫn tự lọc bỏ CardId rỗng ở tầng ứng dụng, xem
  `rp-server/lib/customerProfileCore.js:loadTransactionsInRange()`).
- "Doanh số" = `AMOUNT + SURPLUS + VAT_AMT` (GỒM VAT, quy ước MKT đã
  chốt ở `doanhthu_the_chinhanh` — KHÁC "Doanh thu" CHƯA gồm VAT của
  domain `doanhthu_chinhanh` KHÔNG LIÊN QUAN) — 222 trừ đi.
- "Lợi nhuận" (bản 12.12) = `SURPLUS` (CHỈ phần lãi gộp, KHÔNG gồm
  AMOUNT/VAT_AMT — đúng quy ước "Lãi gộp" = SURPLUS dùng xuyên suốt dự
  án, vd measure `LaiGop` của domain `doanhthu_sku_nganhhang`) — 222 trừ
  đi.

**Dữ liệu LỊCH SỬ** — `STRANS` (Live) chỉ giữ giao dịch gần đây, dữ liệu
cũ hơn nằm ở `DSMART16_EOM` (~93 bảng `STRANS_YYYYMM`/`STRANS_EOM`) —
VIEW thứ 2 CÙNG TÊN + job đồng bộ "Lịch sử" THỨ 2 (cùng domain
`khach_hang_giao_dich`) — xem:
`deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql`

### 2.3. "Ngành hàng mua nhiều nhất" — domain `khach_hang_nganh_hang`

VIEW MỚI `dbo.vw_KhachHangNganhHang` (bản 12.12) — KHÁC HẲN
`vw_KhachHangGiaoDich` (đã GOM theo bill, mất thông tin từng dòng hàng) —
VIEW này đọc `dbo.STRANS` Ở CẤP DÒNG HÀNG (giữ nguyên `SKU_ID`, KHÔNG
group theo `TRANS_NUM`) rồi JOIN `dbo.SKU_DEF`/`dbo.DEPTLIST` để biết
đúng ngành hàng (`DEPT_NAME_U`) — đúng quy ước bắt buộc của dự án ("Tên
hiển thị ... PHẢI lấy từ đúng bảng danh mục nguồn") — xem:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng theo ngành hàng (DSMART16 trung tâm).sql`

Cùng quy tắc lọc/công thức "Doanh số" với `vw_KhachHangGiaoDich` (mục
2.2) — GROUP BY THÊM `STK_ID` (khác domain kia) để tầng báo cáo lọc được
đúng phạm vi siêu thị người xem được phép khi tính "Ngành hàng mua nhiều
nhất" — xem `rp-server/lib/customerProfileCore.js:loadDeptSalesByCardId()`
(tránh lặp lại đúng lớp lỗ hổng phạm vi siêu thị đã phát hiện/sửa 2 lần ở
`loadCardTenure()`/`loadVoucherUsageByCustId()` trong phiên làm trước).
Khoá dòng ghép 3 phần `CardId_DeptId_StkId` (`CardDeptStoreKey`, tính sẵn
trong VIEW) — mirror tinh thần khoá ghép `<STK_ID>_<DEPT_ID>` đã dùng ở
domain `doanhthu_nganhhang`/`nhaphang_nganhhang`.

Cũng có VIEW "Lịch sử" (DSMART16_EOM) — thêm JOIN CHÉO
`DSMART16.dbo.SKU_DEF`/`DSMART16.dbo.DEPTLIST` (2 bảng CHỈ có ở
`DSMART16`, đã xác nhận bằng tiền lệ thật cùng dự án) — xem:
`deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng theo ngành hàng Lịch sử (DSMART16_EOM).sql`

### 2.4. "Hạng khách hàng" — `dwh.CustomerTiers`

Admin tự thêm/sửa/xoá qua etl-admin → "Hạng khách hàng" (bản 12.6, xem
VERSION.md mục đó) — Tên tuỳ ý + ngưỡng Doanh số/Số bill (Min/Max, để
trống = không giới hạn phía đó). **Min/Max BAO GỒM đúng giá trị biên**
("từ X đến Y", xem `matchesTier()` ở `lib/customerProfileRunner.js`) — nhãn
hiển thị "từ"/"đến" (SỬA bản 12.35, trước đó hiện ">"/"<" gây hiểu NHẦM là
loại trừ đúng giá trị biên, dù logic khớp vốn đã BAO GỒM từ đầu — CHỈ sửa
chữ hiển thị, không đổi logic).

**Cột "Kênh" (bản 12.35, theo yêu cầu người dùng)** — ngoài Doanh số/Số
bill, mỗi Hạng còn lọc thêm được theo Kênh: "Dùng App" (khách có ÍT NHẤT 1
bill qua App trong kỳ) / "Chỉ dùng thẻ" (có thẻ, không bill nào qua App) /
"Khách vãng lai" (bản 12.51, xem mục 2.4.1) / để trống = không giới hạn
kênh. Cột "Kênh" cũng hiện THÊM ở sheet "Tổng hợp"/"Hạng - X" (không chỉ
dùng để lọc) để người xem biết trực tiếp từng khách hàng thuộc nhóm nào.

#### 2.4.1. Hạng Kênh="Khách vãng lai" (bản 12.51, theo yêu cầu người dùng)

**Theo yêu cầu người dùng** — *"Phân hạng khách hàng vãng lai cho tôi
thêm mục chọn lọc từ báo cáo ra với 3 tùy chọn khách hàng dùng thẻ, khách
hàng dùng app, khách hàng vãng lai để tôi có chân dung khách hàng vãng lai
thực sự"*.

Khách vãng lai KHÔNG có `CardId` nên KHÔNG thể gộp nhiều bill thành "1
khách hàng" như sheet "Tổng hợp"/"Hạng - X" thường làm (mục 2.4) — 1 Hạng
có Kênh="Khách vãng lai" đi theo **CẤU TRÚC DỮ LIỆU KHÁC HẲN**, tự nhận ra
qua `tier.Kenh === 'VangLai'` ở
`lib/customerProfileRunner.js:runCustomerProfileTier()` rồi chuyển hẳn
sang `runCustomerProfileVangLaiTier()`:

- **Mỗi DÒNG = 1 BILL vãng lai** (không phải 1 khách hàng) — cột: TT, Siêu
  thị, Ngày giao dịch, Số chứng từ, Doanh số, Lợi nhuận (KHÔNG có Mã khách
  hàng/Mã thẻ/Tên khách hàng/Số điện thoại — vốn không tồn tại ở bill
  vãng lai).
- **"Số bill" KHÔNG áp dụng** cho loại Hạng này (luôn đúng 1 bill/dòng) —
  CHỈ xét điều kiện Doanh số (`matchesVangLaiTier()`, mirror phần Doanh số
  của `matchesTier()`). etl-admin tự khoá + ẩn 2 ô "Số bill từ/đến" khi
  chọn Kênh này (kèm ghi chú lý do), và BẮT BUỘC lưu `NULL` ở tầng server
  dù lỡ gửi lên giá trị khác (phòng thủ ở tầng lưu, không chỉ tầng hiển
  thị — xem `etl/routes/admin/customerTiers.js`).
- **CHƯA hỗ trợ bộ lọc "So sánh tuỳ chỉnh"** ở sheet này (khái niệm "cùng
  1 khách hàng ở 2 kỳ" không áp dụng được cho bill vãng lai rời rạc,
  không có danh tính để đối chiếu qua 2 kỳ).
- Nguồn dữ liệu VẪN domain `khach_hang_giao_dich` (mục 2.2) — tái dùng
  `loadTransactionsInRange(..., requireCardId=false)` rồi lọc riêng
  `!t.cardId`, cùng cơ chế `SAFETY_CAP`/cảnh báo như sheet "Chi tiết" —
  KHÔNG cần VIEW/domain/job đồng bộ MỚI nào.

### 2.5. Sheet "So sánh Thẻ/App/Vãng lai" — domain `the_su_dung_app` (bản 12.34)

**Theo yêu cầu người dùng** — thêm sheet biểu đồ xu hướng DOANH SỐ THEO
TUẦN, chia 3 nhóm LOẠI TRỪ LẪN NHAU trên MỖI BILL (1 bill chỉ rơi vào ĐÚNG
1 nhóm):
- **Khách vãng lai** — bill KHÔNG gắn thẻ (`CardId` rỗng, mục 2.2).
- **Dùng App** — bill CÓ gắn thẻ VÀ thẻ đó được đánh dấu "Có" ở domain
  `the_su_dung_app` (xem dưới).
- **Dùng thẻ** — bill CÓ gắn thẻ, còn lại (có thẻ nhưng CHƯA ghi nhận
  dùng app).

**Nguồn "Dùng App"** — người dùng xác nhận trực tiếp (kèm mẫu dữ liệu
thật, 12/2026): máy chủ `BRSERV-DBTG`, CSDL `Loyalty_SYNC`, bảng
`dbo.CRM_CSCARD` — bảng NHẬT KÝ sự kiện thẻ (1 `CARD_ID` có nhiều dòng
theo thời gian, cột `ACTION` ghi loại sự kiện).
`ACTION IN ('new_card', 'confirm_card')` = khách hàng ĐÃ ĐĂNG KÝ APP (xác
nhận trực tiếp — ban đầu chỉ `new_card`, người dùng xác nhận THÊM
`confirm_card` cùng phiên làm việc trước khi deploy — KHÔNG gộp thêm
`update_customer`/`change_phone`, nếu hiểu sai cần XÁC NHẬN LẠI trước khi
đổi). `CARD_ID` ở bảng này ĐÃ ĐÚNG định dạng thật khớp
`STRANS.CARD_ID`/`CRD_INFO.CARD_ID` của DSMART16 (vd `E14000207465`) —
KHÔNG cần xử lý cắt ký tự như bảng voucher `PMCRDINF`.

VIEW `dbo.vw_HCRC_TheSuDungApp` (trên CHÍNH `Loyalty_SYNC`, GOM về 1
dòng/`CARD_ID`) — xem:
`deploy/VIEW BRSERV-DBTG (Loyalty_SYNC)/Thiết lập VIEW Thẻ sử dụng App (Loyalty_SYNC).sql`

HỢP ĐỒNG cột ĐÃ CỐ ĐỊNH trong code (xem
`rp-server/lib/customerProfileCore.js:APP_USAGE_DOMAIN`/
`loadAppUsageFlagByCardIds()`) — VIEW nguồn PHẢI alias ĐÚNG tên:
`CardId` (khớp `CardId` của domain `khach_hang_giao_dich`),
`DaSuDungApp` (`'Có'`/`'Không'`). Domain CHƯA đồng bộ lần nào -> nhóm
"Dùng App" tạm hiện 0, KHÔNG lỗi (mirror tinh thần "1 nguồn phụ lỗi không
chặn đứng cả báo cáo" ở `lib/diemStkMapping.js`).

**"Số khách hàng"** (sheet này) đếm `CardId` phân biệt — nhóm "Khách vãng
lai" KHÔNG có cột này (không có `CardId` = không có danh tính để đếm).
Dòng "Tổng" cộng dồn đúng doanh số/số bill qua các tuần, nhưng "Số khách
hàng" tính ĐỘC LẬP (đếm phân biệt trên TOÀN kỳ, không cộng dồn số tuần lại
— tránh đếm trùng 1 khách hàng mua nhiều tuần).

Biểu đồ (đường, trục ngang = Tuần) CHỈ gắn riêng cho sheet này (khai
`visualizationBySheet` ở `DefinitionJson`, xem
`rp-server/scripts/seedKhachHangChanDungReport.js`) — 3 sheet còn lại vẫn
luôn ở dạng bảng như trước, không có gì đổi.

**Giới hạn "Khoảng ngày báo cáo" quá rộng** — sheet này CÙNG dùng chung
trần an toàn `SAFETY_CAP` (200.000 dòng) với 3 sheet kia
(`lib/customerProfileCore.js:loadTransactionsInRange()`), nhưng là sheet
DUY NHẤT đọc CẢ bill vãng lai lẫn bill có thẻ cùng lúc (xem cờ
`requireCardId=false`) — chọn khoảng ngày QUÁ RỘNG (vd nhiều năm) có thể
chạm trần này, âm thầm CẮT MẤT những NGÀY CŨ NHẤT trong khoảng đang xem
(chỉ có cảnh báo trong log server, KHÔNG hiện trên giao diện) — nếu biểu
đồ "mất" vài tuần đầu so với khoảng ngày đã chọn, thử thu hẹp lại khoảng
ngày trước khi nghi ngờ lỗi dữ liệu.

### 2.6. Mã khách hàng vs Mã thẻ

1 khách hàng (CUST_ID) có thể có NHIỀU thẻ (CARD_ID) — ĐÃ xác nhận thật
(5 CARD_ID liên tiếp cùng 1 CUST_ID trong dữ liệu mẫu). Sheet "Tổng hợp"/
"Hạng - X" gộp TẤT CẢ thẻ về đúng 1 dòng/khách hàng; cột "Mã thẻ" hiển thị
đúng 1 thẻ — chọn thẻ có GIAO DỊCH GẦN NHẤT trong kỳ (lựa chọn đơn giản
nhất khi 1 khách hàng dùng nhiều thẻ trong cùng kỳ, xem
`rp-server/lib/customerProfileCore.js:aggregateByCustomer`).

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng (DSMART16 trung tâm).sql` trên `DSMART16` | DBA |
| 2 | Chạy `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng giao dịch (DSMART16 trung tâm).sql` trên `DSMART16` | DBA |
| 3 | Chạy `dwh/schema.sql` trên `HCRC_DWH` — thêm cột+index `CardId` persisted-như-không-PERSISTED (cần cho tra "ngày giao dịch đầu/cuối" nhanh — xem mục "Tối ưu lọc theo Dimensions") | DBA |
| 4 | `node etl/scripts/seedTheKhachHangSync.js` (thư mục `etl/`) — tạo job đồng bộ `the_khach_hang`. Lượt đầu quét ~1 triệu+ dòng, có thể mất vài phút | Admin etl-admin / IT-Dev |
| 5 | `node etl/scripts/seedKhachHangGiaoDichSync.js` (thư mục `etl/`) — tạo job đồng bộ Live `khach_hang_giao_dich` | Admin etl-admin / IT-Dev |
| 6 | **(Tuỳ chọn, cho dữ liệu lịch sử)** Chạy `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql` trên `DSMART16_EOM` | DBA |
| 7 | **(Tuỳ chọn, tiếp bước 6)** `node etl/scripts/seedKhachHangGiaoDichHistorySync.js` — lượt đầu quét TOÀN BỘ ~93 bảng lưu trữ, có thể mất NHIỀU GIỜ, theo dõi ở etl-admin → Đồng bộ → "Lịch sử" | Admin etl-admin / IT-Dev |
| 8 | `pm2 restart hcrc-etl` (nạp route mới `/admin/customer-tiers` nếu CHƯA restart ở bản 12.6, + 3 job mới) | IT/Dev |
| 9 | Chạy `rp-db/schema.sql` trên `HCRC_RP` nếu dựng server MỚI/CSDL CHƯA có SourceType `khachHangChanDung` trong whitelist `CK_ReportCatalog_SourceType` — BẮT BUỘC trước bước 10 | DBA |
| 10 | `node rp-server/scripts/seedKhachHangChanDungReport.js [menuCode]` (thư mục `rp-server/`) — tạo báo cáo `bc-chan-dung-khach-hang`, mặc định menu `reports-adhoc` ("Báo cáo MKT") | Admin rp-user / IT-Dev |
| 11 | `pm2 restart hcrc-rp-server` (nạp `lib/customerProfileCore.js`/`lib/customerProfileRunner.js`/`lib/customerLookup.js` + thay đổi tổng quát hoá route `/:reportId/export-sheets`) | IT/Dev |
| 12 | Vào etl-admin → "Hạng khách hàng", tạo thử ít nhất 1 hạng (nếu CHƯA tạo ở bản 12.6) | Admin etl-admin |
| 13 | Vào Hệ thống → Phân quyền (rp-user), gán quyền xem `bc-chan-dung-khach-hang` — mặc định KHÔNG ai xem được | Admin rp-user |

### 3.1. Bổ sung bản 12.12 — "Lợi nhuận trong kỳ"/"%Tỷ lệ lợi nhuận"/"Ngành hàng mua nhiều nhất"

Các bước 14-20 dưới đây CHỈ áp dụng khi triển khai bổ sung bản 12.12 (3
cột mới ở sheet "Tổng hợp"/"Hạng - X") — server ĐÃ CHẠY bước 1-13 ở trên
rồi (báo cáo đã sống) thì làm tiếp từ đây; dựng server HOÀN TOÀN MỚI thì
làm bước 1-13 xong mới làm tiếp bước 14-20 (thứ tự này KHÔNG đổi được —
bước 14/17 cần domain/measure có SẴN mới chạy lại ETL ở bước 15/18 được).

| # | Việc | Ai làm |
|---|---|---|
| 14 | Chạy LẠI `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng giao dịch (DSMART16 trung tâm).sql` trên `DSMART16` (VIEW `vw_KhachHangGiaoDich` vừa thêm measure `LoiNhuan`, bản 12.12 — `CREATE OR ALTER`, chạy lại AN TOÀN, không mất dữ liệu) | DBA |
| 15 | **(Nếu đã làm bước 6-7 ở trên, tức CÓ dữ liệu lịch sử)** Chạy LẠI `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql` trên `DSMART16_EOM` (cùng lý do — thêm `LoiNhuan`) | DBA |
| 16 | `node etl/scripts/seedKhachHangGiaoDichSync.js` (thư mục `etl/`) — chạy LẠI script CŨ (idempotent, chỉ UPDATE job đã có) để job Live đọc thêm cột `LoiNhuan` từ VIEW — **BẮT BUỘC**, không chạy lại thì cột "Lợi nhuận trong kỳ" sẽ LUÔN ra 0 cho dữ liệu đồng bộ SAU thời điểm này (ETL không tự phát hiện VIEW đổi) | Admin etl-admin / IT-Dev |
| 17 | **(Chỉ nếu đã làm bước 15)** `node etl/scripts/seedKhachHangGiaoDichHistorySync.js` — chạy LẠI, cùng lý do bước 16 nhưng cho job Lịch sử | Admin etl-admin / IT-Dev |
| 18 | Chạy `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng theo ngành hàng (DSMART16 trung tâm).sql` trên `DSMART16` — tạo VIEW MỚI `vw_KhachHangNganhHang` (cần cho cột "Ngành hàng mua nhiều nhất") | DBA |
| 19 | `node etl/scripts/seedKhachHangNganhHangSync.js` (thư mục `etl/`) — tạo job đồng bộ Live MỚI, domain `khach_hang_nganh_hang` | Admin etl-admin / IT-Dev |
| 20 | **(Tuỳ chọn, cho dữ liệu lịch sử)** Chạy `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng theo ngành hàng Lịch sử (DSMART16_EOM).sql` trên `DSMART16_EOM`, sau đó `node etl/scripts/seedKhachHangNganhHangHistorySync.js` — lượt đầu quét TOÀN BỘ ~93 bảng lưu trữ (có JOIN thêm SKU_DEF/DEPTLIST nên CHẬM HƠN bước 7/17 cùng loại), theo dõi ở etl-admin → Đồng bộ → "Lịch sử" | Admin etl-admin / IT-Dev |
| 21 | `pm2 restart hcrc-etl` (nạp 2 job mới ở bước 19/20 — thực ra scheduler tự nạp trong tối đa 60s, KHÔNG BẮT BUỘC, nhưng khuyến nghị để chắc chắn) | IT/Dev |
| 22 | `pm2 restart hcrc-rp-server` (nạp `lib/customerProfileCore.js`/`lib/customerProfileRunner.js` đã sửa — 3 cột mới ở sheet "Tổng hợp"/"Hạng - X") | IT/Dev |

**KHÔNG cần chạy lại** `rp-server/scripts/seedKhachHangChanDungReport.js`
(bước 10) — báo cáo `bc-chan-dung-khach-hang` không đổi đăng ký, chỉ đổi
cột hiển thị trong code runner.

⚠️ **CẢNH BÁO — bước 16/17 KHÔNG đủ để "Lợi nhuận trong kỳ" đúng số ngay,
ĐỌC KỸ trước khi coi bước 14-22 là xong**: 2 job đồng bộ domain
`khach_hang_giao_dich` dùng watermark tăng dần (`WHERE UpdatedAt >=
watermark`, xem `etl/lib/tableSyncEngine.js`) — bước 16/17 chỉ đổi CẤU
HÌNH job (đọc thêm measure `LoiNhuan` cho lượt quét TIẾP THEO), KHÔNG tự
quay lại lấy bù `LoiNhuan` cho các bill ĐÃ nằm sẵn trong `dwh.ReportFacts`
TRƯỚC thời điểm chạy bước 16/17 — Measures JSON của các dòng đó mãi mãi
THIẾU key `LoiNhuan`, nên "Lợi nhuận trong kỳ"/"%Tỷ lệ lợi nhuận" đọc ra
**0** cho MỌI khoảng ngày đã đồng bộ trước đó (CÙNG LỚP lỗi đã gặp thật ở
bản 9.96 khi thêm số đo mới vào 1 domain đang sống — xem
`etl/scripts/resyncDoanhThuNganhHangLichSu.js`).

| # | Việc | Ai làm |
|---|---|---|
| 23 | `node etl/scripts/resyncKhachHangGiaoDichWatermark.js` (xem trước, KHÔNG đổi gì) rồi `node etl/scripts/resyncKhachHangGiaoDichWatermark.js --confirm` (thực sự reset watermark domain `khach_hang_giao_dich` về EPOCH) để 2 job quét lại TOÀN BỘ, lấy bù `LoiNhuan` cho dữ liệu đã đồng bộ trước đó — **CHỈ chạy SAU KHI đã xong bước 16/17** (job phải đang đọc đúng `["DoanhSo","LoiNhuan"]` trước khi quét lại, không thì quét lại cũng vô ích) | Admin etl-admin / IT-Dev |

**Lưu ý khi chạy bước 23 trên production**: job "Live" quét lại nhanh
(vài phút, chỉ vài tháng gần đây); job "Lịch sử" (DSMART16_EOM) quét lại
~93 bảng `STRANS_YYYYMM`/`STRANS_EOM` CÓ THỂ MẤT VÀI GIỜ. Không mất dữ
liệu (MERGE idempotent — Doanh số/ngày giao dịch vẫn đúng như trước)
nhưng "Lợi nhuận trong kỳ" của khoảng ngày CHƯA quét lại tới sẽ tạm hiện
0 trong lúc chờ — nên chạy ngoài giờ cao điểm xem "Báo cáo chân dung
khách hàng" và báo trước cho phòng MKT nếu chạy giờ hành chính.

### 3.2. Bản 12.14 — Sửa nguồn danh tính khách hàng (CRD_INFO thay PMCRDCODE)

Áp dụng khi server ĐÃ CHẠY bước 1-13 (báo cáo đã sống, đang gặp lỗi
Tên/SĐT trống trơn mô tả ở mục 2.1) — KHÔNG áp dụng cho server dựng MỚI
(dựng mới chỉ cần chạy bước 1-13 ở trên, VIEW đã sửa đúng sẵn từ bản
12.14 rồi, không cần làm lại các bước dưới đây).

| # | Việc | Ai làm |
|---|---|---|
| 24 | Chạy LẠI `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng (DSMART16 trung tâm).sql` trên `DSMART16` (đổi nguồn `dbo.PMCRDCODE` → `dbo.CRD_INFO` — `CREATE OR ALTER`, chạy lại AN TOÀN) | DBA |
| 25 | ⚠️ **BẮT BUỘC, KHÔNG được bỏ qua** — vào etl-admin → "Đồng bộ", tìm job **"Thẻ khách hàng - Live (DSMART16)"**, bấm **"Chạy thử"** để kích hoạt đồng bộ lại NGAY | Admin etl-admin |

**Vì sao bước 25 BẮT BUỘC, không chỉ là "tuỳ chọn cho nhanh"**: job này
chạy theo cron **1 lần/tuần duy nhất** (Chủ nhật 4h20 sáng — xem
`etl/scripts/seedTheKhachHangSync.js`). Nếu CHỈ sửa VIEW ở bước 24 mà
KHÔNG bấm "Chạy thử" ở bước 25, `dwh.ReportFacts` domain `the_khach_hang`
VẪN giữ dữ liệu CŨ (lấy từ PMCRDCODE sai) cho tới tối đa 7 NGÀY sau khi
deploy — "Báo cáo chân dung khách hàng" tiếp tục hiện "(Chưa xác định)"
cho gần như toàn bộ khách hàng suốt cả tuần, giống hệt lỗi vừa sửa, dù
code/VIEW đã đúng từ lúc deploy. Bước 25 ghi đè TOÀN BỘ domain này ngay
lập tức (`ForceSinglePassExtract`, `KeepHistory=0` — job này là snapshot
danh mục, không phải dữ liệu lịch sử nhạy cảm, AN TOÀN chạy lại bất kỳ
lúc nào, không cần cảnh báo như 4 báo cáo "Doanh thu cuối ngày").

~320.000 dòng CŨ (tra theo PMCRDCODE sai) đã nằm sẵn trong
`dwh.ReportFacts` trước bản 12.14 — KHÔNG cần xoá trước khi chạy bước 25
(không gian khoá `CardId` của 2 nguồn hoàn toàn khác nhau — PMCRDCODE
dùng format `AA...`/`C3...`/`C4...`, CRD_INFO/STRANS dùng format thật
`E1...` — không đụng/ghi đè lẫn nhau, dữ liệu CŨ chỉ nằm im vô hại, không
hiện ra báo cáo vì không có bill nào CardId khớp format đó).

### 3.3. Bản 12.34 — Sheet "So sánh Thẻ/App/Vãng lai"

Áp dụng khi server ĐÃ CHẠY bước 1-13 (báo cáo đã sống) — dựng server HOÀN
TOÀN MỚI thì làm bước 1-13 xong (VIEW mục 2.2 đã đúng sẵn, không cần làm
lại bước 26-27 dưới đây) rồi làm tiếp bước 28 trở đi.

⚠️ **BƯỚC 26/27 — ĐỔI DỮ LIỆU LỊCH SỬ domain `khach_hang_giao_dich`
(CẦN RESYNC SAU ĐÓ, xem cảnh báo dưới bảng)** — KHÔNG phải 4 báo cáo
"Doanh thu cuối ngày" bị ràng buộc bởi quy định cảnh báo bắt buộc của dự
án, nhưng VẪN là thao tác sửa VIEW nguồn + reset watermark trên production
— chọn thời điểm ít người xem "Báo cáo chân dung khách hàng"/"Báo cáo MKT"
và báo trước cho phòng MKT, KHÔNG chạy tuỳ tiện giữa giờ hành chính.

| # | Việc | Ai làm |
|---|---|---|
| 26 | Chạy LẠI `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng giao dịch (DSMART16 trung tâm).sql` trên `DSMART16` (bỏ điều kiện lọc `CARD_ID IS NOT NULL` — `CREATE OR ALTER`, chạy lại AN TOÀN) | DBA |
| 27 | **(Nếu đã làm bước 6-7, tức CÓ dữ liệu lịch sử)** Chạy LẠI `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql` trên `DSMART16_EOM` (cùng lý do) | DBA |
| 28 | Chạy `deploy/VIEW BRSERV-DBTG (Loyalty_SYNC)/Thiết lập VIEW Thẻ sử dụng App (Loyalty_SYNC).sql` trên máy chủ `BRSERV-DBTG`, CSDL `Loyalty_SYNC` — tạo VIEW `vw_HCRC_TheSuDungApp` | DBA (bên quản trị `Loyalty_SYNC`) |
| 29 | Vào etl-admin → "Nguồn dữ liệu" → "Thêm" — tạo Nguồn dữ liệu MỚI tên ĐÚNG `BRSERV-DBTG - Loyalty_SYNC` (SQL Server, trỏ máy chủ `BRSERV-DBTG`, CSDL `Loyalty_SYNC`, tài khoản chỉ cần quyền `SELECT`) — đổi tên khác thì phải sửa `DATA_SOURCE_NAME` ở bước 30 cho khớp | Admin etl-admin |
| 30 | `node etl/scripts/seedTheSuDungAppSync.js` (thư mục `etl/`) — tạo job đồng bộ `the_su_dung_app` | Admin etl-admin / IT-Dev |
| 31 | `node rp-server/scripts/seedKhachHangChanDungReport.js` (thư mục `rp-server/`, KHÔNG truyền tham số — chạy LẠI script CŨ, idempotent) — cập nhật `DefinitionJson` thêm `visualizationBySheet` (biểu đồ cho sheet mới) | Admin rp-user / IT-Dev |
| 32 | `pm2 restart hcrc-etl` (nạp job mới ở bước 30 — scheduler tự nạp trong tối đa 60s, không bắt buộc nhưng khuyến nghị để chắc chắn job chạy lượt đầu sớm) | IT/Dev |
| 33 | `cd rp-server && npm install && pm2 restart hcrc-rp-server` (nạp `lib/customerProfileCore.js`/`lib/customerProfileRunner.js`/`routes/reports.js` đã sửa) | IT/Dev |
| 34 | `cd rp-user && npm install && npm run build`, deploy bản build mới (nạp `ReportsPage.jsx` — biểu đồ riêng theo sheet) | IT/Dev |
| 35 | `node etl/scripts/resyncKhachHangGiaoDichWatermark.js` (xem trước) rồi `--confirm` (thực sự reset watermark domain `khach_hang_giao_dich` về EPOCH) — quét lại TOÀN BỘ, lấy bù dữ liệu "khách vãng lai" cho lịch sử đã đồng bộ trước đó — **CHỈ chạy SAU KHI đã xong bước 26/27** | Admin etl-admin / IT-Dev |

**Cảnh báo bước 35 (giống tinh thần bước 23, mục 3.1)**: job "Live" quét
lại nhanh (vài phút); job "Lịch sử" (DSMART16_EOM, nếu có) CÓ THỂ MẤT VÀI
GIỜ quét lại ~93 bảng `STRANS_YYYYMM`/`STRANS_EOM`. KHÔNG mất dữ liệu đã
có (MERGE idempotent) — chỉ tạm THIẾU "khách vãng lai"/"Dùng App" cho
khoảng ngày lịch sử CHƯA quét lại tới trong lúc chờ (sheet "Chi tiết"/
"Tổng hợp"/"Hạng - X" KHÔNG bị ảnh hưởng gì — vẫn đọc đúng dữ liệu có thẻ
như trước, chỉ sheet "So sánh Thẻ/App/Vãng lai" tạm thiếu phần vãng lai
lịch sử).

**Nhóm "Dùng App" hiện 0 TRƯỚC khi bước 28-30 hoàn tất** — không phải lỗi,
chỉ là domain `the_su_dung_app` chưa có dữ liệu (xem mục 2.5). Có thể làm
bước 26/27/35 (VIEW giao dịch + resync) TRƯỚC, bước 28-30 (nguồn App) SAU
— không bắt buộc đúng thứ tự giữa 2 nhóm việc này, miễn trong nhóm giữ
đúng thứ tự đã ghi.

### 3.4. Bản 12.35 — Cột "Kênh" ở Chi tiết/Tổng hợp/Hạng + nhúng biểu đồ Excel

Áp dụng khi server ĐÃ CHẠY bước 1-35 (báo cáo đã sống, đã có bản 12.34) —
dựng server HOÀN TOÀN MỚI thì làm hết bước 1-35 trước rồi làm tiếp từ đây.

⚠️ **CÓ ĐỔI SCHEMA CSDL** — `dwh.CustomerTiers` thêm cột `Kenh` — PHẢI chạy
`dwh/schema.sql` TRƯỚC khi `git pull`/restart code mới (đúng thứ tự BẮT
BUỘC — sai thứ tự gây lỗi "Invalid column name 'Kenh'" ngay khi mở trang
"Hạng khách hàng"/báo cáo "Tổng hợp", giống sự cố bản 12.25 đã rút kinh
nghiệm).

| # | Việc | Ai làm |
|---|---|---|
| 36 | Chạy `dwh/schema.sql` trên `HCRC_DWH` — thêm cột `Kenh` cho `dwh.CustomerTiers` (idempotent, an toàn chạy lại) — **TRƯỚC bước 37** | DBA |
| 37 | `git pull origin main` | IT/Dev |
| 38 | `pm2 restart hcrc-rp-server` (nạp `lib/customerProfileCore.js`/`lib/customerProfileRunner.js`/`lib/exportExcel.js`/`routes/reports.js` đã sửa) | IT/Dev |
| 39 | `pm2 restart hcrc-etl` (nạp `routes/admin/customerTiers.js` đã sửa) | IT/Dev |
| 40 | `cd etl-admin && npm install && npm run build`, deploy bản build mới (trang "Hạng khách hàng" có thêm ô "Kênh" + đổi nhãn "từ"/"đến") | IT/Dev |

**KHÔNG cần** chạy lại `rp-server/scripts/seedKhachHangChanDungReport.js`
(không đổi `DefinitionJson`, chỉ đổi cột/logic trong code runner).

### 4.3. Kiểm tra bản 12.35

1. Mở sheet "Chi tiết" — phải thấy cột "Kênh" đầu tiên (sau "TT"), có ĐỦ 3
   giá trị "Dùng thẻ"/"Dùng App"/"Khách vãng lai" (nếu đã có dữ liệu App/
   vãng lai — xem mục 3.3). Dòng "Khách vãng lai" có Mã khách hàng/Mã thẻ/
   SĐT trống, Tên khách hàng = "Khách vãng lai" (KHÔNG phải "(Chưa xác
   định)" — 2 nhãn khác nhau, tránh nhầm "vãng lai thật" với "có thẻ nhưng
   chưa tra được danh tính" — xem `runCustomerProfileChiTiet()` ở
   `lib/customerProfileRunner.js`).
2. Mở sheet "Tổng hợp" — phải thấy cột "Kênh" (chỉ "Dùng App"/"Dùng thẻ",
   KHÔNG có "Khách vãng lai" ở sheet này).
3. etl-admin → "Hạng khách hàng" → "Sửa" 1 hạng bất kỳ — ô Doanh số/Số bill
   đổi nhãn "từ"/"đến" (không còn ">"/"<"), có thêm ô chọn "Kênh". Tạo thử
   1 hạng CHỈ chọn Kênh = "Dùng App" (không khai Doanh số/Số bill nào) —
   PHẢI lưu được (trước đây bắt buộc có ít nhất 1 ngưỡng).
4. Mở sheet "Hạng - `<tên hạng vừa tạo>`" trong báo cáo — MỌI dòng đều có
   cột "Kênh" = "Dùng App", không dòng nào "Dùng thẻ" lọt vào.
5. Đối chiếu dấu "=": tạo 1 hạng "Doanh số từ 3.000.000" (chỉ khai Min),
   tìm 1 khách hàng có Doanh số ĐÚNG BẰNG 3.000.000 trong kỳ đang xem —
   PHẢI xuất hiện trong sheet "Hạng" đó (không bị loại).
6. "Xuất Excel gộp tất cả sheet" báo cáo "Chân dung khách hàng" — mở file
   ra, PHẢI thấy 1 tab MỚI tên "So sánh Thẻ-App-Vãng lai - Biểu đồ" (ngay
   sau tab dữ liệu "So sánh Thẻ-App-Vãng lai") chứa 1 ảnh biểu đồ cột nhóm
   (Thẻ/App/Vãng lai theo tuần) — 4 sheet còn lại (Chi tiết/Tổng hợp/
   Hạng-X) KHÔNG có tab biểu đồ nào thêm (không đổi gì).

### 3.5. Bản 12.51 — Hạng Kênh="Khách vãng lai"

Áp dụng khi server ĐÃ CHẠY bước 1-40 (báo cáo đã sống, đã có bản 12.35) —
dựng server HOÀN TOÀN MỚI thì làm hết bước 1-40 trước rồi làm tiếp từ đây.

⚠️ **CÓ ĐỔI SCHEMA CSDL** — `dwh.CustomerTiers.Kenh` mở rộng CHECK
constraint thêm `'VangLai'` — PHẢI chạy `dwh/schema.sql` TRƯỚC khi `git
pull`/restart code mới (đúng thứ tự BẮT BUỘC — sai thứ tự khiến admin tạo
Hạng Kênh="Khách vãng lai" bị lỗi CHECK constraint, giống sự cố bản 12.25
đã rút kinh nghiệm).

| # | Việc | Ai làm |
|---|---|---|
| 41 | Chạy `dwh/schema.sql` trên `HCRC_DWH` — mở rộng CHECK constraint `CK_CustomerTiers_Kenh` thêm `'VangLai'` (idempotent, an toàn chạy lại) — **TRƯỚC bước 42** | DBA |
| 42 | `git pull origin main` | IT/Dev |
| 43 | `pm2 restart hcrc-rp-server` (nạp `lib/customerProfileRunner.js` đã sửa — thêm nhánh `runCustomerProfileVangLaiTier()`) | IT/Dev |
| 44 | `pm2 restart hcrc-etl` (nạp `routes/admin/customerTiers.js` đã sửa — chấp nhận `kenh='VangLai'`) | IT/Dev |
| 45 | `cd etl-admin && npm install && npm run build`, deploy bản build mới (trang "Hạng khách hàng" có thêm lựa chọn Kênh "Khách vãng lai", tự khoá 2 ô "Số bill" khi chọn) | IT/Dev |

**KHÔNG cần** chạy lại `rp-server/scripts/seedKhachHangChanDungReport.js`
(không đổi `DefinitionJson` — sheet "Hạng - X" vốn đã ĐỘNG theo
`dwh.CustomerTiers`, xem mục 2.4). **KHÔNG cần** chạy script resync/ETL
nào — nguồn dữ liệu VẪN domain `khach_hang_giao_dich` đã đồng bộ sẵn, chỉ
đổi CÁCH ĐỌC ở tầng ứng dụng (xem mục 2.4.1).

#### Kiểm tra bản 12.51

1. etl-admin → "Hạng khách hàng" → "+ Thêm hạng mới" — chọn Kênh = "Khách
   vãng lai (không có mã thẻ)" — 2 ô "Số bill từ/đến" PHẢI tự khoá xám +
   hiện ghi chú giải thích ngay dưới. Khai Doanh số từ (vd 500.000), Lưu
   — PHẢI tạo được.
2. Mở báo cáo "Chân dung khách hàng" (menu "Báo cáo MKT") — chọn sheet
   "Hạng - `<tên hạng vừa tạo>`" — MỌI dòng PHẢI có đúng cột TT/Siêu thị/
   Ngày giao dịch/Số chứng từ/Doanh số/Lợi nhuận (KHÔNG có cột Mã khách
   hàng/Mã thẻ/Tên khách hàng/SĐT), mỗi dòng Doanh số PHẢI ≥ ngưỡng đã
   khai ở bước 1.
3. Tiêu đề sheet PHẢI ghi rõ "Kênh: Khách vãng lai" (và KHÔNG ghi "Số
   bill ..." dù lỡ có giá trị cũ trong CSDL).
4. Sửa lại hạng đó, đổi Kênh sang "Dùng App"/"Chỉ dùng thẻ"/"không giới
   hạn" — sheet "Hạng - X" PHẢI trở lại ĐÚNG cấu trúc cột cũ (gộp theo
   khách hàng, có Mã khách hàng/Tên khách hàng...) — xác nhận 2 nhánh
   không lẫn lộn nhau.

## 4. Cách kiểm tra sau khi triển khai xong

Mở "Báo cáo chân dung khách hàng" (menu "Báo cáo MKT") — sheet "Chi tiết"
phải ra đúng số dòng/khách hàng/doanh số khớp đối chiếu thử với
`SELECT COUNT(*), SUM(DoanhSo) FROM dbo.vw_KhachHangGiaoDich WHERE TranDate BETWEEN ... AND ...`
chạy trực tiếp trên DSMART16 cho cùng khoảng ngày.

Sheet "Tổng hợp" — chọn 1 khách hàng bất kỳ, đối chiếu "Ngày giao dịch
đầu tiên" với lần mua ĐẦU TIÊN thật của khách đó (không phụ thuộc khoảng
ngày đang lọc).

Tạo 1 "Hạng khách hàng" thử với ngưỡng RÕ RÀNG (vd "Doanh số > 10 triệu")
— mở sheet "Hạng - X" tương ứng, xác nhận MỌI dòng đều có Doanh số > 10
triệu, KHÔNG khách hàng nào ngoài ngưỡng lọt vào.

**Phân quyền theo siêu thị** — đăng nhập bằng tài khoản đã giới hạn
"Phạm vi dữ liệu" (`app.UserStoreAccess`) — mở báo cáo này (cả 3 loại
sheet) CHỈ thấy đúng khách hàng có giao dịch ở các siêu thị được phép,
giống hệt cơ chế đã áp dụng cho báo cáo Voucher thu hồi.

### 4.1. Kiểm tra bổ sung bản 12.12 (3 cột mới ở sheet "Tổng hợp"/"Hạng - X")

**"Lợi nhuận trong kỳ"/"%Tỷ lệ lợi nhuận"** — chọn 1 khách hàng bất kỳ ở
sheet "Tổng hợp", đối chiếu cột "Lợi nhuận trong kỳ" với:
```sql
SELECT SUM(LoiNhuan) FROM dbo.vw_KhachHangGiaoDich
WHERE CardId = '<mã thẻ của khách đó>' AND TranDate BETWEEN ... AND ...
```
chạy trực tiếp trên DSMART16 cho cùng khoảng ngày (nếu khách có giao dịch
NGOÀI phạm vi Live — vd hơn 40 ngày trước — và server CHƯA chạy bước 15/17
ở mục 3.1 thì đối chiếu tạm trên `vw_KhachHangGiaoDich` thường sẽ ra số
khác do thiếu dữ liệu lịch sử, không phải lỗi code). "%Tỷ lệ lợi nhuận"
phải bằng đúng Lợi nhuận/Doanh số (vd Lợi nhuận 2 triệu, Doanh số 10
triệu → 20%) và là số HỢP LÝ (thường dưới 100%, có thể âm nếu khách trả
hàng nhiều hơn mua trong kỳ — không phải lỗi).

**"Ngành hàng mua nhiều nhất"** — chọn 1 khách hàng có giao dịch RÕ RÀNG
nghiêng về 1 ngành hàng cụ thể (vd hỏi admin biết trước 1 khách hay mua
"Thực phẩm"), đối chiếu bằng:
```sql
SELECT TenNganhHang, SUM(DoanhSo) AS Tong
FROM dbo.vw_KhachHangNganhHang
WHERE CardId = '<mã thẻ>' AND TranDate BETWEEN ... AND ...
GROUP BY TenNganhHang ORDER BY Tong DESC;
```
dòng ĐẦU TIÊN (Tong cao nhất) phải khớp đúng tên ngành hàng hiện trong
báo cáo. Nếu kết quả trống (NULL) — kiểm tra lại đã làm bước 18-19 (mục
3.1) và job `khach_hang_nganh_hang` đã chạy ít nhất 1 lần chưa.

**Phân quyền theo siêu thị cho cột "Ngành hàng mua nhiều nhất"** — đăng
nhập tài khoản bị giới hạn 1 vài siêu thị, chọn 1 khách hàng có giao dịch
ở CẢ siêu thị được phép VÀ siêu thị KHÔNG được phép — "Ngành hàng mua
nhiều nhất" hiển thị PHẢI chỉ tính trên doanh số ở (các) siêu thị được
phép (đối chiếu lại câu SQL trên nhưng thêm `AND StkId IN (...)` đúng
phạm vi siêu thị được phép) — nếu ngành hàng đổi khác khi so với tài
khoản admin xem KHÔNG giới hạn phạm vi, đúng là lỗi rò rỉ dữ liệu
(`lib/customerProfileCore.js:loadDeptSalesByCardId` phải lọc đúng
`storeScopeStkIds`, giống 2 lỗi đã phát hiện/sửa trước đó ở
`loadCardTenure`/`loadVoucherUsageByCustId`).

### 4.2. Kiểm tra bản 12.34 (sheet "So sánh Thẻ/App/Vãng lai")

1. Mở báo cáo "Chân dung khách hàng" → ô "Chọn sheet" → chọn
   "So sánh Thẻ/App/Vãng lai" — mặc định hiện BIỂU ĐỒ ĐƯỜNG (3 nhóm theo
   tuần), nút "📋 Xem bảng chi tiết" chuyển qua xem dạng bảng (có dòng
   "Tổng" cuối bảng) — bấm lại thấy nút đổi thành "📊 Xem biểu đồ".
2. Quay về sheet "Chi tiết"/"Tổng hợp"/"Hạng - X" — **KHÔNG** còn thấy nút
   "Xem biểu đồ"/"Xem bảng chi tiết" nào (3 sheet này không khai biểu đồ
   riêng) — nếu vẫn thấy nút đó, kiểm tra lại `activeVisualization` ở
   `rp-user/src/modules/reports/ReportsPage.jsx` có đang lấy nhầm
   `definition.visualization` chung thay vì tra theo `filterValues.sheet`.
3. Đối chiếu "Doanh số - Khách vãng lai" của 1 tuần bất kỳ với:
   ```sql
   SELECT SUM(DoanhSo) FROM dbo.vw_KhachHangGiaoDich
   WHERE CardId IS NULL AND TranDate BETWEEN '<Thứ 2>' AND '<Chủ nhật>';
   ```
   chạy trực tiếp trên DSMART16 — **nếu ra 0 dù chắc chắn có khách vãng
   lai thật trong tuần đó**, kiểm tra lại đã chạy bước 26 (bỏ lọc
   `CARD_ID IS NOT NULL`) VÀ bước 35 (resync lịch sử) ở mục 3.3 chưa — số
   liệu GẦN ĐÂY (trong watermark Live, thường vài chục ngày) tự đúng ngay
   sau bước 26 không cần chờ resync, chỉ dữ liệu LỊCH SỬ mới cần đợi bước
   35 quét lại.
4. Đối chiếu "Doanh số - Dùng App" với:
   ```sql
   SELECT SUM(g.DoanhSo)
   FROM dbo.vw_KhachHangGiaoDich g
   JOIN Loyalty_SYNC.dbo.vw_HCRC_TheSuDungApp a ON a.CardId = g.CardId
   WHERE a.DaSuDungApp = N'Có' AND g.TranDate BETWEEN '<Thứ 2>' AND '<Chủ nhật>';
   ```
   (chạy trên DSMART16, có quyền truy vấn chéo `Loyalty_SYNC` — nếu 2 CSDL
   khác máy chủ, chạy 2 câu riêng rồi so thủ công theo danh sách CardId).
   Nếu nhóm "Dùng App" LUÔN ra 0 dù chắc chắn có khách đã đăng ký app —
   kiểm tra đã làm xong bước 28-30 (mục 3.3) chưa, và domain
   `the_su_dung_app` đã có dữ liệu chưa (etl-admin → Dashboard → tìm job
   "Thẻ sử dụng App - Live (Loyalty_SYNC)", cột "Đồng bộ gần nhất" phải có
   giá trị, không phải "Chưa chạy lần nào").
5. "Số khách hàng - Dùng thẻ"/"Dùng App" ở dòng "Tổng" — đối chiếu KHÔNG
   bằng tổng cộng dồn "Số khách hàng" của từng tuần (1 khách mua nhiều
   tuần chỉ tính 1 lần ở dòng Tổng, xem mục 2.5) — nếu thấy dòng Tổng BẰNG
   ĐÚNG tổng cộng các tuần dù rõ ràng có khách mua >1 tuần, đúng là lỗi (xem
   `runCustomerProfileSoSanh()` ở `lib/customerProfileRunner.js`).

## Bản 12.46 — Bộ lọc "So sánh tuỳ chỉnh" (theo yêu cầu người dùng)

CHỈ áp dụng cho sheet "Tổng hợp"/"Hạng - X" (đang có sẵn cột "Doanh số kỳ
trước"/"%Tăng giảm" cố định — khoảng NGAY TRƯỚC, cùng số ngày) — KHÔNG áp
dụng cho sheet "Chi tiết" (phẳng, không có khái niệm so sánh kỳ) hay "So
sánh Thẻ/App/Vãng lai" (biểu đồ xu hướng theo tuần). Thêm 1 bộ lọc TUỲ
CHỌN "So sánh tuỳ chỉnh (tuỳ chọn — để trống dùng mặc định)" — KHÔNG chọn
thì chạy ĐÚNG như trước. CÓ chọn (điền khoảng ngày tự do) → tự thêm 2 cột
mới "Doanh số kỳ so sánh"/"% so kỳ so sánh" ĐẶT CẠNH cột "Doanh số kỳ
trước" đã có, tô màu xanh đậm hơn 1 chút, và thêm dòng giải thích vào
periodLabel (ở sheet "Hạng - X", nối SAU phần tiêu chí xếp hạng — xem
`formatTierCriteria()`, giữ nguyên `displayTitle` tĩnh, bản 12.45). Lưu ý:
bộ lọc này dùng CHUNG 1 mảng `filters` cho cả 4 sheet (không có cơ chế
filter riêng theo sheet) — vẫn hiện trên sheet "Chi tiết"/"So sánh" nhưng
KHÔNG có tác dụng gì ở 2 sheet đó. Hạ tầng dùng chung ở
`rp-server/lib/customComparisonHelper.js` (áp dụng đồng thời cho 8 báo
cáo khác có so sánh kỳ cố định — xem VERSION.md bản 12.46).

## Bản 12.47 — Cảnh báo khi đạt trần an toàn 100.000 dòng (theo yêu cầu
người dùng, "Hướng 1" trong 2 hướng đã trình bày)

Hàm `loadTransactionsInRange()` (dùng CHUNG cho CẢ 4 sheet) có trần cứng
`SAFETY_CAP = 100000` dòng giao dịch/bill mỗi lần tải (`TOP (100000) ...
ORDER BY EventDate DESC`) — nếu khoảng ngày đã chọn có NHIỀU HƠN 100.000
bill, dữ liệu các NGÀY CŨ NHẤT trong khoảng sẽ bị cắt mất (vì sắp xếp mới
nhất trước). TRƯỚC bản này, việc này CHỈ ghi `console.warn()` phía server
— người xem báo cáo KHÔNG BIẾT, dễ hiểu nhầm số liệu đã đủ. Từ bản 12.47,
khi chạm trần, cả 4 sheet tự nối THÊM 1 dòng cảnh báo rõ ràng vào
`periodLabel` (y hệt cơ chế `appendCustomComparisonNote()` ở bản 12.46) —
hiện ra ở CẢ web (dòng gợi ý dưới tiêu đề) VÀ Excel/PDF (nối vào tiêu đề
tài liệu xuất ra), vì khác với cảnh báo phân trang web-only của
`applyDisplayCap()`, dữ liệu Excel/PDF ở trường hợp này CŨNG bị thiếu như
trên web (không có "xuất Excel để xem đủ"). KHÔNG đổi số liệu nào — chỉ
làm rõ rủi ro đã có SẴN từ trước, để người xem tự thu hẹp "Khoảng ngày báo
cáo" khi cần số liệu chính xác cho khoảng rộng.

Xem `appendSafetyCapWarning()`/cờ `__safetyCapHit` ở
`rp-server/lib/customerProfileCore.js`.

**"Hướng 2" — sửa tận gốc bằng cách cộng dồn NGAY TRONG SQL** — ĐÃ LÀM
NGAY trong CÙNG bản này cho sheet "Tổng hợp"/"Hạng-X" (qua
`loadCustomerSummary()`): thay `loadTransactionsInRange()` (kéo về từng
BILL thô) bằng `loadCardStoreAggregatesInRange()` MỚI — cộng dồn SẴN
theo `(CardId, StkId)` ngay trong SQL (`COUNT`/`SUM`/`MAX` ở SQL Server)
trước khi trả về Node.js. Số dòng trả về = số cặp (khách hàng, siêu thị)
THỰC SỰ xuất hiện trong kỳ — rất nhỏ so với số bill (1 khách mua hàng
ngày ở 1 siêu thị cả tháng co lại thành ĐÚNG 1 dòng) — trần 100.000 gần
như không bao giờ chạm tới nữa dù chọn khoảng ngày rất rộng. Vẫn GIỮ
trần + cảnh báo (Hướng 1) làm lớp phòng thủ cuối, không loại bỏ hẳn.

**CHƯA áp dụng được cho sheet "Chi tiết"** (cần liệt kê TỪNG BILL, không
thể gộp mà vẫn giữ đúng ý nghĩa sheet) và **"So sánh Thẻ/App/Vãng lai"**
(gộp theo TUẦN tính ở Node.js, cần 1 cách gộp SQL khác — theo
`(CardId, Ngày)` kết hợp lọc `StkId` — chưa đủ tự tin thiết kế đúng mà
không kiểm tra được trên SQL Server thật trong phiên làm việc này) — 2
sheet đó VẪN dùng `loadTransactionsInRange()` như cũ, vẫn chỉ có cảnh
báo của Hướng 1.
