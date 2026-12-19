import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Panel from './Panel.jsx';
import DataTable from './DataTable.jsx';
import Tabs from './Tabs.jsx';
import VariationsPanel from './VariationsPanel.jsx';
import ServiceTeamPanel from './ServiceTeamPanel.jsx';
import DesignTeamPanel from './DesignTeamPanel.jsx';
import QsServicePanel from './QsServicePanel.jsx';
import QaqcServicePanel from './QaqcServicePanel.jsx';
import PeerReviewComments from './PeerReviewComments.jsx';
import SpocFollowUpPanel from './SpocFollowUpPanel.jsx';
import ClientRfiPanel from './ClientRfiPanel.jsx';
import DbrWorkflowPanel from './DbrWorkflowPanel.jsx';
import { bootstrapApi } from '../lib/api.js';

export const SERVICE_TABS = [
  { key: 'structural', label: 'Structural', codes: ['STR', 'Structural', 'Structure'], kind: 'design', dash: 'STR' },
  { key: 'electrical', label: 'Electrical', codes: ['ELE', 'Electrical'], kind: 'design', dash: 'ELE' },
  { key: 'mechanical', label: 'Mechanical', codes: ['HVAC', 'MEP', 'Mechanical'], kind: 'design', dash: 'HVAC' },
  { key: 'plumbing', label: 'Plumbing', codes: ['PHE', 'Plumbing'], kind: 'design', dash: 'PHE' },
  { key: 'fire', label: 'Fire', codes: ['FIRE', 'Fire'], kind: 'design', dash: 'FIRE' },
  { key: 'qs', label: 'QS', codes: ['QS', 'QS/BOQ'], kind: 'qs', dash: 'QS' },
  { key: 'qaqc', label: 'QAQC', codes: ['QAQC', 'QA/QC'], kind: 'qaqc', dash: 'QAQC' },
  { key: 'gbs', label: 'GBS', codes: ['GBS'], kind: 'gbs' },
  { key: 'bim', label: 'BIM', codes: ['BIM'], kind: 'bim' },
  { key: 'peer', label: 'Peer review', codes: ['PEER', 'Peer Review'], kind: 'peer' },
  { key: 'drawings', label: 'Drawings', codes: [], kind: 'drawings' },
  { key: 'variations', label: 'Variations', codes: [], kind: 'variations' },
];

export function idOf(v) {
  if (v && typeof v === 'object') return String(v._id ?? v.id ?? '');
  return String(v ?? '');
}

export function fmtDate(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });
}

export function empName(e) {
  if (!e || typeof e !== 'object') return '—';
  return [e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || e.email || '—';
}

function DrawingsPanel({ rows, emptyText }) {
  return (
    <Panel title="Drawing register">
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
        rows={rows}
        emptyText={emptyText}
      />
    </Panel>
  );
}

function normSvc(v) {
  return String(v ?? '').trim().toLowerCase();
}

function serviceMatches(service, value) {
  const candidates = [service.label, service.dash, ...(service.codes ?? [])].map(normSvc);
  return candidates.includes(normSvc(value));
}

function meetingsForService(meetings, service) {
  return (meetings ?? []).filter((m) => {
    const svcs = m?.services ?? [];
    if (!Array.isArray(svcs) || svcs.length === 0) return false;
    return svcs.some((s) => serviceMatches(service, s));
  });
}

// One log-only panel: the meetings tagged to this service and their action items.
function ServiceMeetingsPanel({ service, meetings }) {
  const rows = meetingsForService(meetings, service);
  const actions = rows.flatMap((m) => (m.actions ?? []).map((a) => ({ ...a, meetingTitle: m.title, meetingDate: m.date })));
  return (
    <Panel title={`Meetings & action items — ${service.label}`} sub="Meeting log and action items for this project tagged to this service">
      <DataTable
        columns={[
          { key: 'date', label: 'Date', render: (m) => fmtDate(m.date) },
          { key: 'title', label: 'Meeting', render: (m) => m.title ?? '—' },
          { key: 'type', label: 'Type', render: (m) => m.type ?? '—' },
          { key: 'status', label: 'Status', render: (m) => m.status ?? '—' },
        ]}
        rows={[...rows].sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))}
        emptyText={`No ${service.label} meetings logged for this project yet.`}
      />
      <div className="section-label" style={{ marginTop: 12 }}>Action items</div>
      <DataTable
        columns={[
          { key: 'text', label: 'Action', render: (a) => a.text ?? '—' },
          { key: 'service', label: 'Service', render: (a) => a.service ?? service.label },
          { key: 'due', label: 'Due', render: (a) => fmtDate(a.due) },
          { key: 'status', label: 'Status', render: (a) => a.status ?? '—' },
          { key: 'from', label: 'From meeting', render: (a) => a.meetingTitle ?? '—' },
        ]}
        rows={actions}
        emptyText="No action items for this service yet."
      />
    </Panel>
  );
}

