import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { bimApi } from '../../../lib/bimApi.js';
import { exportXlsx } from '../../../lib/exportXlsx.js';
import Modal from '../../Modal.jsx';
import Panel from '../../Panel.jsx';
import { BucketTag, Dl, Empty, ErrorLine, EscalateDialog, Field, FileList, HistoryTable, PriorityTag, StatusTag } from './shared.jsx';
import { cleanFilters, dayValue, fmt, todayISO, useBimRefresh } from './bimUtil.js';

// Section 7: coordination and communication — queries to the Structural Design Team, drawing requests,
// Architectural / MEP coordination, clash issues with a responsible person, remarks and project-wise history.
const TEAMS = ['Structural Design Team', 'Drafting Team', 'Architectural Team', 'MEP Team', 'Electrical Team', 'Plumbing Team', 'HVAC Team', 'Fire Team'];

function RaiseDialog({ meta, projects, onClose }) {
  const refresh = useBimRefresh();
  const [form, setForm] = useState({ project: '', type: 'Clash', title: '', element: '', discipline: '', description: '', priority: 'Medium', assignee: '', team: '', dueDate: '' });
  const [err, setErr] = useState('');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = useMutation({
    mutationFn: () => bimApi.createIssue({ ...form, assignee: form.assignee || undefined, dueDate: form.dueDate || undefined, team: form.team || undefined }),
    onSuccess: () => { refresh(); onClose(); },
    onError: (e) => setErr(e.message),
  });
  const submit = (e) => {
    e.preventDefault();
    if (!form.project || !form.description.trim()) return setErr('Select the project and describe the issue.');
    setErr('');
    return save.mutate();
  };
  return (
    <Modal title="Raise a query / coordination issue" onClose={onClose} wide>
      <form onSubmit={submit} noValidate>
        <div className="field-grid">
          <Field label="Project *">{(id) => <select id={id} className="filter-select" style={{ width: '100%' }} value={form.project} onChange={(e) => set('project', e.target.value)}><option value="">Select project</option>{projects.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>}</Field>
          <Field label="Type *">{(id) => <select id={id} className="filter-select" style={{ width: '100%' }} value={form.type} onChange={(e) => set('type', e.target.value)}>{meta.issueTypes.map((t) => <option key={t}>{t}</option>)}</select>}</Field>
          <Field label="Affected element">{(id) => <input id={id} className="form-input" value={form.element} maxLength={200} onChange={(e) => set('element', e.target.value)} placeholder="e.g. Beam B12, Level 3" />}</Field>
          <Field label="Discipline">{(id) => <select id={id} className="filter-select" style={{ width: '100%' }} value={form.discipline} onChange={(e) => set('discipline', e.target.value)}><option value="">Select</option>{meta.disciplines.map((t) => <option key={t}>{t}</option>)}</select>}</Field>
          <Field label="Concerned team">{(id) => (
            <>
              <input id={id} className="form-input" list={`${id}-teams`} value={form.team} maxLength={120} onChange={(e) => set('team', e.target.value)} />
              <datalist id={`${id}-teams`}>{TEAMS.map((t) => <option key={t} value={t} />)}</datalist>
            </>
          )}</Field>
          <Field label="Person responsible for resolution">{(id) => <select id={id} className="filter-select" style={{ width: '100%' }} value={form.assignee} onChange={(e) => set('assignee', e.target.value)}><option value="">Not assigned</option>{meta.people.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>}</Field>
          <Field label="Priority">{(id) => <select id={id} className="filter-select" style={{ width: '100%' }} value={form.priority} onChange={(e) => set('priority', e.target.value)}>{meta.priorities.map((p) => <option key={p}>{p}</option>)}</select>}</Field>
          <Field label="Resolution due date">{(id) => <input id={id} type="date" className="form-input" min={todayISO()} value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} />}</Field>
          <Field label="Description *" wide>{(id) => <textarea id={id} className="form-input" rows={4} maxLength={4000} value={form.description} onChange={(e) => set('description', e.target.value)} />}</Field>
        </div>
        {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
        <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Raise'}</button>
      </form>
    </Modal>
  );
}

function IssueDialog({ id, meta, onClose }) {
  const refresh = useBimRefresh();
  const fileRef = useRef(null);
  const [kind, setKind] = useState('screenshots');
  const [assign, setAssign] = useState({ assignee: '', team: '', dueDate: '', note: '' });
  const [status, setStatus] = useState({ status: '', note: '' });
  const [comment, setComment] = useState('');
  const [escalate, setEscalate] = useState(false);
  const q = useQuery({ queryKey: ['bim', 'issue', id], queryFn: () => bimApi.issue(id) });
  const i = q.data?.item;
  const done = () => { refresh(); setComment(''); setStatus({ status: '', note: '' }); setAssign({ assignee: '', team: '', dueDate: '', note: '' }); };
  const assignM = useMutation({ mutationFn: () => bimApi.assignIssue(id, { assignee: assign.assignee || undefined, team: assign.team || undefined, dueDate: assign.dueDate || undefined, note: assign.note || undefined }), onSuccess: done });
  const statusM = useMutation({ mutationFn: () => bimApi.issueStatus(id, { status: status.status, note: status.note || undefined }), onSuccess: done });
  const commentM = useMutation({ mutationFn: () => bimApi.commentIssue(id, comment.trim()), onSuccess: done });
  const filesM = useMutation({ mutationFn: (files) => bimApi.issueFiles(id, kind, files), onSuccess: () => { if (fileRef.current) fileRef.current.value = ''; done(); } });
  if (!i) return <Modal title="Issue" onClose={onClose}>{q.error ? <ErrorLine error={q.error} /> : <p role="status">Loading…</p>}</Modal>;
  const busy = assignM.isPending || statusM.isPending || commentM.isPending || filesM.isPending;
  return (
    <Modal title={`${i.number} · ${i.type}`} onClose={onClose} wide>
      <div className="bimtl-row" style={{ marginBottom: 8 }}><StatusTag status={i.status} /><PriorityTag priority={i.priority} /><BucketTag bucket={i.bucket} /></div>
      <Dl items={[['Project', i.projectName], ['Affected element', i.element], ['Discipline', i.discipline], ['Raised by', i.raisedByName], ['Concerned team', i.team],
        ['Responsible', i.assignee?.name || i.assigneeName], ['Resolution due', fmt(i.dueDate)], ['Raised on', fmt(i.createdAt)]]} />
      <h4 className="bimtl-sub">Description</h4>
      <p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, marginTop: 0 }}>{i.description}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
        <div><div className="bimtl-muted">Clash screenshots</div><FileList files={i.screenshots} empty="None." /></div>
        <div><div className="bimtl-muted">Corrected model screenshots</div><FileList files={i.correctedScreenshots} empty="None." /></div>
      </div>
      {meta.canWrite && (
        <>
          <div className="bimtl-box">
            <strong>Assign resolution responsibility</strong>
            <div className="field-grid" style={{ marginTop: 6 }}>
              <Field label="Person responsible">{(fid) => <select id={fid} className="filter-select" style={{ width: '100%' }} value={assign.assignee} onChange={(e) => setAssign({ ...assign, assignee: e.target.value })}><option value="">Select</option>{meta.people.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>}</Field>
              <Field label="Concerned team">{(fid) => <input id={fid} className="form-input" list="bimtl-teams" value={assign.team} onChange={(e) => setAssign({ ...assign, team: e.target.value })} />}</Field>
              <Field label="Due date">{(fid) => <input id={fid} type="date" className="form-input" value={assign.dueDate} onChange={(e) => setAssign({ ...assign, dueDate: e.target.value })} />}</Field>
              <Field label="Instruction">{(fid) => <input id={fid} className="form-input" value={assign.note} onChange={(e) => setAssign({ ...assign, note: e.target.value })} />}</Field>
            </div>
            <datalist id="bimtl-teams">{TEAMS.map((t) => <option key={t} value={t} />)}</datalist>
            <button type="button" className="approve-btn" disabled={busy || (!assign.assignee && !assign.team)} onClick={() => assignM.mutate()}>Assign</button>
          </div>
          <div className="bimtl-box">
            <strong>Update status</strong>
            <div className="bimtl-row" style={{ marginTop: 6 }}>
              <select className="filter-select" aria-label="New status" value={status.status} onChange={(e) => setStatus({ ...status, status: e.target.value })}><option value="">Select status</option>{meta.issueStatuses.filter((s) => s !== i.status).map((s) => <option key={s}>{s}</option>)}</select>
              <input className="form-input" aria-label="Status note" style={{ flex: '1 1 220px' }} placeholder="Note" value={status.note} onChange={(e) => setStatus({ ...status, note: e.target.value })} />
              <button type="button" className="approve-btn" disabled={busy || !status.status} onClick={() => statusM.mutate()}>Update</button>
            </div>
          </div>
          <div className="bimtl-box">
            <strong>Remarks, instructions and screenshots</strong>
            <div className="bimtl-row" style={{ marginTop: 6 }}>
              <input className="form-input" aria-label="Remark" style={{ flex: '1 1 260px' }} value={comment} onChange={(e) => setComment(e.target.value)} />
              <button type="button" className="approve-btn" disabled={busy || !comment.trim()} onClick={() => commentM.mutate()}>Add remark</button>
            </div>
            <div className="bimtl-row" style={{ marginTop: 8 }}>
              <select className="filter-select" aria-label="File type" value={kind} onChange={(e) => setKind(e.target.value)}><option value="screenshots">Clash screenshots</option><option value="corrected">Corrected model screenshots</option></select>
              <input ref={fileRef} type="file" multiple accept="image/*,.pdf" aria-label="Upload screenshots" disabled={busy} onChange={(e) => e.target.files?.length && filesM.mutate([...e.target.files])} />
              <button type="button" className="approve-btn" onClick={() => setEscalate(true)}>Escalate</button>
            </div>
          </div>
          <ErrorLine error={assignM.error || statusM.error || commentM.error || filesM.error} />
        </>
      )}
      <h4 className="bimtl-sub">Communication history</h4>
      {(i.comments ?? []).length > 0 && (
        <ul style={{ fontSize: 13, paddingLeft: 18 }}>{i.comments.map((c) => <li key={c._id}><strong>{c.byName}</strong>: {c.text}{c.files?.length ? <FileList files={c.files} /> : null}</li>)}</ul>
      )}
      <HistoryTable rows={i.history} />
      {escalate && <EscalateDialog meta={meta} kind="issue" id={i._id} label={`${i.number} · ${i.projectName} · ${i.type}`} onClose={() => setEscalate(false)} />}
    </Modal>
  );
}

export default function CoordinationTab({ filters, meta, projects }) {
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [unresolved, setUnresolved] = useState(false);
  const [search, setSearch] = useState('');
  const [raising, setRaising] = useState(false);
  const [openId, setOpenId] = useState(null);
  const f = { ...cleanFilters({ ...filters, status: '' }), type, status, unresolved: unresolved ? 1 : '', q: search };
  const q = useQuery({ queryKey: ['bim', 'issues', filters, type, status, unresolved, search], queryFn: () => bimApi.issues(f) });
  const rows = q.data?.items ?? [];
  const exportRows = () => exportXlsx(rows.map((r) => ({ number: r.number, project: r.projectName, type: r.type, element: r.element, discipline: r.discipline, team: r.team, responsible: r.assignee?.name, status: r.status, due: dayValue(r.dueDate), description: r.description })), 'bim-coordination', { sheet: 'Coordination' });
  return (
    <Panel title="Coordination & communication" sub="Queries, drawing requests, clashes and coordination issues, with project-wise history"
      actions={<div className="bimtl-row">{meta.canWrite && <button type="button" className="btn-primary" onClick={() => setRaising(true)}>Raise issue / query</button>}<button type="button" className="approve-btn" disabled={!rows.length} onClick={exportRows}>Export Excel</button></div>}>
      <div className="fu-filters">
        <input className="form-input" aria-label="Search issues" placeholder="Search number, element, description, person" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="filter-select" aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{meta.issueTypes.map((t) => <option key={t}>{t}</option>)}</select>
        <select className="filter-select" aria-label="Issue status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{meta.issueStatuses.map((t) => <option key={t}>{t}</option>)}</select>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={unresolved} onChange={(e) => setUnresolved(e.target.checked)} />Unresolved only</label>
      </div>
      <ErrorLine error={q.error} />
      {rows.length === 0 ? <Empty text={q.isLoading ? 'Loading…' : 'No issues match.'} /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data fu-stack">
            <thead><tr><th>No.</th><th>Project</th><th>Type</th><th>Element / discipline</th><th>Responsible</th><th>Due</th><th>Priority</th><th>Status</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r._id} className="row-click" onClick={() => setOpenId(r._id)}>
                <td data-label="No.">{r.number}</td><td data-label="Project">{r.projectName}</td><td data-label="Type">{r.type}</td>
                <td data-label="Element">{r.element || '—'}<div className="bimtl-muted">{r.discipline}</div></td><td data-label="Responsible">{r.assignee?.name || r.team || '—'}</td>
                <td data-label="Due">{fmt(r.dueDate)} {r.dueDate ? <BucketTag bucket={r.bucket} /> : null}</td><td data-label="Priority"><PriorityTag priority={r.priority} /></td><td data-label="Status"><StatusTag status={r.status} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {raising && <RaiseDialog meta={meta} projects={projects} onClose={() => setRaising(false)} />}
      {openId && <IssueDialog id={openId} meta={meta} onClose={() => setOpenId(null)} />}
    </Panel>
  );
}
