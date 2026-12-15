import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { bimApi } from '../../../lib/bimApi.js';
import { exportXlsx } from '../../../lib/exportXlsx.js';
import { toast } from '../../../lib/toast.js';
import Modal from '../../Modal.jsx';
import Panel from '../../Panel.jsx';
import { BucketTag, Dl, Empty, ErrorLine, EscalateDialog, Field, FileList, HistoryTable, PriorityTag, Progress, StatusTag } from './shared.jsx';
import { cleanFilters, dayValue, fmt, todayISO, useBimRefresh } from './bimUtil.js';

// Section 3: BIM project activities and work tracking, tracked separately as
// A. BIM Model Development, B. Model Coordination, C. BIM Deliverables.
const CATEGORY_LABEL = { Modelling: 'A. BIM Model Development', Coordination: 'B. Model Coordination', Deliverables: 'C. BIM Deliverables' };

function CreateTaskDialog({ meta, onClose }) {
  const refresh = useBimRefresh();
  const allocQ = useQuery({ queryKey: ['bim', 'allocations', 'open'], queryFn: () => bimApi.allocations({}) });
  const [form, setForm] = useState({ allocation: '', category: 'Modelling', activity: '', element: '', description: '', assignee: '', dueDate: '', priority: 'Medium', tlRemarks: '' });
  const [err, setErr] = useState('');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const allocations = (allocQ.data?.items ?? []).filter((a) => a.active);
  const alloc = allocations.find((a) => a._id === form.allocation);
  const team = alloc ? [...alloc.engineers, ...alloc.modellers].filter(Boolean) : [];
  const save = useMutation({
    mutationFn: () => bimApi.createTask({ ...form, assignee: form.assignee || undefined, dueDate: form.dueDate || undefined }),
    onSuccess: () => { toast.success('Task created'); refresh(); onClose(); },
    onError: (e) => setErr(e.message),
  });
  const submit = (e) => {
    e.preventDefault();
    if (!form.allocation || !form.activity.trim()) return setErr('Select the project and the activity.');
    setErr('');
    return save.mutate();
  };
  return (
    <Modal title="New task" onClose={onClose} wide>
      <form onSubmit={submit} noValidate>
        <div className="field-grid">
          <Field label="Project *">{(id) => (
            <select id={id} className="filter-select" style={{ width: '100%' }} value={form.allocation} onChange={(e) => setForm((f) => ({ ...f, allocation: e.target.value, assignee: '' }))}>
              <option value="">{allocQ.isLoading ? 'Loading…' : 'Select allocated project'}</option>
              {allocations.map((a) => <option key={a._id} value={a._id}>{a.projectName} · {a.stage}</option>)}
            </select>
          )}</Field>
          <Field label="Activity type *">{(id) => (
            <select id={id} className="filter-select" style={{ width: '100%' }} value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value, activity: '' }))}>
              {meta.categories.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
            </select>
          )}</Field>
          <Field label="Activity *" hint="Pick a standard activity or type your own.">{(id) => (
            <>
              <input id={id} className="form-input" list={`${id}-list`} value={form.activity} maxLength={300} onChange={(e) => set('activity', e.target.value)} />
              <datalist id={`${id}-list`}>{(meta.activities[form.category] ?? []).map((a) => <option key={a} value={a} />)}</datalist>
            </>
          )}</Field>
          <Field label="Structural element">{(id) => <input id={id} className="form-input" value={form.element} maxLength={200} onChange={(e) => set('element', e.target.value)} placeholder="e.g. Columns C1–C12, Level 2 slab" />}</Field>
          <Field label="Assign to">{(id) => (
            <select id={id} className="filter-select" style={{ width: '100%' }} value={form.assignee} onChange={(e) => set('assignee', e.target.value)}>
              <option value="">{form.allocation ? 'Yet to be assigned' : 'Select the project first'}</option>
              {team.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </select>
          )}</Field>
          <Field label="Due date">{(id) => <input id={id} type="date" className="form-input" min={todayISO()} value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} />}</Field>
          <Field label="Priority">{(id) => <select id={id} className="filter-select" style={{ width: '100%' }} value={form.priority} onChange={(e) => set('priority', e.target.value)}>{meta.priorities.map((p) => <option key={p}>{p}</option>)}</select>}</Field>
          <Field label="Task description" wide>{(id) => <textarea id={id} className="form-input" rows={3} maxLength={4000} value={form.description} onChange={(e) => set('description', e.target.value)} />}</Field>
          <Field label="Team Lead remarks / instructions" wide>{(id) => <textarea id={id} className="form-input" rows={2} maxLength={2000} value={form.tlRemarks} onChange={(e) => set('tlRemarks', e.target.value)} />}</Field>
        </div>
        {alloc && !team.length && <p className="bimtl-muted">This project has no team yet. Add BIM Engineers / Modellers under Allocation first.</p>}
        {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
        <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Creating…' : 'Create task'}</button>
      </form>
    </Modal>
  );
}

