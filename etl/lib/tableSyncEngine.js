// lib/tableSyncEngine.js — Sinh câu truy vấn cho job Type='table' (một bảng,
// tuỳ chọn kèm một bảng liên kết cùng nguồn — xem tài liệu kiến trúc "Quản
// Trị ETL HCRC", mục 02) và chuyển đổi dòng kết quả về đúng khuôn
// dwh.ReportFacts. Tên bảng/cột THƯỜNG đến từ lib/schemaBrowser.js (giao
// diện etl-admin cho chọn qua dropdown duyệt schema thật, không gõ tay), và
// route lưu cấu hình (routes/admin/syncJobs.js POST/PUT) NAY đã đối chiếu lại
// với schema thật lúc lưu (assertTableConfigMatchesSchema) — nhưng đó chỉ là
// kiểm tra 1 lần lúc lưu, schema nguồn có thể đổi (đổi tên/xoá cột) sau đó mà
// job không hay biết. Vì vậy `assertSafeIdentifier` dưới đây vẫn là LỚP CHỐNG
// CHÈN SQL DUY NHẤT ở tầng server áp dụng lúc CHẠY job — tên sai/không còn
// tồn tại vẫn qua được (lỗi SQL "invalid object name" bình thường lúc chạy),
// nhưng không có ký tự nào ngoài chữ/số/gạch dưới lọt được vào câu SQL.
const IDENT_RE = /^[A-Za-z0-9_]+$/;

function assertSafeIdentifier(name) {
  if (!IDENT_RE.test(name)) throw new Error(`Tên không hợp lệ trong cấu hình đồng bộ: "${name}"`);
  return name;
}

function parseColumnList(json) {
  if (!json) return [];
  const list = JSON.parse(json);
  return list.map(assertSafeIdentifier);
}

// LỖI THẬT đã gặp (bản 8.24): nhiều VIEW/bảng nguồn (vd V_HCRC_GIAODICH_CHINHANH)
// không có cột "cập nhật lúc" thật — admin đành khai UpdatedAtColumn TRÙNG
// luôn DateColumn (vd TRAN_DATE, kiểu DATE KHÔNG CÓ GIỜ). Lượt chạy ĐẦU TIÊN
// bắt được 1 dòng bất kỳ của HÔM NAY sẽ chốt watermark = đúng 00:00:00 hôm
// đó — "WHERE updatedCol > watermark" từ đó về sau trong NGUYÊN NGÀY sẽ loại
// HẾT mọi giao dịch MỚI phát sinh thêm (cũng mang giá trị 00:00:00 y hệt,
// KHÔNG lớn hơn) — job vẫn báo SUCCESS, "không có gì thay đổi", trong khi dữ
// liệu thật đang đổi liên tục (đã xác nhận qua log thật: Doanh thu/Giao dịch
// Live đứng yên nguyên ngày). floorToDay() + dùng ">=" thay vì ">" khi build
// câu lệnh (KHÔNG đổi watermark LƯU LẠI, vẫn chính xác theo
// applyWatermarkSafetyLag ở jobs/runSync.js) buộc MỖI LƯỢT CHẠY quét lại
// TRỌN NGÀY của watermark hiện tại — an toàn tuyệt đối vì upsertReportFacts()
// là MERGE idempotent (quét lại dòng đã có không tạo trùng/sai), cái giá
// phải trả chỉ là quét thêm nhiều nhất 1 ngày dữ liệu mỗi lượt (không phải
// quét lại TOÀN BỘ lịch sử) — áp dụng chung cho MỌI job (kể cả cột có giờ
// thật), không cần biết trước cột nào "thô"/"mịn".
function floorToDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

