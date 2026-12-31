// lib/aiReportKnowledge.js — "Kiến thức nghiệp vụ" cho Hỏi đáp AI (bản
// mới, theo yêu cầu người dùng — "training cho con AI này tất cả những
// điều bạn đã làm... tất cả những update sau này đều phải training cho
// nó"). KHÔNG chép lại nội dung các file bc-*.md vào đây (sẽ lệch dần,
// phải sửa 2 nơi mỗi lần cập nhật báo cáo) — CHỈ giữ 1 BẢNG ÁNH XẠ domain
// -> (các) file tài liệu `.md` đã có sẵn ở gốc repo (vốn ĐÃ BẮT BUỘC phải
// cập nhật mỗi khi sửa báo cáo, theo đúng quy định đầu CLAUDE.md) — đọc
// THẲNG nội dung file đó lúc cần, Hỏi đáp AI LUÔN "biết" đúng những gì tài
// liệu báo cáo thường đang ghi, không có 2 nguồn sự thật lệch nhau.
//
// ⚠️ CẬP NHẬT FILE NÀY LÀ BẮT BUỘC mỗi khi: (1) thêm domain MỚI có file
// `bc-*.md`/tài liệu riêng — thêm 1 dòng vào DOMAIN_DOCS; (2) 1 domain có
// dữ liệu KHÁCH HÀNG CÁ NHÂN (tên/SĐT/mã thẻ/mã khách hàng) — thêm vào
// PII_EXCLUDED_DOMAINS, KHÔNG để domain đó lọt vào DOMAIN_DOCS cho AI đọc
// — xem CLAUDE.md mục "Mọi domain/báo cáo mới đều phải training cho Báo
// cáo AI".
const fs = require('fs');
const path = require('path');
const { logWarn } = require('./systemLog');

const REPO_ROOT = path.join(__dirname, '..', '..');

