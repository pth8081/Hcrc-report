// jobs/pushCsPointSync.js — Job Type='push' ĐẦU TIÊN của hệ thống (bản
// mới, theo yêu cầu người dùng) — khác HẲN mọi job 'table'/'custom' khác
// (CHỈ đọc VÀO dwh.ReportFacts): job này ĐẨY DỮ LIỆU RA 1 CSDL BÊN NGOÀI —
// đồng bộ tổng điểm tích luỹ của khách hàng (nguồn DSMART16 - Live) sang
// bảng trung gian `Loyalty_SYNC.dbo.HCRC_CSPOINT` (máy chủ BRSERV-DBTG —
// đối tác CRM đọc bảng này). Xem đầy đủ bối cảnh, công thức đã CHỐT với
// người dùng/DBA, và hướng dẫn cấu hình ở
// "deploy/VIEW BRSERV-DBTG (Loyalty_SYNC)/Thiết lập đồng bộ Điểm khách hàng - Push (Loyalty_SYNC).md".
//
// SỬA TẬN GỐC bản 17/12/2026 (theo yêu cầu người dùng, sau khi phát hiện
// MẤT DỮ LIỆU THẬT trên production) — BỎ HẲN watermark theo thời gian
// (LAST_DATE) làm cơ chế DUY NHẤT quyết định "khách này có cần đẩy lại
// không". LÝ DO: đã xác nhận qua SQL thật trên DSMART16 — cột
// `dbo.CRD_INFO.LAST_DATE` tuy kiểu `datetime` nhưng GIÁ TRỊ THẬT DSMART
// ghi LUÔN đúng 00:00:00.000 (687 dòng đổi "hôm nay" lúc kiểm tra, KHÔNG
// dòng nào có giờ khác 0h) — tức ĐỘ CHI TIẾT THẬT của cột này chỉ ở mức
// NGÀY, không phải giờ/giây như thiết kế watermark CŨ giả định. Hệ quả:
// MỌI khách đổi điểm THÊM trong CHÍNH ngày watermark đã đứng tới (vd
// watermark đã = "hôm nay 00:00:00" sau khi quét kịp) sẽ CÓ LAST_DATE
// TRÙNG watermark (không > watermark) → bị `WHERE LAST_DATE > @since`
// BỎ QUA VĨNH VIỄN, không phải "để lượt sau/ngày sau tự bắt" — nếu khách
// đó không đổi điểm tiếp vào 1 NGÀY KHÁC, giao dịch hôm đó của họ KHÔNG
// BAO GIỜ được đẩy sang Loyalty_SYNC. Đây là MẤT DỮ LIỆU THẬT, không phải
// hiện tượng bình thường (đã hỏi + xác nhận người dùng: điểm phải cập
// nhật real-time theo giao dịch, DSMART không chạy batch đêm).
//
// CƠ CHẾ MỚI — 2 CHẾ ĐỘ, tự chuyển đổi không cần cấu hình thêm:
//
// 1. CHẾ ĐỘ "ĐUỔI KỊP LỊCH SỬ" (watermark < đầu ngày hôm nay, tính theo
//    ĐÚNG đồng hồ SQL Server nguồn — tránh lệch múi giờ giữa Node.js và
//    DSMART16, xem fetchStartOfToday()) — GIỮ NGUYÊN thuật toán watermark
//    cũ (fetchChangedCardIds(): cursor theo LAST_DATE tăng dần,
//    MAX_CARDS_PER_RUN/lượt, xử lý trùng mốc ở ranh giới lô) — ĐÚNG cho
//    dữ liệu LỊCH SỬ (đã "đóng sổ", DSMART không lùi lại sửa LAST_DATE
//    của ngày đã qua), AN TOÀN để backfill ~537.000 thẻ qua nhiều lượt
//    cron liên tiếp như thiết kế ban đầu.
// 2. CHẾ ĐỘ "SỐNG" (watermark đã >= đầu ngày hôm nay — đã đuổi kịp) —
//    QUÉT LẠI TOÀN BỘ thẻ có LAST_DATE >= đầu ngày hôm nay ở MỌI lượt
//    chạy (fetchChangedCardIdsLive()) — bắt được MỌI thay đổi phát sinh
//    TRONG ngày, kể cả thay đổi SAU KHI watermark đã chạm tới ngày đó.
//    (bản 14.97: quét từ đầu ngày HÔM QUA, để bắt cả khách đổi điểm sau
//    lượt chạy cuối của ngày hôm trước)
//    watermark GIỮ NGUYÊN (không tiến tiếp trong chế độ này — xem
//    runPushCsPointJob()) cho tới khi sang ngày MỚI, lúc đó watermark (cũ,
//    = đầu ngày HÔM QUA) lại < đầu ngày MỚI, tự quay về chế độ 1 để "chốt
//    sổ" ngày vừa qua rồi tiến tiếp — KHÔNG cần cờ trạng thái lưu riêng,
//    chỉ so sánh watermark với "đầu ngày hôm nay" mỗi lượt chạy.
//
// CHỐNG ĐẨY TRÙNG (vì CHẾ ĐỘ SỐNG quét lại NGUYÊN NGÀY mỗi 2 phút, một
// khách KHÔNG đổi điểm thêm sẽ bị tính lại nhiều lần) — bảng MỚI
// `etl.CsPointLastPushed` (xem etl-db/schema.sql) lưu ĐIỂM LẦN CUỐI đã
// đẩy cho ĐÚNG 1 khách — pushToLoyaltySync() bên dưới SO SÁNH điểm vừa
// tính với dòng của khách đó ở bảng này, CHỈ đẩy (INSERT sang
// Loyalty_SYNC) + cập nhật bảng này khi điểm THẬT SỰ khác (hoặc khách đó
// CHƯA từng có dòng) — ÁP DỤNG CHO CẢ 2 CHẾ ĐỘ (không chỉ chế độ sống),
// giữ ĐÚNG 1 chỗ quyết định "có cần đẩy không", tránh 2 luồng logic khác
// nhau dễ lệch nhau sau này.
//
// CHỈ INSERT, KHÔNG XOÁ/UPDATE (bản 17/12/2026, theo yêu cầu đối tác
// CRM — "chỉ insert không update bản ghi mới để họ bắt theo bản ghi
// mới") — bản TRƯỚC đây (xem lịch sử git) xoá dòng cũ theo CUST_ID rồi ghi
// dòng mới, giữ ĐÚNG 1 dòng/khách; đối tác giờ cần MỌI thay đổi điểm đều
// ra 1 DÒNG MỚI riêng (dò theo ID/LAST_UPDATE tăng dần để bắt bản ghi mới
// phát sinh), KHÔNG được xoá dòng cũ — bảng `HCRC_CSPOINT` từ nay PHÌNH TO
// DẦN theo thời gian (nhiều dòng/khách), đây là CHỦ Ý của đối tác, KHÔNG
// phải lỗi/thiếu dọn dẹp — việc gộp/dọn dẹp lịch sử (nếu cần) nay thuộc
// trách nhiệm phía đối tác, KHÔNG còn do job này lo.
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
// (Lưu ý lịch sử — bản CŨ ghi đè "1 dòng/KHÁCH" nên tính tổng SAI theo
// CARD_ID sẽ làm thẻ đẩy SAU xoá mất dòng thẻ đẩy TRƯỚC, mà không báo lỗi
// gì; bản 17/12/2026 CHỈ INSERT không còn xoá, nhưng vẫn PHẢI tính tổng
// theo ĐÚNG CUST_ID — tính theo CARD_ID vẫn SAI, giờ biểu hiện khác: ra
// NHIỀU dòng rời rạc, mỗi dòng chỉ đúng điểm 1 thẻ, thay vì 1 dòng đúng
// tổng điểm CẢ khách). Sửa bằng cách: bước 1 tìm THẺ vừa đổi -> bước 1b
// suy ra đúng tập KHÁCH bị
// ảnh hưởng (1 thẻ đổi = khách sở hữu thẻ đó bị ảnh hưởng) -> bước 2 cộng
// dồn lại TOÀN BỘ CRD_INFO theo ĐÚNG CUST_ID đó (gồm CẢ các thẻ KHÁC của
// cùng khách, không chỉ thẻ vừa đổi) — ra đúng tổng điểm của khách.
const { sql, getPool } = require('../db');
const { getConnection } = require('../lib/dataSourcePool');

