// lib/promoPriceLookup.js — Giá khuyến mại đang áp dụng của 1 mã hàng tại 1 siêu thị (bản 14.77). Đọc domain `khuyenmai_gia` (ETL
// đồng bộ 15 phút/lần từ bảng chương trình khuyến mại của DSMART, xem etl/lib/khuyenMaiGiaSync.js). Cần riêng vì bảng giá trung
// tâm chỉ có khuyến mại của vùng 000 và 002.
//
// Nhiều chương trình cùng áp dụng (riêng siêu thị, cả vùng, hoặc trùng nhau) thì lấy GIÁ THẤP NHẤT, đúng như quầy thu ngân
// (người dùng chốt 23/12/2026; so với giá bán thật: khớp 190/206 dòng, ưu tiên giá riêng chỉ khớp 136/206).
const { getPool } = require('../db');

const CACHE_TTL_MS = 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_LIMIT_MS = 60 * 60 * 1000; // DWH lỗi thì dùng tạm danh sách đã đọc trong 1 giờ gần nhất, lâu hơn thì báo lỗi
let cache = null; // { loadedAt, bySource: Map<nguồn, Map<mã hàng, [khuyến mại]>> }
let loading = null; // nhiều yêu cầu cùng lúc chỉ đọc DWH 1 lần

async function readPromos() {
  const pool = await getPool('DWH');
  const { recordset } = await pool.request().query(`
    SELECT SourceSystem, Dimensions, Measures, SyncedAt FROM dwh.ReportFacts WHERE Domain = 'khuyenmai_gia'
  `);
  const bySource = new Map();
  for (const r of recordset) {
    const d = JSON.parse(r.Dimensions);
    if (!bySource.has(r.SourceSystem)) bySource.set(r.SourceSystem, new Map());
    const bySku = bySource.get(r.SourceSystem);
    if (!bySku.has(d.MaHangHienThi)) bySku.set(d.MaHangHienThi, []);
    bySku.get(d.MaHangHienThi).push({
      zone: d.MaVungGia, maDiem: d.MaDiem, from: d.TuNgay, to: d.DenNgay,
      price: JSON.parse(r.Measures).GiaKhuyenMai, syncedAt: r.SyncedAt
    });
  }
  return bySource;
}

// Trả Map<mã hàng, [khuyến mại]> của đúng nguồn đang cấp giá, null nếu nguồn đó chưa đồng bộ chương trình nào.
async function loadPromosBySku(sourceSystem) {
  if (!cache || Date.now() - cache.loadedAt > CACHE_TTL_MS) {
    loading = loading || readPromos()
      .then((bySource) => { cache = { loadedAt: Date.now(), bySource }; })
      .finally(() => { loading = null; });
    try {
      await loading;
    } catch (err) {
      if (!cache || Date.now() - cache.loadedAt > STALE_LIMIT_MS) throw err;
      console.warn(`⚠️  [promoPriceLookup] Không đọc được khuyến mại, dùng tạm danh sách đã đọc trước đó: ${err.message}`);
    }
  }
  return cache.bySource.get(sourceSystem) || null;
}

const vnDayStart = (day) => Date.parse(`${day}T00:00:00.000Z`) - VN_OFFSET_MS;

// Trả { price, changedAt }: price = null nếu không có khuyến mại; changedAt = lần gần nhất khuyến mại của mã này ở siêu thị này bắt
// đầu, kết thúc hoặc bị sửa (null nếu không biết). So ngày theo giờ Việt Nam, tính cả ngày cuối (DenNgay).
// Giá khuyến mại không thấp hơn giá thường thì coi như không có: quầy thu giá thường.
function pickPromo(promos, { zone, maDiem, regularPrice, now = Date.now() }) {
  const today = new Date(now + VN_OFFSET_MS).toISOString().slice(0, 10);
  const applicable = promos.filter(p => (p.maDiem ? p.maDiem === maDiem : p.zone === zone));
  const chosen = applicable
    .filter(p => p.from <= today && today <= p.to && p.price > 0 && (!(regularPrice > 0) || p.price < regularPrice))
    .sort((a, b) => a.price - b.price)[0] || null;

  const moments = applicable.flatMap(p => [vnDayStart(p.from), vnDayStart(p.to) + DAY_MS]);
  if (chosen) moments.push(new Date(chosen.syncedAt).getTime());
  const past = moments.filter(t => t <= now);
  return { price: chosen ? chosen.price : null, changedAt: past.length ? new Date(Math.max(...past)) : null };
}

module.exports = { loadPromosBySku, pickPromo };
