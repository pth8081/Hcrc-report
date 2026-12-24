// lib/permissions.js — Tra quyền của một user: vai trò, menu được thấy, báo
// cáo được chạy, Domain được tự khám phá (Báo cáo tự do, xem
// routes/adhocReports.js). Cache trong bộ nhớ TTL ngắn (không nhúng vào
// JWT) — để admin thu hồi/đổi quyền có hiệu lực gần như ngay, không phải
// chờ người dùng đăng xuất/đăng nhập lại (xem tài liệu kiến trúc, mục 07).
const { sql, getPool } = require('../db');
const { resolveMaDiemListForDepartment } = require('./departmentStoreMapping');
const { MARKER_DOMAIN } = require('./snapshotDay');

const CACHE_TTL_MS = 60 * 1000;
const cache = new Map(); // userId -> { expiresAt, context }

async function loadContext(userId) {
  const pool = await getPool('RP');

  const userResult = await pool.request()
    .input('id', sql.Int, userId)
    .query('SELECT Id, Username, FullName, IsActive, Department, WorkLocation, StoreScopeManuallySet FROM app.Users WHERE Id = @id');
  const user = userResult.recordset[0];
  if (!user || !user.IsActive) return null;

  const roleResult = await pool.request()
    .input('id', sql.Int, userId)
    .query(`
      SELECT r.Id, r.Code, r.Name, r.IsSystemRole, r.CanManageUserAccounts
      FROM app.UserRoles ur JOIN app.Roles r ON ur.RoleId = r.Id
      WHERE ur.UserId = @id
    `);
  const roles = roleResult.recordset;
  const isSystemRole = roles.some(r => r.IsSystemRole);
  // "Quyền hẹp" (bản 12.29) — kích hoạt tài khoản + gán vai trò THƯỜNG, xem
  // lib/auth.js:requireAccountManagerActor. isSystemRole LUÔN đi kèm quyền
  // này (Admin hệ thống đã có mọi quyền), không cần CanManageUserAccounts=1
  // riêng ở vai trò Admin.
  const canManageUserAccounts = isSystemRole || roles.some(r => r.CanManageUserAccounts);

  let menuCodes, reportIds, domains, dashboardGroupAccess;
  if (isSystemRole) {
    const allMenu = await pool.request().query('SELECT Code FROM app.MenuItems');
    const allReports = await pool.request().query('SELECT ReportId FROM app.ReportCatalog WHERE IsActive = 1');
    menuCodes = new Set(allMenu.recordset.map(r => r.Code));
    reportIds = new Set(allReports.recordset.map(r => r.ReportId));
    // null = bỏ qua hẳn lớp RoleDashboardGroupAccess (xem routes/dashboards.js) —
    // KHÁC reportIds/menuCodes ở trên (liệt kê sẵn TOÀN BỘ), vì nhóm sống
    // trong DefinitionJson.tiles (không có bảng danh mục để liệt kê "toàn bộ
    // nhóm hiện có" ở đây mà không quét lại JSON của mọi dashboard).
    dashboardGroupAccess = null;
    // Admin hệ thống thấy TOÀN BỘ Domain đang có dữ liệu thật trong DWH —
    // cùng tinh thần "bỏ qua RoleReportAccess" ở trên, áp dụng cho
    // app.RoleDomainAccess (Báo cáo tự do, xem routes/adhocReports.js).
    //
    // BỌC try/catch — hàm này chạy MỖI LẦN đăng nhập của tài khoản admin
    // (loadContext gọi ngay trong POST /api/auth/login ở server.js, TRƯỚC
    // khi đặt cookie phiên), nên DWH tạm thời không kết nối được (đổi cấu
    // hình sai/mất mạng — xem GẶP THẬT lúc rà soát: đổi thử DWH_SERVER sang
    // IP sai khiến MỌI admin không đăng nhập được, dù CSDL RP xác thực vẫn
    // bình thường) sẽ làm "Lỗi máy chủ" (500) chặn đứng đăng nhập, không chỉ
    // chặn tính năng phụ (Báo cáo tự do). Best-effort — domains rỗng khi DWH
    // lỗi vẫn cho đăng nhập, chỉ tạm ẩn danh sách Domain ở "Báo cáo tự do"
    // cho tới khi DWH kết nối lại (không cache thất bại — TTL 60s tự thử lại
    // ở lượt sau).
    try {
      const dwhPool = await getPool('DWH');
      const allDomains = await dwhPool.request().query('SELECT DISTINCT Domain FROM dwh.ReportFacts');
      domains = new Set(allDomains.recordset.map(r => r.Domain).filter(d => d !== MARKER_DOMAIN)); // mốc nội bộ, không phải số liệu
    } catch (err) {
      console.warn(`⚠️  [permissions] Không đọc được Domain từ DWH (đăng nhập vẫn tiếp tục, "Báo cáo tự do" tạm ẩn danh sách Domain): ${err.message}`);
      domains = new Set();
    }
  } else if (roles.length) {
    const roleIds = roles.map(r => r.Id);
    const menuReq = pool.request();
    const reportReq = pool.request();
    const domainReq = pool.request();
    const inClause = roleIds.map((id, i) => {
      menuReq.input(`r${i}`, sql.Int, id);
      reportReq.input(`r${i}`, sql.Int, id);
      domainReq.input(`r${i}`, sql.Int, id);
      return `@r${i}`;
    }).join(', ');

    const menuResult = await menuReq.query(`
      SELECT DISTINCT mi.Code
      FROM app.RoleMenuAccess rma JOIN app.MenuItems mi ON rma.MenuItemId = mi.Id
      WHERE rma.RoleId IN (${inClause})
    `);
    const reportResult = await reportReq.query(`
      SELECT DISTINCT ReportId FROM app.RoleReportAccess WHERE RoleId IN (${inClause})
    `);
    const domainResult = await domainReq.query(`
      SELECT DISTINCT Domain FROM app.RoleDomainAccess WHERE RoleId IN (${inClause})
    `);
    // MAX(CAST(bit AS INT)) theo (DashboardId, GroupKey) — user có THỂ có
    // nhiều vai trò, hợp theo kiểu "CHỈ CẦN 1 vai trò cho phép" (giống tinh
    // thần UNION của menuCodes/reportIds/domains ở trên, nhưng đây có 2 cờ
    // bit/nhóm nên phải GROUP BY + MAX thay vì DISTINCT đơn thuần).
    const dgaReq = pool.request();
    const dgaInClause = roleIds.map((id, i) => { dgaReq.input(`r${i}`, sql.Int, id); return `@r${i}`; }).join(', ');
    const dgaResult = await dgaReq.query(`
      SELECT DashboardId, GroupKey, MAX(CAST(CanView AS INT)) AS CanView, MAX(CAST(CanExport AS INT)) AS CanExport
      FROM app.RoleDashboardGroupAccess WHERE RoleId IN (${dgaInClause})
      GROUP BY DashboardId, GroupKey
    `);
    menuCodes = new Set(menuResult.recordset.map(r => r.Code));
    reportIds = new Set(reportResult.recordset.map(r => r.ReportId));
    domains = new Set(domainResult.recordset.map(r => r.Domain));
    dashboardGroupAccess = new Map(dgaResult.recordset.map(r => [
      `${r.DashboardId}::${r.GroupKey}`, { canView: !!r.CanView, canExport: !!r.CanExport }
    ]));
  } else {
    menuCodes = new Set();
    reportIds = new Set();
    domains = new Set();
    dashboardGroupAccess = new Map();
  }

  // Quyền CỘNG DỒN theo từng người (bản 8.48, theo yêu cầu người dùng) — UNION
  // thêm vào quyền theo Vai trò ở trên, KHÔNG áp dụng cho IsSystemRole (đã
  // thấy hết mọi thứ, union vào đây vô nghĩa, tốn 2 lượt truy vấn không cần
  // thiết mỗi lần đăng nhập admin). Xem app.UserReportAccess/
  // app.UserDashboardGroupAccess ở rp-db/schema.sql.
  //
  // userReportIds (bản 13.3, SỬA LỖI THẬT phát hiện qua review độc lập) —
  // TÁCH RIÊNG khỏi reportIds (không chỉ union vào đó) — báo cáo gán RIÊNG
  // cho 1 người qua app.UserReportAccess đã được THIẾT KẾ CHỦ Ý để hoạt
  // động ĐỘC LẬP với RoleMenuAccess (bản 8.48 — admin gán thẳng 1 báo cáo
  // cho 1 người KHÔNG CẦN vai trò của người đó có quyền vào cả nhóm chứa
  // báo cáo đó). routes/reports.js dùng tập này để BỎ QUA lớp kiểm tra
  // menuCodes (thêm ở bản 13.3 cho cây menu) ĐÚNG với những báo cáo đến từ
  // UserReportAccess — không áp dụng "phải có quyền vào cả nhóm" cho
  // trường hợp gán riêng từng người này.
  const userReportIds = new Set();
  if (!isSystemRole) {
    const userReportResult = await pool.request().input('id', sql.Int, userId)
      .query('SELECT ReportId FROM app.UserReportAccess WHERE UserId = @id');
    for (const r of userReportResult.recordset) {
      reportIds.add(r.ReportId);
      userReportIds.add(r.ReportId);
    }

    const userDgaResult = await pool.request().input('id', sql.Int, userId)
      .query('SELECT DashboardId, GroupKey, CanView, CanExport FROM app.UserDashboardGroupAccess WHERE UserId = @id');
    for (const r of userDgaResult.recordset) {
      const key = `${r.DashboardId}::${r.GroupKey}`;
      const existing = dashboardGroupAccess.get(key) || { canView: false, canExport: false };
      dashboardGroupAccess.set(key, {
        canView: existing.canView || !!r.CanView,
        canExport: existing.canExport || !!r.CanExport
      });
    }
  }

  // Phạm vi dữ liệu theo siêu thị (bản 8.51, theo yêu cầu người dùng — xem
  // app.UserStoreAccess) — null = "Toàn bộ" (không giới hạn, mặc định AN
  // TOÀN — xem rp-db/schema.sql), mảng MaDiem = CHỈ được xem đúng (các) siêu
  // thị đó. KHÔNG áp dụng cho IsSystemRole (Admin LUÔN thấy hết, bất kể lỡ
  // có dòng app.UserStoreAccess nào gán nhầm — phòng thủ chiều sâu, giống
  // cách reportIds/domains bỏ qua hẳn bảng Role* ở trên cho vai trò này).
  // app.UserStoreAccess admin TỰ TAY gán LUÔN ƯU TIÊN — chỉ tự suy ở dưới
  // khi bảng này CHƯA có dòng nào cho user.
  let storeScope = null;
  if (!isSystemRole) {
    const storeResult = await pool.request().input('id', sql.Int, userId)
      .query('SELECT MaDiem FROM app.UserStoreAccess WHERE UserId = @id');
    if (storeResult.recordset.length) storeScope = storeResult.recordset.map(r => r.MaDiem);
  }

  // Tự suy phạm vi từ Department (bản 12.25, SỬA LỖI THẬT — theo báo cáo
  // người dùng: tài khoản "Siêu Thị" KHÔNG được admin tự tay gán gì ở
  // app.UserStoreAccess (mặc định "Toàn bộ") vẫn xem được TOÀN BỘ dữ liệu
  // mọi siêu thị ở báo cáo Voucher — trong khi người dùng đã cố tình đồng
  // bộ "Department" từ HCRC Workspace khớp ĐÚNG tên siêu thị ở "Ánh xạ Điểm
  // - STK_ID", kỳ vọng hệ thống TỰ hiểu luôn, KHÔNG cần admin vào tay gán
  // "Phạm vi dữ liệu" cho TỪNG người — trước đây resolveMaDiemForDepartment()
  // CHỈ dùng làm gợi ý hiển thị ở trang "Người dùng" (routes/users.js:GET
  // /:id/store-access), KHÔNG tầng nào áp dụng để lọc dữ liệu thật).
  // CHỈ áp dụng khi (1) Admin CHƯA BAO GIỜ tự tay lưu màn "Phạm vi dữ liệu"
  // cho người này (`StoreScopeManuallySet = 0` — PHÂN BIỆT RÕ với "Admin
  // ĐÃ CHỦ ĐỘNG bỏ tick hết để trả về Toàn bộ tường minh", 2 trường hợp
  // ĐỀU cho `storeScope === null` nếu chỉ xét theo số dòng UserStoreAccess
  // — SỬA LỖI THẬT phát hiện qua review độc lập: thiếu cờ này sẽ khiến
  // quyết định "Toàn bộ" tường minh của Admin bị ÂM THẦM ghi đè ngược lại
  // về đúng siêu thị ở lượt tải quyền kế tiếp, xem routes/users.js:PUT
  // /:id/store-access) và (2) WorkLocation = "Siêu Thị" (ĐÚNG điều kiện đã
  // dùng cho gợi ý ở routes/users.js — tránh suy nhầm phạm vi cho nhân
  // viên văn phòng/HO chỉ vì tên Phòng ban trùng tên 1 siêu thị nào đó).
  if (!isSystemRole && storeScope === null && !user.StoreScopeManuallySet && user.WorkLocation === 'Siêu Thị') {
    // resolveMaDiemListForDepartment() (lib/departmentStoreMapping.js) tự
    // tách sẵn 1 Department gộp NHIỀU Mã Điểm theo dấu phẩy (mirror ĐÚNG
    // cách lib/doanhThuTongHopHcrcRunner.js:fetchStaffCountByMaDiem() đã
    // xử lý cho CHÍNH field Department này — dùng CHUNG 1 hàm, KHÔNG tự
    // tách riêng ở đây nữa).
    const resolved = await resolveMaDiemListForDepartment(user.Department);
    if (resolved.length) storeScope = resolved;
  }

  return {
    userId: user.Id,
    username: user.Username,
    fullName: user.FullName,
    roles: roles.map(r => ({ id: r.Id, code: r.Code, name: r.Name })),
    isSystemRole,
    canManageUserAccounts,
    menuCodes,
    reportIds,
    userReportIds,
    domains,
    dashboardGroupAccess,
    storeScope
  };
}

async function getUserContext(userId) {
  const cached = cache.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.context;

  const context = await loadContext(userId);
  if (context) cache.set(userId, { expiresAt: Date.now() + CACHE_TTL_MS, context });
  else cache.delete(userId);
  return context;
}

// Gọi khi sửa quyền của MỘT user (đổi vai trò) — buộc lần đọc kế tiếp làm
// mới ngay, không chờ hết TTL.
function invalidateUser(userId) {
  cache.delete(userId);
}

// Gọi khi sửa MỘT vai trò (RoleMenuAccess/RoleReportAccess) — có thể ảnh
// hưởng nhiều user cùng lúc, không biết trước là ai, nên xoá sạch cache.
function invalidateAll() {
  cache.clear();
}

module.exports = { getUserContext, invalidateUser, invalidateAll };