// RescanLookbackDays (bản 10.33, theo yêu cầu người dùng) — MỞ RỘNG biên
// dưới của câu quét lùi thêm N ngày so với watermark hiện tại, để BẮT
// LẠI những điều chỉnh dữ liệu nguồn PHÁT SINH SAU khi 1 ngày đã "đóng"
// (watermark đã nhảy qua ngày mới) — ví dụ thật: STRANS.SURPLUS (lãi gộp
// từng dòng, domain doanhthu_chinhanh) vẫn tiếp tục bị DSMART điều chỉnh
// 1+ ngày SAU khi ngày đã đóng, nhưng hành vi watermark CŨ (chỉ quét
// đúng ngày hiện tại — xem floorToDay() ở trên) sẽ "đóng băng" vĩnh viễn
// giá trị đã quét lần đầu, không bao giờ bắt lại điều chỉnh về sau. CHỈ
// mở rộng PHẠM VI QUÉT (WHERE), KHÔNG lùi watermark LƯU LẠI (vẫn tiến
// bình thường theo updatedCol lớn nhất của dòng đã quét — xem
// jobs/runSync.js:runTableJob(), rawMaxUpdatedAt chỉ tăng). 0 (mặc định)
// = hành vi cũ, không đổi gì — chỉ job nào admin chủ động đặt > 0 mới bị
// ảnh hưởng. upsertReportFacts() là MERGE idempotent nên quét lại dòng
// đã có không tạo trùng/sai, chỉ tốn thêm thời gian quét N ngày/lượt.
//
// Tách thành hàm RIÊNG + export (bản mới, SỬA LỖI THẬT — xem chú thích đầy
// đủ ở etl-db/schema.sql cột etl.SyncState.LastOffset) — jobs/runSync.js
// CẦN tính ĐÚNG giá trị scanFrom này ở tầng NGOÀI (không chỉ bên trong
// extractTable()) để biết 1 offset đã lưu từ lượt chạy TRƯỚC có còn ứng
// với ĐÚNG "cửa sổ" (scanFrom) của lượt chạy HIỆN TẠI hay không — 2 lượt
// gọi (ở đây và ở runTableJob()) PHẢI tính ra CÙNG 1 giá trị cho CÙNG
// (job, lastSyncedAt), nên dùng CHUNG đúng 1 hàm, không viết lại công thức
// 2 lần dễ lệch nhau.
function computeScanFrom(job, lastSyncedAt) {
  const lookbackDays = Number(job.RescanLookbackDays) || 0;
  const scanFloor = floorToDay(lastSyncedAt);
  const raw = lookbackDays > 0
    ? new Date(scanFloor.getTime() - lookbackDays * 24 * 60 * 60 * 1000)
    : scanFloor;
  // Chặn DƯỚI ở đầu THÁNG HIỆN TẠI (bản mới — review độc lập phát hiện,
  // xem chú thích đầy đủ ở etl-db/schema.sql cột ExcludeCurrentMonth) —
  // job "Live" (KHÔNG bật ExcludeCurrentMonth) có RescanLookbackDays>0 (vd
  // =7, để tự bắt điều chỉnh/huỷ giao dịch muộn cho vài ngày gần nhất)
  // KHÔNG được phép lùi quá đầu tháng hiện tại — nếu không, 7 NGÀY ĐẦU
  // MỖI THÁNG, cửa sổ lùi 7 ngày của job Live sẽ LẤN NGƯỢC vào đúng vài
  // ngày cuối THÁNG TRƯỚC đã đóng sổ, ghi đè lại bằng SyncedAt MỚI HƠN hẳn
  // job "Lịch sử" (EOM, giờ không còn được chạm tới tháng hiện tại nhưng
  // VẪN đáng tin cho tháng ĐÃ đóng) — tái diễn ĐÚNG lớp lỗi gốc (chọn nhầm
  // nguồn) ở QUY MÔ NHỎ HƠN (chỉ vài ngày cuối tháng trước, tự "lành" lại
  // sau 1 đêm job Lịch sử chạy lại — KHÔNG kẹt mãi như lỗi gốc, nhưng vẫn
  // là 1 khoảng hở không cần thiết). Job "Lịch sử" (ExcludeCurrentMonth=
  // true) KHÔNG bị ảnh hưởng — giữ nguyên quyền tự do lùi sâu vào lịch sử
  // như thiết kế ban đầu (chặn TRÊN của nó đã xử lý riêng ở nơi gọi, xem
  // jobs/runSync.js:hardCap).
  if (lookbackDays > 0 && !job.ExcludeCurrentMonth) {
    const monthFloor = liveMonthFloor(job);
    if (monthFloor && raw.getTime() < monthFloor.getTime()) return monthFloor;
  }
  return raw;
}

// addDays — dùng cho vòng lặp chunk theo ChunkWindowDays ở jobs/runSync.js
// (xem chú thích đầy đủ ở extractTable() bên dưới, tham số scanUntil) — tách
// riêng + export ở ĐÂY (cạnh computeScanFrom, cùng là hàm NGÀY thuần) để
// runSync.js không tự viết lại phép tính "cộng N ngày" một lần nữa.
function addDays(date, days) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

