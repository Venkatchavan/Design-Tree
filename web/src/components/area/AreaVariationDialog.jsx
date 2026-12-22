import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Modal from '../Modal.jsx';
import ErrorLine from '../qs/ErrorLine.jsx';
import { areaApi } from '../../lib/areaApi.js';
import { AREA_OF_RECORD, CATEGORIES, DESIGN_SERVICES, STAGE_NAME, TOLERANCE, VARIATION_ROLES, pct, structuresOf } from '../../lib/areaRules.js';
import { Calc, Field, Foot, Section } from './areaUi.jsx';
import { changeText } from './areaFormat.js';
import { useAreaMutation } from './areaHooks.js';

// 22 Dec 2026: stage-wise variation form (spec 5.1). It never changes area entries.
const REFERENCE_LABEL = { CD: 'Drawing / revision', TD: 'Drawing / revision', GFC: 'Drawing / revision or RFI', Construction: 'MB / verification reference' };

// Who may have intimated it, when Admin records on a team's behalf.
function sourceRoles(services, stage, existing) {
  const roles = VARIATION_ROLES[stage].filter((r) => r === 'Admin' || (r === 'PTL' ? services.some((s) => DESIGN_SERVICES.includes(s)) : services.includes(r)));
  if (existing && !roles.includes(existing.intimatedRole)) roles.push(existing.intimatedRole);
  return roles.length ? roles : ['Admin'];
}

// The team member last seen on the project, offered as the default name.
function suggestedName({ access, state }, project, role, existing) {
  if (role === 'Admin') return access.name;
  if (existing?.project === project && existing.intimatedRole === role) return existing.intimatedBy;
  const service = role === 'PTL' ? AREA_OF_RECORD : role;
  const last = state.submissions.filter((s) => s.project === project && s.service === service)
    .sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)))[0];
  if (last) return last.submittedByName;
  return state.leads?.[project]?.[service] ?? '';
}

