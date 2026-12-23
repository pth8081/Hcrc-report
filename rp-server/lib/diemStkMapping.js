// lib/diemStkMapping.js — Đọc etl.DiemStkMapping (CSDL HCRC_ETL, pool RIÊNG
// "ETL_DIEM_STK", CHỈ ĐỌC) — ánh xạ mã "Điểm" (dùng nguyên trong file chỉ
// tiêu LDTD/HCRC) sang NHIỀU mã kho STK_ID thật trong dwh.ReportFacts (domain
// doanh thu), tách theo kỳ CŨ (MaStkCu — cùng kỳ năm trước) / MỚI (MaStkMoi
// — hiện tại), VÀ mã BU_ID thật trong TRANSHDR (domain giao dịch) — xem "quy
// tắc mã BU_ID và STK_ID.md" (nguồn tham chiếu chính thức, đối chiếu TRƯỚC
// khi sửa gì ở đây): BU_ID là mã Điểm, KHÔNG THAY ĐỔI theo thời gian — CHỈ 1
// GIÁ TRỊ DUY NHẤT dùng CHUNG cho cả 2 kỳ (KHÔNG tách cũ/mới như
// MaStkCu/MaStkMoi — TRANSHDR không có cột STK_ID để tách theo kỳ). Đại
// lượng THẬT SỰ có khái niệm "cũ/mới" chỉ là STK (kho, domain doanh thu) —
// xem etl-db/schema.sql CREATE TABLE cho giải thích đầy đủ, và
// lib/compositeReportRunner.js (block.useDiemStkMapping/block.mapBuIdToMaDiem)
// cho nơi tiêu thụ.
//
// LoaiChuoi ('MART'/'MINIMART', TUỲ CHỌN, admin tự khai) — GHI ĐÈ "chain"
// tự động (STOCK.TYPE qua domain doanhthu_chinhanh) khi có, dùng cho
// groupBy nhóm MART/MINIMART ở seedLdtdHcrcReports.js — xem remapRowsToDiem()
// bên dưới và etl-db/schema.sql.
//
// buildBuIdLookup() KHÔNG tự suy BU_ID theo quy tắc "+00" nữa (đã bỏ sau
// khi người dùng chỉ rõ: đó chỉ là quan sát từ các mẫu ĐÃ kiểm tra qua SQL,
// KHÔNG phải quy tắc DSMART áp dụng chung — tự suy cho mã CHƯA kiểm tra có
// rủi ro sai âm thầm) — CHỈ khớp mã Điểm nào đã khai BuId tường minh trong
// bảng "Ánh xạ Điểm - STK_ID".
//
// Cache TTL ngắn (60s, giống lib/permissions.js) — bảng này ít đổi, tránh
// mỗi lượt chạy báo cáo composite đều phải round-trip CSDL riêng.
//
// LỖI KẾT NỐI (.env chưa cấu hình ETL_DIEM_STK_*, hoặc CSDL tạm không tới
// được) KHÔNG NÉM RA NGOÀI — trả về Map RỖNG kèm cảnh báo console, để 1 báo
// cáo bật useDiemStkMapping chỉ mất đúng phần dữ liệu của nó (rơi về "không
// có dữ liệu" cho mọi mã Điểm, không lỗi 500 cả report), rút kinh nghiệm từ
// lỗi thật đã gặp: rp-server/lib/permissions.js từng ném lỗi DWH ra tận
// route đăng nhập — bài học là KHÔNG để 1 nguồn dữ liệu phụ chặn đứng cả
// tính năng KHÔNG liên quan tới nó (xem VERSION.md bản sửa lỗi đó).
const { sql, getPool } = require('../db');

const CACHE_TTL_MS = 60 * 1000;
let cache = null; // { expiresAt, mapping: Map<maDiem, {maStkCu:[], maStkMoi:[], tenSieuThi}> }

function parseStkList(raw) {
  if (raw === null || raw === undefined) return [];
  return String(raw).split(',').map(s => s.trim()).filter(Boolean);
}

// Mien/VungQL (bản 11.24) là thuộc tính TĨNH của mã Điểm: đọc thẳng diemMapping.get(maDiem).mien/.vungQL, KHÔNG qua
// remapRowsToDiem() (hàm đó chỉ gộp dimensions của các dòng đo lường theo STK_ID).
function readMappingRow(r) {
  return {
    maStkCu: parseStkList(r.MaStkCu),
    maStkMoi: parseStkList(r.MaStkMoi),
    tenSieuThi: r.TenSieuThi || null,
    buId: r.BuId || null,
    loaiChuoi: r.LoaiChuoi || null,
    maQLKV: r.MaQLKV || null,
    mien: r.Mien || null,
    vungQL: r.VungQL || null
  };
}

