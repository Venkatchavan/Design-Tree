// 29 Dec 2026: Green Building daily work form (spec 5.2, figure 9). It saves to the same record as the other DT-MIS
// daily work form, so the day's total counts the hours of both. Saving a day replaces the Green Building entries of
// that day, so a day that already has entries is loaded into the form and the person is told before saving.
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { gbsApi, useGbsAction, useWorkDay } from '../../lib/gbsApi.js';
import { MAX_DAY_HOURS, fmtDay, isDay } from '../../lib/gbsRules.js';
import { REMARKS_MAX, blocksFromRows, check, hoursText, isUntouched, newActivity, newBlock, round2 } from '../../lib/gbsWork.js';
import Modal from '../Modal.jsx';
import Panel from '../Panel.jsx';
import { ErrorLine } from './ui.jsx';
import './Gbs.css';

// One labelled field with its message beside it.
function Field({ id, label, error, hint, className = '', children }) {
  return (
    <div className={`gbs-field ${className}`}>
      <label className="form-label" htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': error ? 'true' : undefined, 'aria-describedby': error ? `${id}-err` : hint ? `${id}-hint` : undefined })}
      {error && <span className="gbs-field-error" id={`${id}-err`}>{error}</span>}
      {!error && hint && <span className="gbs-hint" id={`${id}-hint`}>{hint}</span>}
    </div>
  );
}

