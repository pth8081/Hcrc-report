// routes/reportCatalog.js — Trang "Biểu mẫu": CRUD app.ReportCatalog (định
// nghĩa báo cáo — bộ lọc/cột/nguồn dữ liệu) + tải lên file mẫu .xlsx vào
// templates/ (tham chiếu bằng tên file trong DefinitionJson.template, xem
// rp-server/README.md) — CHƯA có code nào đọc lại file này để điền dữ liệu
// (không dùng cho báo cáo thật hiện tại). Khác routes/reports.js: route ở
// đây thấy TOÀN BỘ báo cáo (kể cả IsActive=0) vì đây là trang cấu hình,
// không phải trang xem báo cáo — quyền xem thật do RoleReportAccess quyết
// định riêng.
const path = require('path');
const fs = require('fs');
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../db');
const { requireAuth, requireMenuAccess } = require('../lib/auth');
const { logAction } = require('../lib/auditLog');
const { parseFormula, extractFieldPaths } = require('../lib/formulaEngine');
const { runExternalReport } = require('../lib/externalReportClient');
const { hasZipSignature } = require('../lib/fileSignature');
const { invalidateDefinitionCache } = require('../lib/reportRunner');
// invalidateCatalogListCache gắn trên `router` (xem chú thích ở
// routes/reports.js cuối file) — KHÔNG destructure trực tiếp (router export
// là 1 object function, không phải { invalidateCatalogListCache }).
const { invalidateCatalogListCache } = require('./reports');

const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, TEMPLATES_DIR),
    // path.basename() BẮT BUỘC — multer tự nó KHÔNG chặn traversal, dùng
    // thẳng chuỗi trả về ở đây làm tên file (path.join(destination, filename)
    // nội bộ). file.originalname là do NGƯỜI DÙNG TỰ ĐẶT khi chọn file, có
    // thể chứa "../../..." — chỉ kiểm tra ĐUÔI file (fileFilter dưới) không
    // đủ, vì "../../../etc/cron.d/evil.xlsx" vẫn khớp đuôi .xlsx. basename()
    // bỏ hết phần thư mục theo dấu "/", CHỈ đúng trên Linux (server triển
    // khai thật) — path.basename trên POSIX KHÔNG coi "\" là dấu phân cách,
    // nên xoá thêm mọi ký tự "\" còn sót (phòng hờ, không để lọt tên file kỳ
    // dị chứa "..\.." dù vô hại trên Linux, tránh gây nhầm lẫn/lỗi nếu code
    // này chạy trên hệ khác).
    filename: (req, file, cb) => {
      const safeName = path.basename(file.originalname).replace(/\\/g, '_');
      if (!safeName || safeName === '.' || safeName === '..') {
        return cb(new Error('Tên file không hợp lệ'));
      }
      cb(null, safeName);
    }
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.xlsx$/i.test(file.originalname);
    cb(ok ? null : new Error('Chỉ nhận file .xlsx'), ok);
  }
});

const router = express.Router();
router.use(requireAuth, requireMenuAccess('system-report-catalog'));

// HasEmailSchedule/HasAnomalyAlert — CÓ ÍT NHẤT 1 dòng ở app.ReportEmailSchedules/
// app.AnomalyAlerts trỏ tới báo cáo đó hay chưa (bất kể đang bật/tắt) — cho
// trang biết ngay báo cáo nào CHƯA cấu hình gửi email/cảnh báo, không cần
// mở riêng 2 trang kia để dò từng báo cáo (xem rp-user/.../ReportCatalogPanel.jsx).
router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const result = await pool.request().query(`
      SELECT c.ReportId, c.Title, c.Domain, c.MenuItemId, c.SubGroupId, c.DataSourceId, c.SourceType, c.ApiConnectionId,
             c.ApiTarget, c.ExternalConnectionId, c.DefinitionJson, c.IsActive,
             CASE WHEN es.Cnt > 0 THEN 1 ELSE 0 END AS HasEmailSchedule,
             CASE WHEN aa.Cnt > 0 THEN 1 ELSE 0 END AS HasAnomalyAlert
      FROM app.ReportCatalog c
      LEFT JOIN (SELECT ReportId, COUNT(*) AS Cnt FROM app.ReportEmailSchedules GROUP BY ReportId) es ON es.ReportId = c.ReportId
      LEFT JOIN (SELECT ReportId, COUNT(*) AS Cnt FROM app.AnomalyAlerts GROUP BY ReportId) aa ON aa.ReportId = c.ReportId
      ORDER BY c.Title
    `);
    res.json(result.recordset);
  } catch (err) { next(err); }
});

