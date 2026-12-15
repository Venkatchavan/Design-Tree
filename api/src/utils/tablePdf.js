import PDFDocument from 'pdfkit';

// Generic table PDF (A4 landscape by default) streamed to an express response.
//   sendTablePdf(res, {
//     title, subtitle?, filename?, columns: [{ key, label, width? }], rows: [{ [key]: value }],
//     orientation?: 'landscape' | 'portrait',
//   })
// Column widths are relative weights (default 1) scaled to the page width.
export function sendTablePdf(res, { title, subtitle = '', filename = 'report.pdf', columns, rows, orientation = 'landscape' }) {
  const margin = 24;
  const doc = new PDFDocument({ size: 'A4', layout: orientation, margin, bufferPages: true, info: { Title: title } });
  res.type('application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${String(filename).replace(/[^\w.-]+/g, '_')}"`);
  doc.pipe(res);
  const full = doc.page.width - margin * 2;
  const weight = columns.reduce((n, c) => n + (c.width ?? 1), 0);
  const widths = columns.map((c) => (full * (c.width ?? 1)) / weight);
  const cell = (v) => (v == null ? '' : String(v));
  const header = () => {
    doc.font('Helvetica-Bold').fontSize(15).fillColor('#172d3b').text(title, margin, margin);
    doc.font('Helvetica').fontSize(8).text(`Generated ${new Date().toISOString().slice(0, 10)} | ${rows.length} rows`, margin, margin + 23);
    if (subtitle) doc.text(subtitle, margin, margin + 36, { width: full });
    const top = margin + 56;
    let x = margin;
    columns.forEach((c, i) => { doc.font('Helvetica-Bold').fontSize(7).text(c.label, x, top, { width: widths[i] - 4 }); x += widths[i]; });
    doc.moveTo(margin, top + 15).lineTo(margin + full, top + 15).strokeColor('#b9c7cf').stroke();
    return top + 21;
  };
  let y = header();
  for (const row of rows) {
    doc.font('Helvetica').fontSize(7);
    const height = Math.max(16, ...columns.map((c, i) => doc.heightOfString(cell(row[c.key]), { width: widths[i] - 5 }) + 8));
    if (y + height > doc.page.height - 42) { doc.addPage(); y = header(); }
    let x = margin;
    columns.forEach((c, i) => { doc.font('Helvetica').fontSize(7).fillColor('#172d3b').text(cell(row[c.key]), x, y, { width: widths[i] - 5 }); x += widths[i]; });
    y += height;
    doc.moveTo(margin, y - 4).lineTo(margin + full, y - 4).strokeColor('#e0e6ea').stroke();
  }
  if (!rows.length) doc.font('Helvetica').fontSize(11).fillColor('#172d3b').text('No records match these filters.', margin, y);
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    doc.fontSize(8).text(`Page ${i + 1} of ${range.count}`, margin, doc.page.height - 36, { width: full, align: 'right', lineBreak: false });
  }
  doc.end();
}
