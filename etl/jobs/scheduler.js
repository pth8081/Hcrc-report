// jobs/scheduler.js — Đăng ký lịch chạy (node-cron) TỪ etl.SyncJobs, nạp lại
// mỗi 60 giây để phát hiện job mới/đổi lịch/bật-tắt — đổi cấu hình trên
// etl-admin/ có hiệu lực trong tối đa 1 phút, không cần khởi động lại tiến
// trình (xem tài liệu kiến trúc "Quản Trị ETL HCRC", mục 06).
// rescheduleJob(id) cho routes/admin/syncJobs.js gọi ngay sau khi tạo/sửa/
// xoá MỘT job — ép cập nhật đúng job đó, không chờ chu kỳ 60 giây.
const cron = require('node-cron');
const { sql, getPool } = require('../db');
const { runJobObject, LOCK_BUSY, RETRY_LATER, UNFINISHED_HISTORY_MS } = require('./runSync');
const { logWarn } = require('../lib/systemLog');
const { isSchedulerLeader } = require('../lib/clusterLeader');
const { dropStoppedJobTimes } = require('../lib/readTime');

const REFRESH_INTERVAL_MS = 60 * 1000;
const scheduledTasks = new Map(); // jobId -> { task, cronExpression }
// Job đang chạy dở — chặn lượt cron kế tiếp của CÙNG job chồng lên khi lượt
// trước chưa xong (vd job đọc bảng lớn từ nguồn chậm, chạy lâu hơn cả chu kỳ
// cron của chính nó). Không có bảo vệ này, 2 lượt chạy song song cùng job sẽ
// tranh chấp khoá khi MERGE vào cùng nhóm (SourceSystem, Domain, EntityCode)
// trong dwh.ReportFacts, và cùng cạnh tranh chung 1 pool ghi (DWH_POOL_MAX).
const runningJobs = new Set(); // jobId

// Bản 8.87 (theo yêu cầu người dùng, sau sự cố thật): job "(TV)" của 34
// siêu thị (68 job — Doanh thu + Giao dịch mỗi siêu thị, xem
// scripts/seedThanhVienLiveSync.js:LIVE_CRON) đều chạy CHUNG lịch mỗi 2
// phút (`*/2 * * * *`) — node-cron gọi CẢ 68 callback GẦN NHƯ ĐỒNG THỜI
// mỗi lần tới giờ. Mỗi job cần vài round-trip tới CSDL etl CHUNG (pool
// 'ADMIN', mặc định tối đa 5 connection — xem db.js ADMIN_POOL_MAX) để
// xin khoá sp_getapplock/đọc-ghi mốc đồng bộ/ghi log — 68 job tranh 5
// connection khiến nhiều job phải CHỜ QUÁ LÂU trong hàng đợi riêng của
// pool 'ADMIN' và bị CHÍNH thư viện pool báo lỗi "operation timed out for
// an unknown reason" — side thông điệp GIỐNG HỆT lỗi mạng tới nguồn dữ
// liệu (xem jobs/runSync.js:isTransientNetworkError) nhưng đây là tranh
// chấp ở pool 'ADMIN' DÙNG CHUNG, KHÔNG phải lỗi mạng tới riêng 1 chi
// nhánh — bản 8.86 (rút ngắn/thử lại requestTimeout PER NGUỒN) không sửa
// được trường hợp này, cần CHẶN BỚT SỐ JOB CHẠY ĐỒNG THỜI ngay từ gốc.
//
// Giới hạn còn tối đa MAX_CONCURRENT_JOBS job THỰC SỰ đang chạy cùng lúc
// (mặc định 4 — CHỦ Ý thấp hơn ADMIN_POOL_MAX mặc định 5 ở db.js, chừa dư
// ít nhất 1 connection cho trang quản trị etl-admin/API vẫn dùng CHUNG
// pool 'ADMIN' trong lúc job đang chạy; chỉnh qua .env
// `ETL_MAX_CONCURRENT_JOBS`, nên tăng CÙNG LÚC với ADMIN_POOL_MAX nếu đổi)
// — job vượt quá KHÔNG bị bỏ qua (khác hẳn runningJobs Set ở trên, vốn bỏ
// qua HẲN lượt cron nếu CHÍNH job đó còn đang chạy dở) — chỉ XẾP HÀNG
// (FIFO) chờ tới lượt, thường chỉ vài giây vì mỗi job "(TV)" đọc delta
// nhỏ rất nhanh — xong thừa thời gian trước chu kỳ cron 2 phút kế tiếp.
// Dùng CHUNG cho cả job chạy theo lịch LẪN nút "Chạy thử" (route qua
// runJobIfNotAlreadyRunning — xem module.exports cuối file) — admin bấm
// "Chạy thử" lúc hệ thống đang bận chỉ chờ thêm vài giây, không tranh
// thêm connection ngoài dự tính.
const MAX_CONCURRENT_JOBS = parseInt(process.env.ETL_MAX_CONCURRENT_JOBS || '4', 10);
let runningSlotCount = 0;
const slotWaiters = [];

