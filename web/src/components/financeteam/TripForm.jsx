import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { financeTeamApi } from '../../lib/financeTeamApi.js';
import { DEPARTMENTS, EXPENSE_TYPES, TRAVEL_MODES, TRIP_STATUSES, fmtDate, money, tripView } from '../../lib/financeTeamRules.js';
import EmployeeSelect from '../EmployeeSelect.jsx';
import Modal from '../Modal.jsx';
import { ErrorLine, History } from './common.jsx';
import { Area, Day, Field, FileBox, Money, Select, Suggest, Text } from './fields.jsx';
import { sameName, useAction } from './util.js';

const KEYS = ['projectName', 'client', 'department', 'location', 'purpose', 'travelFrom', 'travelTo', 'mode', 'bookingRef', 'hotel', 'advanceDate', 'billsReceivedOn', 'remarks'];
const YES_NO = [['no', 'No'], ['yes', 'Yes']];

function initial(record) {
  const r = record ?? {};
  return {
    ...Object.fromEntries(KEYS.map((k) => [k, r[k] ?? ''])),
    employeeId: r.employee ?? '', projectId: r.project ?? '', advance: r.advance ?? '', status: r.status ?? 'Pending',
    expenses: Object.fromEntries(EXPENSE_TYPES.map(([k]) => [k, r.expenses?.[k] || ''])),
    billsSubmitted: !!r.billsSubmitted, hardcopyReceived: !!r.hardcopyReceived, travelBookingId: '',
  };
}

