// jobs/reportEmailScheduler.js — Đăng ký lịch chạy (node-cron) TỪ
// app.ReportEmailScheduleTimes (1 lịch app.ReportEmailSchedules có THỂ có
// NHIỀU giờ gửi/ngày, mỗi giờ 1 dòng ở bảng con — vd 07:00 VÀ 17:00), nạp lại
// mỗi 60 giây để phát hiện giờ gửi mới/đổi/xoá hoặc lịch bật-tắt — cùng khuôn
// với etl/jobs/scheduler.js (etl.SyncJobs). Mỗi lần chạy MỘT giờ gửi: tải
// định nghĩa báo cáo (lib/reportRunner.js), áp bộ lọc của lịch đó
// (lib/reportEmailFilters.js — preset ngày tính lại mỗi lần, không cố định),
// rồi gửi theo DeliveryMode của lịch: 'attachment' (mặc định, như trước) —
// xuất Excel/PDF đính kèm; 'body' — dựng bảng HTML ngay trong nội dung email
// (lib/emailBodyRenderer.js), tô đỏ cột HighlightColumnKey khi vượt
// HighlightThreshold. Gửi qua lib/mailer.js.
//
// scheduledTasks giờ khoá theo TimeId (Id của app.ReportEmailScheduleTimes),
// KHÔNG phải ScheduleId — 1 lịch có N giờ gửi thì có N cron task độc lập.
// runningSchedules (chặn chồng lượt) vẫn khoá theo ScheduleId — cố ý: 2 giờ
// gửi CÙNG lịch (vd 2 giờ đặt sát nhau, hoặc "Gửi ngay" đụng đúng lúc cron tự
// chạy) chặn lẫn nhau để không gửi trùng email cho cùng người nhận, dù xuất
// phát từ giờ gửi khác nhau.
//
// rescheduleJob(scheduleId) cho routes/reportEmailSchedules.js gọi ngay sau
// khi tạo/sửa (thêm/xoá/đổi giờ gửi)/xoá/bật-tắt MỘT lịch — bỏ đăng ký MỌI
// giờ gửi thuộc lịch đó rồi nạp lại đúng danh sách hiện có, không chờ chu kỳ
// 60 giây. runNow(scheduleId) cho nút "Gửi ngay" — chạy MỘT LẦT bằng đúng cấu
// hình chung của lịch (báo cáo/người nhận/bộ lọc/định dạng), KHÔNG gắn với
// giờ gửi cụ thể nào (không cập nhật LastRunAt của app.ReportEmailScheduleTimes
// nào cả, chỉ cập nhật app.ReportEmailSchedules — xem chú thích cột đó trong
// rp-db/schema.sql) — lỗi được NÉM RA cho route trả về người dùng thay vì chỉ
// ghi log, để nút bấm cho phản hồi đúng/sai rõ ràng.
const cron = require('node-cron');
const { sql, getPool } = require('../db');
const { loadDefinition, runDefinitionForExport } = require('../lib/reportRunner');
const { ownerStoreScope, activeRecipients, stopForLockedOwner, OwnerLockedError } = require('../lib/scheduleOwner');
const { resolveReportHeading } = require('../lib/reportTitleDate');
const { exportExcel, exportPdf, PDF_ROW_LIMIT } = require('../lib/exportFile');
const { renderEmailBodyHtml } = require('../lib/emailBodyRenderer');
const { sendMail } = require('../lib/mailer');
const { resolveFilterValues } = require('../lib/reportEmailFilters');
const { logAction } = require('../lib/auditLog');
const { isSchedulerLeader } = require('../lib/clusterLeader');

const REFRESH_INTERVAL_MS = 60 * 1000;
const scheduledTasks = new Map(); // timeId -> { task, cronExpression, scheduleId }
const runningSchedules = new Set(); // scheduleId

// CHỈ còn các cột CẤP LỊCH (chung cho cả email) — ReportId/FilterValuesJson/
// BodyColumnKeysJson/HighlightColumnKey/HighlightThreshold trên CHÍNH bảng
// app.ReportEmailSchedules từ bản 11.1 là CỘT CŨ/KHÔNG CÒN LÀ NGUỒN THẬT
// (xem rp-db/schema.sql) — danh sách báo cáo THẬT đọc riêng qua
// loadScheduleReports() bên dưới.
async function loadActiveOccurrences() {
  const pool = await getPool('RP');
  const result = await pool.request().query(`
    SELECT t.Id AS TimeId, t.CronExpression, s.Id AS ScheduleId, s.Name, s.Recipients,
           s.ExportFormat, s.Subject, s.DeliveryMode, s.CreatedBy
    FROM app.ReportEmailScheduleTimes t
    JOIN app.ReportEmailSchedules s ON s.Id = t.ScheduleId
    WHERE s.IsActive = 1
  `);
  return result.recordset;
}

