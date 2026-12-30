# Quy tắc hệ thống HCRC Report

Danh sách quy tắc người dùng đã chốt. **Làm việc gì cũng phải đối chiếu file này** trước khi làm và trước khi
báo xong. Lập ngày 22/12/2026.

- Mỗi quy tắc có số cố định (`A1`, `B2`...) để trao đổi cho nhanh. Bỏ quy tắc thì ghi "đã bỏ", không dùng lại số.
- Người dùng nói quy tắc mới, hoặc đổi quy tắc cũ: sửa file này ngay trong cùng lần làm việc.
- Yêu cầu mới trái với quy tắc ở đây: hỏi lại trước khi làm, không tự chọn.
- Cột "Kỹ thuật" trỏ tới mục có chi tiết cách làm. `CM` = `CLAUDE.md`.

## A. Số liệu báo cáo

| Số | Quy tắc | Ngoại lệ, ví dụ | Kỹ thuật |
|---|---|---|---|
| A1 | **Không tính Kho.** Báo cáo chỉ lấy Mart và Minimart. Kho xác định theo cột Loại chuỗi ở "Ánh xạ Điểm - STK_ID" | Được tính Kho: 2 "Báo cáo tổng hợp doanh thu siêu thị" (HCRC, LĐTĐ) và các báo cáo đặt hàng, nhập hàng, vì hàng có nhập về Kho. "Báo cáo trạng thái mã hàng theo kho" vẫn liệt kê Kho (người dùng đồng ý 22/12/2026). Báo cáo tồn kho không tính Kho. Báo cáo khác muốn tính Kho phải được yêu cầu riêng | CM "LOẠI TRỪ Kho" |
| A2 | **Khai siêu thị nào chỉ hiện siêu thị đó.** Chỉ tiêu, chiến dịch áp dụng cho siêu thị hoặc loại chuỗi nào thì báo cáo chỉ lấy đúng các siêu thị đó | Khai Mart thì không được có doanh thu Minimart | `bc-*.md` từng báo cáo |
| A3 | **Không đoán công thức.** Chưa rõ công thức, nguồn số liệu thì hỏi, hoặc gửi câu lệnh kiểm tra, trước khi làm | | |
| A4 | **Tên phải lấy từ danh mục thật**: siêu thị, mã hàng, ngành hàng, nhà cung cấp. Không để trống, không hiện mã thay tên | Siêu thị chưa khai tên thì hiện "mã (chưa khai tên)" | CM "Tên hiển thị" |
| A5 | **Giữ nguyên nội dung đã nhập** ở file chỉ tiêu khi lên báo cáo, không tự đổi | Cột HOT nhập chữ gì hiện đúng chữ đó, không đổi thành "x" | `bc-forecast-post.md` |
| A6 | **Làm tròn xuống** ở cột "TB 15 ngày" và "Tổng 15 ngày cao nhất" của Forecast Post: 19,99 thành 19 | Chỉ 2 nhóm cột này. Báo cáo khác vẫn làm tròn thông thường | `bc-forecast-post.md` |
| A7 | **Doanh số toàn hệ thống** là toàn chuỗi Mart và Minimart; các số còn lại theo siêu thị đang chọn | Báo cáo ASM. Tài khoản chỉ được xem một số siêu thị thì cột này để trống (quy tắc A12) | `bc-asm.md` |
| A8 | **Cửa hàng đóng cửa** khai theo **mã kho** ở ETL. Báo cáo doanh thu mặc định không tính, chọn "Gồm cửa hàng đã đóng cửa" thì hiện nhóm riêng và cộng vào tổng | Chỉ áp dụng với cửa hàng đã đóng, siêu thị đang mở không đổi. Tới hết ngày đóng cửa vẫn tính bình thường. Chưa khai ở trang Ánh xạ thì số bill đếm theo mã kho, chỉ gồm bill bán lẻ (bản 14.96). "Báo cáo tự do", "Hỏi đáp AI" và nhóm báo cáo tồn kho cũng không tính (bản 14.97); ASM vẫn tính theo đúng danh sách siêu thị đã nhập Báo cáo ASM vẫn tính cửa hàng đã đóng, để so sánh với quá khứ (chốt 25/12/2026) | `rp-server/lib/closedStores.js`, `bc-doanh-thu-tong-hop-hcrc.md` |
| A9 | **Giá bán: có giá khuyến mại thì lấy giá khuyến mại, không có mới lấy giá thường.** API trả giá này ở trường `giaApDung`. **Nhiều khuyến mại cùng lúc (cả vùng, riêng siêu thị) thì lấy giá thấp nhất, giống quầy thu ngân** (người dùng chốt 23/12/2026) | Khuyến mại phải mua đủ số lượng thì không tính. Theo vùng giá của kho bán hàng (mã kho bắt đầu bằng 1), không theo kho chế biến | `deploy/api/api-gia-ban-cho-doi-tac.md` |
| A10 | **Không có doanh thu thì không tính bill.** Siêu thị ngày nào không có doanh thu theo **mã kho mới (STK mới)** thì bill ngày đó cũng không tính (người dùng chốt 24/12/2026) | Điểm 278 đổi kho 12781 sang 12782: bill năm trước ở kho cũ không tính. Áp dụng mọi báo cáo đếm bill theo siêu thị; "Báo cáo tự do" và "Hỏi đáp AI" chưa áp dụng | `rp-server/lib/closedStores.js:revenueDaysOf()` |
| A11 | **Đơn đã huỷ không được tính vào báo cáo nào**, kể cả huỷ sau khi đã lên báo cáo. Mã hàng nằm trong đơn huỷ cũng phải loại (người dùng chốt 24/12/2026) | Phiếu cũ hơn 7 ngày mới huỷ: 4 báo cáo "Doanh thu cuối ngày" và các báo cáo cùng nguồn chưa trừ. Phiếu cuối tháng trước huỷ trong mùng 1 đến mùng 5 thì vẫn trừ (bản 14.97). Từ ngày 11, mỗi đêm soát lại cả tháng trước với DSMART16_EOM (bản 16.8, người dùng yêu cầu 30/12/2026: *"đảm bảo ko còn lỗi này từ các tháng sau"*), trừ các nguồn không có bản lưu. Không đụng 4 báo cáo "Doanh thu cuối ngày". Các tháng trước nữa không tự sửa lại. | `hướng_dẫn_báo_cáo.md` mục 16.3 |
| A12 | **Tài khoản được cấp siêu thị nào thì chỉ thấy số của siêu thị đó**, ở mọi báo cáo, file xuất, email, dashboard, ô chọn siêu thị, "Báo cáo tự do", "Hỏi đáp AI". Bảng giá, chương trình khuyến mại, danh mục hàng thì xem chung (người dùng duyệt 25/12/2026) | Tài khoản có nơi làm việc "Siêu Thị" mà chưa xác định được siêu thị nào thì không xem được số, kèm câu nhắc liên hệ quản trị. Email tự động theo phạm vi của người tạo lịch; người tạo bị khoá thì dừng lịch và báo quản trị | `rp-server/lib/storeScope.js`, `hướng_dẫn_báo_cáo.md` mục 16.5 |
| A13 | **So với năm trước (LFL, cùng kỳ, Y-1) là đúng các ngày đang chọn, lùi 1 năm**, ở mọi báo cáo (người dùng chốt 25/12/2026) | Chọn 01/01 đến 17/02/2026 thì so với 01/01 đến 17/02/2025. Ngày 29/02 thì năm trước lấy 28/02. MTD-1 của "Báo cáo kinh doanh theo tuần" là từ đầu tháng tới ngày đang xem của năm trước. Chữ "LFL" ở dòng tổng của MTD theo kế hoạch, Kế hoạch nhập hàng và Ngành hàng BRG là nhóm siêu thị không gồm NSO, không phải kỳ so sánh | `rp-server/lib/comparePeriods.js:lastYearOf()` |
| A14 | **Tích điểm chỉ tính bill bán lẻ có quẹt thẻ**, không tính bán buôn. Tính và ghi điểm theo từng bill, không cộng gộp nhiều bill trong ngày. % khai là tổng khách được hưởng, đã gồm % DSMART tự tích; khách trả hàng thì chương trình chỉ trừ phần nó đã cộng. "Điểm trước khi tích" đã trừ điểm khách tiêu ở chính bill đó; khách có nhiều bill thì bill sau nối tiếp bill trước, coi như điểm chương trình đã cộng dù chưa ghi vào DSMART. Để trống ô % DSMART thì hệ thống tự nhận % DSMART của từng bill và cộng cho đủ đúng % đã khai. Chương trình theo danh sách thẻ thì chỉ thẻ trong danh sách được tính (người dùng chốt 25/12/2026) | Khai 5%: thẻ DSMART 1% cộng 4%, thẻ 2% cộng 3%, đều đủ 5%; trả hàng trừ phần đã cộng | `bc-tich-diem.md` mục 1 |
| A15 | **Ghi điểm tích điểm sang DSMART phải do IT bật cho từng chương trình.** MKT kích hoạt thì chưa đồng bộ; MKT tạm dừng thì đồng bộ dừng theo; chạy tiếp thì IT phải bật lại. Bill mua trong lúc chờ IT hoặc tạm dừng vẫn được cộng bù, tính theo ngày mua (người dùng chốt 28/12/2026) | MKT kích hoạt ngày 1, IT bật ngày 3: bill ngày 1, 2 vẫn được cộng | **Chưa code.** Khi được bảo làm thì đưa logic cho người dùng xác nhận trước. `bc-tich-diem.md` mục 1.11 |
| A16 | **Chương trình tặng voucher không đồng bộ gì sang DSMART, mặc định luôn chặn** (người dùng chốt 28/12/2026). Chương trình khai bằng voucher mệnh giá thì chỉ lên báo cáo. Mỗi bill được 1 voucher theo mức bill; khách trả 1 phần thì xét lại theo số tiền còn lại, trả hết hoặc huỷ thì không còn được tặng; bill nằm trong cả chương trình tích điểm và voucher thì được cả hai | Bill 2.150.000 được voucher 100.000, trả 1.300.000 còn 850.000 thì giữ voucher 50.000. Không có nút nào mở đồng bộ, kể cả IT ở quy tắc A15 | Bản 15.9, CSDL tự chặn (`CK_LoyaltyLedger_VoucherKhongGhi`). Khi làm phần ghi điểm phải bỏ qua mọi dòng `HinhThuc = 'VOUCHER'`. `bc-tich-diem.md` mục 1.12 |
| A17 | **Danh sách mã hàng "B2B trong lẻ" và "Giá trị điều kiện" chỉ khai 1 nơi, mọi báo cáo dùng chung** (người dùng chốt 29/12/2026) | "Theo dõi doanh thu MTD theo kế hoạch" và "Theo dõi doanh thu MTD theo siêu thị". Sửa ở etl-admin thì cả 2 báo cáo đổi theo | `bc-doanhthu-mtd-ke-hoach.md` 1.2 |
| A18 | **Phát voucher giấy ở quầy và đối soát nằm trong báo cáo "Chương trình tặng voucher - tích điểm khách hàng", chỉ có ở chương trình tặng voucher** (người dùng chốt 30/12/2026). Danh sách bill được tặng lấy từ chính chương trình đã khai. Voucher tặng cho **mọi bill bán lẻ đạt điều kiện, kể cả khách không có thẻ**; tích điểm thì chỉ khách có thẻ (A14). Thu ngân đăng nhập trang báo cáo, siêu thị lấy theo tài khoản đồng bộ từ HWS. **Quét mã voucher là bắt buộc. Nhập 8 số cuối của bill thì khai bắt buộc hay không theo từng chương trình, mặc định không bắt buộc.** Số điện thoại khách không bắt buộc. Hệ thống tự đối soát, 7h30 sáng gửi email cho MKT. Thu ngân phát đúng mức lúc đó thì MKT sửa điều kiện sau không bị tính là phát sai. Không gửi SMS, Zalo. **Trang chỉ cấp phát và ghi nhận: không thu hồi, không đổi trạng thái voucher, báo cáo không ghi chữ "thu hồi" mà ghi "Tiền voucher tặng thay đổi" và "Tiền voucher tặng còn lại".** **Khách trả hàng sau khi đã nhận voucher thì chấp nhận phần tặng thừa, không lấy lại voucher, không trừ tiền trả khách; MKT theo dõi qua báo cáo.** **Trang chỉ yêu cầu 8 số cuối trong mọi trường hợp; chưa thấy bill vẫn phát theo 8 số đó, không hỏi số tiền, bill về hệ thống tự ghép khi khớp 8 số cuối; bill đã nhận voucher thì báo và chặn (bản 17.5, thay cho nhập đủ 18 ký tự của bản 17.4). Nút xác nhận không phụ thuộc nút "Tìm bill"; tìm không thấy thì hiện dòng cần lưu chính xác 8 số cuối của bill rồi cho xác nhận phát (bản 17.6).** **Khách chỉ được nhận voucher trong 60 phút sau khi mua, số phút sửa được ở từng chương trình: tìm thấy bill quá giờ thì không cho phát, không tìm thấy bill thì cho nhập số và phát; bill về mà đã quá giờ thì báo cáo ghi "Phát quá 60 phút" để MKT kiểm tra (bản 17.7).** **Vẫn cho gõ tay mã voucher nhưng phải ghi lại là gõ tay và hiện trong báo cáo** (người dùng chốt 30/12/2026, bản 17.2) | Chọn chương trình tích 5% thì không có cột "Tình trạng phát" và các sheet đối chiếu. Thu ngân bỏ trống số bill thì báo cáo ghi "Đã phát, không có số bill" và bill của khách vẫn ghi "Chưa phát" | Đã áp dụng từ bản 17.0, `bc-tich-diem.md` mục 1.13. Claude đề xuất, có trong demo hoặc làm thêm: khai dải mã voucher, phát sau giờ mua hơn 15 phút là "phát trễ". Không ghi gì sang DSMART (A16). Bản 17.1: trang đọc DSMART bằng tài khoản riêng của report, chỉ đọc, không dùng chung với API; lần phát lưu ở HCRC_RP (người dùng chốt 30/12/2026) |

