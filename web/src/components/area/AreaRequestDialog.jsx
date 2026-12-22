import { useState } from 'react';
import Modal from '../Modal.jsx';
import ErrorLine from '../qs/ErrorLine.jsx';
import { areaApi } from '../../lib/areaApi.js';
import { CATEGORIES, REASONS, TAKEOFF, areaLabel, fmtSft, structuresOf, total } from '../../lib/areaRules.js';
import { Field, Foot, Note } from './areaUi.jsx';
import { findEntry } from './areaFormat.js';
import { entryToForm, rangeOf } from './areaEntryForm.js';
import { useAreaMutation } from './areaHooks.js';

// 22 Dec 2026: correction or archive request against an approved record.
function RequestForm({ ctx, entry, onClose }) {
  const [form, setForm] = useState(() => ({ ...entryToForm(entry), type: 'correction', reason: REASONS[0], remarks: '' }));
  const [problem, setProblem] = useState('');
  const send = useAreaMutation(areaApi.createRequest);

  const structures = structuresOf(ctx.state.configs[entry.project]);
  const levels = structures.find((s) => s.name === form.structure)?.levels ?? [];
  const location = form.reason === 'Wrong tower/floor';
  const category = form.reason === 'Wrong category';
  const allLevels = form.level === 'All levels';
  const subcategories = [...(CATEGORIES[form.category] ?? []), ...(entry.service === 'QS' ? [TAKEOFF] : [])];
  const set = (key) => (event) => {
    const { value } = event.target;
    setProblem('');
    send.reset();
    setForm((f) => {
      const next = { ...f, [key]: value };
      if (key === 'structure' && f.level !== 'All levels') {
        const floors = structures.find((s) => s.name === value)?.levels ?? [];
        if (!floors.includes(next.level) || (next.levelTo && !floors.includes(next.levelTo))) Object.assign(next, { level: floors[0] ?? '', levelTo: '' });
      }
      if (key === 'level') next.levelTo = '';
      if (key === 'category') next.subcategory = '';
      return next;
    });
  };

  // Only values that differ from the record, and only from the fields on screen.
  const proposal = () => {
    const out = {};
    if (form.area !== '' && Number(form.area) !== entry.area) out.area = Number(form.area);
    if (entry.service === 'QA/QC' && form.qcArea !== '' && Number(form.qcArea) !== entry.qcArea) out.qcArea = Number(form.qcArea);
    if (form.drawingRev.trim() && form.drawingRev.trim() !== entry.drawingRev) out.drawingRev = form.drawingRev.trim();
    if (location) {
      const { label } = rangeOf(form, levels);
      if (form.structure !== entry.structure) out.structure = form.structure;
      if (label !== entry.level) out.level = label;
    }
    if (category) {
      if (form.category !== entry.category) out.category = form.category;
      if (form.subcategory !== entry.subcategory) out.subcategory = form.subcategory;
    }
    return out;
  };

  const submit = (event) => {
    event.preventDefault();
    const remarks = form.remarks.trim();
    if (form.reason === 'Other' && !remarks) { setProblem('Remarks are mandatory when the reason is “Other”.'); return; }
    let proposed = null;
    if (form.type === 'correction') {
      if ([form.area, entry.service === 'QA/QC' ? form.qcArea : ''].some((v) => v !== '' && !(Number(v) > 0))) { setProblem('The area must be a positive number in SFT.'); return; }
      if (category && !form.subcategory) { setProblem('Select the area subcategory.'); return; }
      proposed = proposal();
      if (!Object.keys(proposed).length) { setProblem('Enter the corrected values.'); return; }
    }
    send.mutate({ entryId: entry.entryId, type: form.type, reason: form.reason, remarks, ...(proposed && { proposed }) }, {
      onSuccess: ({ item }) => { ctx.notify(`Request ${item.requestId} sent for authorisation`); onClose(); },
    });
  };

  return (
    <form className="pas-form" onSubmit={submit} noValidate>
      <div className="pas-muted pas-para">{entry.entryId} · {entry.structure} {entry.level} · {entry.subcategory} · {fmtSft(total(entry))} SFT</div>
      <div className="pas-form-grid">
        <Field label="Request type">
          <select className="form-input" value={form.type} onChange={set('type')}>
            <option value="correction">Correction — new revision</option>
            <option value="archive">Archive / delete this record</option>
          </select>
        </Field>
        <Field label="Reason">
          <select className="form-input" value={form.reason} onChange={set('reason')}>
            {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
        {form.type === 'correction' && (
          <>
            <Field label={`Corrected ${areaLabel(entry).toLowerCase()} (SFT)`}>
              <input className="form-input" type="number" min="0" step="1" value={form.area} onChange={set('area')} />
            </Field>
            {entry.service === 'QA/QC' && (
              <Field label="Corrected QC-inspected area (SFT)">
                <input className="form-input" type="number" min="0" step="1" value={form.qcArea} onChange={set('qcArea')} />
              </Field>
            )}
            <Field label="Corrected drawing revision"><input className="form-input" value={form.drawingRev} onChange={set('drawingRev')} /></Field>
            {location && (
              <>
                <Field label="Correct tower / structure">
                  <select className="form-input" value={form.structure} onChange={set('structure')}>
                    {structures.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
                  </select>
                </Field>
                {!allLevels && (
                  <Field label="Correct floor / level">
                    <select className="form-input" value={form.level} onChange={set('level')}>
                      {levels.map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </Field>
                )}
                {!allLevels && entry.stage !== 'Construction' && (
                  <Field label="To (identical floors)">
                    <select className="form-input" value={form.levelTo} onChange={set('levelTo')}>
                      <option value="">Single floor</option>
                      {levels.slice(levels.indexOf(form.level) + 1).filter((l) => /^L\d+/.test(l)).map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </Field>
                )}
              </>
            )}
            {category && (
              <>
                <Field label="Correct area category">
                  <select className="form-input" value={form.category} onChange={set('category')}>
                    {Object.keys(CATEGORIES).map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </Field>
                <Field label="Correct area subcategory">
                  <select className="form-input" value={form.subcategory} onChange={set('subcategory')}>
                    <option value="">Select…</option>
                    {subcategories.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </Field>
              </>
            )}
          </>
        )}
        <Field label={`Remarks${form.reason === 'Other' ? '' : ' (optional)'}`} required={form.reason === 'Other'} wide>
          <textarea className="form-input" rows="2" value={form.remarks} onChange={set('remarks')} />
        </Field>
      </div>
      <Note>On authorisation, a correction creates revision r{(entry.rev ?? 0) + 1} and marks this record superseded; an archive removes it from totals but keeps it in the register and history.</Note>
      <ErrorLine error={problem || send.error} />
      <Foot>
        <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={send.isPending}>Send for authorisation</button>
      </Foot>
    </form>
  );
}

export default function AreaRequestDialog({ ctx, dialog, onClose }) {
  const [entry] = useState(() => findEntry(ctx.ownEntries, dialog.id));
  return (
    <Modal title="Request change to an approved record" onClose={onClose} wide>
      {entry && ctx.rules.canRequest(ctx.access, entry)
        ? <RequestForm ctx={ctx} entry={entry} onClose={onClose} />
        : <ErrorLine error="A change cannot be requested for this record." />}
    </Modal>
  );
}
