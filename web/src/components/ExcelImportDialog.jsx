// 29 Dec 2026: one import window for Purchase Orders, Travel Bills and Travel Booking. The file is read in the
// browser, its columns are matched to DT-MIS fields, and the server checks every row before anything is saved.
//   types: [{ key, label, fields: [{ key, label, aliases, type: 'text' | 'date' | 'number' | 'yesno', required, sample }] }]
//   send(typeKey, { fileName, rows, dryRun }) -> { results: [{ row, ok, label, message }], imported }
import { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { autoMap, cellText, findHeader, norm, readSheets, toDay, toNumber } from './financedash/importRead.js';
import DataTable from './DataTable.jsx';
import Modal from './Modal.jsx';

const MAX_ROWS = 500;
const TIME = /[\sT,]+\d{1,2}:\d{2}(:\d{2})?\s*([ap]\.?m\.?)?$/i;
const convert = (type, v) => {
  // Travel files often carry the time with the date.
  if (type === 'date') return toDay(typeof v === 'string' ? v.trim().replace(TIME, '') : v) ?? cellText(v);
  if (type === 'number') { const n = toNumber(v); return n === null ? '' : Number.isNaN(n) ? cellText(v) : n; }
  if (type === 'yesno') return /^(y|yes|true|1)$/i.test(cellText(v)) ? true : /^(n|no|false|0)$/i.test(cellText(v)) ? false : cellText(v);
  return cellText(v);
};
const fits = (sheet, fields) => findHeader(sheet.rows, fields).hits;

// Rows under the header as { row, values }. Blank rows and the Total row of our own reports are left out.
function rowsOf(sheet, at, map, fields) {
  return sheet.rows.slice(at + 1).map((cells, i) => ({ row: at + i + 2, cells }))
    .filter(({ cells }) => cells.some((c) => cellText(c)) && !/^(grand )?total$/i.test(cellText(cells.find((c) => cellText(c)))))
    .map(({ row, cells }) => ({
      row, values: Object.fromEntries(fields.filter((f) => map[f.key] >= 0).map((f) => [f.key, convert(f.type, cells[map[f.key]])]).filter(([, v]) => v !== '')),
    }))
    .filter(({ values }) => Object.keys(values).length);
}

function downloadSample(type) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([type.fields.map((f) => f.label), type.fields.map((f) => f.sample ?? '')]);
  ws['!cols'] = type.fields.map((f) => ({ wch: Math.max(14, f.label.length + 2) }));
  XLSX.utils.book_append_sheet(wb, ws, type.label.slice(0, 31));
  XLSX.writeFile(wb, `${type.label} import format.xlsx`);
}

