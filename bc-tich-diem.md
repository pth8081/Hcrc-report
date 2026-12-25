# Báo cáo `bc-tich-diem`: "Báo cáo tích điểm"

Tài liệu riêng cho báo cáo này (bản 15.0, người dùng yêu cầu 25/12/2026). Menu "Báo cáo MKT".

> **Bản 15.0 mới TÍNH THỬ: tính điểm và lên báo cáo, CHƯA ghi điểm nào vào DSMART.** Ghi điểm thật là bước sau, khi đã kiểm tra xong cách DSMART cập nhật số dư.

## 1. Báo cáo này làm gì

Phòng MKT khai chương trình tích điểm ở trang ETL **"Chương trình tích điểm"**: thời gian, siêu thị, % tích theo giá trị bill. Hệ thống đọc từng bill có quẹt thẻ, tính điểm khách
được hưởng, trừ điểm khi khách trả hàng, và gửi email hằng ngày cho người quản lý chương trình.

**Báo cáo trống thì xem theo thứ tự:**
1. Khoảng ngày có nằm trong chương trình không. Trước ngày bắt đầu thì không có số.
2. Chương trình đã mở chưa: mở lúc **5h sáng** ngày bắt đầu.
3. Job đồng bộ có đang tắt không, xem đầu trang "Chương trình tích điểm".
4. Tài khoản có được cấp siêu thị đó không (quy tắc A12).

### 1.1. Bill nào được tính

- Bill **bán lẻ** (mã 221) **có quẹt thẻ** và đã có trong sổ điểm của DSMART (`CRDTRANS`).
- Siêu thị thuộc phạm vi của chương trình: tất cả Mart và Mini Mart, chỉ Mart, chỉ Mini Mart, hoặc chọn từng siêu thị. **Không tính Kho** (A1). Mã kho chưa khai ở "Ánh xạ Điểm - STK_ID" thì không tính.
- Giờ mua từ **05:00 ngày bắt đầu** đến **24:00 ngày kết thúc**, hoặc đến phút bấm "Kết thúc chương trình". Bill trước 5h sáng ngày bắt đầu không tính.

### 1.2. Cách tính điểm

- **Giá trị bill** = `CRDTRANS.AMOUNT`: số khách trả, gồm VAT, sau khuyến mại. Đây cũng là số DSMART dùng để tự tích 1%.
- Mỗi chương trình có 1 đến 10 điều kiện: "bill từ X đến dưới Y được hưởng p%" hoặc "bill từ X trở lên được hưởng p%". Bill **bằng đúng X thì đạt**, bằng đúng Y thì **không** thuộc điều kiện đó.
  Các khoảng tiền không được chồng nhau, nên mỗi bill chỉ hưởng 1 điều kiện. Bill không đạt điều kiện nào thì không có trong báo cáo.
- **Điểm khách được hưởng** = giá trị bill x p%, **làm tròn xuống**. 1 điểm = 1 đồng.
- **% đã GỒM phần DSMART tự tích** (người dùng chốt 25/12/2026): DSMART đang tự tích 1% cho mọi bill có thẻ, nên khai 5% thì chương trình chỉ cộng thêm 4%.
  - **Trong đó DSMART tự tích** = `CRDTRANS.RFN_AMT` của đúng bill đó (số thật, không tự nhân 1%).
  - **Chương trình cộng thêm** = điểm khách được hưởng - DSMART tự tích, không bao giờ âm. Khai % thấp hơn mức DSMART đang tích thì không cộng thêm gì.
- **Điểm tối đa 1 bill** (không bắt buộc): vượt mức thì chỉ được đúng mức đó. Để trống = không giới hạn. Mức này là tổng điểm khách được hưởng, gồm cả phần DSMART tự tích.
- **1 bill thuộc 2 chương trình cùng lúc**: chỉ tính chương trình cho nhiều điểm hơn; bằng nhau thì chương trình tạo trước.

Ví dụ: điều kiện 1 từ 500.000 đến dưới 1.000.000 được 3%, điều kiện 2 từ 1.000.000 trở lên được 5%.

| Bill | Điểm khách được hưởng | DSMART tự tích | Chương trình cộng thêm |
|---|---|---|---|
| 499.999 | không đạt | 5.000 | 0 |
| 650.000 | 19.500 | 6.500 | 13.000 |
| 1.000.000 | 50.000 | 10.000 | 40.000 |
| 1.200.000 | 60.000 | 12.000 | 48.000 |

### 1.3. Trả hàng và huỷ bill

