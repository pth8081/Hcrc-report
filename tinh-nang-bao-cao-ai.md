# Tính năng "Báo cáo AI" — khung ban đầu

**Trạng thái: khung ban đầu (Giai đoạn 1/MVP), xây dần theo yêu cầu người
dùng ("xây dựng bộ khung này và học dần", 11/12/2026).** Tài liệu này mô tả
kiến trúc đã triển khai + các giai đoạn mở rộng dự kiến — KHÔNG phải 1 báo
cáo thường (không có `ReportId`/`app.ReportCatalog`, xem lý do ở mục
"Vì sao không dùng app.ReportCatalog" bên dưới).

## 1. Tính năng này làm gì

Trang "Báo cáo AI" (menu `ai-report`) cho người dùng hỏi đáp TỰ DO bằng
tiếng Việt về số liệu kinh doanh đã có sẵn trong Data Warehouse (doanh thu,
giao dịch, tồn kho, khuyến mãi, nhập hàng...) — thay vì phải chọn đúng 1
báo cáo định sẵn cột/bộ lọc như các báo cáo khác.

Ví dụ câu hỏi: *"Doanh thu ngành hàng Thực phẩm tươi sống tháng này so với
tháng trước thế nào?"*, *"5 siêu thị có tồn kho thấp nhất ngành hàng Hoá
mỹ phẩm?"*.

**Phạm vi Giai đoạn 1 (đã code)**: hỏi đáp text, trả lời kèm số liệu +
luôn ghi rõ nguồn (domain + khoảng ngày). **CHƯA có** (để giai đoạn sau):
dán danh sách mã hàng/siêu thị hàng loạt, vẽ biểu đồ, tải Excel lên nhờ
điền cột thiếu — xem mục "Lộ trình" cuối file.

## 2. Nguồn dữ liệu

