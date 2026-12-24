// Step 1 and 2 of every upload: choose the file and sheet, then match its columns.
import { cellText } from './importRead.js';
import { Field } from './FinBits.jsx';
import { colLetter } from '../../lib/financeDashExport.js';

export default function ImportFile({ file, fields }) {
  const { state } = file;
  const header = state?.rows[state.headerAt] ?? [];
  const width = state ? Math.max(header.length, ...Object.values(state.map).map((v) => v + 1)) : 0;
  const missing = state ? fields.filter((f) => f.required && !(state.map[f.key] >= 0)) : [];
  return (
    <div className="fin-form">
      <Field label="1. Choose an .xlsx or .csv file">
        <input className="form-input" type="file" accept=".xlsx,.xls,.xlsm,.csv" onChange={(e) => file.pick(e.target.files?.[0])} />
      </Field>
      {file.error && <p className="fin-error" role="alert">{file.error}</p>}
      {state && (
        <>
          <div className="fin-form-grid">
            <Field label="Sheet">
              <select className="form-input" value={state.sheet} onChange={(e) => file.chooseSheet(Number(e.target.value))}>
                {state.sheets.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Header row">
              <input className="form-input" type="number" min="1" max={state.rows.length} value={state.headerAt + 1} onChange={(e) => { const n = Number(e.target.value); if (n >= 1 && n <= state.rows.length) file.chooseHeader(n - 1); }} />
            </Field>
          </div>
          <details open={missing.length > 0}>
            <summary className="fin-note">2. Check the column mapping ({fields.filter((f) => state.map[f.key] >= 0).length} of {fields.length} matched)</summary>
            <div className="fin-form-grid" style={{ marginTop: 8 }}>
              {fields.map((f) => (
                <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`}>
                  <select className="form-input" value={state.map[f.key] ?? -1} onChange={(e) => file.chooseColumn(f.key, Number(e.target.value))}>
                    <option value={-1}>Not in the file</option>
                    {Array.from({ length: width }, (_, i) => <option key={i} value={i}>{`${colLetter(i + 1)} — ${cellText(header[i]) || '(no heading)'}`}</option>)}
                  </select>
                </Field>
              ))}
            </div>
          </details>
          {missing.length > 0 && <p className="fin-warn">Choose the column for: {missing.map((f) => f.label).join(', ')}.</p>}
        </>
      )}
    </div>
  );
}
