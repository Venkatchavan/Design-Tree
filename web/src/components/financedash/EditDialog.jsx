// Change a source value: the reason is mandatory, the fetched value is kept and can be restored.
import { useState } from 'react';
import Modal from '../Modal.jsx';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFinMutation } from './finContext.js';
import { EditedValue, ErrorText, Field } from './FinBits.jsx';

const text = (v) => (v === null || v === undefined ? '' : String(v));

function Input({ field, value, onChange }) {
  if (field.type === 'select') {
    return (
      <select className="form-input" value={value} onChange={(e) => onChange(e.target.value)}>
        {!field.options.some((o) => String(o.value) === value) && <option value={value}>{value || 'None'}</option>}
        {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  }
  if (field.type === 'checkbox') {
    return (
      <select className="form-input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="false">No</option>
        <option value="true">Yes</option>
      </select>
    );
  }
  const type = field.type === 'number' ? 'number' : field.type === 'date' || field.type === 'month' ? field.type : 'text';
  return <input className="form-input" type={type} step={field.type === 'number' ? 'any' : undefined} value={value} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />;
}

// 'teams.STR' is sent as { teams: { STR } }, the shape the server merges.
function nest(entries) {
  const out = {};
  for (const [key, value] of entries) {
    const [head, sub] = key.split('.');
    if (sub) out[head] = { ...out[head], [sub]: value };
    else out[head] = value;
  }
  return out;
}

function original(edited, key) {
  const [head, sub] = key.split('.');
  const info = edited?.[head];
  if (!info || !sub) return info ?? null;
  const before = info.before?.[sub] ?? '';
  return String(before) === String(info.after?.[sub] ?? '') ? null : { ...info, before };
}

const initial = (f) => {
  if (f.type === 'checkbox') return f.value ? 'true' : 'false';
  if (f.type === 'date') return text(f.value).slice(0, 10);
  return text(f.value);
};

function parsed(field, raw) {
  if (field.type === 'checkbox') return raw === 'true';
  if (field.type === 'number') return raw.trim() === '' ? null : Number(raw);
  return raw.trim();
}

export default function EditDialog({ title, intro, recordType, recordId, fields, edited, onClose }) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, initial(f)])));
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const save = useFinMutation((body) => financeDashApi.adjust(body), { done: 'Change saved', onSuccess: onClose });
  // Reverting by record id switches off every change made to this record.
  const changedBefore = Object.keys(edited ?? {}).length > 0;
  const revert = useFinMutation((why) => financeDashApi.revert(recordId, { recordType, reason: why }), { done: 'Original values restored', onSuccess: onClose });

  const submit = (e) => {
    e.preventDefault();
    const differs = fields.filter((f) => values[f.key] !== initial(f));
    // Fields of one group only mean something together, so they are sent together.
    const groups = new Set(differs.map((f) => f.group).filter(Boolean));
    const changed = fields.filter((f) => differs.includes(f) || groups.has(f.group));
    if (!differs.length) return setProblem('Nothing has changed yet. Change a value, or close this box.');
    const bad = changed.find((f) => f.type === 'number' && values[f.key].trim() !== '' && !Number.isFinite(Number(values[f.key])));
    if (bad) return setProblem(`${bad.label} must be a number.`);
    const blank = changed.find((f) => f.required && values[f.key].trim() === '');
    if (blank) return setProblem(`${blank.label} cannot be left empty.`);
    if (!reason.trim()) return setProblem('Write the reason for this change.');
    setProblem('');
    const changes = nest(changed.map((f) => [f.key, parsed(f, values[f.key])]));
    return save.mutate({ recordType, id: recordId, changes, reason: reason.trim() });
  };
  const restore = () => {
    if (!reason.trim()) return setProblem('Write the reason for restoring the original values.');
    setProblem('');
    return revert.mutate(reason.trim());
  };

  return (
    <Modal title={title} onClose={onClose} wide>
      <form className="fin-form" onSubmit={submit}>
        {intro && <p className="fin-note">{intro}</p>}
        <div className="fin-form-grid">
          {fields.map((f) => (
            <Field key={f.key} label={f.label}>
              <Input field={f} value={values[f.key]} onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))} />
              {original(edited, f.key) && <span className="fin-note"><EditedValue info={original(edited, f.key)}>Original: {text(original(edited, f.key).before) || 'blank'}</EditedValue></span>}
            </Field>
          ))}
        </div>
        <Field label="Reason (required)">
          <textarea className="form-input" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {problem && <p className="fin-error" role="alert">{problem}</p>}
        <ErrorText error={save.error ?? revert.error} />
        <div className="fin-row end">
          {changedBefore && <button type="button" className="approve-btn" disabled={revert.isPending} onClick={restore}>Revert to original</button>}
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save change'}</button>
        </div>
      </form>
    </Modal>
  );
}
