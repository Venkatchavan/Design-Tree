import EmployeeSelect, { EmployeeFilter } from '../components/EmployeeSelect.jsx';
import { serviceNames } from '../lib/services.js';
import { lazy, Suspense, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { employeesApi, projectsApi, request, toQuery } from '../lib/api.js';
import { spocApi } from '../lib/spocApi.js';
import { deliverablesApi, drawingsApi, revisionsApi } from '../lib/workApi.js';
import { rfiApi } from '../lib/functionsApi.js';
import { SUPER_ROLES } from '../lib/session.js';
import Panel from '../components/Panel.jsx';
import KpiDropGrid from '../components/KpiDropGrid.jsx';
import Tabs from '../components/Tabs.jsx';
import { SpocServiceHandover } from '../components/ServiceHandoverPanel.jsx';
import SpocServicesPanel from '../components/SpocServicesPanel.jsx';
import DataTable from '../components/DataTable.jsx';
import StatusPill, { statusTone } from '../components/StatusPill.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Field from '../components/Field.jsx';
import { meetingsApi } from '../lib/phase4bApi.js';
import SpocMeetings from '../components/meetings/SpocMeetings.jsx';
import { filterProjects } from '../lib/projectSearch.js';

const SpocDailyWork = lazy(() => import('../components/work/SpocDailyWork.jsx'));

function empName(e) {
  if (!e) return '—';
  if (typeof e === 'string') return e;
  return (
    [e.firstName, e.lastName].filter(Boolean).join(' ') ||
    e.empId ||
    e.email ||
    '—'
  );
}

function allocProjectId(a) {
  const p = a?.project;
  if (!p) return null;
  if (typeof p === 'string') return p;
  return p._id ?? p.id ?? null;
}

function allocProjectLabel(a) {
  const p = a?.project;
  if (!p) return '—';
  if (typeof p === 'string') return p;
  return p.name ?? p.code ?? '—';
}

function useCoordinationMetrics(myAllocs) {
  const myIds = useMemo(
    () => new Set(myAllocs.map(allocProjectId).filter(Boolean).map(String)),
    [myAllocs],
  );
  const revisions = useQuery({
    queryKey: ['work-revisions-open'],
    queryFn: () => request(`/api/work/revisions${toQuery({ status: 'Open' })}`),
  });
  const rfisQ = useQuery({
    queryKey: ['spoc-rfis-open'],
    queryFn: () => rfiApi.list({}),
  });
  const meetingsQ = useQuery({
    queryKey: ['meetings-week'],
    queryFn: () => meetingsApi.list({}),
  });
  const weekMeetings = useMemo(() => {
    const now = new Date();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    return (meetingsQ.data?.items ?? []).filter((m) => {
      if (m.status === 'Cancelled') return false;
      if (myIds.size > 0) {
        const pid = String(m.project?._id ?? m.project ?? '');
        if (!myIds.has(pid)) return false;
      }
      const d = m.date ? new Date(m.date) : null;
      return d && d >= start && d < end;
    });
  }, [meetingsQ.data, myIds]);

  const revItems = revisions.data?.items ?? [];
  const myRevisions = useMemo(() => {
    if (myIds.size === 0) return [];
    return revItems.filter((r) => {
      const pid =
        r?.project?._id ?? r?.project?.id ?? r?.project ?? r?.projectId ?? null;
      return pid != null && myIds.has(String(pid));
    });
  }, [revItems, myIds]);

  const overdue = useMemo(() => {
    const now = Date.now();
    return myRevisions.filter((r) => {
      const d = r?.resubmissionDue ?? r?.due ?? r?.dueDate ?? r?.targetDate ?? null;
      return d != null && Number.isNaN(Date.parse(d)) === false && Date.parse(d) < now;
    });
  }, [myRevisions]);

  const openRfis = useMemo(() => {
    const items = rfisQ.data?.items ?? [];
    return items.filter((r) => {
      if (String(r.status ?? '').toLowerCase() === 'closed') return false;
      if (myIds.size === 0) return true;
      const pid = r?.project?._id ?? r?.project?.id ?? r?.project ?? null;
      return pid != null && myIds.has(String(pid));
    });
  }, [rfisQ.data, myIds]);

  return {
    weekMeetings,
    myRevisions,
    overdue,
    openRfis,
    meetingsLoading: meetingsQ.isLoading,
  };
}

const itemProjectId = (r) => String(r?.project?._id ?? r?.project?.id ?? r?.project ?? r?.projectId ?? '');
const oneLine = (...parts) => parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
const shortDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '');
const rfiRow = (r) => ({ key: `rfi-${r._id}`, pid: itemProjectId(r), what: oneLine('RFI', r.rfiNo, r.subject ?? r.description) });
const revisionRow = (r, late) => ({ key: `rev-${r._id}`, pid: itemProjectId(r), what: oneLine(late ? 'Overdue revision' : 'Revision', r.revNo, r.drawing ?? r.details) });

// 01 Dec 2026: every card opens a dropdown of its projects / items; a row opens that project page.
function CoordinationKpis({ myAllocs }) {
  const { weekMeetings, myRevisions, overdue, openRfis, meetingsLoading } = useCoordinationMetrics(myAllocs);
  const projects = new Map(myAllocs.map((a) => [String(allocProjectId(a) ?? ''), a.project]));
  const late = new Set(overdue.map((r) => String(r._id)));
  const cards = [
    { key: 'projects', label: 'My projects', accent: 'blueprint', value: myAllocs.length,
      rows: myAllocs.filter(allocProjectId).map((a) => ({ key: `p-${allocProjectId(a)}`, pid: String(allocProjectId(a)) })), empty: 'No projects' },
    { key: 'alerts', label: 'Open alerts', accent: 'rust', value: overdue.length + openRfis.length,
      rows: [...overdue.map((r) => revisionRow(r, true)), ...openRfis.map(rfiRow)], empty: 'No open alerts' },
    { key: 'meetings', label: 'Meetings this week', accent: 'teal', value: meetingsLoading ? '…' : weekMeetings.length,
      rows: weekMeetings.map((m) => ({ key: `m-${m._id}`, pid: itemProjectId(m), what: oneLine(shortDate(m.date), m.time, m.title) })), empty: 'No meetings this week' },
    { key: 'pending', label: 'Pending my action', accent: 'amber', value: myRevisions.length + openRfis.length,
      rows: [...myRevisions.map((r) => revisionRow(r, late.has(String(r._id)))), ...openRfis.map(rfiRow)], empty: 'Nothing pending' },
  ];
  return <KpiDropGrid cards={cards} projects={projects} />;
}