// "Nhóm con" (bản 13.2, xem rp-db/schema.sql:app.ReportCatalogSubGroups) —
// trang "Báo cáo" (rp-user) vẽ cây 3 cấp Nhóm lớn → Nhóm con → Báo cáo cho
// các nhóm lớn nhiều báo cáo; nhóm nào không cần nhóm con thì báo cáo cứ để
// SubGroupId = NULL (hiện thẳng dưới nhóm lớn như trước đây). ReportCount —
// để trang quản lý hiện ngay "Nhóm X (5)", biết nhóm nào còn báo cáo trước
// khi xoá (xoá vẫn an toàn — ON DELETE SET NULL, không mất báo cáo).
router.get('/subgroups', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const result = await pool.request().query(`
      SELECT sg.Id, sg.MenuItemId, sg.Label, sg.SortOrder,
             (SELECT COUNT(*) FROM app.ReportCatalog c WHERE c.SubGroupId = sg.Id) AS ReportCount
      FROM app.ReportCatalogSubGroups sg
      ORDER BY sg.MenuItemId, sg.SortOrder, sg.Label
    `);
    res.json(result.recordset);
  } catch (err) { next(err); }
});

router.post('/subgroups', async (req, res, next) => {
  try {
    const { menuItemId, label, sortOrder } = req.body || {};
    if (!menuItemId || !label) return res.status(400).json({ error: 'Thiếu menuItemId/label' });
    const pool = await getPool('RP');
    const result = await pool.request()
      .input('menuItemId', sql.Int, menuItemId)
      .input('label', sql.NVarChar(150), label)
      .input('sortOrder', sql.Int, sortOrder || 0)
      .query(`
        INSERT INTO app.ReportCatalogSubGroups (MenuItemId, Label, SortOrder)
        OUTPUT INSERTED.Id
        VALUES (@menuItemId, @label, @sortOrder)
      `);
    invalidateCatalogListCache(); // nhóm con MỚI phải hiện NGAY trong cây, không chờ tới 60s
    await logAction(req, { module: 'Biểu mẫu', actionType: 'TAO_NHOM_CON', targetObject: String(result.recordset[0].Id), description: `Tạo nhóm con "${label}"` });
    res.status(201).json({ id: result.recordset[0].Id });
  } catch (err) {
    // UX_ReportCatalogSubGroups_Menu_Label — trùng tên nhóm con TRONG CÙNG 1
    // nhóm lớn (2 nhóm lớn khác nhau được phép trùng tên nhóm con, vd mỗi
    // nhóm đều có thể có "Báo cáo chung" riêng).
    if (err.number === 2627 || err.number === 2601) return res.status(409).json({ error: 'Nhóm lớn này đã có nhóm con cùng tên' });
    next(err);
  }
});

// KHÔNG cho sửa menuItemId (xem chú thích ở rp-db/schema.sql) — đổi nhóm
// lớn của 1 nhóm con đang có báo cáo sẽ làm lệch MenuItemId của CHÍNH các
// báo cáo đó (vẫn trỏ nhóm lớn CŨ) khỏi MenuItemId của nhóm con (nhóm lớn
// MỚI) — muốn chuyển cả nhóm con sang nhóm lớn khác, tạo nhóm con mới rồi
// chuyển từng báo cáo qua (ô "Nhóm con" ở form Sửa báo cáo).
router.put('/subgroups/:id', async (req, res, next) => {
  try {
    const { label, sortOrder } = req.body || {};
    if (!label) return res.status(400).json({ error: 'Thiếu label' });
    const pool = await getPool('RP');
    const result = await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('label', sql.NVarChar(150), label)
      .input('sortOrder', sql.Int, sortOrder || 0)
      .query('UPDATE app.ReportCatalogSubGroups SET Label = @label, SortOrder = @sortOrder WHERE Id = @id');
    if (!result.rowsAffected[0]) return res.status(404).json({ error: 'Không tìm thấy nhóm con' });
    // invalidateCatalogListCache (xem chú thích ở POST /subgroups) — PUT này
    // đổi Label/SortOrder, cả 2 đều hiện trực tiếp trên cây (tên nhóm con +
    // thứ tự) — xoá cache, tránh admin đổi tên/thứ tự xong vẫn thấy bản CŨ.
    invalidateCatalogListCache();
    await logAction(req, { module: 'Biểu mẫu', actionType: 'SUA_NHOM_CON', targetObject: req.params.id, description: `Cập nhật nhóm con "${label}"` });
    res.json({ ok: true });
  } catch (err) {
    if (err.number === 2627 || err.number === 2601) return res.status(409).json({ error: 'Nhóm lớn này đã có nhóm con cùng tên' });
    next(err);
  }
});