// CHUNK_SIZE (SỬA LỖI THẬT, phát hiện qua review độc lập) — SQL Server
// giới hạn CỨNG 2100 tham số/batch; dựng mệnh đề `IN (@c0,@c1,...)` với 1
// tham số/giá trị sẽ VỠ ngay nếu danh sách vượt quá giới hạn này — CHẮC
// CHẮN xảy ra ở lượt chạy nào xử lý hơn ~2100 thẻ/khách cùng lúc (vd mới
// kích hoạt job, hoặc ETL dừng lâu rồi chạy lại, dồn nhiều thay đổi). Chia
// nhỏ danh sách thành từng lô ≤ CHUNK_SIZE, chạy TUẦN TỰ từng lô, gộp kết
// quả lại.
const CHUNK_SIZE = 1800;

// MAX_CARDS_PER_RUN (SỬA LỖI THẬT phát hiện khi chuẩn bị backfill toàn bộ
// ~537.000 thẻ, 15/12/2026 — TRƯỚC ĐÂY fetchChangedCardIds() không giới
// hạn số thẻ/lượt chạy: reset watermark về EPOCH để backfill sẽ khiến
// LƯỢT CHẠY ĐẦU TIÊN cố lấy MỌI thẻ đã đổi kể từ EPOCH (gần như toàn bộ
// bảng CRD_INFO) rồi đẩy TUẦN TỰ từng khách sang Loyalty_SYNC trong CÙNG 1
// lượt chạy — có thể treo hàng giờ, và nếu lỗi giữa chừng (mất kết nối
// Loyalty_SYNC...) thì watermark KHÔNG tiến được chút nào (lượt FAILED),
// phải chạy lại từ đầu — ngược hẳn tinh thần "chạy nhiều lượt liên tiếp
// mới quét hết" đã ghi ở đầu file này) — giới hạn CỨNG số thẻ/lượt, LẤY
// CÁC THẺ CŨ NHẤT (LAST_DATE tăng dần) trước, để watermark luôn tiến dần
// đều qua nhiều lượt cron (mỗi 2 phút/lượt theo lịch có sẵn), không cần
// can thiệp thêm dù backfill toàn bộ lịch sử. CHỈ áp dụng cho CHẾ ĐỘ "đuổi
// kịp lịch sử" bên dưới — CHẾ ĐỘ "sống" quét lại nguyên 1 ngày, KHÔNG cần
// giới hạn này (chống trùng đã chuyển sang so sánh điểm, không phải cursor).
const MAX_CARDS_PER_RUN = 1000;

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
  return chunks;
}

