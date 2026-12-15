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
// CHỈ tính lại + đẩy đúng những KHÁCH có LAST_DATE mới hơn lần chạy trước —
// KHÔNG quét lại toàn bộ ~537.000 thẻ mỗi lượt (theo yêu cầu người dùng,
// tránh lặp lại đúng lớp sự cố tải nặng DSMART16_EOM đã gặp tuần này, lần
// này sẽ xảy ra mỗi 2 phút thay vì 1 lần nếu quét toàn bộ). Seed script
// chủ động đặt watermark BAN ĐẦU = thời điểm tạo job (xem
// seedPushCsPointSync.js) — KHÔNG backfill lịch sử cũ (lượt chạy ĐẦU TIÊN
// sẽ không khớp TOÀN BỘ ~537.000 thẻ, tránh 1 lượt quá nặng ngay lúc kích
// hoạt) — nếu sau này cần backfill lại từ đầu, tự tay reset
// etl.SyncState.LastSyncedAt của job này về EPOCH rồi chạy lại (AN TOÀN
// làm vậy nhờ cơ chế chia lô ở CHUNK_SIZE bên dưới, dù sẽ chạy nhiều lượt
// liên tiếp mới quét hết).
//
// GHI ĐÈ ĐÚNG 1 DÒNG/KHÁCH Ở ĐÍCH (xoá dòng cũ theo CUST_ID rồi ghi dòng
// mới, cả 2 trong CÙNG 1 batch SQL) — theo yêu cầu người dùng ("mình nghĩ
// update và delete sẽ hợp hơn"), KHÔNG dựa vào bên CRM tự gộp (dù ghi chú
// gốc trên bảng HCRC_CSPOINT nói "CRM sẽ chạy MERGE để đảm bảo 1 dòng duy
// nhất") — AN TOÀN HƠN, tránh bảng trung gian phình to vô hạn theo thời
// gian nếu bên đối tác có vấn đề gì đó không MERGE kịp.
//
// CÔNG THỨC ĐIỂM — SUM(RFN_AMT) trên dbo.CRD_INFO — DO NGƯỜI DÙNG/DBA
// QUYẾT ĐỊNH VÀ XÁC NHẬN TRỰC TIẾP (không phải suy luận từ tên cột của
// Claude — đã nêu nghi ngại RFN_AMT có thể chỉ là 1 chiều trừ, thiếu phần
// BUY_AMT/BEG_BAMT cộng, nhưng người dùng xác nhận đây là công thức ĐÃ
// CHỐT với DBA, không cần xác minh lại qua đối chiếu 1 thẻ cụ thể) — nếu
// sau này phát hiện SAI, CHỈ cần sửa đúng câu SELECT ở fetchTotalsByCustId()
// bên dưới, không ảnh hưởng phần còn lại (watermark/ghi đích).
//
// GỘP THEO CUST_ID, KHÔNG PHẢI CARD_ID (SỬA LỖI THẬT, phát hiện qua review
// độc lập) — 1 KHÁCH CÓ THỂ CÓ NHIỀU THẺ (đổi/cấp lại thẻ, hoặc giữ 2 thẻ).
// Đích `HCRC_CSPOINT` là "1 dòng/KHÁCH" (xoá theo CUST_ID) — nếu tính tổng
// theo CARD_ID rồi đẩy TUẦN TỰ nhiều thẻ CÙNG 1 khách, thẻ đẩy SAU sẽ XOÁ
// mất dòng thẻ đẩy TRƯỚC (cùng CUST_ID), chỉ còn lại điểm của ĐÚNG 1 thẻ —
// SAI, THIẾU điểm các thẻ khác của khách đó, mà KHÔNG BÁO LỖI gì (kiểm tra
// "mỗi khách 1 dòng" ở tài liệu triển khai vẫn PASS dù số điểm sai). Sửa
// bằng cách: bước 1 tìm THẺ vừa đổi -> bước 1b suy ra đúng tập KHÁCH bị
// ảnh hưởng (1 thẻ đổi = khách sở hữu thẻ đó bị ảnh hưởng) -> bước 2 cộng
// dồn lại TOÀN BỘ CRD_INFO theo ĐÚNG CUST_ID đó (gồm CẢ các thẻ KHÁC của
// cùng khách, không chỉ thẻ vừa đổi) — ra đúng tổng điểm của khách.
const { sql } = require('../db');
const { getConnection } = require('../lib/dataSourcePool');

// CHUNK_SIZE (SỬA LỖI THẬT, phát hiện qua review độc lập) — SQL Server
// giới hạn CỨNG 2100 tham số/batch; dựng mệnh đề `IN (@c0,@c1,...)` với 1
// tham số/giá trị sẽ VỠ ngay nếu danh sách vượt quá giới hạn này — CHẮC
// CHẮN xảy ra ở lượt chạy nào xử lý hơn ~2100 thẻ/khách cùng lúc (vd mới
// kích hoạt job, hoặc ETL dừng lâu rồi chạy lại, dồn nhiều thay đổi). Chia
// nhỏ danh sách thành từng lô ≤ CHUNK_SIZE, chạy TUẦN TỰ từng lô, gộp kết
// quả lại — AN TOÀN với MỌI kích cỡ danh sách, kể cả quét lại toàn bộ
// ~537.000 thẻ (chỉ chậm hơn, không còn lỗi).
const CHUNK_SIZE = 1800;

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
  return chunks;
}

