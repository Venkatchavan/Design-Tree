// 29 Dec 2026: Green Building project details (spec 4.6, figure 7). Shared by the Technical Director pages and the
// PM / Sr. Manager pages: every button follows `can` from the API, so a member sees only what they may do.
import { useEffect, useRef, useState } from 'react';
import { gbsApi, useGbsAction, useProject } from '../../lib/gbsApi.js';
import { LEAD_ROLES, fmtDay, plural } from '../../lib/gbsRules.js';
import Modal from '../Modal.jsx';
import AllocationForm from './AllocationForm.jsx';
import { DailyWork, History, PostUpdate, SiteReports } from './ProjectParts.jsx';
import { ErrorLine, GbsStatus } from './ui.jsx';

const NOTE_MAX = 2000;

function Progress({ d }) {
  const p = d.project;
  const states = { done: 'done', current: 'current', upcoming: 'not started' };
  return (
    <>
      <ol className="gbs-steps" aria-label="Stage progress">
        {d.stages.map((s) => (
          <li key={s.no} className={`gbs-step ${s.state}${p.onHold && s.state === 'current' ? ' hold' : ''}`} title={`${s.no}. ${s.name}`}>
            <span className="gbs-sr">Stage {s.no}, {s.name}: {states[s.state]}</span>
          </li>
        ))}
      </ol>
      <div className="gbs-stage-line">
        <h3 className="gbs-h3">{p.completedAt ? `All ${d.stages.length} stages done` : `Stage ${p.stage} of ${d.stages.length}: ${p.stageName}`}</h3>
        <GbsStatus status={p.status}>{p.statusText}</GbsStatus>
      </div>
    </>
  );
}

function Team({ p }) {
  const lead = (role) => (p.leadRole === role ? ' (Project Lead)' : '');
  return (
    <dl className="gbs-team">
      <div><dt>{LEAD_ROLES.pm}</dt><dd>{p.pmName ? `${p.pmName}${lead('pm')}` : 'Not chosen'}</dd></div>
      <div><dt>{LEAD_ROLES.sm}</dt><dd>{p.smName ? `${p.smName}${lead('sm')}` : 'Not chosen'}</dd></div>
    </dl>
  );
}

function taskOwner(t) {
  if (t.kind !== 'normal' && t.done) return t.doneOn ? `Done on ${fmtDay(t.doneOn)}.` : 'Done.';
  if (t.kind === 'milestone') return 'Done when the final rating is saved.';
  if (t.kind === 'auto') return t.usualRole === 'admin' ? 'Done when the project is logged in DT-MIS.' : 'Done when the Project Lead is chosen.';
  const parts = [t.assigneeName ? `Allocated to ${t.assigneeName}` : 'Not allocated'];
  if (t.dueDate) parts.push(`due ${fmtDay(t.dueDate)}`);
  return parts.join(', ');
}