// fetchStartOfToday() — lấy "đầu ngày hôm nay" theo ĐÚNG đồng hồ SQL
// Server NGUỒN (DSMART16), KHÔNG tính bằng `new Date()` của Node.js — vì
// CRD_INFO.LAST_DATE do DSMART ghi theo đồng hồ của CHÍNH NÓ; nếu máy
// chủ Node.js lệch múi giờ (hoặc chỉ lệch đồng hồ hệ thống vài phút) so
// với DSMART, so sánh "hôm nay" theo 2 đồng hồ khác nhau có thể làm job
// chuyển nhầm chế độ ở đúng ranh giới nửa đêm — tính "hôm nay" NGAY TRÊN
// server nguồn (CAST(GETDATE() AS DATE)) để luôn khớp CHÍNH XÁC với cách
// DSMART tự ghi LAST_DATE.
async function fetchStartOfToday(srcPool) {
  const result = await srcPool.request().query('SELECT CAST(GETDATE() AS DATE) AS StartOfToday');
  return result.recordset[0].StartOfToday;
}

// fetchChangedCardIds — CHẾ ĐỘ "ĐUỔI KỊP LỊCH SỬ" bước 1: tìm CÁC THẺ vừa
// có giao dịch điểm mới kể từ lần chạy trước (chỉ để BIẾT THẺ NÀO cần
// tính lại — KHÔNG dùng số liệu của chính các dòng này, vì 1 thẻ có thể
// có NHIỀU dòng CRD_INFO theo thời gian, cần CỘNG DỒN lại TOÀN BỘ ở bước 2
// mới ra đúng tổng điểm). Giới hạn TOP (MAX_CARDS_PER_RUN) + ORDER BY
// LAST_DATE ASC (xem chú thích hằng số ở trên) — `maxUpdatedAt` CHỈ tính
// trên ĐÚNG tập đã lấy (bị giới hạn), KHÔNG tính trên toàn bộ kết quả
// khớp điều kiện — nếu còn thẻ sót lại, watermark chỉ tiến tới đúng thẻ
// cũ nhất CÒN CHƯA xử lý, lượt chạy kế tiếp tự nhặt tiếp từ đó, không bỏ
// sót thẻ nào.
//
// XỬ LÝ TRÙNG MỐC LAST_DATE Ở RANH GIỚI LÔ (SỬA LỖI THẬT phát hiện qua
// review độc lập khi thêm MAX_CARDS_PER_RUN ở trên — ĐÚNG lớp rủi ro đã
// ghi nhận ở etl/lib/tableSyncEngine.js:extractTable() cho job 'table':
// "cursor" theo updatedCol dùng `WHERE > watermark` CÓ RỦI RO BỎ SÓT dòng
// nếu 2+ dòng trùng ĐÚNG 1 mốc LAST_DATE rơi vào 2 lô khác nhau — lô NÀY
// lấy watermark đúng bằng giá trị đó, lô SAU dùng `LAST_DATE > watermark`
// sẽ LOẠI LUÔN những dòng còn lại CÙNG mốc đó mãi mãi. Rủi ro này THẬT với
// backfill (reset watermark về EPOCH) — dữ liệu lịch sử cũ nhiều khả năng
// có nhiều thẻ cùng 1 mốc LAST_DATE (vd nạp hàng loạt cùng lúc), khác hẳn
// vận hành thường ngày (LAST_DATE mỗi giao dịch lệch nhau vài trăm ms).
// Lấy DƯ 1 dòng để dò: nếu dòng dư đó TRÙNG LAST_DATE với dòng cuối lô
// chính -> dòng dư đó mới chỉ là 1 PHẦN của cả nhóm trùng mốc (nhóm có
// thể lớn hơn N+1 dòng) — SỬA LỖI THẬT (phát hiện qua review độc lập,
// bản đầu "giữ nguyên lô nếu cả lô đều trùng mốc" SẼ LÀM MẤT DỮ LIỆU VĨNH
// VIỄN phần CÒN LẠI của nhóm, tệ hơn chính vấn đề đang sửa): truy vấn
// THÊM lấy ĐỦ TOÀN BỘ các dòng cùng ĐÚNG mốc đó (không giới hạn số lượng —
// nhóm trùng mốc dù lớn tới đâu vẫn phải xử lý TRỌN VẸN trong CÙNG 1 lượt
// mới đảm bảo watermark tiến qua mốc đó an toàn), rồi GHÉP với phần chắc
// chắn AN TOÀN (các dòng mốc nhỏ hơn mốc ranh giới, không dính rủi ro) —
// watermark chỉ tiến đúng bằng mốc đó SAU KHI đã xử lý ĐỦ cả nhóm.
//
// LƯU Ý (bản 17/12/2026) — ĐÚNG lớp rủi ro "trùng mốc" này giờ xảy ra
// THƯỜNG XUYÊN hơn nhiều so với lúc viết chú thích trên (không chỉ lúc
// backfill) — vì GIÁ TRỊ THẬT của LAST_DATE chỉ chi tiết tới NGÀY (xem
// chú thích đầu file), MỌI thẻ đổi trong CÙNG 1 ngày LỊCH SỬ đều trùng
// CHÍNH XÁC 1 mốc — cơ chế "nhóm trùng mốc" bên dưới vẫn xử lý ĐÚNG cho
// trường hợp này (không đổi gì thêm), chỉ là nhóm trùng mốc giờ thường
// lớn hơn (= cả 1 ngày) thay vì hiếm gặp như giả định ban đầu.
async function fetchChangedCardIds(srcPool, lastSyncedAt) {
  const result = await srcPool.request()
    .input('since', sql.DateTime2, lastSyncedAt)
    .query(`
      SELECT TOP (${MAX_CARDS_PER_RUN + 1}) RTRIM(CARD_ID) AS CardId, LAST_DATE
      FROM dbo.CRD_INFO
      WHERE LAST_DATE > @since AND RTRIM(CARD_ID) <> ''
      ORDER BY LAST_DATE ASC
    `);
  let rows = result.recordset;
  if (rows.length > MAX_CARDS_PER_RUN) {
    const boundaryDate = rows[MAX_CARDS_PER_RUN - 1].LAST_DATE;
    const extraRow = rows[MAX_CARDS_PER_RUN];
    if (extraRow.LAST_DATE && boundaryDate && extraRow.LAST_DATE.getTime() === boundaryDate.getTime()) {
      const beforeBoundary = rows.filter(r => !r.LAST_DATE || r.LAST_DATE.getTime() < boundaryDate.getTime());
      const tiedGroupResult = await srcPool.request()
        .input('boundaryDate', sql.DateTime2, boundaryDate)
        .query(`
          SELECT RTRIM(CARD_ID) AS CardId, LAST_DATE
          FROM dbo.CRD_INFO
          WHERE LAST_DATE = @boundaryDate AND RTRIM(CARD_ID) <> ''
        `);
      rows = [...beforeBoundary, ...tiedGroupResult.recordset];
    } else {
      rows = rows.slice(0, MAX_CARDS_PER_RUN); // không trùng ranh giới -> bỏ dòng dư, giữ đúng MAX_CARDS_PER_RUN
    }
  }
  const cardIds = [...new Set(rows.map(r => r.CardId))];
  let maxUpdatedAt = lastSyncedAt;
  for (const row of rows) {
    if (row.LAST_DATE && row.LAST_DATE.getTime() > maxUpdatedAt.getTime()) maxUpdatedAt = row.LAST_DATE;
  }
  return { cardIds, maxUpdatedAt };
}

