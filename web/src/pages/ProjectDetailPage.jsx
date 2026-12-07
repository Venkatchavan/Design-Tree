import EmployeeSelect from '../components/EmployeeSelect.jsx';
import { SpocContacts, ProjectEdit, ProjectHold, CoordinationPanel } from '../components/ProjectUpdates.jsx';
import StageApprovalPanel from '../components/StageApprovalPanel.jsx';
import { DirectoryTab } from './MyCoordinationPage.jsx';
import SpocMeetings from '../components/meetings/SpocMeetings.jsx';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { projectsApi, employeesApi, usersApi } from '../lib/api.js';
import { discApi, drawingAckApi, gbsApi, peerApi, serviceDashboardApi, stageReviewApi, variationApi, visitsApi, weeklyReportApi, workItemApi } from '../lib/functionsApi.js';
import { billingApi } from '../lib/phase3Api.js';
import { deliverablesApi, drawingsApi, revisionsApi } from '../lib/workApi.js';
import { summarizeRevisions } from '../lib/revisionSummary.js';
import { displayStatus, displayTone, splitMeetings } from '../lib/meetingsLogic.js';
import { manualStage, PROCESS_STAGES } from '../lib/processManual.js';
import { varianceLabel, calendarDays } from '../lib/stageTimeline.js';
import { serviceNames } from '../lib/services.js';
import { meetingsApi } from '../lib/phase4bApi.js';
import Panel from '../components/Panel.jsx';
import ClientRfiPanel from '../components/ClientRfiPanel.jsx';
import DbrWorkflowPanel from '../components/DbrWorkflowPanel.jsx';
import RevisionNotified from '../components/RevisionNotified.jsx';
import ProjectDeliverables from '../components/ProjectDeliverables.jsx';
import Tabs from '../components/Tabs.jsx';
import DataTable from '../components/DataTable.jsx';
import KpiCard from '../components/KpiCard.jsx';
import ProjectServiceWorkspace, { SERVICE_TABS, empName, fmtDate, idOf } from '../components/ProjectServiceWorkspace.jsx';
import StatusPill, { statusTone } from '../components/StatusPill.jsx';
import Modal from '../components/Modal.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Field from '../components/Field.jsx';
import LocationModal from '../components/LocationModal.jsx';
import SpocFollowUpPanel from '../components/SpocFollowUpPanel.jsx';

const COORD_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'documents', label: 'Project Directory' },
  { key: 'meetings', label: 'Meetings' },
  { key: 'deliverables', label: 'Deliverables & drawings' },
  { key: 'revisions', label: 'Revision logs' },
  { key: 'pending', label: 'Pending & follow-up' },
  { key: 'coordination', label: 'Coordination' },
];

const DOCUMENT_TABS = [
  { key: 'directory', label: 'Project Directory' },
  { key: 'dbr', label: 'DBR (Design Basis Report)' },
];

function DbrDocumentPanel({ projectId }) {
  const deliverablesQ = useQuery({
    queryKey: ['project-dbr-deliverables', projectId],
    queryFn: () => deliverablesApi.list({ project: projectId }),
    enabled: !!projectId,
  });
  const rows = (deliverablesQ.data?.items ?? []).filter((item) =>
    /\bDBR\b|design basis report/i.test(`${item.deliverable ?? ''} ${item.specify ?? ''}`),
  );

  return (
    <Panel title="DBR deliverables" sub="DBR deliverable information for this project">
      {deliverablesQ.isLoading ? <EmptyState text="Loading DBR information…" /> : deliverablesQ.isError ? (
        <div className="login-error" role="alert" style={{ display: 'block' }}>{deliverablesQ.error.message}</div>
      ) : (
        <DataTable
          columns={[
            { key: 'deliverable', label: 'Deliverable', render: (item) => item.deliverable ?? item.specify ?? 'DBR' },
            { key: 'stage', label: 'Stage' },
            { key: 'assignedTo', label: 'Assigned to', render: (item) => empName(item.assignedTo) },
            { key: 'plannedDate', label: 'Planned date', render: (item) => fmtDate(item.plannedDate) },
            { key: 'dueDate', label: 'Due date', render: (item) => fmtDate(item.dueDate) },
            { key: 'status', label: 'Status', render: (item) => <StatusPill status={item.status}>{item.status ?? '—'}</StatusPill> },
          ]}
          rows={rows}
          emptyText="No DBR deliverable has been recorded for this project."
        />
      )}
    </Panel>
  );
}

const TOP_TABS = [
  { key: 'coordinator', label: 'Coordinator' },
  ...SERVICE_TABS.map((s) => ({ key: s.key, label: s.label })),
];

// Services offered by the Stage timing dropdown (SMEPF).
const TIMING_SERVICES = ['Structural', 'Mechanical', 'Electrical', 'Plumbing', 'Fire'];
const STAGE_ORDER = ['Preliminary concept', 'Concept', 'Schematic', 'Design development', 'Tender', 'GFC'];

const DAY = 86400000;

const listOf = (d) => (Array.isArray(d) ? d : (d?.items ?? []));
const asObj = (v) => (v && typeof v === 'object' ? v : {});

function OwnerDatesModal({ project, mode, onClose }) {
  const queryClient = useQueryClient();
  const [owner, setOwner] = useState(project.owner ?? '');
  const [startDate, setStartDate] = useState((project.startDate ?? '').slice(0, 10));
  const [expectedCompletion, setExpectedCompletion] = useState(
    (project.expectedCompletion ?? '').slice(0, 10),
  );
  const [revisedCompletion, setRevisedCompletion] = useState(
    (project.revisedCompletion ?? '').slice(0, 10),
  );
  const [actualCompletion, setActualCompletion] = useState(
    (project.actualCompletion ?? '').slice(0, 10),
  );

  const save = useMutation({
    mutationFn: (body) => projectsApi.update(project._id, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', project._id] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['projects-stats'] });
      onClose();
    },
  });

  function handleSubmit(e) {
    e.preventDefault();
    if (mode === 'owner') save.mutate({ owner });
    else {
      save.mutate({
        startDate: startDate || null,
        expectedCompletion: expectedCompletion || null,
        revisedCompletion: revisedCompletion || null,
        actualCompletion: actualCompletion || null,
      });
    }
  }

  return (
    <Modal title={mode === 'owner' ? 'Change owner' : 'Edit dates'} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        {mode === 'owner' ? (
          <div className="form-row">
            <label className="form-label" htmlFor="pd-owner">Owner</label>
            <input
              id="pd-owner"
              className="form-input"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
            />
          </div>
        ) : (
          <>
            <div className="form-row">
              <label className="form-label" htmlFor="pd-start">Start date</label>
              <input id="pd-start" className="form-input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="form-row">
              <label className="form-label" htmlFor="pd-exp">Expected completion</label>
              <input id="pd-exp" className="form-input" type="date" value={expectedCompletion} onChange={(e) => setExpectedCompletion(e.target.value)} />
            </div>
            <div className="form-row">
              <label className="form-label" htmlFor="pd-rev">Revised completion</label>
              <input id="pd-rev" className="form-input" type="date" value={revisedCompletion} onChange={(e) => setRevisedCompletion(e.target.value)} />
            </div>
            <div className="form-row">
              <label className="form-label" htmlFor="pd-act">Actual completion</label>
              <input id="pd-act" className="form-input" type="date" value={actualCompletion} onChange={(e) => setActualCompletion(e.target.value)} />
            </div>
          </>
        )}
        {save.isError && (
          <div className="login-error" role="alert" style={{ display: 'block' }}>
            {save.error.message}
          </div>
        )}
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save'}
        </button>
      </form>
    </Modal>
  );
}

// Contacts arrive as objects ({name, company, email, ...}) from the API
// or as plain strings from the New Project form — render either safely.
function contactText(c) {
  if (!c) return '—';
  if (typeof c === 'string') return c;
  if (typeof c === 'object') {
    return [c.name, c.company, c.email, c.phone].filter(Boolean).join(' · ') || '—';
  }
  return String(c);
}

