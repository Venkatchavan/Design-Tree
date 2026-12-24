import { useState } from 'react';
import {
  activityRows, billNeedsAction, billTransactions, expensesBy, fmtDate, money, plural, recordRef, tripRef,
} from '../../lib/financeTeamRules.js';
import { ActivityTable, Bars, Docs, NeedsAction, Pill, Table } from './common.jsx';
import { Check } from './fields.jsx';
import { verifyRows } from './sheets.js';

const num = (value) => <span className="ft-num">{money(value)}</span>;
const person = (r) => <><span className="ft-strong">{r.employeeName}</span><span className="ft-sub ft-num">{r.empId}</span></>;
const button = (label, onClick, name, primary) => (
  <button type="button" className={`${primary ? 'btn-primary' : 'approve-btn'} ft-noprint`} aria-label={`${label} ${name}`} onClick={onClick}>{label}</button>
);
function Section({ title, sub, action, children }) {
  return (
    <>
      <div className="ft-section"><div><h3>{title}</h3><p className="ft-muted">{sub}</p></div>{action}</div>
      {children}
    </>
  );
}

export function BillSummary({ view, perms, onOpen, onReview, onVerify }) {
  const items = billNeedsAction(view).map((x, i) => ({
    ...x, key: `${x.kind}-${x.rec._id}-${i}`,
    action: x.action === 'Verify' && !perms.verify ? 'Open' : x.action === 'Open' && perms.approve && x.rec.v.pendingApproval ? 'Review' : x.action,
    detail: x.kind === 'trip'
      ? [x.rec.employeeName, x.rec.location, x.rec.projectName, x.action === 'Verify' && `${x.rec.v.check.done} of ${x.rec.v.check.total} checks done`].filter(Boolean).join(' · ')
      : [recordRef(x.kind, x.rec), x.rec.employeeName, x.rec.projectName].filter(Boolean).join(' · '),
  }));
  const act = (x) => (x.action === 'Verify' ? onVerify(x.rec) : x.action === 'Review' ? onReview(x.kind, x.rec) : onOpen(x.kind, x.rec));
  return (
    <div className="ft-two-col">
      <NeedsAction items={items} onAct={act} />
      <div>
        <Bars title="Expenses by employee" rows={expensesBy(view, 'employeeName')} />
        <Bars title="Expenses by project" rows={expensesBy(view, 'projectName')} />
      </div>
    </div>
  );
}

export function TravelTab({ view, perms, onOpen, onReview, addButton }) {
  const columns = [
    { key: 'employee', label: 'Employee', render: (t) => <span className={t.v.daysOverdue ? 'ft-late-row' : undefined}>{person(t)}</span> },
    { key: 'project', label: 'Project', render: (t) => <>{t.projectName || '—'}<span className="ft-sub">{t.client}</span></> },
    {
      key: 'trip', label: 'Trip', render: (t) => (
        <div className="ft-wrap">
          {[t.location, t.purpose].filter(Boolean).join(' · ') || 'Trip'}
          <span className="ft-sub">{[fmtDate(t.travelFrom), fmtDate(t.travelTo)].filter(Boolean).join(' to ')}</span>
        </div>
      ),
    },
    { key: 'bookings', label: 'Bookings', render: (t) => <>{num(t.v.bookings)}<span className="ft-sub">{[t.mode, t.bookingRef].filter(Boolean).join(' · ')}</span><span className="ft-sub">{t.hotel}</span></> },
    { key: 'other', label: 'Other expenses', render: (t) => num(t.v.other) },
    { key: 'total', label: 'Total claimed', render: (t) => <>{num(t.v.total)}{t.v.covered > 0 && <span className="ft-sub">{money(t.v.covered)} client-covered</span>}</> },
    { key: 'advance', label: 'Advance', render: (t) => num(t.advance) },
    {
      key: 'balance', label: 'Balance', render: (t) => {
        if (t.v.linked.length && t.v.balance < 0) return <span className="ft-sub">Paid through claim {t.v.linked.map((c) => c.number).join(', ')}</span>;
        return (
          <>
            <span className={`ft-num ${t.v.balance > 0 ? 'ft-red' : t.v.balance < 0 ? 'ft-green' : ''}`}>{money(Math.abs(t.v.balance))}</span>
            <span className="ft-sub">{t.v.balance > 0 ? 'to recover' : t.v.balance < 0 ? 'payable' : 'settled'}</span>
          </>
        );
      },
    },
    { key: 'status', label: 'Expense status', render: (t) => <><Pill value={t.v.state} />{t.v.daysOverdue > 0 && <span className="ft-flag">payment {plural(t.v.daysOverdue, 'day')} overdue</span>}</> },
    { key: 'files', label: 'Documents', render: (t) => <Docs kind="trips" record={t} /> },
    {
      key: 'actions', label: '', render: (t) => (
        <div className="ft-actions">
          {button(perms.edit || perms.pay ? 'Update' : 'Open', () => onOpen('trip', t), tripRef(t))}
          {perms.approve && t.v.pendingApproval && button('Review', () => onReview('trip', t), tripRef(t))}
        </div>
      ),
    },
  ];
  return (
    <Section title="Travel expenses" sub="Trip details, ticket and hotel bookings, other expenses and where each settlement stands." action={addButton}>
      <Table columns={columns} rows={view.trips} empty="No trips here." />
    </Section>
  );
}