async function loadDiemStkMapping() {
  if (cache && cache.expiresAt > Date.now()) return cache.mapping;

  try {
    const pool = await getPool('ETL_DIEM_STK');
    // IsActive = 0 (đã "Khoá" ở etl-admin) -> BỎ QUA HẲN, coi như không có
    // dòng ánh xạ này — hiệu ứng với báo cáo Y HỆT xoá dòng, theo yêu cầu
    // người dùng (xem etl-db/schema.sql cột IsActive).
    const result = await pool.request().query('SELECT MaDiem, MaStkCu, MaStkMoi, TenSieuThi, BuId, LoaiChuoi, MaQLKV, Mien, VungQL, IsActive FROM etl.DiemStkMapping');
    const mapping = new Map();
    // Kho bị "Khoá" vẫn là Kho: nhớ mã của nó để báo cáo không tính lại doanh thu Kho sau khi khoá.
    mapping.lockedKho = [];
    // Dòng đã khoá không vào báo cáo, chỉ dùng để tìm tên/mã điểm của cửa hàng đã đóng cửa (lib/closedStores.js).
    mapping.locked = new Map();
    for (const r of result.recordset) {
      if (!r.IsActive) {
        mapping.locked.set(r.MaDiem, readMappingRow(r));
        if (String(r.LoaiChuoi || '').trim().toUpperCase() === 'KHO') {
          mapping.lockedKho.push({ maDiem: r.MaDiem, stkIds: [...parseStkList(r.MaStkMoi), ...parseStkList(r.MaStkCu)], buId: r.BuId || null });
        }
        continue;
      }
      mapping.set(r.MaDiem, readMappingRow(r));
    }
    cache = { expiresAt: Date.now() + CACHE_TTL_MS, mapping };
    return mapping;
  } catch (err) {
    // ghi thêm vào app.SystemLog (bản 10.42, theo báo cáo người dùng — dropdown
    // "Siêu thị"/"Chi nhánh" hiện "(chưa khai tên)" hàng loạt nhưng trang Hệ
    // thống → Log KHÔNG có dòng nào nhắc tới ETL_DIEM_STK, vì TRƯỚC ĐÂY nhánh
    // catch này CHỈ console.warn (chỉ xem được qua SSH/pm2 log) — che mất đúng
    // lúc cần tra cứu nhất. Lỗi ở đây gồm CẢ lỗi kết nối (đã log riêng ở
    // db.js:getPool() khi pool CHƯA từng kết nối được) LẪN lỗi TRUY VẤN timeout
    // (KHÔNG qua db.js:getPool(), vì pool ĐÃ kết nối xong từ trước — SELECT
    // quá 30 giây do CSDL nguồn chậm/quá tải, cùng loại lỗi timeout đã thấy ở
    // dropdown "Mã hàng"/"Mã NCC" của domain don_dat_hang) — trước đây loại
    // lỗi TRUY VẤN timeout này hoàn toàn VÔ HÌNH trên trang Log. require() TRỄ
    // (trong hàm) — tránh vòng lặp require với lib/systemLog.js, cùng lý do db.js
    // đã ghi chú.
    const { logWarn } = require('./systemLog');
    const message = `⚠️  [diemStkMapping] Không đọc được etl.DiemStkMapping (kiểm tra ETL_DIEM_STK_* trong .env, hoặc CSDL nguồn đang chậm/quá tải — xem thời gian lỗi) — báo cáo bật useDiemStkMapping sẽ tạm KHÔNG có dữ liệu cho tới khi đọc lại được: ${err.message}`;
    console.warn(message);
    logWarn(message);
    return new Map();
  }
}

