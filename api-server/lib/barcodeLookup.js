// lib/barcodeLookup.js — Dịch mã vạch (BẤT KỲ mã vạch nào đã đăng ký, KHÔNG
// chỉ mã mặc định) sang mã hàng (SKU_CODE), đọc domain `mavach_mahang` đã
// đồng bộ sẵn trong dwh.ReportFacts (job "Mã vạch theo SKU - Live
// (DSMART16)", xem etl/scripts/seedMaVachSync.js) — bản 10.75, SỬA LỖI
// THẬT: trước đây API "Giá bán" tra `maVach` trực tiếp trên domain
// `giaban_zone_sku` (vốn chỉ mang ĐÚNG 1 mã vạch MẶC ĐỊNH mỗi SKU từ
// `SKU_DEF.BARCODE`), bỏ sót mọi mã vạch PHỤ đăng ký trong `dbo.BARCODE`
// (1 SKU có thể có 2-3 mã vạch thật, xem "deploy/api/api-gia-ban-cho-doi-tac.md").
//
// bản 10.76 — thêm `loadBarcodesOf()` (chiều NGƯỢC: mã hàng -> TOÀN
// BỘ mã vạch), dùng cho API "Tồn kho" (lib/barcodeLookup.js trước đó chỉ có
// chiều mã vạch -> mã hàng, phục vụ API "Giá bán") — SỬA LỖI THẬT TƯƠNG TỰ
// bản 10.75: màn "Ghi Nhận" (HCRC Workspace) đối chiếu mã vạch quét dựa trên
// dữ liệu API "Tồn kho", mà API này trước đây cũng chỉ trả 1 mã vạch MẶC
// ĐỊNH (cột `maVach`) — quét đúng mã vạch PHỤ bị báo sai "không khớp". Gộp
// chung 1 lượt đọc `mavach_mahang` cho CẢ 2 chiều (tránh truy vấn lại 2
// lần) — xem api-server/routes/v1/reports.js (definition.attachAltBarcodes).
const { getPool } = require('../db');
const { MARKER_DOMAIN } = require('./snapshotDay');

const DOMAIN = 'mavach_mahang';

// Bản 14.82: danh mục có hơn 90.000 mã vạch, mỗi lần đọc mất cả giây. Từ lần dùng đầu tiên, danh sách tự đọc lại 5 phút một lần kể cả
// khi không ai gọi, nên lần quét không phải chờ và mã vạch mới trong DWH chỉ chậm tối đa khoảng 5 phút. Đọc lại lỗi thì dùng tạm
// danh sách cũ; cũ quá 1 giờ thì chờ đọc mới, vẫn lỗi thì báo lỗi.
const REFRESH_MS = 5 * 60 * 1000;
const STALE_LIMIT_MS = 60 * 60 * 1000;
let cache = null; // { loadedAt, lookup: Map<MaVach, MaHangHienThi>, conflicts: Map<MaVach, MaHangHienThi[]>, bySku: Map<MaHangHienThi, string[]> }
let loading = null; // nhiều yêu cầu cùng lúc chỉ đọc DWH 1 lần
let timer = null;

function refresh() {
  loading = loading || readBarcodeData().then((data) => { cache = data; return data; }).finally(() => { loading = null; });
  return loading;
}

async function loadBarcodeData() {
  if (!timer) {
    timer = setInterval(() => refresh().catch(err =>
      console.warn(`⚠️  [barcodeLookup] Không đọc lại được danh sách mã vạch, dùng tạm danh sách cũ: ${err.message}`)), REFRESH_MS);
    timer.unref();
  }
  if (cache && Date.now() - cache.loadedAt < STALE_LIMIT_MS) return cache;
  return refresh();
}