function OverviewTab({ myAllocs, activeProjects, activeLoading }) {
  const [selectedId, setSelectedId] = useState(null);
  const [projectSearch, setProjectSearch] = useState('');
  const effectiveId = selectedId ?? allocProjectId(myAllocs[0]) ?? null;

  const detail = useQuery({
    queryKey: ['project', effectiveId],
    queryFn: () => projectsApi.get(effectiveId),
    enabled: !!effectiveId,
  });
  const { weekMeetings, myRevisions, openRfis } = useCoordinationMetrics(myAllocs);

  const proj = detail.data?.item ?? detail.data?.project ?? detail.data ?? {};
  const team = proj?.team ?? proj?.members ?? proj?.assignedTeam ?? null;
  const teamText = Array.isArray(team)
    ? team.map((m) => (typeof m === 'string' ? m : (m?.name ?? empName(m)))).join(', ')
    : (team?.name ?? team ?? null);

  return (
    <>
      <Panel title="My projects" search={{ value: projectSearch, onChange: setProjectSearch }}>
        <DataTable
          columns={[
            { key: 'name', label: 'Project', render: (r) => r.name ?? r.code ?? '—' },
            { key: 'branch', label: 'Branch', render: (r) => r.branch ?? '—' },
            { key: 'currentStage', label: 'Stage', render: (r) => r.currentStage ?? r.stage ?? '—' },
            { key: 'completion', label: 'Progress', render: (r) => (r.completion != null ? `${r.completion}%` : r.progress ?? '—') },
            { key: 'status', label: 'Status', render: (r) => <StatusPill tone={statusTone(r.status)}>{r.status ?? '—'}</StatusPill> },
          ]}
          rows={filterProjects(myAllocs.length > 0 ? myAllocs.map((a) => {
            const projItem = activeProjects.find((p) => String(p._id ?? p.id ?? '') === String(allocProjectId(a) ?? '')) ?? activeProjects.find((p) => p.name === allocProjectLabel(a)) ?? {};
            return { ...projItem, name: projItem.name ?? projItem.code ?? allocProjectLabel(a) ?? '—' };
          }) : activeProjects, projectSearch)}
          emptyText={projectSearch.trim() ? 'No projects match your search.' : 'No active projects.'}
        />
      </Panel>

      <Panel title={('Project overview — ' + (allocProjectLabel(myAllocs[0]) || 'Business park - Tower A'))}>
        <div className="field-grid">
          <Field label="Client" value={proj?.clientName || proj?.client || '—'} />
          <Field label="Current stage" value={proj?.currentStage || proj?.stage || '—'} />
          <Field label="Progress" value={(proj?.completion != null ? String(proj.completion) + '%' : proj?.progress || '—')} />
          <Field label="Project status" value={proj?.status || '—'} />
          <Field label="Branch" value={proj?.branch || activeProjects[0]?.branch || '—'} />
        </div>
        <div className="section-label" style={{ marginTop: 12 }}>Project team</div>
        <div className="field-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
          {teamText ? (
            String(teamText).split(',').map((t) => {
              const trimmed = String(t).trim();
              const [name, service] = trimmed.split('·').map((s) => s.trim());
              return (
                <div key={trimmed} style={{ fontSize: 14 }}>
                  <b>{name || trimmed}</b>
                  {service ? <span style={{ color: 'var(--ink-muted)' }}> · {service}</span> : ''}
                </div>
              );
            })
          ) : (
            <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>No team data available.</div>
          )}
        </div>
      </Panel>

      <Panel title="Alerts">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {openRfis.length > 0 && openRfis.map((r, i) => (
            <div key={i}>
              <div className="section-label">Pending response</div>
              <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>Open</div>
              <div style={{ fontSize: 14 }}>{r.type || r.description || 'RFI pending'}</div>
            </div>
          ))}
          {myRevisions.length > 0 && (
            <div>
              <div className="section-label">Delayed activity</div>
              <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>Internal</div>
              <div style={{ fontSize: 14 }}>{myRevisions[0]?.title || 'Revision pending'}</div>
            </div>
          )}
          {weekMeetings.length > 0 && (
            <div>
              <div className="section-label">Submission due</div>
              <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>In 3 days</div>
              <div style={{ fontSize: 14 }}>{weekMeetings[0]?.title || 'Meeting due'}</div>
            </div>
          )}
          {openRfis.length === 0 && myRevisions.length === 0 && weekMeetings.length === 0 && (
            <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>No alerts.</div>
          )}
        </div>
      </Panel>
    </>
  );
}