async function loadOccurrencesForSchedule(scheduleId) {
  const pool = await getPool('RP');
  const result = await pool.request().input('scheduleId', sql.Int, scheduleId).query(`
    SELECT t.Id AS TimeId, t.CronExpression, s.Id AS ScheduleId, s.Name, s.Recipients,
           s.ExportFormat, s.Subject, s.DeliveryMode, s.CreatedBy
    FROM app.ReportEmailScheduleTimes t
    JOIN app.ReportEmailSchedules s ON s.Id = t.ScheduleId
    WHERE s.Id = @scheduleId
  `);
  return result.recordset;
}

async function loadSchedule(id) {
  const pool = await getPool('RP');
  const result = await pool.request().input('id', sql.Int, id).query(`
    SELECT Id AS ScheduleId, Name, Recipients, ExportFormat, Subject, DeliveryMode, CreatedBy, IsActive
    FROM app.ReportEmailSchedules WHERE Id = @id
  `);
  return result.recordset[0] || null;
}

// Danh sách báo cáo THẬT của 1 lịch (bản 11.1) — mỗi báo cáo giữ RIÊNG bộ
// lọc/cột hiển thị/ngưỡng tô màu, xếp theo SortOrder (đúng thứ tự admin đã
// chọn lúc tạo/sửa lịch).
async function loadScheduleReports(scheduleId) {
  const pool = await getPool('RP');
  const result = await pool.request().input('scheduleId', sql.Int, scheduleId).query(`
    SELECT ReportId, FilterValuesJson, BodyColumnKeysJson, HighlightColumnKey, HighlightThreshold
    FROM app.ReportEmailScheduleReports WHERE ScheduleId = @scheduleId ORDER BY SortOrder, Id
  `);
  return result.recordset;
}

async function updateScheduleRunResult(scheduleId, status, errorMessage) {
  const pool = await getPool('RP');
  await pool.request()
    .input('id', sql.Int, scheduleId)
    .input('status', sql.VarChar(20), status)
    .input('error', sql.NVarChar(1000), errorMessage || null)
    .query(`
      UPDATE app.ReportEmailSchedules
      SET LastRunAt = SYSUTCDATETIME(), LastStatus = @status, LastError = @error
      WHERE Id = @id
    `);
}

async function updateTimeRunResult(timeId, status, errorMessage) {
  const pool = await getPool('RP');
  await pool.request()
    .input('id', sql.Int, timeId)
    .input('status', sql.VarChar(20), status)
    .input('error', sql.NVarChar(1000), errorMessage || null)
    .query(`
      UPDATE app.ReportEmailScheduleTimes
      SET LastRunAt = SYSUTCDATETIME(), LastStatus = @status, LastError = @error
      WHERE Id = @id
    `);
}

// req giả — logAction chỉ cần req.user.username/req.ip, không có request
// HTTP thật khi job tự chạy theo giờ (khác lúc bấm "Gửi ngay" từ route, nơi
// có req thật của người bấm — route đó tự gọi logAction riêng, KHÔNG qua đây).
const SYSTEM_REQ = { user: { username: 'scheduler' }, ip: null };

// Email dạng "gửi trong nội dung thư": hàng chục nghìn dòng HTML bị hầu hết hộp thư
// từ chối -> nội dung chỉ hiện chừng này dòng, file Excel đính kèm có ĐỦ dòng.
const EMAIL_BODY_ROW_LIMIT = 5000;