function PortalAccessPanel({ projectId, initialIds, isAdmin }) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState((initialIds ?? []).map(String));

  const usersQ = useQuery({
    queryKey: ['users-portal', projectId],
    queryFn: () => usersApi.list({}),
    enabled: isAdmin,
    retry: false,
  });
  const save = useMutation({
    meta: { success: 'Portal access saved.' },
    mutationFn: (userIds) => projectsApi.setPortalUsers(projectId, userIds),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId] });
    },
  });

  if (!isAdmin) return null;
  const users = usersQ.data?.items ?? usersQ.data ?? [];
  const external = users.filter((u) => u.role === 'client' || u.role === 'architect');

  function toggle(uid) {
    setSelected((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));
  }

  return (
    <div style={{ marginTop: 12 }}>
      <div className="section-label">Portal access — Client / Architect portal</div>
      {usersQ.isLoading ? (
        <EmptyState text="Loading users…" />
      ) : usersQ.isError ? (
        <div className="login-error" role="alert" style={{ display: 'block' }}>
          {usersQ.error.message}
        </div>
      ) : external.length === 0 ? (
        <EmptyState text="No client / architect logins yet — create them in HR → External access, then assign projects here." />
      ) : (
        <>
          {external.map((u) => {
            const uid = String(u._id ?? u.id);
            return (
              <label key={uid} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}>
                <input type="checkbox" checked={selected.includes(uid)} onChange={() => toggle(uid)} />
                {u.name ?? u.email} ({u.role})
              </label>
            );
          })}
          {save.isError && (
            <div className="login-error" role="alert" style={{ display: 'block' }}>
              {save.error.message}
            </div>
          )}
          <button type="button" className="approve-btn" disabled={save.isPending} onClick={() => save.mutate(selected)} style={{ marginTop: 8 }}>
            {save.isPending ? 'Saving…' : 'Save portal access'}
          </button>
        </>
      )}
    </div>
  );
}

// Dropdown value for "No SPOC" (projects that do not need a coordinator).
const NO_SPOC = '__no_spoc__';
// Services the Design Management Head can open a project for. SMEPF goes through
// the Coordinator (SPOC); any single service goes straight to that service's Team Lead.
const SMEPF = 'SMEPF';
const ALLOCATION_SERVICES = [
  { value: 'STR', label: 'STR' },
  { value: 'HVAC', label: 'Mechanical (M)' },
  { value: 'ELE', label: 'Electrical (E)' },
  { value: 'PHE', label: 'Plumbing (P)' },
  { value: 'FIRE', label: 'Fire (F)' },
  { value: 'Peer Review', label: 'Peer Review' },
  { value: SMEPF, label: 'SMEPF' },
];
const SERVICE_PATTERNS = {
  STR: /\bstr\b|struct/i,
  HVAC: /\bhvac\b|mechanic/i,
  ELE: /\bele\b|electric/i,
  PHE: /\bphe\b|plumb/i,
  FIRE: /\bfire\b|f&ls/i,
  'Peer Review': /peer/i,
};
const allocationServiceLabel = (value) => ALLOCATION_SERVICES.find((s) => s.value === value)?.label ?? value;

