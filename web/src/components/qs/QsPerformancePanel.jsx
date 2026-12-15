import { useQuery } from '@tanstack/react-query';
import { qsHeadApi } from '../../lib/qsHeadApi.js';
import { exportXlsx } from '../../lib/exportXlsx.js';
import ErrorLine from './ErrorLine.jsx';

const pct = (v) => (v === null || v === undefined ? '-' : `${v}%`);
const days = (v) => (v === null || v === undefined ? '-' : `${v} d`);

function Bar({ value }) {
  return <div className="qsh-bar" title={`${value}%`}><span style={{ width: `${Math.min(100, value ?? 0)}%` }} /></div>;
}

// Team performance and monitoring (branch-wise, Team Lead-wise, engineer-wise).
export default function QsPerformancePanel({ filters }) {
  const q = useQuery({ queryKey: ['qs-head', 'performance', filters], queryFn: () => qsHeadApi.performance(filters) });
  if (q.isLoading) return <p role="status">Loading…</p>;
  if (q.isError) return <ErrorLine error={q.error} />;
  const { overall: o, branchWise, tlWise, engineerWise } = q.data;
  const tiles = [
    ['BOQ completion', pct(o.completionPct)], ['On-time submissions', o.onTime], ['Delayed submissions', o.delayed], ['On-time rate', pct(o.onTimePct)],
    ['Avg. BOQ preparation time', days(o.avgPrepDays)], ['Avg. review and approval time', days(o.avgReviewDays)], ['Revisions per project', o.avgRevisions ?? '-'], ['Pending workload', o.pending],
  ];
  const exportAll = () => exportXlsx([
    ...branchWise.map((r) => ({ Level: 'Branch', Name: r.branch, Projects: r.projects, Approved: r.approved, 'Completion %': r.completionPct, 'On time': r.onTime, Delayed: r.delayed, Pending: r.pending, Overdue: r.overdue })),
    ...tlWise.map((r) => ({ Level: 'Team Lead', Name: r.name, Projects: r.projects, Approved: r.approved, 'Completion %': r.completionPct, 'On time': r.onTime, Delayed: r.delayed, Pending: r.pending, Overdue: r.overdue })),
    ...engineerWise.map((r) => ({ Level: 'Engineer', Name: r.name, Projects: r.assigned, Approved: r.approved, 'On time': r.onTime, Delayed: r.delayed, Pending: r.pendingWorkload, Overdue: r.overdue })),
  ], 'qs-team-performance', { sheet: 'Performance' });
  return (
    <div className="qsh-lane">
      <div className="qsh-cards">
        {tiles.map(([k, v]) => <div key={k} className="kpi-card"><div className="kpi-label">{k}</div><div className="kpi-value plain">{v}</div></div>)}
      </div>
      <div className="qsh-row"><button type="button" className="approve-btn" onClick={exportAll}>Export to Excel</button></div>
      <section>
        <h4>Branch-wise project allocation</h4>
        <div className="qsh-scroll">
          <table className="data fu-stack">
            <thead><tr><th>Branch</th><th>Projects</th><th>Yet to allocate</th><th>In progress</th><th>In review</th><th>Approved</th><th>Completion</th><th>Overdue</th></tr></thead>
            <tbody>{branchWise.map((r) => <tr key={r.branch}><td data-label="Branch">{r.branch}</td><td data-label="Projects">{r.projects}</td><td data-label="Yet to allocate">{r.yetToAllocate}</td><td data-label="In progress">{r.inProgress}</td><td data-label="In review">{r.inReview}</td><td data-label="Approved">{r.approved}</td><td data-label="Completion"><Bar value={r.completionPct} />{r.completionPct}%</td><td data-label="Overdue">{r.overdue}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
      <section>
        <h4>Team Lead-wise performance</h4>
        {tlWise.length ? (
          <div className="qsh-scroll">
            <table className="data fu-stack">
              <thead><tr><th>Team Lead</th><th>Projects</th><th>Engineers</th><th>Completion</th><th>On time</th><th>Delayed</th><th>Avg. preparation</th><th>Avg. review and approval</th><th>Revisions / project</th><th>Pending</th></tr></thead>
              <tbody>{tlWise.map((r) => <tr key={r.employee}><td data-label="Team Lead">{r.name}</td><td data-label="Projects">{r.projects}</td><td data-label="Engineers">{r.engineers}</td><td data-label="Completion"><Bar value={r.completionPct} />{r.completionPct}%</td><td data-label="On time">{r.onTime}</td><td data-label="Delayed">{r.delayed}</td><td data-label="Avg. preparation">{days(r.avgPrepDays)}</td><td data-label="Avg. review and approval">{days(r.avgReviewDays)}</td><td data-label="Revisions / project">{r.avgRevisions ?? '-'}</td><td data-label="Pending">{r.pending}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <p className="qsh-muted">No Team Lead allocations yet.</p>}
      </section>
      <section>
        <h4>Engineer-wise workload</h4>
        {engineerWise.length ? (
          <div className="qsh-scroll">
            <table className="data fu-stack">
              <thead><tr><th>Engineer</th><th>Projects assigned</th><th>Pending workload</th><th>BOQs submitted</th><th>Approved</th><th>On time</th><th>Delayed</th><th>Overdue</th></tr></thead>
              <tbody>{engineerWise.map((r) => <tr key={r.employee}><td data-label="Engineer">{r.name}</td><td data-label="Projects assigned">{r.assigned}</td><td data-label="Pending workload">{r.pendingWorkload}</td><td data-label="BOQs submitted">{r.boqsSubmitted}</td><td data-label="Approved">{r.approved}</td><td data-label="On time">{r.onTime}</td><td data-label="Delayed">{r.delayed}</td><td data-label="Overdue">{r.overdue}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <p className="qsh-muted">No engineers allocated yet.</p>}
      </section>
    </div>
  );
}