// Gộp NHIỀU dòng (đã theo STK_ID, 1 dòng/entityCode — xem
// aggregateDailyRowsByEntity trong compositeReportRunner.js) về ĐÚNG 1 dòng
// mỗi mã Điểm — CỘNG DỒN measures của các kho khớp danh sách STK_ID tương
// ứng kỳ (useCu=true -> MaStkCu, false -> MaStkMoi), dimensions lấy giá trị
// không rỗng đầu tiên (diện tích KHÔNG cộng dồn — 1 siêu thị vẫn 1 diện
// tích dù gộp nhiều kho ẢO, xem etl-db/schema.sql). Mã Điểm không khai kho
// nào cho đúng kỳ này (rỗng), hoặc khai nhưng kho đó không có dòng dữ liệu
// -> KHÔNG xuất hiện trong kết quả (rơi về "không có dữ liệu", không phải
// số 0 — đúng yêu cầu người dùng).
//
// useCu=true (kỳ "cùng kỳ năm trước") CHỈ hợp lệ khi MaStkCu và MaStkMoi là
// CÙNG 1 TẬP HỢP mã kho (siêu thị CHƯA từng đổi kho) — nếu mã Điểm đã đổi
// kho (MaStkCu khác MaStkMoi), LOẠI HẲN mã Điểm đó khỏi kết quả CHO KỲ NÀY,
// DÙ dwh.ReportFacts vẫn có dữ liệu doanh thu thật dưới mã kho CŨ (không
// suy luận từ việc "tìm không thấy dòng khớp" như trước) — vì kho CŨ và kho
// MỚI là 2 điểm bán KHÁC NHAU về bản chất (đóng cửa/mở lại dưới kho mới),
// không được dùng doanh thu kho cũ để so sánh "cùng kỳ" với kho mới, xem
// VERSION.md bản 6.86 và compositeReportRunner.js:block.requireStkStability
// (cùng quy tắc áp cho domain giaodich_chinhanh, cơ chế khác vì không remap
// được qua STK).
function remapRowsToDiem(rows, diemMapping, useCu) {
  const byStk = new Map(rows.map(r => [r.entityCode, r]));
  const out = [];
  for (const [maDiem, info] of diemMapping) {
    if (useCu && !stkListsMatch(info.maStkCu, info.maStkMoi)) continue;
    const stkList = useCu ? info.maStkCu : info.maStkMoi;
    if (!stkList.length) continue;
    const matchedRows = stkList.map(stk => byStk.get(stk)).filter(Boolean);
    // KHÔNG continue nữa khi matchedRows rỗng (mã Điểm ĐÃ khai kho cho kỳ
    // này nhưng kho đó CHƯA có dòng doanh thu — vd siêu thị đang kiểm kê,
    // chưa mở bán trong ngày) — theo yêu cầu người dùng (báo cáo doanh thu
    // LĐTĐ hiện mã Điểm thay vì tên khi siêu thị chưa bắt đầu ngày): TÊN
    // siêu thị/LoaiChuoi là thông tin TĨNH của bảng ánh xạ, KHÔNG phụ thuộc
    // hôm đó đã có doanh thu hay chưa, nên vẫn phải hiện đúng. measures giữ
    // {} (rỗng) khi không có matchedRows — downstream (current.measures.x)
    // vẫn đọc ra undefined giống hệt TRƯỚC ĐÂY khi cả khối "current" vắng
    // mặt hoàn toàn, nên KHÔNG đổi hành vi "chưa có dữ liệu ≠ số 0" của các
    // cột doanh thu/đo lường — CHỈ sửa đúng phần dimensions (tên/loại chuỗi).
    const measures = {};
    const measureKeys = new Set();
    for (const r of matchedRows) for (const k of Object.keys(r.measures || {})) measureKeys.add(k);
    for (const k of measureKeys) {
      measures[k] = matchedRows.reduce((sum, r) => sum + (typeof r.measures[k] === 'number' ? r.measures[k] : 0), 0);
    }

    const dimensions = {};
    const dimensionKeys = new Set();
    for (const r of matchedRows) for (const k of Object.keys(r.dimensions || {})) dimensionKeys.add(k);
    for (const k of dimensionKeys) {
      const found = matchedRows.map(r => r.dimensions[k]).find(v => v !== null && v !== undefined);
      if (found !== undefined) dimensions[k] = found;
    }
    // TenSieuThi của bảng ánh xạ Điểm-STK ưu tiên hơn (nếu có) — đại diện
    // đúng cấp "mã Điểm" hiện đang dùng trên báo cáo, thay vì tên gắn theo
    // từng kho STK_ID lẻ (etl.BranchCodeMap, phục vụ mục đích KHÁC). LUÔN
    // gán được dù matchedRows rỗng (xem chú thích ở trên) — tên lấy thẳng
    // từ info, không phụ thuộc có dòng doanh thu matchedRows hay không.
    if (info.tenSieuThi) dimensions.tenSieuThi = info.tenSieuThi;
    // LoaiChuoi do admin khai tường minh LUÔN ƯU TIÊN GHI ĐÈ "chain" tự động
    // lấy từ STOCK.TYPE (đồng bộ qua domain doanhthu_chinhanh) — đáng tin
    // hơn tự động vì không phụ thuộc job etl-admin có tick đúng Dimension
    // "chain" hay không, và tránh vài ngoại lệ dữ liệu DSMART đã ghi nhận
    // (TYPE='02' có dòng là "Kho hàng..." không phải MiniMart bán lẻ thật —
    // xem etl-db/schema.sql). Để trống (null) -> giữ nguyên giá trị tự động
    // như trước, KHÔNG đổi hành vi cũ (mã Điểm chưa có matchedRows thì cũng
    // không có "chain" tự động nào để giữ — chain chỉ hiện khi admin khai
    // LoaiChuoi tường minh, đúng ý nghĩa "đáng tin hơn tự động" nêu trên).
    // nhomBaoCao: cửa hàng đã đóng cửa được gom thành nhóm riêng (lib/closedStores.js).
    const chain = info.nhomBaoCao || info.loaiChuoi;
    if (chain) dimensions.chain = chain;

    out.push({
      entityCode: maDiem,
      sourceSystem: matchedRows[0] ? matchedRows[0].sourceSystem : null,
      eventDate: matchedRows[0] ? matchedRows[0].eventDate : null,
      dimensions,
      measures
    });
  }
  return out;
}

