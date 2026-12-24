import { serviceNames } from './services.js';

// 24 Dec 2026: the Project Directory in the client's own Excel layout ("PROJECT DIRECTORY -
// downloadable format"): letterhead, Management, Design Coordination, one block per service, notes.
const GREY = 'FFC0C0C0';
const BLUE = 'FF00CCFF';
const FONT = 'Times New Roman';
const SERVICE_TITLES = [['Structural', 'STRUCTURAL'], ['Plumbing', 'PHE'], ['Electrical', 'ELECTRICAL'], ['Mechanical', 'HVAC'], ['Fire', 'FIRE FIGHTING']];
const PLACES = { Karnataka: 'Bangalore', Telangana: 'Hyderabad', 'Tamil Nadu': 'Chennai', Maharashtra: 'Pune', 'West Bengal': 'Kolkata' };
const OFFICES = [
  ['Head Office - Bengaluru', '# 64/9, Kembathalli Main Road | 9th Phase, J.P.Nagar | Bengaluru - 560 078, Karnataka, INDIA\nT: + 91 80 7199 5481'],
  ['Hyderabad Office', 'Plot no.6 to 11, Sy.No. 40 | First Floor, Above Union Bank of India - Khajaguda | Nanakramguda Road | Opp. Niharika Interlake Apartment | Hyderabad – 500 008, INDIA, Tel: +91 70 9394 1222'],
  ['Chennai Office', 'No.180/84, 3rd Floor, Trunk Road, Porur, Chennai - 600 116, INDIA, T: +91 44 4556 3151'],
];
const MANAGEMENT = ['Managing Director', 'Jt. Managing Director', 'Director'];

export const placeOf = (branch) => {
  const city = PLACES[String(branch ?? '').replace(/^DT-/, '')];
  return city ? `${city} -India` : '';
};

// [{ title, people }] in the order of the client's sheet. The five design services are always
// listed; any other service appears when the project has people on it.
export function directorySections(data) {
  const common = data.common ?? [];
  const byService = new Map();
  for (const s of data.services ?? []) {
    for (const name of serviceNames([s.service])) byService.set(name, [...(byService.get(name) ?? []), ...s.rows]);
  }
  const unique = (rows) => [...new Map(rows.filter((r) => r.name).map((r) => [(r.email || r.name).toLowerCase(), r])).values()];
  const listed = SERVICE_TITLES.map(([key]) => key);
  return [
    { title: 'MANAGEMENT', people: unique(common.filter((r) => MANAGEMENT.includes(r.role))).map((r) => ({ ...r, branch: r.branch || 'DT-Karnataka' })) },
    { title: 'DESIGN COORDINATION', people: unique(common.filter((r) => !MANAGEMENT.includes(r.role))) },
    ...SERVICE_TITLES.map(([key, title]) => ({ title, people: unique(byService.get(key) ?? []) })),
    ...[...byService].filter(([key]) => !listed.includes(key)).map(([key, rows]) => ({ title: key.toUpperCase(), people: unique(rows) })),
  ];
}

