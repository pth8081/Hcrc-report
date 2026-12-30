# Báo cáo `bc-canh-bao-ton` — "Cảnh báo hàng tồn"

Tài liệu triển khai riêng cho ĐÚNG 1 báo cáo này — dành cho team IT/DBA thực
hiện từng bước. File NGẮN vì báo cáo này DÙNG LẠI NGUYÊN VẸN nguồn dữ liệu
tồn kho/bán hàng đã có cho báo cáo "Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)" — xem
`bc-ton-kho-0.md` TRƯỚC (Bước 1+2, tạo 2 VIEW + 2 job `banhang_sku`/
`tonkho_sku`) nếu chưa từng làm báo cáo đó.

## 1. Báo cáo này làm gì

Đối chiếu tồn kho với 1 NGƯỠNG RIÊNG cho từng cặp (Mã hàng, Siêu thị) do
admin tự khai — khác hẳn "Top bán chạy đang tồn kho = 0" (ngưỡng CỐ ĐỊNH =
0, tự xếp hạng theo doanh số bán, không cần khai gì) và "Tồn kho theo
ngưỡng" (`bc-ton-kho-nguong.md`, 1 ngưỡng DUY NHẤT áp cho MỌI mặt hàng,
người xem tự chọn ngay trên bộ lọc, không cần khai từng cặp). Mỗi dòng kết
quả: mã kho, tên kho, mã hàng, tên hàng, nhà cung cấp, tồn kho hiện tại,
ngưỡng cảnh báo đã khai — CHỈ hiện dòng nào có ngưỡng được khai (không
khai = không xuất hiện trong báo cáo). **Đây là danh sách CẢNH BÁO, không
phải danh sách TOÀN BỘ các cặp đã khai ngưỡng** — 1 cặp (Mã hàng, Siêu
thị) đã khai ngưỡng nhưng tồn kho hiện ĐANG CAO HƠN ngưỡng (an toàn, chưa
cần cảnh báo) sẽ KHÔNG hiện dòng nào — không phải lỗi đồng bộ/ánh xạ.

**Cột "Tồn kho" KHÔNG phải snapshot thô từ domain `tonkho_sku`** — dùng
ĐÚNG công thức "Tồn ước tính hôm nay" Y HỆT báo cáo "Top 50 mặt hàng tồn
kho trong ngày <=0" (xem `bc-ton-kho-0.md` mục 1 cho giải thích đầy đủ):

```
Tồn ước tính hôm nay = Tồn cuối kỳ NGÀY HÔM QUA (dòng gần nhất TRƯỚC hôm nay)
                        − Số lượng bán PHÁT SINH ĐÚNG HÔM NAY
```

KHÔNG cộng lại hàng vừa nhập trong ngày (cố ý, để không "che" tín hiệu sắp
hết hàng). Mặt hàng/kho ĐÃ khai ngưỡng nhưng CHƯA có dữ liệu tồn kho của
"hôm qua" → không xuất hiện trong báo cáo (không mặc định = 0).

**Không tính Kho (bản 14.67)**: mã kho thuộc Điểm có Loại chuỗi = `KHO` ở "Ánh xạ Điểm - STK_ID" bị loại khỏi danh sách, kể cả khi đã khai ngưỡng cho Kho đó.
Loại cả mã kho cũ lẫn mới (`MaStkCu`, `MaStkMoi`). Mã kho chưa khai ánh xạ thì không theo dõi được.

**Siêu thị có nhiều mã kho (bản 14.97, người dùng chốt 25/12/2026, giống báo cáo ASM)**: cộng "Tồn ước tính hôm nay" của mọi mã kho mới (`MaStkMoi`) của siêu thị đó rồi mới so với ngưỡng, mỗi
mã hàng 1 dòng/siêu thị. Cột "Mã kho" ghi đủ các mã kho đã cộng ("10011, 20011"), cột "Tên kho" ghi tên siêu thị. Kho nào chưa có tồn của hôm qua thì bỏ qua kho đó. Ví dụ ngưỡng 10, kho
chính còn 60, kho phụ 0: trước đó vẫn cảnh báo kho phụ hết hàng, nay cộng được 60 nên không cảnh báo. Ô "Chi nhánh" chọn 1 mã kho thì ra siêu thị có mã kho đó, tồn vẫn cộng đủ các kho.

**Không tính cửa hàng đã đóng cửa (bản 14.97)**: mã kho khai ở trang ETL "Cửa hàng đóng cửa" bị loại từ ngày sau ngày đóng cửa. Tới hết ngày đóng cửa vẫn tính bình thường. Báo cáo tồn kho không có ô chọn "Gồm cửa hàng đã đóng cửa".

**Giờ của số liệu (bản 16.7)**: tiêu đề ghi "Số liệu cập nhật đến HH:mm dd/mm/yyyy", là giờ job bắt đầu đọc DSMART ở lượt gần nhất, không phải giờ mở báo cáo. Quá 24 giờ chưa đồng bộ thì tiêu đề
ghi thêm "ĐÃ QUÁ 24 GIỜ CHƯA CẬP NHẬT" và web có câu cảnh báo. "Hôm nay", "hôm qua" tính theo giờ Việt Nam (trước đó từ 0 giờ tới 7 giờ sáng báo cáo lùi 1 ngày).