// startOfCurrentMonthUTC — ngày đầu THÁNG HIỆN TẠI (UTC, 00:00:00) — MỐC
// CHẶN TRÊN cho job "Lịch sử (DSMART16_EOM)" bật ExcludeCurrentMonth (xem
// chú thích đầy đủ ở etl-db/schema.sql cột này + jobs/runSync.js:
// runTableJob()) — job đó KHÔNG BAO GIỜ được quét/ghi dữ liệu có WORK_DATE
// >= mốc này (tháng đang mở, job Live mới là nguồn đáng tin cho khoảng
// này). Nhận `now` TUỲ CHỌN (mặc định new Date()) — CHO PHÉP test truyền
// thời điểm giả lập thay vì phải mock Date toàn cục.
//
// SỬA (theo người dùng xác nhận — "Thường sẽ chốt sổ từ mùng 6 đến mùng
// 10 hàng tháng") — TRƯỚC ĐÂY hàm này coi tháng TRƯỚC đã "đóng sổ" (đáng
// tin cậy để job Lịch sử đọc lại) NGAY TỪ MÙNG 1 tháng sau — SAI theo thực
// tế nghiệp vụ: DSMART KHÔNG đóng sổ xong ngay mùng 1, mà rải rác tới tận
// mùng 6-10. Nếu giữ nguyên mùng 1, đúng 10 NGÀY ĐẦU MỖI THÁNG, job Lịch
// sử sẽ được phép đọc lại dữ liệu tháng VỪA QUA từ CSDL DSMART16_EOM —
// trong khi CSDL đó CHƯA CHẮC đã đóng sổ xong cho đúng tháng đó — tái
// diễn ĐÚNG lớp lỗi gốc (EOM chưa đầy đủ bị chọn nhầm làm nguồn đáng tin)
// nhưng dịch sang cửa sổ "mùng 1-10 mỗi tháng" thay vì "cả tháng đang mở".
//
// SỬA: lấy mốc AN TOÀN HƠN trong khoảng mùng 6-10 người dùng cho biết —
// dùng mùng 10 (ngày trễ nhất có thể đóng sổ xong, "đo 2 lần cắt 1 lần") —
// từ mùng 1 ĐẾN HẾT mùng 10, tháng NGAY TRƯỚC tháng hiện tại VẪN bị coi
// là "chưa chắc đóng sổ xong", nên mốc trả về LÙI THÊM 1 THÁNG trong
// khoảng này. Từ mùng 11 trở đi, tháng trước coi như đã đóng sổ xong,
// mốc trở lại đúng đầu tháng hiện tại như trước.
//
// THAM SỐ `strict` (bản 12.44, theo yêu cầu người dùng — phát hiện qua
// domain MỚI `donhang_sku_caogiatri`: độ trễ mùng 6-10 ở trên khiến CỘT
// "% so cùng M-1"/"tuần trước-tuần sau" của MỌI báo cáo dùng domain có
// `ExcludeCurrentMonth` LUÔN trống đúng 10 ngày đầu mỗi tháng — job
// "Lịch sử" không được phép đọc tháng VỪA đóng cho tới mùng 11, dù tháng
// đó CÓ THỂ đã đóng sổ xong sớm hơn nhiều). Người dùng xác nhận: ĐỘ TRỄ
// MÙNG 6-10 chỉ thật sự CẦN THIẾT cho 4 domain "Doanh thu cuối ngày"
// (doanhthu_chinhanh/giaodich_chinhanh/2 domain Thành viên — báo cáo đó
// chủ yếu so Y-1, không gấp cần M-1, và ĐÂY ĐÚNG LÀ 4 domain từng xảy ra
// sự cố thật DSMART16_EOM chưa dọn xong) — các domain KHÁC (so M-1/tuần
// trước-tuần sau) nên được phép đọc tháng/tuần VỪA đóng NGAY TỪ MÙNG 1,
// chỉ cần chặn ĐÚNG tháng ĐANG MỞ thật sự (an toàn gốc bản 12.42 vẫn giữ
// nguyên, không đổi). `strict=true` (lấy từ `job.StrictClosingLag`,
// etl.SyncJobs) -> áp dụng ĐÚNG hành vi mùng 6-10 ở trên; `strict=false`
// (mặc định, MỌI domain khác) -> bỏ qua độ trễ này, luôn trả về đúng đầu
// THÁNG HIỆN TẠI (monthsBack=0 vô điều kiện).
function startOfCurrentMonthUTC(now = new Date(), strict = false) {
  const stillClosingPreviousMonth = strict && now.getUTCDate() <= 10;
  const monthsBack = stillClosingPreviousMonth ? 1 : 0;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, 1));
}

