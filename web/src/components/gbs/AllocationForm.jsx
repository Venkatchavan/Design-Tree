// 29 Dec 2026: the allocation form (spec 4.2, figure 3). Suggested people and due dates are filled in on
// screen only; nothing is saved until Save allocation.
import { useMemo, useState } from 'react';
import { gbsApi, useGbsAction, usePeople } from '../../lib/gbsApi.js';
import { LEAD_ROLES, USUAL_ROLE_NAMES, suggestedAssignee } from '../../lib/gbsRules.js';
import EmployeeSelect from '../EmployeeSelect.jsx';
import { ErrorLine } from './ui.jsx';

const MAX_TEXT = 300;
const NONE = 'Not allocated';

export default function AllocationForm({ d, onSaved, onCancel }) {
  const p = d.project;
  const peopleQuery = usePeople();
  const { busy, error, setError, run } = useGbsAction();
  const [stageNo, setStageNo] = useState(p.stage);
  const [leadRole, setLeadRole] = useState(p.leadRole ?? '');
  const [pm, setPm] = useState(p.pmId ?? '');
  const [sm, setSm] = useState(p.smId ?? '');
  // What the person typed or chose, by task key; anything not touched follows the suggestion.
  const [edits, setEdits] = useState({});

  const people = useMemo(() => peopleQuery.data?.items ?? [], [peopleQuery.data]);
  const options = useMemo(() => people.map((e) => <option key={e.id} value={e.id}>{`${e.name}${e.empId ? ` (${e.empId})` : ''}`}</option>), [people]);
  const stage = d.stages.find((s) => s.no === stageNo);
  const tasks = d.tasks.filter((t) => t.stage === stageNo && t.kind === 'normal');
  const team = { leadRole: leadRole || null, pm: pm || null, sm: sm || null, tdEmployee: d.me.employeeId };
  const value = (t) => {
    const e = edits[t.key] ?? {};
    return {
      assignee: e.assignee ?? t.assigneeId ?? suggestedAssignee(t, team) ?? '',
      dueDate: e.dueDate ?? t.dueDate ?? (stageNo === p.stage ? p.targetDate ?? '' : ''),
      instructions: e.instructions ?? t.instructions ?? '',
    };
  };
  const edit = (key, field, v) => setEdits((all) => ({ ...all, [key]: { ...all[key], [field]: v } }));
  const pickStage = (no) => { setStageNo(Number(no)); setEdits({}); };

  const save = async (event) => {
    event.preventDefault();
    if (!leadRole) return setError('Choose whether the Project Manager or the Sr. Manager is the Project Lead.');
    if (!(leadRole === 'pm' ? pm : sm)) return setError(`Choose the ${LEAD_ROLES[leadRole]} who is the Project Lead.`);
    const body = {
      __v: p.__v, stage: stageNo, leadRole, pm: pm || null, sm: sm || null,
      tasks: tasks.map((t) => { const v = value(t); return { key: t.key, assignee: v.assignee || null, dueDate: v.dueDate || null, instructions: v.instructions }; }),
    };
    const res = await run(() => gbsApi.allocate(p.id, body));
    return res.ok && onSaved();
  };

  return (
    <form onSubmit={save} className="gbs-form" noValidate>
      <p className="gbs-muted">{p.name}, now in stage {p.stage}: {p.stageName}</p>
      <div className="gbs-grid4">
        <label className="gbs-field">
          <span className="form-label">Stage to allocate</span>
          <select className="filter-select" aria-label="Stage to allocate" value={stageNo} onChange={(e) => pickStage(e.target.value)}>
            {d.stages.filter((s) => s.no >= p.stage).map((s) => <option key={s.no} value={s.no}>{`${s.no}. ${s.name}${s.no === p.stage ? ' (current)' : ''}`}</option>)}
          </select>
        </label>
        <label className="gbs-field">
          <span className="form-label">Project Lead</span>
          <select className="filter-select" aria-label="Project Lead" value={leadRole} onChange={(e) => setLeadRole(e.target.value)}>
            <option value="">Choose…</option>
            {Object.entries(LEAD_ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <div className="gbs-field">
          <span className="form-label">{LEAD_ROLES.pm}</span>
          <EmployeeSelect employees={people} hideFilters aria-label={LEAD_ROLES.pm} value={pm} onChange={(e) => setPm(e.target.value)}>
            <option value="">Not chosen</option>{options}
          </EmployeeSelect>
        </div>
        <div className="gbs-field">
          <span className="form-label">{LEAD_ROLES.sm}</span>
          <EmployeeSelect employees={people} hideFilters aria-label={LEAD_ROLES.sm} value={sm} onChange={(e) => setSm(e.target.value)}>
            <option value="">Not chosen</option>{options}
          </EmployeeSelect>
        </div>
      </div>
      {peopleQuery.isLoading && <p role="status" className="gbs-muted">Loading the employee list…</p>}
      {peopleQuery.error && <ErrorLine message={peopleQuery.error.message} onRetry={() => peopleQuery.refetch()} />}

      <h3 className="gbs-h3">Tasks in {stage?.name.toLowerCase()}</h3>
      {!tasks.length && <p className="gbs-muted">This stage has no tasks to allocate. The system records them.</p>}
      {tasks.map((t) => {
        const v = value(t);
        return (
          <fieldset key={t.key} className="gbs-alloc-task">
            <legend className="gbs-sr">{t.title}</legend>
            <div className="gbs-alloc-title">
              <div className="gbs-strong">{t.title}</div>
              <div className="gbs-muted">Usually: {USUAL_ROLE_NAMES[t.usualRole] ?? t.usualRole}{t.done ? ', already done' : ''}</div>
            </div>
            <div className="gbs-field">
              <span className="form-label">Allocate to</span>
              <EmployeeSelect employees={people} hideFilters aria-label={`Allocate to, ${t.title}`} value={v.assignee} onChange={(e) => edit(t.key, 'assignee', e.target.value)}>
                <option value="">{NONE}</option>{options}
              </EmployeeSelect>
            </div>
            <label className="gbs-field">
              <span className="form-label">Due date</span>
              <input type="date" className="form-input" value={v.dueDate} onChange={(e) => edit(t.key, 'dueDate', e.target.value)} />
            </label>
            <label className="gbs-field">
              <span className="form-label">Instructions (optional)</span>
              <textarea className="form-input gbs-text" rows={2} maxLength={MAX_TEXT} value={v.instructions} onChange={(e) => edit(t.key, 'instructions', e.target.value)} aria-describedby={`ins-${t.key}`} />
              <span className="gbs-count" id={`ins-${t.key}`} aria-live="polite">{v.instructions.length} / {MAX_TEXT}</span>
            </label>
          </fieldset>
        );
      })}
      <ErrorLine message={error} />
      <div className="gbs-actions">
        <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save allocation'}</button>
        <button type="button" className="approve-btn" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
