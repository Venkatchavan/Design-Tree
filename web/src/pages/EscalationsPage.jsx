import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { escalationsApi } from '../lib/escalationsApi.js';
import Panel from '../components/Panel.jsx';
import StatusPill from '../components/StatusPill.jsx';
import Modal from '../components/Modal.jsx';
import Tabs from '../components/Tabs.jsx';
import KpiDropGrid from '../components/KpiDropGrid.jsx';

// 04 Dec 2026: DT-MIS Escalation Management Module.
// SPOCs: Raise Escalation · My · Pending · Forwarded · Resolved.
// TL/PTL, ATD/TD, Associate Director, Executive / Founding Directors: the
// management dashboard plus the escalations they hold or oversee, with
// acknowledge / action / forward / assign / intervene / resolve.
const DONE = ['Resolved', 'Closed'];
const AWAITING_ACK = ['Submitted', 'Pending Acknowledgement', 'Forwarded'];
const STATUS_TONE = {
  Submitted: 'violet', 'Pending Acknowledgement': 'amber', Acknowledged: 'teal', 'In Progress': 'blueprint',
  Forwarded: 'violet', 'Awaiting Information': 'amber', Resolved: 'forest', Closed: 'neutral',
};
const PRIORITY_TONE = { Low: 'neutral', Medium: 'blueprint', High: 'amber', Critical: 'rust' };
const ROLE_LABEL = {
  team_lead: 'TL / PTL', assoc_technical_director: 'ATD', technical_director: 'TD', associate_director: 'Associate Director',
  executive_director: 'Executive Director', founding_director: 'Founding Director',
};
const AGEING = [['0–2 days', 0, 2], ['3–7 days', 3, 7], ['8–15 days', 8, 15], ['Over 15 days', 16, Infinity]];

const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const fmtAt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const pname = (e) => e.project?.name || e.project?.code || '—';
const open = (e) => !DONE.includes(e.status);
const daysTo = (a, b) => (a && b ? (new Date(b) - new Date(a)) / 86400000 : null);
const avg = (xs) => (xs.length ? (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(1) : '—');
const ErrorLine = ({ error }) => (error ? <div className="login-error" role="alert" style={{ display: 'block' }}>{error.message ?? String(error)}</div> : null);

function EscalationTable({ rows, onOpen, showRaisedBy, empty }) {
  if (!rows.length) return <p style={{ color: 'var(--ink-muted)', fontSize: 13.5 }}>{empty}</p>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="data fu-stack">
        <thead>
          <tr><th>No.</th><th>Subject</th><th>Project / service</th><th>Category</th><th>Priority</th>{showRaisedBy && <th>Raised by</th>}<th>Responsible authority</th><th>Status</th><th>Required by</th><th>Age</th></tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e._id} className={`row-click${e.overdue ? ' fu-row-overdue' : ''}`} onClick={() => onOpen(e)}>
              <td data-label="No." style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, whiteSpace: 'nowrap' }}>{e.number}{e.confidential && <span className="fu-rev" title="Confidential">Confidential</span>}</td>
              <td data-label="Subject">{e.subject}</td>
              <td data-label="Project / service">{pname(e)}{e.service ? ` · ${e.service}` : ''}</td>
              <td data-label="Category">{e.category}</td>
              <td data-label="Priority"><StatusPill tone={PRIORITY_TONE[e.priority]}>{e.priority}</StatusPill></td>
              {showRaisedBy && <td data-label="Raised by">{e.raisedBy?.name || '—'}</td>}
              <td data-label="Responsible authority">{e.assignedTo?.name || '—'}<div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{e.levelLabel}</div></td>
              <td data-label="Status"><StatusPill tone={STATUS_TONE[e.status]}>{e.status}</StatusPill>{e.overdue && <div style={{ fontSize: 11.5, color: 'var(--rust-dark)', fontWeight: 600 }}>Overdue</div>}</td>
              <td data-label="Required by" style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>{fmt(e.requiredBy)}</td>
              <td data-label="Age">{e.ageDays} d</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AuthorityPicker({ levels, minLevel = 1, project, value, onChange, idPrefix }) {
  const choices = levels.filter((l) => l.level >= minLevel);
  const [level, setLevel] = useState(choices[0]?.level ?? 1);
  const q = useQuery({ queryKey: ['escalation-authorities', level, project ?? ''], queryFn: () => escalationsApi.authorities({ level, project }), enabled: !!level });
  const people = q.data?.items ?? [];
  return (
    <>
      <div className="form-row">
        <label className="form-label" htmlFor={`${idPrefix}-level`}>Escalate to level *</label>
        <select id={`${idPrefix}-level`} className="filter-select" style={{ width: '100%' }} value={level} onChange={(e) => { setLevel(Number(e.target.value)); onChange({ level: Number(e.target.value), to: '' }); }}>
          {choices.map((l) => <option key={l.level} value={l.level}>{l.label}</option>)}
        </select>
      </div>
      <div className="form-row">
        <label className="form-label" htmlFor={`${idPrefix}-to`}>Responsible authority *</label>
        <select id={`${idPrefix}-to`} className="filter-select" style={{ width: '100%' }} value={value} onChange={(e) => onChange({ level, to: e.target.value })}>
          <option value="">{q.isLoading ? 'Loading…' : 'Select person'}</option>
          {people.map((p) => <option key={p._id} value={p._id}>{p.suggested ? '★ ' : ''}{p.name} · {ROLE_LABEL[p.role] ?? p.role}{p.department ? ` · ${p.department}` : ''}{p.branch ? ` · ${p.branch}` : ''}</option>)}
        </select>
        <small style={{ color: 'var(--ink-muted)' }}>★ in your reporting hierarchy / project team</small>
      </div>
    </>
  );
}

