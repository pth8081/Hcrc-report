// jobs/loyaltyMailer.js — Email hằng ngày của "Chương trình tặng voucher - tích điểm khách hàng" cho người quản lý chương trình (bản 15.0, bc-tich-diem.md mục 1).
// Từ 7h30 sáng gửi số liệu ngày hôm trước, đủ các sheet. Ngày sau khi chương trình đóng: kèm thông báo đã dừng tích điểm và số tổng cả chương trình.
// Trong số ngày cho trả hàng (hoặc cho nhận voucher) sau khi đóng: chỉ gửi ngày nào có bill trả, huỷ, hoặc có phát voucher.
// Chương trình tặng voucher: thư là kết quả đối soát phát voucher của ngày hôm trước (bản 17.0, mục 1.13). app.LoyaltyMailLog giữ mỗi ngày chỉ gửi 1 lần.
const cron = require('node-cron');
const { sql, getPool } = require('../db');
const { loadDefinition, runDefinitionForExport } = require('../lib/reportRunner');
const { resolveReportHeading, formatDateVN } = require('../lib/reportTitleDate');
const { exportMultiSheetExcel } = require('../lib/exportFile');
const { sendMail } = require('../lib/mailer');
const { logAction } = require('../lib/auditLog');
const { isSchedulerLeader } = require('../lib/clusterLeader');
const { loadPrograms, loadTotals, loadPosting, sheetOptionsFor } = require('../lib/tichDiemRunner');
const phat = require('../lib/tichDiemPhatVoucher');
const { loadDiemStkMapping } = require('../lib/diemStkMapping');
const { createRequestCache } = require('../lib/reportHeavyDataCache');
const { isVoucher } = require('../lib/tichDiemVoucher');
const { pickupDays } = require('../lib/voucherIssueRules');

const REPORT_ID = 'bc-tich-diem';
const SEND_FROM = '07:30';
const WAIT_UNTIL = '09:00'; // job tính điểm chưa chạy sau nửa đêm thì đợi tới giờ này rồi vẫn gửi, kèm lời nhắc
const LATE_DAYS = 2; // như etl/lib/loyaltyCalc.js
const MAX_ATTEMPTS = 3;
const BODY_ROWS = 20;
const SYSTEM_REQ = { user: { username: 'scheduler' }, ip: null };