function acquireSlot() {
  if (runningSlotCount < MAX_CONCURRENT_JOBS) {
    runningSlotCount += 1;
    return Promise.resolve();
  }
  return new Promise(resolve => slotWaiters.push(resolve));
}

function releaseSlot() {
  const next = slotWaiters.shift();
  if (next) next();
  else runningSlotCount -= 1;
}

async function loadActiveJobs() {
  const pool = await getPool('ADMIN');
  const result = await pool.request().query('SELECT * FROM etl.SyncJobs WHERE IsActive = 1');
  return result.recordset;
}

async function loadJob(jobId) {
  const pool = await getPool('ADMIN');
  const result = await pool.request().input('id', sql.Int, jobId).query('SELECT * FROM etl.SyncJobs WHERE Id = @id');
  return result.recordset[0] || null;
}

// options.allowConnectRetry (bản 8.59, mặc định true — xem jobs/runSync.js)
// — truyền false từ routes/admin/syncJobs.js (nút "Chạy thử") để giữ đúng
// hành vi thử 1 lần/báo lỗi ngay, không bắt admin chờ tới 10 phút retry khi
// đang đứng chờ kết quả trên trình duyệt.
// ChunkWindowDays (bản mới, xem etl-db/schema.sql + jobs/runSync.js) — job
// "Lịch sử" đang bắt kịp lịch sử nhiều năm có thể cần NHIỀU lượt gọi
// runJobObject() liên tiếp (mỗi lượt xử lý ĐÚNG 1 "chunk", trả về `hasMore`
// khi còn chunk tiếp theo — xem jobs/runSync.js:runJobObject()). LẶP Ở ĐÂY
// (không phải TRONG runJobObject()) — SỬA theo review phát hiện: lặp bên
// trong runJobObject() sẽ giữ liên tục 1 slot (acquireSlot()) suốt toàn bộ
// quá trình bắt kịp lịch sử (có thể hàng chục chunk, nhiều giờ), đúng vấn
// đề MAX_CONCURRENT_JOBS được tạo ra để tránh (xem chú thích đầu file),
// chỉ đổi hình thức. Lặp ở TẦNG NÀY để MỖI chunk tự xin/nhả slot RIÊNG —
// job khác (vd 68 job "(TV)" mỗi 2 phút) vẫn có cơ hội chạy giữa các
// chunk, không bị 1 job "Lịch sử" chiếm hết slot nhiều giờ. Job KHÔNG dùng
// ChunkWindowDays chỉ lặp ĐÚNG 1 lần (hasMore luôn false) — KHÔNG đổi
// hành vi cũ.
//
// Job custom (bản 16.1, "Truy xuất hàng hoá"): job Live và job Lịch sử dùng chung 1 khoá. Đang lấy lịch sử giữa chừng mà job kia chen vào thì CHỜ rồi chạy tiếp
// đoạn sau, không bỏ dở, kể cả khi 2 job cùng nổ lúc 3 giờ sáng. `waitForLock` (lúc vừa thêm mã hàng mới): chờ cả lượt đang chạy dở của chính job này.
const LOCK_WAIT_MS = Number(process.env.ETL_LOCK_WAIT_MS) || 30 * 1000;
const LOCK_WAIT_MAX_TRIES = 240; // 2 giờ
// Lỗi mạng lúc đang lấy bill cũ dở dang (bản 16.5, chỉ job custom): chờ rồi chạy tiếp từ đoạn đang dở. Chạy được 1 đoạn thì đếm lại từ đầu; hết số lần thì chờ lịch kế tiếp.
const RETRY_WAIT_MS = Number(process.env.ETL_RETRY_WAIT_MS) || 5 * 60 * 1000;
const RETRY_MAX_TRIES = 6;
// Khởi động lại ETL lúc đang lấy bill cũ: chạy tiếp sau chừng này, không chờ tới 3 giờ sáng.
const RESUME_AFTER_START_MS = 2 * 60 * 1000;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function runJobIfNotAlreadyRunning(job, { waitForLock = false, ...options } = {}) {
  for (let tries = 0; waitForLock && runningJobs.has(job.Id) && tries < LOCK_WAIT_MAX_TRIES; tries++) await sleep(LOCK_WAIT_MS);
  if (runningJobs.has(job.Id)) {
    console.warn(`⏭  [${job.Name}] bỏ qua lượt chạy này — lượt trước chưa xong (chạy lâu hơn chu kỳ cron)`);
    return;
  }
  runningJobs.add(job.Id);
  try {
    const canWait = job.Type === 'custom';
    let tries = 0, failures = 0;
    for (;;) {
      await acquireSlot();
      let hasMore;
      try {
        hasMore = await runJobObject(job, options);
      } finally {
        releaseSlot();
      }
      if (hasMore === LOCK_BUSY) {
        if (!canWait || ++tries > LOCK_WAIT_MAX_TRIES) break;
        await sleep(LOCK_WAIT_MS);
        continue;
      }
      if (hasMore === RETRY_LATER) {
        if (++failures > RETRY_MAX_TRIES) break;
        logWarn(`⏳ [${job.Name}] Đang lấy bill cũ thì gặp lỗi, sẽ tự chạy tiếp sau ${Math.round(RETRY_WAIT_MS / 60000)} phút (lần ${failures}/${RETRY_MAX_TRIES})`);
        await sleep(RETRY_WAIT_MS);
        const latest = await loadJob(job.Id);
        if (!latest || !latest.IsActive) break; // admin đã tắt hoặc xoá job trong lúc chờ
        continue;
      }
      if (!hasMore) break;
      tries = 0;
      failures = 0;
    }
  } finally {
    runningJobs.delete(job.Id);
  }
}