router.delete('/subgroups/:id', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    // Đếm TRƯỚC khi xoá — trả về cho trang biết bao nhiêu báo cáo vừa thành
    // "lẻ" (SubGroupId NULL, ON DELETE SET NULL tự áp dụng khi DELETE chạy).
    const countResult = await pool.request().input('id', sql.Int, req.params.id)
      .query('SELECT COUNT(*) AS Cnt FROM app.ReportCatalog WHERE SubGroupId = @id');
    const result = await pool.request().input('id', sql.Int, req.params.id)
      .query('DELETE FROM app.ReportCatalogSubGroups WHERE Id = @id');
    if (!result.rowsAffected[0]) return res.status(404).json({ error: 'Không tìm thấy nhóm con' });
    invalidateCatalogListCache(); // báo cáo bên trong đổi SubGroupId -> danh mục GET /reports phải tải lại
    await logAction(req, { module: 'Biểu mẫu', actionType: 'XOA_NHOM_CON', targetObject: req.params.id, description: `Xoá nhóm con (id ${req.params.id})` });
    res.json({ ok: true, reportsUngrouped: countResult.recordset[0].Cnt });
  } catch (err) { next(err); }
});

const SOURCE_TYPES = ['directDb', 'apiReport', 'apiRealtime', 'externalApi', 'composite'];

// 'apiReport'/'apiRealtime' cần apiConnectionId + apiTarget; 'externalApi'
// cần externalConnectionId (+ externalPath/externalShape trong
// DefinitionJson, kiểm tra riêng ở validateExternalDefinition — cần JSON đã
// parse). 'composite' cần "blocks" trong DefinitionJson, kiểm tra riêng ở
// validateCompositeDefinition. KHÔNG loại nào trong 4 loại này cần
// dataSourceId ở CỘT NÀY — Report Server không tự mở kết nối DB riêng cho
// chúng (xem lib/apiReportClient.js, lib/externalReportClient.js,
// lib/compositeReportRunner.js — 'composite' có thể tự khai dataSourceId
// RIÊNG cho từng khối bên trong DefinitionJson.blocks, không dùng cột này).
function validateSource({ sourceType = 'directDb', apiConnectionId, apiTarget, externalConnectionId }) {
  if (!SOURCE_TYPES.includes(sourceType)) {
    return `sourceType phải là một trong: ${SOURCE_TYPES.join(', ')}`;
  }
  if ((sourceType === 'apiReport' || sourceType === 'apiRealtime') && (!apiConnectionId || !apiTarget)) {
    return 'sourceType "apiReport"/"apiRealtime" cần apiConnectionId và apiTarget';
  }
  if (sourceType === 'externalApi' && !externalConnectionId) {
    return 'sourceType "externalApi" cần externalConnectionId';
  }
  return null;
}

// externalPath/externalShape khai TRONG DefinitionJson (không phải cột DB
// riêng như apiTarget) — kiểm tra sau khi đã JSON.parse.
function validateExternalDefinition(sourceType, definition) {
  if (sourceType !== 'externalApi') return null;
  if (!definition.externalPath) return 'sourceType "externalApi" cần khai "externalPath" trong DefinitionJson';
  if (!['lookup', 'list'].includes(definition.externalShape)) {
    return 'sourceType "externalApi" cần "externalShape" là "lookup" hoặc "list" trong DefinitionJson';
  }
  return null;
}

// blocks[] khai TRONG DefinitionJson — mỗi khối tự chọn 1 trong 3 cách lấy
// dữ liệu (directDb/apiReport/apiRealtime), HOẶC isTarget=true (đọc
// dwh.SalesTargets, xem lib/salesTargetsReader.js) — xem
// lib/compositeReportRunner.js đầu file cho hình dạng đầy đủ.
//
// MAX_COMPOSITE_BLOCKS — compositeReportRunner.js chạy MỌI khối SONG SONG
// (Promise.all), mỗi khối apiReport/apiRealtime giữ 1 lượt gọi HTTP ra
// ngoài tới 30s, mỗi khối directDb không tự chọn dataSourceId dùng CHUNG
// pool DWH (mặc định 10-20 connection, xem db.js) — 1 báo cáo composite có
// quá nhiều khối, bị gọi lặp lại (route /run không giới hạn riêng gì ngoài
// giới hạn chung theo IP ở server.js), có thể chiếm hết pool DWH/mở hàng
// chục kết nối HTTP đồng thời, ảnh hưởng tới báo cáo của NGƯỜI DÙNG KHÁC.
// Case thật hiện tại (đối chiếu siêu thị/trung tâm, mục 4
// hướng_dẫn_báo_cáo.md) chỉ cần 2-3 khối — 15 đã dư nhiều lần.
const MAX_COMPOSITE_BLOCKS = 15;

