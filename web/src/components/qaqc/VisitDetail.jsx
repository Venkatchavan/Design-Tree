import { useQuery } from '@tanstack/react-query';
import { qaqcApi } from '../../lib/qaqcApi.js';
import Modal from '../Modal.jsx';
import { Details, ErrorLine, Files, HistoryTable, Pill } from './QaqcCommon.jsx';
import { fmt, fmtAt } from './qaqcFormat.js';

// One site visit: every logged field, photographs, reports, the observations raised
// from it and its revision history. `children(visit)` adds action controls (review etc.).
export default function VisitDetail({ visit, onClose, children, wide = true }) {
  const q = useQuery({ queryKey: ['qaqc', 'visit', visit._id], queryFn: () => qaqcApi.visit(visit._id) });
  const v = q.data?.item ?? visit;
  const observations = q.data?.observations ?? [];
  return (
    <Modal title={`${v.visitId || 'Site visit'} · ${v.projectName || ''}`} onClose={onClose} wide={wide}>
      <div className="qaqc-chips">
        {v.approvalStatus && <Pill value={v.approvalStatus} />}
        {v.inspectionStatus && <Pill value={v.inspectionStatus} />}
        {(v.revision ?? 0) > 0 && <span className="qaqc-muted">Revision {v.revision}</span>}
      </div>
      <ErrorLine error={q.error} />
      <Details items={[
        ['Project', v.projectName], ['Employee', v.employeeName], ['Visit date', fmt(v.date)], ['Activity type', v.activityType || v.visitType],
        ['Site location / area', v.siteArea], ['Inspection category', v.inspectionCategory], ['Hours spent', v.hoursSpent],
        ['Inspection status', v.inspectionStatus], ['Next follow-up', v.nextFollowUpDate ? `${fmt(v.nextFollowUpDate)}${v.followUpDone ? ' (done)' : ''}` : ''],
        ['Submitted', fmtAt(v.submittedAt)], ['Reviewed', fmtAt(v.reviewedAt)], ['Approved by', v.approvedBy?.name],
      ]}
      />
      <h4 style={{ margin: '12px 0 2px' }}>Observations / findings</h4>
      <p className="qaqc-pre">{v.observations || '—'}</p>
      <h4 style={{ margin: '4px 0 2px' }}>Corrective actions / remarks</h4>
      <p className="qaqc-pre">{v.correctiveActions || '—'}</p>
      {v.reviewRemarks && (
        <>
          <h4 style={{ margin: '4px 0 2px' }}>Review remarks</h4>
          <p className="qaqc-pre">{v.reviewRemarks}</p>
        </>
      )}
      <h4 style={{ margin: '4px 0 2px' }}>Site photographs and inspection reports</h4>
      <Files photos={v.photos ?? []} reports={v.reports ?? []} />
      {observations.length > 0 && (
        <>
          <h4 style={{ margin: '4px 0 6px' }}>Observations raised from this visit</h4>
          <div className="qaqc-scroll">
            <table className="data">
              <thead><tr><th>Ref</th><th>Observation</th><th>Severity</th><th>NCR</th><th>Status</th></tr></thead>
              <tbody>
                {observations.map((o) => <tr key={o._id}><td>{o.discId}</td><td>{o.issue}</td><td>{o.severity || '—'}</td><td>{o.isNcr ? 'Yes' : 'No'}</td><td><Pill value={o.status} /></td></tr>)}
              </tbody>
            </table>
          </div>
        </>
      )}
      {children?.(v)}
      <h4 style={{ margin: '12px 0 6px' }}>History</h4>
      <HistoryTable rows={v.history ?? []} />
    </Modal>
  );
}