export default function ProjectDetailPage({ bootstrap }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [modal, setModal] = useState(null);
  const [detailsOpen,setDetailsOpen]=useState(false);
  const [locOpen, setLocOpen] = useState(false);
  const [spocId, setSpocId] = useState('');
  const [allocService, setAllocService] = useState(SMEPF);
  const [teamLeadId, setTeamLeadId] = useState('');
  const [changingSpoc, setChangingSpoc] = useState(false);
  const [top, setTop] = useState('coordinator');
  const [coord, setCoord] = useState('overview');
  const [documentsTab, setDocumentsTab] = useState('directory');
  const [stageStatusFilter, setStageStatusFilter] = useState('');
  const [timingService, setTimingService] = useState('');

  const role = bootstrap?.role?.key ?? '';
  const q = useQuery({
    queryKey: ['project', id],
    queryFn: () => projectsApi.get(id),
    refetchInterval: 10000,
  });
  const isAdmin = role === 'admin_billing';
  const isTD = role === 'technical_director';
  const assignedProjectsQ = useQuery({
    queryKey: ['spoc-assigned-projects'],
    queryFn: () => projectsApi.list({}),
    enabled: role === 'coordinator',
  });
  // 13 Nov 2026: the SPOC registers client RFIs here; PTL and above see the full RFI log.
  const rfiLogRoles = ['coordinator', 'team_lead', 'assoc_technical_director', 'technical_director', 'associate_director', 'executive_director', 'founding_director', 'working_director', 'design_mgmt_head'];
  const coordTabs = rfiLogRoles.includes(role)
    ? [...COORD_TABS, { key: 'rfis', label: 'RFI Log' }]
    : COORD_TABS;

  const employees = useQuery({
    queryKey: ['employees-spoc', id],
    queryFn: () => employeesApi.list({}),
    enabled: !!id,
    retry: false,
  });
  const spocOptions = useQuery({
    queryKey: ['eligible-spocs'],
    queryFn: employeesApi.spocOptions,
    enabled: (isAdmin || isTD) && (q.data?.project?.activation?.status !== 'Activated' || changingSpoc),
    retry: false,
    refetchInterval: 10000,
  });
  const singleService = allocService !== SMEPF;
  const teamLeadOptions = useQuery({
    queryKey: ['allocation-options'],
    queryFn: employeesApi.allocationOptions,
    enabled: (isAdmin || isTD) && singleService && (q.data?.project?.activation?.status !== 'Activated' || changingSpoc),
    retry: false,
  });
  const stagesQ = useQuery({ queryKey: ['project-stages', id], queryFn: () => billingApi.stages({ project: id }), enabled: !!id, retry: false, refetchInterval: role === 'coordinator' ? 10_000 : false });
  const drawingsQ = useQuery({ queryKey: ['project-drawings', id], queryFn: () => drawingsApi.list({ project: id }), enabled: !!id, retry: false });
  const revisionsQ = useQuery({ queryKey: ['project-revisions', id], queryFn: () => revisionsApi.list({ project: id }), enabled: !!id, retry: false });
  const deliverablesQ = useQuery({ queryKey: ['project-deliverables', id], queryFn: () => deliverablesApi.list({ project: id }), enabled: !!id, retry: false });
  const meetingsQ = useQuery({ queryKey: ['project-meetings', id], queryFn: () => meetingsApi.list({ project: id }), enabled: !!id, retry: false });
  const workItemsQ = useQuery({ queryKey: ['project-work-items', id], queryFn: () => workItemApi.list({ project: id }), enabled: !!id, retry: false });
  const visitsQ = useQuery({ queryKey: ['project-visits', id], queryFn: () => visitsApi.list({ project: id }), enabled: !!id, retry: false });
  const weeklyQ = useQuery({ queryKey: ['project-weekly', id], queryFn: () => weeklyReportApi.list({ project: id }), enabled: !!id, retry: false });
  const gbsQ = useQuery({ queryKey: ['project-gbs', id], queryFn: () => gbsApi.get(id), enabled: !!id, retry: false });
  const teamQ = useQuery({ queryKey: ['project-team', id], queryFn: () => projectsApi.team(id), enabled: !!id, retry: false });
  const peersQ = useQuery({ queryKey: ['project-peers', id], queryFn: () => peerApi.list({ project: id }), enabled: !!id, retry: false });
  const discsQ = useQuery({ queryKey: ['project-discs', id], queryFn: () => discApi.list({ project: id }), enabled: !!id, retry: false });
  const variationsQ = useQuery({ queryKey: ['project-variations', id], queryFn: () => variationApi.list({ project: id }), enabled: !!id, retry: false });
  const dashboardsQ = useQuery({ queryKey: ['project-service-dashboards', id], queryFn: () => serviceDashboardApi.list({ project: id }), enabled: !!id, retry: false });
  const stageReviewsQ = useQuery({ queryKey: ['project-stage-reviews', id], queryFn: () => stageReviewApi.list({ project: id }), enabled: !!id, retry: false });
  const drawingAcksQ = useQuery({ queryKey: ['project-drawing-acks', id], queryFn: () => drawingAckApi.list({ project: id }), enabled: !!id, retry: false });

  const activate = useMutation({
    mutationFn: (body) => projectsApi.activate(id, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', id] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['projects-stats'] });
      queryClient.invalidateQueries({ queryKey: ['project-team', id] });
      setSpocId('');
      setTeamLeadId('');
      setAllocService(SMEPF);
      setChangingSpoc(false);
    },
  });

  const saveLocation = useMutation({
    mutationFn: (loc) => projectsApi.update(id, loc),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', id] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      setLocOpen(false);
    },
  });

  if (q.isLoading) return <EmptyState text="Loading project…" />;
  if (q.isError) {
    return (
      <>
        <button type="button" className="back-link" onClick={() => navigate(-1)}>
          ← Back to dashboard
        </button>
        <div className="login-error" role="alert" style={{ display: 'block' }}>
          {q.error.message}
        </div>
      </>
    );
  }

  const project = q.data?.project ?? {};
  const salesforceUrl =
    project.salesforceRecordId && project.salesforceInstanceUrl
      ? `${project.salesforceInstanceUrl}/lightning/r/${project.salesforceObject || 'Project__c'}/${project.salesforceRecordId}/view`
      : null;
  const documentProjectOptions = [...new Map(
    [...listOf(assignedProjectsQ.data), project]
      .filter((candidate) => idOf(candidate))
      .map((candidate) => [idOf(candidate), candidate]),
  ).values()];
  const employeeList = listOf(employees.data);
  const employeeName = (employee) =>
    [employee?.firstName, employee?.lastName].filter(Boolean).join(' ') || employee?.empId || employee?.email || '';
  const employeeLabel = (value) => {
    if (value && typeof value === 'object') {
      const name = employeeName(value);
      if (name) return name;
      const employeeId = idOf(value);
      const match = employeeList.find((employee) => idOf(employee) === employeeId);
      return employeeName(match);
    }
    const employeeId = idOf(value);
    if (!employeeId) return '';
    const match = employeeList.find((employee) => idOf(employee) === employeeId);
    return employeeName(match);
  };
  const allocatedSpocs = (teamQ.data?.allocations ?? [])
    .filter((allocation) => allocation.status === 'Approved')
    .map((allocation) => employeeLabel(allocation.coordinator))
    .filter(Boolean);
  const activationSpoc = employeeLabel(project.activation?.spoc);
  const assignedSpocLabel = [...new Set(allocatedSpocs)].join(', ')
    || activationSpoc
    || (teamQ.isLoading || (project.activation?.spoc && employees.isLoading) ? 'Loading…' : 'Not allocated');
  const currentSpocKey = project.activation?.noSpoc ? NO_SPOC : idOf(project.activation?.spoc);
  const activationTeamLead = idOf(project.activation?.teamLead);
  const allTeamLeads = teamLeadOptions.data?.teamLeads ?? [];
  // Team Leads of the selected service; if none carry that service on their
  // record, every Team Lead is offered so the allocation is never blocked.
  const serviceTeamLeads = allTeamLeads.filter((t) => SERVICE_PATTERNS[allocService]?.test(`${t.department ?? ''} ${t.designation ?? ''}`));
  const teamLeadCandidates = serviceTeamLeads.length ? serviceTeamLeads : allTeamLeads;
  const teamLeadName = (t) => [t.firstName, t.lastName].filter(Boolean).join(' ') || t.empId;
  const pid = String(id);
  const ofProject =(items) => (items ?? []).filter((r) => idOf(r.project) === pid);
  const stages = ofProject(stagesQ.data?.items);
  const filteredStages = stages.filter((stage) => {
    if (!stageStatusFilter) return true;
    const status = String(stage.currentStatus ?? '').trim().toLowerCase();
    if (stageStatusFilter === 'on-hold') return ['on hold', 'onhold', 'paused'].includes(status);
    return status !== '' && !['on hold', 'onhold', 'paused', 'completed', 'cancelled'].includes(status);
  });
  const drawings = ofProject(drawingsQ.data?.items);
  const revisions = ofProject(revisionsQ.data?.items);
  const deliverables = ofProject(deliverablesQ.data?.items);
  const meetings = ofProject(meetingsQ.data?.items);
  const workItemRows = ofProject(listOf(workItemsQ.data));
  const visitRows = ofProject(visitsQ.data?.items);
  const weeklyRows = ofProject(weeklyQ.data?.items);
  const peerRows = ofProject(listOf(peersQ.data));
  const discRows = ofProject(listOf(discsQ.data));
  const variationRows = ofProject(listOf(variationsQ.data));
  const serviceDashboards = ofProject(listOf(dashboardsQ.data));
  const stageReviewRows = ofProject(listOf(stageReviewsQ.data));
  const drawingAckIds = new Set(listOf(drawingAcksQ.data).map((a) => String(a.drawing)));
  const scope = project.scope ?? [];
  const totalFee = scope.reduce((s, r) => s + (Number(r.fee) || 0), 0);
  const contacts = asObj(project.contacts);
  const client = asObj(contacts.client);
  const architect = asObj(contacts.architect);
  const billing = asObj(contacts.billing);
  const loc = asObj(project.location);

  const openRevisions = revisions.filter((r) => String(r.status ?? '') !== 'Cleared');
  const openActions = meetings.flatMap((m) =>
    (m.actions ?? [])
      .filter((a) => String(a.status ?? '') !== 'Completed')
      .map((a) => ({ ...a, meetingTitle: m.title, meetingDate: m.date })),
  );
  // Technical Director's Meetings sub-tab reads every action (open + done).
  const allActions = meetings.flatMap((m) =>
    (m.actions ?? []).map((a) => ({ ...a, meetingTitle: m.title, meetingDate: m.date })),
  );
  // Same split as the left-nav Meetings log: past meetings move to the log
  // even before the SPOC marks them held.
  const { upcoming: upcomingMeetingsList, log: meetingLogList } = splitMeetings(meetings);
  const meetingAttendees = (m) => (m.invites ?? [])
    .map((v) => {
      const e = v.employee ?? v;
      return typeof e === 'object' ? ([e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || '') : String(e ?? '');
    })
    .filter(Boolean)
    .join(', ') || '—';
  const meetingSummary = (m) => {
    const mom = m.mom && typeof m.mom === 'object' ? m.mom : {};
    return mom.discussion?.trim() || mom.decisions?.trim() || (typeof m.momDoc === 'string' ? m.momDoc : '') || '—';
  };
  const actionOwner = (a) => {
    const o = a.owner;
    if (o && typeof o === 'object') return empName(o) ?? '—';
    return o ?? a.service ?? '—';
  };
  const last7 = Date.now() - 7 * DAY;
  const revisionsLast7 = revisions.filter((r) => Date.parse(r.dateRaised ?? r.createdAt) >= last7).length;
  const meetingsLast7 = meetings.filter((m) => Date.parse(m.date) >= last7).length;
  const overdueActions = openActions.filter((a) => a.due && Date.parse(a.due) < Date.now()).length;
  const upcomingMeetings = meetings.filter((m) => Date.parse(m.date) >= Date.now() && m.status !== 'Cancelled').length;
  const heldMeetings = meetings.filter((m) => m.status === 'Held').length;
  // Revisions may carry coded (SD) or differently-cased stage names; map them
  // onto the process-manual stage so each lands under its own heading.
  const extraStages = [...new Set(revisions.map((r) => manualStage(r.stage)).filter(Boolean))].filter((s) => !STAGE_ORDER.includes(s));
  const revisionGroups = [...STAGE_ORDER, ...extraStages].map((stage) => ({
    stage,
    rows: revisions.filter((r) => manualStage(r.stage) === stage),
  }));
  const revisionSummary = summarizeRevisions(revisions, drawings, stages, project);
  const daysOpen = (v) => {
    const t = Date.parse(v);
    return Number.isNaN(t) ? '—' : Math.max(0, Math.floor((Date.now() - t) / DAY));
  };

  const addressLine = [loc.address1, loc.address2, loc.city, loc.state, loc.zip].filter(Boolean).join(', ');
  const mapsQuery = addressLine || loc.label || '';
  const mapsUrl = mapsQuery ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}` : null;
  const locationText = [loc.label, loc.city, loc.state].filter(Boolean).join(', ');

  // Technical Director's Coordination sub-tab: one Coordination log panel
  // (Date / Channel / Topic / Deadline / Status) built from live revisions.
  const coordinationRows = [...revisions]
    .sort((a, b) => String(b.dateRaised ?? b.createdAt ?? '').localeCompare(String(a.dateRaised ?? a.createdAt ?? '')))
    .map((r) => {
      const cleared = String(r.status ?? '') === 'Cleared';
      const due = r.resubmissionDue ? new Date(r.resubmissionDue) : null;
      const overdue = !cleared && due && !Number.isNaN(due.getTime())
        && due < new Date(new Date().toISOString().slice(0, 10));
      return {
        ...r,
        coordStatus: cleared ? 'Resolved' : overdue ? 'Overdue - alert sent' : (r.status ?? 'Open'),
      };
    });

  const revisionLogPanel = (
    <Panel title="Revision logs" sub="By stage · client and architect revisions are the ones eligible for additional billing">
      {revisionGroups.map((g) => (
        <div key={g.stage} style={{ marginBottom: 16 }}>
          <div className="section-label">{g.stage}</div>
          {g.rows.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--ink-muted)' }}>No revisions logged - stage not yet started.</p>
          ) : (
            <DataTable
              columns={[
                { key: 'date', label: 'Date', render: (r) => fmtDate(r.dateRaised ?? r.createdAt) },
                { key: 'desc', label: 'Description', render: (r) => r.details ?? '—' },
                { key: 'reason', label: 'Reason', render: (r) => r.raisedBy ?? '—' },
                { key: 'service', label: 'Service', render: (r) => r.service || '—' },
                { key: 'notified', label: 'Auto-notified', render: (r) => <RevisionNotified revision={r} /> },
              ]}
              rows={g.rows}
              emptyText="No revisions logged."
            />
          )}
        </div>
      ))}
    </Panel>
  );

  // Coordinator → Overview shows exactly 5 components for every internal role.
  const overviewProgress = (s) => {
    const status = String(s?.currentStatus ?? '');
    const lower = status.toLowerCase();
    if (lower === 'completed') return `100% · completed ${fmtDate(s.updatedAt ?? s.plannedCompletion)}`;
    if (s?.reason) return s.reason;
    if (lower === 'in progress' || lower === 'inprogress' || lower === 'ongoing') {
      return `In progress since ${fmtDate(s.createdAt)}`;
    }
    if (lower === 'on hold' || lower === 'onhold' || lower === 'paused') {
      return `Paused since ${fmtDate(s.updatedAt ?? s.createdAt)}`;
    }
    if (lower === 'revision' || lower === 'revision requested') {
      return `Revision requested ${fmtDate(s.updatedAt ?? s.createdAt)}`;
    }
    return status || '—';
  };

  const overviewDelay = (s) => {
    const lower = String(s?.currentStatus ?? '').toLowerCase();
    if (lower === 'on hold' || lower === 'onhold' || lower === 'paused') return 'On hold — awaiting input';
    if (lower === 'revision' || lower === 'revision requested') return 'Awaiting resubmission';
    const n = Number(s?.delayDays ?? 0);
    return n > 0 ? `Tracking ${n} days behind` : 'On time';
  };

  // Reconciled 5-stage schedule: durations derived live from StageStatus
  // (createdAt → plannedCompletion = planned days, createdAt → updatedAt = actual days).
  const RECONCILED_SCHEDULE = ['Concept', 'Schematic', 'Tender', 'GFC - sub structure', 'GFC - super structure'];
  const reconciledMatches = (slot, raw) => {
    const v = String(raw ?? '').trim().toLowerCase();
    if (slot === 'Concept') return ['concept', 'cd', 'preliminary concept'].includes(v);
    if (slot === 'Schematic') return ['schematic', 'sd'].includes(v);
    if (slot === 'Tender') return ['tender', 'td', 'design development', 'dd'].includes(v);
    if (slot === 'GFC - sub structure') return v.includes('gfc') && (v.includes('sub') || v === 'gfc');
    if (slot === 'GFC - super structure') return v.includes('gfc') && (v.includes('super') || v === 'gfc');
    return false;
  };
  const daysBetween = (a, b) => {
    const t1 = Date.parse(a);
    const t2 = Date.parse(b);
    if (Number.isNaN(t1) || Number.isNaN(t2)) return null;
    return Math.round((t2 - t1) / DAY);
  };
  const median = (nums) => {
    if (nums.length === 0) return null;
    const sorted = [...nums].sort((x, y) => x - y);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const stageTimingRows = RECONCILED_SCHEDULE.map((slot) => {
    const rows = stages.filter((s) => reconciledMatches(slot, s.stage));
    if (rows.length === 0) return { stage: slot, planned: '—', actual: 'Not started', variance: '—' };
    const plannedDurations = rows
      .map((s) => daysBetween(s.createdAt, s.plannedCompletion))
      .filter((n) => n != null && n >= 0);
    const completedDurations = rows
      .filter((s) => String(s.currentStatus ?? '').toLowerCase() === 'completed')
      .map((s) => daysBetween(s.createdAt, s.updatedAt ?? s.plannedCompletion))
      .filter((n) => n != null && n >= 0);
    const plannedMedian = median(plannedDurations);
    const actualMedian = median(completedDurations);
    const planned = plannedMedian != null ? `${plannedMedian} days` : '—';
    let actual = 'Not started';
    let variance = '—';
    if (actualMedian != null && plannedMedian != null) {
      actual = `${actualMedian} days`;
      const diff = actualMedian - plannedMedian;
      variance = diff === 0 ? 'On time' : `${diff > 0 ? '+' : ''}${diff} days`;
    } else if (actualMedian != null) {
      actual = `${actualMedian} days`;
    } else if (rows.some((s) => ['in progress', 'inprogress', 'ongoing', 'revision', 'on hold'].includes(String(s.currentStatus ?? '').toLowerCase()))) {
      actual = 'Ongoing';
    }
    return { stage: slot, planned, actual, variance };
  });

  // 03 Dec 2026: Stage timing → Services (S/M/E/P/F). The process-manual date is the
  // stage's planned completion; the submitted date is the PTL's recorded actual
  // completion; variance = submitted − process-manual date, in calendar days.
  const stageRank = (s) => { const i = PROCESS_STAGES.indexOf(manualStage(s.stage)); return i < 0 ? 99 : i; };
  const serviceStageRows = !timingService ? [] : stages
    .filter((s) => serviceNames([s.service])[0] === timingService)
    .sort((a, b) => stageRank(a) - stageRank(b) || String(a.stage ?? '').localeCompare(String(b.stage ?? '')))
    .map((s) => {
      const late = (calendarDays(s.actualCompletion, s.plannedCompletion) ?? 0) > 0;
      return {
        _id: s._id,
        stage: manualStage(s.stage) || s.stage || '—',
        progress: s.confirmationStatus === 'TD Approved' ? 'Approved' : (s.currentStatus || s.progressStatus || 'Not started'),
        manualDate: s.plannedCompletion ? fmtDate(s.plannedCompletion) : '—',
        submitted: s.actualCompletion ? fmtDate(s.actualCompletion) : 'Not submitted',
        variance: s.actualCompletion && s.plannedCompletion
          ? <StatusPill tone={late ? 'rust' : 'forest'}>{varianceLabel(s.actualCompletion, s.plannedCompletion)}</StatusPill>
          : '—',
      };
    });

  // Coordination log — schematic and tender only.
  const schematicTenderLog = [...meetings]
    .filter((m) => ['schematic', 'tender', 'sd', 'td'].includes(String(m.stage ?? '').trim().toLowerCase()))
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));

  const clashRows = [...discRows].sort((a, b) =>
    String(b.raised ?? b.createdAt ?? '').localeCompare(String(a.raised ?? a.createdAt ?? '')),
  );

  const activeService = SERVICE_TABS.find((s) => s.key === top) ?? null;

  return (
    <>
      <button type="button" className="back-link" onClick={() => navigate(-1)}>
        ← Back to dashboard
      </button>
      <div className="page-head">
        <div className="page-title">{project.name ?? '—'}</div>
        <div className="page-sub">
          {[project.code, project.branch, project.clientName].filter(Boolean).join(' · ')}
        </div>
      </div>

      <Panel title="Project summary">
        <div className="field-grid">
          <Field label="Project" value={project.name} />
          <Field label="Job number" value={project.jobNumber} mono />
          <Field label="Client" value={project.clientName || contactText(contacts.client)} />
          <Field label="Status" value={<StatusPill tone={statusTone(project.status)}>{project.status ?? '—'}</StatusPill>} />

          <Field label="Current stage" value={project.currentStage} />
          <Field label="Contract completion" value={fmtDate(project.expectedCompletion)} />
          {isAdmin && (salesforceUrl || project.salesforceRecordId) && (
            <Field
              label="Salesforce"
              value={
                salesforceUrl ? (
                  <a href={salesforceUrl} target="_blank" rel="noreferrer">
                    {project.salesforceProjectCode || 'Open record'} ↗
                  </a>
                ) : (
                  project.salesforceProjectCode || 'Linked'
                )
              }
            />
          )}
        </div>
      </Panel>

      <div className="kpi-grid cols-4">
        <KpiCard label="Completion" value={project.completion != null ? `${project.completion}%` : '—'} accent="forest" />
        <KpiCard label="Open flags" value={openRevisions.length} accent="rust" />
        <KpiCard label="Revisions logged" value={revisions.length} accent="violet" />
        <KpiCard label="Drawings submitted" value={drawings.length} accent="blueprint" />
      </div>

      <Panel title="Project details">
        <div className="field-grid">
          <Field label="Source person" value={project.sourcePerson} />
          <Field label="Referral" value={project.referral} />
          <Field label="Project type" value={project.projectType} />
          <Field label="Category" value={project.category} />
          <Field label="Used for" value={project.usedFor} />
          <Field label="Project director" value={project.related?.projectDirector} />
          <Field label="Project owner" value={project.owner} />
          <Field label="Start date" value={fmtDate(project.startDate)} />
          <Field label="Expected completion" value={fmtDate(project.expectedCompletion)} />
          <Field label="Revised completion" value={fmtDate(project.revisedCompletion)} />
          <Field label="Actual completion" value={project.actualCompletion ? fmtDate(project.actualCompletion) : 'Pending'} />
          <Field label="Address" value={addressLine} />
          <Field
            label="Project location"
            value={
              <span>
                {locationText ? `📍 ${locationText}` : '—'}
                {mapsUrl && (
                  <>
                    {' · '}
                    <a href={mapsUrl} target="_blank" rel="noreferrer">View on Google Maps ↗</a>
                  </>
                )}
              </span>
            }
          />
        </div>
        {project.description && (
          <div style={{ marginTop: 8 }}>
            <Field label="Description" value={project.description} />
          </div>
        )}
        {isAdmin && <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
          <button type="button" className="approve-btn" onClick={() => setDetailsOpen(true)}>Edit project details</button>
          <button type="button" className="approve-btn" onClick={() => setModal('owner')}>Change owner</button>
          <button type="button" className="approve-btn" onClick={() => setModal('dates')}>Edit dates</button>
          <button type="button" className="approve-btn" onClick={() => setLocOpen(true)}>Change Location</button>
        </div>}
      </Panel>

      <Panel title="Work order">
        <div className="field-grid">
          <Field label="Work order no." value={project.jobNumber} mono />
          <Field label="Work order date" value={fmtDate(project.workOrderDate)} />
          <Field label="Start date" value={fmtDate(project.startDate)} />
          <Field label="Contract completion" value={fmtDate(project.expectedCompletion)} />
          <Field label="Revised completion" value={fmtDate(project.revisedCompletion)} />
          <Field label="Scope of work" value={[...(project.services ?? []), project.otherServices].filter(Boolean).join(', ') || scope.map((s) => s.scope).filter(Boolean).join('; ')} />
          <Field label="Work order value" value={totalFee ? `₹${totalFee.toLocaleString('en-IN')}` : null} />
          <Field label="Work order document" value={project.workOrderDocument} />
        </div>
      </Panel>

      <Panel title="Project contacts">
        <div className="field-grid">
          <Field label="Client name" value={client.company || client.name || project.clientName} />
          <Field label="Client SPOC" value={project.clientSpoc} />
          <Field label="Client email" value={client.email} />
          <Field label="Client phone" value={client.phone} />
          <Field label="Billing contact" value={billing.name} />
          <Field label="Architect" value={architect.company || architect.name} />
          <Field label="Architect email" value={architect.email} />
          <Field label="Architect contact" value={architect.phone} />
        </div>
      </Panel>

      <Panel title="Client contact details"><div className="field-grid">{[['pmc','PMC'],['peerReview','Peer Review']].map(([key,label])=><div key={key}><b>{label}</b><div>{contacts[key]?.name||(!contacts[key]?.company?'—':'')}</div>{contacts[key]?.company&&<div>{contacts[key].company}</div>}{contacts[key]?.designation&&<div>{contacts[key].designation}</div>}<div>{contacts[key]?.email}</div><div>{contacts[key]?.phone}</div></div>)}</div></Panel>
      {detailsOpen&&<ProjectEdit project={project} onClose={()=>setDetailsOpen(false)}/>}
      {role === 'coordinator' && <ProjectHold key={project._id + ':' + project.status} project={project} />}
      <Panel title="Scope and services">
        <DataTable
          columns={[
            { key: 'service', label: 'Service', render: (s) => s.service ?? '—' },
            { key: 'stage', label: 'Stage', render: (s) => s.stage ?? '—' },
            { key: 'start', label: 'Start date', render: () => '—' },
            { key: 'status', label: 'Status', render: (s) => (s.currentStatus ? <StatusPill status={s.currentStatus}>{s.currentStatus}</StatusPill> : '—') },
            { key: 'completed', label: 'Completed', render: () => '—' },
          ]}
          rows={stages}
          emptyText="No services or stages recorded for this project yet."
        />
      </Panel>

      <BimSection project={project} />

      {isAdmin ? (
        <Panel title="Revision Logs">
          {revisionsQ.isLoading || drawingsQ.isLoading || stagesQ.isLoading ? (
            <EmptyState text="Loading revision summary…" />
          ) : revisionsQ.isError || drawingsQ.isError || stagesQ.isError ? (
            <div className="login-error" role="alert" style={{ display: 'block' }}>
              {revisionsQ.error?.message ?? drawingsQ.error?.message ?? stagesQ.error?.message}
            </div>
          ) : (
            <>
              <div className="kpi-grid cols-3">
                <KpiCard label="Total revisions" value={revisionSummary.total} accent="violet" />
                <KpiCard label="Within a stage" value={revisionSummary.within} accent="blueprint" />
                <KpiCard label="After stage completed" value={revisionSummary.after} accent="rust" />
              </div>
              <section style={{ marginTop: 20 }}>
                <div className="section-label">Stage-wise revisions</div>
                <p style={{ color: 'var(--ink-muted)', fontSize: 13 }}>
                  Revisions made while a stage was in progress, and revisions made after the stage was completed
                </p>
                <DataTable
                  columns={[
                    { key: 'stage', label: 'Stage' },
                    { key: 'within', label: 'Within the stage' },
                    { key: 'after', label: 'After stage completed' },
                    { key: 'total', label: 'Total' },
                  ]}
                  rows={revisionSummary.stageRows}
                />
              </section>
              <section style={{ marginTop: 20 }}>
                <div className="section-label">Service-wise revisions</div>
                <p style={{ color: 'var(--ink-muted)', fontSize: 13 }}>
                  Revisions by service associated with this project
                </p>
                <DataTable
                  columns={[
                    { key: 'service', label: 'Service' },
                    { key: 'stages', label: 'Stages affected', render: (row) => row.stages || '—' },
                    { key: 'within', label: 'Within the stage' },
                    { key: 'after', label: 'After stage completed' },
                    { key: 'total', label: 'Total' },
                  ]}
                  rows={revisionSummary.serviceRows}
                  emptyText="No revisions logged."
                />
              </section>
            </>
          )}
        </Panel>
      ) : (
        <>
      <Panel title="Open this project for a team">
        {(isAdmin || isTD) && (project.activation?.status !== 'Activated' || changingSpoc) ? (
          <>
            <div className="form-row" style={{ maxWidth: 360 }}>
              <label className="form-label" htmlFor="pd-spoc">{singleService ? 'Team Lead' : 'SPOC (coordinator)'}</label>
              <EmployeeSelect
                employees={singleService ? teamLeadCandidates : (spocOptions.data?.items ?? [])}
                serviceChoices={ALLOCATION_SERVICES}
                serviceValue={allocService}
                onServiceChange={(value) => { setAllocService(value); setSpocId(''); setTeamLeadId(''); }}
                id="pd-spoc"
                className="filter-select"
                value={singleService ? teamLeadId : spocId}
                onChange={(e) => (singleService ? setTeamLeadId(e.target.value) : setSpocId(e.target.value))}
                disabled={singleService ? (teamLeadOptions.isLoading || teamLeadOptions.isError) : (spocOptions.isLoading || spocOptions.isError)}
              >
                <option value="">Select…</option>
                {!singleService && <option value={NO_SPOC} data-always="true">No SPOC (not required for this project)</option>}
                {singleService
                  ? teamLeadCandidates.map((t) => (
                    <option key={t._id} value={t._id}>
                      {teamLeadName(t)} ({t.empId ?? '—'})
                    </option>
                  ))
                  : (spocOptions.data?.items ?? []).map((e) => (
                    <option key={e._id} value={e._id}>
                      {e.name} ({e.empId ?? '—'})
                    </option>
                  ))}
              </EmployeeSelect>
              {singleService ? (
                <>
                  {teamLeadOptions.isLoading && <p>Loading Team Leads…</p>}
                  {teamLeadOptions.isError && <div role="alert">{teamLeadOptions.error.message} <button type="button" onClick={() => teamLeadOptions.refetch()}>Retry Team Lead list</button></div>}
                  {!teamLeadOptions.isLoading && !teamLeadOptions.isError && !teamLeadCandidates.length && <p>No Team Leads are available.</p>}
                  <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                    {/^peer review$/i.test(String(allocService ?? '').trim())
                      ? 'A Peer Review project is listed under DT Peer Review for the Peer Review team, not in the Team Lead\'s own project list.'
                      : 'A single-service project goes straight to that service\'s Team Lead. No coordinator is needed.'}
                  </p>
                </>
              ) : (
                <>
              {spocOptions.isLoading && <p>Loading SPOCs…</p>}
              {spocOptions.isError && <div role="alert">{spocOptions.error.message} <button type="button" onClick={() => spocOptions.refetch()}>Retry SPOC list</button></div>}
              {!spocOptions.isLoading && !spocOptions.isError && !spocOptions.data?.items?.length && <p>No eligible SPOCs are available. Ask HR to check the SPOC role, active login and employee link.</p>}
              <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>Only active SPOC logins linked to eligible employee records appear. Other employee roles are excluded.</p>
                </>
              )}
              {!singleService && !!spocOptions.data?.unavailable?.length && <details><summary>SPOC logins needing HR review ({spocOptions.data.unavailable.length})</summary><ul>{spocOptions.data.unavailable.map((item, index) => <li key={index}>{item.name}: {item.reason}</li>)}</ul></details>}
            </div>
            {activate.isError && (
              <div className="login-error" role="alert" style={{ display: 'block' }}>{activate.error.message}</div>
            )}
            {singleService ? (
              <button type="button" className="btn-primary" disabled={activate.isPending || teamLeadOptions.isLoading || teamLeadOptions.isError || (teamLeadId === activationTeamLead && allocService === project.activation?.service) || !teamLeadCandidates.some((t) => String(t._id) === teamLeadId)} onClick={() => activate.mutate({ service: allocService, teamLead: teamLeadId })}>
                {activate.isPending ? 'Saving…' : changingSpoc ? 'Save Team Lead' : 'Assign Team Lead'}
              </button>
            ) : (
              <button type="button" className="btn-primary" disabled={activate.isPending || spocOptions.isLoading || spocOptions.isError || spocId === currentSpocKey || !(spocId === NO_SPOC || (spocOptions.data?.items ?? []).some(employee => employee._id === spocId))} onClick={() => activate.mutate(spocId === NO_SPOC ? { noSpoc: true } : { coordinator: spocId })}>
                {activate.isPending ? 'Saving…' : changingSpoc ? 'Save SPOC' : 'Assign SPOC'}
              </button>
            )}
            {changingSpoc && <button type="button" className="approve-btn" style={{ marginLeft: 8 }} disabled={activate.isPending} onClick={() => { setChangingSpoc(false); setSpocId(''); setTeamLeadId(''); setAllocService(SMEPF); }}>Cancel</button>}
            <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
              {singleService
                ? 'Assigning the Team Lead activates the project for that service and notifies the Team Lead.'
                : 'Assigning the SPOC activates the project and opens the SPOC workspace. Choose No SPOC if this project does not need one.'}
            </p>
          </>
        ) : project.activation?.status === 'Activated' ? (
          <>
            <p style={{ fontSize: 13.5 }}>
              Activated{project.activation?.activatedAt ? ` on ${fmtDate(project.activation.activatedAt)}` : ''}.
            </p>
            {activationTeamLead ? (
              <>
                <p style={{ fontSize: 13.5 }}><strong>Service:</strong> {allocationServiceLabel(project.activation?.service)}</p>
                <p style={{ fontSize: 13.5 }}><strong>Team Lead:</strong> {employeeLabel(project.activation?.teamLead) || 'Loading…'}</p>
              </>
            ) : (
              <p style={{ fontSize: 13.5 }}>
                <strong>SPOC:</strong> {project.activation?.noSpoc ? 'No SPOC (not required for this project)' : assignedSpocLabel}
              </p>
            )}
            {(isAdmin || isTD) && (
              <button type="button" className="approve-btn" onClick={() => {
                if (activationTeamLead) { setAllocService(project.activation?.service || SMEPF); setTeamLeadId(activationTeamLead); setSpocId(''); }
                else { setAllocService(SMEPF); setSpocId(currentSpocKey); setTeamLeadId(''); }
                setChangingSpoc(true);
              }}>
                {activationTeamLead ? 'Change Team Lead' : 'Change SPOC'}
              </button>
            )}
          </>
        ) : (
          <p style={{ fontSize: 13.5, color: 'var(--ink-muted)' }}>Team opening is managed by Admin.</p>
        )}
        <PortalAccessPanel projectId={id} initialIds={project.portalUsers ?? []} isAdmin={isAdmin} />
      </Panel>




      <StageApprovalPanel projectId={id} role={role} />
      <Tabs tabs={TOP_TABS} active={top} onChange={setTop} />

      {top === 'coordinator' && (
        <>
          <Tabs tabs={coordTabs} active={coord} onChange={setCoord} />

          {(!['associate_director', 'technical_director', 'assoc_technical_director'].includes(role) && coord !== 'overview') && (
          <Panel title="Assigned SPOC">
            <p>{assignedSpocLabel}</p>
          </Panel>
          )}
          {coord === 'documents' && <>
            {role === 'coordinator' && (
              <div className="form-row" style={{ maxWidth: 360, marginBottom: 12 }}>
                <label className="form-label" htmlFor="spoc-documents-project">Project</label>
                <select
                  id="spoc-documents-project"
                  className="filter-select"
                  value={id}
                  onChange={(event) => {
                    if (event.target.value) navigate(`/projects/${event.target.value}`);
                  }}
                >
                  {documentProjectOptions.map((option) => (
                    <option key={idOf(option)} value={idOf(option)}>
                      {option.name ?? option.code ?? 'Unnamed project'}{option.code ? ` (${option.code})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <Tabs tabs={DOCUMENT_TABS} active={documentsTab} onChange={setDocumentsTab} />
            {documentsTab === 'directory' && <>
              <><div>{role==='coordinator'&&<SpocContacts key={id} project={project}/>}</div><DirectoryTab myAllocs={teamQ.data?.allocations ?? []} activeProjects={[project]} activeLoading={teamQ.isLoading} canEdit={role === 'coordinator'} /></>
              {/* 02 Nov 2026: SPOCs no longer see the project team roster here. */}
              {role !== 'coordinator' && <Panel title="Project team"><DataTable columns={[
                { key: 'service', label: 'Service' }, { key: 'team', label: 'Team' },
                { key: 'name', label: 'Member', render: r => empName(r.employee) },
                { key: 'designation', label: 'Designation', render: r => r.employee?.designation ?? '—' },
                { key: 'experience', label: 'Experience', render: r => r.employee?.experience ?? '—' },
              ]} rows={teamQ.data?.members ?? []} emptyText="No team members allocated." /></Panel>}
            </>}
            {/* 13 Nov 2026: DBR workflow — TL enters / reviews and forwards, the SPOC
                shares with the client and records feedback, directors see the status. */}
            {documentsTab === 'dbr' && <>
              <DbrWorkflowPanel
                projectId={id}
                mode={role === 'coordinator' ? 'spoc' : ['team_lead', 'assoc_technical_director'].includes(role) ? 'tl' : 'view'}
                members={[...new Map((teamQ.data?.members ?? []).map((m) => m.employee).filter((e) => e && typeof e === 'object').map((e) => [idOf(e), e])).values()]}
                clientEmail={project.contacts?.client?.email ?? ''}
              />
              <DbrDocumentPanel projectId={id} />
            </>}
          </>}
          {coord === 'rfis' && rfiLogRoles.includes(role) && <ClientRfiPanel projectId={id} mode={role === 'coordinator' ? 'spoc' : 'log'} />}
          {coord === 'overview' && (
            <>
              <div className="form-row" style={{ maxWidth: 260, marginBottom: 12 }}>
                <label className="form-label" htmlFor="stage-live-status-filter">Live status</label>
                <select
                  id="stage-live-status-filter"
                  className="filter-select"
                  value={stageStatusFilter}
                  onChange={(event) => setStageStatusFilter(event.target.value)}
                >
                  <option value="">All statuses</option>
                  <option value="active">Active</option>
                  <option value="on-hold">On hold</option>
                </select>
              </div>
              <Panel title="Stage & Service-wise Status" sub="Progress & completion, and delay / submission status — by service and stage, covering every service tracked on the Board & Leadership dashboard">
                <DataTable
                  columns={[
                    { key: 'service', label: 'Service', render: (s) => s.service ?? '—' },
                    { key: 'stage', label: 'Stage', render: (s) => s.stage ?? '—' },
                    { key: 'progress', label: 'Progress / completion', render: (s) => overviewProgress(s) },
                    { key: 'delay', label: 'Delay / submission status', render: (s) => overviewDelay(s) },
                  ]}
                  rows={filteredStages}
                  emptyText="No stage status recorded for this project yet."
                />
              </Panel>

              <Panel
                title="Stage timing"
                sub={timingService
                  ? `${timingService} · stage by stage · variance = submitted date − process-manual date`
                  : 'Planned vs. actual, per the reconciled 5-stage schedule'}
                actions={(
                  <select className="form-input panel-search" aria-label="Services" value={timingService} onChange={(e) => setTimingService(e.target.value)}>
                    <option value="">Services: all (reconciled)</option>
                    {TIMING_SERVICES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                )}
              >
                {timingService ? (
                  <DataTable
                    columns={[
                      { key: 'stage', label: 'Stage' },
                      { key: 'progress', label: 'Progress' },
                      { key: 'manualDate', label: 'Actual date (process manual)' },
                      { key: 'submitted', label: 'Submitted date' },
                      { key: 'variance', label: 'Variance' },
                    ]}
                    rows={serviceStageRows}
                    emptyText={`No ${timingService} stages recorded for this project yet.`}
                  />
                ) : (
                  <DataTable
                    columns={[
                      { key: 'stage', label: 'Stage' },
                      { key: 'planned', label: 'Planned' },
                      { key: 'actual', label: 'Actual' },
                      { key: 'variance', label: 'Variance' },
                    ]}
                    rows={stageTimingRows}
                    emptyText="No stage timing recorded for this project yet."
                  />
                )}
              </Panel>

              {revisionLogPanel}

              <Panel title="Coordination log - schematic and tender">
                <DataTable
                  columns={[
                    { key: 'date', label: 'Date', render: (m) => fmtDate(m.date) },
                    { key: 'stage', label: 'Stage', render: (m) => m.stage ?? '—' },
                    { key: 'services', label: 'Disciplines', render: (m) => (m.services ?? []).join(' · ') || '—' },
                    { key: 'issue', label: 'Issue', render: (m) => m.title ?? '—' },
                    { key: 'action', label: 'Action', render: (m) => m.actions?.[0]?.text ? `Action: ${m.actions[0].text}` : '—' },
                  ]}
                  rows={schematicTenderLog}
                  emptyText="No schematic / tender coordination logged for this project yet."
                />
              </Panel>

              <Panel title="Clash log" sub="All stages">
                <DataTable
                  columns={[
                    { key: 'date', label: 'Date', render: (d) => fmtDate(d.raised ?? d.createdAt) },
                    { key: 'stage', label: 'Stage', render: (d) => d.stage ?? '—' },
                    { key: 'disciplines', label: 'Disciplines', render: (d) => [d.discipline, d.withDiscipline].filter(Boolean).join(' / ') || '—' },
                    { key: 'issue', label: 'Issue', render: (d) => d.issue ?? '—' },
                    { key: 'status', label: 'Status', render: (d) => <StatusPill status={d.status}>{d.status ?? '—'}</StatusPill> },
                  ]}
                  rows={clashRows}
                  emptyText="No clashes or discrepancies logged for this project."
                />
              </Panel>
            </>
          )}

          {coord === 'coordination' && <CoordinationPanel projectId={id} canEdit={['coordinator','design_mgmt_head','technical_director'].includes(role)}/>}
          {coord === 'coordination' && (
            isTD ? (
            <Panel title="Coordination log">
              <DataTable
                columns={[
                  { key: 'date', label: 'Date', render: (r) => fmtDate(r.dateRaised ?? r.createdAt) },
                  { key: 'channel', label: 'Channel', render: (r) => r.raisedBy ?? '—' },
                  { key: 'topic', label: 'Topic', render: (r) => r.details ?? r.drawing ?? '—' },
                  { key: 'deadline', label: 'Deadline', render: (r) => fmtDate(r.resubmissionDue) },
                  {
                    key: 'status',
                    label: 'Status',
                    render: (r) => (
                      <StatusPill tone={r.coordStatus === 'Resolved' ? 'forest' : String(r.coordStatus).startsWith('Overdue') ? 'rust' : statusTone(r.coordStatus)}>
                        {r.coordStatus}
                      </StatusPill>
                    ),
                  },
                ]}
                rows={coordinationRows}
                emptyText="No coordination items logged for this project yet."
              />
            </Panel>
            ) : (
            <Panel title="Open coordination items" sub="Revisions raised by client, architect, PMC or internal teams that are not yet cleared">
              <DataTable
                columns={[
                  { key: 'stage', label: 'Stage', render: (r) => r.stage ?? '—' },
                  { key: 'item', label: 'Item', render: (r) => r.details ?? r.drawing ?? '—' },
                  { key: 'raisedBy', label: 'Raised by', render: (r) => r.raisedBy ?? '—' },
                  { key: 'raised', label: 'Raised', render: (r) => fmtDate(r.dateRaised ?? r.createdAt) },
                  { key: 'days', label: 'Days open', render: (r) => daysOpen(r.dateRaised ?? r.createdAt) },
                  { key: 'status', label: 'Status', render: (r) => r.status ?? '—' },
                ]}
                rows={openRevisions}
                emptyText="No open coordination items for this project."
              />
            </Panel>
            )
          )}

          {coord === 'pending' && <SpocFollowUpPanel projectId={id} />}
          {coord === 'pending' && (
            isTD ? (
            <Panel title="Pending and follow-up" sub="By source">
              <DataTable
                columns={[
                  { key: 'item', label: 'Item', render: (r) => r.item },
                  { key: 'source', label: 'Source', render: (r) => r.source },
                  { key: 'since', label: 'Since', render: (r) => fmtDate(r.since) },
                  { key: 'days', label: 'Days waiting', render: (r) => daysOpen(r.since) },
                ]}
                rows={[
                  ...openRevisions.map((r) => ({ item: r.details ?? '—', source: r.raisedBy ?? 'Internal', since: r.dateRaised ?? r.createdAt })),
                  ...openActions.map((a) => ({ item: a.text ?? '—', source: a.service ?? 'Meeting action', since: a.meetingDate })),
                ]}
                emptyText="Nothing pending or awaiting follow-up for this project."
              />
            </Panel>
            ) : (
            <Panel title="Pending and follow-up" sub="Open revisions and meeting action items">
              <DataTable
                columns={[
                  { key: 'type', label: 'Type', render: (r) => r.type },
                  { key: 'item', label: 'Item', render: (r) => r.item },
                  { key: 'source', label: 'Source', render: (r) => r.source },
                  { key: 'since', label: 'Since', render: (r) => fmtDate(r.since) },
                  { key: 'days', label: 'Days waiting', render: (r) => daysOpen(r.since) },
                ]}
                rows={[
                  ...openRevisions.map((r) => ({ type: 'Revision', item: r.details ?? '—', source: r.raisedBy ?? 'Internal', since: r.dateRaised ?? r.createdAt })),
                  ...openActions.map((a) => ({ type: 'Action', item: a.text ?? '—', source: a.service ?? 'Meeting action', since: a.meetingDate })),
                ]}
                emptyText="Nothing pending or awaiting follow-up for this project."
              />
            </Panel>
            )
          )}

          {coord === 'meetings' && (
            isTD ? (
            <>
              <Panel title="Meeting schedule">
                <DataTable
                  columns={[
                    { key: 'date', label: 'Date', render: (m) => fmtDate(m.date) },
                    { key: 'time', label: 'Time', render: (m) => [m.startTime, m.endTime].filter(Boolean).join('–') || '—' },
                    { key: 'topic', label: 'Topic', render: (m) => m.title ?? '—' },
                    { key: 'attendees', label: 'Attendees', render: (m) => meetingAttendees(m) },
                    { key: 'join', label: 'Join', render: (m) => (m.link ? <a href={m.link} target="_blank" rel="noreferrer">Join</a> : '—') },
                  ]}
                  rows={upcomingMeetingsList}
                  emptyText="No upcoming meetings."
                />
              </Panel>
              <Panel title="Meeting log / MoM" sub="Meetings move here automatically once they are held">
                {meetingsQ.isError ? (
                  <p role="alert" style={{ fontSize: 13, color: 'var(--rust, #b42318)' }}>
                    Could not load meetings: {meetingsQ.error?.message ?? 'unknown error'}
                  </p>
                ) : (
                <DataTable
                  columns={[
                    { key: 'date', label: 'Date', render: (m) => fmtDate(m.date) },
                    { key: 'topic', label: 'Topic', render: (m) => m.title ?? '—' },
                    { key: 'status', label: 'Status', render: (m) => <StatusPill tone={displayTone(displayStatus(m))}>{displayStatus(m)}</StatusPill> },
                    { key: 'summary', label: 'Summary', render: (m) => meetingSummary(m) },
                  ]}
                  rows={meetingLogList}
                  emptyText={meetingsQ.isLoading ? 'Loading meetings…' : 'No meetings in the log yet.'}
                />
                )}
              </Panel>
              <Panel title="Action items">
                <DataTable
                  columns={[
                    { key: 'action', label: 'Action', render: (a) => a.text ?? '—' },
                    { key: 'owner', label: 'Owner', render: (a) => actionOwner(a) },
                    { key: 'due', label: 'Due', render: (a) => fmtDate(a.due) },
                    { key: 'status', label: 'Status', render: (a) => <StatusPill tone={statusTone(a.status)}>{a.status ?? '—'}</StatusPill> },
                  ]}
                  rows={allActions}
                  emptyText="No action items for this project."
                />
              </Panel>
            </>
            ) : (
            <SpocMeetings projectId={id} readOnly={role !== 'coordinator'} />
            )
          )}

          {coord === 'deliverables' && (
            isTD ? (
            <Panel title="Drawing register" sub="Drawing numbers apply from GFC stage onward - earlier stages are tracked by title">
              <DataTable
                columns={[
                  { key: 'service', label: 'Service', render: (d) => d.service ?? '—' },
                  { key: 'stage', label: 'Stage', render: (d) => d.stage ?? '—' },
                  { key: 'drawingNo', label: 'Drawing no.', render: (d) => d.drawingNo ?? '—' },
                  { key: 'title', label: 'Title', render: (d) => d.title ?? '—' },
                  { key: 'date', label: 'Date', render: (d) => fmtDate(d.date ?? d.createdAt) },
                  { key: 'issuedTo', label: 'To', render: (d) => d.issuedTo ?? '—' },
                  { key: 'method', label: 'Method', render: (d) => d.method ?? '—' },
                  { key: 'type', label: 'Type', render: (d) => d.submission ?? d.submissionType ?? '—' },
                  {
                    key: 'status',
                    label: 'Status',
                    render: (d) => {
                      const s = drawingAckIds.has(String(d._id ?? d.id ?? '')) ? 'Acknowledged' : (d.status ?? '—');
                      return <StatusPill tone={statusTone(s)}>{s}</StatusPill>;
                    },
                  },
                ]}
                rows={drawings}
                emptyText="No drawings submitted for this project yet."
              />
            </Panel>
            ) : (
            <>
              <Panel title="Deliverables">
                <DataTable
                  columns={[
                    { key: 'deliverable', label: 'Deliverable', render: (d) => d.deliverable ?? d.specify ?? '—' },
                    { key: 'stage', label: 'Stage', render: (d) => d.stage ?? '—' },
                    { key: 'planned', label: 'Planned', render: (d) => fmtDate(d.plannedDate) },
                    { key: 'due', label: 'Due', render: (d) => fmtDate(d.dueDate) },
                    { key: 'revised', label: 'Revised', render: (d) => fmtDate(d.revisedDate) },
                    { key: 'reason', label: 'Reason for revised date', render: (d) => d.revisedReason ?? '—' },
                    { key: 'status', label: 'Status', render: (d) => d.status ?? '—' },
                  ]}
                  rows={deliverables}
                  emptyText="No deliverables recorded for this project yet."
                />
              </Panel>
              <ProjectDeliverables projects={[{ _id: id, name: project.name, jobNumber: project.jobNumber }]} showList={false} />
              <Panel title="Drawing submission register">
                <DataTable
                  columns={[
                    { key: 'service', label: 'Service', render: (d) => d.service ?? '—' },
                    { key: 'stage', label: 'Stage', render: (d) => d.stage ?? '—' },
                    { key: 'drawingNo', label: 'Drawing no.', render: (d) => d.drawingNo ?? '—' },
                    { key: 'title', label: 'Title', render: (d) => d.title ?? '—' },
                    { key: 'rev', label: 'Rev', render: (d) => d.rev ?? '—' },
                    { key: 'date', label: 'Date', render: (d) => fmtDate(d.date ?? d.createdAt) },
                    { key: 'issuedTo', label: 'To', render: (d) => d.issuedTo ?? '—' },
                    { key: 'method', label: 'Method', render: (d) => d.method ?? '—' },
                  ]}
                  rows={drawings}
                  emptyText="No drawings submitted for this project yet."
                />
              </Panel>
            </>
            )
          )}

          {coord === 'revisions' && revisionLogPanel}

          {coord === 'reports' && (
            <>
              <Panel title="Project status report">
                <p style={{ fontSize: 13.5 }}>
                  {project.name} · {project.currentStage ?? '—'} stage · {project.completion ?? 0}% complete · {project.status ?? '—'} · {openRevisions.length} open flag(s)
                </p>
              </Panel>
              <Panel title="Weekly coordination report">
                <p style={{ fontSize: 13.5 }}>
                  {revisionsLast7} revision(s) and {meetingsLast7} meeting(s) logged in the last 7 days · {overdueActions} overdue action item(s)
                </p>
              </Panel>
              <Panel title="Meeting report">
                <p style={{ fontSize: 13.5 }}>
                  {meetings.length} meeting(s) logged · {heldMeetings} held · {upcomingMeetings} upcoming
                </p>
              </Panel>
              <Panel title="Pending action report">
                <p style={{ fontSize: 13.5 }}>
                  {openRevisions.length} open revision(s) · {openActions.length} open action item(s)
                </p>
              </Panel>
            </>
          )}
        </>
      )}

      {activeService && (
        <ProjectServiceWorkspace
          key={activeService.key}
          service={activeService}
          project={project}
          stages={stages}
          drawings={drawings}
          workItems={workItemRows}
          visitRows={visitRows}
          weeklyRows={weeklyRows}
          gbsItem={gbsQ.data?.item}
          teamBundle={teamQ.data}
          peerRows={peerRows}
          variations={variationRows}
          role={role}
          serviceDashboards={serviceDashboards}
          stageReviews={stageReviewRows}
          employees={listOf(employees.data)}
          discrepancies={discRows}
          drawingAcks={drawingAckIds}
          meetings={meetings}
        />
      )}
        </>
      )}

      {modal && (
        <OwnerDatesModal project={project} mode={modal} onClose={() => setModal(null)} />
      )}

      {locOpen && (
        <LocationModal
          onSave={(l) => saveLocation.mutate({
            location: {
              label: l.label ?? '',
              address1: l.address1 ?? '',
              address2: l.address2 ?? '',
              city: l.city ?? '',
              state: l.state ?? '',
              zip: l.zip ?? '',
            },
          })}
          onClose={() => setLocOpen(false)}
        />
      )}
    </>
  );
}

function BimSection({ project }) {
  const bwo = project.bimWorkOrder;
  return (
    <Panel title="BIM Work Order" sub="Issued by Admin, kept separate from the work order above">
      {!bwo ? (
        <EmptyState text="No BIM work order for this project." />
      ) : (
        <DataTable
          columns={[
            { key: 'no', label: 'BIM WO No.', render: (r) => r.no || '—' },
            { key: 'scope', label: 'Scope of work', render: (r) => r.scope || '—' },
            { key: 'date', label: 'Date', render: (r) => fmtDate(r.date) },
            { key: 'fee', label: 'Fee / value', render: (r) => (r.fee != null ? `₹${Number(r.fee).toLocaleString('en-IN')}` : '—') },
            { key: 'status', label: 'Status', render: (r) => r.status || '—' },
          ]}
          rows={[bwo]}
          emptyText="No BIM work order for this project."
        />
      )}
    </Panel>
  );
}