const vn = (n) => Number(n).toLocaleString('vi-VN');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const vnMinute = (date) => new Date(date.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

async function loadLog(programId, day) {
  const pool = await getPool('RP');
  const result = await pool.request().input('id', sql.Int, programId).input('day', sql.Date, day).query('SELECT Status, Attempts FROM app.LoyaltyMailLog WHERE ProgramId = @id AND NgaySoLieu = @day');
  return result.recordset[0] || null;
}

async function saveLog(programId, day, status, error) {
  const pool = await getPool('RP');
  await pool.request().input('id', sql.Int, programId).input('day', sql.Date, day).input('status', sql.VarChar(10), status).input('error', sql.NVarChar(1000), error ? String(error).slice(0, 1000) : null).query(`
    UPDATE app.LoyaltyMailLog SET Status = @status, Attempts = Attempts + 1, LastError = @error, SentAt = SYSUTCDATETIME() WHERE ProgramId = @id AND NgaySoLieu = @day;
    IF @@ROWCOUNT = 0 INSERT INTO app.LoyaltyMailLog (ProgramId, NgaySoLieu, Status, LastError) VALUES (@id, @day, @status, @error);`);
}

async function buildWorkbook(program, day, requestCache) {
  const definition = await loadDefinition(REPORT_ID);
  if (!definition || !definition.isActive) throw new Error('Chưa tạo báo cáo bc-tich-diem hoặc báo cáo đang tắt');
  const sheets = [];
  let fileTitle = null;
  let detail = null;
  for (const opt of await sheetOptionsFor({ programId: program.id })) {
    const filters = { programId: program.id, eventDate: { from: day, to: day }, sheet: opt.value, __storeScope: null, __heavyDataCache: requestCache };
    const result = await runDefinitionForExport(definition, filters);
    const heading = resolveReportHeading(definition, filters, result);
    if (!fileTitle) { fileTitle = heading.fileTitle; detail = result; }
    const title = `${heading.title} — ${opt.label}${heading.titleSuffix ? ` (${heading.titleSuffix})` : ''}`;
    sheets.push({ definition: { ...definition, columns: result.columns, title }, rows: result.rows, sheetName: opt.label });
  }
  return { attachment: { filename: `${fileTitle}.xlsx`, content: await exportMultiSheetExcel(sheets) }, detail };
}

const NAY = '<p style="font-size:12px;color:#5a6672;">';
const table = (columns, rows) => `<table style="border-collapse:collapse;width:100%;margin-bottom:14px;"><tr>${columns.map(c => `<th style="background:#1f4e78;color:#fff;text-align:left;padding:7px 8px;font-size:13px;">${c.label}</th>`).join('')}</tr>${rows.map((r) => {
  const style = CELL + (r.__rowFillColor ? `background:#${r.__rowFillColor};` : '') + (r.dam ? 'font-weight:bold;' : '');
  return `<tr>${columns.map(c => `<td style="${style}">${esc(typeof r[c.key] === 'number' ? `${vn(r[c.key])}${c.format === 'percent' ? '%' : ''}` : r[c.key])}</td>`).join('')}</tr>`;
}).join('')}</table>`;

/** Kết quả đối soát phát voucher của ngày `day`. */
async function loadCheck(program, day, requestCache) {
  const mapping = await loadDiemStkMapping();
  const handout = await phat.loadHandout(program, mapping, { __heavyDataCache: requestCache });
  const { bills, issues, items } = await phat.filterHandout(handout, { from: day, to: day }, {});
  const stores = [...phat.sumByStore(bills, items).values()].map(s => ({ ...s, tenSieuThi: handout.nameOf(s.maDiem, s.stkId) })).sort((a, b) => String(a.maDiem || '').localeCompare(String(b.maDiem || '')));
  return { suspects: phat.countSuspects(items), problems: phat.problemRows(items, handout.nameOf), stores, total: phat.sumTotals(stores), issued: issues.length, warnings: [...phat.usedWarnings(handout, items), ...handout.warnings] };
}

function voucherBody(program, check) {
  const card = (label, value, color = '#1f4e78') => `<td style="background:#eef3f8;padding:10px 14px;font-size:12px;color:#5a6672;">${label}<br><b style="font-size:18px;color:${color};">${vn(value)}</b></td>`;
  const { total, problems, stores } = check;
  return `<table cellspacing="6"><tr>${card('Bill được tặng', total.daPhat + total.chuaPhat)}${card('Đã phát', total.daPhat)}${card('Chưa phát', total.chuaPhat, '#b45f06')}${card('Phát không có số bill', total.khongBill)}${card('Chờ bill về', total.choBill)}${card('Nghi vấn', total.nghiVan, '#b3261e')}</tr></table>