// fetchChangedCardIds — bước 1: tìm CÁC THẺ vừa có giao dịch điểm mới kể
// từ lần chạy trước (chỉ để BIẾT THẺ NÀO cần tính lại — KHÔNG dùng số liệu
// của chính các dòng này, vì 1 thẻ có thể có NHIỀU dòng CRD_INFO theo thời
// gian, cần CỘNG DỒN lại TOÀN BỘ ở bước 2 mới ra đúng tổng điểm). Đây là 1
// câu SELECT thường (không dựng danh sách tham số động) nên KHÔNG bị giới
// hạn 2100 tham số dù trả về rất nhiều dòng.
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

// fetchAffectedCustIds — bước 1b: từ ĐÚNG các CARD_ID vừa đổi (bước 1),
// suy ra đúng TẬP KHÁCH (CUST_ID) bị ảnh hưởng — 1 khách đổi điểm Ở BẤT KỲ
// thẻ nào của họ đều cần tính lại TOÀN BỘ tổng điểm của khách đó (bước 2),
// không chỉ riêng thẻ vừa đổi.
async function fetchAffectedCustIds(srcPool, cardIds) {
  const custIds = new Set();
  for (const chunk of chunkArray(cardIds, CHUNK_SIZE)) {
    const request = srcPool.request();
    const placeholders = chunk.map((id, i) => {
      request.input(`c${i}`, sql.Char(12), id);
      return `@c${i}`;
    });
    const result = await request.query(`
      SELECT DISTINCT RTRIM(CUST_ID) AS CustId
      FROM dbo.CRD_INFO
      WHERE RTRIM(CARD_ID) IN (${placeholders.join(',')}) AND RTRIM(CUST_ID) <> ''
    `);
    for (const row of result.recordset) custIds.add(row.CustId);
  }
  return [...custIds];
}

// fetchTotalsByCustId — bước 2: với ĐÚNG các CUST_ID ở bước 1b, cộng dồn
// LẠI TOÀN BỘ lịch sử CRD_INFO của khách đó (MỌI thẻ của khách, không chỉ
// thẻ vừa đổi) để ra đúng tổng điểm hiện tại. MAX(CARD_ID) — "chọn 1" thẻ
// đại diện cho khách ở cột CARD_ID của đích (đích chỉ cần 1 giá trị/khách,
// không cần liệt kê hết các thẻ).
async function fetchTotalsByCustId(srcPool, custIds) {
  const rows = [];
  for (const chunk of chunkArray(custIds, CHUNK_SIZE)) {
    const request = srcPool.request();
    const placeholders = chunk.map((id, i) => {
      request.input(`u${i}`, sql.Char(12), id);
      return `@u${i}`;
    });
    const result = await request.query(`
      SELECT RTRIM(CUST_ID) AS CustId, MAX(RTRIM(CARD_ID)) AS CardId, SUM(RFN_AMT) AS Point
      FROM dbo.CRD_INFO
      WHERE RTRIM(CUST_ID) IN (${placeholders.join(',')})
      GROUP BY RTRIM(CUST_ID)
    `);
    rows.push(...result.recordset);
  }
  return rows;
}