function OtherProjectsTab({ myAllocs, activeProjects, activeLoading }) {
  const [projectSearch, setProjectSearch] = useState('');
  const myIds = useMemo(
    () => new Set(myAllocs.map(allocProjectId).filter(Boolean).map(String)),
    [myAllocs],
  );

  const allocsQ = useQuery({ queryKey: ['spoc-allocations-all'], queryFn: () => request('/api/spoc/allocations/all') });
  const allocs = allocsQ.data?.items ?? [];

  const others = useMemo(() => {
    const otherAllocs = allocs.filter((a) => {
      const pid = String(allocProjectId(a) ?? '');
      return pid && !myIds.has(pid);
    });
    const projMap = new Map();
    for (const a of otherAllocs) {
      const proj = a.project;
      if (!proj) continue;
      const pid = String(proj?._id ?? proj?.id ?? proj ?? '');
      if (!pid || projMap.has(pid)) continue;
      projMap.set(pid, proj);
    }
    return [...projMap.values()];
  }, [allocs, myIds]);
  const delsQ = useQuery({ queryKey: ['other-dels'], queryFn: () => deliverablesApi.list({}) });
  const meetsQ = useQuery({ queryKey: ['other-meets'], queryFn: () => meetingsApi.list({}) });
  const rfisQ = useQuery({ queryKey: ['other-rfis'], queryFn: () => rfiApi.list({}) });
  const revsQ = useQuery({ queryKey: ['other-revs'], queryFn: () => request('/api/work/revisions') });
  const entriesQ = useQuery({ queryKey: ['other-entries'], queryFn: () => spocApi.entriesList({}) });

  const spocFor = (pid) => {
    const a = allocs.find((x) => String(allocProjectId(x) ?? '') === String(pid) && String(x.status ?? '') === 'Approved')
      ?? allocs.find((x) => String(allocProjectId(x) ?? '') === String(pid));
    const c = a?.coordinator;
    if (!c) return '—';
    if (typeof c === 'string') return c;
    return [c.firstName, c.lastName].filter(Boolean).join(' ') || c.empId || '—';
  };
  const byProject = (items, getPid) => {
    const m = new Map();
    for (const r of items) {
      const pid = String(getPid(r) ?? '');
      if (!pid) continue;
      if (!m.has(pid)) m.set(pid, []);
      m.get(pid).push(r);
    }
    return m;
  };
  const delsBy = byProject(delsQ.data?.items ?? [], (r) => r?.project?._id ?? r?.project?.id ?? r?.project);
  const meetsBy = byProject(meetsQ.data?.items ?? [], (m) => m?.project?._id ?? m?.project);
  const rfisBy = byProject(rfisQ.data?.items ?? [], (r) => r?.project?._id ?? r?.project?.id ?? r?.project);
  const revsBy = byProject(revsQ.data?.items ?? [], (r) => r?.project?._id ?? r?.project?.id ?? r?.project ?? r?.projectId);
  const entriesBy = byProject(entriesQ.data?.items ?? [], (e) => e?.project?._id ?? e?.project?.id ?? e?.project);

  if (allocsQ.isLoading || activeLoading) {
    return (
      <Panel title="Other projects (view only)">
        <EmptyState text="Loading…" />
      </Panel>
    );
  }

  return (
    <Panel
      title="Other projects (view only)"
      search={{ value: projectSearch, onChange: setProjectSearch }}
      sub="Limited, view-only status for projects allotted to other SPOCs — enough to stand in for a meeting, without detailed project or task-level information."
    >
      {filterProjects(others, projectSearch).length === 0 ? (
        <EmptyState text={projectSearch.trim() ? 'No projects match your search.' : 'No other active projects.'} />
      ) : (
        filterProjects(others, projectSearch).map((p) => {
          const pid = String(p._id ?? p.id ?? '');
          const dels = [...(delsBy.get(pid) ?? [])].sort((a, b) =>
            String(b.updatedAt ?? b.createdAt ?? '').localeCompare(String(a.updatedAt ?? a.createdAt ?? ''))).slice(0, 2);
          const meets = [...(meetsBy.get(pid) ?? [])].filter((m) => m.status !== 'Cancelled').sort((a, b) =>
            String(a.date ?? '').localeCompare(String(b.date ?? ''))).slice(0, 2);
          const openRfis = (rfisBy.get(pid) ?? []).filter((r) => String(r.status ?? '').toLowerCase() !== 'closed');
          const openRevs = (revsBy.get(pid) ?? []).filter((r) => !['cleared', 'closed'].includes(String(r.status ?? r.revisionStatus ?? '').toLowerCase()));
          const overdue = openRevs.filter((r) => {
            const d = r?.due ?? r?.dueDate ?? null;
            return d && !Number.isNaN(Date.parse(d)) && Date.parse(d) < Date.now();
          });
          const latestEntries = [...(entriesBy.get(pid) ?? [])].sort((a, b) =>
            String(b.date ?? b.createdAt ?? '').localeCompare(String(a.date ?? a.createdAt ?? ''))).slice(0, 2);
          return (
            <div key={pid} style={{ marginBottom: 16, borderTop: '1px solid var(--line, #eee)', paddingTop: 12 }}>
              <div className="section-label">{p.name ?? p.code ?? '—'}</div>
              <div className="field-grid">
                <Field label="Allotted SPOC" value={allocsQ.isLoading ? '…' : spocFor(pid)} />
                <Field label="Current stage" value={p.currentStage ?? '—'} />
                <Field label="Overall status" value={p.status ?? '—'} />
                <Field
                  label="Recent submissions"
                  value={dels.length > 0 ? dels.map((d) => d.title ?? d.deliverable ?? d.name ?? '—').join(' · ') : 'None yet'}
                />
                <Field
                  label="Upcoming meetings"
                  value={meets.length > 0 ? meets.map((m) => `${m.title ?? 'Meeting'}${m.date ? `, ${String(m.date).slice(0, 10)}` : ''}`).join(' · ') : 'None scheduled'}
                />
                <Field
                  label="Key pending items"
                  value={[...openRfis.map((r) => r.type ?? 'RFI'), ...openRevs.map((r) => r.title ?? r.revNo ?? 'Revision')].slice(0, 3).join(' · ') || 'None'}
                />
                <Field
                  label="Major outstanding issues"
                  value={overdue.length > 0 ? `${overdue.length} overdue` : 'None'}
                />
                <Field
                  label="Key follow-ups and actions"
                  value={latestEntries.length > 0 ? latestEntries.map((e) => (e.areas ?? []).map((a) => a.update).filter(Boolean).join('; ') || e.service || 'Update').join(' · ') : 'None currently'}
                />
              </div>
            </div>
          );
        })
      )}
    </Panel>
  );
}

const TEAM_SERVICES = [
  { key: 'Structural', role: 'Principal team lead — structural design and detailing' },
  { key: 'Electrical', role: 'Principal team lead — electrical layout and panel schedules' },
  { key: 'Mechanical', role: 'Principal team lead — HVAC layout and coordination' },
  { key: 'Plumbing', role: 'Principal team lead — drainage and plumbing layout' },
  { key: 'Fire', role: 'Principal team lead — fire protection sign-off' },
  { key: 'QS', role: 'Principal team lead — BOQ and area settlements' },
  { key: 'QA/QC', role: 'Site visits and inspection' },
  { key: 'BIM', role: 'Federated model and clash detection' },
];

function projectIdOf(p) { return String(p?._id ?? p?.id ?? ''); }

function teamEntries(project) {
  return (project?.principalTeamLeads ?? []).flatMap((t) => {
    const names = (t.names ?? []).filter(Boolean);
    const list = names.length > 0 ? names : [t.name ?? ''];
    const base = {
      service: t.service ?? '',
      employee: t.employee ? String(t.employee._id ?? t.employee) : undefined,
      role: t.role ?? '',
      nominatedBy: t.nominatedBy ?? '',
      approvalStatus: t.approvalStatus ?? '',
    };
    return list.filter(Boolean).map((name) => ({ ...base, name }));
  });
}