// fetchChangedCardIdsLive — CHẾ ĐỘ "SỐNG" (bản mới, 17/12/2026, xem chú
// thích đầu file) — QUÉT LẠI TOÀN BỘ thẻ có LAST_DATE >= đầu ngày hôm nay
// ở MỌI lượt chạy (KHÔNG dùng cursor `>` watermark như chế độ "đuổi kịp
// lịch sử" — watermark đã đứng NGUYÊN tại đầu ngày hôm nay trong suốt chế
// độ này, dùng `>` sẽ bỏ sót MỌI thẻ đổi trong chính hôm nay, đúng lỗi
// gốc đang sửa). KHÔNG giới hạn MAX_CARDS_PER_RUN — chống đẩy trùng giờ
// dựa vào so sánh điểm (xem pushToLoyaltySync() bên dưới), KHÔNG còn phụ
// thuộc cursor chính xác, nên quét thiếu 1 thẻ ở lượt này sẽ tự được
// nhặt lại ĐÚNG ở lượt sau (2 phút sau) KHÔNG sai lệch gì — chấp nhận
// được vì khối lượng "thẻ đổi trong 1 ngày" thực tế nhỏ hơn NHIỀU so với
// tổng ~537.000 thẻ (vài trăm tới vài nghìn, không phải toàn bộ lịch sử).
//
// Bản 14.97: quét từ đầu ngày HÔM QUA. Khách đổi điểm sau lượt chạy cuối cùng của ngày (vd 23:59) có LAST_DATE = hôm đó, sang ngày mới thì cả 2 chế độ đều không đọc
// lại ngày đó nữa, nên CRM giữ điểm cũ tới khi khách có giao dịch mới. Khách chưa đổi điểm thì pushToLoyaltySync() tự bỏ qua, không đẩy trùng.
async function fetchChangedCardIdsLive(srcPool, startOfToday) {
  const result = await srcPool.request()
    .input('since', sql.Date, new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000))
    .query(`
      SELECT DISTINCT RTRIM(CARD_ID) AS CardId
      FROM dbo.CRD_INFO
      WHERE LAST_DATE >= @since AND RTRIM(CARD_ID) <> ''
    `);
  return result.recordset.map(r => r.CardId);
}

