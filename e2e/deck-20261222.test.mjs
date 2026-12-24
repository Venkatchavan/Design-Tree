import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startLocalFixture } from './local-fixture.mjs';

// 24 Dec 2026: the client's deck of 22 Dec 2026 and the Project Directory Excel format.
let f; const cookies = {};
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const call = async (who, path, method = 'GET', body) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', ...(who && { Cookie: cookies[who] }) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const nav = async (who) => (await call(who, '/api/meta/bootstrap')).data.nav;
const labels = async (who) => (await nav(who)).map((n) => n.label);

before(async () => {
  f = await startLocalFixture();
  const { User, Employee } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  const extra = [
    ['bnc', 'qaqc_head', { firstName: 'B N', lastName: 'Chandrashekar', designation: 'QA/QC Specifications Head' }],
    ['qshead', 'qs_head', { firstName: 'Sumathi', lastName: 'K R', designation: 'Principal Team Lead - QS', department: 'QS' }],
    ['qstl', 'team_lead', { firstName: 'Prathap', lastName: 'N', designation: 'Team Lead - QS', department: 'QS' }],
    ['tl2', 'team_lead', { firstName: 'New', lastName: 'Lead', designation: 'Team Lead', department: 'Structure' }],
    ['tl3', 'team_lead', { firstName: 'Elec', lastName: 'Lead', designation: 'Team Lead', department: 'Electrical' }],
    ['tlfar', 'team_lead', { firstName: 'Far', lastName: 'Lead', designation: 'Team Lead', department: 'Structure' }, 'Other Branch'],
    ['shantha', 'finance_member', { firstName: 'PO', lastName: 'Member', designation: 'Finance Executive' }],
  ];
  const project = await f.models.Project.findById(f.project).lean();
  for (const [key, role, emp, branch] of extra) {
    const e = await Employee.create({ empId: `T-${key}`, branch: branch ?? project.branch, ...emp });
    const u = await User.create({ name: `${emp.firstName} ${emp.lastName}`, email: key === 'bnc' ? 'bnc@designtreeconsultants.com' : key === 'shantha' ? 'shantha@designtreeconsultants.com' : `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  for (const key of Object.keys(f.cast)) {
    const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
    if (r.status === 200) cookies[key] = r.headers.get('set-cookie').split(';')[0];
  }
});
after(async () => f?.stop());

test('menus follow the deck, login by login', async () => {
  const bnc = await labels('bnc');
  assert.equal(bnc[0], 'My team');
  assert.ok(!bnc.some((l) => /Specifications|TL dashboard/.test(l)), bnc.join());
  const head = await labels('qshead');
  assert.ok(head.includes('Revisions') && head.includes('Allocated Projects'));
  assert.ok(!head.includes('Work tracking') && !head.includes('QS Allocation'));
  const tl = await labels('qstl');
  assert.equal(tl[0], 'My QS Works');
  for (const gone of ['Dashboard', 'Projects', 'My team', 'Escalation', 'Transmittal Log', 'QS Head Dashboard']) assert.ok(!tl.includes(gone), gone);
  assert.equal((await call('qstl', '/api/meta/bootstrap')).data.home, 'my-qs-works');
  assert.deepEqual((await labels('qs')).filter((l) => l !== 'Travel Booking').sort(), tl.filter((l) => l !== 'Travel Booking').sort());
  const admin = await labels('admin');
  assert.ok(!admin.includes('Coordination') && admin.filter((l) => l === 'Project Area Variance').length === 1);
  const other = await labels('tl2');
  for (const kept of ['Dashboard', 'Projects', 'My team', 'Transmittal Log', 'QS Allocation']) assert.ok(other.includes(kept), kept);
  if (cookies.spoc) assert.ok((await labels('spoc')).includes('My coordination'));
  const po = await labels('shantha');
  assert.ok(po.includes('Purchase Order Management') && !po.includes('Travel, Bills & Reimbursements'));
});

test('the QS Head logs a revision', async () => {
  const r = await call('qshead', '/api/work/revisions', 'POST', { project: f.project, raisedBy: 'Internal', service: 'QS', stage: 'GFC', drawing: 'BOQ', details: 'Quantities revised', priority: 'Normal' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.ok((await call('qshead', '/api/work/revisions')).data.items.some((x) => x.details === 'Quantities revised' && x.service === 'QS'));
});

test('a team lead without projects can enter area', async () => {
  const state = (await call('tl2', '/api/area/state')).data;
  assert.equal(state.projects.length, 0);
  assert.ok(state.startable.some((p) => p._id === String(f.project)));
  assert.equal((await call('tlfar', `/api/area/config/${f.project}`, 'PUT', { towers: [{ name: 'Tower 1', floors: 3 }] })).status, 404);
  const made = await call('tl2', `/api/area/config/${f.project}`, 'PUT', { towers: [{ name: 'Tower 1', floors: 5 }], stageReached: 'TD', constructionDueDay: 3 });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const entry = { project: String(f.project), stage: 'TD', service: 'Structural', structure: 'Tower 1', level: 'L1', category: 'Towers', subcategory: '', classification: 'Built-up', includeInTotal: true, area: 1200 };
  assert.equal((await call('tl2', '/api/area/entries', 'POST', entry)).status, 201);
  assert.equal((await call('tl2', '/api/area/entries', 'POST', { ...entry, stage: 'CD' })).status, 403);
  // Another service's lead joins; the saved towers cannot be changed by them.
  const joined = await call('tl3', `/api/area/config/${f.project}`, 'PUT', { towers: [{ name: 'Other', floors: 2 }] });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  assert.deepEqual(joined.data.item.towers.map((t) => t.name), ['Tower 1']);
  assert.equal((await call('tl3', '/api/area/entries', 'POST', { ...entry, service: 'Electrical' })).status, 201);
  assert.equal((await call('tl3', '/api/area/entries', 'POST', entry)).status, 403);
  assert.ok((await call('tl3', '/api/area/state')).data.entries.every((e) => e.service === 'Electrical'));
});

test('certificate request: details, public link, status kept by Admin', async () => {
  process.env.PUBLIC_DOMAIN = 'mis.example.com';
  process.env.CLIENT_ORIGIN = 'https://192.168.1.50,https://mis.example.com:4443';
  const made = await call('admin', '/api/certificates/requests', 'POST', { project: f.project, category: 'HVAC Completion Certificate', clientName: 'Client', clientEmail: 'c@example.com', scope: 'Tower 1', completionDate: '2026-12-20' });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const id = made.data.item._id;
  const link = await call('admin', `/api/certificates/requests/${id}/link`, 'POST');
  assert.match(link.data.url, /^https:\/\/mis\.example\.com:4443\/certificate-request\/[0-9a-f]{64}$/);
  assert.equal((await call(null, `/api/certificates/public/${link.data.path.split('/').pop()}`)).data.scope, 'Tower 1');
  assert.equal((await call('admin', `/api/certificates/requests/${id}/status`, 'PATCH', { status: 'Received' })).data.item.status, 'Received');
  assert.equal((await call('admin', `/api/certificates/requests/${id}/status`, 'PATCH', { status: 'Uploaded' })).status, 400);
  assert.equal((await call('td', `/api/certificates/requests/${id}/status`, 'PATCH', { status: 'Sent' })).status, 403);
  const page = src('web/src/pages/CertificatesPage.jsx') + src('web/src/components/CertificateRequestPanel.jsx');
  assert.ok(!/Send request to client|Add template/.test(page));
});

test('the project-wise report breaks billing up by stage', async () => {
  const { Claim } = await import('../api/src/models/Claim.js');
  await Claim.create([{ project: f.project, stage: 'GFC', service: 'STR', amount: 1000, status: 'Billed' }, { project: f.project, stage: 'TD', service: 'STR', amount: 500, status: 'Pending' }]);
  assert.equal((await call('admin', '/api/billing/payments', 'POST', { project: String(f.project), stage: 'GFC', amount: 800 })).status, 201);
  const row = (await call('admin', '/api/billing/revenue')).data.items?.find((r) => r.id === String(f.project))
    ?? (await call('admin', '/api/billing/revenue-by-project')).data.items.find((r) => r.id === String(f.project));
  assert.deepEqual(row.stages.map((s) => [s.stage, s.invoiced, s.pending, s.received, s.pct]), [['TD', 0, 500, 0, 0], ['GFC', 1000, 0, 800, 80]]);
  assert.equal(row.stages.reduce((n, s) => n + s.invoiced, 0), row.invoiced);
});

test('current project name: the project SPOC only, original name kept', async () => {
  const { SpocAllocation } = await import('../api/src/models/SpocAllocation.js');
  const mine = await SpocAllocation.exists({ project: f.project, coordinator: f.cast.spoc.employee, status: 'Approved' });
  if (!mine) await SpocAllocation.create({ project: f.project, coordinator: f.cast.spoc.employee, status: 'Approved' });
  const before = (await f.models.Project.findById(f.project).lean()).name;
  const saved = await call('spoc', `/api/projects/${f.project}/current-name`, 'PUT', { currentName: 'PVR LAKSHYA', commonEmail: 'pvrlakshya@designtreeconsultants.com' });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const dir = (await call('spoc', `/api/projects/${f.project}/directory`)).data;
  assert.deepEqual([dir.project.name, dir.project.currentName, dir.project.commonEmail], [before, 'PVR LAKSHYA', 'pvrlakshya@designtreeconsultants.com']);
  assert.equal((await call('spoc', `/api/projects/${f.project}/current-name`, 'PUT', { commonEmail: 'nope' })).status, 400);
  assert.equal((await call('tl', `/api/projects/${f.project}/current-name`, 'PUT', { currentName: 'x' })).status, 403);
});

test('directory Excel follows the client format', async () => {
  const { directoryWorkbook } = await import('../web/src/lib/projectDirectoryExport.js');
  const person = (role, name, extra = {}) => ({ role, name, designation: role, email: `${name.replace(/\W/g, '')}@x.com`.toLowerCase(), phone: '+91 9', branch: 'DT-Karnataka', ...extra });
  const wb = await directoryWorkbook({
    project: { name: 'Old', currentName: 'PVR LAKSHYA', clientName: 'M/S PVR', commonEmail: 'pvr@x.com' },
    common: [person('Managing Director', 'MD'), person('Jt. Managing Director', 'JMD'), person('Director', 'P'), person('Director', 'M'), person('Design Management Head', 'Santosh'), person('Project SPOC', 'Sameer Joshi')],
    services: [{ service: 'STR', rows: [person('Team lead', 'S1')] }, { service: 'Mechanical + Electrical', rows: [person('Team lead', 'ME', { branch: 'DT-Telangana' })] }, { service: 'BIM', rows: [person('Team lead', 'B1')] }],
    external: [{ role: 'Architect', company: 'FHD INDIA' }],
  }, null);
  const { Workbook } = createRequire(new URL('../web/package.json', import.meta.url))('exceljs');
  const again = new Workbook();
  await again.xlsx.load(await wb.xlsx.writeBuffer());
  const ws = again.worksheets[0];
  const col = (c) => ws.getColumn(c).values.map((v) => (v?.text ?? v)).filter((v) => v !== undefined);
  assert.equal(ws.getCell('C2').value, ': PVR LAKSHYA');
  assert.equal(ws.getCell('C4').value, ': FHD INDIA');
  assert.equal(ws.getCell('B6').value, 'PROJECT DIRECTORY');
  assert.deepEqual([...new Set(col('B').filter((v) => typeof v === 'string' && v === v.toUpperCase() && v.length > 2))], ['PROJECT DIRECTORY', 'MANAGEMENT', 'DESIGN COORDINATION', 'STRUCTURAL', 'PHE', 'ELECTRICAL', 'HVAC', 'FIRE FIGHTING', 'BIM']);
  assert.ok(col('C').includes('Single point of contact - Sameer Joshi'));
  assert.ok(col('C').some((v) => String(v).endsWith('common project email ID - pvr@x.com')));
  assert.ok(col('E').includes('Hyderabad -India'));
});