function TaskDialog({ id, meta, onClose }) {
  const refresh = useBimRefresh();
  const fileRef = useRef(null);
  const q = useQuery({ queryKey: ['bim', 'task', id], queryFn: () => bimApi.task(id) });
  const t = q.data?.item;
  const allocQ = useQuery({ queryKey: ['bim', 'allocation', t?.allocation], queryFn: () => bimApi.allocation(t.allocation), enabled: !!t?.allocation });
  const [edit, setEdit] = useState({});
  const [reassign, setReassign] = useState('');
  const [note, setNote] = useState('');
  const [follow, setFollow] = useState({ remarks: '', actionTaken: '', revisedDue: '' });
  const [escalate, setEscalate] = useState(false);
  const done = () => { refresh(); setEdit({}); setNote(''); setReassign(''); setFollow({ remarks: '', actionTaken: '', revisedDue: '' }); };
  const update = useMutation({ mutationFn: () => bimApi.updateTask(id, edit), onSuccess: done });
  const move = useMutation({ mutationFn: (to) => bimApi.reassignTask(id, { assignee: to, note: note.trim() || undefined }), onSuccess: done });
  const status = useMutation({ mutationFn: (s) => bimApi.taskStatus(id, { status: s, note: note.trim() || undefined }), onSuccess: done });
  const follows = useMutation({ mutationFn: () => bimApi.taskFollowUp(id, { ...follow, revisedDue: follow.revisedDue || undefined }), onSuccess: done });
  const attach = useMutation({ mutationFn: (files) => bimApi.attach(id, files), onSuccess: () => { if (fileRef.current) fileRef.current.value = ''; done(); } });
  if (!t) return <Modal title="Task" onClose={onClose}>{q.error ? <ErrorLine error={q.error} /> : <p role="status">Loading…</p>}</Modal>;
  const team = allocQ.data ? [...allocQ.data.item.engineers, ...allocQ.data.item.modellers].filter(Boolean) : [];
  const locked = t.done;
  const busy = update.isPending || move.isPending || status.isPending || follows.isPending || attach.isPending;
  const form = { priority: t.priority, dueDate: dayValue(t.dueDate), tlRemarks: t.tlRemarks ?? '', ...edit };
  const dueChanged = form.dueDate && form.dueDate !== dayValue(t.dueDate);
  return (
    <Modal title={`${t.number} · ${t.activity}`} onClose={onClose} wide>
      <div className="bimtl-row" style={{ marginBottom: 8 }}><StatusTag status={t.status} /><PriorityTag priority={t.priority} /><BucketTag bucket={t.bucket} /><span className="bimtl-muted">{CATEGORY_LABEL[t.category]}</span></div>
      <Dl items={[['Project', t.projectName], ['Structural element', t.element], ['Assigned to', t.assignee?.name], ['Assigned date', fmt(t.assignedDate)],
        ['Due date', fmt(t.dueDate)], ['Original due date', fmt(t.origDue)], ['Review stage', t.reviewStage], ['Revisions', String(t.revisions ?? 0)]]} />
      {t.description && <><h4 className="bimtl-sub">Task description</h4><p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, marginTop: 0 }}>{t.description}</p></>}
      <Progress value={t.progressPct} late={t.overdue} />
      <h4 className="bimtl-sub">Attachments and reference drawings</h4>
      <FileList files={t.attachments} empty="No attachments." />
      {meta.canWrite && <input ref={fileRef} type="file" multiple aria-label="Add reference drawings" style={{ marginTop: 6 }} disabled={busy} onChange={(e) => e.target.files?.length && attach.mutate([...e.target.files])} />}
      {meta.canWrite && (
        <div className="bimtl-box">
          <strong>Priority, due date and instructions</strong>
          <div className="field-grid" style={{ marginTop: 6 }}>
            <Field label="Priority">{(fid) => <select id={fid} className="filter-select" style={{ width: '100%' }} value={form.priority} disabled={locked} onChange={(e) => setEdit({ ...edit, priority: e.target.value })}>{meta.priorities.map((p) => <option key={p}>{p}</option>)}</select>}</Field>
            <Field label="Due date">{(fid) => <input id={fid} type="date" className="form-input" value={form.dueDate} disabled={locked} onChange={(e) => setEdit({ ...edit, dueDate: e.target.value })} />}</Field>
            {dueChanged && t.dueDate && <Field label="Reason for the new due date *" wide>{(fid) => <input id={fid} className="form-input" value={edit.reason ?? ''} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} />}</Field>}
            <Field label="Team Lead remarks" wide>{(fid) => <textarea id={fid} className="form-input" rows={2} value={form.tlRemarks} disabled={locked} onChange={(e) => setEdit({ ...edit, tlRemarks: e.target.value })} />}</Field>
          </div>
          <button type="button" className="btn-primary" disabled={busy || !Object.keys(edit).length || (dueChanged && t.dueDate && !edit.reason?.trim())} onClick={() => update.mutate()}>{update.isPending ? 'Saving…' : 'Save'}</button>
          {t.dueRevisions?.length > 0 && <p className="bimtl-muted">Due date revised {t.dueRevisions.length} time(s): {t.dueRevisions.map((r) => `${fmt(r.from)} → ${fmt(r.to)} (${r.reason})`).join('; ')}</p>}
        </div>
      )}
      {meta.canWrite && !locked && (
        <div className="bimtl-box">
          <strong>Reassign, hold or mark coordination pending</strong>
          <Field label="Note">{(fid) => <input id={fid} className="form-input" value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          <div className="bimtl-row">
            <select className="filter-select" aria-label="Reassign to" value={reassign} onChange={(e) => setReassign(e.target.value)}>
              <option value="">Reassign to…</option>{team.filter((p) => String(p._id) !== String(t.assignee?._id)).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </select>
            <button type="button" className="approve-btn" disabled={busy || !reassign} onClick={() => move.mutate(reassign)}>Reassign</button>
            {t.status !== 'On Hold' ? <button type="button" className="approve-btn" disabled={busy} onClick={() => status.mutate('On Hold')}>Put on hold</button> : <button type="button" className="approve-btn" disabled={busy} onClick={() => status.mutate('In Progress')}>Resume</button>}
            {t.status !== 'Coordination Pending' ? <button type="button" className="approve-btn" disabled={busy} onClick={() => status.mutate('Coordination Pending')}>Coordination pending</button> : <button type="button" className="approve-btn" disabled={busy} onClick={() => status.mutate('In Progress')}>Coordination done</button>}
            <button type="button" className="approve-btn" onClick={() => setEscalate(true)}>Escalate</button>
          </div>
        </div>
      )}
      <ErrorLine error={update.error || move.error || status.error || attach.error || follows.error} />
      {meta.canWrite && !locked && (
        <div className="bimtl-box">
          <strong>Follow-up</strong>
          <div className="field-grid" style={{ marginTop: 6 }}>
            <Field label="Remarks">{(fid) => <input id={fid} className="form-input" value={follow.remarks} onChange={(e) => setFollow({ ...follow, remarks: e.target.value })} />}</Field>
            <Field label="Action taken">{(fid) => <input id={fid} className="form-input" value={follow.actionTaken} onChange={(e) => setFollow({ ...follow, actionTaken: e.target.value })} />}</Field>
            <Field label="Revised due date" hint="Needs remarks as the reason.">{(fid) => <input id={fid} type="date" className="form-input" value={follow.revisedDue} onChange={(e) => setFollow({ ...follow, revisedDue: e.target.value })} />}</Field>
          </div>
          <button type="button" className="approve-btn" disabled={busy || (!follow.remarks.trim() && !follow.actionTaken.trim() && !follow.revisedDue)} onClick={() => follows.mutate()}>Record follow-up</button>
        </div>
      )}
      <h4 className="bimtl-sub">Daily progress updates</h4>
      {!t.updates?.length ? <Empty text="No daily updates yet." /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data fu-stack">
            <thead><tr><th>Date</th><th>Activity / element</th><th>Work completed</th><th>%</th><th>Pending work</th><th>Issues / support</th><th>Expected completion</th><th>Files</th></tr></thead>
            <tbody>{[...t.updates].reverse().map((u) => (
              <tr key={u._id}><td data-label="Date">{fmt(u.date)}</td><td data-label="Activity">{u.activity}{u.element ? <div className="bimtl-muted">{u.element}</div> : null}</td><td data-label="Work completed">{u.workCompleted}</td><td data-label="%">{u.progressPct ?? '—'}</td>
                <td data-label="Pending work">{u.pendingWork}</td><td data-label="Issues">{[u.issuesFaced, u.supportRequired && `Support: ${u.supportRequired}`].filter(Boolean).join(' · ')}</td><td data-label="Expected">{fmt(u.expectedCompletion)}</td><td data-label="Files"><FileList files={u.screenshots} empty="—" /></td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <h4 className="bimtl-sub">Submissions and revision history</h4>
      {!t.submissions?.length ? <Empty text="Nothing submitted yet." /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data fu-stack">
            <thead><tr><th>Version</th><th>Date</th><th>Files</th><th>Status</th><th>Remarks / review comments</th></tr></thead>
            <tbody>{[...t.submissions].reverse().map((s) => (
              <tr key={s._id}><td data-label="Version">v{s.version}</td><td data-label="Date">{fmt(s.date)}</td>
                <td data-label="Files"><FileList files={[s.modelFile, s.ifcFile, ...(s.supportingDrawings ?? [])].filter(Boolean)} empty="—" /></td>
                <td data-label="Status"><StatusTag status={s.status} />{s.forwardedTo ? <div className="bimtl-muted">With {s.forwardedTo}</div> : null}</td>
                <td data-label="Remarks">{s.remarks}{(s.reviewComments ?? []).map((c) => <div key={c._id} className="bimtl-muted">{c.byName} ({c.decision}): {c.text}</div>)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <h4 className="bimtl-sub">Activity log</h4>
      <HistoryTable rows={t.history} />
      {escalate && <EscalateDialog meta={meta} kind="task" id={t._id} label={`${t.number} · ${t.activity} (${t.projectName})`} onClose={() => setEscalate(false)} />}
    </Modal>
  );
}

export default function TasksTab({ filters, meta }) {
  const [category, setCategory] = useState('');
  const [bucket, setBucket] = useState('');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState(null);
  const f = cleanFilters(filters);
  const q = useQuery({ queryKey: ['bim', 'tasks', filters, category, bucket, search], queryFn: () => bimApi.tasks({ ...f, category, bucket, q: search }) });
  const all = useQuery({ queryKey: ['bim', 'tasks', filters, '', '', ''], queryFn: () => bimApi.tasks(f) });
  const rows = q.data?.items ?? [];
  const cats = all.data?.byCategory ?? {};
  const exportRows = () => exportXlsx(rows.map((t) => ({ number: t.number, project: t.projectName, type: t.category, activity: t.activity, element: t.element, assignee: t.assignee?.name, assigned: dayValue(t.assignedDate), due: dayValue(t.dueDate), priority: t.priority, status: t.status, progress: t.progressPct, remarks: t.tlRemarks })), 'bim-tasks', { sheet: 'Tasks' });
  return (
    <>
      <Panel title="BIM activities and work tracking" sub="Model development, model coordination and BIM deliverables, tracked separately"
        actions={<div className="bimtl-row">{meta.canWrite && <button type="button" className="btn-primary" onClick={() => setCreating(true)}>New task</button>}<button type="button" className="approve-btn" disabled={!rows.length} onClick={exportRows}>Export Excel</button><button type="button" className="approve-btn" onClick={() => bimApi.report('tasks', f).catch((e) => toast.error('Export failed', { description: e.message }))}>Export PDF</button></div>}>
        <div className="bimtl-chips" role="tablist" aria-label="Activity type">
          <button type="button" role="tab" aria-selected={!category} className={`bimtl-chip${!category ? ' active' : ''}`} onClick={() => setCategory('')}>All activities</button>
          {meta.categories.map((c) => (
            <button key={c} type="button" role="tab" aria-selected={category === c} className={`bimtl-chip${category === c ? ' active' : ''}`} onClick={() => setCategory(c)}>
              {CATEGORY_LABEL[c]} · {cats[c]?.done ?? 0}/{cats[c]?.total ?? 0}{cats[c]?.overdue ? ` · ${cats[c].overdue} overdue` : ''}
            </button>
          ))}
        </div>
        <div className="fu-filters">
          <input className="form-input" aria-label="Search tasks" placeholder="Search task, element, project, person" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="filter-select" aria-label="Due state" value={bucket} onChange={(e) => setBucket(e.target.value)}><option value="">All due states</option>{meta.buckets.map((b) => <option key={b}>{b}</option>)}</select>
        </div>
        <ErrorLine error={q.error} />
        {rows.length === 0 ? <Empty text={q.isLoading ? 'Loading…' : 'No tasks match.'} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Task</th><th>Project</th><th>Assigned to</th><th>Due</th><th>Priority</th><th>Status</th><th>Progress</th></tr></thead>
              <tbody>{rows.map((t) => (
                <tr key={t._id} className={`row-click${t.overdue ? ' fu-row-overdue' : ''}`} onClick={() => setOpenId(t._id)}>
                  <td data-label="Task">{t.activity}<div className="bimtl-muted">{CATEGORY_LABEL[t.category]}{t.element ? ` · ${t.element}` : ''} · {t.number}</div></td>
                  <td data-label="Project">{t.projectName}</td><td data-label="Assigned to">{t.assignee?.name || 'Yet to be assigned'}</td>
                  <td data-label="Due">{fmt(t.dueDate)} <BucketTag bucket={t.bucket} /></td><td data-label="Priority"><PriorityTag priority={t.priority} /></td>
                  <td data-label="Status"><StatusTag status={t.status} /></td><td data-label="Progress"><Progress value={t.done ? 100 : t.progressPct} late={t.overdue} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      {creating && <CreateTaskDialog meta={meta} onClose={() => setCreating(false)} />}
      {openId && <TaskDialog id={openId} meta={meta} onClose={() => setOpenId(null)} />}
    </>
  );
}
