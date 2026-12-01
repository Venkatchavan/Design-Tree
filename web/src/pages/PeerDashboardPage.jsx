import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { filterProjects } from '../lib/projectSearch.js';
import { Link } from 'react-router-dom';
import { request } from '../lib/api.js';
import Panel from '../components/Panel.jsx';
import KpiDropGrid, { projectDropRows } from '../components/KpiDropGrid.jsx';
import { RUNNING_PROJECT_STATUSES } from '../lib/projectSearch.js';
import DataTable from '../components/DataTable.jsx';
import { CoordinationPanel } from '../components/ProjectUpdates.jsx';

// 27 Nov 2026: the same dashboard also sits inside DT Peer Review. `workTracking`
// hides the Work Tracking link for view-only logins (Srinivasa Rao, Sandeep N).
export function PeerReviewDashboard({ workTracking = true }) {
  const [projectSearch, setProjectSearch] = useState('');
  const q = useQuery({
    queryKey: ['peer-dashboard'],
    queryFn: () => request('/api/projects/peer-dashboard'),
    refetchInterval: 10000,
  });
  const rows = q.data?.items ?? [];
  return (
    <>
      <KpiDropGrid cards={[
        { key: 'active', label: 'Active projects', value: q.data?.active ?? 0, rows: projectDropRows(rows.filter((r) => RUNNING_PROJECT_STATUSES.includes(r.status))) },
        { key: 'assigned', label: 'Assigned projects', value: rows.length, rows: projectDropRows(rows) },
        { key: 'pending', label: 'Pending reviews', value: rows.reduce((n, r) => n + r.pendingReviews, 0),
          rows: projectDropRows(rows.filter((r) => r.pendingReviews > 0)).map((row) => ({ ...row, what: `${row.project.pendingReviews} pending review(s)` })), empty: 'No pending reviews' },
      ]} />
      {workTracking && (
        <Panel title="Work Tracking">
          <p>Record work, revisions and peer reviews.</p>
          <Link className="btn-primary" to="/work-tracking">
            Work Tracking
          </Link>
        </Panel>
      )}
      <Panel title="Peer Review projects" search={{ value: projectSearch, onChange: setProjectSearch }}>
        {q.error && <p role="alert">{q.error.message}</p>}
        <DataTable
          columns={[
            {
              key: 'name',
              label: 'Project',
              render: (r) => <Link to={'/projects/' + r._id}>{r.name}</Link>,
            },
            { key: 'status', label: 'Status' },
            { key: 'currentStage', label: 'Stage' },
            { key: 'pendingReviews', label: 'Pending reviews' },
            {
              key: 'updatedAt',
              label: 'Latest update',
              render: (r) => new Date(r.updatedAt).toLocaleString(),
            },
          ]}
          rows={filterProjects(rows, projectSearch)}
          emptyText={
            q.isLoading
              ? 'Loading projects…'
              : projectSearch.trim() ? 'No projects match your search.' : 'No assigned Peer Review projects.'
          }
        />
      </Panel>
      <CoordinationPanel service="Peer Review" />
    </>
  );
}

export default function PeerDashboardPage() {
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Peer Review dashboard</h1>
      </div>
      <PeerReviewDashboard />
    </>
  );
}