${problems.length ? table(phat.PROBLEM_COLUMNS.filter(c => c.key !== 'stt'), problems.slice(0, BODY_ROWS)) : '<p><b>Không có vấn đề nào.</b></p>'}
${problems.length > BODY_ROWS ? `${NAY}Thư chỉ hiện ${BODY_ROWS} dòng đầu, sheet "Đối chiếu phát voucher" trong file kèm có đủ ${vn(problems.length)} dòng.</p>` : ''}
${stores.length ? `<h3 style="font-size:15px;">Theo siêu thị</h3>${table([{ key: 'tenSieuThi', label: 'Siêu thị' }, ...phat.STORE_COLUMNS], [...stores, { ...total, tenSieuThi: 'Tổng cộng', dam: true }])}` : ''}
${check.warnings.map(w => `<p style="font-size:12px;color:#c00000;">${esc(w)}</p>`).join('')}`;
}

const CELL = 'padding:6px 8px;border-bottom:1px solid #d9dee2;font-size:13px;';
function buildHtml({ program, day, today, dayTotals, allTotals, detail, closed, stale, check, posting }) {
  const card = (label, value) => `<td style="background:#eef3f8;padding:10px 14px;font-size:12px;color:#5a6672;">${label}<br><b style="font-size:18px;color:#1f4e78;">${value}</b></td>`;
  const tangVoucher = isVoucher(program);
  const rows = detail.rows.filter(r => !r.__isGrandTotal);
  const head = ['Giờ', 'Siêu thị', 'Số bill', 'Mã thẻ', 'Giá trị', tangVoucher ? 'Voucher' : 'Điểm', 'Trạng thái'].map(h => `<th style="background:#1f4e78;color:#fff;text-align:left;padding:7px 8px;font-size:13px;">${h}</th>`).join('');
  const body = rows.slice(0, BODY_ROWS).map((r) => {
    const style = CELL + (r.__rowFillColor ? `background:#${r.__rowFillColor};color:#9c0006;` : '');
    return `<tr>${[r.gio, r.tenSieuThi, r.soBill, r.maThe, vn(r.giaTri), vn(tangVoucher ? r.menhGia : r.diemChuongTrinh), r.trangThai].map(v => `<td style="${style}">${esc(v)}</td>`).join('')}</tr>`;
  }).join('');
  const left = daysBetween(today, program.denNgay) + 1;
  const lastMail = addDays(program.denNgay, Math.max(program.soNgayTra, pickupDays(program)));
  const state = closed
    ? `Chương trình đã đóng từ ${program.ketThucLuc ? `${program.ketThucLuc.slice(11)} ngày ${formatDateVN(program.ketThucLuc.slice(0, 10), '/')}` : `24:00 ngày ${formatDateVN(program.denNgay, '/')}`}, không ${tangVoucher ? 'tặng voucher' : 'tích điểm'} nữa. Bill trả hàng trong vòng ${program.soNgayTra} ngày sau khi mua vẫn được ${tangVoucher ? 'xét lại số tiền voucher tặng' : 'trừ điểm'}.`
    : `Chương trình còn ${left} ngày, tính cả hôm nay.`;
  return `<div style="font-family:Arial,sans-serif;color:#1a2430;">
<h2 style="font-size:18px;">${esc(program.name)}: ngày ${formatDateVN(day, '/')}</h2>
${closed ? `<p style="background:#fff4d6;border-left:4px solid #e0a100;padding:8px 12px;"><b>Chương trình đã hết hiệu lực, hệ thống đã dừng ${tangVoucher ? 'tặng voucher' : 'tích điểm'}.</b></p>` : ''}
${posting && posting.loi ? `<p style="color:#c00000;"><b>${vn(posting.loi)} dòng ghi điểm vào DSMART bị lỗi</b>, báo IT xem ở trang ETL "Chương trình tích điểm", nút "Ghi điểm DSMART".</p>` : ''}
${posting && posting.choDuyet ? `<p style="color:#b45f06;"><b>${vn(posting.choDuyet)} bill nhiều điểm đang chờ IT duyệt.</b></p>` : ''}
${stale ? `<p style="color:#c00000;">Job tính ${tangVoucher ? 'voucher' : 'điểm'} chưa chạy lại sau nửa đêm, số liệu cuối ngày có thể thiếu.</p>` : ''}
${check ? voucherBody(program, check) : `<table cellspacing="6"><tr>${card(tangVoucher ? 'Bill được tặng' : 'Bill được tích', vn(dayTotals.soBillDat))}${card('Bill trả, huỷ', vn(dayTotals.soBillTra))}${tangVoucher
    ? card('Tiền voucher tặng', vn(dayTotals.voucherTang)) + card('Tiền voucher tặng thay đổi', vn(dayTotals.voucherThu))
    : card('Điểm tích', vn(dayTotals.diemTich)) + card('Điểm trừ', vn(dayTotals.diemTru))}</tr></table>
${rows.length ? `<table style="border-collapse:collapse;width:100%;"><tr>${head}</tr>${body}</table>` : '<p>Không có bill nào.</p>'}
${rows.length > BODY_ROWS ? `<p style="font-size:12px;color:#5a6672;">Thư chỉ hiện ${BODY_ROWS} bill đầu, file kèm có đủ ${vn(rows.length)} dòng.</p>` : ''}
`}
<p style="font-size:13px;">Luỹ kế từ ${formatDateVN(program.tuNgay, '/')} đến ${formatDateVN(day, '/')}: ${vn(allTotals.soBillDat)} bill được ${tangVoucher ? 'tặng' : 'tích'}, ${vn(allTotals.soBillTra)} bill trả hoặc huỷ, khách còn ${tangVoucher ? `${vn(allTotals.soVoucher)} voucher, tổng ${vn(allTotals.voucherCon)} đồng` : `${vn(allTotals.diemConLai)} điểm`}.</p>
<p style="font-size:13px;">${state}</p>
${check && closed ? `<p style="font-size:13px;">Thư đối soát gửi tới ngày ${formatDateVN(addDays(lastMail, 1), '/')}. Sau đó khách vẫn có thể tiêu voucher: mở báo cáo, sheet "Đối chiếu phát voucher", để xem tới hôm nay.</p>` : ''}
<p style="font-size:12px;color:#5a6672;">${tangVoucher ? 'Chương trình tặng voucher, không đồng bộ gì sang DSMART' : `Ghi điểm vào DSMART: ${esc(posting.text)}`}. File kèm có thông tin khách hàng, chỉ dùng nội bộ.</p></div>`;
}