function validateCompositeDefinition(sourceType, definition) {
  if (sourceType !== 'composite') return null;
  if (!Array.isArray(definition.blocks) || !definition.blocks.length) {
    return 'sourceType "composite" cần mảng "blocks" (ít nhất 1 khối) trong DefinitionJson';
  }
  if (definition.blocks.length > MAX_COMPOSITE_BLOCKS) {
    return `sourceType "composite" chỉ hỗ trợ tối đa ${MAX_COMPOSITE_BLOCKS} khối trong "blocks" (đang có ${definition.blocks.length})`;
  }
  const seenKeys = new Set();
  for (const block of definition.blocks) {
    if (!block || !block.key) return 'Mỗi khối trong "blocks" phải có "key"';
    if (seenKeys.has(block.key)) return `Trùng "key" khối nguồn: "${block.key}"`;
    seenKeys.add(block.key);
    if (block.isTarget) {
      if (!block.targetDomain) return `Khối "${block.key}" (isTarget) thiếu "targetDomain"`;
      continue;
    }
    if (!['directDb', 'apiReport', 'apiRealtime'].includes(block.sourceType)) {
      return `Khối "${block.key}" có sourceType không hợp lệ (directDb/apiReport/apiRealtime, hoặc isTarget=true)`;
    }
    if (block.sourceType === 'directDb' && !block.domain) {
      return `Khối "${block.key}" (directDb) thiếu "domain"`;
    }
    if ((block.sourceType === 'apiReport' || block.sourceType === 'apiRealtime') && (!block.apiConnectionId || !block.apiTarget)) {
      return `Khối "${block.key}" (${block.sourceType}) thiếu apiConnectionId/apiTarget`;
    }
    // lib/compositeReportRunner.js:runBlock() CHỈ áp dụng dateOffsetYears
    // (dịch khoảng ngày lấy "cùng kỳ năm trước") cho khối directDb — khối
    // apiReport/apiRealtim gọi API Server ngoài, KHÔNG hiểu khoảng ngày, chỉ
    // nhận đúng 1 ngày CUỐI khoảng đang lọc (xem chú thích đầu file đó) —
    // khai dateOffsetYears ở khối này bị BỎ QUA ÂM THẦM lúc chạy (báo cáo
    // hiện SAI dữ liệu — vẫn là ngày hiện tại thay vì "năm trước" như admin
    // tưởng đã cấu hình). Chặn ngay lúc lưu, không để lộ ra khi đối chiếu số
    // liệu sau này.
    if ((block.sourceType === 'apiReport' || block.sourceType === 'apiRealtime') && block.dateOffsetYears) {
      return `Khối "${block.key}" (${block.sourceType}) không hỗ trợ "dateOffsetYears" — khối gọi API ngoài chỉ nhận đúng 1 ngày, không dịch được theo năm. Bỏ trường này (hoặc đặt 0) ở khối này.`;
    }
  }

  // lib/compositeReportRunner.js:resolveCompositeField() đọc path[0] làm TÊN
  // KHỐI (hoặc 'entityCode', field đặc biệt gắn thẳng lên dòng ghép — xem
  // hàm đó) — path[0] gõ sai/khối đã đổi tên sau khi cột đã tạo sẽ luôn
  // resolveField về undefined, công thức/cột đó âm thầm ra rỗng, KHÔNG có
  // lỗi/cảnh báo gì (khác lỗi cú pháp công thức đã có validateFormulaColumns
  // bắt riêng). Đối chiếu ngay lúc lưu — path[0] PHẢI khớp đúng 1 "key" khối
  // đã khai ở trên, "entityCode", hoặc "stt" (cột đặc biệt TỰ đánh số lúc
  // xuất — xem lib/compositeReportRunner.js dòng khai "Cột đặc biệt key=stt",
  // KHÔNG đọc qua resolveCompositeField() nên không tính là field thiếu).
  const validPathHeads = new Set([...seenKeys, 'entityCode', 'stt']);
  for (const col of definition.columns || []) {
    const paths = [];
    if (col && typeof col === 'object' && col.formula) {
      try { paths.push(...extractFieldPaths(col.formula)); } catch { /* lỗi cú pháp đã bắt riêng ở validateFormulaColumns */ }
    } else {
      const key = typeof col === 'string' ? col : col && col.key;
      if (key) paths.push(key.split('.'));
    }
    for (const path of paths) {
      if (!validPathHeads.has(path[0])) {
        const colLabel = typeof col === 'string' ? col : col.key;
        return `Cột "${colLabel}" tham chiếu khối/field không tồn tại: "${path.join('.')}" — khối đầu (${path[0]}) phải là 1 trong: ${[...validPathHeads].join(', ')}`;
      }
    }
  }
  return null;
}