// ---- Đầu tháng, DSMART chưa chốt sổ (bản 14.97) ----
// DSMART chốt sổ tháng trước từ mùng 6 đến mùng 10. Trước đó số đúng của tháng trước vẫn nằm ở DSMART16 (job Live), còn DSMART16_EOM (job Lịch sử) chưa đủ:
//   - Mùng 1 đến mùng 5: job Live vẫn đọc lại các ngày cuối tháng trước, để phiếu huỷ hoặc sửa muộn không bị sót. Từ 0 giờ mùng 6 giờ Việt Nam thì thôi hẳn:
//     DSMART có thể đang dọn dở, đọc lúc đó là ghi đè số thiếu.
//   - Mùng 1 đến mùng 10: job Lịch sử chưa đọc tháng trước, NẾU job Live đã có số của mọi ngày trong tháng đó. Thiếu ngày nào (nguồn mới tạo giữa tháng) thì
//     job Lịch sử đọc luôn như cũ, để cột so tháng trước không bị trống (người dùng chốt ở bản 12.44).
// 4 nguồn của báo cáo "Doanh thu cuối ngày" KHÔNG đi qua đây, giữ nguyên cách tính theo StrictClosingLag.
const DAILY_REVENUE_DOMAINS = new Set(['doanhthu_chinhanh', 'giaodich_chinhanh', 'doanhthu_chinhanh_thanhvien', 'giaodich_chinhanh_thanhvien']);
// Danh mục chương trình khuyến mại: không có tháng đóng sổ, không có job Lịch sử. Chương trình của tháng trước vẫn có thể bị sửa, huỷ nên đọc lùi đủ số ngày.
const NO_CLOSING_DOMAINS = new Set(['khuyenmai_sku_diem', 'chuong_trinh_khuyen_mai']);
const CLOSING_STARTS_DAY = 6, CLOSING_ENDS_DAY = 10;
const keepsOwnLag = (job) => !!job.StrictClosingLag || DAILY_REVENUE_DOMAINS.has(job.TargetDomain);
const vnClock = (now) => new Date(now.getTime() + 7 * 60 * 60 * 1000); // đọc bằng getUTC* ra ngày giờ Việt Nam
const previousMonthUTC = (now) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));

// Ngày cũ nhất job Live được đọc lùi tới. null = không chặn.
function liveMonthFloor(job, now = new Date()) {
  if (NO_CLOSING_DOMAINS.has(job.TargetDomain)) return null;
  if (keepsOwnLag(job)) return startOfCurrentMonthUTC(now, !!job.StrictClosingLag);
  const vn = vnClock(now);
  return vn.getUTCDate() >= CLOSING_STARTS_DAY ? startOfCurrentMonthUTC(vn) : previousMonthUTC(vn);
}

// Job Lịch sử chỉ được đọc trước ngày này. liveHasEveryDay(từ, tới): job Live đã có số của mọi ngày trong khoảng chưa.
async function historyCap(job, liveHasEveryDay, now = new Date()) {
  if (keepsOwnLag(job)) return startOfCurrentMonthUTC(now, !!job.StrictClosingLag);
  const vn = vnClock(now);
  const cap = startOfCurrentMonthUTC(vn);
  if (vn.getUTCDate() > CLOSING_ENDS_DAY) return cap;
  const previous = previousMonthUTC(vn);
  return await liveHasEveryDay(previous, cap) ? previous : cap;
}