- Bill trả hàng (mã 222) ghi số bill gốc ở `TRANSHDR.REF`. Bill gốc có được tích trong chương trình thì **trừ điểm theo tỷ lệ tiền trả lại trên bill gốc**. Trả nhiều lần thì trừ dần, trả hết thì trừ hết, đúng từng điểm.
- Chỉ trừ khi khách trả **trong số ngày cho trả hàng, tính từ ngày mua**. Mặc định **7 ngày**, khai được từ 0 đến 60 cho từng chương trình.
- Bill gốc bị huỷ (`TRANSHDR.STATUS = 'D'`, hoặc không còn trong sổ điểm của DSMART) thì trừ hết phần còn lại, không phụ thuộc số ngày (quy tắc A11). Ngày trừ là ngày hệ thống thấy bill bị huỷ.
- Khách đã tiêu hết điểm thì vẫn trừ, số dư thẻ có thể âm (người dùng chốt 25/12/2026).
- Bill gốc không đạt điều kiện thì bill trả của nó không có trong báo cáo.
- Nhiều bill cùng lúc biến khỏi sổ điểm (hơn 20 bill và hơn 5% số bill của các ngày đang đọc) là dấu hiệu DSMART dọn dữ liệu: hệ thống **không trừ**, chỉ ghi cảnh báo vào "Log".

### 1.4. Mở, đóng và job đồng bộ

| Việc | Hệ thống làm gì |
|---|---|
| 05:00 ngày bắt đầu | Tự mở chương trình và **tự bật job** "Tích điểm theo chương trình" |
| Đang chạy | Job chạy 5 phút 1 lần |
| 24:00 ngày kết thúc | Tự đóng. Sau đó vài phút đọc lượt cuối để không sót bill sát giờ, rồi không tích điểm nữa |
| Sau khi đóng, trong số ngày cho trả hàng | Job chỉ kiểm tra bill trả, bill huỷ của các bill đã tích và trừ điểm. Không cộng điểm cho ai |
| Hết số ngày đó, không còn chương trình nào khác | **Tự tắt job** |
| Bấm "Kết thúc chương trình" | Đóng ngay phút đó, không mở lại được. Bill trả vẫn trừ như trên |
| Bấm "Tạm dừng" | Bill mới chưa tính. Bấm "Chạy tiếp" thì tính bù cả bill trong lúc tạm dừng |
| Tắt job ở trang "Đồng bộ" | Dừng hẳn mọi việc, kể cả trừ điểm bill trả. Hệ thống không tự bật lại, trừ khi có chương trình khác tới giờ mở. Bật lại thì tính bù |

Sửa điều kiện, siêu thị, điểm tối đa khi chương trình đang chạy: mọi bill từ đầu chương trình được tính lại. Không sửa được khi chương trình bắt đầu từ tháng trước, vì DSMART16 chỉ giữ bill tháng này.
Chương trình đã đóng chỉ sửa được tên và email.

### 1.5. Các sheet và cột

Ô lọc: Chương trình (bắt buộc), Khoảng ngày (bỏ trống = cả chương trình, chọn được ngày quá khứ kể cả khi chương trình đã đóng), Siêu thị, Trạng thái, Chọn sheet. Có nút xuất gộp 4 sheet ra Excel và PDF.

**Chi tiết theo bill**: mỗi dòng 1 bill mua hoặc 1 lần trừ. **Dòng đỏ = bill trả hoặc huỷ.**

| Cột | Ý nghĩa |
|---|---|
| Ngày, Giờ | Lúc khách mua; dòng trả hàng là lúc trả |
| Mã điểm, Siêu thị | Nơi phát sinh bill đó. Trả hàng ở siêu thị khác thì hiện siêu thị nhận trả |
| Số bill, Bill gốc | Dòng trả hàng có số bill gốc |
| Mã thẻ, Khách hàng | Tên lấy từ danh mục thẻ, đồng bộ hàng tuần; thẻ mới có thể hiện "(Chưa xác định)" |
| Giá trị bill | Âm ở dòng trả, huỷ |
| Điều kiện, % tích | Điều kiện mà bill gốc đạt |
| Điểm khách được hưởng, Trong đó DSMART tự tích, Chương trình cộng thêm | Mục 1.2. Âm ở dòng trả, huỷ |
| Trạng thái | Đã tích; Trả lại 1 phần; Đã huỷ cả bill (trả hết hoặc bị huỷ) |
| Ghi vào DSMART | Bản này luôn là "Chưa ghi (tính thử)" |

**Theo khách hàng** (mỗi dòng 1 thẻ, nhiều điểm xếp trước) và **Theo siêu thị**: Số bill đạt = số bill được tích; Số bill trả, huỷ = số dòng trừ; Giá trị mua, Giá trị trả lại; Điểm tích, Điểm trừ;
**Điểm còn lại = Điểm tích + Điểm trừ** (điểm trừ là số âm); Trong đó chương trình cộng thêm.