function toTeamPayload(entries) {
  return entries
    .map((r) => ({
      service: (r.service ?? '').trim(),
      name: (r.name ?? '').trim(),
      ...(r.employee ? {employee:r.employee} : {}),
      ...(r.role?.trim() ? { role: r.role.trim() } : {}),
      ...(r.nominatedBy?.trim() ? { nominatedBy: r.nominatedBy.trim() } : {}),
      ...(r.approvalStatus ? { approvalStatus: r.approvalStatus } : {}),
    }))
    .filter((r) => r.service || r.name);
}

function employeeByName(employees, name) {
  return employees.find((e) => empName(e) === name) ?? null;
}

function employeeOf(ref, employees) {
  if (!ref) return null;
  const id = typeof ref === 'string' ? ref : String(ref._id ?? ref.id ?? '');
  const emp = employees.find((e) => String(e._id ?? e.id ?? '') === id);
  if (emp) return emp;
  return typeof ref === 'string' ? null : ref;
}

function coordinatorFor(projectId, myAllocs, employees) {
  const alloc = myAllocs.find((a) => allocProjectId(a) === projectId);
  return employeeOf(alloc?.coordinator, employees);
}

function serviceRows(project) {
  const entries = teamEntries(project);
  const rows = [];
  for (const s of TEAM_SERVICES) {
    const members = entries.filter((e) => e.service === s.key);
    if (members.length === 0) {
      rows.push({ key: `${s.key}-open`, service: s.key, name: '' });
    } else {
      members.forEach((m, i) => rows.push({ ...m, key: `${s.key}-${i}`, service: s.key }));
    }
  }
  const known = new Set(TEAM_SERVICES.map((s) => s.key));
  entries
    .filter((e) => !known.has(e.service))
    .forEach((m, i) => rows.push({ ...m, key: `other-${i}`, service: m.service || '—' }));
  return rows;
}

// 25 Nov 2026: the directory shows each person's own Designation and
// Experience from their employee record — no generic "Principal team lead"
// responsibility text.
function memberRecord(r, employees) {
  if (!r?.name && !r?.employee) return null;
  return employeeOf(r.employee, employees) ?? employeeByName(employees, r.name);
}
function designationText(r, employees) {
  if (!r?.name) return '—';
  return memberRecord(r, employees)?.designation || '—';
}
function experienceText(r, employees) {
  if (!r?.name) return '—';
  const t = String(memberRecord(r, employees)?.experience ?? '').trim();
  if (!t) return '—';
  return /^\d+(\.\d+)?$/.test(t) ? `${t} yrs` : t;
}
const matchesService = (service) => (r) => !service || serviceNames([r.service]).includes(service);

