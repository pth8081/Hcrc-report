// routes/admin/salesTargets.js — Trang "Nhập chỉ tiêu": upload file Excel
// chỉ tiêu (target/KPI) theo tháng, ghi vào dwh.SalesTargets (bảng RIÊNG,
// KHÔNG chung dwh.ReportFacts — xem dwh/schema.sql). Dùng RIÊNG pool
// "DWH_TARGET_IMPORTER" (KHÔNG dùng pool "DWH"/etl_writer, quyền rộng hơn
// nhiều) — dù route này chạy trong CÙNG tiến trình etl với routes ghi
// dwh.ReportFacts, phòng thủ chiều sâu: lỗi ở route này không thể chạm được
// dwh.ReportFacts (xem dwh/grants.sql).
//
// TRƯỚC ĐÂY 1 trang "Nhập chỉ tiêu" chung (MenuCode 'sales-targets') — nay
// TÁCH thành 2 trang ĐỘC LẬP theo đúng 2 báo cáo tiêu thụ chỉ tiêu ("Lãnh
// đạo Tập đoàn" / "HCRC"), mỗi báo cáo do 1 nhóm khác nhau quản lý/nhập
// liệu (xem etl-db/schema.sql phần migrate MenuCode). Route logic HỆT NHAU
// giữa 2 trang (cùng bảng dwh.SalesTargets, cùng cách nhập Excel) — chỉ
// khác MenuCode kiểm quyền VÀ Domain — nên dựng thành factory
// createSalesTargetsRouter(menuCode, domain) thay vì chép file, mount 2
// lần ở server.js với 2 cặp (menuCode, domain) khác nhau.
//
// KHOÁ CỨNG Domain theo THAM SỐ (không đọc từ req.query/req.body nữa) —
// TRƯỚC ĐÂY domain do người dùng gõ tự do giống hệt nhau ở cả 2 trang,
// khiến 2 nhóm LDTD/HCRC dễ vô tình gõ TRÙNG 1 chuỗi domain (đều đang nhắm
// tới cùng nghiệp vụ "doanh thu chi nhánh") — dwh.SalesTargets khoá duy
// nhất theo (Domain, EntityCode, PeriodMonth) nên trùng domain sẽ khiến 2
// bên GHI ĐÈ CHỈ TIÊU CỦA NHAU, phá đúng yêu cầu "2 nhóm quản lý độc lập,
// chỉ khác import target" (rà soát theo yêu cầu người dùng). Domain khoá
// này KHÔNG cần trùng domain của khối "current"/"lastYear" bên báo cáo
// composite (rp-server) — khối "target" (isTarget:true) đọc targetDomain
// HOÀN TOÀN ĐỘC LẬP với domain của khối actual/cùng-kỳ, xem
// hướng_dẫn_báo_cáo.md mục 1 — nên 2 báo cáo LDTD/HCRC vẫn dùng CHUNG 1
// khối "current" (cùng số liệu thực đạt thật) nhưng trỏ "targetDomain" tới
// ĐÚNG 1 trong 2 domain khoá cứng dưới đây khi cấu hình báo cáo ở rp-user.
//
// Quyền: requireMenuAccess(menuCode) để xem, requireMenuEdit cho PUT/import
// — vai trò hệ thống luôn qua; vai trò khác cần được cấp đúng trang này
// (xem lib/adminPermissions.js).
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuAccess, requireMenuEdit } = require('../../lib/adminPermissions');
const {
  parseSalesTargetsFile, keepMissingTargets, upsertSalesTargets, findUnknownEntityCodes,
  buildLdtdDailyTemplate, buildHcrcDailyTemplate, buildLdtdDailyExport, buildHcrcDailyExport,
  buildGenericTemplate, buildGenericExport,
  PERIOD_RE, PERIOD_DATE_RE, TRANG_THAI_VALUES
} = require('../../lib/salesTargetsImport');
const { shortDateQuestion } = require('../../lib/shortDates');
const { logAction } = require('../../lib/auditLog');
const { bulkDeleteRoute } = require('../../lib/bulkDelete');
const {
  planImport, duplicateChecker, askReplaceConfirm, wantsReplaceAll, replaceBlockedByErrors, planSummary, planText, deleteByIds, makeKey
} = require('../../lib/importPlan');
const { compareMonthlyTargets, COMPARED_DOMAINS } = require('../../lib/targetCompare');
const { hasZipSignature } = require('../../lib/fileSignature');
const { sendXlsx } = require('../../lib/xlsxResponse');