## B. Trình bày và xuất file

| Số | Quy tắc | Ngoại lệ, ví dụ | Kỹ thuật |
|---|---|---|---|
| B1 | **Sheet nào cũng có tiêu đề, khoảng ngày lấy số và "Số liệu cập nhật đến HH:mm dd/mm/yyyy"**, trên web, Excel, PDF, email, dashboard | Áp dụng cho MỌI báo cáo (người dùng yêu cầu 30/12/2026, bản 16.7). Giờ cập nhật là giờ job bắt đầu đọc DSMART ở lượt gần nhất, không phải giờ mở báo cáo, vì job có thể chạy nhanh hay chậm. Báo cáo lấy nhiều nguồn: ghi giờ nguồn chính, nguồn nào cũ hơn thì ghi thêm trong ngoặc. Quá 24 giờ chưa cập nhật thì có câu cảnh báo (thẻ khách hàng: 8 ngày, vì job chạy hàng tuần). Báo cáo lấy thẳng từ API, hoặc job chưa chạy lần nào: ghi "Lấy báo cáo lúc ..." | CM "TIÊU ĐỀ" |
| B2 | **Tên file xuất ra luôn có ngày dạng `dd.mm.yyyy`** | Không lọc ngày thì dùng ngày xuất | CM "TIÊU ĐỀ" |
| B3 | **Báo cáo chiến dịch phải có tên chiến dịch** trong tiêu đề và tên file | Push Sale, Forecast Post, Weekly Post, và báo cáo chiến dịch làm sau này | |
| B4 | **Báo cáo nhiều sheet bắt buộc có nút xuất gộp**, cả Excel và PDF | Kể cả báo cáo chỉ có 2 sheet. PDF quá 50.000 dòng thì báo lý do và nhắc xuất Excel (bản 14.95) | CM "NHIỀU SHEET" |
| B5 | **Web hiện tối đa 200 dòng và luôn ghi rõ báo cáo có tổng bao nhiêu dòng, phải bấm "Xuất Excel" để lấy đủ** (người dùng chốt 30/12/2026). File Excel luôn đủ dòng, quá 1 triệu dòng thì tự chia sheet "Phần 1, Phần 2..." | Áp dụng cả báo cáo có dòng nhóm, vẫn giữ dòng Tổng cộng. Không cắt báo cáo có biểu đồ và 4 báo cáo "Doanh thu cuối ngày". PDF tối đa 50.000 dòng. Quá 5 triệu dòng thì báo chọn ít ngày hơn, không cắt bớt. Email và Dashboard tối đa 500.000 dòng, bị cắt thì tiêu đề ghi rõ | CM "200 dòng" |
| B6 | **File gửi email phải đủ dòng**, không cắt | | CM "TIÊU ĐỀ" |
| B7 | **Màu sắc giống nhau** trên web, Excel, PDF. Có file mẫu thì theo đúng file mẫu | | `bc-asm.md` |
| B8 | **Không tự bỏ cột, bỏ thông tin** đã được nghiệp vụ xác nhận. Thấy trùng thì hỏi | | |

