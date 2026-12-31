import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { timelineLabel } from '../lib/stageTimeline.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { projectsApi } from '../lib/api.js';
import { billingApi } from '../lib/phase3Api.js';
import Panel from '../components/Panel.jsx';
import KpiDropGrid from '../components/KpiDropGrid.jsx';
import Tabs from '../components/Tabs.jsx';
import DataTable from '../components/DataTable.jsx';
import StatusPill from '../components/StatusPill.jsx';
import EmptyState from '../components/EmptyState.jsx';
import PaymentReceivedPanel from '../components/PaymentReceivedPanel.jsx';

const TABS = [
  { key: 'claims', label: 'Claims' },
  { key: 'stages', label: 'Stage tracker & billing readiness' },
  { key: 'delays', label: 'Delay tracker' },
  { key: 'quotes', label: 'Project quoted fee' },
];
const STATUSES = ['Pending', 'Ready for billing', 'Billed', 'Flagged'];
const SERVICES_10 = ['SMEPF', 'SMEP', 'MEP', 'STR', 'PHE', 'ELE', 'HVAC', 'FIRE', 'BIM', 'GBS'];
const STAGES_5 = ['CD', 'SD', 'DD', 'TD', 'GFC'];
const WRITERS = new Set(['admin_billing']);
const DIRECTOR_READONLY = new Set(['founding_director', 'working_director', 'executive_director','associate_director','technical_director','assoc_technical_director']);
const money = (v) => `₹${Number(v ?? 0).toLocaleString('en-IN')}`;
const moneyCr = (v) => {
  const n = Number(v ?? 0);
  if (Math.abs(n) >= 10000000) return `₹${parseFloat((n / 10000000).toFixed(2))}Cr`;
  return money(n);
};
const claimStatusLabel = (s) => {
  if (s === 'Billed') return 'Billed';
  if (s === 'Ready for billing') return 'Awaiting payment';
  return s ?? '—';
};

