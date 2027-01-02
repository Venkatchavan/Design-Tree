import EmployeeSelect, { EmployeeCheckList } from '../components/EmployeeSelect.jsx';
import { SpocContacts, ProjectEdit, ProjectHold } from '../components/ProjectUpdates.jsx';
import StageApprovalPanel from '../components/StageApprovalPanel.jsx';
import SpocMeetings from '../components/meetings/SpocMeetings.jsx';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { projectsApi, employeesApi, usersApi } from '../lib/api.js';
import { discApi, drawingAckApi, gbsApi, serviceDashboardApi, variationApi, visitsApi, weeklyReportApi, workItemApi } from '../lib/functionsApi.js';
import { billingApi } from '../lib/phase3Api.js';
import { deliverablesApi, drawingsApi, revisionsApi } from '../lib/workApi.js';
import { summarizeRevisions } from '../lib/revisionSummary.js';
import { manualStage } from '../lib/processManual.js';
import { varianceLabel, calendarDays, stageMetrics } from '../lib/stageTimeline.js';
import { serviceNames, committedServiceNames } from '../lib/services.js';
import { meetingsApi } from '../lib/phase4bApi.js';
import Panel from '../components/Panel.jsx';
import ClientRfiPanel from '../components/ClientRfiPanel.jsx';
import DbrWorkflowPanel from '../components/DbrWorkflowPanel.jsx';
import ProjectDirectoryPanel from '../components/ProjectDirectoryPanel.jsx';
import CurrentProjectName from '../components/CurrentProjectName.jsx';
import ProjectServicesPanel from '../components/ProjectServicesPanel.jsx';
import { TeamAllocationPanel } from './MyCoordinationPage.jsx';
import PeerReviewComments from '../components/PeerReviewComments.jsx';
import AreaVarianceLog from '../components/AreaVarianceLog.jsx';
import { ALL_SERVICES, SMEPF } from '../lib/allServices.js';
import { branchOptionItems, useBranchOptions } from '../lib/branches.js';
import ProjectDeliverables from '../components/ProjectDeliverables.jsx';
import Tabs from '../components/Tabs.jsx';
import DataTable from '../components/DataTable.jsx';
import KpiCard from '../components/KpiCard.jsx';
import KpiDropGrid from '../components/KpiDropGrid.jsx';
import ProjectServiceWorkspace, { SERVICE_TABS, empName, fmtDate, idOf } from '../components/ProjectServiceWorkspace.jsx';
import StatusPill, { statusTone } from '../components/StatusPill.jsx';
import Modal from '../components/Modal.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Field from '../components/Field.jsx';
import LocationModal from '../components/LocationModal.jsx';
import SpocFollowUpPanel from '../components/SpocFollowUpPanel.jsx';
import { RevisionEntryPanel } from './MyTeamPage.jsx';

const COORD_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'documents', label: 'Project Directory' },
  { key: 'meetings', label: 'Meetings' },
  { key: 'deliverables', label: 'Deliverables & drawings' },
  { key: 'drawings', label: 'Drawings' },
  { key: 'revisions', label: 'Revision logs' },
  { key: 'pending', label: 'Pending & follow-up' },
  { key: 'peer', label: 'Peer review' },
];