function ServiceOverview({
  service,
  project,
  subTabs = false,
  drawings,
  visitRows,
  weeklyRows,
  gbsItem,
  teamBundle,
  variations = [],
  role = '',
  serviceDashboards = [],
  employees = [],
  discrepancies = [],
  drawingAcks = new Set(),
  workItems = [],
  meetings = [],
  ownServices = [],
  tlReadOnly = false,
}) {
  // 19 Dec 2026: a team lead on another service's tab is read-only.
  const leadershipReadOnly = ['founding_director','working_director','executive_director'].includes(role) || tlReadOnly;
  const codes = service.codes;
  const svcDrawings = drawings.filter((d) => codes.includes(String(d.service ?? '')));
  const kind = service.kind;

  if (kind === 'drawings') {
    return <DrawingsPanel rows={drawings} emptyText="No drawings submitted for this project yet." />;
  }

  if (kind === 'variations') {
    return <VariationsPanel projectId={project._id} variations={variations} serviceDashboards={serviceDashboards} />;
  }

  if (kind === 'design') {
    const teamMembers = (teamBundle?.members ?? []).filter((m) => codes.includes(String(m.service ?? '')));
    // Technical Director sees only the 4 service panels (read-only).
    if (role === 'technical_director') {
      return (
        <DesignTeamPanel
          projectId={project._id}
          service={service}
          dashboard={serviceDashboards.find((d) => d.service === service.dash)}
          principalTeamLeads={project.principalTeamLeads}
          teamMembers={teamMembers}
          employees={employees}
          drawings={svcDrawings}
          acks={drawingAcks}
          role={role}
          readOnly
        />
      );
    }
    return (
      <>
        <DesignTeamPanel
          projectId={project._id}
          service={service}
          dashboard={serviceDashboards.find((d) => d.service === service.dash)}
          principalTeamLeads={project.principalTeamLeads}
          teamMembers={teamMembers}
          employees={employees}
          drawings={svcDrawings}
          acks={drawingAcks}
          role={role}
          readOnly={leadershipReadOnly}
        />
        <ServiceMeetingsPanel service={service} meetings={meetings} />
      </>
    );
  }

  if (kind === 'bim') {
    // Technical Director sees only Team + Federated model status (read-only).
    if (role === 'technical_director') {
      return (
        <ServiceTeamPanel
          projectId={project._id}
          service="BIM"
          dashboard={serviceDashboards.find((d) => d.service === 'BIM')}
          principalTeamLeads={project.principalTeamLeads}
          role={role}
          readOnly
        />
      );
    }
    return (
      <>
        <ServiceTeamPanel
          projectId={project._id}
          service="BIM"
          dashboard={serviceDashboards.find((d) => d.service === 'BIM')}
          principalTeamLeads={project.principalTeamLeads}
          role={role}
          ownServices={ownServices}
          readOnly={leadershipReadOnly}
        />
        <ServiceMeetingsPanel service={service} meetings={meetings} />
      </>
    );
  }

  // Peer review is no longer a service tab: its comments live in the Peer review sub-tab.
  if (kind === 'peer') return null;

  if (kind === 'qs') {
    // Technical Director sees only the QS panels (read-only).
    if (role === 'technical_director') {
      return (
        <>
          <QsServicePanel
            projectId={project._id}
            codes={codes}
            dashboard={serviceDashboards.find((d) => d.service === service.dash)}
            principalTeamLeads={project.principalTeamLeads}
            workItems={workItems}
            role={role}
            ownServices={ownServices}
            readOnly
          />
          {subTabs && <VariationsPanel projectId={project._id} variations={variations} serviceDashboards={serviceDashboards} />}
        </>
      );
    }
    return (
      <>
        <QsServicePanel
          projectId={project._id}
          codes={codes}
          dashboard={serviceDashboards.find((d) => d.service === service.dash)}
          principalTeamLeads={project.principalTeamLeads}
          workItems={workItems}
          role={role}
          ownServices={ownServices}
          readOnly={leadershipReadOnly}
        />
        {subTabs && <VariationsPanel projectId={project._id} variations={variations} serviceDashboards={serviceDashboards} />}
        <ServiceMeetingsPanel service={service} meetings={meetings} />
      </>
    );
  }

  if (kind === 'qaqc') {
    return (
      <>
        <QaqcServicePanel
          projectId={project._id}
          codes={codes}
          dashboard={serviceDashboards.find((d) => d.service === service.dash)}
          principalTeamLeads={project.principalTeamLeads}
          visits={visitRows}
          discrepancies={discrepancies}
          weeklyRows={weeklyRows}
          role={role}
          ownServices={ownServices}
          readOnly={role === 'technical_director' || leadershipReadOnly}
        />
        {role !== 'technical_director' && (
          <ServiceMeetingsPanel service={service} meetings={meetings} />
        )}
      </>
    );
  }

  if (kind === 'gbs') {
    // Technical Director sees only Team + Certification status (read-only).
    if (role === 'technical_director') {
      return (
        <ServiceTeamPanel
          projectId={project._id}
          service="GBS"
          dashboard={serviceDashboards.find((d) => d.service === 'GBS')}
          principalTeamLeads={project.principalTeamLeads}
          role={role}
          gbsSteps={gbsItem?.steps ?? []}
          readOnly
        />
      );
    }
    return (
      <>
        <ServiceTeamPanel
          projectId={project._id}
          service="GBS"
          dashboard={serviceDashboards.find((d) => d.service === 'GBS')}
          principalTeamLeads={project.principalTeamLeads}
          role={role}
          gbsSteps={gbsItem?.steps ?? []}
          ownServices={ownServices}
          readOnly={leadershipReadOnly}
        />
        <ServiceMeetingsPanel service={service} meetings={meetings} />
      </>
    );
  }

  return null;
}