// connection = { pool, adapter, engine } từ lib/dataSourcePool.js. pagination
// (tuỳ chọn) = { offset, limit } — job "Lịch sử" đọc lần đầu (VIEW gộp UNION
// ALL hàng chục triệu dòng không lọc ngày) không còn tải TOÀN BỘ kết quả vào
// bộ nhớ 1 lần: jobs/runSync.js gọi extractTable() nhiều lần, mỗi lần 1 lô
// (xem EXTRACT_BATCH_SIZE ở đó), CÙNG lastSyncedAt/WHERE cho mọi lô của 1
// lượt chạy — chỉ offset tăng dần. Dùng OFFSET...FETCH NEXT (mssql)/LIMIT...
// OFFSET (mysql) cố ý thay vì "khoá cursor" theo updatedCol: 2 dòng trùng
// đúng 1 mốc updatedCol (độ phân giải thô) có thể rơi vào 2 lô liền kề — với
// cursor sẽ có rủi ro BỎ SÓT dòng ở lô sau (dòng bị "che" bởi WHERE > cursor
// nếu cursor lấy đúng giá trị đó), còn OFFSET đọc đúng theo VỊ TRÍ trong 1
// ORDER BY cố định nên KHÔNG bỏ sót/lặp dòng nào bất kể trùng mốc — đánh đổi
// tốc độ (OFFSET lớn phải quét lại từ đầu) để lấy đúng, chấp nhận được vì chỉ
// áp dụng cho job Lịch sử chạy 1 lần, không phải job hàng ngày.
// scanFrom — ĐÃ TÍNH SẴN (qua computeScanFrom(), xem export cuối file) —
// hàm này KHÔNG tự tính lại từ lastSyncedAt nữa (SỬA theo review phát
// hiện — xem chú thích đầy đủ ở jobs/runSync.js:runTableJob(), chỗ gọi
// hàm này — khi TIẾP TỤC từ offset đã lưu của 1 lượt chạy TRƯỚC, scanFrom
// PHẢI giữ NGUYÊN giá trị gốc của lượt chạy đó, KHÔNG được tính lại từ
// watermark HIỆN TẠI — watermark đã tự tiến lên trong CHÍNH lượt chạy đã
// lưu offset đó, tính lại sẽ cho ra scanFrom KHÁC, phá vỡ đúng ý nghĩa
// của offset đã lưu).
// scanUntil (tuỳ chọn, bản mới — SỬA LỖI THẬT, sự cố job "Doanh thu theo
// Mã hàng-Ngành hàng - Lịch sử (DSMART16_EOM)" — bằng chứng thật: NHIỀU
// lượt chạy liên tiếp (03:05, 07:30, rồi "Chạy thử" tay) ĐỀU gặp lỗi mạng
// ngay khi đang trích xuất LÔ ĐẦU TIÊN, KHÔNG lượt nào hoàn thành nổi dù 1
// lô — xác nhận vấn đề KHÔNG PHẢI "mất tiến độ giữa các lượt chạy" (đã sửa
// ở cột LastOffset) mà là CHÍNH 1 câu truy vấn "từ watermark tới VÔ HẠN
// TRÊN" (không giới hạn trên) đã quá nặng để SQL Server trả về nổi dù 1 lô,
// trên VIEW gộp UNION ALL ~93 bảng không có index — ORDER BY/OFFSET phải
// sắp xếp TOÀN BỘ phần còn lại của lịch sử (có thể hàng chục triệu dòng)
// mỗi lần, bất kể OFFSET nhỏ hay lớn. Thêm giới hạn TRÊN (xem
// ChunkWindowDays ở jobs/runSync.js) giúp mỗi câu truy vấn CHỈ cần sắp xếp
// đúng 1 khoảng ngày hẹp (vd 30 ngày) thay vì "từ đó tới nay", giảm mạnh
// chi phí SORT dù vẫn phải quét đủ ~93 bảng (không có cách nào tránh quét
// bảng do thiếu index theo tên bảng/CHECK CONSTRAINT liên kết tên bảng với
// khoảng ngày). NULL (mặc định, MỌI job khác không đổi gì) = giữ nguyên
// hành vi không giới hạn trên như trước.
async function extractTable(connection, job, scanFrom, pagination, scanUntil) {
  const { pool, adapter, engine } = connection;
  const q = adapter.quoteIdent;
  const p = adapter.param;

  const mainSchema = assertSafeIdentifier(job.SourceSchema);
  const mainTable = assertSafeIdentifier(job.SourceTable);
  const keyCol = assertSafeIdentifier(job.KeyColumn);
  const dateCol = assertSafeIdentifier(job.DateColumn);
  const updatedCol = assertSafeIdentifier(job.UpdatedAtColumn);
  const dimCols = parseColumnList(job.DimensionColumnsJson);
  const measureCols = parseColumnList(job.MeasureColumnsJson);

  const mainCols = [...new Set([keyCol, dateCol, updatedCol, ...dimCols, ...measureCols])];
  const selectParts = mainCols.map(c => `m.${q(c)} AS m_${c}`);

  let joinClause = '';
  let joinCols = [];
  if (job.JoinTable) {
    const joinSchema = assertSafeIdentifier(job.JoinSchema);
    const joinTable = assertSafeIdentifier(job.JoinTable);
    const mainJoinCol = assertSafeIdentifier(job.MainJoinColumn);
    const lookupJoinCol = assertSafeIdentifier(job.LookupJoinColumn);
    const joinType = job.JoinType === 'INNER' ? 'INNER' : 'LEFT';
    joinCols = parseColumnList(job.LookupDimensionColumnsJson);
    selectParts.push(...joinCols.map(c => `j.${q(c)} AS j_${c}`));
    joinClause = `${joinType} JOIN ${q(joinSchema)}.${q(joinTable)} j ON m.${q(mainJoinCol)} = j.${q(lookupJoinCol)}`;
  }

  const params = { lastSyncedAt: scanFrom };
  let paginationClause = '';
  if (pagination) {
    paginationClause = adapter.paginate(p('offset'), p('limit'));
    params.offset = pagination.offset;
    params.limit = pagination.limit;
  }

  let upperBoundClause = '';
  if (scanUntil) {
    upperBoundClause = `AND m.${q(updatedCol)} < ${p('scanUntil')}`;
    params.scanUntil = scanUntil;
  }

  // ORDER BY kèm TIÊU CHÍ PHỤ keyCol (bản 9.29) — CHỈ sắp theo updatedCol
  // (cột NGÀY, nhiều dòng trùng giá trị trong 1 ngày) khiến SQL Server
  // KHÔNG đảm bảo thứ tự ổn định giữa các lượt OFFSET/FETCH riêng biệt
  // (mỗi lô 1 câu SELECT mới, không phải 1 cursor giữ nguyên) — 2 dòng
  // trùng mốc updatedCol có thể rơi vào 2 lô KHÁC NHAU tuỳ may rủi của kế
  // hoạch truy vấn, dù dữ liệu nguồn không đổi giữa các lượt gọi. Thêm
  // keyCol làm tiêu chí phụ giúp thứ tự ỔN ĐỊNH, LẶP LẠI ĐÚNG giữa các lượt
  // gọi cùng tham số — đặc biệt QUAN TRỌNG khi 2 dòng CÙNG khoá nghiệp vụ
  // (xem dedupeByBusinessKey() + isDuplicateKeyError() ở lib/upsert.js)
  // luôn đứng CẠNH NHAU, giảm khả năng rơi vào 2 lô khác nhau.
  const sqlText = `
    SELECT ${selectParts.join(', ')}
    FROM ${q(mainSchema)}.${q(mainTable)} m
    ${joinClause}
    WHERE m.${q(updatedCol)} >= ${p('lastSyncedAt')}
    ${upperBoundClause}
    ORDER BY m.${q(updatedCol)} ASC, m.${q(keyCol)} ASC
    ${paginationClause}
  `;

  const rows = await adapter.query(pool, sqlText, params);
  return { rows, keyCol, dateCol, updatedCol, dimCols, joinCols, engine };
}

