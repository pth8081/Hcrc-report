// lib/targetCompare.js — So chỉ tiêu doanh thu THÁNG nhập ở 2 trang (bản 14.97, người dùng chốt 25/12/2026): "Chỉ tiêu HCRC" (theo ngày, cộng cả tháng) và "Chỉ tiêu Doanh thu
// MTD theo kế hoạch" (theo tháng). 2 trang phục vụ 2 báo cáo khác nhau nên chỉ NHẮC khi lệch, không tự sửa số nào.
const { sql } = require('../db');

const DAILY_DOMAIN = 'sales-targets-hcrc';
const MONTHLY_DOMAIN = 'sales-targets-doanhthu-mtd';
const COMPARED_DOMAINS = new Set([DAILY_DOMAIN, MONTHLY_DOMAIN]);
const MIN_DIFF = 1000; // chỉ tiêu ngày đã bỏ phần lẻ, cộng 31 ngày có thể hụt vài chục đồng

// Từ tháng trước trở đi. Trả [{ maSieuThi, thang, theoNgay, soNgay, soNgayTrongThang, theoThang }], lệch nhiều xếp trước.
async function compareMonthlyTargets(pool, now = new Date()) {
  const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const from = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() - 1, 1));
  const result = await pool.request()
    .input('daily', sql.VarChar(50), DAILY_DOMAIN).input('monthly', sql.VarChar(50), MONTHLY_DOMAIN).input('from', sql.Date, from)
    .query(`
      WITH t AS (
        SELECT Domain, RTRIM(EntityCode) AS MaSieuThi, CONVERT(char(7), PeriodMonth, 126) AS Thang,
               TRY_CAST(JSON_VALUE(TargetsJson, '$.ChiTieuDoanhThu') AS DECIMAL(19,2)) AS Tien
        FROM dwh.SalesTargets
        WHERE Domain IN (@daily, @monthly) AND PeriodMonth >= @from AND ISNULL(JSON_VALUE(TargetsJson, '$.TrangThai'), '') <> 'DaDong'
      )
      SELECT m.MaSieuThi, m.Thang, d.Tien AS TheoNgay, d.SoNgay, m.Tien AS TheoThang
      FROM (SELECT MaSieuThi, Thang, SUM(Tien) AS Tien FROM t WHERE Domain = @monthly AND Tien IS NOT NULL GROUP BY MaSieuThi, Thang) m
      JOIN (SELECT MaSieuThi, Thang, SUM(Tien) AS Tien, COUNT(*) AS SoNgay FROM t WHERE Domain = @daily AND Tien IS NOT NULL GROUP BY MaSieuThi, Thang) d
        ON d.MaSieuThi = m.MaSieuThi AND d.Thang = m.Thang
      WHERE ABS(m.Tien - d.Tien) >= ${MIN_DIFF}
      ORDER BY m.Thang, ABS(m.Tien - d.Tien) DESC
    `);
  return result.recordset.map(r => {
    const [y, mo] = r.Thang.split('-').map(Number);
    return {
      maSieuThi: r.MaSieuThi, thang: r.Thang, theoNgay: Number(r.TheoNgay), theoThang: Number(r.TheoThang),
      soNgay: r.SoNgay, soNgayTrongThang: new Date(Date.UTC(y, mo, 0)).getUTCDate()
    };
  });
}

module.exports = { compareMonthlyTargets, COMPARED_DOMAINS };
