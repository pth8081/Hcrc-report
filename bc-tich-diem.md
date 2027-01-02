# Báo cáo `bc-tich-diem`: "Chương trình tặng voucher - tích điểm khách hàng"

Tài liệu riêng cho báo cáo này (bản 15.0, người dùng yêu cầu 25/12/2026). Menu "Báo cáo MKT". Tên cũ: "Báo cáo các chương trình tích điểm", đổi ở bản 17.0.

> **Bản 15.0 mới TÍNH THỬ: tính điểm và lên báo cáo, CHƯA ghi điểm nào vào DSMART.** Ghi điểm thật là bước sau, khi đã kiểm tra xong cách DSMART cập nhật số dư.

## 1. Báo cáo này làm gì

Phòng MKT khai chương trình ở trang ETL **"Chương trình tích điểm"**: thời gian, siêu thị, và phần khách được tặng theo giá trị bill. Có 2 **hình thức tặng**: **tích điểm theo %** (mục 1.2, 1.3) hoặc **tặng voucher theo mệnh giá** (mục 1.12, bản 15.9; phát voucher ở quầy và đối soát: mục 1.13, bản 17.0). Hệ thống đọc từng bill bán lẻ, tính điểm khách
được hưởng, trừ điểm khi khách trả hàng, và gửi email hằng ngày cho người quản lý chương trình.

**Chọn khoảng ngày trước ngày bắt đầu chương trình** (ví dụ tháng 1 năm nay): báo cáo hiện số **ước tính**, áp điều kiện của chương trình vào bill cũ. Xem mục 1.8.

**Báo cáo trống thì xem theo thứ tự:**
1. Dòng nhắc phía trên bảng: báo cáo ghi rõ khoảng ngày nằm ngoài chương trình, hay kho dữ liệu thiếu bill.
2. Chương trình đã mở chưa: mở lúc **5h sáng** ngày bắt đầu.
3. Job đồng bộ có đang tắt không, xem đầu trang "Chương trình tích điểm".
4. Tài khoản có được cấp siêu thị đó không (quy tắc A12).

### 1.1. Bill nào được tính

- **Chỉ tính bill bán lẻ** (mã 221; trả hàng bán lẻ là mã 222), người dùng chốt 25/12/2026. Bill bán buôn (211, 232, trả buôn 212) không bao giờ được tích.
- **Tích điểm**: bill phải **có quẹt thẻ** và đã có trong sổ điểm của DSMART (`CRDTRANS`).
- **Tặng voucher** (bản 17.0, người dùng chốt 30/12/2026): **mọi bill bán lẻ, kể cả khách không có thẻ**. Riêng chương trình theo danh sách thẻ thì vẫn chỉ tính các thẻ đó. Giá trị bill không quẹt thẻ = tổng `AMOUNT + SURPLUS + VAT_AMT` của các dòng hàng chưa huỷ (`STRANS`), cùng công thức với "Báo cáo chân dung khách hàng"; bill có thẻ lấy `CRDTRANS.AMOUNT`.
- Chương trình **theo danh sách thẻ** thì chỉ thẻ trong danh sách được tính, thẻ khác không có trong báo cáo. Mục 1.10.
- Siêu thị thuộc phạm vi của chương trình: tất cả Mart và Mini Mart, chỉ Mart, chỉ Mini Mart, hoặc chọn từng siêu thị. **Không tính Kho** (A1). Mã kho chưa khai ở "Ánh xạ Điểm - STK_ID" thì không tính.
- Giờ mua từ **05:00 ngày bắt đầu** đến **24:00 ngày kết thúc**, hoặc đến phút bấm "Kết thúc chương trình". Bill trước 5h sáng ngày bắt đầu không tính.

### 1.2. Cách tính điểm

- **Tính và ghi theo từng bill, không cộng gộp** (người dùng chốt 25/12/2026). Khách mua nhiều bill trong ngày thì mỗi bill xét điều kiện riêng, 1 dòng riêng: mức tối thiểu 500.000 thì 2 bill 300.000 đều không đạt.
  Khi làm bước ghi vào DSMART cũng phải ghi mỗi bill 1 dòng riêng, kèm số bill gốc, mỗi bill 1 lần.
- **Giá trị bill** = `CRDTRANS.AMOUNT`: số khách trả, gồm VAT, sau khuyến mại. Đây cũng là số DSMART dùng để tự tích 1%.
- Mỗi chương trình có 1 đến 10 điều kiện: "bill từ X đến dưới Y được hưởng p%" hoặc "bill từ X trở lên được hưởng p%". Bill **bằng đúng X thì đạt**, bằng đúng Y thì **không** thuộc điều kiện đó.
  Các khoảng tiền không được chồng nhau, nên mỗi bill chỉ hưởng 1 điều kiện. Bill không đạt điều kiện nào thì không có trong báo cáo.
- **% khai ở điều kiện là TỔNG khách được hưởng, đã GỒM phần DSMART tự tích** (người dùng chốt 25/12/2026). Ô **"% DSMART đang tự tích"** (q%) **mặc định để trống từ bản 15.4**, hệ thống tự nhận theo từng bill; các số dưới đây là khi có nhập q.
  Khai 5%, DSMART 1% thì chương trình chỉ cộng 4%. 1 điểm = 1 đồng.
  - **Chương trình cộng thêm** = giá trị bill x (p% - q%), **làm tròn xuống**.
  - **Trong đó DSMART tự tích** = `CRDTRANS.RFN_AMT` của đúng bill đó (số thật trên DSMART).
  - **Điểm khách được hưởng** = DSMART tự tích + Chương trình cộng thêm. Có thể lệch vài điểm so với giá trị bill x p% vì mỗi bên tự làm tròn.
  - p phải lớn hơn q, trang không cho lưu nếu không.
- **Để trống ô "% DSMART đang tự tích"** (nên dùng, người dùng chốt 25/12/2026): hệ thống lấy đúng số DSMART đã tích ở từng bill và cộng cho đủ p%: cộng thêm = giá trị bill x p% - `RFN_AMT`, không bao giờ âm.
  Nhờ vậy thẻ DSMART tích 1% và thẻ 2% đều được đúng p%, không phải khai thẻ nào bao nhiêu %. Khai 5%:

  | Thẻ | Để trống ô | Nhập 1 vào ô |
  |---|---|---|
  | DSMART tích 1% | 1% + 4% = 5% | 1% + 4% = 5% |
  | DSMART tích 2% | 2% + 3% = 5% | 2% + 4% = **6%** |
- **Khai sai % DSMART**: "Tính thử" và báo cáo hiện % DSMART thực tế đang tích, lệch từ 0,05% trở lên thì cảnh báo.
- **Điểm tối đa 1 bill** (không bắt buộc): tính trên tổng khách được hưởng, gồm cả phần DSMART. Vượt mức thì chương trình chỉ cộng thêm = mức tối đa - giá trị bill x q%, không âm. Để trống = không giới hạn.
  DSMART tự tích đã vượt mức thì chương trình không cộng gì, khách vẫn giữ phần của DSMART.
- **1 bill thuộc 2 chương trình tích điểm cùng lúc**: chỉ tính chương trình có mức khách được hưởng (giá trị bill x p%, không quá điểm tối đa) cao hơn; bằng nhau thì chương trình tạo trước.
  Chương trình tặng voucher xét riêng, bill được hưởng cả điểm lẫn voucher (mục 1.12).

Ví dụ: DSMART 1%, điều kiện 1 từ 500.000 đến dưới 1.000.000 được 3%, điều kiện 2 từ 1.000.000 trở lên được 5%.

| Bill | Điểm khách được hưởng | DSMART tự tích | Chương trình cộng thêm |
|---|---|---|---|
| 499.999 | không có trong báo cáo | 5.000 | 0 |
| 650.000 | 19.500 | 6.500 | 13.000 |
| 1.000.000 | 50.000 | 10.000 | 40.000 |
| 1.200.000 | 60.000 | 12.000 | 48.000 |

### 1.3. Trả hàng và huỷ bill

- Bill trả hàng (mã 222) ghi số bill gốc ở `TRANSHDR.REF`. Bill gốc có được tích trong chương trình thì trừ điểm.
- **Chương trình chỉ trừ lại phần chính nó đã cộng** (4% trong ví dụ), theo tỷ lệ tiền trả lại trên bill gốc. Phần 1% của DSMART do DSMART tự trừ trên bill trả. Trả nhiều lần thì trừ dần, trả hết thì trừ hết, đúng từng điểm.
  Ví dụ bill 1.200.000 được cộng thêm 48.000. Khách trả 300.000 (1/4) thì chương trình trừ 12.000, DSMART tự trừ 3.000.