// So sánh 2 danh sách mã kho (đã parseStkList) có PHẢI CÙNG 1 TẬP HỢP hay
// không (không quan tâm thứ tự) — dùng để phát hiện mã Điểm nào ĐÃ đổi kho
// (MaStkCu khác MaStkMoi) giữa 2 kỳ so sánh, xem
// compositeReportRunner.js:block.requireStkStability.
function stkListsMatch(a, b) {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every(v => setB.has(v));
}

// Dựng Map<BU_ID thật, mã Điểm> — CHỈ dùng giá trị admin khai TƯỜNG MINH
// trong etl.DiemStkMapping.BuId — KHÔNG (còn) tự suy "mã Điểm + 00" như
// trước (bản 6.98/6.99). Người dùng chỉ rõ: hậu tố "00" quan sát được qua
// SQL chỉ đúng cho các mẫu ĐÃ kiểm tra, KHÔNG phải quy tắc DSMART công bố
// áp dụng chung cho MỌI mã Điểm — tự suy cho mã CHƯA kiểm tra có rủi ro
// SAI ÂM THẦM (gộp sai doanh thu/giao dịch vào nhầm mã Điểm mà không ai
// biết để kiểm tra lại), còn nguy hiểm hơn hiện trống — xem "quy tắc mã
// BU_ID và STK_ID.md". Mã Điểm nào CHƯA khai BuId tường minh thì domain
// giaodich_chinhanh của mã đó KHÔNG xuất hiện trong lookup — rơi về "không
// có dữ liệu" (đúng hành vi mặc định của compositeReportRunner khi
// entityCode không khớp khối nào), CHỜ admin xác nhận qua SQL thật rồi
// điền vào bảng "Ánh xạ Điểm - STK_ID".
//
// CHỈ 1 GIÁ TRỊ DUY NHẤT DÙNG CHUNG CHO CẢ 2 KỲ — BU_ID là mã Điểm, KHÔNG
// THAY ĐỔI theo thời gian (xác nhận với người dùng, xem "quy tắc mã BU_ID
// và STK_ID.md"), KHÁC HẲN MaStkCu/MaStkMoi (kho CÓ thể đổi). Dùng để dịch
// entityCode thô (BU_ID) của domain giaodich_chinhanh về đúng mã Điểm
// TRƯỚC khi ghép với khối Doanh thu/Chỉ tiêu — xem
// lib/compositeReportRunner.js:block.mapBuIdToMaDiem. Mã Điểm nào khai 2
// BU_ID trùng nhau (hiếm, lỗi khai tay) thì entityCode SAU (theo thứ tự
// Map.entries()) ghi đè — không có cách nào phân biệt đúng/sai ở tầng này,
// admin cần tự sửa lại bảng Ánh xạ Điểm - STK_ID nếu gặp cảnh báo dữ liệu
// sai ở báo cáo.
function buildBuIdLookup(diemMapping) {
  const lookup = new Map();
  for (const [maDiem, info] of diemMapping) {
    if (!info.buId) continue;
    lookup.set(info.buId, maDiem);
  }
  return lookup;
}

