// 22 Dec 2026: Project detail (spec 5.6). Buttons follow the request's `can` and the login's `level`.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Modal from '../Modal.jsx';
import StatusPill from '../StatusPill.jsx';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { PRIORITIES, QUERY_TYPES, STATUS_TONE } from '../../lib/qsWorkRules.js';
import QsDialogWorks from './QsDialogWorks.jsx';
import QsDocuments, { DocumentAddForm } from './QsDocuments.jsx';
import QsFollowUps, { EscalateForm, FollowUpAddForm } from './QsFollowUps.jsx';
import QsQueries, { QueryAddForm } from './QsQueries.jsx';
import { DtTag, ErrorLine } from './QsWorksCommon.jsx';
import { dayValue, fmt, fmtAt, roleLabel, todayKey, useQsAction } from './qsWorksUtil.js';

function Facts({ a }) {
  const dt = [['Project code', a.project?.code], ['Work order', a.project?.workOrderNo], ['Branch', a.project?.branch], ['Design stage', a.stage], ['Client', a.project?.client]];
  return (
    <dl className="qsw-grid">
      {dt.map(([k, v]) => <div key={k}><dt>{k} <DtTag /></dt><dd>{v || '—'}</dd></div>)}
      <div><dt>Allocated by (Str. TL)</dt><dd>{a.allocatedBy?.name || '—'} · {fmt(a.allocatedOn)}</dd></div>
      <div><dt>BOQ required by</dt><dd className={a.overdue ? 'qsw-overdue' : undefined}>{fmt(a.requiredBy)}{a.overdue ? ` (${a.daysLate} days late)` : ''}</dd></div>
      <div><dt>Priority</dt><dd>{a.priority || '—'}</dd></div>
      <div><dt>Pending with</dt><dd>{a.pendingWith || '—'}</dd></div>
      <div><dt>Works approved</dt><dd>{a.counts?.approved ?? 0}/{a.counts?.applicable ?? 0}</dd></div>
      {a.awaitingInput && <div><dt>Awaiting design input</dt><dd>{a.awaitingInput}</dd></div>}
      {a.returnedOn && <div><dt>Returned on</dt><dd>{fmt(a.returnedOn)}</dd></div>}
      {a.acknowledgedOn && <div><dt>Acknowledged on</dt><dd>{fmt(a.acknowledgedOn)}</dd></div>}
    </dl>
  );
}

function Actions({ a, escalateTo, onDeleted }) {
  const can = a.can ?? {};
  const [mode, setMode] = useState('');
  const [text, setText] = useState('');
  const close = () => { setMode(''); setText(''); };
  const run = useQsAction((kind) => {
    if (kind === 'hold') return qsWorksApi.hold(a._id, text.trim());
    if (kind === 'resume') return qsWorksApi.resume(a._id);
    if (kind === 'return') return qsWorksApi.returnToTl(a._id, text.trim() || undefined);
    if (kind === 'acknowledge') return qsWorksApi.acknowledge(a._id);
    return qsWorksApi.deleteRequest(a._id, text.trim());
  }, { onDone: (_r, kind) => { close(); if (kind === 'delete') onDeleted(); } });
  const open = (m) => { run.reset(); setText(''); setMode(mode === m ? '' : m); };
  if (![can.hold, can.resume, can.return, can.acknowledge, can.escalate, can.delete].some(Boolean)) return null;
  return (
    <div className="qsw-box">
      <h4>Actions</h4>
      <div className="qsw-row">
        {can.return && <button type="button" className="btn-primary" disabled={run.isPending} onClick={() => run.mutate('return')}>Return to {a.allocatedBy?.name || 'Structural Design TL'}</button>}
        {can.acknowledge && <button type="button" className="btn-primary" disabled={run.isPending} onClick={() => run.mutate('acknowledge')}>Acknowledge</button>}
        {can.hold && <button type="button" className="approve-btn" aria-expanded={mode === 'hold'} onClick={() => open('hold')}>Put on hold</button>}
        {can.resume && <button type="button" className="approve-btn" disabled={run.isPending} onClick={() => run.mutate('resume')}>Resume</button>}
        {can.escalate && <button type="button" className="approve-btn" aria-expanded={mode === 'escalate'} onClick={() => open('escalate')}>Escalate a delay</button>}
        {can.delete && <button type="button" className="qsw-btn-danger" aria-expanded={mode === 'delete'} onClick={() => open('delete')}>Delete request</button>}
      </div>
      {can.return && !mode && (
        <input className="form-input" aria-label="Return note" maxLength={2000} placeholder="Optional note to the Structural Design TL, then click Return" value={text} onChange={(e) => setText(e.target.value)} />
      )}
      {(mode === 'hold' || mode === 'delete') && (
        <div className="qsw-row">
          <input className="form-input qsw-grow" autoFocus maxLength={1000} aria-label={`Reason to ${mode} the request`}
            placeholder={mode === 'hold' ? 'Reason for the hold (required)' : 'Reason for deleting (required)'} value={text} onChange={(e) => setText(e.target.value)} />
          <button type="button" className={mode === 'hold' ? 'btn-primary' : 'qsw-btn-danger'} disabled={run.isPending || !text.trim()} onClick={() => run.mutate(mode)}>
            {mode === 'hold' ? 'Confirm hold' : 'Confirm delete'}
          </button>
          <button type="button" className="approve-btn" onClick={close}>Cancel</button>
        </div>
      )}
      {mode === 'escalate' && <EscalateForm requestId={a._id} escalateTo={escalateTo} onDone={close} />}
      <ErrorLine error={run.error} />
    </div>
  );
}

