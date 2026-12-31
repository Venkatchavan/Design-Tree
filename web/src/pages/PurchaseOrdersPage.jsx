// 24 Dec 2026: Purchase Order Management (Finance Operations Control Centre).
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { financeTeamApi } from '../lib/financeTeamApi.js';
import { PO_BUCKETS, PO_STATUS_FILTERS, filterPos, fmtDate, poCards, withPoState } from '../lib/financeTeamRules.js';
import ExcelImportDialog from '../components/ExcelImportDialog.jsx';
import Tabs from '../components/Tabs.jsx';
import AccessDialog from '../components/financeteam/AccessDialog.jsx';
import { Cards, ErrorLine, TabLabel } from '../components/financeteam/common.jsx';
import DecisionDialog from '../components/financeteam/DecisionDialog.jsx';
import PoForm from '../components/financeteam/PoForm.jsx';
import { PoActivity, PoRegister, PoSummary } from '../components/financeteam/PoViews.jsx';
import { PO_TYPES } from '../components/financeteam/importFields.js';
import Toolbar from '../components/financeteam/Toolbar.jsx';
import { poSheets, poTabTables } from '../components/financeteam/sheets.js';
import { useAction, useMeta, useRecords, useRefresh } from '../components/financeteam/util.js';
import '../components/financeteam/FinanceTeam.css';