// DOMAIN_DOCS — domain -> mảng tên file .md (tương đối gốc repo). 1 domain
// có thể xuất hiện ở NHIỀU file (dùng chung cho nhiều báo cáo) — đọc gộp
// TẤT CẢ, ưu tiên file đầu tiên nếu cần cắt bớt (xem MAX_KNOWLEDGE_CHARS).
// Xây dựng bằng cách rà soát toàn bộ bc-*.md hiện có (11/12/2026) — domain
// MỚI sau này nếu không thêm vào đây, Hỏi đáp AI vẫn TRUY VẤN được số liệu
// bình thường (xem_truong_du_lieu/truy_van_tong_hop không phụ thuộc bảng
// này), chỉ là KHÔNG có phần giải thích nghiệp vụ kèm theo — admin PHẢI bổ
// sung sớm nhất có thể để câu trả lời AI đúng ý nghĩa nghiệp vụ, không chỉ
// đúng con số.
const DOMAIN_DOCS = {
  khuyenmai_gia: ['deploy/api/api-gia-ban-cho-doi-tac.md'],
  giaban_zone_sku: ['deploy/api/api-gia-ban-cho-doi-tac.md'],
  banhang_sku: ['bc-core-ton-kho-0.md', 'bc-ton-kho-0.md'],
  chonhap_ncc: ['bc-ton-kho-0.md'],
  chuong_trinh_khuyen_mai: ['bc-thay-doi-gia-ban-km.md'],
  core_dang_dat: ['bc-core-ton-kho-0.md'],
  doanhthu_chinhanh: ['báo cáo doanh thu cuối ngày.md', 'bc-doanhthu-mtd-ke-hoach.md', 'bc-doanhthu-nganhhang-mtd.md', 'bc-doanh-thu-tong-hop-hcrc.md', 'bc-brg-weekly-post.md'],
  doanhthu_chinhanh_thanhvien: ['báo cáo doanh thu thành viên.md'],
  doanhthu_nganhhang: ['báo cáo doanh thu-nhập hàng theo ngành hàng.md', 'bc-doanhthu-nganhhang-mtd.md', 'bc-doanh-thu-tong-hop-hcrc.md', 'bc-dio-nganhhang.md', 'bc-doanhthu-mtd-ke-hoach.md'],
  doanhthu_sku_nganhhang: ['bc-doanh-thu-sku-nganhhang.md', 'bc-phu-hang-core.md', 'bc-doanhthu-mtd-ke-hoach.md', 'bc-push-sale.md', 'bc-brg-weekly-post.md', 'bc-forecast-post.md', 'bc-top-200-sale.md', 'bc-asm.md', 'bc-doanhthu-mtd-sieu-thi.md'],
  doanhthu_the_chinhanh: ['bc-khach-hang-theo-tuan.md', 'bc-kinh-doanh-theo-tuan.md'],
  doanhthu_tonghop_hcrc: ['bc-doanh-thu-tong-hop-hcrc.md'],
  don_dat_hang: ['bc-don-dat-hang.md', 'bc-ke-hoach-nhap-hang.md', 'bc-check-lech-thue-rvorder.md', 'bc-core-ton-kho-0.md', 'bc-ton-kho-0.md', 'bc-pmh-full-barcode.md'],
  donhang_sku_caogiatri: ['bc-doanhthu-mtd-ke-hoach.md', 'bc-doanhthu-mtd-sieu-thi.md', 'báo cáo doanh thu-nhập hàng theo ngành hàng.md', 'bc-doanh-thu-sku-nganhhang.md'],
  giaodich_chinhanh: ['báo cáo doanh thu cuối ngày.md', 'bc-doanhthu-mtd-ke-hoach.md', 'bc-doanhthu-nganhhang-mtd.md', 'bc-doanh-thu-tong-hop-hcrc.md', 'bc-don-dat-hang.md', 'bc-kinh-doanh-theo-tuan.md', 'bc-brg-weekly-post.md'],
  hanghonghuy_nganhhang: ['báo cáo doanh thu-nhập hàng theo ngành hàng.md'],
  khuyenmai_sku_diem: ['bc-push-sale.md', 'bc-thay-doi-gia-ban-km.md'],
  nhomhang_sku: ['bc-doanhthu-mtd-sieu-thi.md'],
  nhaphang_chinhanh: ['bc-ke-hoach-nhap-hang.md'],
  nhaphang_nganhhang: ['báo cáo doanh thu-nhập hàng theo ngành hàng.md'],
  nhaphang_sku_nganhhang: ['bc-ke-hoach-nhap-hang.md', 'bc-nhap-hang-sku-nganhhang.md', 'bc-forecast-post.md', 'bc-truy-xuat-hang-hoa.md'],
  pmh_full_barcode: ['bc-pmh-full-barcode.md', 'bc-asm.md'],
  pmh_gianhap_km: ['bc-pmh-gianhap.md'],
  pmh_gianhap_thuong: ['bc-pmh-gianhap.md'],
  pmh_trangthai_makho: ['bc-pmh-trangthai-makho.md'],
  thaydoigia_bankhuyenmai: ['bc-push-sale.md', 'bc-thay-doi-gia-ban-km.md'],
  thaydoigia_tuthoidiem: ['bc-thay-doi-gia.md'],
  tonkho_chitiet_sku: ['bc-brg-weekly-post.md', 'bc-asm.md'],
  tonkho_sku: ['bc-ton-kho-chi-tiet.md', 'bc-canh-bao-ton.md', 'bc-core-ton-kho-0.md', 'bc-ton-kho-nguong.md', 'bc-top-200-sale.md', 'bc-forecast-post.md'],
  // truy_xuat_hang_hoa — NẰM TRONG PII_EXCLUDED_DOMAINS ở dưới (có CardId/
  // Tên/SĐT khách hàng) nên Hỏi đáp AI KHÔNG BAO GIỜ truy vấn được domain
  // này trực tiếp — entry này CHỈ để đủ quy định CLAUDE.md "mọi domain mới
  // có file bc-*.md PHẢI thêm vào DOMAIN_DOCS", không có tác dụng thật vì
  // assertDomainAllowed() chặn ở tầng thực thi tool TRƯỚC KHI đọc tới đây.
  truy_xuat_hang_hoa: ['bc-truy-xuat-hang-hoa.md'],
  tich_diem: ['bc-tich-diem.md'], // có mã thẻ khách hàng, chặn ở PII_EXCLUDED_DOMAINS
  giaodich_chinhanh_thanhvien: ['báo cáo doanh thu thành viên.md'],
  thaydoigia_tucthoi: ['bc-thay-doi-gia.md'],
  tonkho_gtri_nganhhang: ['bc-dio-nganhhang.md'],
  check_lech_thue_rvorder: ['bc-check-lech-thue-rvorder.md'],
  hoadon_khoanggia_chinhanh: ['bc-kinh-doanh-theo-tuan.md', 'bc-khach-hang-theo-tuan.md'],
  vung_gia_stk: ['deploy/api/api-gia-ban-cho-doi-tac.md'],
  mavach_mahang: ['deploy/api/api-gia-ban-cho-doi-tac.md']
};

