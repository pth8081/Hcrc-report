// jobs/pushCsPointSync.js — Job Type='push' ĐẦU TIÊN của hệ thống (bản
// mới, theo yêu cầu người dùng) — khác HẲN mọi job 'table'/'custom' khác
// (CHỈ đọc VÀO dwh.ReportFacts): job này ĐẨY DỮ LIỆU RA 1 CSDL BÊN NGOÀI —
// đồng bộ tổng điểm tích luỹ của khách hàng (nguồn DSMART16 - Live) sang
// bảng trung gian `Loyalty_SYNC.dbo.HCRC_CSPOINT` (máy chủ BRSERV-DBTG —
// đối tác CRM đọc bảng này). Xem đầy đủ bối cảnh, công thức đã CHỐT với
// người dùng/DBA, và hướng dẫn cấu hình ở
// "deploy/VIEW BRSERV-DBTG (Loyalty_SYNC)/Thiết lập đồng bộ Điểm khách hàng - Push (Loyalty_SYNC).md".
//
// INCREMENTAL theo CRD_INFO.LAST_DATE (ĐÚNG tinh thần watermark của mọi
// job khác trong hệ thống, xem etl/jobs/runSync.js:getLastSyncedAt()) —
// job này chạy mỗi 2 phút (CronExpression của job, xem seed script) nên
// CHỈ tính lại + đẩy đúng những CARD_ID có LAST_DATE mới hơn lần chạy
// trước — KHÔNG quét lại toàn bộ ~537.000 thẻ mỗi lượt (theo yêu cầu người
// dùng, tránh lặp lại đúng lớp sự cố tải nặng DSMART16_EOM đã gặp tuần
// này, lần này sẽ xảy ra mỗi 2 phút thay vì 1 lần nếu quét toàn bộ).
//
// GHI ĐÈ ĐÚNG 1 DÒNG/KHÁCH Ở ĐÍCH (xoá dòng cũ theo CUST_ID rồi ghi dòng
// mới, cả 2 trong CÙNG 1 batch SQL) — theo yêu cầu người dùng ("mình nghĩ
// update và delete sẽ hợp hơn"), KHÔNG dựa vào bên CRM tự gộp (dù ghi chú
// gốc trên bảng HCRC_CSPOINT nói "CRM sẽ chạy MERGE để đảm bảo 1 dòng duy
// nhất") — AN TOÀN HƠN, tránh bảng trung gian phình to vô hạn theo thời
// gian nếu bên đối tác có vấn đề gì đó không MERGE kịp.
//
// CÔNG THỨC ĐIỂM — SUM(RFN_AMT) GROUP BY CARD_ID trên dbo.CRD_INFO — DO
// NGƯỜI DÙNG/DBA QUYẾT ĐỊNH VÀ XÁC NHẬN TRỰC TIẾP (không phải suy luận từ
// tên cột của Claude — đã nêu nghi ngại RFN_AMT có thể chỉ là 1 chiều trừ,
// thiếu phần BUY_AMT/BEG_BAMT cộng, nhưng người dùng xác nhận đây là công
// thức ĐÃ CHỐT với DBA, không cần xác minh lại qua đối chiếu 1 thẻ cụ thể)
// — nếu sau này phát hiện SAI, CHỈ cần sửa đúng câu SELECT ở
// fetchChangedTotals() bên dưới, không ảnh hưởng phần còn lại (watermark/
// ghi đích).
const { sql } = require('../db');
const { getConnection } = require('../lib/dataSourcePool');

// fetchChangedCardIds — bước 1: tìm CÁC THẺ vừa có giao dịch điểm mới kể
// từ lần chạy trước (chỉ để BIẾT THẺ NÀO cần tính lại — KHÔNG dùng số liệu
// của chính các dòng này, vì 1 thẻ có thể có NHIỀU dòng CRD_INFO theo thời
// gian, cần CỘNG DỒN lại TOÀN BỘ ở bước 2 mới ra đúng tổng điểm).
async function fetchChangedCardIds(srcPool, lastSyncedAt) {
  const result = await srcPool.request()
    .input('since', sql.DateTime2, lastSyncedAt)
    .query(`
      SELECT RTRIM(CARD_ID) AS CardId, LAST_DATE
      FROM dbo.CRD_INFO
      WHERE LAST_DATE > @since AND RTRIM(CARD_ID) <> ''
    `);
  const cardIds = [...new Set(result.recordset.map(r => r.CardId))];
  let maxUpdatedAt = lastSyncedAt;
  for (const row of result.recordset) {
    if (row.LAST_DATE && row.LAST_DATE.getTime() > maxUpdatedAt.getTime()) maxUpdatedAt = row.LAST_DATE;
  }
  return { cardIds, maxUpdatedAt };
}

