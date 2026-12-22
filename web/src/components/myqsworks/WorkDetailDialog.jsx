// 22 Dec 2026: one work with its history, hours, messages to the QS Head and design queries.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Modal from '../Modal.jsx';
import StatusPill from '../StatusPill.jsx';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { STATUS_TONE, itemLabel } from '../../lib/qsWorkRules.js';
import { QueryAddForm } from '../qsworks/QsQueries.jsx';
import { ErrorLine, LinkText } from '../qsworks/QsWorksCommon.jsx';
import { fmt, fmtAt, useQsAction } from '../qsworks/qsWorksUtil.js';
import WorkActions from './WorkActions.jsx';
import { targetPassed, workLabel } from './workView.js';

function MessageForm({ itemId }) {
  const [text, setText] = useState('');
  const send = useQsAction(() => qsWorksApi.messageHead(itemId, text.trim()), { onDone: () => setText('') });
  return (
    <>
      <div className="qsw-row">
        <input className="form-input qsw-grow" aria-label="Message the QS Head" maxLength={2000} placeholder="Message the QS Head" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="button" className="approve-btn" disabled={send.isPending || !text.trim()} onClick={() => send.mutate()}>{send.isPending ? 'Sending…' : 'Send'}</button>
      </div>
      <ErrorLine error={send.error} />
    </>
  );
}

function Body({ data, readOnly, onAction }) {
  const { item, log, messages, timesheet } = data;
  const writable = !readOnly && !item.locked;
  const facts = [
    ['Project', item.project?.name], ['Stage', item.stage], ['Start', fmt(item.startDate)], ['Target', fmt(item.targetDate)],
    ['Progress', `${item.progress}%`], ['Hours logged', `${item.hours} h`], ['BOQ required by', fmt(item.request?.requiredBy)], ['Request status', item.request?.status],
  ];
  return (
    <div className="qsw-dialog">
      <div className="qsw-row">
        <StatusPill tone={STATUS_TONE[item.status]}>{itemLabel(item)}</StatusPill>
        {targetPassed(item) && <StatusPill tone="rust">{item.daysLate} days late</StatusPill>}
        {item.delayUnexplained && <StatusPill tone="rust">Delay not explained</StatusPill>}
      </div>
      <WorkActions item={item} readOnly={readOnly} onAction={onAction} />
      <dl className="qsw-grid">
        {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
      </dl>
      <div className="qsw-filter-label">Instructions</div>
      <p className="qsw-pre">{item.instructions || '—'}</p>
      {item.headRemark && <div className="mqw-remark-box"><b>QS Head’s remark</b><div>{item.headRemark}</div></div>}
      {item.engineerNote && <p className="qsw-pre"><b>Submitted note:</b> {item.engineerNote}</p>}
      {item.outputLink && <p className="qsw-pre"><b>Output:</b> <LinkText link={item.outputLink} /></p>}
      {item.selfCheckedAt && <p className="qsw-saved">✓ Self-checked {fmtAt(item.selfCheckedAt)}</p>}
      {item.lateReason && <p className="qsw-pre"><b>Late reason:</b> {item.lateReason}</p>}
      {item.delay && <div className="qsw-note">Delay: {item.delay.reason} · expected {fmt(item.delay.expected)} – {item.delay.details}</div>}

      <h3 className="qsw-h3">Messages</h3>
      {messages.map((m) => <div key={m._id} className="qsw-alert-row"><b>{m.fromName}</b> <span className="qsw-sub">{fmtAt(m.at)}</span><div className="qsw-pre">{m.text}</div></div>)}
      {!messages.length && <p className="qsw-empty">No messages.</p>}
      {writable && <MessageForm itemId={item._id} />}

      {writable && (
        <>
          <h3 className="qsw-h3">Raise a design query to the Structural Design TL</h3>
          <QueryAddForm requestId={item.request?._id} />
        </>
      )}

      <h3 className="qsw-h3">Hours and progress</h3>
      {timesheet.length ? (
        <div className="qsw-scroll">
          <table className="data fu-stack">
            <thead><tr><th>Date</th><th>Hours</th><th>Progress</th><th>What was done</th><th>By</th></tr></thead>
            <tbody>
              {timesheet.map((t) => (
                <tr key={t._id}>
                  <td data-label="Date">{fmt(t.date)}</td>
                  <td data-label="Hours">{t.hours}</td>
                  <td data-label="Progress">{t.progress}%</td>
                  <td data-label="What was done" className="qsw-wrap">{t.remark}</td>
                  <td data-label="By">{t.byName || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="qsw-empty">No hours logged.</p>}

      <h3 className="qsw-h3">History</h3>
      {log.length ? (
        <div className="qsw-scroll">
          <table className="data fu-stack">
            <thead><tr><th>When</th><th>Action</th><th>Details</th><th>By</th></tr></thead>
            <tbody>
              {log.map((h) => (
                <tr key={h._id}>
                  <td data-label="When">{fmtAt(h.at)}</td>
                  <td data-label="Action">{h.action}</td>
                  <td data-label="Details" className="qsw-wrap qsw-pre">{h.note || '—'}</td>
                  <td data-label="By">{h.byName || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="qsw-empty">No history yet.</p>}
    </div>
  );
}

export default function WorkDetailDialog({ itemId, engineer, readOnly, onClose, onAction }) {
  const q = useQuery({
    queryKey: ['qs-works', 'my', 'work', itemId, engineer],
    queryFn: () => qsWorksApi.myWork(itemId),
  });
  return (
    <Modal title={q.data ? workLabel(q.data.item) : 'Work detail'} onClose={onClose} wide>
      {!q.data && !q.error && <p role="status">Loading…</p>}
      <ErrorLine error={q.error} />
      {q.data && <Body data={q.data} readOnly={readOnly} onAction={onAction} />}
    </Modal>
  );
}
