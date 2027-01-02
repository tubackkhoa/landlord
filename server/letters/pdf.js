// Makes a PDF from the plain text of a letter
import PDFDocument from 'pdfkit';

// pdfkit's own fonts only know Western characters; the rest would come out as wrong letters
export const plain = s =>
  s
    .normalize('NFC')
    .replace(/[^\n\x20-\x7e\xa0-\xff–—‘’“”•…€]/g, c => c.normalize('NFD').replace(/[^\x20-\x7e]/g, '') || '?');

export function pdf(title, text, { draft, footer } = {}) {
  return new Promise((ok, no) => {
    const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 56, bottom: 64, left: 56, right: 56 },
        bufferPages: true,
        info: { Title: plain(title) },
      }),
      out = [];
    doc.on('data', x => out.push(x));
    doc.on('end', () => ok(Buffer.concat(out)));
    doc.on('error', no);
    doc.font('Helvetica-Bold').fontSize(18).text(plain(title)).moveDown(0.8);
    for (const line of plain(text).split('\n')) {
      if (line.startsWith('# '))
        doc.moveDown(0.6).font('Helvetica-Bold').fontSize(12).text(line.slice(2)).moveDown(0.2);
      else if (line.startsWith('- '))
        doc
          .font('Helvetica')
          .fontSize(10.5)
          .text(`•  ${line.slice(2)}`, { indent: 10, lineGap: 2 });
      else if (line.trim()) doc.font('Helvetica').fontSize(10.5).text(line, { lineGap: 2 }).moveDown(0.3);
    }
    const { count } = doc.bufferedPageRange();
    for (let i = 0; i < count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0;
      if (draft)
        doc
          .save()
          .rotate(-50, { origin: [297, 421] })
          .font('Helvetica-Bold')
          .fontSize(110)
          .fillColor('#999', 0.18)
          .text('DRAFT', 90, 370, { lineBreak: false })
          .restore();
      doc
        .fillColor('#666', 1)
        .font('Helvetica')
        .fontSize(8)
        .text(plain(`${footer ? footer + '   ' : ''}Page ${i + 1} of ${count}`), 56, 800, { lineBreak: false });
    }
    doc.end();
  });
}

export const sendPdf = (res, name, buffer) => {
  res.setHeader('content-type', 'application/pdf');
  res.setHeader('content-disposition', `inline; filename="${name}.pdf"`);
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('cache-control', 'private, no-store');
  res.send(buffer);
};