// Chạy ĐÚNG 1 báo cáo trong danh sách của lịch — trả về đủ dữ liệu để
// runSchedule() gộp vào 1 email chung (KHÔNG tự gửi mail ở đây).
async function runOneReport(reportConfig, schedule) {
  const definition = await loadDefinition(reportConfig.ReportId);
  if (!definition || !definition.isActive) {
    throw new Error(`Báo cáo "${reportConfig.ReportId}" không còn tồn tại hoặc đã tắt`);
  }

  // __storeScope (bản 8.51, sửa lỗi rà soát bản 8.31-8.51) — ép theo phạm vi
  // dữ liệu của NGƯỜI TẠO lịch (CreatedBy), KHÔNG chạy báo cáo "trần" theo
  // FilterValuesJson đã lưu: menu 'system-email-schedules' coi là đủ quyền
  // chọn BẤT KỲ báo cáo nào (xem routes/reportEmailSchedules.js) — thiếu
  // bước này, 1 người bị giới hạn 1 siêu thị nhưng được giao menu này vẫn
  // tạo được lịch gửi/bấm "Gửi ngay" cho 1 báo cáo composite đang bị giới
  // hạn và nhận email TOÀN BỘ dữ liệu, không lọc gì. CreatedBy=NULL (lịch
  // tạo trước khi có cột này, hoặc tài khoản tạo đã bị xoá/khoá) -> không
  // ép gì, giữ hành vi cũ (không tự ý chặn đứng lịch đang chạy tốt).
  const filterValues = resolveFilterValues(reportConfig.FilterValuesJson, definition.filters);
  filterValues.__storeScope = await ownerStoreScope(schedule.CreatedBy);
  const { columns, rows, columnGroups, columnSuperGroups, standaloneColumnColors, standaloneColumnFontColors, periodLabel, displayTitle: runnerDisplayTitle, dataRange, rowLimit, updatedLabel, noStoreReason } = await runDefinitionForExport(definition, filterValues);
  if (noStoreReason) throw new Error(`Người tạo lịch chưa có siêu thị nào để xem số. ${noStoreReason}`); // không gửi bảng trống
  // exportTitle/exportFileCode — xem chú thích ở routes/reports.js
  // (cùng quy ước, dùng chung lib/reportTitleDate.js).
  const heading = resolveReportHeading(definition, filterValues, {
    displayTitle: runnerDisplayTitle, periodLabel, dataRange, rowLimit, updatedLabel
  });
  const displayTitle = heading.documentTitle;
  // columnGroups/columnSuperGroups/standaloneColumnColors LẤY TỪ KẾT QUẢ
  // runDefinition() (lỗi THẬT, bản 9.73) — TRƯỚC ĐÂY chỉ spread `...definition`
  // (đủ cho directDb/composite vì 2 field này LƯU TĨNH trong DefinitionJson,
  // đã nằm sẵn trong `definition`), nhưng lib/nganhHangBrgRunner.js
  // (SourceType='nganhHangBrg' — 2 báo cáo "Doanh thu theo ngành hàng"/
  // "(LDTD)") tính 2 field này ĐỘNG lúc chạy, KHÔNG có trong DefinitionJson
  // — email tự động (Excel/PDF đính kèm HOẶC HTML trong thân mail) trước
  // đây LUÔN mất hẳn tiêu đề nhóm màu/3 khối BRG-LFL-NSO cho 2 báo cáo này,
  // dù xem trên web (POST /:reportId/run) vẫn đúng. Ghi ĐÈ sau `...definition`
  // nên vẫn ĐÚNG giá trị tĩnh cho mọi báo cáo khác (columnGroups/
  // columnSuperGroups ở đây LUÔN khớp definition.columnGroups/undefined như
  // cũ với các SourceType khác, xem lib/reportRunner.js/compositeReportRunner.js).
  const exportDefinition = { ...definition, columns, columnGroups, columnSuperGroups, standaloneColumnColors, standaloneColumnFontColors, title: displayTitle, sheetName: heading.title };

  if (schedule.DeliveryMode === 'body') {
    const isTooLong = rows.length > EMAIL_BODY_ROW_LIMIT;
    const lastRow = rows[rows.length - 1];
    const bodyRows = isTooLong
      ? [...rows.slice(0, EMAIL_BODY_ROW_LIMIT), ...(lastRow.__isGrandTotal ? [lastRow] : [])]
      : rows;
    let html = renderEmailBodyHtml(exportDefinition, bodyRows, {
      highlightColumnKey: reportConfig.HighlightColumnKey,
      highlightThreshold: reportConfig.HighlightThreshold,
      bodyColumnKeys: reportConfig.BodyColumnKeysJson ? JSON.parse(reportConfig.BodyColumnKeysJson) : null
    });
    if (!isTooLong) return { title: displayTitle, rowCount: rows.length, html };
    html = `<p style="font-family:Arial,sans-serif;color:#C00000;">Nội dung thư chỉ hiện ${EMAIL_BODY_ROW_LIMIT.toLocaleString('vi-VN')} dòng đầu. File Excel đính kèm có đủ ${rows.length.toLocaleString('vi-VN')} dòng.</p>${html}`;
    const attachment = { filename: `${heading.fileTitle}.xlsx`, content: await exportExcel(exportDefinition, rows) };
    return { title: displayTitle, rowCount: rows.length, html, attachment };
  }

  // Quá lớn để dựng PDF thì gửi Excel, còn hơn không gửi được thư.
  const tooBigForPdf = schedule.ExportFormat === 'pdf' && rows.length > PDF_ROW_LIMIT;
  const format = schedule.ExportFormat === 'pdf' && !tooBigForPdf ? 'pdf' : 'excel';
  const buffer = format === 'pdf' ? await exportPdf(exportDefinition, rows) : await exportExcel(exportDefinition, rows);
  const filename = `${heading.fileTitle}.${format === 'pdf' ? 'pdf' : 'xlsx'}`;
  const note = tooBigForPdf ? `, gửi Excel vì quá ${PDF_ROW_LIMIT.toLocaleString('vi-VN')} dòng, không dựng PDF được` : '';
  return { title: displayTitle, rowCount: rows.length, attachment: { filename, content: buffer }, note };
}