export function VerifyTab({ view, perms, limit, showVerified, onShowVerified, onVerify, onOpen }) {
  const awaited = view.trips.filter((t) => !t.billsSubmitted && !t.v.paid).length;
  const columns = [
    { key: 'trip', label: 'Employee / Trip', render: (t) => <span className={t.v.waitingLong ? 'ft-late-row' : undefined}><span className="ft-strong">{t.employeeName}</span><span className="ft-sub">{tripRef(t)}</span></span> },
    { key: 'project', label: 'Project', render: (t) => t.projectName || '—' },
    {
      key: 'received', label: 'Bills received', render: (t) => (
        <>
          <span className="ft-num">{fmtDate(t.billsReceivedOn) || '—'}</span>
          {t.v.billsPending && <span className={t.v.waitingLong ? 'ft-flag' : 'ft-sub'}>waiting {plural(t.v.waitDays, 'day')}</span>}
        </>
      ),
    },
    { key: 'hardcopy', label: 'Hardcopy', render: (t) => <Pill value={t.hardcopyReceived ? 'Yes' : 'No'} /> },
    { key: 'claimed', label: 'Claimed', render: (t) => num(t.v.total) },
    { key: 'verification', label: 'Verification', render: (t) => <><Pill value={t.v.verification} /><span className="ft-sub">{t.v.check.done} of {t.v.check.total} checks</span></> },
    { key: 'left', label: 'Still to verify', render: (t) => <div className="ft-wrap">{t.v.check.left.join(', ') || 'Nothing'}</div> },
    { key: 'remarks', label: 'Remarks', render: (t) => <div className="ft-wrap">{t.checks?.remarks || t.remarks || '—'}</div> },
    { key: 'files', label: 'Documents', render: (t) => <Docs kind="trips" record={t} /> },
    { key: 'actions', label: '', render: (t) => (perms.verify ? button('Verify', () => onVerify(t), tripRef(t), true) : button('Open', () => onOpen('trip', t), tripRef(t))) },
  ];
  return (
    <Section title="Bills pending verification"
      sub={`Bills received and still being checked, longest wait first. Anything over ${plural(limit, 'day')} is flagged. ${plural(awaited, 'trip')} ${awaited === 1 ? 'has' : 'have'} not submitted bills yet.`}
      action={<span className="ft-noprint"><Check label="Show verified bills too" checked={showVerified} onChange={onShowVerified} /></span>}>
      <Table columns={columns} rows={verifyRows(view, showVerified)} empty="No bills are waiting to be checked." />
    </Section>
  );
}

export function ClaimsTab({ view, perms, onOpen, onReview, addButton }) {
  const columns = [
    { key: 'number', label: 'Claim', render: (c) => <><span className={`ft-num ft-strong${c.v.daysOverdue ? ' ft-late-row' : ''}`}>{c.number}</span><span className="ft-sub">{fmtDate(c.submittedOn)}</span></> },
    { key: 'employee', label: 'Employee', render: person },
    { key: 'project', label: 'Project', render: (c) => <>{c.projectName}<span className="ft-sub">{c.department}</span></> },
    { key: 'for', label: 'For', render: (c) => <>{c.expenseType}<span className="ft-sub">{c.description}</span></> },
    { key: 'amount', label: 'Submitted', render: (c) => num(c.amount) },
    { key: 'approval', label: 'Approval', render: (c) => <><Pill value={c.approvalStatus} />{c.v.pendingApproval && <span className={`ft-sub${c.v.waitingLong ? ' ft-red' : ''}`}>{plural(c.v.waitDays, 'day')}</span>}</> },
    { key: 'approved', label: 'Approved', render: (c) => (c.approvedAmount ? num(c.approvedAmount) : '—') },
    {
      key: 'payment', label: 'Payment', render: (c) => (
        <>
          <Pill value={c.paymentStatus} />
          {c.v.paid && <span className="ft-sub">{fmtDate(c.paidOn)}</span>}
          {c.v.toPay && !c.v.daysOverdue && c.payBy && <span className="ft-sub">due {fmtDate(c.payBy)}</span>}
          {c.v.daysOverdue > 0 && <span className="ft-flag">{plural(c.v.daysOverdue, 'day')} overdue</span>}
        </>
      ),
    },
    { key: 'files', label: 'Documents', render: (c) => <Docs kind="claims" record={c} /> },
    {
      key: 'actions', label: '', render: (c) => (
        <div className="ft-actions">
          {button(perms.edit || perms.pay ? 'Update' : 'Open', () => onOpen('claim', c), c.number)}
          {perms.approve && c.v.pendingApproval && button('Review', () => onReview('claim', c), c.number)}
        </div>
      ),
    },
  ];
  return (
    <Section title="Employee reimbursements" sub="Claims submitted by employees, from submission through approval to payment." action={addButton}>
      <Table columns={columns} rows={view.claims} empty="No claims here." />
    </Section>
  );
}