function RaiseForm({ meta, onDone }) {
  const projectsQ = useQuery({ queryKey: ['escalation-projects'], queryFn: escalationsApi.projects });
  const blank = { scope: 'Project', project: '', service: '', category: '', priority: '', subject: '', description: '', requiredBy: '', confidential: false, level: 1, assignedTo: '' };
  const [form, setForm] = useState(blank);
  const [err, setErr] = useState('');
  const [pickerKey, setPickerKey] = useState(0);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const projects = projectsQ.data?.items ?? [];
  const project = projects.find((p) => p._id === form.project);
  const save = useMutation({
    mutationFn: () => escalationsApi.create({ ...form, service: form.scope === 'Service' ? form.service : undefined }),
    onSuccess: (r) => { setForm(blank); setPickerKey((k) => k + 1); setErr(''); onDone(r.item); },
    onError: (e) => setErr(e.message),
  });
  const submit = (e) => {
    e.preventDefault();
    const missing = [['project', 'Project'], ['category', 'Category'], ['priority', 'Priority'], ['subject', 'Subject'], ['description', 'Description'], ['requiredBy', 'Resolution required by'], ['assignedTo', 'Responsible authority']]
      .filter(([k]) => !String(form[k] ?? '').trim()).map(([, l]) => l);
    if (form.scope === 'Service' && !form.service) missing.unshift('Service');
    if (missing.length) return setErr(`Fill in: ${missing.join(', ')}.`);
    setErr('');
    return save.mutate();
  };
  return (
    <Panel title="Raise Escalation" sub="Project or service escalation for your allotted projects. It goes to the responsible authority you select; you can escalate directly to higher management where required.">
      <form onSubmit={submit} noValidate>
        <div className="field-grid">
          <div className="form-row">
            <label className="form-label" htmlFor="esc-scope">Escalation for *</label>
            <select id="esc-scope" className="filter-select" style={{ width: '100%' }} value={form.scope} onChange={(e) => set('scope', e.target.value)}>
              <option value="Project">Project</option>
              <option value="Service">Service</option>
            </select>
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="esc-project">Project *</label>
            <select id="esc-project" className="filter-select" style={{ width: '100%' }} value={form.project} onChange={(e) => { set('project', e.target.value); set('service', ''); }}>
              <option value="">{projectsQ.isLoading ? 'Loading…' : 'Select project'}</option>
              {projects.map((p) => <option key={p._id} value={p._id}>{p.name}{p.branch ? ` · ${p.branch}` : ''}</option>)}
            </select>
          </div>
          {form.scope === 'Service' && (
            <div className="form-row">
              <label className="form-label" htmlFor="esc-service">Service *</label>
              <select id="esc-service" className="filter-select" style={{ width: '100%' }} value={form.service} onChange={(e) => set('service', e.target.value)}>
                <option value="">Select service</option>
                {(project?.services ?? []).map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
          )}
          <div className="form-row">
            <label className="form-label" htmlFor="esc-category">Category *</label>
            <select id="esc-category" className="filter-select" style={{ width: '100%' }} value={form.category} onChange={(e) => set('category', e.target.value)}>
              <option value="">Select category</option>
              {meta.categories.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="esc-priority">Priority *</label>
            <select id="esc-priority" className="filter-select" style={{ width: '100%' }} value={form.priority} onChange={(e) => set('priority', e.target.value)}>
              <option value="">Select priority</option>
              {meta.priorities.map((p) => <option key={p}>{p}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="esc-required">Resolution required by *</label>
            <input id="esc-required" type="date" className="form-input" value={form.requiredBy} onChange={(e) => set('requiredBy', e.target.value)} />
          </div>
          <div className="form-row" style={{ gridColumn: '1 / -1' }}>
            <label className="form-label" htmlFor="esc-subject">Subject *</label>
            <input id="esc-subject" className="form-input" maxLength={200} value={form.subject} onChange={(e) => set('subject', e.target.value)} />
          </div>
          <div className="form-row" style={{ gridColumn: '1 / -1' }}>
            <label className="form-label" htmlFor="esc-desc">Description *</label>
            <textarea id="esc-desc" className="form-input" rows={4} maxLength={4000} value={form.description} onChange={(e) => set('description', e.target.value)} />
          </div>
          <AuthorityPicker key={pickerKey} levels={meta.levels} project={form.project} value={form.assignedTo} idPrefix="esc" onChange={({ level, to }) => setForm((f) => ({ ...f, level, assignedTo: to }))} />
          <div className="form-row" style={{ gridColumn: '1 / -1' }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}>
              <input type="checkbox" checked={form.confidential} onChange={(e) => set('confidential', e.target.checked)} />
              Confidential: visible only to you, the authorities who handle it and the Executive / Founding Directors
            </label>
          </div>
        </div>
        {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
        <button type="submit" className="btn-primary" disabled={save.isPending} style={{ marginTop: 8 }}>{save.isPending ? 'Submitting…' : 'Submit escalation'}</button>
      </form>
    </Panel>
  );
}

function ActionForm({ action, item, meta, onClose, onDone }) {
  const [note, setNote] = useState('');
  const [target, setTarget] = useState({ to: '' });
  const needsTarget = action.key === 'forward' || action.key === 'assign';
  const run = useMutation({
    mutationFn: () => escalationsApi.act(item._id, action.key, needsTarget ? { to: target.to, ...(note.trim() ? { note: note.trim() } : {}) } : (note.trim() || action.noteRequired ? { note: note.trim() } : {})),
    onSuccess: onDone,
  });
  const blocked = (action.noteRequired && !note.trim()) || (needsTarget && !target.to);
  return (
    <Modal title={`${action.label} · ${item.number}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (!blocked) run.mutate(); }}>
        {needsTarget && (
          <AuthorityPicker
            levels={meta.levels}
            minLevel={action.key === 'forward' ? item.level + 1 : 1}
            project={String(item.project?._id ?? item.project ?? '')}
            value={target.to}
            idPrefix={`esc-${action.key}`}
            onChange={setTarget}
          />
        )}
        <div className="form-row">
          <label className="form-label" htmlFor="esc-note">{action.noteLabel ?? 'Note'}{action.noteRequired ? ' *' : ''}</label>
          <textarea id="esc-note" className="form-input" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <ErrorLine error={run.error} />
        <button type="submit" className="btn-primary" disabled={run.isPending || blocked}>{run.isPending ? 'Saving…' : action.label}</button>
      </form>
    </Modal>
  );
}

function DetailDialog({ id, meta, onClose, onChanged }) {
  const q = useQuery({ queryKey: ['escalation', id], queryFn: () => escalationsApi.get(id) });
  const [action, setAction] = useState(null);
  const e = q.data?.item;
  const actions = useMemo(() => {
    if (!e) return [];
    const list = [];
    const isOpen = open(e);
    const mgmt = meta.myLevel > 0;
    if (mgmt && e.isMine && AWAITING_ACK.includes(e.status)) list.push({ key: 'acknowledge', label: 'Acknowledge' });
    if (mgmt && e.isMine && isOpen && !AWAITING_ACK.includes(e.status)) list.push({ key: 'action', label: 'Update action status', noteRequired: true, noteLabel: 'Action taken' });
    if (mgmt && e.isMine && isOpen) list.push({ key: 'request-info', label: 'Request information', noteRequired: true, noteLabel: 'Information required' });
    if (mgmt && isOpen && (e.isMine || meta.myLevel > e.level) && e.level < 4) list.push({ key: 'forward', label: 'Forward to higher management' });
    if (meta.canAssign && isOpen) list.push({ key: 'assign', label: 'Assign' });
    if (meta.canIntervene && isOpen && !e.isMine) list.push({ key: 'intervene', label: 'Intervene' });
    if (isOpen && (e.isMine || meta.canIntervene) && mgmt) list.push({ key: 'resolve', label: 'Resolve', noteRequired: true, noteLabel: 'Resolution' });
    if (e.status === 'Resolved' && (meta.canRaise || meta.canIntervene)) list.push({ key: 'close', label: 'Record closure', noteLabel: 'Closing remarks' });
    list.push({ key: 'comment', label: meta.canRaise && e.status === 'Awaiting Information' ? 'Provide information' : 'Comment', noteRequired: true, noteLabel: 'Comment' });
    return list;
  }, [e, meta]);
  return (
    <Modal title={e ? `${e.number} · ${e.subject}` : 'Escalation'} onClose={onClose} wide>
      <ErrorLine error={q.error} />
      {q.isLoading && <p>Loading…</p>}
      {e && (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <StatusPill tone={STATUS_TONE[e.status]}>{e.status}</StatusPill>
            <StatusPill tone={PRIORITY_TONE[e.priority]}>{e.priority}</StatusPill>
            {e.overdue && <StatusPill tone="rust">Overdue</StatusPill>}
            {e.confidential && <StatusPill tone="violet">Confidential</StatusPill>}
          </div>
          <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, fontSize: 13, margin: 0 }}>
            {[['Project', pname(e)], ['Escalation for', e.scope === 'Service' ? `Service · ${e.service}` : 'Project'], ['Branch', e.project?.branch || e.branch || '—'], ['Category', e.category],
              ['Raised by', `${e.raisedBy?.name || '—'} · ${fmtAt(e.createdAt)}`], ['Responsible authority', `${e.assignedTo?.name || '—'} (${e.levelLabel})`], ['Department', e.department || '—'],
              ['Resolution required by', fmt(e.requiredBy)], ['Acknowledged', fmtAt(e.acknowledgedAt)], ['Resolved', e.resolvedAt ? `${fmtAt(e.resolvedAt)}${e.resolvedBy?.name ? ` · ${e.resolvedBy.name}` : ''}` : '—'], ['Age', `${e.ageDays} days`]]
              .map(([k, v]) => <div key={k}><dt className="form-label">{k}</dt><dd style={{ margin: 0 }}>{v}</dd></div>)}
          </dl>
          <p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5 }}>{e.description}</p>
          {e.resolution && <p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5 }}><b>Resolution:</b> {e.resolution}</p>}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0' }}>
            {actions.map((a) => <button key={a.key} type="button" className={a.key === 'acknowledge' || a.key === 'resolve' ? 'btn-primary' : 'approve-btn'} onClick={() => setAction(a)}>{a.label}</button>)}
          </div>
          <h4 style={{ margin: '12px 0 6px' }}>Comments, actions and audit trail</h4>
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Date &amp; time</th><th>By</th><th>Action</th><th>Status</th><th>Note</th></tr></thead>
              <tbody>
                {[...(e.history ?? [])].reverse().map((h) => (
                  <tr key={h._id}>
                    <td data-label="Date & time" style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>{fmtAt(h.at)}</td>
                    <td data-label="By">{h.byName || '—'}</td>
                    <td data-label="Action">{h.action}{h.toName ? ` → ${h.toName}` : ''}</td>
                    <td data-label="Status">{h.toStatus ? `${h.fromStatus ? `${h.fromStatus} → ` : ''}${h.toStatus}` : '—'}</td>
                    <td data-label="Note" style={{ whiteSpace: 'pre-wrap' }}>{h.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {action && e && (
        <ActionForm action={action} item={e} meta={meta} onClose={() => setAction(null)} onDone={() => { setAction(null); q.refetch(); onChanged(); }} />
      )}
    </Modal>
  );
}

function Breakdown({ title, rows, keyOf }) {
  const groups = new Map();
  for (const e of rows) {
    const k = keyOf(e) || 'Not recorded';
    const g = groups.get(k) ?? { name: k, total: 0, pending: 0, overdue: 0, resolved: 0 };
    g.total += 1;
    if (open(e)) g.pending += 1; else g.resolved += 1;
    if (e.overdue) g.overdue += 1;
    groups.set(k, g);
  }
  const list = [...groups.values()].sort((a, b) => b.pending - a.pending || b.total - a.total);
  return (
    <Panel title={title}>
      {!list.length ? <p style={{ color: 'var(--ink-muted)', fontSize: 13.5 }}>No escalations.</p> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data">
            <thead><tr><th>{title.replace('-wise', '')}</th><th>Total</th><th>Pending</th><th>Overdue</th><th>Resolved / closed</th></tr></thead>
            <tbody>{list.map((g) => <tr key={g.name}><td>{g.name}</td><td>{g.total}</td><td>{g.pending}</td><td style={g.overdue ? { color: 'var(--rust-dark)', fontWeight: 600 } : undefined}>{g.overdue}</td><td>{g.resolved}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function ManagementDashboard({ rows }) {
  const pending = rows.filter(open);
  const resolved = rows.filter((e) => !open(e));
  const acked = rows.filter((e) => e.acknowledgedAt);
  const solved = rows.filter((e) => e.resolvedAt);
  const ackDays = acked.map((e) => daysTo(e.createdAt, e.acknowledgedAt));
  const resDays = solved.map((e) => daysTo(e.createdAt, e.resolvedAt));
  const card = (key, label, accent, value, list, extra) => ({
    key, label, accent, value, empty: 'No escalations',
    rows: list.map((e) => ({
      key: e._id, pid: e.project?._id ?? '', project: e.project?._id ? e.project : undefined,
      what: [e.number, e.subject, extra?.(e)].filter(Boolean).join(' · '),
    })),
  });
  const overdueRows = rows.filter((e) => e.overdue);
  const awaitingRows = rows.filter((e) => AWAITING_ACK.includes(e.status));
  return (
    <>
      <div className="kpi-grid">
        <KpiDropGrid inline cards={[
          card('total', 'Total escalations', 'blueprint', rows.length, rows),
          card('pending', 'Pending', 'amber', pending.length, pending),
          card('overdue', 'Overdue', 'rust', overdueRows.length, overdueRows),
          card('awaiting', 'Awaiting acknowledgement', 'violet', awaitingRows.length, awaitingRows),
          card('resolved', 'Resolved / closed', 'forest', resolved.length, resolved),
          card('ackdays', 'Avg days to acknowledge', 'teal', avg(ackDays), acked, (e) => `${daysTo(e.createdAt, e.acknowledgedAt).toFixed(1)} days`),
          card('resdays', 'Avg days to resolve', 'teal', avg(resDays), solved, (e) => `${daysTo(e.createdAt, e.resolvedAt).toFixed(1)} days`),
        ]} />
      </div>
      <div className="esc-breakdowns">
        <Breakdown title="Branch-wise" rows={rows} keyOf={(e) => e.project?.branch || e.branch} />
        <Breakdown title="Department-wise" rows={rows} keyOf={(e) => e.department} />
        <Breakdown title="Project-wise" rows={rows} keyOf={pname} />
        <Breakdown title="Service-wise" rows={rows} keyOf={(e) => (e.scope === 'Service' ? e.service : 'Project-level')} />
        <Breakdown title="Priority-wise" rows={rows} keyOf={(e) => e.priority} />
        <Breakdown title="Person-wise (assigned)" rows={rows} keyOf={(e) => e.assignedTo?.name} />
        <Breakdown title="Ageing (pending)" rows={pending} keyOf={(e) => AGEING.find(([, lo, hi]) => e.ageDays >= lo && e.ageDays <= hi)?.[0]} />
      </div>
    </>
  );
}

export default function EscalationsPage() {
  const queryClient = useQueryClient();
  const metaQ = useQuery({ queryKey: ['escalation-meta'], queryFn: escalationsApi.meta });
  const listQ = useQuery({ queryKey: ['escalations'], queryFn: escalationsApi.list, refetchInterval: 60000 });
  const meta = metaQ.data;
  const spoc = !!meta?.canRaise;
  const [tab, setTab] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [search, setSearch] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [fPriority, setFPriority] = useState('');
  const [fBranch, setFBranch] = useState('');
  const all = listQ.data?.items ?? [];
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['escalations'] });

  const needle = search.trim().toLowerCase();
  const filtered = all.filter((e) => (!fStatus || e.status === fStatus) && (!fPriority || e.priority === fPriority)
    && (!fBranch || (e.project?.branch || e.branch) === fBranch)
    && (!needle || [e.number, e.subject, pname(e), e.service, e.category, e.raisedBy?.name, e.assignedTo?.name].some((v) => String(v ?? '').toLowerCase().includes(needle))));
  const branches = [...new Set(all.map((e) => e.project?.branch || e.branch).filter(Boolean))].sort();

  if (metaQ.isLoading) return <p role="status">Loading…</p>;
  if (metaQ.isError) return <ErrorLine error={metaQ.error} />;

  const tabs = spoc
    ? [['raise', 'Raise Escalation'], ['mine', 'My Escalations'], ['pending', 'Pending Escalations'], ['forwarded', 'Forwarded Escalations'], ['resolved', 'Resolved Escalations']]
    : [['dashboard', 'Dashboard'], ['assigned', 'Assigned to me'], ['pending', 'Pending'], ['overdue', 'Overdue'], ['resolved', 'Resolved'], ['all', 'All escalations']];
  const active = tab ?? (spoc ? 'mine' : 'dashboard');
  const views = {
    mine: ['My Escalations', 'Every escalation you have raised', filtered],
    pending: ['Pending Escalations', 'Not yet resolved', filtered.filter(open)],
    forwarded: ['Forwarded Escalations', 'Sent on to higher management', filtered.filter((e) => e.forwarded || e.status === 'Forwarded')],
    resolved: ['Resolved Escalations', 'Resolved and closed', filtered.filter((e) => !open(e))],
    assigned: ['Assigned to me', 'Escalations you are the responsible authority for', filtered.filter((e) => e.isMine)],
    overdue: ['Overdue', 'Past the resolution required-by date and not resolved', filtered.filter((e) => e.overdue)],
    all: ['All escalations', 'Every escalation visible to you by reporting hierarchy and authority', filtered],
  };
  const listView = views[active];
  const filters = (
    <div className="fu-filters">
      <input className="form-input" aria-label="Search escalations" placeholder="Search number, subject, project, service, people" value={search} onChange={(e) => setSearch(e.target.value)} />
      <select className="filter-select" aria-label="Status" value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
        <option value="">All statuses</option>
        {meta.statuses.map((s) => <option key={s}>{s}</option>)}
      </select>
      <select className="filter-select" aria-label="Priority" value={fPriority} onChange={(e) => setFPriority(e.target.value)}>
        <option value="">All priorities</option>
        {meta.priorities.map((p) => <option key={p}>{p}</option>)}
      </select>
      {!spoc && (
        <select className="filter-select" aria-label="Branch" value={fBranch} onChange={(e) => setFBranch(e.target.value)}>
          <option value="">All branches</option>
          {branches.map((b) => <option key={b}>{b}</option>)}
        </select>
      )}
    </div>
  );

  return (
    <>
      <div className="page-head">
        <div className="page-title">Escalation</div>
        <div className="page-sub">
          {spoc ? 'Raise and track escalations for your allotted projects and services.' : 'Acknowledge, act on, forward and resolve escalations raised by SPOCs.'}
        </div>
      </div>
      <ErrorLine error={listQ.error} />
      <Tabs tabs={tabs.map(([key, label]) => ({ key, label }))} active={active} onChange={setTab} />
      {active === 'raise' && <RaiseForm meta={meta} onDone={(item) => { refresh(); setTab('mine'); setOpenId(item?._id ?? null); }} />}
      {active === 'dashboard' && (
        <>
          <Panel title="Filters">{filters}</Panel>
          <ManagementDashboard rows={filtered} />
        </>
      )}
      {listView && (
        <Panel title={listView[0]} sub={`${listView[1]} · ${listView[2].length} of ${all.length}`}>
          {filters}
          <EscalationTable rows={listView[2]} onOpen={(e) => setOpenId(e._id)} showRaisedBy={!spoc} empty={listQ.isLoading ? 'Loading…' : 'No escalations here.'} />
        </Panel>
      )}
      {openId && <DetailDialog id={openId} meta={meta} onClose={() => setOpenId(null)} onChanged={refresh} />}
    </>
  );
}
