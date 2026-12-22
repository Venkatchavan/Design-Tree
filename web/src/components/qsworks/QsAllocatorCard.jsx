// 22 Dec 2026: a works request on the QS Allocation page: progress, open queries, hand-back.
import { useState } from 'react';
import StatusPill from '../StatusPill.jsx';
import { qsAllocationApi } from '../../lib/qsAllocationApi.js';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { STATUS_TONE } from '../../lib/qsWorkRules.js';
import { QueryReply } from './QsQueries.jsx';
import { Bar, ErrorLine } from './QsWorksCommon.jsx';
import { fmt, isQueryOpen, useQsAction } from './qsWorksUtil.js';

// The old cancel endpoint still applies to a works request until something is allotted.
function CancelRequest({ id }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const cancel = useQsAction(() => qsAllocationApi.cancel(id, reason.trim()));
  if (!open) return <button type="button" className="approve-btn" onClick={() => setOpen(true)}>Cancel allocation</button>;
  return (
    <>
      <input className="form-input qsw-grow" autoFocus maxLength={2000} aria-label="Reason for cancelling" placeholder="Reason for cancelling (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
      <button type="button" className="qsw-btn-danger" disabled={cancel.isPending || !reason.trim()} onClick={() => cancel.mutate()}>Confirm cancel</button>
      <button type="button" className="approve-btn" onClick={() => setOpen(false)}>Keep it</button>
      <ErrorLine error={cancel.error} />
    </>
  );
}

// `row` is the QS works overview row; `allocation` is the same request from the allocation list.
export default function QsAllocatorCard({ row, allocation, queries, userId, children }) {
  const acknowledge = useQsAction(() => qsWorksApi.acknowledge(row._id));
  const allocator = row.allocatedBy?._id === userId;
  const open = queries.filter((q) => q.request?._id === row._id && isQueryOpen(q));
  const { approved = 0, applicable = 0 } = row.counts ?? {};
  const cancellable = allocation?.can?.cancel && row.status === 'New – awaiting allotment' && !row.engineers?.length;
  return (
    <div className="qsw-box">
      <div className="qsw-row">
        <b>{row.project?.name}</b>
        <span className="qsw-sub">{[row.number, row.project?.code, row.stage].filter(Boolean).join(' · ')}</span>
        <StatusPill tone={STATUS_TONE[row.status]}>{row.status}</StatusPill>
      </div>
      <Bar value={approved} max={applicable} />
      <div className="qsw-sub">
        Works approved {approved}/{applicable} · Required by {fmt(row.requiredBy)}
        {row.overdue && <span className="qsw-overdue"> ({row.daysLate} days late)</span>} · Pending with {row.pendingWith}
      </div>
      {row.returnedOn && (
        <div className="qsw-note">
          Returned{row.returnedByName ? ` by ${row.returnedByName}` : ''} on {fmt(row.returnedOn)}{row.returnNote ? `: ${row.returnNote}` : ''}
        </div>
      )}
      {open.map((q) => (
        <div key={q._id} className="qsw-alert-row">
          <b>{q.type}</b>: <span className="qsw-pre">{q.text}</span>
          <div className="qsw-sub">{q.raisedByName}{q.dueDate ? ` · due ${fmt(q.dueDate)}` : ''}</div>
          {q.response && <div className="qsw-pre">Response: {q.response}</div>}
          {allocator && <QueryReply requestId={row._id} query={q} />}
        </div>
      ))}
      <div className="qsw-row">
        {row.can?.acknowledge && (
          <button type="button" className="btn-primary" disabled={acknowledge.isPending} onClick={() => acknowledge.mutate()}>
            {acknowledge.isPending ? 'Acknowledging…' : 'Acknowledge'}
          </button>
        )}
        {cancellable && <CancelRequest id={row._id} />}
        {children}
      </div>
      <ErrorLine error={acknowledge.error} />
    </div>
  );
}
