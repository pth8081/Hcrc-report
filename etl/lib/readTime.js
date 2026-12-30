// lib/readTime.js — Giờ đọc nguồn gần nhất của từng job (bản 16.7), để báo cáo ghi "Số liệu cập nhật đến ...".
//
// Mỗi job 1 dòng trong dwh.ReportFacts: Domain = READ_TIME_DOMAIN, EntityCode = bộ dữ liệu job ghi vào, SourceSystem = job. Giờ ghi là giờ BẮT
// ĐẦU đọc: thay đổi trên DSMART sau giờ này có thể chưa có trong báo cáo. Nơi đọc: rp-server/lib/dataFreshness.js, đổi tên thì sửa cả 2.
const { sql } = require('../db');
const { getConnection } = require('./dataSourcePool');
const { upsertReportFacts } = require('./upsert');

const READ_TIME_DOMAIN = 'gio_doc_nguon';
const FIXED_DATE = new Date('2000-01-01T00:00:00Z'); // 1 dòng mỗi job, ghi đè tại chỗ, không thêm dòng theo ngày

/** Job "Lịch sử" chỉ đọc các tháng đã chốt sổ, giờ chạy của job đó không nói lên số liệu mới tới đâu. */
async function readsClosedMonths(job, connection) {
  if (job.ExcludeCurrentMonth) return true;
  const conn = connection || (job.DataSourceId ? await getConnection(job.DataSourceId) : null);
  return !!conn && /_EOM$/i.test(String(conn.database || '').trim());
}

/** Gọi khi lượt chạy đã xong và đã đọc hết phần cần đọc. Ghi lỗi thì bỏ qua: số liệu đã đồng bộ đúng, không được báo cả lượt là hỏng. */
async function saveReadTime(dwhPool, job, connection, startedAt, onWarn) {
  try {
    if (!job.TargetDomain || await readsClosedMonths(job, connection)) return;
    await upsertReportFacts(dwhPool, [{
      sourceSystem: `job${job.Id}`, domain: READ_TIME_DOMAIN, entityCode: job.TargetDomain, eventDate: FIXED_DATE,
      dimensions: { docLuc: startedAt.toISOString(), nguon: job.DataSourceId || null }, measures: null
    }]);
  } catch (err) {
    onWarn(`Không ghi được giờ cập nhật để hiện trên báo cáo (số liệu vẫn đồng bộ đúng): ${err.message}`);
  }
}

/**
 * Bỏ giờ của job đã tắt hoặc đã xoá, để báo cáo không nhắc mãi job đó là chậm. Chỉ bỏ khi còn job khác đang chạy cho cùng bộ dữ liệu: tắt job duy
 * nhất thì giữ lại, vì số liệu dừng đúng ở giờ đó. Job còn bật mà lỗi thì luôn giữ.
 */
async function dropStoppedJobTimes(dwhPool, activeJobIds) {
  if (!activeJobIds.length) return;
  const active = activeJobIds.map(id => `'job${Number(id)}'`).join(', ');
  await dwhPool.request().input('domain', sql.VarChar(50), READ_TIME_DOMAIN).query(`
    DELETE f FROM dwh.ReportFacts f WHERE f.Domain = @domain AND f.SourceSystem NOT IN (${active})
      AND EXISTS (SELECT 1 FROM dwh.ReportFacts g WHERE g.Domain = @domain AND g.EntityCode = f.EntityCode AND g.SourceSystem IN (${active}))`);
}

module.exports = { READ_TIME_DOMAIN, saveReadTime, dropStoppedJobTimes };
