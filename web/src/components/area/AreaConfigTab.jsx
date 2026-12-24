import { useState } from 'react';
import Panel from '../Panel.jsx';
import ErrorLine from '../qs/ErrorLine.jsx';
import { areaApi } from '../../lib/areaApi.js';
import { ALL_SERVICES, STAGES, STAGE_NAME } from '../../lib/areaRules.js';
import { Field, Section } from './areaUi.jsx';
import { COUNT_FIELDS, DEADLINE_STAGES, MANDATORY_FIELDS, blankTower, configBody, configDraft, towersValid } from './areaConfigForm.js';
import { useAreaMutation } from './areaHooks.js';

// 22 Dec 2026: Admin-only area configuration — towers, structures, services, deadlines and mandatory fields.
// lead: the short form a Team Lead uses to open a project (structure only).
export function ConfigForm({ ctx, project, config, lead = false, onSaved }) {
  const [draft, setDraft] = useState(() => configDraft(config));
  const [problem, setProblem] = useState('');
  const save = useAreaMutation(
    (body) => areaApi.saveConfig(project, body),
    () => {
      if (onSaved) { onSaved(); return; }
      ctx.notify('Area configuration saved; the tower and floor structure is regenerated.');
      ctx.setTab('settings');
    },
  );
  const employees = ctx.state.employees ?? [];
  const deadlineServices = draft.services.filter((s) => s !== 'QA/QC');

  const set = (key, value) => { setProblem(''); save.reset(); setDraft((d) => ({ ...d, [key]: value })); };
  const setTower = (index, key, value) => set('towers', draft.towers.map((t, i) => (i === index ? { ...t, [key]: value } : t)));
  const submit = (event) => {
    event.preventDefault();
    if (!towersValid(draft)) { setProblem('Each tower needs a name and at least one floor.'); return; }
    if (!draft.services.length) { setProblem('Select at least one service.'); return; }
    save.mutate(configBody(draft));
  };

  return (
    <form className="pas-form" onSubmit={submit} noValidate>
      <Section title="Towers" />
      <div className="pas-scroll">
        <table className="data fu-stack pas-inputs">
          <thead><tr><th>Tower name</th><th>Floors (G+n)</th><th>Refuge floors</th><th>Service floors</th><th /></tr></thead>
          <tbody>
            {draft.towers.map((t, i) => (
              <tr key={i}>
                <td data-label="Tower name"><input className="form-input" aria-label="Tower name" value={t.name} onChange={(e) => setTower(i, 'name', e.target.value)} /></td>
                <td data-label="Floors (G+n)"><input className="form-input" aria-label="Floors" type="number" min="1" value={t.floors} onChange={(e) => setTower(i, 'floors', e.target.value)} /></td>
                <td data-label="Refuge floors"><input className="form-input" aria-label="Refuge floors" placeholder="e.g. 7, 14" value={t.refuge} onChange={(e) => setTower(i, 'refuge', e.target.value)} /></td>
                <td data-label="Service floors"><input className="form-input" aria-label="Service floors" placeholder="e.g. 8" value={t.service} onChange={(e) => setTower(i, 'service', e.target.value)} /></td>
                <td data-label="">
                  <button type="button" className="approve-btn danger" disabled={draft.towers.length < 2} onClick={() => set('towers', draft.towers.filter((_, j) => j !== i))}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="approve-btn pas-gap" onClick={() => set('towers', [...draft.towers, blankTower(draft.towers.length + 1)])}>Add tower</button>

      <Section title="Other structures" />
      <div className="pas-form-grid">
        {COUNT_FIELDS.map(([key, label, max]) => (
          <Field key={key} label={label}><input className="form-input" type="number" min="0" max={max} value={draft[key]} onChange={(e) => set(key, e.target.value)} /></Field>
        ))}
        <Field label="Stage reached">
          <select className="form-input" value={draft.stageReached} onChange={(e) => set('stageReached', e.target.value)}>
            {STAGES.map((s) => <option key={s} value={s}>{STAGE_NAME[s]}</option>)}
          </select>
        </Field>
        {!lead && <Field label="QA/QC lead">
          <select className="form-input" value={draft.qaqcLead} onChange={(e) => set('qaqcLead', e.target.value)}>
            <option value="">Not set</option>
            {draft.qaqcLead && !employees.some((p) => p._id === draft.qaqcLead) && <option value={draft.qaqcLead}>Current lead (no longer in QA/QC)</option>}
            {employees.map((p) => <option key={p._id} value={p._id}>{p.name}{p.designation ? ` · ${p.designation}` : ''}</option>)}
          </select>
        </Field>}
        <Field label="Ancillary structures (comma-separated)" wide>
          <input className="form-input" value={draft.ancillary} onChange={(e) => set('ancillary', e.target.value)} />
        </Field>
      </div>

      {!lead && <>
      <Section title="Services tracked" />
      <div className="pas-inline">
        {ALL_SERVICES.map((s) => (
          <label key={s}>
            <input type="checkbox" checked={draft.services.includes(s)} onChange={(e) => set('services', ALL_SERVICES.filter((x) => (x === s ? e.target.checked : draft.services.includes(x))))} /> {s}
          </label>
        ))}
      </div>

      <Section title="Submission deadlines" />
      {deadlineServices.length > 0 ? (
        <div className="pas-scroll">
          <table className="data fu-stack pas-inputs">
            <thead><tr><th>Stage milestone</th>{deadlineServices.map((s) => <th key={s}>{s}</th>)}</tr></thead>
            <tbody>
              {DEADLINE_STAGES.map((stage) => (
                <tr key={stage}>
                  <td data-label=""><b>{stage}</b> <span className="pas-faint">{STAGE_NAME[stage]}</span></td>
                  {deadlineServices.map((s) => (
                    <td key={s} data-label={s}>
                      <input className="form-input" type="date" aria-label={`${stage} ${s} deadline`} value={draft.deadlines[stage][s] ?? ''}
                        onChange={(e) => set('deadlines', { ...draft.deadlines, [stage]: { ...draft.deadlines[stage], [s]: e.target.value } })} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="pas-muted">QA/QC has no design-stage deadlines.</div>}

      <div className="pas-form-grid pas-gap">
        <Field label="Construction report due (day of next month)">
          <input className="form-input" type="number" min="1" max="28" value={draft.constructionDueDay} onChange={(e) => set('constructionDueDay', e.target.value)} />
        </Field>
      </div>
      <Section title="Mandatory fields" />
      <div className="pas-inline">
        {MANDATORY_FIELDS.map(([key, label]) => (
          <label key={key}><input type="checkbox" checked={!!draft.mandatory[key]} onChange={(e) => set('mandatory', { ...draft.mandatory, [key]: e.target.checked })} /> {label}</label>
        ))}
      </div>
      </>}

      <div className="pas-gap"><ErrorLine error={problem || save.error} /></div>
      <div className="pas-foot">
        <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : lead ? 'Save and enter area' : 'Save configuration'}</button>
      </div>
    </form>
  );
}

export default function AreaConfigTab({ ctx, setup = false }) {
  const { state } = ctx;
  const unconfigured = state.unconfigured ?? [];
  const choices = [...state.projects, ...unconfigured];
  const [picked, setPicked] = useState(() => (ctx.filters.project !== 'All' ? ctx.filters.project : ''));
  const [creating, setCreating] = useState('');
  const project = choices.some((p) => p._id === picked) ? picked : choices[0]?._id ?? '';
  const config = state.configs[project];
  const title = setup ? 'Set up a project' : 'Area configuration';

  if (!project) return <Panel title={title}><div className="pas-empty">There are no projects to set up.</div></Panel>;

  return (
    <Panel
      title={title}
      sub="Only area-related parameters are set here. Project name, job number, team and service leads come from the existing project records."
      actions={(
        <label className="pas-picker">
          <span className="form-label">Project</span>
          <select className="filter-select" aria-label="Project to configure" value={project} onChange={(e) => { setPicked(e.target.value); setCreating(''); }}>
            {choices.map((p) => <option key={p._id} value={p._id}>{[p.name, p.code].filter(Boolean).join(' · ')}{state.configs[p._id] ? '' : ' (not configured)'}</option>)}
          </select>
        </label>
      )}
    >
      {config || creating === project ? (
        // A saved change from the server starts the form again from the stored values.
        <ConfigForm key={`${project}|${JSON.stringify(config ?? null)}`} ctx={ctx} project={project} config={config} />
      ) : (
        <>
          <p className="pas-muted pas-para">This project has no area configuration yet.</p>
          <button type="button" className="btn-primary" onClick={() => setCreating(project)}>Create area configuration</button>
        </>
      )}
    </Panel>
  );
}