// Service filter + Excel download over the project directory.
function DirectoryControls({ projects, rowsOf, service, setService, myAllocs, employees, loading }) {
  const choices = [...new Set(projects.flatMap(p => rowsOf(p).flatMap(r => serviceNames([r.service]))))].sort();
  const shownProjects = projects.filter(p => rowsOf(p).some(matchesService(service)));
  // Downloads the directory exactly as listed (current service filter applied).
  async function downloadExcel() {
    const XLSX = await import('xlsx');
    const rows = shownProjects.flatMap((p) => {
      const coord = coordinatorFor(projectIdOf(p), myAllocs, employees);
      return rowsOf(p)
        .filter(matchesService(service))
        .map(r => ({
          Project: p.name ?? p.code ?? '',
          'Job number': p.jobNumber ?? '',
          Service: r.service,
          'Team member': r.name || 'Not allocated',
          Designation: designationText(r, employees).replace('—', ''),
          Experience: experienceText(r, employees).replace('—', ''),
          'Coordinator / SPOC': coord ? empName(coord) : '',
        }));
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Project Directory');
    const label = shownProjects.length === 1 ? (shownProjects[0].code ?? shownProjects[0].jobNumber ?? '') : '';
    XLSX.writeFile(wb, `project-directory${label ? `-${String(label).replace(/[^\w.-]+/g, '_')}` : ''}.xlsx`);
  }
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
      <label className="form-label">Directory service<select className="filter-select" aria-label="Directory service" value={service} onChange={e => setService(e.target.value)}><option value="">All services</option>{choices.map(s => <option key={s}>{s}</option>)}</select></label>
      <button type="button" className="approve-btn" disabled={loading || shownProjects.length === 0} onClick={downloadExcel}>Download Excel</button>
    </div>
  );
}

function InhouseTeamPanel({ projects, myAllocs, employees, loading }) {
  const [service, setService] = useState('');
  const shownProjects = projects.filter(p => serviceRows(p).some(matchesService(service)));
  return (
    <Panel title="In-house project team — all services" sub="Service-wise, with designation and coordinator details. Live from team allocation.">
      <DirectoryControls projects={projects} rowsOf={serviceRows} service={service} setService={setService} myAllocs={myAllocs} employees={employees} loading={loading} />
      {loading ? (
        <EmptyState text="Loading…" />
      ) : shownProjects.length === 0 ? (
        <EmptyState text="No active projects." />
      ) : (
        shownProjects.map((p) => {
          const coord = coordinatorFor(projectIdOf(p), myAllocs, employees);
          return (
            <div key={projectIdOf(p)} style={{ marginBottom: 16 }}>
              <div className="section-label">{p.name ?? p.code ?? '—'}</div>
              <DataTable
                columns={[
                  { key: 'service', label: 'Service' },
                  { key: 'name', label: 'Team member', render: (r) => r.name || 'Not allocated' },
                  { key: 'designation', label: 'Designation', render: (r) => designationText(r, employees) },
                  { key: 'experience', label: 'Experience', render: (r) => experienceText(r, employees) },
                  { key: 'coord', label: 'Coordinator / SPOC', render: () => (coord ? empName(coord) : '—') },
                ]}
                rows={serviceRows(p).filter(matchesService(service))}
                emptyText="No services."
              />
            </div>
          );
        })
      )}
    </Panel>
  );
}

const dirName = (e) => `${e?.firstName ?? ''} ${e?.lastName ?? ''}`.trim() || e?.empId || '';
const idOfEmp = (e) => String(e?._id ?? e?.id ?? '');

export function TeamAllocationPanel({ projects, employees, myAllocs = [] }) {
  const queryClient = useQueryClient();
  // Rows ticked in the allocation list; Edit / Remove next to Record allocation act on them.
  const [selected, setSelected] = useState([]);
  const [dirService, setDirService] = useState('');
  const [project, setProject] = useState('');
  const [service, setService] = useState('');
  const [editing,setEditing]=useState(null);
  const [nominatedBy, setNominatedBy] = useState('');
  const [member, setMember] = useState('');
  const [members, setMembers] = useState([]);
  const [teamLead, setTeamLead] = useState('');
  const [status, setStatus] = useState('Approved');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  // Directors and team leads come from login roles on the server; each TL
  // carries their saved reporting team and nearest director.
  const optsQ = useQuery({ queryKey: ['allocation-options'], queryFn: employeesApi.allocationOptions });
  const directors = optsQ.data?.directors ?? [];
  const teamLeads = optsQ.data?.teamLeads ?? [];
  // Every active employee (server list), so a TL's whole team is always present.
  const pool = optsQ.data?.employees?.length ? optsQ.data.employees : employees;
  const teamIds = useMemo(() => new Set(teamLeads.find((t) => idOfEmp(t) === teamLead)?.team ?? []), [teamLeads, teamLead]);
  const withTeam = projects.filter((p) => teamEntries(p).length > 0);

  function resetForm() {
    setProject(''); setService(''); setEditing(null); setNominatedBy(''); setMember(''); setMembers([]); setTeamLead(''); setStatus('Approved');
  }

  function pickTeamLead(value) {
    setTeamLead(value);
    const tl = teamLeads.find((t) => idOfEmp(t) === value);
    if (!tl) return;
    // Selecting a TL ticks the TL and their whole saved team; the SPOC may untick or add people.
    setMembers([...new Set(tl.team ?? [value])]);
    if (tl.director) setNominatedBy(dirName(tl.director));
    if (!service) {
      const svc = serviceNames([tl.department])[0];
      if (TEAM_SERVICES.some((s) => s.key === svc)) setService(svc);
    }
  }

  // Saved rows may carry "Structure"/"STR"/"HVAC"; map them onto the dropdown keys
  // so the Service field is pre-filled instead of coming up blank on edit.
  function canonicalService(value) {
    const mapped = serviceNames([value])[0] ?? '';
    return TEAM_SERVICES.some((s) => s.key === mapped) ? mapped : (value ?? '');
  }

  function startEdit(p, r) {
    const byName = pool.find((e) => empName(e) === r.name) ?? employeeByName(employees, r.name);
    setProject(projectIdOf(p));
    setService(canonicalService(r.service));
    setMembers([]); setTeamLead('');
    setMember(r.employee || String(byName?._id ?? byName?.id ?? ''));
    setNominatedBy(r.nominatedBy || '');
    setStatus(r.approvalStatus || 'Approved');
    setEditing(r);
    setErr(''); setOk('');
  }

  const sameRow = (a, b) => a.service === b.service && (b.employee ? a.employee === b.employee : a.name === b.name);
  const remove = useMutation({
    mutationFn: async (picks) => {
      const byProject = new Map();
      for (const { project: pid, row } of picks) byProject.set(pid, [...(byProject.get(pid) ?? []), row]);
      for (const [pid, rows] of byProject) {
        const detail = await projectsApi.get(pid);
        const current = teamEntries(detail?.project ?? detail ?? {});
        const next = current.filter((r) => !rows.some((row) => sameRow(r, row)));
        await projectsApi.saveTeamLeads(pid, { principalTeamLeads: toTeamPayload(next) });
      }
      return { removed: picks.length, projects: [...byProject.keys()] };
    },
    onSuccess: (data) => {
      for (const key of ['projects','teams','my-teams','teams-allocation-projects']) queryClient.invalidateQueries({queryKey:[key]});
      for (const pid of data.projects) {
        queryClient.invalidateQueries({ queryKey: ['project-team', pid] });
        queryClient.invalidateQueries({ queryKey: ['project', pid] });
      }
      resetForm();
      setSelected([]);
      setErr('');
      setOk(`${data.removed} team allocation${data.removed === 1 ? '' : 's'} removed.`);
    },
    onError: (e) => { setErr(e.message); setOk(''); },
  });

  const selKey = (p, r) => `${projectIdOf(p)}|${r.service}|${r.employee || r.name}`;
  const isSelected = (p, r) => selected.some((x) => x.key === selKey(p, r));
  function toggleSelected(p, r) {
    const key = selKey(p, r);
    setSelected((prev) => (prev.some((x) => x.key === key) ? prev.filter((x) => x.key !== key) : [...prev, { key, project: p, row: r }]));
  }
  function editSelected() {
    if (selected.length !== 1) { setErr('Tick one allocation in the list below to edit it.'); setOk(''); return; }
    startEdit(selected[0].project, selected[0].row);
    setSelected([]);
  }
  function removeSelected() {
    if (selected.length === 0) { setErr('Tick the allocations to remove in the list below.'); setOk(''); return; }
    const names = selected.map((x) => `${x.row.name || 'member'} (${x.row.service || '—'})`).join(', ');
    if (!window.confirm(`Remove ${selected.length === 1 ? 'this allocation' : `these ${selected.length} allocations`}: ${names}?`)) return;
    remove.mutate(selected.map((x) => ({ project: projectIdOf(x.project), row: x.row })));
  }

  function toggleMember(value) {
    setMembers((prev) => (prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]));
  }

  const save = useMutation({
    mutationFn: async (body) => {
      const detail = await projectsApi.get(body.project);
      const p = detail?.project ?? detail ?? {};
      const current = teamEntries(p);
      const nameOf = (memberId) => empName(pool.find((e) => idOfEmp(e) === memberId) ?? teamLeads.find((e) => idOfEmp(e) === memberId));
      if (editing) {
        const idx = current.findIndex(r => r.service===editing.service && (editing.employee?r.employee===editing.employee:r.name===editing.name));
        const row = { service: body.service, name: nameOf(body.member), employee: body.member, role: idx>=0?current[idx].role:undefined, nominatedBy: body.nominatedBy, approvalStatus: body.status };
        if (idx >= 0) current[idx] = { ...current[idx], ...row };
        else current.push(row);
        const res = await projectsApi.saveTeamLeads(body.project, { principalTeamLeads: toTeamPayload(current) });
        return { ...res, added: 1, skipped: 0 };
      }
      // One row per ticked person; anyone already allocated to this service is skipped (no duplicates).
      let added = 0, skipped = 0;
      for (const memberId of [...new Set(body.members)]) {
        if (current.some((r) => r.service === body.service && r.employee === memberId)) { skipped += 1; continue; }
        current.push({ service: body.service, name: nameOf(memberId), employee: memberId, role: memberId === body.teamLead ? 'Team lead' : undefined, nominatedBy: body.nominatedBy, approvalStatus: body.status });
        added += 1;
      }
      if (!added) return { allocationWarnings: [], added, skipped };
      const res = await projectsApi.saveTeamLeads(body.project, { principalTeamLeads: toTeamPayload(current) });
      return { ...res, added, skipped };
    },
    onSuccess: (data, body) => {
      for (const key of ['projects','teams','my-teams','teams-allocation-projects']) queryClient.invalidateQueries({queryKey:[key]});
      queryClient.invalidateQueries({ queryKey: ['project-team', body.project] });
      queryClient.invalidateQueries({ queryKey: ['project', body.project] });
      const wasEditing = !!editing;
      resetForm();
      setErr('');
      const recorded = wasEditing ? 'Team allocation recorded.' : `${data.added} team allocation${data.added === 1 ? '' : 's'} recorded.`;
      const skippedNote = data.skipped ? ` ${data.skipped} already allocated to this service — skipped.` : '';
      setOk(recorded + skippedNote + (data.allocationWarnings?.length ? ' ' + data.allocationWarnings.join(' ') : ''));
    },
    onError: (e) => {
      setErr(e.message);
      setOk('');
    },
  });

  const refreshAllocation = useMutation({
    mutationFn: () => projectsApi.reconcileTeam(project),
    onSuccess: data => {
      for (const key of ['projects', 'project', 'project-team', 'teams', 'my-teams']) queryClient.invalidateQueries({ queryKey: [key] });
      setErr('');
      setOk(data.allocationWarnings?.length ? data.allocationWarnings.join(' ') : 'Saved team allocations refreshed.');
    },
    onError: e => setErr(e.message),
  });

  function submit(e) {
    e.preventDefault();
    setErr('');
    setOk('');
    if (!project) { setErr('Project is required.'); return; }
    if (!service) { setErr('Service is required.'); return; }
    if (editing ? !member : members.length === 0) { setErr(editing ? 'Team member is required.' : 'Select at least one team member.'); return; }
    save.mutate({ project, service, nominatedBy: nominatedBy || undefined, member, members, teamLead, status });
  }

  return (
    <Panel title="Team allocation" sub="As nominated by the respective department Directors — record the approved allocation here once confirmed.">
      <div className="section-label" style={{ marginTop: 12 }}>Record allocation</div>
      <form onSubmit={submit}>
        <div className="field-grid">
          <div className="form-row">
            <label className="form-label">Project</label>
            <select className="filter-select" style={{ width: '100%' }} disabled={!!editing} value={project} onChange={(e) => setProject(e.target.value)}>
              <option value="">Select project</option>
              {projects.map((p) => <option key={projectIdOf(p)} value={projectIdOf(p)}>{p.name ?? p.code ?? '—'}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label">Service</label>
            <select className="filter-select" style={{ width: '100%' }} value={service} onChange={(e) => setService(e.target.value)}>
              <option value="">Select service</option>
              {service && !TEAM_SERVICES.some((s) => s.key === service) && <option value={service}>{service}</option>}
              {TEAM_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.key}</option>)}
            </select>
          </div>
          {!editing && (
            <div className="form-row">
              <label className="form-label">Team lead</label>
              <EmployeeSelect employees={teamLeads} aria-label="Team lead" className="filter-select" style={{ width: '100%' }} value={teamLead} onChange={(e) => pickTeamLead(e.target.value)} disabled={optsQ.isLoading}>
                <option value="">{optsQ.isLoading ? 'Loading team leads…' : 'Select team lead (adds the whole team)'}</option>
                {teamLeads.map((t) => <option key={idOfEmp(t)} value={idOfEmp(t)}>{empName(t)}{t.designation ? ` · ${t.designation}` : ''} · {t.team?.length ?? 1} people</option>)}
              </EmployeeSelect>
            </div>
          )}
          <div className="form-row">
            <label className="form-label">Nominated by (Director)</label>
            <EmployeeSelect employees={directors} aria-label="Director" getValue={dirName} className="filter-select" style={{ width: '100%' }} value={nominatedBy} onChange={(e) => setNominatedBy(e.target.value)} disabled={optsQ.isLoading}>
              <option value="">{optsQ.isLoading ? 'Loading directors…' : 'Select director'}</option>
              {directors.map((d) => <option key={idOfEmp(d)} value={dirName(d)}>{dirName(d)}{d.designation ? `, ${d.designation}` : ''}</option>)}
            </EmployeeSelect>
          </div>
          {editing ? (
            <div className="form-row">
              <label className="form-label">Team member</label>
              <EmployeeSelect employees={pool} className="filter-select" style={{ width: '100%' }} value={member} onChange={(e) => setMember(e.target.value)}>
                <option value="">Select member</option>
                {pool.map((x) => <option key={idOfEmp(x)} value={idOfEmp(x)}>{empName(x) || x.empId}{x.designation ? ` · ${x.designation}` : ''}</option>)}
              </EmployeeSelect>
            </div>
          ) : (
            <div className="form-row" style={{ gridColumn: '1 / -1' }}>
              <label className="form-label">
                Team members · {members.length} selected
                {members.length > 0 && <button type="button" className="approve-btn" style={{ marginLeft: 8 }} onClick={() => { setMembers([]); setTeamLead(''); }}>Clear</button>}
              </label>
              <EmployeeFilter employees={pool} selectedIds={members} label="Team members">{(all, { search }) => {
                // Checkbox view = the chosen TL's team plus anyone already ticked.
                // Everyone else in the company is reachable only by searching.
                const shown = search ? all : all.filter((x) => teamIds.has(idOfEmp(x)) || members.includes(idOfEmp(x)));
                return (
                <div style={{ display: 'flex', gap: '6px 16px', flexWrap: 'wrap', maxHeight: 260, overflowY: 'auto', padding: 4 }}>
                  {[...shown].sort((a, b) => Number(members.includes(idOfEmp(b))) - Number(members.includes(idOfEmp(a)))).map((x) => (
                    <label key={idOfEmp(x)} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, minWidth: 220 }}>
                      <input type="checkbox" checked={members.includes(idOfEmp(x))} onChange={() => toggleMember(idOfEmp(x))} />
                      {empName(x) || x.empId}{x.designation ? ` · ${x.designation}` : ''}
                    </label>
                  ))}
                  {shown.length === 0 && <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>{search ? 'No people match this search.' : 'Select a team lead to list their team, or search to add anyone else.'}</span>}
                  {!search && shown.length > 0 && <span style={{ flexBasis: '100%', fontSize: 12, color: 'var(--ink-muted)' }}>Need someone outside this team? Search by name or employee ID above.</span>}
                </div>
                );
              }}</EmployeeFilter>
            </div>
          )}
        </div>
        {optsQ.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>Could not load directors and team leads: {optsQ.error.message}</div>}
        {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
        {ok && <p style={{ fontSize: 13, color: 'var(--ink-muted)' }}>{ok}</p>}
        <button type="submit" className="btn-primary" disabled={save.isPending} style={{ marginTop: 8 }}>
          {save.isPending ? 'Saving…' : editing ? 'Save allocation changes' : `Record allocation${members.length ? ` (${members.length})` : ''}`}
        </button>
        {editing&&<button type="button" className="approve-btn" onClick={resetForm}>Cancel edit</button>}
        {!editing && <button type="button" className="approve-btn" disabled={selected.length !== 1} title="Tick one allocation in the list below" onClick={editSelected}>Edit</button>}
        {!editing && <button type="button" className="approve-btn" disabled={selected.length === 0 || remove.isPending} title="Tick allocations in the list below" onClick={removeSelected}>{remove.isPending ? 'Removing…' : `Remove${selected.length > 1 ? ` (${selected.length})` : ''}`}</button>}
        <button type="button" className="approve-btn" disabled={!project || refreshAllocation.isPending} onClick={() => refreshAllocation.mutate()}>Refresh saved team allocations</button>
      </form>
      <div style={{ marginTop: 16 }}>
        <DirectoryControls projects={withTeam} rowsOf={teamEntries} service={dirService} setService={setDirService} myAllocs={myAllocs} employees={pool} loading={false} />
      </div>
      {withTeam.length === 0 ? (
        <EmptyState text="No team allocations recorded yet." />
      ) : (
        withTeam.filter((p) => teamEntries(p).some(matchesService(dirService))).map((p) => (
          <div key={projectIdOf(p)} style={{ marginBottom: 16 }}>
            <div className="section-label">{p.name ?? p.code ?? '—'}</div>
            <DataTable
              columns={[
                { key: 'pick', label: '', render: (r) => <input type="checkbox" aria-label={`Select ${r.name || 'allocation'} (${r.service})`} checked={isSelected(p, r)} onChange={() => toggleSelected(p, r)} /> },
                { key: 'service', label: 'Service' },
                { key: 'nominatedBy', label: 'Nominated by', render: (r) => r.nominatedBy || '—' },
                { key: 'name', label: 'Team member' },
                { key: 'designation', label: 'Designation', render: (r) => designationText(r, pool) },
                { key: 'experience', label: 'Experience', render: (r) => experienceText(r, pool) },
              ]}
              rows={teamEntries(p).filter(matchesService(dirService))}
              emptyText="No team allocations."
            />
          </div>
        ))
      )}

    </Panel>
  );
}