const DOCUMENT_TABS = [
  { key: 'directory', label: 'Project Directory' },
  { key: 'dbr', label: 'DBR (Design Basis Report)' },
  { key: 'soil', label: 'Soil Report' },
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

// Peer review comments, the drawing log and variations are not service tabs for most logins:
// the SPOC gets Coordinator + the service tabs + Variations; everyone else gets the service tabs.
const SERVICE_ONLY_TABS = SERVICE_TABS.filter((s) => !['peer', 'drawings', 'variations'].includes(s.key)).map((s) => ({ key: s.key, label: s.label }));
const SPOC_TOP_TABS = [{ key: 'coordinator', label: 'Coordinator' }, ...SERVICE_ONLY_TABS]; // 19 Dec 2026: Variations tab removed

// Stage status & timing panel: stage order, labels and the stages shown as "Not started"
// placeholders once a single service is picked.
const STAGE_CODES = ['CD', 'SD', 'DD', 'TD', 'GFC', 'GFC-SUPER'];
const STAGE_LABELS = { CD: 'Concept (CD)', SD: 'Schematic (SD)', DD: 'Design development (DD)', TD: 'Tender (TD)', GFC: 'GFC: sub structure', 'GFC-SUPER': 'GFC: super structure' };
const STAGE_PLACEHOLDERS = ['CD', 'SD', 'TD', 'GFC', 'GFC-SUPER'];
const STAGE_ALIASES = { concept: 'CD', cd: 'CD', schematic: 'SD', sd: 'SD', 'design development': 'DD', dd: 'DD', tender: 'TD', td: 'TD' };
const METRIC_TONES = { red: 'rust', green: 'forest', amber: 'amber', blue: 'blueprint', grey: 'neutral' };
function stageCode(raw) {
  const v = String(raw ?? '').trim().toLowerCase();
  if (!v) return null;
  if (STAGE_ALIASES[v]) return STAGE_ALIASES[v];
  if (v.includes('gfc')) return v.includes('super') ? 'GFC-SUPER' : 'GFC';
  return null;
}
const stageRank = (code) => (code ? STAGE_CODES.indexOf(code) : 99);
const STAGE_ORDER = ['Preliminary concept', 'Concept', 'Schematic', 'Design development', 'Tender', 'GFC'];

const DAY = 86400000;

const listOf = (d) => (Array.isArray(d) ? d : (d?.items ?? []));
const asObj = (v) => (v && typeof v === 'object' ? v : {});

function OwnerModal({ project, onClose }) {
  const queryClient = useQueryClient();
  const [owner, setOwner] = useState(project.owner ?? '');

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
    save.mutate({ owner });
  }

  return (
    <Modal title="Change owner" onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="form-row">
          <label className="form-label" htmlFor="pd-owner">Owner</label>
          <input
            id="pd-owner"
            className="form-input"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
          />
        </div>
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
// 21 Dec 2026: the services are the common list in lib/allServices.js.
const SERVICE_PATTERNS = {
  STR: /\bstr\b|struct/i,
  HVAC: /\bhvac\b|mechanic/i,
  ELE: /\bele\b|electric/i,
  PHE: /\bphe\b|plumb/i,
  FIRE: /\bfire\b|f&ls/i,
  'Peer Review': /peer/i,
  // 19 Dec 2026: MEP = the HVAC / ELE / PHE patterns combined (word-bounded, so "Telecom" or "Elevation" never match).
  MEP: /\bmep\b|\bhvac\b|mechanic|\bele\b|electric|\bphe\b|plumb/i,
  MEPF: /\bmepf?\b|\bhvac\b|mechanic|\bele\b|electric|\bphe\b|plumb|\bfire\b|f&ls/i,
  GBS: /\bgbs\b/i,
  SHM: /\bshm\b/i,
  QMSE: /\bqmse\b/i,
  'STR BIM': /bim/i,
  'MEP BIM': /bim/i,
  'STR Peer Review': /peer/i,
  'MEP Peer Review': /peer/i,
};
const allocationServiceLabel = (value) => ALL_SERVICES.find((s) => s.value === value)?.label ?? value;

export default function ProjectDetailPage({ bootstrap }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [modal, setModal] = useState(null);
  const [detailsOpen,setDetailsOpen]=useState(false);
  const [locOpen, setLocOpen] = useState(false);
  const [spocId, setSpocId] = useState('');
  const [allocService, setAllocService] = useState(SMEPF);
  const [teamLeadIds, setTeamLeadIds] = useState([]);
  const [changingSpoc, setChangingSpoc] = useState(false);
  const [top, setTop] = useState(() => (bootstrap?.role?.key === 'coordinator' ? 'coordinator' : SERVICE_ONLY_TABS[0].key));
  const [coord, setCoord] = useState('overview');
  const [documentsTab, setDocumentsTab] = useState('directory');
  const [stageService, setStageService] = useState('');
  const [drawingService, setDrawingService] = useState('');

  const role = bootstrap?.role?.key ?? '';
  const q = useQuery({
    queryKey: ['project', id],
    queryFn: () => projectsApi.get(id),
    refetchInterval: 10000,
  });
  const isAdmin = role === 'admin_billing';
  const isSpoc = role === 'coordinator';
  const isTD = role === 'technical_director';
  const isDmh = !!bootstrap?.capabilities?.designMgmtHead;
  // 29 Dec 2026: among the Technical Directors only the Design Management Head (Santosh) assigns the SPOC.
  const canAssignSpoc = isAdmin || (isTD && isDmh);
  // 22 Dec 2026: Structural leads (the QS Allocation menu, not QS or management logins) start a BOQ request here.
  const navViews = (bootstrap?.nav ?? []).map((n) => n.view);
  const canAllocateBoq = navViews.includes('qs-allocation') && !navViews.includes('qs-head-dashboard') && !navViews.includes('my-qs-works');
  const branchOptionsQ = useBranchOptions();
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
    enabled: canAssignSpoc && (q.data?.project?.activation?.status !== 'Activated' || changingSpoc),
    retry: false,
    refetchInterval: 10000,
  });
  const singleService = allocService !== SMEPF;
  const teamLeadOptions = useQuery({
    queryKey: ['allocation-options'],
    queryFn: employeesApi.allocationOptions,
    enabled: canAssignSpoc && singleService && (q.data?.project?.activation?.status !== 'Activated' || changingSpoc),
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
  const discsQ = useQuery({ queryKey: ['project-discs', id], queryFn: () => discApi.list({ project: id }), enabled: !!id, retry: false });
  const variationsQ = useQuery({ queryKey: ['project-variations', id], queryFn: () => variationApi.list({ project: id }), enabled: !!id, retry: false });
  const dashboardsQ = useQuery({ queryKey: ['project-service-dashboards', id], queryFn: () => serviceDashboardApi.list({ project: id }), enabled: !!id, retry: false });
  const drawingAcksQ = useQuery({ queryKey: ['project-drawing-acks', id], queryFn: () => drawingAckApi.list({ project: id }), enabled: !!id, retry: false });

  const activate = useMutation({
    mutationFn: (body) => projectsApi.activate(id, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', id] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['projects-stats'] });
      queryClient.invalidateQueries({ queryKey: ['project-team', id] });
      queryClient.invalidateQueries({ queryKey: ['project-directory', id] });
      setSpocId('');
      setTeamLeadIds([]);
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
  // 28 Dec 2026: a service can have several Team Leads (activation.teamLeads); older projects have the one teamLead.
  const activationLeadIds = [...new Set((project.activation?.teamLeads?.length ? project.activation.teamLeads : project.activation?.teamLead ? [project.activation.teamLead] : []).map(idOf).filter(Boolean))];
  // 21 Dec 2026: Santosh (Design Management Head) picks from every employee of the service.
  const allTeamLeads = (isDmh ? teamLeadOptions.data?.employees : teamLeadOptions.data?.teamLeads) ?? [];
  // Team Leads of the selected service; if none carry that service on their
  // record, every Team Lead is offered so the allocation is never blocked.
  const serviceTeamLeads = allTeamLeads.filter((t) => SERVICE_PATTERNS[allocService]?.test(`${t.department ?? ''} ${t.designation ?? ''}`));
  const teamLeadCandidates = serviceTeamLeads.length ? serviceTeamLeads : allTeamLeads;
  const pid = String(id);
  const ofProject =(items) => (items ?? []).filter((r) => idOf(r.project) === pid);
  const stages = ofProject(stagesQ.data?.items);
  const drawings = ofProject(drawingsQ.data?.items);
  const revisions = ofProject(revisionsQ.data?.items);
  const deliverables = ofProject(deliverablesQ.data?.items);
  const meetings = ofProject(meetingsQ.data?.items);
  const workItemRows = ofProject(listOf(workItemsQ.data));
  const visitRows = ofProject(visitsQ.data?.items);
  const weeklyRows = ofProject(weeklyQ.data?.items);
  const discRows = ofProject(listOf(discsQ.data));
  const variationRows = ofProject(listOf(variationsQ.data));
  const serviceDashboards = ofProject(listOf(dashboardsQ.data));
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
  const madeAfterStage = (r) => summarizeRevisions([r], drawings, stages, project).after === 1;
  // Dropdown card listing this project's own records, so rows do not link anywhere.
  const listCard = (key, label, accent, list, what) => ({
    key, label, accent, value: list.length, empty: 'Nothing to show',
    rows: list.map((x, i) => ({ key: i, what: what(x) })),
  });
  const revisionText = (r) => [r.stage, r.drawing, r.details].filter(Boolean).join(' · ') || 'Revision';
  const daysOpen = (v) => {
    const t = Date.parse(v);
    return Number.isNaN(t) ? '—' : Math.max(0, Math.floor((Date.now() - t) / DAY));
  };

  const addressLine = [loc.address1, loc.address2, loc.city, loc.state, loc.zip].filter(Boolean).join(', ');
  const mapsQuery = addressLine || loc.label || '';
  const mapsUrl = mapsQuery ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}` : null;
  const locationText = [loc.label, loc.city, loc.state].filter(Boolean).join(', ');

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

  // Stage status & timing (all roles): StageStatus records in stage order. With one service
  // picked, the stages that service has not started yet are listed as placeholders.
  const stageServiceOptions = [...new Set([
    ...committedServiceNames(project),
    ...stages.map((s) => serviceNames([s.service])[0]),
  ].filter(Boolean))];
  const stageSourceRows = stages
    .filter((s) => !stageService || serviceNames([s.service])[0] === stageService)
    .map((s) => ({ s, code: stageCode(s.stage) }));
  const stageEntries = [
    ...stageSourceRows,
    ...(stageService
      ? STAGE_PLACEHOLDERS.filter((code) => !stageSourceRows.some((r) => r.code === code)).map((code) => ({ placeholder: true, code }))
      : []),
  ].sort((a, b) => stageRank(a.code) - stageRank(b.code) || String(a.s?.service ?? '').localeCompare(String(b.s?.service ?? '')));
  const stageTimingRows = stageEntries.map((entry) => {
    if (entry.placeholder) {
      return {
        _id: `placeholder-${entry.code}`,
        stage: STAGE_LABELS[entry.code],
        service: stageService,
        planned: '—',
        actual: 'Not submitted',
        variance: '—',
        progress: 'Not started',
        status: <StatusPill tone="neutral">Not started</StatusPill>,
      };
    }
    const { s, code } = entry;
    const onHold = ['on hold', 'onhold', 'paused'].includes(String(s.currentStatus ?? '').trim().toLowerCase());
    const metrics = stageMetrics(s);
    const late = (calendarDays(s.actualCompletion, s.plannedCompletion) ?? 0) > 0;
    return {
      _id: s._id,
      stage: code ? STAGE_LABELS[code] : (s.stage || '—'),
      service: serviceNames([s.service])[0] ?? s.service ?? '—',
      planned: s.plannedCompletion ? fmtDate(s.plannedCompletion) : '—',
      actual: s.actualCompletion ? fmtDate(s.actualCompletion) : 'Not submitted',
      variance: s.actualCompletion && s.plannedCompletion
        ? <StatusPill tone={late ? 'rust' : 'forest'}>{varianceLabel(s.actualCompletion, s.plannedCompletion)}</StatusPill>
        : '—',
      progress: overviewProgress(s),
      status: onHold
        ? <StatusPill tone="amber">On hold</StatusPill>
        : metrics.label === '—' ? '—' : <StatusPill tone={METRIC_TONES[metrics.color] ?? 'neutral'}>{metrics.label}</StatusPill>,
    };
  });

  // Coordinator → Drawings: the project's drawing log, filtered by service.
  const drawingServiceOptions = [...new Set(drawings.map((d) => serviceNames([d.service])[0] ?? d.service).filter(Boolean))];
  const drawingLogRows = drawings.filter((d) => !drawingService || (serviceNames([d.service])[0] ?? d.service) === drawingService);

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
          {[project.jobNumber || project.code, project.branch, project.clientName].filter(Boolean).join(' · ')}
        </div>
        {canAllocateBoq && (
          <button type="button" className="approve-btn" style={{ marginTop: 8 }} onClick={() => navigate(`/qs-allocation?project=${project._id}`)}>Allocate for BOQ</button>
        )}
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
        <KpiDropGrid inline cards={[
          listCard('flags', 'Open flags', 'rust', openRevisions, revisionText),
          listCard('logged', 'Revisions logged', 'violet', revisions, revisionText),
          listCard('drawings', 'Drawings submitted', 'blueprint', drawings, (d) => [d.drawingNo, d.title, d.rev].filter(Boolean).join(' · ') || 'Drawing'),
        ]} />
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
      {/* 19 Dec 2026: SPOC does not see Scope and services */}
      {!isSpoc && (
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
      )}

      {/* 24 Dec 2026: Admin adds services with their dates here (moved from Coordination). */}
      {isAdmin && <ProjectServicesPanel projectId={id} />}

      <BimSection project={project} />

      {isAdmin ? (
        <>
      <Panel
        title="Stage status & timing"
        sub="Planned against actual completion, with variance, progress and status — by stage"
        actions={(
          <select className="form-input panel-search" aria-label="Service" value={stageService} onChange={(e) => setStageService(e.target.value)}>
            <option value="">Services: all</option>
            {stageServiceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        )}
      >
        <DataTable
          columns={[
            { key: 'stage', label: 'Stage' },
            ...(stageService ? [] : [{ key: 'service', label: 'Service' }]),
            { key: 'planned', label: 'Planned' },
            { key: 'actual', label: 'Actual' },
            { key: 'variance', label: 'Variance' },
            { key: 'progress', label: 'Progress' },
            { key: 'status', label: 'Status' },
          ]}
          rows={stageTimingRows}
          emptyText="No stage status recorded for this project yet."
        />
      </Panel>
        <Panel title="Revision Logs">
          {revisionsQ.isLoading || drawingsQ.isLoading || stagesQ.isLoading ? (
            <EmptyState text="Loading revision summary…" />
          ) : revisionsQ.isError || drawingsQ.isError || stagesQ.isError ? (
            <div className="login-error" role="alert" style={{ display: 'block' }}>
              {revisionsQ.error?.message ?? drawingsQ.error?.message ?? stagesQ.error?.message}
            </div>
          ) : (
            <>
              <KpiDropGrid cards={[
                listCard('total', 'Total revisions', 'violet', revisions, revisionText),
                listCard('within', 'Within a stage', 'blueprint', revisions.filter((r) => !madeAfterStage(r)), revisionText),
                listCard('after', 'After stage completed', 'rust', revisions.filter(madeAfterStage), revisionText),
              ]} />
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
        <AreaVarianceLog dashboard={serviceDashboards.find((d) => d.service === 'QS')} />
        </>
      ) : (
        <>
      <Panel title="Open this project for a team">
        {canAssignSpoc && (project.activation?.status !== 'Activated' || changingSpoc) ? (
          <>
            <div className="form-row" style={{ maxWidth: singleService ? 520 : 360 }}>
              {singleService
                ? <div className="form-label" id="pd-tl-label">Team Leads (tick everyone who will lead this service)</div>
                : <label className="form-label" htmlFor="pd-spoc">SPOC (coordinator)</label>}
              {singleService ? (
                <EmployeeCheckList
                  employees={teamLeadCandidates}
                  value={teamLeadIds}
                  onChange={setTeamLeadIds}
                  nameFor={employeeLabel}
                  serviceChoices={ALL_SERVICES}
                  allBranches={isDmh ? branchOptionItems(branchOptionsQ.data) : undefined}
                  serviceValue={allocService}
                  onServiceChange={(value) => { setAllocService(value); setSpocId(''); setTeamLeadIds([]); }}
                  disabled={teamLeadOptions.isLoading || teamLeadOptions.isError}
                />
              ) : (
              <EmployeeSelect
                employees={spocOptions.data?.items ?? []}
                serviceChoices={ALL_SERVICES}
                allBranches={isDmh ? branchOptionItems(branchOptionsQ.data) : undefined}
                serviceValue={allocService}
                onServiceChange={(value) => { setAllocService(value); setSpocId(''); setTeamLeadIds([]); }}
                id="pd-spoc"
                className="filter-select"
                value={spocId}
                onChange={(e) => setSpocId(e.target.value)}
                disabled={spocOptions.isLoading || spocOptions.isError}
              >
                <option value="">Select…</option>
                <option value={NO_SPOC} data-always="true">No SPOC (not required for this project)</option>
                {(spocOptions.data?.items ?? []).map((e) => (
                  <option key={e._id} value={e._id}>
                    {e.name} ({e.empId ?? '—'}){[e.designation, e.department, e.branch].filter(Boolean).length ? ' · ' + [e.designation, e.department, e.branch].filter(Boolean).join(' · ') : ''}
                  </option>
                ))}
              </EmployeeSelect>
              )}
              {singleService ? (
                <>
                  {teamLeadOptions.isLoading && <p>Loading Team Leads…</p>}
                  {teamLeadOptions.isError && <div role="alert">{teamLeadOptions.error.message} <button type="button" onClick={() => teamLeadOptions.refetch()}>Retry Team Lead list</button></div>}
                  {!teamLeadOptions.isLoading && !teamLeadOptions.isError && !teamLeadCandidates.length && <p>No Team Leads are available.</p>}
                  <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                    {/peer review/i.test(String(allocService ?? '').trim())
                      ? `A Peer Review project is listed under DT Peer Review for the Peer Review team, not in the ${teamLeadIds.length > 1 ? 'Team Leads\' own project lists' : 'Team Lead\'s own project list'}.`
                      : `A single-service project goes straight to that service's ${teamLeadIds.length > 1 ? 'Team Leads' : 'Team Lead'}. No coordinator is needed.`}
                  </p>
                </>
              ) : (
                <>
              {spocOptions.isLoading && <p>Loading SPOCs…</p>}
              {spocOptions.isError && <div role="alert">{spocOptions.error.message} <button type="button" onClick={() => spocOptions.refetch()}>Retry SPOC list</button></div>}
              {!spocOptions.isLoading && !spocOptions.isError && !spocOptions.data?.items?.length && <p>No eligible SPOCs are available. Ask HR to check the SPOC role, active login and employee link.</p>}
              <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>Active SPOC (coordinator) logins, and the active Team Lead, PTL, Sr. TL, ATD and TD logins of the services other than Structure and Design Management, appear here when they are linked to an eligible employee record. Other roles are excluded. A person assigned from the second group works as SPOC from the SPOC item in their menu.</p>
                </>
              )}
              {!singleService && !!spocOptions.data?.unavailable?.length && <details><summary>SPOC logins needing HR review ({spocOptions.data.unavailable.length})</summary><ul>{spocOptions.data.unavailable.map((item, index) => <li key={index}>{item.name}: {item.reason}</li>)}</ul></details>}
            </div>
            {activate.isError && (
              <div className="login-error" role="alert" style={{ display: 'block' }}>{activate.error.message}</div>
            )}
            {singleService ? (
              <button type="button" className="btn-primary" disabled={activate.isPending || teamLeadOptions.isLoading || teamLeadOptions.isError || !teamLeadIds.length || teamLeadIds.length > 50 || !teamLeadIds.every((leadId) => teamLeadCandidates.some((t) => String(t._id) === leadId)) || (allocService === project.activation?.service && teamLeadIds.length === activationLeadIds.length && teamLeadIds.every((leadId) => activationLeadIds.includes(leadId)))} onClick={() => activate.mutate({ service: allocService, teamLeads: teamLeadIds })}>
                {activate.isPending ? 'Saving…' : `${changingSpoc ? 'Save' : 'Assign'} Team Lead${teamLeadIds.length > 1 ? 's' : ''}`}
              </button>
            ) : (
              <button type="button" className="btn-primary" disabled={activate.isPending || spocOptions.isLoading || spocOptions.isError || spocId === currentSpocKey || !(spocId === NO_SPOC || (spocOptions.data?.items ?? []).some(employee => employee._id === spocId))} onClick={() => activate.mutate(spocId === NO_SPOC ? { noSpoc: true } : { coordinator: spocId })}>
                {activate.isPending ? 'Saving…' : changingSpoc ? 'Save SPOC' : 'Assign SPOC'}
              </button>
            )}
            {changingSpoc && <button type="button" className="approve-btn" style={{ marginLeft: 8 }} disabled={activate.isPending} onClick={() => { setChangingSpoc(false); setSpocId(''); setTeamLeadIds([]); setAllocService(SMEPF); }}>Cancel</button>}
            <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
              {singleService
                ? (teamLeadIds.length > 1 ? 'Assigning the Team Leads activates the project for that service and notifies each newly added Team Lead.' : 'Assigning the Team Lead activates the project for that service and notifies the Team Lead.')
                : 'Assigning the SPOC activates the project and opens the SPOC workspace. Choose No SPOC if this project does not need one.'}
            </p>
          </>
        ) : project.activation?.status === 'Activated' ? (
          <>
            <p style={{ fontSize: 13.5 }}>
              Activated{project.activation?.activatedAt ? ` on ${fmtDate(project.activation.activatedAt)}` : ''}.
            </p>
            {activationLeadIds.length ? (
              <>
                <p style={{ fontSize: 13.5 }}><strong>Service:</strong> {allocationServiceLabel(project.activation?.service)}</p>
                <p style={{ fontSize: 13.5 }}><strong>{activationLeadIds.length > 1 ? 'Team Leads' : 'Team Lead'}:</strong> {activationLeadIds.map((leadId) => employeeLabel(leadId)).filter(Boolean).join(', ') || 'Loading…'}</p>
              </>
            ) : (
              <p style={{ fontSize: 13.5 }}>
                <strong>SPOC:</strong> {project.activation?.noSpoc ? 'No SPOC (not required for this project)' : assignedSpocLabel}
              </p>
            )}
            {canAssignSpoc && (
              <button type="button" className="approve-btn" onClick={() => {
                if (activationLeadIds.length) { setAllocService(project.activation?.service || SMEPF); setTeamLeadIds(activationLeadIds); setSpocId(''); }
                else { setAllocService(SMEPF); setSpocId(currentSpocKey); setTeamLeadIds([]); }
                setChangingSpoc(true);
              }}>
                {activationLeadIds.length ? (activationLeadIds.length > 1 ? 'Change Team Leads' : 'Change Team Lead') : 'Change SPOC'}
              </button>
            )}
          </>
        ) : (
          <p style={{ fontSize: 13.5, color: 'var(--ink-muted)' }}>{isTD ? 'The SPOC is not assigned yet. The Design Management Head assigns it.' : 'Team opening is managed by Admin.'}</p>
        )}
        <PortalAccessPanel projectId={id} initialIds={project.portalUsers ?? []} isAdmin={isAdmin} />
      </Panel>
      {/* 19 Dec 2026: Santosh (Design Management Head) allocates teams and sees the directory from the project page */}
      {bootstrap?.capabilities?.designMgmtHead && <>
        <TeamAllocationPanel key={id} projects={[project]} employees={employeeList} defaultProject={id} />
        <ProjectDirectoryPanel projectId={id} canDownload={false} />
      </>}




      <StageApprovalPanel projectId={id} role={role} />
      <Tabs tabs={isSpoc ? SPOC_TOP_TABS : SERVICE_ONLY_TABS} active={top} onChange={setTop} />

      {isSpoc && top === 'coordinator' && (
        <>
          <Tabs tabs={coordTabs} active={coord} onChange={setCoord} />

          {(!['associate_director', 'technical_director', 'assoc_technical_director'].includes(role) && coord !== 'overview') && (
          <Panel title="Assigned SPOC">
            <p>{assignedSpocLabel}</p>
          </Panel>
          )}
          {coord === 'documents' && <>
            {isSpoc && (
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
                      {option.name ?? option.code ?? 'Unnamed project'}{option.jobNumber || option.code ? ` (${option.jobNumber || option.code})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <Tabs tabs={DOCUMENT_TABS} active={documentsTab} onChange={setDocumentsTab} />
            {documentsTab === 'directory' && <>
              <div>{isSpoc && <SpocContacts key={id} project={project} />}</div>
              {isSpoc && <CurrentProjectName projectId={id} />}
              <ProjectDirectoryPanel projectId={id} canAddMembers={isSpoc} canDownload />
            </>}
            {/* 13 Nov 2026: DBR workflow — TL enters / reviews and forwards, the SPOC
                shares and records the response, directors see the status. The Soil Report
                runs the same workflow as its own document (09 Dec 2026). */}
            {(documentsTab === 'dbr' || documentsTab === 'soil') && <>
              <DbrWorkflowPanel
                key={documentsTab}
                projectId={id}
                mode={isSpoc ? 'spoc' : ['team_lead', 'assoc_technical_director'].includes(role) ? 'tl' : 'view'}
                members={[...new Map((teamQ.data?.members ?? []).map((m) => m.employee).filter((e) => e && typeof e === 'object').map((e) => [idOf(e), e])).values()]}
                clientEmail={project.contacts?.client?.email ?? ''}
                docType={documentsTab === 'soil' ? 'Soil Report' : 'DBR'}
                contacts={project.contacts}
              />
              {documentsTab === 'dbr' && <DbrDocumentPanel projectId={id} />}
            </>}
          </>}
          {coord === 'rfis' && rfiLogRoles.includes(role) && <ClientRfiPanel projectId={id} mode={role === 'coordinator' ? 'spoc' : 'log'} />}
          {coord === 'overview' && (
            <>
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

          {coord === 'pending' && <SpocFollowUpPanel projectId={id} readOnly title="Pending & follow-up log" />}
          {coord === 'pending' && (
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
          )}

          {coord === 'meetings' && <SpocMeetings projectId={id} logOnly />}

          {coord === 'deliverables' && (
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
          )}

          {coord === 'drawings' && (
            <Panel
              title="Drawing log"
              sub="Drawings submitted for this project — pick a service to narrow the log"
              actions={(
                <select className="form-input panel-search" aria-label="Service" value={drawingService} onChange={(e) => setDrawingService(e.target.value)}>
                  <option value="">Services: all</option>
                  {drawingServiceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              )}
            >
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
                  { key: 'ack', label: 'Ack.', render: (d) => (drawingAckIds.has(String(d._id ?? d.id ?? '')) ? 'Received' : 'Pending') },
                ]}
                rows={drawingLogRows}
                emptyText="No drawings submitted for this project yet."
              />
            </Panel>
          )}

          {coord === 'peer' && <PeerReviewComments projectId={id} />}

          {/* 19 Dec 2026: S38 — the SPOC logs revisions above the log (this branch is SPOC-only). 30 Dec 2026: the same form as the Team Lead's. */}
          {coord === 'revisions' && isSpoc && project && <RevisionEntryPanel key={id} teamProjects={[project]} spocProject={project} canCreate hideService />}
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
          subTabs={!isSpoc}
          drawings={drawings}
          workItems={workItemRows}
          visitRows={visitRows}
          weeklyRows={weeklyRows}
          gbsItem={gbsQ.data?.item}
          teamBundle={teamQ.data}
          variations={variationRows}
          role={role}
          serviceDashboards={serviceDashboards}
          employees={listOf(employees.data)}
          discrepancies={discRows}
          drawingAcks={drawingAckIds}
          meetings={meetings}
        />
      )}
        </>
      )}

      {modal && (
        <OwnerModal project={project} onClose={() => setModal(null)} />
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