// Cột dạng công thức ({ key, label, formula }) — kiểm tra cú pháp NGAY LÚC
// LƯU, không đợi tới lúc chạy báo cáo mới lộ lỗi (xem lib/formulaEngine.js).
function validateFormulaColumns(definition) {
  for (const col of definition.columns || []) {
    if (col && typeof col === 'object' && col.formula) {
      if (!col.key) return 'Cột công thức thiếu "key"';
      try {
        parseFormula(col.formula);
      } catch (err) {
        return `Công thức cột "${col.key}" sai cú pháp: ${err.message}`;
      }
    }
  }
  return null;
}

// subGroupId (tuỳ chọn, NULL = không thuộc nhóm con nào — hiện thẳng dưới
// nhóm lớn) PHẢI thuộc ĐÚNG menuItemId đang lưu cho báo cáo đó — tránh
// lệch dữ liệu (báo cáo trỏ MenuItemId A nhưng SubGroupId lại thuộc nhóm
// lớn B, cây bên rp-user không biết vẽ ở đâu). Trả null nếu hợp lệ
// (subGroupId rỗng CŨNG hợp lệ), ngược lại trả thông báo lỗi.
async function validateSubGroup(pool, menuItemId, subGroupId) {
  if (!subGroupId) return null;
  const result = await pool.request().input('id', sql.Int, subGroupId)
    .query('SELECT MenuItemId FROM app.ReportCatalogSubGroups WHERE Id = @id');
  if (!result.recordset.length) return 'Nhóm con không tồn tại';
  if (Number(result.recordset[0].MenuItemId) !== Number(menuItemId)) {
    return 'Nhóm con đã chọn không thuộc đúng "Trang báo cáo" đang chọn';
  }
  return null;
}

router.post('/', async (req, res, next) => {
  try {
    const { reportId, title, domain, menuItemId, subGroupId, dataSourceId, definitionJson, sourceType = 'directDb', apiConnectionId, apiTarget, externalConnectionId } = req.body || {};
    if (!reportId || !title || !domain || !menuItemId || !definitionJson) {
      return res.status(400).json({ error: 'Thiếu reportId/title/domain/menuItemId/definitionJson' });
    }
    const sourceError = validateSource({ sourceType, apiConnectionId, apiTarget, externalConnectionId });
    if (sourceError) return res.status(400).json({ error: sourceError });
    const definition = JSON.parse(definitionJson); // validate JSON hợp lệ trước khi lưu
    const externalError = validateExternalDefinition(sourceType, definition);
    if (externalError) return res.status(400).json({ error: externalError });
    const compositeError = validateCompositeDefinition(sourceType, definition);
    if (compositeError) return res.status(400).json({ error: compositeError });
    const formulaError = validateFormulaColumns(definition);
    if (formulaError) return res.status(400).json({ error: formulaError });

    const pool = await getPool('RP');
    const subGroupError = await validateSubGroup(pool, menuItemId, subGroupId);
    if (subGroupError) return res.status(400).json({ error: subGroupError });
    await pool.request()
      .input('reportId', sql.VarChar(80), reportId)
      .input('title', sql.NVarChar(200), title)
      .input('domain', sql.VarChar(50), domain)
      .input('menuItemId', sql.Int, menuItemId)
      .input('subGroupId', sql.Int, subGroupId || null)
      .input('dataSourceId', sql.Int, sourceType === 'directDb' ? (dataSourceId || null) : null)
      .input('sourceType', sql.VarChar(20), sourceType)
      .input('apiConnectionId', sql.Int, sourceType === 'apiReport' || sourceType === 'apiRealtime' ? apiConnectionId : null)
      .input('apiTarget', sql.NVarChar(200), sourceType === 'apiReport' || sourceType === 'apiRealtime' ? apiTarget : null)
      .input('externalConnectionId', sql.Int, sourceType === 'externalApi' ? externalConnectionId : null)
      .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
      .query(`
        INSERT INTO app.ReportCatalog (ReportId, Title, Domain, MenuItemId, SubGroupId, DataSourceId, SourceType, ApiConnectionId, ApiTarget, ExternalConnectionId, DefinitionJson)
        VALUES (@reportId, @title, @domain, @menuItemId, @subGroupId, @dataSourceId, @sourceType, @apiConnectionId, @apiTarget, @externalConnectionId, @definitionJson)
      `);
    invalidateCatalogListCache(); // báo cáo MỚI phải hiện NGAY trong danh mục, không chờ tới 60s
    await logAction(req, { module: 'Biểu mẫu', actionType: 'TAO_BAO_CAO', targetObject: reportId, description: `Tạo báo cáo "${title}"` });
    res.status(201).json({ ok: true });
  } catch (err) {
    if (err instanceof SyntaxError) return res.status(400).json({ error: 'definitionJson không phải JSON hợp lệ' });
    if (err.number === 2627 || err.number === 2601) return res.status(409).json({ error: 'ReportId đã tồn tại' });
    next(err);
  }
});

