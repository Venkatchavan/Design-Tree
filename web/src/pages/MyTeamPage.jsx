import EmployeeSelect, { EmployeeFilter } from '../components/EmployeeSelect.jsx';
import DirectorTeamsPage from './DirectorTeamsPage.jsx';
import ExtraHoursApprovals from '../components/ExtraHoursApprovals.jsx';
import TeamLoginHours from '../components/TeamLoginHours.jsx';
import LeadTeamMembersPanel from '../components/LeadTeamMembersPanel.jsx';
import DesignTeamPage from './DesignTeamPage.jsx';
import { projectMembers } from '../lib/projectRoster.js';
import { CoordinationPanel } from '../components/ProjectUpdates.jsx';
import SpocMeetings from '../components/meetings/SpocMeetings.jsx';
import { useEffect, useMemo, useState } from 'react';
import { filterProjects } from '../lib/projectSearch.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  bootstrapApi,
  employeesApi,
  meApi,
  projectsApi,
  teamsApi,
  workEntriesApi,
} from '../lib/api.js';
import {
  deliverablesApi,
  drawingsApi,
  recruitmentApi,
  revisionsApi,
  tasksApi,
  teamsMineApi,
} from '../lib/workApi.js';
import { rfiApi } from '../lib/functionsApi.js';
import { billingApi, transmittalsApi } from '../lib/phase3Api.js';
import { meetingsApi } from '../lib/phase4bApi.js';
import { spocApi } from '../lib/spocApi.js';
import { SUPER_ROLES } from '../lib/session.js';
import Panel from '../components/Panel.jsx';
import Tabs from '../components/Tabs.jsx';
import SpocFollowUpPanel from '../components/SpocFollowUpPanel.jsx';
import DataTable from '../components/DataTable.jsx';
import StatusPill, { statusTone } from '../components/StatusPill.jsx';
import Modal from '../components/Modal.jsx';
import EmptyState from '../components/EmptyState.jsx';
import KpiCard from '../components/KpiCard.jsx';
import ReportingTeamPanel from '../components/ReportingTeamPanel.jsx';
import TeamStageHoursPanel from '../components/TeamStageHoursPanel.jsx';
import RevisionNotified from '../components/RevisionNotified.jsx';
import ClientRfiPanel from '../components/ClientRfiPanel.jsx';
import { serviceNames } from '../lib/services.js';
import { useReportingTeam } from '../lib/reportingTeam.js';
import { departmentLabel } from '../lib/services.js';
import { PROCESS_STAGES, manualStage, stageDeliverables } from '../lib/processManual.js';
import { DESIGN_SERVICE_CODES, SERVICE_CODE_LABELS, expandServiceCodes } from '../lib/serviceCodes.js';
import ProjectDeliverables from '../components/ProjectDeliverables.jsx';
import { TeamServiceHandover } from '../components/ServiceHandoverPanel.jsx';
import { DRAWING_SUBMITTED, drawingStatusLabel, drawingSubmissionLabel } from '../lib/drawingStatus.js';

const TL_CHAIN = new Set(['team_lead', 'assoc_technical_director', 'technical_director']);
const REV_CREATE_ROLES = new Set([
  'team_lead',
  'assoc_technical_director',
  'technical_director',
  'qaqc',
  'qa_qc',
  'peer_reviewer',
]);

function isSuper(role) {
  return SUPER_ROLES.includes(role);
}
function canApproveRole(role) {
  return TL_CHAIN.has(role) || isSuper(role);
}
function canDeliverAddRole(role) {
  return role === 'assoc_technical_director' || isSuper(role);
}
function canRevisionCreateRole(role) {
  return REV_CREATE_ROLES.has(role) || isSuper(role);
}
function canRecruitStatusRole(role) {
  return role === 'hr' || isSuper(role);
}

function toneFor(status) {
  const s = String(status ?? '').toLowerCase().replace(/[\s_]+/g, '');
  if (s === 'open') return 'amber';
  if (s === 'resubmitted') return 'teal';
  if (s === 'cleared') return 'forest';
  if (s === 'submitted') return 'teal';
  if (s === 'inprogress' || s === 'in-progress') return 'blueprint';
  return statusTone(status);
}

