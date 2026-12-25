# Mục lục tài liệu API (`deploy/api/`)

Theo yêu cầu người dùng (bản 11.14) — mọi tài liệu liên quan tới API cho
đối tác ngoài (api-server) tập trung về đúng thư mục này, kèm ghi rõ
từng tài liệu dùng cho phần nào/gửi cho ai, tránh nhầm lẫn/gửi sai tài
liệu cho đối tác.

**Phiên bản hiện tại** (cập nhật 25/12/2026, bản 14.97). Đối tác đang giữ bản cũ thì gửi lại:

| Tài liệu | Phiên bản | Đổi gì |
|---|---|---|
| `api-gia-ban-cho-doi-tac.md` | 1.1 | Lỗi 409, 503; giá 0 đồng trả 404; mã vạch đã chuyển mặt hàng |
| `api-ton-kho-cho-doi-tac.md` | 1.5 | Không trả Kho; sửa mô tả `ngay` |
| `api-voucher-check-redeem-gui-doi-tac.md` | 1.1 | Chặn voucher hết hạn; `expiryDate` đúng giờ |
| `api-voucher-kiem-tra-gui-doi-tac.md` | 1.1 | Như trên |
| `api-voucher-redeemed-gui-doi-tac.md` | 1.1 | `DUE_DATE` đúng giờ; sửa mô tả `StkId`, lượt bị huỷ |
| `Tài liệu API Giá Bán Buôn DSmart.md` / `.docx` | 25/12/2026 | "ALL" kèm danh sách rỗng trả 400 |
| `api-san-luong-ban-sku-cho-doi-tac.md` | 1.3 | Không đổi |

Hai file giá bán, tồn kho có phần "(NỘI BỘ)" ở cuối: cắt bỏ trước khi gửi.

| File | Dùng cho | Gửi cho ai |
|---|---|---|
| `api-gia-ban-cho-doi-tac.md` | API tra giá bán theo mã hàng, tra ĐÚNG 1 mã/1 siêu thị mỗi lần quét (`GET /api/v1/reports/gia-ban/run`) | Đối tác ngoài (vd BRG Scan and Checkout) |
| `api-ton-kho-cho-doi-tac.md` | API tồn kho LIVE toàn hệ thống, mọi siêu thị, đã loại trừ Kho (`GET /api/v1/reports/ton-kho/run`) | Đối tác ngoài |
| `api-san-luong-ban-sku-cho-doi-tac.md` | API số lượng bán theo mã hàng, theo ngày, theo siêu thị, đã loại trừ Kho (`GET /api/v1/reports/san-luong-ban-sku/run`) | Đối tác nội bộ "HCRC Workspace" |
| `api-voucher-check-redeem.md` | Tài liệu triển khai ĐẦY ĐỦ (bước setup CSDL/grant quyền/cấu hình) cho API check/redeem voucher `POST /api/v1/vouchers/check`\|`redeem` — có chi tiết nội bộ | **Nội bộ** team IT/DBA HCRC — KHÔNG gửi đối tác |
| `api-voucher-check-redeem-gui-doi-tac.md` | Bản RÚT GỌN của tài liệu trên — hợp đồng CẢ 2 API `/check` VÀ `/redeem` (request/response/mã lỗi), không có chi tiết triển khai nội bộ | Đối tác ngoài ĐƯỢC CẤP quyền xác nhận thu hồi thật (app quét/thu hồi voucher tại quầy) |
| `api-voucher-kiem-tra-gui-doi-tac.md` | Bản TÁCH RIÊNG (bản 12.33, theo yêu cầu người dùng — tránh đối tác chỉ có quyền kiểm tra hiểu nhầm là được phép thu hồi) — CHỈ tài liệu hoá `POST /api/v1/vouchers/check`, không có `/redeem` | Đối tác ngoài CHỈ được cấp quyền kiểm tra trạng thái (tự cập nhật vào CSDL nội bộ của đối tác, KHÔNG xác nhận thu hồi qua HCRC) |
| `api-voucher-redeemed-gui-doi-tac.md` | API tra cứu voucher ĐÃ THU HỒI (feed cho đối tác, dùng con trỏ `sinceId`) | Đối tác ngoài |
| `api-thong-bao-duong-dan-da-may-chu.md` | Tài liệu NGẮN thông báo URL khi hệ thống có NHIỀU máy chủ DSMART (vd HCRC + Fuji) — đối tác dùng đúng URL cho đúng chi nhánh | Đối tác ngoài (gửi KÈM 1 trong các tài liệu voucher ở trên, không dùng riêng lẻ) |
| `hướng_dẫn_nghiệp_vụ_api.md` | Nội dung trang "Hướng dẫn nghiệp vụ" trên api-admin: từng API dùng để làm gì, cách cấp quyền, từng trang quản trị | **Nội bộ** — KHÔNG gửi đối tác |
| `Tài liệu API Giá Bán Buôn DSmart.md` / `.docx` | API ghi/xoá giá bán buôn CSPRICE — 3 endpoint `apply`/`delete`/`ping` (xem `routes/v1/wholesalePrice.js`) | Đối tác "Hệ thống Văn phòng số HCRC (HCC)" |

**Quy ước từ bản 11.14 trở đi**: mọi tài liệu API (cho đối tác ngoài hay
tài liệu triển khai nội bộ liên quan API) lưu vào đúng thư mục này —
KHÔNG tạo mới ở gốc repo nữa. Thêm 1 dòng vào bảng trên khi tạo tài liệu
API mới.
