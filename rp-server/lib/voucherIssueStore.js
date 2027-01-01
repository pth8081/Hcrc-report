// lib/voucherIssueStore.js — Đọc ghi sổ phát voucher (app.VoucherIssues) và gom mọi thông tin cần để xét 1 bill (bản 17.0, bc-tich-diem.md mục 1.13).
// DSMART chỉ đọc, bằng tài khoản riêng (lib/voucherIssueDsmart.js). Chương trình và sổ đã tính nằm ở HCRC_DWH.
const { sql, getPool } = require('../db');
const { loadStoreScope } = require('./storeScope');
const { lookupBills } = require('./voucherIssueDsmart');
const { TAIL, isFull, addDays, isVoucher, pickupDays, canPickUp, minutesFromBill, boughtAfterIssue } = require('./voucherIssueRules');

const nowVn = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
const list = (request, prefix, values) => values.map((v, i) => { request.input(`${prefix}${i}`, sql.VarChar(40), v); return `@${prefix}${i}`; }).join(', ');

/** Chương trình voucher còn trong thời gian khách được đến nhận. */
const openPrograms = (programs, now) => programs.filter(p => isVoucher(p) && canPickUp(p, now));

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

/** Bill của siêu thị này có số đúng bằng hoặc kết thúc bằng `so`, mới nhất trước: [{ bill, owned }]. now: 'YYYY-MM-DD HH:MM'. tuNgay: tìm từ ngày này thay cho hạn được nhận. DSMART có thì lấy của DSMART, vì sổ của job chậm vài phút. */
async function findBills({ so, maDiem, programs, now, tuNgay = null }) {
  const open = openPrograms(programs, now);
  const today = now.slice(0, 10);
  const { stkIds } = await loadStoreScope({ __storeScope: [maDiem] });
  if (!open.length || !stkIds.size) return [];
  const from = tuNgay || open.map(p => { const d = addDays(today, -pickupDays(p)); return p.tuNgay > d ? p.tuNgay : d; }).sort()[0];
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

/** Cách thu ngân nhập mã voucher (bản 17.2). Lần phát trước bản này để trống. */
const CACH_NHAP = { MAY_QUET: 'Máy quét', CAMERA: 'Camera', GO_TAY: 'Gõ tay' };
// ThuLaiLuc có giá trị = lần phát đã bị huỷ: từ bản 17.2 trang không còn nút thu lại, chỉ IT huỷ lần lưu nhầm bằng SQL (bc-tich-diem.md mục 1.13).
const ISSUE_COLUMNS = `Id, ProgramId, MaVoucher, MenhGia, TransNum, CONVERT(CHAR(10), BillNgay, 120) AS BillNgay, BillGio, GiaTriBill, CardId, StkId, MaDiem, SoDienThoai, MucTang, CachNhap, SoBillNhap, UserId, Username, FullName, PhatLuc, ThuLaiLuc`;
const toIssue = (r) => ({
  id: Number(r.Id), programId: r.ProgramId, maVoucher: r.MaVoucher, menhGia: Number(r.MenhGia), transNum: r.TransNum || '', billNgay: r.BillNgay, billGio: r.BillGio, giaTriBill: r.GiaTriBill === null ? null : Number(r.GiaTriBill),
  cardId: r.CardId, stkId: r.StkId, maDiem: r.MaDiem, soDienThoai: r.SoDienThoai, mucTang: r.MucTang ? JSON.parse(r.MucTang) : null, userId: r.UserId, username: r.Username, nguoiPhat: r.FullName || r.Username,
  phatLuc: r.PhatLuc, thuLaiLuc: r.ThuLaiLuc, cachNhap: r.CachNhap || '', soBillNhap: r.SoBillNhap || ''
});

async function activeIssue(column, value) {
  const { recordset } = await (await getPool('RP')).request().input('v', sql.VarChar(40), value).query(`SELECT ${ISSUE_COLUMNS} FROM app.VoucherIssues WHERE ${column} = @v AND ThuLaiLuc IS NULL`);
  return recordset.length ? toIssue(recordset[0]) : null;
}
const issueOfVoucher = (maVoucher) => activeIssue('MaVoucher', maVoucher);
/** Lần phát của đúng bill này trên DSMART. */
const issueOfTransNum = (transNum) => activeIssue('TransNum', transNum);
const DAY_MINUTES = 1440;
/** Số phút được nhận lúc phát (khai ở ETL), lớn nhất trong các chương trình đang phát lúc đó. Lần phát trước bản 17.7 không có số này: coi là 1 ngày. */
const limitMinutes = (issue) => Math.max(...((issue.mucTang || {}).lucPhat || []).map(x => x.phut || 0), 0) || DAY_MINUTES;
/** Khi không có bill nào trong số phút được nhận thì tìm rộng tới 1 ngày, để báo cáo nêu được "Phát quá ... phút". */
const wideMinutes = (issue) => Math.max(DAY_MINUTES, limitMinutes(issue));
/** Bill này có thể là bill của lần phát đang chờ không: đúng số, mua trong số phút được nhận trước lúc phát, và lúc phát thu ngân không nói là bill khác. */
function mayBelong(issue, bill, minutes = limitMinutes(issue)) {
  const so = issue.soBillNhap;
  return (isFull(so) ? so === bill.transNum : bill.transNum.endsWith(so)) && !boughtAfterIssue(bill, issue.phatLuc) && minutesFromBill(bill, issue.phatLuc) <= minutes
    && !((issue.mucTang || {}).khongPhai || []).includes(bill.transNum);
}
/** Lần phát đang chờ bill về ở siêu thị này, trùng 6 số cuối. */
async function pendingIssues(so, maDiem) {
  const { recordset } = await (await getPool('RP')).request().input('duoi', sql.VarChar(20), so.slice(-TAIL)).input('diem', sql.NVarChar(20), maDiem).query(`
    SELECT ${ISSUE_COLUMNS} FROM app.VoucherIssues WHERE MaDiem = @diem AND TransNum IS NULL AND SoBillNhap IS NOT NULL AND RIGHT(SoBillNhap, ${TAIL}) = @duoi AND ThuLaiLuc IS NULL ORDER BY Id`);
  return recordset.map(toIssue);
}
/** Đã có bill khác trùng số, còn trống, mua trước lần phát này trong số phút được nhận: đó mới là bill của lần phát. */
async function hasEarlierBill(issue, programs) {
  const tuNgay = addDays(issue.phatLuc.toISOString().slice(0, 10), -Math.ceil(limitMinutes(issue) / DAY_MINUTES) - 1);
  for (const { bill } of await findBills({ so: issue.soBillNhap.slice(-TAIL), maDiem: issue.maDiem, programs, now: nowVn(), tuNgay })) {
    if (minutesFromBill(bill, issue.phatLuc) >= 0 && mayBelong(issue, bill) && !(await issueOfTransNum(bill.transNum))) return true;
  }
  return false;
}
/** Bill có thật này đã nhận voucher chưa, kể cả lần phát đang chờ bill về. Bill có giờ mua SAU lần phát đó (đồng hồ quầy lệch, hoặc khách khác) thì không giữ chỗ nữa khi bill thật của lần phát đã về. */
async function issueOfBill(bill, maDiem, programs) {
  const done = await issueOfTransNum(bill.transNum);
  if (done) return done;
  for (const x of (await pendingIssues(bill.transNum, maDiem)).filter(y => mayBelong(y, bill))) {
    if (isFull(x.soBillNhap) || minutesFromBill(bill, x.phatLuc) >= 0 || !(await hasEarlierBill(x, programs))) return x;
  }
  return null;
}
/** Số vừa nhập mà chưa thấy bill: đã có lần phát nào dùng số này chưa. Chỉ có 6 số thì lần phát đã quá `phut` phút là của bill khác: bill khách vừa mua thì phải mua sau đó. */
async function issueOfTyped(so, maDiem, phut) {
  if (isFull(so)) { const done = await issueOfTransNum(so); if (done) return done; }
  const recent = (x) => Date.now() - x.phatLuc.getTime() <= phut * 60000;
  return (await pendingIssues(so, maDiem)).find(x => (isFull(so) && isFull(x.soBillNhap) ? x.soBillNhap === so : recent(x))) || null;
}

/** Ghi 1 lần phát. x.phutNhan: số phút được nhận, 2 lần phát chờ bill cùng 6 số trong khoảng này là cùng 1 bill. Trả 'ok', 'voucher' (tờ này vừa được phát) hoặc 'bill' (bill này vừa nhận): 2 quầy bấm cùng lúc thì CSDL chỉ cho 1 bên. */
async function insertIssue(x) {
  try {
    const { recordset } = await (await getPool('RP')).request().input('phut', sql.Int, x.phutNhan || 0)
      .input('programId', sql.Int, x.programId).input('ma', sql.VarChar(24), x.maVoucher).input('menhGia', sql.BigInt, x.menhGia).input('bill', sql.VarChar(20), x.transNum)
      .input('ngay', sql.Date, x.billNgay).input('gio', sql.VarChar(5), x.billGio).input('giaTri', sql.BigInt, x.giaTriBill).input('card', sql.VarChar(20), x.cardId || '')
      .input('stk', sql.VarChar(20), x.stkId).input('diem', sql.NVarChar(20), x.maDiem).input('sdt', sql.VarChar(15), x.soDienThoai).input('mucTang', sql.NVarChar(sql.MAX), x.mucTang ? JSON.stringify(x.mucTang) : null)
      .input('userId', sql.Int, x.userId).input('username', sql.NVarChar(100), x.username).input('fullName', sql.NVarChar(200), x.fullName || null).input('cachNhap', sql.VarChar(10), x.cachNhap).input('soNhap', sql.VarChar(20), x.soBillNhap || null)
      .query(`SET XACT_ABORT ON;
        BEGIN TRAN;
        DECLARE @trung BIT = 0;
        IF @soNhap IS NOT NULL
        BEGIN
          DECLARE @khoa NVARCHAR(255) = CONCAT(N'phat-voucher:', @diem, N':', @soNhap), @kq INT;
          EXEC @kq = sp_getapplock @Resource = @khoa, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
          IF @kq < 0 THROW 51000, N'Không giữ được khoá ghi lần phát', 1;
          IF EXISTS (SELECT 1 FROM app.VoucherIssues WHERE MaDiem = @diem AND SoBillNhap = @soNhap AND TransNum IS NULL AND ThuLaiLuc IS NULL AND (LEN(@soNhap) = 18 OR PhatLuc >= DATEADD(MINUTE, -@phut, SYSUTCDATETIME()))) SET @trung = 1;
        END;
        IF @trung = 0 INSERT INTO app.VoucherIssues (ProgramId, MaVoucher, MenhGia, TransNum, BillNgay, BillGio, GiaTriBill, CardId, StkId, MaDiem, SoDienThoai, MucTang, UserId, Username, FullName, CachNhap, SoBillNhap)
        VALUES (@programId, @ma, @menhGia, @bill, @ngay, @gio, @giaTri, @card, @stk, @diem, @sdt, @mucTang, @userId, @username, @fullName, @cachNhap, @soNhap);
        COMMIT;
        SELECT @trung AS Trung;`);
    return recordset[0].Trung ? 'bill' : 'ok';
  } catch (err) {
    if (err.number !== 2601 && err.number !== 2627) throw err;
    return /UX_VoucherIssues_Voucher/.test(err.message) ? 'voucher' : 'bill';
  }
}

/** Lần phát có số bill mà chưa ghép được với bill nào trên DSMART, mới trước. */
async function listPending(days) {
  const { recordset } = await (await getPool('RP')).request().input('days', sql.Int, days).query(`
    SELECT ${ISSUE_COLUMNS} FROM app.VoucherIssues WHERE SoBillNhap IS NOT NULL AND TransNum IS NULL AND ThuLaiLuc IS NULL
      AND PhatLuc >= DATEADD(DAY, -@days, SYSUTCDATETIME()) ORDER BY PhatLuc DESC, Id DESC`);
  return recordset.map(toIssue);
}

/** Bill đã về: ghi bill thật vào lần phát đang chờ. gift: kết quả decideGift, null nếu bill không được tặng. Trả false nếu bill vừa nhận voucher khác hoặc dòng này vừa được ghép. */
async function attachBill(id, bill, gift, programId) {
  try {
    const { rowsAffected } = await (await getPool('RP')).request().input('id', sql.BigInt, id).input('bill', sql.VarChar(20), bill.transNum).input('ngay', sql.Date, bill.ngay).input('gio', sql.VarChar(5), bill.gio)
      .input('giaTri', sql.BigInt, bill.giaTri).input('card', sql.VarChar(20), bill.cardId || '').input('stk', sql.VarChar(20), bill.stkId).input('mucTang', sql.NVarChar(sql.MAX), gift ? JSON.stringify(gift.mucTang) : null).input('programId', sql.Int, programId)
      .query(`UPDATE app.VoucherIssues SET TransNum = @bill, BillNgay = @ngay, BillGio = @gio, GiaTriBill = @giaTri, CardId = @card, StkId = @stk, MucTang = @mucTang, ProgramId = @programId
        WHERE Id = @id AND TransNum IS NULL AND ThuLaiLuc IS NULL`);
    return rowsAffected[0] === 1;
  } catch (err) {
    if (err.number === 2601 || err.number === 2627) return false;
    throw err;
  }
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

module.exports = { nowVn, openPrograms, findBills, loadCardRules, issueOfVoucher, issueOfTransNum, issueOfBill, issueOfTyped, mayBelong, limitMinutes, wideMinutes, insertIssue, listPending, attachBill, CACH_NHAP, listMine, listIssues, listBillsServedElsewhere, listHandedCodes };