// fetchCardIdsOfMarkDay (bản 14.97) — thẻ có LAST_DATE đúng NGÀY của mốc. fetchChangedCardIds() chỉ lấy LAST_DATE > mốc, mà mốc là đầu ngày (LAST_DATE không có giờ),
// nên khách đổi điểm trong chính ngày đó, sau lượt đã đọc, bị bỏ sót. Đọc riêng để mốc vẫn luôn tiến: gộp vào câu trên bằng >= thì ngày nào có hơn
// MAX_CARDS_PER_RUN thẻ sẽ lặp lại mãi.
async function fetchCardIdsOfMarkDay(srcPool, lastSyncedAt) {
  const result = await srcPool.request()
    .input('since', sql.DateTime2, lastSyncedAt)
    .query(`
      SELECT DISTINCT RTRIM(CARD_ID) AS CardId
      FROM dbo.CRD_INFO
      WHERE LAST_DATE >= CAST(@since AS DATE) AND LAST_DATE <= @since AND RTRIM(CARD_ID) <> ''
    `);
  return result.recordset.map(r => r.CardId);
}

// fetchAffectedCustIds — bước 1b: từ ĐÚNG các CARD_ID vừa đổi (bước 1),
// suy ra đúng TẬP KHÁCH (CUST_ID) bị ảnh hưởng — 1 khách đổi điểm Ở BẤT KỲ
// thẻ nào của họ đều cần tính lại TOÀN BỘ tổng điểm của khách đó (bước 2),
// không chỉ riêng thẻ vừa đổi. DÙNG CHUNG cho cả 2 chế độ.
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
// không cần liệt kê hết các thẻ). DÙNG CHUNG cho cả 2 chế độ.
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

// fetchLastPushedPoints — đọc điểm LẦN CUỐI đã đẩy thành công cho ĐÚNG
// các CUST_ID đang xét (bảng etl.CsPointLastPushed, CSDL ADMIN — xem
// etl-db/schema.sql) — trả về Map<CustId, Point>; CustId KHÔNG có trong
// Map nghĩa là CHƯA từng đẩy khách đó (luôn coi là "đã đổi", phải đẩy).
async function fetchLastPushedPoints(adminPool, custIds) {
  const map = new Map();
  for (const chunk of chunkArray(custIds, CHUNK_SIZE)) {
    const request = adminPool.request();
    const placeholders = chunk.map((id, i) => {
      request.input(`l${i}`, sql.Char(12), id);
      return `@l${i}`;
    });
    const result = await request.query(`
      SELECT CustId, Point FROM etl.CsPointLastPushed WHERE CustId IN (${placeholders.join(',')})
    `);
    for (const row of result.recordset) map.set(row.CustId.trim(), Number(row.Point));
  }
  return map;
}

// upsertLastPushedPoint — ghi lại điểm VỪA đẩy cho ĐÚNG 1 khách vào
// etl.CsPointLastPushed — gọi NGAY SAU KHI pushOneCustomer() thành công
// (CÙNG 1 chỗ quyết định "đã đẩy" ở pushToLoyaltySync() bên dưới), để lần
// chạy SAU so sánh đúng điểm MỚI NHẤT, không đẩy trùng lại.
//
// LƯU Ý (review độc lập, không phải lỗi mới): `MERGE ... WHEN NOT MATCHED
// THEN INSERT` theo mẫu kinh điển có thể race nếu 2 lượt chạy CÙNG job
// này cùng xử lý CHUNG 1 CustId SONG SONG (2 process cùng MERGE cùng lúc
// khi chưa có dòng nào, cả 2 cùng INSERT → lỗi trùng khoá chính). KHÔNG
// xảy ra trong thực tế vì `etl/jobs/runSync.js` đã khoá (lock) để job này
// CHỈ chạy 1 tiến trình tại 1 thời điểm (xem `job.Type === 'push'` ở
// `runJobObjectLocked()`) — tự nhiên loại trừ race này, không cần thêm
// logic chống race ở đây.
async function upsertLastPushedPoint(adminPool, custId, cardId, point) {
  await adminPool.request()
    .input('custId', sql.Char(12), custId)
    .input('cardId', sql.Char(12), cardId)
    .input('point', sql.Numeric(18, 4), point)
    .query(`
      MERGE etl.CsPointLastPushed AS tgt
      USING (SELECT @custId AS CustId) AS src ON tgt.CustId = src.CustId
      WHEN MATCHED THEN UPDATE SET CardId = @cardId, Point = @point, PushedAt = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN INSERT (CustId, CardId, Point, PushedAt)
        VALUES (@custId, @cardId, @point, SYSUTCDATETIME());
    `);
}