// PII_EXCLUDED_DOMAINS — domain có dữ liệu KHÁCH HÀNG CÁ NHÂN (tên/SĐT/mã
// thẻ/mã khách hàng cụ thể) — KHÔNG BAO GIỜ cho Hỏi đáp AI truy vấn, DÙ
// admin đã lỡ cấp quyền "Báo cáo tự do" cho domain này vì mục đích KHÁC
// (vd xuất báo cáo nội bộ) — theo đúng quyết định người dùng đã xác nhận
// (11/12/2026): "chỉ che thông tin KHÁCH HÀNG cá nhân (PII)... KHÔNG cần
// che mã siêu thị/mã hàng". Việc chặn ở ĐÂY (không phải chỉ ở tầng gửi
// Claude API) vì CHÍNH discoverDomainFields() (lib/adhocReportEngine.js)
// cũng trả về `entityCodes` (MẪU THẬT tới 500 mã EntityCode) — với các
// domain dưới đây, EntityCode CHÍNH LÀ mã thẻ/mã khách hàng thật (xác
// nhận qua DIMENSION_COLUMNS của từng seed script):
//   - khach_hang_giao_dich / khach_hang_nganh_hang — CardId
//   - the_khach_hang — có cột TenKhachHang/SoDienThoai
//   - the_khach_hang_so_du_diem — EntityCode = CardId + có cột CustId
//     (số dư điểm/ngày đăng ký THẺ gắn trực tiếp 1 khách hàng cụ thể,
//     "Báo cáo thẻ khách hàng")
//   - the_su_dung_app — gắn theo CardId (dùng chung "Chân dung khách
//     hàng" với 2 domain trên)
//   - voucher_thu_hoi — có cột CustId
//   - banbuon_chitiet — có cột TenKhach/MaSoThueKhach (khách hàng B2B,
//     vẫn coi là định danh cần che theo đúng tinh thần quyết định trên)
// Domain MỚI sau này có cột tương tự (tên/SĐT/mã thẻ/mã khách hàng cụ thể)
// PHẢI thêm vào đây NGAY khi tạo — xem CLAUDE.md.
const PII_EXCLUDED_DOMAINS = new Set([
  'khach_hang_giao_dich',
  'khach_hang_nganh_hang',
  'the_khach_hang',
  'the_khach_hang_so_du_diem',
  'the_su_dung_app',
  'voucher_thu_hoi',
  'banbuon_chitiet',
  // truy_xuat_hang_hoa (báo cáo "Báo cáo truy xuất hàng hoá", theo yêu
  // cầu người dùng 17/12/2026) — bill-level, mang CardId/CustId/Tên/SĐT
  // khách hàng — CHẶN NGAY theo đúng quy định CLAUDE.md "Mọi domain mới có
  // dữ liệu khách hàng cá nhân PHẢI thêm ngay vào PII_EXCLUDED_DOMAINS".
  'truy_xuat_hang_hoa',
  'tich_diem'
]);