- Chỉ trừ khi khách trả **trong số ngày cho trả hàng, tính từ ngày mua**. Mặc định **7 ngày**, khai được từ 0 đến 60 cho từng chương trình.
- Bill gốc bị huỷ (`TRANSHDR.STATUS = 'D'`, hoặc không còn trong sổ điểm của DSMART) thì trừ hết phần còn lại, không phụ thuộc số ngày (quy tắc A11). Ngày trừ là ngày hệ thống thấy bill bị huỷ.
- Khách đã tiêu hết điểm thì vẫn trừ, số dư thẻ có thể âm (người dùng chốt 25/12/2026).
- Bill gốc không đạt điều kiện thì bill trả của nó không có trong báo cáo.
- Bill tháng này không còn trong sổ điểm của DSMART thì coi là bị huỷ. **Bill tháng trước không còn thì không coi là huỷ**, vì DSMART16 chỉ giữ tháng này.
- Nhiều bill cùng lúc biến khỏi sổ điểm (hơn 20 bill và hơn 5% số bill của các ngày đang đọc) là dấu hiệu DSMART dọn dữ liệu: hệ thống **giữ nguyên điểm**, chỉ ghi cảnh báo vào "Log".
- Khách trả hàng mà không quẹt thẻ thì bill trả không nằm trong sổ điểm của DSMART, nên chưa trừ được. Cần kiểm tra trước khi ghi điểm thật vào DSMART.

### 1.4. Mở, đóng và job đồng bộ

| Việc | Hệ thống làm gì |
|---|---|
| 05:00 ngày bắt đầu | Tự mở chương trình và **tự bật job** "Tích điểm theo chương trình" |
| Đang chạy | Job chạy 5 phút 1 lần |
| 24:00 ngày kết thúc | Tự đóng. Bill mua sau giờ này không được tích |
| 2 ngày sau khi đóng | Bill mua **trước giờ đóng** nhưng về máy chủ trung tâm chậm vẫn được tích. Sau đó chốt, không thêm bill nào nữa |
| Sau khi đóng, trong số ngày cho trả hàng | Job chỉ kiểm tra bill trả, bill huỷ của các bill đã tích và trừ điểm. Không cộng điểm cho ai |
| Hết số ngày đó, thêm 2 ngày đợi bill trả về chậm, không còn chương trình nào khác | **Tự tắt job** |
| Bấm "Kết thúc chương trình" | Đóng ngay phút đó, không mở lại được. Bill trả vẫn trừ như trên |
| Bấm "Tạm dừng" | Bill mới chưa tính. Bấm "Chạy tiếp" thì tính bù cả bill trong lúc tạm dừng, trừ bill của tháng trước. Để tạm dừng tới lúc chương trình đóng thì các bill đó không được tích |
| Tắt job ở trang "Đồng bộ" | Dừng hẳn mọi việc, kể cả trừ điểm bill trả. Hệ thống không tự bật lại, trừ khi có chương trình khác tới giờ mở. Bật lại thì tính bù |

Sửa điều kiện, % DSMART, siêu thị, điểm tối đa khi chương trình đang chạy: mọi bill từ đầu chương trình được tính lại. Không sửa được khi chương trình bắt đầu từ tháng trước, vì DSMART16 chỉ giữ bill tháng này.
Chương trình đã đóng chỉ sửa được tên, email và khung "Phát voucher ở quầy thu ngân" (mục 1.13).
Xoá 1 chương trình thì bill của nó được xét lại cho các chương trình khác đang chạy cùng lúc.
Khoá 1 siêu thị ở trang "Ánh xạ Điểm - STK_ID": điểm đã tích vẫn giữ, bill mới không tính.

### 1.5. Các sheet và cột

Ô lọc: Chương trình (bắt buộc), Khoảng ngày (bỏ trống = cả chương trình; chọn ngày trước khi chương trình bắt đầu = ước tính, mục 1.8), Siêu thị, Mã thẻ (gõ đúng cả mã), Trạng thái, Tình trạng phát voucher (chỉ dùng cho chương trình voucher, mục 1.13), Chọn sheet. Có nút xuất gộp ra Excel và PDF: 4 sheet với chương trình tích điểm, 7 sheet với chương trình voucher.

**Chi tiết theo bill**: mỗi dòng 1 bill mua hoặc 1 lần trừ. **Dòng đỏ = bill trả hoặc huỷ.**

| Cột | Ý nghĩa |
|---|---|
| Ngày, Giờ | Lúc khách mua; dòng trả hàng là lúc trả |
| Mã điểm, Siêu thị | Nơi phát sinh bill đó. Trả hàng ở siêu thị khác thì hiện siêu thị nhận trả |
| Số bill, Bill gốc | Dòng trả hàng có số bill gốc |
| Mã thẻ, Khách hàng | Tên lấy từ danh mục thẻ, đồng bộ hàng tuần; thẻ mới có thể hiện "(Chưa xác định)" |
| Bill thứ mấy trong ngày | 1, 2, 3... theo giờ mua của từng thẻ, chỉ đếm bill đạt điều kiện của chương trình đang xem, kể cả bill sau đó bị trả hoặc huỷ. Lọc siêu thị hay trạng thái thì số này không đổi. Trống ở dòng trả, huỷ |
| Giá trị bill | Âm ở dòng trả, huỷ |
| Điều kiện, % khách được hưởng | Điều kiện mà bill gốc đạt và % đã khai, gồm phần DSMART. Thẻ có % riêng thì ghi "% riêng của thẻ" |
| % DSMART đang tích | % DSMART thật sự đã tích ở đúng bill đó = DSMART tự tích / Giá trị bill |
| % chương trình cộng | % khách được hưởng - % DSMART (số đã khai, hoặc số thật của bill nếu để trống ô khai). Bill chạm điểm tối đa thì điểm cộng thật thấp hơn % này |
| Điểm khách tiêu | Số điểm khách dùng để trả tiền ở chính bill đó. Âm ở dòng trả hàng: số điểm được hoàn |
| Điểm trước khi tích, Điểm sau khi tích | Số dư thẻ ngay trước và ngay sau khi tích điểm của bill. Mục 1.9 |
| Điểm khách được hưởng, Trong đó DSMART tự tích, Chương trình cộng thêm | Mục 1.2. Âm ở dòng trả, huỷ |
| Trạng thái | Đã tích; Trả lại 1 phần; Đã huỷ cả bill (trả hết hoặc bị huỷ) |
| Ghi vào DSMART | Bản này luôn là "Chưa ghi (tính thử)" |

**Theo khách hàng** (mỗi dòng 1 thẻ, nhiều điểm xếp trước) và **Theo siêu thị**: Số bill đạt = số bill được tích; Số bill trả, huỷ = số dòng trừ; Giá trị mua, Giá trị trả lại; Điểm tích, Điểm trừ;
**Điểm còn lại = Điểm tích + Điểm trừ** (điểm trừ là số âm); Trong đó chương trình cộng thêm.

**Chương trình**: các điều kiện đã khai, % DSMART khai và thực tế, trạng thái, lần tính gần nhất, email gần nhất.

**Số liệu cập nhật đến (bản 16.7)**: trên tiêu đề mọi sheet, là giờ job tính điểm bắt đầu đọc bill ở lượt gần nhất. Bill sau giờ đó chưa có. Chương trình đang chạy mà quá 24 giờ chưa tính thì có câu cảnh báo.
Xem ước tính ngày cũ thì là giờ lấy bill của khách về kho dữ liệu.

### 1.6. Email

- **7h30 sáng** mỗi ngày gửi số liệu ngày hôm trước tới email đã khai, kèm file Excel đủ các sheet. Có mã thẻ và tên khách, không có số điện thoại đầy đủ. Chương trình tặng voucher: thư là kết quả đối soát phát voucher, mục 1.13.
- Sáng hôm sau ngày đóng: tiêu đề "Chương trình đã đóng", kèm số luỹ kế cả chương trình.
- Sau khi đóng: chỉ gửi ngày nào có bill trả hoặc huỷ; chương trình voucher thì thêm ngày nào có phát voucher hoặc có vấn đề, tới hết thời gian khách được nhận.
- Email gửi số của **cả chương trình** tới đúng địa chỉ đã khai, không theo quyền siêu thị của người nhận (quy tắc A12 áp dụng cho báo cáo trên web và file xuất). Chỉ khai email người được xem toàn bộ.
- Job tính điểm chưa chạy sau nửa đêm thì đợi tới 9h, sau 9h vẫn gửi kèm câu nhắc. Gửi lỗi thì thử lại tối đa 3 lần, cách nhau 10 phút. Kết quả gửi gần nhất hiện ở sheet "Chương trình".

### 1.7. Tính thử, dự phóng điểm phải trả (bản 15.1)

Ở trang ETL "Chương trình tích điểm", cuối khung khai báo. Chọn **dải ngày lấy bill** (tối đa 366 ngày, tới hôm nay), hệ thống áp điều kiện đang khai vào bill thật của dải ngày đó. Không cần lưu chương trình, không ghi gì.