function registerJob(job) {
  if (!cron.validate(job.CronExpression)) {
    console.error(`⛔ Lịch chạy không hợp lệ cho [${job.Name}]: "${job.CronExpression}"`);
    return;
  }
  // timezone: 'Asia/Ho_Chi_Minh' BẮT BUỘC — không truyền, node-cron chạy
  // theo timezone của TIẾN TRÌNH (server production thường đặt UTC), lệch
  // giờ so với lịch admin cấu hình (vd "chạy lúc 2h sáng" ngoài giờ cao
  // điểm — chạy sai giờ mất hết ý nghĩa).
  const task = cron.schedule(job.CronExpression, () => {
    runJobIfNotAlreadyRunning(job).catch(err => console.error(`⛔ Lỗi chạy job [${job.Name}]:`, err.message));
  }, { timezone: 'Asia/Ho_Chi_Minh' });
  scheduledTasks.set(job.Id, { task, cronExpression: job.CronExpression });
  console.log(`⏱  [${job.Name}] lịch chạy: ${job.CronExpression}`);
}

function unregisterJob(jobId) {
  const entry = scheduledTasks.get(jobId);
  if (!entry) return;
  entry.task.stop();
  scheduledTasks.delete(jobId);
}

async function refresh() {
  const activeJobs = await loadActiveJobs();
  const activeIds = new Set(activeJobs.map(j => j.Id));

  for (const jobId of scheduledTasks.keys()) {
    if (!activeIds.has(jobId)) unregisterJob(jobId);
  }

  for (const job of activeJobs) {
    const existing = scheduledTasks.get(job.Id);
    if (!existing || existing.cronExpression !== job.CronExpression) {
      unregisterJob(job.Id);
      registerJob(job);
    }
  }
  await getPool('DWH').then(pool => dropStoppedJobTimes(pool, [...activeIds]))
    .catch(err => console.warn(`⚠️  Không dọn được giờ cập nhật của job đã tắt: ${err.message}`));
}