// pushToLoyaltySync — bước 3: GHI ĐÈ đúng 1 dòng/khách ở đích (xoá dòng cũ
// theo CUST_ID rồi ghi dòng mới) — tuần tự từng khách (KHÔNG Promise.all
// song song, tránh dồn tải lên pool đích) — AN TOÀN dù 1 khách xuất hiện ở
// NHIỀU lô khác nhau (không thể xảy ra ở đây vì bước 1b đã gộp vào 1 Set
// theo CUST_ID trước khi chia lô ở bước 2), và vì tổng điểm bước 2 ĐÃ cộng
// dồn đúng TOÀN BỘ thẻ của khách nên xoá+ghi lại không còn làm mất điểm
// thẻ nào.
//
// BỌC TRANSACTION RIÊNG cho MỖI khách (SỬA LỖI THẬT đã gặp trên production
// 15/12/2026 — DBA quên cấp quyền SELECT trên HCRC_CSPOINT cho tài khoản
// Loyalty_SYNC, trong khi DELETE có mệnh đề WHERE LUÔN cần thêm quyền SELECT
// để đọc cột lọc dù mục đích là xoá, không chỉ cần quyền DELETE — SQL Server
// coi lỗi "permission denied" là lỗi Ở MỨC CÂU LỆNH (không phải lỗi fatal
// toàn batch), nên khi 2 câu DELETE/INSERT chạy CHUNG 1 batch KHÔNG transaction
// như trước đây, DELETE báo lỗi quyền (0 dòng bị xoá) nhưng INSERT ngay sau
// đó VẪN chạy bình thường — mỗi lượt job chạy lại ghi THÊM 1 dòng mới mà
// KHÔNG xoá được dòng cũ, gây TRÙNG LẶP dữ liệu ở đối tác (phát hiện thật:
// 1 khách bị ghi trùng 11 dòng chỉ sau ~30 phút). Bọc 2 câu trong 1
// transaction đảm bảo ATOMIC — DELETE lỗi (vì bất kỳ lý do gì, không chỉ lỗi
// quyền lần này) thì INSERT KHÔNG được phép chạy theo, ROLLBACK toàn bộ, an
// toàn dù sau này phát sinh lỗi quyền/kết nối khác tương tự.
// Trả về false khi KHÔNG đẩy gì (CUST_ID rỗng — bỏ qua có chủ đích, không
// phải lỗi), true khi đẩy thành công — gọi nơi duy nhất ở
// pushToLoyaltySync() bên dưới, giữ ĐÚNG 1 chỗ quyết định "khách này có
// tính là đã đẩy hay không", tránh 2 nơi tự kiểm tra `custId` rỗng lệch
// nhau (dễ đếm sai `pushed`).
async function pushOneCustomer(destPool, row) {
  const custId = row.CustId && row.CustId.trim();
  if (!custId) return false; // CRD_INFO thiếu CUST_ID cho khách này — bỏ qua, không đẩy dòng vô danh sang đối tác.
  const transaction = new sql.Transaction(destPool);
  await transaction.begin();
  try {
    await new sql.Request(transaction)
      .input('custId', sql.Char(12), custId)
      .input('cardId', sql.Char(12), row.CardId)
      .input('point', sql.Numeric(18, 4), row.Point || 0)
      .query(`
        DELETE FROM dbo.HCRC_CSPOINT WHERE RTRIM(CUST_ID) = RTRIM(@custId);
        INSERT INTO dbo.HCRC_CSPOINT (CUST_ID, CARD_ID, POINT, EXPIRE_DATE, ACTION, LAST_UPDATE)
        VALUES (@custId, @cardId, @point, NULL, 'update', GETDATE());
      `);
    await transaction.commit();
    return true;
  } catch (err) {
    await transaction.rollback().catch(() => {});
    throw err;
  }
}

// KHÔNG DỪNG CẢ LÔ vì 1 khách lỗi (SỬA LỖI THẬT cùng sự cố trên — trước
// đây 1 lỗi ở GIỮA danh sách (vd lỗi quyền chỉ ảnh hưởng đúng 1 khách bị
// kẹt ở vị trí cố định trong kết quả SQL) khiến for-loop THOÁT NGAY, MỌI
// khách phía SAU trong CÙNG lượt chạy đó không bao giờ được thử — lặp lại
// liên tục mỗi 2 phút vẫn CHỈ xử lý tới đúng khách lỗi đó rồi dừng, "đói"
// vĩnh viễn các khách còn lại phía sau (đúng hiện tượng thật đã gặp: nhiều
// ngày chạy nhưng HCRC_CSPOINT chỉ có vài mã khách). Nay THỬ HẾT danh sách,
// gom lỗi riêng từng khách lại — nếu CÓ bất kỳ lỗi nào, ném lỗi TỔNG HỢP ở
// cuối (runPushCsPointJob vẫn coi lượt này là FAILED, KHÔNG tiến watermark,
// giữ đúng tinh thần "không bỏ sót" cũ) nhưng toàn bộ khách THÀNH CÔNG
// trong lượt này đã được ghi đúng (atomic, không trùng) nhờ transaction ở
// pushOneCustomer(), không phải chờ sửa xong lỗi mới có tiến triển.
async function pushToLoyaltySync(destPool, totals) {
  let pushed = 0;
  const failures = [];
  for (const row of totals) {
    try {
      if (await pushOneCustomer(destPool, row)) pushed += 1;
    } catch (err) {
      failures.push({ custId: row.CustId, message: err.message });
    }
  }
  if (failures.length) {
    // Ghi RÕ số khách ĐÃ đẩy thành công (SỬA theo review độc lập) — thiếu
    // số này, dòng FAILED trong etl.SyncLog luôn hiện RowsProcessed=0 dù
    // thực tế lượt chạy có thể đã đẩy đúng hàng chục/hàng trăm khách
    // (transaction riêng từng khách, đã commit) trước khi gặp khách lỗi —
    // dễ khiến người đọc log tưởng NHẦM cả lượt không làm được gì.
    const sample = failures.slice(0, 5).map(f => `${f.custId}: ${f.message}`).join(' | ');
    const more = failures.length > 5 ? ` (và ${failures.length - 5} khách khác lỗi tương tự)` : '';
    throw new Error(`Đã đẩy ${pushed}/${totals.length} khách, lỗi ${failures.length} khách — ${sample}${more}`);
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

  const custIds = await fetchAffectedCustIds(srcPool, cardIds);
  const totals = await fetchTotalsByCustId(srcPool, custIds);
  const { pool: destPool } = await getConnection(job.DestinationDataSourceId);
  const rowCount = await pushToLoyaltySync(destPool, totals);
  return { rowCount, maxUpdatedAt };
}

module.exports = { runPushCsPointJob };
