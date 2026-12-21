// scripts/backfillForecastPostTargetsScopeCanonical.js — CHẠY 1 LẦN, sắp
// xếp lại (canonical hoá) 4 cột danh sách Mã Điểm của dwh.ForecastPostTargets
// (MaDiemApDung/MaDiemLoaiTru/MaDiemLoaiTruMart/MaDiemLoaiTruMinimart) —
// SỬA LỖI THẬT phát hiện qua review độc lập (bản 14.45).
//
// Từ bản 14.45, routes/admin/forecastPostCampaigns.js TỰ SẮP XẾP các
// danh sách Mã Điểm này (canonicalizeScopeListForStorage(), etl/lib/
// forecastPostImport.js) TRƯỚC KHI GHI xuống CSDL — để 2 lần nhập file
// CÙNG 1 tập mã nhưng gõ KHÁC THỨ TỰ (vd "004, 001" rồi sau đó "001,
// 004") vẫn khớp đúng MERGE_TARGET_SQL (ON khớp nguyên văn cột, không
// qua chuẩn hoá) để UPDATE đúng dòng cũ thay vì tạo dòng mới trùng lặp.
//
// NHƯNG các dòng ĐÃ GHI TRƯỚC bản 14.45 (nhập qua UI cũ, khi CHƯA có
// canonical hoá) vẫn giữ nguyên thứ tự THÔ admin đã gõ lúc đó — KHÔNG tự
// động canonical hoá lại khi lên bản mới. Nếu không chạy script này 1
// lần, lần admin nhập lại CÙNG 1 campaign CŨ sau khi lên bản 14.45 (dù
// không đổi gì ở cột phạm vi) sẽ bị MERGE coi KHÁC phạm vi với dòng CŨ
// (dòng mới ghi vào đã canonical, dòng cũ trong CSDL thì chưa) — tạo
// THÊM 1 dòng trùng lặp thay vì UPDATE đúng dòng có sẵn.
//
// AN TOÀN: mặc định (không truyền cờ) chỉ LIỆT KÊ các dòng SẼ đổi, KHÔNG
// ghi gì (dry-run). Truyền đúng --confirm mới thực sự UPDATE:
//   node scripts/backfillForecastPostTargetsScopeCanonical.js            (xem trước)
//   node scripts/backfillForecastPostTargetsScopeCanonical.js --confirm  (thực sự chạy)
require('dotenv').config();
const { sql, getPool } = require('../db');
const { canonicalizeScopeListForStorage } = require('../lib/forecastPostImport');

const POOL = 'DWH';

async function main() {
  const confirmed = process.argv.includes('--confirm');
  const pool = await getPool(POOL);
  const result = await pool.request().query(
    'SELECT Id, MaDiemApDung, MaDiemLoaiTru, MaDiemLoaiTruMart, MaDiemLoaiTruMinimart FROM dwh.ForecastPostTargets'
  );

  const toUpdate = [];
  for (const r of result.recordset) {
    const canonical = {
      maDiemApDung: canonicalizeScopeListForStorage(r.MaDiemApDung),
      maDiemLoaiTru: canonicalizeScopeListForStorage(r.MaDiemLoaiTru),
      maDiemLoaiTruMart: canonicalizeScopeListForStorage(r.MaDiemLoaiTruMart),
      maDiemLoaiTruMinimart: canonicalizeScopeListForStorage(r.MaDiemLoaiTruMinimart)
    };
    if (
      canonical.maDiemApDung !== r.MaDiemApDung ||
      canonical.maDiemLoaiTru !== r.MaDiemLoaiTru ||
      canonical.maDiemLoaiTruMart !== r.MaDiemLoaiTruMart ||
      canonical.maDiemLoaiTruMinimart !== r.MaDiemLoaiTruMinimart
    ) {
      toUpdate.push({ id: r.Id, ...canonical });
    }
  }

  console.log(`Tổng số dòng dwh.ForecastPostTargets: ${result.recordset.length}`);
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
      .input('maDiemApDung', sql.NVarChar(500), row.maDiemApDung)
      .input('maDiemLoaiTru', sql.NVarChar(500), row.maDiemLoaiTru)
      .input('maDiemLoaiTruMart', sql.NVarChar(500), row.maDiemLoaiTruMart)
      .input('maDiemLoaiTruMinimart', sql.NVarChar(500), row.maDiemLoaiTruMinimart)
      .query(`
        UPDATE dwh.ForecastPostTargets
        SET MaDiemApDung = @maDiemApDung, MaDiemLoaiTru = @maDiemLoaiTru,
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