## C. Nhập file chỉ tiêu, danh mục

| Số | Quy tắc | Ngoại lệ, ví dụ | Kỹ thuật |
|---|---|---|---|
| C1 | **Mặc định**: dòng trùng thì cập nhật, dòng mới thì thêm, dòng không có trong file thì giữ nguyên | | `hướng_dẫn_báo_cáo.md` 16.1 |
| C2 | **"Thay toàn bộ" là tuỳ chọn, mặc định không chọn**, luôn hỏi lại trước khi xoá. **Chọn thì danh sách đúng bằng file, kể cả file 1 dòng** (người dùng chốt 30/12/2026, trước đây chỉ thay siêu thị có trong file). Ngoại lệ: chỉ tiêu theo tháng chỉ thay các tháng có trong file; trang theo chiến dịch chỉ thay chiến dịch đang mở; sheet không có dòng nào thì giữ nguyên; người được giao một số siêu thị thì chỉ thay siêu thị của mình | Cảnh báo hàng tồn đang có 9.079 dòng, nhập file 1 dòng: còn đúng 1 dòng | như trên |
| C3 | **File thiếu cột nào thì giữ giá trị cũ** của cột đó | Muốn sửa 1 cột chỉ cần file có cột khoá và cột đó | như trên |
| C4 | **Chỉ tự loại dòng trùng khi giống hệt 100%.** Cùng mã hàng nhưng khác siêu thị, khác Mart/Minimart thì nhập bình thường, kể cả khác giá. **Trùng mà khác nội dung thì hỏi người nhập, có đồng ý loại trừ không** (người dùng chốt 23/12/2026): đồng ý thì trong mỗi cặp giữ dòng ghi trước, bỏ dòng ghi sau và báo lại. Không đồng ý thì: **Weekly Post, Push Sale, Forecast Post** nhập hết (Weekly Post và Push Sale: báo cáo cộng chỉ tiêu, hàng bán và tồn kho tính 1 lần, giá trị tồn theo giá thấp nhất; Forecast Post: hiện đủ từng dòng); **các trang khác** huỷ để sửa file, vì mỗi trường hợp chỉ có 1 số. **Ánh xạ Điểm - STK_ID** không hỏi, chặn cả file. Forecast Post: khác đơn vị, hoặc mã tạm ("Hàng mới") khác tên, là 2 mặt hàng khác nhau, nhập đủ, không hỏi. File thiếu cột nên không rõ sửa dòng nào thì vẫn nhập và cảnh báo; Weekly Post chỉ bỏ qua và báo lại khi không biết số lượng là của Mart hay MiniMart | Forecast Post: mã 2002306816 bán "L" và "Thùng/24": nhập đủ 2 dòng. Push Sale: mã 1002047738 khai 2 dòng "All" khác doanh số: hỏi loại trừ hay nhập hết. Chỉ tiêu tháng: 1 siêu thị 2 số cùng tháng: hỏi loại trừ hay huỷ | `hướng_dẫn_báo_cáo.md` 16.1, `bc-forecast-post.md`, `bc-brg-weekly-post.md`, `bc-push-sale.md` |
| C5 | **Mã Core khi nhập Tồn min ASM**: đã nhập thì giữ; chưa nhập thì tra "Danh sách hàng Core", hỏi đồng ý rồi mới điền | | `bc-asm.md` |
| C6 | **Trang nhập chỉ tiêu phải ghi rõ** dùng cho báo cáo nào và ý nghĩa từng cột | | CM "Chỉ tiêu" |
| C7 | **File chỉ tiêu theo ngày ghi ngày thiếu số 0 thì hệ thống tự hiểu, nhưng luôn hỏi lại tháng trước khi nhập** (người dùng chốt 30/12/2026) | `2027101` là 01/01/2027: hỏi "File này là chỉ tiêu tháng 01/2027 đúng không?" | `hướng_dẫn_nghiệp_vụ_etl.md` "Chỉ tiêu Lãnh đạo Tập đoàn" |

