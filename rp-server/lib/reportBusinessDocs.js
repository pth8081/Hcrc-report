// lib/reportBusinessDocs.js — Tra ĐÚNG file `bc-*.md` (tài liệu nghiệp vụ
// RIÊNG của 1 báo cáo) ứng với 1 ReportId, phục vụ trang "Hướng dẫn nghiệp
// vụ" (rp-user, 21/12/2026, theo yêu cầu người dùng — "tất cả những cái
// báo cáo được tổng hợp trong tài liệu báo cáo hệ thống... thì sẽ đẩy lên
// cái phần hướng dẫn nghiệp vụ").
//
// NGUỒN DUY NHẤT: bảng "Danh mục báo cáo" ở mục 17 của
// `hướng_dẫn_báo_cáo.md` (gốc repo) — ĐÃ BẮT BUỘC cập nhật mỗi khi tạo báo
// cáo mới (xem CLAUDE.md) từ trước khi tính năng này tồn tại. ĐỌC TRỰC TIẾP
// bảng đó (parse Markdown) thay vì chép sang 1 mapping JS riêng — CHỈ 1 nơi
// cần cập nhật khi thêm báo cáo mới, không có nguy cơ 2 nguồn sự thật lệch
// nhau (cùng tinh thần DOMAIN_DOCS ở lib/aiReportKnowledge.js, nhưng
// ReportId-granularity thay vì Domain-granularity — 1 Domain có thể dùng
// chung nhiều file, nhưng trang này cần tra ĐÚNG 1 ReportId cụ thể).
const fs = require('fs').promises;
const path = require('path');

// REPO_ROOT (giống hệt cách tính ở lib/aiReportKnowledge.js) — file này nằm
// ở rp-server/lib/, lùi 2 cấp ra đúng gốc repo.
const REPO_ROOT = path.join(__dirname, '..', '..');
const CATALOG_FILE = path.join(REPO_ROOT, 'hướng_dẫn_báo_cáo.md');
const CATALOG_SECTION_HEADING = '## 17. Danh mục báo cáo';
const CACHE_TTL_MS = 60 * 1000; // cùng TTL với catalogListCache ở routes/reports.js

let cache = null; // { expiresAt, map: Map<reportId, {file, title}> }

// parseCatalogTable(content) -> Map<reportId, {file, title}> — mỗi dòng
// bảng dạng `| \`ReportId\` | Tiêu đề (...) | \`file.md\` (...) |` (xem mục
// 17 hướng_dẫn_báo_cáo.md) — CHỈ lấy đúng 2 cột đầu tiên trong dấu backtick
// ở cột 1/3 (cột 3 có thể có chú thích thêm sau tên file, vd
// "`bc-x.md` (ghi chú)" — bỏ qua phần chú thích, chỉ lấy đúng tên file
// trong backtick ĐẦU TIÊN).
//
// CHỈ đọc ĐÚNG PHẠM VI mục 17 — DỪNG LẠI ở dòng `## ` TIẾP THEO sau tiêu
// đề mục 17 (SỬA theo /code-review: trước đây đọc tới HẾT FILE, vô tình ăn
// luôn bảng Markdown của bất kỳ mục NÀO thêm SAU mục 17 trong tương lai,
// nếu bảng đó cũng có cột 1/3 dạng backtick — có thể GHI ĐÈ nhầm 1 ReportId
// thật bằng dữ liệu không liên quan).
function parseCatalogTable(content) {
  const map = new Map();
  const headingIdx = content.indexOf(CATALOG_SECTION_HEADING);
  if (headingIdx === -1) return map;
  const afterHeading = headingIdx + CATALOG_SECTION_HEADING.length;
  const nextHeadingMatch = content.slice(afterHeading).match(/\n## /);
  const sectionEnd = nextHeadingMatch ? afterHeading + nextHeadingMatch.index : content.length;
  const section = content.slice(headingIdx, sectionEnd);
  for (const rawLine of section.split('\n')) {
    const line = rawLine.trim();
    if (!line.startsWith('|')) continue;
    const cells = line.split('|');
    if (cells.length !== 5) continue; // "| c1 | c2 | c3 |" tách ra ĐÚNG 5 phần tử (2 đầu/cuối rỗng) — khác số, bỏ qua (dòng lạ/cột lệch do lỗi gõ, không đoán mò)
    const reportIdMatch = cells[1].trim().match(/`([^`]+)`/);
    const fileMatch = cells[3].trim().match(/`([^`]+)`/);
    if (!reportIdMatch || !fileMatch) continue; // bỏ qua dòng tiêu đề/dòng kẻ "---"
    map.set(reportIdMatch[1], { file: fileMatch[1], title: cells[2].trim() });
  }
  return map;
}

async function loadCatalogMap() {
  if (cache && cache.expiresAt > Date.now()) return cache.map;
  const content = await fs.readFile(CATALOG_FILE, 'utf8');
  const map = parseCatalogTable(content);
  cache = { expiresAt: Date.now() + CACHE_TTL_MS, map };
  return map;
}

async function getReportDocInfo(reportId) {
  const map = await loadCatalogMap();
  return map.get(reportId) || null;
}

// Ảnh trong tài liệu nằm ở repo, trang web không phục vụ: hiện tên ảnh thay cho ảnh vỡ.
const hideLocalImages = (md) => md.replace(/!\[([^\]]*)\]\((?!https?:)[^)]*\)/g, '*(Ảnh minh hoạ: $1)*');

// readReportDocMarkdown(reportId) -> { file, markdown } | null — null khi
// KHÔNG tìm thấy dòng trong mục 17 (báo cáo thiếu tài liệu), file không
// tồn tại trên đĩa, hoặc đường dẫn khai trong mục 17 (dù không phải input
// người dùng, vẫn chỉ là 1 file Markdown ai cũng sửa được) trỏ RA NGOÀI
// gốc repo — chặn path traversal phòng hờ, không tin tưởng tuyệt đối nội
// dung file dù do chính team viết. (Cột "title" của mục 17 — tiêu đề dùng
// cho tài liệu triển khai, có thể khác chữ với `app.ReportCatalog.Title`
// thật đang hiển thị trên menu — KHÔNG trả ra đây, trang "Hướng dẫn nghiệp
// vụ" tự lấy đúng Title thật từ GET /api/reports, tránh hiện 2 tiêu đề
// lệch nhau cho cùng 1 báo cáo.)
async function readReportDocMarkdown(reportId) {
  const info = await getReportDocInfo(reportId);
  if (!info) return null;
  const resolved = path.resolve(REPO_ROOT, info.file);
  if (resolved !== REPO_ROOT && !resolved.startsWith(REPO_ROOT + path.sep)) return null;
  try {
    const markdown = await fs.readFile(resolved, 'utf8');
    return { file: info.file, markdown: hideLocalImages(markdown) };
  } catch {
    return null;
  }
}

module.exports = { getReportDocInfo, readReportDocMarkdown };