// Dựng Map<STK_ID thô, {maDiem, tenSieuThi}> — CHIỀU NGƯỢC LẠI với
// remapRowsToDiem() (hàm đó CỘNG DỒN nhiều STK về 1 dòng/mã Điểm, dùng cho
// báo cáo TỔNG HỢP theo ngày) — hàm này CHỈ dịch tên, KHÔNG gộp dòng, dùng
// cho báo cáo CHI TIẾT theo từng dòng/chứng từ (vd đơn đặt hàng, bản 8.75)
// nơi 1 siêu thị có thể có NHIỀU dòng trong cùng 1 ngày (nhiều đơn/nhiều
// mặt hàng) mà KHÔNG được gộp lại — xem lib/purchaseOrderRunner.js. CHỈ
// dùng MaStkMoi (mã kho HIỆN TẠI) — dữ liệu vận hành (đơn hàng) không có
// khái niệm "cùng kỳ năm trước" như doanh thu, không cần tách STK cũ/mới.
// STK_ID khai trùng ở 2 mã Điểm khác nhau (hiếm, lỗi khai tay) thì mã Điểm
// SAU (theo thứ tự Map.entries()) ghi đè — cùng giới hạn đã biết như
// buildBuIdLookup() ở trên.
function buildStkIdLookup(diemMapping) {
  const lookup = new Map();
  for (const [maDiem, info] of diemMapping) {
    for (const stk of info.maStkMoi) lookup.set(stk, { maDiem, tenSieuThi: info.tenSieuThi });
  }
  return lookup;
}

// buildKhoStkIdSet (bản mới, 21/12/2026, theo yêu cầu người dùng — "Chuỗi
// định nghĩa 'Kho' không tính") — dựng Set<STK_ID thô> của MỌI mã Điểm khai
// LoaiChuoi='KHO', gồm CẢ MaStkCu LẪN MaStkMoi (KHÁC buildStkIdLookup() ở
// trên — hàm đó CHỈ lấy MaStkMoi, đúng cho báo cáo vận hành hiện tại, NHƯNG
// SAI nếu dùng để nhận diện Kho cho dữ liệu LỊCH SỬ/cùng-kỳ-năm-trước: 1 Kho
// đổi mã STK giữa 2 kỳ sẽ KHÔNG bị nhận diện ở kỳ cũ nếu chỉ tra MaStkMoi —
// review độc lập bắt lỗi THẬT này ở nganhHangBrgRunner.js/
// voucherThuHoiRunner.js, cùng gốc với fix đã làm ở pushSaleCore.js). DÙNG
// HÀM NÀY (KHÔNG dựng lại thủ công) ở MỌI nơi cần nhận diện "STK_ID này có
// phải Kho không", để tránh lặp lại đúng lỗi maStkCu đã bị bỏ sót.
function buildKhoStkIdSet(diemMapping) {
  const stkIds = new Set();
  for (const [, info] of diemMapping) {
    // .toUpperCase() — PHÒNG HỜ (bản mới, review độc lập) — hầu hết nơi
    // khác đọc LoaiChuoi đều chuẩn hoá hoa/thường trước khi so (xem
    // lib/kinhDoanhTuanRunner.js/forecastPostRunner.js/
    // coreZeroStockRunner.js) — giao diện hiện CHỈ cho chọn đúng chữ hoa
    // 'KHO' (DiemStkMappingPage.jsx), nhưng hàm này giờ DÙNG CHUNG cho 3
    // báo cáo khác nhau nên chuẩn hoá cho chắc, tránh 1 đường ghi dữ liệu
    // khác (SQL tay, import hàng loạt sau này) lỡ ghi "kho"/"Kho" khiến
    // Set này bỏ sót đúng mã Kho cần loại.
    if (String(info.loaiChuoi || '').toUpperCase() !== 'KHO') continue;
    for (const stk of info.maStkMoi) stkIds.add(stk);
    for (const stk of info.maStkCu) stkIds.add(stk);
  }
  // Kho đang khoá: chỉ loại mã chưa được khai lại cho siêu thị nào đang dùng.
  const locked = (diemMapping.lockedKho || []).flatMap(k => k.stkIds);
  if (locked.length) {
    const inUse = new Set([...diemMapping.values()].flatMap(info => [...info.maStkMoi, ...info.maStkCu]));
    for (const stk of locked) if (!inUse.has(stk)) stkIds.add(stk);
  }
  return stkIds;
}

