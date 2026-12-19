import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { spocApi } from '../lib/spocApi.js';
import { rfiApi } from '../lib/functionsApi.js';
import { calendarDays, today as todayIst } from '../lib/stageTimeline.js';
import Panel from './Panel.jsx';
import StatusPill from './StatusPill.jsx';
import Modal from './Modal.jsx';
import Tabs from './Tabs.jsx';
import FollowUpRespond, { LastResponse } from './FollowUpRespond.jsx';

// 04 Dec 2026 (DT-MIS Due Date Tracking): SPOC Dashboard → Pending & Follow-ups.
// SPOCs add, edit, reschedule (reason mandatory), complete and reopen their
// follow-ups; the Design Management Head sees every SPOC's follow-ups read-only.
// Status is derived from the due date, refreshed on open and every minute, and
// every change is written to the append-only Activity Log by the API.
const TYPES = ['Meeting', 'Drawing Revision', 'Submission', 'Other'];
const SERVICES = ['Structural', 'Mechanical', 'Electrical', 'Plumbing', 'Fire', 'QS', 'QAQC', 'BIM', 'GBS', 'General'];
const STATUSES = ['Upcoming', 'Due Today', 'Overdue', 'Completed'];
const TONE = { Upcoming: 'blueprint', 'Due Today': 'amber', Overdue: 'rust', Completed: 'forest' };
const ORDER = { Overdue: 0, 'Due Today': 1, Upcoming: 2, Completed: 3 };
const SEEN_KEY = 'dtmis.followUps.overdueSeen';

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
const fmtAt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const mono = { fontFamily: 'var(--font-mono)', fontSize: 12.5 };
const pname = (f) => f.project?.name || f.project?.code || '—';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function statusOf(f, today) {
  if (f.status !== 'Open') return 'Completed';
  const due = day(f.dueDate);
  return due > today ? 'Upcoming' : due === today ? 'Due Today' : 'Overdue';
}

function readSeen() {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Set(); }
}
function writeSeen(set) {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...set].slice(-500))); } catch { /* storage unavailable */ }
}

const ErrorLine = ({ error }) => (error ? <div className="login-error" role="alert" style={{ display: 'block' }}>{error.message ?? String(error)}</div> : null);

