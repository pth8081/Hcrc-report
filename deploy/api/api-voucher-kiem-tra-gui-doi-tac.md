# Tài liệu API — Kiểm tra trạng thái Voucher (chỉ đọc) — dành cho đối tác

Phiên bản: 1.1 · Ngày phát hành: 25/12/2026

> **Thay đổi ở bản 1.1** (code đang chạy không bắt buộc phải sửa)
> - Voucher **đã hết hạn** nay trả `status: "INVALID"`, `canRedeem: false`. Trước đây vẫn trả `UNUSED` và đối tác phải tự so `expiryDate`.
> - Voucher không ở trạng thái được sử dụng (chưa kích hoạt, bị khoá...) cũng trả `INVALID`.
> - Thêm trường `reason`. Muốn hiện "Đã hết hạn" thay vì "Mã không hợp lệ" thì đọc trường này.
> - `expiryDate` nay là đúng 23:59:59 ngày hết hạn, giờ Việt Nam. Trước đây lệch 7 tiếng.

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
    "issueDate": "2026-01-01T00:00:00.000Z",
    "expiryDate": "2026-12-31T16:59:59.000Z"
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
    "reason": "NOT_FOUND",
    "message": "Voucher khong hop le hoac khong ton tai."
  }
}
```

**200 — hết hạn, hoặc không ở trạng thái được sử dụng** (từ 25/12/2026):
```json
{
  "success": true,
  "data": {
    "canRedeem": false,
    "status": "INVALID",
    "reason": "EXPIRED",
    "message": "Voucher da het han su dung.",
    "expiryDate": "2026-12-31T16:59:59.000Z"
  }
}
```
`reason` cho biết vì sao voucher là `INVALID`:

| `reason` | Ý nghĩa |
|---|---|
| `NOT_FOUND` | Mã không tồn tại |
| `EXPIRED` | Đã hết hạn. Có kèm `expiryDate` |
| `NOT_ACTIVE` | Mã có thật nhưng không ở trạng thái được sử dụng (chưa kích hoạt, bị khoá...) |

| Trường | Ý nghĩa |
|---|---|
| `status` | `UNUSED` (còn dùng được) / `USED` (đã dùng) / `INVALID` (không dùng được: không tồn tại, hết hạn, chưa kích hoạt..., xem `reason`) — lưu đúng giá trị này vào hệ thống nội bộ của quý đối tác |
| `canRedeem` | Cờ tiện dùng, tương đương `status === "UNUSED"` — `true` nghĩa là voucher CÒN DÙNG ĐƯỢC tại thời điểm gọi, KHÔNG phải là quyền/hành động xác nhận thu hồi (tài liệu này không cấp quyền đó) |

### Trạng thái nên hiện trên ứng dụng của đối tác

| `status` | `reason` | Trạng thái |
|---|---|---|
| `UNUSED` | (không có) | Còn dùng được |
| `USED` | (không có) | Đã sử dụng |
| `INVALID` | `NOT_FOUND` | Mã không hợp lệ hoặc không tồn tại |
| `INVALID` | `EXPIRED` | Đã hết hạn |
| `INVALID` | `NOT_ACTIVE` | Chưa được phép sử dụng |

Trạng thái là của lúc gọi. Voucher đang `UNUSED` mà lưu lại để hiện về sau thì vẫn cần so `expiryDate` với giờ hiện tại, hoặc gọi lại `/check`.

### Hạn sử dụng (`expiryDate`)

- Voucher dùng được **tới hết ngày hết hạn** (23:59:59 giờ Việt Nam). HCRC tự chặn voucher hết hạn, đối tác không cần tự tính.
- `expiryDate` là đúng thời điểm hết hạn, ghi theo giờ UTC: `2026-12-31T16:59:59.000Z` là 23:59:59 ngày 31/12/2026 giờ Việt Nam. Muốn hiện
  ngày thì đổi sang giờ Việt Nam.
- `expiryDate` là `null` nếu voucher không có hạn: vẫn dùng được.
- `issueDate` chỉ có ý nghĩa phần ngày: lấy 10 ký tự đầu, không đổi múi giờ.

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
