// lib/voucherIssueStore.js — Đọc ghi sổ phát voucher (app.VoucherIssues) và gom mọi thông tin cần để xét 1 bill (bản 17.0, bc-tich-diem.md mục 1.13).
// DSMART chỉ đọc, bằng tài khoản riêng (lib/voucherIssueDsmart.js). Chương trình và sổ đã tính nằm ở HCRC_DWH.
const { sql, getPool } = require('../db');
const { loadStoreScope } = require('./storeScope');
const { lookupBills } = require('./voucherIssueDsmart');
const { addDays, isVoucher } = require('./voucherIssueRules');

const nowVn = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
const list = (request, prefix, values) => values.map((v, i) => { request.input(`${prefix}${i}`, sql.VarChar(40), v); return `@${prefix}${i}`; }).join(', ');

/** Chương trình voucher còn trong thời gian khách được đến nhận. */
const openPrograms = (programs, today) => programs.filter(p => isVoucher(p) && p.tuNgay <= today && addDays(p.denNgay, p.soNgayNhan) >= today);

/** Bill đã nằm trong sổ của job, kể cả bill tháng trước mà DSMART16 đã dọn: số bill -> { bill, owned }. */
async function loadComputedBills({ so, stkIds, from }) {
  const pool = await getPool('DWH');
  const request = pool.request().input('so', sql.VarChar(40), so).input('from', sql.Date, from);
  const { recordset } = await request.query(`
    SELECT TOP 20 ProgramId, TransNum, CardId, StkId, CONVERT(CHAR(10), Ngay, 120) AS Ngay, Gio, GiaTri, DieuKien, VoucherSau, MucVoucherJson FROM dwh.LoyaltyLedger
    WHERE HinhThuc = 'VOUCHER' AND Loai = 'T' AND Ngay >= @from AND RIGHT(TransNum, LEN(@so)) = @so AND StkId IN (${list(request, 'stk', stkIds)}) ORDER BY Ngay DESC, Gio DESC`);
  const out = new Map(recordset.map(r => [r.TransNum, {
    bill: { transNum: r.TransNum, ngay: r.Ngay, gio: r.Gio, stkId: r.StkId, cardId: r.CardId, giaTri: Number(r.GiaTri), daHuy: false, traHang: [] },
    owned: { programId: r.ProgramId, dieuKien: r.DieuKien, menhGia: Number(r.VoucherSau), levels: JSON.parse(r.MucVoucherJson || '[]') }
  }]));
  if (!out.size) return out;
  const children = pool.request();
  const { recordset: rows } = await children.query(`
    SELECT Loai, TransNum, BillGoc, CONVERT(CHAR(10), Ngay, 120) AS Ngay, Gio, GiaTri FROM dwh.LoyaltyLedger WHERE HinhThuc = 'VOUCHER' AND Loai <> 'T' AND BillGoc IN (${list(children, 'goc', [...out.keys()])})`);
  for (const r of rows) {
    const { bill } = out.get(r.BillGoc);
    if (r.Loai === 'H') bill.daHuy = true;
    else bill.traHang.push({ transNum: r.TransNum, ngay: r.Ngay, gio: r.Gio, giaTri: Math.abs(Number(r.GiaTri)) });
  }
  return out;
}

/** Bill của siêu thị này có số đúng bằng hoặc kết thúc bằng `so`, mới nhất trước: [{ bill, owned }]. DSMART có thì lấy của DSMART, vì sổ của job chậm vài phút. */
async function findBills({ so, maDiem, programs, today }) {
  const open = openPrograms(programs, today);
  const { stkIds } = await loadStoreScope({ __storeScope: [maDiem] });
  if (!open.length || !stkIds.size) return [];
  const from = open.map(p => (p.tuNgay > addDays(today, -p.soNgayNhan) ? p.tuNgay : addDays(today, -p.soNgayNhan))).sort()[0];
  const query = { so: String(so).trim().toUpperCase(), stkIds: [...stkIds], from };
  const [live, computed] = await Promise.all([lookupBills(query), loadComputedBills(query)]);
  const found = live.map(bill => ({ bill, owned: (computed.get(bill.transNum) || {}).owned || null }));
  const seen = new Set(live.map(b => b.transNum));
  for (const [transNum, x] of computed) if (!seen.has(transNum)) found.push(x);
  return found.sort((a, b) => `${b.bill.ngay} ${b.bill.gio}`.localeCompare(`${a.bill.ngay} ${a.bill.gio}`));
}