function FollowUpForm({ initial, options, lockedService, onClose, onSaved }) {
  const editing = !!initial;
  const [form, setForm] = useState(() => (initial ? {
    project: String(initial.project?._id ?? initial.project ?? ''), kind: initial.kind, item: initial.item,
    assignee: String(initial.assignee ?? ''), dueDate: day(initial.dueDate), service: initial.service ?? '', remarks: initial.remarks ?? '', reason: '',
  } : { project: '', kind: '', item: '', assignee: '', dueDate: '', service: lockedService ?? '', remarks: '', reason: '' }));
  const [err, setErr] = useState('');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const dateChanged = editing && form.dueDate && form.dueDate !== day(initial.dueDate);
  const save = useMutation({
    mutationFn: () => {
      const body = { project: form.project, kind: form.kind, item: form.item.trim(), assignee: form.assignee, dueDate: form.dueDate, service: form.service, remarks: form.remarks.trim() };
      if (!editing) return spocApi.followUpCreate(body);
      return spocApi.followUpUpdate(initial._id, { ...body, ...(dateChanged ? { reason: form.reason.trim() } : {}) });
    },
    onSuccess: () => onSaved(),
    onError: (e) => setErr(e.message),
  });
  const submit = (e) => {
    e.preventDefault();
    const missing = [['project', 'Project Name'], ['kind', 'Follow-up Type'], ['item', 'Description / Action Required'], ['assignee', 'Assigned To'], ['dueDate', 'Due Date']]
      .filter(([k]) => !String(form[k] ?? '').trim()).map(([, l]) => l);
    if (missing.length) return setErr(`Fill in: ${missing.join(', ')}.`);
    if (dateChanged && !form.reason.trim()) return setErr('Reason for date change is mandatory.');
    setErr('');
    return save.mutate();
  };
  const projects = options?.projects ?? [];
  const employees = options?.employees ?? [];
  const serviceOptions = form.service && !SERVICES.includes(form.service) ? [...SERVICES, form.service] : SERVICES;
  return (
    <Modal title={editing ? 'Edit follow-up' : 'Add Follow-up'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="field-grid">
          <div className="form-row">
            <label className="form-label" htmlFor="fu-project">Project Name *</label>
            <select id="fu-project" className="filter-select" style={{ width: '100%' }} value={form.project} onChange={(e) => set('project', e.target.value)}>
              <option value="">Select project</option>
              {projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="fu-kind">Follow-up Type *</label>
            <select id="fu-kind" className="filter-select" style={{ width: '100%' }} value={form.kind} onChange={(e) => set('kind', e.target.value)}>
              <option value="">Select type</option>
              {TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="fu-service">Service</label>
            <select id="fu-service" className="filter-select" style={{ width: '100%' }} value={form.service} disabled={!!lockedService} onChange={(e) => set('service', e.target.value)}>
              <option value="">Not specified</option>
              {serviceOptions.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div className="form-row" style={{ gridColumn: '1 / -1' }}>
            <label className="form-label" htmlFor="fu-item">Description / Action Required *</label>
            <textarea id="fu-item" className="form-input" rows={2} maxLength={1000} value={form.item} onChange={(e) => set('item', e.target.value)} />
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="fu-assignee">Assigned To *</label>
            <select id="fu-assignee" className="filter-select" style={{ width: '100%' }} value={form.assignee} onChange={(e) => set('assignee', e.target.value)}>
              <option value="">Select person</option>
              {employees.map((e) => <option key={e._id} value={e._id}>{e.name}{e.empId ? ` (${e.empId})` : ''}{e.branch ? ` · ${e.branch}` : ''}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="fu-due">Due Date *</label>
            <input id="fu-due" type="date" className="form-input" value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} />
          </div>
          {dateChanged && (
            <div className="form-row fu-date-box" style={{ gridColumn: '1 / -1' }}>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 6, fontSize: 13 }}>
                <span>Original: <b style={mono}>{fmt(initial.origDue ?? initial.dueDate)}</b></span>
                <span>Current: <b style={mono}>{fmt(initial.dueDate)}</b></span>
                <span>New: <b style={mono}>{fmt(form.dueDate)}</b></span>
              </div>
              <label className="form-label" htmlFor="fu-reason">Reason for date change *</label>
              <input id="fu-reason" className="form-input" maxLength={500} value={form.reason} onChange={(e) => set('reason', e.target.value)} />
            </div>
          )}
          <div className="form-row" style={{ gridColumn: '1 / -1' }}>
            <label className="form-label" htmlFor="fu-remarks">Remarks</label>
            <textarea id="fu-remarks" className="form-input" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} />
          </div>
        </div>
        {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
        <button type="submit" className="btn-primary" disabled={save.isPending} style={{ marginTop: 8 }}>{save.isPending ? 'Saving…' : 'Save'}</button>
      </form>
    </Modal>
  );
}

function CompleteDialog({ f, today, onClose, onSaved }) {
  const [completedOn, setCompletedOn] = useState(today);
  const [remarks, setRemarks] = useState('');
  const save = useMutation({ mutationFn: () => spocApi.followUpComplete(f._id, { completedOn, remarks: remarks.trim() }), onSuccess: onSaved });
  return (
    <Modal title="Mark as Completed" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p style={{ fontSize: 13 }}><b>{pname(f)}</b> · {f.item}</p>
        <div className="form-row">
          <label className="form-label" htmlFor="fu-done-on">Completed on</label>
          <input id="fu-done-on" type="date" className="form-input" required value={completedOn} onChange={(e) => setCompletedOn(e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="fu-done-remarks">Closing remarks</label>
          <textarea id="fu-done-remarks" className="form-input" rows={2} maxLength={1000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </div>
        <ErrorLine error={save.error} />
        <button type="submit" className="btn-primary" disabled={save.isPending || !completedOn}>{save.isPending ? 'Saving…' : '✓ Complete'}</button>
      </form>
    </Modal>
  );
}

function ActivityTable({ rows, showProject = true }) {
  if (!rows.length) return <p style={{ color: 'var(--ink-muted)', fontSize: 13.5 }}>Nothing logged yet.</p>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="data fu-stack">
        <thead><tr><th>Date &amp; time</th>{showProject && <th>Project</th>}{showProject && <th>Follow-up</th>}<th>Event</th><th>Detail</th><th>By</th></tr></thead>
        <tbody>
          {rows.map((l) => (
            <tr key={l._id}>
              <td data-label="Date & time" style={mono}>{fmtAt(l.at)}</td>
              {showProject && <td data-label="Project">{l.project?.name || l.project?.code || '—'}</td>}
              {showProject && <td data-label="Follow-up">{l.followUp ? `${l.followUp.kind}: ${l.followUp.item}` : '—'}</td>}
              <td data-label="Event">{/overdue/i.test(l.action) ? <StatusPill tone="rust">{l.action}</StatusPill> : l.action}</td>
              <td data-label="Detail" style={{ whiteSpace: 'pre-wrap' }}>{l.detail || '—'}</td>
              <td data-label="By">{l.byName}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HistoryDialog({ f, today, canEdit, onClose, onChanged }) {
  const q = useQuery({ queryKey: ['spoc-follow-up-activity', 'item', f._id], queryFn: () => spocApi.followUpActivity({ followUp: f._id }) });
  const reopen = useMutation({ mutationFn: () => spocApi.followUpReopen(f._id), onSuccess: () => { q.refetch(); onChanged(); } });
  const s = statusOf(f, today);
  return (
    <Modal title="Follow-up history" onClose={onClose} wide>
      <p style={{ fontSize: 13.5, marginTop: 0 }}><b>{pname(f)}</b> · {f.kind} · {f.item}</p>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, fontSize: 13 }}>
        <div><dt className="form-label">Status</dt><dd style={{ margin: 0 }}><StatusPill tone={TONE[s]}>{s}</StatusPill></dd></div>
        <div><dt className="form-label">Assigned to</dt><dd style={{ margin: 0 }}>{f.assigneeName || '—'}</dd></div>
        <div><dt className="form-label">Original due date</dt><dd style={{ margin: 0, ...mono }}>{fmt(f.origDue ?? f.dueDate)}</dd></div>
        <div><dt className="form-label">Current due date</dt><dd style={{ margin: 0, ...mono }}>{fmt(f.dueDate)}{f.revisions?.length ? ` · Rev ×${f.revisions.length}` : ''}</dd></div>
        {f.status !== 'Open' && <div><dt className="form-label">Completed</dt><dd style={{ margin: 0 }}><span style={mono}>{fmt(f.completedOn)}</span>{f.completedBy?.name ? ` by ${f.completedBy.name}` : ''}</dd></div>}
      </dl>
      {canEdit && f.status !== 'Open' && (
        <div style={{ margin: '8px 0' }}>
          <button type="button" className="approve-btn" disabled={reopen.isPending} onClick={() => reopen.mutate()}>{reopen.isPending ? 'Reopening…' : 'Reopen'}</button>
          <ErrorLine error={reopen.error} />
        </div>
      )}
      <h4 style={{ margin: '12px 0 6px' }}>Timeline</h4>
      {q.isLoading ? <p>Loading…</p> : <ActivityTable rows={q.data?.items ?? []} showProject={false} />}
    </Modal>
  );
}

function AlertList({ rows, today, tone }) {
  return (
    <ul className="fu-alert-list">
      {rows.map((f) => {
        const n = calendarDays(today, day(f.dueDate));
        return (
          <li key={f._id}>
            <span><b>{pname(f)}</b> · {f.kind} · {f.item}</span>
            <span style={{ color: `var(--${tone}-dark)`, whiteSpace: 'nowrap' }}>
              <span style={mono}>{fmt(f.dueDate)}</span> · {n > 0 ? `${plural(n, 'day')} overdue` : n === 0 ? 'due today' : `${plural(-n, 'day')} left`}
              {f.assigneeName ? ` · ${f.assigneeName}` : ''}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * `projectId` limits everything to one project (project page); without it the
 * SPOC sees all their projects and the DMH sees every SPOC's follow-ups.
 * `service` (a label such as 'Structural') limits the list to one service and
 * locks the service on new follow-ups (service tabs on the project page).
 */
export default function SpocFollowUpPanel({ projectId, title = 'Pending & Follow-ups', service, readOnly = false }) {
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ['spoc-follow-ups', projectId ?? 'all', service ?? ''],
    queryFn: () => spocApi.followUps(projectId, service ? { service } : {}),
    refetchInterval: 60000,
    refetchOnWindowFocus: true,
  });
  const canEdit = !readOnly && !!q.data?.canEdit; // 19 Dec 2026: readOnly hides add/edit on the project page
  const optionsQ = useQuery({ queryKey: ['spoc-follow-up-options'], queryFn: spocApi.followUpOptions, enabled: canEdit, staleTime: 300000 });
  const [view, setView] = useState('list');
  const [search, setSearch] = useState('');
  const [fProject, setFProject] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [fType, setFType] = useState('');
  const [fService, setFService] = useState('');
  const [dialog, setDialog] = useState(null); // { kind: 'add'|'edit'|'complete'|'history'|'alerts', f? }
  // Status is recomputed every minute even between refetches.
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 60000); return () => clearInterval(t); }, []);
  const today = useMemo(() => todayIst(), [tick, q.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(() => (q.data?.items ?? []).map((f) => ({ ...f, st: statusOf(f, today) })), [q.data, today]);
  const sorted = useMemo(() => [...items].sort((a, b) => (ORDER[a.st] - ORDER[b.st])
    || (a.st === 'Completed' ? String(b.completedOn ?? '').localeCompare(String(a.completedOn ?? '')) : day(a.dueDate).localeCompare(day(b.dueDate)))), [items]);
  const count = (s) => items.filter((f) => f.st === s).length;
  const overdue = sorted.filter((f) => f.st === 'Overdue');
  const soon = sorted.filter((f) => f.st !== 'Completed' && f.st !== 'Overdue' && calendarDays(day(f.dueDate), today) <= 3);
  const projects = useMemo(() => [...new Map(items.map((f) => [String(f.project?._id ?? f.project), pname(f)])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [items]);
  const showSpoc = !projectId && !canEdit;
  const me = q.data?.me ?? '';
  const serviceChoices = useMemo(() => [...new Set([...SERVICES, ...items.map((f) => f.service).filter(Boolean)])], [items]);

  const needle = search.trim().toLowerCase();
  const shown = sorted.filter((f) => (!fProject || String(f.project?._id ?? f.project) === fProject)
    && (!fStatus || f.st === fStatus)
    && (!fType || f.kind === fType)
    && (!fService || (f.service ?? '') === fService)
    && (!needle || [pname(f), f.item, f.assigneeName, f.remarks, f.kind, f.service].some((v) => String(v ?? '').toLowerCase().includes(needle))));

  // "Awaiting response": RFIs of type 'Awaiting response' on the SPOC's projects.
  const awaitingQ = useQuery({
    queryKey: ['spoc-awaiting-response', projectId ?? 'all'],
    queryFn: () => rfiApi.list(projectId ? { project: projectId } : {}),
    enabled: canEdit && view === 'awaiting',
  });
  const awaitingRows = useMemo(() => (awaitingQ.data?.items ?? [])
    .filter((r) => String(r.type ?? '').trim().toLowerCase() === 'awaiting response' && r.status !== 'Closed')
    .filter((r) => !service || ![r.service, r.team].some(Boolean) || [r.service, r.team].some((v) => String(v ?? '').toLowerCase() === service.toLowerCase())), [awaitingQ.data, service]);

  // First time an item is found overdue the SPOC gets a red pop-up (once per due date).
  const [seenTick, setSeenTick] = useState(0);
  const freshOverdue = useMemo(() => {
    if (!canEdit) return [];
    const seen = readSeen();
    return overdue.filter((f) => !seen.has(`${f._id}:${day(f.dueDate)}`));
  }, [canEdit, overdue, seenTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const dismissOverdue = () => {
    const seen = readSeen();
    freshOverdue.forEach((f) => seen.add(`${f._id}:${day(f.dueDate)}`));
    writeSeen(seen);
    setSeenTick((n) => n + 1);
  };

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['spoc-follow-ups'] });
    queryClient.invalidateQueries({ queryKey: ['spoc-follow-up-activity'] });
  };
  const close = () => setDialog(null);
  const saved = () => { close(); refresh(); };
  const pickStatus = (s) => { setView('list'); setFStatus((cur) => (cur === s ? '' : s)); };
  const alertCount = overdue.length + count('Due Today');

  return (
    <div className="fu-tracker">
      <Panel
        title={title}
        sub={q.isLoading ? 'Loading…' : showSpoc ? 'All SPOCs · read-only' : 'Meetings, drawing revisions and submissions with an owner and a due date'}
        actions={(
          <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="approve-btn fu-alerts-btn" onClick={() => setDialog({ kind: 'alerts' })} aria-label={`Alerts, ${alertCount} overdue or due today`}>
              Alerts{alertCount > 0 && <span className="fu-badge">{alertCount}</span>}
            </button>
            {canEdit && <button type="button" className="btn-primary" onClick={() => setDialog({ kind: 'add' })}>+ Add Follow-up</button>}
          </span>
        )}
      >
        <ErrorLine error={q.error} />
        <div className="fu-cards">
          {['Upcoming', 'Due Today'].map((s) => (
            <button key={s} type="button" className={`fu-card ${TONE[s]}${fStatus === s ? ' active' : ''}`} onClick={() => pickStatus(s)} aria-pressed={fStatus === s}>
              <span className="fu-card-label">{s}</span>
              <span className="fu-card-value">{count(s)}</span>
            </button>
          ))}
        </div>
        <div className="fu-panels">
          <section className="fu-panel rust" aria-label="Overdue">
            <h4>Overdue <span className="fu-badge">{overdue.length}</span></h4>
            {overdue.length ? <AlertList rows={overdue} today={today} tone="rust" /> : <p>Nothing overdue.</p>}
          </section>
          <section className="fu-panel amber" aria-label="Due today and next 3 days">
            <h4>Due today &amp; next 3 days <span className="fu-badge">{soon.length}</span></h4>
            {soon.length ? <AlertList rows={soon} today={today} tone="amber" /> : <p>Nothing due in the next 3 days.</p>}
          </section>
        </div>
      </Panel>

      {canEdit && <Tabs tabs={[{ key: 'list', label: 'Follow-ups' }, { key: 'awaiting', label: 'Awaiting response' }]} active={view} onChange={setView} />}

      {view === 'list' && (
        <Panel title="Follow-ups" sub={`${shown.length} of ${items.length} follow-ups`}>
          <div className="fu-filters">
            <input className="form-input" aria-label="Search follow-ups" placeholder="Search project, action, assignee, remarks, type" value={search} onChange={(e) => setSearch(e.target.value)} />
            {!projectId && (
              <select className="filter-select" aria-label="Project" value={fProject} onChange={(e) => setFProject(e.target.value)}>
                <option value="">All projects</option>
                {projects.map(([idv, name]) => <option key={idv} value={idv}>{name}</option>)}
              </select>
            )}
            <select className="filter-select" aria-label="Status" value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
              <option value="">All statuses</option>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
            <select className="filter-select" aria-label="Type" value={fType} onChange={(e) => setFType(e.target.value)}>
              <option value="">All types</option>
              {TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
            {!service && (
              <select className="filter-select" aria-label="Service" value={fService} onChange={(e) => setFService(e.target.value)}>
                <option value="">All services</option>
                {serviceChoices.map((t) => <option key={t}>{t}</option>)}
              </select>
            )}
          </div>
          {!shown.length ? (
            <p style={{ color: 'var(--ink-muted)', fontSize: 13.5 }}>
              {q.isLoading ? 'Loading…' : items.length ? 'No follow-ups match the search and filters.' : 'No follow-ups yet.'}
            </p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data fu-stack">
                <thead>
                  <tr>
                    {!projectId && <th>Project</th>}<th>Type</th>{!service && <th>Service</th>}<th>Description / action</th><th>Assigned to</th>{showSpoc && <th>SPOC</th>}<th>Due date</th><th>Status</th><th>Response</th><th>Remarks</th><th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((f) => (
                    <tr key={f._id} className={f.st === 'Overdue' ? 'fu-row-overdue' : undefined}>
                      {!projectId && <td data-label="Project">{pname(f)}</td>}
                      <td data-label="Type">{f.kind}</td>
                      {!service && <td data-label="Service">{f.service || '—'}</td>}
                      <td data-label="Action">{f.item}</td>
                      <td data-label="Assigned to">{f.assigneeName || '—'}</td>
                      {showSpoc && <td data-label="SPOC">{f.spoc?.name || f.createdBy?.name || '—'}</td>}
                      <td data-label="Due date">
                        <span style={mono}>{fmt(f.dueDate)}</span>
                        {f.revisions?.length > 0 && <span className="fu-rev" title={`Original due date: ${fmt(f.origDue)}`}>Rev ×{f.revisions.length}</span>}
                      </td>
                      <td data-label="Status">
                        <StatusPill tone={TONE[f.st]}>{f.st}</StatusPill>
                        {f.st === 'Completed' && f.completedOn && <div style={{ ...mono, fontSize: 11.5, marginTop: 2 }}>{fmt(f.completedOn)}{f.completedBy?.name ? ` · ${f.completedBy.name}` : ''}</div>}
                      </td>
                      <td data-label="Response">
                        <LastResponse f={f} />
                        {me && String(f.assignee ?? '') === me && f.status === 'Open' && <div style={{ marginTop: 6 }}><FollowUpRespond f={f} /></div>}
                      </td>
                      <td data-label="Remarks">{f.remarks || '—'}</td>
                      <td data-label="">
                        <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {canEdit && f.status === 'Open' && <button type="button" className="approve-btn" onClick={() => setDialog({ kind: 'edit', f })}>Edit</button>}
                          {canEdit && f.status === 'Open' && <button type="button" className="approve-btn" onClick={() => setDialog({ kind: 'complete', f })}>✓ Complete</button>}
                          <button type="button" className="approve-btn" onClick={() => setDialog({ kind: 'history', f })}>History</button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {canEdit && view === 'awaiting' && (
        <Panel title="Awaiting response" sub={`${awaitingRows.length} item${awaitingRows.length === 1 ? '' : 's'} waiting on someone else`}>
          <ErrorLine error={awaitingQ.error} />
          {awaitingQ.isLoading ? <p>Loading…</p> : !awaitingRows.length ? (
            <p style={{ color: 'var(--ink-muted)', fontSize: 13.5 }}>Nothing awaiting response.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data fu-stack">
                <thead><tr><th>Project</th><th>Item</th><th>Waiting on</th><th>Raised by</th><th>Since</th><th>Status</th></tr></thead>
                <tbody>
                  {awaitingRows.map((r) => (
                    <tr key={r._id}>
                      <td data-label="Project">{r.project?.name || r.project?.code || '—'}</td>
                      <td data-label="Item">{r.subject || r.description || '—'}</td>
                      <td data-label="Waiting on">{r.assignedTo || r.raiserName || '—'}</td>
                      <td data-label="Raised by">{r.raisedBy?.name || r.raiserName || '—'}</td>
                      <td data-label="Since" style={mono}>{fmt(r.createdAt)}</td>
                      <td data-label="Status"><StatusPill status={r.status}>{r.status}</StatusPill></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <FollowUpForm initial={dialog.f} options={optionsQ.data} lockedService={service} onClose={close} onSaved={saved} />
      )}
      {dialog?.kind === 'complete' && <CompleteDialog f={dialog.f} today={today} onClose={close} onSaved={saved} />}
      {dialog?.kind === 'history' && (
        <HistoryDialog
          f={items.find((x) => x._id === dialog.f._id) ?? dialog.f}
          today={today}
          canEdit={canEdit}
          onClose={close}
          onChanged={refresh}
        />
      )}
      {dialog?.kind === 'alerts' && (
        <Modal title="Alerts" onClose={close}>
          <h4 style={{ margin: '0 0 4px', color: 'var(--rust-dark)' }}>Overdue ({overdue.length})</h4>
          {overdue.length ? <AlertList rows={overdue} today={today} tone="rust" /> : <p>Nothing overdue.</p>}
          <h4 style={{ margin: '12px 0 4px', color: 'var(--amber-dark)' }}>Due today &amp; next 3 days ({soon.length})</h4>
          {soon.length ? <AlertList rows={soon} today={today} tone="amber" /> : <p>Nothing due in the next 3 days.</p>}
        </Modal>
      )}
      {!dialog && freshOverdue.length > 0 && (
        <Modal title="Follow-ups overdue" onClose={dismissOverdue}>
          <div className="fu-overdue-pop" role="alert">
            <p style={{ marginTop: 0 }}>{plural(freshOverdue.length, 'follow-up')} {freshOverdue.length === 1 ? 'is' : 'are'} now overdue:</p>
            <AlertList rows={freshOverdue} today={today} tone="rust" />
          </div>
          <button type="button" className="btn-primary" onClick={dismissOverdue} style={{ marginTop: 8 }}>OK</button>
        </Modal>
      )}
    </div>
  );
}