// Phần LÕI: chạy TOÀN BỘ báo cáo của lịch (bản 11.1, có thể NHIỀU báo cáo
// — xem app.ReportEmailScheduleReports) + gửi GỘP vào CÙNG 1 email, KHÔNG tự
// ghi kết quả vào DB/log — việc đó do người gọi quyết định (chạy tự động
// ghi cả giờ gửi lẫn lịch, "Gửi ngay" chỉ ghi lịch — xem 2 hàm gọi bên dưới).
async function runSchedule(schedule) {
  const reportConfigs = await loadScheduleReports(schedule.ScheduleId);
  if (!reportConfigs.length) throw new Error(`Lịch "${schedule.Name}" chưa chọn báo cáo nào`);
  const recipients = await activeRecipients(schedule.Recipients);

  const results = [];
  for (const reportConfig of reportConfigs) {
    results.push(await runOneReport(reportConfig, schedule));
  }

  const titles = results.map(r => r.title);

  // Subject rỗng -> dùng mẫu mặc định như trước khi có tính năng này (tương
  // thích ngược với lịch cũ chưa từng điền Subject) — 1 báo cáo thì dùng
  // ĐÚNG tên báo cáo đó (y hệt trước bản 11.1), nhiều báo cáo thì nối tên
  // (ngắn gọn, ≤3 báo cáo) hoặc đếm số lượng (nhiều hơn, tránh Subject quá
  // dài). Subject tự điền được phép chèn "{ngay}" -> ngày gửi thật.
  // timeZone: 'Asia/Ho_Chi_Minh' BẮT BUỘC — không truyền, toLocaleDateString()
  // chạy theo múi giờ hệ điều hành máy chủ (production thường đặt UTC), có
  // thể hiện SAI NGÀY GỬI thật trong khoảng 00:00-06:59 giờ Việt Nam (xem
  // lib/compositeReportRunner.js:vietnamTodayISO() — cùng lớp lỗi, bản 8.26).
  const today = new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const defaultReportLabel = titles.length <= 3 ? titles.join(', ') : `${titles.length} báo cáo`;
  const subjectTemplate = schedule.Subject || `[HCRC] ${defaultReportLabel} — {ngay}`;
  const subject = subjectTemplate.replace(/\{ngay\}/g, today);
  const summaryText = results.map(r => `"${r.title}" (${r.rowCount} dòng${r.note || ''})`).join(', ');

  if (schedule.DeliveryMode === 'body') {
    await sendMail({
      to: recipients.join(','),
      subject,
      text: `${summaryText} — gửi tự động theo lịch "${schedule.Name}". Xem chi tiết trong nội dung email (yêu cầu client hỗ trợ HTML).`,
      html: results.map(r => r.html).join('<div style="height:24px;"></div>'),
      attachments: results.map(r => r.attachment).filter(Boolean)
    });
  } else {
    await sendMail({
      to: recipients.join(','),
      subject,
      text: `${summaryText} — gửi tự động theo lịch "${schedule.Name}".`,
      attachments: results.map(r => r.attachment)
    });
  }

  return { title: titles.join(', '), recipients, rowCount: results.reduce((sum, r) => sum + r.rowCount, 0) };
}

