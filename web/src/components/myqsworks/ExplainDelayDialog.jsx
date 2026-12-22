// 22 Dec 2026: Explain delay / Update delay (spec 4.4).
import { useState } from 'react';
import Modal from '../Modal.jsx';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { DELAY_REASONS } from '../../lib/qsWorkRules.js';
import { ErrorLine } from '../qsworks/QsWorksCommon.jsx';
import { dayValue, fmt, todayKey, useQsAction } from '../qsworks/qsWorksUtil.js';
import { workLabel } from './workView.js';

export default function ExplainDelayDialog({ item, onClose }) {
  const previous = dayValue(item.delay?.expected);
  const [updating] = useState(!!item.delay);
  const [form, setForm] = useState({
    reason: item.delay?.reason ?? '',
    expected: previous >= todayKey() ? previous : '',
    details: item.delay?.details ?? '',
  });
  const [error, setError] = useState('');
  const set = (k, v) => { setError(''); setForm((f) => ({ ...f, [k]: v })); };
  const save = useQsAction(
    () => qsWorksApi.reportDelay(item._id, { reason: form.reason, expected: form.expected, details: form.details.trim() }),
    { onDone: onClose },
  );
  const submit = (e) => {
    e.preventDefault();
    let message = '';
    if (!form.reason) message = 'Pick the reason.';
    else if (!form.expected) message = 'Expected completion is required.';
    else if (form.expected < todayKey()) message = 'Expected completion must be today or later.';
    else if (!form.details.trim()) message = 'Details are required.';
    setError(message);
    if (!message && !save.isPending) save.mutate();
  };
  return (
    <Modal title={`${updating ? 'Update delay' : 'Explain delay'} – ${workLabel(item)}`} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <p className="qsw-muted">{item.project?.name} · target {fmt(item.targetDate)}</p>
        <div className="form-row">
          <label className="form-label" htmlFor="mqw-delay-reason">Reason *</label>
          <select id="mqw-delay-reason" className="filter-select qsw-full" value={form.reason} onChange={(e) => set('reason', e.target.value)}>
            <option value="">Select the reason</option>
            {DELAY_REASONS.map((r) => <option key={r}>{r}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="mqw-delay-expected">Expected completion *</label>
          <input id="mqw-delay-expected" type="date" className="form-input" min={todayKey()} value={form.expected} onChange={(e) => set('expected', e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="mqw-delay-details">Details – what is holding it up and what is being done *</label>
          <textarea id="mqw-delay-details" className="form-input" rows={3} maxLength={2000} value={form.details} onChange={(e) => set('details', e.target.value)} />
        </div>
        <ErrorLine error={error || save.error} />
        <div className="qsw-row">
          <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}
