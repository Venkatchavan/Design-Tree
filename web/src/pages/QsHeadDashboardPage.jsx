// 22 Dec 2026: QS Head Dashboard v1.0 (eight tabs, one filter bar, DT-MIS project detail).
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { qsWorksApi } from '../lib/qsWorksApi.js';
import { REQUEST_STATUSES } from '../lib/qsWorkRules.js';
import Tabs from '../components/Tabs.jsx';
import { ErrorLine } from '../components/qsworks/QsWorksCommon.jsx';
import QsOverviewTab from '../components/qsworks/QsOverviewTab.jsx';
import QsBoqRequestsTab from '../components/qsworks/QsBoqRequestsTab.jsx';
import QsWorkAllotmentTab from '../components/qsworks/QsWorkAllotmentTab.jsx';
import QsWorkChecksTab from '../components/qsworks/QsWorkChecksTab.jsx';
import QsPendingTab from '../components/qsworks/QsPendingTab.jsx';
import QsPerformanceTab from '../components/qsworks/QsPerformanceTab.jsx';
import QsCoordinationTab from '../components/qsworks/QsCoordinationTab.jsx';
import QsNotificationsTab from '../components/qsworks/QsNotificationsTab.jsx';
import QsWorksProjectDialog from '../components/qsworks/QsWorksProjectDialog.jsx';
import { FLOW_STEPS, useDebounced, useQsList } from '../components/qsworks/qsWorksUtil.js';
import '../components/qsworks/QsWorks.css';

const BLANK = { branch: '', tl: '', engineer: '', stage: '', status: '', from: '', to: '', q: '' };
const SUB = {
  head: 'Receive BOQ requests, allot works, check and approve them, and return them to Structural Design.',
  management: 'Read-only view of BOQ requests, work allotment, checks, performance and audit trail.',
  tl: 'The BOQ requests you allocated, design-query replies and acknowledgement of returned works.',
};

function Field({ label, children }) {
  return <label className="qsw-filter"><span className="qsw-filter-label">{label}</span>{children}</label>;
}

function Filters({ filters, meta, onChange, onClear, dirty }) {
  const select = (key, label, options) => (
    <Field label={label}>
      <select className="filter-select" value={filters[key]} onChange={(e) => onChange(key, e.target.value)}>
        <option value="">All</option>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </Field>
  );
  const plain = (list) => (list ?? []).map((x) => [x, x]);
  const people = (list) => (list ?? []).map((p) => [p._id, p.name]);
  return (
    <div className="qsw-filters" role="search" aria-label="Filters">
      {select('branch', 'Branch (project)', plain(meta.branches))}
      {select('tl', 'Structural Design TL', people(meta.tls))}
      {select('engineer', 'QS engineer', people(meta.engineers))}
      {select('stage', 'Design stage', plain(meta.designStages))}
      {select('status', 'Status', plain(REQUEST_STATUSES))}
      <Field label="Required from"><input type="date" className="form-input" value={filters.from} max={filters.to || undefined} onChange={(e) => onChange('from', e.target.value)} /></Field>
      <Field label="Required to"><input type="date" className="form-input" value={filters.to} min={filters.from || undefined} onChange={(e) => onChange('to', e.target.value)} /></Field>
      <Field label="Search"><input type="search" className="form-input" placeholder="Project, code or WO" value={filters.q} onChange={(e) => onChange('q', e.target.value)} /></Field>
      <button type="button" className="approve-btn" disabled={!dirty} onClick={onClear}>Clear</button>
    </div>
  );
}

function EngineerView({ engineers }) {
  const navigate = useNavigate();
  const [engineer, setEngineer] = useState('');
  return (
    <div className="qsw-row">
      <select className="filter-select" aria-label="Engineer" value={engineer} onChange={(e) => setEngineer(e.target.value)}>
        <option value="">Engineer…</option>
        {engineers.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}
      </select>
      <button type="button" className="approve-btn" disabled={!engineer} onClick={() => navigate(`/qs/my-works?engineer=${engineer}`)}>Open engineer&apos;s works</button>
    </div>
  );
}

