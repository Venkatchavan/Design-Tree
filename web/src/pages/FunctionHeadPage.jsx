import { CoordinationPanel } from '../components/ProjectUpdates.jsx';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { employeesApi, projectsApi, request, toQuery, workEntriesApi } from '../lib/api.js';
import { areaApi, bimApi, boqApi, discApi, peerApi, visitsApi, weeklyReportApi } from '../lib/functionsApi.js';
import Panel from '../components/Panel.jsx';
import KpiCard from '../components/KpiCard.jsx';
import KpiDropGrid, { projectDropRows } from '../components/KpiDropGrid.jsx';
import Tabs from '../components/Tabs.jsx';
import DataTable from '../components/DataTable.jsx';
import StatusPill from '../components/StatusPill.jsx';
import EmptyState from '../components/EmptyState.jsx';
import DtPeerReview from '../components/DtPeerReview.jsx';
import HeadForwarded from '../components/qaqc/HeadForwarded.jsx';

const arr = (v) => (Array.isArray(v) ? v : (v?.items ?? []));
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString() : '—');
const weekKey = (d) => {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return 'Undated';
  const monday = new Date(dt);
  const day = (dt.getDay() + 6) % 7;
  monday.setDate(dt.getDate() - day);
  return `Week of ${monday.toLocaleDateString()}`;
};

const HEAD_TABS = [
  { key: 'qaqc-specs', label: 'QA/QC' },
  { key: 'bim-head', label: 'BIM' },
  { key: 'gbs-head', label: 'GBS' },
  { key: 'peer-review-head', label: 'Peer review' },
  { key: 'qs-head', label: 'QS' },
];

function fmtShortDate(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const mon = d.toLocaleString('en-GB', { month: 'short' });
  return `${day}-${mon}-${String(d.getFullYear()).slice(2)}`;
}

function weekLabelOf(r) {
  if (r.weekLabel) return r.weekLabel;
  const a = r.weekStart ? new Date(r.weekStart) : null;
  const b = r.weekEnd ? new Date(r.weekEnd) : null;
  if (a && !Number.isNaN(a) && b && !Number.isNaN(b)) {
    const mon = a.toLocaleString('en-GB', { month: 'short' });
    return `${mon} ${a.getDate()}-${b.getDate()}`;
  }
  return a && !Number.isNaN(a) ? fmtShortDate(a) : '—';
}

// Weekly report rows with visit counts derived from site visits
// (project + week window). Shared by the workspace panel and the QA/QC view.
function weeklyReportRows(reports, visits, projectName) {
  return reports.map((r) => {
    const pid = String(r.project?._id ?? r.project ?? '');
    const start = r.weekStart ? new Date(r.weekStart) : null;
    const end = r.weekEnd ? new Date(r.weekEnd) : null;
    const count = visits.filter((v) => {
      if (String(v.project?._id ?? v.project ?? '') !== pid) return false;
      const d = new Date(v.visitDate ?? v.date ?? v.createdAt);
      if (Number.isNaN(d.getTime())) return false;
      if (start && !Number.isNaN(start) && d < start) return false;
      if (end && !Number.isNaN(end) && d > end) return false;
      return true;
    }).length;
    return {
      id: String(r._id ?? r.id),
      week: weekLabelOf(r),
      project: r.project?.name ?? projectName(r.project),
      visits: count,
      status: r.status ?? 'Submitted',
      submitted: r.submittedAt ?? r.createdAt,
      approved: r.approvedAt,
    };
  });
}

function useTeamLog(projectIds, serviceLabel, enabled) {
  return useQuery({
    queryKey: ['function-team-log', serviceLabel, (projectIds ?? []).join(',')],
    queryFn: () => workEntriesApi.list({}),
    enabled: enabled && (projectIds ?? []).length > 0,
    retry: false,
    select: (data) =>
      arr(data).filter((e) => {
        const pid = e.project?._id ?? e.project;
        return (projectIds ?? []).includes(String(pid));
      }),
  });
}

