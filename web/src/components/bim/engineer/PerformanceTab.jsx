import { useQuery } from '@tanstack/react-query';
import { bimEngineerApi } from '../../../lib/bimEngineerApi.js';
import KpiCard from '../../KpiCard.jsx';
import Panel from '../../Panel.jsx';
import { Empty, ErrorLine, Progress } from './shared.jsx';
import { fmt } from './engineerUtil.js';

// Section 9: my own productivity — completion, on-time delivery, submissions, revisions and clashes.
export default function PerformanceTab() {
  const q = useQuery({ queryKey: ['bim-engineer', 'performance'], queryFn: () => bimEngineerApi.performance() });
  if (q.isLoading) return <p role="status">Loading…</p>;
  if (!q.data) return <ErrorLine error={q.error} />;
  const t = q.data.totals;
  const cards = [
    ['Assigned tasks', t.assigned], ['Completed', t.completed], ['Pending', t.pending], ['Overdue', t.overdue], ['In progress', t.inProgress],
    ['On-time submissions', `${t.onTimePct}%`], ['Delayed', t.delayed], ['Models submitted', t.modelsSubmitted], ['Models approved', t.modelsApproved], ['Revisions', t.revisions],
    ['Clashes raised', t.clashesRaised], ['Clashes resolved', t.clashesResolved], ['Projects', t.projects],
  ];
  return (
    <>
      <div className="kpi-grid cols-5">
        {cards.map(([label, value]) => <KpiCard key={label} label={label} value={value} />)}
      </div>
      <Panel title="Overall progress" sub="Average progress across my assigned tasks">
        <Progress value={t.progressPct} />
      </Panel>
      <Panel title="Daily productivity" sub="Work updates recorded in the last 14 days">
        {!q.data.daily.length ? <Empty text="No daily updates recorded yet." /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Date</th><th>Updates</th><th>Tasks worked on</th><th>Average progress reported</th></tr></thead>
              <tbody>{[...q.data.daily].reverse().map((r) => (
                <tr key={r.date}>
                  <td data-label="Date">{fmt(r.date)}</td><td data-label="Updates">{r.updates}</td>
                  <td data-label="Tasks worked on">{r.tasks}</td>
                  <td data-label="Average progress">{r.progressPct !== null ? `${r.progressPct}%` : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel title="Weekly productivity" sub="Updates recorded per week (latest eight weeks)">
        {!q.data.weekly.length ? <Empty text="No weekly data yet." /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Week starting</th><th>Updates</th><th>Tasks worked on</th></tr></thead>
              <tbody>{[...q.data.weekly].reverse().map((r) => (
                <tr key={r.week}><td data-label="Week starting">{fmt(r.week)}</td><td data-label="Updates">{r.updates}</td><td data-label="Tasks worked on">{r.tasks}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