- **Bill lấy ở đâu:** bill tháng này đọc trên DSMART16. Bill các tháng cũ đọc trong kho dữ liệu (domain `khach_hang_giao_dich`, cùng nguồn với "Báo cáo chân dung khách hàng"), giá trị bill gồm VAT.
- Chỉ bill bán lẻ, ở các siêu thị áp dụng. Chương trình tích điểm và chương trình theo danh sách thẻ: chỉ bill có quẹt thẻ. Chương trình tặng voucher cho tất cả khách: mọi bill, không tính Kho và bill đã huỷ. Tính cả ngày, không cắt mốc 5h sáng.
- **Tháng cũ không còn số điểm DSMART của từng bill**, nên phần DSMART = giá trị bill x % DSMART đã khai; để trống ô đó thì lấy 1%.
- **Trừ lại khi khách trả hàng (ước tính)** = chương trình cộng thêm x (giá trị bill trả / giá trị bill mua) của các bill có thẻ trong dải ngày. Không xét ô "Cho trả hàng trong bao nhiêu ngày".
- **Trung bình 1 ngày** = (cộng thêm - trừ lại) / số ngày **có số liệu**.
- **Dự phóng cho chương trình** = trung bình 1 ngày x số ngày từ "Từ ngày" đến "Đến ngày" đang khai. Đây là phần chương trình phải trả, chưa gồm 1% DSMART tự tích, chưa tính việc khách mua nhiều hơn vì có chương trình.
- Báo **"Không có số liệu ... ngày"**: kho dữ liệu chưa có bill của các ngày đó. Nhờ IT kiểm tra 2 job "Khách hàng giao dịch" (Live và Lịch sử) ở trang "Đồng bộ".

Vì sao 2 dải ngày giống nhau có thể lệch vài điểm giữa tháng này và tháng cũ: bill trả, bill sửa về kho dữ liệu chậm hơn DSMART vài phút tới 1 ngày.

### 1.8. Xem ước tính theo ngày quá khứ trên báo cáo (bản 15.2)

Trong "Chương trình tặng voucher - tích điểm khách hàng", chọn chương trình và **khoảng ngày nằm trọn trước ngày bắt đầu** (tối đa 31 ngày một lần và 400.000 bill quẹt thẻ, hoặc 800.000 bill với chương trình voucher tính cả khách không có thẻ; cần dài hơn thì dùng "Tính thử" ở trang ETL, mục 1.7). Báo cáo áp điều kiện, % DSMART, siêu thị, điểm tối đa của chương trình vào bill cũ, ra đủ 4 sheet: từng bill, từng khách, từng siêu thị. Tiêu đề và tên file có chữ **"Ước tính"**.

- Đây **không phải điểm đã tích cho khách**, không lưu lại, không có trong email hằng ngày.
- Công thức điểm giống mục 1.2, trừ 1 chỗ: phần DSMART = giá trị bill x % DSMART đã khai (để trống thì lấy 1%), vì kho dữ liệu không có điểm DSMART thật của từng bill.
- Tính cả ngày, không cắt mốc 5h sáng. Nguồn bill: domain `khach_hang_giao_dich`, như mục 1.7.
- **Không có cột Giờ, Bill thứ mấy trong ngày, Bill gốc, Điểm khách tiêu, Điểm trước và sau khi tích**: kho dữ liệu không lưu các số này.
- **Bill trả hàng không nằm trong bảng**, vì không biết bill gốc có đạt điều kiện không. Dòng nhắc phía trên và sheet "Chương trình" có phần trừ ước tính = chương trình cộng thêm x (giá trị bill trả / giá trị bill mua), như mục 1.7.
- Khoảng ngày chồng cả trước và sau ngày bắt đầu: bảng chỉ có bill thật từ ngày bắt đầu, có dòng nhắc cách xem phần trước đó.
- Ô "Trạng thái" không áp dụng. Quyền xem theo siêu thị vẫn áp dụng.
- Chỉ chọn "Đến ngày" thì ra ước tính của đúng 1 ngày đó. Chỉ chọn "Từ ngày" thì không phải ước tính.
- Chỉ xét 1 chương trình đang chọn. Bill đạt cả chương trình khác chạy cùng lúc vẫn được tính ở đây.

### 1.9. Điểm khách tiêu, điểm trước và sau khi tích (bản 15.3)

Ở sheet "Chi tiết theo bill":

- **Điểm trước khi tích** = số dư thẻ trên DSMART lúc mua, **đã trừ điểm khách tiêu ở chính bill đó**, chưa cộng điểm của bill đó.
- **Điểm sau khi tích = Điểm trước khi tích + Điểm khách được hưởng.** Dòng trả, huỷ thì điểm khách được hưởng là số âm nên điểm sau nhỏ hơn điểm trước.
- **Khách có nhiều bill thì các bill nối tiếp nhau** (người dùng chốt 25/12/2026): khi chưa ghi điểm vào DSMART, điểm trước khi tích cộng thêm phần "Chương trình cộng thêm" của các bill trước cùng thẻ trong chương trình đang xem.
  Vì vậy từ bill thứ 2, số này **cao hơn số dư đang thấy trên DSMART** đúng bằng phần chương trình chưa ghi.

| Ví dụ: thẻ có 50.000 điểm | Điểm khách tiêu | Điểm trước khi tích | Điểm khách được hưởng | Điểm sau khi tích |
|---|---|---|---|---|
| Bill 1 | 0 | 50.000 | 13.200 | 63.200 |
| Bill 2, khách tiêu 20.000 điểm | 20.000 | 43.200 | 13.200 | 56.400 |

- **Cách lấy:** DSMART chỉ có số dư hiện tại (`SUM(CRD_INFO.RFN_AMT)` của thẻ). Lúc job thấy bill lần đầu (khoảng 5 phút sau khi mua), số dư lúc mua = số dư hiện tại, trừ ngược các bill sau đó của thẻ: mỗi bill = `RFN_AMT` (điểm tích) - `RBT_AMT` (điểm tiêu).
  Lấy 1 lần rồi giữ nguyên. Bill đã có trước bản 15.3 thì được tính ngược 1 lần ở các lượt chạy đầu. Mỗi lượt đọc tối đa 3.000 thẻ để không làm nặng máy chủ bán hàng, bill mới đọc trước.
- **Chưa kiểm chứng trên DSMART thật** rằng mỗi bill đổi số dư đúng bằng điểm tích - điểm tiêu. Kiểm tra bằng `deploy/kiem-tra-so-du-diem-the.sql` (chỉ đọc). Nếu công thức khác, sửa `etl/lib/loyaltyBalance.js`, rồi chạy `UPDATE dwh.LoyaltyLedger SET SoDuTruoc = NULL, DiemTieu = NULL WHERE Ngay >= '2026-12-01'` (ngày đầu tháng này) trên HCRC_DWH, job tự tính lại. Bill tháng trước thì không tính lại được, nên cần kiểm tra trước khi hết tháng.
- **Có thể lệch** nếu điểm của thẻ bị đổi mà không qua bill (đổi điểm lấy voucher, chỉnh tay) trong khoảng từ lúc mua tới lúc job đọc, hoặc có bill về máy chủ trung tâm chậm hơn bill mua sau nó. Bill cũ trước bản 15.3 dễ gặp hơn vì khoảng đó dài.
- **Ô trống:** chưa đọc được số dư, job đọc lại trong 2 ngày; bill của tháng cũ thì DSMART không còn dữ liệu nên để trống. Có dòng nhắc phía trên bảng.
- Dòng "Tổng cộng" có tổng điểm khách tiêu, không cộng 2 cột số dư.

### 1.10. Chương trình chỉ áp dụng cho danh sách thẻ (bản 15.4)

Ở trang ETL "Chương trình tích điểm", ô **"Khách áp dụng"** chọn "Chỉ các thẻ trong danh sách", bấm "Lưu chương trình", rồi thêm thẻ ở khung "Danh sách thẻ" bên dưới: gõ mã thẻ, hoặc nhập file Excel.

- File Excel: cột `MaThe` bắt buộc; cột `PhanTram` không bắt buộc. Chương trình tặng voucher dùng cột `MenhGia` thay cho `PhanTram`, mục 1.12.
- **Thẻ có % riêng**: mọi bill của thẻ được hưởng đúng % đó, không xét điều kiện giá trị bill. Đã gồm phần DSMART tự tích, vẫn áp dụng "Điểm tối đa 1 bill".
- **Thẻ để trống %**: theo điều kiện chung của chương trình. Muốn 1 % cho mọi giá trị bill thì khai điều kiện "từ 0 trở lên", có nút "Dùng 1 % cho mọi giá trị bill".
- Danh sách theo **mã thẻ**, không theo khách: khách có nhiều thẻ thì thêm từng thẻ.
- Thẻ không có trên DSMART (`CSCARD`) thì báo lại, không nhập. Không đọc được DSMART thì vẫn nhập và có ghi chú.
- Gõ thêm 1 thẻ đã có và để trống % thì giữ % riêng cũ. Muốn bỏ % riêng thì nhập file có cột `PhanTram` để trống, hoặc xoá thẻ rồi thêm lại.
- Dòng trùng mã thẻ, cập nhật dòng cũ, "Thay toàn bộ": quy tắc chung `hướng_dẫn_báo_cáo.md` mục 16.1.
- Bill đạt cả chương trình theo danh sách và chương trình chung cùng hình thức tặng: chỉ lấy chương trình nhiều điểm hơn, như mục 1.2.

