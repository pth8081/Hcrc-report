// scripts/backfillForecastPostPricingScopeCanonical.js — CHẠY 1 LẦN, sắp
// xếp lại (canonical hoá) 3 cột danh sách Mã Điểm của dwh.ForecastPostPricing
// (MaDiemLoaiTru/MaDiemLoaiTruMart/MaDiemLoaiTruMinimart) — mirror ĐÚNG
// scripts/backfillForecastPostTargetsScopeCanonical.js (xem chú thích đầy
// đủ ở đó) — SỬA LỖI THẬT phát hiện qua review độc lập cùng đợt bỏ UNIQUE
// constraint `UX_ForecastPostPricing_Campaign_MaDiem_MaHang` + mở rộng
// MERGE_PRICING_SQL khớp theo đủ 6 thành phần phạm vi (bản 21/12/2026,
// xem etl/lib/forecastPostImport.js/dwh/schema.sql).
//
// Từ bản này, routes/admin/forecastPostCampaigns.js TỰ SẮP XẾP 3 cột này
// (canonicalizeScopeListForStorage()) TRƯỚC KHI GHI xuống CSDL cho
// Pricing — ĐÚNG như đã làm cho Targets ở bản 14.45. NHƯNG các dòng
// Pricing ĐÃ GHI TRƯỚC bản này (cột Mart/Minimart có từ 16/12/2026,
// trước khi canonical hoá được thêm) vẫn giữ nguyên thứ tự THÔ admin đã
// gõ lúc đó — KHÔNG tự động canonical hoá lại khi lên bản mới. Nếu không
// chạy script này 1 lần, lần admin nhập lại CÙNG 1 campaign CŨ sau khi
// lên bản mới (dù không đổi gì ở cột phạm vi) sẽ bị MERGE_PRICING_SQL
// (ON khớp nguyên văn cột, không qua chuẩn hoá) coi KHÁC phạm vi với
// dòng CŨ — tạo THÊM 1 dòng trùng lặp thay vì UPDATE đúng dòng có sẵn
// (CSDL không còn UNIQUE constraint nào chặn việc này nữa).
//
// AN TOÀN: mặc định (không truyền cờ) chỉ LIỆT KÊ các dòng SẼ đổi, KHÔNG
// ghi gì (dry-run). Truyền đúng --confirm mới thực sự UPDATE:
//   node scripts/backfillForecastPostPricingScopeCanonical.js            (xem trước)
//   node scripts/backfillForecastPostPricingScopeCanonical.js --confirm  (thực sự chạy)
require('dotenv').config();
const { sql, getPool } = require('../db');
const { canonicalizeScopeListForStorage } = require('../lib/forecastPostImport');

const POOL = 'DWH';

async function main() {
  const confirmed = process.argv.includes('--confirm');
  const pool = await getPool(POOL);
  const result = await pool.request().query(
    'SELECT Id, MaDiemLoaiTru, MaDiemLoaiTruMart, MaDiemLoaiTruMinimart FROM dwh.ForecastPostPricing'
  );

  const toUpdate = [];
  for (const r of result.recordset) {
    const canonical = {
      maDiemLoaiTru: canonicalizeScopeListForStorage(r.MaDiemLoaiTru),
      maDiemLoaiTruMart: canonicalizeScopeListForStorage(r.MaDiemLoaiTruMart),
      maDiemLoaiTruMinimart: canonicalizeScopeListForStorage(r.MaDiemLoaiTruMinimart)
    };
    if (
      canonical.maDiemLoaiTru !== r.MaDiemLoaiTru ||
      canonical.maDiemLoaiTruMart !== r.MaDiemLoaiTruMart ||
      canonical.maDiemLoaiTruMinimart !== r.MaDiemLoaiTruMinimart
    ) {
      toUpdate.push({ id: r.Id, ...canonical });
    }
  }

  console.log(`Tổng số dòng dwh.ForecastPostPricing: ${result.recordset.length}`);
  console.log(`Số dòng CẦN canonical hoá lại (thứ tự danh sách Mã Điểm thay đổi): ${toUpdate.length}`);
  if (!toUpdate.length) {
    console.log('✅ Không có dòng nào cần sửa.');
    return;
  }

  for (const row of toUpdate.slice(0, 20)) {
    console.log(`  Id=${row.id}`);
  }
  if (toUpdate.length > 20) console.log(`  ... và ${toUpdate.length - 20} dòng khác`);

  if (!confirmed) {
    console.log('\n⚠️  Đây là DRY-RUN — chưa ghi gì. Chạy lại kèm --confirm để thực sự UPDATE.');
    return;
  }

  let updated = 0;
  for (const row of toUpdate) {
    await pool.request()
      .input('id', sql.Int, row.id)
      .input('maDiemLoaiTru', sql.NVarChar(500), row.maDiemLoaiTru)
      .input('maDiemLoaiTruMart', sql.NVarChar(500), row.maDiemLoaiTruMart)
      .input('maDiemLoaiTruMinimart', sql.NVarChar(500), row.maDiemLoaiTruMinimart)
      .query(`
        UPDATE dwh.ForecastPostPricing
        SET MaDiemLoaiTru = @maDiemLoaiTru,
            MaDiemLoaiTruMart = @maDiemLoaiTruMart, MaDiemLoaiTruMinimart = @maDiemLoaiTruMinimart
        WHERE Id = @id
      `);
    updated++;
  }
  console.log(`✅ Đã canonical hoá lại ${updated} dòng.`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => { console.error(err); process.exit(1); });
