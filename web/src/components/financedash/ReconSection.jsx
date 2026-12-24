// Data Reconciliation (section 12): control totals, exceptions, records by source, adjustments with Revert.
import { useMemo, useState } from 'react';
import Modal from '../Modal.jsx';
import { exceptions, reconcile } from '../../lib/financeCalc.js';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFin, useFinMutation } from './finContext.js';
import FinTable from './FinTable.jsx';
import { auditText, useAudit } from './auditData.js';
import { Empty, ErrorText, Field, GoTo } from './FinBits.jsx';
import { dateTimeText, groupRows, monthText, sumBy } from './finFormat.js';

const EXCEPTION_INFO = {
  'duplicate-invoice': ['Duplicate invoice line', 'revenue', 'invoices'],
  'sales-not-number': ['Sales Amount not a number', 'revenue', 'invoices'],
  'no-split-rule': ['No split rule matched', 'revenue', 'invoices'],
  reco: ['RECO not zero', 'revenue', 'invoices'],
  'job-not-found': ['JOB not in project list', 'revenue', 'invoices'],
  'team-not-in-dtmis': ['Team name not in DT-MIS', 'revenue', 'teamfee'],
  'no-team-named': ['No team named for a fee', 'revenue', 'invoices'],
  'expense-unallocated': ['Expense with no team cost to carry it', 'opex', 'entries'],
  'no-monthly-cost': ['Employee without monthly cost', 'manpower', 'employees'],
  'order-without-hours': ['Order item with no team hours', 'revenue', 'orders'],
  'billed-over-order': ['Billed more than the order item', 'revenue', 'orders'],
  'stage-not-invoiced': ['Stage due but not invoiced', 'revenue', 'pending'],
  'hours-without-order': ['Hours on a project with no order', 'manpower', 'allocations'],
  'travel-not-settled': ['Travel booking not settled', 'travel', 'bookings'],
  'travel-variance': ['Actual vs booking over 25%', 'travel', 'bookings'],
  'duplicate-travel': ['Possible duplicate travel', 'travel', 'bookings'],
  'duplicate-expense': ['Possible duplicate expense', 'opex', 'entries'],
};

function Controls() {
  const { data, lines, fy } = useFin();
  const result = useMemo(() => reconcile(data, lines), [data, lines]);
  return (
    <>
      <p className={result.ok ? 'fin-note' : 'fin-warn'} role="status">
        {result.ok ? 'Control totals are reconciled' : 'Some control totals do not match'} for the whole of {fy}. The filters do not apply here.
      </p>
      <FinTable
        title="Control totals"
        subtitle={`Financial year ${fy}`}
        search={false}
        totals={false}
        rows={result.checks}
        columns={[
          { key: 'label', label: 'Check', wrap: true },
          { key: 'source', label: 'Source total', type: 'money' },
          { key: 'allocated', label: 'In the report', type: 'money' },
          { key: 'difference', label: 'Difference', type: 'money' },
          { key: 'status', label: 'Status', render: (c) => <span className={`status-pill ${c.status === 'Reconciled' ? 'forest' : 'amber'}`}>{c.status}</span> },
        ]}
      />
      <FinTable
        title="RECO explained line by line"
        subtitle={`Financial year ${fy}`}
        rows={result.reco.map((r) => ({ ...r, key: r.invoice }))}
        empty={<Empty title="RECO is zero on every invoice line">Every Sales Amount is fully split to the teams.</Empty>}
        columns={[
          { key: 'invoiceNo', label: 'Invoice no.' },
          { key: 'service', label: 'Service' },
          { key: 'salesAmount', label: 'Sales amount', type: 'money' },
          { key: 'total', label: 'Total billed', type: 'money' },
          { key: 'reco', label: 'RECO', type: 'money' },
          { key: 'why', label: 'Why', wrap: true },
        ]}
      />
    </>
  );
}

function Exceptions() {
  const { data, lines, fy } = useFin();
  const rows = useMemo(() => exceptions(data, lines).map((x, i) => {
    const [kind, section, tab] = EXCEPTION_INFO[x.code] ?? [x.code, 'recon', 'exceptions'];
    return { ...x, key: i, kind, section, tab, text: String(x.message).replace(/\b\d{4}-(0[1-9]|1[0-2])\b(?!-)/g, (m) => monthText(m)) };
  }), [data, lines]);
  return (
    <FinTable
      title="Exceptions"
      subtitle={`Financial year ${fy}`}
      totals={false}
      rows={rows}
      empty={<Empty title="No exceptions">All checks of section 12.2 pass for this financial year.</Empty>}
      columns={[
        { key: 'kind', label: 'Check' },
        { key: 'text', label: 'What was found', wrap: true },
        { key: 'open', label: 'Where to fix it', value: () => '', render: (x) => <GoTo section={x.section} tab={x.tab} className="fin-link">Open</GoTo> },
      ]}
    />
  );
}