export function DirectoryTab({ myAllocs, activeProjects, activeLoading, canEdit = false }) {
  const myIds = useMemo(
    () => new Set(myAllocs.map(allocProjectId).filter(Boolean).map(String)),
    [myAllocs],
  );
  const projects = useMemo(
    () => (myIds.size === 0 ? activeProjects : activeProjects.filter((p) => myIds.has(projectIdOf(p)))),
    [activeProjects, myIds],
  );
  const empQ = useQuery({
    queryKey: ['employees-coord-dir'],
    queryFn: () => employeesApi.list({}),
  });
  const employees = empQ.data?.items ?? [];

  return (
    <>
      {/* 25 Nov 2026: a SPOC's allocation list already is the service-wise directory
          (filter + Excel), so the separate In-house team panel is not repeated. */}
      {canEdit
        ? <TeamAllocationPanel projects={projects} employees={employees} myAllocs={myAllocs} />
        : <InhouseTeamPanel projects={projects} myAllocs={myAllocs} employees={employees} loading={activeLoading} />}

    </>
  );
}

function CoordinationMeetingsTab() {
  return <SpocMeetings />;
}

function useMyProjectIds(myAllocs, activeProjects) {
  return useMemo(() => {
    const ids = myAllocs.map(allocProjectId).filter(Boolean).map(String);
    if (ids.length > 0) return [...new Set(ids)];
    return (activeProjects ?? []).map((p) => String(p._id ?? p.id ?? '')).filter(Boolean);
  }, [myAllocs, activeProjects]);
}

