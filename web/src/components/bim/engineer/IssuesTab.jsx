import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { bimEngineerApi } from '../../../lib/bimEngineerApi.js';
import { toast } from '../../../lib/toast.js';
import Modal from '../../Modal.jsx';
import Panel from '../../Panel.jsx';
import { BucketTag, Dl, Empty, ErrorLine, Field, FileList, HistoryTable, PriorityTag, StatusTag } from './shared.jsx';
import { cleanFilters, fmt, useBimEngineerRefresh } from './engineerUtil.js';

const DONE = ['Resolved', 'Closed'];

function CreateIssue({ meta, onClose }) {
  const refresh = useBimEngineerRefresh();
  const projects = useQuery({ queryKey: ['bim-engineer', 'projects'], queryFn: () => bimEngineerApi.projects() });
  const [f, setF] = useState({ project: '', task: '', type: 'Clash', title: '', element: '', discipline: '', description: '', priority: 'Medium', team: '', dueDate: '' });
  const [files, setFiles] = useState([]);
  const [err, setErr] = useState(null);
  const tasks = useQuery({
    queryKey: ['bim-engineer', 'tasks', f.project],
    queryFn: () => bimEngineerApi.tasks({ project: f.project }),
    enabled: !!f.project,
  });
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const mut = useMutation({
    mutationFn: async () => {
      const created = await bimEngineerApi.createIssue(f);
      if (files.length) await bimEngineerApi.issueFiles(created.item._id, 'screenshots', files);
      return created;
    },
    onSuccess: () => { toast.success('Issue raised and the Team Lead notified'); refresh(); onClose(); },
    onError: (e) => setErr(e),
  });
  return (
    <Modal title="Raise coordination / clash issue" onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); setErr(null); if (!f.project) return setErr(new Error('Select the project.')); if (!f.description.trim()) return setErr(new Error('Describe the issue.')); mut.mutate(); }}>
        <ErrorLine error={err} />
        <div className="field-grid">
          <Field label="Project *">{(id) => (
            <select id={id} className="filter-select" style={{ width: '100%' }} value={f.project} onChange={(e) => set({ project: e.target.value, task: '' })}>
              <option value="">{projects.isLoading ? 'Loading…' : 'Select my project'}</option>
              {(projects.data?.items ?? []).map((p) => <option key={p.projectId} value={p.projectId}>{p.projectName}</option>)}
            </select>
          )}</Field>
          <Field label="Related task">{(id) => (
            <select id={id} className="filter-select" style={{ width: '100%' }} value={f.task} onChange={(e) => set({ task: e.target.value })}>
              <option value="">{f.project ? 'Not linked to a task' : 'Select the project first'}</option>
              {(tasks.data?.items ?? []).map((t) => <option key={t._id} value={t._id}>{t.activity}</option>)}
            </select>
          )}</Field>
          <Field label="Type *">{(id) => <select id={id} className="filter-select" style={{ width: '100%' }} value={f.type} onChange={(e) => set({ type: e.target.value })}>{meta.issueTypes.map((t) => <option key={t}>{t}</option>)}</select>}</Field>
          <Field label="Priority">{(id) => <select id={id} className="filter-select" style={{ width: '100%' }} value={f.priority} onChange={(e) => set({ priority: e.target.value })}>{meta.priorities.map((p) => <option key={p}>{p}</option>)}</select>}</Field>
          <Field label="Title">{(id) => <input id={id} className="form-input" maxLength={200} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Beam clashes with HVAC duct" />}</Field>
          <Field label="Structural element">{(id) => <input id={id} className="form-input" maxLength={200} value={f.element} onChange={(e) => set({ element: e.target.value })} placeholder="e.g. Beam B12, Level 3" />}</Field>
          <Field label="Discipline">{(id) => <select id={id} className="filter-select" style={{ width: '100%' }} value={f.discipline} onChange={(e) => set({ discipline: e.target.value })}><option value="">Select</option>{meta.disciplines.map((d) => <option key={d}>{d}</option>)}</select>}</Field>
          <Field label="Concerned team">{(id) => <input id={id} className="form-input" maxLength={120} value={f.team} onChange={(e) => set({ team: e.target.value })} placeholder="e.g. MEP, Architecture" />}</Field>
          <Field label="Target resolution date">{(id) => <input id={id} type="date" className="form-input" value={f.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />}</Field>
          <Field label="Description *" wide>{(id) => <textarea id={id} className="form-input" rows={4} maxLength={4000} value={f.description} onChange={(e) => set({ description: e.target.value })} />}</Field>
          <Field label="Screenshots" hint="Up to 10 files." wide>{() => <input type="file" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} />}</Field>
        </div>
        <button type="submit" className="btn-primary" disabled={mut.isPending}>{mut.isPending ? 'Raising…' : 'Raise issue'}</button>
      </form>
    </Modal>
  );
}

