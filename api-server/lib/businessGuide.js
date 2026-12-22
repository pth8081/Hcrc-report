// lib/businessGuide.js — Đọc file "Hướng dẫn nghiệp vụ" cho trang quản trị.
// File này có ở cả etl/lib và api-server/lib, nội dung giống hệt nhau.
//
// Nguồn duy nhất là file Markdown trong repo (ETL: hướng_dẫn_nghiệp_vụ_etl.md,
// API: deploy/api/hướng_dẫn_nghiệp_vụ_api.md), đọc lại ngay khi file đổi nên
// git pull xong là trang có nội dung mới. Khuôn của file:
//   ## Tên nhóm
//   ### Tên mục
//   Quyền xem: `menu-code`, `menu-code-2`   (có 1 trong các quyền là thấy;
//                                            `*` = mọi người vào được trang,
//                                            `system` = chỉ vai trò hệ thống)
//   Tài liệu: `bc-x.md`, `y.md#16.1`        (tuỳ chọn; "#16.1" = chỉ lấy mục
//                                            "## 16.1..." của file đó)
//   ...nội dung Markdown...
const fs = require('fs').promises;
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..', '..');
const codesIn = (text) => [...text.matchAll(/`([^`]+)`/g)].map(m => m[1].trim());

function parseGuide(content) {
  const groups = [];
  let item = null;
  let inCode = false;
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) inCode = !inCode;
    const group = !inCode && line.match(/^## (.+)/);
    const title = !inCode && line.match(/^### (.+)/);
    if (group) {
      groups.push({ title: group[1].trim(), items: [] });
      item = null;
    } else if (title && groups.length) {
      item = { title: title[1].trim(), codes: [], docs: [], lines: [] };
      groups[groups.length - 1].items.push(item);
    } else if (item) {
      if (!inCode && line.startsWith('Quyền xem:')) item.codes = codesIn(line);
      else if (!inCode && line.startsWith('Tài liệu:')) item.docs = codesIn(line);
      else item.lines.push(line);
    }
  }
  for (const g of groups) {
    g.items = g.items.map(({ lines, ...rest }) => ({ ...rest, markdown: lines.join('\n').trim() }));
  }
  return groups;
}

const cache = new Map(); // đường dẫn -> { mtimeMs, groups }
async function loadGuide(guideFile) {
  const full = path.join(REPO_ROOT, guideFile);
  const { mtimeMs } = await fs.stat(full);
  const hit = cache.get(full);
  if (hit && hit.mtimeMs === mtimeMs) return hit.groups;
  const groups = parseGuide(await fs.readFile(full, 'utf8'));
  cache.set(full, { mtimeMs, groups });
  return groups;
}

function canSee(item, context) {
  if (context.isSystemRole) return true;
  return item.codes.some(c => c === '*' || (c !== 'system' && context.menuAccess.has(c)));
}

// Ảnh trong tài liệu nằm ở repo, trang web không phục vụ: hiện tên ảnh thay cho ảnh vỡ.
const hideLocalImages = (md) => md.replace(/!\[([^\]]*)\]\((?!https?:)[^)]*\)/g, '*(Ảnh minh hoạ: $1)*');

// Trả null khi file không có hoặc nằm ngoài repo.
async function readDoc(ref) {
  const [file, section] = ref.split('#');
  const full = path.resolve(REPO_ROOT, file);
  if (!full.startsWith(REPO_ROOT + path.sep) || !full.endsWith('.md')) return null;
  let markdown;
  try { markdown = await fs.readFile(full, 'utf8'); } catch { return null; }
  if (section) {
    const start = markdown.indexOf(`\n## ${section}`);
    if (start === -1) return null;
    const rest = markdown.slice(start + 1);
    const end = rest.slice(3).search(/\n## /);
    markdown = end === -1 ? rest : rest.slice(0, end + 3);
  }
  const heading = markdown.match(/^#{1,2} (.+)$/m);
  return { ref, title: heading ? heading[1].replace(/[`*]/g, '').trim() : path.basename(file, '.md'), markdown: hideLocalImages(markdown) };
}

async function getGuideForContext(guideFile, context, menuCatalog) {
  const all = await loadGuide(guideFile);
  const groups = [];
  const problems = [];
  for (const g of all) {
    const items = [];
    for (const it of g.items) {
      if (!canSee(it, context)) continue;
      const docs = [];
      for (const ref of it.docs) {
        const doc = await readDoc(ref);
        if (doc) docs.push({ ref, title: doc.title });
        else problems.push(`Mục "${it.title}" trỏ tới tài liệu không có: ${ref}`);
      }
      items.push({ title: it.title, markdown: it.markdown, docs });
    }
    if (items.length) groups.push({ title: g.title, items });
  }
  // Chỉ báo cho vai trò hệ thống: trang mới thêm mà quên viết hướng dẫn.
  if (!context.isSystemRole) return { groups, problems: [] };
  const covered = new Set(all.flatMap(g => g.items.flatMap(i => i.codes)));
  for (const m of menuCatalog) {
    if (m.code !== 'huong-dan' && !covered.has(m.code)) problems.push(`Trang "${m.label}" chưa có hướng dẫn`);
  }
  return { groups, problems };
}

// Chỉ đọc tài liệu đã khai trong 1 mục mà người dùng được xem.
async function getGuideDoc(guideFile, context, ref) {
  const all = await loadGuide(guideFile);
  const allowed = all.some(g => g.items.some(i => i.docs.includes(ref) && canSee(i, context)));
  return allowed ? readDoc(ref) : null;
}

module.exports = { parseGuide, getGuideForContext, getGuideDoc };