| Sửa danh sách khi chương trình đang chạy | Có hiệu lực |
|---|---|
| Thêm thẻ, đổi % của thẻ | Từ hôm nay. Chọn "Đầu chương trình" thì tính lại cả các bill cũ, xa nhất là ngày 1 tháng này |
| Bỏ thẻ, kể cả bị bỏ khi "Thay toàn bộ" | Từ hôm nay không tính nữa, gồm cả bill đã mua hôm nay. Điểm các ngày trước giữ nguyên |
| Đổi "Tất cả khách có thẻ" sang "Chỉ các thẻ trong danh sách" hoặc ngược lại | Không đổi được khi chương trình đã bắt đầu, vì sẽ mất điểm đã tính. Kết thúc rồi nhân bản |

Chương trình chưa bắt đầu: mọi thay đổi tính từ đầu chương trình. Đã đóng: không sửa danh sách được. "Nhân bản" chép theo danh sách thẻ.
"Tính thử" và ước tính ngày quá khứ (mục 1.7, 1.8) áp cả danh sách thẻ hiện tại cho mọi ngày. Tháng cũ không có điểm DSMART của từng bill nên lấy 1%, kể cả với thẻ 2%.

### 1.11. Đồng bộ điểm sang DSMART: ĐÃ DUYỆT LOGIC, CHƯA CODE

> **TẠM DỪNG theo yêu cầu người dùng 30/12/2026** (*"Tôi chưa làm đồng bộ điểm vào dsmart đâu nhé"*). Chưa có gì trong mục này chạy trên hệ thống, chương trình tích điểm chỉ tính và lên báo cáo. Logic đã duyệt 30/12/2026. Code nháp đã thử, đã gỡ khỏi hệ thống, còn lưu trong lịch sử git ở commit `ae6f69c` và `0b1e173` (thiếu thủ tục ghi trên DSMART16). Khi người dùng bảo làm thì mới lấy lại, và cần kết quả `deploy/kiem-tra-cach-DSMART-ghi-diem.sql` trước.

**Nút IT bật đồng bộ cho từng chương trình**, làm cùng lúc với phần ghi điểm. MKT đã kích hoạt chương trình thì vẫn phải qua IT bật đồng bộ, điểm mới được ghi sang DSMART. Mỗi chương trình có nút riêng, dừng chương trình này không ảnh hưởng chương trình khác.

| Việc | Đồng bộ điểm sang DSMART |
|---|---|
| MKT tạo hoặc kích hoạt chương trình | Chưa chạy, hiện "Chờ IT bật đồng bộ". Báo cáo vẫn tính để xem trước |
| IT bấm "Bật đồng bộ" cho chương trình đó | Bắt đầu chạy |
| MKT tạm dừng | Dừng theo ngay, kể cả trừ điểm bill trả |
| MKT chạy tiếp | Vẫn dừng, MKT báo IT, IT bật lại thì mới chạy |
| Chương trình kết thúc (hết ngày hoặc MKT bấm "Kết thúc") | Không cộng điểm cho bill mua sau giờ đóng. Vẫn trừ điểm bill trả trong số ngày đã khai (mặc định 7, cộng 2 ngày đợi bill về chậm) rồi tự tắt |

- **Bill mua trong lúc chờ IT bật, hoặc trong lúc tạm dừng, vẫn được cộng bù khi IT bật** (người dùng chốt 28/12/2026): bill mua trong thời gian chương trình là hợp lệ, tính theo ngày mua, không theo ngày IT bật.
- **Chương trình tặng voucher thì không đồng bộ gì sang DSMART, mặc định luôn chặn** (người dùng chốt 28/12/2026, quy tắc A16), IT cũng không bật được. Bản 15.9 đã chặn sẵn ở CSDL, xem mục 1.12.

**6 điểm người dùng duyệt ngày 30/12/2026:**
1. **MKT sửa %, điều kiện, siêu thị, điểm tối đa hoặc danh sách thẻ** khi đang đồng bộ: đồng bộ tự tắt, IT xem rồi bật lại. Bill đã ghi giữ nguyên số đã ghi, chỉ bill chưa ghi tính theo khai báo mới.
2. **Quyền "Bật đồng bộ" tách riêng cho IT**, MKT không bấm được. Lưu lại ai bật, tắt, lúc nào.
3. **Chờ IT hoặc tạm dừng thì vẫn tính điểm, chỉ không ghi.** Bật lại là cộng bù đủ, kể cả khi đã qua tháng sau (DSMART16 chỉ giữ bill tháng này nên phải tính sẵn).
4. **Chương trình đã hết mà IT chưa bật:** IT còn bật được trong **30 ngày** sau ngày kết thúc. Quá hạn thì không ghi nữa, báo cáo liệt kê bill chưa ghi.
5. **Bill được cộng trên 1.000.000 điểm** thì giữ lại, IT duyệt mới ghi. Số này sửa được.
6. **Chạy thật lần đầu:** thử 1 thẻ nhân viên, rồi 1 siêu thị trong 1 ngày, đúng mới mở hết.

**Cách ghi đã duyệt:**
- Mỗi bill 1 dòng riêng kèm số bill gốc, chỉ ghi phần "Chương trình cộng thêm". Trả hàng thì trừ theo tỷ lệ, huỷ thì trừ hết phần đã cộng, số dư có thể âm. Bill huỷ hoặc trả hết trước khi kịp ghi thì không ghi gì.
- Khoảng 5 phút 1 lượt. Ghi qua 1 thủ tục riêng do DBA tạo trên DSMART16; tài khoản đồng bộ chỉ được gọi thủ tục này, không sửa trực tiếp bảng nào.
- Cộng số dư, ghi lịch sử, đánh dấu bill nằm trong 1 giao dịch: lỗi 1 bước thì huỷ cả 3. Bảng đánh dấu ở DSMART16 không cho 1 bill ghi 2 lần, nên mất mạng rồi chạy lại không cộng trùng.
- Ghi lỗi thì tự thử lại 10 lần. Vẫn lỗi thì báo cáo ghi đỏ "Ghi lỗi" kèm lý do, có trong email 7h30, IT bấm "Ghi lại".
- Mỗi sáng đối chiếu điểm đã tính với điểm đã ghi, lệch thì báo. IT có nút hoàn lại toàn bộ điểm đã cộng của 1 chương trình.
- Cột "Ghi vào DSMART" của báo cáo: Chờ IT bật, Chờ ghi, Chờ duyệt, Đã ghi (kèm giờ), Ghi lỗi.

**Còn chờ số liệu thật, chưa được đoán:** thẻ có nhiều dòng ở `dbo.CRD_INFO`, chưa biết DSMART cộng vào dòng nào và ghi sổ `dbo.CRDTRANS` bằng mã giao dịch nào. Xem bằng `deploy/kiem-tra-cach-DSMART-ghi-diem.sql` (chỉ đọc). Khi ghi phải cập nhật cả `LAST_DATE`, vì job "Đồng bộ Điểm khách hàng - Push" dựa vào cột này để đẩy số dư mới lên app. Dòng ghi thêm không được để job tính điểm hiểu là bill mới.

### 1.12. Chương trình tặng voucher theo mệnh giá (bản 15.9)

Người dùng duyệt demo 28/12/2026. Ở trang ETL "Chương trình tích điểm", ô **"Hình thức tặng"** chọn "Tặng voucher theo mệnh giá", rồi khai mệnh giá cho từng mức bill thay cho %.

**Không đồng bộ gì sang DSMART, luôn bị chặn** (quy tắc A16). CSDL cũng tự từ chối: ràng buộc `CK_LoyaltyLedger_VoucherKhongGhi` không cho dòng voucher có điểm hoặc chuyển sang trạng thái đã ghi. DSMART vẫn tự tích điểm cho khách như ngày thường. Việc phát voucher giấy ở quầy và đối soát: mục 1.13.

**Cách tính**

