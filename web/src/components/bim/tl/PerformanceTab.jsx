import { useQuery } from '@tanstack/react-query';
import { BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, Title, Tooltip } from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { bimApi } from '../../../lib/bimApi.js';
import { exportXlsx } from '../../../lib/exportXlsx.js';
import { toast } from '../../../lib/toast.js';
import KpiCard from '../../KpiCard.jsx';
import KpiDropGrid from '../../KpiDropGrid.jsx';
import Panel from '../../Panel.jsx';
import { Empty, ErrorLine, Progress } from './shared.jsx';
import { CHART_COLORS, cleanFilters } from './bimUtil.js';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

// Section 6: team-wise and employee-wise performance with graphical reports and progress indicators.
const options = (stacked = false, max) => ({
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 11 } } } },
  scales: { x: { stacked, ticks: { font: { size: 10 } } }, y: { stacked, beginAtZero: true, ticks: { precision: 0 }, ...(max ? { max } : {}) } },
});

function Chart({ title, labels, series, stacked, max }) {
  const summary = `${title}: ${labels.map((l, i) => `${l} ${series.map((s) => `${s.label} ${s.data[i]}`).join(', ')}`).join('; ')}`;
  return (
    <Panel title={title}>
      {labels.length === 0 ? <Empty text="No data for this filter." /> : (
        <div className="bimtl-chart"><Bar role="img" aria-label={summary} data={{ labels, datasets: series.map((s) => ({ label: s.label, data: s.data, backgroundColor: s.color })) }} options={options(stacked, max)} /></div>
      )}
    </Panel>
  );
}

const COLUMNS = [
  ['projects', 'Projects'], ['assigned', 'Assigned'], ['completed', 'Completed'], ['pending', 'Pending'], ['overdue', 'Overdue'], ['modellingPct', 'Modelling %'],
  ['avgPrepDays', 'Avg prep (days)'], ['revisions', 'Revisions'], ['unresolvedIssues', 'Open issues'], ['onTime', 'On time'], ['delayed', 'Delayed'],
];

function PerfTable({ title, rows, nameOf, sub }) {
  return (
    <Panel title={title} sub={sub}>
      {rows.length === 0 ? <Empty text="No data for this filter." /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data fu-stack">
            <thead><tr><th>Name</th>{COLUMNS.map(([, l]) => <th key={l}>{l}</th>)}<th>Completion</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={nameOf(r)}><td data-label="Name">{nameOf(r)}</td>{COLUMNS.map(([k, l]) => <td key={k} data-label={l}>{k === 'modellingPct' ? `${r[k]}%` : r[k]}</td>)}<td data-label="Completion" style={{ minWidth: 120 }}><Progress value={r.completionPct} late={r.overdue > 0 && r.completionPct < 50} /></td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export default function PerformanceTab({ filters }) {
  const f = cleanFilters(filters);
  const q = useQuery({ queryKey: ['bim', 'performance', filters], queryFn: () => bimApi.performance(f) });
  if (q.isLoading) return <p role="status">Loading…</p>;
  const d = q.data;
  if (!d) return <ErrorLine error={q.error} />;
  const emp = d.employees;
  const names = emp.map((e) => e.employee.name);
  const t = d.totals;
  const exportRows = () => exportXlsx(emp.map((e) => ({ employee: e.employee.name, projects: e.projects, assigned: e.assigned, completed: e.completed, pending: e.pending, overdue: e.overdue, modellingPct: e.modellingPct, avgPrepDays: e.avgPrepDays, revisions: e.revisions, openIssues: e.unresolvedIssues, onTime: e.onTime, delayed: e.delayed })), 'bim-performance', { sheet: 'Performance' });
  return (
    <>
      <div className="kpi-grid cols-5">
        <KpiCard label="Projects handled" value={t.projects} />
        <KpiCard label="Tasks assigned" value={t.assigned} />
        <KpiCard label="Tasks completed" value={t.completed} accent="forest" />
        <KpiCard label="Pending tasks" value={t.pending} accent="amber" />
        <KpiCard label="Overdue tasks" value={t.overdue} accent="rust" />
        <KpiDropGrid inline cards={[
          {
            key: 'modelling', label: 'Modelling completion', value: `${t.modellingPct}%`, empty: 'No data for this filter',
            rows: d.byProject.map((p, i) => ({ key: i, what: `${p.name} · ${p.modellingPct}%` })),
          },
          {
            key: 'prep', label: 'Avg model preparation (days)', value: t.avgPrepDays, empty: 'No submissions yet',
            rows: emp.filter((e) => e.avgPrepDays).map((e, i) => ({ key: i, what: `${e.employee.name} · ${e.avgPrepDays} days` })),
          },
        ]} />
        <KpiCard label="Revisions" value={t.revisions} />
        <KpiCard label="Unresolved coordination issues" value={t.unresolvedIssues} accent="rust" />
        <KpiCard label="On time / delayed" value={`${t.onTime} / ${t.delayed}`} />
      </div>
      <div className="bimtl-row" style={{ marginBottom: 12 }}>
        <button type="button" className="approve-btn" disabled={!emp.length} onClick={exportRows}>Export Excel</button>
        <button type="button" className="approve-btn" onClick={() => bimApi.report('performance', f).catch((e) => toast.error('Export failed', { description: e.message }))}>Export PDF</button>
      </div>
      <div className="bimtl-charts">
        <Chart title="Tasks by employee" labels={names} series={[{ label: 'Assigned', data: emp.map((e) => e.assigned), color: CHART_COLORS.blue }, { label: 'Completed', data: emp.map((e) => e.completed), color: CHART_COLORS.green }, { label: 'Overdue', data: emp.map((e) => e.overdue), color: CHART_COLORS.red }]} />
        <Chart title="On-time versus delayed submissions" labels={names} stacked series={[{ label: 'On time', data: emp.map((e) => e.onTime), color: CHART_COLORS.green }, { label: 'Delayed', data: emp.map((e) => e.delayed), color: CHART_COLORS.orange }]} />
        <Chart title="Modelling completion % by project" labels={d.byProject.map((p) => p.name)} max={100} series={[{ label: 'Modelling %', data: d.byProject.map((p) => p.modellingPct), color: CHART_COLORS.blue }]} />
        <Chart title="Revisions and open coordination issues by branch" labels={d.byBranch.map((p) => p.name)} series={[{ label: 'Revisions', data: d.byBranch.map((p) => p.revisions), color: CHART_COLORS.orange }, { label: 'Open issues', data: d.byBranch.map((p) => p.unresolvedIssues), color: CHART_COLORS.red }]} />
      </div>
      <PerfTable title="Employee-wise performance" sub="Individual workload and delivery" rows={emp} nameOf={(r) => r.employee.name} />
      <PerfTable title="Team-wise performance by branch" rows={d.byBranch} nameOf={(r) => r.name} />
      <PerfTable title="Team-wise performance by project" rows={d.byProject} nameOf={(r) => r.name} />
    </>
  );
}
