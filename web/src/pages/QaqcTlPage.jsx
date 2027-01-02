import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { qaqcApi } from '../lib/qaqcApi.js';
import DataTable from '../components/DataTable.jsx';
import KpiCard from '../components/KpiCard.jsx';
import Panel from '../components/Panel.jsx';
import Tabs from '../components/Tabs.jsx';
import { ErrorLine, FollowUpBoard, Pill } from '../components/qaqc/QaqcCommon.jsx';
import { fmt } from '../components/qaqc/qaqcFormat.js';
import TlAllocation from '../components/qaqc/TlAllocation.jsx';
import TlObservations from '../components/qaqc/TlObservations.jsx';
import { Reports } from '../components/qaqc/TlPerformance.jsx';
import { Approvals, Inspections, SiteVisits } from '../components/qaqc/TlVisits.jsx';
import VisitDetail from '../components/qaqc/VisitDetail.jsx';
import HeadReviewPanels from '../components/qaqc/HeadReviewPanels.jsx';
import '../components/qaqc/Qaqc.css';

// 15 Dec 2026 (deck slide 8): QA/QC Team Lead dashboard. A central management and
// approval screen: allocate work, monitor execution, review submissions, approve
// reports and track closure of every quality-related activity.
const ACCENT = {
  allotted: 'blueprint', active: 'forest', inspection: 'teal', 'visits-completed': 'forest', 'pending-reports': 'amber',
  'pending-approvals': 'amber', 'open-observations': 'rust', 'pending-rectifications': 'rust', 'overdue-followups': 'rust', approved: 'forest',
};
const TABS = [
  { key: 'overview', label: 'Overview' }, { key: 'allocation', label: 'Project allocation' }, { key: 'visits', label: 'Site visits' },
  { key: 'inspections', label: 'Inspections' }, { key: 'approvals', label: 'Approvals' }, { key: 'ncr', label: 'NCR management' },
  { key: 'followups', label: 'Pending & follow-ups' }, { key: 'reports', label: 'Reports' },
];

// 2 Jan 2027: the card drops down its own list, as on the other dashboards. The detailed table below the
// cards was off the screen, so a click looked like it did nothing.
function CardDrop({ card }) {
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['qaqc', 'card', card.key], queryFn: () => qaqcApi.card(card.key) });
  if (q.isLoading) return <div className="kpi-drop-row">Loading…</div>;
  if (q.isError) return <div className="kpi-drop-row" role="alert">{q.error.message}</div>;
  const items = q.data?.items ?? [];
  if (!items.length) return <div className="kpi-drop-row">{card.kind === 'projects' ? 'No projects' : 'Nothing to show'}</div>;
  return items.map((item, i) => {
    const pid = String(item.project?._id ?? item.project ?? item.projectId ?? '');
    const what = { visits: item.visitId, observations: item.issue, 'follow-ups': item.title }[card.kind];
    const go = () => { if (pid) navigate(`/projects/${pid}`); };
    return (
      <div key={item._id ?? item.key ?? i} className="kpi-drop-row" {...(pid ? { role: 'button', tabIndex: 0 } : {})} onClick={go}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === ' ') go(); }}>
        <span>{item.projectName || 'Unnamed project'}{what && <><br /><small style={{ color: 'var(--ink-muted)' }}>{what}</small></>}</span>
        <b>{item.projectCode || item.project?.jobNumber || item.project?.code || ''}</b>
      </div>
    );
  });
}

