// lib/syncStateReset.js — Đặt lại mốc đồng bộ của 1 job để lượt kế tiếp đọc lại toàn bộ lịch sử (bản 16.1).
// Không cần khoá, đặt lại lúc nào cũng được, kể cả khi job đang chạy: giá trị mới LUÔN nhỏ hơn mốc đang có, nên lượt đang chạy (job Type='custom') thấy
// mốc bị lùi thì không ghi mốc của mình đè lên mà chạy lại từ đầu, xem jobs/runSync.js:advanceLastSyncedAt(). Mốc nằm trong CSDL nên khởi động lại ETL
// không mất yêu cầu.
const { sql } = require('../db');

const EPOCH = new Date('1970-01-01T00:00:00.000Z');

async function resetSyncState(pool, jobId) {
  await pool.request()
    .input('id', sql.Int, jobId)
    .input('epoch', sql.DateTime2, EPOCH)
    .query(`
      MERGE etl.SyncState WITH (HOLDLOCK) AS target
      USING (SELECT @id AS SyncJobId) AS src ON target.SyncJobId = src.SyncJobId
      WHEN MATCHED THEN UPDATE SET LastSyncedAt = CASE WHEN target.LastSyncedAt <= @epoch THEN DATEADD(SECOND, -1, target.LastSyncedAt) ELSE @epoch END,
        LastOffset = NULL, LastOffsetWindowStart = NULL
      WHEN NOT MATCHED THEN INSERT (SyncJobId, LastSyncedAt) VALUES (@id, DATEADD(SECOND, -1, @epoch));
    `);
}

module.exports = { resetSyncState };
