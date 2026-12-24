import { useState } from 'react';
import { financeTeamApi } from '../../lib/financeTeamApi.js';
import { APPROVAL_STATUSES, DEPARTMENTS, PO_PAYMENTS, poState } from '../../lib/financeTeamRules.js';
import Modal from '../Modal.jsx';
import { ErrorLine, History } from './common.jsx';
import { Area, Day, FileBox, Money, Select, Suggest, Text } from './fields.jsx';
import { sameName, useAction } from './util.js';

const KEYS = ['dueDate', 'projectName', 'department', 'vendorName', 'vendorContact', 'vendorPhone', 'vendorEmail', 'gstin', 'requestedByName', 'completedOn', 'remarks'];

function initial(record, today, nextNumber) {
  const r = record ?? {};
  return {
    ...Object.fromEntries(KEYS.map((k) => [k, r[k] ?? ''])),
    number: r.number ?? nextNumber ?? '', issueDate: r.issueDate ?? today, amount: r.amount ?? '',
    projectId: r.project ?? '', requestedById: r.requestedBy ?? '',
    approvalStatus: r.approvalStatus ?? 'Pending', paymentStatus: r.paymentStatus ?? 'Pending', reason: '',
  };
}

export default function PoForm({ record, perms, meta, vendors, nextNumber, onClose, onReview }) {
  const [current, setCurrent] = useState(record);
  const [form, setForm] = useState(() => initial(record, meta.today, nextNumber));
  const [picked, setPicked] = useState([]);
  const { busy, error, run } = useAction();
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const locked = current?.approvalStatus === 'Approved' && !perms.approve;
  const approved = form.approvalStatus === 'Approved';
  const canSave = perms.edit || (current && perms.pay);
  const off = !perms.edit;

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const body = {
        ...form, amount: Number(form.amount),
        // An untouched suggestion is left blank so the server issues the next number.
        number: !current && form.number === nextNumber ? '' : form.number,
        projectId: sameName(meta.projects, form.projectName)?._id ?? '',
        requestedById: sameName(meta.employees, form.requestedByName)?._id ?? '',
      };
      const saved = (await (current ? financeTeamApi.update('po', current._id, { ...body, __v: current.__v }) : financeTeamApi.create('po', body))).item;
      setCurrent(saved);
      if (picked.length) await financeTeamApi.upload('po', saved._id, picked);
      onClose();
    });
  };

  return (
    <Modal wide title={current ? `Purchase order ${current.number}` : 'New purchase order'} onClose={onClose}>
      <form onSubmit={submit}>
        {locked && <p className="ft-note">This PO is approved. Changing the amount or vendor sends it back for approval.</p>}
        {current?.approval?.reason && <p className="ft-note">{current.approvalStatus} by {current.approval.byName}: {current.approval.reason}</p>}
        <div className="ft-form">
          <Text label="PO number *" value={form.number} onChange={set('number')} disabled={off} required={!!current} />
          <Day label="Issue date" value={form.issueDate} onChange={set('issueDate')} disabled={off} />
          <Day label="Due date" value={form.dueDate} onChange={set('dueDate')} min={form.issueDate || undefined} disabled={off} />
          <Suggest label="Project *" value={form.projectName} onChange={set('projectName')} options={meta.projects.map((p) => p.name)} disabled={off} required />
          <Select label="Department" value={form.department} onChange={set('department')} options={DEPARTMENTS} blank="Not set" disabled={off} />
          <Suggest label="Vendor name *" value={form.vendorName} onChange={set('vendorName')} options={vendors} disabled={off} required />
          <Text label="Vendor contact" value={form.vendorContact} onChange={set('vendorContact')} disabled={off} />
          <Text label="Phone" type="tel" value={form.vendorPhone} onChange={set('vendorPhone')} disabled={off} />
          <Text label="Email" type="email" value={form.vendorEmail} onChange={set('vendorEmail')} disabled={off} />
          <Text label="Vendor GSTIN" value={form.gstin} onChange={(v) => set('gstin')(v.toUpperCase())} disabled={off} />
          <Money label="PO amount (₹) *" value={form.amount} onChange={set('amount')} disabled={off} required />
          <Suggest label="Requested by" value={form.requestedByName} onChange={set('requestedByName')} options={meta.employees.map((p) => p.name)} disabled={off} />
          <Select label="Approval status" value={form.approvalStatus} onChange={set('approvalStatus')} options={APPROVAL_STATUSES}
            off={perms.approve ? [] : ['Approved', 'Rejected']} disabled={locked || off} />
          <Select label="Payment status" value={form.paymentStatus} onChange={set('paymentStatus')} options={PO_PAYMENTS}
            off={approved ? [] : ['Paid', 'Closed']} disabled={!perms.pay} />
          <Day label="Completed on" value={form.completedOn} onChange={set('completedOn')} disabled={off || !approved} />
          {perms.approve && form.approvalStatus === 'Rejected' && current?.approvalStatus !== 'Rejected' && (
            <Area label="Reason for rejecting *" value={form.reason} onChange={set('reason')} required />
          )}
          <Area label="Remarks" value={form.remarks} onChange={set('remarks')} disabled={off} />
        </div>
        <FileBox key={current?._id ?? 'new'} kind="po" record={current} picked={picked} onPick={setPicked} canEdit={perms.edit} />
        <History record={current} />
        <ErrorLine error={error} />
        <div className="ft-buttons">
          {canSave && <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>}
          {current && perms.approve && poState(current, meta.today).pending && <button type="button" className="approve-btn" onClick={() => onReview(current)}>Review</button>}
          <button type="button" className="approve-btn" onClick={onClose}>Close</button>
        </div>
      </form>
    </Modal>
  );
}
