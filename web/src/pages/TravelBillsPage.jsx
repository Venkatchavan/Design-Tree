// 24 Dec 2026: Travel Expenses, Bills & Reimbursements (Bills Payable dashboard).
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { financeTeamApi } from '../lib/financeTeamApi.js';
import { BILL_STATUS_FILTERS, DEPARTMENTS, billCards, billsView, filterBills, fmtDate, payables, plural } from '../lib/financeTeamRules.js';
import ExcelImportDialog from '../components/ExcelImportDialog.jsx';
import Tabs from '../components/Tabs.jsx';
import AccessDialog from '../components/financeteam/AccessDialog.jsx';
import { BillActivity, BillSummary, ClaimsTab, ClientTab, ListTab, TransactionsTab, TravelTab, VerifyTab } from '../components/financeteam/BillViews.jsx';
import ClaimForm from '../components/financeteam/ClaimForm.jsx';
import ClientClaimForm from '../components/financeteam/ClientClaimForm.jsx';
import { Cards, ErrorLine, TabLabel } from '../components/financeteam/common.jsx';
import DecisionDialog from '../components/financeteam/DecisionDialog.jsx';
import Toolbar from '../components/financeteam/Toolbar.jsx';
import TripForm from '../components/financeteam/TripForm.jsx';
import VerifyDialog from '../components/financeteam/VerifyDialog.jsx';
import { BILL_TYPES } from '../components/financeteam/importFields.js';
import { billSheets, billTabTables, verifyRows } from '../components/financeteam/sheets.js';
import { useMeta, useRecords, useRefresh } from '../components/financeteam/util.js';
import '../components/financeteam/FinanceTeam.css';

const BLANK = { q: '', from: '', to: '', employee: '', project: '', department: '', status: '' };
const KIND = { trip: 'trips', claim: 'claims', client: 'client-claims' };
const CARD_TAB = { travel: 'travel', verify: 'verify', claims: 'claims', pending: 'list', topay: 'list', overdue: 'list' };
const LIST_NAME = { pending: 'Pending approval', topay: 'Approved, to be paid', overdue: 'Overdue payments' };
const can = (perms) => [perms.edit && 'create and edit trips and claims', perms.verify && 'verify bills', perms.pay && 'record payments', perms.approve && 'approve or reject', perms.download && 'download reports'].filter(Boolean).join(', ');