**Chương trình**: các điều kiện đã khai, trạng thái, lần tính gần nhất, email gần nhất.

### 1.6. Email

- **7h30 sáng** mỗi ngày gửi số liệu ngày hôm trước tới email đã khai, kèm file Excel đủ 4 sheet. Có mã thẻ và tên khách, không có số điện thoại.
- Sáng hôm sau ngày đóng: tiêu đề "Chương trình đã đóng", kèm số luỹ kế cả chương trình.
- Sau khi đóng: chỉ gửi ngày nào có bill trả hoặc huỷ.
- Job tính điểm chưa chạy sau nửa đêm thì đợi tới 9h, sau 9h vẫn gửi kèm câu nhắc. Gửi lỗi thì thử lại tối đa 3 lần, cách nhau 10 phút. Kết quả gửi gần nhất hiện ở sheet "Chương trình".

## 2. Nguồn dữ liệu

Không có VIEW. Job đọc thẳng (chỉ đọc, `NOLOCK`) 2 bảng của DSMART16, tài khoản của nguồn "DSMART16 - Live" cần quyền SELECT:

| Bảng | Dùng để |
|---|---|
| `dbo.CRDTRANS` | Sổ điểm từng bill: số bill, thẻ, giờ, kho, giá trị `AMOUNT`, điểm DSMART tự tích `RFN_AMT` |
| `dbo.TRANSHDR` | `STATUS` (huỷ), `REF` (số bill gốc của bill trả, dạng `3098-002AK2212612005015`) |

| Bảng của HCRC | Nội dung |
|---|---|
| `dwh.LoyaltyPrograms` (HCRC_DWH) | Chương trình |
| `dwh.LoyaltyLedger` (HCRC_DWH) | Sổ điểm từng bill. `Loai`: T = tích, R = trả hàng, H = huỷ. Mỗi bill 1 dòng cho mỗi loại, nên không bao giờ cộng 2 lần |
| `app.LoyaltyMailLog` (HCRC_RP) | Email đã gửi |

DSMART16 chỉ giữ bill tháng này. Sổ điểm của HCRC giữ lại mãi, nên báo cáo xem được chương trình cũ. ETL tắt qua thời điểm sang tháng thì các bill chưa đọc của tháng trước sẽ thiếu, job ghi cảnh báo.

Code: `etl/lib/loyaltyCalc.js` (công thức), `etl/jobs/loyaltyPoints.js` (job), `etl/lib/loyaltyStore.js` (bật tắt job), `etl/routes/admin/loyaltyPrograms.js`, `etl-admin/src/pages/LoyaltyProgramsPage.jsx`,
`rp-server/lib/tichDiemRunner.js` (báo cáo), `rp-server/jobs/loyaltyMailer.js` (email).

## 3. Triển khai

Làm đúng thứ tự, CSDL trước, code sau.

1. Trên CSDL **HCRC_DWH**: chạy cả file `dwh/schema.sql`, rồi 2 lệnh cấp quyền ở cuối `dwh/grants.sql` (mục "Chương trình tích điểm").
2. Trên CSDL **HCRC_RP**: chạy cả file `rp-db/schema.sql`.
3. Đưa code lên, build lại `etl-admin` và `rp-user`.
4. Khởi động lại `hcrc-etl` và `hcrc-rp-server`.
5. `cd etl && node scripts/seedLoyaltyPointsJob.js`: tạo job, đang tắt.
6. `cd rp-server && node scripts/seedTichDiemReport.js`: tạo báo cáo ở menu "Báo cáo MKT".
7. rp-user, Hệ thống → Phân quyền: gán quyền xem báo cáo. ETL, "Vai trò": gán quyền trang "Chương trình tích điểm".

## 4. Kiểm tra

1. ETL → "Chương trình tích điểm": nhập điều kiện, bấm **"Tính thử 7 ngày gần nhất"**. Ra số bill và số điểm là đọc được DSMART. Báo lỗi quyền thì nhờ DBA cấp `SELECT` trên `dbo.CRDTRANS`, `dbo.TRANSHDR`.
2. Tạo 1 chương trình bắt đầu hôm nay: dòng "Job đồng bộ" chuyển sang "Đang bật", sau khoảng 5 phút cột "Bill đạt" có số.
3. Mở báo cáo, lấy 1 bill, đối chiếu giá trị và điểm DSMART tự tích trên DSMART, rồi tính tay theo mục 1.2.
4. Bấm "Xuất Excel gộp tất cả sheet": file có 4 sheet, dòng trả hàng màu đỏ.