/** Thẻ của bill này được áp dụng ở các chương trình theo danh sách nào, vào ngày mua: { programId: { menhGia } }. */
async function loadCardRules(programs, bill) {
  const ids = programs.filter(p => isVoucher(p) && p.theoDanhSach).map(p => Number(p.id));
  if (!ids.length || !bill.cardId) return {};
  const { recordset } = await (await getPool('DWH')).request().input('card', sql.VarChar(50), bill.cardId).input('ngay', sql.Date, bill.ngay).query(`
    SELECT ProgramId, MenhGia FROM dwh.LoyaltyProgramCards WHERE ProgramId IN (${ids.join(', ')}) AND CardId = @card AND (TuNgay IS NULL OR TuNgay <= @ngay) AND (DenNgay IS NULL OR DenNgay >= @ngay)`);
  return Object.fromEntries(recordset.map(r => [r.ProgramId, { menhGia: r.MenhGia === null ? null : Number(r.MenhGia) }]));
}

const ISSUE_COLUMNS = `Id, ProgramId, MaVoucher, MenhGia, TransNum, CONVERT(CHAR(10), BillNgay, 120) AS BillNgay, BillGio, GiaTriBill, CardId, StkId, MaDiem, SoDienThoai, MucTang, UserId, Username, FullName, PhatLuc, ThuLaiLuc, ThuLaiBoi, LyDoThuLai`;
const toIssue = (r) => ({
  id: Number(r.Id), programId: r.ProgramId, maVoucher: r.MaVoucher, menhGia: Number(r.MenhGia), transNum: r.TransNum || '', billNgay: r.BillNgay, billGio: r.BillGio, giaTriBill: r.GiaTriBill === null ? null : Number(r.GiaTriBill),
  cardId: r.CardId, stkId: r.StkId, maDiem: r.MaDiem, soDienThoai: r.SoDienThoai, mucTang: r.MucTang ? JSON.parse(r.MucTang) : null, userId: r.UserId, username: r.Username, nguoiPhat: r.FullName || r.Username,
  phatLuc: r.PhatLuc, thuLaiLuc: r.ThuLaiLuc, thuLaiBoi: r.ThuLaiBoi, lyDoThuLai: r.LyDoThuLai
});

async function activeIssue(column, value) {
  const { recordset } = await (await getPool('RP')).request().input('v', sql.VarChar(40), value).query(`SELECT ${ISSUE_COLUMNS} FROM app.VoucherIssues WHERE ${column} = @v AND ThuLaiLuc IS NULL`);
  return recordset.length ? toIssue(recordset[0]) : null;
}
const issueOfVoucher = (maVoucher) => activeIssue('MaVoucher', maVoucher);
const issueOfBill = (transNum) => activeIssue('TransNum', transNum);

