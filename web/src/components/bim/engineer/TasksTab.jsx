import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { bimEngineerApi } from '../../../lib/bimEngineerApi.js';
import { toast } from '../../../lib/toast.js';
import Modal from '../../Modal.jsx';
import Panel from '../../Panel.jsx';
import { BucketTag, Dl, Empty, ErrorLine, Field, FileList, HistoryTable, PriorityTag, Progress, StatusTag } from './shared.jsx';
import { CATEGORY_LABEL, cleanFilters, fmt, fmtAt, todayISO, useBimEngineerRefresh } from './engineerUtil.js';

const TASK_STATUSES = ['Not Started', 'In Progress', 'On Hold', 'Submitted for Review', 'Under Review', 'Revision Required', 'Resubmitted', 'Approved', 'Completed'];
const BUCKETS = ['Upcoming', 'Due Today', 'Overdue'];
const isReview = (s) => ['Submitted for Review', 'Under Review', 'Resubmitted'].includes(s);
const isDone = (s) => ['Approved', 'Completed'].includes(s);

function UpdateForm({ task, onDone }) {
  const refresh = useBimEngineerRefresh();
  const [f, setF] = useState({
    date: todayISO(), activity: task.activity ?? '', element: task.element ?? '', workCompleted: '',
    progressPct: task.progressPct ?? 0, pendingWork: '', issuesFaced: '', supportRequired: '', expectedCompletion: '',
  });
  const [files, setFiles] = useState([]);
  const [filesKey, setFilesKey] = useState(0);
  const [err, setErr] = useState(null);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const patch = (obj) => setF((x) => ({ ...x, ...obj }));
  const mut = useMutation({
    mutationFn: () => bimEngineerApi.addUpdate(task._id, f, files),
    onSuccess: () => {
      toast.success('Daily update saved');
      setFiles([]); setFilesKey((k) => k + 1); setErr(null);
      patch({ workCompleted: '', pendingWork: '', issuesFaced: '', supportRequired: '' });
      refresh(); onDone?.();
    },
    onError: (e) => setErr(e),
  });
  return (
    <form className="bimeng-box" onSubmit={(e) => { e.preventDefault(); setErr(null); mut.mutate(); }}>
      <ErrorLine error={err} />
      <div className="field-grid">
        <Field label="Date">{(id) => <input id={id} type="date" className="form-input" value={f.date} onChange={(e) => set('date', e.target.value)} />}</Field>
        <Field label="Activity performed">{(id) => <input id={id} className="form-input" maxLength={300} value={f.activity} onChange={(e) => set('activity', e.target.value)} />}</Field>
        <Field label="Structural element">{(id) => <input id={id} className="form-input" maxLength={200} value={f.element} onChange={(e) => set('element', e.target.value)} placeholder="e.g. Columns C1-C12" />}</Field>
        <Field label="Progress %">{(id) => <input id={id} type="number" min={0} max={100} className="form-input" value={f.progressPct} onChange={(e) => set('progressPct', e.target.value)} />}</Field>
        <Field label="Work completed" wide>{(id) => <textarea id={id} className="form-input" rows={2} maxLength={2000} value={f.workCompleted} onChange={(e) => set('workCompleted', e.target.value)} />}</Field>
        <Field label="Pending work" wide>{(id) => <textarea id={id} className="form-input" rows={2} maxLength={2000} value={f.pendingWork} onChange={(e) => set('pendingWork', e.target.value)} />}</Field>
        <Field label="Issues faced">{(id) => <textarea id={id} className="form-input" rows={2} maxLength={2000} value={f.issuesFaced} onChange={(e) => set('issuesFaced', e.target.value)} />}</Field>
        <Field label="Support required">{(id) => <textarea id={id} className="form-input" rows={2} maxLength={2000} value={f.supportRequired} onChange={(e) => set('supportRequired', e.target.value)} />}</Field>
        <Field label="Expected completion">{(id) => <input id={id} type="date" className="form-input" value={f.expectedCompletion} onChange={(e) => set('expectedCompletion', e.target.value)} />}</Field>
        <Field label="Screenshots / work files" hint="Up to 10 files." wide>{() => <input key={filesKey} type="file" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} />}</Field>
      </div>
      <button type="submit" className="btn-primary" disabled={mut.isPending}>{mut.isPending ? 'Saving…' : 'Save daily update'}</button>
    </form>
  );
}