- Bill nào được tính: mọi bill bán lẻ, kể cả khách không có thẻ (mục 1.1). Giờ mở và đóng, siêu thị, danh sách thẻ: giống chương trình tích điểm (mục 1.4, 1.10).
- **Mỗi bill đạt 1 điều kiện và được đúng 1 voucher**, dù giá trị bill lớn tới đâu. Mệnh giá là số tiền tròn, từ 1 đồng đến 100.000.000 đồng.
- **Bill nằm trong cả chương trình tích điểm và chương trình voucher chạy cùng lúc thì được cả hai.** Trong 2 chương trình voucher thì chỉ lấy voucher mệnh giá lớn hơn, bằng nhau thì chương trình tạo trước.
- **Trả hàng trong số ngày cho trả hàng: xét lại theo số tiền còn lại của bill.** Còn lại thuộc mức nào thì khách giữ voucher của mức đó, chênh lệch ghi vào "Tiền voucher tặng thay đổi". Dưới mức thấp nhất thì không còn được tặng. Đây chỉ là cách tính, không thu lại tờ voucher nào. Voucher không bao giờ tăng lên khi trả hàng.
  Xét theo **các mức lúc tặng**: MKT sửa mức voucher rồi tạm dừng hoặc kết thúc thì bill đã tặng vẫn theo mức cũ. Chương trình đang chạy mà sửa thì mọi bill được tính lại theo mức mới (mục 1.4).
  Khai hở khoảng (500.000 đến 1.000.000 và từ 2.000.000): còn lại rơi vào khoảng hở thì không còn được tặng, trả tiếp cũng không có lại voucher.
- Trả hết, hoặc bill bị huỷ: không còn được tặng voucher. Bill huỷ không phụ thuộc số ngày.

Ví dụ điều kiện: từ 500.000 đến dưới 1.000.000 tặng 50.000; từ 1.000.000 đến dưới 3.000.000 tặng 100.000; từ 3.000.000 trở lên tặng 300.000.

| Bill | Được tặng | Khách trả | Còn lại | Dòng đỏ ghi |
|---|---|---|---|---|
| 499.999 | không có | | | |
| 2.150.000 | 100.000 | 1.300.000 | 850.000, thuộc mức 50.000 | -50.000 |
| 3.480.000 | 300.000 | 200.000 | 3.280.000, vẫn mức 300.000 | 0 |
| 5.200.000 | 300.000 | 4.800.000 | 400.000, dưới mức thấp nhất | -300.000 |
| 650.000 | 50.000 | cả bill | 0 | -50.000 |

**Danh sách thẻ**: cột `MenhGia` trong file Excel, hoặc ô "Mệnh giá riêng" khi gõ tay. Thẻ có mệnh giá riêng thì mọi bill của thẻ được 1 voucher đúng mệnh giá đó, không xét giá trị bill, chỉ mất khi trả hết hoặc huỷ. Để trống thì theo điều kiện chung.

**Các sheet** (không có cột % và cột điểm):

- **Chi tiết theo bill**: TT, Ngày, Giờ, Mã điểm, Siêu thị, Số bill, Mã thẻ, Khách hàng, Bill thứ mấy trong ngày, Giá trị bill, Điều kiện (thẻ có mệnh giá riêng thì ghi "Mệnh giá riêng của thẻ"), **Mệnh giá voucher được tặng** (dòng đỏ: số tiền voucher tặng giảm đi, số âm hoặc 0), Trạng thái (Được tặng; Trả lại 1 phần; Đã huỷ cả bill), Bill gốc, và 5 cột phát voucher ở mục 1.13. Khách không quẹt thẻ thì Khách hàng ghi "Khách không có thẻ", Mã thẻ và Bill thứ mấy để trống. Ô lọc "Trạng thái" dùng chung cho 2 hình thức nên ghi "Đã tích", với chương trình voucher nghĩa là đã tặng.
- **Theo khách hàng, Theo siêu thị** (mọi bill không quẹt thẻ gộp vào 1 dòng "Khách không có thẻ"): Số bill đạt; Số bill trả, huỷ; Giá trị mua; Giá trị trả lại; Tiền voucher tặng; Tiền voucher tặng thay đổi (số âm: phần giảm vì khách trả hàng hoặc huỷ bill); **Tiền voucher tặng còn lại = tặng + thay đổi**; mỗi mệnh giá 1 cột "Số voucher ..."; Tổng số voucher.
  Số voucher là số **còn lại**: bill rớt từ mức 100.000 xuống 50.000 thì cột 100.000 giảm 1, cột 50.000 tăng 1. Lọc khoảng ngày chỉ có bill trả thì các số này có thể âm. Quá 12 mệnh giá khác nhau (thẻ khai riêng) thì gộp vào cột "Số voucher mệnh giá khác".
- **Chương trình**: các điều kiện đã khai, và dòng "Đồng bộ sang DSMART: Không đồng bộ".

**Tính thử, dự phóng và ước tính ngày quá khứ** (mục 1.7, 1.8): như tích điểm, thay số điểm bằng tiền voucher. Phần giảm khi trả hàng là **ước tính** theo tỷ lệ tiền trả lại, vì tháng cũ không biết bill trả thuộc bill gốc nào.

**Không đổi được hình thức tặng khi chương trình đã bắt đầu.** Kết thúc rồi "Nhân bản" để tạo chương trình mới.

### 1.13. Phát voucher giấy ở quầy và đối soát (bản 17.0)

**Hướng dẫn cho thu ngân** có ảnh, gồm cách phát trên máy tính và điện thoại, tình huống hay gặp và cách xử lý: bấm nút **"Xem hướng dẫn"** trên trang "Phát voucher" (bản 18.3). Đổi cách phát thì sửa luôn `rp-user/src/modules/voucher-issue/guide/` (chữ ở `noi-dung.json`, ảnh `-pc` cho máy tính, `-dt` cho điện thoại).

Người dùng duyệt demo 30/12/2026. Chỉ dùng cho chương trình **tặng voucher**. Chương trình tích điểm không có phần này. Không ghi gì vào DSMART.

**Người xem báo cáo cần biết**: bill ghi "Chưa phát" là chưa ai nhập bill đó ở trang "Phát voucher". Có thể khách chưa lấy voucher, cũng có thể thu ngân phát trước bản 18.1 mà bỏ trống số bill (từ bản 18.1 số bill luôn bắt buộc). Không phải lỗi báo cáo.

**Khai ở ETL, trang "Chương trình tích điểm", khung "Phát voucher ở quầy thu ngân"**:

| Ô | Ý nghĩa |
|---|---|
| Dải mã voucher | Mã đầu, mã cuối của các tờ voucher dành cho chương trình, tối đa 50 dải. **Không bắt buộc.** Chưa khai thì vẫn phát được, báo cáo vẫn hiện đủ bill đạt điều kiện và đối chiếu với sổ phát; chỉ không tìm ra voucher bị tiêu mà không có người phát |
| Khách được nhận voucher trong bao nhiêu phút sau khi mua | Tính từ giờ in trên bill (người dùng chốt 30/12/2026, bản 17.7, thay cho ô số ngày). **Mặc định 60**, từ 1 đến 10.080 (7 ngày), 1 ngày là 1.440. Trong số phút này thì phát được, quá thì trang chỉ hiện bill và chặn. Bill về, hệ thống đối chiếu cũng theo số phút này (bản 18.1). |
| Đối soát phát voucher từ ngày | Để trống là từ ngày bắt đầu chương trình. Bill mua và voucher tiêu trước ngày này không bị ghi là chưa phát. Chương trình đang chạy lúc lên bản 17.0 tự lấy ngày lên bản. **Tờ đã phát trước ngày này mà sau đó mới tiêu thì vẫn bị báo đỏ nếu nằm trong dải mã, nên chỉ khai dải của các tờ chưa phát** |

3 ô này sửa được cả khi chương trình đang chạy hoặc đã đóng.

**Thu ngân làm ở trang báo cáo, menu "Phát voucher"**. Siêu thị lấy theo tài khoản, đồng bộ từ HCRC Workspace.

1. **Quét mã vạch voucher** (bắt buộc), bằng 1 trong 3 cách (bản 17.2), cách nào cũng được ghi lại:
   - **Máy quét**: con trỏ đang ở ô nào cũng nhận, mã luôn vào đúng ô voucher, các ô khác giữ nguyên. Máy quét gửi phím quá chậm (trên 50 phần nghìn giây 1 phím) thì phải đặt con trỏ vào ô voucher trước khi quét. Quét nhầm tờ thì quét luôn tờ khác. Bộ gõ tiếng Việt (Unikey) làm sai mã thì trang nhắc tắt.
   - **Camera**: bấm "Quét bằng camera", dùng cho điện thoại hoặc quầy không có máy quét. Trang phải mở bằng https.
   - **Gõ tay**: khi mã vạch rách, mờ. Báo cáo ghi "Gõ tay" để MKT kiểm tra. Hệ thống phân biệt theo tốc độ nhập nên máy quét quá chậm cũng bị ghi là gõ tay.

   Máy quét gõ thừa chữ C ở đầu, hệ thống tự bỏ. Chỉ nhận voucher có trên DSMART, chưa tiêu, còn hạn, chưa phát cho ai.