export default function TripForm({ record, perms, meta, data, onClose, onReview, onVerify }) {
  const [current, setCurrent] = useState(record);
  const [form, setForm] = useState(() => initial(record));
  const [picked, setPicked] = useState([]);
  const { busy, error, run } = useAction();
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const off = !perms.edit;
  const bookings = useQuery({ queryKey: ['finance-team', 'travel-bookings'], queryFn: financeTeamApi.travelBookings, enabled: !record && perms.edit });

  const draft = { ...(current ?? {}), ...form, advance: Number(form.advance) || 0, billsSubmitted: form.billsSubmitted };
  const view = tripView(draft, data, meta.today);
  const settled = ['Approved', 'Paid', 'Closed'].includes(current?.status);
  const statusOff = TRIP_STATUSES.filter((s) => (s === 'Approved' && !perms.approve) || (s === 'Verified' && !perms.verify) || (['Paid', 'Closed'].includes(s) && !perms.pay)
    || (['Pending', 'In Review'].includes(s) && !perms.edit));

  const copy = (id) => {
    const b = bookings.data?.items.find((x) => x._id === id);
    if (!b) return set('travelBookingId')('');
    return setForm((f) => ({
      ...f, travelBookingId: id, employeeId: b.employeeId, projectId: b.projectId, projectName: b.projectName, client: b.client,
      department: DEPARTMENTS.includes(b.department) ? b.department : '', location: b.location, purpose: b.purpose,
      travelFrom: b.travelFrom, travelTo: b.travelTo, mode: b.mode, hotel: b.hotel,
      expenses: { ...f.expenses, tickets: b.tickets || '', hotel: b.hotelAmount || '' },
    }));
  };
  const pickProject = (name) => {
    const p = sameName(meta.projects, name);
    setForm((f) => ({ ...f, projectName: name, projectId: p?._id ?? '', client: p?.client || f.client }));
  };
  const pickEmployee = (id) => {
    const dept = meta.employees.find((e) => e._id === id)?.department;
    setForm((f) => ({ ...f, employeeId: id, department: f.department || (DEPARTMENTS.includes(dept) ? dept : '') }));
  };

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const { travelBookingId, status, ...rest } = form;
      const body = {
        ...rest, advance: Number(form.advance) || 0,
        expenses: Object.fromEntries(Object.entries(form.expenses).map(([k, v]) => [k, Number(v) || 0])),
        ...(current ? {} : travelBookingId ? { travelBookingId } : {}),
        // Status is sent only when it was changed, so the checklist can move it on its own.
        ...(current && status !== current.status ? { status } : {}),
      };
      const saved = (await (current ? financeTeamApi.update('trips', current._id, { ...body, __v: current.__v }) : financeTeamApi.create('trips', body))).item;
      setCurrent(saved);
      setForm((f) => ({ ...f, status: saved.status }));
      if (picked.length) await financeTeamApi.upload('trips', saved._id, picked);
      onClose();
    });
  };
  const employee = meta.employees.find((x) => x._id === form.employeeId);

  return (
    <Modal wide title={current ? `Trip: ${current.employeeName}` : 'New trip'} onClose={onClose}>
      <form onSubmit={submit}>
        {!current && !!bookings.data?.items.length && (
          <Select label="Copy from a DT-MIS Travel Booking" value={form.travelBookingId} onChange={copy} blank="Do not copy"
            options={bookings.data.items.map((b) => [b._id, `${b.employeeName} · ${b.location || 'Trip'} · ${fmtDate(b.travelFrom)}`])} />
        )}
        {settled && !perms.approve && <p className="ft-note">This settlement is {current.status.toLowerCase()}. Changing its expenses or advance needs approval again (not allowed once it is paid).</p>}
        <div className="ft-form">
          <Field label="Employee name *">
            <EmployeeSelect hideFilters employees={meta.employees} className="filter-select" aria-label="Employee name" value={form.employeeId} disabled={off} required onChange={(e) => pickEmployee(e.target.value)}>
              <option value="">Select employee</option>
              {meta.employees.map((p) => <option key={p._id} value={p._id}>{p.name} ({p.empId})</option>)}
            </EmployeeSelect>
          </Field>
          <Text label="Employee ID" value={employee?.empId ?? current?.empId ?? ''} onChange={() => {}} readOnly />
          <Suggest label="Project" value={form.projectName} onChange={pickProject} options={meta.projects.map((p) => p.name)} disabled={off} />
          <Text label="Client" value={form.client} onChange={set('client')} disabled={off} />
          <Select label="Department" value={form.department} onChange={set('department')} options={DEPARTMENTS} blank="Not set" disabled={off} />
          <Text label="Location" value={form.location} onChange={set('location')} disabled={off} />
          <Text label="Travel purpose" value={form.purpose} onChange={set('purpose')} disabled={off} />
          <Day label="Travel from" value={form.travelFrom} onChange={set('travelFrom')} disabled={off} />
          <Day label="Travel to" value={form.travelTo} onChange={set('travelTo')} min={form.travelFrom || undefined} disabled={off} />
          <Select label="Travel mode" value={form.mode} onChange={set('mode')} options={TRAVEL_MODES} blank="Not set" disabled={off} />
          <Text label="Booking reference" value={form.bookingRef} onChange={set('bookingRef')} disabled={off} />
          <Text label="Hotel" value={form.hotel} onChange={set('hotel')} disabled={off} />
          <Money label="Advance amount (₹)" value={form.advance} onChange={set('advance')} disabled={off} />
          <Day label="Advance date" value={form.advanceDate} onChange={set('advanceDate')} disabled={off} />
        </div>
        <fieldset className="ft-fieldset">
          <legend>Expenses (₹)</legend>
          <div className="ft-form">
            {EXPENSE_TYPES.map(([k, label]) => (
              <Money key={k} label={label} value={form.expenses[k]} disabled={off} onChange={(v) => setForm((f) => ({ ...f, expenses: { ...f.expenses, [k]: v } }))} />
            ))}
          </div>
          <p className="ft-muted" aria-live="polite">
            Total claimed {money(view.total)}{view.covered > 0 && ` · client-covered ${money(view.covered)}`} · {view.balance >= 0 ? `${money(view.recover)} to recover` : `${money(view.payable)} payable to employee`}
            {view.linked.length > 0 && ` · paid through claim ${view.linked.map((c) => c.number).join(', ')}`}
          </p>
        </fieldset>
        <div className="ft-form">
          <Select label="Bills submitted" value={form.billsSubmitted ? 'yes' : 'no'} onChange={(v) => set('billsSubmitted')(v === 'yes')} options={YES_NO} disabled={off} />
          <Select label="Hardcopy bills received" value={form.hardcopyReceived ? 'yes' : 'no'} onChange={(v) => set('hardcopyReceived')(v === 'yes')} options={YES_NO} disabled={off} />
          <Day label="Bills received on" value={form.billsReceivedOn} onChange={set('billsReceivedOn')} disabled={off} />
          <Select label="Settlement status" value={form.status} onChange={set('status')} options={TRIP_STATUSES} off={current ? statusOff : TRIP_STATUSES.slice(2)} disabled={!current} />
          <Area label="Remarks" value={form.remarks} onChange={set('remarks')} disabled={off} />
        </div>
        <FileBox key={current?._id ?? 'new'} kind="trips" record={current} picked={picked} onPick={setPicked} canEdit={perms.edit} />
        <History record={current} />
        <ErrorLine error={error} />
        <div className="ft-buttons">
          {(perms.edit || (current && (perms.pay || perms.verify))) && <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>}
          {current && perms.verify && <button type="button" className="approve-btn" onClick={() => onVerify(current)}>Verify bills</button>}
          {current && perms.approve && current.status === 'Verified' && <button type="button" className="approve-btn" onClick={() => onReview(current)}>Review</button>}
          <button type="button" className="approve-btn" onClick={onClose}>Close</button>
        </div>
      </form>
    </Modal>
  );
}