router.put('/:reportId', async (req, res, next) => {
  try {
    const { title, domain, menuItemId, subGroupId, dataSourceId, definitionJson, isActive, sourceType = 'directDb', apiConnectionId, apiTarget, externalConnectionId } = req.body || {};
    const pool = await getPool('RP');

    // Báo cáo dùng runner RIÊNG (vd 'kehoachNhapHang', 'pushSale',
    // 'forecastPost', 'stockAlert', 'top200Sale'... xem rp-server/scripts/
    // seed*.js — mỗi script tự ghi thẳng SourceType của mình vào
    // app.ReportCatalog, KHÔNG qua trang "Biểu mẫu" này) có SourceType KHÔNG
    // nằm trong SOURCE_TYPES — trang "Biểu mẫu" không hiểu hình dạng
    // DefinitionJson/cột DataSourceId-ApiConnectionId-ApiTarget-
    // ExternalConnectionId riêng của từng loại runner đó, nên:
    // 1. KHÔNG áp validateSource()/validateExternalDefinition()/
    //    validateCompositeDefinition() (dành riêng cho 5 loại nguồn CHUNG) —
    //    trước đây áp dụng như nhau cho MỌI SourceType khiến KHÔNG THỂ lưu
    //    bất kỳ thay đổi nào (kể cả chỉ đổi Tiêu đề/Nhóm menu/Bật-tắt) cho
    //    MỌI báo cáo custom, vì dropdown chỉ có 5 lựa chọn, không bao giờ
    //    khớp lại đúng SourceType thật đã lưu.
    // 2. GIỮ NGUYÊN SourceType/DataSourceId/ApiConnectionId/ApiTarget/
    //    ExternalConnectionId hiện có trong CSDL (bỏ qua giá trị gửi lên từ
    //    body cho các cột này) — vẫn cho sửa Tiêu đề/Domain/Nhóm menu/
    //    DefinitionJson/Bật-tắt như bình thường. Tránh 2 rủi ro: (a) nếu dropdown "Nguồn dữ liệu" lỡ hiện/được
    //    bấm thành 1 trong 5 loại chung (không khớp SourceType thật, dropdown
    //    không có lựa chọn nào đúng nên hiển thị sai), lưu sẽ KHÔNG ghi đè
    //    SourceType thật thành loại chung đó (làm hỏng hẳn báo cáo — runner
    //    không còn nhận ra); (b) không vô tình xoá DataSourceId đang dùng
    //    thật của 1 số báo cáo custom (vd stockAlert đọc dataSourceId riêng,
    //    xem lib/stockAlertRunner.js) do code cũ luôn đặt NULL cho các cột
    //    này với mọi SourceType khác 'directDb'/'apiReport'/...
    const existing = await pool.request()
      .input('reportId', sql.VarChar(80), req.params.reportId)
      .query('SELECT SourceType FROM app.ReportCatalog WHERE ReportId = @reportId');
    if (!existing.recordset.length) return res.status(404).json({ error: 'Không tìm thấy báo cáo' });
    const isCustomSourceType = !SOURCE_TYPES.includes(existing.recordset[0].SourceType);

    if (!isCustomSourceType) {
      const sourceError = validateSource({ sourceType, apiConnectionId, apiTarget, externalConnectionId });
      if (sourceError) return res.status(400).json({ error: sourceError });
    }
    const definition = JSON.parse(definitionJson);
    if (!isCustomSourceType) {
      const externalError = validateExternalDefinition(sourceType, definition);
      if (externalError) return res.status(400).json({ error: externalError });
      const compositeError = validateCompositeDefinition(sourceType, definition);
      if (compositeError) return res.status(400).json({ error: compositeError });
    }
    const formulaError = validateFormulaColumns(definition);
    if (formulaError) return res.status(400).json({ error: formulaError });
    // subGroupId áp dụng NHƯ NHAU cho MỌI SourceType (kể cả "custom" — vẫn
    // là 1 báo cáo cần xếp vào cây menu, không liên quan hình dạng
    // DefinitionJson/nguồn dữ liệu riêng của runner) — kiểm tra theo ĐÚNG
    // menuItemId admin đang chọn lưu (không phải menuItemId cũ trong CSDL).
    const subGroupError = await validateSubGroup(pool, menuItemId, subGroupId);
    if (subGroupError) return res.status(400).json({ error: subGroupError });

    await pool.request()
      .input('reportId', sql.VarChar(80), req.params.reportId)
      .input('title', sql.NVarChar(200), title)
      .input('domain', sql.VarChar(50), domain)
      .input('menuItemId', sql.Int, menuItemId)
      .input('subGroupId', sql.Int, subGroupId || null)
      .input('dataSourceId', sql.Int, sourceType === 'directDb' ? (dataSourceId || null) : null)
      .input('sourceType', sql.VarChar(20), sourceType)
      .input('apiConnectionId', sql.Int, sourceType === 'apiReport' || sourceType === 'apiRealtime' ? apiConnectionId : null)
      .input('apiTarget', sql.NVarChar(200), sourceType === 'apiReport' || sourceType === 'apiRealtime' ? apiTarget : null)
      .input('externalConnectionId', sql.Int, sourceType === 'externalApi' ? externalConnectionId : null)
      .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
      .input('isActive', sql.Bit, isActive ? 1 : 0)
      .input('isCustomSourceType', sql.Bit, isCustomSourceType ? 1 : 0)
      .query(`
        UPDATE app.ReportCatalog
        SET Title = @title, Domain = @domain, MenuItemId = @menuItemId, SubGroupId = @subGroupId,
            DataSourceId = CASE WHEN @isCustomSourceType = 1 THEN DataSourceId ELSE @dataSourceId END,
            SourceType = CASE WHEN @isCustomSourceType = 1 THEN SourceType ELSE @sourceType END,
            ApiConnectionId = CASE WHEN @isCustomSourceType = 1 THEN ApiConnectionId ELSE @apiConnectionId END,
            ApiTarget = CASE WHEN @isCustomSourceType = 1 THEN ApiTarget ELSE @apiTarget END,
            ExternalConnectionId = CASE WHEN @isCustomSourceType = 1 THEN ExternalConnectionId ELSE @externalConnectionId END,
            DefinitionJson = @definitionJson, IsActive = @isActive
        WHERE ReportId = @reportId
      `);
    // invalidateDefinitionCache (bản 12.82) — lib/reportRunner.js cache
    // DefinitionJson tới 60 giây (xem chú thích ở đó) — KHÔNG xoá cache ở
    // đây thì admin sửa xong vẫn thấy bản CŨ tới 60 giây sau mới cập nhật,
    // gây hiểu nhầm là lưu không ăn. invalidateCatalogListCache (bản
    // 12.83) — PUT này CÓ THỂ đổi Title/MenuItemId/IsActive, cả 3 đều ảnh
    // hưởng trực tiếp tới danh mục GET / đang cache riêng (xem chú thích ở
    // routes/reports.js) — xoá luôn, tránh admin đổi menu/tiêu đề/tắt-bật
    // báo cáo xong vẫn thấy danh mục CŨ.
    invalidateDefinitionCache(req.params.reportId);
    invalidateCatalogListCache();
    await logAction(req, { module: 'Biểu mẫu', actionType: 'SUA_BAO_CAO', targetObject: req.params.reportId, description: `Cập nhật báo cáo "${req.params.reportId}"` });
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof SyntaxError) return res.status(400).json({ error: 'definitionJson không phải JSON hợp lệ' });
    next(err);
  }
});

