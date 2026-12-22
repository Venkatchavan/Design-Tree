// 22 Dec 2026: follow-up log (spec 5.7) with add, update, close and escalate.
import { useState } from 'react';
import StatusPill from '../StatusPill.jsx';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { ErrorLine } from './QsWorksCommon.jsx';
import { dayValue, fmt, roleLabel, todayKey, useQsAction } from './qsWorksUtil.js';

export function EscalateForm({ requestId, escalateTo, onDone }) {
  const [form, setForm] = useState({ to: '', reason: '' });
  const send = useQsAction(
    () => qsWorksApi.escalate(requestId, { to: form.to, reason: form.reason.trim() }),
    { onDone: () => { setForm({ to: '', reason: '' }); onDone?.(); } },
  );
  return (
    <div>
      <div className="qsw-row">
        <select className="filter-select" aria-label="Escalate to" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })}>
          <option value="">Escalate to…</option>
          {(escalateTo ?? []).map((u) => <option key={u._id} value={u._id}>{u.name} · {roleLabel(u.role)}</option>)}
        </select>
        <input className="form-input qsw-grow" aria-label="Reason for escalation" maxLength={2000} placeholder="Reason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
        <button type="button" className="btn-primary" disabled={send.isPending || !form.to || !form.reason.trim()} onClick={() => send.mutate()}>{send.isPending ? 'Escalating…' : 'Escalate'}</button>
      </div>
      <ErrorLine error={send.error} />
    </div>
  );
}

// `requestId` is fixed inside the project dialog; on the dashboard the head picks from `projects`.
export function FollowUpAddForm({ requestId, projects }) {
  const [pick, setPick] = useState('');
  const [form, setForm] = useState({ subject: '', remarks: '', due: '' });
  const target = requestId ?? pick;
  const add = useQsAction(
    () => qsWorksApi.addFollowUp(target, { subject: form.subject.trim(), due: form.due, ...(form.remarks.trim() ? { remarks: form.remarks.trim() } : {}) }),
    { onDone: () => { setForm({ subject: '', remarks: '', due: '' }); setPick(''); } },
  );
  return (
    <div className="qsw-box">
      <div className="qsw-row">
        {!requestId && (
          <select className="filter-select" aria-label="Follow-up project" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Project…</option>
            {(projects ?? []).map((r) => <option key={r._id} value={r._id}>{r.project?.name} · {r.number}</option>)}
          </select>
        )}
        <input className="form-input qsw-grow" aria-label="Follow-up subject" maxLength={300} placeholder="Subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
        <input className="form-input qsw-grow" aria-label="Follow-up remarks" maxLength={1000} placeholder="Remarks" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
        <label className="qsw-inline-label">Due
          <input type="date" className="form-input" min={todayKey()} value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} />
        </label>
        <button type="button" className="btn-primary" disabled={add.isPending || !target || !form.subject.trim() || !form.due} onClick={() => add.mutate()}>{add.isPending ? 'Adding…' : 'Add follow-up'}</button>
      </div>
      <ErrorLine error={add.error} />
    </div>
  );
}

function Row({ f, requestId, showProject, canEdit, canEscalate, escalateTo, onOpen }) {
  const [draft, setDraft] = useState({});
  const [escalating, setEscalating] = useState(false);
  const rid = requestId ?? f.requestId;
  const open = f.status === 'Open';
  const actionTaken = draft.actionTaken ?? f.actionTaken ?? '';
  const revisedDue = draft.revisedDue ?? dayValue(f.revisedDue);
  const update = useQsAction((body) => qsWorksApi.updateFollowUp(rid, f._id, body), { onDone: () => setDraft({}) });
  const changes = {
    ...(actionTaken.trim() && actionTaken.trim() !== (f.actionTaken ?? '') ? { actionTaken: actionTaken.trim() } : {}),
    ...(revisedDue && revisedDue !== dayValue(f.revisedDue) ? { revisedDue } : {}),
  };
  const editable = canEdit && open;
  const columns = (showProject ? 8 : 7) + (canEdit ? 1 : 0);
  return (
    <>
      <tr>
        <td data-label="Due">{fmt(f.due)}</td>
        {showProject && (
          <td data-label="Project">
            <button type="button" className="qsw-link" onClick={() => onOpen(rid)}>{f.project?.name || f.number}</button>
          </td>
        )}
        <td data-label="Subject">{f.subject || f.workNo || '—'}<div className="qsw-sub">{[f.auto ? 'Automatic' : '', f.ownerName].filter(Boolean).join(' · ')}</div></td>
        <td data-label="Remarks" className="qsw-wrap">{f.remarks || '—'}</td>
        <td data-label="Action taken">
          {editable
            ? <input className="form-input qsw-row-input" aria-label="Action taken" maxLength={1000} value={actionTaken} onChange={(e) => setDraft((d) => ({ ...d, actionTaken: e.target.value }))} />
            : (f.actionTaken || '—')}
        </td>
        <td data-label="Revised deadline">
          {editable
            ? <input type="date" className="form-input qsw-row-input" aria-label="Revised deadline" value={revisedDue} onChange={(e) => setDraft((d) => ({ ...d, revisedDue: e.target.value }))} />
            : fmt(f.revisedDue)}
        </td>
        <td data-label="State"><StatusPill tone={open ? 'amber' : 'forest'}>{open ? 'Open' : 'Closed'}</StatusPill></td>
        {canEdit && (
          <td data-label={open ? 'Actions' : ''}>
            {open && (
              <div className="qsw-row">
                <button type="button" className="approve-btn" disabled={update.isPending || !Object.keys(changes).length} onClick={() => update.mutate(changes)}>Save</button>
                <button type="button" className="approve-btn" disabled={update.isPending} onClick={() => update.mutate({ ...changes, close: true })}>Close</button>
                {canEscalate && <button type="button" className="qsw-btn-danger" aria-expanded={escalating} onClick={() => setEscalating((v) => !v)}>Escalate</button>}
              </div>
            )}
            <ErrorLine error={update.error} />
          </td>
        )}
      </tr>
      {escalating && open && (
        <tr>
          <td colSpan={columns}><EscalateForm requestId={rid} escalateTo={escalateTo} onDone={() => setEscalating(false)} /></td>
        </tr>
      )}
    </>
  );
}

export default function QsFollowUps({ rows, requestId, showProject, canEdit, canEscalate, escalateTo, onOpen }) {
  if (!rows?.length) return <p className="qsw-empty">No follow-ups.</p>;
  return (
    <div className="qsw-scroll">
      <table className="data fu-stack">
        <thead>
          <tr>
            <th>Due</th>{showProject && <th>Project</th>}<th>Subject</th><th>Remarks</th><th>Action taken</th><th>Revised deadline</th><th>State</th>
            {canEdit && <th>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => (
            <Row key={f._id} f={f} requestId={requestId} showProject={showProject} canEdit={canEdit}
              canEscalate={canEscalate?.(requestId ?? f.requestId)} escalateTo={escalateTo} onOpen={onOpen} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
