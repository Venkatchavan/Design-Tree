// 22 Dec 2026: Submit for check / Resubmit (spec 4.3).
import { useState } from 'react';
import Modal from '../Modal.jsx';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { ErrorLine } from '../qsworks/QsWorksCommon.jsx';
import { fmt, useQsAction } from '../qsworks/qsWorksUtil.js';
import { targetPassed, workLabel } from './workView.js';

const SELF_CHECK = 'I have self-checked this work against the latest drawings and the QS Head’s instructions.';
const SELF_CHECK_AGAIN = 'I have self-checked this work and addressed every point in the QS Head’s remark.';

export default function SubmitDialog({ item, onClose }) {
  // Fixed when the dialog opens, so it does not change while the saved work reloads.
  const [{ again, late }] = useState(() => ({ again: item.status === 'Revise', late: targetPassed(item) }));
  const [form, setForm] = useState({ text: '', outputLink: '', lateReason: '', selfChecked: false });
  const [error, setError] = useState('');
  const set = (k, v) => { setError(''); setForm((f) => ({ ...f, [k]: v })); };
  const save = useQsAction(() => {
    const body = {
      ...(form.outputLink.trim() ? { outputLink: form.outputLink.trim() } : {}),
      ...(late ? { lateReason: form.lateReason.trim() } : {}),
      selfChecked: true,
    };
    if (again) return qsWorksApi.resubmitWork(item._id, { ...body, corrected: form.text.trim() });
    return qsWorksApi.submitWork(item._id, { ...body, ...(form.text.trim() ? { note: form.text.trim() } : {}) });
  }, { onDone: onClose });
  const submit = (e) => {
    e.preventDefault();
    let message = '';
    if (again && !form.text.trim()) message = 'Write what you corrected.';
    else if (late && !form.lateReason.trim()) message = 'Give the reason for submitting after the target date.';
    else if (!form.selfChecked) message = 'Tick the self-check confirmation.';
    setError(message);
    if (!message && !save.isPending) save.mutate();
  };
  return (
    <Modal title={`${again ? 'Resubmit' : 'Submit for check'} – ${workLabel(item)}`} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <p className="qsw-muted">{item.project?.name} · target {fmt(item.targetDate)}</p>
        {again && <div className="mqw-remark-box"><b>QS Head’s remark (R{item.revisionNo})</b><div>{item.headRemark}</div></div>}
        <div className="form-row">
          <label className="form-label" htmlFor="mqw-submit-text">{again ? 'What did you correct? *' : 'Note for the QS Head (what is attached, assumptions, open points)'}</label>
          <textarea id="mqw-submit-text" className="form-input" rows={3} maxLength={2000} value={form.text} onChange={(e) => set('text', e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="mqw-submit-link">Output file / link (optional)</label>
          <input id="mqw-submit-link" className="form-input" maxLength={2000} placeholder="e.g. \\server\QS\project\BOQ_R0.xlsx or https://…" value={form.outputLink} onChange={(e) => set('outputLink', e.target.value)} />
        </div>
        {late && (
          <div className="form-row">
            <label className="form-label" htmlFor="mqw-submit-late">Reason for submitting after the target date *</label>
            <textarea id="mqw-submit-late" className="form-input" rows={2} maxLength={2000} value={form.lateReason} onChange={(e) => set('lateReason', e.target.value)} />
          </div>
        )}
        <label className="mqw-check">
          <input type="checkbox" checked={form.selfChecked} onChange={(e) => set('selfChecked', e.target.checked)} />
          <span>{again ? SELF_CHECK_AGAIN : SELF_CHECK} *</span>
        </label>
        <ErrorLine error={error || save.error} />
        <div className="qsw-row">
          <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : again ? 'Resubmit' : 'Submit'}</button>
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}