function alreadyRunningError(name) {
  return Object.assign(
    new Error(`Lịch "${name}" đang gửi dở từ lượt trước — đợi xong rồi thử lại`),
    { isAlreadyRunning: true }
  );
}

// Chạy TỰ ĐỘNG (cron trúng giờ) cho MỘT giờ gửi cụ thể — cập nhật kết quả cho
// CẢ giờ gửi đó (app.ReportEmailScheduleTimes) LẪN lịch cha (LastRunAt gộp,
// xem chú thích cột trong rp-db/schema.sql).
// Đọc lại giờ gửi ngay lúc chạy: cấu hình có thể đã sửa ở tiến trình khác, bản trong bộ nhớ là lúc nạp lịch.
async function loadCurrentOccurrence(timeId) {
  return (await loadActiveOccurrences()).find(o => o.TimeId === timeId) || null;
}

async function runRegisteredOccurrence(timeId, cronExpression) {
  const occurrence = await loadCurrentOccurrence(timeId);
  if (!occurrence || occurrence.CronExpression !== cronExpression) return; // đã tắt, xoá hoặc đổi giờ
  await runOccurrenceGuarded(occurrence);
}

async function runOccurrenceGuarded(occurrence) {
  if (runningSchedules.has(occurrence.ScheduleId)) throw alreadyRunningError(occurrence.Name);
  runningSchedules.add(occurrence.ScheduleId);
  try {
    const info = await runSchedule(occurrence);
    await updateTimeRunResult(occurrence.TimeId, 'SUCCESS', null);
    await updateScheduleRunResult(occurrence.ScheduleId, 'SUCCESS', null);
    await logAction(SYSTEM_REQ, {
      module: 'Lịch gửi email báo cáo',
      actionType: 'GUI_TU_DONG',
      targetObject: String(occurrence.ScheduleId),
      description: `Gửi "${info.title}" (lịch "${occurrence.Name}", giờ gửi #${occurrence.TimeId}) tới ${info.recipients.join(', ')} — ${info.rowCount} dòng`
    });
  } catch (err) {
    await updateTimeRunResult(occurrence.TimeId, 'FAILED', err.message);
    await updateScheduleRunResult(occurrence.ScheduleId, 'FAILED', err.message);
    await logAction(SYSTEM_REQ, {
      module: 'Lịch gửi email báo cáo',
      actionType: 'GUI_TU_DONG',
      targetObject: String(occurrence.ScheduleId),
      description: `Lỗi gửi lịch "${occurrence.Name}" (#${occurrence.ScheduleId}, giờ gửi #${occurrence.TimeId}): ${err.message}`,
      status: 'FAILED'
    });
    if (err instanceof OwnerLockedError) await stopForLockedOwner('app.ReportEmailSchedules', occurrence.ScheduleId, `lịch gửi email "${occurrence.Name}"`, err.message);
    throw err;
  } finally {
    runningSchedules.delete(occurrence.ScheduleId);
  }
}

function registerOccurrence(occurrence) {
  if (!cron.validate(occurrence.CronExpression)) {
    console.error(`⛔ Giờ gửi không hợp lệ cho [${occurrence.Name} — giờ #${occurrence.TimeId}]: "${occurrence.CronExpression}"`);
    return;
  }
  // timezone: 'Asia/Ho_Chi_Minh' BẮT BUỘC — không truyền, node-cron chạy
  // theo timezone của TIẾN TRÌNH (server production thường đặt UTC), trong
  // khi "Giờ gửi" admin nhập ở rp-user luôn hiểu là giờ Việt Nam. Thiếu dòng
  // này, server chạy ở UTC sẽ gửi email lệch 7 tiếng so với giờ admin chọn.
  const task = cron.schedule(occurrence.CronExpression, () => {
    runRegisteredOccurrence(occurrence.TimeId, occurrence.CronExpression).catch(err => {
      if (err.isAlreadyRunning) console.warn(`⏭  ${err.message}`);
      else console.error(`⛔ Lỗi gửi lịch email báo cáo #${occurrence.ScheduleId} (giờ #${occurrence.TimeId}):`, err.message);
    });
  }, { timezone: 'Asia/Ho_Chi_Minh' });
  scheduledTasks.set(occurrence.TimeId, { task, cronExpression: occurrence.CronExpression, scheduleId: occurrence.ScheduleId });
  console.log(`⏱  [Lịch email #${occurrence.ScheduleId} — ${occurrence.Name}, giờ #${occurrence.TimeId}] lịch chạy: ${occurrence.CronExpression}`);
}

