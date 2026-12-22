// 22 Dec 2026: design-team queries (spec 5.9): raise, reply (allocating TL) and close.
import { useState } from 'react';
import StatusPill from '../StatusPill.jsx';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { QUERY_TYPES } from '../../lib/qsWorkRules.js';
import { ErrorLine } from './QsWorksCommon.jsx';
import { fmt, isQueryOpen, todayKey, useQsAction } from './qsWorksUtil.js';

export function QueryAddForm({ requestId, projects }) {
  const [pick, setPick] = useState('');
  const [form, setForm] = useState({ type: QUERY_TYPES[0], text: '', dueDate: '' });
  const target = requestId ?? pick;
  const add = useQsAction(
    () => qsWorksApi.addQuery(target, { type: form.type, text: form.text.trim(), ...(form.dueDate ? { dueDate: form.dueDate } : {}) }),
    { onDone: () => { setForm((f) => ({ ...f, text: '', dueDate: '' })); setPick(''); } },
  );
  return (
    <div className="qsw-box">
      <div className="qsw-row">
        {!requestId && (
          <select className="filter-select" aria-label="Query project" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Project…</option>
            {(projects ?? []).map((r) => <option key={r._id} value={r._id}>{r.project?.name} · {r.number}</option>)}
          </select>
        )}
        <select className="filter-select" aria-label="Query type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
          {QUERY_TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
        <input className="form-input qsw-grow" aria-label="Query details" maxLength={2000} placeholder="Details" value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
        <label className="qsw-inline-label">Due
          <input type="date" className="form-input" min={todayKey()} value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
        </label>
        <button type="button" className="btn-primary" disabled={add.isPending || !target || !form.text.trim()} onClick={() => add.mutate()}>{add.isPending ? 'Raising…' : 'Raise query'}</button>
      </div>
      {add.isSuccess && <div className="qsw-saved" role="status">Query raised. The Structural Design TL is notified.</div>}
      <ErrorLine error={add.error} />
    </div>
  );
}

export function QueryReply({ requestId, query }) {
  const [text, setText] = useState('');
  const send = useQsAction(() => qsWorksApi.respondQuery(requestId, query._id, text.trim()), { onDone: () => setText('') });
  return (
    <div>
      <div className="qsw-row">
        <input className="form-input qsw-grow" aria-label={`Response to ${query.type} query`} maxLength={2000} placeholder="Response" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="button" className="approve-btn" disabled={send.isPending || !text.trim()} onClick={() => send.mutate()}>{send.isPending ? 'Sending…' : 'Reply'}</button>
      </div>
      <ErrorLine error={send.error} />
    </div>
  );
}

function CloseButton({ requestId, query }) {
  const close = useQsAction(() => qsWorksApi.closeQuery(requestId, query._id));
  return (
    <>
      <button type="button" className="approve-btn" disabled={close.isPending} onClick={() => close.mutate()}>{close.isPending ? 'Closing…' : 'Close'}</button>
      <ErrorLine error={close.error} />
    </>
  );
}

export default function QsQueries({ rows, requestId, showProject, canRespond, canClose, onOpen }) {
  if (!rows?.length) return <p className="qsw-empty">No design-team queries.</p>;
  return (
    <div className="qsw-scroll">
      <table className="data fu-stack">
        <thead>
          <tr>
            <th>Raised</th>{showProject && <th>Project</th>}<th>Type</th><th>Details</th><th>Due</th><th>Structural team response</th><th>State</th>
            {canClose && <th>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((q) => {
            const rid = requestId ?? q.request?._id;
            const open = isQueryOpen(q);
            return (
              <tr key={q._id}>
                <td data-label="Raised">{fmt(q.at)}<div className="qsw-sub">{q.raisedByName}</div></td>
                {showProject && (
                  <td data-label="Project"><button type="button" className="qsw-link" onClick={() => onOpen(rid)}>{q.project?.name || q.request?.number}</button></td>
                )}
                <td data-label="Type">{q.type || '—'}</td>
                <td data-label="Details" className="qsw-wrap">{q.text || '—'}</td>
                <td data-label="Due">{fmt(q.dueDate)}</td>
                <td data-label="Structural team response" className="qsw-wrap">
                  {q.response && <div>{q.response}</div>}
                  {canRespond && open ? <QueryReply requestId={rid} query={q} /> : (!q.response && '—')}
                </td>
                <td data-label="State"><StatusPill tone={q.state === 'Open' ? 'amber' : 'forest'}>{q.state}</StatusPill></td>
                {canClose && <td data-label={open ? 'Actions' : ''}>{open && <CloseButton requestId={rid} query={q} />}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