function Tasks({ d, onChange }) {
  const p = d.project;
  const { busy, error, run } = useGbsAction();
  const tasks = d.tasks.filter((t) => t.stage === (p.completedAt ? d.stages.length : p.stage));
  // The box shows the new state at once; it goes back to what is saved if the save fails.
  const [pending, setPending] = useState({});
  const toggle = async (t) => {
    setPending((all) => ({ ...all, [t.key]: !t.done }));
    await run(() => gbsApi.done(p.id, t.stage, t.key, { done: !t.done, __v: p.__v }));
    setPending((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== t.key)));
  };
  return (
    <section className="gbs-section" aria-labelledby="gbs-tasks-h">
      <div className="gbs-row">
        <h3 className="gbs-h3" id="gbs-tasks-h">Tasks in this stage</h3>
        {d.can.allocate && <button type="button" className="approve-btn" onClick={onChange}>Change allocation</button>}
      </div>
      <ErrorLine message={error} />
      {!tasks.length && <p className="gbs-muted">This stage has no tasks.</p>}
      <ul className="gbs-tasks">
        {tasks.map((t) => {
          const boxId = `gbs-task-${t.key}`;
          return (
            <li key={t.key} className="gbs-task">
              <input type="checkbox" id={boxId} checked={pending[t.key] ?? t.done} disabled={!t.canDone || busy} onChange={() => toggle(t)} />
              <div>
                <label htmlFor={boxId} className={t.done ? 'gbs-done' : undefined}>{t.title}</label>
                <div className="gbs-muted">
                  {taskOwner(t)}
                  {t.progress !== null && !t.done && <>, <b>{t.progress}% complete</b></>}
                  {t.kind === 'normal' && t.done && t.doneOn ? `, done on ${fmtDay(t.doneOn)}` : ''}
                </div>
                {t.instructions && <div className="gbs-muted">Instructions: {t.instructions}</div>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function TargetDate({ d }) {
  const p = d.project;
  const { busy, error, run } = useGbsAction();
  const [date, setDate] = useState(p.targetDate ?? '');
  // What is saved changed (a save, or someone else): show it.
  const [seen, setSeen] = useState(p.targetDate);
  if (seen !== p.targetDate) { setSeen(p.targetDate); setDate(p.targetDate ?? ''); }
  const dirty = date !== (p.targetDate ?? '');
  const save = (event) => { event.preventDefault(); run(() => gbsApi.target(p.id, { __v: p.__v, targetDate: date || null })); };
  if (p.completedAt) return null;
  return (
    <form className="gbs-inline-form" onSubmit={save} noValidate>
      <label className="gbs-field gbs-grow">
        <span className="form-label">Target date for this stage</span>
        {d.can.target
          ? <input type="date" className="form-input" value={date} onChange={(e) => setDate(e.target.value)} />
          : <span>{p.targetDate ? fmtDay(p.targetDate) : 'No target date'}</span>}
      </label>
      {d.can.target && <button type="submit" className="approve-btn" disabled={!dirty || busy}>{busy ? 'Saving…' : 'Save date'}</button>}
      <ErrorLine message={error} />
    </form>
  );
}

// Complete the stage (second confirmation when tasks are open), go back, hold or resume.
function Move({ d }) {
  const p = d.project;
  const last = p.stage === d.stages.length;
  const next = d.stages[p.stage] ?? null;
  const previous = d.stages[p.stage - 2] ?? null;
  const { busy, error, setError, run } = useGbsAction();
  const [nextDate, setNextDate] = useState('');
  const [backDate, setBackDate] = useState('');
  const [reason, setReason] = useState('');
  const [panel, setPanel] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [notice, setNotice] = useState('');
  const open = (name) => { setPanel(panel === name ? '' : name); setError(''); setNotice(''); };

  const complete = async (confirmed) => {
    setNotice('');
    const body = { __v: p.__v, ...(confirmed ? { confirm: true } : {}), ...(last ? {} : { targetDate: nextDate || null }) };
    const res = await run(() => gbsApi.complete(p.id, body));
    if (res.ok) {
      setConfirm(null);
      setNextDate('');
      return setNotice(last ? 'The project is closed.' : `The project moved to stage ${next.no}, ${next.name}.`);
    }
    if (res.error?.data?.code === 'OPEN_TASKS') {
      setError('');
      return setConfirm(res.error.data);
    }
    return setConfirm(null);
  };
  const back = async () => {
    const res = await run(() => gbsApi.back(p.id, { __v: p.__v, targetDate: backDate || null }));
    if (res.ok) { setPanel(''); setBackDate(''); setNotice(`The project is back in stage ${previous.no}, ${previous.name}.`); }
  };
  const hold = async (onHold) => {
    const res = await run(() => gbsApi.hold(p.id, { __v: p.__v, onHold, ...(onHold && reason.trim() ? { reason: reason.trim() } : {}) }));
    if (res.ok) { setPanel(''); setReason(''); setNotice(onHold ? 'The project is on hold.' : 'The project is resumed.'); }
  };

  return (
    <>
      {p.onHold && !p.completedAt && (
        <p className="gbs-banner" role="status">{d.can.hold
          ? 'This project is on hold. Resume it to change its tasks, complete the stage or go back a stage.'
          : 'This project is on hold. Its tasks cannot be changed until the Technical Director resumes it.'}</p>
      )}
      {d.can.complete && (
        <section className="gbs-move" aria-labelledby="gbs-move-h">
          <h3 className="gbs-h3" id="gbs-move-h">{last ? 'Close the project' : `Move to ${next.name}`}</h3>
          {!last && (
            <label className="gbs-field"><span className="form-label">Target date for {next.name.toLowerCase()}</span>
              <input type="date" className="form-input" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
            </label>
          )}
          {confirm ? (
            <div className="gbs-confirm" role="alert">
              <b>{plural(confirm.open, 'task')} still open in {p.stageName.toLowerCase()}.</b>
              <ul>{confirm.tasks.map((t) => <li key={t.key}>{t.title} <span className="gbs-muted">({t.assigneeName || 'not allocated'})</span></li>)}</ul>
              <p>{last ? 'Close the project anyway?' : 'Complete the stage anyway?'}</p>
              <div className="gbs-actions">
                <button type="button" className="btn-primary" autoFocus disabled={busy} onClick={() => complete(true)}>{busy ? 'Saving…' : last ? 'Close anyway' : 'Complete anyway'}</button>
                <button type="button" className="approve-btn" disabled={busy} onClick={() => setConfirm(null)}>Keep working</button>
              </div>
            </div>
          ) : (
            <div className="gbs-actions"><button type="button" className="btn-primary" disabled={busy} onClick={() => complete(false)}>{busy ? 'Saving…' : last ? 'Close project' : 'Complete stage'}</button></div>
          )}
          <ErrorLine message={error} />
        </section>
      )}
      {notice && <p role="status" className="gbs-ok">{notice}</p>}
      {!d.can.complete && error && <ErrorLine message={error} />}
      {(d.can.back || d.can.hold) && (
        <div className="gbs-actions gbs-more-actions">
          {d.can.back && <button type="button" className="approve-btn" aria-expanded={panel === 'back'} onClick={() => open('back')}>Go back a stage</button>}
          {d.can.hold && !p.onHold && <button type="button" className="approve-btn" aria-expanded={panel === 'hold'} onClick={() => open('hold')}>Put on hold</button>}
          {d.can.hold && p.onHold && <button type="button" className="approve-btn" disabled={busy} onClick={() => hold(false)}>Resume project</button>}
        </div>
      )}
      {panel === 'back' && previous && (
        <div className="gbs-confirm">
          <b>Go back to stage {previous.no}, {previous.name}?</b>
          <p className="gbs-muted">The stage starts again today. Ticked tasks stay ticked.</p>
          <label className="gbs-field"><span className="form-label">Target date for {previous.name.toLowerCase()} (optional)</span>
            <input type="date" className="form-input" value={backDate} onChange={(e) => setBackDate(e.target.value)} />
          </label>
          <div className="gbs-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={back}>{busy ? 'Saving…' : `Go back to ${previous.name}`}</button>
            <button type="button" className="approve-btn" onClick={() => setPanel('')}>Cancel</button>
          </div>
        </div>
      )}
      {panel === 'hold' && (
        <div className="gbs-confirm">
          <b>Put this project on hold?</b>
          <label className="gbs-field"><span className="form-label">Reason (optional)</span>
            <input type="text" className="form-input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="gbs-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => hold(true)}>{busy ? 'Saving…' : 'Put on hold'}</button>
            <button type="button" className="approve-btn" onClick={() => setPanel('')}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );
}

// In the final certification stage the TD enters the rating awarded; it also does the "final rating" milestone.
function FinalRating({ d }) {
  const p = d.project;
  const { busy, error, run } = useGbsAction();
  const [rating, setRating] = useState(p.finalRating);
  const [seen, setSeen] = useState(p.finalRating);
  if (seen !== p.finalRating) { setSeen(p.finalRating); setRating(p.finalRating); }
  const milestone = d.tasks.find((t) => t.kind === 'milestone');
  if (!d.can.details || !milestone || (p.stage < milestone.stage && !p.completedAt)) return null;
  const save = (event) => { event.preventDefault(); run(() => gbsApi.details(p.id, { __v: p.__v, finalRating: rating })); };
  return (
    <form className="gbs-inline-form" onSubmit={save} noValidate>
      <label className="gbs-field gbs-grow"><span className="form-label">Final rating awarded</span>
        <input type="text" className="form-input" maxLength={100} value={rating} onChange={(e) => setRating(e.target.value)} />
      </label>
      <button type="submit" className="approve-btn" disabled={busy || rating.trim() === p.finalRating}>{busy ? 'Saving…' : 'Save final rating'}</button>
      <ErrorLine message={error} />
    </form>
  );
}

function Notes({ d }) {
  const p = d.project;
  const { busy, error, run } = useGbsAction();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ ratingTarget: p.ratingTarget, notes: p.notes, reportFrequency: p.reportFrequency });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async (event) => {
    event.preventDefault();
    const res = await run(() => gbsApi.details(p.id, { __v: p.__v, ...form }));
    if (res.ok) setEditing(false);
  };
  return (
    <section className="gbs-section" aria-labelledby="gbs-notes-h">
      <div className="gbs-row">
        <h3 className="gbs-h3" id="gbs-notes-h">Notes</h3>
        {d.can.details && !editing && <button type="button" className="approve-btn" onClick={() => { setForm({ ratingTarget: p.ratingTarget, notes: p.notes, reportFrequency: p.reportFrequency }); setEditing(true); }}>Edit project details</button>}
      </div>
      {!editing && <p className={p.notes ? 'gbs-pre' : 'gbs-muted'}>{p.notes || 'No notes yet.'}</p>}
      {editing && (
        <form onSubmit={save} className="gbs-form" noValidate>
          <div className="gbs-grid2">
            <label className="gbs-field"><span className="form-label">Rating target</span>
              <input type="text" className="form-input" maxLength={100} value={form.ratingTarget} onChange={set('ratingTarget')} />
            </label>
            <label className="gbs-field"><span className="form-label">Site reports are logged</span>
              <select className="filter-select" aria-label="Site reports are logged" value={form.reportFrequency} onChange={set('reportFrequency')}>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Every three months</option>
              </select>
            </label>
          </div>
          <label className="gbs-field"><span className="form-label">Notes</span>
            <textarea className="form-input gbs-text" rows={4} maxLength={NOTE_MAX} value={form.notes} onChange={set('notes')} />
            <span className="gbs-count" aria-live="polite">{form.notes.length} / {NOTE_MAX}</span>
          </label>
          <ErrorLine message={error} />
          <div className="gbs-actions">
            <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button>
            <button type="button" className="approve-btn" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}

function Details({ d, onAllocate }) {
  const p = d.project;
  const reportsOn = d.reports.stage !== null && (p.stage === d.reports.stage || d.reports.items.length > 0);
  return (
    <>
      <p className="gbs-muted gbs-sub">
        {[p.client, p.location].filter(Boolean).join(', ')}
        {p.ratingTarget ? `${p.client || p.location ? ' · ' : ''}Target: ${p.ratingTarget}` : ''}
        {p.finalRating ? ` · Final rating: ${p.finalRating}` : ''}
      </p>
      <Progress d={d} />
      <Team p={p} />
      <Tasks d={d} onChange={onAllocate} />
      <TargetDate d={d} />
      <Move d={d} />
      <FinalRating d={d} />
      <Notes d={d} />
      {reportsOn && <SiteReports d={d} project={p} />}
      {d.can.update && <PostUpdate project={p} />}
      <DailyWork work={d.work} />
      <History history={d.history} />
    </>
  );
}

export default function ProjectModal({ projectId, onClose, startMode = 'view' }) {
  const query = useProject(projectId);
  const [mode, setMode] = useState(startMode);
  const body = useRef(null);
  const first = useRef(true);
  const d = query.data;
  // The form replaces the details inside the same dialog; put the reader at its top.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    body.current?.focus({ preventScroll: true });
    if (body.current) body.current.parentElement.scrollTop = 0;
  }, [mode]);
  const finishAllocation = () => (startMode === 'allocate' ? onClose() : setMode('view'));
  return (
    <Modal title={mode === 'allocate' ? 'Allocate tasks' : d?.project.name ?? 'Project details'} onClose={onClose} wide>
      <div ref={body} tabIndex={-1} className="gbs-body">
        {query.isLoading && <p role="status" className="gbs-muted">Loading…</p>}
        {query.error && !d && <ErrorLine message={query.error.message} onRetry={() => query.refetch()} />}
        {d && mode === 'allocate' && <AllocationForm d={d} onSaved={finishAllocation} onCancel={finishAllocation} />}
        {d && mode === 'view' && <Details d={d} onAllocate={() => setMode('allocate')} />}
      </div>
    </Modal>
  );
}