// POINT_EPSILON — ngưỡng coi 2 giá trị điểm là "giống nhau" (tránh sai số
// làm tròn khi DECIMAL(18,4) đi qua Number() của JS bị lệch cực nhỏ ở chữ
// số cuối) — nhỏ hơn 1 nửa đơn vị nhỏ nhất (0.0001) của cột Point.
const POINT_EPSILON = 0.00005;

// retryUpsertLastPushedPoint — SỬA LỖI THẬT theo review độc lập: INSERT
// sang HCRC_CSPOINT (đích) và MERGE sang etl.CsPointLastPushed (ADMIN) là
// 2 CÂU LỆNH TRÊN 2 POOL/CSDL KHÁC NHAU — KHÔNG thể gộp 1 transaction
// (driver mssql không hỗ trợ transaction phân tán giữa 2 pool khác nhau
// ở đây). Nếu INSERT đã thành công nhưng MERGE bị lỗi TẠM THỜI (vd ADMIN
// pool mất kết nối đúng lúc đó), lượt sau sẽ coi khách đó là "chưa từng
// đẩy" (không thấy dòng trong CsPointLastPushed) và đẩy THÊM 1 dòng trùng
// điểm — THỬ LẠI tối đa `attempts` lần (đợi ngắn giữa các lần) để giảm
// mạnh khung thời gian xảy ra lỗi tạm thời loại này trước khi chấp nhận
// coi là lỗi thật (ném lên cho pushToLoyaltySync() gom vào `failures`,
// vẫn tính lượt này FAILED như cũ — KHÔNG có cách nào xoá đúng dòng vừa
// INSERT trùng nếu MERGE cứ lỗi mãi; NẾU SỰ CỐ KÉO DÀI qua NHIỀU lượt
// chạy ở chế độ "sống" — chạy lại mỗi 2 phút — khách đó sẽ bị đẩy trùng
// THÊM 1 dòng MỖI LƯỢT, không chỉ đúng 1 lần, cho tới khi ADMIN pool phục
// hồi — chấp nhận được vì tự phục hồi ngay khi kết nối trở lại, không mất
// dữ liệu, chỉ thừa vài dòng trùng điểm cần dọn tay nếu sự cố kéo dài
// bất thường). `attempts` mặc định 3 cho 1 khách bình thường — xem
// `MERGE_CIRCUIT_BREAKER_THRESHOLD` ở pushToLoyaltySync() để biết khi nào
// giảm xuống còn 1 (tránh 1 lượt chạy "sống" quét NGUYÊN NGÀY — có thể
// hàng trăm khách — bị kéo dài thêm gấp 3 lần nếu ADMIN pool đang sập
// THẬT SỰ, không phải lỗi thoáng qua của riêng 1-2 khách).
async function retryUpsertLastPushedPoint(adminPool, custId, cardId, point, attempts = 3, delayMs = 300) {
  let lastErr;
  for (let i = 0; i < attempts; i += 1) {
    try {
      await upsertLastPushedPoint(adminPool, custId, cardId, point);
      return;
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

// MERGE_CIRCUIT_BREAKER_THRESHOLD — SỬA LỖI THẬT theo review độc lập:
// retry tuần tự 3 lần/khách là ổn khi CHỈ 1-2 khách lỗi thoáng qua, nhưng
// nếu ADMIN pool sập THẬT SỰ (không phải lỗi tạm của riêng 1 khách), MỌI
// khách còn lại trong lượt chạy đều sẽ lặp lại đúng 3 lần thử (mỗi lần là
// 1 lượt gọi SQL thật, có thể mất vài giây để timeout — KHÔNG chỉ tính
// bằng `delayMs`) — ở chế độ "sống" (quét nguyên ngày, có thể hàng trăm
// khách), tổng thời gian 1 lượt chạy có thể bị kéo dài gấp ~3 lần, trễ
// cả các job ETL khác đang chờ cùng pool. Sau khi ĐỦ
// `MERGE_CIRCUIT_BREAKER_THRESHOLD` khách LIÊN TIẾP thử hết số lần vẫn
// lỗi (coi như ADMIN pool đang sập, không phải lỗi riêng từng khách),
// các khách PHÍA SAU trong CÙNG lượt chạy chỉ còn thử ĐÚNG 1 LẦN (không
// retry) — vẫn ghi lỗi + vẫn tiếp tục xử lý hết danh sách (không dừng cả
// lô, giữ đúng tinh thần đã sửa 15/12/2026), chỉ không tốn thêm 2 lần
// thử/đợi vô ích nữa cho tới khi có 1 khách THÀNH CÔNG trở lại (ADMIN pool
// đã phục hồi — tự đặt lại bộ đếm về 0, quay lại thử đủ 3 lần bình
// thường).
const MERGE_CIRCUIT_BREAKER_THRESHOLD = 3;

// pushOneCustomer — INSERT thêm 1 dòng MỚI/khách ở đích (KHÔNG xoá dòng
// cũ, xem chú thích CHỈ INSERT ở đầu file). Trả về false khi KHÔNG đẩy gì
// (CUST_ID rỗng — bỏ qua có chủ đích, không phải lỗi), true khi đẩy thành
// công.
async function pushOneCustomer(destPool, row) {
  const custId = row.CustId && row.CustId.trim();
  if (!custId) return false; // CRD_INFO thiếu CUST_ID cho khách này — bỏ qua, không đẩy dòng vô danh sang đối tác.
  await destPool.request()
    .input('custId', sql.Char(12), custId)
    .input('cardId', sql.Char(12), row.CardId)
    .input('point', sql.Numeric(18, 4), row.Point || 0)
    .query(`
      INSERT INTO dbo.HCRC_CSPOINT (CUST_ID, CARD_ID, POINT, EXPIRE_DATE, ACTION, LAST_UPDATE)
      VALUES (@custId, @cardId, @point, NULL, 'insert', GETDATE());
    `);
  return true;
}

// pushToLoyaltySync — bước 3: CHO MỖI khách trong `totals`, SO SÁNH điểm
// vừa tính với điểm LẦN CUỐI đã đẩy (etl.CsPointLastPushed) — CHỈ đẩy
// (INSERT sang HCRC_CSPOINT) + cập nhật bảng đó khi điểm THẬT SỰ khác
// (hoặc khách CHƯA từng có dòng) — bản mới 17/12/2026, THAY HẲN cách CŨ
// "đẩy mọi khách trong `totals` vô điều kiện" (đủ an toàn khi watermark
// CHỈ đưa vào `totals` đúng những khách THẬT SỰ vừa đổi, nhưng SAU khi
// CHẾ ĐỘ "sống" quét lại NGUYÊN NGÀY mỗi lượt — xem fetchChangedCardIdsLive()
// — `totals` có thể gồm CẢ khách KHÔNG đổi điểm thêm từ lượt trước, nếu
// vẫn đẩy vô điều kiện sẽ ra trùng lặp liên tục mỗi 2 phút, SAI tinh thần
// "1 dòng mới/1 lần đổi điểm thật" đối tác yêu cầu). DÙNG CHUNG cho CẢ 2
// CHẾ ĐỘ (xem chú thích đầu file) — tuần tự từng khách (KHÔNG Promise.all
// song song, tránh dồn tải lên pool đích).
//
// KHÔNG DỪNG CẢ LÔ vì 1 khách lỗi (SỬA LỖI THẬT, sự cố thật 15/12/2026 —
// trước đây 1 lỗi ở GIỮA danh sách (vd lỗi quyền chỉ ảnh hưởng đúng 1
// khách bị kẹt ở vị trí cố định trong kết quả SQL) khiến for-loop THOÁT
// NGAY, MỌI khách phía SAU trong CÙNG lượt chạy đó không bao giờ được
// thử — lặp lại liên tục mỗi 2 phút vẫn CHỈ xử lý tới đúng khách lỗi đó
// rồi dừng, "đói" vĩnh viễn các khách còn lại phía sau). Nay THỬ HẾT danh
// sách, gom lỗi riêng từng khách lại — nếu CÓ bất kỳ lỗi nào, ném lỗi
// TỔNG HỢP ở cuối (runPushCsPointJob vẫn coi lượt này là FAILED, KHÔNG
// tiến watermark ở chế độ "đuổi kịp lịch sử" — giữ đúng tinh thần "không
// bỏ sót" cũ) nhưng toàn bộ khách THÀNH CÔNG trong lượt này đã được ghi
// đúng, không phải chờ sửa xong lỗi mới có tiến triển.
async function pushToLoyaltySync(destPool, adminPool, totals) {
  const custIds = [...new Set(totals.map(r => r.CustId && r.CustId.trim()).filter(Boolean))];
  const lastPushedMap = await fetchLastPushedPoints(adminPool, custIds);
  let pushed = 0;
  const failures = [];
  // consecutiveMergeFailures — bộ đếm cho MERGE_CIRCUIT_BREAKER_THRESHOLD
  // (xem chú thích ở đó) — CHỈ đếm lỗi của BƯỚC MERGE (retryUpsertLastPushedPoint),
  // KHÔNG đếm lỗi của BƯỚC INSERT (pushOneCustomer, vd lỗi riêng 1 khách
  // thiếu dữ liệu) — 2 bước tách try/catch riêng bên dưới để không lẫn.
  let consecutiveMergeFailures = 0;
  for (const row of totals) {
    const custId = row.CustId && row.CustId.trim();
    if (!custId) continue; // CRD_INFO thiếu CUST_ID — bỏ qua, giống pushOneCustomer().
    const newPoint = Number(row.Point) || 0;
    const lastPoint = lastPushedMap.has(custId) ? lastPushedMap.get(custId) : null;
    if (lastPoint !== null && Math.abs(lastPoint - newPoint) < POINT_EPSILON) continue; // điểm CHƯA đổi -> bỏ qua, không đẩy trùng.
    try {
      await pushOneCustomer(destPool, row);
    } catch (err) {
      failures.push({ custId, message: err.message });
      continue; // Lỗi ở BƯỚC INSERT — chưa đẩy gì, không liên quan MERGE, không tính vào circuit breaker.
    }
    try {
      // THỬ LẠI (không chỉ 1 lần) — xem chú thích retryUpsertLastPushedPoint().
      // Giảm xuống còn 1 lần/khách khi circuit breaker đã kích hoạt (xem
      // MERGE_CIRCUIT_BREAKER_THRESHOLD) — tránh kéo dài vô ích cả lượt
      // chạy khi ADMIN pool đang sập thật sự, không phải lỗi riêng 1-2 khách.
      const attempts = consecutiveMergeFailures >= MERGE_CIRCUIT_BREAKER_THRESHOLD ? 1 : 3;
      await retryUpsertLastPushedPoint(adminPool, custId, row.CardId, newPoint, attempts);
      consecutiveMergeFailures = 0; // ADMIN pool vẫn/đã thông — đặt lại bộ đếm, thử đủ 3 lần cho khách tiếp theo.
      pushed += 1;
    } catch (err) {
      consecutiveMergeFailures += 1;
      failures.push({ custId, message: err.message });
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
//
// CHUYỂN ĐỔI CHẾ ĐỘ (bản 17/12/2026, xem chú thích đầy đủ ở đầu file) —
// so sánh `lastSyncedAt` với "đầu ngày hôm nay" (tính theo đồng hồ SQL
// Server NGUỒN, xem fetchStartOfToday()) mỗi lượt chạy, KHÔNG lưu cờ
// trạng thái riêng:
//   - lastSyncedAt < đầu ngày hôm nay -> CHẾ ĐỘ "đuổi kịp lịch sử"
//     (watermark còn tiến được, dùng cursor LAST_DATE như cũ).
//   - lastSyncedAt >= đầu ngày hôm nay -> CHẾ ĐỘ "sống" (đã đuổi kịp,
//     quét lại nguyên ngày mỗi lượt, watermark GIỮ NGUYÊN — xem
//     maxUpdatedAt trả về ở nhánh này).
async function runPushCsPointJob(job, lastSyncedAt) {
  const { pool: srcPool } = await getConnection(job.DataSourceId);
  const { pool: destPool } = await getConnection(job.DestinationDataSourceId);
  const adminPool = await getPool('ADMIN');
  const startOfToday = await fetchStartOfToday(srcPool);

  if (lastSyncedAt.getTime() < startOfToday.getTime()) {
    // CHẾ ĐỘ "ĐUỔI KỊP LỊCH SỬ"
    const { cardIds: newCardIds, maxUpdatedAt } = await fetchChangedCardIds(srcPool, lastSyncedAt);
    const cardIds = [...new Set([...newCardIds, ...await fetchCardIdsOfMarkDay(srcPool, lastSyncedAt)])];
    if (!cardIds.length) return { rowCount: 0, maxUpdatedAt: lastSyncedAt };
    const custIds = await fetchAffectedCustIds(srcPool, cardIds);
    const totals = await fetchTotalsByCustId(srcPool, custIds);
    const rowCount = await pushToLoyaltySync(destPool, adminPool, totals);
    return { rowCount, maxUpdatedAt };
  }

  // CHẾ ĐỘ "SỐNG" — watermark GIỮ NGUYÊN `lastSyncedAt` (KHÔNG tiến tiếp)
  // trong suốt chế độ này — xem chú thích đầu file vì sao KHÔNG cần tiến
  // watermark nữa (chống trùng đã chuyển sang so sánh điểm).
  const cardIds = await fetchChangedCardIdsLive(srcPool, startOfToday);
  if (!cardIds.length) return { rowCount: 0, maxUpdatedAt: lastSyncedAt };
  const custIds = await fetchAffectedCustIds(srcPool, cardIds);
  const totals = await fetchTotalsByCustId(srcPool, custIds);
  const rowCount = await pushToLoyaltySync(destPool, adminPool, totals);
  return { rowCount, maxUpdatedAt: lastSyncedAt };
}

// fetchTotalsByCustId, pushToLoyaltySync: dùng chung với scripts/soatBuDiemKhachHang.js.
module.exports = { runPushCsPointJob, fetchTotalsByCustId, pushToLoyaltySync, POINT_EPSILON };