## D. Giao diện

| Số | Quy tắc | Ngoại lệ, ví dụ | Kỹ thuật |
|---|---|---|---|
| D1 | **Nút bấm phải khoá và đổi chữ** "Đang ..." trong lúc xử lý | | CM "nút bấm" |
| D2 | **Bảng có nút Xoá phải có chọn nhiều** và xoá hàng loạt. **Trang nhập chỉ tiêu: nút xoá hàng loạt nằm ngay trên bảng** (người dùng chốt 30/12/2026) | | CM "checkbox" |
| D3 | **Trang kết nối phải có nút "Nhân bản"** cạnh nút "Sửa" | Đối tác API nhân bản thì luôn cấp key mới. Job nhân bản luôn ở trạng thái tắt. Nguồn dữ liệu API nhân bản thì để trống mã siêu thị (bản 14.97) | CM "Nhân bản" |
| D4 | **Hộp thoại phải dùng được trên điện thoại**, phủ đúng màn hình | | CM "modal" |

## E. Tài liệu

| Số | Quy tắc | Ngoại lệ, ví dụ | Kỹ thuật |
|---|---|---|---|
| E1 | **Mỗi báo cáo 1 file hướng dẫn riêng** `bc-*.md`, ghi đủ mọi công thức và điều kiện, đủ để dựng lại trên máy chủ mới | | CM mục đầu |
| E2 | **Có nghiệp vụ mới phải cập nhật "Hướng dẫn nghiệp vụ"** ở report, ETL, API ngay trong cùng bản | | CM "Hướng dẫn nghiệp vụ" (2 mục) |
| E3 | **Nghiệp vụ mới phải dạy cho "Hỏi đáp AI"**. Dữ liệu khách hàng cá nhân thì chặn, không gửi ra ngoài | | CM "Hỏi đáp AI" |
| E4 | **Tài liệu API để ở `deploy/api/`**, có mục lục ghi gửi cho ai. Phần nội bộ không gửi đối tác | | CM "deploy/api" |

