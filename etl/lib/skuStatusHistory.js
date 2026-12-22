// Domain `pmh_full_barcode` chỉ giữ trạng thái MỚI NHẤT của mỗi mã hàng
// (KeepHistory=0) nên không biết mã nào vừa bị khoá/mở lại. Sau mỗi lượt đồng
// bộ domain đó, ghi thêm 1 dòng vào dwh.SkuStatusHistory cho mỗi mã CÓ TRẠNG
// THÁI KHÁC lần ghi trước (lượt đầu tiên ghi mọi mã, làm mốc).
const SOURCE_DOMAIN = 'pmh_full_barcode';

// Mã hàng có nhiều barcode (nhiều dòng) — barcode đã xoá ở nguồn vẫn còn dòng cũ
// trong DWH với trạng thái cũ, nên chỉ lấy dòng đồng bộ gần nhất của mỗi mã.
const CAPTURE_SQL = `
  WITH Facts AS (
    SELECT LTRIM(RTRIM(JSON_VALUE(Dimensions, '$.MaHangHienThi'))) AS MaHang,
           LTRIM(RTRIM(JSON_VALUE(Dimensions, '$.TrangThai'))) AS TrangThai,
           EventDate, SyncedAt, Id
    FROM dwh.ReportFacts
    WHERE Domain = '${SOURCE_DOMAIN}'
  ),
  Cur AS (
    SELECT MaHang, TrangThai,
           ROW_NUMBER() OVER (PARTITION BY MaHang ORDER BY EventDate DESC, SyncedAt DESC, Id DESC) AS rn
    FROM Facts
    WHERE MaHang <> '' AND TrangThai <> ''
  ),
  Prev AS (
    SELECT MaHang, TrangThai, ROW_NUMBER() OVER (PARTITION BY MaHang ORDER BY Id DESC) AS rn
    FROM dwh.SkuStatusHistory
  )
  INSERT INTO dwh.SkuStatusHistory (MaHang, TrangThai)
  SELECT c.MaHang, c.TrangThai
  FROM Cur c
  LEFT JOIN Prev p ON p.MaHang = c.MaHang AND p.rn = 1
  WHERE c.rn = 1 AND (p.MaHang IS NULL OR p.TrangThai <> c.TrangThai);
`;

async function captureSkuStatusHistory(dwhPool) {
  const result = await dwhPool.request().query(CAPTURE_SQL);
  return result.rowsAffected[result.rowsAffected.length - 1] || 0;
}

module.exports = { SOURCE_DOMAIN, captureSkuStatusHistory };
