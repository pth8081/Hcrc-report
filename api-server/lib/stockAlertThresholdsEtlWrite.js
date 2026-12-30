// lib/stockAlertThresholdsEtlWrite.js — Ghi THẲNG vào bảng etl.
// StockAlertThresholds trong CSDL ETL (HCRC_ETL, pool "ETL_DB" — xem db.js)
// — bản 8.70, theo yêu cầu người dùng: thay vì làm thêm API trong etl,
// api-server kết nối CHÉO sang CSDL ETL rồi ghi thẳng, dùng LẠI đúng tài
// khoản SQL Server etl/.env ADMIN_* đã có sẵn (etl_admin — đã có quyền ghi
// bảng này vì chính etl app cũng dùng tài khoản đó) — KHÔNG tạo tài khoản
// SQL mới. Cùng quy tắc nhập file với etl-admin (bản 14.62, mục 16.1
// hướng_dẫn_báo_cáo.md, etl/lib/importPlan.js): mặc định cập nhật/thêm, giữ
// dòng không có trong file; "Thay toàn bộ" thì hỏi lại rồi mới xoá mọi dòng cũ
// trong phạm vi của người nhập (bản 16.9). 2 codebase tách biệt nên không require chéo được.
const crypto = require('crypto');
const { sql } = require('../db');

const INSERT_BATCH_SIZE = 500;

function sqlNStr(value) {
  return `N'${String(value).replace(/'/g, "''")}'`;
}
function sqlNStrOrNull(value) {
  return value === null || value === undefined || value === '' ? 'NULL' : sqlNStr(value);
}

// Kiểm tra lại hình dạng rows TRƯỚC khi ghi — dữ liệu đến qua HTTP từ
// rp-server (đã tự kiểm tra/lọc theo storeScope phía đó), nhưng vẫn không
// tin tưởng mù quáng dữ liệu qua dây nối service-to-service: validate lại
// đúng 3 trường bắt buộc, tránh NaN/chuỗi rỗng lọt xuống SQL.
function validateRows(rows) {
  if (!Array.isArray(rows)) return 'rows phải là mảng';
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r || typeof r.maHang !== 'string' || !r.maHang.trim()) return `Dòng ${i + 1}: thiếu maHang`;
    if (typeof r.maDiem !== 'string' || !r.maDiem.trim()) return `Dòng ${i + 1}: thiếu maDiem`;
    if (!Number.isFinite(Number(r.nguongCanhBao))) return `Dòng ${i + 1}: nguongCanhBao không hợp lệ`;
  }
  return null;
}

const keyOf = (r) => `${r.maHang.trim()}\u0000${r.maDiem.trim()}`.toUpperCase();
const sameText = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();

// missing: trường (tenHang/nhaCungCap) mà file không có cột -> giữ giá trị cũ. Trả { needsConfirm... }
// khi replaceAll mà chưa có confirmToken đúng, ngược lại trả số dòng đã xử lý.
// storeScope (rp-server gửi): null = người nhập phụ trách mọi siêu thị; không gửi (rp-server bản cũ) thì chỉ thay siêu thị có trong file.
async function writeStockAlertThresholdsInEtl(pool, rows, importedBy, { missing = [], replaceAll = false, confirmToken = null, storeScope } = {}) {
  const error = validateRows(rows);
  if (error) { const err = new Error(error); err.status = 400; throw err; }

  const maDiems = [...new Set(rows.map(r => r.maDiem.trim()))];
  const stores = replaceAll && storeScope !== undefined ? storeScope : maDiems;
  const existing = rows.length ? (await pool.request().query(`
    SELECT Id AS id, MaHang AS maHang, MaDiem AS maDiem, NguongCanhBao AS nguongCanhBao, TenHang AS tenHang, NhaCungCap AS nhaCungCap
    FROM etl.StockAlertThresholds ${stores ? `WHERE MaDiem IN (${stores.map(sqlNStr).join(', ') || 'NULL'})` : ''}
  `)).recordset : [];
  const oldByKey = new Map(existing.map(r => [keyOf(r), r]));
  const fileKeys = new Set(rows.map(keyOf));
  const toDelete = replaceAll && rows.length ? existing.filter(r => !fileKeys.has(keyOf(r))) : [];

  if (replaceAll) {
    const token = crypto.createHash('sha1').update(JSON.stringify([rows.length, toDelete.map(r => r.id).sort()])).digest('hex');
    if (confirmToken !== token) {
      return {
        needsConfirm: 'replace', confirmToken: token, stores: stores || ['tất cả'], isAllStores: !stores, existingCount: existing.length, fileCount: rows.length,
        deleteCount: toDelete.length, sample: toDelete.slice(0, 20).map(r => `${r.maHang} (${r.maDiem})`)
      };
    }
  }

  const counts = { inserted: 0, updated: 0, unchanged: 0, deleted: toDelete.length, replaceAll };
  const matched = [];
  const newRows = rows.map(r => {
    const old = oldByKey.get(keyOf(r));
    const row = { ...r };
    if (!old) { counts.inserted++; return row; }
    matched.push(old);
    for (const field of ['tenHang', 'nhaCungCap']) if (missing.includes(field)) row[field] = old[field];
    const same = Math.abs(Number(row.nguongCanhBao) - Number(old.nguongCanhBao)) < 0.0001
      && sameText(row.tenHang, old.tenHang) && sameText(row.nhaCungCap, old.nhaCungCap);
    if (same) counts.unchanged++; else counts.updated++;
    return row;
  });

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const oldIds = [...matched, ...toDelete].map(r => Number(r.id));
    for (let i = 0; i < oldIds.length; i += 1000) {
      await new sql.Request(tx).query(`DELETE FROM etl.StockAlertThresholds WHERE Id IN (${oldIds.slice(i, i + 1000).join(',')})`);
    }
    for (let i = 0; i < newRows.length; i += INSERT_BATCH_SIZE) {
      const values = newRows.slice(i, i + INSERT_BATCH_SIZE).map(r => `(${sqlNStr(r.maHang.trim())}, ${sqlNStr(r.maDiem.trim())}, ${Number(r.nguongCanhBao)}, ${sqlNStrOrNull(r.tenHang)}, ${sqlNStrOrNull(r.nhaCungCap)}, ${importedBy ? sqlNStr(importedBy) : 'NULL'})`).join(',\n');
      await new sql.Request(tx).query(`
        INSERT INTO etl.StockAlertThresholds (MaHang, MaDiem, NguongCanhBao, TenHang, NhaCungCap, ImportedBy)
        VALUES ${values};
      `);
    }
    await tx.commit();
    return counts;
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

module.exports = { writeStockAlertThresholdsInEtl };