export function ClientTab({ view, perms, onOpen, onReview, addButton }) {
  const columns = [
    { key: 'number', label: 'Reference', render: (c) => <><span className="ft-num ft-strong">{recordRef('client', c)}</span><span className="ft-sub">{fmtDate(c.raisedOn)}</span></> },
    { key: 'client', label: 'Client' },
    { key: 'employee', label: 'Employee', render: person },
    { key: 'project', label: 'Project', render: (c) => c.projectName || '—' },
    { key: 'dates', label: 'Travel dates', render: (c) => [fmtDate(c.travelFrom), fmtDate(c.travelTo)].filter(Boolean).join(' to ') || '—' },
    { key: 'hospitality', label: 'Hospitality by client', render: (c) => (c.hospitality === 'Yes' ? c.items.join(', ') : 'No') },
    { key: 'eligible', label: 'Eligible amount', render: (c) => num(c.eligibleAmount) },
    { key: 'status', label: 'Status', render: (c) => <Pill value={c.status} /> },
    { key: 'approval', label: 'Approval', render: (c) => <Pill value={c.approvalStatus} /> },
    { key: 'payment', label: 'Payment', render: (c) => <><Pill value={c.paymentStatus} /><span className="ft-sub">{fmtDate(c.paidOn)}</span></> },
    { key: 'files', label: 'Documents', render: (c) => <Docs kind="client-claims" record={c} /> },
    {
      key: 'actions', label: '', render: (c) => (
        <div className="ft-actions">
          {button(perms.edit || perms.pay ? 'Update' : 'Open', () => onOpen('client', c), `${c.client} ${c.number ?? ''}`)}
          {perms.approve && c.v.pendingApproval && button('Review', () => onReview('client', c), c.client)}
        </div>
      ),
    },
  ];
  return (
    <Section title="Client claims" sub="Hospitality provided by clients and amounts to be claimed back." action={addButton}>
      <Table columns={columns} rows={view.clientClaims} empty="No client claims here." />
    </Section>
  );
}

const PAGE = 100;
export function TransactionsTab({ view }) {
  const rows = billTransactions(view);
  const [shown, setShown] = useState(PAGE);
  return (
    <Section title="Transactions" sub="Every advance, bill, claim and payment as its own line.">
      <Table empty="No transactions here." rows={rows.slice(0, shown).map((r, i) => ({ ...r, key: `${r.id}-${i}` }))} columns={[
        { key: 'date', label: 'Date', render: (x) => <span className="ft-num">{fmtDate(x.date) || '—'}</span> },
        { key: 'type', label: 'Type' },
        { key: 'reference', label: 'Reference', render: (x) => <span className="ft-num">{x.reference}</span> },
        { key: 'employee', label: 'Employee' },
        { key: 'project', label: 'Project', render: (x) => x.project || '—' },
        { key: 'detail', label: 'Details' },
        { key: 'amount', label: 'Amount', render: (x) => num(x.amount) },
      ]} />
      {rows.length > shown && <button type="button" className="approve-btn ft-noprint" onClick={() => setShown(shown + PAGE)}>Show more ({rows.length - shown})</button>}
    </Section>
  );
}

// Claims and travel settlements behind the Pending approval, To be paid and Overdue cards.
export function ListTab({ title, rows, perms, onOpen, onReview, onBack }) {
  const columns = [
    { key: 'type', label: 'Type', render: (x) => (x.kind === 'claim' ? 'Reimbursement' : 'Travel settlement') },
    { key: 'reference', label: 'Reference', render: (x) => <span className={`ft-num${x.rec.v.daysOverdue ? ' ft-late-row' : ''}`}>{recordRef(x.kind, x.rec)}</span> },
    { key: 'employee', label: 'Employee', render: (x) => x.rec.employeeName },
    { key: 'project', label: 'Project', render: (x) => x.rec.projectName || '—' },
    { key: 'amount', label: 'Amount', render: (x) => num(x.amount) },
    { key: 'late', label: 'Late', render: (x) => (x.rec.v.daysOverdue ? <span className="ft-flag">{plural(x.rec.v.daysOverdue, 'day')} overdue</span> : '—') },
    {
      key: 'actions', label: '', render: (x) => (perms.approve && x.rec.v.pendingApproval
        ? button('Review', () => onReview(x.kind, x.rec), recordRef(x.kind, x.rec))
        : button('Open', () => onOpen(x.kind, x.rec), recordRef(x.kind, x.rec))),
    },
  ];
  return (
    <Section title={title} sub="Reimbursement claims and travel settlements." action={button('Back to Summary', onBack, '')}>
      <Table columns={columns} rows={rows.map((x) => ({ ...x, key: `${x.kind}-${x.rec._id}` }))} empty="Nothing here." />
    </Section>
  );
}

export const BillActivity = ({ view }) => <ActivityTable rows={activityRows([['trip', view.trips], ['claim', view.claims], ['client', view.clientClaims]])} />;