// MAX_KNOWLEDGE_CHARS — mỗi file tài liệu `.md` có thể dài (nhiều phần kỹ
// thuật AI không cần, vd "Các bước triển khai") — chỉ lấy ĐOẠN ĐẦU (luôn
// chứa mục "1. Báo cáo này làm gì"/"2. Nguồn dữ liệu" — đúng phần nghiệp
// vụ AI cần để hiểu domain, xem quy định đầu CLAUDE.md về cấu trúc bắt
// buộc của file bc-*.md) — tránh phình quá to lời gọi API mỗi lần dùng
// tool xem_truong_du_lieu.
// Tổng số ký tự tài liệu gửi kèm 1 nguồn số liệu, chia đều cho các file của nguồn đó.
const MAX_KNOWLEDGE_CHARS = 21000;
const MIN_CHARS_PER_FILE = 3000;

// Phần đầu nhiều file là nhật ký sửa đổi; công thức nằm từ mục "Báo cáo này làm gì" trở đi.
function fromBusinessSection(text) {
  const start = text.search(/^#{2,3} .*(làm gì|Yêu cầu)/m);
  return start > 0 ? text.slice(start) : text;
}

// Mục A (cách tính số) của quy_tắc_hệ_thống.md: áp dụng cho mọi câu trả lời.
async function loadBusinessRules() {
  try {
    const text = await fs.promises.readFile(path.join(REPO_ROOT, 'quy_tắc_hệ_thống.md'), 'utf8');
    const start = text.search(/^## A/m);
    const end = text.search(/^## B/m);
    return start < 0 ? '' : `QUY TẮC TÍNH SỐ CỦA CÔNG TY:\n${text.slice(start, end > start ? end : undefined).trim()}`;
  } catch (err) {
    logWarn(`[aiReportKnowledge] Không đọc được quy_tắc_hệ_thống.md: ${err.message}`);
    return '';
  }
}

async function loadDomainKnowledge(domain) {
  const files = DOMAIN_DOCS[domain];
  if (!files || !files.length) {
    return 'Chưa có tài liệu nghiệp vụ nào ánh xạ cho domain này trong lib/aiReportKnowledge.js — chỉ dựa vào tên field (xem_truong_du_lieu) để suy luận, CẨN TRỌNG khi diễn giải ý nghĩa.';
  }
  const chunks = [];
  const perFile = Math.max(MIN_CHARS_PER_FILE, Math.floor(MAX_KNOWLEDGE_CHARS / files.length));
  for (const file of files) {
    try {
      const text = await fs.promises.readFile(path.join(REPO_ROOT, file), 'utf8');
      chunks.push(`--- ${file} ---\n${fromBusinessSection(text).slice(0, perFile)}`);
    } catch (err) {
      // File bị xoá/đổi tên nhưng chưa cập nhật DOMAIN_DOCS — KHÔNG chặn câu
      // trả lời (các file khác trong mảng, nếu có, vẫn dùng được), nhưng
      // PHẢI ghi log để admin biết mà sửa lib/aiReportKnowledge.js (theo
      // review độc lập — im lặng bỏ qua sẽ không ai biết AI đang thiếu
      // nghiệp vụ của domain này).
      logWarn(`[aiReportKnowledge] Không đọc được "${file}" (domain "${domain}"): ${err.message} — kiểm tra lại DOMAIN_DOCS trong lib/aiReportKnowledge.js.`);
    }
  }
  return chunks.length ? chunks.join('\n\n') : 'Tài liệu ánh xạ cho domain này hiện không đọc được (file đã xoá/đổi tên) — cập nhật lib/aiReportKnowledge.js.';
}

module.exports = { DOMAIN_DOCS, PII_EXCLUDED_DOMAINS, loadDomainKnowledge, loadBusinessRules };