// Mã vạch đã gỡ hoặc chuyển sang mặt hàng khác trên DSMART thì dòng cũ vẫn nằm lại trong DWH (bản 14.97). Mỗi lượt đồng bộ ghi lại MỌI mã
// vạch còn trên DSMART, xong cả lượt mới ghi mốc "lượt bắt đầu lúc nào" (etl/lib/snapshotDay.js). Dòng ghi trước mốc đó là mã vạch không còn.
// Job lỡ lượt hoặc chạy dở thì mốc giữ nguyên nên không mất mã vạch nào. Chưa có mốc thì coi mọi dòng là còn.
async function loadLastRunStart(pool) {
  const { recordset } = await pool.request().query(`
    SELECT JSON_VALUE(Dimensions, '$.LuotBatDau') AS LuotBatDau FROM dwh.ReportFacts WHERE Domain = '${MARKER_DOMAIN}' AND EntityCode = '${DOMAIN}'
  `);
  const at = Date.parse(`${recordset[0]?.LuotBatDau}Z`);
  return Number.isNaN(at) ? null : at - 1000; // trừ 1 giây vì SyncedAt đã làm tròn
}

function keepCurrent(rows, lastRunStart) {
  if (lastRunStart === null) return rows;
  const current = rows.filter(r => r.SyncedAt.getTime() >= lastRunStart);
  if (current.length * 2 >= rows.length) return current;
  // Mất hơn nửa danh sách trong 1 lượt là nguồn trả thiếu, không phải do gỡ mã vạch: giữ danh sách đang có.
  console.warn(`⚠️  [barcodeLookup] Lượt đồng bộ mã vạch gần nhất chỉ có ${current.length}/${rows.length} dòng, tạm dùng cả danh sách cũ`);
  return rows;
}

async function readBarcodeData() {
  const pool = await getPool('DWH');
  const lastRunStart = await loadLastRunStart(pool); // đọc mốc trước: lượt mới xong xen giữa thì chỉ dư dòng cũ, không thiếu dòng đang đúng
  const result = await pool.request().query(`
    SELECT JSON_VALUE(Dimensions, '$.MaVach') AS MaVach, JSON_VALUE(Dimensions, '$.MaHangHienThi') AS MaHangHienThi, SyncedAt
    FROM dwh.ReportFacts
    WHERE Domain = '${DOMAIN}'
  `);
  const lookup = new Map();
  const conflicts = new Map();
  const bySku = new Map();
  for (const r of keepCurrent(result.recordset, lastRunStart)) {
    if (!r.MaVach || !r.MaHangHienThi) continue;
    const other = lookup.get(r.MaVach);
    if (other && other !== r.MaHangHienThi) {
      const skus = conflicts.get(r.MaVach) || [other];
      if (!skus.includes(r.MaHangHienThi)) skus.push(r.MaHangHienThi);
      conflicts.set(r.MaVach, skus);
    }
    lookup.set(r.MaVach, r.MaHangHienThi);
    if (!bySku.has(r.MaHangHienThi)) bySku.set(r.MaHangHienThi, []);
    if (!bySku.get(r.MaHangHienThi).includes(r.MaVach)) bySku.get(r.MaHangHienThi).push(r.MaVach);
  }
  return { loadedAt: Date.now(), lookup, conflicts, bySku };
}

// Các mặt hàng đang dùng mã vạch này: [] nếu không có, từ 2 trở lên nếu DSMART khai 1 mã vạch cho nhiều mặt hàng.
async function findSkusByBarcode(barcode) {
  const { lookup, conflicts } = await loadBarcodeData();
  if (conflicts.has(barcode)) return conflicts.get(barcode);
  return lookup.has(barcode) ? [lookup.get(barcode)] : [];
}

// Hàm (mã hàng, mã vạch mặc định) -> mọi mã vạch của mặt hàng. Danh sách mã vạch chưa có mặt hàng đó thì dùng tạm mã mặc định, trừ khi mã đó
// đang thuộc mặt hàng khác.
async function loadBarcodesOf() {
  const { lookup, bySku } = await loadBarcodeData();
  return (maHang, defaultBarcode) => bySku.get(maHang)
    || (defaultBarcode && !lookup.has(defaultBarcode) ? [defaultBarcode] : []);
}

module.exports = { findSkusByBarcode, loadBarcodesOf };
