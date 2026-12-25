// lib/storeStock.js — Tồn ước tính hôm nay (tồn cuối hôm qua - bán hôm nay) cộng các kho của cùng 1 siêu thị, mỗi mã hàng 1 dòng (bản 14.97). Dùng
// cho "Cảnh báo hàng tồn", "Tồn kho theo ngưỡng".

/**
 * candidates: [{ entityCode, MaChiNhanh, TenChiNhanh, MaHangHienThi, ... }]. storeOf(mã kho) -> { key, name }.
 * Trả [{ first: dòng đầu tiên có tồn, entityCodes, maKho, tenKho, tonKho }]. Kho chưa có tồn hôm qua (chưa từng đồng bộ) thì bỏ qua kho đó.
 */
function sumStockByStore({ candidates, yesterdayStockByEntity, todaySalesByEntity, storeOf }) {
  const groups = new Map();
  for (const c of candidates) {
    const yesterdayStock = yesterdayStockByEntity.get(c.entityCode);
    if (yesterdayStock === undefined || yesterdayStock === null) continue;
    const store = storeOf(c.MaChiNhanh);
    const key = `${store.key}|${c.MaHangHienThi || c.entityCode}`;
    const group = groups.get(key) || { first: c, storeName: store.name, entityCodes: [], stkIds: new Set(), tonKho: 0 };
    group.entityCodes.push(c.entityCode);
    group.stkIds.add(c.MaChiNhanh);
    group.tonKho += yesterdayStock - (todaySalesByEntity.get(c.entityCode) || 0);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ first, storeName, entityCodes, stkIds, tonKho }) => {
    const kho = first.TenChiNhanh || first.MaChiNhanh;
    return { first, entityCodes, maKho: [...stkIds].sort().join(', '), tenKho: stkIds.size > 1 ? storeName || kho : kho, tonKho };
  });
}

module.exports = { sumStockByStore };