function IssueDialog({ id, meta, onClose }) {
  const refresh = useBimEngineerRefresh();
  const q = useQuery({ queryKey: ['bim-engineer', 'issue', id], queryFn: () => bimEngineerApi.issue(id) });
  const d = q.data?.item;
  const [status, setStatus] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState([]);
  const [err, setErr] = useState(null);
  const reload = () => q.refetch();
  const move = useMutation({
    mutationFn: () => bimEngineerApi.issueStatus(id, { status, note }),
    onSuccess: () => { toast.success('Issue status updated'); setNote(''); setStatus(''); refresh(); reload(); },
    onError: (e) => setErr(e),
  });
  const upload = useMutation({
    mutationFn: (kind) => bimEngineerApi.issueFiles(id, kind, files),
    onSuccess: () => { toast.success('Files added'); setFiles([]); refresh(); reload(); },
    onError: (e) => setErr(e),
  });
  return (
    <Modal title={d ? `${d.number} · ${d.type}` : 'Issue'} onClose={onClose} wide>
      <ErrorLine error={q.error} />
      {q.isLoading && <p role="status">Loading…</p>}
      {d && (
        <>
          <div className="bimeng-row" style={{ marginBottom: 8 }}><StatusTag status={d.status} /><PriorityTag priority={d.priority} /><BucketTag bucket={d.bucket} /></div>
          <Dl items={[
            ['Project', d.projectName], ['Type', d.type], ['Title', d.title], ['Structural element', d.element],
            ['Discipline', d.discipline], ['Concerned team', d.team], ['Raised by', d.raisedByName],
            ['Raised on', fmt(d.createdAt)], ['Target resolution date', fmt(d.dueDate)],
            ['Description', d.description],
          ]} />
          <h4 className="bimeng-sub">Screenshots</h4>
          <FileList files={d.screenshots} empty="No screenshots yet." />
          <h4 className="bimeng-sub">Corrected model screenshots</h4>
          <FileList files={d.correctedScreenshots} empty="No corrected screenshots yet." />

          <ErrorLine error={err} />
          {!DONE.includes(d.status) && (
            <div className="bimeng-box">
              <strong>Update resolution status</strong>
              <div className="field-grid" style={{ marginTop: 6 }}>
                <Field label="New status">{(fid) => <select id={fid} className="filter-select" style={{ width: '100%' }} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Select</option>{(meta.nextIssueStatuses ?? []).map((s) => <option key={s}>{s}</option>)}</select>}</Field>
                <Field label="Note">{(fid) => <input id={fid} className="form-input" value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
              </div>
              <button type="button" className="btn-primary" disabled={move.isPending || !status} onClick={() => { setErr(null); move.mutate(); }}>{move.isPending ? 'Saving…' : 'Update status'}</button>
            </div>
          )}

          <div className="bimeng-box">
            <strong>Add corrected model screenshots</strong>
            <div className="bimeng-row" style={{ marginTop: 6 }}>
              <input type="file" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} />
              <button type="button" className="approve-btn" disabled={upload.isPending || !files.length} onClick={() => { setErr(null); upload.mutate('corrected'); }}>{upload.isPending ? 'Uploading…' : 'Upload corrected'}</button>
              <button type="button" className="approve-btn" disabled={upload.isPending || !files.length} onClick={() => { setErr(null); upload.mutate('screenshots'); }}>Upload as screenshot</button>
            </div>
          </div>

          {d.comments?.length > 0 && (
            <>
              <h4 className="bimeng-sub">Discussion</h4>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{d.comments.map((c) => <li key={c._id}>{fmt(c.at)} · {c.byName || '—'}: {c.text}</li>)}</ul>
            </>
          )}
          <h4 className="bimeng-sub">History</h4>
          <HistoryTable rows={d.history} />
        </>
      )}
    </Modal>
  );
}

export default function IssuesTab() {
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [unresolved, setUnresolved] = useState(false);
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(false);
  const metaQ = useQuery({ queryKey: ['bim-engineer', 'meta'], queryFn: () => bimEngineerApi.meta() });
  const q = useQuery({
    queryKey: ['bim-engineer', 'issues', type, status, unresolved, search],
    queryFn: () => bimEngineerApi.issues(cleanFilters({ type, status, unresolved: unresolved ? 1 : '', q: search })),
  });
  const rows = q.data?.items ?? [];
  const meta = metaQ.data;
  return (
    <>
      <Panel title="Coordination & clash issues" sub="Issues I raised or was given on my projects" search={{ value: search, onChange: setSearch, placeholder: 'Search issues' }} actions={<button type="button" className="btn-primary" onClick={() => setCreating(true)} disabled={!meta}>Raise issue</button>}>
        <div className="bimeng-filters">
          <label>Type<select value={type} onChange={(e) => setType(e.target.value)}><option value="">All</option>{(meta?.issueTypes ?? []).map((t) => <option key={t}>{t}</option>)}</select></label>
          <label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option>{(meta?.issueStatuses ?? []).map((s) => <option key={s}>{s}</option>)}</select></label>
          <label style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 16 }}><input type="checkbox" checked={unresolved} onChange={(e) => setUnresolved(e.target.checked)} /> Open only</label>
        </div>
        <ErrorLine error={q.error} />
        {rows.length === 0 ? <Empty text={q.isLoading ? 'Loading…' : 'No issues match these filters.'} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>No.</th><th>Project</th><th>Type</th><th>Element / title</th><th>Concerned team</th><th>Priority</th><th>Status</th><th>Raised</th></tr></thead>
              <tbody>{rows.map((i) => (
                <tr key={i._id} className="row-click" onClick={() => setOpenId(i._id)}>
                  <td data-label="No.">{i.number}</td><td data-label="Project">{i.projectName}</td><td data-label="Type">{i.type}</td>
                  <td data-label="Element / title">{i.element || i.title || '—'}<div className="bimeng-muted">{i.description.slice(0, 70)}</div></td>
                  <td data-label="Concerned team">{i.team || '—'}</td><td data-label="Priority"><PriorityTag priority={i.priority} /></td>
                  <td data-label="Status"><StatusTag status={i.status} /></td><td data-label="Raised">{fmt(i.createdAt)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      {meta && creating && <CreateIssue meta={meta} onClose={() => setCreating(false)} />}
      {meta && openId && <IssueDialog id={openId} meta={meta} onClose={() => setOpenId(null)} />}
    </>
  );
}