// memoryStorage — CHỈ đọc để parse ngay trong bộ nhớ, KHÔNG lưu file gốc
// lên đĩa (không cần giữ lại sau khi đã ghi xong dữ liệu vào DWH — tránh
// luôn câu hỏi path traversal của tên file gốc, khác template upload bên
// rp-server phải giữ file thật).
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.xlsx$/i.test(file.originalname);
    cb(ok ? null : new Error('Chỉ nhận file .xlsx'), ok);
  }
});

// actualDataDomain (TUỲ CHỌN) — domain THỰC ĐẠT tương ứng (vd
// "doanhthu_chinhanh") dùng để ĐỐI CHIẾU EntityCode trong file chỉ tiêu vừa
// nhập với EntityCode THẬT đang có dữ liệu đồng bộ, cảnh báo (không chặn)
// mã gõ sai/nhầm chính tả — xem findUnknownEntityCodes() trong
// lib/salesTargetsImport.js. Bỏ trống thì KHÔNG đối chiếu (route dùng cho
// domain khác ngoài LDTD/HCRC, không biết chắc domain thực đạt nào tương
// ứng).
//
// shape — 'ldtd-daily' | 'hcrc-daily' | 'generic' (xem lib/salesTargetsImport.js)
// — chọn ĐÚNG khuôn cột file mẫu/xuất Excel khớp định dạng file thật của
// từng trang (2 route /template và /export bên dưới), theo yêu cầu người
// dùng "làm file mẫu, nhập và xuất file excel cho 2 mẫu chỉ tiêu". 'generic'
// dùng cho domain "theo ngành hàng" — chỉ tiêu THEO TOÀN CÔNG TY (để trống
// MaSieuThi, xem parseGenericShape() + buildGenericTemplate/buildGenericExport
// trong lib/salesTargetsImport.js) — cần thêm genericTargetColumns.
// genericTargetColumns — BẮT BUỘC khi shape==='generic': [{ key, sample }]
// — tên cột chỉ tiêu (ghi thẳng vào TargetsJson, khớp field công thức báo
// cáo đọc, vd "target.ChiTieuDoanhThu") + giá trị mẫu cho file template.
// genericNoStoreCode (TUỲ CHỌN, bản 9.73, CHỈ áp dụng khi shape==='generic'
// — theo yêu cầu người dùng, 2 domain Chỉ tiêu Doanh thu theo ngành hàng
// gốc/LDTD KHÔNG cần cột "MaSieuThi" trong file mẫu/nhập/xuất nữa, vì domain
// này LUÔN là "theo toàn công ty" — xem buildGenericTemplate()/
// buildGenericExport()/matchShape() trong lib/salesTargetsImport.js). MẶC
// ĐỊNH false (giữ nguyên hành vi cũ, có cột MaSieuThi) — domain "Nhập hàng
// theo ngành hàng" KHÔNG đổi, không có yêu cầu riêng cho domain đó.
// genericIncludeNganhHang (TUỲ CHỌN, bản 11.94, SỬA LỖI THẬT — xem chú
// thích đầy đủ ở lib/salesTargetsImport.js:buildGenericTemplate()) — CHỈ
// có tác dụng khi `genericNoStoreCode=false`: false = domain KHÔNG có
// khái niệm ngành hàng (vd 'sales-targets-doanhthu-mtd', bỏ hẳn cột
// "MaNganhHang" khỏi file mẫu/xuất). MẶC ĐỊNH true (giữ nguyên hành vi cũ
// — có cột "MaNganhHang" — cho domain nào không truyền, vd
// 'sales-targets-doanhthu-nganhhang-mtd').
function createSalesTargetsRouter(menuCode, domain, actualDataDomain, shape, genericTargetColumns, genericNoStoreCode = false, genericIncludeNganhHang = true) {
const router = express.Router();
router.use(requireAdminAuth);

router.get('/', requireMenuAccess(menuCode), async (req, res, next) => {
  try {
    const { periodMonth } = req.query;
    const pool = await getPool('DWH_TARGET_IMPORTER');
    const request = pool.request().input('domain', sql.VarChar(50), domain);
    const conditions = ['Domain = @domain'];
    if (periodMonth) { request.input('periodMonth', sql.Date, periodMonth); conditions.push('PeriodMonth = @periodMonth'); }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const result = await request.query(`
      SELECT Id, Domain, EntityCode, PeriodMonth, TargetsJson, ImportedAt, ImportedBy
      FROM dwh.SalesTargets ${where}
      ORDER BY PeriodMonth DESC, EntityCode
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, domain: r.Domain, entityCode: r.EntityCode, periodMonth: r.PeriodMonth,
      targets: JSON.parse(r.TargetsJson), importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
  } catch (err) { next(err); }
});

// Sửa/thêm ĐÚNG 1 dòng — dùng khi giữa tháng phát sinh đóng/mở siêu thị,
// KHÔNG cần chuẩn bị lại cả file Excel. Body PHẢI mang đủ "targets" hiện có
// (kể cả field không đổi) — route này GHI ĐÈ nguyên TargetsJson của dòng đó
// (giống hệt semantics import file, chỉ khác 1 dòng thay vì cả file), KHÔNG
// merge từng phần ở tầng server — tránh nhầm lẫn field nào bị giữ/field nào
// bị xoá nếu server tự ý merge. Giao diện (etl-admin) tự tải dữ liệu hiện
// có của dòng đó lên form trước khi cho sửa, để không mất dữ liệu ngoài ý
// muốn.
// Chỉ tiêu tháng của cùng siêu thị khác nhau ở 2 trang (bản 14.97): chỉ 2 trang ở COMPARED_DOMAINS có.
router.get('/compare', requireMenuAccess(menuCode), async (req, res, next) => {
  try {
    res.json(COMPARED_DOMAINS.has(domain) ? await compareMonthlyTargets(await getPool('DWH_TARGET_IMPORTER')) : []);
  } catch (err) { next(err); }
});

router.put('/one', requireMenuEdit(menuCode), async (req, res, next) => {
  try {
    const { entityCode, periodMonth, trangThai, targets } = req.body || {};
    if (!entityCode || !String(entityCode).trim()) return res.status(400).json({ error: 'Thiếu entityCode (mã siêu thị)' });
    // Chấp nhận CẢ 2 dạng — "YYYY-MM" (chỉ tiêu THEO THÁNG, hành vi cũ, quy
    // về ngày 1 đầu tháng) và "YYYY-MM-DD" (chỉ tiêu THEO NGÀY, dùng cho
    // LDTD/HCRC từ khi 2 mẫu file thật là chỉ tiêu ngày — xem
    // etl/lib/salesTargetsImport.js).
    let periodDateISO;
    if (PERIOD_RE.test(periodMonth || '')) periodDateISO = `${periodMonth}-01`;
    else if (PERIOD_DATE_RE.test(periodMonth || '')) periodDateISO = periodMonth;
    else return res.status(400).json({ error: '"periodMonth" phải dạng YYYY-MM (chỉ tiêu tháng) hoặc YYYY-MM-DD (chỉ tiêu theo ngày)' });
    if (trangThai && !TRANG_THAI_VALUES.includes(trangThai)) {
      return res.status(400).json({ error: `"trangThai" phải là một trong: ${TRANG_THAI_VALUES.join(', ')} (hoặc để trống)` });
    }

    const mergedTargets = { ...(targets || {}) };
    if (trangThai) mergedTargets.TrangThai = trangThai;
    else delete mergedTargets.TrangThai;
    if (!Object.keys(mergedTargets).length) {
      return res.status(400).json({ error: 'Không có giá trị chỉ tiêu nào (và không đánh dấu trangThai)' });
    }

    const pool = await getPool('DWH_TARGET_IMPORTER');
    const result = await upsertSalesTargets(pool, domain, [{
      entityCode: String(entityCode).trim(),
      periodMonth: new Date(`${periodDateISO}T00:00:00Z`),
      targets: mergedTargets
    }], req.admin.username);
    await logAction(req, { module: 'Nhập chỉ tiêu', actionType: 'SUA_CHI_TIEU', targetObject: `${domain}/${entityCode}/${periodMonth}`, description: `Sửa chỉ tiêu "${entityCode}" tháng ${periodMonth} (domain "${domain}")` });
    res.json(result);
  } catch (err) { next(err); }
});

// Tải "file mẫu" đúng khuôn cột file thật của trang này — điền số liệu rồi
// nhập lại được luôn qua POST /import bên dưới, không cần đổi tên cột.
// requireMenuAccess (không cần quyền sửa) — file mẫu không mang dữ liệu
// nhạy cảm, ai xem được trang cũng tải được để chuẩn bị file.
router.get('/template', requireMenuAccess(menuCode), async (req, res, next) => {
  try {
    const buffer = await (
      shape === 'generic'
        ? buildGenericTemplate(genericTargetColumns.map(c => c.key), genericTargetColumns.map(c => c.sample), { noStoreCode: genericNoStoreCode, includeNganhHang: genericIncludeNganhHang })
        : (shape === 'hcrc-daily' ? buildHcrcDailyTemplate() : buildLdtdDailyTemplate())
    );
    sendXlsx(res, buffer, `mau-${menuCode}.xlsx`);
  } catch (err) { next(err); }
});

// Xuất TOÀN BỘ chỉ tiêu đang lưu của domain này ra file Excel — đúng khuôn
// cột file thật (mẫu HCRC dựng lại đúng dạng bảng "dài") để mở lại/sửa tiếp
// rồi nhập lại được luôn, không cần tự đoán khuôn cột. Cùng tham số lọc
// periodMonth như GET '/'.
router.get('/export', requireMenuAccess(menuCode), async (req, res, next) => {
  try {
    const { periodMonth } = req.query;
    const pool = await getPool('DWH_TARGET_IMPORTER');
    const request = pool.request().input('domain', sql.VarChar(50), domain);
    const conditions = ['Domain = @domain'];
    if (periodMonth) { request.input('periodMonth', sql.Date, periodMonth); conditions.push('PeriodMonth = @periodMonth'); }
    const result = await request.query(`
      SELECT EntityCode, PeriodMonth, TargetsJson
      FROM dwh.SalesTargets WHERE ${conditions.join(' AND ')}
      ORDER BY PeriodMonth, EntityCode
    `);
    const rows = result.recordset.map(r => ({ entityCode: r.EntityCode, periodMonth: r.PeriodMonth, targets: JSON.parse(r.TargetsJson) }));
    const buffer = await (
      shape === 'generic'
        ? buildGenericExport(rows, genericTargetColumns.map(c => c.key), { noStoreCode: genericNoStoreCode, includeNganhHang: genericIncludeNganhHang })
        : (shape === 'hcrc-daily' ? buildHcrcDailyExport(rows) : buildLdtdDailyExport(rows))
    );
    sendXlsx(res, buffer, `${menuCode}.xlsx`);
  } catch (err) { next(err); }
});

// Xoá ĐÚNG 1 dòng chỉ tiêu theo Id (bản 9.84, theo yêu cầu người dùng —
// "chỗ nhập chỉ tiêu có cho xoá đi được không? Tôi muốn chọn xoá một
// hoặc nhiều") — KHOÁ theo ĐÚNG `domain` của trang này (WHERE Id = @id
// AND Domain = @domain), phòng 1 trang vô tình xoá nhầm dòng thuộc
// domain KHÁC (dwh.SalesTargets dùng CHUNG 1 bảng cho mọi domain Chỉ
// tiêu — xem đầu file).
router.post('/bulk-delete', requireMenuEdit(menuCode), bulkDeleteRoute({
  pool: 'DWH_TARGET_IMPORTER', table: 'dwh.SalesTargets', label: "DELETED.EntityCode, ' ', CONVERT(VARCHAR(10), DELETED.PeriodMonth, 120)",
  module: 'Nhập chỉ tiêu', actionType: 'XOA_CHI_TIEU', what: 'chỉ tiêu',
  scope: async () => ({ where: 'Domain = @domain', inputs: [['domain', sql.VarChar(50), domain]], note: ` (domain "${domain}")` })
}));

router.delete('/:id', requireMenuEdit(menuCode), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Id không hợp lệ' });
    const pool = await getPool('DWH_TARGET_IMPORTER');
    const existing = await pool.request()
      .input('id', sql.Int, id).input('domain', sql.VarChar(50), domain)
      .query('SELECT EntityCode, PeriodMonth FROM dwh.SalesTargets WHERE Id = @id AND Domain = @domain');
    if (!existing.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chỉ tiêu này (hoặc không thuộc đúng domain của trang này)' });
    const { EntityCode, PeriodMonth } = existing.recordset[0];
    await pool.request()
      .input('id', sql.Int, id).input('domain', sql.VarChar(50), domain)
      .query('DELETE FROM dwh.SalesTargets WHERE Id = @id AND Domain = @domain');
    await logAction(req, { module: 'Nhập chỉ tiêu', actionType: 'XOA_CHI_TIEU', targetObject: `${domain}/${EntityCode}/${String(PeriodMonth).slice(0, 10)}`, description: `Xoá chỉ tiêu "${EntityCode}" ngày ${String(PeriodMonth).slice(0, 10)} (domain "${domain}")` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.post('/import', requireMenuEdit(menuCode), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    // fileFilter (đuôi .xlsx) chỉ soi được originalname, CHƯA có nội dung —
    // kiểm tra thêm chữ ký ZIP thật của file trước khi đưa vào ExcelJS,
    // chặn file đổi đuôi giả mạo (xem lib/fileSignature.js).
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }

    const duplicates = duplicateChecker(req.body);
    let parsed;
    try {
      parsed = await parseSalesTargetsFile(req.file.buffer, duplicates);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { rowErrors, hasColumn } = parsed;
    const keyOf = r => makeKey(r.entityCode, r.periodMonth.toISOString().slice(0, 10));
    const rows = duplicates.drop(parsed.rows, keyOf, r => `"${r.entityCode}" ngày/tháng ${r.periodMonth.toISOString().slice(0, 10)}`, rowErrors);
    if (!rows.length) {
      return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file', rowErrors });
    }
    const blocked = replaceBlockedByErrors(req.body, rowErrors);
    if (blocked) return res.status(400).json(blocked);
    const question = shortDateQuestion(req.body, parsed.shortDates) || duplicates.question();
    if (question) return res.json(question);

    const pool = await getPool('DWH_TARGET_IMPORTER');
    // Phạm vi xem xét (và phạm vi "Thay toàn bộ"): các tháng có trong file, đúng domain của trang này.
    const monthOf = d => d.toISOString().slice(0, 7);
    const months = [...new Set(rows.map(r => monthOf(r.periodMonth)))].sort();
    const [lastYear, lastMonth] = months[months.length - 1].split('-').map(Number);
    const existing = (await pool.request()
      .input('domain', sql.VarChar(50), domain)
      .input('from', sql.Date, new Date(`${months[0]}-01T00:00:00Z`))
      .input('before', sql.Date, new Date(Date.UTC(lastYear, lastMonth, 1)))
      .query('SELECT Id, EntityCode, PeriodMonth, TargetsJson FROM dwh.SalesTargets WHERE Domain = @domain AND PeriodMonth >= @from AND PeriodMonth < @before'))
      .recordset.map(r => ({ id: Number(r.Id), entityCode: r.EntityCode, periodMonth: r.PeriodMonth, targets: JSON.parse(r.TargetsJson) }))
      .filter(r => months.includes(monthOf(r.periodMonth)));
    const oldByKey = new Map(existing.map(r => [keyOf(r), r]));
    const keptColumns = keepMissingTargets(rows, r => oldByKey.get(keyOf(r))?.targets, hasColumn);
    // So nội dung chỉ tiêu qua 1 chuỗi, không phụ thuộc thứ tự cột.
    const withContent = list => list.map(r => ({ ...r, content: JSON.stringify(Object.entries(r.targets).sort(([a], [b]) => (a < b ? -1 : 1))) }));
    const plan = planImport({
      rows: withContent(rows), existing: withContent(existing), keyOf, fields: ['content'], replaceAll: wantsReplaceAll(req.body)
    });
    plan.missingColumns = keptColumns;
    const confirm = askReplaceConfirm(req.body, [{
      label: `Chỉ tiêu tháng ${months.map(m => m.split('-').reverse().join('/')).join(', ')}`,
      plan,
      describe: r => `${r.entityCode} (${r.periodMonth.toISOString().slice(0, 10).split('-').reverse().join('/')})`
    }]);
    if (confirm) return res.json(confirm);

    // preserveTrangThaiIfUnspecified: file nhập không nhất thiết có cột
    // TrangThai (chỉ dùng để sửa số liệu) — không được để re-upload âm thầm
    // mở lại 1 siêu thị đã đóng (xem chú thích trong lib/salesTargetsImport.js).
    await upsertSalesTargets(pool, domain, rows, req.admin.username, { preserveTrangThaiIfUnspecified: true });
    await deleteByIds(() => pool.request(), 'dwh.SalesTargets', plan.toDelete);
    await logAction(req, { module: 'Nhập chỉ tiêu', actionType: 'NHAP_CHI_TIEU', targetObject: domain, description: `Nhập file chỉ tiêu domain "${domain}" (tháng ${months.join(', ')}): ${planText(plan)}${parsed.shortDates?.used.size ? '. Ngày trong file thiếu số 0, người nhập đã xác nhận tháng' : ''}` });
    // CẢNH BÁO (không chặn) mã EntityCode nào trong file không khớp bất kỳ
    // chi nhánh nào đang có dữ liệu đồng bộ thật — xem chú thích
    // findUnknownEntityCodes() trong lib/salesTargetsImport.js. Chạy SAU khi
    // đã nhập xong (không trì hoãn/chặn việc nhập chỉ vì lỗi đối chiếu).
    let unknownEntityCodes = [];
    try {
      unknownEntityCodes = await findUnknownEntityCodes(pool, actualDataDomain, rows.map(r => r.entityCode));
    } catch (warnErr) {
      console.warn('⚠️  [sales-targets] Không đối chiếu được EntityCode với dữ liệu thực đạt:', warnErr.message);
    }
    res.json({ ...planSummary(plan), rowErrors, unknownEntityCodes });
  } catch (err) { next(err); }
});

  return router;
}

module.exports = { createSalesTargetsRouter };
