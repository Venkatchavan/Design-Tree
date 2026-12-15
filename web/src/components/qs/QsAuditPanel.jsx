import { useQuery } from '@tanstack/react-query';
import { qsHeadApi } from '../../lib/qsHeadApi.js';
import { fmtAt } from './qsUtil.js';
import ErrorLine from './ErrorLine.jsx';

// Activity log and approval audit trail across the projects in scope.
export default function QsAuditPanel({ filters, onOpen }) {
  const q = useQuery({ queryKey: ['qs-head', 'audit', filters], queryFn: () => qsHeadApi.audit(filters) });
  if (q.isLoading) return <p role="status">Loading…</p>;
  if (q.isError) return <ErrorLine error={q.error} />;
  const rows = q.data.items;
  if (!rows.length) return <p className="qsh-muted">No activity yet.</p>;
  return (
    <div className="qsh-scroll">
      <p className="qsh-muted" style={{ margin: '0 0 6px' }}>Latest {rows.length} of {q.data.total} entries. Approval steps are marked.</p>
      <table className="data fu-stack">
        <thead><tr><th>Date &amp; time</th><th>Project</th><th>By</th><th>Action</th><th>Note</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r._id} className="row-click" onClick={() => onOpen(r.allocation, 'history')}>
              <td data-label="Date & time" className="qsh-num">{fmtAt(r.at)}</td>
              <td data-label="Project">{r.project}<div className="qsh-sub">{r.number}</div></td>
              <td data-label="By">{r.byName || '-'}</td>
              <td data-label="Action" style={r.approval ? { fontWeight: 600 } : undefined}>{r.action}{r.approval ? <span className="qsh-sub"> · approval</span> : null}</td>
              <td data-label="Note" style={{ whiteSpace: 'pre-wrap' }}>{r.note || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