export async function directoryWorkbook(data, logo) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Project Directory', {
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '6:7', margins: { left: 0.25, right: 0.25, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 } },
  });
  ws.columns = [6.4, 18, 26.5, 31.4, 23.8, 9.4, 44.9].map((width) => ({ width }));
  const line = { style: 'thin' };
  const box = { top: line, left: line, bottom: line, right: line };
  const font = (extra = {}) => ({ name: FONT, size: 12, ...extra });
  const put = (ref, value, { bold = false, fill, align, valign = 'middle', wrap = true } = {}) => {
    const cell = ws.getCell(ref);
    cell.value = value;
    cell.font = font({ bold });
    cell.alignment = { horizontal: align, vertical: valign, wrapText: wrap };
    if (fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
    return cell;
  };
  const frame = (row, from = 2, to = 7) => { for (let c = from; c <= to; c += 1) ws.getCell(row, c).border = box; };
  const band = (row, text, fill) => {
    ws.mergeCells(row, 2, row, 7);
    put(`B${row}`, text, { bold: true, fill, align: 'center' });
    frame(row);
  };

  const p = data.project;
  const architect = (data.external ?? []).find((r) => r.role === 'Architect');
  const head = [['Project', p.currentName || p.name], ['Clients', p.clientName], ['Architects', architect?.company || architect?.name], ['SMEP Consultants', 'DesignTree Service Consultants Pvt Ltd']];
  head.forEach(([label, value], i) => {
    const row = i + 2;
    ws.getRow(row).height = 36;
    ws.mergeCells(row, 3, row, 4);
    put(`B${row}`, label, { bold: true });
    put(`C${row}`, `: ${value || ''}`, { bold: true, align: 'left' });
    frame(row, 2, 4);
  });
  ws.mergeCells('E2:F5');
  ws.mergeCells('G2:G5');
  const address = ws.getCell('E2');
  address.value = { richText: OFFICES.flatMap(([office, text], i) => [
    { text: `${i ? '\n' : ''}${office}\n`, font: { name: FONT, size: 7, bold: true, underline: true, color: { argb: 'FF0000FF' } } },
    { text, font: { name: FONT, size: 7 } },
  ]) };
  address.alignment = { vertical: 'top', wrapText: true };
  for (let row = 2; row <= 5; row += 1) frame(row, 5, 7);
  if (logo) {
    const image = wb.addImage({ buffer: logo, extension: 'png' });
    ws.addImage(image, { tl: { col: 6.18, row: 1.9 }, ext: { width: 235, height: 122 } });
  }

  band(6, 'PROJECT DIRECTORY', BLUE);
  ws.mergeCells('F7:G7');
  for (const [col, text] of [['B', 'Sl.No'], ['C', 'Team Members'], ['D', 'Designation'], ['E', 'Place'], ['F', 'Contact Details']]) put(`${col}7`, text, { bold: true, fill: GREY, align: 'center' });
  frame(7);

  let row = 8;
  let serial = 0;
  for (const section of directorySections(data)) {
    band(row, section.title, GREY);
    row += 1;
    for (const person of section.people.length ? section.people : [null]) {
      for (const col of [2, 3, 4, 5]) ws.mergeCells(row, col, row + 1, col);
      if (person) serial += 1;
      put(`B${row}`, person ? serial : '', { align: 'center' });
      put(`C${row}`, person?.name ?? '', { align: 'left' });
      put(`D${row}`, person?.designation || (person?.role ?? ''), { align: 'left' });
      put(`E${row}`, person?.place || placeOf(person?.branch), { align: 'center' });
      put(`F${row}`, 'E-mail:', { wrap: false });
      put(`F${row + 1}`, 'Mobile:', { wrap: false });
      const mail = put(`G${row}`, person?.email ? { text: person.email, hyperlink: `mailto:${person.email}` } : '', { wrap: false });
      if (person?.email) mail.font = font({ underline: true, color: { argb: 'FF0000FF' } });
      put(`G${row + 1}`, person?.phone ?? '', { align: 'left', wrap: false });
      frame(row);
      frame(row + 1);
      ws.getRow(row).height = 17;
      ws.getRow(row + 1).height = 17;
      row += 2;
    }
  }

  const spoc = (data.common ?? []).find((r) => r.role === 'Project SPOC');
  put(`B${row}`, 'Note.', { bold: true });
  [`Single point of contact - ${spoc?.name || ''}`, `All Mails to be routed to the concerned through common project email ID - ${p.commonEmail || ''}`].forEach((text, i) => {
    const at = row + 1 + i;
    ws.mergeCells(at, 3, at, 7);
    put(`B${at}`, i + 1, { bold: true, align: 'center' });
    put(`C${at}`, text, { bold: true, align: 'left' });
    ws.getRow(at).height = 19;
  });
  ws.pageSetup.printArea = `A1:G${row + 2}`;
  return wb;
}

export async function downloadDirectoryExcel(data) {
  const logo = await fetch('/logo.png').then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  const wb = await directoryWorkbook(data, logo);
  const blob = new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  const p = data.project;
  link.download = `Project Directory - ${String(p.currentName || p.name || p.jobNumber || 'project').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 100).trim()}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
