import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { qaqcApi, qaqcFileUrl } from '../../lib/qaqcApi.js';
import DataTable from '../DataTable.jsx';
import Panel from '../Panel.jsx';
import { ErrorLine, Pill } from './QaqcCommon.jsx';
import { fmt } from './qaqcFormat.js';
import VisitDetail from './VisitDetail.jsx';

const APPROVAL_STATUSES = ['Draft', 'Submitted', 'Returned', 'Info Requested', 'Forwarded', 'Approved'];

const Thumbs = ({ files }) => (files?.length ? (
  <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
    {files.slice(0, 2).map((p) => <img key={p} src={qaqcFileUrl(p)} alt="" loading="lazy" style={{ width: 36, height: 28, objectFit: 'cover', borderRadius: 4 }} />)}
    <span className="qaqc-muted">{files.length}</span>
  </span>
) : '—');

// Site visit & log work monitoring (doc section 3).
export function SiteVisits({ meta }) {
  const [f, setF] = useState({ project: '', employee: '', branch: '', from: '', to: '', category: '', status: '' });
  const [open, setOpen] = useState(null);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const allocQ = useQuery({ queryKey: ['qaqc', 'allocations', {}], queryFn: () => qaqcApi.allocations({}) });
  const q = useQuery({ queryKey: ['qaqc', 'visits', f], queryFn: () => qaqcApi.visits(f), refetchInterval: 60000 });
  const allocations = allocQ.data?.items ?? [];
  const branches = [...new Set(allocations.map((a) => a.branch).filter(Boolean))];
  return (
    <Panel title="Site visits and log work" sub="Every visit logged by the QA/QC engineers. Open a record to see the photographs and inspection details.">
      <div className="fu-filters">
        <select className="filter-select" aria-label="Project" value={f.project} onChange={(e) => set('project', e.target.value)}><option value="">All projects</option>{allocations.map((a) => <option key={a._id} value={a.project?._id ?? a.project}>{a.projectName}</option>)}</select>
        <select className="filter-select" aria-label="Employee" value={f.employee} onChange={(e) => set('employee', e.target.value)}><option value="">All employees</option>{meta.engineers.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}</select>
        <select className="filter-select" aria-label="Branch" value={f.branch} onChange={(e) => set('branch', e.target.value)}><option value="">All branches</option>{branches.map((b) => <option key={b}>{b}</option>)}</select>
        <input type="date" className="form-input" aria-label="From date" value={f.from} onChange={(e) => set('from', e.target.value)} style={{ maxWidth: 160 }} />
        <input type="date" className="form-input" aria-label="To date" value={f.to} onChange={(e) => set('to', e.target.value)} style={{ maxWidth: 160 }} />
        <select className="filter-select" aria-label="Inspection category" value={f.category} onChange={(e) => set('category', e.target.value)}><option value="">All categories</option>{meta.inspectionCategories.map((c) => <option key={c}>{c}</option>)}</select>
        <select className="filter-select" aria-label="Inspection status" value={f.status} onChange={(e) => set('status', e.target.value)}><option value="">All inspection statuses</option>{meta.inspectionStatuses.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      <ErrorLine error={q.error} />
      <div className="qaqc-scroll">
        <DataTable
          emptyText={q.isLoading ? 'Loading…' : 'No site visits match these filters.'}
          rows={q.data?.items ?? []}
          onRowClick={setOpen}
          columns={[
            { key: 'projectName', label: 'Project' },
            { key: 'employeeName', label: 'Employee' },
            { key: 'date', label: 'Visit date', render: (v) => fmt(v.date) },
            { key: 'siteArea', label: 'Site location / area' },
            { key: 'activityType', label: 'Activity', render: (v) => v.activityType || v.visitType },
            { key: 'inspectionCategory', label: 'Category' },
            { key: 'hoursSpent', label: 'Hours' },
            { key: 'inspectionStatus', label: 'Inspection status', render: (v) => <Pill value={v.inspectionStatus} /> },
            { key: 'observations', label: 'Site observations', render: (v) => <span style={{ display: 'block', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.observations || '—'}</span> },
            { key: 'photos', label: 'Photographs', render: (v) => <Thumbs files={v.photos} /> },
            { key: 'reports', label: 'Inspection report', render: (v) => (v.reports?.length ? `${v.reports.length} file${v.reports.length === 1 ? '' : 's'}` : '—') },
            { key: 'nextFollowUpDate', label: 'Next follow-up', render: (v) => fmt(v.nextFollowUpDate) },
          ]}
        />
      </div>
      <p className="qaqc-muted">{q.data?.items?.length ?? 0} visits shown.</p>
      {open && <VisitDetail visit={open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

// Approve / return / request information / forward (doc section 4).
function ReviewControls({ v, onDone }) {
  const queryClient = useQueryClient();
  const [remarks, setRemarks] = useState('');
  const [err, setErr] = useState('');
  const act = useMutation({
    mutationFn: (action) => qaqcApi.review(v._id, { action, remarks: remarks.trim() || undefined }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['qaqc'] }); onDone(); },
    onError: (e) => setErr(e.message),
  });
  if (!v.can?.review && !v.can?.forward) return null;
  const need = (action, label) => {
    if (!remarks.trim()) { setErr(`Enter the ${label} before continuing.`); return; }
    setErr('');
    act.mutate(action);
  };
  return (
    <div className="qaqc-box">
      <div className="form-label">Review</div>
      {!v.can.review && <p className="qaqc-muted">This is your own report, so it can only be forwarded for higher-level approval.</p>}
      <textarea className="form-input" rows={3} maxLength={2000} aria-label="Review remarks" placeholder="Remarks (mandatory when returning or requesting information)" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      <ErrorLine error={err ? { message: err } : act.error} />
      <div className="qaqc-actions">
        {v.can.review && <button type="button" className="btn-primary" disabled={act.isPending} onClick={() => { setErr(''); act.mutate('approve'); }}>Approve</button>}
        {v.can.review && <button type="button" className="approve-btn" disabled={act.isPending} onClick={() => need('return', 'remarks explaining the required corrections')}>Return for revision</button>}
        {v.can.review && <button type="button" className="approve-btn" disabled={act.isPending} onClick={() => need('request-info', 'additional information required')}>Request additional information</button>}
        {v.can.forward && <button type="button" className="approve-btn" disabled={act.isPending} onClick={() => { setErr(''); act.mutate('forward'); }}>Forward for higher-level approval</button>}
      </div>
    </div>
  );
}

// Pending Approvals (doc section 4).
export function Approvals() {
  const [open, setOpen] = useState(null);
  const q = useQuery({ queryKey: ['qaqc', 'approvals'], queryFn: () => qaqcApi.approvals({ status: 'Submitted' }), refetchInterval: 60000 });
  return (
    <Panel title="Pending approvals" sub="Inspection reports submitted by the engineers. Open one to approve it, return it with remarks, ask for more information or forward it.">
      <ErrorLine error={q.error} />
      <div className="qaqc-scroll">
        <DataTable
          emptyText={q.isLoading ? 'Loading…' : 'No inspection reports are waiting for approval.'}
          rows={q.data?.items ?? []}
          onRowClick={setOpen}
          columns={[
            { key: 'submittedAt', label: 'Submitted', render: (v) => fmt(v.submittedAt) },
            { key: 'visitId', label: 'Visit' },
            { key: 'projectName', label: 'Project' },
            { key: 'employeeName', label: 'Engineer' },
            { key: 'activityType', label: 'Activity', render: (v) => v.activityType || v.visitType },
            { key: 'inspectionStatus', label: 'Inspection', render: (v) => <Pill value={v.inspectionStatus} /> },
            { key: 'revision', label: 'Revision', render: (v) => v.revision ?? 0 },
            { key: 'act', label: '', render: () => <span className="approve-btn">Review</span> },
          ]}
        />
      </div>
      {open && <VisitDetail visit={open} onClose={() => setOpen(null)}>{(v) => <ReviewControls v={v} onDone={() => setOpen(null)} />}</VisitDetail>}
    </Panel>
  );
}

// Inspection reports with their approval status and revision history (doc section 4).
export function Inspections() {
  const [approval, setApproval] = useState('');
  const [open, setOpen] = useState(null);
  const q = useQuery({ queryKey: ['qaqc', 'inspections', approval], queryFn: () => qaqcApi.visits({ approval }) });
  const rows = (q.data?.items ?? []).filter((v) => v.approvalStatus);
  return (
    <Panel title="Inspection reports" sub="Approval status, review remarks and revision history of every inspection report.">
      <div className="fu-filters">
        <select className="filter-select" aria-label="Approval status" value={approval} onChange={(e) => setApproval(e.target.value)}><option value="">All approval statuses</option>{APPROVAL_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
      </div>
      <ErrorLine error={q.error} />
      <div className="qaqc-scroll">
        <DataTable
          emptyText={q.isLoading ? 'Loading…' : 'No inspection reports yet.'}
          rows={rows}
          onRowClick={setOpen}
          columns={[
            { key: 'visitId', label: 'Visit' },
            { key: 'projectName', label: 'Project' },
            { key: 'employeeName', label: 'Engineer' },
            { key: 'submittedAt', label: 'Submitted', render: (v) => fmt(v.submittedAt) },
            { key: 'reviewedAt', label: 'Reviewed', render: (v) => fmt(v.reviewedAt) },
            { key: 'approvedBy', label: 'Approved by', render: (v) => v.approvedBy?.name },
            { key: 'approvalStatus', label: 'Approval status', render: (v) => <Pill value={v.approvalStatus} /> },
            { key: 'reviewRemarks', label: 'Review remarks' },
            { key: 'revision', label: 'Revision', render: (v) => v.revision ?? 0 },
          ]}
        />
      </div>
      {open && <VisitDetail visit={open} onClose={() => setOpen(null)}>{(v) => (v.can?.review || v.can?.forward ? <ReviewControls v={v} onDone={() => setOpen(null)} /> : null)}</VisitDetail>}
    </Panel>
  );
}