// CHỈ instance leader thật sự đăng ký/huỷ cron (xem lib/clusterLeader.js) —
// đúng dữ liệu ghi vào dwh.ReportFacts ĐÃ được bảo vệ ở mọi trường hợp bởi
// sp_getapplock cấp CSDL trong jobs/runSync.js (không phụ thuộc worker nào
// gọi), nên đây KHÔNG phải sửa lỗi đúng-sai mà là tránh LÃNG PHÍ: không có
// gate này, N worker cùng đăng ký cron cho CÙNG job, tới giờ N worker cùng
// tranh sp_getapplock — chỉ 1 thắng, N-1 còn lại tốn round-trip CSDL +
// rollback + log "bỏ qua" mỗi lượt, vô ích. Worker không phải leader bỏ
// qua — refresh() định kỳ của leader tự nạp lại trong tối đa 60s.
async function rescheduleJob(jobId) {
  if (!isSchedulerLeader()) return;
  const job = await loadJob(jobId);
  unregisterJob(jobId);
  if (job && job.IsActive) registerJob(job);
}

// Job custom đang lấy bill cũ dở dang: còn ngày chưa lùi tới (LastOffsetWindowStart), hoặc mốc vừa được đặt lại mà chưa chạy đoạn nào.
async function resumeUnfinishedCustomJobs() {
  const pool = await getPool('ADMIN');
  const result = await pool.request().input('stale', sql.DateTime2, new Date(Date.now() - UNFINISHED_HISTORY_MS)).query(`
    SELECT j.* FROM etl.SyncJobs j JOIN etl.SyncState s ON s.SyncJobId = j.Id
    WHERE j.IsActive = 1 AND j.Type = 'custom' AND (s.LastOffsetWindowStart IS NOT NULL OR s.LastSyncedAt < @stale)
  `);
  await Promise.all(result.recordset.map(job => runJobIfNotAlreadyRunning(job)));
}

// CHỈ instance leader chạy vòng lặp đăng ký/nạp lại cron (xem chú thích
// rescheduleJob() ở trên).
function start() {
  if (!isSchedulerLeader()) {
    console.log('ℹ️  [Lịch ETL] không phải instance leader (NODE_APP_INSTANCE khác "0") — bỏ qua, để leader phụ trách.');
    return;
  }
  refresh().catch(err => console.error('⛔ Lỗi nạp lịch ETL:', err.message));
  setInterval(
    () => refresh().catch(err => console.error('⛔ Lỗi nạp lại lịch ETL:', err.message)),
    REFRESH_INTERVAL_MS
  );
  setTimeout(
    () => resumeUnfinishedCustomJobs().catch(err => console.error('⛔ Lỗi chạy tiếp job đang lấy bill cũ dở dang:', err.message)),
    RESUME_AFTER_START_MS
  );
}

// runJobIfNotAlreadyRunning xuất thêm để routes/admin/syncJobs.js (nút "Chạy
// thử") DÙNG CHUNG cơ chế chống chồng lấn thay vì tự gọi thẳng runJobObject —
// bấm "Chạy thử" trong lúc đúng job đó đang tự động chạy theo lịch cũng
// phải bị chặn, không chỉ 2 lượt cron chồng nhau.
module.exports = { start, rescheduleJob, runJobIfNotAlreadyRunning, resumeUnfinishedCustomJobs };