// fetchChangedTotals — bước 2: với ĐÚNG các CARD_ID ở bước 1, cộng dồn LẠI
// TOÀN BỘ lịch sử CRD_INFO của thẻ đó (không chỉ riêng dòng mới) để ra
// đúng tổng điểm hiện tại. MAX(CUST_ID) — "chọn 1" an toàn cho trường hợp
// hiếm 1 CARD_ID có nhiều dòng CUST_ID không nhất quán (xem bài học
// ROW_NUMBER() đã rút ra ở "Thiết lập VIEW Thẻ khách hàng (DSMART16 trung
// tâm).sql" bản 12.14 — CRD_INFO CÓ THỂ có dòng trùng/lệch) — CHƯA xử lý
// kỹ như VIEW đó (job này ưu tiên đơn giản/nhẹ cho tần suất 2 phút/lần),
// nếu phát hiện sai lệch thật cần đối chiếu lại đúng theo mẫu VIEW đó.
async function fetchChangedTotals(srcPool, cardIds) {
  if (!cardIds.length) return [];
  const request = srcPool.request();
  const placeholders = cardIds.map((id, i) => {
    request.input(`c${i}`, sql.Char(12), id);
    return `@c${i}`;
  });
  const result = await request.query(`
    SELECT RTRIM(CARD_ID) AS CardId, MAX(RTRIM(CUST_ID)) AS CustId, SUM(RFN_AMT) AS Point
    FROM dbo.CRD_INFO
    WHERE RTRIM(CARD_ID) IN (${placeholders.join(',')})
    GROUP BY RTRIM(CARD_ID)
  `);
  return result.recordset;
}

// pushToLoyaltySync — bước 3: GHI ĐÈ đúng 1 dòng/khách ở đích (xoá dòng cũ
// theo CUST_ID rồi ghi dòng mới) — tuần tự từng khách (KHÔNG Promise.all
// song song, tránh dồn tải lên pool đích trong trường hợp hiếm số khách
// thay đổi 1 lượt lớn bất thường) — khối lượng mỗi lượt (2 phút/lần) kỳ
// vọng nhỏ (vài chục/vài trăm khách), tuần tự là đủ nhanh, an toàn hơn.
async function pushToLoyaltySync(destPool, totals) {
  let pushed = 0;
  for (const row of totals) {
    const custId = row.CustId && row.CustId.trim();
    if (!custId) continue; // CRD_INFO thiếu CUST_ID cho thẻ này — bỏ qua, không đẩy dòng vô danh sang đối tác.
    await destPool.request()
      .input('custId', sql.Char(12), custId)
      .input('cardId', sql.Char(12), row.CardId)
      .input('point', sql.Numeric(18, 4), row.Point || 0)
      .query(`
        DELETE FROM dbo.HCRC_CSPOINT WHERE RTRIM(CUST_ID) = RTRIM(@custId);
        INSERT INTO dbo.HCRC_CSPOINT (CUST_ID, CARD_ID, POINT, EXPIRE_DATE, ACTION, LAST_UPDATE)
        VALUES (@custId, @cardId, @point, NULL, 'update', GETDATE());
      `);
    pushed += 1;
  }
  return pushed;
}

// runPushCsPointJob — hàm DUY NHẤT etl/jobs/runSync.js gọi vào (xem branch
// `job.Type === 'push'` ở runJobObjectLocked()) — nhận `lastSyncedAt` đã
// đọc sẵn (runSync.js tự quản lý watermark/log CHUNG cho mọi loại job,
// hàm này CHỈ lo phần trích xuất + ghi đích riêng của job này, ĐÚNG tinh
// thần tách việc với runCustomJob()).
async function runPushCsPointJob(job, lastSyncedAt) {
  const { pool: srcPool } = await getConnection(job.DataSourceId);
  const { cardIds, maxUpdatedAt } = await fetchChangedCardIds(srcPool, lastSyncedAt);
  if (!cardIds.length) return { rowCount: 0, maxUpdatedAt: lastSyncedAt };

  const totals = await fetchChangedTotals(srcPool, cardIds);
  const { pool: destPool } = await getConnection(job.DestinationDataSourceId);
  const rowCount = await pushToLoyaltySync(destPool, totals);
  return { rowCount, maxUpdatedAt };
}

module.exports = { runPushCsPointJob };