function Dashboard({ meta }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const openId = searchParams.get('request') ?? '';
  const [filters, setFilters] = useState(BLANK);
  const [card, setCard] = useState('');
  const [tab, setTab] = useState('overview');
  const [allotId, setAllotId] = useState('');
  const q = useDebounced(filters.q);
  const params = { ...filters, q: q.trim() };
  const overview = useQsList('overview', params);
  const awaiting = overview.data?.cards?.find((c) => c.key === 'awaitingCheck')?.count ?? 0;

  const setRequest = (id) => setSearchParams((prev) => {
    const next = new URLSearchParams(prev);
    if (id) next.set('request', id);
    else next.delete('request');
    return next;
  }, { replace: true });
  const openRequest = (id) => { if (id) setRequest(id); };
  const allot = (id) => { setAllotId(id); setTab('allotment'); };
  // Return and Acknowledge take a note or a confirmation, so they open the project detail.
  const onAction = (id, kind) => (kind === 'allot' ? allot(id) : openRequest(id));

  const tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'requests', label: 'BOQ Requests' },
    { key: 'allotment', label: 'Work Allotment' },
    { key: 'checks', label: <>Work & Checks{awaiting > 0 && <span className="qsw-badge">{awaiting}</span>}</> },
    { key: 'pending', label: 'Pending & Follow-ups' },
    // 24 Dec 2026: removed from the QS Head's own login; management still has it.
    ...(meta.level === 'head' ? [] : [{ key: 'performance', label: 'Team Performance' }]),
    { key: 'coordination', label: 'Coordination & Documents' },
    { key: 'notifications', label: 'Notifications' },
  ];

  return (
    <>
      <ol className="qsw-strip" aria-label="Workflow">
        {FLOW_STEPS.map((step) => <li key={step}>{step}</li>)}
      </ol>
      <Filters filters={filters} meta={meta} dirty={Object.values(filters).some(Boolean) || !!card}
        onChange={(k, v) => setFilters((f) => ({ ...f, [k]: v }))}
        onClear={() => { setFilters(BLANK); setCard(''); }} />
      <div className="qsw-tabs"><Tabs tabs={tabs} active={tab} onChange={(key) => { setAllotId(''); setTab(key); }} label="QS Head Dashboard" /></div>
      {tab === 'overview' && <QsOverviewTab params={params} card={card} onCard={setCard} onOpen={openRequest} onAction={onAction} />}
      {tab === 'requests' && <QsBoqRequestsTab params={params} meta={meta} onOpen={openRequest} onAction={onAction} />}
      {tab === 'allotment' && <QsWorkAllotmentTab params={params} meta={meta} initialId={allotId} onOpen={openRequest} />}
      {tab === 'checks' && <QsWorkChecksTab params={params} meta={meta} onOpen={openRequest} onAllot={allot} />}
      {tab === 'pending' && <QsPendingTab params={params} meta={meta} onOpen={openRequest} />}
      {tab === 'performance' && <QsPerformanceTab params={params} />}
      {tab === 'coordination' && <QsCoordinationTab params={params} meta={meta} onOpen={openRequest} />}
      {tab === 'notifications' && <QsNotificationsTab params={params} onOpen={openRequest} />}
      {openId && <QsWorksProjectDialog key={openId} id={openId} meta={meta} onClose={() => setRequest('')} />}
    </>
  );
}

export default function QsHeadDashboardPage({ bootstrap, viewKey = 'qs-head-dashboard' }) {
  const metaQ = useQuery({ queryKey: ['qs-works', 'meta'], queryFn: qsWorksApi.meta });
  const meta = metaQ.data;
  return (
    <div className="qsw-page">
      <div className="qsw-head">
        <div>
          <div className="page-title">{bootstrap?.views?.[viewKey]?.label ?? 'QS Head Dashboard'}</div>
          <div className="page-sub">{SUB[meta?.level]}</div>
        </div>
        {meta?.level === 'head' && !!meta.engineers?.length && <EngineerView engineers={meta.engineers} />}
      </div>
      <ErrorLine error={metaQ.error} />
      {!meta && !metaQ.error && <p role="status">Loading…</p>}
      {meta && <Dashboard meta={meta} />}
    </div>
  );
}
