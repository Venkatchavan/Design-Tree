import { EmployeeFilter } from '../components/EmployeeSelect.jsx';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { transmittalRegisterApi, downloadCsv } from '../lib/phase3Api.js';
import { toast } from '../lib/toast.js';
import { areaApi } from '../lib/functionsApi.js';
import { employeesApi, meApi, projectsApi } from '../lib/api.js';
import { teamsMineApi } from '../lib/workApi.js';
import { spocApi } from '../lib/spocApi.js';
import Panel from '../components/Panel.jsx';

import KpiDropGrid, { uniqueProjectRows } from '../components/KpiDropGrid.jsx';
import Tabs from '../components/Tabs.jsx';
import DataTable from '../components/DataTable.jsx';
import StatusPill from '../components/StatusPill.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Modal from '../components/Modal.jsx';
import DrawingListReport from '../components/transmittal/DrawingListReport.jsx';

const REG_TABS = [
  { key: 'register', label: 'Transmittal register' },
  { key: 'variance', label: 'Area variance' },
];
// Team Leads and Directors: the register or the monthly Drawing List report.
const LOG_TABS = [
  { key: 'log', label: 'Transmittal Log' },
  { key: 'report', label: 'Reports › Drawing List' },
];
const REVISIONS = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'AMD'];
const empName = (e) => `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() || e.empId;

// Drill-down from the report: one engineer's rows for the report month.
function drillRange(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
function drillQuery(drill) {
  return drill ? { search: drill.team, ...drillRange(drill.month) } : {};
}
function DrillNote({ drill, onClear }) {
  if (!drill) return null;
  return (
    <p style={{ fontSize: 12.5, color: 'var(--ink-muted)', margin: '0 0 10px' }}>
      Showing {drill.team}'s transmittals for {drill.month}.{' '}
      <button type="button" className="approve-btn" onClick={onClear}>Show all</button>
    </p>
  );
}

// Status column for every register table, plus Issue / Cancel for the person
// who logged the row (and Admin). Cancelled and Draft rows stay out of the
// Drawing List report.
function useRegisterStatus(roleKey) {
  const qc = useQueryClient();
  const meQ = useQuery({ queryKey: ['me'], queryFn: meApi });
  const [cancelRow, setCancelRow] = useState(null);
  const [reason, setReason] = useState('');
  const change = useMutation({
    mutationFn: ({ id, status, why }) => transmittalRegisterApi.setStatus(id, status, why),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transmittal-register'] });
      qc.invalidateQueries({ queryKey: ['transmittal-register-all'] });
      qc.invalidateQueries({ queryKey: ['drawing-list-report'] });
      setCancelRow(null);
      setReason('');
    },
    onError: (e) => toast.error(e.message),
  });
  const myId = meQ.data?.user?.id;
  const canChange = (r) => roleKey === 'admin_billing' || (!!myId && String(r.createdBy ?? '') === myId);
  const statusColumn = {
    key: 'status',
    label: 'Status',
    render: (r) => <StatusPill tone={(r.status ?? 'Issued') === 'Issued' ? 'forest' : undefined} status={r.status ?? 'Issued'}>{r.status ?? 'Issued'}</StatusPill>,
  };
  const actionColumn = {
    key: 'rowActions',
    label: '',
    render: (r) => {
      const status = r.status ?? 'Issued';
      if (!canChange(r) || status === 'Cancelled') return null;
      return (
        <span style={{ display: 'flex', gap: 6 }}>
          {status === 'Draft' && <button type="button" className="approve-btn" disabled={change.isPending} onClick={() => change.mutate({ id: r._id, status: 'Issued' })}>Issue</button>}
          <button type="button" className="approve-btn" onClick={() => { setReason(''); setCancelRow(r); }}>Cancel</button>
        </span>
      );
    },
  };
  const dialog = cancelRow && (
    <Modal title="Cancel transmittal" onClose={() => setCancelRow(null)}>
      <p style={{ fontSize: 13 }}>{`Cancel ${cancelRow.trNo ?? 'this transmittal'}? It will no longer count in the Drawing List report.`}</p>
      <div className="form-row">
        <label className="form-label" htmlFor="tr-cancel-reason">Reason *</label>
        <input id="tr-cancel-reason" className="form-input" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="button" className="btn-primary" disabled={!reason.trim() || change.isPending} onClick={() => change.mutate({ id: cancelRow._id, status: 'Cancelled', why: reason.trim() })}>{change.isPending ? 'Saving…' : 'Cancel transmittal'}</button>
        <button type="button" className="approve-btn" onClick={() => setCancelRow(null)}>Keep it</button>
      </div>
    </Modal>
  );
  return { statusColumn, actionColumn, dialog };
}

const DIRECTOR_ROLES = new Set(['founding_director', 'working_director', 'executive_director', 'associate_director', 'technical_director', 'assoc_technical_director', 'design_mgmt_head']);
const DIR_DOC_TYPES = ['GFC', 'AMD', 'SAN', 'ADV', 'DD', 'SUB', 'TENDER', 'BOQ', 'STAB', 'CONCEPT', 'EXEC', 'APR', 'FEAS', 'FIRESAN', 'BWSSB', 'BESCOM', 'REF', 'WORK', 'INFO'];
const DIR_PRINT_TYPES = ['Blue Prints', 'White Prints', 'Original Tracings', 'Document', 'Others'];
// Custom print types typed under "Others" are stored as free text, so the
// "Others" filter also matches any value outside the fixed list.
const printMatches = (value, filter) => !filter || value === filter || (filter === 'Others' && !!value && !DIR_PRINT_TYPES.includes(value));
const DIR_SERVICES = ['Sanction', 'BOQ & DBR', 'GFC', 'PHE', 'Electrical', 'FIRE', 'HVAC', 'MEPF'];

function fmtRegisterDate(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const mon = d.toLocaleString('en-GB', { month: 'short' });
  return `${day}-${mon}-${String(d.getFullYear()).slice(2)}`;
}

function monthYearOf(items) {
  let latest = null;
  for (const r of items) {
    if (!r.date) continue;
    const d = new Date(r.date);
    if (Number.isNaN(d.getTime())) continue;
    if (!latest || d > latest) latest = d;
  }
  const d = latest ?? new Date();
  return d.toLocaleString('en-GB', { month: 'long', year: 'numeric' });
}

// Dropdown rows for the summary cards: one per register entry.
function entryRows(list, extra) {
  return list.map((r, i) => ({
    key: i, pid: r.project?._id ?? '', project: r.project?._id ? r.project : { name: r.project?.name ?? r.projectName },
    what: [r.trNo, r.docType, fmtRegisterDate(r.date), extra?.(r)].filter(Boolean).join(' · '),
  }));
}
const sheetRows = (list) => entryRows(list.filter((r) => Number(r.total ?? 0) !== 0), (r) => `${r.total} sheets`);
function registerCards(rows, sheets, revisions, projects) {
  const revised = rows.filter((r) => /^R[1-9]/.test(String(r.rev ?? '')));
  return [
    { key: 'transmittals', label: 'Transmittals', value: rows.length, accent: 'blueprint', empty: 'No entries', rows: entryRows(rows) },
    { key: 'sheets', label: 'Sheets issued', value: sheets, accent: 'copper', empty: 'No entries', rows: sheetRows(rows) },
    { key: 'projects', label: 'Projects', value: projects, accent: 'forest', rows: uniqueProjectRows(rows) },
    { key: 'revisions', label: 'Revisions issued (R1+)', value: revisions, accent: 'violet', empty: 'No revisions', rows: entryRows(revised) },
  ];
}

export default function TransmittalLogPage({ bootstrap }) {
  const roleKey = bootstrap?.role?.key ?? '';
  const isDirector = DIRECTOR_ROLES.has(roleKey);
  const isSpoc = roleKey === 'coordinator';
  const isPTL = roleKey === 'team_lead';
  const isEng = roleKey === 'engineer_drafter';
  const [tab, setTab] = useState('register');
  const [project, setProject] = useState('');
  const [search, setSearch] = useState('');
  const [docType, setDocType] = useState('');
  const [printType, setPrintType] = useState('');
  const [service, setService] = useState('');
  const rowStatus = useRegisterStatus(roleKey);
  const projects = useQuery({ queryKey: ['projects-register-pick'], queryFn: () => projectsApi.list({}) });
  const register = useQuery({
    queryKey: ['transmittal-register', project, search],
    queryFn: () => transmittalRegisterApi.list({ project, search }),
  });
  const items = register.data?.items ?? [];
  const summary = register.data?.summary ?? {};
  const rows = useMemo(() => items.filter((r) =>
    (!docType || r.docType === docType) &&
    printMatches(r.print, printType) &&
    (!service || r.service === service),
  ), [items, docType, printType, service]);

  const columns = [
    { key: 'date', label: 'Date', render: (r) => r.date ? new Date(r.date).toLocaleDateString() : '—' },
    { key: 'project', label: 'Project', render: (r) => r.project?.name ?? r.projectName ?? '—' },
    { key: 'dept', label: 'Dept', render: (r) => r.dept ?? '—' },
    { key: 'print', label: 'Print', render: (r) => r.print ?? '—' },
    { key: 'docType', label: 'Document type', render: (r) => r.docType ?? '—' },
    { key: 'service', label: 'Service', render: (r) => r.service ?? '—' },
    { key: 'team', label: 'Team', render: (r) => r.team ?? '—' },
    { key: 'trNo', label: 'TR no.', render: (r) => <span className="mono">{r.trNo ?? '—'}</span> },
    { key: 'qty', label: 'Qty', render: (r) => r.qty ?? 0 },
    { key: 'sets', label: 'Sets', render: (r) => r.sets ?? 0 },
    { key: 'total', label: 'Total', render: (r) => r.total ?? 0 },
    { key: 'rev', label: 'Rev', render: (r) => r.rev ?? '—' },
    { key: 'reason', label: 'Reason for revision', render: (r) => r.reason ?? '—' },
    rowStatus.statusColumn,
  ];

  if (isDirector) {
    return <DirectorRegisterView canLog={roleKey === 'assoc_technical_director'} roleKey={roleKey} />;
  }

  if (roleKey === 'hr') {
    return <HrTransmittalView />;
  }

  if (isSpoc || isPTL || isEng) {
    return <AssignedRegisterView roleKey={roleKey} />;
  }

  return (
    <div id="view-transmittals">
      <div className="page-head">
        <div className="page-title">Transmittal Log</div>
        <div className="page-sub">Company-wide historical register of printed and issued drawing transmittals.</div>
      </div>
      <KpiDropGrid cards={[
        { key: 'transmittals', label: 'Transmittals', value: summary.transmittals ?? 0, accent: 'blueprint', empty: 'No entries', rows: items.length === (summary.transmittals ?? 0) ? entryRows(items) : undefined },
        { key: 'sheets', label: 'Sheets issued', value: summary.sheets ?? 0, accent: 'copper', empty: 'No entries', rows: items.reduce((s, r) => s + Number(r.total ?? 0), 0) === (summary.sheets ?? 0) ? sheetRows(items) : undefined },
        { key: 'projects', label: 'Projects', value: summary.projects ?? 0, accent: 'forest', rows: uniqueProjectRows(items) },
        { key: 'revisions', label: 'Revisions issued', value: rows.filter((r) => /^R\s*\d+/i.test(r.rev ?? '')).length, accent: 'violet', empty: 'No revisions', rows: entryRows(rows.filter((r) => /^R\s*\d+/i.test(r.rev ?? ''))) },
      ]} />
      <Tabs tabs={REG_TABS} active={tab} onChange={setTab} />
      {tab === 'register' ? (
        <>
          <Panel title="Log transmittal">
            <LogTransmittalForm />
          </Panel>
          <Panel title="Company register">
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
              <input className="form-input" style={{ maxWidth: 250 }} placeholder="Search TR, project or team" value={search} onChange={(e) => setSearch(e.target.value)} />
              <select className="filter-select" value={project} onChange={(e) => setProject(e.target.value)}><option value="">All accessible projects</option>{(projects.data?.items ?? []).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
              <select className="filter-select" value={docType} onChange={(e) => setDocType(e.target.value)}><option value="">All document types</option>{DIR_DOC_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
              <select className="filter-select" value={printType} onChange={(e) => setPrintType(e.target.value)}><option value="">All print types</option>{DIR_PRINT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
              <select className="filter-select" value={service} onChange={(e) => setService(e.target.value)}><option value="">All services</option>{DIR_SERVICES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
              <button type="button" className="approve-btn" onClick={() => downloadCsv(rows, columns.map((c) => ({ key: c.key, label: c.label, value: c.render ? (r) => {
                if (c.key === 'project') return r.project?.name ?? r.projectName;
                return r[c.key];
              } : undefined })), 'transmittal-register.csv')}>Export CSV</button><button type="button" className="approve-btn" onClick={() => transmittalRegisterApi.pdf({ projects: [...new Set(rows.map(r => String(r.project?._id ?? r.project ?? '')))].join(',') || 'none', search, docType, print: printType, service }).catch(e => toast.error(e.message))}>Download PDF</button>
            </div>
            {register.isLoading ? <EmptyState text="Loading register…" /> : (
              <DataTable columns={[...columns, rowStatus.actionColumn]} rows={rows} emptyText="No transmittal records yet." />
            )}
          </Panel>
          {rowStatus.dialog}
        </>
      ) : (
        <Panel title="Area variance">
          <EmptyState text="Area variance records will appear here when QS area settlements are linked to the register." />
        </Panel>
      )}
    </div>
  );
}

function LogTransmittalForm({ onDone, projectIds = null }) {
  const qc = useQueryClient();
  const [printOther, setPrintOther] = useState('');
  const [form, setForm] = useState({
    project: '', date: new Date().toISOString().slice(0, 10), projectName: '',
    dept: '', print: '', docType: '', service: '', team: '', trNo: '',
    qty: '', sets: '', rev: 'R0', reason: '', status: 'Issued',
  });
  const [teamError, setTeamError] = useState('');
  const filters = useQuery({ queryKey: ['projects-filters'], queryFn: projectsApi.filters });
  const projects = useQuery({ queryKey: ['projects-register-pick'], queryFn: () => projectsApi.list({}) });
  const employees = useQuery({ queryKey: ['employees-register-pick'], queryFn: () => employeesApi.list({}) });
  const services = filters.data?.services ?? [];
  const add = useMutation({
    mutationFn: transmittalRegisterApi.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transmittal-register'] });
      qc.invalidateQueries({ queryKey: ['transmittal-register-all'] });
      setForm((f) => ({ ...f, trNo: '', qty: '', sets: '', rev: 'R0', reason: '', status: 'Issued' }));
      setPrintOther('');
      onDone?.();
    },
  });

  function submit(e) {
    e.preventDefault();
    const selected = (projects.data?.items ?? []).find((p) => p._id === form.project);
    const print = form.print === 'Others' ? printOther.trim() : form.print;
    if (!print) return;
    // The report counts drawings per engineer, so the team member must be a
    // real employee (the name list below), not free text.
    const people = employees.data?.items ?? [];
    const typed = form.team.trim().replace(/\s+/g, ' ').toLowerCase();
    const match = typed ? people.find((p) => empName(p).replace(/\s+/g, ' ').toLowerCase() === typed) : null;
    if (typed && people.length > 0 && !match) {
      setTeamError('Pick the team member from the employee list.');
      return;
    }
    setTeamError('');
    add.mutate({
      ...form,
      team: match ? empName(match) : form.team.trim(),
      ...(match ? { teamEmployee: String(match._id ?? match.id) } : {}),
      print,
      projectName: selected?.name ?? form.projectName,
      qty: Number(form.qty) || 0,
      sets: Number(form.sets) || 0,
    });
  }

  return (
    <form onSubmit={submit} className="field-grid">
      <div className="form-row">
        <label className="form-label">Project *</label>
        <select className="filter-select" style={{ width: '100%' }} required value={form.project} onChange={(e) => setForm({ ...form, project: e.target.value })}>
          <option value="">Select project</option>
          {(projects.data?.items ?? []).filter((p) => !projectIds || projectIds.has(String(p._id))).map((p) => <option key={p._id} value={p._id}>{p.name} ({p.jobNumber || p.code})</option>)}
        </select>
      </div>
      <div className="form-row"><label className="form-label">Date *</label><input className="form-input" type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
      <div className="form-row"><label className="form-label">TR no. *</label><input className="form-input" required value={form.trNo} onChange={(e) => setForm({ ...form, trNo: e.target.value })} /></div>
      <div className="form-row"><label className="form-label">Department *</label><select className="filter-select" style={{ width: '100%' }} required value={form.dept} onChange={(e) => setForm({ ...form, dept: e.target.value })}><option value="">Select department</option>{services.map((s) => <option key={s}>{s}</option>)}</select></div>
      <div className="form-row"><label className="form-label">Team member *</label><EmployeeFilter employees={employees.data?.items ?? []} selectedIds={[form.team]} getId={e => `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() || e.empId} label="Transmittal member">{shown => <><input className="form-input" list="tr-team-emps" required value={form.team} onChange={(e) => { setTeamError(''); setForm({ ...form, team: e.target.value }); }} placeholder="Select from the employee list" /><datalist id="tr-team-emps">{shown.map((e) => { const n = `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() || e.empId; return <option key={e._id ?? e.id} value={n} />; })}</datalist></>}</EmployeeFilter>{teamError && <div className="login-error" role="alert" style={{ display: 'block', marginTop: 6 }}>{teamError}</div>}</div>
      <div className="form-row"><label className="form-label">Type of print *</label><select className="filter-select" style={{ width: '100%' }} required value={form.print} onChange={(e) => setForm({ ...form, print: e.target.value })}><option value="">Select print</option>{DIR_PRINT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>{form.print === 'Others' && <input className="form-input" style={{ marginTop: 6 }} required placeholder="Enter the print type" aria-label="Specify print type" value={printOther} onChange={(e) => setPrintOther(e.target.value)} />}</div>
      <div className="form-row"><label className="form-label">Document type *</label><select className="filter-select" style={{ width: '100%' }} required value={form.docType} onChange={(e) => setForm({ ...form, docType: e.target.value })}><option value="">Select type</option>{DIR_DOC_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select></div>
      <div className="form-row"><label className="form-label">Service</label><select className="filter-select" style={{ width: '100%' }} value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })}><option value="">Select service</option>{services.map((s) => <option key={s}>{s}</option>)}</select></div>
      <div className="form-row"><label className="form-label">Qty (sheets) *</label><input className="form-input" type="number" min="0" required value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} /></div>
      <div className="form-row"><label className="form-label">Sets *</label><input className="form-input" type="number" min="0" required value={form.sets} onChange={(e) => setForm({ ...form, sets: e.target.value })} /></div>
      <div className="form-row"><label className="form-label">Revision</label><select className="filter-select" style={{ width: '100%' }} value={form.rev} onChange={(e) => setForm({ ...form, rev: e.target.value })}>{REVISIONS.map((t) => <option key={t} value={t}>{t}</option>)}</select></div>
      <div className="form-row"><label className="form-label">Status</label><select className="filter-select" style={{ width: '100%' }} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="Issued">Issued</option><option value="Draft">Draft (not counted in reports)</option></select></div>
      <div className="form-row"><label className="form-label">Reason for revision</label><input className="form-input" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></div>
      {add.isError && <div className="login-error" role="alert" style={{ display: 'block', gridColumn: '1 / -1' }}>{add.error.message}</div>}
      <div><button className="btn-primary" type="submit" disabled={add.isPending}>{add.isPending ? 'Saving…' : 'Log transmittal'}</button></div>
    </form>
  );
}

function AssignedRegisterView({ roleKey }) {
  const [search, setSearch] = useState('');
  const [docType, setDocType] = useState('');
  const [printType, setPrintType] = useState('');
  const [service, setService] = useState('');
  const [logOpen, setLogOpen] = useState(false);
  const [tab, setTab] = useState('log');
  const [drill, setDrill] = useState(null);
  const rowStatus = useRegisterStatus(roleKey);
  const allocQ = useQuery({ queryKey: ['spoc-allocations-mine'], queryFn: spocApi.allocationsMine, enabled: roleKey === 'coordinator' });
  const teamsQ = useQuery({ queryKey: ['teams-mine-transmittal'], queryFn: teamsMineApi.list, enabled: roleKey === 'team_lead' || roleKey === 'engineer_drafter' });
  const register = useQuery({
    queryKey: ['transmittal-register-all', drill?.team ?? '', drill?.month ?? ''],
    queryFn: () => transmittalRegisterApi.list(drillQuery(drill)),
  });
  const myIds = useMemo(() => {
    if (roleKey === 'coordinator') {
      const ids = (allocQ.data?.items ?? []).map((a) => {
        const p = a?.project;
        return String(p?._id ?? p?.id ?? p ?? '');
      }).filter(Boolean);
      return new Set(ids);
    }
    const teams = teamsQ.data?.items ?? teamsQ.data?.teams ?? (Array.isArray(teamsQ.data) ? teamsQ.data : []);
    const ids = [];
    for (const t of teams) {
      for (const p of t.projects ?? []) {
        ids.push(String(p?._id ?? p?.id ?? p ?? ''));
      }
    }
    return new Set(ids.filter(Boolean));
  }, [allocQ.data, teamsQ.data, roleKey]);
  const rows = useMemo(
    () =>
      (register.data?.items ?? []).filter((r) => {
        const pid = String(r.project?._id ?? r.project ?? '');
        if (myIds.size > 0 && !myIds.has(pid)) return false;
        const projName = String(r.project?.name ?? r.projectName ?? '').toLowerCase();
        return (
          (!docType || r.docType === docType) &&
          printMatches(r.print, printType) &&
          (!service || r.service === service) &&
          (!search.trim() || projName.includes(search.trim().toLowerCase()))
        );
      }),
    [register.data, docType, printType, service, search, myIds],
  );
  const items = register.data?.items ?? [];
  const projectCount = new Set(rows.map((r) => String(r.project?._id ?? r.project ?? r.projectName ?? '—'))).size;
  const sheets = rows.reduce((sum, r) => sum + Number(r.total ?? 0), 0);
  const revisions = rows.filter((r) => /^R[1-9]/.test(String(r.rev ?? ''))).length;
  const registerLabel = monthYearOf(items);
  const loading = register.isLoading || allocQ.isLoading || teamsQ.isLoading;
  const columns = [
    { key: 'date', label: 'Date', render: (r) => fmtRegisterDate(r.date) },
    { key: 'project', label: 'Project', render: (r) => r.project?.name ?? r.projectName ?? '—' },
    { key: 'dept', label: 'Dept', render: (r) => r.dept ?? '—' },
    { key: 'print', label: 'Print', render: (r) => r.print ?? '—' },
    { key: 'docType', label: 'Document Type', render: (r) => r.docType ?? '—' },
    { key: 'service', label: 'Service', render: (r) => r.service ?? '—' },
    { key: 'team', label: 'Team', render: (r) => r.team ?? '—' },
    { key: 'trNo', label: 'TR No.', render: (r) => <span className="mono">{r.trNo ?? '—'}</span> },
    { key: 'qty', label: 'Qty', render: (r) => r.qty ?? 0 },
    { key: 'sets', label: 'Set', render: (r) => r.sets ?? 0 },
    { key: 'total', label: 'Total', render: (r) => r.total ?? 0 },
    { key: 'rev', label: 'Rev', render: (r) => r.rev ?? '—' },
    { key: 'reason', label: 'Reason for revision', render: (r) => r.reason ?? '—' },
    rowStatus.statusColumn,
  ];
  const isTL = roleKey === 'team_lead';
  return (
    <div id="view-transmittals">
      <div className="page-head">
        <div className="page-title">Transmittal Log</div>
        <div className="page-sub">{`Your assigned projects · ${registerLabel} · ${loading ? '…' : myIds.size} projects`}</div>
      </div>
      {isTL && <Tabs tabs={LOG_TABS} active={tab} onChange={setTab} />}
      {isTL && tab === 'report' ? <DrawingListReport isTL onDrill={(d) => { setDrill(d); setTab('log'); }} /> : (
      <>
      <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
        Showing transmittals for your assigned projects only. Founding/Working Directors, the Executive Director, Admin/Billing and Associate/Technical Directors can see the complete company register.
      </p>
      <DrillNote drill={drill} onClear={() => setDrill(null)} />
      <KpiDropGrid cards={registerCards(rows, sheets, revisions, projectCount)} />
      <Panel title="Transmittal Log">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--ink-muted)', marginBottom: 12, paddingLeft: 4 }}>
          <span>Date</span> · <span>Project</span> · <span>Dept</span> · <span>Print</span> · <span>Document Type</span> · <span>Service</span> · <span>Team</span> · <span>TR No.</span> · <span>Drawing</span> · <span>Sheets</span> · <span>Revision</span>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <input className="form-input" style={{ maxWidth: 170 }} placeholder="Search project" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="filter-select" value={docType} onChange={(e) => setDocType(e.target.value)}><option value="">All document types</option>{DIR_DOC_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
          <select className="filter-select" value={printType} onChange={(e) => setPrintType(e.target.value)}><option value="">All print types</option>{DIR_PRINT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
          <select className="filter-select" value={service} onChange={(e) => setService(e.target.value)}><option value="">All services</option>{DIR_SERVICES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
          {roleKey === 'team_lead' && <button type="button" className="btn-primary" onClick={() => setLogOpen(true)}>Log transmittal</button>}
          <button type="button" className="approve-btn" onClick={() => downloadCsv(rows, columns.map((c) => ({ key: c.key, label: c.label, value: c.render ? (r) => {
            if (c.key === 'date') return fmtRegisterDate(r.date);
            if (c.key === 'project') return r.project?.name ?? r.projectName;
            return r[c.key];
          } : undefined })), 'transmittal-register.csv')}>Export CSV</button><button type="button" className="approve-btn" onClick={() => transmittalRegisterApi.pdf({ projects: [...new Set(rows.map(r => String(r.project?._id ?? r.project ?? '')))].join(',') || 'none', search, docType, print: printType, service }).catch(e => toast.error(e.message))}>Download PDF</button>
        </div>
        {loading ? <EmptyState text="Loading register…" /> : register.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{register.error.message}</div>
        ) : (
          <DataTable columns={[...columns, rowStatus.actionColumn]} rows={rows} emptyText="No transmittals match these filters." />
        )}
      </Panel>
      {roleKey === 'team_lead' && logOpen && (
        <Modal title="Log transmittal" onClose={() => setLogOpen(false)} wide>
          <LogTransmittalForm onDone={() => setLogOpen(false)} />
        </Modal>
      )}
      {rowStatus.dialog}
      </>
      )}
    </div>
  );
}

function DirectorRegisterView({ scoped = false, canLog = false, roleKey = '' }) {
  const [search, setSearch] = useState('');
  const [docType, setDocType] = useState('');
  const [printType, setPrintType] = useState('');
  const [service, setService] = useState('');
  const [logOpen, setLogOpen] = useState(false);
  const [tab, setTab] = useState('log');
  const [drill, setDrill] = useState(null);
  const rowStatus = useRegisterStatus(roleKey);
  const teamsQ = useQuery({ queryKey: ['teams-mine-transmittal'], queryFn: teamsMineApi.list, enabled: canLog });
  const allowedIds = useMemo(() => {
    const teams = teamsQ.data?.items ?? teamsQ.data?.teams ?? (Array.isArray(teamsQ.data) ? teamsQ.data : []);
    const ids = [];
    for (const t of teams) for (const p of t.projects ?? []) ids.push(String(p?._id ?? p?.id ?? p ?? ''));
    return new Set(ids.filter(Boolean));
  }, [teamsQ.data]);
  const register = useQuery({
    queryKey: ['transmittal-register-all', drill?.team ?? '', drill?.month ?? ''],
    queryFn: () => transmittalRegisterApi.list(drillQuery(drill)),
  });
  const items = register.data?.items ?? [];
  const rows = useMemo(
    () =>
      (register.data?.items ?? []).filter((r) => {
        const projName = String(r.project?.name ?? r.projectName ?? '').toLowerCase();
        return (
          (!docType || r.docType === docType) &&
          printMatches(r.print, printType) &&
          (!service || r.service === service) &&
          (!search.trim() || projName.includes(search.trim().toLowerCase()))
        );
      }),
    [register.data, docType, printType, service, search],
  );
  const projects = useMemo(() => {
    const s = new Set();
    for (const r of rows) s.add(String(r.project?.name ?? r.projectName ?? '—'));
    return s;
  }, [rows]);
  const sheets = rows.reduce((sum, r) => sum + Number(r.total ?? 0), 0);
  const revisions = rows.filter((r) => /^R[1-9]/.test(String(r.rev ?? ''))).length;
  const registerLabel = monthYearOf(items);
  const columns = [
    { key: 'date', label: 'Date', render: (r) => fmtRegisterDate(r.date) },
    { key: 'project', label: 'Project', render: (r) => r.project?.name ?? r.projectName ?? '—' },
    { key: 'dept', label: 'Dept', render: (r) => r.dept ?? '—' },
    { key: 'print', label: 'Print', render: (r) => r.print ?? '—' },
    { key: 'docType', label: 'Document Type', render: (r) => r.docType ?? '—' },
    { key: 'service', label: 'Service', render: (r) => r.service ?? '—' },
    { key: 'team', label: 'Team', render: (r) => r.team ?? '—' },
    { key: 'trNo', label: 'TR No.', render: (r) => <span className="mono">{r.trNo ?? '—'}</span> },
    { key: 'qty', label: 'Qty', render: (r) => r.qty ?? 0 },
    { key: 'sets', label: 'Set', render: (r) => r.sets ?? 0 },
    { key: 'total', label: 'Total', render: (r) => r.total ?? 0 },
    { key: 'rev', label: 'Rev', render: (r) => r.rev ?? '—' },
    { key: 'reason', label: 'Reason for revision', render: (r) => r.reason ?? '—' },
    rowStatus.statusColumn,
  ];
  const projectCount = scoped
    ? new Set(items.map((r) => String(r.project?._id ?? r.project ?? r.projectName ?? '—'))).size
    : new Set(items.map((r) => String(r.project?.name ?? r.projectName ?? '—'))).size;
  return (
    <div id="view-transmittals">
      <div className="page-head">
        <div className="page-title">Transmittal Log</div>
        <div className="page-sub">{scoped ? `Your assigned projects · ${registerLabel} · ${projectCount} projects` : `Company-wide register · ${registerLabel} · ${items.length} transmittals across ${projectCount} projects`}</div>
      </div>
      <Tabs tabs={LOG_TABS} active={tab} onChange={setTab} />
      {tab === 'report' ? <DrawingListReport onDrill={(d) => { setDrill(d); setTab('log'); }} /> : (
      <>
      <DrillNote drill={drill} onClear={() => setDrill(null)} />
      {scoped && (
        <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
          Showing transmittals for your assigned projects only. Founding/Working Directors, the Executive Director, Admin/Billing and Associate/Technical Directors can see the complete company register.
        </p>
      )}
      <KpiDropGrid cards={registerCards(rows, sheets, revisions, projects.size)} />
      <Panel title="Transmittal Log">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--ink-muted)', marginBottom: 12, paddingLeft: 4 }}>
          <span>Date</span> · <span>Project</span> · <span>Dept</span> · <span>Print</span> · <span>Document Type</span> · <span>Service</span> · <span>Team</span> · <span>TR No.</span> · <span>Drawing</span> · <span>Sheets</span> · <span>Revision</span>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <input className="form-input" style={{ maxWidth: 170 }} placeholder="Search project" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="filter-select" value={docType} onChange={(e) => setDocType(e.target.value)}><option value="">All document types</option>{DIR_DOC_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
          <select className="filter-select" value={printType} onChange={(e) => setPrintType(e.target.value)}><option value="">All print types</option>{DIR_PRINT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
          <select className="filter-select" value={service} onChange={(e) => setService(e.target.value)}><option value="">All services</option>{DIR_SERVICES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
          {(scoped || canLog) && <button type="button" className="btn-primary" onClick={() => setLogOpen(true)}>Log transmittal</button>}
          <button type="button" className="approve-btn" onClick={() => downloadCsv(rows, columns.map((c) => ({ key: c.key, label: c.label, value: c.render ? (r) => {
            if (c.key === 'date') return fmtRegisterDate(r.date);
            if (c.key === 'project') return r.project?.name ?? r.projectName;
            return r[c.key];
          } : undefined })), 'transmittal-register.csv')}>Export CSV</button><button type="button" className="approve-btn" onClick={() => transmittalRegisterApi.pdf({ projects: [...new Set(rows.map(r => String(r.project?._id ?? r.project ?? '')))].join(',') || 'none', search, docType, print: printType, service }).catch(e => toast.error(e.message))}>Download PDF</button>
        </div>
        {register.isLoading ? <EmptyState text="Loading register…" /> : register.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{register.error.message}</div>
        ) : (
          <DataTable columns={[...columns, rowStatus.actionColumn]} rows={rows} emptyText="No transmittals match these filters." />
        )}
      </Panel>
      {(scoped || canLog) && logOpen && (
        <Modal title="Log transmittal" onClose={() => setLogOpen(false)} wide>
          <LogTransmittalForm onDone={() => setLogOpen(false)} projectIds={canLog ? allowedIds : null} />
        </Modal>
      )}
      {rowStatus.dialog}
      </>
      )}
    </div>
  );
}

const HR_TABS = [
  { key: 'register', label: 'Transmittal Log' },
  { key: 'variance', label: 'Area Variance' },
];

const varianceTone = (s) => (s === 'Needs review' ? 'amber' : s === 'Settled' ? 'forest' : 'neutral');
const varianceLabel = (s) => (s === 'Pending' ? 'Needs review' : s === 'Approved' ? 'Settled' : (s ?? '—'));
const fmtInt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-IN'));
const fmtSigned = (n) => {
  if (n == null) return '—';
  const v = Number(n);
  return `${v > 0 ? '+' : v < 0 ? '-' : ''}${Math.abs(v).toLocaleString('en-IN')}`;
};

function HrTransmittalView() {
  const [tab, setTab] = useState('register');
  const rowStatus = useRegisterStatus('hr');
  const [search, setSearch] = useState('');
  const [docType, setDocType] = useState('');
  const [printType, setPrintType] = useState('');
  const [service, setService] = useState('');
  const [logOpen, setLogOpen] = useState(false);
  const register = useQuery({
    queryKey: ['transmittal-register-all'],
    queryFn: () => transmittalRegisterApi.list({}),
  });
  const areas = useQuery({
    queryKey: ['area-settlements-all'],
    queryFn: () => areaApi.list({}),
    retry: false,
  });
  const items = register.data?.items ?? [];
  const rows = useMemo(
    () =>
      (register.data?.items ?? []).filter((r) => {
        const projName = String(r.project?.name ?? r.projectName ?? '').toLowerCase();
        return (
          (!docType || r.docType === docType) &&
          printMatches(r.print, printType) &&
          (!service || r.service === service) &&
          (!search.trim() || projName.includes(search.trim().toLowerCase()))
        );
      }),
    [register.data, docType, printType, service, search],
  );
  const sheets = rows.reduce((sum, r) => sum + Number(r.total ?? 0), 0);
  const revisions = rows.filter((r) => /^R[1-9]/.test(String(r.rev ?? ''))).length;
  const projectCount = new Set(rows.map((r) => String(r.project?._id ?? r.project ?? r.projectName ?? '—'))).size;
  const registerLabel = monthYearOf(items);
  const variances = useMemo(
    () => [...(areas.data?.items ?? [])].sort((a, b) =>
      String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))),
    [areas.data],
  );
  const columns = [
    { key: 'date', label: 'Date', render: (r) => fmtRegisterDate(r.date) },
    { key: 'project', label: 'Project', render: (r) => r.project?.name ?? r.projectName ?? '—' },
    { key: 'dept', label: 'Dept', render: (r) => r.dept ?? '—' },
    { key: 'print', label: 'Print', render: (r) => r.print ?? '—' },
    { key: 'docType', label: 'Document Type', render: (r) => r.docType ?? '—' },
    { key: 'service', label: 'Service', render: (r) => r.service ?? '—' },
    { key: 'team', label: 'Team', render: (r) => r.team ?? '—' },
    { key: 'trNo', label: 'TR No.', render: (r) => <span className="mono">{r.trNo ?? '—'}</span> },
    { key: 'qty', label: 'Qty', render: (r) => r.qty ?? 0 },
    { key: 'sets', label: 'Set', render: (r) => r.sets ?? 0 },
    { key: 'total', label: 'Total', render: (r) => r.total ?? 0 },
    { key: 'rev', label: 'Rev', render: (r) => r.rev ?? '—' },
    { key: 'reason', label: 'Reason for revision', render: (r) => r.reason ?? '—' },
    rowStatus.statusColumn,
  ];
  return (
    <div id="view-transmittals">
      <div className="page-head">
        <div className="page-title">Transmittal Log</div>
        <div className="page-sub">{`Your assigned projects · ${registerLabel} · ${projectCount} projects`}</div>
      </div>
      <KpiDropGrid cards={registerCards(rows, sheets, revisions, projectCount)} />
      <Tabs tabs={HR_TABS} active={tab} onChange={setTab} />
      {tab === 'register' && (
      <Panel title={`${registerLabel} register`}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--ink-muted)', marginBottom: 12, paddingLeft: 4 }}>
          <span>Date</span> · <span>Project</span> · <span>Dept</span> · <span>Print</span> · <span>Document Type</span> · <span>Service</span> · <span>Team</span> · <span>TR No.</span> · <span>Drawing</span> · <span>Sheets</span> · <span>Revision</span>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <input className="form-input" style={{ maxWidth: 170 }} placeholder="Search project" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="filter-select" value={docType} onChange={(e) => setDocType(e.target.value)}><option value="">All document types</option>{DIR_DOC_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
          <select className="filter-select" value={printType} onChange={(e) => setPrintType(e.target.value)}><option value="">All print types</option>{DIR_PRINT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
          <select className="filter-select" value={service} onChange={(e) => setService(e.target.value)}><option value="">All services</option>{DIR_SERVICES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
          <button type="button" className="btn-primary" onClick={() => setLogOpen(true)}>Log transmittal</button>
          <button type="button" className="approve-btn" onClick={() => downloadCsv(rows, columns.map((c) => ({ key: c.key, label: c.label, value: c.render ? (r) => {
            if (c.key === 'date') return fmtRegisterDate(r.date);
            if (c.key === 'project') return r.project?.name ?? r.projectName;
            return r[c.key];
          } : undefined })), 'transmittal-register.csv')}>Export CSV</button>
        </div>
        {register.isLoading ? <EmptyState text="Loading register…" /> : register.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{register.error.message}</div>
        ) : (
          <DataTable columns={columns} rows={rows} emptyText="No transmittals match these filters." />
        )}
      </Panel>
      )}
      {tab === 'variance' && (
      <Panel title="Area Variance" sub="Initial vs. revised built-up area, as reconciled by QS">
        {areas.isLoading ? <EmptyState text="Loading…" /> : areas.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{areas.error.message}</div>
        ) : (
          <DataTable
            columns={[
              { key: 'project', label: 'Project', render: (r) => r.project?.name ?? '—' },
              { key: 'zone', label: 'Zone / block', render: (r) => r.zone ?? '—' },
              { key: 'initial', label: 'Initial (sqft)', render: (r) => fmtInt(r.initial) },
              { key: 'revised', label: 'Revised (sqft)', render: (r) => fmtInt(r.revised) },
              { key: 'variance', label: 'Variance', render: (r) => fmtSigned(Number(r.revised) - Number(r.initial)) },
              { key: 'status', label: 'Status', render: (r) => <StatusPill tone={varianceTone(varianceLabel(r.status))}>{varianceLabel(r.status)}</StatusPill> },
              { key: 'remarks', label: 'Remarks', render: (r) => r.remarks ?? '—' },
            ]}
            rows={variances}
            emptyText="No area settlements yet."
          />
        )}
      </Panel>
      )}
      {logOpen && (
        <Modal title="Log transmittal" onClose={() => setLogOpen(false)} wide>
          <LogTransmittalForm onDone={() => setLogOpen(false)} />
        </Modal>
      )}
    </div>
  );
}