## F. Cách làm việc

| Số | Quy tắc | Ngoại lệ, ví dụ | Kỹ thuật |
|---|---|---|---|
| F1 | **Phải có review độc lập**, có lỗi thì sửa và review lại đến khi sạch, rồi mới merge | | CM "review" |
| F2 | **Chỉ merge vào `main` khi người dùng đồng ý** | Đã dặn "review sạch thì merge" thì không hỏi lại | |
| F3 | **Merge xong phải báo số phiên bản và gửi ngay hướng dẫn triển khai** trong chat, đúng thứ tự, có đổi CSDL hay không, khởi động lại dịch vụ nào, cách kiểm tra. **Có chạy VIEW/SQL thì ghi rõ tên VIEW, máy chủ, CSDL, tên file và file đó ở đâu** | Hướng dẫn ngắn gọn, chỉ ghi phải chạy gì. Người dùng dặn 24/12/2026: nói rõ chạy view nào, tên gì, ở đâu | CM "Merge xong" |
| F4 | **CSDL làm trước, code làm sau** nếu bản đó có thêm bảng/cột | Làm ngược từng khiến không ai đăng nhập được | CM "Merge xong" |
| F5 | **Không đụng số liệu lịch sử doanh thu, giao dịch** của 4 báo cáo "Doanh thu cuối ngày". Bắt buộc phải làm thì cảnh báo rõ, hỏi trực tiếp, chọn giờ thấp điểm | Quét lại từng làm trống số cùng kỳ năm trước trên hệ thống thật | CM "LỊCH SỬ" |
| F6 | **Phát hiện lỗi giống nhau thì rà hết các báo cáo**, sửa một lần, không chờ người dùng báo từng cái | | |
| F7 | **Có yêu cầu chưa làm thì phải nói rõ**, không tự bỏ qua | | |
| F8 | **Sửa báo cáo này không được ảnh hưởng báo cáo đang chạy khác, nhất là 4 báo cáo "Doanh thu cuối ngày"**. Không có vấn đề thì không sửa (người dùng dặn 25/12/2026) | Sửa code dùng chung thì phải so số liệu trước và sau của các báo cáo khác | |