/** Gửi số liệu ngày `day` của 1 chương trình. Trả false khi không có gì để gửi. */
async function sendProgramMail(program, day, { today, stale }) {
  const dayTotals = await loadTotals(program, { from: day, to: day }, {});
  const closed = day >= program.denNgay;
  const requestCache = createRequestCache();
  const check = isVoucher(program) ? await loadCheck(program, day, requestCache) : null;
  if (day > program.denNgay && !(dayTotals.soBillDat + dayTotals.soBillTra + (check ? check.issued + check.problems.length : 0))) return false;
  const allTotals = await loadTotals(program, { from: program.tuNgay, to: day }, {});
  const { attachment, detail } = await buildWorkbook(program, day, requestCache);
  await sendMail({
    to: program.emails,
    subject: check ? `[${program.name}] Đối soát phát voucher ngày ${formatDateVN(day, '.')}: ${check.suspects ? `${vn(check.suspects)} trường hợp cần xem` : 'không có nghi vấn'}${closed ? ' (chương trình đã đóng)' : ''}` : `[${program.name}] ${closed ? 'Chương trình đã đóng, báo cáo' : 'Báo cáo'} ngày ${formatDateVN(day, '.')}`,
    text: `Chương trình tặng voucher - tích điểm khách hàng "${program.name}" ngày ${formatDateVN(day, '/')}. Xem file kèm.`,
    html: buildHtml({ program, day, today, dayTotals, allTotals, detail, closed, stale, check, posting: check ? null : await loadPosting(program) }),
    attachments: [attachment]
  });
  return true;
}

let running = false;
async function runDue(date = new Date()) {
  const now = vnMinute(date);
  const today = now.slice(0, 10);
  if (running || now.slice(11) < SEND_FROM) return;
  running = true;
  try {
    const day = addDays(today, -1);
    for (const program of await loadPrograms()) {
      if (!program.daMo || day < program.tuNgay || day > addDays(program.denNgay, isVoucher(program) ? Math.max(program.soNgayTra, pickupDays(program)) : program.soNgayTra)) continue;
      const log = await loadLog(program.id, day);
      if (log && (log.Status !== 'FAILED' || log.Attempts >= MAX_ATTEMPTS)) continue;
      // Hết số ngày cho trả hàng thì job tính tự dừng, trong khi khách vẫn còn được nhận voucher: không phải số liệu cũ.
      const jobNeeded = today <= addDays(program.denNgay, Math.max(program.soNgayTra, 1) + LATE_DAYS);
      const stale = jobNeeded && (!program.lastRunAt || vnMinute(program.lastRunAt).slice(0, 10) < today);
      if (stale && now.slice(11) < WAIT_UNTIL) continue;
      try {
        const sent = await sendProgramMail(program, day, { today, stale });
        await saveLog(program.id, day, sent ? 'SUCCESS' : 'SKIPPED', null); // SKIPPED: ngày không có gì để gửi
        if (sent) await logAction(SYSTEM_REQ, { module: 'Chương trình tặng voucher - tích điểm khách hàng', actionType: 'GUI_TU_DONG', targetObject: String(program.id), description: `Gửi báo cáo tích điểm "${program.name}" ngày ${day} tới ${program.emails}` });
      } catch (err) {
        await saveLog(program.id, day, 'FAILED', err.message);
        await logAction(SYSTEM_REQ, { module: 'Chương trình tặng voucher - tích điểm khách hàng', actionType: 'GUI_TU_DONG', targetObject: String(program.id), description: `Lỗi gửi báo cáo tích điểm "${program.name}" ngày ${day}: ${err.message}`, status: 'FAILED' });
        console.error(`⛔ [Tích điểm] Lỗi gửi email "${program.name}":`, err.message);
      }
    }
  } finally {
    running = false;
  }
}

function start() {
  if (!isSchedulerLeader()) return;
  cron.schedule('*/10 * * * *', () => { runDue().catch(err => console.error('⛔ [Tích điểm] Lỗi gửi email hằng ngày:', err.message)); });
}

module.exports = { start, runDue, sendProgramMail };