// dwh.ReportFacts.EventDate (cột DATE, không giờ) được ghi qua tedious với
// useUTC:true — tedious LẤY getUTCFullYear/getUTCMonth/getUTCDate() của đối
// tượng Date để mã hoá DATE gửi lên SQL Server (xem
// tedious/lib/data-types/date.js). Nguồn 'mssql' đọc cũng qua tedious
// useUTC:true — 2 đầu dùng CHUNG quy ước "coi getUTC* là giá trị thật", tự
// triệt tiêu, không lệch. Nguồn 'mysql'/'mariadb' (mysql2, KHÔNG cấu hình
// `timezone` — mặc định 'local') lại dựng đối tượng Date sao cho GIỜ ĐỊA
// PHƯƠNG (getFullYear/getMonth/getDate — KHÔNG PHẢI getUTC*) khớp đúng giá
// trị chuỗi gốc từ MySQL, bất kể tiến trình Node chạy ở timezone nào. Nếu
// truyền thẳng Date đó cho tedious (đọc getUTC*), 1 dòng có giờ giao dịch
// sớm (0h–6h59 giờ VN, đúng khung POS chốt sổ ban đêm) sẽ bị LÙI 1 NGÀY khi
// tiến trình ETL chạy ở UTC (phổ biến ở server production, xem
// jobs/scheduler.js) — vd "2026-09-01 02:00:00" giờ VN ghi nhầm thành
// EventDate=2026-08-31. Sửa bằng cách dựng LẠI 1 Date "giả UTC" từ ĐÚNG
// các thành phần local đã đúng (getFullYear/getMonth/getDate của Date gốc)
// — khi tedious đọc getUTC* của Date "giả UTC" này sẽ ra đúng ngày lịch
// thật, không phụ thuộc timezone tiến trình. CHỈ áp dụng cho EventDate (cột
// DATE, chỉ cần đúng NGÀY) — KHÔNG đụng tới UpdatedAt/watermark (vẫn dùng
// nguyên Date gốc, giữ đúng logic so sánh watermark hiện có).
function normalizeEventDate(rawValue, engine) {
  if (engine !== 'mysql' || !(rawValue instanceof Date)) return rawValue;
  return new Date(Date.UTC(rawValue.getFullYear(), rawValue.getMonth(), rawValue.getDate()));
}