// With subTabs (every login except the SPOC) each service page opens on its Overview and
// adds Peer review, Pending & follow-up, RFI log and, for design services, DBR & Soil report.
const TL_SCOPED = ['team_lead', 'assoc_technical_director'];

export default function ProjectServiceWorkspace(props) {
  const { service, project, role = '', teamBundle, subTabs = false } = props;
  const [sub, setSub] = useState('overview');
  // 19 Dec 2026: a TL gets the full workspace only on their own service's tab.
  const { data: boot } = useQuery({ queryKey: ['bootstrap'], queryFn: bootstrapApi, staleTime: 60_000 });
  const own = boot?.capabilities?.ownServices ?? [];
  const isOwn = !TL_SCOPED.includes(role) || own.length === 0
    || [service.dash, ...(service.codes ?? [])].some((c) => c && own.includes(c));
  const scoped = { ownServices: own, tlReadOnly: !isOwn };
  if (!subTabs || service.kind === 'peer') return <ServiceOverview {...props} {...scoped} />;
  const projectId = project._id;
  const isDesign = service.kind === 'design';
  const tabs = !isOwn ? [{ key: 'overview', label: 'Overview' }] : [
    { key: 'overview', label: 'Overview' },
    { key: 'peer', label: 'Peer review' },
    { key: 'pending', label: 'Pending & follow-up' },
    { key: 'rfi', label: 'RFI log' },
    ...(isDesign ? [{ key: 'dbr', label: 'DBR & Soil report' }] : []),
  ];
  const codes = service.codes ?? [];
  const members = [...new Map(
    (teamBundle?.members ?? [])
      .filter((m) => codes.includes(String(m.service ?? '')))
      .map((m) => m.employee)
      .filter((e) => e && typeof e === 'object')
      .map((e) => [idOf(e), e]),
  ).values()];
  const dbrMode = TL_SCOPED.includes(role) && isOwn ? 'tl' : 'view';
  const clientEmail = project.contacts?.client?.email ?? '';
  return (
    <>
      <Tabs tabs={tabs} active={sub} onChange={setSub} />
      {sub === 'overview' && <ServiceOverview {...props} {...scoped} />}
      {sub === 'peer' && <PeerReviewComments projectId={projectId} service={service.label} />}
      {sub === 'pending' && <SpocFollowUpPanel projectId={projectId} service={service.label} title={`Pending & follow-up — ${service.label}`} />}
      {sub === 'rfi' && <ClientRfiPanel projectId={projectId} mode="log" serviceCodes={[service.label, service.dash, ...codes]} />}
      {sub === 'dbr' && isDesign && ['DBR', 'Soil Report'].map((docType) => (
        <DbrWorkflowPanel
          key={docType}
          projectId={projectId}
          mode={dbrMode}
          members={members}
          clientEmail={clientEmail}
          docType={docType}
          service={service.dash}
          contacts={project.contacts}
        />
      ))}
    </>
  );
}
