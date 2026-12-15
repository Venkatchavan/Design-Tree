import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { bimEngineerApi } from '../../../lib/bimEngineerApi.js';
import Panel from '../../Panel.jsx';
import { BucketTag, Empty, ErrorLine, PriorityTag, StatusTag } from './shared.jsx';
import { cleanFilters, fmt } from './engineerUtil.js';

// Section 8: everything on the engineer's plate, grouped by due date and by follow-up kind.
export default function FollowUpsTab({ initial = {} }) {
  const [bucket, setBucket] = useState(initial.bucket ?? '');
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const q = useQuery({
    queryKey: ['bim-engineer', 'follow-ups', bucket, kind, search],
    queryFn: () => bimEngineerApi.followUps(cleanFilters({ bucket, kind, q: search })),
  });
  const d = q.data;
  const rows = d?.items ?? [];
  return (
    <Panel title="Pending & follow-ups" sub="My tasks, submissions and coordination issues that need action" search={{ value: search, onChange: setSearch, placeholder: 'Search pending work' }}>
      <div className="bimeng-chips">
        <button type="button" className={`bimeng-chip${bucket === '' ? ' active' : ''}`} onClick={() => setBucket('')}>All</button>
        {Object.entries(d?.counts ?? {}).map(([k, v]) => (
          <button key={k} type="button" className={`bimeng-chip${bucket === k ? ' active' : ''}`} onClick={() => setBucket(bucket === k ? '' : k)}>{k}: <strong>{v}</strong></button>
        ))}
      </div>
      <div className="bimeng-filters">
        <label>Follow-up kind<select value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All kinds</option>{(d?.kinds ?? []).map((k) => <option key={k} value={k}>{k} ({d?.byKind?.[k] ?? 0})</option>)}</select></label>
      </div>
      <ErrorLine error={q.error} />
      {rows.length === 0 ? <Empty text={q.isLoading ? 'Loading…' : 'Nothing pending here.'} /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data fu-stack">
            <thead><tr><th>Due</th><th>Project</th><th>Reference</th><th>Follow-up</th><th>Kind</th><th>Priority</th><th>Status</th><th>Due state</th><th>Remarks</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.key}>
                <td data-label="Due">{fmt(r.dueDate)}{r.flags?.length ? <div><BucketTag bucket={r.flags[0]} /></div> : null}</td>
                <td data-label="Project">{r.project}</td>
                <td data-label="Reference">{r.number}<div className="bimeng-muted">{r.category === 'Coordination' ? 'Coordination issue' : r.category}</div></td>
                <td data-label="Follow-up">{r.activity}</td>
                <td data-label="Kind">{r.kind}</td>
                <td data-label="Priority"><PriorityTag priority={r.priority} /></td>
                <td data-label="Status"><StatusTag status={r.status} /></td>
                <td data-label="Due state"><BucketTag bucket={r.bucket} /></td>
                <td data-label="Remarks" style={{ whiteSpace: 'pre-wrap' }}>{r.remarks || '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