Đọc THẲNG `dwh.ReportFacts` (Data Warehouse) — nhưng KHÔNG viết SQL mới:
tái dùng NGUYÊN `rp-server/lib/adhocReportEngine.js` (engine của "Báo cáo
tự do", `routes/adhocReports.js`) — đã có sẵn: whitelist field/domain
(chống SQL injection), dedup đúng domain `KeepHistory=1`, giới hạn
`MAX_RESULT_ROWS=5000`. AI KHÔNG BAO GIỜ tự viết SQL — chỉ được gọi 3
"tool" (hàm) sau, xem đầy đủ ở `rp-server/lib/aiReportAgent.js`:

1. `liet_ke_domain` — domain nào đang có dữ liệu thật + số dòng mỗi domain.
2. `xem_truong_du_lieu` — field/measure thật có của 1 domain (tránh AI tự
   đặt tên field bịa).
3. `truy_van_tong_hop` — gọi thẳng `runAdhocQuery()` (GROUP BY an toàn).

## 3. Các bước triển khai (ĐÚNG THỨ TỰ)

1. Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` — thêm `MenuItem` mã
   `ai-report` + bảng `app.AiReportLog` (log câu hỏi/trả lời để tra cứu).
2. Thêm `ANTHROPIC_API_KEY` (lấy ở console.anthropic.com) vào
   `rp-server/.env` — xem `.env.example`. `ANTHROPIC_MODEL` để trống dùng
   mặc định.
3. `git pull` + build `rp-user` (`npm run build`) + `pm2 restart hcrc-rp-server`.
4. **Gán quyền menu** `ai-report` cho (các) vai trò cần dùng ở Hệ thống →
   Phân quyền — mục XEM, giống mọi menu khác.
5. **Gán quyền Domain** cho đúng vai trò đó ở mục **"Báo cáo tự do"** (CÙNG
   1 chỗ phân quyền đã dùng cho `routes/adhocReports.js`) — AI CHỈ trả lời
   được trong đúng các domain đã gán ở đây, KHÔNG có bảng phân quyền domain
   riêng cho "Báo cáo AI". Vai trò chưa có quyền Domain nào → vào trang vẫn
   được nhưng mọi câu hỏi đều báo lỗi "chưa được cấp quyền truy vấn Domain
   nào".

## 4. Cách kiểm tra sau khi triển khai

1. Đăng nhập tài khoản đã gán đủ quyền (bước 4+5), vào menu "Báo cáo AI".
2. Hỏi 1 câu đơn giản về domain đã gán quyền (vd "Doanh thu ngành hàng ...
   tuần này là bao nhiêu?") — câu trả lời phải có số liệu + dòng "Nguồn:
   domain ... · từ ngày – đến ngày".
3. Hỏi về 1 domain CHƯA gán quyền — AI phải từ chối trả lời (không bịa số).
4. Kiểm tra bảng `app.AiReportLog` (CSDL HCRC_RP) có ghi lại đúng câu hỏi/
   câu trả lời vừa hỏi.

## 5. Bảo mật/phân quyền

- AI chỉ đọc dữ liệu TỔNG HỢP (GROUP BY), không có domain khách hàng cá
  nhân (PII) nào được mở ở Giai đoạn 1.
- Dữ liệu gửi ra Claude API (Anthropic) — theo xác nhận của người dùng,
  KHÔNG cần che mã siêu thị/mã hàng/số liệu kinh doanh, CHỈ cần đảm bảo
  KHÔNG BAO GIỜ gửi thông tin khách hàng cá nhân (tên/SĐT/mã thẻ) — hiện
  tại domain mở ở Giai đoạn 1 vốn không có các trường này nên chưa cần
  thêm bước lọc riêng; PHẢI thêm bước che (mask) nếu sau này mở thêm domain
  có dữ liệu khách hàng cá nhân cho tool này.
- Mọi câu hỏi/câu trả lời được ghi vào `app.AiReportLog` để tra lại khi
  nghi ngờ AI trả lời sai.

## 6. Vì sao không dùng app.ReportCatalog

Mọi báo cáo khác đăng ký qua `app.ReportCatalog` (1 `ReportId`, cột/bộ lọc
cố định trong `DefinitionJson`, chạy qua `routes/reports.js`). "Báo cáo AI"
không có cột/bộ lọc cố định (hội thoại tự do, nhiều lượt) — không khớp mô
hình đó. Thay vào đó chỉ cần 1 `MenuItem` riêng (`ai-report`) để tái dùng
NGUYÊN hệ thống phân quyền hiện có (`app.RoleMenuAccess`) — giống cách các
trang không phải báo cáo khác (vd "Upload cảnh báo hàng tồn") đã làm.

## 7. Lộ trình mở rộng (CHƯA code, ghi lại định hướng)

- **Giai đoạn 2**: dán danh sách mã hàng/mã siêu thị hàng loạt (tool nhận
  `entityCodes` đã có sẵn trong `truy_van_tong_hop`, cần thêm xử lý tách
  danh sách dán ở tầng giao diện + báo mã không khớp); vẽ biểu đồ từ kết
  quả `truy_van_tong_hop`; tải Excel lên nhờ AI điền cột còn thiếu (khớp
  theo mã hàng/mã điểm/ngày với dữ liệu đã có).
- **Giai đoạn 3**: mở cổng tích hợp AI/dịch vụ phân tích bên ngoài (vd dự
  báo xu hướng bán hàng) — MỌI dữ liệu đẩy RA NGOÀI công ty (không chỉ
  Claude API) đều phải qua đúng 1 lớp lọc PII dùng chung (chưa cần xây ở
  Giai đoạn 1 vì domain hiện tại không có PII, nhưng kiến trúc tool-calling
  hiện tại đã tách riêng tầng "thực thi tool" khỏi tầng "gọi AI" — thêm lớp
  lọc này sau không cần đổi kiến trúc).

Demo giao diện (UI mockup, số liệu minh hoạ, chưa phải sản phẩm thật) đã
gửi trong hội thoại: https://claude.ai/artifact/FmeArENZrGx7AGpqGZR5WN