function Block({ b, index, count, base, ctx, errors, serverAt, disabled, onChange, onActivity, onAddActivity, onRemoveActivity, onRemove }) {
  const { me, activityNames, services } = ctx;
  const projectOptions = ctx.projects;
  const wp = me.workProjects.find((p) => p.id === b.project);
  // The person's tasks of this project in its current stage, and the task of a saved row that is no longer current.
  const tasks = [...(wp?.tasks ?? [])];
  if (b.task && !tasks.some((t) => t.key === b.task)) tasks.push({ key: b.task, title: b.taskTitle || b.task, progress: null, done: false });
  const err = (field) => errors[`${b.key}:${field}`];
  const id = (field) => `dw-${b.key}-${field}`;
  const picked = tasks.find((t) => t.key === b.task);
  return (
    <fieldset className="gbs-dw-block" disabled={disabled}>
      <legend className="gbs-dw-legend">Project / service {index + 1}</legend>
      <div className="gbs-grid2 gbs-dw-head">
        <Field id={id('project')} label="Project" error={err('project')}>
          {(p) => (
            <select {...p} className="form-input" value={b.project} onChange={(e) => onChange(b.key, { project: e.target.value, task: '', taskTitle: '', progress: '' })}>
              <option value="">Select project</option>
              {projectOptions.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          )}
        </Field>
        <Field id={id('service')} label="Service" error={err('service')}>
          {(p) => (
            <select {...p} className="form-input" value={b.service} onChange={(e) => onChange(b.key, { service: e.target.value })}>
              <option value="">Select service</option>
              {[...new Set([...services, ...(b.service ? [b.service] : [])])].map((s) => <option key={s}>{s}</option>)}
            </select>
          )}
        </Field>
        <Field id={id('task')} label="Allocated task" hint={b.project && !tasks.length ? 'You have no task in the current stage of this project.' : undefined}>
          {(p) => (
            <select {...p} className="form-input" value={b.task} disabled={!b.project || !tasks.length}
              onChange={(e) => {
                const t = tasks.find((x) => x.key === e.target.value);
                onChange(b.key, { task: e.target.value, taskTitle: t?.title ?? '', progress: t && t.progress !== null && t.progress !== undefined ? String(t.progress) : '' });
              }}>
              <option value="">{b.project ? 'No task' : 'Select a project first'}</option>
              {tasks.map((t) => <option key={t.key} value={t.key}>{t.title}{t.done ? ' (done)' : ''}</option>)}
            </select>
          )}
        </Field>
        <Field id={id('progress')} label="Task progress (%)" error={err('progress')}
          hint={b.task ? (picked?.progress !== null && picked?.progress !== undefined ? `Last saved: ${picked.progress}%.` : 'Enter 0 to 100.') : 'Choose an allocated task first.'}>
          {(p) => <input {...p} type="number" inputMode="numeric" className="form-input" min="0" max="100" step="1" disabled={!b.task} value={b.progress} onChange={(e) => onChange(b.key, { progress: e.target.value })} />}
        </Field>
      </div>
      {b.activities.map((a, ai) => {
        const no = base + ai + 1;
        const aid = (field) => `dw-${a.key}-${field}`;
        const aerr = (field) => errors[`${a.key}:${field}`];
        const server = serverAt === no ? ctx.serverMessage : '';
        return (
          <div key={a.key} className="gbs-dw-activity" role="group" aria-label={`Activity ${no}`}>
            {ctx.activityTotal > 1 && <div className="gbs-dw-no">Activity {no}</div>}
            <div className="gbs-grid2">
              <div className="gbs-dw-left">
                <Field id={aid('activity')} label="Activity">
                  {(p) => (
                    <select {...p} className="form-input" value={a.activity} onChange={(e) => onActivity(b.key, a.key, { activity: e.target.value })}>
                      {[...new Set([...activityNames, a.activity])].filter(Boolean).map((x) => <option key={x}>{x}</option>)}
                    </select>
                  )}
                </Field>
                <Field id={aid('hours')} label="Hours" error={aerr('hours')}>
                  {(p) => <input {...p} type="number" inputMode="decimal" className="form-input" min="0" max={MAX_DAY_HOURS} step="any" value={a.hours} onChange={(e) => onActivity(b.key, a.key, { hours: e.target.value })} />}
                </Field>
              </div>
              <Field id={aid('remarks')} label="Daily update / remarks" error={aerr('remarks')}>
                {(p) => (
                  <>
                    <textarea {...p} className="form-input gbs-text gbs-dw-remarks" rows={4} value={a.remarks} onChange={(e) => onActivity(b.key, a.key, { remarks: e.target.value })} />
                    <span className={`gbs-count${a.remarks.length > REMARKS_MAX ? ' over' : ''}`}>{a.remarks.length} / {REMARKS_MAX}</span>
                  </>
                )}
              </Field>
            </div>
            {server && <p className="gbs-field-error">{server}</p>}
            {b.activities.length > 1 && <button type="button" className="approve-btn gbs-small" onClick={() => onRemoveActivity(b.key, a.key)}>Remove activity {no}</button>}
          </div>
        );
      })}
      <div className="gbs-actions">
        <button type="button" id={id('add')} className="approve-btn" onClick={() => onAddActivity(b.key)}>Add activity</button>
        {count > 1 && <button type="button" className="approve-btn" onClick={() => onRemove(b.key)}>Remove project / service {index + 1}</button>}
      </div>
      <details className="gbs-dw-revision" open={Object.values(b.revision).some(Boolean) || undefined}>
        <summary>Revision details</summary>
        <div className="gbs-grid2">
          <Field id={id('rev-no')} label="Revision no.">{(p) => <input {...p} type="text" className="form-input" maxLength={60} value={b.revision.no} onChange={(e) => onChange(b.key, { revision: { ...b.revision, no: e.target.value } })} />}</Field>
          <Field id={id('rev-by')} label="Requested by">{(p) => <input {...p} type="text" className="form-input" maxLength={120} value={b.revision.requestedBy} onChange={(e) => onChange(b.key, { revision: { ...b.revision, requestedBy: e.target.value } })} />}</Field>
        </div>
        <Field id={id('rev-reason')} label="Reason">{(p) => <input {...p} type="text" className="form-input" maxLength={500} value={b.revision.reason} onChange={(e) => onChange(b.key, { revision: { ...b.revision, reason: e.target.value } })} />}</Field>
      </details>
    </fieldset>
  );
}

// `me` is the person's model (GET /api/gbs/me). `target` is the date that Edit or the page address asks for.
export default function DailyWorkForm({ me, target }) {
  const today = me.today;
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const { busy, error: saveError, setError, run } = useGbsAction();
  const activityNames = me.master.activities;
  const [date, setDate] = useState(today);
  const [blocks, setBlocks] = useState(() => [newBlock(activityNames)]);
  const [dirty, setDirty] = useState(false);
  const [loaded, setLoaded] = useState(null);
  const [tried, setTried] = useState(false);
  const [notice, setNotice] = useState('');
  const [ask, setAsk] = useState(null);
  const [focus, setFocus] = useState(null);
  const [prefilled, setPrefilled] = useState(false);
  const [seenTarget, setSeenTarget] = useState(target);
  const dateOk = isDay(date) && date <= today;
  const day = useWorkDay(dateOk ? date : '');

  // A day arrives: show it, unless the person has typed something that is not saved yet.
  if (day.data && day.data.date === date && !dirty && loaded !== day.data) {
    setLoaded(day.data);
    setBlocks(blocksFromRows(day.data.rows, activityNames));
    setTried(false);
  }
  const ready = loaded?.date === date;
  const locked = ready && loaded.locked;

  // Update progress (from My tasks) opens this page with the project and task to fill in, once.
  const forProject = params.get('for');
  const forTask = params.get('task') ?? '';
  if (forProject && !prefilled && ready && !locked && date === today) {
    setPrefilled(true);
    const wp = me.workProjects.find((p) => p.id === forProject);
    const t = wp?.tasks.find((x) => x.key === forTask);
    const same = wp && blocks.find((x) => x.project === forProject && x.task === (t?.key ?? ''));
    if (same) {
      setFocus({ id: `dw-${same.key}-progress` });
    } else if (wp) {
      const added = { ...newBlock(activityNames), project: forProject, task: t?.key ?? '', taskTitle: t?.title ?? '', progress: t && t.progress !== null ? String(t.progress) : '' };
      setBlocks((all) => (all.length === 1 && isUntouched(all[0]) ? [added] : [...all, added]));
      setDirty(true);
      setFocus({ id: `dw-${added.key}-service` });
    }
  }
  useEffect(() => {
    if (prefilled && forProject) setParams((p) => { const n = new URLSearchParams(p); n.delete('for'); n.delete('task'); return n; }, { replace: true });
  }, [prefilled, forProject, setParams]);

  // Edit in Recent entries asks for a day.
  if (target !== seenTarget) {
    setSeenTarget(target);
    if (target?.date) guard(() => goTo(target.date));
  }

  useEffect(() => { if (focus) document.getElementById(focus.id)?.focus(); }, [focus]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function goTo(next) {
    setDirty(false);
    setLoaded(null);
    setTried(false);
    setNotice('');
    setError('');
    setDate(next);
    setBlocks([newBlock(activityNames)]);
  }
  // A change that would lose what is typed asks first.
  function guard(change) {
    if (dirty) setAsk(() => change);
    else change();
  }

  const touch = () => { setDirty(true); setNotice(''); setError(''); };
  const changeBlock = (key, patch) => { touch(); setBlocks((all) => all.map((b) => (b.key === key ? { ...b, ...patch } : b))); };
  const changeActivity = (bk, ak, patch) => { touch(); setBlocks((all) => all.map((b) => (b.key === bk ? { ...b, activities: b.activities.map((a) => (a.key === ak ? { ...a, ...patch } : a)) } : b))); };
  const addActivity = (bk) => {
    touch();
    const a = newActivity(activityNames);
    setBlocks((all) => all.map((b) => (b.key === bk ? { ...b, activities: [...b.activities, a] } : b)));
    setFocus({ id: `dw-${a.key}-activity` });
  };
  const removeActivity = (bk, ak) => {
    touch();
    setBlocks((all) => all.map((b) => (b.key === bk ? { ...b, activities: b.activities.filter((a) => a.key !== ak) } : b)));
    setFocus({ id: `dw-${bk}-add` });
  };
  const addBlock = () => {
    touch();
    const b = newBlock(activityNames);
    setBlocks((all) => [...all, b]);
    setFocus({ id: `dw-${b.key}-project` });
  };
  const removeBlock = (bk) => { touch(); setBlocks((all) => all.filter((b) => b.key !== bk)); };

  const other = ready ? loaded.otherHours : 0;
  const typed = blocks.reduce((sum, b) => sum + b.activities.reduce((s, a) => s + (Number.isFinite(Number(a.hours)) && Number(a.hours) > 0 ? Number(a.hours) : 0), 0), 0);
  const total = round2(typed + other);

  // The projects to choose from: the person's own active ones, and the project of a saved row that has since closed.
  const projects = useMemo(() => {
    const list = new Map(me.workProjects.map((p) => [p.id, p.name]));
    for (const b of blocks) if (b.project && !list.has(b.project)) list.set(b.project, b.projectName || 'Saved project');
    return [...list].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [me.workProjects, blocks]);

  // Until the first try to save, only the date is checked. After it, every field is checked again as it is typed.
  const found = check(date, blocks, today, other);
  const shownErrors = Object.fromEntries(found.filter((e) => e.at === 'date' || (ready && tried)).map((e) => [e.at, e.message]));
  const needFix = ready && tried && found.length > 0;

  // "Activity 3: ..." from the server is shown under that activity too.
  const serverNo = Number(/^Activity (\d+):/.exec(saveError)?.[1] ?? 0) || 0;

  const submit = async (event) => {
    event.preventDefault();
    setNotice('');
    setError('');
    setTried(true);
    if (found.length) {
      const first = found[0].at;
      document.getElementById(first === 'total' ? 'dw-total' : first === 'date' ? 'dw-date' : `dw-${first.replace(':', '-')}`)?.focus();
      return;
    }
    const entries = blocks.flatMap((b) => b.activities.map((a) => ({
      project: b.project, service: b.service, task: b.task || null,
      progress: b.task && String(b.progress).trim() !== '' ? Number(b.progress) : null,
      activity: a.activity, hours: Number(a.hours), remarks: a.remarks.trim(),
      revision: Object.values(b.revision).some((v) => v.trim()) ? { no: b.revision.no.trim(), requestedBy: b.revision.requestedBy.trim(), reason: b.revision.reason.trim() } : null,
    })));
    const res = await run(() => gbsApi.saveDay(date, entries));
    if (!res.ok) return;
    const saved = res.result;
    client.setQueryData(['gbs', 'work-day', date], saved);
    setLoaded(saved);
    setBlocks(blocksFromRows(saved.rows, activityNames));
    setDirty(false);
    setTried(false);
    setNotice(`Daily work saved for ${fmtDay(date)}. The day's total is ${hoursText(saved.totalHours)}.`);
  };

  const replacing = ready && loaded.rows.length > 0 && !locked;
  return (
    <Panel>
      <form onSubmit={submit} noValidate className="gbs-dw">
        <div className="gbs-grid2 gbs-dw-top">
          <Field id="dw-date" label="Work date" error={shownErrors.date}>
            {(p) => <input {...p} type="date" className="form-input" value={date} max={today} disabled={busy}
              onChange={(e) => { const next = e.target.value; if (next !== date) guard(() => goTo(next)); }} />}
          </Field>
        </div>
        {day.error && <ErrorLine message={day.error.message} onRetry={() => day.refetch()} />}
        {dateOk && !ready && !day.error && <p role="status" className="gbs-muted">Loading {fmtDay(date)}…</p>}
        {ready && locked && (
          <p className="gbs-banner" role="status">The work of {fmtDay(date)} has been approved by your Team Lead, so it cannot be changed. Ask your Team Lead if it needs to change.</p>
        )}
        {replacing && <p className="gbs-banner" role="status">You already saved work for {fmtDay(date)}. It is shown below, and saving replaces it with what you see.</p>}
        {ready && !locked && !loaded.rows.length && loaded.otherHours > 0 && (
          <p className="gbs-muted">Nothing is saved here for {fmtDay(date)} yet. {hoursText(loaded.otherHours)} are logged through the other DT-MIS form.</p>
        )}
        {ready && blocks.map((b, i) => (
          <Block key={b.key} b={b} index={i} count={blocks.length}
            base={blocks.slice(0, i).reduce((n, x) => n + x.activities.length, 0)}
            ctx={{ me, activityNames, services: me.master.services, projects, activityTotal: blocks.reduce((n, x) => n + x.activities.length, 0), serverMessage: saveError.replace(/^Activity \d+:\s*/, '') }}
            errors={shownErrors} serverAt={serverNo} disabled={busy || locked}
            onChange={changeBlock} onActivity={changeActivity} onAddActivity={addActivity} onRemoveActivity={removeActivity} onRemove={removeBlock} />
        ))}
        {ready && (
          <>
            <p className={`gbs-dw-total${total > MAX_DAY_HOURS ? ' over' : ''}`} id="dw-total" tabIndex={-1}>
              Daily total: <b>{hoursText(total)}</b>
              {other > 0 ? `, including ${hoursText(other)} already logged through the other DT-MIS form.` : '. Hours logged through the other DT-MIS form on the same day are added to this total.'}
            </p>
            {shownErrors.total && <p className="gbs-field-error" id="dw-total-err">{shownErrors.total}</p>}
            {!locked && (
              <div className="gbs-actions">
                <button type="button" className="approve-btn" disabled={busy} onClick={() => guard(() => goTo(today))}>New day</button>
                <button type="button" className="approve-btn" disabled={busy} onClick={addBlock}>Add project / service</button>
                <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save daily work'}</button>
              </div>
            )}
            {needFix && <p className="gbs-field-error" role="alert">Some fields need correcting. Each one is marked above.</p>}
          </>
        )}
        <ErrorLine message={saveError} />
        {notice && <p role="status" className="gbs-ok">{notice}</p>}
      </form>
      {ask && (
        <Modal title="Leave this day?" onClose={() => setAsk(null)}>
          <p>You have typed work that is not saved. If you continue, it is lost.</p>
          <div className="gbs-actions">
            <button type="button" className="btn-primary" onClick={() => setAsk(null)}>Keep editing</button>
            <button type="button" className="approve-btn" onClick={() => { const next = ask; setAsk(null); setDirty(false); next(); }}>Continue without saving</button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}
