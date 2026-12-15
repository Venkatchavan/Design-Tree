import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { bimApi } from '../../../lib/bimApi.js';
import { exportXlsx } from '../../../lib/exportXlsx.js';
import { toast } from '../../../lib/toast.js';
import Modal from '../../Modal.jsx';
import Panel from '../../Panel.jsx';
import { BucketTag, Empty, ErrorLine, EscalateDialog, Field, StatusTag } from './shared.jsx';
import { cleanFilters, dayValue, fmt, todayISO, useBimRefresh } from './bimUtil.js';

// Section 5: Pending & Follow-ups with the automatic activity log and the
// Upcoming | Due Today | Overdue | Completed filters.
function UpdateDialog({ row, meta, onClose }) {
  const refresh = useBimRefresh();
  const [form, setForm] = useState({ remarks: '', actionTaken: '', revisedDue: '' });
  const [escalate, setEscalate] = useState(false);
  const save = useMutation({
    mutationFn: () => bimApi.taskFollowUp(row.refId, { ...form, revisedDue: form.revisedDue || undefined }),
    onSuccess: () => { toast.success('Follow-up recorded'); refresh(); onClose(); },
  });
  return (
    <Modal title={`${row.project} · ${row.activity}`} onClose={onClose}>
      <p className="bimtl-muted">{row.kind} · assigned to {row.assignee || '—'} · due {fmt(row.dueDate)}</p>
      <Field label="Remarks">{(id) => <textarea id={id} className="form-input" rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />}</Field>
      <Field label="Action taken">{(id) => <textarea id={id} className="form-input" rows={2} value={form.actionTaken} onChange={(e) => setForm({ ...form, actionTaken: e.target.value })} />}</Field>
      <Field label="Revised due date" hint="Remarks are needed as the reason.">{(id) => <input id={id} type="date" className="form-input" min={todayISO()} value={form.revisedDue} onChange={(e) => setForm({ ...form, revisedDue: e.target.value })} />}</Field>
      <ErrorLine error={save.error} />
      <div className="bimtl-row">
        <button type="button" className="btn-primary" disabled={save.isPending || (!form.remarks.trim() && !form.actionTaken.trim() && !form.revisedDue)} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save'}</button>
        <button type="button" className="approve-btn" onClick={() => setEscalate(true)}>Escalate</button>
      </div>
      {escalate && <EscalateDialog meta={meta} kind="task" id={row.refId} label={`${row.project} · ${row.activity}`} onClose={() => setEscalate(false)} />}
    </Modal>
  );
}

export default function FollowUpsTab({ filters, meta, initialBucket = '' }) {
  const [bucket, setBucket] = useState(initialBucket);
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const [updating, setUpdating] = useState(null);
  const [escalating, setEscalating] = useState(null);
  const f = { ...cleanFilters(filters), bucket, kind, q: search };
  const q = useQuery({ queryKey: ['bim', 'follow-ups', filters, bucket, kind, search], queryFn: () => bimApi.followUps(f), refetchInterval: 60000 });
  const rows = q.data?.items ?? [];
  const counts = q.data?.counts ?? {};
  const exportRows = () => exportXlsx(rows.map((r) => ({
    project: r.project, pending: r.kind, activity: r.activity, assignedTo: r.assignee, committed: dayValue(r.commitDate), due: dayValue(r.dueDate),
    status: r.status, dueState: r.bucket, remarks: r.remarks, actionTaken: r.actionTaken, revisedDue: dayValue(r.revisedDue),
  })), 'bim-follow-ups', { sheet: 'Follow-ups' });
  return (
    <Panel title="Pending & Follow-ups" sub="Projects awaiting allocation, pending modelling, reviews, coordination, clashes, drawings, QA/QC and deadlines"
      actions={<div className="bimtl-row"><button type="button" className="approve-btn" disabled={!rows.length} onClick={exportRows}>Export Excel</button><button type="button" className="approve-btn" onClick={() => bimApi.report('follow-ups', f).catch((e) => toast.error('Export failed', { description: e.message }))}>Export PDF</button></div>}>
      <div className="bimtl-chips" role="tablist" aria-label="Due state">
        <button type="button" role="tab" aria-selected={!bucket} className={`bimtl-chip${!bucket ? ' active' : ''}`} onClick={() => setBucket('')}>All</button>
        {meta.buckets.map((b) => <button key={b} type="button" role="tab" aria-selected={bucket === b} className={`bimtl-chip${bucket === b ? ' active' : ''}`} onClick={() => setBucket(b)}>{b} · {counts[b] ?? 0}</button>)}
      </div>
      <div className="fu-filters">
        <input className="form-input" aria-label="Search follow-ups" placeholder="Search project, activity, person" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="filter-select" aria-label="Pending item" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">All pending items</option>{(q.data?.kinds ?? []).map((k) => <option key={k} value={k}>{k} ({q.data.byKind[k] ?? 0})</option>)}
        </select>
      </div>
      <ErrorLine error={q.error} />
      {rows.length === 0 ? <Empty text={q.isLoading ? 'Loading…' : 'Nothing pending for this filter.'} /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data fu-stack">
            <thead><tr><th>Project</th><th>Pending activity</th><th>Assigned to</th><th>Committed</th><th>Due</th><th>Revised due</th><th>Status</th><th>Remarks / action taken</th><th /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.key} className={r.bucket === 'Overdue' ? 'fu-row-overdue' : ''}>
                <td data-label="Project">{r.project}</td>
                <td data-label="Pending activity">{r.activity}<div className="bimtl-muted">{r.kind}{r.flags.length ? ` · ${r.flags.join(', ')}` : ''}</div></td>
                <td data-label="Assigned to">{r.assignee || '—'}</td><td data-label="Committed">{fmt(r.commitDate)}</td>
                <td data-label="Due">{fmt(r.origDue ?? r.dueDate)} <BucketTag bucket={r.bucket} /></td><td data-label="Revised due">{r.revisedDue ? fmt(r.revisedDue) : '—'}</td>
                <td data-label="Status"><StatusTag status={r.status} /></td>
                <td data-label="Remarks" style={{ maxWidth: 260 }}>{r.remarks}{r.actionTaken ? <div className="bimtl-muted">Action: {r.actionTaken}</div> : null}</td>
                <td>{meta.canWrite && r.refType === 'task' && !r.done && <button type="button" className="approve-btn" onClick={() => setUpdating(r)}>Update</button>}
                  {meta.canWrite && r.refType === 'issue' && !r.done && <button type="button" className="approve-btn" onClick={() => setEscalating(r)}>Escalate</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {updating && <UpdateDialog row={updating} meta={meta} onClose={() => setUpdating(null)} />}
      {escalating && <EscalateDialog meta={meta} kind="issue" id={escalating.refId} label={`${escalating.project} · ${escalating.activity}`} onClose={() => setEscalating(null)} />}
    </Panel>
  );
}
