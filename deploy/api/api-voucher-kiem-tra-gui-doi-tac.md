# Tài liệu API — Kiểm tra trạng thái Voucher (chỉ đọc) — dành cho đối tác

**Hệ thống cung cấp:** HCRC API Server
**Base URL:** `/api/v1/vouchers`
**Xác thực:** bắt buộc header `X-API-Key: <api-key-được-HCRC-cấp>` (API key riêng cho hệ thống của quý đối tác, cấp lúc kết nối — mất key cần báo HCRC luân chuyển key mới, không lấy lại được key cũ)

**Mục đích**: cho phép quý đối tác tra trạng thái 1 mã voucher (còn dùng
được/đã dùng/không hợp lệ) để tự lưu/cập nhật vào hệ thống/CSDL nội bộ của
quý đối tác. API này **CHỈ ĐỌC** — gọi endpoint dưới đây **KHÔNG làm thay
đổi** bất kỳ trạng thái nào của voucher phía HCRC, dù gọi bao nhiêu lần.

> ⚠️ API key cấp cho tài liệu này **CHỈ có quyền gọi `/check`** — KHÔNG có
> quyền xác nhận thu hồi (redeem) voucher. Muốn triển khai luồng xác nhận
> thu hồi (voucher bị đánh dấu "đã dùng" thật sự phía HCRC), liên hệ HCRC
> để được cấp thêm quyền và tài liệu riêng (`api-voucher-check-redeem-gui-doi-tac.md`)
> — tài liệu đó dùng cho đối tác KHÁC, không áp dụng cho key được cấp theo
> tài liệu này.

---

## 1. `POST /api/v1/vouchers/check` — Kiểm tra thông tin voucher

Endpoint chỉ đọc, **không** làm thay đổi trạng thái voucher. App của quý
đối tác tự gửi mã voucher đang có lên API này để tra trạng thái — **không
cần/không liên quan tới thiết bị quét mã (máy scan/camera)**, app gọi API
trực tiếp bằng mã voucher đã có sẵn trong hệ thống của mình.

### Request

```json
{
  "voucherCode": "ABC123456789"
}
```

| Trường | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `voucherCode` | string | Có | Tự động `trim()`. **Tối đa 24 ký tự** — mã quá dài bị từ chối ngay ở tầng validate |

Gửi nguyên `voucherCode` đúng như mã voucher app của quý đối tác đang lưu,
**không cần tự cắt/chỉnh sửa định dạng** — hệ thống HCRC tự chuẩn hoá mã
trước khi tra cứu.

> Ghi chú: API chấp nhận thêm 1 trường tuỳ chọn `scanMethod` (string) nếu
> hệ thống của quý đối tác có gửi kèm — trường này **hiện không được HCRC
> sử dụng/lưu lại** (không ảnh hưởng gì tới kết quả trả về), quý đối tác có
> thể bỏ qua hoàn toàn, không cần gửi.

### Response

**200 — còn dùng được:**
```json
{
  "success": true,
  "data": {
    "canRedeem": true,
    "status": "UNUSED",
    "voucherSerial": "SR-000123",
    "valueAmt": 200000,
    "issueDate": "2026-01-01T00:00:00Z",
    "expiryDate": "2026-12-31T23:59:59Z"
  }
}
```

**200 — đã sử dụng:**
```json
{
  "success": true,
  "data": {
    "canRedeem": false,
    "status": "USED",
    "message": "Voucher nay da duoc su dung. Vui long quet ma voucher khac."
  }
}
```

**200 — không hợp lệ/không tồn tại:**
```json
{
  "success": true,
  "data": {
    "canRedeem": false,
    "status": "INVALID",
    "message": "Voucher khong hop le hoac khong ton tai."
  }
}
```