function unregisterOccurrence(timeId) {
  const entry = scheduledTasks.get(timeId);
  if (!entry) return;
  entry.task.stop();
  scheduledTasks.delete(timeId);
}

async function refresh() {
  const occurrences = await loadActiveOccurrences();
  const activeTimeIds = new Set(occurrences.map(o => o.TimeId));

  for (const timeId of scheduledTasks.keys()) {
    if (!activeTimeIds.has(timeId)) unregisterOccurrence(timeId);
  }

  for (const occurrence of occurrences) {
    const existing = scheduledTasks.get(occurrence.TimeId);
    if (!existing || existing.cronExpression !== occurrence.CronExpression) {
      unregisterOccurrence(occurrence.TimeId);
      registerOccurrence(occurrence);
    }
  }
}

// CHỈ instance leader (xem lib/clusterLeader.js) mới thật sự đăng ký/huỷ
// cron — gọi từ route ngay sau khi admin sửa lịch (không chờ chu kỳ 60
// giây), có thể chạy trên BẤT KỲ worker nào (nginx round-robin). Nếu 1
// worker KHÔNG PHẢI leader tự đăng ký cron riêng cho đúng lịch đó, lịch đó
// sẽ có 2 cron task độc lập (của leader + của worker này) cùng tồn tại ->
// gửi trùng email khi tới giờ. Worker không phải leader bỏ qua — refresh()
// định kỳ của leader (60s) tự nạp lại đúng thay đổi, chỉ chậm hơn tối đa 60s
// so với trước khi có cluster.
async function rescheduleJob(scheduleId) {
  if (!isSchedulerLeader()) return;
  for (const [timeId, entry] of scheduledTasks) {
    if (entry.scheduleId === scheduleId) unregisterOccurrence(timeId);
  }
  const schedule = await loadSchedule(scheduleId);
  if (!schedule || !schedule.IsActive) return;
  const occurrences = await loadOccurrencesForSchedule(scheduleId);
  for (const occurrence of occurrences) registerOccurrence(occurrence);
}

// "Gửi ngay" — dùng thẳng cấu hình chung của lịch (không đi qua giờ gửi cụ
// thể nào), nên chỉ cập nhật LastRunAt/LastStatus/LastError của
// app.ReportEmailSchedules, không đụng app.ReportEmailScheduleTimes.
async function runNow(scheduleId) {
  const schedule = await loadSchedule(scheduleId);
  if (!schedule) throw new Error('Không tìm thấy lịch gửi');
  if (runningSchedules.has(scheduleId)) throw alreadyRunningError(schedule.Name);
  runningSchedules.add(scheduleId);
  try {
    await runSchedule(schedule);
    await updateScheduleRunResult(scheduleId, 'SUCCESS', null);
  } catch (err) {
    await updateScheduleRunResult(scheduleId, 'FAILED', err.message);
    throw err;
  } finally {
    runningSchedules.delete(scheduleId);
  }
}

// CHỈ instance leader chạy vòng lặp đăng ký/nạp lại cron — dưới PM2 cluster
// mode (nhiều worker CÙNG service), nếu MỌI worker đều tự start() độc lập,
// mỗi worker sẽ có bộ scheduledTasks/cron.schedule() RIÊNG cho CÙNG 1 danh
// sách lịch gửi -> tới giờ N worker cùng gửi, người nhận thấy N email trùng
// lặp. Xem lib/clusterLeader.js.
function start() {
  if (!isSchedulerLeader()) {
    console.log('ℹ️  [Lịch gửi email báo cáo] không phải instance leader (NODE_APP_INSTANCE khác "0") — bỏ qua, để leader phụ trách.');
    return;
  }
  refresh().catch(err => console.error('⛔ Lỗi nạp lịch gửi email báo cáo:', err.message));
  setInterval(
    () => refresh().catch(err => console.error('⛔ Lỗi nạp lại lịch gửi email báo cáo:', err.message)),
    REFRESH_INTERVAL_MS
  );
}

module.exports = { start, rescheduleJob, runNow };
