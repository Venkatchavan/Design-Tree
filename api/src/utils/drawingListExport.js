import PDFDocument from 'pdfkit';
import XLSX from 'xlsx';

// PDF / Excel output of the Drawing List report model built by
// utils/drawingListReport.js. Both follow the printed report layout:
// SL NO | Branch / section | NAME | QTY | R0 | OTHER REVISIONS.

const HEAD = ['SL NO', 'BRANCH', 'NAME', 'QTY', 'R0', 'OTHER REVISIONS'];

// Flat table (one entry per printed row) shared by the Excel sheet and tests.
export function reportTable(model) {
  const out = [];
  const push = (kind, cells) => out.push({ kind, cells });
  push('title', [model.title, '', '', '', '', '']);
  push('blank', ['', '', '', '', '', '']);
  let firstSection = true;
  for (const b of model.branches) {
    push('branch', [b.label, '', '', '', '', '']);
    for (const s of b.sections) {
      push('header', [firstSection ? 'SL NO' : '', s.name, 'NAME', 'QTY', 'R0', 'OTHER REVISIONS']);
      firstSection = false;
      for (const e of s.engineers) push('engineer', [e.slNo, e.branch, e.name, e.qty, e.r0, e.othersText]);
      if (s.showSubtotal) push('subtotal', ['', '', 'SUBTOTAL', s.subtotal.qty, s.subtotal.r0, s.subtotal.others]);
    }
    if (b.showTotal) push('total', ['', '', 'TOTAL', b.total.qty, b.total.r0, b.total.others]);
    if (b.totalIncludingMep) push('total', ['', '', 'TOTAL INCLUDING MEP', b.totalIncludingMep.qty, b.totalIncludingMep.r0, b.totalIncludingMep.others]);
    push('blank', ['', '', '', '', '', '']);
  }
  const g = model.grandTotal;
  push('grand', ['', 'GRAND TOTAL-ALL BRANCHES', '', g.qty, g.r0, g.others]);
  push('blank', ['', '', '', '', '', '']);
  push('header', ['', 'CONSOLIDATED', 'DEPT', 'QTY', 'R0', 'OTHERS']);
  for (const c of model.consolidated.rows) push('consolidated', ['', '', c.dept, c.qty, c.r0, c.others]);
  push('total', ['', '', 'GRAND TOTAL', g.qty, g.r0, g.others]);
  if (model.mep) {
    push('blank', ['', '', '', '', '', '']);
    push('header', ['', 'MEP', 'BRANCH', 'QTY', 'R0', 'OTHERS']);
    for (const m of model.mep.rows) push('consolidated', ['', '', m.branch, m.qty, m.r0, m.others]);
    push('total', ['', '', 'TOTAL', model.mep.total.qty, model.mep.total.r0, model.mep.total.others]);
    const t = model.totalIncludingMep;
    push('grand', ['', 'TOTAL INCLUDING MEP', '', t.qty, t.r0, t.others]);
  }
  return out;
}

export function buildXlsx(model) {
  const table = reportTable(model);
  const ws = XLSX.utils.aoa_to_sheet(table.map((r) => r.cells));
  ws['!cols'] = [{ wch: 8 }, { wch: 26 }, { wch: 24 }, { wch: 9 }, { wch: 9 }, { wch: 44 }];
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 5 } }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Drawing List');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

export function exportFileName(model, ext) {
  return `drawing-list-${model.month}-${String(model.branch).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${ext}`;
}

export function sendDrawingListXlsx(res, model) {
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${exportFileName(model, 'xlsx')}"`);
  return res.status(200).send(buildXlsx(model));
}

const COLS = [34, 80, 124, 46, 46, 190];
const X0 = 24;
const TABLE_W = COLS.reduce((a, b) => a + b, 0);
const CHART_X = X0 + TABLE_W + 16;
const ROW_H = 14;
const BLUE = '#2f6fb5';
const ORANGE = '#e8892b';
const GREY = '#8a98a3';
const INK = '#172d3b';