// 29 Dec 2026: the Finance Head's page shows no member name, no Access & Permissions and no entry buttons.
function Dashboard({ meta, head }) {
  const perms = meta.access.bills;
  const trips = useRecords('trips');
  const claims = useRecords('claims');
  const clientClaims = useRecords('client-claims');
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState(BLANK);
  const [tab, setTab] = useState('summary');
  const [listKey, setListKey] = useState('pending');
  const [showVerified, setShowVerified] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [access, setAccess] = useState(false);
  const [importing, setImporting] = useState(false);
  const refresh = useRefresh();

  const loaded = !!(trips.data && claims.data && clientClaims.data);
  const data = { trips: trips.data?.items ?? [], claims: claims.data?.items ?? [], clientClaims: clientClaims.data?.items ?? [] };
  const all = billsView(data, meta.today, meta.config.limits);
  const view = filterBills(all, filters);
  const listed = payables(view)[listKey];

  // ?open=<id> comes from a notification or the Finance team log.
  const openId = params.get('open');
  const linked = loaded && openId
    ? [['trip', data.trips], ['claim', data.claims], ['client', data.clientClaims]]
      .flatMap(([kind, rows]) => rows.filter((r) => r._id === openId).map((record) => ({ type: kind, record })))[0]
    : null;
  const shown = dialog ?? linked ?? null;
  const close = () => {
    setDialog(null);
    if (openId) setParams({}, { replace: true });
  };
  // Dialogs get the saved record, without the figures added for the screen.
  const raw = (kind, rec) => data[{ trip: 'trips', claim: 'claims', client: 'clientClaims' }[kind]].find((x) => x._id === rec._id);
  const onOpen = (kind, rec) => setDialog({ type: kind, record: raw(kind, rec) });
  const onReview = (kind, rec) => setDialog({ type: 'review', kind, record: raw(kind, rec) });
  const onVerify = (rec) => setDialog({ type: 'verify', record: raw('trip', rec) });
  const add = (type, label) => (perms.edit ? <button type="button" className="btn-primary ft-noprint" onClick={() => setDialog({ type, record: null })}>{label}</button> : null);

  const report = () => ({
    name: `travel-bills-${meta.today}`, sheets: billSheets(view), tables: billTabTables(tab, view, { showVerified, listed, listName: LIST_NAME[listKey] }),
  });
  const distinct = (key) => [...new Set([...all.trips, ...all.claims, ...all.clientClaims].map((x) => x[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const summary = `${plural(view.trips.length, 'trip')} · ${plural(view.claims.length, 'reimbursement claim')} · ${plural(view.clientClaims.length, 'client claim')}`;
  const rowProps = { view, perms, onOpen, onReview };
  const common = { perms, meta, data, onClose: close };
  const review = (kind) => (rec) => setDialog({ type: 'review', kind, record: rec });

  return (
    <>
      <div className="ft-head">
        <div>
          {!head && <h2>{meta.config.bills.name || 'No member chosen'}</h2>}
          <p className="ft-muted">
            {head ? 'You can verify bills, approve, record payments and download.'
              : !meta.access.log ? `You can ${can(perms) || 'view'}.${perms.approve ? '' : ' Approvals go to the Finance Head.'}`
                : `${meta.config.bills.designation || 'Bills member'}${meta.config.bills.active ? '' : ' · dashboard switched off'}. You can ${perms.approve ? 'approve, record payments and download' : 'view and download'}.`}
          </p>
        </div>
        <div className="ft-buttons">
          {meta.access.manage && !head && <button type="button" className="approve-btn" onClick={() => setAccess(true)}>Access &amp; Permissions</button>}
          {add('trip', '+ Travel advance')}
          {add('claim', '+ Reimbursement')}
          {add('client', '+ Client claim')}
        </div>
      </div>
      <Toolbar area="bills" filters={filters} dirty={Object.values(filters).some(Boolean)} canDownload={perms.download} report={report} onImport={perms.import ? () => setImporting(true) : undefined}
        onChange={(k, v) => setFilters((f) => ({ ...f, [k]: v }))} onClear={() => setFilters(BLANK)} searchHint="Employee, claim number, project…" summary={summary}
        selects={[
          ['employee', 'Employee', 'All employees', distinct('employeeName')],
          ['project', 'Project', 'All projects', distinct('projectName')],
          ['department', 'Department', 'All departments', DEPARTMENTS],
          ['status', 'Status', 'Any status', BILL_STATUS_FILTERS],
        ]} />
      <Cards cards={billCards(view)} onPick={(key) => { setListKey(LIST_NAME[key] ? key : 'pending'); setTab(CARD_TAB[key]); }} />
      <div className="ft-tabs">
        <Tabs label="Travel, bills and reimbursements" active={tab} onChange={setTab} tabs={[
          { key: 'summary', label: 'Summary' },
          { key: 'travel', label: <TabLabel label="Travel Expenses" count={view.trips.length} /> },
          { key: 'verify', label: <TabLabel label="Bills Pending Verification" count={verifyRows(view, false).length} /> },
          { key: 'claims', label: <TabLabel label="Reimbursements" count={view.claims.length} /> },
          { key: 'client', label: <TabLabel label="Client Claims" count={view.clientClaims.length} /> },
          { key: 'transactions', label: 'Transactions' },
          { key: 'log', label: 'Activity log' },
        ]} />
      </div>
      <ErrorLine error={trips.error ?? claims.error ?? clientClaims.error} />
      {!loaded && <p role="status">Loading…</p>}
      {loaded && (
        <div className="ft-print">
          <div className="ft-print-head">
            <h2>Travel Expenses, Bills &amp; Reimbursements</h2>
            <p>Printed {fmtDate(meta.today)} · {summary}{Object.values(filters).some(Boolean) ? ' (filtered)' : ''}</p>
          </div>
          {tab === 'summary' && <BillSummary {...rowProps} onVerify={onVerify} />}
          {tab === 'travel' && <TravelTab {...rowProps} addButton={add('trip', '+ New trip')} />}
          {tab === 'verify' && <VerifyTab {...rowProps} limit={meta.config.limits.billVerifyDays} showVerified={showVerified} onShowVerified={setShowVerified} onVerify={onVerify} />}
          {tab === 'claims' && <ClaimsTab {...rowProps} addButton={add('claim', '+ New claim')} />}
          {tab === 'client' && <ClientTab {...rowProps} addButton={add('client', '+ New client claim')} />}
          {tab === 'transactions' && <TransactionsTab view={view} />}
          {tab === 'log' && <BillActivity view={view} />}
          {tab === 'list' && <ListTab title={LIST_NAME[listKey]} rows={listed} perms={perms} onOpen={onOpen} onReview={onReview} onBack={() => setTab('summary')} />}
        </div>
      )}
      {shown?.type === 'trip' && <TripForm key={shown.record?._id ?? 'new'} record={shown.record} {...common} onReview={review('trip')} onVerify={(rec) => setDialog({ type: 'verify', record: rec })} />}
      {shown?.type === 'claim' && <ClaimForm key={shown.record?._id ?? 'new'} record={shown.record} nextNumber={claims.data?.nextNumber} {...common} onReview={review('claim')} />}
      {shown?.type === 'client' && <ClientClaimForm key={shown.record?._id ?? 'new'} record={shown.record} {...common} onReview={review('client')} />}
      {shown?.type === 'verify' && <VerifyDialog trip={shown.record} meta={meta} onClose={close} />}
      {shown?.type === 'review' && <DecisionDialog kind={KIND[shown.kind]} record={shown.record} onClose={close} />}
      {access && <AccessDialog onClose={() => setAccess(false)} />}
      {importing && <ExcelImportDialog title="Import travel, bills and reimbursements" types={BILL_TYPES} send={financeTeamApi.importRows} onClose={() => setImporting(false)} onImported={refresh} />}
    </>
  );
}

export default function TravelBillsPage({ bootstrap }) {
  const meta = useMeta();
  return (
    <div className="ft-page">
      <div className="page-head">
        <div className="page-title">Travel Expenses, Bills &amp; Reimbursements</div>
        <div className="page-sub">Employee travel, bill verification and reimbursement claims</div>
      </div>
      <ErrorLine error={meta.error} />
      {!meta.data && !meta.error && <p role="status">Loading…</p>}
      {meta.data && !meta.data.access.bills && <p role="alert">You do not have access to travel, bills and claims.</p>}
      {meta.data?.access.bills && <Dashboard meta={meta.data} head={bootstrap?.role?.key === 'finance'} />}
    </div>
  );
}