// "Chạy thử" — gọi thật API đối tác với cấu hình ĐANG SOẠN (chưa cần lưu
// báo cáo trước), để phát hiện sai externalPath/externalListPath/columns
// trước khi kích hoạt cho người dùng. externalConnectionId phải trỏ tới một
// kết nối ĐÃ LƯU (key/mật khẩu chỉ tồn tại dạng mã hoá trong CSDL).
router.post('/test-external-api', async (req, res, next) => {
  try {
    const { externalConnectionId, externalPath, externalShape, externalListPath, columns = [], filters = {} } = req.body || {};
    if (!externalConnectionId || !externalPath || !externalShape) {
      return res.status(400).json({ error: 'Thiếu externalConnectionId/externalPath/externalShape' });
    }
    const formulaError = validateFormulaColumns({ columns });
    if (formulaError) return res.status(400).json({ error: formulaError });

    const result = await runExternalReport(
      { externalConnectionId, externalPath, externalShape, externalListPath, columns },
      filters
    );
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Kiểm tra ràng buộc TRƯỚC khi xoá — app.ReportEmailScheduleTimes/AnomalyAlerts
// đều có FK REFERENCES app.ReportCatalog(ReportId) KHÔNG có ON DELETE CASCADE
// (xem rp-db/schema.sql) — xoá thẳng 1 báo cáo đang được lịch gửi email/cảnh
// báo bất thường trỏ tới trước đây ném lỗi FK (SQL Server #547), rơi vào
// error handler chung ở server.js trả "500 Lỗi máy chủ" chung chung, không
// nói rõ admin phải xoá lịch/cảnh báo trước. Trả 409 kèm lý do rõ ràng thay vì
// để lỗi CSDL tự lộ ra khó hiểu.
async function findReportReferences(pool, reportId) {
  const result = await pool.request().input('reportId', sql.VarChar(80), reportId).query(`
    SELECT
      (SELECT COUNT(*) FROM app.ReportEmailSchedules WHERE ReportId = @reportId) AS EmailScheduleCount,
      (SELECT COUNT(*) FROM app.AnomalyAlerts WHERE ReportId = @reportId) AS AnomalyAlertCount
  `);
  return result.recordset[0];
}

router.delete('/:reportId', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const { EmailScheduleCount, AnomalyAlertCount } = await findReportReferences(pool, req.params.reportId);
    if (EmailScheduleCount > 0 || AnomalyAlertCount > 0) {
      const parts = [];
      if (EmailScheduleCount > 0) parts.push(`${EmailScheduleCount} lịch gửi email`);
      if (AnomalyAlertCount > 0) parts.push(`${AnomalyAlertCount} cảnh báo bất thường`);
      return res.status(409).json({ error: `Không xoá được — báo cáo đang được ${parts.join(' và ')} tham chiếu. Xoá lịch gửi/cảnh báo trước rồi thử lại.` });
    }
    await pool.request().input('reportId', sql.VarChar(80), req.params.reportId)
      .query('DELETE FROM app.ReportCatalog WHERE ReportId = @reportId');
    invalidateDefinitionCache(req.params.reportId); // xem chú thích ở PUT phía trên
    invalidateCatalogListCache();
    await logAction(req, { module: 'Biểu mẫu', actionType: 'XOA_BAO_CAO', targetObject: req.params.reportId, description: `Xoá báo cáo "${req.params.reportId}"` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Danh sách file mẫu đã tải lên templates/ — để chọn khi điền
// DefinitionJson.template thay vì phải nhớ/gõ tay tên file.
//
// CHỈ còn .xlsx (bỏ .pptx) — cơ chế "mẫu" này chưa có code nào ĐỌC LẠI để
// điền dữ liệu vào (không dùng cho báo cáo thật hiện tại, xem chú thích đầu
// file). Định dạng/màu sắc Excel VÀ PDF của báo cáo thật từ nay khai qua
// `definition.columnGroups` (xem lib/exportExcel.js/lib/exportPdf.js/
// lib/compositeReportRunner.js) — KHÔNG liên quan tới file tải lên ở đây.
// .pptx bỏ hẳn (không có ý nghĩa xuất PowerPoint nào trong hệ thống này).
router.get('/templates', (req, res, next) => {
  try {
    const files = fs.readdirSync(TEMPLATES_DIR).filter(f => /\.xlsx$/i.test(f));
    res.json(files);
  } catch (err) { next(err); }
});

router.post('/templates', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file' });
    // fileFilter (đuôi .xlsx) chỉ soi được originalname, CHƯA có nội dung —
    // diskStorage đã ghi file THẬT lên đĩa lúc này, đọc lại 4 byte đầu để
    // kiểm tra đúng chữ ký ZIP (.xlsx là Office Open XML, container ZIP)
    // trước khi giữ lại file, chặn file đổi đuôi giả mạo (vd .html/.exe đổi
    // thành .xlsx) được lưu lại (xem lib/fileSignature.js).
    const fd = fs.openSync(req.file.path, 'r');
    const head = Buffer.alloc(4);
    fs.readSync(fd, head, 0, 4, 0);
    fs.closeSync(fd);
    if (!hasZipSignature(head)) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }
    // req.file.filename = tên đã qua path.basename() ở storage.filename phía
    // trên (tên THẬT lưu trên đĩa) — trả về đúng cái này, không phải
    // originalname gốc (có thể khác nếu người dùng gõ đường dẫn traversal).
    await logAction(req, { module: 'Biểu mẫu', actionType: 'TAI_MAU', targetObject: req.file.filename, description: `Tải lên file mẫu "${req.file.filename}"` });
    res.status(201).json({ filename: req.file.filename });
  } catch (err) { next(err); }
});

module.exports = router;