const BLANK = { q: '', from: '', to: '', project: '', vendor: '', requestedBy: '', status: '' };
const HEADINGS = {
  all: ['All purchase orders', 'Every PO with its vendor, value, dates and status.'],
  pending: ['Pending approval', 'Purchase orders waiting for a decision.'],
  overdue: ['Overdue', 'Past the due date and not completed.'],
  completed: ['Completed', 'Work or delivery done, or payment closed.'],
  open: ['Approved, open', 'Approved and not yet completed.'],
  awaiting: ['Awaiting payment', 'Approved, and the vendor payment is pending or raised.'],
};
const CARD_TAB = { all: ['all', ''], pending: ['pending', ''], open: ['all', 'open'], overdue: ['overdue', ''], awaiting: ['all', 'awaiting'], completed: ['completed', ''] };
const distinct = (list, key) => [...new Set(list.map((x) => x[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const can = (perms) => [perms.edit && 'create and edit POs', perms.pay && 'record vendor payments', perms.approve && 'approve or reject', perms.download && 'download reports'].filter(Boolean).join(', ');

// 29 Dec 2026: the Finance Head's page shows no member name, no Access & Permissions and no entry buttons.
function Dashboard({ meta, head }) {
  const perms = meta.access.po;
  const query = useRecords('po');
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState(BLANK);
  const [tab, setTab] = useState('summary');
  const [narrow, setNarrow] = useState('');
  const [form, setForm] = useState(null);
  const [review, setReview] = useState(null);
  const [access, setAccess] = useState(false);
  const [importing, setImporting] = useState(false);
  const { error, run } = useAction();
  const refresh = useRefresh();

  const all = withPoState(query.data?.items ?? [], meta.today, meta.config.limits);
  const list = filterPos(all, filters);
  const bucket = tab === 'all' ? narrow || 'all' : tab;
  const shown = PO_BUCKETS[bucket] ? list.filter(PO_BUCKETS[bucket]) : list;

  // ?open=<id> comes from a notification or the Finance team log.
  const linked = all.find((p) => p._id === params.get('open'));
  const open = form ?? (linked && !review ? { record: linked } : null);
  const close = () => {
    setForm(null);
    setReview(null);
    if (params.has('open')) setParams({}, { replace: true });
  };
  const onOpen = (record) => setForm({ record });
  const onReview = (record) => { setForm(null); setReview(record); };
  const onComplete = (p) => {
    if (window.confirm(`Mark ${p.number} as completed today?`)) run(() => financeTeamApi.complete(p._id, { __v: p.__v }));
  };
  const pickTab = (key) => { setNarrow(''); setTab(key); };
  const count = (key) => list.filter(PO_BUCKETS[key]).length;
  const report = () => ({
    name: `purchase-orders-${meta.today}`, sheets: poSheets(list), tables: poTabTables(bucket === 'all' ? tab : bucket, list, shown),
  });
  const rowProps = { perms, onOpen, onReview, onComplete };

  return (
    <>
      <div className="ft-head">
        <div>
          {!head && <h2>{meta.config.po.name || 'No member chosen'}</h2>}
          <p className="ft-muted">
            {head ? 'You can approve, record payments and download.'
              : !meta.access.log ? `You can ${can(perms) || 'view'}.${perms.approve ? '' : ' Approvals go to the Finance Head.'}`
                : `${meta.config.po.designation || 'Purchase order member'}${meta.config.po.active ? '' : ' · dashboard switched off'}. You can ${perms.approve ? 'approve, record payments and download' : 'view and download'}.`}
          </p>
        </div>
        <div className="ft-buttons">
          {meta.access.manage && !head && <button type="button" className="approve-btn" onClick={() => setAccess(true)}>Access &amp; Permissions</button>}
          {perms.edit && <button type="button" className="btn-primary" onClick={() => setForm({ record: null })}>+ Purchase order</button>}
        </div>
      </div>
      <Toolbar area="po" filters={filters} dirty={Object.values(filters).some(Boolean)} canDownload={perms.download} report={report} onImport={perms.import ? () => setImporting(true) : undefined}
        onChange={(k, v) => setFilters((f) => ({ ...f, [k]: v }))} onClear={() => setFilters(BLANK)} searchHint="PO number, vendor, project…"
        summary={`${list.length} of ${all.length} purchase orders`}
        selects={[
          ['project', 'Project', 'All projects', distinct(all, 'projectName')],
          ['vendor', 'Vendor', 'All vendors', distinct(all, 'vendorName')],
          ['requestedBy', 'Requested by', 'Anyone', distinct(all, 'requestedByName')],
          ['status', 'Status', 'Any status', PO_STATUS_FILTERS],
        ]} />
      <Cards cards={poCards(list)} onPick={(key) => { const [t, n] = CARD_TAB[key]; setTab(t); setNarrow(n); }} />
      <div className="ft-tabs">
        <Tabs label="Purchase orders" active={tab} onChange={pickTab} tabs={[
          { key: 'summary', label: 'Summary' },
          { key: 'all', label: <TabLabel label="All POs" count={list.length} /> },
          { key: 'pending', label: <TabLabel label="Pending approval" count={count('pending')} /> },
          { key: 'overdue', label: <TabLabel label="Overdue" count={count('overdue')} /> },
          { key: 'completed', label: <TabLabel label="Completed" count={count('completed')} /> },
          { key: 'log', label: 'Activity log' },
        ]} />
      </div>
      <ErrorLine error={query.error ?? error} />
      {!query.data && !query.error && <p role="status">Loading…</p>}
      {query.data && (
        <div className="ft-print">
          <div className="ft-print-head">
            <h2>Purchase Order Management</h2>
            <p>Printed {fmtDate(meta.today)} · {list.length} of {all.length} purchase orders{Object.values(filters).some(Boolean) ? ' (filtered)' : ''}</p>
          </div>
          {tab === 'summary' && <PoSummary list={list} perms={perms} onOpen={onOpen} onReview={onReview} />}
          {HEADINGS[bucket] && tab !== 'summary' && tab !== 'log' && (
            <PoRegister title={HEADINGS[bucket][0]} sub={HEADINGS[bucket][1]} rows={shown} empty="No purchase orders here." {...rowProps} />
          )}
          {tab === 'log' && <PoActivity list={list} />}
        </div>
      )}
      {open && (
        <PoForm key={open.record?._id ?? 'new'} record={open.record} perms={perms} meta={meta} vendors={meta.vendors}
          nextNumber={query.data?.nextNumber} onClose={close} onReview={onReview} />
      )}
      {review && <DecisionDialog kind="po" record={review} onClose={close} />}
      {access && <AccessDialog onClose={() => setAccess(false)} />}
      {importing && <ExcelImportDialog title="Import purchase orders" types={PO_TYPES} send={financeTeamApi.importRows} onClose={() => setImporting(false)} onImported={refresh} />}
    </>
  );
}

export default function PurchaseOrdersPage({ bootstrap }) {
  const meta = useMeta();
  return (
    <div className="ft-page">
      <div className="page-head">
        <div className="page-title">{bootstrap?.views?.['finance-po']?.label ?? 'Purchase Order Management'}</div>
        <div className="page-sub">Raise, track and close purchase orders</div>
      </div>
      <ErrorLine error={meta.error} />
      {!meta.data && !meta.error && <p role="status">Loading…</p>}
      {meta.data && !meta.data.access.po && <p role="alert">You do not have access to purchase orders.</p>}
      {meta.data?.access.po && <Dashboard meta={meta.data} head={bootstrap?.role?.key === 'finance'} />}
    </div>
  );
}