function Sources() {
  const { data, fy, subtitle } = useFin();
  const by = (list, kind, amount) => [...groupRows(list ?? [], (x) => x.source ?? 'dtmis')].map(([source, rows]) => ({
    key: `${kind}|${source}`,
    kind,
    source: { dtmis: 'DT-MIS', upload: 'Excel upload', manual: 'Manual', ledger: 'Accounts ledger', salesforce: 'Salesforce' }[source] ?? source,
    records: rows.length,
    excluded: rows.filter((r) => r.excluded).length,
    amount: amount ? sumBy(rows.filter((r) => !r.excluded), amount) : null,
  }));
  const rows = [
    ...by(data.invoices, 'Invoice lines', 'salesAmount'),
    ...by(data.orders, 'Order items', 'fee'),
    ...by(data.travel, 'Travel bookings', (t) => t.actual ?? t.booking),
    ...by((data.expenses ?? []).filter((x) => x.kind === 'opex'), 'Operating expenses', 'amount'),
    ...by((data.expenses ?? []).filter((x) => x.kind === 'overhead'), 'Other overheads', 'amount'),
    ...by(data.employees?.map((e) => ({ ...e, source: 'dtmis' })), 'Employees'),
    ...by(data.allocations?.map((e) => ({ ...e, source: 'dtmis' })), 'Hour allocations'),
  ];
  return (
    <FinTable
      title="Records by source"
      subtitle={`Financial year ${fy} · ${subtitle}`}
      rows={rows}
      empty={<Empty title="No records yet" />}
      columns={[{ key: 'kind', label: 'Records' }, { key: 'source', label: 'Source' }, { key: 'records', label: 'Count', type: 'num' }, { key: 'excluded', label: 'Excluded', type: 'num' }, { key: 'amount', label: 'Amount', type: 'money', total: false }]}
    />
  );
}

function RevertDialog({ item, onClose }) {
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const revert = useFinMutation((why) => financeDashApi.revert(item.id, { reason: why }), { done: 'Original value restored', onSuccess: onClose });
  return (
    <Modal title={`Revert: ${item.record}`} onClose={onClose}>
      <form
        className="fin-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!reason.trim()) return setProblem('Write the reason for restoring the original value.');
          setProblem('');
          return revert.mutate(reason.trim());
        }}
      >
        <p className="fin-note">This switches off the change “{item.change}” and restores the source value.</p>
        <Field label="Reason (required)"><textarea className="form-input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {problem && <p className="fin-error" role="alert">{problem}</p>}
        <ErrorText error={revert.error} />
        <div className="fin-row end">
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={revert.isPending}>Revert</button>
        </div>
      </form>
    </Modal>
  );
}

// A readable name for the record an adjustment belongs to.
function recordName(a, data, names) {
  const find = (list) => (list ?? []).find((x) => String(x.id) === a.recordId);
  if (a.recordType === 'invoice') { const v = find(data.invoices); return v ? `Invoice ${v.invoiceNo} ${v.service}` : 'Invoice line'; }
  if (a.recordType === 'employee') return `Employee ${names.person(a.recordId)}`;
  if (a.recordType === 'travel') { const t = find(data.travel); return t ? `Travel ${names.person(t.employee)} ${t.date}` : 'Travel booking'; }
  if (a.recordType === 'expense') { const x = find(data.expenses); return x ? `${x.category} ${monthText(x.month)}` : 'Expense entry'; }
  if (a.recordType === 'order') { const o = find(data.orders); return o ? `Order ${o.orderNo || o.workOrderNo} ${o.service}` : 'Order item'; }
  const [employee, project, , month] = a.recordId.split('|');
  return `Hours of ${names.person(employee)} on ${names.project(project)}, ${monthText(month)}`;
}

function Adjustments() {
  const { data, names, canEdit, fy } = useFin();
  const audit = useAudit();
  const [reverting, setReverting] = useState(null);
  if (audit.isLoading) return <p role="status" className="fin-note">Loading the adjustments…</p>;
  if (audit.error) return <ErrorText error={audit.error} />;
  const rows = (audit.data?.adjustments ?? []).map((a) => ({
    ...a,
    key: a.id,
    record: recordName(a, data, names),
    previous: auditText(a.before),
    change: auditText(a.changes),
    when: dateTimeText(a.at),
  }));
  return (
    <>
      <FinTable
        title="Manual adjustments in force"
        subtitle={`All years, shown from ${fy}`}
        totals={false}
        rows={rows}
        empty={<Empty title="No adjustments">Every change to a fetched value is listed here and can be reverted.</Empty>}
        columns={[
          { key: 'when', label: 'Date and time' },
          { key: 'by', label: 'User' },
          { key: 'record', label: 'Record', wrap: true },
          { key: 'previous', label: 'Source value', wrap: true },
          { key: 'change', label: 'Changed to', wrap: true },
          { key: 'reason', label: 'Reason', wrap: true },
          ...(canEdit ? [{ key: 'act', label: 'Undo', value: () => '', render: (a) => <button type="button" className="approve-btn" onClick={() => setReverting(a)}>Revert</button> }] : []),
        ]}
      />
      {reverting && <RevertDialog item={reverting} onClose={() => setReverting(null)} />}
    </>
  );
}

export default function ReconSection({ tab }) {
  if (tab === 'exceptions') return <Exceptions />;
  if (tab === 'sources') return <Sources />;
  if (tab === 'adjustments') return <Adjustments />;
  return <Controls />;
}
