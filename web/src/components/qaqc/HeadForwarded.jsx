import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { qaqcApi } from '../../lib/qaqcApi.js';
import DataTable from '../DataTable.jsx';
import Panel from '../Panel.jsx';
import { ErrorLine, Pill } from './QaqcCommon.jsx';
import { fmt } from './qaqcFormat.js';
import VisitDetail from './VisitDetail.jsx';

function HeadControls({ v, onDone }) {
  const queryClient = useQueryClient();
  const [remarks, setRemarks] = useState('');
  const [err, setErr] = useState('');
  const act = useMutation({
    mutationFn: (action) => qaqcApi.headReview(v._id, { action, remarks: remarks.trim() || undefined }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['qaqc'] }); onDone(); },
    onError: (e) => setErr(e.message),
  });
  if (!v.can?.headReview) return null;
  return (
    <div className="qaqc-box">
      <div className="form-label">Final decision</div>
      <textarea className="form-input" rows={3} maxLength={2000} aria-label="Remarks" placeholder="Remarks (mandatory when returning)" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      <ErrorLine error={err ? { message: err } : null} />
      <div className="qaqc-actions">
        <button type="button" className="btn-primary" disabled={act.isPending} onClick={() => { setErr(''); act.mutate('approve'); }}>Give final approval</button>
        <button type="button" className="approve-btn" disabled={act.isPending} onClick={() => { if (!remarks.trim()) { setErr('Enter the remarks explaining the required corrections.'); return; } setErr(''); act.mutate('return'); }}>Return for revision</button>
      </div>
    </div>
  );
}

// 15 Dec 2026: inspection reports the QA/QC Team Lead forwarded for higher-level approval.
export default function HeadForwarded() {
  const [open, setOpen] = useState(null);
  const q = useQuery({ queryKey: ['qaqc', 'forwarded'], queryFn: () => qaqcApi.forwarded(), refetchInterval: 60000 });
  return (
    <Panel title="Forwarded inspection reports" sub="Reports forwarded by the QA/QC Team Lead for your final approval.">
      <ErrorLine error={q.error} />
      <div className="qaqc-scroll">
        <DataTable
          emptyText={q.isLoading ? 'Loading…' : 'No inspection reports are waiting for your approval.'}
          rows={q.data?.items ?? []}
          onRowClick={setOpen}
          columns={[
            { key: 'forwardedAt', label: 'Forwarded', render: (v) => fmt(v.forwardedAt) },
            { key: 'visitId', label: 'Visit' },
            { key: 'projectName', label: 'Project' },
            { key: 'employeeName', label: 'Engineer' },
            { key: 'activityType', label: 'Activity', render: (v) => v.activityType || v.visitType },
            { key: 'reviewRemarks', label: 'Team Lead remarks' },
            { key: 'approvalStatus', label: 'Status', render: (v) => <Pill value={v.approvalStatus} /> },
          ]}
        />
      </div>
      {open && <VisitDetail visit={open} onClose={() => setOpen(null)}>{(v) => <HeadControls v={v} onDone={() => setOpen(null)} />}</VisitDetail>}
    </Panel>
  );
}