/** Ghi 1 lần phát. Trả 'ok', 'voucher' (tờ này vừa được phát) hoặc 'bill' (bill này vừa nhận): 2 quầy bấm cùng lúc thì CSDL chỉ cho 1 bên. */
async function insertIssue(x) {
  try {
    await (await getPool('RP')).request()
      .input('programId', sql.Int, x.programId).input('ma', sql.VarChar(24), x.maVoucher).input('menhGia', sql.BigInt, x.menhGia).input('bill', sql.VarChar(20), x.transNum)
      .input('ngay', sql.Date, x.billNgay).input('gio', sql.VarChar(5), x.billGio).input('giaTri', sql.BigInt, x.giaTriBill).input('card', sql.VarChar(20), x.cardId || '')
      .input('stk', sql.VarChar(20), x.stkId).input('diem', sql.NVarChar(20), x.maDiem).input('sdt', sql.VarChar(15), x.soDienThoai).input('mucTang', sql.NVarChar(sql.MAX), x.mucTang ? JSON.stringify(x.mucTang) : null)
      .input('userId', sql.Int, x.userId).input('username', sql.NVarChar(100), x.username).input('fullName', sql.NVarChar(200), x.fullName || null)
      .query(`INSERT INTO app.VoucherIssues (ProgramId, MaVoucher, MenhGia, TransNum, BillNgay, BillGio, GiaTriBill, CardId, StkId, MaDiem, SoDienThoai, MucTang, UserId, Username, FullName)
        VALUES (@programId, @ma, @menhGia, @bill, @ngay, @gio, @giaTri, @card, @stk, @diem, @sdt, @mucTang, @userId, @username, @fullName)`);
    return 'ok';
  } catch (err) {
    if (err.number !== 2601 && err.number !== 2627) throw err;
    return /UX_VoucherIssues_Voucher/.test(err.message) ? 'voucher' : 'bill';
  }
}

/** Ghi đã thu lại tờ voucher. Trả false nếu người khác vừa thu lại rồi. */
async function markRecovered(id, username, lyDo) {
  const { rowsAffected } = await (await getPool('RP')).request().input('id', sql.BigInt, id).input('u', sql.NVarChar(100), username).input('lyDo', sql.NVarChar(100), lyDo)
    .query('UPDATE app.VoucherIssues SET ThuLaiLuc = SYSUTCDATETIME(), ThuLaiBoi = @u, LyDoThuLai = @lyDo WHERE Id = @id AND ThuLaiLuc IS NULL');
  return rowsAffected[0] === 1;
}

/** Các tờ người này phát hôm nay (giờ Việt Nam), mới nhất trước. */
async function listMine(userId, today) {
  const { recordset } = await (await getPool('RP')).request().input('userId', sql.Int, userId).input('from', sql.DateTime2, new Date(`${today}T00:00:00+07:00`))
    .query(`SELECT TOP 200 ${ISSUE_COLUMNS} FROM app.VoucherIssues WHERE UserId = @userId AND PhatLuc >= @from ORDER BY PhatLuc DESC`);
  return recordset.map(toIssue);
}

async function listIssues(programId) {
  const { recordset } = await (await getPool('RP')).request().input('id', sql.Int, programId).query(`SELECT ${ISSUE_COLUMNS} FROM app.VoucherIssues WHERE ProgramId = @id ORDER BY PhatLuc, Id`);
  return recordset.map(toIssue);
}

/** Bill mua trong khoảng ngày này đang giữ voucher của chương trình KHÁC. */
async function listBillsServedElsewhere(programId, from, to) {
  const { recordset } = await (await getPool('RP')).request().input('id', sql.Int, programId).input('from', sql.Date, from).input('to', sql.Date, to)
    .query('SELECT TransNum FROM app.VoucherIssues WHERE ProgramId <> @id AND ThuLaiLuc IS NULL AND TransNum IS NOT NULL AND BillNgay >= @from AND BillNgay <= @to');
  return new Set(recordset.map(r => r.TransNum));
}

/** Mã voucher thuộc các dải này đang được ghi là đã phát, ở bất kỳ chương trình nào. */
async function listHandedCodes(ranges) {
  if (!ranges.length) return new Set();
  const request = (await getPool('RP')).request();
  const where = ranges.map((r, i) => {
    request.input(`tu${i}`, sql.VarChar(24), r.tu).input(`den${i}`, sql.VarChar(24), r.den);
    return `(LEN(MaVoucher) = ${r.tu.length} AND MaVoucher >= @tu${i} AND MaVoucher <= @den${i})`;
  });
  const { recordset } = await request.query(`SELECT MaVoucher FROM app.VoucherIssues WHERE ThuLaiLuc IS NULL AND (${where.join(' OR ')})`);
  return new Set(recordset.map(r => r.MaVoucher));
}

module.exports = { nowVn, openPrograms, findBills, loadCardRules, issueOfVoucher, issueOfBill, insertIssue, markRecovered, listMine, listIssues, listBillsServedElsewhere, listHandedCodes };
