// 22 Dec 2026: the QS Head's Approve / Revise / Reopen on one work, and a reply to its engineer.
import { useState } from 'react';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { ErrorLine } from './QsWorksCommon.jsx';
import { CHECK_STATUSES, useQsAction } from './qsWorksUtil.js';

export default function QsCheckActions({ item }) {
  const [mode, setMode] = useState('');
  const [remarks, setRemarks] = useState('');
  const close = () => { setMode(''); setRemarks(''); };
  const approve = useQsAction(() => qsWorksApi.approve(item._id));
  const send = useQsAction(
    () => (mode === 'reopen' ? qsWorksApi.reopen : qsWorksApi.revise)(item._id, remarks.trim()),
    { onDone: close },
  );
  const checking = CHECK_STATUSES.includes(item.status);
  if (!checking && item.status !== 'Approved') return null;
  const busy = approve.isPending || send.isPending;
  return (
    <div className="qsw-actions">
      {!mode && (
        <div className="qsw-row">
          {checking && <button type="button" className="qsw-btn-approve" disabled={busy} onClick={() => approve.mutate()}>{approve.isPending ? 'Approving…' : 'Approve'}</button>}
          {checking && <button type="button" className="qsw-btn-danger" disabled={busy} onClick={() => setMode('revise')}>Revise</button>}
          {!checking && <button type="button" className="qsw-btn-danger" disabled={busy} onClick={() => setMode('reopen')}>Reopen</button>}
        </div>
      )}
      {mode && (
        <div>
          <textarea className="form-input" rows={2} maxLength={1000} autoFocus aria-label={`Remarks for ${item.workNo} ${item.name}`}
            placeholder="Remarks (required) – what must be corrected" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          <div className="qsw-row">
            <button type="button" className="qsw-btn-danger" disabled={busy || !remarks.trim()} onClick={() => send.mutate()}>
              {send.isPending ? 'Sending…' : mode === 'reopen' ? 'Reopen work' : 'Send back'}
            </button>
            <button type="button" className="approve-btn" disabled={busy} onClick={close}>Cancel</button>
          </div>
        </div>
      )}
      <ErrorLine error={approve.error || send.error} />
    </div>
  );
}

export function QsItemMessage({ item }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const send = useQsAction(() => qsWorksApi.itemMessage(item._id, text.trim()), { onDone: () => { setText(''); setOpen(false); } });
  return (
    <div className="qsw-actions">
      {!open && (
        <div className="qsw-row">
          <button type="button" className="qsw-link" onClick={() => { send.reset(); setOpen(true); }}>Message engineer</button>
          {send.isSuccess && <span className="qsw-saved" role="status">Sent</span>}
        </div>
      )}
      {open && (
        <div className="qsw-row">
          <input className="form-input qsw-grow" autoFocus maxLength={2000} aria-label={`Message to the engineer on ${item.workNo}`}
            placeholder={`Message to ${item.engineer?.name ?? 'the engineer'}`} value={text} onChange={(e) => setText(e.target.value)} />
          <button type="button" className="approve-btn" disabled={send.isPending || !text.trim()} onClick={() => send.mutate()}>{send.isPending ? 'Sending…' : 'Send'}</button>
          <button type="button" className="qsw-link" onClick={() => setOpen(false)}>Cancel</button>
        </div>
      )}
      <ErrorLine error={send.error} />
    </div>
  );
}