function drawRow(doc, y, cells, { bold = false, fill = null, size = 7.5 } = {}) {
  if (fill) doc.rect(X0, y, TABLE_W, ROW_H).fill(fill);
  doc.rect(X0, y, TABLE_W, ROW_H).lineWidth(0.4).strokeColor('#c9d2d8').stroke();
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(INK);
  let x = X0;
  cells.forEach((v, i) => {
    const numeric = i === 3 || i === 4;
    doc.text(String(v ?? ''), x + 3, y + 3.5, { width: COLS[i] - 6, height: ROW_H - 4, align: numeric ? 'right' : 'left', lineBreak: false, ellipsis: true });
    x += COLS[i];
  });
}

// Clustered column chart drawn with rectangles. series: [{ label, color }],
// groups: [{ name, values: [n, ...] }].
function drawChart(doc, x, y, w, h, series, groups) {
  const max = Math.max(1, ...groups.flatMap((g) => g.values));
  const plotTop = y + 14;
  const plotH = h - 14 - 24;
  doc.rect(x, y, w, h).lineWidth(0.4).strokeColor('#c9d2d8').stroke();
  let lx = x + 6;
  series.forEach((s) => {
    doc.rect(lx, y + 4, 6, 6).fill(s.color);
    doc.font('Helvetica').fontSize(6.5).fillColor(INK).text(s.label, lx + 9, y + 3.5, { lineBreak: false });
    lx += 40;
  });
  const groupW = (w - 12) / groups.length;
  const barW = Math.min(18, (groupW - 4) / series.length);
  groups.forEach((g, gi) => {
    const gx = x + 6 + gi * groupW + (groupW - barW * series.length) / 2;
    g.values.forEach((v, si) => {
      const bh = (v / max) * plotH;
      doc.rect(gx + si * barW, plotTop + plotH - bh, barW - 1, bh).fill(series[si].color);
      doc.font('Helvetica').fontSize(5.5).fillColor(INK).text(String(v), gx + si * barW - 4, plotTop + plotH - bh - 7, { width: barW + 6, align: 'center', lineBreak: false });
    });
    doc.font('Helvetica').fontSize(6).fillColor(INK).text(g.name, x + 6 + gi * groupW, plotTop + plotH + 3, { width: groupW, align: 'center', height: 18, ellipsis: true });
  });
  doc.moveTo(x + 4, plotTop + plotH).lineTo(x + w - 4, plotTop + plotH).lineWidth(0.5).strokeColor(GREY).stroke();
}