// Mã Điểm của Kho, cho số liệu nhập tay theo Mã Điểm (chỉ tiêu).
function buildKhoMaDiemSet(diemMapping) {
  const active = [...diemMapping].filter(([, info]) => String(info.loaiChuoi || '').toUpperCase() === 'KHO').map(([maDiem]) => maDiem);
  return new Set([...active, ...(diemMapping.lockedKho || []).map(k => k.maDiem)]);
}

// Mã BU_ID của Kho, cho số liệu giao dịch (domain giaodich_chinhanh lưu BU_ID, không lưu STK_ID).
function buildKhoBuIdSet(diemMapping) {
  const isKho = (info) => String(info.loaiChuoi || '').toUpperCase() === 'KHO';
  const all = [...diemMapping.values()];
  const inUse = new Set(all.filter(info => !isKho(info)).map(info => info.buId).filter(Boolean));
  return new Set([...all.filter(isKho), ...(diemMapping.lockedKho || [])].map(k => k.buId).filter(b => b && !inUse.has(b)));
}

// storeScope (bản 8.51, app.UserStoreAccess — mảng MaDiem, hoặc null =
// "Toàn bộ") -> tập hợp STK_ID (kho) THẬT tương ứng, dùng để lọc trực tiếp
// theo MaChiNhanh/STK_ID ở các báo cáo KHÔNG qua compositeReportRunner.js
// (báo cáo đó đã tự xử lý __storeScope riêng — xem block.useDiemStkMapping).
// null -> trả về null (không lọc gì, đúng ý nghĩa "không giới hạn", PHÂN
// BIỆT RÕ với Set rỗng — Set rỗng nghĩa là CÓ giới hạn nhưng giới hạn đó
// chưa khớp kho thật nào, phải lọc về rỗng, không phải "xem hết").
async function resolveStoreScopeStkIds(storeScope) {
  if (!storeScope) return null;
  const diemMapping = await loadDiemStkMapping();
  const stkIds = new Set();
  for (const maDiem of storeScope) {
    const info = diemMapping.get(maDiem);
    if (!info) continue;
    for (const stk of info.maStkMoi) stkIds.add(stk);
  }
  return stkIds;
}


const loadKhoStkIds = async () => buildKhoStkIdSet(await loadDiemStkMapping());

// Điều kiện SQL loại Kho trên 1 cột STK_ID (dòng không có mã kho vẫn giữ). Trả null nếu chưa khai Kho nào.
function khoExclusionSql(request, column, khoStkIds, prefix = 'khoStk') {
  if (!khoStkIds || !khoStkIds.size) return null;
  const params = [...khoStkIds].map((stk, i) => {
    request.input(`${prefix}${i}`, sql.NVarChar(50), stk);
    return `@${prefix}${i}`;
  });
  return `(${column} IS NULL OR ${column} NOT IN (${params.join(', ')}))`;
}

// Báo cáo đọc thẳng domain (không có runner riêng) phải loại Kho: domain -> trường chứa mã kho STK_ID.
// Domain đặt hàng/nhập hàng KHÔNG có ở đây: người dùng chốt 22/12/2026 là giữ Kho, vì hàng có nhập về Kho.
const KHO_FIELD_BY_DOMAIN = {
  doanhthu_sku_nganhhang: 'STK_ID',
  banbuon_chitiet: 'STK_ID',
  tonkho_chitiet_sku: 'MaChiNhanh'
};
// SourceType được tính Kho (đặt hàng, nhập hàng, tổng hợp doanh thu), hoặc không đọc siêu thị theo cách này. SourceType
// khác đều phải tự loại Kho trong runner, và ô chọn siêu thị của nó không hiện Kho.
const KHO_ALLOWED_SOURCE_TYPES = new Set([
  'purchaseOrder', 'kehoachNhapHang', 'doanhThuTongHopHcrc', 'composite', 'externalApi', 'apiReport', 'apiRealtime'
]);
const isDirectDb = (definition) => !definition.sourceType || definition.sourceType === 'directDb';
const directDbKhoField = (definition) => (isDirectDb(definition) && KHO_FIELD_BY_DOMAIN[definition.domain]) || null;
const reportExcludesKho = (definition) => (isDirectDb(definition) ? !!directDbKhoField(definition) : !KHO_ALLOWED_SOURCE_TYPES.has(definition.sourceType));

module.exports = { buildKhoMaDiemSet, buildKhoBuIdSet, loadKhoStkIds, khoExclusionSql, directDbKhoField, reportExcludesKho, loadDiemStkMapping, remapRowsToDiem, stkListsMatch, buildBuIdLookup, buildStkIdLookup, buildKhoStkIdSet, resolveStoreScopeStkIds };