2. **Nhập 6 số cuối của bill** (**bắt buộc ở mọi chương trình**, bản 18.1, người dùng chốt 01/01/2027, thay cho 8 số và bỏ ô khai "không bắt buộc" ở ETL). Số bill `248TG2212701011725` gồm siêu thị 248, quầy TG, 221 bán lẻ, tháng 2701, số thứ tự 011725: nhập `011725`. Tìm mọi bill bán lẻ của đúng siêu thị đó, **kể cả khách không có thẻ**. Quét mã vạch trên bill thì ra đủ số bill, cũng nhận. Mỗi quầy đếm số riêng nên 2 quầy có thể trùng 6 số. Cùng trùng trong số phút được nhận thì hiếm, trừ **mấy ngày đầu tháng** nếu các quầy cùng đếm lại từ 1: lúc đó thu ngân so kỹ số tiền, hoặc quét mã vạch trên bill.

   | Hệ thống thấy | Trang xử lý |
   |---|---|
   | 1 bill trong số phút được nhận | Hiện giờ mua, số tiền để thu ngân so rồi xác nhận |
   | Nhiều bill trong số phút được nhận, khác quầy | Hiện cả, thu ngân chọn theo số tiền và giờ mua. Bill quá giờ không hiện |
   | Chỉ có bill quá số phút được nhận | **Hiện bill và chặn, không phát được** |
   | Không có bill nào | Bill chưa về máy chủ trung tâm. Hiện "Cần lưu chính xác 6 số cuối của bill" in to, thu ngân so với bill rồi xác nhận, voucher **vẫn được phát** |

   - Chỉ tìm bill mua trong **24 giờ** qua (hoặc số phút được nhận nếu khai dài hơn). Số thứ tự lặp lại hằng tháng ở từng quầy, tìm xa hơn thì gần như luôn gặp bill của quầy khác và khách vừa mua cũng bị chặn. Khách cầm bill cũ hơn 24 giờ mà vẫn phát thì báo cáo ghi "Không tìm thấy bill".
   - Khách vừa mua mà trang hiện bill quá giờ: đó là bill của quầy khác trùng số. Quét mã vạch trên bill hoặc nhập đủ số bill, đúng số đó chưa về thì vẫn phát được.
   - Nhập đủ số bill mà bill đó của siêu thị khác, đã quá giờ hoặc không phải bill bán lẻ thì chỉ báo lý do, không hiện bill khác trùng số.
   - Dòng "Khách vừa mua xong, không phải bill trên" chỉ có khi chương trình khai trên 60 phút và bill tìm thấy mua đã quá 1 giờ mà vẫn còn được tặng, hoặc khi nhập đủ số bill.
   - Số đó vừa phát voucher (trong số phút được nhận) mà bill chưa về thì trang báo đỏ kèm người phát.

   **Không bắt buộc bấm "Tìm bill"** (bản 17.6, người dùng chốt 30/12/2026): quét voucher và nhập đủ 6 số là nút "Xác nhận đã phát voucher" sáng. Bấm xác nhận thì hệ thống tự tìm: thấy đúng 1 bill đủ điều kiện và đúng mệnh giá thì lưu luôn; các trường hợp còn lại thì hiện như trên và chưa lưu. Nút "Tìm bill" chỉ để xem bill trước.

   Vẫn chặn khi: bill đó đã nhận voucher, kể cả lần phát đang chờ bill về; bill tìm thấy đã quá số phút được nhận; bill vừa mua đã về mà không đủ điều kiện.
3. **Số điện thoại khách**: không bắt buộc. Báo cáo chỉ hiện 3 số cuối.
4. Bấm **"Xác nhận đã phát voucher"**.

**Có số bill thì chỉ lưu khi đủ cả**: bill chưa huỷ, đạt điều kiện và đúng siêu thị, giờ của chương trình; chưa nhận voucher; khách trả 1 phần thì xét theo số tiền còn lại; voucher đúng mệnh giá bill được tặng và nằm trong dải mã đã khai. 1 bill chỉ nhận 1 voucher, 1 voucher chỉ phát 1 lần, kể cả 2 quầy bấm cùng lúc. Riêng lúc bill đang về mà 2 quầy bấm cùng 1 giây cho cùng bill thì có thể lọt, báo cáo ghi "1 bill phát 2 voucher".
**Không nhập số bill thì không phát được.** Nhập số mà bill chưa về thì lúc đó chỉ kiểm tra được voucher: thuộc dải mã và đúng một trong các mệnh giá của chương trình đang phát ở siêu thị đó.

**Phát khi bill chưa về, hệ thống tự đối chiếu** 5 phút 1 lần (sau 2 giờ thì mỗi giờ 1 lần, tối đa 10 ngày). Chỉ xét bill cùng siêu thị, đúng 6 số cuối, mua **trong số phút được nhận trước lúc phát** (khai ở ETL, lấy theo lúc phát), chưa nhận voucher, và không phải bill mà lúc phát thu ngân đã nói là bill khác. So giờ in trên bill với giờ phát, nên bill về chậm không ảnh hưởng.
- Lấy bill **đúng mức voucher đã phát, mua gần lúc phát nhất** (người dùng chốt 01/01/2027, bản 18.1). Ví dụ phát lúc 10:30, khai 60 phút: bill 10:21 được ghép, bill 09:45 thì không, bill 08:05 bị loại. Khai 30 phút thì bill 09:45 cũng bị loại.
- Bill mua sát lúc phát (trong 15 phút) thì ghép ngay khi về. Bill mua lâu hơn thì chờ đủ 1 giờ sau lúc phát mới ghép, phòng khi bill gần hơn của quầy khác còn đang về.
- Bill có giờ mua sau lúc phát (đồng hồ quầy lệch, tối đa 12 phút) chỉ được xét khi không có bill nào khác. Khách quầy khác mua sau lúc phát, trùng 6 số, thì nhận được voucher khi bill của lần phát trước đã về. Chưa về thì trang báo đã nhận, thu ngân chờ vài phút rồi tìm lại. Quá 1 giờ mà bill của lần phát trước vẫn chưa về thì lần phát đó có thể ghép vào bill của khách này.
- Hiếm gặp: đồng hồ quầy chạy nhanh và cùng lúc quầy khác có bill trùng 6 số mua trước lúc phát, thì 1 bill có thể nhận 2 voucher. Chỉ có 6 số thì không phân biệt chắc chắn được.
- Hết 6 giờ mà không có bill như trên thì ghép bill trong số phút được nhận nhưng sai mức hoặc không đủ điều kiện (báo cáo ghi "Phát không đúng chương trình").
- **Bill ngoài số phút được nhận thì không ghép** (người dùng chốt 01/01/2027, bản 18.2; bản 18.1 còn tìm rộng 24 giờ). Chỉ có 6 số thì bill ngoài giờ dễ là của quầy khác. Thu ngân phát cho bill cũ thì báo cáo ghi "Không tìm thấy bill" kèm người phát, còn bill cũ đó vẫn ghi chưa phát.
- Không có bill nào thì báo cáo ghi "Không tìm thấy bill".
- Số quét đủ 18 ký tự thì ghép đúng số đó, kể cả bill quá giờ trong 24 giờ (ghi "Phát quá 60 phút"); quá 6 giờ không có thì ghép bill đúng 8 số cuối và sai không quá 4 ký tự đầu, trừ các bill quá giờ đã có lúc phát (coi là của quầy khác).
- Lần phát trước bản 18.1 nhập 8 số thì vẫn phải đúng cả 8 số.

Chương trình và mức tặng được giữ theo lúc phát: MKT sửa mức, bớt siêu thị, tạm dừng hoặc mở thêm chương trình trước khi bill về thì không tính là thu ngân phát sai. Riêng danh sách thẻ thì xét theo danh sách lúc bill về, vì lúc phát chưa biết khách dùng thẻ nào.

Nhiều chương trình trùng mệnh giá thì tạm tính cho chương trình tạo trước, bill về sẽ sửa lại cho đúng.

**Trang chỉ phát và ghi nhận, không thu hồi, không đổi trạng thái voucher trên DSMART** (người dùng chốt 30/12/2026, bỏ nút "Thu lại voucher" từ bản 17.2). Khách trả hàng sau khi nhận thì chấp nhận phần tặng thừa, không lấy lại và không trừ tiền trả khách; báo cáo nêu ra để MKT theo dõi. Ví dụ bill 1.200.000 đã nhận voucher 50.000, trả 300.000 còn 900.000 chỉ được mức 20.000: khách vẫn giữ tờ 50.000, "Tiền voucher tặng thay đổi" ghi -30.000, sheet đối chiếu có 1 dòng "Khách trả hàng sau khi nhận voucher".
Quét mã vạch in trên bill thì số bill vào ô số bill.
Thu ngân lưu nhầm tờ thì báo IT huỷ lần phát đó, tờ voucher và bill phát lại được. IT chạy trên `HCRC_RP`, thay mã voucher (không có chữ C ở đầu), phải báo 1 dòng:

```sql
SET QUOTED_IDENTIFIER ON;
UPDATE app.VoucherIssues SET ThuLaiLuc = SYSUTCDATETIME(), ThuLaiBoi = N'IT', LyDoThuLai = N'Lưu nhầm' WHERE MaVoucher = 'MÃ VOUCHER' AND ThuLaiLuc IS NULL;
```

**Đối soát tự động**, sheet **"Đối chiếu phát voucher"**, mỗi dòng 1 vấn đề, nặng xếp trước:

| Vấn đề | Màu | Khi nào |
|---|---|---|
| Đã tiêu, chưa phát cho bill nào | Đỏ | Voucher trong dải mã đã được dùng để trả tiền từ ngày bắt đầu chương trình mà không có trong sổ phát. Dấu hiệu bị lấy ra ngoài |
| 1 bill phát 2 voucher | Đỏ | Bill đúng số thu ngân nhập đã nhận voucher khác |
| Không tìm thấy bill | Đỏ | Phát theo số bill chưa về, quá 6 giờ 15 phút vẫn không có bill đó và không ghép được với bill nào. Nhập sai số, phát cho bill đã quá số phút được nhận (bản 18.2), hoặc phát khống |
| Phát không đúng chương trình | Đỏ | Bill đã phát nhưng chương trình tính không được tặng, hoặc được tặng mệnh giá khác. Phát lúc bill chưa về mà bill về không đủ điều kiện cũng nằm ở đây |
| Khách trả hàng sau khi nhận voucher | Đỏ | Sau khi trả hàng, bill không còn được tặng, hoặc chỉ còn được voucher nhỏ hơn |
| Phát quá 60 phút | Đỏ | Phát lúc bill chưa về, nhập đủ 18 ký tự hoặc quét mã vạch bill, bill về mới thấy khách đã mua quá số phút được nhận. Chỉ nhập 6 số thì ghi "Không tìm thấy bill" (bản 18.2). Chữ "60" đổi theo số phút đã khai (bản 17.7). Lần phát trước bản này chỉ ghi "Phát trễ" |
| Phát trễ | Vàng | Phát sau giờ mua hơn 15 phút mà chưa quá số phút được nhận. Xem người nào phát trễ nhiều |
| Bill được tặng, chưa phát | Cam | Bill còn được tặng mà chưa có trong sổ phát |
| Điều kiện chương trình đổi sau khi phát | Xám | Phát đúng mức lúc đó, sau đó MKT sửa mức tặng, siêu thị, danh sách thẻ hoặc mở chương trình khác nên nay tính khác. Không phải lỗi thu ngân. Khách trả hàng thì vẫn xét theo mức lúc phát. Chương trình tạm dừng ngay sau khi phát thì cũng ghi ở đây cho tới khi chạy tiếp |
| Đã phát, chờ bill về để đối soát | Xám | Phát theo số bill chưa về, chưa quá 6 giờ 15 phút |
| Nhập sai số bill, đã tự ghép | Xám | Số nhập đủ 18 ký tự mà sai vài ký tự đầu, hệ thống đã ghép theo các số cuối. Dòng ghi cả số đã nhập và số bill thật |
| Đã phát, không có số bill | Xám | Chỉ có ở lần phát trước bản 18.1: thu ngân bỏ trống số bill, không đối chiếu được |
| Gõ tay mã voucher | Xám | Thu ngân gõ mã thay vì quét. Mã vạch hỏng thì bình thường, 1 người gõ tay nhiều thì nên xem lại |

**Số nghi vấn** = số dòng đỏ và vàng. Bill vừa phát chưa quá 15 phút trước lượt tính gần nhất thì chưa kết luận là phát sai.
Ngày của mỗi dòng: ngày tiêu, ngày phát, ngày trả hàng, hoặc ngày mua (với bill chưa phát). Lọc khoảng ngày theo ngày này. Bỏ trống khoảng ngày thì xem từ đầu chương trình tới hôm nay, kể cả khi chương trình đã đóng, vì khách tiêu voucher sau đó.
Chương trình theo danh sách thẻ vẫn trừ đúng khi khách trả hàng mà không quẹt thẻ.

**Chi tiết theo bill** có thêm: Tình trạng phát (Đã phát; Chưa phát; Chưa phát, quá hạn nhận; Đã phát, khách trả hàng; Không còn được tặng; Đã phát ở chương trình khác; Trước ngày đối soát), Số voucher, Người phát, Giờ phát, Cách nhập mã voucher (Máy quét, Camera, Gõ tay; trống = phát trước bản 17.2), Số điện thoại.
**Theo siêu thị** có thêm: Số bill đã phát; Số bill chưa phát; % đã phát = đã phát / (đã phát + chưa phát); Tiền voucher chưa phát; Số voucher phát không có số bill; Số voucher chờ bill về; Số nghi vấn.
**Theo người phát**: Số voucher đã phát, Tiền voucher đã phát (không kể lần phát IT đã huỷ); Không nhập số bill và %; Không tìm thấy bill hoặc bill trùng; Phát trễ quá 15 phút và % (gồm cả phát quá số phút được nhận); Có số điện thoại và %; Gõ tay mã voucher và %; Khách trả hàng sau khi nhận. Các % đều chia cho Số voucher đã phát.

**Email 7h30 sáng** cho email đã khai: số bill được tặng, đã phát, chưa phát, phát không có số bill, chờ bill về, nghi vấn của ngày hôm trước; 20 vấn đề nặng nhất; bảng theo siêu thị; file kèm đủ 7 sheet. Tiêu đề ghi số nghi vấn cần xem. Sau khi chương trình đóng, thư gửi tới hết số ngày cho trả hàng hoặc thời gian được nhận voucher, lấy số lớn hơn. Sau đó mở báo cáo để xem.

**Giới hạn**: hệ thống không biết được thu ngân dùng bill thật của khách rồi giữ lại voucher. Các dấu hiệu để hỏi lại: phát trễ nhiều, không có số điện thoại, không tìm thấy bill.

### 1.14. Sheet "Tổng hợp voucher đã phát" (bản 17.9)

Chỉ có ở chương trình tặng voucher. Mỗi siêu thị 1 dòng, dòng cuối là Tổng cộng, tất cả đếm từ sổ phát ở quầy (mỗi lần thu ngân bấm xác nhận phát là 1 voucher).

| Cột | Cách tính |
|---|---|
| Tổng đã phát: Số voucher | Số tờ đã phát trong khoảng ngày |
| Tổng đã phát: Thành tiền | Cộng mệnh giá các tờ đó |
| Số voucher theo giá trị: 20,000; 50,000... | Số tờ của từng mệnh giá. Có cột cho mọi mệnh giá đang khai ở chương trình và mọi mệnh giá đã phát. Quá 12 mệnh giá thì các mệnh giá thẻ khai riêng gộp vào cột "Giá trị khác" |
| Số voucher phát theo ngày: 01/01, 02/01... | Số tờ phát từng ngày |

Với mỗi dòng: Số voucher = tổng các cột giá trị = tổng các cột ngày. Tổng cộng cùng khoảng ngày bằng Tổng cộng của sheet "Theo người phát".

- **Ngày phát** là ngày thu ngân xác nhận trên trang "Phát voucher", không phải ngày khách mua.
- **Vẫn đếm** tờ phát không có số bill, tờ đang chờ bill về, tờ nghi vấn, và tờ của khách sau đó trả hàng (chấp nhận phần tặng thừa, không lấy lại voucher). **Không đếm** lần phát IT đã huỷ.
- Siêu thị thuộc chương trình mà chưa phát tờ nào vẫn có dòng, ghi 0. Không có Kho, không có cửa hàng đã đóng cửa. Siêu thị nay đã đóng cửa, đã khoá hoặc ra khỏi chương trình mà có phát trong khoảng ngày thì vẫn có dòng.
- Khoảng ngày: chọn ngày nào hiện ngày đó, tới hôm nay. Bỏ trống thì từ ngày bắt đầu chương trình tới hôm nay hoặc tới ngày chương trình đóng. Ngày có phát luôn có cột. Dài hơn 62 ngày thì chỉ hiện cột của những ngày có phát. Khoảng ngày sang năm mới thì tên cột có thêm năm, vd 31/12/26, 01/01/27.
- Sổ phát đọc lúc xem nên voucher vừa phát có ngay, không chờ job.
- Lọc "Mã thẻ" thì chỉ đếm tờ phát cho bill có thẻ đó. Ô "Trạng thái" và "Tình trạng phát voucher" không áp dụng.
- Ô "Cột hiển thị" chỉ có ở sheet này. Đổi sheet hoặc đổi khoảng ngày rồi bấm "Lọc" thì bảng về lại đủ cột.
- Thêm mệnh giá mới ở trang ETL thì báo cáo tự có cột.

