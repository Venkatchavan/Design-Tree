import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { qsHeadApi } from '../lib/qsHeadApi.js';
import { exportXlsx } from '../lib/exportXlsx.js';
import KpiCard from '../components/KpiCard.jsx';
import Panel from '../components/Panel.jsx';
import StatusPill from '../components/StatusPill.jsx';
import Tabs from '../components/Tabs.jsx';
import QsAuditPanel from '../components/qs/QsAuditPanel.jsx';
import QsPendingPanel from '../components/qs/QsPendingPanel.jsx';
import QsPerformancePanel from '../components/qs/QsPerformancePanel.jsx';
import QsProjectDialog from '../components/qs/QsProjectDialog.jsx';
import { PRIORITY_TONE, STATUS_TONE, fmt, statusLabel } from '../components/qs/qsUtil.js';
import ErrorLine from '../components/qs/ErrorLine.jsx';
import '../components/qs/QsHead.css';

// 15 Dec 2026: QS Head dashboard (structural quantity surveying / BOQ only).
// QS Head: every project and team. QS Team Lead: own team. QS Engineer: own projects.
const ACCENT = { total: 'blueprint', yetToAllocate: 'violet', inProgress: 'forest', pendingReview: 'amber', pendingApproval: 'amber', revisionRequired: 'rust', approved: 'forest', overdue: 'rust', completed: 'blueprint' };
const BLANK = { branch: '', project: '', tl: '', engineer: '', stage: '', status: '', from: '', to: '' };

