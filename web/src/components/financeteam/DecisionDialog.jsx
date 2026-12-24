import { useState } from 'react';
import { financeTeamApi } from '../../lib/financeTeamApi.js';
import { EXPENSE_TYPES, fmtDate, money, tripAmounts, tripRef } from '../../lib/financeTeamRules.js';
import Modal from '../Modal.jsx';
import { Docs, ErrorLine, History } from './common.jsx';
import { Area, Money } from './fields.jsx';
import { useAction, useRecords } from './util.js';

function facts(kind, r, amounts) {
  if (kind === 'po') {
    return [['Vendor', r.vendorName], ['Project', r.projectName], ['Department', r.department], ['PO value', money(r.amount)],
      ['Issue date', fmtDate(r.issueDate)], ['Due date', fmtDate(r.dueDate)], ['Requested by', r.requestedByName], ['Remarks', r.remarks]];
  }
  if (kind === 'trips') {
    return [['Employee', `${r.employeeName} (${r.empId})`], ['Trip', tripRef(r)], ['Project', r.projectName], ['Purpose', r.purpose],
      ...EXPENSE_TYPES.filter(([k]) => r.expenses?.[k] > 0).map(([k, label]) => [label, money(r.expenses[k])]),
      ['Total claimed', money(amounts.total)], ['Client-covered', money(amounts.covered)], ['Advance', money(r.advance)],
      [amounts.balance >= 0 ? 'To recover' : 'Payable to employee', money(Math.abs(amounts.balance))],
      ['Verified by', r.checks?.verifiedBy ? `${r.checks.verifiedBy}, ${fmtDate(r.checks.verifiedOn)}` : ''], ['Remarks', r.checks?.remarks || r.remarks]];
  }
  if (kind === 'claims') {
    return [['Employee', r.employeeName], ['Project', r.projectName], ['Expense type', r.expenseType], ['Description', r.description],
      ['Submitted', money(r.amount)], ['Submitted on', fmtDate(r.submittedOn)], ['Remarks', r.remarks]];
  }
  return [['Client', r.client], ['Employee', r.employeeName], ['Project', r.projectName], ['Eligible amount', money(r.eligibleAmount)],
    ['Hospitality', r.hospitality === 'Yes' ? (r.items ?? []).join(', ') : 'No'], ['Remarks', r.remarks]];
}
const TITLE = { po: 'Review purchase order', trips: 'Review travel settlement', claims: 'Review reimbursement', 'client-claims': 'Review client claim' };

export default function DecisionDialog({ kind, record, onClose }) {
  const trip = kind === 'trips';
  const clientClaims = useRecords('client-claims', trip);
  const [reason, setReason] = useState('');
  const [approved, setApproved] = useState(record.amount ?? '');
  const { busy, error, setError, run } = useAction();
  const no = trip ? 'Send back' : 'Reject';
  const amounts = trip ? tripAmounts(record, clientClaims.data?.items ?? []) : null;

  const decide = (decision) => {
    if (decision === 'reject' && !reason.trim()) return setError(new Error(`Give the reason before you choose ${no}.`));
    return run(async () => {
      await financeTeamApi.decide(kind, record._id, {
        decision, reason, __v: record.__v, ...(kind === 'claims' && decision === 'approve' ? { approvedAmount: Number(approved) } : {}),
      });
      onClose();
    });
  };

  return (
    <Modal wide title={`${TITLE[kind]}${record.number ? ` ${record.number}` : ''}`} onClose={onClose}>
      <dl className="ft-facts">
        {facts(kind, record, amounts).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}
        <div><dt>Documents</dt><dd><Docs kind={kind} record={record} /></dd></div>
      </dl>
      <History record={record} />
      <div className="ft-form">
        {kind === 'claims' && <Money label="Approved amount (₹)" value={approved} onChange={setApproved} max={record.amount} />}
        <Area label={`Reason (needed to ${no.toLowerCase()})`} value={reason} onChange={setReason} />
      </div>
      <ErrorLine error={error} />
      <div className="ft-buttons">
        <button type="button" className="btn-primary" disabled={busy} onClick={() => decide('approve')}>Approve</button>
        <button type="button" className="approve-btn" disabled={busy} onClick={() => decide('reject')}>{no}</button>
        <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