function DelDrawTab({ myAllocs, activeProjects }) {
  const ids = useMyProjectIds(myAllocs, activeProjects);
  const delsQ = useQuery({ queryKey: ['spoc-dels', ids.join(',')], queryFn: () => deliverablesApi.list({}), enabled: ids.length > 0 });
  const drgsQ = useQuery({ queryKey: ['spoc-drgs', ids.join(',')], queryFn: () => drawingsApi.list({}), enabled: ids.length > 0 });
  const inMine = (r) => {
    const pid = String(r?.project?._id ?? r?.project?.id ?? r?.project ?? r?.projectId ?? '');
    return ids.includes(pid);
  };
  const dels = (delsQ.data?.items ?? []).filter(inMine);
  const drgs = (drgsQ.data?.items ?? []).filter(inMine);
  return (
    <>
      <Panel title="Deliverables (entry top)">
        <DataTable columns={[
          { key: 'title', label: 'Deliverable', render: (r) => r.title ?? r.deliverable ?? r.name ?? '—' },
          { key: 'project', label: 'Project', render: (r) => r?.project?.name ?? '—' },
          { key: 'stage', label: 'Stage' },
          { key: 'status', label: 'Status', render: (r) => r.status ? <StatusPill status={r.status}>{r.status}</StatusPill> : '—' },
        ]} rows={dels} emptyText="No deliverables for your projects yet." />
      </Panel>
      <Panel title="Drawings (log bottom)">
        <DataTable columns={[
          { key: 'drawingNo', label: 'Drawing no' },
          { key: 'title', label: 'Title' },
          { key: 'project', label: 'Project', render: (r) => r?.project?.name ?? '—' },
          { key: 'service', label: 'Service' },
          { key: 'stage', label: 'Stage' },
        ]} rows={drgs} emptyText="No drawings for your projects yet." />
      </Panel>
    </>
  );
}

