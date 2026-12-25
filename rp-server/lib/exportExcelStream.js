// lib/exportExcelStream.js — Ghi file Excel lớn theo kiểu cuốn chiếu (bản 14.95): ghi xong dòng nào thì giải phóng dòng đó. Cách thường của ExcelJS giữ cả file
// trong bộ nhớ, file 400.000 dòng tốn hơn 3GB và chạy nhiều phút.
//
// ExcelJS 4.4 chưa hỗ trợ chèn ảnh khi ghi cuốn chiếu (addImage chỉ có ở Workbook thường), nên phần ảnh ở đây tự ghi drawing XML qua các hàm nội bộ của thư
// viện. Nâng cấp ExcelJS thì phải thử lại xuất gộp báo cáo "Chân dung khách hàng" (sheet có biểu đồ).
const { Writable } = require('stream');
const ExcelJS = require('exceljs');

const EMU_PER_PIXEL = 9525;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function drawingXml(images) {
  const anchors = images.map(({ row, width, height }, i) => `<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>180000</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>60000</xdr:rowOff></xdr:from>`
    + `<xdr:ext cx="${width * EMU_PER_PIXEL}" cy="${height * EMU_PER_PIXEL}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 1}" name="Picture ${i + 1}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>`
    + `<xdr:blipFill><a:blip xmlns:r="${REL}" r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`
    + '<xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>').join('');
  return `${XML}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anchors}</xdr:wsDr>`;
}

function createStreamWorkbook() {
  const chunks = [];
  const output = new Writable({ write(chunk, encoding, done) { chunks.push(chunk); done(); } });
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: true });
  const drawings = [];

  // images = [{ buffer (png), row (từ 0), width, height }] theo pixel.
  function addImageSheet(name, images) {
    const sheet = workbook.addWorksheet(name);
    const id = drawings.length + 1;
    const media = images.map(img => workbook.getImage(workbook.addImage({ buffer: img.buffer, extension: 'png' })).name);
    workbook.zip.append(drawingXml(images), { name: `xl/drawings/drawing${id}.xml` });
    workbook.zip.append(`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${media.map((m, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/image" Target="../media/${m}"/>`).join('')}</Relationships>`,
      { name: `xl/drawings/_rels/drawing${id}.xml.rels` });
    drawings.push(`<Override PartName="/xl/drawings/drawing${id}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
    const relId = sheet._sheetRelsWriter.addRelationship({ Type: `${REL}/drawing`, Target: `../drawings/drawing${id}.xml` });
    sheet._writeLegacyData = () => sheet._write(`<drawing r:id="${relId}"/>`); // đúng vị trí thẻ <drawing> trong XML của sheet
    sheet.commit();
  }

  async function finish() {
    if (drawings.length) {
      // Danh sách loại file (Content_Types) do thư viện tự sinh, không biết tới drawing.
      const append = workbook.zip.append.bind(workbook.zip);
      workbook.zip.append = (content, options) => append(
        options.name === '[Content_Types].xml' ? content.replace('</Types>', `${drawings.join('')}</Types>`) : content, options);
    }
    await workbook.commit();
    return Buffer.concat(chunks);
  }

  return { workbook, addImageSheet, finish };
}

module.exports = { createStreamWorkbook };
