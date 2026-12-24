import { useId, useState } from 'react';
import { financeTeamApi } from '../../lib/financeTeamApi.js';
import { FILE_TYPES, MAX_FILE_BYTES } from '../../lib/financeTeamRules.js';

export function Field({ label, children, full }) {
  return <label className={`ft-field${full ? ' ft-full' : ''}`}><span className="form-label">{label}</span>{children}</label>;
}

export function Text({ label, value, onChange, full, type = 'text', ...rest }) {
  return (
    <Field label={label} full={full}>
      <input className="form-input" type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} />
    </Field>
  );
}
export const Money = (props) => <Text type="number" min="0" step="0.01" inputMode="decimal" {...props} />;
export const Day = (props) => <Text type="date" {...props} />;

export function Area({ label, value, onChange, ...rest }) {
  return (
    <Field label={label} full>
      <textarea className="form-input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} />
    </Field>
  );
}

// options: strings or [value, label]; `off` lists values that cannot be chosen.
export function Select({ label, value, onChange, options, blank, off = [], ...rest }) {
  return (
    <Field label={label}>
      <select className="filter-select" value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest}>
        {blank !== undefined && <option value="">{blank}</option>}
        {options.map((o) => {
          const [v, text] = Array.isArray(o) ? o : [o, o];
          return <option key={v} value={v} disabled={off.includes(v) && v !== value}>{text}</option>;
        })}
      </select>
    </Field>
  );
}

export function Check({ label, checked, onChange, disabled }) {
  return <label className="ft-check"><input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
}

// Free text with suggestions from a list.
export function Suggest({ label, value, onChange, options, ...rest }) {
  const id = useId();
  return (
    <Field label={label}>
      <input className="form-input" list={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} autoComplete="off" {...rest} />
      <datalist id={id}>{[...new Set(options.filter(Boolean))].map((o) => <option key={o} value={o} />)}</datalist>
    </Field>
  );
}

const ACCEPT = Object.keys(FILE_TYPES).map((e) => `.${e}`).join(',');
// Saved documents (download / remove) and files picked for the next save.
export function FileBox({ kind, record, picked, onPick, canEdit }) {
  const [files, setFiles] = useState(record?.files ?? []);
  const [problem, setProblem] = useState('');
  const remove = async (file) => {
    if (!window.confirm(`Remove ${file.name}?`)) return;
    try {
      setFiles((await financeTeamApi.removeFile(kind, record._id, file._id)).item.files);
    } catch (err) {
      setProblem(err.message);
    }
  };
  const pick = (e) => {
    const list = [...e.target.files];
    const big = list.find((f) => f.size > MAX_FILE_BYTES);
    setProblem(big ? `${big.name} is over 20 MB. Choose a smaller file.` : '');
    onPick(big ? [] : list);
    if (big) e.target.value = '';
  };
  return (
    <fieldset className="ft-fieldset">
      <legend>Documents</legend>
      <ul className="ft-files">
        {files.map((f) => (
          <li key={f._id}>
            <a href={financeTeamApi.fileUrl(kind, record._id, f._id)} download>{f.name}</a>
            {canEdit && <button type="button" className="ft-link" onClick={() => remove(f)}>Remove</button>}
          </li>
        ))}
        {!files.length && <li className="ft-muted">No documents attached.</li>}
      </ul>
      {canEdit && (
        <Field label="Attach PDF or image files (up to 20 MB each)">
          <input type="file" multiple accept={ACCEPT} onChange={pick} />
        </Field>
      )}
      {picked.length > 0 && <p className="ft-muted">{picked.length} to be uploaded when you save.</p>}
      {problem && <p className="ft-red" role="alert">{problem}</p>}
    </fieldset>
  );
}
