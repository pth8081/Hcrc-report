// Lịch sử job bảo trì index HCRC_DWH (jobs/dwhIndexMaintenance.js) cho trang
// "Bảo trì DWH". Ghi lịch sử là việc phụ: lỗi ở đây chỉ cảnh báo ra console, KHÔNG
// BAO GIỜ làm dừng việc bảo trì.
const { sql, getPool } = require('../db');

// Khoá cấp CSDL (sp_getapplock trên HCRC_DWH), kết nối bảo trì giữ suốt lượt chạy.
// ETL chạy nhiều tiến trình nên biến trong bộ nhớ không đủ chặn 2 lượt chồng nhau.
const LOCK_RESOURCE = 'HCRC_DwhMaintenance';
const INTERRUPTED_MESSAGE = 'Bị ngắt giữa chừng (service ETL khởi động lại hoặc mất kết nối). Lượt sau tự xử lý lại phần còn thiếu.';
const RUNS_SHOWN = 60;

const stripBrackets = name => name.replace(/[[\]]/g, '');

// Dịch 1 dòng tiến độ của deploy/bao-tri-index-data-warehouse.sql:
//   { step } — bắt đầu xử lý 1 index/bảng; { stepError } — dòng vừa rồi bị lỗi;
//   { phaseEnd } — hết bước đang chạy; null — dòng khác, bỏ qua.
function parseMessage(text) {
  const index = text.match(/ — (REORGANIZE|REBUILD) (\[.+\]) \(phân mảnh ([\d.]+)%, (\d+) trang/);
  if (index) return { step: { type: index[1], objectName: stripBrackets(index[2]), fragmentation: Number(index[3]), pageCount: Number(index[4]) } };
  const stats = text.match(/ — UPDATE STATISTICS (\[.+\])\s*$/);
  if (stats) return { step: { type: 'STATISTICS', objectName: stripBrackets(stats[1]), fragmentation: null, pageCount: null } };
  const error = text.match(/!! LỖI khi [^:]*: ([\s\S]*)/);
  if (error) return { stepError: error[1] };
  if (/ — (Cập nhật lại thống kê|HOÀN TẤT)/.test(text)) return { phaseEnd: true };
  return null;
}

// Ghi lịch sử cho 1 lượt chạy. Các lệnh ghi xếp hàng tuần tự, finish() chờ ghi hết.
function createRunRecorder(triggeredBy) {
  const startedAt = new Date();
  let runId = null;
  let current = null; // bước đang chạy: { id }
  let queue = Promise.resolve();

  const enqueue = work => {
    queue = queue.then(work).catch(err => {
      console.warn(`⚠️  [bao-tri-index] Không ghi được lịch sử bảo trì (đã chạy etl-db/schema.sql bản 14.60 chưa?): ${err.message}`);
    });
    return queue;
  };

  async function insertRun(status) {
    const pool = await getPool('ADMIN');
    const result = await pool.request()
      .input('triggeredBy', sql.NVarChar(50), triggeredBy)
      .input('status', sql.VarChar(10), status)
      .input('startedAt', sql.DateTime2, startedAt)
      .query(`INSERT INTO etl.DwhMaintenanceRuns (TriggeredBy, Status, StartedAt)
              OUTPUT INSERTED.Id VALUES (@triggeredBy, @status, @startedAt)`);
    runId = result.recordset[0].Id;
  }

  function closeCurrentStep(at) {
    if (!current) return;
    const step = current;
    current = null;
    enqueue(async () => {
      if (!step.id) return;
      const pool = await getPool('ADMIN');
      await pool.request()
        .input('id', sql.BigInt, step.id)
        .input('finishedAt', sql.DateTime2, at)
        .input('error', sql.NVarChar(1000), step.error ? step.error.slice(0, 1000) : null)
        .query('UPDATE etl.DwhMaintenanceSteps SET FinishedAt = @finishedAt, ErrorMessage = @error WHERE Id = @id');
    });
  }

  return {
    triggeredBy,

    // Gọi khi ĐÃ giữ khoá: dòng nào còn RUNNING chắc chắn là lượt cũ bị ngắt.
    start: () => enqueue(async () => {
      await markInterruptedRuns();
      await insertRun('RUNNING');
    }),

    onMessage(text) {
      const parsed = parseMessage(text);
      if (!parsed) return;
      const at = new Date();
      if (parsed.stepError !== undefined) {
        if (current) current.error = parsed.stepError;
        return;
      }
      closeCurrentStep(at);
      if (!parsed.step) return;
      const step = { id: null };
      current = step;
      enqueue(async () => {
        if (!runId) return;
        const pool = await getPool('ADMIN');
        const result = await pool.request()
          .input('runId', sql.Int, runId)
          .input('type', sql.VarChar(12), parsed.step.type)
          .input('objectName', sql.NVarChar(400), parsed.step.objectName)
          .input('fragmentation', sql.Decimal(5, 1), parsed.step.fragmentation)
          .input('pageCount', sql.BigInt, parsed.step.pageCount)
          .input('startedAt', sql.DateTime2, at)
          .query(`INSERT INTO etl.DwhMaintenanceSteps (RunId, StepType, ObjectName, Fragmentation, PageCount, StartedAt)
                  OUTPUT INSERTED.Id VALUES (@runId, @type, @objectName, @fragmentation, @pageCount, @startedAt)`);
        step.id = result.recordset[0].Id;
      });
    },

    // Lỗi trước khi start() (vd sai mật khẩu login bảo trì) vẫn ghi 1 lượt FAILED.
    finish(status, errorMessage = null) {
      const at = new Date();
      if (status === 'FAILED' && current && !current.error) current.error = 'Chưa xong — lượt chạy bị dừng ở đây.';
      closeCurrentStep(at);
      return enqueue(async () => {
        if (!runId) await insertRun(status);
        const pool = await getPool('ADMIN');
        await pool.request()
          .input('id', sql.Int, runId)
          .input('status', sql.VarChar(10), status)
          .input('error', sql.NVarChar(1000), errorMessage ? String(errorMessage).slice(0, 1000) : null)
          .input('finishedAt', sql.DateTime2, at)
          .query('UPDATE etl.DwhMaintenanceRuns SET Status = @status, ErrorMessage = @error, FinishedAt = @finishedAt WHERE Id = @id');
      });
    }
  };
}

// maxId: chỉ đánh dấu lượt đã thấy, không đụng lượt mới vừa bắt đầu ngay sau đó.
async function markInterruptedRuns(maxId = null) {
  const pool = await getPool('ADMIN');
  await pool.request()
    .input('message', sql.NVarChar(1000), INTERRUPTED_MESSAGE)
    .input('maxId', sql.Int, maxId)
    .query(`UPDATE etl.DwhMaintenanceRuns SET Status = 'FAILED', ErrorMessage = @message
            WHERE Status = 'RUNNING' AND (@maxId IS NULL OR Id <= @maxId)`);
}

async function isLockFree() {
  const pool = await getPool('DWH');
  const result = await pool.request()
    .input('resource', sql.NVarChar(255), LOCK_RESOURCE)
    .query("SELECT APPLOCK_TEST('public', @resource, 'Exclusive', 'Session') AS IsFree");
  return result.recordset[0].IsFree === 1;
}

async function loadRuns() {
  const pool = await getPool('ADMIN');
  const query = () => pool.request().input('top', sql.Int, RUNS_SHOWN).query(`
    SELECT TOP (@top) r.Id AS id, r.TriggeredBy AS triggeredBy, r.Status AS status, r.ErrorMessage AS errorMessage,
           r.StartedAt AS startedAt, r.FinishedAt AS finishedAt,
           s.IndexCount AS indexCount, s.StatisticsCount AS statisticsCount, s.ErrorCount AS errorCount
    FROM etl.DwhMaintenanceRuns r
    OUTER APPLY (
      SELECT COUNT(CASE WHEN StepType <> 'STATISTICS' THEN 1 END) AS IndexCount,
             COUNT(CASE WHEN StepType = 'STATISTICS' THEN 1 END) AS StatisticsCount,
             COUNT(ErrorMessage) AS ErrorCount
      FROM etl.DwhMaintenanceSteps WHERE RunId = r.Id
    ) s
    ORDER BY r.StartedAt DESC, r.Id DESC
  `);
  let runs = (await query()).recordset;
  // Service chết giữa chừng thì dòng RUNNING không ai cập nhật — khoá đã nhả là biết.
  const runningIds = runs.filter(r => r.status === 'RUNNING').map(r => r.id);
  if (runningIds.length) {
    try {
      if (await isLockFree()) {
        await markInterruptedRuns(Math.max(...runningIds));
        runs = (await query()).recordset;
      }
    } catch (err) {
      console.warn(`⚠️  [bao-tri-index] Không kiểm tra được khoá bảo trì: ${err.message}`);
    }
  }
  return runs;
}

async function loadSteps(runId) {
  const pool = await getPool('ADMIN');
  const result = await pool.request().input('runId', sql.Int, runId).query(`
    SELECT Id AS id, StepType AS type, ObjectName AS objectName, Fragmentation AS fragmentation, PageCount AS pageCount,
           ErrorMessage AS errorMessage, StartedAt AS startedAt, FinishedAt AS finishedAt
    FROM etl.DwhMaintenanceSteps WHERE RunId = @runId ORDER BY Id
  `);
  return result.recordset;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const MISSED_GRACE_MS = 10 * 60 * 1000;

// Lịch dạng "phút giờ * * *" (giờ VN) -> lượt gần nhất đáng lẽ đã chạy + lượt kế tiếp.
// Lịch dạng khác -> null, trang hiện nguyên biểu thức cron.
function describeDailySchedule(cronExpression, now = Date.now()) {
  const match = cronExpression.trim().match(/^(\d{1,2}) (\d{1,2}) \* \* \*$/);
  if (!match) return null;
  const vnMidnight = Math.floor((now + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;
  const today = vnMidnight + (Number(match[2]) * 60 + Number(match[1])) * 60 * 1000;
  const next = today > now ? today : today + DAY_MS;
  return { previousRunAt: new Date(next - DAY_MS), nextRunAt: new Date(next) };
}

// Từ giờ hẹn gần nhất tới nay không có lượt nào (service tắt lúc đó) -> trả giờ đáng lẽ
// chạy. Đã bấm "Chạy ngay" bù thì hết báo. Chưa từng có lượt tự động nào (mới cài) thì
// chưa kết luận được.
function findMissedRun(runs, schedule, now = Date.now()) {
  if (!schedule || now - schedule.previousRunAt < MISSED_GRACE_MS) return null;
  if (!runs.some(r => !r.triggeredBy)) return null;
  const latest = Math.max(...runs.map(r => (r.status === 'RUNNING' ? now : new Date(r.finishedAt || r.startedAt).getTime())));
  return latest < schedule.previousRunAt.getTime() - 60 * 1000 ? schedule.previousRunAt : null;
}

module.exports = { LOCK_RESOURCE, parseMessage, createRunRecorder, loadRuns, loadSteps, describeDailySchedule, findMissedRun };
