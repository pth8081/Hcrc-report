// lib/loyaltyStore.js — Đọc chương trình tích điểm, giờ Việt Nam, và bật/tắt job đồng bộ theo chương trình (bản 15.0).
const { sql, getPool } = require('../db');
const { needsJob, openAt, statusOf } = require('./loyaltyCalc');
const { canPost } = require('./loyaltyPost');
const { parseStkList } = require('./diemStkMappingImport');
const { logInfo } = require('./systemLog');

const LOYALTY_JOB_TYPE = 'loyalty';

const nowVn = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');

const PROGRAM_COLUMNS = `Id, Name, CONVERT(CHAR(10), StartDate, 120) AS TuNgay, CONVERT(CHAR(10), EndDate, 120) AS DenNgay, PhamVi, MaDiemList, TheoDanhSach, HinhThuc, DieuKienJson, PhanTramDsmart, DiemToiDa,
  Emails, SoNgayTra, SoPhutNhan, DaiVoucherJson, BatBuocBill, DaDocMoiBill, CONVERT(CHAR(10), DoiSoatTuNgay, 120) AS DoiSoatTuNgay, IsActive, CONVERT(CHAR(16), KetThucLuc, 120) AS KetThucLuc, DaMo, DaChot, PhienBan, PhienBanDaTinh, LastRunAt, LastError, CreatedAt, CreatedBy,
  GhiDiem, CONVERT(CHAR(16), GhiDiemLuc, 120) AS GhiDiemLuc, GhiDiemBoi, GhiDiemLyDo, GhiThuJson, NguongDuyet, HoanDiem`;

function toProgram(r) {
  return {
    id: r.Id, name: r.Name, hinhThuc: r.HinhThuc, tuNgay: r.TuNgay, denNgay: r.DenNgay, phamVi: r.PhamVi,
    maDiems: new Set(String(r.MaDiemList || '').split(',').map(s => s.trim()).filter(Boolean)),
    theoDanhSach: !!r.TheoDanhSach, dieuKien: JSON.parse(r.DieuKienJson), phanTramDsmart: r.PhanTramDsmart === null ? null : Number(r.PhanTramDsmart), diemToiDa: r.DiemToiDa || null, emails: r.Emails, soNgayTra: r.SoNgayTra,
    soPhutNhan: r.SoPhutNhan, batBuocBill: !!r.BatBuocBill, daDocMoiBill: !!r.DaDocMoiBill, doiSoatTuNgay: r.DoiSoatTuNgay, daiVoucher: r.DaiVoucherJson ? JSON.parse(r.DaiVoucherJson) : [],
    isActive: !!r.IsActive, ketThucLuc: r.KetThucLuc || null, daMo: !!r.DaMo, daChot: !!r.DaChot,
    phienBan: r.PhienBan, phienBanDaTinh: r.PhienBanDaTinh, lastRunAt: r.LastRunAt, lastError: r.LastError, createdAt: r.CreatedAt, createdBy: r.CreatedBy,
    ghiDiem: !!r.GhiDiem, ghiDiemLuc: r.GhiDiemLuc, ghiDiemBoi: r.GhiDiemBoi, ghiDiemLyDo: r.GhiDiemLyDo, ghiThu: r.GhiThuJson ? JSON.parse(r.GhiThuJson) : null, nguongDuyet: Number(r.NguongDuyet), hoanDiem: !!r.HoanDiem
  };
}

async function loadPrograms(pool) {
  const result = await pool.request().query(`SELECT ${PROGRAM_COLUMNS} FROM dwh.LoyaltyPrograms ORDER BY StartDate DESC, Id DESC`);
  return result.recordset.map(toProgram);
}

async function loadProgram(pool, id) {
  const result = await pool.request().input('id', sql.Int, id).query(`SELECT ${PROGRAM_COLUMNS} FROM dwh.LoyaltyPrograms WHERE Id = @id`);
  return result.recordset.length ? toProgram(result.recordset[0]) : null;
}

/** mã kho -> { maDiem, tenSieuThi, loaiChuoi }, theo trang "Ánh xạ Điểm - STK_ID". Mã kho mới được ưu tiên hơn mã kho cũ. */
async function loadStoreLookup() {
  const admin = await getPool('ADMIN');
  const { recordset } = await admin.request().query('SELECT MaDiem, MaStkCu, MaStkMoi, TenSieuThi, LoaiChuoi FROM etl.DiemStkMapping WHERE IsActive = 1');
  const lookup = new Map();
  for (const column of ['MaStkMoi', 'MaStkCu']) {
    for (const r of recordset) {
      for (const stk of parseStkList(r[column])) if (!lookup.has(stk)) lookup.set(stk, { maDiem: String(r.MaDiem).trim(), tenSieuThi: r.TenSieuThi, loaiChuoi: r.LoaiChuoi });
    }
  }
  return lookup;
}

async function loadLoyaltyJob() {
  const admin = await getPool('ADMIN');
  const result = await admin.request().input('type', sql.VarChar(10), LOYALTY_JOB_TYPE).query('SELECT TOP 1 * FROM etl.SyncJobs WHERE Type = @type ORDER BY Id');
  return result.recordset[0] || null;
}

async function setJobActive(job, isActive) {
  const admin = await getPool('ADMIN');
  await admin.request().input('id', sql.Int, job.Id).input('on', sql.Bit, isActive ? 1 : 0).query('UPDATE etl.SyncJobs SET IsActive = @on WHERE Id = @id');
}

/**
 * Chạy mỗi phút. Có chương trình vừa tới giờ mở thì bật job; không còn chương trình nào cần job thì tắt job.
 * Chỉ bật đúng lúc 1 chương trình mở: người quản trị tắt tay giữa chừng thì job vẫn tắt.
 */
async function switchLoyaltyJob(now = nowVn()) {
  const pool = await getPool('DWH');
  const programs = await loadPrograms(pool);
  if (!programs.length) return null;
  const opening = programs.filter(p => !p.daMo && p.isActive && now >= openAt(p) && statusOf(p, now) === 'CHAY');
  const job = await loadLoyaltyJob();
  if (!job) return null;
  if (opening.length) {
    if (!job.IsActive) await setJobActive(job, true);
    for (const p of opening) await pool.request().input('id', sql.Int, p.id).query('UPDATE dwh.LoyaltyPrograms SET DaMo = 1 WHERE Id = @id');
    logInfo(`🎁 [Tích điểm] Mở chương trình: ${opening.map(p => p.name).join(', ')}. Job đồng bộ đã bật.`);
    return 'on';
  }
  if (job.IsActive && !programs.some(p => needsJob(p, now) || canPost(p, now))) { // đã đóng mà IT còn bật ghi thì job chạy tiếp để ghi nốt
    await setJobActive(job, false);
    logInfo('🎁 [Tích điểm] Không còn chương trình nào đang chạy hoặc chờ bill trả. Job đồng bộ đã tắt.');
    return 'off';
  }
  return null;
}

module.exports = { LOYALTY_JOB_TYPE, nowVn, loadPrograms, loadProgram, loadStoreLookup, loadLoyaltyJob, setJobActive, switchLoyaltyJob };