## 2. Nguồn dữ liệu

Không có VIEW. Job đọc thẳng (chỉ đọc, `NOLOCK`) các bảng sau của DSMART16, tài khoản của nguồn "DSMART16 - Live" cần quyền SELECT:

| Bảng | Dùng để |
|---|---|
| `dbo.CRDTRANS` | Sổ điểm từng bill: số bill, thẻ, giờ, kho, giá trị `AMOUNT`, điểm DSMART tự tích `RFN_AMT`, điểm khách tiêu `RBT_AMT` |
| `dbo.CRD_INFO` | Số dư điểm hiện tại của thẻ = tổng `RFN_AMT` |
| `dbo.CSCARD` | Kiểm tra mã thẻ có thật khi thêm vào danh sách |
| `dbo.TRANSHDR` | `STATUS` (huỷ), `REF` (số bill gốc của bill trả, dạng `3098-002AK2212612005015`), `TRAN_TIME` (giờ mua của bill không quẹt thẻ) |
| `dbo.STRANS` | Dòng hàng của bill bán lẻ: giá trị bill không quẹt thẻ (chương trình voucher) |
| `dbo.PMCRDINF` | Voucher: mệnh giá, hạn, đã tiêu chưa (trang "Phát voucher") |

Trang "Phát voucher" đọc DSMART16 bằng **tài khoản riêng của hệ thống báo cáo** (`rp_voucher_reader`, chỉ đọc, bản 17.1), khai ở `rp-server/.env`, các dòng `DSMART_VOUCHER_*`. Không dùng chung với API voucher của đối tác. Tạo tài khoản: `deploy/tai-khoan-doc-dsmart16-cho-report.sql`. Lần phát lưu vào `app.VoucherIssues` ở HCRC_RP bằng tài khoản report đang có, báo cáo đọc từ đó để đối chiếu.
Voucher đã tiêu: `dwh.ReportFacts`, domain `voucher_thu_hoi` (tiêu ở quầy, 15 phút 1 lần) và `api.VoucherRedemptions` ở HCRC_API (tiêu qua app).

| Bảng của HCRC | Nội dung |
|---|---|
| `dwh.LoyaltyPrograms` (HCRC_DWH) | Chương trình |
| `dwh.LoyaltyLedger` (HCRC_DWH) | Sổ điểm từng bill. `Loai`: T = tích hoặc tặng, R = trả hàng, H = huỷ. `HinhThuc`: DIEM hoặc VOUCHER. Mỗi bill 1 dòng cho mỗi loại và mỗi hình thức, nên không bao giờ cộng 2 lần. Dòng voucher: mệnh giá trước và sau ở `VoucherTruoc`, `VoucherSau`, các mức lúc tặng ở `MucVoucherJson`, mọi cột điểm bằng 0 |
| `dwh.LoyaltyProgramCards` (HCRC_DWH) | Danh sách thẻ: 1 dòng = 1 thẻ trong 1 khoảng ngày |
| `app.LoyaltyMailLog` (HCRC_RP) | Email đã gửi |
| `app.VoucherIssues` (HCRC_RP) | Sổ phát voucher, 1 dòng = 1 lần phát |

DSMART16 chỉ giữ bill tháng này. Sổ điểm của HCRC giữ lại mãi, nên báo cáo xem được chương trình cũ. ETL tắt qua thời điểm sang tháng thì các bill chưa đọc của tháng trước sẽ thiếu, job ghi cảnh báo.

Code: `etl/lib/loyaltyCalc.js` (công thức), `etl/jobs/loyaltyPoints.js` (job), `etl/lib/loyaltyBalance.js` (số dư trước khi tích, điểm tiêu), `etl/lib/loyaltyCards.js` (danh sách thẻ), `etl/lib/loyaltyStore.js` (bật tắt job), `etl/lib/loyaltyPreview.js` và `etl-admin/src/lib/loyaltyPreview.js` (tính thử, dự phóng), `etl/routes/admin/loyaltyPrograms.js`, `etl-admin/src/pages/LoyaltyProgramsPage.jsx`,
`rp-server/lib/tichDiemRunner.js` (báo cáo), `rp-server/lib/tichDiemVoucher.js` (cột và cách cộng của chương trình voucher), `rp-server/lib/tichDiemUocTinh.js` (ước tính ngày quá khứ, công thức giống `loyaltyCalc.js`, sửa thì sửa cả 2), `rp-server/jobs/loyaltyMailer.js` (email).
Phát voucher: `etl/lib/loyaltyRetailBills.js` (bill không quẹt thẻ), `rp-server/lib/voucherIssueDsmart.js` (tra DSMART), `api-server/lib/voucherIssueLookup.js` (voucher tiêu qua app), `rp-server/routes/voucherIssue.js`, `rp-server/lib/voucherIssueRules.js` (điều kiện, giống `loyaltyCalc.js`, sửa thì sửa cả 2), `rp-server/lib/voucherIssueStore.js`, `rp-server/lib/tichDiemPhatVoucher.js` (đối soát), `rp-server/lib/tichDiemDaPhat.js` (sheet "Tổng hợp voucher đã phát"), `rp-user/src/modules/voucher-issue/VoucherIssuePage.jsx`.

## 3. Triển khai

Làm đúng thứ tự, CSDL trước, code sau.

1. Trên CSDL **HCRC_DWH**: chạy cả file `dwh/schema.sql`, rồi 2 lệnh cấp quyền ở cuối `dwh/grants.sql` (mục "Chương trình tích điểm").
2. Trên CSDL **HCRC_RP**: chạy cả file `rp-db/schema.sql`.
3. Đưa code lên, build lại `etl-admin` và `rp-user`.
4. Khởi động lại `hcrc-etl`, `hcrc-api-server` và `hcrc-rp-server`.
5. `cd etl && node scripts/seedLoyaltyPointsJob.js`: tạo job, đang tắt.
6. `cd rp-server && node scripts/seedTichDiemReport.js`: tạo báo cáo ở menu "Báo cáo MKT".
7. rp-user, Hệ thống → Phân quyền: gán quyền xem báo cáo. ETL, "Vai trò": gán quyền trang "Chương trình tích điểm".
8. Có phát voucher ở quầy: chạy `deploy/tai-khoan-doc-dsmart16-cho-report.sql` trên DSMART16, khai 7 dòng `DSMART_VOUCHER_*` vào `rp-server/.env` rồi khởi động lại `hcrc-rp-server`. Báo cáo đối chiếu cần thêm voucher tiêu qua app: `rp-server/.env` phải có `INTERNAL_API_SERVER_URL` và `INTERNAL_API_SECRET`, giống bên `api-server/.env` (trang "Upload cảnh báo hàng tồn" đang dùng chung). Phân quyền: gán menu "Phát voucher" cho vai trò thu ngân.

## 4. Kiểm tra

1. ETL → "Chương trình tích điểm": nhập điều kiện, bấm **"Tính thử"** với dải ngày có ngày trong tháng này. Ra số bill và số điểm là đọc được DSMART. Xem dòng "DSMART thực tế đang tích" có đúng % đã khai không. Báo lỗi quyền thì nhờ DBA cấp `SELECT` trên `dbo.CRDTRANS`, `dbo.TRANSHDR`, `dbo.CRD_INFO`.
2. Tạo 1 chương trình bắt đầu hôm nay: dòng "Job đồng bộ" chuyển sang "Đang bật", sau khoảng 5 phút cột "Bill đạt" có số.
3. Mở báo cáo, lấy 1 bill, đối chiếu giá trị và điểm DSMART tự tích trên DSMART, rồi tính tay theo mục 1.2.
4. Bấm "Xuất Excel gộp tất cả sheet": file có 4 sheet (chương trình voucher: 7 sheet), dòng trả hàng màu đỏ.
5. Đăng nhập tài khoản thu ngân, mở "Phát voucher": thấy đúng siêu thị và chương trình. Quét 1 voucher thật chưa tiêu: hiện mệnh giá và hạn dùng. Nhập số cuối 1 bill của hôm nay: hiện đúng giờ mua và số tiền trên bill. Báo "Chưa tra được trên DSMART" hoặc "chưa được khai tài khoản đọc DSMART" thì xem log `hcrc-rp-server`.
6. Phát thử 1 tờ, mở sheet "Đối chiếu phát voucher", "Theo người phát" và "Tổng hợp voucher đã phát": siêu thị vừa phát tăng 1 ở cột ngày hôm nay và ở cột đúng mệnh giá.
