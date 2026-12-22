// 22 Dec 2026: Log work (spec 4.2), also used to correct a timesheet entry within 2 days (4.6).
import { useState } from 'react';
import Modal from '../Modal.jsx';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { ErrorLine } from '../qsworks/QsWorksCommon.jsx';
import { todayKey, useQsAction } from '../qsworks/qsWorksUtil.js';
import { workLabel } from './workView.js';

function problem(form, itemId) {
  if (!itemId) return 'Pick the work.';
  if (!form.date) return 'Date is required.';
  if (form.date > todayKey()) return 'Date cannot be in the future.';
  const hours = Number(form.hours);
  if (!(hours >= 0.25 && hours <= 16)) return 'Hours spent must be between 0.25 and 16.';
  const progress = Number(form.progress);
  if (form.progress === '' || !Number.isInteger(progress) || progress < 0 || progress > 100) return 'Progress is a whole number from 0 to 100.';
  if (!form.remark.trim()) return 'What was done is required.';
  return '';
}

// `item` for one work, `works` to pick from, or `entry` to correct.
export default function LogWorkDialog({ item, works, entry, onClose }) {
  const [pick, setPick] = useState('');
  const target = item ?? works?.find((w) => w._id === pick);
  const [form, setForm] = useState({
    date: entry?.date ?? todayKey(),
    hours: entry?.hours ?? '',
    progress: entry?.progress ?? item?.progress ?? '',
    remark: entry?.remark ?? '',
  });
  const [error, setError] = useState('');
  const set = (k, v) => { setError(''); setForm((f) => ({ ...f, [k]: v })); };
  const save = useQsAction(() => {
    const body = { date: form.date, hours: Number(form.hours), progress: Number(form.progress), remark: form.remark.trim() };
    return entry ? qsWorksApi.updateTimesheet(entry._id, body) : qsWorksApi.logWork(target._id, body);
  }, { onDone: onClose });
  const submit = (e) => {
    e.preventDefault();
    const message = problem(form, entry ? entry.itemId : target?._id);
    setError(message);
    if (!message && !save.isPending) save.mutate();
  };
  const subject = entry ? `${entry.project} – ${entry.workNo} ${entry.name}` : item ? `${item.project?.name} – ${workLabel(item)}` : '';
  return (
    <Modal title={entry ? 'Correct timesheet entry' : 'Log work'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        {subject && <p className="qsw-muted">{subject}</p>}
        {works && (
          <div className="form-row">
            <label className="form-label" htmlFor="mqw-log-work">Work *</label>
            <select id="mqw-log-work" className="filter-select qsw-full" value={pick}
              onChange={(e) => { setPick(e.target.value); set('progress', works.find((w) => w._id === e.target.value)?.progress ?? ''); }}>
              <option value="">{works.length ? 'Pick the work' : 'No work is open for logging'}</option>
              {works.map((w) => <option key={w._id} value={w._id}>{w.project?.name} – {workLabel(w)}</option>)}
            </select>
          </div>
        )}
        <div className="form-row">
          <label className="form-label" htmlFor="mqw-log-date">Date *</label>
          <input id="mqw-log-date" type="date" className="form-input" max={todayKey()} value={form.date} onChange={(e) => set('date', e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="mqw-log-hours">Hours spent *</label>
          <input id="mqw-log-hours" type="number" inputMode="decimal" step="0.25" min="0.25" max="16" className="form-input" value={form.hours} onChange={(e) => set('hours', e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="mqw-log-progress">Progress now (%)</label>
          <input id="mqw-log-progress" type="number" inputMode="numeric" step="1" min="0" max="100" className="form-input" value={form.progress} onChange={(e) => set('progress', e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="mqw-log-remark">What was done *</label>
          <textarea id="mqw-log-remark" className="form-input" rows={3} maxLength={2000} placeholder="e.g. Column and beam quantities for Blocks A–B done" value={form.remark} onChange={(e) => set('remark', e.target.value)} />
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
