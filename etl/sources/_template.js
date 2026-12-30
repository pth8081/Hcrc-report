// sources/_template.js — MẪU connector "tuỳ biến" (job Type="custom" trong
// etl-admin/) — dùng khi việc đồng bộ cần join nhiều bảng, tính toán, hay
// logic nghiệp vụ riêng mà kiểu đồng bộ "theo bảng" (Type="table", cấu hình
// hoàn toàn qua giao diện, không cần file này) không làm được — xem tài
// liệu kiến trúc "Quản Trị ETL HCRC", mục 02.
//
// Đây KHÔNG phải nguồn thật, không được require trong sources/index.js.
// Cách thêm một connector mới:
//
//   1. Copy file này thành sources/<ten-nguon>.js
//   2. Đổi key / label / envPrefix / domain cho đúng nguồn thật
//   3. Sửa extract() — câu SQL đúng bảng/cột thật. BẮT BUỘC lọc theo
//      "WHERE UpdatedAt > @lastSyncedAt" và SELECT kèm cột UpdatedAt (dùng để
//      cập nhật mốc đồng bộ sau khi chạy xong — xem jobs/runSync.js).
//   4. Sửa transform() — map 1 dòng nguồn thành đúng khuôn dwh.ReportFacts.
//   5. Thêm require('./<ten-nguon>') vào mảng trong sources/index.js.
//   6. Thêm khối SRC_<TEN>_... vào .env (xem cuối .env.example) — cấp một tài
//      khoản SQL CHỈ ĐỌC trên máy chủ nguồn đó.
//   7. Trên etl-admin/ (trang "Đồng bộ") tạo job mới, Type="custom",
//      CustomConnectorKey = đúng "key" khai báo dưới đây — quản lý lịch
//      chạy/bật-tắt/xem log qua giao diện như mọi job khác, chỉ khác câu
//      SQL/logic chuyển đổi vẫn nằm trong file này, không phải trên CSDL.
//
// Nguồn chưa có cột UpdatedAt đáng tin cậy? Vẫn viết connector được — extract()
// có thể so khớp khoá chính thay vì lọc theo thời gian — nhưng cần bàn trước vì
// ảnh hưởng tải lên máy chủ nguồn mỗi lượt chạy.
//
// TÁI DÙNG 1 "Nguồn dữ liệu" đã cấu hình sẵn qua etl-admin (vd "DSMART16 -
// Live") thay vì xin 1 tài khoản .env riêng (bản mới, xem connector
// sources/truyXuatHangHoa.js) — bỏ hẳn dòng `envPrefix` ở dưới (đừng khai
// gì cả). jobs/runSync.js tự nhận ra thiếu envPrefix và dùng
// `getConnection(job.DataSourceId)` (CÙNG cơ chế Type="table"/"push") thay
// vì `getPool(envPrefix)` — job VẪN CẦN 1 `DataSourceId` hợp lệ (cột NOT
// NULL ở etl.SyncJobs), chỉ KHÔNG dùng `envPrefix` nữa. Giao diện etl-admin
// (trang "Đồng bộ", tab "Tuỳ biến") HIỆN CHƯA có ô chọn "Nguồn dữ liệu" cho
// Type="custom" (chỉ có ở tab "Theo bảng") — tạo job kiểu này PHẢI qua
// script seed (INSERT thẳng `etl.SyncJobs` kèm đúng DataSourceId, xem
// scripts/seedTruyXuatHangHoaSync.js), chưa tạo được qua giao diện.
const { sql } = require('../db');

module.exports = {
  key: 'vidu', // định danh duy nhất — dùng làm SourceSystem trong dwh.ReportFacts
               // và CustomConnectorKey khi tạo job trên etl-admin/
  label: 'Ví dụ — đổi tên thật khi copy file này',
  envPrefix: 'SRC_VIDU', // khớp đúng với biến .env: SRC_VIDU_SERVER, SRC_VIDU_DATABASE, ...
  domain: 'ViDu', // gợi ý mặc định cho TargetDomain khi tạo job — vẫn chọn lại được trên giao diện

  // Lấy lịch sử dài thì có thể trả { rows, maxUpdatedAt, hasMore, readBackTo } và nhận thêm tham số thứ 3 `readBackTo`, xem truyXuatHangHoa.js (bản 16.5).
  async extract(pool, lastSyncedAt) {
    const result = await pool.request()
      .input('lastSyncedAt', sql.DateTime2, lastSyncedAt)
      .query(`
        SELECT MaHoSo, TenPhongBan, NgayPhatSinh, GiaTri, UpdatedAt
        FROM dbo.BangViDu
        WHERE UpdatedAt > @lastSyncedAt
        ORDER BY UpdatedAt ASC
      `);
    return result.recordset;
  },

  transform(row) {
    return {
      sourceSystem: this.key,
      domain: this.domain,
      entityCode: row.MaHoSo,
      eventDate: row.NgayPhatSinh,
      dimensions: { deptName: row.TenPhongBan },
      measures: { giaTri: row.GiaTri }
    };
  }
};
