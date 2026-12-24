// 24 Dec 2026: the "Finance team log" panel on the Finance dashboard (Finance Head and directors).
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { financeTeamApi } from '../../lib/financeTeamApi.js';
import { fmtDateTime, money } from '../../lib/financeTeamRules.js';
import Panel from '../Panel.jsx';
import StatusPill from '../StatusPill.jsx';
import Tabs from '../Tabs.jsx';
import { ErrorLine, TabLabel, Table } from './common.jsx';
import DecisionDialog from './DecisionDialog.jsx';
import './FinanceTeam.css';

const KIND = { po: 'po', trip: 'trips', claim: 'claims', client: 'client-claims' };
const TYPE_NAME = { trip: 'Travel', claim: 'Reimbursement', client: 'Client claim' };
const TYPES = [['', 'All types'], ['trip', 'Travel'], ['verify', 'Bills to verify'], ['claim', 'Reimbursement'], ['client', 'Client claim']];
const PAGE = 50;
const useLog = (tab) => useQuery({ queryKey: ['finance-team', 'log', tab], queryFn: () => financeTeamApi.log(tab), retry: false });

export default function FinanceTeamLog() {
  const navigate = useNavigate();
  const po = useLog('po');
  const bills = useLog('bills');
  const [tab, setTab] = useState('po');
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [review, setReview] = useState(null);
  const [problem, setProblem] = useState(null);
  const query = tab === 'po' ? po : bills;
  if (po.error?.status === 403) return null;

  const term = q.trim().toLowerCase();
  const rows = (query.data?.items ?? []).filter((r) => (!term || [r.reference, r.party, r.project].some((x) => String(x ?? '').toLowerCase().includes(term)))
    && (tab === 'po' || !type || (type === 'verify' ? r.billsToVerify : r.kind === type))
    && (!status || (status === 'pending' ? r.pendingApproval : !!r.late)));

  const act = async (r) => {
    if (!r.pendingApproval) return navigate(`/finance/${r.kind === 'po' ? 'purchase-orders' : 'travel-bills'}?open=${r.id}`);
    setProblem(null);
    try {
      const { items } = await financeTeamApi.list(KIND[r.kind]);
      const record = items.find((x) => x._id === r.id);
      if (record) setReview({ kind: KIND[r.kind], record });
    } catch (err) {
      setProblem(err);
    }
    return undefined;
  };

  const member = query.data?.member;
  const columns = [
    { key: 'updatedAt', label: 'Last updated', render: (r) => { const [date, time] = fmtDateTime(r.updatedAt).split(', '); return <><span className="ft-num">{date}</span><span className="ft-sub">{time}</span></>; } },
    ...(tab === 'bills' ? [{ key: 'kind', label: 'Type', render: (r) => TYPE_NAME[r.kind] }] : []),
    { key: 'reference', label: 'Reference', render: (r) => <div className="ft-ref">{r.reference}</div> },
    { key: 'party', label: tab === 'po' ? 'Vendor' : 'Employee / client' },
    { key: 'project', label: 'Project', render: (r) => r.project || '—' },
    { key: 'amount', label: 'Amount', render: (r) => <span className="ft-num">{money(r.amount)}</span> },
    { key: 'status', label: 'Status', render: (r) => <><StatusPill tone={r.tone}>{r.status}</StatusPill>{r.late && <span className="ft-sub ft-red ft-late-row">{r.late}</span>}</> },
    { key: 'latest', label: 'Latest entry', render: (r) => <div className="ft-entry">{r.latest.action}<span className="ft-sub">by {r.latest.byName || '—'}</span></div> },
    { key: 'action', label: '', render: (r) => <button type="button" className="approve-btn" aria-label={`${r.pendingApproval ? 'Review' : 'Open'} ${r.reference}`} onClick={() => act(r)}>{r.pendingApproval ? 'Review' : 'Open'}</button> },
  ];
  const select = (label, value, set, options) => (
    <select className="filter-select" aria-label={label} value={value} onChange={(e) => { set(e.target.value); setShown(PAGE); }}>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  );

  return (
    <Panel title="Finance team log" sub={`Everything recorded in the two team dashboards, latest first.${member?.name ? ` Handled by ${[member.name, member.designation].filter(Boolean).join(', ')}` : ''}`}>
      <div className="ft-tabs">
        <Tabs label="Finance team log" active={tab} onChange={(key) => { setTab(key); setShown(PAGE); }} tabs={[
          { key: 'po', label: <TabLabel label="Purchase Order Management" count={po.data?.items.length ?? 0} /> },
          { key: 'bills', label: <TabLabel label="Travel, Bills & Reimbursements" count={bills.data?.items.length ?? 0} /> },
        ]} />
      </div>
      <div className="ft-log-bar">
        <input type="search" data-no-expand className="form-input" aria-label="Search the log" placeholder="Search number, name or project" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} />
        {tab === 'bills' && select('Type', type, setType, TYPES)}
        {select('Status', status, setStatus, [['', 'Any status'], ['pending', 'Pending approval'], ['late', 'Overdue or late']])}
      </div>
      <ErrorLine error={query.error ?? problem} />
      {!query.data && !query.error && <p role="status">Loading…</p>}
      {query.data && <Table columns={columns} rows={rows.slice(0, shown).map((r) => ({ ...r, key: r.id }))} empty="Nothing recorded yet." />}
      {rows.length > shown && <button type="button" className="approve-btn" onClick={() => setShown(shown + PAGE)}>Show more ({rows.length - shown})</button>}
      {review && <DecisionDialog kind={review.kind} record={review.record} onClose={() => setReview(null)} />}
    </Panel>
  );
}