export default function ExcelImportDialog({ title, types, send, onClose, onImported }) {
  const [typeKey, setTypeKey] = useState(types[0].key);
  const [file, setFile] = useState(null); // { name, sheets }
  const [found, setFound] = useState(null); // { sheet, at, map }
  const [check, setCheck] = useState(null); // { rows, results }
  const [done, setDone] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const turn = useRef(0);
  const type = types.find((t) => t.key === typeKey);

  const verify = async (name, next, fields, key) => {
    const mine = ++turn.current;
    setFound(next); setCheck(null); setError('');
    const rows = rowsOf(next.sheet, next.at, next.map, fields);
    if (!rows.length) return setError('No rows were found under the headings. Check the file, or match the columns below.');
    if (rows.length > MAX_ROWS) return setError(`This file has ${rows.length} rows. Import at most ${MAX_ROWS} at a time.`);
    setBusy('Checking the rows…');
    try {
      const { results } = await send(key, { fileName: name, rows, dryRun: true });
      if (mine === turn.current) setCheck({ rows, results });
    } catch (e) { if (mine === turn.current) setError(e.message); } finally { if (mine === turn.current) setBusy(''); }
    return undefined;
  };
  // The sheet whose headings match best, for the chosen kind of record.
  const start = (f, t) => {
    const sheet = [...f.sheets].sort((a, b) => fits(b, t.fields) - fits(a, t.fields))[0];
    if (!sheet?.rows.length) { setFound(null); setCheck(null); return setError('This file is empty.'); }
    const { at } = findHeader(sheet.rows, t.fields);
    return verify(f.name, { sheet, at, map: autoMap(sheet.rows[at], t.fields) }, t.fields, t.key);
  };
  const pick = async (e) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    setDone(null); setFound(null); setCheck(null); setError('');
    if (!/\.(xlsx|xls|csv)$/i.test(chosen.name)) { setFile(null); setError('Choose an Excel (.xlsx, .xls) or CSV file.'); return; }
    try {
      const next = { name: chosen.name, sheets: await readSheets(chosen) };
      setFile(next);
      start(next, type);
    } catch { setFile(null); setError('This file could not be read. Save it again as .xlsx and try once more.'); }
  };
  const good = check?.results.filter((r) => r.ok) ?? [];
  const bad = check?.results.filter((r) => !r.ok) ?? [];
  const save = async () => {
    setBusy('Importing…'); setError('');
    const ready = new Set(good.map((r) => r.row));
    try {
      const result = await send(typeKey, { fileName: file.name, rows: check.rows.filter((r) => ready.has(r.row)), dryRun: false });
      setDone({ imported: result.imported, failed: [...bad, ...result.results.filter((r) => !r.ok)] });
      setCheck(null); setFound(null);
      onImported?.();
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  };

  const heads = found ? found.sheet.rows[found.at].map((h, i) => [i, cellText(h)]).filter(([, h]) => h) : [];
  const used = new Set(Object.values(found?.map ?? {}));
  const unused = heads.filter(([i, h]) => !used.has(i) && norm(h)).map(([, h]) => h);
  const table = (rows) => (
    <div style={{ maxHeight: 280, overflow: 'auto', marginTop: 8 }}>
      <DataTable rows={rows} columns={[
        { key: 'row', label: 'Row' },
        { key: 'label', label: 'Record', render: (r) => r.label || '—' },
        { key: 'message', label: 'Result', render: (r) => <span style={r.ok ? undefined : { color: 'var(--rust)' }}>{r.message || 'Ready'}</span> },
      ]} />
    </div>
  );
  return (
    <Modal title={title} onClose={busy === 'Importing…' ? () => {} : onClose} wide>
      {done ? (
        <>
          <p role="status"><strong>{done.imported} imported</strong>{done.failed.length ? `, ${done.failed.length} left out.` : '.'}</p>
          {done.failed.length > 0 && table(done.failed)}
          <div style={{ marginTop: 14 }}><button type="button" className="btn-primary" onClick={onClose}>Close</button></div>
        </>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
            {types.length > 1 && (
              <label className="form-label">What the file contains
                <select className="filter-select" style={{ display: 'block', marginTop: 4 }} value={typeKey} disabled={!!busy}
                  onChange={(e) => { setTypeKey(e.target.value); if (file) start(file, types.find((t) => t.key === e.target.value)); }}>
                  {types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select>
              </label>
            )}
            <label className="form-label">Excel or CSV file
              <input type="file" className="form-input" style={{ display: 'block', marginTop: 4 }} accept=".xlsx,.xls,.csv" disabled={!!busy} onChange={pick} />
            </label>
            <button type="button" className="approve-btn" onClick={() => downloadSample(type)}>Download the format</button>
          </div>
          {file && <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '10px 0 0' }}>{file.name}{found && file.sheets.length > 1 ? ` · sheet ${found.sheet.name}` : ''}</p>}
          {error && <div className="login-error" role="alert" style={{ display: 'block', marginTop: 10 }}>{error}</div>}
          {busy && <p role="status">{busy}</p>}
          {found && (
            <details style={{ marginTop: 10 }} open={type.fields.some((f) => f.required && found.map[f.key] < 0) || undefined}>
              <summary>Match columns ({type.fields.filter((f) => found.map[f.key] >= 0).length} of {type.fields.length} found{unused.length ? `; not used: ${unused.join(', ')}` : ''})</summary>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8, marginTop: 8 }}>
                {type.fields.map((f) => (
                  <label key={f.key} className="form-label">{f.label}{f.required ? ' *' : ''}
                    <select className="filter-select" style={{ display: 'block', width: '100%', marginTop: 4 }} value={found.map[f.key]} disabled={!!busy}
                      onChange={(e) => verify(file.name, { ...found, map: { ...found.map, [f.key]: Number(e.target.value) } }, type.fields, typeKey)}>
                      <option value={-1}>Not in the file</option>
                      {heads.map(([i, h]) => <option key={i} value={i}>{h}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </details>
          )}
          {check && (
            <>
              <p role="status" style={{ margin: '12px 0 0' }}><strong>{good.length} ready to import</strong>{bad.length ? `, ${bad.length} need correction and will be left out.` : '.'}</p>
              {table([...bad, ...good])}
              <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                <button type="button" className="btn-primary" disabled={!good.length || !!busy} onClick={save}>Import {good.length}</button>
                <button type="button" className="approve-btn" disabled={!!busy} onClick={onClose}>Cancel</button>
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
