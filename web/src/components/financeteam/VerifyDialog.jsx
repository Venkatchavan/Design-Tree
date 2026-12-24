import { useState } from 'react';
import { financeTeamApi } from '../../lib/financeTeamApi.js';
import { EXPENSE_TYPES, checklist, money, tripRef } from '../../lib/financeTeamRules.js';
import Modal from '../Modal.jsx';
import { Docs, ErrorLine } from './common.jsx';
import { Area, Check, Day, Text } from './fields.jsx';
import { useAction } from './util.js';

export default function VerifyDialog({ trip, meta, onClose }) {
  const [form, setForm] = useState(() => ({
    ...Object.fromEntries(EXPENSE_TYPES.map(([k]) => [k, !!trip.checks?.[k]])),
    hardcopyReceived: !!trip.hardcopyReceived,
    originalReceived: !!trip.checks?.originalReceived,
    amountMatches: !!trip.checks?.amountMatches,
    verifiedBy: trip.checks?.verifiedBy ?? '',
    verifiedOn: trip.checks?.verifiedOn ?? '',
    remarks: trip.checks?.remarks ?? '',
  }));
  const { busy, error, run } = useAction();
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const { verifiedBy, verifiedOn, hardcopyReceived, remarks, ...ticks } = form;
  const check = checklist({ ...trip, hardcopyReceived, checks: { ...ticks, verifiedBy, verifiedOn, remarks } });

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      // Only the ticks of expense types that have an amount are sent.
      const body = Object.fromEntries(Object.entries(form).filter(([k]) => !EXPENSE_TYPES.some(([t]) => t === k) || trip.expenses?.[k] > 0));
      await financeTeamApi.verify(trip._id, { ...body, __v: trip.__v });
      onClose();
    });
  };

  return (
    <Modal wide title={`Verify bills: ${trip.employeeName}, ${tripRef(trip)}`} onClose={onClose}>
      <form onSubmit={submit}>
        {!trip.billsSubmitted && <p className="ft-note">The bills are not marked as submitted yet. Change that in the trip before it can be Verified.</p>}
        <fieldset className="ft-fieldset">
          <legend>Checklist</legend>
          <div className="ft-form">
            {check.items.filter((i) => !i.key.startsWith('verified')).map((i) => {
              const amount = trip.expenses?.[i.key];
              return <Check key={i.key} label={amount > 0 ? `${i.label} · ${money(amount)}` : i.label} checked={form[i.key]} onChange={set(i.key)} />;
            })}
          </div>
        </fieldset>
        <div className="ft-form">
          <Text label="Verified by" value={form.verifiedBy} onChange={(v) => setForm((f) => ({ ...f, verifiedBy: v, verifiedOn: f.verifiedOn || meta.today }))} />
          <Day label="Verification date" value={form.verifiedOn} onChange={set('verifiedOn')} max={meta.today} />
          <Area label="Remarks or missing documents (optional)" value={form.remarks} onChange={set('remarks')} />
        </div>
        <p className="ft-muted" aria-live="polite">{check.done} of {check.total} checks done{check.left.length > 0 && `. Still to verify: ${check.left.join(', ')}`}</p>
        <p><Docs kind="trips" record={trip} /></p>
        <ErrorLine error={error} />
        <div className="ft-buttons">
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save checklist'}</button>
          <button type="button" className="approve-btn" onClick={onClose}>Close</button>
        </div>
      </form>
    </Modal>
  );
}
