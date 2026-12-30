# Báo cáo `bc-ton-kho-nguong` — "Tồn kho theo ngưỡng"

Tài liệu triển khai riêng cho ĐÚNG 1 báo cáo này — dành cho team IT/DBA thực
hiện từng bước. File NGẮN vì báo cáo này DÙNG LẠI NGUYÊN VẸN nguồn dữ liệu
đã có cho báo cáo "Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)" — xem `bc-ton-kho-0.md`
TRƯỚC (Bước 1+2, tạo 2 VIEW + 2 job `banhang_sku`/`tonkho_sku`) nếu chưa
từng làm báo cáo đó.

## 1. Báo cáo này làm gì

Người xem TỰ CHỌN ngay trên bộ lọc: chiều lọc (tồn **dưới** ngưỡng — sắp hết
hàng, hoặc tồn **trên** ngưỡng — tồn đọng) + mức ngưỡng (số bất kỳ) + chi
nhánh. Khác 2 báo cáo tồn kho khác:
- **"Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)"** (`bc-ton-kho-0.md`) — ngưỡng CỐ ĐỊNH
  0, có xếp hạng theo doanh số bán, không tự chọn ngưỡng được.
- **"Cảnh báo hàng tồn"** (`bc-canh-bao-ton.md`) — ngưỡng RIÊNG cho từng
  cặp (Mã hàng, Siêu thị), admin phải khai/upload trước; báo cáo này thì
  **1 ngưỡng DUY NHẤT áp dụng cho MỌI mặt hàng** đang xem, không cần khai gì
  trước — chọn xong bộ lọc là ra kết quả ngay.

Mỗi dòng kết quả: mã kho, tên kho, mã hàng, tên hàng, tồn kho hiện tại,
ngày bán cuối (tham khảo, phát hiện hàng tồn lâu không bán được).

**Cột "Tồn kho hiện tại" KHÔNG phải snapshot thô** — dùng ĐÚNG công thức
"Tồn ước tính hôm nay" Y HỆT báo cáo "Top 50 mặt hàng tồn kho trong ngày
<=0" (xem `bc-ton-kho-0.md` mục 1 cho giải thích đầy đủ):

```
Tồn ước tính hôm nay = Tồn cuối kỳ NGÀY HÔM QUA (dòng gần nhất TRƯỚC hôm nay)
                        − Số lượng bán PHÁT SINH ĐÚNG HÔM NAY
```

KHÔNG cộng lại hàng vừa nhập trong ngày (cố ý). Mặt hàng/kho CHƯA có dữ
liệu tồn kho của "hôm qua" → không xuất hiện trong báo cáo.

**Không tính Kho (bản 14.67)**: mã kho thuộc Điểm có Loại chuỗi = `KHO` ở "Ánh xạ Điểm - STK_ID" bị loại khỏi danh sách và ô chọn chi nhánh.
Loại cả mã kho cũ lẫn mới (`MaStkCu`, `MaStkMoi`). Mã kho chưa khai ánh xạ thì vẫn giữ nguyên như trước.

**Siêu thị có nhiều mã kho (bản 14.97, người dùng chốt 25/12/2026, giống báo cáo ASM)**: cộng "Tồn ước tính hôm nay" của mọi mã kho mới (`MaStkMoi`) của siêu thị đó rồi mới so với mức đã chọn, mỗi
mã hàng 1 dòng/siêu thị. Cột "Mã kho" ghi đủ các mã kho đã cộng ("10011, 20011"), cột "Tên kho" ghi tên siêu thị, "Ngày bán cuối" là ngày gần nhất trong các kho. Ví dụ mức "dưới 10", kho chính
còn 60, kho phụ 0: trước đó hiện kho phụ hết hàng, nay cộng được 60 nên không hiện. Mã kho chưa khai ở "Ánh xạ Điểm - STK_ID" thì đứng riêng 1 dòng như trước. Ô "Chi nhánh" chọn 1 mã
kho thì ra siêu thị có mã kho đó, tồn vẫn cộng đủ các kho.

**Không tính cửa hàng đã đóng cửa (bản 14.97)**: mã kho khai ở trang ETL "Cửa hàng đóng cửa" bị loại từ ngày sau ngày đóng cửa. Tới hết ngày đóng cửa vẫn tính bình thường. Báo cáo tồn kho không có ô chọn "Gồm cửa hàng đã đóng cửa".

**Giờ của số liệu (bản 16.7)**: tiêu đề ghi "Số liệu cập nhật đến HH:mm dd/mm/yyyy", là giờ job bắt đầu đọc DSMART ở lượt gần nhất, không phải giờ mở báo cáo. Quá 24 giờ chưa đồng bộ thì tiêu đề
ghi thêm "ĐÃ QUÁ 24 GIỜ CHƯA CẬP NHẬT" và web có câu cảnh báo. "Hôm nay", "hôm qua" tính theo giờ Việt Nam (trước đó từ 0 giờ tới 7 giờ sáng báo cáo lùi 1 ngày).

## 2. Việc cần làm (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Đã có 2 job `banhang_sku`/`tonkho_sku` chạy ổn (xem `bc-ton-kho-0.md` Bước 1+2) | — (dùng lại, không làm thêm nếu đã có) |
| 2 | Chạy script tạo báo cáo | IT/Dev |
| 3 | Gán quyền xem báo cáo | Admin rp-user |
| 4 | Kiểm tra báo cáo có số liệu | IT/Dev |

Thiếu bước 1 thì báo cáo **luôn hiện ra TRỐNG** — không phải lỗi, chỉ là
chưa có dữ liệu nguồn.

## Bước 2 — Tạo báo cáo

```bash
cd rp-server
node scripts/seedStockThresholdReport.js [menuCode]   # mặc định reports-mua-hang
```

Tạo `ReportId = bc-ton-kho-nguong`, `SourceType = 'stockThreshold'`,
`salesDomain = 'banhang_sku'`, `stockDomain = 'tonkho_sku'`, bộ lọc
`threshold` (kiểu `thresholdNumber`, mặc định chiều "dưới ngưỡng", giá trị
1) + `branches` (multiSelect, không chọn = tất cả chi nhánh). Chạy lại an
toàn (idempotent, khớp theo `ReportId`).

## Bước 3 — Gán quyền xem

Vào **Hệ thống → Phân quyền**, tick `bc-ton-kho-nguong` cho đúng vai trò
cần xem (script Bước 2 KHÔNG tự gán quyền).

## Bước 4 — Kiểm tra

Mở báo cáo trên rp-user → đổi "Mức tồn kiểm tra" sang 1 số vd `10`, chiều
"Dưới ngưỡng" → chỉ còn mặt hàng tồn kho **< 10** xuất hiện; đổi sang
"Trên ngưỡng" → chỉ còn mặt hàng tồn kho **> 10**. Chọn 1/vài chi nhánh ở
bộ lọc "Chi nhánh" → bảng chỉ còn đúng (các) chi nhánh đã chọn. Không chọn
chi nhánh nào → ra tất cả chi nhánh có dữ liệu tồn kho.
