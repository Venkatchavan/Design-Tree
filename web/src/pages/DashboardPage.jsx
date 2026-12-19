import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Title,
  Tooltip,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { projectsApi } from '../lib/api.js';
import { spocApi } from '../lib/spocApi.js';
import { projectsByStageChart } from '../lib/projectsByStage.js';
import Panel from '../components/Panel.jsx';
import KpiCard from '../components/KpiCard.jsx';
import DataTable from '../components/DataTable.jsx';
import StatusPill, { statusTone } from '../components/StatusPill.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { principalLeadNames } from '../lib/projectRoster.js';
import { filterProjects } from '../lib/projectSearch.js';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

// Only Admin may create projects. Directors are read-only (also enforced
// server-side: denyRoles blocks FD/WD/ED on project writes).
const CREATOR_ROLES = new Set(['admin_billing']);

const STATUS_KPIS = [
  // Active covers GFC-issued projects too (still running; the server's Active filter matches both).
  { key: 'Active', label: 'Active', accent: 'forest', match: ['Active', 'GFC Issued'] },
  { key: 'GFC Issued', label: 'GFC issued', accent: 'blueprint' },
  { key: 'On Hold', label: 'On hold', accent: 'amber' },
  { key: 'Completed', label: 'Completed', accent: 'violet' },
];
const EMPTY_STAGE_COUNTS = [];
const EMPTY_BRANCH_STAGE_COUNTS = {};