export default function BillingPage({ bootstrap }) {
  const [tab, setTab] = useState('claims');
  const [claimStatus, setClaimStatus] = useState('');
  const [stageReadiness, setStageReadiness] = useState('');
  const [claim, setClaim] = useState({ project: '', stage: '', amount: '', submissionDate: new Date().toISOString().slice(0, 10) });
  const [quote, setQuote] = useState({ project: '', quotedFee: '', hospitality: false });
  const role = bootstrap?.role?.key ?? '';
  const canWrite = WRITERS.has(role);
  const isDirector = DIRECTOR_READONLY.has(role);
  const isAdmin = role === 'admin_billing';
  const canPostClaimOrStage = canWrite && !isDirector;
  const qc = useQueryClient();
  const projects = useQuery({ queryKey: ['projects-billing'], queryFn: () => projectsApi.list({}) });
  const overview = useQuery({ queryKey: ['billing-overview'], queryFn: billingApi.overview });
  const claims = useQuery({ queryKey: ['billing-claims', claimStatus], queryFn: () => billingApi.claims({ status: claimStatus }) });
  const stages = useQuery({ queryKey: ['billing-stages'], queryFn: () => billingApi.stages({}) });
  const quotes = useQuery({ queryKey: ['quoted-fees'], queryFn: billingApi.quotedFees });
  const addClaim = useMutation({ mutationFn: billingApi.createClaim, onSuccess: () => { qc.invalidateQueries({ queryKey: ['billing-claims'] }); qc.invalidateQueries({ queryKey: ['billing-overview'] }); setClaim((f) => ({ ...f, stage: '', amount: '' })); } });
  const claimStatusMut = useMutation({ mutationFn: ({ id, status }) => billingApi.claimStatus(id, status), onSuccess: () => { qc.invalidateQueries({ queryKey: ['billing-claims'] }); qc.invalidateQueries({ queryKey: ['billing-overview'] }); qc.invalidateQueries({ queryKey: ['billing-stages'] }); } });
  const quoteMut = useMutation({ mutationFn: ({ id, body }) => billingApi.setQuote(id, body), onSuccess: () => qc.invalidateQueries({ queryKey: ['quoted-fees'] }) });
  const claimRows = claims.data?.items ?? [];
  const recentClaims = useMemo(() => [...(claims.data?.items ?? [])].sort((a, b) =>
    String(b.submissionDate ?? b.createdAt ?? '').localeCompare(String(a.submissionDate ?? a.createdAt ?? '')),
  ), [claims.data]);
  const stageRows = stages.data?.items ?? [];
  const quoteRows = quotes.data?.items ?? [];
  const stageCard = (key, label, accent, status) => {
    const counted = stageRows.filter((r) => r.billingReadiness === status);
    return { key, label, accent, value: counted.length, empty: 'No stages', rows: counted.map((r) => ({ key: r._id, pid: r.project?._id ?? r.project, project: r.project, what: `${r.service} · ${r.stage}` })) };
  };
  const stageFiltered = stageReadiness ? stageRows.filter((r) => r.billingReadiness === stageReadiness) : stageRows;
  const fmtShortDate = (v) => {
    if (!v) return '—';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });
  };
  const delayLabel = timelineLabel;
  const readinessLabel = (r) => (r.billingReadiness === 'Pending' ? 'Not yet' : (r.billingReadiness ?? '—'));
  const projectName = (id) => (projects.data?.items ?? []).find((p) => p._id === id)?.name ?? '—';
  const totalContract = overview.data?.contractValue ?? 0;
  // The rows behind the two money cards, offered only while the loaded rows add up to the card.
  const contractRows = quoteRows.filter((r) => Number(r.quotedFee ?? r.scopedTotal ?? 0) !== 0);
  const contractDrop = overview.data && quotes.data && contractRows.reduce((s, r) => s + Number(r.quotedFee ?? r.scopedTotal), 0) === totalContract
    ? contractRows.map((r) => ({ key: r.id, pid: r.id, project: r, what: `${r.name} · ${money(r.quotedFee ?? r.scopedTotal)}` }))
    : undefined;
  const invoicedRows = claimRows.filter((c) => c.status === 'Billed' || c.status === 'Ready for billing');
  const invoicedDrop = overview.data && claims.data && invoicedRows.reduce((s, c) => s + Number(c.amount ?? 0), 0) === Number(overview.data.invoiced ?? 0)
    ? invoicedRows.map((c) => ({ key: c._id, pid: c.project?._id, project: c.project, what: `${c.stage ?? 'Claim'} · ${money(c.amount)}` }))
    : undefined;
  const claimColumns = useMemo(() => [
    { key: 'project', label: 'Project', render: (r) => r.project?.name ?? '—' },
    { key: 'branch', label: 'Branch', render: (r) => r.project?.branch ?? '—' },
    { key: 'stage', label: 'Milestone', render: (r) => r.stage ?? '—' },
    { key: 'amount', label: 'Amount', render: (r) => money(r.amount) },
    { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
    { key: 'actions', label: 'Action', render: (r) => canPostClaimOrStage && r.status !== 'Billed' ? <button type="button" className="approve-btn" onClick={() => claimStatusMut.mutate({ id: r._id, status: 'Billed' })}>Mark billed</button> : '—' },
  ], [canPostClaimOrStage, claimStatusMut]);

  function submitClaim(e) {
    e.preventDefault();
    addClaim.mutate({ ...claim, amount: Number(claim.amount) });
  }
  function editQuote(r) {
    setQuote({ project: r.id, quotedFee: r.quotedFee ?? r.scopedTotal ?? '', hospitality: !!r.hospitality });
    setTimeout(() => document.getElementById('quote-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
  }
  function updateQuote(e) {
    e.preventDefault();
    quoteMut.mutate({ id: quote.project, body: { quotedFee: Number(quote.quotedFee), quotedHospitality: quote.hospitality } });
  }
  const error = addClaim.error?.message ?? quoteMut.error?.message ?? claimStatusMut.error?.message;

  return (
    <div id="view-billing">
      <div className="page-head"><div className="page-title">Billing</div><div className="page-sub">{isAdmin ? 'Company-wide claims and collections, across all branches' : 'Company-wide claims and collections across all branches.'}</div></div>
      <KpiDropGrid cards={[
        { key: 'contract', label: 'Total contract value', value: (isDirector ? money : moneyCr)(totalContract), accent: 'blueprint', rows: contractDrop },
        { key: 'invoiced', label: 'Invoiced to date', value: (isDirector ? money : moneyCr)(overview.data?.invoiced), accent: 'copper', rows: invoicedDrop, empty: 'No claims' },
      ]} />
      <Tabs tabs={TABS} active={tab} onChange={setTab} />
      {error && <div className="login-error" role="alert" style={{ display: 'block' }}>{error}</div>}

      {tab === 'claims' && (isDirector ? <>
        <Panel title="Recent claims">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}><span>{claimRows.filter((x) => x.flagged).length > 0 ? `${claimRows.filter((x) => x.flagged).length} claim(s) flagged for review` : 'No claims flagged for review.'}</span><select className="filter-select" value={claimStatus} onChange={(e) => setClaimStatus(e.target.value)}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div>
          {claims.isLoading ? <EmptyState text="Loading claims…" /> : <DataTable columns={claimColumns} rows={claimRows} emptyText="No billing claims have been entered." />}
        </Panel>
      </> : <>
        <Panel title="Enter new billing details" sub="Log a claim submission by project, stage and amount"><form onSubmit={submitClaim} className="field-grid">
          <div className="form-row"><label className="form-label">Project *</label><select required className="filter-select" style={{ width: '100%' }} value={claim.project} onChange={(e) => setClaim({ ...claim, project: e.target.value })}><option value="">Select project</option>{(projects.data?.items ?? []).map((p) => <option key={p._id} value={p._id}>{p.name} ({p.jobNumber || p.code})</option>)}</select></div>
          <div className="form-row"><label className="form-label">Stage *</label><select required className="filter-select" style={{ width: '100%' }} value={claim.stage} onChange={(e) => setClaim({ ...claim, stage: e.target.value })}><option value="">Select stage</option>{STAGES_5.map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
          <div className="form-row"><label className="form-label">Service (for service-wise splits)</label><select className="filter-select" style={{ width: '100%' }} value={claim.service} onChange={(e) => setClaim({ ...claim, service: e.target.value })}><option value="">Select service</option>{SERVICES_10.map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
          <div className="form-row"><label className="form-label">Amount (₹) *</label><input required type="number" min="0" className="form-input" value={claim.amount} onChange={(e) => setClaim({ ...claim, amount: e.target.value })} /></div>
          <div className="form-row"><label className="form-label">Submission date</label><input type="date" className="form-input" value={claim.submissionDate} onChange={(e) => setClaim({ ...claim, submissionDate: e.target.value })} /></div>
          <button type="submit" className="btn-primary" disabled={addClaim.isPending}>{addClaim.isPending ? 'Saving…' : 'Submit billing entry'}</button>
        </form></Panel>
        <Panel title="Recent claims" sub="Across projects, most recent first">
          {claims.isLoading ? <EmptyState text="Loading claims…" /> : (
          <DataTable
            columns={[
              { key: 'project', label: 'Project', render: (r) => r.project?.name ?? '—' },
              { key: 'branch', label: 'Branch', render: (r) => r.project?.branch ?? '—' },
              { key: 'stage', label: 'Milestone', render: (r) => r.stage ?? '—' },
              { key: 'amount', label: 'Amount', render: (r) => money(r.amount) },
              { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{claimStatusLabel(r.status)}</StatusPill> },
              // 24 Dec 2026: a claim counts as billed on the finance reports once it is marked here.
              ...(canPostClaimOrStage ? [{ key: 'actions', label: 'Action', render: (r) => (r.status !== 'Billed' ? <button type="button" className="approve-btn" disabled={claimStatusMut.isPending} onClick={() => claimStatusMut.mutate({ id: r._id, status: 'Billed' })}>Mark billed</button> : '—') }] : []),
            ]}
            rows={recentClaims}
            emptyText="No billing claims have been entered."
          />
          )}
        </Panel>
        {canPostClaimOrStage && <PaymentReceivedPanel projects={projects.data?.items ?? []} services={SERVICES_10} stages={STAGES_5} />}
      </>)}

      {tab === 'stages' && <>
        <Panel title="Project status — stage-wise" sub="Live stage per project & service. A completed stage that hasn't been billed yet is flagged “Ready” and the Billing team is notified automatically.">
          <KpiDropGrid cards={[
            stageCard('billed', 'Billed', 'forest', 'Billed'),
            stageCard('ready', 'Ready for billing', 'teal', 'Ready for billing'),
            stageCard('pending', 'Pending (stage in progress)', 'amber', 'Pending'),
          ]} />
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
            <span className="form-label">Filter by billing status</span>
            <select className="filter-select" value={stageReadiness} onChange={(e) => setStageReadiness(e.target.value)}>
              <option value="">All</option>
              <option>Billed</option>
              <option>Ready for billing</option>
              <option>Pending</option>
            </select>
          </div>
          {stages.isLoading ? <EmptyState text="Loading…" /> : (
          <DataTable columns={[
            { key: 'project', label: 'Project', render: (r) => r.project?.name ?? projectName(r.project) },
            { key: 'service', label: 'Service' },
            { key: 'stage', label: 'Stage' },
            { key: 'plannedCompletion', label: 'Planned completion', render: (r) => fmtShortDate(r.plannedCompletion) },
            { key: 'currentStatus', label: 'Current status' },
            { key: 'delayDays', label: 'Delay', render: (r) => delayLabel(r) },
            { key: 'billingReadiness', label: 'Billing readiness', render: (r) => <StatusPill status={r.billingReadiness}>{readinessLabel(r)}</StatusPill> },
            { key: 'actions', label: 'Stage timeline', render: (r) => <Link to={`/projects/${r.project?._id ?? r.project}/stage-timeline`}>View timeline</Link> },
          ]} rows={stageFiltered} emptyText="No stage readiness records yet." />
          )}
        </Panel>
      </>}

      {tab === 'delays' && (isDirector ? (
      <Panel title="Service-wise delay tracker" sub="Any service running past its planned completion date — the concerned team is notified automatically, with reason where available"><DataTable columns={[
        { key: 'project', label: 'Project', render: (r) => r.project?.name ?? '—' },
        { key: 'service', label: 'Service / Department' }, { key: 'stage', label: 'Current stage' },
        { key: 'plannedCompletion', label: 'Planned completion', render: (r) => fmtShortDate(r.plannedCompletion) },
        { key: 'currentStatus', label: 'Actual / current status' }, { key: 'delayDays', label: 'Delay (days)', render: (r) => r.delayDays ?? 0 }, { key: 'reason', label: 'Reason', render: (r) => r.reason || 'Not recorded' },
      ]} rows={stageRows.filter((r) => (r.delayDays ?? 0) > 0)} emptyText="No delay records have been entered." /></Panel>
      ) : (
      <Panel title="Service-wise delay tracker" sub="Any service running past its planned completion date — the concerned team is notified automatically, with reason where available"><DataTable columns={[
        { key: 'project', label: 'Project', render: (r) => r.project?.name ?? '—' },
        { key: 'service', label: 'Service / Department' }, { key: 'stage', label: 'Current stage' },
        { key: 'plannedCompletion', label: 'Planned completion', render: (r) => fmtShortDate(r.plannedCompletion) },
        { key: 'currentStatus', label: 'Actual / current status' },
        { key: 'delayDays', label: 'Delay (days)', render: (r) => r.delayDays ?? 0 },
        { key: 'reason', label: 'Reason', render: (r) => r.reason || 'Not recorded' },
      ]} rows={stageRows.filter((r) => (r.delayDays ?? 0) > 0)} emptyText="No delay records have been entered." /></Panel>
      ))}

      {tab === 'quotes' && (isDirector ? <>
        {canWrite && <Panel title="Set / update quoted fee"><form id="quote-form" onSubmit={updateQuote} className="field-grid">
          <div className="form-row"><label className="form-label">Project *</label><select required className="filter-select" style={{ width: '100%' }} value={quote.project} onChange={(e) => setQuote({ ...quote, project: e.target.value })}><option value="">Select project</option>{quoteRows.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.jobNumber || p.code})</option>)}</select></div>
          <div className="form-row"><label className="form-label">Quoted fee (₹) *</label><input required type="number" min="0" className="form-input" value={quote.quotedFee} onChange={(e) => setQuote({ ...quote, quotedFee: e.target.value })} /></div>
          <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><input type="checkbox" checked={quote.hospitality} onChange={(e) => setQuote({ ...quote, hospitality: e.target.checked })} /> Hospitality arranged by client</label>
          <button className="btn-primary" type="submit" disabled={quoteMut.isPending}>Save quoted fee</button>
        </form></Panel>}
        <Panel title="Project quoted fee"><DataTable columns={[
          { key: 'name', label: 'Project', render: (r) => <><b>{r.name}</b><br/><span className="proj-code">{r.jobNumber || r.code}</span></> },
          { key: 'scope', label: 'Scope of work', render: (r) => r.scope?.map((s) => `${s.service}: ${s.scope || '—'}`).join(' · ') || '—' },
          { key: 'quotedFee', label: 'Quoted fee', render: (r) => money(r.quotedFee ?? r.scopedTotal) },
          { key: 'hospitality', label: 'Hospitality', render: (r) => r.hospitality ? 'Client-arranged' : '—' },
          { key: 'edit', label: '', render: (r) => canWrite ? <button type="button" className="approve-btn" onClick={() => editQuote(r)}>Edit</button> : null },
        ]} rows={quoteRows} emptyText="Create a project first to see quoted fees." /></Panel>
      </> : <>
        {/* 30 Dec 2026 (client PDF p14): the form is above the list. */}
        <Panel title="Set / update quoted fee"><form id="quote-form" onSubmit={updateQuote} className="field-grid">
          <div className="form-row"><label className="form-label">Project *</label><select required className="filter-select" style={{ width: '100%' }} value={quote.project} onChange={(e) => setQuote({ ...quote, project: e.target.value })}><option value="">--Select project--</option>{quoteRows.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.jobNumber || p.code})</option>)}</select></div>
          <div className="form-row"><label className="form-label">Quoted fee (₹) *</label><input required type="number" min="0" className="form-input" value={quote.quotedFee} onChange={(e) => setQuote({ ...quote, quotedFee: e.target.value })} /></div>
          <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><input type="checkbox" checked={quote.hospitality} onChange={(e) => setQuote({ ...quote, hospitality: e.target.checked })} /> Hospitality arranged by client</label>
          <button className="btn-primary" type="submit" disabled={quoteMut.isPending}>Save quoted fee</button>
        </form></Panel>
        <Panel title="Project quoted fee" sub="The contracted fee per project — read automatically by Finance's Project Cost & Performance tracker, so it only needs to be set here"><DataTable columns={[
          { key: 'name', label: 'Project', render: (r) => <><b>{r.name}</b><br/><span className="proj-code">{r.jobNumber || r.code}</span></> },
          { key: 'scope', label: 'Scope of work', render: (r) => r.scope?.map((s) => `${s.service}: ${s.scope || '—'}`).join(' · ') || '—' },
          { key: 'quotedFee', label: 'Quoted fee', render: (r) => money(r.quotedFee ?? r.scopedTotal) },
          { key: 'hospitality', label: 'Hospitality (client-arr.)', render: (r) => r.hospitality ? 'Client-arranged' : '—' },
          { key: 'edit', label: '', render: (r) => canWrite ? <button type="button" className="approve-btn" onClick={() => editQuote(r)}>Edit</button> : null },
        ]} rows={quoteRows} emptyText="Create a project first to see quoted fees." /></Panel>
      </>)}
    </div>
  );
}