function SubmitForm({ task, onDone }) {
  const refresh = useBimEngineerRefresh();
  const [remarks, setRemarks] = useState('');
  const [modelFile, setModelFile] = useState(null);
  const [ifcFile, setIfcFile] = useState(null);
  const [supporting, setSupporting] = useState([]);
  const [err, setErr] = useState(null);
  const [key, setKey] = useState(0);
  const mut = useMutation({
    mutationFn: () => bimEngineerApi.submit(task._id, { remarks }, { modelFile, ifcFile, supportingDrawings: supporting }),
    onSuccess: () => {
      const again = task.status === 'Revision Required' || (task.latestSubmission?.version ?? 0) >= 1;
      toast.success(again ? 'Revision resubmitted for review' : 'Model submitted for the Team Lead’s review');
      setRemarks(''); setModelFile(null); setIfcFile(null); setSupporting([]); setKey((k) => k + 1); refresh(); onDone?.();
    },
    onError: (e) => setErr(e),
  });
  const label = task.status === 'Revision Required' || (task.latestSubmission?.version ?? 0) >= 1 ? 'Resubmit revised model' : 'Submit model for review';
  return (
    <form className="bimeng-box" onSubmit={(e) => { e.preventDefault(); setErr(null); if (!modelFile) { setErr(new Error('Choose the model file (Revit / IFC) to submit.')); return; } mut.mutate(); }}>
      <ErrorLine error={err} />
      <div className="field-grid">
        <Field label="Model file (Revit / IFC) *" hint="Up to 200 MB.">{(id) => <input id={id} type="file" onChange={(e) => setModelFile(e.target.files?.[0] ?? null)} />}</Field>
        <Field label="IFC file">{(id) => <input id={id} type="file" onChange={(e) => setIfcFile(e.target.files?.[0] ?? null)} />}</Field>
        <Field label="Supporting drawings" hint="Up to 10 files." wide>{() => <input key={key} type="file" multiple onChange={(e) => setSupporting([...(e.target.files ?? [])])} />}</Field>
        <Field label="Submission remarks" wide>{(id) => <textarea id={id} className="form-input" rows={2} maxLength={2000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />}</Field>
      </div>
      <button type="submit" className="btn-primary" disabled={mut.isPending}>{mut.isPending ? 'Submitting…' : label}</button>
    </form>
  );
}

function TaskDialog({ id, onClose }) {
  const refresh = useBimEngineerRefresh();
  const q = useQuery({ queryKey: ['bim-engineer', 'task', id], queryFn: () => bimEngineerApi.task(id) });
  const t = q.data?.item;
  const [note, setNote] = useState('');
  const [err, setErr] = useState(null);
  const status = useMutation({
    mutationFn: (next) => bimEngineerApi.taskStatus(id, { status: next, note }),
    onSuccess: () => { toast.success('Task status updated'); setNote(''); refresh(); q.refetch(); },
    onError: (e) => setErr(e),
  });
  const reload = () => q.refetch();
  return (
    <Modal title={t ? t.activity : 'Task'} onClose={onClose} wide>
      <ErrorLine error={q.error} />
      {q.isLoading && <p role="status">Loading…</p>}
      {t && (
        <>
          <div className="bimeng-row" style={{ marginBottom: 8 }}>
            <StatusTag status={t.status} /><PriorityTag priority={t.priority} /><BucketTag bucket={t.bucket} />
            <span className="bimeng-muted">{t.number} · {CATEGORY_LABEL[t.category] ?? t.category}</span>
          </div>
          <Dl items={[
            ['Project', t.projectName], ['Structural element', t.element], ['Assigned on', fmt(t.assignedDate)],
            ['Due date', fmt(t.dueDate)], ['Progress', `${Math.round(t.progressPct ?? 0)}%`],
            ['Latest submission', t.latestSubmission ? `v${t.latestSubmission.version} · ${t.latestSubmission.status} · ${fmt(t.latestSubmission.date)}` : 'Not submitted yet'],
            ['Task description', t.description],
          ]} />
          <Progress value={t.progressPct} late={t.overdue} />
          {(t.tlRemarks || t.attachments?.length) && (
            <div className="bimeng-box">
              <strong>Team Lead instructions</strong>
              {t.tlRemarks && <p style={{ margin: '4px 0', fontSize: 13, whiteSpace: 'pre-wrap' }}>{t.tlRemarks}</p>}
              <FileList files={t.attachments} empty="No reference files." />
            </div>
          )}
          <ErrorLine error={err} />
          {!isDone(t.status) && !isReview(t.status) && (
            <div className="bimeng-row" style={{ margin: '10px 0' }}>
              <input className="form-input" style={{ maxWidth: 260 }} placeholder="Status note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
              {t.status !== 'In Progress' && <button type="button" className="btn-primary" disabled={status.isPending} onClick={() => status.mutate('In Progress')}>Start / resume work</button>}
              {t.status !== 'On Hold' && <button type="button" className="approve-btn" disabled={status.isPending} onClick={() => status.mutate('On Hold')}>Put on hold</button>}
            </div>
          )}
          {isReview(t.status) && <p className="bimeng-muted">The model is with the Team Lead for review; daily updates and submissions are paused until it is returned or approved.</p>}

          {!isDone(t.status) && !isReview(t.status) && t.status !== 'On Hold' && (
            <>
              <h4 className="bimeng-sub">Daily work progress</h4>
              <UpdateForm key={`${t._id}-update`} task={t} onDone={reload} />
            </>
          )}

          {!isDone(t.status) && !isReview(t.status) && (
            <>
              <h4 className="bimeng-sub">Model submission</h4>
              {t.status === 'On Hold' && <p className="bimeng-muted">Resume the task before submitting the model.</p>}
              <SubmitForm key={`${t._id}-${t.latestSubmission?.version ?? 0}`} task={t} onDone={reload} />
            </>
          )}

          <h4 className="bimeng-sub">Submissions</h4>
          {!t.submissions?.length ? <Empty text="No model submitted yet." /> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data fu-stack">
                <thead><tr><th>Version</th><th>Date</th><th>Status</th><th>Files</th><th>My remarks</th><th>Team Lead review</th></tr></thead>
                <tbody>{[...t.submissions].reverse().map((s) => (
                  <tr key={s._id}>
                    <td data-label="Version">v{s.version}</td><td data-label="Date">{fmtAt(s.date)}</td><td data-label="Status"><StatusTag status={s.status} /></td>
                    <td data-label="Files">
                      <FileList files={[s.modelFile, s.ifcFile, ...(s.supportingDrawings ?? [])].filter(Boolean)} />
                    </td>
                    <td data-label="My remarks" style={{ whiteSpace: 'pre-wrap' }}>{s.remarks || '—'}</td>
                    <td data-label="Team Lead review">
                      {s.reviewComments?.length ? s.reviewComments.map((c) => <div key={c._id} style={{ fontSize: 12.5 }}><strong>{c.decision ?? 'Comment'}</strong>{c.byName ? ` · ${c.byName}` : ''}: {c.text}</div>) : '—'}
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}

          <h4 className="bimeng-sub">Daily updates</h4>
          {!t.updates?.length ? <Empty text="No daily updates yet." /> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data fu-stack">
                <thead><tr><th>Date</th><th>Activity</th><th>Work completed</th><th>Progress</th><th>Issues / support</th><th>Files</th></tr></thead>
                <tbody>{[...t.updates].reverse().map((u) => (
                  <tr key={u._id}>
                    <td data-label="Date">{fmt(u.date)}</td><td data-label="Activity">{u.activity || '—'}{u.element ? <div className="bimeng-muted">{u.element}</div> : null}</td>
                    <td data-label="Work completed" style={{ whiteSpace: 'pre-wrap' }}>{u.workCompleted || '—'}{u.pendingWork ? <div className="bimeng-muted">Pending: {u.pendingWork}</div> : null}</td>
                    <td data-label="Progress">{u.progressPct ?? '—'}{u.progressPct !== undefined ? '%' : ''}</td>
                    <td data-label="Issues / support">{[u.issuesFaced && `Issues: ${u.issuesFaced}`, u.supportRequired && `Support: ${u.supportRequired}`].filter(Boolean).join(' · ') || '—'}</td>
                    <td data-label="Files"><FileList files={u.screenshots} /></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}

          <h4 className="bimeng-sub">History</h4>
          <HistoryTable rows={t.history} />
        </>
      )}
    </Modal>
  );
}

export default function TasksTab({ initial = {} }) {
  const [category, setCategory] = useState(initial.category ?? '');
  const [bucket, setBucket] = useState(initial.bucket ?? '');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState(null);
  const q = useQuery({
    queryKey: ['bim-engineer', 'tasks', category, bucket, status, search],
    queryFn: () => bimEngineerApi.tasks(cleanFilters({ category, bucket, status, q: search })),
  });
  const rows = q.data?.items ?? [];
  const byCategory = q.data?.byCategory ?? {};
  return (
    <>
      <Panel title="My tasks" sub="Assigned to me by the BIM Team Lead" search={{ value: search, onChange: setSearch, placeholder: 'Search my tasks' }}>
        <div className="bimeng-filters">
          <label>Due date<select value={bucket} onChange={(e) => setBucket(e.target.value)}><option value="">All</option>{BUCKETS.map((b) => <option key={b}>{b}</option>)}</select></label>
          <label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option>{TASK_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
        </div>
        <div className="bimeng-chips">
          <button type="button" className={`bimeng-chip${category === '' ? ' active' : ''}`} onClick={() => setCategory('')}>All</button>
          {Object.keys(CATEGORY_LABEL).map((k) => (
            <button key={k} type="button" className={`bimeng-chip${category === k ? ' active' : ''}`} onClick={() => setCategory(k)}>
              {k} <span className="bimeng-muted">{byCategory[k]?.done ?? 0}/{byCategory[k]?.total ?? 0}</span>
            </button>
          ))}
        </div>
        <ErrorLine error={q.error} />
        {rows.length === 0 ? <Empty text={q.isLoading ? 'Loading…' : 'No tasks match these filters.'} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Task</th><th>Project</th><th>Category</th><th>Assigned</th><th>Due</th><th>Priority</th><th>Status</th><th>Progress</th></tr></thead>
              <tbody>{rows.map((t) => (
                <tr key={t._id} className="row-click" onClick={() => setOpenId(t._id)}>
                  <td data-label="Task">{t.activity}<div className="bimeng-muted">{t.number}{t.element ? ` · ${t.element}` : ''}</div></td>
                  <td data-label="Project">{t.projectName}</td><td data-label="Category">{t.category}</td>
                  <td data-label="Assigned">{fmt(t.assignedDate)}</td>
                  <td data-label="Due">{fmt(t.dueDate)} <BucketTag bucket={t.bucket} /></td>
                  <td data-label="Priority"><PriorityTag priority={t.priority} /></td>
                  <td data-label="Status"><StatusTag status={t.status} /></td>
                  <td data-label="Progress"><Progress value={t.done ? 100 : t.progressPct} late={t.overdue} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      {openId && <TaskDialog id={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}