function CardList({ card }) {
  const q = useQuery({ queryKey: ['qaqc', 'card', card.key], queryFn: () => qaqcApi.card(card.key) });
  const [open, setOpen] = useState(null);
  const items = q.data?.items ?? [];
  const kind = q.data?.kind ?? card.kind;
  let table;
  if (kind === 'projects') {
    table = (
      <DataTable
        emptyText="No projects."
        rows={items}
        columns={[
          { key: 'projectName', label: 'Project' }, { key: 'projectCode', label: 'Job number' }, { key: 'branch', label: 'Branch' }, { key: 'location', label: 'Location' },
          { key: 'engineers', label: 'Engineers', render: (x) => x.engineers.map((e) => e.name).join(', ') }, { key: 'targetInspectionDate', label: 'Target inspection', render: (x) => fmt(x.targetInspectionDate) },
          { key: 'status', label: 'Status', render: (x) => <Pill value={x.status} /> },
        ]}
      />
    );
  } else if (kind === 'visits') {
    table = (
      <DataTable
        emptyText="No visits."
        rows={items}
        onRowClick={setOpen}
        columns={[
          { key: 'date', label: 'Date', render: (v) => fmt(v.date) }, { key: 'visitId', label: 'Visit' }, { key: 'projectName', label: 'Project' }, { key: 'employeeName', label: 'Engineer' },
          { key: 'activityType', label: 'Activity', render: (v) => v.activityType || v.visitType }, { key: 'inspectionStatus', label: 'Inspection', render: (v) => <Pill value={v.inspectionStatus} /> },
          { key: 'approvalStatus', label: 'Approval', render: (v) => <Pill value={v.approvalStatus} /> },
        ]}
      />
    );
  } else if (kind === 'observations') {
    table = (
      <DataTable
        emptyText="No observations."
        rows={items}
        columns={[
          { key: 'discId', label: 'Ref' }, { key: 'projectName', label: 'Project' }, { key: 'issue', label: 'Observation' }, { key: 'severity', label: 'Severity' },
          { key: 'assigneeName', label: 'Responsible' }, { key: 'targetDate', label: 'Target', render: (o) => fmt(o.targetDate) }, { key: 'status', label: 'Status', render: (o) => <Pill value={o.status} /> },
        ]}
      />
    );
  } else {
    table = (
      <DataTable
        emptyText="Nothing overdue."
        rows={items}
        columns={[
          { key: 'dueDate', label: 'Due', render: (i) => fmt(i.dueDate) }, { key: 'type', label: 'Type' }, { key: 'projectName', label: 'Project' },
          { key: 'title', label: 'Item' }, { key: 'employeeName', label: 'Responsible' }, { key: 'status', label: 'Status' },
        ]}
      />
    );
  }
  return (
    <Panel title={card.label} sub={`${items.length} record${items.length === 1 ? '' : 's'}`}>
      <ErrorLine error={q.error} />
      <div className="qaqc-scroll">{q.isLoading ? <p className="qaqc-muted">Loading…</p> : table}</div>
      {open && <VisitDetail visit={open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

function Overview({ goTo }) {
  const q = useQuery({ queryKey: ['qaqc', 'dashboard'], queryFn: qaqcApi.dashboard, refetchInterval: 60000 });
  const [card, setCard] = useState(null);
  if (q.isLoading) return <p role="status">Loading…</p>;
  const cards = q.data?.cards ?? [];
  const counts = q.data?.followUpCounts ?? {};
  return (
    <>
      <ErrorLine error={q.error} />
      <div className="kpi-grid cols-5">
        {cards.map((c) => <KpiCard key={c.key} label={c.label} value={c.value} accent={ACCENT[c.key]} open={card?.key === c.key} onClick={() => setCard(card?.key === c.key ? null : c)}>{card?.key === c.key && <CardDrop card={c} />}</KpiCard>)}
      </div>
      {q.data?.unallocated > 0 && (
        <Panel title="Projects waiting for allocation">
          <p style={{ fontSize: 13.5, margin: 0 }}>
            {q.data.unallocated} QA/QC project{q.data.unallocated === 1 ? ' is' : 's are'} not allocated to an engineer yet.{' '}
            <button type="button" className="approve-btn" onClick={() => goTo('allocation')}>Allocate now</button>
          </p>
        </Panel>
      )}
      {card ? <CardList key={card.key} card={card} /> : (
        <Panel title="Pending & follow-ups at a glance" sub="Select a card above to open its detailed list.">
          <div className="kpi-grid cols-4">
            <KpiCard label="Upcoming" value={counts.Upcoming ?? 0} accent="teal" onClick={() => goTo('followups')} />
            <KpiCard label="Due today" value={counts['Due Today'] ?? 0} accent="amber" onClick={() => goTo('followups')} />
            <KpiCard label="Overdue" value={counts.Overdue ?? 0} accent="rust" onClick={() => goTo('followups')} />
            <KpiCard label="Completed" value={counts.Completed ?? 0} accent="forest" onClick={() => goTo('followups')} />
          </div>
        </Panel>
      )}
    </>
  );
}

export default function QaqcTlPage({ bootstrap, viewKey = 'qaqc-tl' }) {
  const def = bootstrap?.views?.[viewKey];
  const metaQ = useQuery({ queryKey: ['qaqc', 'meta'], queryFn: qaqcApi.meta });
  const [tab, setTab] = useState('overview');
  const meta = metaQ.data;
  // 24 Dec 2026: this dashboard is "My team" for the QA/QC Specifications Head.
  const isHead = bootstrap?.role?.key === 'qaqc_head';
  return (
    <>
      <div className="page-head">
        <div className="page-title">{isHead ? 'My team' : def?.label ?? 'QA/QC TL dashboard'}</div>
        <div className="page-sub">Allocate projects, monitor site visits, approve inspection reports and close quality observations.</div>
      </div>
      {metaQ.isLoading && <p role="status">Loading…</p>}
      <ErrorLine error={metaQ.error} />
      {meta && !meta.isLead && <Panel title="QA/QC TL dashboard"><p style={{ fontSize: 13.5 }}>This dashboard is for the QA/QC Team Lead.</p></Panel>}
      {meta?.isLead && (
        <>
          <Tabs label="QA/QC TL dashboard sections" tabs={TABS} active={tab} onChange={setTab} />
          {tab === 'overview' && <><Overview goTo={setTab} />{isHead && <HeadReviewPanels />}</>}
          {tab === 'allocation' && <TlAllocation meta={meta} />}
          {tab === 'visits' && <SiteVisits meta={meta} />}
          {tab === 'inspections' && <Inspections />}
          {tab === 'approvals' && <Approvals />}
          {tab === 'ncr' && <TlObservations meta={meta} />}
          {tab === 'followups' && <FollowUps meta={meta} />}
          {tab === 'reports' && <Reports meta={meta} />}
        </>
      )}
    </>
  );
}

function FollowUps({ meta }) {
  const [employee, setEmployee] = useState('');
  return (
    <Panel title="Pending & follow-ups" sub="Upcoming site visits, pending reports and approvals, open observations, corrective actions, re-inspections and follow-ups, generated from the dates entered.">
      <div className="fu-filters">
        <select className="filter-select" aria-label="Employee" value={employee} onChange={(e) => setEmployee(e.target.value)}>
          <option value="">All employees</option>{meta.engineers.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}
        </select>
      </div>
      <FollowUpBoard queryKey={['qaqc', 'follow-ups']} load={qaqcApi.followUps} extra={employee ? { employee } : {}} meta={meta} />
    </Panel>
  );
}
