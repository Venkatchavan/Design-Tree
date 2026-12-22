import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { bimApi } from '../../../lib/bimApi.js';
import { exportXlsx } from '../../../lib/exportXlsx.js';
import { toast } from '../../../lib/toast.js';
import Modal from '../../Modal.jsx';
import Panel from '../../Panel.jsx';
import { Dl, Empty, ErrorLine, EscalateDialog, Field, HistoryTable, PriorityTag, Progress, StatusTag } from './shared.jsx';
import { cleanFilters, dayValue, fmt, todayISO, useBimRefresh } from './bimUtil.js';

// Section 2: projects allotted by the Design Management team, allocation to BIM Engineers / Modellers,
// reassignment, priority and target dates, workload, team-wise and branch-wise allocation.
const personName = (p) => p?.name || '';

function PeoplePicker({ people, value, onChange, label }) {
  const toggle = (id) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return (
    <fieldset style={{ border: '1px solid var(--line, #d7dde2)', borderRadius: 8, padding: 8, margin: 0, minWidth: 0 }}>
      <legend className="form-label" style={{ padding: '0 4px' }}>{label}</legend>
      {!people.length ? <span className="bimtl-muted">No BIM employees found.</span> : (
        <div className="bimtl-checks">
          {people.map((p) => (
            <label key={p._id}><input type="checkbox" checked={value.includes(String(p._id))} onChange={() => toggle(String(p._id))} />{p.name}<span className="bimtl-muted">{p.designation ? ` · ${p.designation}` : ''}</span></label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function AllocateDialog({ meta, project, onClose }) {
  const refresh = useBimRefresh();
  const [form, setForm] = useState({ project: project?._id ?? '', stage: '', scope: '', workOrderNo: project?.workOrderNo ?? '', priority: 'Medium', targetDate: '', remarks: '' });
  const [engineers, setEngineers] = useState([]);
  const [modellers, setModellers] = useState([]);
  const [err, setErr] = useState('');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = useMutation({
    mutationFn: () => bimApi.allocate({ ...form, workOrderNo: form.workOrderNo || undefined, targetDate: form.targetDate || undefined, engineers, modellers }),
    onSuccess: () => { toast.success('Project allocated'); refresh(); onClose(); },
    onError: (e) => setErr(e.message),
  });
  const submit = (e) => {
    e.preventDefault();
    const missing = [['stage', 'Design stage'], ['scope', 'Scope of BIM work']].filter(([k]) => !String(form[k]).trim()).map(([, l]) => l);
    if (missing.length) return setErr(`Fill in: ${missing.join(', ')}.`);
    setErr('');
    return save.mutate();
  };
  return (
    <Modal title={`Allocate ${project?.name ?? 'project'}`} onClose={onClose} wide>
      <form onSubmit={submit} noValidate>
        <Dl items={[['Project', project?.name], ['Job number', project?.jobNumber || project?.code], ['Branch', project?.branch]]} />
        <div className="field-grid" style={{ marginTop: 10 }}>
          <Field label="Work order number">{(id) => <input id={id} className="form-input" value={form.workOrderNo} onChange={(e) => set('workOrderNo', e.target.value)} />}</Field>
          <Field label="Structural design stage *">{(id) => (
            <select id={id} className="filter-select" style={{ width: '100%' }} value={form.stage} onChange={(e) => set('stage', e.target.value)}>
              <option value="">Select stage</option>{meta.stages.map((s) => <option key={s}>{s}</option>)}
            </select>
          )}</Field>
          <Field label="Project priority">{(id) => (
            <select id={id} className="filter-select" style={{ width: '100%' }} value={form.priority} onChange={(e) => set('priority', e.target.value)}>{meta.priorities.map((s) => <option key={s}>{s}</option>)}</select>
          )}</Field>
          <Field label="Target completion date">{(id) => <input id={id} type="date" className="form-input" min={todayISO()} value={form.targetDate} onChange={(e) => set('targetDate', e.target.value)} />}</Field>
          <Field label="Scope of BIM work *" wide>{(id) => <textarea id={id} className="form-input" rows={4} maxLength={4000} value={form.scope} onChange={(e) => set('scope', e.target.value)} placeholder="e.g. Structural BIM model, foundation to roof, IFC export and clash report for GFC" />}</Field>
          <Field label="Remarks" wide>{(id) => <textarea id={id} className="form-input" rows={2} maxLength={2000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} />}</Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10, margin: '8px 0' }}>
          <PeoplePicker people={meta.people} value={engineers} onChange={setEngineers} label="Assigned BIM Engineer(s)" />
          <PeoplePicker people={meta.people} value={modellers} onChange={setModellers} label="Assigned BIM Modeller(s)" />
        </div>
        <p className="bimtl-muted">Leave both empty to keep it as &ldquo;Yet to be Assigned&rdquo;. Team members are notified.</p>
        {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
        <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Allocating…' : 'Allocate project'}</button>
      </form>
    </Modal>
  );
}

function AllocationDialog({ id, meta, onClose }) {
  const refresh = useBimRefresh();
  const q = useQuery({ queryKey: ['bim', 'allocation', id], queryFn: () => bimApi.allocation(id) });
  const [edit, setEdit] = useState(null);
  const [note, setNote] = useState('');
  const [escalate, setEscalate] = useState(false);
  const done = () => { refresh(); setEdit(null); setNote(''); };
  const update = useMutation({ mutationFn: (body) => bimApi.updateAllocation(id, body), onSuccess: done });
  const status = useMutation({ mutationFn: (s) => bimApi.allocationStatus(id, { status: s, note: note.trim() || undefined }), onSuccess: done });
  const cancel = useMutation({ mutationFn: () => bimApi.cancelAllocation(id, note.trim()), onSuccess: done });
  const a = q.data?.item;
  if (!a) return <Modal title="Allocation" onClose={onClose}>{q.error ? <ErrorLine error={q.error} /> : <p role="status">Loading…</p>}</Modal>;
  const open = a.active;
  const form = edit ?? { engineers: a.engineers.map((p) => String(p._id)), modellers: a.modellers.map((p) => String(p._id)), priority: a.priority, targetDate: dayValue(a.targetDate), remarks: a.remarks ?? '' };
  const setForm = (patch) => setEdit({ ...form, ...patch });
  const busy = update.isPending || status.isPending || cancel.isPending;
  return (
    <Modal title={`${a.number} · ${a.projectName}`} onClose={onClose} wide>
      <div className="bimtl-row" style={{ marginBottom: 8 }}><StatusTag status={a.derivedStatus} /><PriorityTag priority={a.priority} /><span className="bimtl-muted">Stage {a.stage}</span></div>
      <Dl items={[['Project', a.projectName], ['Job number / Work order', [a.projectCode, a.workOrderNo].filter(Boolean).join(' / ')], ['Branch', a.branch], ['Structural design stage', a.stage],
        ['BIM Team Lead', personName(a.lead) || a.leadName], ['Target completion', fmt(a.targetDate)], ['Allocated by', a.allocatedByName], ['Allocated on', fmt(a.createdAt)]]} />
      <h4 className="bimtl-sub">Scope of BIM work</h4>
      <p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, marginTop: 0 }}>{a.scope}</p>
      <Progress value={a.progressPct} late={a.overdue} />
      <p className="bimtl-muted">{a.taskCounts.done} of {a.taskCounts.total} tasks done · {a.taskCounts.overdue} overdue · {a.openIssues} open coordination issue(s)</p>
      {open && meta.canWrite && (
        <div className="bimtl-box">
          <strong>Reassign team, priority and target date</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10, margin: '8px 0' }}>
            <PeoplePicker people={meta.people} value={form.engineers} onChange={(v) => setForm({ engineers: v })} label="BIM Engineer(s)" />
            <PeoplePicker people={meta.people} value={form.modellers} onChange={(v) => setForm({ modellers: v })} label="BIM Modeller(s)" />
          </div>
          <div className="field-grid">
            <Field label="Priority">{(fid) => <select id={fid} className="filter-select" style={{ width: '100%' }} value={form.priority} onChange={(e) => setForm({ priority: e.target.value })}>{meta.priorities.map((s) => <option key={s}>{s}</option>)}</select>}</Field>
            <Field label="Target completion date">{(fid) => <input id={fid} type="date" className="form-input" value={form.targetDate} onChange={(e) => setForm({ targetDate: e.target.value })} />}</Field>
            <Field label="Remarks" wide>{(fid) => <textarea id={fid} className="form-input" rows={2} value={form.remarks} onChange={(e) => setForm({ remarks: e.target.value })} />}</Field>
          </div>
          <button type="button" className="btn-primary" disabled={busy || !edit} onClick={() => update.mutate({ ...edit, targetDate: edit.targetDate, note: note.trim() || undefined })}>{update.isPending ? 'Saving…' : 'Save changes'}</button>
        </div>
      )}
      {meta.canWrite && (
        <>
          <Field label={`Note${open ? ' (a reason is required to cancel)' : ''}`}>{(fid) => <textarea id={fid} className="form-input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          <ErrorLine error={update.error || status.error || cancel.error} />
          <div className="bimtl-row" style={{ margin: '6px 0 10px' }}>
            {open && a.status !== 'On Hold' && <button type="button" className="approve-btn" disabled={busy} onClick={() => status.mutate('On Hold')}>Put on hold</button>}
            {open && a.status === 'On Hold' && <button type="button" className="approve-btn" disabled={busy} onClick={() => status.mutate('Not Started')}>Resume</button>}
            {open && <button type="button" className="approve-btn" disabled={busy} onClick={() => status.mutate('Completed')}>Mark completed</button>}
            {open && <button type="button" className="approve-btn" disabled={busy || !note.trim()} onClick={() => cancel.mutate()}>Cancel allocation</button>}
            <button type="button" className="approve-btn" onClick={() => setEscalate(true)}>Escalate</button>
          </div>
        </>
      )}
      <h4 className="bimtl-sub">Tasks</h4>
      {q.data.tasks.length === 0 ? <Empty text="No tasks yet. Create them under Activities." /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data fu-stack">
            <thead><tr><th>Activity</th><th>Type</th><th>Assigned to</th><th>Due</th><th>Status</th></tr></thead>
            <tbody>{q.data.tasks.map((t) => <tr key={t._id}><td data-label="Activity">{t.activity}</td><td data-label="Type">{t.category}</td><td data-label="Assigned to">{t.assignee?.name || '—'}</td><td data-label="Due">{fmt(t.dueDate)}</td><td data-label="Status"><StatusTag status={t.status} /></td></tr>)}</tbody>
          </table>
        </div>
      )}
      <h4 className="bimtl-sub">History</h4>
      <HistoryTable rows={a.history} />
      {escalate && <EscalateDialog meta={meta} kind="allocation" id={a._id} label={`${a.number} · ${a.projectName}`} onClose={() => setEscalate(false)} />}
    </Modal>
  );
}

export default function AllocationTab({ filters, meta }) {
  const [allProjects, setAllProjects] = useState(false);
  const [allocating, setAllocating] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [search, setSearch] = useState('');
  const f = cleanFilters(filters);
  const poolQ = useQuery({ queryKey: ['bim', 'pool', allProjects], queryFn: () => bimApi.pool(allProjects) });
  const listQ = useQuery({ queryKey: ['bim', 'allocations', filters, search], queryFn: () => bimApi.allocations({ ...f, q: search }) });
  const loadQ = useQuery({ queryKey: ['bim', 'workload'], queryFn: bimApi.workload });
  const rows = listQ.data?.items ?? [];
  const exportRows = () => exportXlsx(rows.map((a) => ({
    number: a.number, project: a.projectName, code: a.projectCode, workOrder: a.workOrderNo, branch: a.branch, stage: a.stage, scope: a.scope,
    engineer: a.engineers.map(personName).join(', '), modeller: a.modellers.map(personName).join(', '), priority: a.priority, target: dayValue(a.targetDate),
    status: a.derivedStatus, progress: a.progressPct, remarks: a.remarks,
  })), 'bim-allocations', { sheet: 'Allocations' });
  return (
    <>
      <Panel title="Projects allotted to BIM — yet to be allocated" sub="Allotted by the Design Management team. Allocate each to BIM Engineers and Modellers."
        actions={meta.canWrite ? <label style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={allProjects} onChange={(e) => setAllProjects(e.target.checked)} />Show all projects</label> : null}>
        <ErrorLine error={poolQ.error} />
        {(poolQ.data?.items ?? []).length === 0 ? <Empty text={poolQ.isLoading ? 'Loading…' : 'No projects are waiting for BIM allocation.'} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Project</th><th>Job number / WO</th><th>Branch</th><th>Location</th><th /></tr></thead>
              <tbody>{poolQ.data.items.map((p) => (
                <tr key={p._id}><td data-label="Project">{p.name}</td><td data-label="Job number">{[p.jobNumber || p.code, p.workOrderNo].filter(Boolean).join(' / ')}</td><td data-label="Branch">{p.branch || '—'}</td><td data-label="Location">{p.location || '—'}</td>
                  <td>{meta.canWrite && <button type="button" className="approve-btn" onClick={() => setAllocating(p)}>Allocate</button>}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel title="Allocated projects" sub={`${rows.length} allocation(s) in the current filter`} search={{ value: search, onChange: setSearch, placeholder: 'Search number, project, scope' }}
        actions={<div className="bimtl-row"><button type="button" className="approve-btn" disabled={!rows.length} onClick={exportRows}>Export Excel</button><button type="button" className="approve-btn" onClick={() => bimApi.report('allocations', f).catch((e) => toast.error('Export failed', { description: e.message }))}>Export PDF</button></div>}>
        <ErrorLine error={listQ.error} />
        {rows.length === 0 ? <Empty text={listQ.isLoading ? 'Loading…' : 'No allocations match.'} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Project</th><th>Branch</th><th>Stage</th><th>Scope</th><th>BIM Engineer</th><th>BIM Modeller</th><th>Priority</th><th>Target</th><th>Status</th><th>Progress</th></tr></thead>
              <tbody>{rows.map((a) => (
                <tr key={a._id} className="row-click" onClick={() => setOpenId(a._id)}>
                  <td data-label="Project">{a.projectName}<div className="bimtl-muted">{a.number}{a.workOrderNo ? ` · WO ${a.workOrderNo}` : ''}</div></td>
                  <td data-label="Branch">{a.branch || '—'}</td><td data-label="Stage">{a.stage}</td>
                  <td data-label="Scope" style={{ maxWidth: 260 }}><div style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{a.scope}</div></td>
                  <td data-label="BIM Engineer">{a.engineers.map(personName).join(', ') || '—'}</td><td data-label="BIM Modeller">{a.modellers.map(personName).join(', ') || '—'}</td>
                  <td data-label="Priority"><PriorityTag priority={a.priority} /></td><td data-label="Target">{fmt(a.targetDate)}</td>
                  <td data-label="Status"><StatusTag status={a.derivedStatus} /></td><td data-label="Progress"><Progress value={a.progressPct} late={a.overdue} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel title="Team workload" sub="Open tasks, overdue and due within 3 days, per BIM team member">
        <ErrorLine error={loadQ.error} />
        {(loadQ.data?.employees ?? []).length === 0 ? <Empty text={loadQ.isLoading ? 'Loading…' : 'No BIM team members found.'} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Employee</th><th>Branch</th><th>Projects</th><th>Open tasks</th><th>In progress</th><th>Due soon</th><th>Overdue</th><th>Completed</th></tr></thead>
              <tbody>{loadQ.data.employees.map((e) => (
                <tr key={e._id}><td data-label="Employee">{e.name}<div className="bimtl-muted">{e.designation}</div></td><td data-label="Branch">{e.branch || '—'}</td><td data-label="Projects">{e.projects}</td><td data-label="Open tasks"><strong>{e.open}</strong></td><td data-label="In progress">{e.inProgress}</td><td data-label="Due soon">{e.dueSoon}</td><td data-label="Overdue">{e.overdue}</td><td data-label="Completed">{e.done}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
        <Panel title="Team-wise allocation" sub="By BIM Team Lead">
          {(loadQ.data?.byTeam ?? []).length === 0 ? <Empty text="No allocations yet." /> : (
            <table className="data fu-stack"><thead><tr><th>Team</th><th>Projects</th><th>Active</th><th>Members</th></tr></thead>
              <tbody>{loadQ.data.byTeam.map((t) => <tr key={t.team}><td data-label="Team">{t.team}</td><td data-label="Projects">{t.projects}</td><td data-label="Active">{t.active}</td><td data-label="Members">{t.members.join(', ') || '—'}</td></tr>)}</tbody></table>
          )}
        </Panel>
        <Panel title="Branch-wise allocation" sub="Projects allocated, by branch">
          {(loadQ.data?.byBranch ?? []).length === 0 ? <Empty text="No allocations yet." /> : (
            <table className="data fu-stack"><thead><tr><th>Branch</th><th>Projects</th><th>Active</th><th>Completed</th></tr></thead>
              <tbody>{loadQ.data.byBranch.map((t) => <tr key={t.branch}><td data-label="Branch">{t.branch}</td><td data-label="Projects">{t.projects}</td><td data-label="Active">{t.active}</td><td data-label="Completed">{t.completed}</td></tr>)}</tbody></table>
          )}
        </Panel>
      </div>
      {allocating && <AllocateDialog meta={meta} project={allocating} onClose={() => setAllocating(null)} />}
      {openId && <AllocationDialog id={openId} meta={meta} onClose={() => setOpenId(null)} />}
    </>
  );
}