export function sendDrawingListPdf(res, model) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 24, bufferPages: true, info: { Title: model.title } });
  res.type('application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${exportFileName(model, 'pdf')}"`);
  doc.pipe(res);
  const bottom = doc.page.height - 40;
  let y = 24;
  const need = (h) => {
    if (y + h > bottom) {
      doc.addPage();
      y = 24;
    }
  };

  doc.font('Helvetica-Bold').fontSize(13).fillColor(INK).text(model.title, X0, y, { width: 790, lineBreak: false });
  y += 22;
  let firstSection = true;
  const series = [{ label: 'QTY', color: BLUE }, { label: 'R0', color: ORANGE }];

  for (const b of model.branches) {
    need(ROW_H * 3);
    drawRow(doc, y, [b.label, '', '', '', '', ''], { bold: true, fill: '#dfe7ec', size: 8.5 });
    y += ROW_H;
    for (const s of b.sections) {
      const rows = s.engineers.length + 1 + (s.showSubtotal ? 1 : 0);
      const h = rows * ROW_H;
      need(h);
      const pagesBefore = doc.bufferedPageRange().count;
      const top = y;
      drawRow(doc, y, [firstSection ? 'SL NO' : '', s.name, 'NAME', 'QTY', 'R0', 'OTHER REVISIONS'], { bold: true, fill: '#eef2f5' });
      firstSection = false;
      y += ROW_H;
      for (const e of s.engineers) {
        if (y + ROW_H > bottom) { doc.addPage(); y = 24; }
        drawRow(doc, y, [e.slNo, e.branch, e.name, e.qty, e.r0, e.othersText]);
        y += ROW_H;
      }
      if (s.showSubtotal) {
        if (y + ROW_H > bottom) { doc.addPage(); y = 24; }
        drawRow(doc, y, ['', '', 'SUBTOTAL', s.subtotal.qty, s.subtotal.r0, s.subtotal.others], { bold: true, fill: '#f3f6f8' });
        y += ROW_H;
      }
      if (s.showChart && doc.bufferedPageRange().count === pagesBefore) {
        // Chart sits to the right of its section, kept on the same page.
        const chartH = Math.min(Math.max(h, 110), 170);
        drawChart(doc, CHART_X, top, doc.page.width - 24 - CHART_X, chartH, series, s.engineers.map((e) => ({ name: e.name, values: [e.qty, e.r0] })));
        if (top + chartH > y) y = top + chartH;
      }
    }
    const totals = [];
    if (b.showTotal) totals.push(['', '', 'TOTAL', b.total.qty, b.total.r0, b.total.others]);
    if (b.totalIncludingMep) totals.push(['', '', 'TOTAL INCLUDING MEP', b.totalIncludingMep.qty, b.totalIncludingMep.r0, b.totalIncludingMep.others]);
    need(totals.length * ROW_H + 6);
    for (const t of totals) {
      drawRow(doc, y, t, { bold: true, fill: '#c9d2d8' });
      y += ROW_H;
    }
    y += 8;
  }

  const g = model.grandTotal;
  const closing = (model.consolidated.rows.length + 3) * ROW_H + (model.mep ? (model.mep.rows.length + 4) * ROW_H : 0);
  need(Math.min(closing, 320));
  drawRow(doc, y, ['', 'GRAND TOTAL-ALL BRANCHES', '', g.qty, g.r0, g.others], { bold: true, fill: '#c9d2d8' });
  y += ROW_H + 8;
  const consTop = y;
  drawRow(doc, y, ['', 'CONSOLIDATED', 'DEPT', 'QTY', 'R0', 'OTHERS'], { bold: true, fill: '#eef2f5' });
  y += ROW_H;
  for (const c of model.consolidated.rows) {
    drawRow(doc, y, ['', '', c.dept, c.qty, c.r0, c.others]);
    y += ROW_H;
  }
  drawRow(doc, y, ['', '', 'GRAND TOTAL', g.qty, g.r0, g.others], { bold: true, fill: '#c9d2d8' });
  y += ROW_H;
  drawChart(doc, CHART_X, consTop, doc.page.width - 24 - CHART_X, Math.max(y - consTop, 110), [...series, { label: 'OTHERS', color: GREY }], model.consolidated.rows.map((c) => ({ name: c.dept, values: [c.qty, c.r0, c.others] })));
  y = Math.max(y, consTop + 110) + 8;
  if (model.mep) {
    need((model.mep.rows.length + 3) * ROW_H + 6);
    drawRow(doc, y, ['', 'MEP', 'BRANCH', 'QTY', 'R0', 'OTHERS'], { bold: true, fill: '#eef2f5' });
    y += ROW_H;
    for (const m of model.mep.rows) {
      drawRow(doc, y, ['', '', m.branch, m.qty, m.r0, m.others]);
      y += ROW_H;
    }
    drawRow(doc, y, ['', '', 'TOTAL', model.mep.total.qty, model.mep.total.r0, model.mep.total.others], { bold: true, fill: '#c9d2d8' });
    y += ROW_H;
    const t = model.totalIncludingMep;
    drawRow(doc, y, ['', 'TOTAL INCLUDING MEP', '', t.qty, t.r0, t.others], { bold: true, fill: '#c9d2d8' });
    y += ROW_H;
  }

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(i);
    doc.font('Helvetica').fontSize(8).fillColor(INK).text(`Page ${i + 1} of ${range.count}`, 24, doc.page.height - 36, { width: 790, align: 'right', lineBreak: false });
  }
  doc.end();
}
