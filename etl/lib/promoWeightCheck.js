// lib/promoWeightCheck.js — Trang nhập "Chiến dịch khuyến mãi" (BRG Weekly Post): câu nhắc khi siêu thị thiếu trọng số (bản 14.97).
// Báo cáo chia chỉ tiêu cả chuỗi về siêu thị theo trọng số, thiếu thì chỉ tiêu của siêu thị đó bằng 0, thiếu cả loại chuỗi thì mất hẳn. rp-server/lib/brgWeeklyPostCore.js:weightWarnings()
// có câu nhắc tương tự trên báo cáo, sửa thì sửa cả 2.
const inScope = (scope, loaiChuoi) => loaiChuoi !== 'KHO'
  && (scope === 'Mart' ? loaiChuoi === 'MART' : scope === 'MiniMart' ? loaiChuoi === 'MINIMART' : true);

// skus: dòng dwh.PromoCampaignSkus; weights: Map(mã điểm -> trọng số); stores: [{ maDiem, tenSieuThi, loaiChuoi }] đang hoạt động.
function describeMissingWeights({ skus, weights, stores }) {
  if (!stores.length) return [];
  const codesByScope = new Map();
  const add = (scope, maHang, ...targets) => {
    if (!targets.some(Boolean)) return;
    if (!codesByScope.has(scope)) codesByScope.set(scope, new Set());
    codesByScope.get(scope).add(maHang);
  };
  for (const s of skus) {
    const split = [s.SoLuongKeHoachMart, s.DoanhThuKeHoachMart, s.SoLuongKeHoachMini, s.DoanhThuKeHoachMini];
    if (split.some(v => v !== null && v !== undefined)) {
      add('Mart', s.MaHang, split[0], split[1]);
      add('MiniMart', s.MaHang, split[2], split[3]);
    } else add(s.ApplyScope || 'All', s.MaHang, s.SoLuongKeHoachTotal, s.DoanhThuKeHoachTotal);
  }

  const out = [], missing = new Map();
  for (const [scope, codes] of codesByScope) {
    const applied = stores.filter(st => inScope(scope, st.loaiChuoi));
    const without = applied.filter(st => !(weights.get(st.maDiem) > 0));
    const chain = scope === 'All' ? '' : ` ${scope}`;
    if (without.length === applied.length) {
      out.push(`Chưa có siêu thị${chain} nào có trọng số, trong khi ${codes.size} mã hàng${chain ? ` áp dụng${chain}` : ''} có chỉ tiêu. Báo cáo sẽ thiếu toàn bộ chỉ tiêu này ở các dòng siêu thị. Thêm mã điểm vào sheet "Trong so sieu thi" rồi nhập lại.`);
    } else for (const st of without) missing.set(st.maDiem, `${st.maDiem} ${st.tenSieuThi || '(chưa khai tên)'}`);
  }
  if (missing.size) {
    const names = [...missing.values()].sort();
    out.push(`${missing.size} siêu thị chưa có trọng số, hoặc trọng số bằng 0, nên chỉ tiêu trên báo cáo bằng 0: ${names.slice(0, 20).join(', ')}${names.length > 20 ? '...' : ''}. Siêu thị không tham gia chương trình thì bỏ qua.`);
  }
  return out;
}

module.exports = { describeMissingWeights };