## 2. Việc cần làm (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Đã có 2 job `banhang_sku`/`tonkho_sku` chạy ổn (xem `bc-ton-kho-0.md` Bước 1+2) | — (dùng lại, không làm thêm nếu đã có) |
| 2 | Chạy script tạo báo cáo | IT/Dev |
| 3 | Admin khai/upload danh sách ngưỡng cảnh báo | Admin etl-admin |
| 4 | Gán quyền xem báo cáo | Admin rp-user |
| 5 | Kiểm tra báo cáo có số liệu | IT/Dev |

Thiếu bước 1 hoặc bước 3 thì báo cáo **luôn hiện ra TRỐNG** — không phải
lỗi, chỉ là chưa có dữ liệu nguồn/chưa khai ngưỡng.

## Bước 2 — Tạo báo cáo

```bash
cd rp-server
node scripts/seedStockAlertReport.js [menuCode]   # mặc định reports-mua-hang
```

Tạo `ReportId = bc-canh-bao-ton`, `SourceType = 'stockAlert'`,
`salesDomain = 'banhang_sku'`, `stockDomain = 'tonkho_sku'`. Chạy lại an
toàn (idempotent, khớp theo `ReportId`).

## Bước 3 — etl-admin: khai ngưỡng cảnh báo

Vào **"Cảnh báo hàng tồn"** (menu `stock-alert-thresholds`, yêu cầu quyền
SỬA ngay cả để xem — `editOnly`) — 2 cách:

1. **Upload Excel** — tải file mẫu (nút "Tải file mẫu"), điền cột `MaHang`,
   `MaDiem` (mã siêu thị), `NguongCanhBao` (số), tuỳ chọn `TenHang` (chỉ để
   hiển thị, không ảnh hưởng đối chiếu — để trống thì báo cáo tự lấy tên
   hàng thật từ domain tồn kho) → Nhập. Mặc định cập nhật/thêm theo
   khoá `(MaHang, MaDiem)`, mã không có trong file giữ nguyên; chọn "Thay toàn bộ"
   thì danh sách đúng bằng file, siêu thị không có trong file cũng bị xoá (có hỏi lại, bản 16.9).
   **Cột "Nhà cung cấp" KHÔNG cần điền** (bản 12.99, theo yêu cầu người
   dùng) — báo cáo TỰ ĐỘNG tra đúng NCC thật của mã hàng qua
   `lib/supplierLookup.js` (dòng nhập hàng GẦN NHẤT của mã hàng đó trong
   domain `nhaphang_sku_nganhhang`, vốn có sẵn JOIN `dbo.SUPPLIER`; mã
   không có ở đó thì tra phiếu nhập cũ ở domain `don_dat_hang`, bản 16.0) — mã
   hàng CHƯA nhập hàng trong 2 năm gần nhất (`SUPPLIER_LOOKBACK_DAYS`) sẽ
   hiện trống (không phải lỗi). File cũ còn cột `NhaCungCap` gõ tay vẫn
   nhập được bình thường (tương thích ngược), nhưng giá trị gõ tay CHỈ
   dùng làm dự phòng khi tra cứu tự động không ra kết quả.
2. **Sửa/thêm 1 dòng** — form ngay dưới bảng, dùng khi chỉ cần thêm/sửa
   1-2 mặt hàng, không cần chuẩn bị lại cả file.

Người dùng bị giới hạn phạm vi siêu thị (`storeScope`, xem bản 8.69) chỉ
khai/thấy được ngưỡng của ĐÚNG các siêu thị trong phạm vi được gán — import
file có dòng NGOÀI phạm vi bị API từ chối cả file (400, không ghi gì).

## Bước 4 — Gán quyền xem

Vào **Hệ thống → Phân quyền**, tick `bc-canh-bao-ton` cho đúng vai trò cần
xem (script Bước 2 KHÔNG tự gán quyền).

## Bước 5 — Kiểm tra

Mở báo cáo trên rp-user → đủ các mặt hàng ĐÃ khai ngưỡng (bước 3) VÀ có đủ
dữ liệu tồn kho của "hôm qua" (domain `tonkho_sku`) → cột "Tồn kho" khớp
đúng công thức "tồn hôm qua trừ bán hôm nay" (xem mục 1, KHÔNG phải số
snapshot thô mới nhất — đối chiếu tay bằng cách lấy tồn cuối kỳ hôm qua
trừ SL bán hôm nay của đúng mã hàng/siêu thị đó), cột "Ngưỡng cảnh báo"
khớp đúng số đã khai. Mặt hàng đã khai ngưỡng nhưng KHÔNG có dữ liệu tồn
kho của hôm qua (sai `MaHang`/`MaDiem`, hoặc kho đó chưa có job đồng bộ)
→ không xuất hiện trong báo cáo (không báo lỗi) — đối chiếu lại đúng mã
đã khai. Cột "Nhà cung cấp" hiện đúng NCC thật đã nhập hàng gần nhất (dù
Bước 3 không điền gì) — mặt hàng hiện trống ở cột này là CHƯA từng nhập
hàng trong 2 năm gần nhất (domain `nhaphang_sku_nganhhang` và `don_dat_hang`), không phải
lỗi.