function wuDisplay(e) {
  return e?.wuNo ?? e?.refNo ?? '—';
}
function empName(e) {
  if (!e) return '—';
  if (typeof e === 'string') return e;
  return [e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || '—';
}
function memberEmp(m) {
  if (!m) return null;
  return typeof m.employee === 'object' && m.employee ? m.employee : null;
}
function memberName(m) {
  const e = memberEmp(m);
  if (e) return empName(e);
  return String(m?.employee ?? '—');
}
function memberId(m) {
  const e = memberEmp(m);
  return String(e?._id ?? e?.id ?? m?.employee ?? '');
}
function fmtDate(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toISOString().slice(0, 10);
}
function projLabel(p) {
  if (!p) return '—';
  if (typeof p === 'string') return p;
  return p.name ?? p.code ?? '—';
}
function idOf(v) {
  if (v == null) return '';
  if (typeof v === 'object') return String(v._id ?? v.id ?? '');
  return String(v);
}
function daysSince(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return Math.max(0, Math.ceil((Date.now() - d.getTime()) / 86400000));
}
function rfiSourceOf(r) {
  const role = String(r.raisedBy?.role ?? '').toLowerCase();
  if (role === 'client') return 'Client';
  if (role === 'architect') return 'Architect';
  return 'Internal';
}
function rfiDisplayStatus(r) {
  return String(r.status ?? '').toLowerCase() === 'responded' ? 'Responded' : 'Pending';
}
function revisionEmployee(r) {
  const a = r.assignedTo;
  if (a && typeof a === 'object') {
    const name = empName(a);
    const desig = a.designation ?? '';
    return desig ? `${name} (${desig})` : name;
  }
  return '—';
}
function revisionSourceOf(name) {
  const t = String(name ?? '');
  if (/architect/i.test(t)) return 'Architect';
  if (/client/i.test(t)) return 'Client';
  if (/pmc/i.test(t)) return 'PMC';
  return 'Internal';
}
function useBootstrapProp(prop) {
  const q = useQuery({ queryKey: ['bootstrap'], queryFn: bootstrapApi, enabled: !prop });
  return prop ?? q.data ?? null;
}

const COORD_SERVICES = ['SMEPF', 'SMEP', 'MEP', 'STR', 'PHE', 'ELE', 'HVAC', 'FIRE', 'BIM', 'GBS', 'Peer Review'];

function StageRequestPanel({ projectId }) {
  const queryClient = useQueryClient();
  const [project, setProject] = useState(projectId ?? '');
  const [service, setService] = useState('');
  const [stage, setStage] = useState('');
  const [remark, setRemark] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const projQ = useQuery({ queryKey: ['projects-team-stage'], queryFn: () => projectsApi.list({ status: 'Active' }) });
  const projects = projQ.data?.items ?? [];
  const save = useMutation({
    mutationFn: (body) => billingApi.saveStage(body),
    onSuccess: () => {
      for(const key of ['billing-stages','project-stages','stage-approvals','billing-status-stages'])queryClient.invalidateQueries({queryKey:[key]});
      setProject(projectId ?? ''); setService(''); setStage(''); setRemark(''); setErr('');
      setMsg('Stage completion requested — sent to SPOC for final confirm.');
    },
    onError: (e) => { setErr(e.message); setMsg(''); },
  });
  return (
    <Panel title="Stage completed — request to SPOC" sub="For all PTLs. Goes to the SPOC for final approval, then Admin billing.">
      <div className="field-grid">
        <div className="form-row">
          <label className="form-label">Project</label>
          <select className="filter-select" style={{ width: '100%' }} disabled={!!projectId} value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">Select project</option>
            {projects.map((p) => <option key={p._id ?? p.id} value={p._id ?? p.id}>{p.name ?? p.code ?? '—'}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label className="form-label">Service</label>
          <select className="filter-select" style={{ width: '100%' }} value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">Select service</option>
            {COORD_SERVICES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label className="form-label">Stage</label>
          <select className="filter-select" style={{ width: '100%' }} value={stage} onChange={(e) => setStage(e.target.value)}>
            <option value="">Select stage</option>
            {['CD', 'SD', 'DD', 'TD', 'GFC'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>
      <div className="form-row" style={{ marginTop: 8 }}>
        <label className="form-label">Remark (optional)</label>
        <input className="form-input" value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Completion note" />
      </div>
      {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
      {msg && <p style={{ fontSize: 13, color: 'var(--ink-muted)' }}>{msg}</p>}
      <button type="button" className="btn-primary" disabled={save.isPending || !project} style={{ marginTop: 8 }}
        onClick={() => save.mutate({ project, service: service || undefined, stage: stage || undefined, requestCompletion: true, ptlRemark: remark || undefined })}>
        {save.isPending ? 'Sending…' : 'Request completion'}
      </button>
    </Panel>
  );
}

function ProposeCoordinatorPanel() {
  const queryClient = useQueryClient();
  const [project, setProject] = useState('');
  const [coordinator, setCoordinator] = useState('');
  const [services, setServices] = useState([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const projQ = useQuery({ queryKey: ['projects-team-coord'], queryFn: () => projectsApi.list({ status: 'Active' }) });
  const empQ = useQuery({ queryKey: ['employees-team-coord'], queryFn: () => employeesApi.list({}) });
  const projects = projQ.data?.items ?? [];
  const employees = empQ.data?.items ?? [];
  const coordinators = useMemo(() => {
    const list = employees.filter((e) =>
      /coordinator|spoc/i.test(`${e.designation ?? ''} ${e.department ?? ''}`),
    );
    return list.length > 0 ? list : employees;
  }, [employees]);
  function toggle(s) {
    setServices((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  }
  const save = useMutation({
    mutationFn: (body) => spocApi.proposeAllocation(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['spoc-allocations-mine'] });
      setProject(''); setCoordinator(''); setServices([]); setErr(''); setMsg('Coordinator proposed — DMH/Admin will approve.');
    },
    onError: (e) => { setErr(e.message); setMsg(''); },
  });
  return (
    <Panel title="Propose coordinator (PL)" sub="Team Leads add / select a coordinator for a project. Lands as Proposed for DMH/Admin approval.">
      <div className="field-grid">
        <div className="form-row">
          <label className="form-label">Project</label>
          <select className="filter-select" style={{ width: '100%' }} value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">Select project</option>
            {projects.map((p) => <option key={p._id ?? p.id} value={p._id ?? p.id}>{p.name ?? p.code ?? '—'}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label className="form-label">Coordinator</label>
          <EmployeeSelect employees={coordinators} className="filter-select" style={{ width: '100%' }} value={coordinator} onChange={(e) => setCoordinator(e.target.value)}>
            <option value="">Select coordinator</option>
            {coordinators.map((e) => <option key={e._id ?? e.id} value={e._id ?? e.id}>{empName(e)}{e.designation ? ` · ${e.designation}` : ''}</option>)}
          </EmployeeSelect>
        </div>
      </div>
      <div className="form-row" style={{ marginTop: 8 }}>
        <label className="form-label">Services</label>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {COORD_SERVICES.map((s) => (
            <label key={s} className="form-label" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={services.includes(s)} onChange={() => toggle(s)} />
              {s}
            </label>
          ))}
        </div>
      </div>
      {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
      {msg && <p style={{ fontSize: 13, color: 'var(--ink-muted)' }}>{msg}</p>}
      <button
        type="button"
        className="btn-primary"
        disabled={save.isPending || !project || !coordinator}
        style={{ marginTop: 8 }}
        onClick={() => save.mutate({ project, coordinator, services })}
      >
        {save.isPending ? 'Proposing…' : 'Propose coordinator'}
      </button>
    </Panel>
  );
}

// Extra-hours approvals sit under every My Team view; they render only when
// someone in the caller's reporting chain has logged extra hours.
// 13 Nov 2026: Extra hours approvals no longer repeat under every My Team tab.
// Pages with tabs show it under Team work monitoring only; the single-view
// pages (design team, AD / TD) keep it at the end.
export default function MyTeamPage(props) {
  return <MyTeamBody {...props}/>;
}

function MyTeamBody(props) {
  const standalone = !props.projectId && !props.projectWorkspace;
  const role=props.bootstrap?.role?.key;
  // 04 Dec 2026 (Due Date Tracking): the Design Management Head monitors every SPOC's follow-ups, read-only.
  const followUps = standalone && role === 'design_mgmt_head' && <SpocFollowUpPanel title="SPOC Pending & Follow-ups" />;
  if (props.bootstrap?.capabilities?.designTeam) return <><DesignTeamPage />{standalone && <ExtraHoursApprovals/>}{followUps}</>;
  if (['associate_director','technical_director'].includes(role)) return <><DirectorTeamsPage/>{standalone && <TeamStageHoursPanel/>}{standalone && <ExtraHoursApprovals/>}</>;
  // ATDs, the ED and department heads also get their saved reporting team (only
  // rendered when that chain has people). 06 Nov 2026: PTL / TL / Sr. TL no longer
  // get the Project team log here; it repeated the Assign Work team list.
  // 25 Nov 2026: nor do ATDs — the log and Projects panels repeated under Assign
  // work (List of deliverables, Assign task, Work assigned by me) and the My team
  // overview. ATDs keep the full log on their People tab.
  return <><WorkingTeamPage {...props}/>{!props.projectId && !props.projectWorkspace && !['team_lead', 'assoc_technical_director'].includes(role) && <DirectorTeamsPage embedded/>}{followUps}</>;
}

function WorkingTeamPage({ bootstrap: bootstrapProp, projectId, projectWorkspace = false }) {
  const bootstrap = useBootstrapProp(bootstrapProp);
  const role = bootstrap?.role?.key ?? '';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const superUser = isSuper(role);
  const canApprove = canApproveRole(role);
  const canDeliverAdd = canDeliverAddRole(role);
  const canRevCreate = canRevisionCreateRole(role);
  const canRecruitStatus = canRecruitStatusRole(role);

  const [revisionTab,setRevisionTab]=useState('log');
  const [tab, setTab] = useState(projectWorkspace || ['team_lead', 'assoc_technical_director'].includes(role) ? 'overview' : 'assign');
  const [selId, setSelId] = useState('');
  const [allocOpen, setAllocOpen] = useState(false);
  const [decideEntry, setDecideEntry] = useState(null);
  const [openKpi, setOpenKpi] = useState('');
  const [projectSearch, setProjectSearch] = useState('');

  const meQ = useQuery({ queryKey: ['me'], queryFn: meApi });
  const me = meQ.data?.user ?? meQ.data ?? null;
  const meId = String(me?._id ?? me?.id ?? '');
  const myEmpId = me?.employee ? String(typeof me.employee === 'object' ? (me.employee._id ?? me.employee.id ?? '') : me.employee) : '';
  const empQ = useQuery({
    queryKey: ['employee-self', myEmpId],
    queryFn: () => employeesApi.get(myEmpId),
    enabled: !!myEmpId,
    retry: false,
  });
  const selfEmployee = empQ.data?.employee ?? null;

  const teamsQ = useQuery({
    queryKey: ['my-teams', { role, super: superUser }],
    queryFn: () => (superUser ? teamsApi.list() : teamsMineApi.list()),
    refetchInterval: 10000,
  });
  const teams = useMemo(() => {
    const d = teamsQ.data;
    if (!d) return [];
    if (Array.isArray(d)) return d;
    const rows = d.items ?? d.teams ?? [];
    return projectId ? rows.filter(t => (t.projects ?? []).some(p => idOf(p) === String(projectId))) : rows;
  }, [teamsQ.data, projectId]);
  // Project team tab: a project is picked from a dropdown; nothing is listed until then.
  const [teamProjectPick, setTeamProjectPick] = useState('');
  const teamTabProjects = useMemo(
    () => [...new Map(teams.flatMap((t) => (t.projects ?? []).map((p) => [idOf(p), p]))).values()],
    [teams],
  );
  const pickedTeamProjectId = teamProjectPick || (teamTabProjects.length === 1 ? idOf(teamTabProjects[0]) : '');

  const selectedTeam = useMemo(() => {
    if (teams.length === 0) return null;
    if (selId) {
      const hit = teams.find((t) => String(t.scopeKey ?? t._id ?? t.id) === String(selId));
      if (hit) return hit;
    }
    return teams[0];
  }, [teams, selId]);
  const selectedId = selectedTeam ? String(selectedTeam._id ?? selectedTeam.id) : '';
  const selectedKey = selectedTeam ? String(selectedTeam.scopeKey ?? selectedTeam._id ?? selectedTeam.id) : '';
  const scopedProjectId = projectId || (role === 'assoc_technical_director' ? idOf(selectedTeam?.projects?.[0]) : undefined);
  const teamProjects = (selectedTeam?.projects ?? []).filter(p => !projectId || idOf(p) === String(projectId));
  const teamProjectIds = useMemo(
    () => new Set(teamProjects.map((p) => String(p._id ?? p.id))),
    [teamProjects],
  );
  const members = selectedTeam?.members ?? [];
  // 02 Nov 2026: TLs / Sr TLs / ATDs also see the team saved for them from the
  // company employee list (reporting links), not only project allocations.
  const reportingTeamQ = useReportingTeam(['team_lead', 'assoc_technical_director'].includes(role) && !projectWorkspace);
  // 13 Nov 2026: a TL's saved reporting chain can reach people of another service
  // (e.g. F&LS under a Structure TL); a TL sees only their own service's people.
  // 27 Nov 2026: TL, PTL and ATD alike see only their own service's people,
  // work items and drawings.
  const myServices = useMemo(
    () => (['team_lead', 'assoc_technical_director'].includes(role) ? serviceNames([selfEmployee?.department]) : []),
    [role, selfEmployee?.department],
  );
  const reportingPeople = useMemo(() => {
    const all = reportingTeamQ.data?.employees ?? [];
    const mine = myServices;
    if (!mine.length) return all;
    return all.filter((e) => {
      const theirs = serviceNames([e.department]);
      return !theirs.length || theirs.some((svc) => mine.includes(svc));
    });
  }, [reportingTeamQ.data, myServices]);
  const teamMemberCount = new Set([
    ...members.map((m) => idOf(m.employee ?? m)),
    ...reportingPeople.map((e) => idOf(e)),
  ].filter(Boolean)).size;

  const entriesQ = useQuery({
    queryKey: ['team-work-entries', selectedKey, scopedProjectId],
    queryFn: () => workEntriesApi.list({ team: selectedId || undefined, project: scopedProjectId }),
    // A TL's team also comes from the reporting chain, so the list loads
    // even when no saved Team is selected.
    enabled: !!selectedId || role === 'team_lead',
    refetchInterval: 15000,
  });
  const entries = useMemo(() => {
    const all = entriesQ.data?.items ?? [];
    if (!myServices.length) return all;
    return all.filter((e) => {
      const theirs = serviceNames([e.employee?.department ?? e.service]);
      return !theirs.length || theirs.some((svc) => myServices.includes(svc));
    });
  }, [entriesQ.data, myServices]);

  const tasksQ = useQuery({ queryKey: ['tasks'], queryFn: () => tasksApi.list({}) });
  const allTasks = tasksQ.data?.items ?? [];
  const myAssignedTasks = useMemo(
    () =>
      allTasks.filter((t) => {
        const cb = t.createdBy;
        const cbId = typeof cb === 'object' && cb ? String(cb._id ?? cb.id ?? '') : String(cb ?? '');
        return cbId && meId && cbId === meId;
      }),
    [allTasks, meId],
  );

  const revQ = useQuery({ queryKey: ['revisions'], queryFn: () => revisionsApi.list({}) });
  const allRevisions = revQ.data?.items ?? [];
  const teamRevisions = useMemo(() => {
    if (teamProjectIds.size === 0) return [];
    return allRevisions.filter((r) => teamProjectIds.has(idOf(r.project)));
  }, [allRevisions, teamProjectIds]);

  const delivQ = useQuery({ queryKey: ['deliverables'], queryFn: () => deliverablesApi.list({}) });
  const allDeliverables = delivQ.data?.items ?? [];
  const teamDeliverables = useMemo(() => {
    if (teamProjectIds.size === 0) return [];
    return allDeliverables.filter((d) => teamProjectIds.has(idOf(d.project)));
  }, [allDeliverables, teamProjectIds]);

  // Refreshes so drawings the team submits, and their status, show up without a reload.
  const drawingsQ = useQuery({ queryKey: ['drawings'], queryFn: () => drawingsApi.list({}), refetchInterval: 15000 });
  const allDrawings = drawingsQ.data?.items ?? [];
  // Only drawings of the selected team's design service(s). A drawing with no
  // service, or a team with no design service (QA/QC, QS…), is not narrowed.
  const teamServiceCodes = useMemo(
    () => expandServiceCodes([selectedTeam?.service]).filter((c) => DESIGN_SERVICE_CODES.includes(c)),
    [selectedTeam?.service],
  );
  const teamDrawings = useMemo(() => {
    if (teamProjectIds.size === 0) return [];
    return allDrawings.filter((d) => teamProjectIds.has(idOf(d.project))
      && (!teamServiceCodes.length || !d.service || expandServiceCodes([d.service]).some((c) => teamServiceCodes.includes(c))));
  }, [allDrawings, teamProjectIds, teamServiceCodes]);

  const recruitQ = useQuery({
    queryKey: ['recruitment-mine'],
    queryFn: () => recruitmentApi.list({ mine: true }),
  });
  const myRecruit = (recruitQ.data?.items ?? []).filter(r => !projectId || idOf(r.project) === String(projectId));

  const trQ = useQuery({ queryKey: ['transmittals-team'], queryFn: () => transmittalsApi.teamScope() });
  const teamTransmittals = useMemo(() => {
    const all = trQ.data?.items ?? [];
    if (teamProjectIds.size === 0) return [];
    return all.filter((t) => {
      const p = t.drawing?.project;
      return teamProjectIds.has(String(p?._id ?? p ?? ''));
    });
  }, [trQ.data, teamProjectIds]);
  const transmittedDrawingIds = useMemo(
    () => new Set(teamTransmittals.map((t) => String(t.drawing?._id ?? t.drawing ?? ''))),
    [teamTransmittals],
  );
  const ackedDrawingIds = useMemo(
    () => new Set(teamTransmittals.filter((t) => String(t.status ?? '') === 'Acknowledged').map((t) => String(t.drawing?._id ?? t.drawing ?? ''))),
    [teamTransmittals],
  );

  const rfisQ = useQuery({ queryKey: ['rfis-team'], queryFn: () => rfiApi.list({}) });
  const teamRfis = useMemo(() => {
    const all = rfisQ.data?.items ?? [];
    if (teamProjectIds.size === 0) return [];
    return all.filter((r) => r.kind !== 'client' && teamProjectIds.has(String(r.project?._id ?? r.project ?? '')));
  }, [rfisQ.data, teamProjectIds]);
  const meetingsQ = useQuery({ queryKey: ['meetings-team'], queryFn: () => meetingsApi.list({}) });
  const teamMeetings = useMemo(() => {
    const all = meetingsQ.data?.items ?? [];
    if (teamProjectIds.size === 0) return [];
    return all.filter((m) => teamProjectIds.has(String(m.project?._id ?? m.project ?? ''))).slice(0, 50);
  }, [meetingsQ.data, teamProjectIds]);
  const openRfis = useMemo(
    () => teamRfis.filter((r) => ['open', 'responded'].includes(String(r.status ?? '').toLowerCase())),
    [teamRfis],
  );
  const awaitingRfis = openRfis;

  const delivLogQ = useQuery({
    queryKey: ['deliverables-log', selectedId],
    queryFn: () =>
      deliverablesApi.log(
        teamProjects[0] ? { project: teamProjects[0]._id ?? teamProjects[0].id } : {},
      ),
    enabled: teamProjects.length > 0,
  });
  const delivLog = delivLogQ.data?.items ?? delivLogQ.data?.log ?? [];

  const weekRange = useMemo(() => {
    const now = new Date();
    const day = (now.getDay() + 6) % 7;
    const mon = new Date(now);
    mon.setDate(now.getDate() - day);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    const f = (d) => `${String(d.getDate()).padStart(2, '0')}-${d.toLocaleString('en-GB', { month: 'short' })}-${d.getFullYear()}`;
    return { mon, sun, label: `Week of ${f(mon)} – ${f(sun)}` };
  }, []);

  const weekHours = useMemo(() => {
    const map = new Map();
    for (const e of entries) {
      const d = e.date ? new Date(e.date) : null;
      if (!d || Number.isNaN(d.getTime())) continue;
      if (d < weekRange.mon || d > weekRange.sun) continue;
      const emp = e.employee;
      const key = typeof emp === 'object' && emp ? String(emp._id ?? emp.id ?? empName(emp)) : String(emp ?? '—');
      const label = typeof emp === 'object' && emp ? empName(emp) : String(emp ?? '—');
      const roleLabel = typeof emp === 'object' && emp ? (emp.designation ?? emp.role ?? '—') : '—';
      const cur = map.get(key) ?? { id: key, name: label, role: roleLabel, hours: 0, count: 0, statuses: [], pendingIds: [] };
      cur.hours += Number(e.hours ?? 0);
      cur.count += 1;
      const st = String(e.status ?? 'Pending').toLowerCase();
      cur.statuses.push(st);
      if (st === 'pending') cur.pendingIds.push(e._id);
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => b.hours - a.hours);
  }, [entries, weekRange]);

  const weekHoursTotal = weekHours.reduce((s, r) => s + r.hours, 0);

  // Roster grouped by seniority for the team + assign views.
  const roleGroups = useMemo(() => {
    const groups = { Senior: [], Junior: [], Drafter: [], Other: [] };
    for (const m of members) {
      const e = memberEmp(m);
      const desig = String(e?.designation ?? '');
      if (/senior/i.test(desig)) groups.Senior.push(m);
      else if (/junior/i.test(desig)) groups.Junior.push(m);
      else if (/draft/i.test(desig)) groups.Drafter.push(m);
      else groups.Other.push(m);
    }
    return [
      { key: 'Senior designers', members: groups.Senior },
      { key: 'Junior designers', members: groups.Junior },
      { key: 'Drafters', members: groups.Drafter },
      ...(groups.Other.length > 0 ? [{ key: 'Other roles', members: groups.Other }] : []),
    ].filter((g) => g.members.length > 0);
  }, [members]);

  function expText(e) {
    const exp = e?.experience;
    if (exp == null || exp === '') return '';
    const t = String(exp).trim();
    return /yr|year/i.test(t) ? `${t} exp.` : `${t} yrs exp.`;
  }

  // Hours per project+stage this week for the efficiency panel.
  const efficiencyRows = useMemo(() => {
    const map = new Map();
    for (const e of entries) {
      const d = e.date ? new Date(e.date) : null;
      if (!d || Number.isNaN(d.getTime())) continue;
      if (d < weekRange.mon || d > weekRange.sun) continue;
      const p = e.project;
      const pname = typeof p === 'object' && p ? (p.name ?? '—') : String(p ?? '');
      const key = `${pname}||${e.stage ?? '—'}`;
      const cur = map.get(key) ?? { project: pname, stage: e.stage ?? '—', hours: 0 };
      cur.hours += Number(e.hours ?? 0);
      map.set(key, cur);
    }
    const internal = { project: 'Internal / non-billable', stage: '—', hours: 0 };
    const rows = [...map.values()].map((r) => ({ ...r, hours: Math.round(r.hours) }));
    if (internal.hours > 0) rows.push(internal);
    return rows;
  }, [entries, weekRange]);

  const pendingEntries = useMemo(
    () => entries.filter((e) => String(e.status ?? '').toLowerCase() === 'pending'),
    [entries],
  );
  const openRevisions = useMemo(
    () => teamRevisions.filter((r) => String(r.status ?? '').toLowerCase() !== 'cleared'),
    [teamRevisions],
  );

  const decide = useMutation({
    mutationFn: ({ id, status, remark }) => workEntriesApi.decide(id, { status, remark }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['team-work-entries'] });
      queryClient.invalidateQueries({ queryKey: ['work-entries'] });
      setDecideEntry(null);
    },
  });

  const [drawingAction, setDrawingAction] = useState(null);
  const drawingStatus = useMutation({
    mutationFn: ({ id, status, remark, awaitingOn }) => drawingsApi.update(id, { status, statusRemark: remark ?? '', ...(awaitingOn ? { awaitingOn } : {}) }),
    onSuccess: () => {
      setDrawingAction(null);
      queryClient.invalidateQueries({ queryKey: ['drawings'] });
      queryClient.invalidateQueries({ queryKey: ['drawings-recent'] });
      queryClient.invalidateQueries({ queryKey: ['project-drawings'] });
    },
  });

  const bulkApprove = useMutation({
    mutationFn: async (ids) => {
      for (const id of ids) {
        await workEntriesApi.decide(id, { status: 'Approved' });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['team-work-entries'] });
      queryClient.invalidateQueries({ queryKey: ['work-entries'] });
    },
  });

  const [revisionAction, setRevisionAction] = useState(null);
  const revStatus = useMutation({
    mutationFn: ({ id, status, note }) => revisionsApi.setStatus(id, status, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['revisions'] });
      queryClient.invalidateQueries({ queryKey: ['revisions-mine'] });
      setRevisionAction(null);
    },
  });

  const [showAllWeekly, setShowAllWeekly] = useState(false);

  const isTL = role === 'team_lead';
  const isATD = role === 'assoc_technical_director';
  // 27 Nov 2026: ATD, PTL and TL get the same dashboard features and permissions.
  const isLeadView = isTL || isATD;
  const emailRows = teamRevisions.flatMap((r) => (r.emailLog ?? []).map((line, i) => ({
    key: `${String(r._id ?? '')}-${i}`,
    revision: r.drawing ?? r.details ?? '—',
    project: projLabel(r.project),
    line,
    when: r.createdAt,
  })));
  const workspaceTabs = isLeadView
    ? [
      { key: 'overview', label: 'Overview' },
      { key: 'team', label: 'Project & team' },
      { key: 'monitoring', label: 'Team work monitoring' },
      { key: 'assign', label: 'Assign work' },
      { key: 'awaiting', label: 'Awaiting response' },
      { key: 'client-rfis', label: 'Client RFIs' },
      { key: 'deliverables', label: 'List of deliverables' },
      { key: 'revisions', label: 'Revision log' },
      { key: 'revision-entry', label: 'Revision entry' },
      { key: 'drawings', label: 'Drawing register' },
      { key: 'transmittal', label: 'Transmittal status' },
      { key: 'recruitment', label: 'Recruitment requests' },
    ]
    : [
      { key: 'overview', label: 'Overview' },
      { key: 'team', label: 'Project & team' },
      { key: 'monitoring', label: 'Team work monitoring' },
      { key: 'assign', label: 'Assign work' },
      { key: 'deliverables', label: 'Deliverables' },
      { key: 'awaiting', label: 'Awaiting response' },
      { key: 'revisions', label: 'Revision log' },
      { key: 'drawings', label: 'Drawing register' },
      { key: 'recruitment', label: 'Recruitment requests' },
    ];

  const allTabs = (isTL || isATD) ? (projectWorkspace ? [...workspaceTabs.filter(t => t.key !== 'assign'), { key: 'meetings', label: 'Meetings' }, { key: 'completion', label: 'Stage completion' }] : [
      { key: 'overview', label: 'Overview' },
      { key: 'team', label: 'Project & team' },
      { key: 'monitoring', label: 'Team work monitoring' },
      { key: 'assign', label: 'Assign work' },
      { key: 'deliverables', label: 'Deliverables' },
      { key: 'awaiting', label: 'Awaiting response' },
      { key: 'client-rfis', label: 'Client RFIs' },
      { key: 'revision', label: 'Revision' },
      { key: 'drawings', label: 'Drawing register' },
      { key: 'recruitment', label: 'Recruitment requests' },
      ...(isLeadView ? [{ key: 'login-hours', label: 'Login hours' }] : []),
      ...(isATD ? [{ key: 'people', label: 'People' }] : []),
    ]) : workspaceTabs;
  // The Team Lead keeps the list of deliverables (with its log) under Assign work.
  const tabs = isTL && !projectWorkspace ? allTabs.filter((t) => t.key !== 'deliverables') : allTabs;
  // 01 Dec 2026: a lead with several teams (one per project) sees every running project here,
  // not only the selected team's; clicking one switches the page to that project's team.
  const activeProjects = useMemo(() => {
    const seen = new Map();
    for (const t of teams) {
      for (const p of t.projects ?? []) {
        const pid = idOf(p);
        if (!pid || seen.has(pid) || String(p.status ?? '') === 'Completed') continue;
        if (projectId && pid !== String(projectId)) continue;
        seen.set(pid, { ...p, teamKey: String(t.scopeKey ?? t._id ?? t.id) });
      }
    }
    return [...seen.values()];
  }, [teams, projectId]);
  const openRevisionCount = openRevisions.length;

  function projectFlag(p) {
    if (String(p.status ?? '').toLowerCase().includes('delay')) return 'Behind schedule';
    const n = teamRevisions.filter((r) => idOf(r.project) === String(p._id ?? p.id) && String(r.status ?? '').toLowerCase() !== 'cleared').length;
    return n > 0 ? `${n} open flag${n === 1 ? '' : 's'}` : 'None';
  }

  // One "Team work items" list, shown on the Overview dashboard and under
  // Team work monitoring, from the same query, so the two always match.
  const pickedTeamProject = teamTabProjects.find((p) => idOf(p) === pickedTeamProjectId) ?? null;
  const teamWorkItemsPanel = (
    <Panel title="Team work items" sub="Every current work update across my team — take action on anything pending">
      {entriesQ.isLoading ? (
        <EmptyState text="Loading…" />
      ) : entriesQ.isError ? (
        <div className="login-error" role="alert" style={{ display: 'block' }}>{entriesQ.error.message}</div>
      ) : (
        <DataTable
          columns={[
            { key: 'wu', label: 'WU no.', render: (e) => wuDisplay(e) },
            { key: 'employee', label: 'Employee', render: (e) => empName(e.employee) },
            { key: 'project', label: 'Project', render: (e) => projLabel(e.project) },
            { key: 'stage', label: 'Stage', render: (e) => e.stage ?? '—' },
            { key: 'deliverable', label: 'Deliverable', render: (e) => e.deliverable ?? e.taskActivity ?? '—' },
            {
              key: 'status',
              label: 'Status',
              render: (e) => <StatusPill tone={toneFor(e.status)}>{e.status === 'Needs Attention' ? 'Revise' : (e.status ?? '—')}</StatusPill>,
            },
            {
              key: 'actions',
              label: '',
              render: (e) => String(e.status ?? '').toLowerCase() === 'pending' ? (
                <button type="button" className="approve-btn" onClick={() => setDecideEntry(e)}>
                  Take action
                </button>
              ) : '—',
            },
          ]}
          rows={entries}
          emptyText="No work items for this team."
        />
      )}
    </Panel>
  );

  // Each KPI card opens a dropdown listing what its number counts.
  const teamMemberRows = [...new Map([
    ...members.map((m) => [memberId(m), { id: memberId(m), text: memberName(m), tag: memberEmp(m)?.designation ?? '' }]),
    ...reportingPeople.map((e) => [idOf(e), { id: idOf(e), text: empName(e), tag: e.designation ?? '' }]),
  ].filter(([key]) => key)).values()];
  const kpiCards = [
    { key: 'projects', label: 'Active projects', value: activeProjects.length, accent: 'blueprint', empty: 'No active projects',
      rows: activeProjects.map((p) => ({ id: idOf(p), text: projLabel(p), tag: p.code ?? p.jobNumber ?? '', teamKey: teams.length > 1 ? p.teamKey : undefined, current: p.teamKey === selectedKey })) },
    { key: 'members', label: 'Team members', value: teamMemberCount, accent: 'forest', empty: 'No team members', rows: teamMemberRows },
    { key: 'pending', label: 'Pending review', value: pendingEntries.length, accent: 'amber', empty: 'Nothing pending review',
      rows: pendingEntries.map((e) => ({ id: idOf(e), text: `${wuDisplay(e)} · ${empName(e.employee)}`, tag: projLabel(e.project) })) },
    { key: 'rfis', label: 'Awaiting response', value: openRfis.length, accent: 'rust', empty: 'No open RFIs',
      rows: openRfis.map((r) => ({ id: idOf(r), text: [r.type, r.description].filter(Boolean).join(' · ') || 'RFI', tag: projLabel(r.project) })) },
    { key: 'revisions', label: 'Open revisions', value: openRevisionCount, accent: 'violet', empty: 'No open revisions',
      rows: openRevisions.map((r) => ({ id: idOf(r), text: r.drawing ?? r.details ?? 'Revision', tag: projLabel(r.project) })) },
  ];

  return (
    <>
      <div className="page-head">
        <div className="page-title">{projectWorkspace ? 'Project team workspace' : isTL || isATD ? 'My team' : 'My projects and team'}</div>
        <div className="page-sub">
          {(() => {
            // 7 Dec 2026: the heading names the person signed in (e.g. Madhu C on an
            // ATD dashboard), not the project's team lead — a project team led by a
            // TL under the ATD used to put the TL's name here. The team lead is shown
            // separately when it is someone else.
            const team = selectedTeam ?? teamsQ.data?.items?.[0] ?? null;
            const lead = team?.lead;
            const leadName = (lead && typeof lead === 'object' ? [lead.firstName, lead.lastName].filter(Boolean).join(' ') : lead) || '';
            const selfName = selfEmployee ? empName(selfEmployee)
              : me?.employee && typeof me.employee === 'object' ? empName(me.employee)
              : me ? (me.name || empName(me)) : '';
            const roleLabel = bootstrap?.role?.label ?? role;
            if (!team) return me ? `${selfName} · ${roleLabel}` : (teamsQ.isLoading ? 'Loading…' : `role ${role || '—'}`);
            const service = team.service ?? 'Structural';
            if (superUser || !selfName || selfName === '—') return `${leadName || 'Team Lead'} · ${service}`;
            const sameAsLead = leadName && leadName.trim().toLowerCase() === selfName.trim().toLowerCase();
            return `${selfName} · ${roleLabel} · ${service}${leadName && !sameAsLead ? ` · Team lead: ${leadName}` : ''}`;
          })()}
        </div>
      </div>
      {teamsQ.isError && (
        <div className="login-error" role="alert" style={{ display: 'block' }}>
          {teamsQ.error.message}
        </div>
      )}
      {teams.length > 1 && (
        <div className="form-row" style={{ maxWidth: 360 }}>
          <label className="form-label">Team</label>
          <select
            className="filter-select"
            style={{ width: '100%' }}
            value={selectedKey}
            onChange={(e) => setSelId(e.target.value)}
          >
            {teams.map((t) => (
              <option key={String(t.scopeKey ?? t._id ?? t.id)} value={String(t.scopeKey ?? t._id ?? t.id)}>
                {[t.name, t.service, t.projects?.[0]?.jobNumber].filter(Boolean).join(' · ') || '—'}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="kpi-grid cols-5">
        {kpiCards.map((card) => (
          <KpiCard key={card.key} label={card.label} value={card.value} accent={card.accent} open={openKpi === card.key} onClick={() => setOpenKpi((current) => (current === card.key ? '' : card.key))}>
            {card.rows.length ? (
              <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                {card.rows.map((row, i) => (
                  <div key={`${row.id}-${i}`} className="kpi-drop-row"
                    {...(row.teamKey ? { role: 'button', tabIndex: 0, title: 'Show the team for this project',
                      onClick: (event) => { event.stopPropagation(); setSelId(row.teamKey); setOpenKpi(''); },
                      onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.stopPropagation(); setSelId(row.teamKey); setOpenKpi(''); } } } : {})}
                    style={row.teamKey ? { cursor: 'pointer', fontWeight: row.current ? 600 : undefined } : undefined}>
                    <span>{row.text}</span>
                    {row.tag ? <b>{row.tag}</b> : null}
                  </div>
                ))}
              </div>
            ) : <div className="kpi-drop-row">{card.empty}</div>}
          </KpiCard>
        ))}
      </div>
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      {tab === 'people' && isATD && <DirectorTeamsPage />}
      {tab === 'login-hours' && isLeadView && <TeamLoginHours />}
      {tab==='revision'&&<Tabs tabs={[{key:'entry',label:'Revision entry'},{key:'log',label:'Revision log'}]} active={revisionTab} onChange={setRevisionTab}/>}
      {/* 13 Nov 2026: coordination items belong to the Overview tab only. */}
      {tab === 'overview' && (!isATD || selectedTeam) && <CoordinationPanel projectId={scopedProjectId} service={selectedTeam?.service}/>}
      {/* 17 Nov 2026: handovers the SPOC sent to this team's service. */}
      {tab === 'overview' && (isTL || isATD) && <TeamServiceHandover projectId={scopedProjectId} />}
      {tab === 'client-rfis' && <ClientRfiPanel mode="lead" />}
      {tab === 'completion' && projectWorkspace && <StageRequestPanel projectId={projectId} />}
      {tab === 'meetings' && <SpocMeetings projectId={projectId} readOnly />}
      <>
          {tab === 'overview' && (
            <>
              <Panel title="My projects" search={teamProjects.length ? { value: projectSearch, onChange: setProjectSearch } : undefined}>
                {teamProjects.length === 0 ? (
                  <EmptyState text="No projects linked to this team." />
                ) : (
                  <DataTable
                    columns={[
                      { key: 'name', label: 'Project', render: (p) => p.name ?? '—' },
                      { key: 'branch', label: 'Branch', render: (p) => p.branch ?? '—' },
                      {
                        key: 'status',
                        label: 'Status',
                        render: (p) => <StatusPill tone={toneFor(p.status)}>{p.status ?? '—'}</StatusPill>,
                      },
                      { key: 'completion', label: 'Completion', render: (p) => p.completion != null ? `${p.completion}%` : '—' },
                      { key: 'flag', label: 'Flag', render: (p) => projectFlag(p) },
                    ]}
                    rows={filterProjects(teamProjects, projectSearch)}
                    emptyText={projectSearch.trim() ? 'No projects match your search.' : 'No projects linked to this team.'}
                  />
                )}
              </Panel>
              {teamWorkItemsPanel}
            </>
          )}

          {tab === 'team' && (
            <>
              {/* 03 Dec 2026: the TL (not the SPOC) picks who works on each allocated project. */}
              {['team_lead', 'assoc_technical_director'].includes(role) && <LeadTeamMembersPanel teams={teams} myEmpId={myEmpId} people={reportingPeople} />}
              {['team_lead', 'assoc_technical_director'].includes(role) && !projectWorkspace && <ReportingTeamPanel query={reportingTeamQ} self={selfEmployee} people={reportingPeople} />}
              <Panel
                title="Project team"
                sub={pickedTeamProject ? `${pickedTeamProject.jobNumber ? pickedTeamProject.jobNumber + ' · ' : ''}${pickedTeamProject.name || pickedTeamProject.code || 'Project'}` : undefined}
                actions={teamTabProjects.length > 0 ? (
                  <select className="filter-select" aria-label="Select project" value={pickedTeamProjectId} onChange={(e) => setTeamProjectPick(e.target.value)}>
                    <option value="">{`Select project (${teamTabProjects.length})`}</option>
                    {teamTabProjects.map((p) => <option key={idOf(p)} value={idOf(p)}>{[p.jobNumber || p.code, p.name].filter(Boolean).join(' · ') || 'Project'}</option>)}
                  </select>
                ) : null}
              >
                {!pickedTeamProject ? (
                  <EmptyState text={teamTabProjects.length ? 'Select a project to see its team members and their data.' : 'No projects linked to your teams yet.'} />
                ) : (
                  <DataTable
                    columns={[
                      { key: 'name', label: 'Team member', render: memberName },
                      { key: 'service', label: 'Service' },
                      { key: 'designation', label: 'Designation', render: (m) => memberEmp(m)?.designation || '—' },
                      { key: 'experience', label: 'Experience', render: (m) => expText(memberEmp(m)) },
                      { key: 'openTasks', label: 'Open tasks', render: (m) => allTasks.filter((t) => idOf(t.project) === pickedTeamProjectId && t.status !== 'Approved' && (t.members ?? []).some((x) => idOf(x) === memberId(m))).length },
                      { key: 'hours', label: 'Hours logged (recent)', render: (m) => entries.filter((w) => idOf(w.project) === pickedTeamProjectId && idOf(w.employee) === memberId(m)).reduce((sum, w) => sum + (Number(w.hours) || 0), 0).toFixed(1) },
                    ]}
                    rows={projectMembers(teams, pickedTeamProject, true)}
                    emptyText="No confirmed members yet."
                  />
                )}
              </Panel>
              {/* 13 Nov 2026: stage-wise man-hours and login hours for TL and above. */}
              <TeamStageHoursPanel project={projectId} />
              <Panel title="Team efficiency this week" sub="Hours spent in each stage of project design">
                <DataTable
                  columns={[
                    { key: 'project', label: 'Project' },
                    { key: 'stage', label: 'Stage' },
                    { key: 'hours', label: 'Hours logged' },
                  ]}
                  rows={efficiencyRows}
                  emptyText="No hours logged this week."
                />
              </Panel>
            </>
          )}

          {tab === 'monitoring' && (
            <>
              {teamWorkItemsPanel}
              {!projectId && !projectWorkspace && <ExtraHoursApprovals/>}
              <Panel title="Weekly approval" sub={`${weekRange.label} · ${Math.round(weekHoursTotal)} hours · ${showAllWeekly ? weekHours.length : Math.min(5, weekHours.length)} of ${weekHours.length} shown`}>
                {!canApprove ? (
                  <EmptyState text="Approval actions are available to team leads and directors." />
                ) : weekHours.length === 0 ? (
                  <EmptyState text="No hours logged this week." />
                ) : (
                  <>
                    <DataTable
                      columns={[
                        { key: 'name', label: 'Employee' },
                        { key: 'role', label: 'Role' },
                        { key: 'hours', label: 'Hours', render: (r) => Number(r.hours ?? 0).toFixed(0) },
                        {
                          key: 'status',
                          label: 'Status',
                          // 13 Nov 2026: the week is Approved only once the TL has approved
                          // every update of that week; never shown approved by default.
                          render: (r) => {
                            const st = r.statuses ?? [];
                            if (st.includes('pending')) return <StatusPill tone="amber">Pending TL approval</StatusPill>;
                            if (st.some((x) => x === 'needs attention' || x === 'revise')) return <StatusPill tone="rust">Revise</StatusPill>;
                            if (st.length && st.every((x) => x === 'approved')) return <StatusPill tone="forest">Approved</StatusPill>;
                            return <StatusPill tone="amber">Pending TL approval</StatusPill>;
                          },
                        },
                        {
                          key: 'approve',
                          label: '',
                          render: (r) => {
                            const ids = r.pendingIds ?? [];
                            return ids.length > 0 ? (
                              <button
                                type="button"
                                className="approve-btn"
                                disabled={bulkApprove.isPending}
                                onClick={() => bulkApprove.mutate(ids)}
                              >
                                Approve
                              </button>
                            ) : '—';
                          },
                        },
                      ]}
                      rows={showAllWeekly ? weekHours : weekHours.slice(0, 5)}
                      emptyText="No hours logged this week."
                    />
                    {weekHours.length > 5 && (
                      <button type="button" className="approve-btn" style={{ marginTop: 10 }} onClick={() => setShowAllWeekly((v) => !v)}>
                        {showAllWeekly ? 'Show less' : `Show all ${weekHours.length}`}
                      </button>
                    )}
                    {bulkApprove.isError && (
                      <div className="login-error" role="alert" style={{ display: 'block' }}>{bulkApprove.error.message}</div>
                    )}
                  </>
                )}
              </Panel>
            </>
          )}

          {tab === 'assign' && (
            <AssignWorkPanel
              members={members}
              roleGroups={roleGroups}
              teamProjects={[...new Map(teams.flatMap(t => (t.projects ?? []).map(p => [idOf(p),p]))).values()]}
              teams={teams}
              includeLeads={['technical_director','assoc_technical_director'].includes(role)}
              myTasks={myAssignedTasks}
              deliverables={teamDeliverables}
              delivLog={delivLog}
            />
          )}

          {tab === 'awaiting' && (
            <Panel title="Awaiting response" sub="Logged by design engineers and drafters against their own work — work blocked on someone outside my team, the longer these sit the stronger the billing case">
              {rfisQ.isLoading ? <EmptyState text="Loading…" /> : rfisQ.isError ? (
                <div className="login-error" role="alert" style={{ display: 'block' }}>{rfisQ.error.message}</div>
              ) : (
                <DataTable
                  columns={[
                    { key: 'employee', label: 'Employee', render: (r) => r.raisedBy?.name ?? r.raisedBy?.email ?? '—' },
                    { key: 'project', label: 'Project', render: (r) => projLabel(r.project) },
                    { key: 'item', label: 'Item', render: (r) => r.description ?? '—' },
                    { key: 'waitingOn', label: 'Waiting on', render: (r) => r.assignedTo ?? rfiSourceOf(r) },
                    { key: 'since', label: 'Since', render: (r) => fmtDate(r.createdAt) },
                    { key: 'days', label: 'Days waiting', render: (r) => daysSince(r.createdAt) },
                    { key: 'status', label: 'Status', render: (r) => <StatusPill tone={toneFor(rfiDisplayStatus(r))}>{rfiDisplayStatus(r)}</StatusPill> },
                  ]}
                  rows={awaitingRfis}
                  emptyText="Nothing awaiting response."
                />
              )}
            </Panel>
          )}

          {tab === 'deliverables' && (
            <>
              {isTL && projectWorkspace && <DeliverableListPanel teamProjects={teamProjects} members={members} />}
              {!isTL && canDeliverAdd && (
                <DeliverableAddPanel teamProjects={teamProjects} members={members} />
              )}
              {(!isTL || !projectWorkspace) && <Panel title="Project deliverables" sub="Also visible on the Design Management deliverables tracker">
                <DataTable
                  columns={[
                    { key: 'project', label: 'Project', render: (d) => projLabel(d.project) },
                    { key: 'deliverable', label: 'Deliverable', render: (d) => d.deliverable ?? d.specify ?? '—' },
                    { key: 'stage', label: 'Stage', render: (d) => d.stage ?? '—' },
                    { key: 'status', label: 'Status', render: (d) => <StatusPill tone={toneFor(d.status)}>{d.status ?? '—'}</StatusPill> },
                    { key: 'dueDate', label: 'Due date', render: (d) => fmtDate(d.dueDate) },
                  ]}
                  rows={teamDeliverables}
                  emptyText="No deliverables yet."
                />
              </Panel>}
            </>
          )}

          {(tab === 'revisions'||(tab==='revision'&&revisionTab==='log')) && (
            <>
              <Panel title="Revision log" sub="Structural revisions across my projects, from raised to cleared — includes revisions requested by client or architect and logged by the SPOC">
                {!canApprove && (
                  <p style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginBottom: 12 }}>
                    Approving or sending a revision back is done by team leads and directors. Resubmission is done by the team member the revision is assigned to.
                  </p>
                )}
                {revQ.isLoading ? (
                  <EmptyState text="Loading…" />
                ) : revQ.isError ? (
                  <div className="login-error" role="alert" style={{ display: 'block' }}>{revQ.error.message}</div>
                ) : (
                  <DataTable
                    columns={[
                      { key: 'project', label: 'Project', render: (r) => projLabel(r.project) },
                      { key: 'stage', label: 'Stage', render: (r) => r.stage ?? '—' },
                      { key: 'item', label: 'Item', render: (r) => r.details ?? r.drawing ?? '—' },
                      { key: 'employee', label: 'Employee', render: (r) => revisionEmployee(r) },
                      { key: 'raisedBy', label: 'Raised by', render: (r) => revisionSourceOf(r.raisedBy) },
                      { key: 'raised', label: 'Raised', render: (r) => fmtDate(r.dateRaised ?? r.createdAt) },
                      { key: 'resubmitted', label: 'Resubmitted', render: (r) => fmtDate(r.resubmittedAt) },
                      { key: 'cleared', label: 'Approved', render: (r) => fmtDate(r.clearedAt) },
                      { key: 'leadNote', label: 'Lead instruction', render: (r) => r.leadNote ?? '—' },
                      { key: 'service', label: 'Service', render: (r) => r.service || '—' },
                      // 13 Nov 2026: who was notified automatically (service PTL / ATD / TD / AD, EDs, Founding Directors).
                      { key: 'notified', label: 'Auto-notified', render: (r) => <RevisionNotified revision={r} /> },
                      {
                        key: 'actions',
                        label: 'Actions',
                        render: (r) => {
                          const st = String(r.status ?? '');
                          if (st === 'Cleared') return '—';
                          if (!canApprove) return '—';
                          // The lead acts once the member has resubmitted (or when nobody is allotted).
                          if (st === 'Resubmitted' || !r.assignedTo) {
                            return (
                              <button type="button" className="approve-btn" disabled={revStatus.isPending} onClick={() => setRevisionAction(r)}>
                                Take action
                              </button>
                            );
                          }
                          return <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>{st === 'Revise' ? 'With team member for revision' : 'Awaiting team member'}</span>;
                        },
                      },
                    ]}
                    rows={teamRevisions}
                    emptyText="No revisions yet."
                  />
                )}
              </Panel>
            </>
          )}

          {tab === 'drawings' && (
            <>
              {isLeadView&&<DrawingEntryPanel teamProjects={teamProjects} revisionValues={teamDrawings.map(d=>d.rev||d.revNo).filter(Boolean)} existingDrawings={teamDrawings}/>}
              <Panel title="Drawing register" sub="Uploaded by design engineers and drafters, across my projects">
              <DataTable
                columns={[
                  { key: 'project', label: 'Project', render: (d) => projLabel(d.project) },
                  { key: 'drawingNo', label: 'Drawing no.', render: (d) => d.drawingNo ?? d.drawing ?? '—' },
                  { key: 'title', label: 'Title', render: (d) => d.title ?? '—' },
                  { key: 'stage', label: 'Stage', render: (d) => d.stage ?? '—' },
                  { key: 'rev', label: 'Rev', render: (d) => d.rev ?? d.revNo ?? '—' },
                  { key: 'date', label: 'Revision date', render: (d) => fmtDate(d.date ?? d.createdAt) },
                  { key: 'drawingDate', label: 'Drawing date', render: (d) => fmtDate(d.drawingDate ?? d.date ?? d.createdAt) },
                  {
                    key: 'status',
                    label: 'Status',
                    render: (d) => (
                      <span style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                        <StatusPill tone={toneFor(d.status === 'Resubmit' ? 'Awaiting' : d.status ?? DRAWING_SUBMITTED)}>{drawingSubmissionLabel(d)}</StatusPill>
                        {d.statusRemark && <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{d.statusRemark}</span>}
                        {isLeadView && (
                          <button type="button" className="approve-btn" aria-label={`Set status of drawing ${d.drawingNo ?? ''}`} onClick={() => setDrawingAction(d)}>
                            {d.status ? 'Change status' : 'Set status'}
                          </button>
                        )}
                      </span>
                    ),
                  },
                ]}
                rows={teamDrawings}
                emptyText="No drawings yet."
              />
              {drawingStatus.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{drawingStatus.error.message}</div>}
            </Panel>
            </>
          )}

          {(tab === 'revision-entry'||(tab==='revision'&&revisionTab==='entry')) && (
            <>
              <RevisionEntryPanel teamProjects={teamProjects} members={members} canCreate={canRevCreate} />
              <Panel title="Email notifications sent" sub="One line per recipient, generated when a revision is submitted">
                <DataTable
                  columns={[
                    { key: 'revision', label: 'Revision', render: (r) => r.revision },
                    { key: 'project', label: 'Project', render: (r) => r.project },
                    { key: 'line', label: 'Notification', render: (r) => r.line },
                    { key: 'when', label: 'Logged', render: (r) => fmtDate(r.when) },
                  ]}
                  rows={emailRows}
                  emptyText="No revision emails yet."
                />
              </Panel>
            </>
          )}

          {tab === 'transmittal' && (
            <TransmittalStatusPanel
              teamProjects={teamProjects}
              teamDrawings={teamDrawings}
              teamTransmittals={teamTransmittals}
              transmittedDrawingIds={transmittedDrawingIds}
              ackedDrawingIds={ackedDrawingIds}
            />
          )}

          {tab === 'recruitment' && (
            <RecruitmentPanel rows={myRecruit} canSetStatus={canRecruitStatus} projectId={projectId} />
          )}
        </>

      {allocOpen && selectedTeam && (
        <AllocationModal team={selectedTeam} onClose={() => setAllocOpen(false)} />
      )}
      {drawingAction && (
        <DrawingActionModal drawing={drawingAction} onClose={() => setDrawingAction(null)} act={drawingStatus} />
      )}
      {revisionAction && (
        <RevisionActionModal revision={revisionAction} onClose={() => setRevisionAction(null)} act={revStatus} />
      )}
      {decideEntry && (
        <DecideModal
          entry={decideEntry}
          onClose={() => setDecideEntry(null)}
          decide={decide}
        />
      )}
    </>
  );
}

// Project stages as per the process manual (same list engineers log against).
const TASK_STAGES = ['Preliminary concept', 'Concept', 'Schematic', 'Design development', 'Tender', 'GFC'];
// Reasons offered when the assigner corrects a task (same list as the API).
const TASK_EDIT_REASONS = [
  'Selecting the wrong Engineer/Drafter or team member with a similar name',
  'Assigning work to the wrong project',
  'Selecting the wrong project stage (CD, SD, DD, TD, GFC)',
  'Entering incorrect task details or scope of work',
  'Assigning work to an employee who is already overloaded or unavailable',
];
const TASK_EDIT_LABELS = { members: 'Assigned to', project: 'Project', stage: 'Stage', deliverable: 'Deliverable', dueDate: 'Due date', priority: 'Priority' };
function editedBadgeTitle(t) {
  const last = (t.editHistory ?? []).at(-1);
  if (!last) return '';
  return `${fmtDate(last.at)} · ${(last.changes ?? []).map((c) => TASK_EDIT_LABELS[c.field] ?? c.field).join(', ')} — Reason: ${last.reason ?? '—'}`;
}
const TL_DELIVERABLE_STATUSES = ['Planned', 'In Progress', 'Submitted', 'Approved', 'Overdue'];
const TL_STAGES = ['CD', 'SD', 'DD', 'TD', 'GFC'];
const DRAWING_STATUSES = ['Approved', 'Revise', 'Awaiting'];
const AWAITING_TARGETS = ['Client', 'Architect', 'Peer Review', 'STR', 'PHE', 'ELE', 'HVAC', 'F&LS'];

function dateInput(v) {
  return v ? String(v).slice(0, 10) : '';
}

function blankDeliverable(service = '') {
  return { _id: '', deliverable: '', service, stage: '', plannedDate: '', dueDate: '', revisedDate: '', revisedReason: '', status: 'Planned', _custom: false };
}

const OTHER_DELIVERABLE = '__other';
const rowSnapshot = (r) => JSON.stringify([r.deliverable.trim(), r.service, r.stage, r.plannedDate, r.dueDate, r.revisedDate, r.revisedReason.trim(), r.status]);

function DeliverableListPanel({ teamProjects }) {
  const queryClient = useQueryClient();
  const [projectId, setProjectId] = useState('');
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState('');
  const [standardStage, setStandardStage] = useState('');
  // 17 Nov 2026: each service (S, M, E, P, F) keeps its own stage-wise list.
  const [serviceFilter, setServiceFilter] = useState('');
  const activeProject = projectId || String(teamProjects[0]?._id ?? teamProjects[0]?.id ?? '');
  const activeProjectRow = teamProjects.find((p) => String(p._id ?? p.id) === activeProject);
  const projectCodes = expandServiceCodes(activeProjectRow?.services ?? []).filter((code) => DESIGN_SERVICE_CODES.includes(code));
  const serviceOptions = [...new Set([...(projectCodes.length ? projectCodes : DESIGN_SERVICE_CODES), ...rows.map((r) => r.service).filter(Boolean)])];
  const listQ = useQuery({
    queryKey: ['tl-deliverables', activeProject],
    queryFn: () => deliverablesApi.list({ project: activeProject }),
    enabled: !!activeProject,
  });
  useEffect(() => {
    const items = (listQ.data?.items ?? []).filter((d) => idOf(d.project) === activeProject);
    setRows(items.map((d) => {
      const row = {
        _id: String(d._id ?? ''),
        deliverable: d.deliverable ?? '',
        service: d.service ?? '',
        stage: manualStage(d.stage),
        plannedDate: dateInput(d.plannedDate),
        dueDate: dateInput(d.dueDate),
        revisedDate: dateInput(d.revisedDate),
        revisedReason: d.revisedReason ?? '',
        status: d.status ?? 'Planned',
      };
      return { ...row, _custom: !!row.deliverable && !stageDeliverables(row.stage, row.service).includes(row.deliverable), _snap: rowSnapshot(row) };
    }));
  }, [listQ.data, activeProject]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['tl-deliverables'] });
    queryClient.invalidateQueries({ queryKey: ['deliverables'] });
    queryClient.invalidateQueries({ queryKey: ['deliverables-project'] });
    queryClient.invalidateQueries({ queryKey: ['deliverables-log-project'] });
  };
  const save = useMutation({
    meta: { success: 'List saved.' },
    mutationFn: async (list) => {
      // Rows saved before services were tracked can stay as they are until edited.
      if (list.some((r) => !r.service && !(r._id && r._snap === rowSnapshot(r)))) throw new Error('Choose a service for every deliverable.');
      if (list.some((r) => !r.stage)) throw new Error('Choose a stage for every deliverable.');
      if (list.some((r) => !r.deliverable.trim())) throw new Error('Every row needs a deliverable name.');
      if (list.some((r) => r.revisedDate && !r.revisedReason.trim())) throw new Error('Give a reason for every revised date.');
      for (const r of list) {
        if (r._id && r._snap === rowSnapshot(r)) continue;
        const body = {
          project: activeProject,
          deliverable: r.deliverable.trim(),
          service: r.service || undefined,
          stage: r.stage || undefined,
          plannedDate: r.plannedDate || undefined,
          dueDate: r.dueDate || undefined,
          revisedDate: r.revisedDate || undefined,
          revisedReason: r.revisedDate ? r.revisedReason.trim() : undefined,
          status: r.status || undefined,
        };
        if (r._id) await deliverablesApi.update(r._id, body);
        else await deliverablesApi.create(body);
      }
    },
    onSuccess: () => { setErr(''); refresh(); },
    onError: (e) => { setErr(e.message); },
  });
  function patchRow(i, patch) {
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }
  function addStandard() {
    if (!standardStage) return;
    setRows((prev) => {
      const have = new Set(prev.filter((r) => r.stage === standardStage && r.service === serviceFilter).map((r) => r.deliverable.trim().toLowerCase()));
      const add = stageDeliverables(standardStage, serviceFilter)
        .filter((name) => !have.has(name.toLowerCase()))
        .map((name) => ({ ...blankDeliverable(serviceFilter), stage: standardStage, deliverable: name }));
      return [...prev, ...add];
    });
  }

  return (
    <>
    <Panel title="List of deliverables" sub="Stages and deliverables follow the process manual — change any field in place, add or remove rows, then save. The whole project team sees this list.">
      <div className="form-row" style={{ maxWidth: 360 }}>
        <label className="form-label">Project</label>
        <select className="filter-select" style={{ width: '100%' }} value={activeProject} onChange={(e) => setProjectId(e.target.value)}>
          {teamProjects.map((p) => (
            <option key={String(p._id ?? p.id)} value={String(p._id ?? p.id)}>{p.name ?? p.code ?? '—'}</option>
          ))}
        </select>
      </div>
      <div className="form-row" style={{ maxWidth: 360 }}>
        <label className="form-label" htmlFor="tl-deliverable-service">Service</label>
        <select id="tl-deliverable-service" className="filter-select" style={{ width: '100%' }} value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)}>
          <option value="">All services</option>
          {serviceOptions.map((code) => <option key={code} value={code}>{SERVICE_CODE_LABELS[code] ?? code}</option>)}
        </select>
      </div>
      {serviceFilter && stageDeliverables(PROCESS_STAGES[PROCESS_STAGES.length - 1], serviceFilter).length > 0 && (
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
        <select aria-label="Stage to add standard deliverables for" className="filter-select" value={standardStage} onChange={(e) => setStandardStage(e.target.value)}>
          <option value="">Add the process-manual deliverables for…</option>
          {PROCESS_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
        </select>
        <button type="button" className="approve-btn" disabled={!standardStage} onClick={addStandard}>Add standard deliverables</button>
      </div>
      )}
      <div style={{ overflowX: 'auto', marginTop: 12 }}>
        <table className="data">
          <thead>
            <tr>
              <th>Service</th><th>Stage</th><th>Deliverable</th><th>Planned date</th><th>Due date</th><th>Revised date</th><th>Reason for revised date</th><th>Status</th>
            </tr>
          </thead>
          <tbody>
            {!rows.some((r) => !serviceFilter || r.service === serviceFilter) ? (
              <tr><td colSpan={8}>No deliverables for this {serviceFilter ? 'service' : 'project'} yet.</td></tr>
            ) : rows.map((r, i) => {
              if (serviceFilter && r.service !== serviceFilter) return null;
              const options = stageDeliverables(r.stage, r.service);
              return (
              <tr key={r._id || `new-${i}`}>
                <td>
                  <select aria-label="Service" className="filter-select" value={r.service} onChange={(e) => patchRow(i, { service: e.target.value, ...(r._custom ? {} : { deliverable: '' }) })}>
                    <option value="">Select service</option>
                    {[...new Set([...serviceOptions, r.service].filter(Boolean))].map((code) => <option key={code} value={code}>{SERVICE_CODE_LABELS[code] ?? code}</option>)}
                  </select>
                </td>
                <td>
                  <select aria-label="Stage" className="filter-select" value={r.stage} onChange={(e) => patchRow(i, { stage: e.target.value, ...(r._custom ? {} : { deliverable: '' }) })}>
                    <option value="">Select stage</option>
                    {[...new Set([...PROCESS_STAGES, r.stage].filter(Boolean))].map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </td>
                <td>
                  <select
                    aria-label="Deliverable"
                    className="filter-select"
                    value={r._custom ? OTHER_DELIVERABLE : r.deliverable}
                    onChange={(e) => (e.target.value === OTHER_DELIVERABLE
                      ? patchRow(i, { _custom: true, deliverable: '' })
                      : patchRow(i, { _custom: false, deliverable: e.target.value }))}
                  >
                    <option value="">{r.stage ? 'Select deliverable' : 'Select a stage first'}</option>
                    {options.map((name) => <option key={name} value={name}>{name}</option>)}
                    <option value={OTHER_DELIVERABLE}>Other (specify)</option>
                  </select>
                  {r._custom && (
                    <input aria-label="Deliverable name" className="form-input" style={{ marginTop: 6 }} value={r.deliverable} placeholder="Name the deliverable" onChange={(e) => patchRow(i, { deliverable: e.target.value })} />
                  )}
                </td>
                <td><input type="date" className="form-input" value={r.plannedDate} onChange={(e) => patchRow(i, { plannedDate: e.target.value })} /></td>
                <td><input type="date" className="form-input" value={r.dueDate} onChange={(e) => patchRow(i, { dueDate: e.target.value })} /></td>
                <td><input type="date" aria-label="Revised date" className="form-input" value={r.revisedDate} onChange={(e) => patchRow(i, { revisedDate: e.target.value, ...(e.target.value ? {} : { revisedReason: '' }) })} /></td>
                <td>
                  <input
                    aria-label="Reason for revised date"
                    className="form-input"
                    style={{ minWidth: 200 }}
                    value={r.revisedReason}
                    disabled={!r.revisedDate}
                    placeholder={r.revisedDate ? 'Why is the date revised? *' : 'Set revised date first'}
                    onChange={(e) => patchRow(i, { revisedReason: e.target.value })}
                  />
                </td>
                <td>
                  <select className="filter-select" value={r.status} onChange={(e) => patchRow(i, { status: e.target.value })}>
                    {TL_DELIVERABLE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {err && <div className="login-error" role="alert" style={{ display: 'block', marginTop: 10 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
        <button type="button" className="approve-btn" onClick={() => setRows((prev) => [...prev, blankDeliverable(serviceFilter)])}>+ Add deliverable</button>
        <button type="button" className="btn-primary" disabled={save.isPending || !activeProject} onClick={() => save.mutate(rows)}>
          {save.isPending ? 'Saving…' : 'Save list'}
        </button>
      </div>
    </Panel>
    <ProjectDeliverables projects={teamProjects.filter((p) => idOf(p) === activeProject)} showList={false} />
    </>
  );
}

function blankDrawing() {
  return { drawingNo: '', title: '', stage: '', rev: 'R0', date: '', drawingDate: '' };
}

// 08 Dec 2026: the register entry keeps Drawing no., Title, Stage, Revision no.,
// Revision date and Drawing date. The service comes from the team allocation, and
// the drawing date is fixed by the first entry of a drawing number.
function DrawingEntryPanel({ teamProjects, revisionValues=[], existingDrawings=[] }) {
  const queryClient = useQueryClient();
  const [projectId, setProjectId] = useState('');
  const [rows, setRows] = useState([blankDrawing()]);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const activeProject = projectId || String(teamProjects[0]?._id ?? teamProjects[0]?.id ?? '');
  const firstDateOf = (no) => {
    const key = String(no ?? '').trim();
    if (!key) return '';
    return existingDrawings
      .filter((d) => idOf(d.project) === activeProject && String(d.drawingNo ?? '').trim() === key)
      .map((d) => dateInput(d.drawingDate ?? d.date ?? d.createdAt))
      .filter(Boolean)
      .sort()[0] ?? '';
  };
  const save = useMutation({
    mutationFn: async () => {
      const valid = rows.filter((r) => r.drawingNo.trim() && r.title.trim());
      if (valid.length === 0) throw new Error('Enter at least one drawing with a number and title.');
      for (const r of valid) {
        await drawingsApi.create({
          project: activeProject,
          drawingNo: r.drawingNo.trim(),
          title: r.title.trim(),
          stage: r.stage || undefined,
          rev: r.rev || undefined,
          date: r.date || undefined,
          drawingDate: firstDateOf(r.drawingNo) || r.drawingDate || undefined,
        });
      }
      return valid.length;
    },
    onSuccess: (n) => {
      setRows([blankDrawing()]);
      setErr('');
      setOk(`${n} drawing(s) added to the register.`);
      queryClient.invalidateQueries({ queryKey: ['drawings'] });
    },
    onError: (e) => { setErr(e.message); setOk(''); },
  });
  function patchRow(i, patch) {
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }
  return (
    <Panel title="Enter drawing details" sub="No file to upload? Type the drawing details straight into the register. Leave unused rows blank. Service is taken from your team allocation. The drawing date stays the same on every revision of a drawing number.">
      <div className="form-row" style={{ maxWidth: 360 }}>
        <label className="form-label">Project</label>
        <select className="filter-select" style={{ width: '100%' }} value={activeProject} onChange={(e) => setProjectId(e.target.value)}>
          {teamProjects.map((p) => (
            <option key={String(p._id ?? p.id)} value={String(p._id ?? p.id)}>{p.name ?? p.code ?? '—'}</option>
          ))}
        </select>
      </div>
      <div style={{ overflowX: 'auto', marginTop: 12 }}>
        <table className="data">
          <thead>
            <tr>
              <th>Drawing number *</th><th>Drawing title *</th><th>Stage</th><th>Revision no.</th><th>Revision date</th><th>Drawing date</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const locked = firstDateOf(r.drawingNo);
              return (
                <tr key={i}>
                  <td><input className="form-input" value={r.drawingNo} placeholder="e.g. S-302" onChange={(e) => patchRow(i, { drawingNo: e.target.value })} /></td>
                  <td><input className="form-input" value={r.title} onChange={(e) => patchRow(i, { title: e.target.value })} /></td>
                  <td>
                    <select className="filter-select" value={r.stage} onChange={(e) => patchRow(i, { stage: e.target.value })}>
                      <option value="">—</option>
                      {TL_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </td>
                  <td><select aria-label="Revision number" className="filter-select" value={r.rev} onChange={(e) => patchRow(i, { rev: e.target.value })}>{[...new Set([r.rev, ...revisionValues, ...Array.from({ length: 21 }, (_, n) => `R${n}`)])].filter(Boolean).map((v) => <option key={v}>{v}</option>)}</select></td>
                  <td><input type="date" aria-label="Revision date" className="form-input" value={r.date} onChange={(e) => patchRow(i, { date: e.target.value })} /></td>
                  <td><input type="date" aria-label="Drawing date" className="form-input" value={locked || r.drawingDate} readOnly={!!locked} title={locked ? 'Set when this drawing was first entered; it stays the same on every revision.' : undefined} onChange={(e) => patchRow(i, { drawingDate: e.target.value })} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {err && <div className="login-error" role="alert" style={{ display: 'block', marginTop: 10 }}>{err}</div>}
      {ok && <p style={{ fontSize: 13, color: 'var(--ink-muted)', marginTop: 10 }}>{ok}</p>}
      <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
        <button type="button" className="approve-btn" onClick={() => setRows((prev) => [...prev, blankDrawing()])}>+ Add row</button>
        <button type="button" className="btn-primary" disabled={save.isPending || !activeProject} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving…' : 'Add to register'}
        </button>
      </div>
    </Panel>
  );
}

function TransmittalStatusPanel({ teamProjects, teamDrawings, teamTransmittals, transmittedDrawingIds, ackedDrawingIds }) {
  const drawingIdOf = (d) => String(d._id ?? d.id ?? '');
  const awaiting = teamDrawings.filter((d) => !transmittedDrawingIds.has(drawingIdOf(d))).length;
  const inPrep = teamTransmittals.filter((x) => ['Pending', 'Prepared'].includes(x.status)).length;
  const sentAwaiting = teamTransmittals.filter((x) => x.status === 'Sent').length;
  const acked = teamTransmittals.filter((x) => x.status === 'Acknowledged').length;
  const projectRows = teamProjects.map((p) => {
    const pid = String(p._id ?? p.id ?? '');
    const drawings = teamDrawings.filter((d) => idOf(d.project) === pid);
    const gfc = drawings.filter((d) => String(d.stage ?? '').toUpperCase() === 'GFC');
    return {
      key: pid,
      name: p.name ?? p.code ?? '—',
      gfcTotal: gfc.length,
      gfcAcked: gfc.filter((d) => ackedDrawingIds.has(drawingIdOf(d))).length,
      inFlight: teamTransmittals.filter((x) => idOf(x.drawing?.project) === pid && ['Pending', 'Prepared', 'Sent'].includes(x.status)).length,
      awaitingTr: drawings.filter((d) => !transmittedDrawingIds.has(drawingIdOf(d))).length,
    };
  });
  const latest = [...teamTransmittals].sort((a, b) =>
    String(b.sentAt ?? b.createdAt ?? '').localeCompare(String(a.sentAt ?? a.createdAt ?? ''))).slice(0, 50);
  return (
    <>
      <div className="kpi-grid cols-5">
        <KpiCard label="Transmittal entries" value={teamTransmittals.length} accent="blueprint" />
        <KpiCard label="Drawings awaiting transmittal" value={awaiting} accent="amber" />
        <KpiCard label="In preparation" value={inPrep} accent="blueprint" />
        <KpiCard label="Sent, awaiting acknowledgement" value={sentAwaiting} accent="teal" />
        <KpiCard label="Acknowledged" value={acked} accent="forest" />
      </div>
      <Panel title="Transmittal progress by project" sub="Share of each project's GFC drawings that have been transmitted and acknowledged">
        {projectRows.length === 0 ? (
          <EmptyState text="No projects linked to this team." />
        ) : projectRows.map((r) => (
          <div key={r.key} style={{ fontSize: 13.5, marginBottom: 8 }}>
            <b>{r.name}</b> — {r.gfcAcked} of {r.gfcTotal} GFC drawings acknowledged · {r.inFlight} in preparation or sent · {r.awaitingTr} awaiting transmittal
          </div>
        ))}
      </Panel>
      <Panel title="Latest transmittal status" sub="Transmittals for the drawings my team has shared, with the latest status from Admin">
        <DataTable
          columns={[
            { key: 'trNo', label: 'TR no.', render: (x) => <span className="mono">{x.trNo ?? '—'}</span> },
            { key: 'project', label: 'Project', render: (x) => x.drawing?.project?.name ?? '—' },
            { key: 'drawing', label: 'Drawing', render: (x) => x.drawing?.drawingNo ?? '—' },
            { key: 'rev', label: 'Rev', render: (x) => x.rev ?? '—' },
            { key: 'issuedTo', label: 'Issued to', render: (x) => x.issuedTo ?? '—' },
            { key: 'status', label: 'Status', render: (x) => <StatusPill tone={toneFor(x.status)}>{x.status ?? '—'}</StatusPill> },
            { key: 'sent', label: 'Sent', render: (x) => fmtDate(x.sentAt) },
            { key: 'ack', label: 'Acknowledged', render: (x) => fmtDate(x.ackAt) },
            { key: 'handledBy', label: 'Handled by', render: (x) => x.handledBy ?? '—' },
            { key: 'remarks', label: 'Remarks', render: (x) => x.remarks ?? '—' },
          ]}
          rows={latest}
          emptyText="No transmittals for this team yet."
        />
      </Panel>
    </>
  );
}

function AllocationModal({ team, onClose }) {
  const queryClient = useQueryClient();
  const teamId = String(team._id ?? team.id);
  const [rows, setRows] = useState(
    (team.members ?? []).map((m) => ({
      employee: memberId(m),
      allocation: m.allocation ?? '',
    })),
  );
  const [empSearch, setEmpSearch] = useState('');
  const empQ = useQuery({
    queryKey: ['employees-search', empSearch],
    queryFn: () => employeesApi.list({ search: empSearch }),
    enabled: empSearch.trim().length > 0,
  });
  const save = useMutation({
    mutationFn: (members) => teamsApi.updateMembers(teamId, members),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-teams'] });
      queryClient.invalidateQueries({ queryKey: ['teams'] });
      onClose();
    },
  });
  return (
    <Modal title="Edit allocations" wide onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(
            rows.map((r) => ({
              employee: r.employee,
              allocation: r.allocation === '' ? undefined : Number(r.allocation),
            })),
          );
        }}
      >
        {rows.length === 0 && <EmptyState text="No members in this team." />}
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input
              className="form-input"
              value={r.employee}
              placeholder="Employee id"
              onChange={(e) =>
                setRows((ms) => ms.map((x, j) => (j === i ? { ...x, employee: e.target.value } : x)))
              }
            />
            <input
              className="form-input"
              style={{ maxWidth: 120 }}
              type="number"
              placeholder="Alloc %"
              value={r.allocation}
              onChange={(e) =>
                setRows((ms) => ms.map((x, j) => (j === i ? { ...x, allocation: e.target.value } : x)))
              }
            />
            <button
              type="button"
              className="approve-btn"
              onClick={() => setRows((ms) => ms.filter((_, j) => j !== i))}
            >
              Remove
            </button>
          </div>
        ))}
        <div className="form-row" style={{ marginTop: 12 }}>
          <label className="form-label">Add member — search employees</label>
          <input
            className="form-input"
            placeholder="Type a name to search"
            value={empSearch}
            onChange={(e) => setEmpSearch(e.target.value)}
          />
          {(empQ.data?.items ?? []).length > 0 && (
            <div className="search-results">
              {empQ.data.items.map((emp) => (
                <div
                  key={emp._id ?? emp.id}
                  className="search-result-row"
                  onClick={() => {
                    const id = String(emp._id ?? emp.id);
                    setRows((ms) =>
                      ms.some((m) => m.employee === id) ? ms : [...ms, { employee: id, allocation: '' }],
                    );
                    setEmpSearch('');
                  }}
                >
                  {empName(emp)} · {emp.designation ?? ''}
                </div>
              ))}
            </div>
          )}
        </div>
        {save.isError && (
          <div className="login-error" role="alert" style={{ display: 'block' }}>
            {save.error.message}
          </div>
        )}
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save members'}
        </button>
      </form>
    </Modal>
  );
}

function RevisionActionModal({ revision, onClose, act }) {
  const [decision, setDecision] = useState('Cleared');
  const [note, setNote] = useState('');
  const revise = decision === 'Revise';
  const choices = [['Cleared', 'Approved'], ['Revise', 'Revise']];
  return (
    <Modal title="Action by team lead" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          act.mutate({ id: revision._id, status: decision, note: revise ? note.trim() : undefined });
        }}
      >
        <p style={{ color: 'var(--ink-muted)', margin: '0 0 10px' }}>{revision.refNo ?? revision.drawing ?? 'Revision'}</p>
        <div className="panel-body" style={{ background: 'var(--surface-2, rgba(0,0,0,0.04))', borderRadius: 8, marginBottom: 14 }}>
          <div><b>{revisionEmployee(revision)}</b> · {projLabel(revision.project)}</div>
          <div>{[revision.stage, revision.details ?? revision.drawing].filter(Boolean).join(' · ') || '—'}</div>
          {revision.resubmittedAt && <div className="deliv-label">Resubmitted {fmtDate(revision.resubmittedAt)}</div>}
        </div>
        <div role="group" aria-label="Decision" style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
          {choices.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="approve-btn"
              aria-pressed={decision === value}
              style={{ flex: 1, padding: '14px 10px', ...(decision === value ? { outline: '2px solid var(--blueprint)', fontWeight: 700 } : {}) }}
              onClick={() => setDecision(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {revise && (
          <div className="form-row">
            <label className="form-label" htmlFor="revision-instruction">What needs to be revised *</label>
            <textarea
              id="revision-instruction"
              className="form-input"
              rows={4}
              maxLength={2000}
              required
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Tell the team member what to change before resubmitting"
            />
          </div>
        )}
        {act.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{act.error.message}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={act.isPending || (revise && !note.trim())}>
            {act.isPending ? 'Saving…' : 'Confirm decision'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Team lead's decision on a work update. "Revise" is stored as "Needs Attention"
// (the employee sees it as Revise); "Awaiting" leaves the update pending with a remark.
const WORK_DECISIONS = [
  { label: 'Approved', status: 'Approved' },
  { label: 'Revise', status: 'Needs Attention' },
  { label: 'Awaiting', status: 'Pending' },
];

// Team lead's decision on a drawing, same layout as the work-update dialog.
function DrawingActionModal({ drawing, onClose, act }) {
  const current = drawingStatusLabel(drawing);
  const [choice, setChoice] = useState(drawing.status === 'Resubmit' ? 'Awaiting' : (drawing.status ?? 'Approved'));
  const [awaitingOn, setAwaitingOn] = useState(drawing.awaitingOn ?? '');
  const [remark, setRemark] = useState('');
  const revise = choice === 'Revise';
  const awaiting = choice === 'Awaiting';
  return (
    <Modal title="Action by team lead" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          act.mutate({
            id: drawing._id ?? drawing.id,
            status: choice,
            remark: remark.trim() || undefined,
            awaitingOn: awaiting ? awaitingOn : undefined,
          });
        }}
      >
        <p style={{ color: 'var(--ink-muted)', margin: '0 0 10px' }}>{drawing.drawingNo ?? '—'}{drawing.rev ? ` · ${drawing.rev}` : ''}</p>
        <div className="panel-body" style={{ background: 'var(--surface-2, rgba(0,0,0,0.04))', borderRadius: 8, marginBottom: 14 }}>
          <div><b>{drawing.title ?? '—'}</b> · {projLabel(drawing.project)}</div>
          <div>{[drawing.service, drawing.stage, current ? `Now: ${current}` : null].filter(Boolean).join(' · ') || '—'}</div>
        </div>
        <div role="group" aria-label="Decision" style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
          {DRAWING_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              className="approve-btn"
              aria-pressed={choice === st}
              style={{ flex: 1, padding: '14px 10px', ...(choice === st ? { outline: '2px solid var(--blueprint)', fontWeight: 700 } : {}) }}
              onClick={() => setChoice(st)}
            >
              {st}
            </button>
          ))}
        </div>
        {awaiting && (
          <div className="form-row">
            <label className="form-label" htmlFor="drawing-awaiting-on">Awaiting on *</label>
            <select
              id="drawing-awaiting-on"
              className="filter-select"
              required
              value={awaitingOn}
              onChange={(e) => setAwaitingOn(e.target.value)}
            >
              <option value="">Select who it is awaiting</option>
              {AWAITING_TARGETS.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        )}
        {choice !== 'Approved' && (
          <div className="form-row">
            <label className="form-label" htmlFor="drawing-decision-remark">{revise ? 'What needs to be revised *' : 'Remark'}</label>
            <textarea
              id="drawing-decision-remark"
              className="form-input"
              rows={3}
              maxLength={1000}
              required={revise}
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder={revise ? 'Tell the team what to change on this drawing' : 'Optional note'}
            />
          </div>
        )}
        {act.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{act.error.message}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={act.isPending || (revise && !remark.trim()) || (awaiting && !awaitingOn)}>
            {act.isPending ? 'Saving…' : 'Confirm decision'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function DecideModal({ entry, onClose, decide }) {
  const [choice, setChoice] = useState('Approved');
  const [remark, setRemark] = useState('');
  const revise = choice === 'Revise';
  const progress = entry.progressPct ?? entry.progress;
  const what = [entry.deliverable ?? entry.taskActivity, progress != null && progress !== '' ? `${progress}% complete` : null].filter(Boolean).join(' · ');
  return (
    <Modal title="Action by team lead" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const { status } = WORK_DECISIONS.find((d) => d.label === choice);
          decide.mutate({ id: entry._id, status, remark: remark.trim() || undefined });
        }}
      >
        <p style={{ color: 'var(--ink-muted)', margin: '0 0 10px' }}>{wuDisplay(entry)}</p>
        <div className="panel-body" style={{ background: 'var(--surface-2, rgba(0,0,0,0.04))', borderRadius: 8, marginBottom: 14 }}>
          <div><b>{empName(entry.employee)}</b> · {projLabel(entry.project)}</div>
          <div>{what || '—'}</div>
        </div>
        <div role="group" aria-label="Decision" style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
          {WORK_DECISIONS.map(({ label }) => (
            <button
              key={label}
              type="button"
              className="approve-btn"
              aria-pressed={choice === label}
              style={{ flex: 1, padding: '14px 10px', ...(choice === label ? { outline: '2px solid var(--blueprint)', fontWeight: 700 } : {}) }}
              onClick={() => setChoice(label)}
            >
              {label}
            </button>
          ))}
        </div>
        {choice !== 'Approved' && (
          <div className="form-row">
            <label className="form-label" htmlFor="work-decision-remark">{revise ? 'What needs to be revised *' : 'Remark'}</label>
            <textarea
              id="work-decision-remark"
              className="form-input"
              rows={3}
              maxLength={1000}
              required={revise}
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder={revise ? 'Tell the team member what to change' : 'Optional note'}
            />
          </div>
        )}
        {decide.isError && (
          <div className="login-error" role="alert" style={{ display: 'block' }}>
            {decide.error.message}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={decide.isPending || (revise && !remark.trim())}>
            {decide.isPending ? 'Saving…' : 'Confirm decision'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AssignWorkPanel({teamProjects,myTasks,includeLeads=false}) {
  const queryClient=useQueryClient();
  // 04 Dec 2026: the List of Deliverables (and its log) lives only in the
  // "List of deliverables" tab; Assign work keeps Assign Task / Work Assigned by Me.
  const [section,setSection]=useState('task');
  const [selMembers,setSelMembers]=useState([]);
  const [chosenProject,setProject]=useState('');
  const project = chosenProject || (teamProjects.length === 1 ? idOf(teamProjects[0]) : '');
  const [stage,setStage]=useState('');
  const [deliverable,setDeliverable]=useState('');
  const [otherDeliverable,setOtherDeliverable]=useState(false);
  const [dueDate,setDueDate]=useState('');
  const [priority,setPriority]=useState('Medium');
  const [notes,setNotes]=useState('');
  const [err,setErr]=useState('');
  const [extendTask,setExtendTask]=useState(null);
  const [editTask,setEditTask]=useState(null);
  const [historyTask,setHistoryTask]=useState(null);
  const roster = useQuery({ queryKey: ['task-assignees', project], queryFn: () => tasksApi.assignees(project), enabled: !!project, retry: false, refetchInterval: 10000 });
  const eligible = (roster.data?.items ?? []).filter(member => includeLeads || !member.isLead);
  const members = [...new Map(eligible.map(member => [memberId(member) + (includeLeads ? ':' + member.service : ''), member])).values()];
  const allIds = [...new Set(members.map(memberId).filter(Boolean))];
  // 25 Nov 2026: deliverables follow the service of the people being assigned
  // (Structural items only for Structural members), per the process manual.
  const taskServices = expandServiceCodes(members.filter(m => selMembers.includes(memberId(m))).map(m => m.service));
  const deliverableOptions = stageDeliverables(stage, taskServices.length ? taskServices : expandServiceCodes(members.map(m => m.service)));
  const create = useMutation({
    mutationFn: (body) => tasksApi.create(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      setErr('');
      setSelMembers([]);
      setDeliverable('');
      setOtherDeliverable(false);
      setPriority('Medium');
      setNotes('');
    },
    onError: (e) => setErr(e.message),
  });

  function toggleMember(id) {
    setSelMembers((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  function handleCreate(e) {
    e.preventDefault();
    setErr('');
    if (selMembers.length === 0) {
      setErr('Select at least one member.');
      return;
    }
    if (!project) {
      setErr('Select a project.');
      return;
    }
    if (selMembers.some(id => !allIds.includes(id))) {
      setErr('The project team changed. Select its current members.');
      return;
    }
    if (!deliverable.trim()) {
      setErr('Deliverable / task text is required.');
      return;
    }
    create.mutate({
      members: selMembers,
      project,
      stage: stage || undefined,
      deliverable: deliverable.trim(),
      dueDate: dueDate || undefined,
      priority: priority || undefined,
      notes: notes || undefined,
    });
  }

  return <><Tabs tabs={[{key:'task',label:'Assign Task'},{key:'mine',label:'Work Assigned by Me'}]} active={section} onChange={setSection}/>
    {section==='task'&&(      <Panel title="Assign work to a team member" sub="Creates a task that appears in that designer's “My work” view, grouped by stage">
        <form onSubmit={handleCreate}>
          <div className="form-row">
            <label className="form-label">Team member(s)</label>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <button type="button" className="approve-btn" onClick={() => setSelMembers(allIds)}>
                Select all / none
              </button>
              <button type="button" className="approve-btn" onClick={() => setSelMembers([])}>
                None
              </button>
            </div>
            {project && roster.isLoading ? <EmptyState text="Loading the allocated project team…" /> : roster.isError ? <div role="alert">{roster.error.message} <button type="button" onClick={() => roster.refetch()}>Retry team list</button></div> : members.length === 0 ? (
              <EmptyState text={project ? 'No confirmed team members are allocated to this project. Ask the SPOC or authorized team administrator to save the project allocation.' : 'Select a project to load its allocated team members.'} />
            ) : (
              <EmployeeFilter employees={members} selectedIds={selMembers} label="Task members">{shown => [...new Set(shown.map(m => m.service))].map(service => ({key:service || 'Project team',members:shown.filter(m => m.service === service)})).map((g) => (
                <div key={g.key} style={{ marginBottom: 8 }}>
                  <div className="section-label">{g.key}</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {g.members.map((m) => {
                      const id = memberId(m);
                      return (
                        <label key={id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                          <input
                            type="checkbox"
                            checked={selMembers.includes(id)}
                            onChange={() => toggleMember(id)}
                          />
                          {memberName(m)}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}</EmployeeFilter>
            )}
            {selMembers.length === 0 && <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>No team members selected</p>}
          </div>
          <div className="field-grid">
            <div className="form-row">
              <label className="form-label">Project *</label>
              <select aria-label="Task project" className="filter-select" style={{ width: '100%' }} value={project} onChange={(e) => { if (e.target.value !== project) { setProject(e.target.value); setSelMembers([]); } }}>
                <option value="">Select project</option>
                {teamProjects.map((p) => (
                  <option key={String(p._id ?? p.id)} value={String(p._id ?? p.id)}>
                    {p.jobNumber || 'Job number not recorded'} · {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-row">
              <label className="form-label">Stage</label>
              <select className="form-input" aria-label="Stage" value={stage} onChange={(e) => { setStage(e.target.value); setDeliverable(''); setOtherDeliverable(false); }}>
                <option value="">Select stage</option>
                {TASK_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </div>
            <div className="form-row">
              <label className="form-label">Due date</label>
              <input type="date" className="form-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            <div className="form-row">
              <label className="form-label">Priority</label>
              <select className="filter-select" style={{ width: '100%' }} value={priority} onChange={(e) => setPriority(e.target.value)}>
                {['Low', 'Medium', 'High', 'Urgent'].map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>

          </div>
          <div className="form-row">
            <label className="form-label">Deliverable / task *</label>
            <select className="form-input" aria-label="Deliverable" value={otherDeliverable ? OTHER_DELIVERABLE : (deliverableOptions.includes(deliverable) ? deliverable : '')} onChange={(e) => (e.target.value === OTHER_DELIVERABLE ? (setOtherDeliverable(true), setDeliverable('')) : (setOtherDeliverable(false), setDeliverable(e.target.value)))}>
              <option value="">{stage ? 'Select deliverable' : 'Select a stage first'}</option>
              {deliverableOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              <option value={OTHER_DELIVERABLE}>Other (specify)</option>
            </select>
            {otherDeliverable && <input className="form-input" style={{ marginTop: 6 }} aria-label="Other deliverable" placeholder="Type the deliverable / task" value={deliverable} onChange={(e) => setDeliverable(e.target.value)} />}
          </div>
          <div className="form-row">
            <label className="form-label">Notes for the designer</label>
            <textarea className="form-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Any context, reference drawings, or specific instructions" />
          </div>
          {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
          <button type="submit" className="btn-primary" disabled={create.isPending || !project || roster.isLoading || roster.isError || !selMembers.length}>
            {create.isPending ? 'Assigning…' : 'Assign task'}
          </button>
        </form>
      </Panel>
)}
    {section==='mine'&&(      <Panel title="Tasks assigned by me" sub="Most recent first · appears live in each designer's own “My work” view">
        {myTasks.length === 0 ? (
          <EmptyState text="No tasks assigned by you yet." />
        ) : (
          <DataTable
            columns={[
              { key: 'assignees', label: 'Assigned to', render: (t) => (t.members ?? []).map((m) => empName(typeof m === 'object' ? (m.employee ?? m) : m)).join(', ') || '—' },
              { key: 'project', label: 'Project', render: (t) => projLabel(t.project) },
              { key: 'stage', label: 'Stage', render: (t) => t.stage ?? '—' },
              { key: 'deliverable', label: 'Deliverable', render: (t) => <>{t.deliverable ?? t.notes ?? '—'}{t.editHistory?.length ? <span className="load-badge" style={{ marginLeft: 6 }} title={editedBadgeTitle(t)}>Edited</span> : null}</> },
              { key: 'due', label: 'Due', render: (t) => fmtDate(t.dueDate) },
              { key: 'priority', label: 'Priority', render: (t) => t.priority ?? '—' },
              { key: 'status', label: 'Status', render: (t) => <StatusPill tone={toneFor(t.status)}>{t.status ?? '—'}</StatusPill> },
              { key: 'extend', label: 'Due date', render: (t) => {
                const hasHistory = !!(t.dueDateHistory?.length || t.editHistory?.length);
                if (t.status === 'Approved' && !hasHistory) return '—';
                return (
                  <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {t.status !== 'Approved' && <button type="button" className="approve-btn" onClick={() => setExtendTask(t)}>Extend</button>}
                    {hasHistory && <button type="button" className="approve-btn" onClick={() => setHistoryTask(t)}>{t.dueDateHistory?.length ? `History (${t.dueDateHistory.length})` : 'History'}</button>}
                  </span>
                );
              } },
              { key: 'edit', label: 'Edit', render: (t) => t.status === 'Approved' ? '—' : <button type="button" className="approve-btn" onClick={() => setEditTask(t)}>Edit</button> },
            ]}
            rows={myTasks}
            emptyText="No tasks assigned by you yet."
          />
        )}
      </Panel>
)}
    {extendTask && <ExtendDueDateModal task={extendTask} onClose={() => setExtendTask(null)} />}
    {historyTask && <TaskHistoryModal task={historyTask} onClose={() => setHistoryTask(null)} />}
    {editTask && <EditTaskModal task={editTask} teamProjects={teamProjects} includeLeads={includeLeads} onClose={() => setEditTask(null)} />}
  </>;
}

// 06 Nov 2026: extend a task's due date with a reason, so the task is not entered again.
function ExtendDueDateModal({ task, onClose }) {
  const queryClient = useQueryClient();
  const current = task.dueDate ? new Date(task.dueDate).toISOString().slice(0, 10) : '';
  const [dueDate, setDueDate] = useState('');
  const [reason, setReason] = useState('');
  const extend = useMutation({
    mutationFn: () => tasksApi.extend(task._id, { dueDate, reason: reason.trim() }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      onClose();
    },
  });
  const what = [task.stage, task.deliverable].filter(Boolean).join(' · ') || 'Task';
  return (
    <Modal title={`Extend due date — ${what}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); extend.mutate(); }}>
        <p>Current due date: <b>{current || 'Not set'}</b></p>
        <div className="form-row">
          <label className="form-label">New due date *</label>
          <input type="date" className="form-input" required min={current || undefined} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label">Reason *</label>
          <textarea className="form-input" required maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why does this task need more time?" />
        </div>
        {extend.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{extend.error.message}</div>}
        <button type="submit" className="btn-primary" disabled={extend.isPending || !dueDate || !reason.trim()}>
          {extend.isPending ? 'Saving…' : 'Extend due date'}
        </button>
      </form>
    </Modal>
  );
}

// 08 Dec 2026: every revision of a task's due date (Extend and Edit) with the
// reason, who changed it and when, plus the task's other edits.
function TaskHistoryModal({ task, onClose }) {
  const what = [task.stage, task.deliverable].filter(Boolean).join(' · ') || 'Task';
  const byName = (b) => (b && typeof b === 'object' ? (b.name ?? '—') : '—');
  const when = (v) => {
    const d = v ? new Date(v) : null;
    return d && !Number.isNaN(d.getTime()) ? d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '—';
  };
  const revs = [...(task.dueDateHistory ?? [])].sort((a, b) => new Date(a.at) - new Date(b.at));
  const others = (task.editHistory ?? [])
    .flatMap((e) => (e.changes ?? []).filter((c) => c.field !== 'dueDate').map((c) => ({ ...c, reason: e.reason, by: e.by, at: e.at })))
    .sort((a, b) => new Date(a.at) - new Date(b.at));
  const FIELD_LABELS = { members: 'Assigned to', project: 'Project', stage: 'Stage', deliverable: 'Deliverable', priority: 'Priority' };
  const memberNames = new Map((task.members ?? []).map((m) => [idOf(m), empName(typeof m === 'object' ? (m.employee ?? m) : m)]));
  const showValue = (field, v) => {
    if (field === 'members') return (Array.isArray(v) ? v : []).map((id) => memberNames.get(String(id)) ?? '(former member)').join(', ') || '—';
    if (field === 'project') return v && String(v) === idOf(task.project) ? projLabel(task.project) : 'Another project';
    return String(v || '—');
  };
  return (
    <Modal title={`Due date history — ${what}`} onClose={onClose}>
      <p>Original due date: <b>{fmtDate(revs[0]?.from ?? task.dueDate)}</b></p>
      <p>Current due date: <b>{fmtDate(task.dueDate)}</b></p>
      <div className="section-label">Due date revisions</div>
      <DataTable
        columns={[
          { key: 'n', label: '#', render: (r) => revs.indexOf(r) + 1 },
          { key: 'from', label: 'Previous due', render: (r) => fmtDate(r.from) },
          { key: 'to', label: 'Revised due', render: (r) => fmtDate(r.to) },
          { key: 'type', label: 'Type', render: (r) => (r.source === 'edit' ? 'Edit' : 'Extension') },
          { key: 'reason', label: 'Reason', render: (r) => r.reason || '—' },
          { key: 'by', label: 'Changed by', render: (r) => byName(r.by) },
          { key: 'at', label: 'Changed on', render: (r) => when(r.at) },
        ]}
        rows={revs}
        emptyText="The due date has not been revised."
      />
      {others.length > 0 && (
        <>
          <div className="section-label" style={{ marginTop: 16 }}>Other edits</div>
          <DataTable
            columns={[
              { key: 'field', label: 'Field', render: (c) => FIELD_LABELS[c.field] ?? c.field },
              { key: 'from', label: 'From', render: (c) => showValue(c.field, c.from) },
              { key: 'to', label: 'To', render: (c) => showValue(c.field, c.to) },
              { key: 'reason', label: 'Reason', render: (c) => c.reason || '—' },
              { key: 'by', label: 'Changed by', render: (c) => byName(c.by) },
              { key: 'at', label: 'Changed on', render: (c) => when(c.at) },
            ]}
            rows={others}
            emptyText="No other edits."
          />
        </>
      )}
    </Modal>
  );
}

// Correct a task the signed-in lead assigned: members, project, stage, deliverable,
// due date and priority, each change recorded with a mandatory reason.
function EditTaskModal({ task, teamProjects, includeLeads = false, onClose }) {
  const queryClient = useQueryClient();
  const initial = {
    project: idOf(task.project),
    members: [...new Set((task.members ?? []).map((m) => idOf(m)).filter(Boolean))].sort(),
    stage: task.stage ?? '',
    deliverable: task.deliverable ?? '',
    dueDate: task.dueDate ? new Date(task.dueDate).toISOString().slice(0, 10) : '',
    priority: task.priority ?? 'Medium',
  };
  const [project, setProject] = useState(initial.project);
  const [selMembers, setSelMembers] = useState(initial.members);
  const [stage, setStage] = useState(initial.stage);
  const [deliverable, setDeliverable] = useState(initial.deliverable);
  const [dueDate, setDueDate] = useState(initial.dueDate);
  const [priority, setPriority] = useState(initial.priority);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const roster = useQuery({ queryKey: ['task-assignees', project], queryFn: () => tasksApi.assignees(project), enabled: !!project, retry: false });
  const eligible = (roster.data?.items ?? []).filter((member) => includeLeads || !member.isLead);
  const people = [...new Map(eligible.map((member) => [memberId(member), member])).values()];
  const taskNames = new Map((task.members ?? []).map((m) => [idOf(m), empName(typeof m === 'object' ? (m.employee ?? m) : m)]));
  // Current members the roster no longer lists stay visible (while the project is unchanged) so none is dropped unseen.
  const extras = project === initial.project ? initial.members.filter((id) => !people.some((m) => memberId(m) === id)) : [];
  const deliverableOptions = stageDeliverables(stage, expandServiceCodes(people.map((m) => m.service)));
  const stageOptions = stage && !TASK_STAGES.includes(stage) ? [...TASK_STAGES, stage] : TASK_STAGES;
  const save = useMutation({
    mutationFn: (body) => tasksApi.correct(task._id, body),
    onSuccess: () => {
      for (const key of ['tasks', 'tasks-mine', 'tasks-mine-uwp', 'project-audit']) queryClient.invalidateQueries({ queryKey: [key] });
      onClose();
    },
    onError: (e) => setErr(e.message),
  });
  function toggle(id) {
    setSelMembers((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }
  function submit(e) {
    e.preventDefault();
    setErr('');
    if (!selMembers.length) return setErr('Select at least one team member.');
    if (!deliverable.trim()) return setErr('Deliverable / task text is required.');
    if (!reason) return setErr('Select a reason for the change.');
    const body = {};
    if (JSON.stringify([...selMembers].sort()) !== JSON.stringify(initial.members)) body.members = selMembers;
    if (project !== initial.project) body.project = project;
    if (stage !== initial.stage && stage) body.stage = stage;
    if (deliverable.trim() !== initial.deliverable) body.deliverable = deliverable.trim();
    if (dueDate !== initial.dueDate) body.dueDate = dueDate;
    if (priority !== initial.priority) body.priority = priority;
    if (!Object.keys(body).length) return setErr('No changes to save.');
    save.mutate({ ...body, reason });
  }
  const what = [task.stage, task.deliverable].filter(Boolean).join(' · ') || 'Task';
  return (
    <Modal title={`Edit task — ${what}`} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-row">
          <label className="form-label">Assigned to *</label>
          {project && roster.isLoading ? <EmptyState text="Loading the allocated project team…" /> : roster.isError ? <div role="alert">{roster.error.message}</div> : people.length === 0 && extras.length === 0 ? (
            <EmptyState text={project ? 'No confirmed team members are allocated to this project.' : 'Select a project to load its team members.'} />
          ) : (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {people.map((m) => {
                const id = memberId(m);
                return (
                  <label key={id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                    <input type="checkbox" checked={selMembers.includes(id)} onChange={() => toggle(id)} />
                    {memberName(m)}{m.service ? ` (${m.service})` : ''}
                  </label>
                );
              })}
              {extras.map((id) => (
                <label key={id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                  <input type="checkbox" checked={selMembers.includes(id)} onChange={() => toggle(id)} />
                  {taskNames.get(id) || id} (not in current team)
                </label>
              ))}
            </div>
          )}
        </div>
        <div className="field-grid">
          <div className="form-row">
            <label className="form-label">Project *</label>
            <select className="filter-select" style={{ width: '100%' }} aria-label="Task project" value={project} onChange={(e) => { if (e.target.value !== project) { setProject(e.target.value); setSelMembers([]); } }}>
              {!teamProjects.some((p) => idOf(p) === project) && <option value={project}>{projLabel(task.project)}</option>}
              {teamProjects.map((p) => <option key={idOf(p)} value={idOf(p)}>{p.jobNumber || 'Job number not recorded'} · {p.name}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label">Stage</label>
            <select className="form-input" aria-label="Stage" value={stage} onChange={(e) => setStage(e.target.value)}>
              <option value="">Select stage</option>
              {stageOptions.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label">Due date</label>
            <input type="date" className="form-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
          <div className="form-row">
            <label className="form-label">Priority</label>
            <select className="filter-select" style={{ width: '100%' }} value={priority} onChange={(e) => setPriority(e.target.value)}>
              {['Low', 'Medium', 'High', 'Urgent'].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
        </div>
        <div className="form-row">
          <label className="form-label">Deliverable / task *</label>
          <input className="form-input" list="edit-task-deliverables" value={deliverable} onChange={(e) => setDeliverable(e.target.value)} />
          <datalist id="edit-task-deliverables">{deliverableOptions.map((name) => <option key={name} value={name} />)}</datalist>
        </div>
        <div className="form-row">
          <label className="form-label">Reason for change *</label>
          <select className="form-input" aria-label="Reason for change" required value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Select a reason</option>
            {TASK_EDIT_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
        <button type="submit" className="btn-primary" disabled={save.isPending || roster.isLoading}>
          {save.isPending ? 'Saving…' : 'Save changes'}
        </button>
      </form>
    </Modal>
  );
}

function DeliverableAddPanel({ teamProjects, members }) {
  void members;
  const queryClient = useQueryClient();
  const [project, setProject] = useState('');
  const [deliverable, setDeliverable] = useState('');
  const [stage, setStage] = useState('');
  const [other, setOther] = useState(false);
  const [dueDate, setDueDate] = useState('');
  const [err, setErr] = useState('');
  const create = useMutation({
    mutationFn: (body) => deliverablesApi.create(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deliverables'] });
      queryClient.invalidateQueries({ queryKey: ['deliverables-log-project'] });
      setErr('');
      setDeliverable('');
      setOther(false);
      setStage('');
      setDueDate('');
    },
    onError: (e) => setErr(e.message),
  });
  return (
    <Panel title="Add a project deliverable" sub="Based on the Architect's Intent and specific project requirements — tracked through the Design Management workflow">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setErr('');
          if (!project) {
            setErr('Select a project.');
            return;
          }
          if (!stage) {
            setErr('Select a stage.');
            return;
          }
          if (!deliverable.trim()) {
            setErr('Deliverable name is required.');
            return;
          }
          create.mutate({
            project,
            deliverable: deliverable.trim(),
            stage: stage || undefined,
            dueDate: dueDate || undefined,
          });
        }}
      >
        <div className="field-grid">
          <div className="form-row">
            <label className="form-label">Project *</label>
            <select className="filter-select" style={{ width: '100%' }} value={project} onChange={(e) => setProject(e.target.value)}>
              <option value="">Select project</option>
              {teamProjects.map((p) => (
                <option key={String(p._id ?? p.id)} value={String(p._id ?? p.id)}>
                  {p.jobNumber || 'Job number not recorded'} · {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label">Stage *</label>
            <select className="form-input" aria-label="Stage" value={stage} onChange={(e) => { setStage(e.target.value); setDeliverable(''); setOther(false); }}>
              <option value="">Select stage</option>
              {PROCESS_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label">Deliverable *</label>
            <select className="form-input" aria-label="Deliverable" value={other ? OTHER_DELIVERABLE : deliverable} onChange={(e) => (e.target.value === OTHER_DELIVERABLE ? (setOther(true), setDeliverable('')) : (setOther(false), setDeliverable(e.target.value)))}>
              <option value="">{stage ? 'Select deliverable' : 'Select a stage first'}</option>
              {stageDeliverables(stage, expandServiceCodes((members ?? []).map((m) => m.service))).map((name) => <option key={name} value={name}>{name}</option>)}
              <option value={OTHER_DELIVERABLE}>Other (specify)</option>
            </select>
            {other && <input className="form-input" style={{ marginTop: 6 }} aria-label="Deliverable name" value={deliverable} onChange={(e) => setDeliverable(e.target.value)} placeholder="Name the deliverable" />}
          </div>
          <div className="form-row">
            <label className="form-label">Due date</label>
            <input type="date" className="form-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
        </div>
        {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
        {create.isError && (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{create.error.message}</div>
        )}
        <button type="submit" className="btn-primary" disabled={create.isPending}>
          {create.isPending ? 'Saving…' : 'Add deliverable'}
        </button>
      </form>
    </Panel>
  );
}

const REVISION_RAISED_BY = ['Internal', 'Client', 'Architect', 'PMC'];
const REVISION_SERVICES = ['STR', 'ELE', 'HVAC', 'PHE', 'FIRE', 'BIM', 'GBS'];


function RevisionEntryPanel({ teamProjects, members: teamMembers = [], canCreate }) {
  const queryClient = useQueryClient();
  const [project, setProject] = useState('');
  const [stage, setStage] = useState('');
  const [drawing, setDrawing] = useState('');
  const [revNo, setRevNo] = useState('');
  const [details, setDetails] = useState('');
  const [resubmissionDue, setResubmissionDue] = useState('');
  const [raisedBy, setRaisedBy] = useState('Internal');
  const [service, setService] = useState('');
  const [otherDrawing, setOtherDrawing] = useState(false);
  const priority = 'Normal';
  // The people a revision can be allotted to are the project's team (same list as Assign Task).
  const rosterQ = useQuery({
    queryKey: ['task-assignees', project],
    queryFn: () => tasksApi.assignees(project),
    enabled: !!project,
    retry: false,
  });
  const members = useMemo(() => {
    // Roles that cannot read the project roster (QA/QC, peer review) keep the team's own members.
    const source = rosterQ.isError ? teamMembers : (rosterQ.data?.items ?? []).filter((m) => !m.isLead);
    return [...new Map(source.filter((m) => memberId(m)).map((m) => [memberId(m), m])).values()];
  }, [rosterQ.data, rosterQ.isError, teamMembers]);
  const [err, setErr] = useState('');
  const [emailLog, setEmailLog] = useState(null);
  const [notifyEmployees, setNotifyEmployees] = useState([]);
  const empQ = useQuery({ queryKey: ['employees-revision-notify'], queryFn: () => employeesApi.list({}) });
  const notifyOptions = (empQ.data?.items ?? []).filter((e) => /director|design management/i.test(String(e.designation ?? '')));
  function toggleNotify(id) {
    setNotifyEmployees((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }
  const empLabel = (e) => `${[e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || '—'}${e.designation ? ` · ${e.designation}` : ''}`;
  const create = useMutation({
    mutationFn: (body) => revisionsApi.create(body),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['revisions'] });
      setErr('');
      setEmailLog(data?.item?.emailLog ?? data?.emailLog ?? []);
    },
    onError: (e) => setErr(e.message),
  });
  if (!canCreate) {
    return (
      <Panel title="Revision entry">
        <EmptyState text="Revision entry is available to team leads, QA/QC, peer reviewers and directors." />
      </Panel>
    );
  }
  return (
    <Panel title="Revision entry" sub="Log a revision as it happens. It is added to the Revision log, and email notifications go out to the concerned people automatically on submit.">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setErr('');
          setEmailLog(null);
          if (!project) {
            setErr('Select a project.');
            return;
          }
          if (!stage) {
            setErr('Select the stage.');
            return;
          }
          if (!drawing.trim()) {
            setErr('Select the drawing / deliverable being revised.');
            return;
          }
          if (!details.trim()) {
            setErr('Details are required.');
            return;
          }
          create.mutate({
            project,
            raisedBy,
            service: service || undefined,
            stage: stage || undefined,
            drawing: drawing || undefined,
            revNo: revNo || undefined,
            resubmissionDue: resubmissionDue || undefined,
            details: details.trim(),
            priority,
            notifyEmployees,
          });
        }}
      >
        <div className="field-grid">
          <div className="form-row">
            <label className="form-label">Project *</label>
            <select className="filter-select" style={{ width: '100%' }} value={project} onChange={(e) => setProject(e.target.value)}>
              <option value="">Select project</option>
              {teamProjects.map((p) => (
                <option key={String(p._id ?? p.id)} value={String(p._id ?? p.id)}>
                  {p.jobNumber || 'Job number not recorded'} · {p.name}
                </option>
              ))}
            </select>
          </div>
          {/* 13 Nov 2026: stage and deliverable dropdowns from the process manual. */}
          <div className="form-row">
            <label className="form-label" htmlFor="rev-stage">Stage *</label>
            <select id="rev-stage" className="filter-select" style={{ width: '100%' }} value={stage} onChange={(e) => { setStage(e.target.value); setDrawing(''); setOtherDrawing(false); }}>
              <option value="">Select stage</option>
              {PROCESS_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="rev-drawing">Drawing / deliverable *</label>
            <select
              id="rev-drawing"
              className="filter-select"
              style={{ width: '100%' }}
              value={otherDrawing ? OTHER_DELIVERABLE : drawing}
              disabled={!stage}
              onChange={(e) => {
                if (e.target.value === OTHER_DELIVERABLE) { setOtherDrawing(true); setDrawing(''); }
                else { setOtherDrawing(false); setDrawing(e.target.value); }
              }}
            >
              <option value="">{stage ? 'Select deliverable' : 'Select a stage first'}</option>
              {stageDeliverables(stage, expandServiceCodes(service ? [service] : members.map((m) => m.service))).map((d) => <option key={d} value={d}>{d}</option>)}
              <option value={OTHER_DELIVERABLE}>Other (type it)</option>
            </select>
            {otherDrawing && (
              <input className="form-input" style={{ marginTop: 6 }} value={drawing} onChange={(e) => setDrawing(e.target.value)} placeholder="Type the drawing / deliverable being revised" aria-label="Other drawing or deliverable" />
            )}
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="rev-service">Service</label>
            <select id="rev-service" className="filter-select" style={{ width: '100%' }} value={service} onChange={(e) => setService(e.target.value)}>
              <option value="">My team's service</option>
              {REVISION_SERVICES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label">Revision no.</label>
            <input className="form-input" value={revNo} onChange={(e) => setRevNo(e.target.value)} />
          </div>
          <div className="form-row">
            <label className="form-label">Raised by</label>
            <select aria-label="Raised by" className="filter-select" style={{ width: '100%' }} value={raisedBy} onChange={(e) => setRaisedBy(e.target.value)}>
              {REVISION_RAISED_BY.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label">Date raised</label>
            <input type="date" className="form-input" value={new Date().toISOString().slice(0,10)} readOnly />
          </div>
          <div className="form-row">
            <label className="form-label">Resubmission due</label>
            <input type="date" className="form-input" value={resubmissionDue} onChange={(e) => setResubmissionDue(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <label className="form-label">Details *</label>
          <textarea className="form-input" value={details} onChange={(e) => setDetails(e.target.value)} />
        </div>

        <div className="form-row">
          <label className="form-label">Also notify</label>
          <EmployeeFilter employees={notifyOptions} selectedIds={notifyEmployees} label="Revision notifications">{shown => <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {shown.map((e) => (
              <label key={String(e._id ?? e.id)} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                <input type="checkbox" checked={notifyEmployees.includes(String(e._id ?? e.id))} onChange={() => toggleNotify(String(e._id ?? e.id))} />
                {empLabel(e)}
              </label>
            ))}
          </div>}</EmployeeFilter>
        </div>
        {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
        <button type="submit" className="btn-primary" disabled={create.isPending}>
          {create.isPending ? 'Saving…' : 'Log revision'}
        </button>
      </form>
      {emailLog && (
        <div style={{ marginTop: 16 }}>
          <div className="section-label">Notification log</div>
          {emailLog.length === 0 ? (
            <EmptyState text="No one was notified." />
          ) : (
            <ul style={{ fontSize: 13, paddingLeft: 18 }}>
              {emailLog.map((line, i) => (
                <li key={i}>{typeof line === 'string' ? line : JSON.stringify(line)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Panel>
  );
}

function RecruitmentPanel({ rows, canSetStatus, projectId }) {
  const queryClient = useQueryClient();
  const [department, setDepartment] = useState('');
  const [position, setPosition] = useState('');
  const [headcount, setHeadcount] = useState('1');
  const [fresherExperienced, setFresherExperienced] = useState('Fresher');
  const [experience, setExperience] = useState('');
  const [timeline, setTimeline] = useState('');
  const [qualifications, setQualifications] = useState('');
  const [skills, setSkills] = useState('');
  const [tools, setTools] = useState('');
  const [jd, setJd] = useState('');
  const [workload, setWorkload] = useState('');
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [err, setErr] = useState('');
  const create = useMutation({
    mutationFn: (body) => recruitmentApi.create({ ...body, project: projectId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recruitment-mine'] });
      queryClient.invalidateQueries({ queryKey: ['recruitment'] });
      setErr('');
      setDepartment('');
      setPosition('');
      setHeadcount('1');
      setExperience('');
      setTimeline('');
      setQualifications('');
      setSkills('');
      setTools('');
      setJd('');
      setWorkload('');
      setReason('');
      setRemarks('');
    },
    onError: (e) => setErr(e.message),
  });
  const setStatus = useMutation({
    mutationFn: ({ id, status }) => recruitmentApi.setStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recruitment-mine'] });
      queryClient.invalidateQueries({ queryKey: ['recruitment'] });
    },
  });

  function submit(status) {
    setErr('');
    if (!department.trim()) {
      setErr('Department / Team is required.');
      return;
    }
    if (!position.trim()) {
      setErr('Position is required.');
      return;
    }
    create.mutate({
      department: department.trim(),
      position: position.trim(),
      headcount: Number(headcount) || 1,
      fresherExperienced: fresherExperienced || undefined,
      experience: experience || undefined,
      timeline: timeline || undefined,
      qualifications: qualifications || undefined,
      skills: skills || undefined,
      tools: tools || undefined,
      jd: jd || undefined,
      workload: workload || undefined,
      reason: reason || undefined,
      remarks: remarks || undefined,
      status,
    });
  }

  return (
    <>
      <Panel title="New recruitment request" sub="Raise a request for the Recruitment / HR team when your team needs a new hire">
        <div className="field-grid">
          <div className="form-row">
            <label className="form-label">Department / Team *</label>
            <select className="filter-select" style={{ width: '100%' }} value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">Select department</option>
              {['Structural', 'Electrical', 'Mechanical', 'Plumbing', 'Fire', 'QS', 'QA/QC', 'BIM', 'GBS', 'Peer Review', 'Design Management Coordination', 'Admin', 'HR', 'Finance', 'Marketing'].map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label">Position / Designation *</label>
            <input className="form-input" value={position} onChange={(e) => setPosition(e.target.value)} placeholder="e.g. Junior Designer" />
          </div>
          <div className="form-row">
            <label className="form-label">No. of employees required</label>
            <input type="number" min="1" className="form-input" value={headcount} onChange={(e) => setHeadcount(e.target.value)} />
          </div>
          <div className="form-row">
            <label className="form-label">Fresher / Experienced</label>
            <select className="filter-select" style={{ width: '100%' }} value={fresherExperienced} onChange={(e) => setFresherExperienced(e.target.value)}>
              <option>Fresher</option>
              <option>Experienced</option>
            </select>
          </div>
          <div className="form-row">
            <label className="form-label">Required experience</label>
            <input className="form-input" value={experience} onChange={(e) => setExperience(e.target.value)} placeholder="e.g. 2–4 years" />
          </div>
          <div className="form-row">
            <label className="form-label">Preferred joining timeline</label>
            <input className="form-input" value={timeline} onChange={(e) => setTimeline(e.target.value)} placeholder="e.g. Within 4 weeks" />
          </div>
          <div className="form-row">
            <label className="form-label">Required qualifications</label>
            <input className="form-input" value={qualifications} onChange={(e) => setQualifications(e.target.value)} placeholder="e.g. B.E./B.Tech Civil" />
          </div>
          <div className="form-row">
            <label className="form-label">Technical skills</label>
            <input className="form-input" value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="e.g. RCC design, STAAD.Pro" />
          </div>
          <div className="form-row">
            <label className="form-label">Required software / tools knowledge</label>
            <input className="form-input" value={tools} onChange={(e) => setTools(e.target.value)} placeholder="e.g. AutoCAD, ETABS, Revit" />
          </div>
        </div>
        <div className="form-row">
          <label className="form-label">Job description (JD)</label>
          <textarea className="form-input" value={jd} onChange={(e) => setJd(e.target.value)} placeholder="Key responsibilities for this role" />
        </div>
        <div className="form-row">
          <label className="form-label">Project / workload requirement</label>
          <input className="form-input" value={workload} onChange={(e) => setWorkload(e.target.value)} placeholder="Which project(s) or workload this hire supports" />
        </div>
        <div className="form-row">
          <label className="form-label">Reason for requirement</label>
          <input className="form-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Backfill, new project, workload increase" />
        </div>
        <div className="form-row">
          <label className="form-label">Additional remarks</label>
          <textarea className="form-input" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </div>
        {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn-primary" disabled={create.isPending} onClick={() => submit('Submitted')}>
            {create.isPending ? 'Submitting…' : 'Submit request'}
          </button>
          <button type="button" className="approve-btn" disabled={create.isPending} onClick={() => submit('Draft')}>
            Save as draft
          </button>
        </div>
      </Panel>
      <Panel title="My recruitment requests" sub="Track progress through to joining">
        <DataTable
          columns={[
            { key: 'id', label: 'ID', render: (r) => String(r._id ?? r.id ?? '').slice(-6) || '—' },
            { key: 'position', label: 'Position', render: (r) => r.position ?? '—' },
            { key: 'department', label: 'Dept.', render: (r) => departmentLabel(r.department) ?? '—' },
            { key: 'headcount', label: 'Headcount', render: (r) => r.headcount ?? '—' },
            { key: 'submitted', label: 'Submitted', render: (r) => fmtDate(r.createdAt) },
            {
              key: 'status',
              label: 'Status',
              render: (r) => <StatusPill tone={toneFor(r.status)}>{r.status ?? '—'}</StatusPill>,
            },
            { key: 'update', label: 'Latest update', render: (r) => fmtDate(r.updatedAt) },
            {
              key: 'actions',
              label: 'Status',
              render: (r) =>
                canSetStatus ? (
                  <span style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="approve-btn"
                      onClick={() => setStatus.mutate({ id: r._id, status: 'Approved' })}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="approve-btn"
                      onClick={() => setStatus.mutate({ id: r._id, status: 'Rejected' })}
                    >
                      Reject
                    </button>
                  </span>
                ) : (
                  '—'
                ),
            },
          ]}
          rows={rows}
          emptyText="No recruitment requests yet."
        />
        {!canSetStatus && (
          <p style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 8 }}>
            Status changes are restricted to HR.
          </p>
        )}
      </Panel>
    </>
  );
}
