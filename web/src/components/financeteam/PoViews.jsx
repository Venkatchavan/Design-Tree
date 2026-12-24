import { activityRows, fmtDate, money, plural, poChart, poNeedsAction } from '../../lib/financeTeamRules.js';
import { ActivityTable, Bars, Docs, NeedsAction, Pill, Table } from './common.jsx';

export function PoSummary({ list, perms, onOpen, onReview }) {
  const items = poNeedsAction(list).map(({ po, tone, title }) => ({
    key: po._id, tone, title, po, amount: po.amount,
    detail: [po.number, po.vendorName, po.projectName].join(' · '),
    action: po.s.overdue || !po.s.pending ? 'Update' : perms.approve ? 'Review' : 'Open',
  }));
  return (
    <div className="ft-two-col">
      <NeedsAction items={items} onAct={(x) => (x.action === 'Review' ? onReview(x.po) : onOpen(x.po))} />
      <div>
        <Bars title="PO value by project" rows={poChart(list, 'projectName')} />
        <Bars title="PO value by vendor" rows={poChart(list, 'vendorName')} />
      </div>
    </div>
  );
}

function Status({ po }) {
  const { s } = po;
  return (
    <>
      <Pill value={s.status} />
      {s.pending && (
        <span className={`ft-sub${s.waitingLong ? ' ft-red' : ''}`}>{po.approvalStatus === 'In Review' ? 'In review · ' : ''}{plural(s.waitDays, 'day')}</span>
      )}
      {s.completed && po.completedOn && <span className="ft-sub">{fmtDate(po.completedOn)}</span>}
    </>
  );
}

export function PoRegister({ title, sub, rows, perms, empty, onOpen, onReview, onComplete }) {
  const columns = [
    { key: 'number', label: 'PO number', render: (p) => <><span className={`ft-num ft-strong${p.s.overdue ? ' ft-late-row' : ''}`}>{p.number}</span>{p.requestedByName && <span className="ft-sub">by {p.requestedByName}</span>}</> },
    { key: 'project', label: 'Project', render: (p) => <>{p.projectName}<span className="ft-sub">{p.department}</span></> },
    { key: 'vendor', label: 'Vendor', render: (p) => <>{p.vendorName}<span className="ft-sub">{p.vendorContact}</span><span className="ft-sub">{p.gstin}</span></> },
    {
      key: 'dates', label: 'Issued / Due', render: (p) => (
        <>
          <span className="ft-num">{fmtDate(p.issueDate)}</span>
          <span className="ft-sub">{p.dueDate ? `due ${fmtDate(p.dueDate)}` : 'no due date'}</span>
          {p.s.overdue && <span className="ft-flag">{plural(p.s.daysOverdue, 'day')} overdue</span>}
        </>
      ),
    },
    { key: 'amount', label: 'PO value', render: (p) => <span className="ft-num">{money(p.amount)}</span> },
    { key: 'status', label: 'Status', render: (p) => <Status po={p} /> },
    { key: 'payment', label: 'Vendor payment', render: (p) => <Pill value={p.paymentStatus} /> },
    { key: 'files', label: 'Documents', render: (p) => <Docs kind="po" record={p} /> },
    {
      key: 'actions', label: '', render: (p) => (
        <div className="ft-actions ft-noprint">
          <button type="button" className="approve-btn" aria-label={`Update ${p.number}`} onClick={() => onOpen(p)}>{perms.edit || perms.pay ? 'Update' : 'Open'}</button>
          {perms.edit && p.s.open && <button type="button" className="approve-btn" onClick={() => onComplete(p)}>Mark completed</button>}
          {perms.approve && p.s.pending && <button type="button" className="approve-btn" onClick={() => onReview(p)}>Review</button>}
        </div>
      ),
    },
  ];
  return (
    <>
      <div className="ft-section"><div><h3>{title}</h3><p className="ft-muted">{sub}</p></div></div>
      <Table columns={columns} rows={rows} empty={empty} />
    </>
  );
}

export const PoActivity = ({ list }) => <ActivityTable rows={activityRows([['po', list]])} />;
