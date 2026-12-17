// lib/reportHeavyDataCache.js — bản 14.10, theo yêu cầu người dùng
// 17/12/2026 ("xử lý dứt điểm báo cáo Forecast Post + Top 200 Sale" —
// "Xuất Excel/PDF gộp tất cả sheet" timeout dù "Lọc" 1 sheet vẫn chạy
// được) — NGUYÊN NHÂN: route POST /:reportId/export-sheets
// (routes/reports.js) chạy TUẦN TỰ `runDefinition()` cho TỪNG sheet —
// với Forecast Post (2 sheet "Ma hang"/"Chi tiết theo siêu thị") và Top
// 200 Sale (2 sheet "Top doanh thu"/"Top số lượng"), MỖI sheet tự quét
// LẠI TOÀN BỘ dữ liệu thô NẶNG NHẤT (365 ngày × hàng trăm mã hàng) dù 2
// sheet dùng CHUNG gần như toàn bộ dữ liệu thô đó, chỉ khác cách tổng
// hợp/sắp xếp CUỐI CÙNG — nên "Xuất gộp tất cả sheet" tốn gấp ĐÔI thời
// gian so với "Lọc" (chỉ 1 sheet).
//
// ĐÍNH CHÍNH ngay trong bản 14.10 (phát hiện qua review độc lập) — bản
// ĐẦU dùng 1 cache TTL 20 PHÚT dùng CHUNG cho MỌI lượt gọi (kể cả "Lọc"
// 1 sheet bình thường trên web, không chỉ "Xuất gộp") — gây lộ dữ liệu
// CŨ cho người dùng bấm "Lọc" lại sau khi admin vừa sửa Chỉ tiêu/Giá bán ở
// etl-admin, tới 20 phút sau mới thấy số mới. SỬA LẠI HẲN kiến trúc:
// KHÔNG còn cache module-level/TTL nào cả — mỗi lượt gọi
// POST /:reportId/export-sheets (routes/reports.js) tự tạo 1
// `createRequestCache()` MỚI HOÀN TOÀN, chỉ sống trong ĐÚNG phạm vi 1
// request đó (truyền xuống qua `filterValues.__heavyDataCache`, mirror
// đúng cách `__storeScope` đã truyền qua filterValues từ trước) — sheet
// SAU trong CÙNG 1 lượt "Xuất gộp" tái sử dụng NGAY kết quả sheet TRƯỚC
// (vừa load trong chính request này), nhưng "Lọc" 1 sheet bình thường
// trên web (không đi qua /export-sheets, không có `__heavyDataCache`
// trong filterValues) LUÔN tự tải lại dữ liệu MỚI NHẤT, Y HỆT hành vi
// TRƯỚC KHI có bản 14.10 — không còn rủi ro dữ liệu cũ nào cho "Lọc".
// createRequestCache() — gọi 1 LẦN DUY NHẤT ở ĐẦU route /export-sheets
// (KHÔNG phải module-level singleton — mỗi request tạo instance RIÊNG,
// tự bị thu dọn (garbage-collected) khi request kết thúc, không cần TTL/
// giới hạn số entry gì cả vì vòng đời vốn đã rất ngắn, chỉ vài sheet/
// request).
function createRequestCache() {
  const store = new Map(); // key (string) -> promise

  // getOrLoad(key, loader) — `loader` là 1 async function KHÔNG NHẬN
  // THAM SỐ (đóng gói sẵn tham số thật qua closure ở nơi gọi). Nếu 2 lời
  // gọi tới CÙNG key (hiếm, nhưng có thể xảy ra nếu sau này có request
  // chạy song song nhiều sheet) xảy ra gần như CÙNG LÚC trước khi
  // loader() đầu tiên xong, lời gọi SAU vẫn dùng chung ĐÚNG 1 promise
  // đang chạy, không gọi loader() 2 lần.
  function getOrLoad(key, loader) {
    const hit = store.get(key);
    if (hit) return hit;

    const promise = loader();
    store.set(key, promise);
    // Không cache LỖI — nếu loader() lỗi, xoá khỏi cache để lượt gọi SAU
    // (vẫn trong CÙNG request, vd exportPdf() dùng Promise.all ở sheet
    // khác) được thử lại từ đầu, không tiếp tục ăn lỗi CŨ. CHỈ xoá nếu
    // entry hiện tại VẪN ĐÚNG LÀ promise này (không xoá nhầm 1 entry MỚI
    // hơn đã ghi đè lên key đó) — dù với cache KHÔNG TTL, tình huống này
    // gần như không thể xảy ra, vẫn giữ kiểm tra cho AN TOÀN. (Hiện tại
    // route /export-sheets gọi TUẦN TỰ từng sheet — nhánh retry-sau-lỗi
    // này CHƯA có lượt gọi thật nào kích hoạt, chỉ phòng xa cho sau này
    // nếu có nơi gọi `getOrLoad()` song song cùng 1 key.)
    promise.catch(() => {
      if (store.get(key) === promise) store.delete(key);
    });
    return promise;
  }

  return { getOrLoad };
}

// withRequestCache(requestCache, key, loader) — tiện ích dùng ở
// forecastPostRunner.js/top200SaleRunner.js: nếu `requestCache` CÓ (route
// /export-sheets đã truyền `__heavyDataCache` qua filterValues) thì cache
// theo `key`; nếu KHÔNG (lượt "Lọc" 1 sheet bình thường trên web, hoặc 1
// SourceType khác không truyền field này) thì gọi thẳng `loader()`, KHÔNG
// cache gì cả — luôn trả về dữ liệu MỚI NHẤT.
async function withRequestCache(requestCache, key, loader) {
  if (!requestCache) return loader();
  return requestCache.getOrLoad(key, loader);
}

module.exports = { createRequestCache, withRequestCache };
