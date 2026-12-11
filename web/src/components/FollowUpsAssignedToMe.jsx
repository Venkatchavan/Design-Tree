import { useQuery } from '@tanstack/react-query';
import { spocApi } from '../lib/spocApi.js';
import Panel from './Panel.jsx';
import StatusPill from './StatusPill.jsx';
import FollowUpRespond, { LastResponse } from './FollowUpRespond.jsx';

// 09 Dec 2026: follow-ups a SPOC has assigned to the signed-in person, on any
// project. The person answers each one (Acknowledged / In Progress / Done /
// Need More Info); the SPOC is notified. The panel always renders.
const TONE = { Upcoming: 'blueprint', 'Due Today': 'amber', Overdue: 'rust', Completed: 'forest' };
const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
const mono = { fontFamily: 'var(--font-mono)', fontSize: 12.5 };

export default function FollowUpsAssignedToMe({ title = 'Follow-ups assigned to me' }) {
  const q = useQuery({
    queryKey: ['spoc-follow-ups', 'assigned-to-me'],
    queryFn: () => spocApi.followUps(undefined, { assignedToMe: true }),
    refetchInterval: 60000,
    refetchOnWindowFocus: true,
  });
  const rows = (q.data?.items ?? []).filter((f) => f.status === 'Open');
  return (
    <Panel title={title} sub={q.isLoading ? 'Loading…' : `${rows.length} open`}>
      {q.error && <div className="login-error" role="alert" style={{ display: 'block' }}>{q.error.message}</div>}
      {!rows.length ? (
        <p style={{ color: 'var(--ink-muted)', fontSize: 13.5, margin: 0 }}>
          {q.isLoading ? 'Loading…' : 'No follow-ups assigned to you.'}
        </p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data fu-stack">
            <thead><tr><th>Project</th><th>Follow-up</th><th>Assigned by</th><th>Due date</th><th>Last response</th><th>Respond</th></tr></thead>
            <tbody>
              {rows.map((f) => (
                <tr key={f._id} className={f.derivedStatus === 'Overdue' ? 'fu-row-overdue' : undefined}>
                  <td data-label="Project">{f.project?.name || f.project?.code || '—'}</td>
                  <td data-label="Follow-up">
                    <b>{f.kind}</b>{f.service ? ` · ${f.service}` : ''}
                    <div>{f.item}</div>
                    {f.remarks && <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{f.remarks}</div>}
                  </td>
                  <td data-label="Assigned by">{f.spoc?.name || f.createdBy?.name || '—'}</td>
                  <td data-label="Due date">
                    <span style={mono}>{fmt(f.dueDate)}</span>{' '}
                    <StatusPill tone={TONE[f.derivedStatus]}>{f.derivedStatus}</StatusPill>
                  </td>
                  <td data-label="Last response"><LastResponse f={f} /></td>
                  <td data-label="Respond"><FollowUpRespond f={f} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