function RevisionLogTab({ myAllocs, activeProjects }) {
  const ids = useMyProjectIds(myAllocs, activeProjects);
  const revQ = useQuery({ queryKey: ['spoc-revs', ids.join(',')], queryFn: () => revisionsApi.list({}), enabled: ids.length > 0 });
  const rows = (revQ.data?.items ?? []).filter((r) => {
    const pid = String(r?.project?._id ?? r?.project?.id ?? r?.project ?? r?.projectId ?? '');
    return ids.includes(pid);
  });
  return (
    <Panel title="Revision log">
      <DataTable columns={[
        { key: 'title', label: 'Revision', render: (r) => r.title ?? r.revNo ?? r._id ?? '—' },
        { key: 'project', label: 'Project', render: (r) => r?.project?.name ?? '—' },
        { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status ?? '—'}</StatusPill> },
        { key: 'due', label: 'Due', render: (r) => r.due ?? r.dueDate ?? '—' },
      ]} rows={rows} emptyText="No revisions for your projects yet." />
    </Panel>
  );
}

function PendingTab({ myAllocs, activeProjects }) {
  const ids = useMyProjectIds(myAllocs, activeProjects);
  const rfisQ = useQuery({ queryKey: ['spoc-rfis-pending'], queryFn: () => rfiApi.list({}), enabled: ids.length > 0 });
  const revQ = useQuery({ queryKey: ['spoc-revs-pending'], queryFn: () => revisionsApi.list({}), enabled: ids.length > 0 });
  const inMine = (r) => ids.includes(String(r?.project?._id ?? r?.project?.id ?? r?.project ?? r?.projectId ?? ''));
  const rfis = (rfisQ.data?.items ?? []).filter((r) => inMine(r) && String(r.status ?? '').toLowerCase() !== 'closed');
  const revs = (revQ.data?.items ?? []).filter((r) => inMine(r) && String(r.status ?? '').toLowerCase() !== 'cleared');
  return (
    <>
      <Panel title="Pending RFIs (entry top)">
        <DataTable columns={[
          { key: 'type', label: 'Type' },
          { key: 'project', label: 'Project', render: (r) => r?.project?.name ?? '—' },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status ?? '—'}</StatusPill> },
        ]} rows={rfis} emptyText="No pending RFIs." />
      </Panel>
      <Panel title="Follow-up revisions (log bottom)">
        <DataTable columns={[
          { key: 'title', label: 'Revision', render: (r) => r.title ?? r.revNo ?? '—' },
          { key: 'project', label: 'Project', render: (r) => r?.project?.name ?? '—' },
          { key: 'status', label: 'Status' },
        ]} rows={revs} emptyText="No pending revisions." />
      </Panel>
    </>
  );
}

function CoordRfiTab({ myAllocs, activeProjects }) {
  const ids = useMyProjectIds(myAllocs, activeProjects);
  const entriesQ = useQuery({ queryKey: ['spoc-coord-entries'], queryFn: () => spocApi.entriesList({ mine: true }) });
  const rfisQ = useQuery({ queryKey: ['spoc-coord-rfis'], queryFn: () => rfiApi.list({}) });
  const entries = entriesQ.data?.items ?? [];
  const rfis = (rfisQ.data?.items ?? []).filter((r) => ids.includes(String(r?.project?._id ?? r?.project?.id ?? r?.project ?? '')));
  return (
    <>
      <Panel title="Coordination log (entry top)">
        <DataTable columns={[
          { key: 'project', label: 'Project', render: (r) => r?.project?.name ?? '—' },
          { key: 'service', label: 'Service' },
          { key: 'totalHours', label: 'Hours' },
        ]} rows={entries} emptyText="No coordination entries yet." />
      </Panel>
      <Panel title="RFI log (bottom)">
        <DataTable columns={[
          { key: 'type', label: 'Type' },
          { key: 'description', label: 'Description' },
          { key: 'status', label: 'Status' },
        ]} rows={rfis} emptyText="No RFIs for your projects." />
      </Panel>
    </>
  );
}

export default function MyCoordinationPage({ bootstrap, user }) {
  const [tab, setTab] = useState('daily');
  const roleKey = bootstrap?.role?.key;
  const isSuper = SUPER_ROLES.includes(roleKey);
  const userName = user?.name ?? user?.email ?? '';
  const roleLabel = bootstrap?.role?.label ?? roleKey ?? '';

  const allocQ = useQuery({
    queryKey: ['spoc-allocations-mine'],
    queryFn: spocApi.allocationsMine,
  });
  const activeQ = useQuery({
    queryKey: ['projects', 'active-coord'],
    queryFn: () => projectsApi.list({ status: 'Active' }),
  });

  const myAllocs = allocQ.data?.items ?? [];
  const activeProjects = activeQ.data?.items ?? [];

  return (
    <>
      <div className="page-head">
        <div className="page-title">My Coordination</div>
        <div className="page-sub">
          {allocQ.isLoading ? 'Loading…' : `${myAllocs.length} allocated project(s)`}
        </div>
        {userName && (
          <div className="page-sub" style={{ marginTop: 4 }}>
            {userName}{roleLabel ? ` · ${roleLabel}` : ''} · single point of contact to client, architect, and internal teams
          </div>
        )}
        <div className="page-sub" style={{ marginTop: 2 }}>
          Your coordination work, project updates and meetings are visible on the Design Management dashboard.
        </div>
      </div>
      {isSuper && (
        <Panel title="Role note">
          <EmptyState text={`Previewing the coordinator workspace as ${bootstrap?.role?.label ?? roleKey}.`} />
        </Panel>
      )}
      {allocQ.isError && (
        <div className="login-error" role="alert" style={{ display: 'block' }}>
          {allocQ.error.message}
        </div>
      )}
      <CoordinationKpis myAllocs={myAllocs} />
      <Tabs
        tabs={[
          { key: 'daily', label: 'Daily work update' },
          { key: 'services', label: 'Services' },
          { key: 'other', label: 'Other projects' },
          { key: 'handover', label: 'Service handover' },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'handover' && <SpocServiceHandover canSend={roleKey === 'coordinator'} />}
      {tab === 'daily' && <Suspense fallback={<p>Loading daily work…</p>}><SpocDailyWork myAllocs={myAllocs} activeProjects={activeProjects} canWrite={['coordinator', 'design_mgmt_head'].includes(roleKey)} /></Suspense>}
      {tab === 'services' && <SpocServicesPanel myAllocs={myAllocs} canEdit={isSuper || ['coordinator', 'design_mgmt_head', 'technical_director'].includes(roleKey)} />}
      {tab === 'other' && <OtherProjectsTab myAllocs={myAllocs} activeProjects={activeProjects} activeLoading={activeQ.isLoading} />}
    </>
  );
}