function Settings({ a }) {
  const [draft, setDraft] = useState({});
  const saved = { requiredBy: dayValue(a.requiredBy), priority: a.priority ?? 'Medium', awaitingInput: a.awaitingInput ?? '' };
  const form = { ...saved, ...draft };
  const changes = Object.fromEntries(Object.entries(draft).filter(([k, v]) => v !== saved[k] && (k !== 'requiredBy' || v)));
  const save = useQsAction(() => qsWorksApi.settings(a._id, changes), { onDone: () => setDraft({}) });
  const set = (k, v) => { save.reset(); setDraft((d) => ({ ...d, [k]: v })); };
  return (
    <div className="qsw-box">
      <h4>QS Head settings</h4>
      <div className="qsw-row">
        <label className="qsw-filter"><span className="qsw-filter-label">Required by</span>
          <input type="date" className="form-input" min={todayKey()} value={form.requiredBy} onChange={(e) => set('requiredBy', e.target.value)} /></label>
        <label className="qsw-filter"><span className="qsw-filter-label">Priority</span>
          <select className="filter-select" value={form.priority} onChange={(e) => set('priority', e.target.value)}>
            {!PRIORITIES.includes(form.priority) && <option>{form.priority}</option>}
            {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
          </select></label>
        <label className="qsw-filter"><span className="qsw-filter-label">Awaiting design input</span>
          <select className="filter-select" value={form.awaitingInput} onChange={(e) => set('awaitingInput', e.target.value)}>
            <option value="">None</option>
            {QUERY_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select></label>
        <button type="button" className="btn-primary" disabled={save.isPending || !Object.keys(changes).length} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save'}</button>
        {save.isSuccess && <span className="qsw-saved" role="status">Saved</span>}
      </div>
      <ErrorLine error={save.error} />
    </div>
  );
}

function CommentForm({ requestId }) {
  const [text, setText] = useState('');
  const add = useQsAction(() => qsWorksApi.addComment(requestId, text.trim()), { onDone: () => setText('') });
  return (
    <div className="qsw-box">
      <div className="qsw-row">
        <input className="form-input qsw-grow" aria-label="Comment" maxLength={2000} placeholder="Add a comment to the activity log" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="button" className="approve-btn" disabled={add.isPending || !text.trim()} onClick={() => add.mutate()}>{add.isPending ? 'Adding…' : 'Add comment'}</button>
      </div>
      <ErrorLine error={add.error} />
    </div>
  );
}

function Detail({ d, meta, onDeleted }) {
  const a = d.item;
  const isHead = meta?.level === 'head';
  const allocator = a.allocatedBy?._id === meta?._id;
  const canWrite = isHead || allocator;
  const editable = !!a.can?.allot;
  // A completed request takes no new follow-ups or queries; a deleted one takes nothing.
  const open = !['Completed', 'Cancelled'].includes(a.status);
  const kept = a.status !== 'Cancelled';
  return (
    <div>
      <div className="qsw-row">
        <StatusPill tone={STATUS_TONE[a.status]}>{a.status}</StatusPill>
        {a.overdue && <StatusPill tone="rust">Overdue</StatusPill>}
        <span className="qsw-sub">{a.number}</span>
      </div>
      <Facts a={a} />
      <div className="qsw-filter-label">Scope / instructions from Structural Design</div>
      <p className="qsw-pre">{a.scope || '—'}</p>
      {a.returnNote && <div className="qsw-note">Return note: {a.returnNote}</div>}
      <div className="qsw-dialog-cols">
        <Actions a={a} escalateTo={meta?.escalateTo} onDeleted={onDeleted} />
        {a.can?.settings && <Settings a={a} />}
      </div>
      <QsDialogWorks requestId={a._id} works={d.works ?? []} engineers={meta?.engineers ?? []} messages={d.messages ?? []} editable={editable} isHead={isHead} />

      <h3 className="qsw-h3">Follow-ups</h3>
      {isHead && open && <FollowUpAddForm requestId={a._id} />}
      <QsFollowUps rows={d.followUps} requestId={a._id} canEdit={isHead} canEscalate={() => !!a.can?.escalate} escalateTo={meta?.escalateTo} />

      <h3 className="qsw-h3">Design-team queries</h3>
      {isHead && open && <QueryAddForm requestId={a._id} />}
      <QsQueries rows={d.queries} requestId={a._id} canRespond={allocator} canClose={isHead} />

      <h3 className="qsw-h3">Documents</h3>
      {canWrite && kept && <DocumentAddForm requestId={a._id} />}
      <QsDocuments rows={d.documents} requestId={a._id} canDelete={(doc) => kept && (isHead || (canWrite && doc.by === meta?._id))} />

      {!!d.escalations?.length && (
        <>
          <h3 className="qsw-h3">Escalations</h3>
          <div className="qsw-scroll">
            <table className="data fu-stack">
              <thead><tr><th>Escalated to</th><th>Reason</th><th>By</th><th>Status</th></tr></thead>
              <tbody>
                {d.escalations.map((x) => (
                  <tr key={x._id}>
                    <td data-label="Escalated to">{x.toName || '—'}<div className="qsw-sub">{roleLabel(x.toRole)}</div></td>
                    <td data-label="Reason" className="qsw-wrap">{x.reason}</td>
                    <td data-label="By">{x.byName || '—'}<div className="qsw-sub">{fmtAt(x.at)}</div></td>
                    <td data-label="Status"><StatusPill tone={x.status === 'Open' ? 'rust' : 'forest'}>{x.status}</StatusPill></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3 className="qsw-h3">Activity log</h3>
      {canWrite && kept && <CommentForm requestId={a._id} />}
      {d.log?.length ? (
        <div className="qsw-scroll">
          <table className="data fu-stack">
            <thead><tr><th>When</th><th>Action</th><th>Work</th><th>Details</th><th>By</th></tr></thead>
            <tbody>
              {d.log.map((h) => (
                <tr key={h._id}>
                  <td data-label="When">{fmtAt(h.at)}</td>
                  <td data-label="Action">{h.action}</td>
                  <td data-label="Work">{h.workNo || '—'}</td>
                  <td data-label="Details" className="qsw-pre qsw-wrap">{h.note || '—'}</td>
                  <td data-label="By">{h.byName || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="qsw-empty">No activity yet.</p>}
    </div>
  );
}

export default function QsWorksProjectDialog({ id, meta, onClose }) {
  const q = useQuery({ queryKey: ['qs-works', 'request', id], queryFn: () => qsWorksApi.requestDetail(id) });
  const d = q.data;
  return (
    <Modal title={d?.item?.project?.name || 'Project detail'} onClose={onClose} wide>
      <div className="qsw-dialog">
        {!d && !q.error && <p role="status">Loading…</p>}
        <ErrorLine error={q.error} />
        {d && <Detail d={d} meta={meta} onDeleted={onClose} />}
      </div>
    </Modal>
  );
}