// Dropdown card listing exactly the records its number counts.
function listCard(key, label, accent, list, what, projectOf = (x) => x.project) {
  return {
    key, label, accent, value: list.length, empty: 'Nothing to show',
    rows: list.map((x, i) => {
      const p = projectOf(x);
      return { key: i, pid: p?._id ?? '', project: p?._id ? p : undefined, what: what(x) };
    }),
  };
}
const fullName = (e) => (e ? `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() : '');
const visitText = (v) => `${fmtDate(v.visitDate ?? v.date ?? v.createdAt)} · ${v.status ?? 'No status'}`;
const discText = (d) => d.title ?? d.description ?? 'Discrepancy';
const orderText = (b) => b.title ?? b.subject ?? 'Work order';
const logText = (e) => [e.taskActivity ?? e.task ?? e.title ?? e.description ?? e.category ?? 'Entry', fullName(e.employee), fmtDate(e.date ?? e.createdAt)].filter(Boolean).join(' · ');
const reviewText = (p) => p.title ?? p.subject ?? p.submission ?? 'Peer review';
const commentText = (c) => c.text ?? c.comment ?? c.remark ?? c.review;
const areaText = (a) => `Area settlement · ${a.status ?? a.reviewStatus ?? '—'}`;
const boqText = (b) => [b.itemNo, b.description].filter(Boolean).join(' · ') || 'BOQ item';
const leaveText = (l) => `${fullName(l.employee) || 'Employee'} · ${fmtDate(l.from ?? l.startDate)} → ${fmtDate(l.to ?? l.endDate)}`;

export default function FunctionHeadPage({ bootstrap, user, viewKey }) {
  void user;
  const role = bootstrap?.role?.key ?? '';
  const isDirector = new Set(['founding_director', 'working_director', 'executive_director', 'associate_director', 'technical_director', 'assoc_technical_director']).has(role);
  const qc = useQueryClient();
  // viewKey selects the function; fall back to local tabs when absent/unknown.
  const known = HEAD_TABS.some((t) => t.key === viewKey);
  const [localKey, setLocalKey] = useState('qaqc-specs');
  const active = known ? viewKey : localKey;

  const [qsLeaveFilter, setQsLeaveFilter] = useState('');

  const projects = useQuery({
    queryKey: ['projects-function-head'],
    queryFn: () => projectsApi.list({}),
  });
  const projectRows = arr(projects.data);
  const projectName = (id) =>
    projectRows.find((p) => String(p._id) === String(id))?.name ?? '—';
  // A record's project, whether the API sent it populated or as an id.
  const projectOf = (x) => (x.project?._id ? x.project : projectRows.find((p) => String(p._id) === String(x.project)));
  // Projects for KPI dropdowns, picked by id from the loaded list.
  const projectsById = (ids) => {
    const want = new Set([...ids].map(String).filter(Boolean));
    return projectRows.filter((p) => want.has(String(p._id)));
  };

  const visits = useQuery({
    queryKey: ['function-visits'],
    queryFn: () => visitsApi.list({}),
    enabled: active === 'qaqc-specs',
  });
  const discs = useQuery({
    queryKey: ['function-discs'],
    queryFn: () => discApi.list({}),
    enabled: active === 'qaqc-specs',
  });
  const bimOrders = useQuery({
    queryKey: ['function-bim'],
    queryFn: () => bimApi.list({}),
    enabled: active === 'bim-head',
  });
  const peers = useQuery({
    queryKey: ['function-peers'],
    queryFn: () => peerApi.list({}),
    enabled: active === 'peer-review-head',
  });
  const areas = useQuery({
    queryKey: ['function-areas'],
    queryFn: () => areaApi.list({}),
    enabled: active === 'qs-head',
    retry: false,
  });
  const boq = useQuery({
    queryKey: ['function-boq'],
    queryFn: () => boqApi.list({}),
    enabled: false,
    retry: false,
  });
  const employees = useQuery({
    queryKey: ['function-employees'],
    queryFn: () => employeesApi.list({}),
    enabled: active === 'qs-head',
    retry: false,
  });
  const qsLeave = useQuery({
    queryKey: ['function-qs-leave', qsLeaveFilter],
    queryFn: () =>
      request(`/api/leave-travel/leave${toQuery({ status: qsLeaveFilter || undefined })}`),
    enabled: active === 'qs-head',
    retry: false,
  });
  const weeklyQ = useQuery({
    queryKey: ['function-weekly-reports'],
    queryFn: () => weeklyReportApi.list({}),
    enabled: active === 'qaqc-specs',
    retry: false,
  });

  const activeProjects = useMemo(
    () => projectRows.filter((p) => String(p.status ?? '').toLowerCase() !== 'completed'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projects.data],
  );
  const gbsTargets = useMemo(() => activeProjects.slice(0, 10), [activeProjects]);
  const gbs = useQuery({
    queryKey: ['function-gbs', gbsTargets.map((p) => p._id).join(',')],
    queryFn: async () => {
      const out = await Promise.allSettled(
        gbsTargets.map((p) =>
          request(`/api/functions/gbs-cert${toQuery({ project: p._id })}`).then((d) => ({
            projectId: p._id,
            project: p.name,
            data: d,
          })),
        ),
      );
      return out.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    },
    enabled: active === 'gbs-head' && gbsTargets.length > 0,
    retry: false,
  });

  const bimScopeIds = useMemo(
    () =>
      projectRows
        .filter((p) =>
          (p.scope ?? []).some((s) => String(s.service ?? '').toLowerCase().includes('bim')),
        )
        .map((p) => String(p._id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projects.data],
  );
  const bimLog = useTeamLog(bimScopeIds, 'bim', active === 'bim-head');
  const gbsLog = useTeamLog(
    gbsTargets.map((p) => String(p._id)),
    'gbs',
    active === 'gbs-head',
  );
  const qsScopeIds = useMemo(
    () =>
      projectRows
        .filter((p) =>
          (p.scope ?? []).some((s) =>
            ['qs', 'quantity', 'estimation'].some((k) =>
              String(s.service ?? '').toLowerCase().includes(k),
            ),
          ),
        )
        .map((p) => String(p._id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projects.data],
  );
  const qsLog = useTeamLog(qsScopeIds.length > 0 ? qsScopeIds : activeProjects.map((p) => String(p._id)), 'qs', active === 'qs-head');

  const approveVisit = useMutation({
    mutationFn: ({ id, status }) =>
      request(`/api/functions/site-visits/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['function-visits'] }),
  });
  const approveWeekly = useMutation({
    mutationFn: ({ id, status }) => weeklyReportApi.approve(id, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['function-weekly-reports'] }),
  });
  const approvePeer = useMutation({
    mutationFn: ({ id, body }) => peerApi.setFinal(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['function-peers'] }),
  });
  const reviewArea = useMutation({
    mutationFn: ({ id, body }) => areaApi.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['function-areas'] }),
  });
  const reviewBoq = useMutation({
    mutationFn: ({ id, body }) => boqApi.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['function-boq'] }),
  });

  const visitRows = arr(visits.data);
  const discRows = arr(discs.data);
  const peerRows = arr(peers.data);
  const areaRows = arr(areas.data);
  const boqRows = arr(boq.data);
  const bimRows = arr(bimOrders.data);
  const empRows = arr(employees.data);
  const leaveRows = arr(qsLeave.data);

  const visitsByProject = useMemo(() => {
    const groups = {};
    for (const v of visitRows) {
      const key = v.project?.name ?? projectName(v.project) ?? 'Unassigned';
      (groups[key] ??= []).push(v);
    }
    return Object.entries(groups).map(([name, items]) => ({
      name,
      visits: items.length,
      open: items.filter((x) => !['approved', 'completed', 'closed'].includes(String(x.status ?? '').toLowerCase())).length,
    }));
  }, [visits.data, projects.data]);

  const visitsByWeek = useMemo(() => {
    const groups = {};
    for (const v of visitRows) {
      const k = weekKey(v.visitDate ?? v.date ?? v.createdAt);
      (groups[k] ??= []).push(v);
    }
    return Object.entries(groups).sort((a, b) => (a[0] > b[0] ? 1 : -1));
  }, [visits.data]);

  const openPeerComments = peerRows.flatMap((p) =>
    (Array.isArray(p.comments) ? p.comments : [])
      .filter((c) => ['open', 'pending', 'unresolved'].includes(String(c.status ?? 'open').toLowerCase()))
      .map((c) => ({ ...c, reviewId: p._id ?? p.id, review: p.title ?? p.subject ?? '—' })),
  );

  const qsEmpIds = useMemo(() => {
    const ids = new Set();
    for (const e of empRows) {
      if (String(e.department ?? '').toLowerCase().includes('qs')) {
        ids.add(String(e._id ?? e.id));
      }
    }
    return ids;
  }, [employees.data]);
  const qsLeaveRows = leaveRows.filter((l) =>
    qsEmpIds.has(String(l.employee?._id ?? l.employee ?? l.employeeId ?? '')),
  );

  const actionError =
    approveVisit.error?.message ??
    approvePeer.error?.message ??
    reviewArea.error?.message ??
    reviewBoq.error?.message;

  if (isDirector && active === 'qaqc-specs') {
    return (
      <div id={`view-${active}`}><CoordinationPanel service={({'qaqc-specs':'QA/QC','bim-head':'BIM','gbs-head':'GBS','peer-review-head':'Peer Review','qs-head':'QS'})[active]}/>
        <DirectorQaqcView
          visits={arr(visits.data)}
          discs={arr(discs.data)}
          projects={projectRows}
          loading={visits.isLoading || discs.isLoading}
          loadError={visits.error?.message ?? discs.error?.message}
        />
      </div>
    );
  }

  if (isDirector && active === 'bim-head') {
    return (
      <div id={`view-${active}`}><CoordinationPanel service={({'qaqc-specs':'QA/QC','bim-head':'BIM','gbs-head':'GBS','peer-review-head':'Peer Review','qs-head':'QS'})[active]}/>
        <DirectorBimView
          orders={bimRows}
          teamLog={bimLog.data ?? []}
          projectOf={projectOf}
          scope={projectsById(bimScopeIds)}
          loading={bimOrders.isLoading}
          loadError={bimOrders.error?.message ?? bimLog.error?.message}
        />
      </div>
    );
  }

  if (isDirector && active === 'gbs-head') {
    return (
      <div id={`view-${active}`}><CoordinationPanel service={({'qaqc-specs':'QA/QC','bim-head':'BIM','gbs-head':'GBS','peer-review-head':'Peer Review','qs-head':'QS'})[active]}/>
        <DirectorGbsView
          items={gbs.data ?? []}
          teamLog={gbsLog.data ?? []}
          projectOf={projectOf}
          loading={gbs.isLoading}
          loadError={gbs.error?.message}
        />
      </div>
    );
  }

  if (isDirector && active === 'peer-review-head') {
    return (
      <div id={`view-${active}`}>
        <PeerReviewTabs canSeeDt={!!bootstrap?.capabilities?.dtPeerReview?.read} dtOnly={DT_ONLY_ROLES.has(role)} overview={<><CoordinationPanel service="Peer Review"/>
          <DirectorPeerView
            reviews={peerRows}
            openComments={openPeerComments}
            projectOf={projectOf}
          /></>} />
      </div>
    );
  }

  if (isDirector && active === 'qs-head') {
    return (
      <div id={`view-${active}`}><CoordinationPanel service={({'qaqc-specs':'QA/QC','bim-head':'BIM','gbs-head':'GBS','peer-review-head':'Peer Review','qs-head':'QS'})[active]}/>
        <DirectorQsView
          teamLog={qsLog.data ?? []}
          projectOf={projectOf}
          areas={areaRows}
          leaves={qsLeaveRows}
          loading={areas.isLoading || qsLeave.isLoading}
          loadError={areas.error?.message}
        />
      </div>
    );
  }

  return (
    <div id={`view-${active}`}><CoordinationPanel service={({'qaqc-specs':'QA/QC','bim-head':'BIM','gbs-head':'GBS','peer-review-head':'Peer Review','qs-head':'QS'})[active]}/>
      <div className="page-head">
        <div className="page-title">Function Head Dashboard</div>
        <div className="page-sub">
          Headline figures and review panels for QA/QC, BIM, GBS, peer review and QS.
        </div>
      </div>

      {!known && (
        <Tabs tabs={HEAD_TABS} active={localKey} onChange={setLocalKey} />
      )}

      {actionError && (
        <div className="login-error" role="alert" style={{ display: 'block' }}>
          {actionError}
        </div>
      )}

      {active === 'qaqc-specs' && (
        <>
          {role === 'qaqc_head' && <HeadForwarded />}
          <KpiDropGrid cards={[
            listCard('visits', 'Site visits', 'blueprint', visitRows, visitText, projectOf),
            listCard('disc', 'Open discrepancies', 'rust', discRows.filter((d) => !['closed', 'resolved', 'completed'].includes(String(d.status ?? '').toLowerCase())), discText, projectOf),
            { key: 'visited', label: 'Projects visited', value: visitsByProject.length, accent: 'forest',
              rows: projectDropRows(projectsById(visitRows.map((v) => v.project?._id ?? v.project))) },
            listCard('pending', 'Pending visit approval', 'amber', visitRows.filter((v) => ['pending', 'submitted', 'open'].includes(String(v.status ?? '').toLowerCase())), visitText, projectOf),
          ]} />
          <Panel title="Project-wise visit summary">
            <DataTable
              columns={[
                { key: 'name', label: 'Project' },
                { key: 'visits', label: 'Visits' },
                { key: 'open', label: 'Awaiting approval / open' },
              ]}
              rows={visitsByProject}
              emptyText="No site visits yet."
            />
          </Panel>
          {visitsByWeek.map(([week, items]) => (
            <Panel key={week} title={week}>
              <DataTable
                columns={[
                  { key: 'project', label: 'Project', render: (r) => r.project?.name ?? projectName(r.project) },
                  { key: 'date', label: 'Date', render: (r) => fmtDate(r.visitDate ?? r.date ?? r.createdAt) },
                  { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
                  {
                    key: 'approve',
                    label: 'Approve',
                    render: (r) => (
                      <button
                        type="button"
                        className="approve-btn"
                        disabled={approveVisit.isPending}
                        onClick={() => approveVisit.mutate({ id: r._id ?? r.id, status: 'Approved' })}
                      >
                        Approve
                      </button>
                    ),
                  },
                ]}
                rows={items}
                emptyText="No visits this week."
              />
            </Panel>
          ))}
          <Panel title="Recent visits">
            <DataTable
              columns={[
                { key: 'project', label: 'Project', render: (r) => r.project?.name ?? projectName(r.project) },
                { key: 'date', label: 'Date', render: (r) => fmtDate(r.visitDate ?? r.date ?? r.createdAt) },
                { key: 'notes', label: 'Notes', render: (r) => r.notes ?? r.remarks ?? '—' },
                { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
              ]}
              rows={visitRows.slice(0, 20)}
              emptyText="No site visits yet."
            />
          </Panel>
          <Panel title="Weekly reports" sub="Submitted by the QA/QC team for approval">
            {weeklyQ.isLoading ? <EmptyState text="Loading…" /> : weeklyQ.isError ? (
              <div className="login-error" role="alert" style={{ display: 'block' }}>{weeklyQ.error.message}</div>
            ) : (
              <DataTable
                columns={[
                  { key: 'week', label: 'Week' },
                  { key: 'project', label: 'Project' },
                  { key: 'visits', label: 'Visits' },
                  { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
                  { key: 'submitted', label: 'Submitted', render: (r) => fmtShortDate(r.submitted) },
                  { key: 'approved', label: 'Approved', render: (r) => fmtShortDate(r.approved) },
                  {
                    key: 'action', label: '', render: (r) => (r.status === 'Submitted' && role === 'qaqc_head' ? (
                      <button type="button" className="approve-btn" disabled={approveWeekly.isPending} onClick={() => approveWeekly.mutate({ id: r.id, status: 'Approved' })}>Approve</button>
                    ) : '—'),
                  },
                ]}
                rows={weeklyReportRows(arr(weeklyQ.data), visitRows, projectName)}
                emptyText="No weekly reports yet."
              />
            )}
            {approveWeekly.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{approveWeekly.error.message}</div>}
          </Panel>
          <Panel title="Discrepancy log">
            <DataTable
              columns={[
                { key: 'title', label: 'Discrepancy', render: (r) => r.title ?? r.description ?? '—' },
                { key: 'project', label: 'Project', render: (r) => r.project?.name ?? projectName(r.project) },
                { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
              ]}
              rows={discRows.slice(0, 20)}
              emptyText="No discrepancies logged."
            />
          </Panel>
        </>
      )}

      {active === 'bim-head' && (
        <>
          <div className="kpi-grid cols-4">
            <KpiDropGrid inline cards={[
              listCard('bim-orders', 'BIM work orders', 'blueprint', bimRows, orderText, projectOf),
              listCard('bim-open', 'Open orders', 'amber', bimRows.filter((b) => !['completed', 'closed', 'done'].includes(String(b.status ?? '').toLowerCase())), orderText, projectOf),
              { key: 'bim-scope', label: 'BIM-scope projects', value: bimScopeIds.length, accent: 'forest', rows: projectDropRows(projectsById(bimScopeIds)) },
              listCard('bim-log', 'Team log entries (derived)', 'teal', bimLog.data ?? [], logText, projectOf),
            ]} />
          </div>
          <Panel title="BIM work-order register">
            <DataTable
              columns={[
                { key: 'title', label: 'Order', render: (r) => r.title ?? r.subject ?? '—' },
                { key: 'project', label: 'Project', render: (r) => r.project?.name ?? projectName(r.project) },
                { key: 'assignedTo', label: 'Assigned to', render: (r) => r.assignedTo?.name ?? r.assignedTo ?? '—' },
                { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
              ]}
              rows={bimRows}
              emptyText="No BIM work orders yet."
            />
          </Panel>
          <Panel title="Team work log (derived: recent entries on BIM-scope projects)">
            {bimScopeIds.length === 0 ? (
              <EmptyState text="No BIM-scope projects found, so no derived team log is available." />
            ) : (
              <DataTable
                columns={[
                  { key: 'project', label: 'Project', render: (r) => r.project?.name ?? projectName(r.project) },
                  { key: 'task', label: 'Task', render: (r) => r.task ?? r.title ?? r.description ?? '—' },
                  { key: 'date', label: 'Date', render: (r) => fmtDate(r.date ?? r.createdAt) },
                  { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
                ]}
                rows={(bimLog.data ?? []).slice(0, 20)}
                emptyText="No work entries on BIM-scope projects yet."
              />
            )}
          </Panel>
        </>
      )}

      {active === 'gbs-head' && (
        <>
          <div className="kpi-grid cols-4">
            <KpiDropGrid inline cards={[
              { key: 'gbs-checked', label: 'Projects checked', value: gbs.data?.length ?? 0, accent: 'blueprint', rows: projectDropRows(projectsById((gbs.data ?? []).map((g) => g.projectId))) },
              listCard('gbs-log', 'Team log entries (derived)', 'teal', gbsLog.data ?? [], logText, projectOf),
              { key: 'gbs-active', label: 'Active projects', value: activeProjects.length, accent: 'forest', rows: projectDropRows(activeProjects) },
            ]} />
            <KpiCard label="Scope note" value="First 10 active" accent="neutral" />
          </div>
          <Panel title="GBS certification workflows (first 10 active projects)">
            {gbs.isLoading ? (
              <EmptyState text="Loading GBS certifications…" />
            ) : gbs.error ? (
              <div className="login-error" role="alert" style={{ display: 'block' }}>{gbs.error.message}</div>
            ) : (
              <DataTable
                columns={[
                  { key: 'project', label: 'Project' },
                  {
                    key: 'phases',
                    label: 'Phases',
                    render: (r) => {
                      const cert = r.data?.item ?? r.data?.cert ?? r.data;
                      const phases = cert?.phases ?? cert?.stages ?? [];
                      if (!Array.isArray(phases) || phases.length === 0) return 'No workflow yet';
                      return phases.map((p) => `${p.name ?? p.phase ?? 'Phase'}: ${p.status ?? '—'}`).join(' · ');
                    },
                  },
                ]}
                rows={gbs.data ?? []}
                emptyText="No GBS certification workflows yet."
              />
            )}
          </Panel>
          <Panel title="Team work log (derived: recent entries on these projects)">
            <DataTable
              columns={[
                { key: 'project', label: 'Project', render: (r) => r.project?.name ?? projectName(r.project) },
                { key: 'task', label: 'Task', render: (r) => r.task ?? r.title ?? r.description ?? '—' },
                { key: 'date', label: 'Date', render: (r) => fmtDate(r.date ?? r.createdAt) },
                { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
              ]}
              rows={(gbsLog.data ?? []).slice(0, 20)}
              emptyText="No work entries on these projects yet."
            />
          </Panel>
        </>
      )}

      {active === 'peer-review-head' && (
        <>
          <KpiDropGrid cards={[
            listCard('reviews', 'Total reviews', 'blueprint', peerRows, reviewText, projectOf),
            listCard('progress', 'In progress', 'amber', peerRows.filter((p) => ['in progress', 'inprogress', 'ongoing', 'open'].includes(String(p.status ?? '').toLowerCase())), reviewText, projectOf),
            listCard('comments', 'Open comments', 'rust', openPeerComments, commentText, () => undefined),
            listCard('final', 'Finalised', 'forest', peerRows.filter((p) => ['final', 'finalised', 'finalized', 'completed', 'approved'].includes(String(p.status ?? '').toLowerCase())), reviewText, projectOf),
          ]} />
          <Panel title="Peer reviews">
            <DataTable
              columns={[
                { key: 'title', label: 'Review', render: (r) => r.title ?? r.subject ?? '—' },
                { key: 'project', label: 'Project', render: (r) => r.project?.name ?? projectName(r.project) },
                { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
                {
                  key: 'final',
                  label: 'Final approval',
                  render: (r) => (
                    <button
                      type="button"
                      className="approve-btn"
                      disabled={approvePeer.isPending}
                      onClick={() => approvePeer.mutate({ id: r._id ?? r.id, body: { status: 'Approved for Issue', finalApproved: true } })}
                    >
                      Approve final
                    </button>
                  ),
                },
              ]}
              rows={peerRows}
              emptyText="No peer reviews yet."
            />
          </Panel>
          <Panel title="Open comments">
            <DataTable
              columns={[
                { key: 'review', label: 'Review' },
                { key: 'comment', label: 'Comment', render: (r) => r.text ?? r.comment ?? r.remark ?? '—' },
                { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status ?? 'open'}>{r.status ?? 'open'}</StatusPill> },
              ]}
              rows={openPeerComments.slice(0, 30)}
              emptyText="No open review comments."
            />
          </Panel>
        </>
      )}

      {active === 'qs-head' && (
        <>
          <div className="kpi-grid cols-4">
            <KpiDropGrid inline cards={[
              listCard('areas', 'QS / BOQ — Area settlements', 'blueprint', areaRows, areaText, projectOf),
              listCard('boq', 'QS / BOQ — BOQ items', 'forest', boqRows, boqText, projectOf),
              listCard('review', 'Pending review', 'amber', [
                ...areaRows.filter((a) => ['pending', 'submitted', 'open'].includes(String(a.status ?? a.reviewStatus ?? '').toLowerCase())).map((a) => ({ project: a.project, text: areaText(a) })),
                ...boqRows.filter((b) => String(b.status ?? '').toLowerCase() !== 'approved').map((b) => ({ project: b.project, text: boqText(b) })),
              ], (x) => x.text, projectOf),
              listCard('leave', 'QS leave requests', 'teal', qsLeaveRows, leaveText, () => undefined),
              listCard('qs-log', 'Team log entries (derived)', 'violet', qsLog.data ?? [], logText, projectOf),
            ]} />
          </div>
          <Panel title="QS / BOQ — Area settlements">
            <DataTable
              columns={[
                { key: 'project', label: 'Project', render: (r) => r.project?.name ?? projectName(r.project) },
                { key: 'area', label: 'Area', render: (r) => r.area ?? r.plotArea ?? '—' },
                { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status ?? r.reviewStatus}>{r.status ?? r.reviewStatus}</StatusPill> },
                {
                  key: 'review',
                  label: 'Review',
                  render: (r) => (
                    <span style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="approve-btn" disabled={reviewArea.isPending} onClick={() => reviewArea.mutate({ id: r._id ?? r.id, body: { status: 'Approved' } })}>
                        Approve
                      </button>
                      <button type="button" className="approve-btn" disabled={reviewArea.isPending} onClick={() => reviewArea.mutate({ id: r._id ?? r.id, body: { status: 'Rejected' } })}>
                        Reject
                      </button>
                    </span>
                  ),
                },
              ]}
              rows={areaRows}
              emptyText="No area settlements yet."
            />
          </Panel>
          <Panel title="QS / BOQ — BOQ items (QS Head review)">
            <DataTable
              columns={[
                { key: 'project', label: 'Project', render: (r) => r.project?.name ?? projectName(r.project) },
                { key: 'itemNo', label: 'Item', render: (r) => r.itemNo ?? '—' },
                { key: 'description', label: 'Description', render: (r) => r.description ?? '—' },
                { key: 'qty', label: 'Qty', render: (r) => r.qty ?? '—' },
                { key: 'rate', label: 'Rate', render: (r) => r.rate ?? '—' },
                { key: 'amount', label: 'Amount', render: (r) => r.amount ?? '—' },
                { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
                {
                  key: 'review',
                  label: 'Review',
                  render: (r) => (
                    <span style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="approve-btn" disabled={reviewBoq.isPending} onClick={() => reviewBoq.mutate({ id: r._id ?? r.id, body: { status: 'Submitted' } })}>
                        Submit
                      </button>
                      <button type="button" className="approve-btn" disabled={reviewBoq.isPending} onClick={() => reviewBoq.mutate({ id: r._id ?? r.id, body: { status: 'Approved' } })}>
                        Approve
                      </button>
                    </span>
                  ),
                },
              ]}
              rows={boqRows}
              emptyText="No BOQ items yet."
            />
          </Panel>
          <Panel title="Team work log (derived: entries on QS-scope projects)">
            <DataTable
              columns={[
                { key: 'project', label: 'Project', render: (r) => r.project?.name ?? projectName(r.project) },
                { key: 'task', label: 'Task', render: (r) => r.task ?? r.title ?? r.description ?? '—' },
                { key: 'date', label: 'Date', render: (r) => fmtDate(r.date ?? r.createdAt) },
                { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
              ]}
              rows={(qsLog.data ?? []).slice(0, 20)}
              emptyText="No work entries on QS-scope projects yet."
            />
          </Panel>
          <Panel title="QS leave requests">
            <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>
              <select className="filter-select" value={qsLeaveFilter} onChange={(e) => setQsLeaveFilter(e.target.value)}>
                <option value="">All statuses</option>
                <option value="Pending">Pending</option>
                <option value="Approved">Approved</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>
            {qsLeave.isLoading ? (
              <EmptyState text="Loading leave requests…" />
            ) : qsLeave.error && qsLeave.error.status === 403 ? (
              <EmptyState text="Leave data is not shared with your role." />
            ) : qsLeave.error ? (
              <div className="login-error" role="alert" style={{ display: 'block' }}>{qsLeave.error.message}</div>
            ) : (
              <DataTable
                columns={[
                  { key: 'employee', label: 'Employee', render: (r) => r.employee ? `${r.employee.firstName ?? ''} ${r.employee.lastName ?? ''}`.trim() || '—' : '—' },
                  { key: 'dates', label: 'Dates', render: (r) => `${fmtDate(r.from ?? r.startDate)} → ${fmtDate(r.to ?? r.endDate)}` },
                  { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
                ]}
                rows={qsLeaveRows}
                emptyText="No QS leave requests found."
              />
            )}
            <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
              Read-only. Leave approvals now flow Team Lead → HR → Finance in Leave &amp; Travel → Approvals.
            </p>
          </Panel>
        </>
      )}
    </div>
  );
}

function DirectorBimView({ orders, teamLog, projectOf, scope, loading, loadError }) {
  const activeOrders = orders.filter(
    (b) => !['completed', 'closed', 'done'].includes(String(b.status ?? '').toLowerCase()),
  );
  return (
    <>
      <div className="page-head">
        <div className="page-title">BIM</div>
        <div className="page-sub">Team overview, BIM work orders and submitted work across every project</div>
      </div>
      <div className="kpi-grid cols-3">
        <KpiDropGrid inline cards={[
          listCard('orders', 'Active BIM work orders', 'blueprint', activeOrders, orderText, projectOf),
          listCard('log', 'Team submissions (log)', 'teal', teamLog, logText, projectOf),
          { key: 'scope', label: 'Projects covered', value: scope.length, accent: 'forest', rows: projectDropRows(scope) },
        ]} />
      </div>
      {loadError && (
        <div className="login-error" role="alert" style={{ display: 'block' }}>{loadError}</div>
      )}
      <Panel title="BIM summary">
        {loading ? <EmptyState text="Loading…" /> : (
          <EmptyState text="Showing summary KPIs for BIM above. Work orders and the team work log are available in the BIM Head's own workspace." />
        )}
      </Panel>
    </>
  );
}

function gbsPhases(item) {
  const cert = item?.data?.item ?? item?.data?.cert ?? item?.data;
  const phases = cert?.phases ?? cert?.stages ?? [];
  return Array.isArray(phases) ? phases : [];
}

function DirectorGbsView({ items, teamLog, projectOf, loading, loadError }) {
  const withPhases = items.map((r) => ({ ...r, phases: gbsPhases(r) }));
  const isComplete = (p) =>
    ['completed', 'approved', 'done', 'certified', 'issued'].includes(String(p.status ?? '').toLowerCase());
  const inProgress = withPhases.filter((r) => r.phases.length === 0 || r.phases.some((p) => !isComplete(p)));
  const phasesDone = withPhases.flatMap((r) => r.phases.filter(isComplete).map((p) => ({ ...r, phase: p.name ?? p.phase ?? 'Phase' })));
  const gbsProject = (r) => ({ _id: r.projectId, name: r.project });
  return (
    <>
      <div className="page-head">
        <div className="page-title">GBS</div>
        <div className="page-sub">Green building certification progress across every project pursuing certification</div>
      </div>
      <KpiDropGrid cards={[
        listCard('progress', 'Projects in progress', 'blueprint', inProgress, (r) => r.project, gbsProject),
        listCard('phases', 'Phases completed', 'forest', phasesDone, (r) => r.phase, gbsProject),
        listCard('log', 'Team submissions (log)', 'teal', teamLog, logText, projectOf),
      ]} />
      {loadError && (
        <div className="login-error" role="alert" style={{ display: 'block' }}>{loadError}</div>
      )}
      <Panel title="GBS summary">
        {loading ? <EmptyState text="Loading…" /> : (
          <EmptyState text="Showing summary KPIs for GBS above. The certification workflow and team work log are available in the GBS Head's own workspace." />
        )}
      </Panel>
    </>
  );
}

// 03 Nov 2026: DT Peer Review (Structural peer review dashboard) opens first
// under the Peer Review nav item; the existing overview stays a tab away.
const PEER_TABS = [{ key: 'dt', label: 'DT Peer Review' }, { key: 'overview', label: 'Peer review overview' }];
// 07 Nov 2026: the DT peer review log is for Srinivasa Rao and the Founding Directors
// only; other directors keep the overview.
// 30 Dec 2026 (client PDF p6): no "Peer review overview" for the founding and executive directors.
const DT_ONLY_ROLES = new Set(['founding_director', 'working_director', 'executive_director']);
function PeerReviewTabs({ overview, canSeeDt, dtOnly }) {
  const [tab, setTab] = useState(canSeeDt ? 'dt' : 'overview');
  if (!canSeeDt) return overview;
  if (dtOnly) return <DtPeerReview />;
  return (
    <>
      <Tabs tabs={PEER_TABS} active={tab} onChange={setTab} label="Peer Review" />
      {tab === 'dt' ? <DtPeerReview /> : overview}
    </>
  );
}

function DirectorPeerView({ reviews, openComments, projectOf }) {
  const norm = (v) => String(v ?? '').toLowerCase();
  const inProgress = reviews.filter((p) =>
    ['in progress', 'inprogress', 'ongoing', 'open'].includes(norm(p.status)),
  );
  const finalised = reviews.filter((p) =>
    ['final', 'finalised', 'finalized', 'completed', 'approved'].includes(norm(p.status)),
  );
  const pendingApproval = reviews.filter((p) => !inProgress.includes(p) && !finalised.includes(p));
  return (
    <>
      <div className="page-head">
        <div className="page-title">Peer Review</div>
        <div className="page-sub">Overview of every peer review submission, checklist progress and open comments</div>
      </div>
      <KpiDropGrid cards={[
        listCard('progress', 'Reviews in progress', 'blueprint', inProgress, reviewText, projectOf),
        listCard('approval', 'Pending approval', 'amber', pendingApproval, reviewText, projectOf),
        listCard('comments', 'Open comments', 'rust', openComments, commentText, () => undefined),
      ]} />
      <Panel title="Peer review summary">
        <EmptyState text="Showing summary KPIs for Peer Review above. The full review log is available in the Peer Review Head's own workspace." />
      </Panel>
    </>
  );
}

function DirectorQsView({ teamLog, projectOf, areas, leaves, loading, loadError }) {
  const pendingAreas = areas.filter((a) =>
    ['pending', 'submitted', 'open'].includes(String(a.status ?? a.reviewStatus ?? '').toLowerCase()),
  );
  const pendingLeaves = leaves.filter((l) => String(l.status ?? '').toLowerCase() === 'pending');
  return (
    <>
      <div className="page-head">
        <div className="page-title">QS</div>
        <div className="page-sub">BOQ-related work across the QS team, area settlements, and leave approvals for the QS department</div>
      </div>
      <KpiDropGrid cards={[
        listCard('log', 'Team submissions (log)', 'blueprint', teamLog, logText, projectOf),
        listCard('areas', 'Area settlements needing review', 'amber', pendingAreas, areaText, projectOf),
        listCard('leave', 'Pending leave approvals', 'teal', pendingLeaves, leaveText, () => undefined),
      ]} />
      {loadError && (
        <div className="login-error" role="alert" style={{ display: 'block' }}>{loadError}</div>
      )}
      <Panel title="QS summary">
        {loading ? <EmptyState text="Loading…" /> : (
          <EmptyState text="Showing summary KPIs for QS above. Area settlements, the team work log and leave approvals are available in the QS Head's own workspace." />
        )}
      </Panel>
    </>
  );
}

function DirectorQaqcView({ visits, discs, projects, loadError }) {
  const [fProject, setFProject] = useState('');
  const pidOf = (p) => String(p?._id ?? p ?? '');
  const projectOf = (x) => (x.project?._id ? x.project : projects.find((p) => String(p._id) === pidOf(x.project)));
  const isOpenDisc = (d) => String(d.status ?? 'Open').toLowerCase() !== 'closed';
  const fVisits = visits.filter((v) => !fProject || pidOf(v.project) === fProject);
  const fDiscs = discs.filter((d) => !fProject || pidOf(d.project) === fProject);
  const openDiscs = fDiscs.filter(isOpenDisc);
  const pending = fVisits.filter((v) => v.status !== 'Approved');
  const additional = fVisits.filter((v) => v.additionalVisit);
  const structural = openDiscs.filter(
    (d) => String(d.discipline ?? '').toLowerCase() === 'structural',
  );

  return (
    <>
      <div className="page-head">
        <div className="page-title">QA/QC Specifications</div>
        <div className="page-sub">Overview and approval of site visits and weekly reports submitted by the QA/QC team</div>
      </div>
      <KpiDropGrid cards={[
        listCard('visits', 'Total site visits', 'blueprint', fVisits, visitText, projectOf),
        listCard('pending', 'Pending report approval', 'amber', pending, visitText, projectOf),
        listCard('issues', 'Drawing issues flagged', 'rust', openDiscs, discText, projectOf),
        listCard('additional', 'Additional visits', 'teal', additional, visitText, projectOf),
      ]} />
      {loadError && (
        <div className="login-error" role="alert" style={{ display: 'block' }}>{loadError}</div>
      )}
      <Panel
        title="Project-wise QA/QC summary"
        sub="Weekly reports and the full visit/discrepancy log are available in the Specification Head's own workspace"
      >
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <select className="filter-select" value={fProject} onChange={(e) => setFProject(e.target.value)}>
            <option value="">All projects</option>
            {projects.map((p) => <option key={p._id} value={String(p._id)}>{p.name}</option>)}
          </select>
        </div>
        <KpiDropGrid cards={[
          listCard('visits', 'Site visits', 'blueprint', fVisits, visitText, projectOf),
          listCard('construction', 'Discrepancies during construction', 'rust', openDiscs, discText, projectOf),
          listCard('structural', 'Drawing discrepancies — Structural', 'amber', structural, discText, projectOf),
        ]} />
        <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
          Drawing discrepancy tracking applies to the Structural department only — Mechanical,
          Electrical, PHE and Fire are not tracked here.
        </p>
      </Panel>
    </>
  );
}