// KHÔNG còn dịch entityCode qua etl.BranchCodeMap ở đây (bỏ hẳn từ bản gỡ
// tính năng "Ánh xạ mã chi nhánh" — xem VERSION.md) — mã gốc từ nguồn (vd
// BU_ID của domain giaodich_chinhanh) được GIỮ NGUYÊN làm entityCode. Lý do:
// BU_ID KHÔNG đổi qua thời gian (dù mã kho STK_ID vật lý/ảo bên dưới có đổi
// khi đóng/mở lại siêu thị) và CHÍNH LÀ mã "Điểm" dùng trong file chỉ tiêu
// LDTD/HCRC (etl.DiemStkMapping.MaDiem) — không cần dịch qua 1 mã STK_ID cố
// định nào cả, tránh đúng lỗi đã gặp: BranchCodeMap chỉ giữ được 1 mã STK cố
// định/mã Điểm, dữ liệu quá khứ và hiện tại bị gán NHẦM cùng 1 mã dù mã kho
// thật đã đổi (xem rp-server/lib/compositeReportRunner.js — domain doanh thu
// vẫn dùng useDiemStkMapping để gộp nhiều STK, domain giao dịch thì KHÔNG
// cần nữa vì entityCode đã đúng = mã Điểm ngay từ lúc đồng bộ).
function transformRow(job, meta, row) {
  const dimensions = {};
  for (const c of meta.dimCols) dimensions[c] = row[`m_${c}`];
  for (const c of meta.joinCols) dimensions[c] = row[`j_${c}`];

  const measures = {};
  for (const c of parseColumnList(job.MeasureColumnsJson)) measures[c] = row[`m_${c}`];

  // trim() cột khoá — nguồn dữ liệu (CHAR cố định độ dài, hoặc admin gõ tay
  // ở bảng trung gian) đôi khi có khoảng trắng thừa đầu/cuối; entityCode
  // dùng làm KHOÁ GHÉP giữa dwh.ReportFacts (đây) và dwh.SalesTargets (xem
  // etl/lib/salesTargetsImport.js — cũng trim) trong
  // rp-server/lib/compositeReportRunner.js — 1 khoảng trắng thừa lọt qua sẽ
  // khiến 2 khối không ghép được, tách thành 2 dòng thay vì 1 (xem
  // hướng_dẫn_báo_cáo.md mục "entityCode phải khớp CHÍNH XÁC"). KHÔNG tự ý
  // đổi HOA/thường — đó vẫn là trách nhiệm admin gõ đúng quy ước, đổi ngầm
  // có thể sai với nguồn cố ý phân biệt hoa/thường.
  const rawEntityCode = row[`m_${meta.keyCol}`];
  const entityCode = typeof rawEntityCode === 'string' ? rawEntityCode.trim() : rawEntityCode;
  return {
    sourceSystem: `ds${job.DataSourceId}`,
    domain: job.TargetDomain,
    entityCode,
    eventDate: normalizeEventDate(row[`m_${meta.dateCol}`], meta.engine),
    dimensions,
    measures
  };
}

module.exports = { extractTable, transformRow, parseColumnList, assertSafeIdentifier, normalizeEventDate, computeScanFrom, addDays, startOfCurrentMonthUTC, liveMonthFloor, historyCap };
