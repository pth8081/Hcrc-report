# Top 5 chi nhánh (8 báo cáo + Dashboard "Top 5 chi nhánh")

## 1. Báo cáo này làm gì

Xếp hạng 5 siêu thị cao nhất hoặc thấp nhất trong khoảng ngày đang xem. Có 8 báo cáo, là các tổ hợp của:

| Phần | Lựa chọn |
|---|---|
| Loại siêu thị | Mart, Minimart (theo cột Loại chuỗi ở "Ánh xạ Điểm - STK_ID") |
| Xếp theo | Doanh thu, Số giao dịch |
| Chiều | Cao nhất, Thấp nhất |

Mã báo cáo: `top5-<mart hoặc minimart>-<doanhthu hoặc giaodich>-<cao hoặc thap>`.

### Các cột

| Cột | Cách tính |
|---|---|
| TT | Thứ hạng 1 đến 5 |
| Siêu thị/Cửa hàng | Tên ở "Ánh xạ Điểm - STK_ID" |
| Doanh thu | Tổng doanh thu Thành viên của siêu thị trong khoảng ngày |
| Giao dịch | Tổng số bill Thành viên trong khoảng ngày. Ngày siêu thị không có doanh thu thì bill ngày đó không tính (quy tắc A10) |
| Trung bình giao dịch | Doanh thu ÷ Giao dịch, làm tròn tới đồng. Không có giao dịch thì để trống |

### Điều kiện

- Số liệu lấy từ nguồn **Thành viên**, cùng nguồn với "Báo cáo doanh thu cuối ngày HCRC (Thành viên)".
- Không tính Kho. Cửa hàng đã đóng cửa mặc định không tính; chọn "Gồm cửa hàng đã đóng cửa" thì cửa hàng đó xếp hạng cùng loại chuỗi gốc.
- **Siêu thị chưa có số trong khoảng ngày không được xếp hạng**, kể cả ở "Thấp nhất" (bản 14.97). Báo cáo có câu nhắc nêu tên các siêu thị đó.
- Hai siêu thị bằng số thì giữ thứ tự ổn định giữa các lần xem.
- Người chỉ được cấp vài siêu thị thì xếp hạng trong các siêu thị đó.
- Bỏ trống khoảng ngày là hôm nay.

### Dashboard "Top 5 chi nhánh"

Mỗi báo cáo có 2 ô: Trong ngày và Trong tháng. Tiêu đề ghi rõ chuỗi, chỉ tiêu và kỳ (bản 16.2), vd "Top 5 MART có doanh thu tháng cao nhất (Tháng 12/2026)",
"Top 5 MINIMART có số giao dịch ngày thấp nhất (28/12/2026)". Chọn nhiều ngày thì bỏ chữ "ngày", khoảng ngày nằm trong ngoặc. File Excel, PDF cùng tiêu đề. Nhóm "Realtime" hiện "Báo cáo doanh thu cuối ngày HCRC (Thành viên)" dạng bảng và biểu đồ, tự làm mới mỗi 30 giây. Để mở qua
đêm thì tự chuyển sang ngày mới (bản 14.97).

## 2. Nguồn dữ liệu

Dùng chung với `báo cáo doanh thu thành viên.md`: `doanhthu_chinhanh_thanhvien` và `giaodich_chinhanh_thanhvien`. Không có VIEW riêng.

## 3. Các bước triển khai

1. Làm xong các bước của `báo cáo doanh thu thành viên.md` (VIEW, job đồng bộ).
2. Khai "Ánh xạ Điểm - STK_ID" ở etl-admin, đủ cột Loại chuỗi.
3. Trong `rp-server`: `node scripts/seedTop5ChiNhanhReports.js`. Lệnh tạo 8 báo cáo và 1 dashboard, chạy lại được.
4. Hệ thống, "Phân quyền": gán quyền xem 8 báo cáo và quyền xem nhóm ô của dashboard cho vai trò.

## 4. Cách kiểm tra

- Mở "Báo cáo doanh thu cuối ngày HCRC (Thành viên)" cùng ngày, sắp theo doanh thu: 5 siêu thị đầu của nhóm Mart phải khớp "Top 5 Mart, Doanh thu Cao nhất".
- Số Doanh thu và Giao dịch từng siêu thị phải bằng nhau ở 2 báo cáo.
