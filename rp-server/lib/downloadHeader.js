// res.attachment() của Express chỉ gửi tên file chuẩn UTF-8 (filename*) khi có
// chữ ngoài Latin-1; tên chỉ gồm "á/à/ý..." (vd "Báo cáo ASM") bị gửi dạng thô và
// méo chữ ở trình duyệt. Hàm này LUÔN gửi filename*, kèm bản không dấu dự phòng.
function setDownloadName(res, fileName) {
  const ascii = fileName.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[–—]/g, '-').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '');
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`);
}

module.exports = { setDownloadName };
