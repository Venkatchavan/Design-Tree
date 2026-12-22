import { useState } from 'react';
import Modal from '../Modal.jsx';
import ErrorLine from '../qs/ErrorLine.jsx';
import { areaApi } from '../../lib/areaApi.js';
import {
  CATEGORIES, CLASSES, MILESTONE, STAGE_NAME, TAKEOFF, TOLERANCE, areaLabel, fmtSft, periodLabel, structuresOf,
} from '../../lib/areaRules.js';
import { Calc, Field, Foot, Note, Section } from './areaUi.jsx';
import { changeText, fdate, fdt, findEntry } from './areaFormat.js';
import { changeForm, creatableStages, entryBody, entryToForm, newEntry, openPeriods, rangeOf } from './areaEntryForm.js';
import { useAreaMutation } from './areaHooks.js';

// 22 Dec 2026: area entry form (spec 4). Fields follow the stage and department.
const SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];
const withCurrent = (options, current) => (current && !options.includes(current) ? [...options, current] : options);

export default function AreaEntryDialog({ ctx, dialog, onClose }) {
  const { rules, access, state } = ctx;
  const [entry] = useState(() => findEntry(ctx.ownEntries, dialog.id));
  const [form, setForm] = useState(() => (entry ? entryToForm(entry) : newEntry(ctx)));
  const [disc, setDisc] = useState({ on: false, issue: '', severity: 'High', raiseRfi: false });
  const [duplicate, setDuplicate] = useState(null);
  const [problem, setProblem] = useState('');
  const save = useAreaMutation((body) => (entry ? areaApi.updateEntry(entry.entryId, body) : areaApi.createEntry(body)));

  if (!form) {
    return (
      <Modal title="Area entry" onClose={onClose}>
        <ErrorLine error="You do not have permission to add area entries here." />
      </Modal>
    );
  }

  const con = form.stage === 'Construction';
  const qa = form.service === 'QA/QC';
  const qs = form.service === 'QS';
  const structures = structuresOf(state.configs[form.project]);
  const structure = structures.find((s) => s.name === form.structure);
  const levels = structure?.levels ?? [];
  const { floors, label } = rangeOf(form, levels);
  const required = new Set(rules.mandatoryFields(form).map(([k]) => k));
  const candidate = {
    ...form, entryId: entry?.entryId, level: label, levels: undefined,
    area: form.area === '' ? null : Number(form.area), qcArea: form.qcArea === '' ? null : Number(form.qcArea),
  };
  const change = rules.change(candidate);
  const above = rules.isAboveGfc(candidate);
  const locked = rules.isLocked(form.project, form.stage, form.service, form.period);
  const placeKey = [form.project, form.stage, form.service, form.structure, label, form.category, form.subcategory, form.classification].join('|');
  const asked = duplicate?.key === placeKey;

  const projects = ctx.allProjects.filter((p) => p === form.project || access.services.some((s) => creatableStages(ctx, p, s).length));
  const services = withCurrent(access.services.filter((s) => creatableStages(ctx, form.project, s).length), form.service);
  const stages = withCurrent(creatableStages(ctx, form.project, form.service), form.stage);
  const periods = con ? withCurrent(openPeriods(ctx, form.project, form.service), form.period) : [MILESTONE];
  const subcategories = withCurrent([...(CATEGORIES[form.category] ?? []), ...(qs ? [TAKEOFF] : [])], form.subcategory);
  const levelOptions = withCurrent(qs && !con ? ['All levels', ...levels] : levels, form.level);
  const rangeOptions = levels.slice(levels.indexOf(form.level) + 1).filter((l) => /^L\d+/.test(l));
  const visits = state.siteVisits.filter((v) => v.project === form.project);

  const touch = () => { setProblem(''); save.reset(); };
  const pick = (key) => (event) => { touch(); setForm((f) => changeForm(ctx, f, key, event.target.value)); };
  const set = (key) => (event) => { const { value } = event.target; touch(); setForm((f) => ({ ...f, [key]: value })); };
  const text = (key, props) => <input className="form-input" value={form[key]} onChange={set(key)} {...props} />;
  const sftInput = (key) => <input className="form-input" type="number" min="0" step="1" value={form[key]} onChange={set(key)} />;

  const submit = (event) => {
    event.preventDefault();
    touch();
    if (locked) {
      setProblem(`The ${form.service} ${con ? periodLabel(form.period) : form.stage} submission is locked. ${con ? 'Choose another month or ask Admin to reopen it.' : 'Use “Request change” on approved records.'}`);
      return;
    }
    if ((form.area !== '' && !(Number(form.area) > 0)) || (qa && form.qcArea !== '' && !(Number(form.qcArea) > 0))) { setProblem('The area must be a positive number in SFT.'); return; }
    const logging = qa && disc.on && !entry?.discrepancy;
    if (logging && !disc.issue.trim()) { setProblem('Describe the discrepancy before saving.'); return; }
    const twin = form.structure && label && form.subcategory ? rules.duplicateOf(candidate) : null;
    if (twin && !asked) { setDuplicate({ key: placeKey, id: twin.entryId }); return; }
    const body = entryBody(form);
    if (asked) body.confirmDuplicate = true;
    if (logging) body.discrepancy = { issue: disc.issue.trim(), severity: disc.severity, raiseRfi: disc.raiseRfi };
    save.mutate(body, {
      onSuccess: ({ item, missing }) => {
        ctx.notify(`${entry ? 'Updated' : 'Saved'} ${item.entryId}${entry ? '' : ' as draft'}${missing.length ? ` — still missing: ${missing.join(', ')}` : ''}`);
        onClose();
      },
      onError: (error) => { if (error.data?.duplicateOf) setDuplicate({ key: placeKey, id: error.data.duplicateOf }); },
    });
  };

  return (
    <Modal title={`${entry ? 'Edit' : 'New'} area entry`} onClose={onClose} wide>
      <form className="pas-form" onSubmit={submit} noValidate>
        <div className="pas-sys">
          <span>Department <b>{form.service}</b></span>
          <span>Entry ID <b>{entry?.entryId ?? 'assigned on save'}</b></span>
          <span>Revision <b>{entry?.rev ?? 0}</b></span>
          <span>Entered by <b>{entry?.enteredByName ?? access.name}</b>{entry?.enteredAt && <> · {fdt(entry.enteredAt)}</>}</span>
          {entry?.modifiedAt && <span>Last modified <b>{fdt(entry.modifiedAt)}</b> by <b>{entry.modifiedByName}</b></span>}
          {entry?.submittedAt && <span>Submitted <b>{fdt(entry.submittedAt)}</b></span>}
        </div>

        <Section title="Project and stage" />
        <div className="pas-form-grid">
          <Field label="Project">
            <select className="form-input" value={form.project} disabled={!!entry} onChange={pick('project')}>
              {projects.map((p) => <option key={p} value={p}>{ctx.projectLabel(p)}</option>)}
            </select>
          </Field>
          <Field label="Service / department">
            <select className="form-input" value={form.service} disabled={!!entry || services.length < 2} onChange={pick('service')}>
              {services.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Stage">
            <select className="form-input" value={form.stage} disabled={!!entry} onChange={pick('stage')}>
              {stages.map((s) => <option key={s} value={s}>{s} – {STAGE_NAME[s]}</option>)}
            </select>
          </Field>
          {con && (
            <Field label="Reporting period" required>
              <select className="form-input" value={form.period} onChange={set('period')}>
                {periods.map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}
              </select>
            </Field>
          )}
          <Field label={qa ? 'Verification date' : 'Reporting date'} required={required.has('reportDate')}>
            {text('reportDate', { type: 'date' })}
          </Field>
        </div>

        <Section title="Location" />
        <div className="pas-form-grid">
          <Field label="Tower / structure" required={required.has('structure')}>
            <select className="form-input" value={form.structure} onChange={pick('structure')}>
              {withCurrent(structures.map((s) => s.name), form.structure).map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <Field label={!con && form.level !== 'All levels' ? 'Floor / level (from)' : 'Floor / level'} required={required.has('level')}>
            <select className="form-input" value={form.level} onChange={pick('level')}>
              {levelOptions.map((l) => <option key={l} value={l}>{l}{structure?.refuge?.includes(l) ? ' · refuge' : structure?.service?.includes(l) ? ' · service' : ''}</option>)}
            </select>
          </Field>
          {!con && form.level !== 'All levels' && (
            <Field label="To (identical floors)">
              <select className="form-input" value={form.levelTo} onChange={set('levelTo')}>
                <option value="">Single floor</option>
                {rangeOptions.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </Field>
          )}
          <Field label="Area category" required={required.has('category')}>
            <select className="form-input" value={form.category} onChange={pick('category')}>
              {Object.keys(CATEGORIES).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Area subcategory" required={required.has('subcategory')}>
            <select className="form-input" value={form.subcategory} onChange={set('subcategory')}>
              <option value="">Select…</option>
              {subcategories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Classification" required={required.has('classification')}>
            <select className="form-input" value={form.classification} onChange={set('classification')}>
              {CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Include in total?">
            <select className="form-input" value={form.includeInTotal ? 'yes' : 'no'} onChange={(e) => { touch(); setForm((f) => ({ ...f, includeInTotal: e.target.value === 'yes' })); }}>
              <option value="yes">Yes</option>
              <option value="no">No — already counted elsewhere</option>
            </select>
          </Field>
        </div>

        <Section title="Drawing and area (SFT)" />
        <div className="pas-form-grid">
          <Field label="Drawing number" required={required.has('drawingNo')}>{text('drawingNo', { placeholder: 'DT-GFC-STR-TA-101' })}</Field>
          <Field label="Drawing revision" required={required.has('drawingRev')}>{text('drawingRev', { placeholder: 'R0' })}</Field>
          <Field label={`${areaLabel(form)} (SFT)`} required={required.has('area')}>{sftInput('area')}</Field>
          {qa && <Field label="QC-inspected area (SFT)" required={required.has('qcArea')}>{sftInput('qcArea')}</Field>}
          {!con && <Calc label="Total for this entry">{fmtSft((Number(form.area) || 0) * floors)} SFT{floors > 1 ? ` = ${fmtSft(form.area)} × ${floors} floors` : ''}</Calc>}
        </div>
        {(change.highlight || above || form.variationReason) && (
          <>
            {change.ref && (
              <Note kind={change.highlight || above ? 'warn' : 'info'}>
                {change.ref.label}: {fmtSft(change.ref.area)} SFT · variation {changeText(change.delta, change.pct)}
                {above && ' · above the approved GFC area; Admin must authorise an exception or a GFC revision'}
              </Note>
            )}
            <Field label="Reason for variation" required={change.highlight || above} wide>
              <textarea className="form-input" rows="2" value={form.variationReason} onChange={set('variationReason')} />
              <span className="pas-sub">Needed when the area differs by more than ±{TOLERANCE}%, or for any QS measurement above GFC.</span>
            </Field>
          </>
        )}

        {(qs || qa) && (
          <>
            <Section title="References" />
            <div className="pas-form-grid">
              <Field label={qs ? 'Measurement book reference' : 'Verification / inspection reference'} required={required.has('measRef')}>{text('measRef')}</Field>
              {qs && <Field label="BOQ / BBS item reference">{text('boqRef')}</Field>}
              {qa && (
                <Field label="Linked site visit">
                  <select className="form-input" value={form.siteVisit} onChange={set('siteVisit')}>
                    <option value="">None</option>
                    {visits.map((v) => <option key={v._id} value={v._id}>{[v.visitId, v.visitType, fdate(v.date)].filter(Boolean).join(' · ')}</option>)}
                  </select>
                </Field>
              )}
            </div>
          </>
        )}
        {qa && (
          <Field label="Quality verification / inspection details" required={required.has('detail')} wide>
            <textarea className="form-input" rows="2" value={form.detail} onChange={set('detail')} />
          </Field>
        )}
        {qa && !entry?.discrepancy && (
          <>
            <Section title="Structural area discrepancy" />
            <div className="pas-muted pas-para">Applies to the Structural department only. A discrepancy is added to the existing QA/QC Discrepancy Log; an RFI goes to the Structural TL through the Design RFI log.</div>
            <label className="pas-check-wrap">
              <input type="checkbox" checked={disc.on} onChange={(e) => { touch(); setDisc({ ...disc, on: e.target.checked }); }} /> Log a Structural drawing discrepancy for this location
            </label>
            {disc.on && (
              <>
                <div className="pas-form-grid pas-gap">
                  <Field label="Severity">
                    <select className="form-input" value={disc.severity} onChange={(e) => setDisc({ ...disc, severity: e.target.value })}>
                      {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </Field>
                  <Field label="Issue" required>
                    <input className="form-input" value={disc.issue} onChange={(e) => { touch(); setDisc({ ...disc, issue: e.target.value }); }} placeholder="e.g. Slab edge on site 300 mm beyond GFC outline" />
                  </Field>
                </div>
                <label className="pas-check-wrap">
                  <input type="checkbox" checked={disc.raiseRfi} onChange={(e) => setDisc({ ...disc, raiseRfi: e.target.checked })} /> Also raise an RFI to the Structural TL
                </label>
              </>
            )}
          </>
        )}
        {entry?.discrepancy && (
          <Note>Linked to {entry.discrepancyNo} in the QA/QC Discrepancy Log{entry.rfi ? ` and ${entry.rfiNo} in the Design RFI log` : ''}.</Note>
        )}

        <Field label="Remarks" wide><textarea className="form-input" rows="2" value={form.remarks} onChange={set('remarks')} /></Field>

        {locked && !problem && <Note kind="warn">This submission is locked, so the entry cannot be saved to it.</Note>}
        {asked && <Note kind="warn">{duplicate.id} already records {form.subcategory} for {form.structure} {label}. Saving flags both as possible duplicates. Select “Save anyway” to confirm.</Note>}
        <ErrorLine error={problem || (save.error?.data?.duplicateOf ? null : save.error)} />
        <Foot>
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : asked ? 'Save anyway' : entry ? 'Save changes' : 'Save as draft'}</button>
        </Foot>
      </form>
    </Modal>
  );
}