export default function DashboardPage({ bootstrap }) {
  const navigate = useNavigate();
  const roleKey = bootstrap?.role?.key;
  const [search, setSearch] = useState('');
  const [branch, setBranch] = useState('');
  const [openBranch, setOpenBranch] = useState('');
  // 19 Dec 2026 (S18): only technical directors get the branch project list.
  const isTd = roleKey === 'technical_director';
  const [service, setService] = useState('');
  const [status, setStatus] = useState('');
  const [coordOpenKpi, setCoordOpenKpi] = useState('');
  const [coordSearch, setCoordSearch] = useState('');

  const isCoordinator = roleKey === 'coordinator';
  const allocQ = useQuery({
    queryKey: ['spoc-allocations'],
    queryFn: () => spocApi.allocationsMine(),
    enabled: isCoordinator,
  });
  const allowedIds = useMemo(() => {
    if (!isCoordinator || allocQ.isLoading) return null;
    const items = allocQ.data?.items ?? [];
    return new Set(items.map((a) => String(a.project?._id ?? a.project ?? '')));
  }, [isCoordinator, allocQ.isLoading, allocQ.data]);

  const statsQuery = useQuery({ queryKey: ['projects-stats'], queryFn: projectsApi.stats, refetchInterval: 10000 });
  const summaryQuery = useQuery({
    queryKey: ['projects-summary', { search, branch, service }],
    queryFn: () => projectsApi.summary({ search, branch, service }),
    refetchInterval: 10000,
  });
  const branchProjectsQuery = useQuery({
    queryKey: ['branch-projects', openBranch],
    queryFn: () => projectsApi.summary({ branch: openBranch }),
    enabled: isTd && !!openBranch,
  });
  const filtersQuery = useQuery({ queryKey: ['projects-filters'], queryFn: projectsApi.filters });
  const listQuery = useQuery({
    queryKey: ['projects', { search, branch, service, status }],
    queryFn: () => projectsApi.list({ search, branch, service, status }),
    refetchInterval: 10000,
  });

  const stats = statsQuery.data;
  const counts = stats?.counts ?? {};
  const branches = stats?.branches ?? [];
  const byStage = stats?.byStage ?? EMPTY_STAGE_COUNTS;
  const byBranchStage = stats?.byBranchStage ?? EMPTY_BRANCH_STAGE_COUNTS;
  const services = stats?.services ?? [];
  const totals = stats?.totals ?? {};
  const filters = filtersQuery.data;

  const active = counts.active ?? 0;
  const branchCount = totals.branches ?? branches.length ?? 0;

  const stageChart = useMemo(
    () => projectsByStageChart(byStage, byBranchStage, branch),
    [byStage, byBranchStage, branch],
  );

  const items = (listQuery.data?.items ?? []).filter((p) => {
    if (!isCoordinator) return true;
    if (allocQ.isLoading) return false;
    return allowedIds ? allowedIds.has(String(p._id ?? p.id ?? '')) : true;
  });
  const total = listQuery.data?.total ?? items.length;

  const newProjectPath = bootstrap?.views?.['new-project']?.path ?? '/projects/new';
  const canCreate = CREATOR_ROLES.has(roleKey);

  if (isCoordinator) {
    const coordItems = items;
    const summaryItems = summaryQuery.data?.items ?? coordItems;
    const coordTotal = coordItems.length;
    const coordCompleted = coordItems.filter((p) => String(p.status ?? '').toLowerCase() === 'completed').length;
    const coordOnHold = coordItems.filter((p) => String(p.status ?? '').toLowerCase() === 'on hold').length;
    const projectGroups = [
      { key: 'all', label: 'My projects', accent: 'forest', projects: summaryItems },
      { key: 'completed', label: 'Completed', accent: 'violet', projects: summaryItems.filter((p) => String(p.status ?? '').toLowerCase() === 'completed') },
      { key: 'onHold', label: 'On hold', accent: 'amber', projects: summaryItems.filter((p) => String(p.status ?? '').toLowerCase() === 'on hold') },
    ];
    const branchName = coordItems.length > 0 ? (coordItems[0].branch ?? 'Bengaluru') : 'Bengaluru';
    const branchAvg = coordItems.length > 0 ? Math.round(coordItems.reduce((s, p) => s + Number(p.completion ?? 0), 0) / coordItems.length) : 57;
    return (
      <>
        <div className="page-head">
          <div className="page-title">Dashboard</div>
          <div className="page-sub">Your allotted projects</div>
        </div>
        <div className="page-sub" style={{ fontSize: 13, marginBottom: 6 }}><b>Projects</b> · {coordTotal} projects allotted to you</div>
        <div className="kpi-grid cols-3">
          {projectGroups.map((group) => (
            <KpiCard
              key={group.key}
              label={group.label}
              value={group.projects.length}
              accent={group.accent}
              open={coordOpenKpi === group.key}
              onClick={() => setCoordOpenKpi((current) => current === group.key ? '' : group.key)}
            >
              {group.projects.length ? group.projects.map((project) => (
                <div
                  key={project._id ?? project.id}
                  className="kpi-drop-row"
                  role="button"
                  tabIndex={0}
                  onClick={(event) => {
                    event.stopPropagation();
                    navigate(`/projects/${project._id ?? project.id}`);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.stopPropagation();
                      navigate(`/projects/${project._id ?? project.id}`);
                    }
                  }}
                >
                  <span>{project.name ?? 'Unnamed project'}</span>
                  <b>{project.code ?? ''}</b>
                </div>
              )) : <div className="kpi-drop-row">No projects</div>}
            </KpiCard>
          ))}
        </div>
        <Panel title="Completion progress by branch" sub={coordTotal > 0 ? `Your allotted projects only — ${branchName || 'Bengaluru'}` : 'Your allotted projects'}>
          {coordTotal > 0 ? (
            <>
              <div style={{ fontSize: 13.5, marginBottom: 6 }}><b>{branchName || 'Bengaluru'}</b> — {branchName === 'Bengaluru' ? 'HQ' : 'Branch'}</div>
              <div style={{ fontSize: 13, marginBottom: 4 }}><b>{coordTotal}</b> projects · <b>{branchAvg}%</b> avg complete</div>
            </>
          ) : <EmptyState text="No allotted projects to show progress." />}
        </Panel>
        <Panel
          title="Projects"
          sub={coordSearch.trim() ? `${filterProjects(coordItems, coordSearch).length} of ${coordTotal} allotted project(s)` : `${coordTotal} allotted project(s)`}
          search={{ value: coordSearch, onChange: setCoordSearch }}
        >
          <DataTable
            columns={[
              { key: 'name', label: 'Project', render: (p) => <><b>{p.name ?? '—'}</b><br/><span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{p.code ?? ''}</span></> },
              { key: 'branch', label: 'Branch', render: (p) => p.branch ?? '—' },
              { key: 'client', label: 'Client', render: (p) => p.client ?? p.branch ?? '—' },
              { key: 'status', label: 'Status', render: (p) => <StatusPill status={p.status}>{String(p.status ?? '—')}</StatusPill> },
              { key: 'completion', label: 'Completion', render: (p) => p.completion != null ? `${p.completion}%` : '—' },
              { key: 'stage', label: 'Current stage', render: (p) => p.currentStage ?? '—' },
            ]}
            rows={filterProjects(coordItems, coordSearch)}
            emptyText={coordSearch.trim() ? 'No allotted projects match your search.' : 'No allotted projects yet.'}
            onRowClick={(r) => navigate(`/projects/${r._id}`)}
          />
        </Panel>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div className="page-title">Dashboard</div>
        <div className="page-sub">
          {statsQuery.isLoading
            ? 'Loading live project data…'
            : `${active} active engagements across ${branchCount} branches`}
        </div>
      </div>

      {statsQuery.isError && (
        <div className="login-error" role="alert" style={{ display: 'block' }}>
          {statsQuery.error.message}
        </div>
      )}

      <div className="kpi-grid cols-4">
        {STATUS_KPIS.map((k) => (
          <KpiCard
            key={k.key}
            label={k.label}
            value={(summaryQuery.data?.items ?? []).filter(p => (k.match ?? [k.key]).includes(p.status)).length}
            accent={k.accent}
            open={status === k.key}
            onClick={() => setStatus((s) => (s === k.key ? '' : k.key))}
          >
            {summaryQuery.isLoading ? <div className="kpi-drop-row">Loading projects…</div>
              : summaryQuery.isError ? <div className="kpi-drop-row" role="alert">{summaryQuery.error.message}</div>
              : (summaryQuery.data?.items ?? []).filter(p => (k.match ?? [k.key]).includes(p.status)).length === 0
                ? <div className="kpi-drop-row">No projects</div>
                : summaryQuery.data.items.filter(p => (k.match ?? [k.key]).includes(p.status)).map(p =>
                  <button key={p._id} type="button" className="kpi-drop-row approve-btn" style={{ width: '100%', textAlign: 'left' }}
                    onClick={event => { event.stopPropagation(); navigate(`/projects/${p._id}`); }}>
                    <span>{p.name}</span><b>{p.code}</b>
                  </button>)}
          </KpiCard>
        ))}
      </div>



      <Panel title="Branches">
        {branches.length === 0 ? (
          <EmptyState text={statsQuery.isLoading ? 'Loading…' : 'No branch data yet.'} />
        ) : (
          <div className="branch-row">
            {branches.map((b) => (
              <div
                key={b.branch}
                className={`branch-card${branch === b.branch ? ' selected' : ''}`}
                onClick={() => setBranch((cur) => (cur === b.branch ? '' : b.branch))}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    setBranch((cur) => (cur === b.branch ? '' : b.branch));
                  }
                }}
              >
                <div className="branch-head">
                  <span className="branch-name">{b.branch}</span>
                  {isTd && (
                    <button
                      type="button"
                      className="approve-btn"
                      aria-label={`${openBranch === b.branch ? 'Hide' : 'Show'} ${b.branch} projects`}
                      aria-expanded={openBranch === b.branch}
                      onClick={(e) => { e.stopPropagation(); setOpenBranch((cur) => (cur === b.branch ? '' : b.branch)); }}
                      onKeyDown={(e) => e.stopPropagation()}
                    >{openBranch === b.branch ? '▴' : '▾'}</button>
                  )}
                </div>
                <div className="branch-stats">
                  <div>
                    <span className="branch-stat-value">{b.projects ?? 0}</span>
                    <span className="branch-stat-label">Projects</span>
                  </div>
                </div>
                {isTd && openBranch === b.branch && (
                  <div className="kpi-drop-list" style={{ maxHeight: 220, overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
                    {branchProjectsQuery.isLoading ? <div className="kpi-drop-row">Loading projects…</div>
                      : (branchProjectsQuery.data?.items ?? []).length === 0 ? <div className="kpi-drop-row">No projects</div>
                        : branchProjectsQuery.data.items.map((p) => (
                          <button key={p._id} type="button" className="kpi-drop-row approve-btn" style={{ width: '100%', textAlign: 'left' }}
                            onClick={() => navigate(`/projects/${p._id}`)}>
                            <span>{p.name}</span><b>{p.code}</b>
                          </button>
                        ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Projects by stage">
        {stageChart.labels.length === 0 ? (
          <EmptyState text="No stage data yet." />
        ) : (
          <div className="chart-wrap">
            <Bar
              data={stageChart}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
              }}
            />
          </div>
        )}
      </Panel>

      {roleKey !== 'hr' && (
      <Panel title={`Projects (${total})`} search={{ value: search, onChange: setSearch, label: 'Search projects' }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
          <select className="filter-select" value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="">All branches</option>
            {(filters?.branches ?? branches.map((b) => b.branch)).map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select className="filter-select" value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">All services</option>
            {(filters?.services ?? services.map((s) => s.service)).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          {status && (
            <button type="button" className="approve-btn" onClick={() => setStatus('')}>
              Clear status: {status} ✕
            </button>
          )}
          {canCreate && (
            <button type="button" className="btn-primary" onClick={() => navigate(newProjectPath)}>
              New project
            </button>
          )}
        </div>
        {listQuery.isLoading ? (
          <EmptyState text="Loading…" />
        ) : listQuery.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>
            {listQuery.error.message}
          </div>
        ) : (
          <DataTable
            columns={[
              {
                key: 'name',
                label: 'Project',
                render: (r) => (
                  <>
                    <div className="proj-name">{r.name ?? '—'}</div>
                    <div className="proj-code">{r.code ?? ''}</div>
                  </>
                ),
              },
              { key: 'branch', label: 'Branch' },
              { key: 'clientName', label: 'Client' },
              {
                key: 'teamLeads',
                label: 'Team leads',
                render: (r) => principalLeadNames(r.principalTeamLeads).join(', ') || '—',
              },
              {
                key: 'status',
                label: 'Status',
                render: (r) => (
                  <StatusPill tone={statusTone(r.status)}>{r.status ?? '—'}</StatusPill>
                ),
              },
              {
                key: 'completion',
                label: 'Completion',
                render: (r) => (r.completion != null ? `${r.completion}%` : '—'),
              },
              { key: 'currentStage', label: 'Stage' },
            ]}
            rows={items}
            emptyText="No projects match these filters."
            onRowClick={(r) => navigate(`/projects/${r._id}`)}
          />
        )}
      </Panel>
      )}
    </>
  );
}
