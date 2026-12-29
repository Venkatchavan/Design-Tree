import { useState } from 'react';
import { financeTeamApi } from '../../lib/financeTeamApi.js';
import { APPROVAL_STATUSES, CLAIM_PAYMENTS, CLAIM_TYPES, DEPARTMENTS, money, tripRef, tripView } from '../../lib/financeTeamRules.js';
import Modal from '../Modal.jsx';
import { ErrorLine, History } from './common.jsx';
import { Area, Day, FileBox, Money, Select, Suggest, Text } from './fields.jsx';
import { sameName, useAction } from './util.js';

const KEYS = ['employeeName', 'empId', 'projectName', 'department', 'description', 'payBy', 'paidOn', 'remarks'];

function initial(record, today, nextNumber) {
  const r = record ?? {};
  return {
    ...Object.fromEntries(KEYS.map((k) => [k, r[k] ?? ''])),
    number: r.number ?? nextNumber ?? '', submittedOn: r.submittedOn ?? today, tripId: r.trip ?? '', employeeId: r.employee ?? '',
    projectId: r.project ?? '', expenseType: r.expenseType ?? 'Travel balance', amount: r.amount ?? '',
    approvalStatus: r.approvalStatus ?? 'Pending', approvedAmount: r.approvedAmount ?? '', paymentStatus: r.paymentStatus ?? 'Pending', reason: '',
  };
}

export default function ClaimForm({ record, perms, meta, data, nextNumber, onClose, onReview }) {
  const [current, setCurrent] = useState(record);
  const [form, setForm] = useState(() => initial(record, meta.today, nextNumber));
  const [picked, setPicked] = useState([]);
  const { busy, error, run } = useAction();
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const off = !perms.edit;
  const locked = current?.approvalStatus === 'Approved' && !perms.approve;
  const approved = form.approvalStatus === 'Approved';

  const trip = data.trips.find((t) => t._id === form.tripId);
  const others = trip ? data.claims.filter((c) => c.trip === trip._id && c._id !== current?._id && c.approvalStatus !== 'Rejected') : [];
  const amounts = trip ? tripView(trip, data, meta.today) : null;

  const pickTrip = (tripId) => {
    const t = data.trips.find((x) => x._id === tripId);
    setForm((f) => ({
      ...f, tripId,
      ...(t ? { employeeId: t.employee, employeeName: t.employeeName, empId: t.empId, projectId: t.project ?? '', projectName: t.projectName, department: t.department } : {}),
    }));
  };
  const pickEmployee = (name) => {
    const e = sameName(meta.employees, name);
    setForm((f) => ({ ...f, employeeName: name, employeeId: e?._id ?? '', empId: e?.empId ?? f.empId, department: f.department || (DEPARTMENTS.includes(e?.department) ? e.department : '') }));
  };

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const { approvedAmount, ...rest } = form;
      const body = {
        ...rest, amount: Number(form.amount),
        number: !current && form.number === nextNumber ? '' : form.number,
        projectId: sameName(meta.projects, form.projectName)?._id ?? '',
        ...(perms.approve && approved && approvedAmount !== '' ? { approvedAmount: Number(approvedAmount) } : {}),
      };
      const saved = (await (current ? financeTeamApi.update('claims', current._id, { ...body, __v: current.__v }) : financeTeamApi.create('claims', body))).item;
      setCurrent(saved);
      if (picked.length) await financeTeamApi.upload('claims', saved._id, picked);
      onClose();
    });
  };

  return (
    <Modal wide title={current ? `Claim ${current.number}` : 'New reimbursement claim'} onClose={onClose}>
      <form onSubmit={submit}>
        {locked && <p className="ft-note">This claim is approved. Changing the submitted amount sends it back for approval and clears the approved amount.</p>}
        {current?.approval?.reason && <p className="ft-note">{current.approvalStatus} by {current.approval.byName}: {current.approval.reason}</p>}
        {others.length > 0 && <p className="ft-note" role="alert">This trip already has another claim: {others.map((c) => `${c.number} (${money(c.amount)})`).join(', ')}.</p>}
        {amounts && amounts.payable === 0 && trip.advance > 0 && <p className="ft-note" role="alert">The advance already covers this trip{amounts.recover > 0 && ` (${money(amounts.recover)} is to be recovered)`}.</p>}
        <div className="ft-form">
          <Text label="Claim number *" value={form.number} onChange={set('number')} disabled={off} required={!!current} />
          <Day label="Submitted on" value={form.submittedOn} onChange={set('submittedOn')} disabled={off} />
          <Select label="Linked trip" value={form.tripId} onChange={pickTrip} blank="No trip" disabled={off}
            options={data.trips.map((t) => [t._id, `${t.employeeName} · ${tripRef(t)}`])} />
          <Suggest label="Employee name *" value={form.employeeName} onChange={pickEmployee} options={meta.employees.map((p) => p.name)} disabled={off} required />
          <Text label="Employee ID" value={form.empId} onChange={set('empId')} disabled={off} />
          <Suggest label="Project *" value={form.projectName} onChange={set('projectName')} options={meta.projects.map((p) => p.name)} disabled={off} required />
          <Select label="Department" value={form.department} onChange={set('department')} options={DEPARTMENTS} blank="Not set" disabled={off} />
          <Select label="Expense type" value={form.expenseType} onChange={set('expenseType')} options={CLAIM_TYPES} disabled={off} />
          <Text label="Description" value={form.description} onChange={set('description')} disabled={off} />
          <Money label="Submitted amount (₹) *" value={form.amount} onChange={set('amount')} disabled={off} required />
          <Select label="Approval status" value={form.approvalStatus} onChange={set('approvalStatus')} options={APPROVAL_STATUSES}
            off={perms.approve ? [] : ['Approved', 'Rejected']} disabled={locked || off} />
          <Money label="Approved amount (₹)" value={form.approvedAmount} onChange={set('approvedAmount')} max={form.amount || undefined} disabled={!perms.approve || !perms.edit || !approved} required={perms.approve && approved} />
          <Select label="Payment status" value={form.paymentStatus} onChange={set('paymentStatus')} options={CLAIM_PAYMENTS} off={approved ? [] : ['Paid']} disabled={!perms.pay} />
          <Day label="Pay by" value={form.payBy} onChange={set('payBy')} disabled={!approved || (!perms.edit && !perms.pay)} />
          <Day label="Paid on" value={form.paidOn} onChange={set('paidOn')} disabled={!perms.pay || form.paymentStatus !== 'Paid'} />
          {perms.approve && form.approvalStatus === 'Rejected' && current?.approvalStatus !== 'Rejected' && (
            <Area label="Reason for rejecting *" value={form.reason} onChange={set('reason')} required />
          )}
          <Area label="Remarks" value={form.remarks} onChange={set('remarks')} disabled={off} />
        </div>
        <FileBox key={current?._id ?? 'new'} kind="claims" record={current} picked={picked} onPick={setPicked} canEdit={perms.edit} />
        <History record={current} />
        <ErrorLine error={error} />
        <div className="ft-buttons">
          {(perms.edit || (current && perms.pay)) && <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>}
          {current && perms.approve && ['Pending', 'In Review'].includes(current.approvalStatus) && <button type="button" className="approve-btn" onClick={() => onReview(current)}>Review</button>}
          <button type="button" className="approve-btn" onClick={onClose}>Close</button>
        </div>
      </form>
    </Modal>
  );
}
