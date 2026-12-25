# Tính năng "Hỏi đáp AI" — khung ban đầu

**Trạng thái: khung ban đầu (Giai đoạn 1/MVP), xây dần theo yêu cầu người
dùng ("xây dựng bộ khung này và học dần", 11/12/2026).** Tài liệu này mô tả
kiến trúc đã triển khai + các giai đoạn mở rộng dự kiến — KHÔNG phải 1 báo
cáo thường (không có `ReportId`/`app.ReportCatalog`, xem lý do ở mục
"Vì sao không dùng app.ReportCatalog" bên dưới).

**Đổi tên hiển thị (bản 12.60)**: ban đầu (bản 12.58) tên hiển thị trên
menu là "Báo cáo AI" — theo yêu cầu người dùng, đổi thành "Hỏi đáp AI" (rõ
hơn: đây là hỏi đáp tự do bằng ngôn ngữ tự nhiên, không phải chọn nhanh 1
báo cáo có sẵn). Mã menu (`Code = 'ai-report'`), đường dẫn (`/ai-report`)
và tên file code giữ nguyên — chỉ đổi chữ hiển thị (`Label`).

## 1. Tính năng này làm gì

Trang "Hỏi đáp AI" (menu `ai-report`) cho người dùng hỏi đáp TỰ DO bằng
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

1. `liet_ke_domain` — domain nào đang có dữ liệu thật + số dòng mỗi domain (đếm tối đa 100.000, bản 15.7).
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
   riêng cho "Hỏi đáp AI". Vai trò chưa có quyền Domain nào → vào trang vẫn
   được nhưng mọi câu hỏi đều báo lỗi "chưa được cấp quyền truy vấn Domain
   nào". **NGOẠI LỆ** — domain có dữ liệu khách hàng cá nhân (xem mục 5
   bên dưới) LUÔN bị chặn ở "Hỏi đáp AI" dù có gán quyền "Báo cáo tự do"
   cho domain đó hay không.

## 4. Cách kiểm tra sau khi triển khai

1. Đăng nhập tài khoản đã gán đủ quyền (bước 4+5), vào menu "Hỏi đáp AI".
2. Hỏi 1 câu đơn giản về domain đã gán quyền (vd "Doanh thu ngành hàng ...
   tuần này là bao nhiêu?") — câu trả lời phải có số liệu + dòng "Nguồn:
   domain ... · từ ngày – đến ngày".
3. Hỏi về 1 domain CHƯA gán quyền — AI phải từ chối trả lời (không bịa số).
4. Kiểm tra bảng `app.AiReportLog` (CSDL HCRC_RP) có ghi lại đúng câu hỏi/
   câu trả lời vừa hỏi.

## 5. Bảo mật/phân quyền

- AI chỉ đọc dữ liệu TỔNG HỢP (GROUP BY) qua `truy_van_tong_hop`/
  `xem_truong_du_lieu` — cả 2 đều chặn ở `assertDomainAllowed()`
  (`lib/aiReportAgent.js`) nếu domain nằm trong `PII_EXCLUDED_DOMAINS`
  (`lib/aiReportKnowledge.js`) — HIỆN TẠI gồm `khach_hang_giao_dich`,
  `khach_hang_nganh_hang`, `the_khach_hang`, `the_su_dung_app`,
  `voucher_thu_hoi`, `banbuon_chitiet` (xác nhận qua DIMENSION_COLUMNS
  thật của từng domain — có cột tên/SĐT/mã thẻ/mã khách hàng). Chặn NGAY
  TẦNG THỰC THI TOOL, KHÔNG PHẢI chỉ ở chỗ gửi Claude API — vì chính
  `discoverDomainFields()` (`lib/adhocReportEngine.js`) cũng trả về MẪU
  THẬT tới 500 `EntityCode` (với các domain trên, EntityCode CHÍNH LÀ mã
  thẻ/mã khách hàng) — nếu chỉ lọc lúc gửi API thì vẫn lộ qua kênh này.
- Domain KHÔNG nằm trong `PII_EXCLUDED_DOMAINS` gửi thẳng ra Claude API
  không cần che gì thêm — theo đúng xác nhận của người dùng (11/12/2026):
  "chỉ che thông tin KHÁCH HÀNG cá nhân, KHÔNG cần che mã siêu
  thị/mã hàng/số liệu kinh doanh".
- **Domain MỚI có dữ liệu khách hàng cá nhân PHẢI thêm vào
  `PII_EXCLUDED_DOMAINS` NGAY khi tạo** — xem quy định ở CLAUDE.md mục
  "Mọi domain/báo cáo mới... đều phải training cho Hỏi đáp AI".
- Mọi câu hỏi/câu trả lời được ghi vào `app.AiReportLog` để tra lại khi
  nghi ngờ AI trả lời sai.

## 5b. Kiến thức nghiệp vụ ("training")

AI không chỉ biết TÊN field kỹ thuật — `xem_truong_du_lieu` còn trả kèm
`nghiepVu`: nội dung đọc THẲNG từ (các) file `bc-*.md` đã ánh xạ cho domain
đó trong `lib/aiReportKnowledge.js:DOMAIN_DOCS` (cắt bớt ~3000 ký tự đầu —
luôn trúng đúng mục "1. Báo cáo này làm gì"/"2. Nguồn dữ liệu" theo cấu
trúc bắt buộc của file `bc-*.md`, xem đầu CLAUDE.md). KHÔNG chép lại nội
dung — đọc trực tiếp mỗi lần dùng, nên **mọi lần sửa file `bc-*.md` của 1
báo cáo đã có đều TỰ ĐỘNG "cập nhật kiến thức" cho AI, không cần sửa gì
thêm**. Domain MỚI (chưa có dòng trong `DOMAIN_DOCS`) vẫn truy vấn được
bình thường, chỉ là AI không có phần giải thích nghiệp vụ kèm theo — xem
quy định bắt buộc bổ sung ở CLAUDE.md.

## 6. Vì sao không dùng app.ReportCatalog

Mọi báo cáo khác đăng ký qua `app.ReportCatalog` (1 `ReportId`, cột/bộ lọc
cố định trong `DefinitionJson`, chạy qua `routes/reports.js`). "Hỏi đáp AI"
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
  Claude API) đều phải đi qua đúng cơ chế `PII_EXCLUDED_DOMAINS` đã có sẵn
  từ Giai đoạn 1 (`assertDomainAllowed()`) — kiến trúc tool-calling hiện
  tại đã tách riêng tầng "thực thi tool" khỏi tầng "gọi AI" nên dịch vụ
  ngoài mới chỉ cần gọi qua CÙNG tầng thực thi tool này, không cần đổi
  kiến trúc hay xây lại lớp lọc PII riêng.

Demo giao diện (UI mockup, số liệu minh hoạ, chưa phải sản phẩm thật) đã
gửi trong hội thoại: https://claude.ai/artifact/FmeArENZrGx7AGpqGZR5WN
