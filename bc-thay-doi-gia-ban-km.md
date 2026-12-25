# Báo cáo `bc-thay-doi-gia-ban-km` — "BC thay đổi GBKM"

Tài liệu triển khai riêng cho báo cáo (bản 11.67, Phòng Mua Hàng, theo yêu
cầu người dùng, dựa trên sheet "BC thay đổi GBKM" của file mẫu thật "Mẫu
Báo Cáo PMH.xlsx") — **THIẾT KẾ LẠI HOÀN TOÀN bản mới (12/12/2026)**, xem
mục 1 để biết lý do.

## 1. Báo cáo này làm gì

Liệt kê các **chương trình khuyến mãi** đang/đã áp dụng cho từng mã hàng —
mỗi dòng là 1 chương trình, cho biết mã hàng/ngành hàng nào, áp dụng ở
vùng giá hay 1 điểm cụ thể, khoảng ngày hiệu lực (bắt đầu/kết thúc), và
trạng thái.

**Cột "Trạng thái" (bản 14.97)**, tính theo ngày hôm nay, giờ Việt Nam:

| Trạng thái | Điều kiện |
|---|---|
| Đang áp dụng | Chưa huỷ trên DSMART (`STATUS = 1`), đã tới Ngày bắt đầu, chưa qua Ngày kết thúc (ngày cuối vẫn tính là đang áp dụng) |
| Chưa bắt đầu | Chưa huỷ, Ngày bắt đầu sau hôm nay |
| Đã hết hạn | Chưa huỷ, Ngày kết thúc trước hôm nay |
| Đã huỷ | Đã tắt trên DSMART (`STATUS = 0`), bất kể ngày |
| Không rõ | DSMART ghi trạng thái khác 0 và 1 |

Trước bản này chương trình đã hết hạn vẫn ghi "Đang áp dụng", vì DSMART chỉ có 2 giá trị chưa huỷ, đã huỷ. Bộ lọc "Trạng thái" lọc đúng theo 4 mức ở trên.

**Chương trình của tháng trước (bản 14.97)**: job đọc lùi 45 ngày, kể cả qua đầu tháng, nên chương trình bắt đầu tháng trước rồi mới sửa hoặc huỷ vẫn được cập nhật.
Bắt đầu quá 45 ngày trước rồi mới sửa hoặc huỷ thì phải chạy lại script lấy bù ở mục 3 với `--restart`.

⚠️ **SỬA LỖI THẬT, THIẾT KẾ LẠI HOÀN TOÀN (12/12/2026)** — thiết kế BAN
ĐẦU (bản 11.67) dùng domain `thaydoigia_bankhuyenmai`, lọc
`RTPRPRG.DESCRIPT LIKE '%KM%'` (bảng CẢI GIÁ thường, không phải bảng
khuyến mãi) — đã **SAI HẲN kể từ 2024-03-29**: quy ước mô tả đợt cải giá
ở nguồn DSMART đã đổi, không còn ghi chữ "KM" nữa, khiến báo cáo này
TRỐNG HOÀN TOÀN cho mọi dữ liệu sau mốc đó — xác nhận qua điều tra SQL
trực tiếp trên DSMART16 (không phải lỗi ETL, VIEW nguồn thật sự không
còn khớp gì). Đây ĐÚNG như cảnh báo "⚠️ GIẢ ĐỊNH CHƯA CHỐT TUYỆT ĐỐI" đã
ghi sẵn trong thiết kế ban đầu.

**Nguồn ĐÚNG được DBA xác nhận**: `dbo.RDISCINF` — bảng CHƯƠNG TRÌNH
khuyến mãi thật (hoàn toàn khác `RTPRPRG`), có khoảng NGÀY HIỆU LỰC THẬT
(`FR_DATE`/`TO_DATE`, không phải 1 "ngày áp dụng" đơn lẻ) + phạm vi áp
dụng theo điểm (`NODE_ID`) hoặc cả vùng giá (`ZONE_CODE`, khi `NODE_ID`
rỗng).

⚠️ **KHÔNG CÒN cột "Giá cũ"/"Giá mới"/"Mô tả đợt"** (so với thiết kế cũ) —
DBA xác nhận (11-12/12/2026) **BỎ QUA** 2 cột `CHG_TYPE`/`CHG_VALUE` của
`RDISCINF` (loại giảm giá + mức giảm, KHÔNG phải giá tuyệt đối) — không có
bảng mã chính thức nào (`ALLCODE` rỗng cho nhóm này) để tra đúng ý nghĩa
từng mã `CHG_TYPE` (01-05), nên KHÔNG đoán/ước lượng (đoán sai sẽ hiện SAI
% giảm giá mà nhìn vẫn hợp lý — nguy hiểm hơn hẳn thiếu cột). `USERDEF1`-
`USERDEF9` (kiểm tra mẫu thật) cũng TRỐNG hoàn toàn — không có cột mô tả
tự do nào thay thế được "Mô tả đợt" cũ.

Domain cũ `thaydoigia_bankhuyenmai`/VIEW `vw_ThayDoiGiaBanKhuyenMai` ĐỂ
NGUYÊN (không xoá) — chỉ không còn được báo cáo này đọc nữa.

**CÓ "Giá bán thường" (tham khảo, theo xác nhận người dùng 12/12/2026)** —
KHÁC HẲN "Giá cũ"/"Giá mới" đã bỏ ở trên (2 cái đó VẪN bỏ, không liên
quan tới cột này) — đây CHỈ là giá bán THƯỜNG (ngoài khuyến mãi) đang áp
dụng tại đúng thời điểm "Ngày bắt đầu" của chương trình, để đối chiếu —
lấy từ `dbo.RTPRPRG.RTPRICE`/`A_RTPR` (CÙNG bảng/cột đã dùng cho báo cáo
"Thay đổi giá từ thời điểm"), khớp theo SKU + vùng giá + đợt cải giá GẦN
NHẤT trước đó. Trống (`—`) nếu SKU/vùng giá chưa từng có lịch sử đổi giá
— KHÔNG phải lỗi.

**2 bộ lọc ngày — ĐỘC LẬP nhau, KHÔNG dùng khái niệm "ngày cải giá"**
(khác hẳn "Thay đổi giá từ thời điểm", xem "bc-thay-doi-gia.md") — báo
cáo này có khoảng NGÀY HIỆU LỰC THẬT của chương trình, lọc được riêng
từng đầu: **"Khoảng ngày bắt đầu CT"** (lọc theo `Ngày bắt đầu` =
`FR_DATE`) và **"Khoảng ngày kết thúc CT"** (lọc theo `Ngày kết thúc` =
`TO_DATE`) — chọn 1 trong 2 hoặc cả 2, không bắt buộc điền hết. Muốn tìm
"chương trình nào đang hiệu lực đúng ngày X" cần lọc CẢ 2: "Khoảng ngày
bắt đầu CT" tới X (Ngày bắt đầu ≤ X — chương trình đã khai) VÀ "Khoảng
ngày kết thúc CT" từ X (Ngày kết thúc ≥ X — chương trình chưa hết hạn) —
chỉ lọc 1 trong 2 sẽ lẫn cả chương trình chưa bắt đầu hoặc đã hết hạn.

## 2. Nguồn dữ liệu

Domain MỚI `chuong_trinh_khuyen_mai`, VIEW MỚI `dbo.vw_ChuongTrinhKhuyenMai`
trên CSDL `DSMART16`, nguồn `dbo.RDISCINF WHERE OBJ_CODE = '05'` (áp dụng
theo mã hàng cụ thể) JOIN `dbo.SKU_DEF`/`dbo.DEPTLIST` (lấy tên hàng/ngành
hàng, ĐÚNG quy ước bắt buộc "Tên hiển thị PHẢI lấy từ bảng danh mục
nguồn") — xem SQL đầy đủ + lý do kỹ thuật tại:
`deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Chương trình khuyến mại (DSMART16).sql`

**DÙNG CHUNG gốc sửa lỗi** với domain `khuyenmai_sku_diem` (báo cáo Push
Sale, xem "bc-push-sale.md") — CÙNG đọc `RDISCINF`, nhưng domain NÀY
KHÔNG dãn theo từng siêu thị (1 dòng/chương trình, giữ nguyên
`ZONE_CODE`/`NODE_ID` thô) vì báo cáo này cần hiển thị GỌN đúng 1 dòng/
đợt — KHÁC domain của Push Sale (cần dãn theo điểm để đếm ngày áp dụng
đúng phạm vi 1 chiến dịch).

Domain KHÔNG lọc `STATUS` ở VIEW (đồng bộ MỌI chương trình, kể cả đã
huỷ) — lưu cột `TrangThai`, báo cáo tự lọc/hiển thị ở tầng ứng dụng (xem
bộ lọc "Trạng thái" ở mục 3) — tránh lỗi "chương trình bị huỷ để lại dòng
cũ sai mãi mãi" (ETL không bao giờ xoá dòng đã đồng bộ).

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy file `.sql` ở mục 2 trên CSDL `DSMART16` — kiểm tra ngay bằng 2 câu `SELECT` cuối file (phải CÓ dòng) | DBA |
| 2 | Chạy `node etl/scripts/seedChuongTrinhKhuyenMaiSync.js` (thư mục `etl/`) — tạo job đồng bộ domain `chuong_trinh_khuyen_mai`, tái dùng Nguồn dữ liệu "DSMART16 - Live" đã có | Admin etl-admin / IT-Dev |
| 3 | Chờ job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ → xem "Lần chạy gần nhất") | IT/Dev |
| 4 | Chạy `node rp-server/scripts/seedThayDoiGiaBanKmReport.js [menuCode]` (thư mục `rp-server/`) — CẬP NHẬT báo cáo `bc-thay-doi-gia-ban-km` sang domain/cột mới | Admin rp-user / IT-Dev |
| 5 | **Lấy bù chương trình cũ, chạy 1 lần** (thư mục `etl/`): `node scripts/backfillKhuyenMaiSkuDiemHistory.js --domain=chuong_trinh_khuyen_mai` để xem trước, thêm `--confirm` để ghi. Job tự động chỉ đọc 45 ngày gần nhất nên không có bước này thì thiếu mọi chương trình bắt đầu trước đó. Muốn giới hạn thì thêm `--tu-ngay=2026-01-01`. Chỉ thêm và sửa dòng, không xoá, không đụng số doanh thu | IT/Dev |

**Kiểm tra lại quyền xem** (Hệ thống → Phân quyền) — báo cáo đã có sẵn từ
bản 11.67, quyền xem (nếu đã gán) GIỮ NGUYÊN không đổi khi chạy script
này, nhưng NÊN kiểm tra thực tế trước khi báo người dùng là xong (không
giả định chắc chắn đã gán — xác nhận qua màn hình Phân quyền).

## 4. Cách kiểm tra sau khi triển khai xong

Mở báo cáo "BC thay đổi GBKM" (menu "Báo cáo Mua hàng") — phải thấy các
cột: Mã hàng/Tên hàng/Ngành hàng, Vùng giá, Điểm áp dụng (trống = cả vùng
giá), Ngày bắt đầu/Ngày kết thúc, Mã chương trình, Trạng thái, Giá bán
thường (tham khảo) — KHÔNG còn "Giá cũ"/"Giá mới"/"Mô tả đợt".

Lọc bộ lọc "Trạng thái" = "Đang áp dụng" — số dòng phải khớp với câu này trên CSDL `DSMART16`:

```sql
SELECT COUNT(*) FROM dbo.vw_ChuongTrinhKhuyenMai
WHERE TrangThai = '1' AND CAST(GETDATE() AS date) BETWEEN NgayBatDau AND NgayKetThuc;
```

## 5. Lịch sử bản 11.91/11.92 (thiết kế CŨ — đã thay thế hoàn toàn ở mục 1-4)

Bản 11.91/11.92 từng thêm/revert bộ lọc "Khoảng ngày áp dụng" riêng cho
thiết kế CŨ (domain `thaydoigia_bankhuyenmai`, cột `NgayApDung`/`MODI_DATE`)
— đã KHÔNG còn áp dụng, domain mới dùng khoảng ngày `NgayBatDau`/
`NgayKetThuc` thay thế (xem mục 2/3). Giữ mục này làm bản ghi lịch sử,
không xoá.