export default function QsHeadDashboardPage({ bootstrap, viewKey = 'qs-head-dashboard' }) {
  const def = bootstrap?.views?.[viewKey];
  const [filters, setFilters] = useState(BLANK);
  const [card, setCard] = useState('');
  const [tab, setTab] = useState('projects');
  const [open, setOpen] = useState(null);
  const metaQ = useQuery({ queryKey: ['qs-head', 'meta'], queryFn: qsHeadApi.meta });
  const params = useMemo(() => ({ ...filters, ...(card ? { card } : {}) }), [filters, card]);
  const dashQ = useQuery({ queryKey: ['qs-head', 'dashboard', params], queryFn: () => qsHeadApi.dashboard(params), refetchInterval: 60000, placeholderData: (prev) => prev });
  const set = (k, v) => setFilters((f) => ({ ...f, [k]: v }));

  const dash = dashQ.data;
  const meta = metaQ.data && dash ? { ...metaQ.data, level: dash.level } : null;
  const opts = dash?.filters;
  const dirty = Object.values(filters).some(Boolean) || card;
  const sub = dash?.level === 'head'
    ? 'All branches and QS teams: allocate projects, track BOQ preparation and give the final approval.'
    : dash?.level === 'tl'
      ? 'The projects allocated to you and your team: review the engineers\' BOQs and forward them to the QS Head.'
      : dash?.level === 'engineer' ? 'Your assigned projects and tasks: prepare, verify and submit the BOQ.' : 'Read-only view of the QS projects.';

  const exportRows = () => exportXlsx((dash?.items ?? []).map((r) => ({
    Number: r.number, Project: r.project.name, 'Work order no.': r.workOrderNo, Branch: r.branch, Stage: r.stage, 'QS Team Lead': r.teamLead?.name ?? '',
    'QS Engineers': r.engineers.map((e) => e.name).join(', '), 'Target submission date': r.targetSubmissionDate ? r.targetSubmissionDate.slice(0, 10) : '',
    Priority: r.priority, Status: statusLabel(r.status), 'Latest BOQ': r.latestBoq ? `v${r.latestBoq.version} ${r.latestBoq.status}` : '', 'Completion %': r.completion.pct,
  })), 'qs-projects', { sheet: 'QS projects' });

  return (
    <div className="qsh">
      <div className="page-head">
        <div className="page-title">{def?.label ?? 'QS dashboard'}</div>
        <div className="page-sub">{sub}</div>
      </div>
      <ErrorLine error={metaQ.error || dashQ.error} />
      {!dash && !dashQ.error && <p role="status">Loading…</p>}
      {dash && meta && (
        <>
          <div className="qsh-cards" role="group" aria-label="Summary cards">
            {dash.cards.map((c) => (
              <KpiCard key={c.key} label={c.label} value={c.count} accent={ACCENT[c.key]} open={card === c.key}
                onClick={() => { setCard(card === c.key ? '' : c.key); setTab('projects'); }} />
            ))}
          </div>
          <div className="qsh-filters" role="search" aria-label="Filters">
            <select className="filter-select" aria-label="Branch" value={filters.branch} onChange={(e) => set('branch', e.target.value)}><option value="">All branches</option>{opts.branches.map((b) => <option key={b}>{b}</option>)}</select>
            <select className="filter-select" aria-label="Project" value={filters.project} onChange={(e) => set('project', e.target.value)}><option value="">All projects</option>{opts.projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
            <select className="filter-select" aria-label="Team Lead" value={filters.tl} onChange={(e) => set('tl', e.target.value)}><option value="">All Team Leads</option>{opts.tls.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
            <select className="filter-select" aria-label="Engineer" value={filters.engineer} onChange={(e) => set('engineer', e.target.value)}><option value="">All engineers</option>{opts.engineers.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
            <select className="filter-select" aria-label="Stage" value={filters.stage} onChange={(e) => set('stage', e.target.value)}><option value="">All stages</option>{opts.stages.map((s) => <option key={s}>{s}</option>)}</select>
            <select className="filter-select" aria-label="Status" value={filters.status} onChange={(e) => set('status', e.target.value)}><option value="">All statuses</option>{opts.statuses.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
            <input type="date" className="form-input qsh-date" aria-label="Target date from" value={filters.from} max={filters.to || undefined} onChange={(e) => set('from', e.target.value)} />
            <input type="date" className="form-input qsh-date" aria-label="Target date to" value={filters.to} min={filters.from || undefined} onChange={(e) => set('to', e.target.value)} />
            {dirty && <button type="button" className="approve-btn" onClick={() => { setFilters(BLANK); setCard(''); }}>Clear</button>}
          </div>
          <Tabs tabs={[{ key: 'projects', label: 'Projects' }, { key: 'pending', label: 'Pending & follow-ups' }, { key: 'performance', label: 'Team performance' }, { key: 'audit', label: 'Activity log' }]} active={tab} onChange={setTab} />
          {tab === 'projects' && (
            <Panel
              title={card ? dash.cards.find((c) => c.key === card)?.label : 'Projects'}
              sub={`${dash.items.length} project${dash.items.length === 1 ? '' : 's'}${card ? ' · click the card again to show all' : ''}`}
              actions={dash.items.length ? <button type="button" className="approve-btn" onClick={exportRows}>Export to Excel</button> : null}
            >
              {dash.items.length ? (
                <div className="qsh-scroll">
                  <table className="data fu-stack">
                    <thead><tr><th>Project</th><th>Branch</th><th>Stage</th><th>QS Team Lead</th><th>QS Engineers</th><th>Target date</th><th>Priority</th><th>Status</th><th>BOQ</th><th>Done</th><th /></tr></thead>
                    <tbody>
                      {dash.items.map((r) => (
                        <tr key={r._id} className="row-click" onClick={() => setOpen({ id: r._id })}>
                          <td data-label="Project">{r.project.name}<div className="qsh-sub">{r.number}{r.workOrderNo ? ` · WO ${r.workOrderNo}` : ''}</div></td>
                          <td data-label="Branch">{r.branch || '-'}</td>
                          <td data-label="Stage">{r.stage}</td>
                          <td data-label="QS Team Lead">{r.teamLead?.name || <span className="qsh-muted">Not allocated</span>}</td>
                          <td data-label="QS Engineers">{r.engineers.map((e) => e.name).join(', ') || '-'}</td>
                          <td data-label="Target date" className="qsh-num" style={r.overdue ? { color: 'var(--accent-8)', fontWeight: 600 } : undefined}>{fmt(r.targetSubmissionDate)}</td>
                          <td data-label="Priority"><StatusPill tone={PRIORITY_TONE[r.priority]}>{r.priority}</StatusPill></td>
                          <td data-label="Status"><StatusPill tone={STATUS_TONE[r.status]}>{statusLabel(r.status)}</StatusPill>{r.escalated ? <div className="qsh-sub">Escalated</div> : null}</td>
                          <td data-label="BOQ" className="qsh-num">{r.latestBoq ? `v${r.latestBoq.version}` : '-'}</td>
                          <td data-label="Done"><div className="qsh-bar" title={`${r.completion.pct}%`}><span style={{ width: `${r.completion.pct}%` }} /></div></td>
                          <td data-label="">{r.can.assign && <button type="button" className="approve-btn" onClick={(e) => { e.stopPropagation(); setOpen({ id: r._id, tab: 'allocation' }); }}>{r.teamLead ? 'Reassign' : 'Allocate'}</button>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="qsh-muted">{dashQ.isFetching ? 'Loading…' : dash.level === 'head' ? 'No projects match. Projects appear here once Structural allocates them to QS.' : 'No projects are allocated to you yet.'}</p>}
            </Panel>
          )}
          {tab === 'pending' && <Panel title="Pending & follow-ups" sub="What is waiting, with whom, and the follow-up log"><QsPendingPanel filters={filters} onOpen={(id, t) => setOpen({ id, tab: t })} /></Panel>}
          {tab === 'performance' && <Panel title="Team performance & monitoring" sub="Branch, Team Lead and engineer view of allocation, delivery and turnaround"><QsPerformancePanel filters={filters} /></Panel>}
          {tab === 'audit' && <Panel title="Activity log & approval audit trail" sub="Every allocation, BOQ submission, review, approval and escalation"><QsAuditPanel filters={filters} onOpen={(id, t) => setOpen({ id, tab: t })} /></Panel>}
          {open && <QsProjectDialog key={`${open.id}-${open.tab ?? ''}`} id={open.id} meta={meta} startTab={open.tab} onClose={() => setOpen(null)} />}
        </>
      )}
    </div>
  );
}