| Trường | Ý nghĩa |
|---|---|
| `status` | `UNUSED` (còn dùng được) / `USED` (đã dùng) / `INVALID` (không hợp lệ/không tồn tại) — lưu đúng giá trị này vào hệ thống nội bộ của quý đối tác |
| `canRedeem` | Cờ tiện dùng, tương đương `status === "UNUSED"` — `true` nghĩa là voucher CÒN DÙNG ĐƯỢC tại thời điểm gọi, KHÔNG phải là quyền/hành động xác nhận thu hồi (tài liệu này không cấp quyền đó) |

### ⚠️ `status`/`canRedeem` KHÔNG tự tính hết hạn — phải tự so `expiryDate`

`status`/`canRedeem` chỉ phản ánh voucher đã được **thu hồi (redeem) qua hệ
thống HCRC hay chưa** — KHÔNG kiểm tra `expiryDate` (ngày hết hạn). Một
voucher CHƯA thu hồi nhưng ĐÃ QUA ngày hết hạn vẫn trả về
`status: "UNUSED"`/`canRedeem: true` y như voucher còn hạn bình thường.

**Quý đối tác tự kết hợp CẢ 2 điều kiện** để xác định trạng thái hiển thị
đúng trên app của mình (so `expiryDate` với ngày giờ hiện tại phía đối
tác):

| `status` trả về | So `expiryDate` với hiện tại | Trạng thái cập nhật vào app đối tác |
|---|---|---|
| `INVALID` | (không áp dụng) | Mã không hợp lệ/không tồn tại |
| `USED` | (không áp dụng) | Đã sử dụng |
| `UNUSED` | Còn hạn (`expiryDate` ≥ hiện tại) | Còn dùng được |
| `UNUSED` | Đã qua hạn (`expiryDate` < hiện tại) | Đã hết hạn — **lưu ý**: hệ thống HCRC hiện KHÔNG tự chặn thu hồi voucher đã qua hạn (chỉ kiểm tra đã dùng/chưa dùng, không kiểm tra `expiryDate` lúc xác nhận thu hồi) — quý đối tác cần TỰ áp dụng quy tắc hết hạn này trên app của mình nếu muốn từ chối voucher quá hạn trước khi cho khách sử dụng |

**400 — lỗi input:**
```json
{ "success": false, "message": "Thieu voucherCode" }
```
```json
{ "success": false, "message": "Ma voucher qua dai (toi da 24 ky tu)" }
```

**401/403 — lỗi xác thực:** thiếu/sai `X-API-Key`, hoặc key chưa được cấp quyền gọi `/check`.

**429 — vượt giới hạn tần suất gọi** (kèm header `Retry-After`).

---

## 2. Nhiều máy chủ (chỉ áp dụng nếu HCRC có thông báo riêng)

Phần lớn đối tác dùng ĐÚNG đường dẫn ở mục 1 (`/check`) — không cần đọc
mục này. Nếu HCRC có thông báo riêng rằng hệ thống của quý đối tác dùng 1
máy chủ RIÊNG (vd mã `fuji`), thay `/check` bằng
`/api/v1/vouchers/fuji/check` (chèn đúng mã HCRC cung cấp vào giữa đường
dẫn) — request/response giữ NGUYÊN như mục 1, chỉ khác đường dẫn. Dùng sai
mã, hoặc dùng mã chưa được HCRC cấp quyền cho API key của quý đối tác, trả
về `403`.

## 3. Ghi chú tích hợp

- Kết quả `/check` là trạng thái **tại đúng thời điểm gọi** — HCRC không
  có cơ chế đẩy (push) thông báo khi trạng thái 1 voucher đổi, quý đối tác
  cần tự gọi lại `/check` (vd lúc khách đưa mã ra sử dụng) để lấy trạng
  thái mới nhất, không dựa vào kết quả đã lưu từ lần gọi trước đó.
- Không cần retry logic phức tạp — gọi lại `/check` nhiều lần với CÙNG mã
  là an toàn tuyệt đối (endpoint chỉ đọc, không có tác dụng phụ).
- Liên hệ HCRC để được cấp `X-API-Key` và xác nhận phạm vi quyền trước khi
  tích hợp.