export default function AreaVariationDialog({ ctx, dialog, onClose }) {
  const { rules, access, state } = ctx;
  const [existing] = useState(() => state.variations.find((v) => v.variationId === dialog.id) ?? null);
  const stage = existing?.stage ?? dialog.stage;
  const projects = ctx.allProjects.filter((p) => rules.canAddVariation(access, p, stage));
  const [form, setForm] = useState(() => {
    if (existing) return { ...existing, previous: String(existing.previousArea), revised: String(existing.revisedArea), role: existing.intimatedRole, by: existing.intimatedBy };
    const project = projects.includes(ctx.filters.project) ? ctx.filters.project : projects[0] ?? '';
    const structure = structuresOf(state.configs[project])[0];
    return {
      project, structure: structure?.name ?? '', level: structure?.levels[0] ?? '', category: 'Towers', subcategory: '',
      previous: null, revised: '', reference: '', reason: '', remarks: '', role: '', by: null,
    };
  });
  const [problem, setProblem] = useState('');
  const save = useAreaMutation((body) => (existing ? areaApi.updateVariation(existing.variationId, body) : areaApi.createVariation(body)));

  // The previous area comes from the server until the user types over it.
  const place = { project: form.project, stage, structure: form.structure, level: form.level, subcategory: form.subcategory };
  const lookup = useQuery({
    queryKey: ['area', 'previous', place],
    queryFn: () => areaApi.previousArea(place),
    enabled: form.previous === null && Object.values(place).every(Boolean),
  });
  const previous = form.previous ?? String(lookup.data?.previousArea ?? '');

  const admin = access.role === 'admin';
  const structures = structuresOf(state.configs[form.project]);
  const levels = ['All levels', ...(structures.find((s) => s.name === form.structure)?.levels ?? [])];
  const roles = admin ? sourceRoles(state.configs[form.project]?.services ?? [], stage, existing) : [];
  const role = roles.includes(form.role) ? form.role : roles[0];
  const by = form.by ?? suggestedName(ctx, form.project, role, existing);
  const known = CATEGORIES[form.category] ?? [];
  const subcategories = form.subcategory && !known.includes(form.subcategory) ? [...known, form.subcategory] : known;
  const both = previous !== '' && form.revised !== '';
  const delta = both ? Number(form.revised) - Number(previous) : null;
  const percent = both ? pct(Number(form.revised), Number(previous)) : null;

  const touch = () => { setProblem(''); save.reset(); };
  const set = (key) => (event) => {
    const { value } = event.target;
    touch();
    setForm((f) => {
      const next = { ...f, [key]: value };
      if (key === 'project') {
        const first = structuresOf(state.configs[value])[0];
        Object.assign(next, { structure: first?.name ?? '', level: first?.levels[0] ?? '', by: null });
      }
      if (key === 'structure') next.level = f.level === 'All levels' ? f.level : structures.find((s) => s.name === value)?.levels[0] ?? '';
      if (key === 'category') next.subcategory = '';
      if (key === 'role') next.by = null;
      return next;
    });
  };

  const submit = (event) => {
    event.preventDefault();
    if (!form.structure || !form.level || !form.subcategory) { setProblem('Select the structure, floor and subcategory.'); return; }
    if (previous === '' || !(Number(previous) >= 0)) { setProblem('Enter the previous area in SFT.'); return; }
    if (!(Number(form.revised) > 0)) { setProblem('Enter the revised area in SFT.'); return; }
    if (!form.reason.trim()) { setProblem('Give the reason for variation.'); return; }
    if (admin && !by.trim()) { setProblem('Enter who intimated the variation.'); return; }
    const body = {
      structure: form.structure, level: form.level, category: form.category, subcategory: form.subcategory,
      previousArea: Number(previous), revisedArea: Number(form.revised),
      reference: form.reference, reason: form.reason.trim(), remarks: form.remarks,
      ...(!existing && { project: form.project, stage }),
      ...(admin && { intimatedRole: role, intimatedBy: by.trim() }),
    };
    save.mutate(body, {
      onSuccess: ({ item }) => { ctx.notify(`${existing ? 'Updated' : 'Added'} ${item.variationId}`); onClose(); },
    });
  };

  const title = `${existing ? 'Edit' : 'Add'} ${stage} variation`;
  if (!form.project || (existing && !rules.canEditVariation(access, existing))) {
    return (
      <Modal title={title} onClose={onClose}>
        <ErrorLine error={`Your role cannot ${existing ? 'edit this variation' : `add ${stage} variations`}.`} />
      </Modal>
    );
  }

  return (
    <Modal title={title} onClose={onClose} wide>
      <form className="pas-form" onSubmit={submit} noValidate>
        <div className="pas-muted pas-para">{STAGE_NAME[stage]}{existing ? ` · ${existing.variationId}` : ''}</div>
        <div className="pas-form-grid">
          <Field label="Project">
            <select className="form-input" value={form.project} disabled={!!existing} onChange={set('project')}>
              {(existing ? [form.project] : projects).map((p) => <option key={p} value={p}>{ctx.projectLabel(p)}</option>)}
            </select>
          </Field>
          {admin ? (
            <>
              <Field label="Intimated by">
                <select className="form-input" value={role} disabled={roles.length < 2} onChange={set('role')}>
                  {roles.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </Field>
              {role !== 'Admin' && (
                <Field label="Name of the person" required>
                  <input className="form-input" value={by} onChange={set('by')} />
                </Field>
              )}
            </>
          ) : (
            <Calc label="Intimated by">{existing ? `${existing.intimatedRole} — ${existing.intimatedBy}` : `${rules.variationRole(access)} — ${access.name}`}</Calc>
          )}
        </div>

        <Section title="Location" />
        <div className="pas-form-grid">
          <Field label="Tower / structure" required>
            <select className="form-input" value={form.structure} onChange={set('structure')}>
              {structures.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Floor / level" required>
            <select className="form-input" value={form.level} onChange={set('level')}>
              {levels.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </Field>
          <Field label="Area category">
            <select className="form-input" value={form.category} onChange={set('category')}>
              {Object.keys(CATEGORIES).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Area subcategory" required>
            <select className="form-input" value={form.subcategory} onChange={set('subcategory')}>
              <option value="">Select…</option>
              {subcategories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        </div>

        <Section title="Variation (SFT)" />
        <div className="pas-form-grid">
          <Field label="Previous area" required>
            <input className="form-input" type="number" min="0" step="1" value={previous} placeholder={lookup.isFetching ? 'Looking up…' : ''} onChange={set('previous')} />
          </Field>
          <Field label="Revised area" required>
            <input className="form-input" type="number" min="0" step="1" value={form.revised} onChange={set('revised')} />
          </Field>
          <Calc label="Variation" warn={percent != null && Math.abs(percent) > TOLERANCE}>{changeText(delta, percent)}</Calc>
          <Field label={REFERENCE_LABEL[stage]}>
            <input className="form-input" value={form.reference} onChange={set('reference')} />
          </Field>
          <Field label="Reason for variation" required wide>
            <textarea className="form-input" rows="2" value={form.reason} onChange={set('reason')} placeholder="What changed and why" />
          </Field>
          <Field label="Remarks" wide>
            <textarea className="form-input" rows="2" value={form.remarks} onChange={set('remarks')} />
          </Field>
        </div>
        <div className="pas-sub">Previous area is filled in from the last record for this location; you can change it.</div>
        <ErrorLine error={problem || save.error || lookup.error} />
        <Foot>
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={save.isPending || lookup.isFetching}>{existing ? 'Save changes' : 'Add variation'}</button>
        </Foot>
      </form>
    </Modal>
  );
}
