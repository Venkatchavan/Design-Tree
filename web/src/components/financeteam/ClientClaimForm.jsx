import { useState } from 'react';
import { financeTeamApi } from '../../lib/financeTeamApi.js';
import { APPROVAL_STATUSES, CLAIM_PAYMENTS, CLIENT_STATUSES, DEPARTMENTS, HOSPITALITY, fmtDate, money, tripAmounts, tripRef } from '../../lib/financeTeamRules.js';
import Modal from '../Modal.jsx';
import { ErrorLine, History } from './common.jsx';
import { Area, Check, Day, FileBox, Money, Select, Suggest, Text } from './fields.jsx';
import { sameName, useAction } from './util.js';

const KEYS = ['employeeName', 'empId', 'client', 'projectName', 'department', 'travelFrom', 'travelTo', 'paidOn', 'remarks'];

function initial(record) {
  const r = record ?? {};
  return {
    ...Object.fromEntries(KEYS.map((k) => [k, r[k] ?? ''])),
    tripId: r.trip ?? '', employeeId: r.employee ?? '', projectId: r.project ?? '', hospitality: r.hospitality ?? 'No', items: r.items ?? [],
    eligibleAmount: r.eligibleAmount ?? '', status: r.status ?? 'Pending', approvalStatus: r.approvalStatus ?? 'Pending',
    paymentStatus: r.paymentStatus ?? 'Pending', reason: '',
  };
}

export default function ClientClaimForm({ record, perms, meta, data, onClose, onReview }) {
  const [current, setCurrent] = useState(record);
  const [form, setForm] = useState(() => initial(record));
  const [picked, setPicked] = useState([]);
  const { busy, error, run } = useAction();
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const off = !perms.edit;
  const locked = current?.approvalStatus === 'Approved' && !perms.approve;
  const approved = form.approvalStatus === 'Approved';

  const trip = data.trips.find((t) => t._id === form.tripId);
  // Trip total less what the client already provided, counting this claim's choices.
  const suggested = trip ? tripAmounts(trip, [...data.clientClaims.filter((c) => c._id !== current?._id), { trip: trip._id, hospitality: form.hospitality, items: form.items }]).eligible : null;

  const pickTrip = (tripId) => {
    const t = data.trips.find((x) => x._id === tripId);
    setForm((f) => ({
      ...f, tripId,
      ...(t ? {
        employeeId: t.employee, employeeName: t.employeeName, empId: t.empId, client: t.client || f.client, projectId: t.project ?? '',
        projectName: t.projectName, department: t.department, travelFrom: t.travelFrom, travelTo: t.travelTo,
      } : {}),
    }));
  };
  const pickEmployee = (name) => {
    const e = sameName(meta.employees, name);
    setForm((f) => ({ ...f, employeeName: name, employeeId: e?._id ?? '', empId: e?.empId ?? f.empId }));
  };
  const pickProject = (name) => {
    const p = sameName(meta.projects, name);
    setForm((f) => ({ ...f, projectName: name, projectId: p?._id ?? '', client: f.client || p?.client || '' }));
  };

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const { eligibleAmount, ...rest } = form;
      const body = {
        ...rest, projectId: sameName(meta.projects, form.projectName)?._id ?? '',
        ...(eligibleAmount === '' ? {} : { eligibleAmount: Number(eligibleAmount) }),
      };
      const saved = (await (current ? financeTeamApi.update('client-claims', current._id, { ...body, __v: current.__v }) : financeTeamApi.create('client-claims', body))).item;
      setCurrent(saved);
      if (picked.length) await financeTeamApi.upload('client-claims', saved._id, picked);
      onClose();
    });
  };

  return (
    <Modal wide title={current ? `Client claim ${current.number || '(not raised)'}` : 'New client claim'} onClose={onClose}>
      <form onSubmit={submit}>
        {locked && <p className="ft-note">This claim is approved. Changing the eligible amount sends it back for approval.</p>}
        <div className="ft-form">
          <Select label="Linked trip" value={form.tripId} onChange={pickTrip} blank="No trip" disabled={off} options={data.trips.map((t) => [t._id, `${t.employeeName} · ${tripRef(t)}`])} />
          <Suggest label="Employee name *" value={form.employeeName} onChange={pickEmployee} options={meta.employees.map((p) => p.name)} disabled={off} required />
          <Text label="Client name *" value={form.client} onChange={set('client')} disabled={off} required />
          <Suggest label="Project" value={form.projectName} onChange={pickProject} options={meta.projects.map((p) => p.name)} disabled={off} />
          <Select label="Department" value={form.department} onChange={set('department')} options={DEPARTMENTS} blank="Not set" disabled={off} />
          <Day label="Travel from" value={form.travelFrom} onChange={set('travelFrom')} disabled={off} />
          <Day label="Travel to" value={form.travelTo} onChange={set('travelTo')} disabled={off} />
          <Select label="Hospitality provided by client" value={form.hospitality} onChange={set('hospitality')} options={['No', 'Yes']} disabled={off} />
        </div>
        {form.hospitality === 'Yes' && (
          <fieldset className="ft-fieldset">
            <legend>Provided by the client (choose at least one)</legend>
            <div className="ft-form">
              {Object.keys(HOSPITALITY).map((item) => (
                <Check key={item} label={item} disabled={off} checked={form.items.includes(item)}
                  onChange={(on) => set('items')(on ? [...form.items, item] : form.items.filter((x) => x !== item))} />
              ))}
            </div>
          </fieldset>
        )}
        <div className="ft-form">
          <Money label="Eligible amount (₹)" value={form.eligibleAmount} onChange={set('eligibleAmount')} disabled={off} placeholder={suggested === null ? '' : String(suggested)} />
          {suggested !== null && Number(form.eligibleAmount || -1) !== suggested && !off && (
            <button type="button" className="approve-btn" onClick={() => set('eligibleAmount')(suggested)}>Use suggested {money(suggested)}</button>
          )}
          <Select label="Status" value={form.status} onChange={set('status')} options={CLIENT_STATUSES} off={form.paymentStatus === 'Paid' ? [] : ['Closed']} disabled={off} />
          <Select label="Approval" value={form.approvalStatus} onChange={set('approvalStatus')} options={APPROVAL_STATUSES} off={perms.approve ? [] : ['Approved', 'Rejected']} disabled={locked || off} />
          <Select label="Payment" value={form.paymentStatus} onChange={set('paymentStatus')} options={CLAIM_PAYMENTS} off={approved ? [] : ['Paid']} disabled={!perms.pay} />
          <Day label="Paid on" value={form.paidOn} onChange={set('paidOn')} disabled={!perms.pay || form.paymentStatus !== 'Paid'} />
          {current?.number && <Text label="Reference number" value={current.number} onChange={() => {}} readOnly />}
          {current?.raisedOn && <Text label="Raised on" value={fmtDate(current.raisedOn)} onChange={() => {}} readOnly />}
          {perms.approve && form.approvalStatus === 'Rejected' && current?.approvalStatus !== 'Rejected' && (
            <Area label="Reason for rejecting *" value={form.reason} onChange={set('reason')} required />
          )}
          <Area label="Remarks" value={form.remarks} onChange={set('remarks')} disabled={off} />
        </div>
        <FileBox key={current?._id ?? 'new'} kind="client-claims" record={current} picked={picked} onPick={setPicked} canEdit={perms.edit} />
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
