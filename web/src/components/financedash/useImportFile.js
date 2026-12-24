// The chosen file, sheet, header row and column mapping of one upload.
import { useState } from 'react';
import { autoMap, findHeader, readSheets } from './importRead.js';

function open(sheets, at, fields, letters) {
  const rows = sheets[at].rows;
  const header = findHeader(rows, fields);
  return { sheets, sheet: at, rows, headerAt: header.at, map: autoMap(rows[header.at] ?? [], fields, { letters }) };
}

export function useImportFile(fields, { letters = false, sheetHint, onChange } = {}) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const set = (next) => {
    setState(next);
    onChange?.();
  };
  return {
    state,
    error,
    async pick(file) {
      setError('');
      if (!file) return set(null);
      try {
        const sheets = await readSheets(file);
        // The sheet named like the master, else the one whose header matches best.
        const scores = sheets.map((s, i) => ({ i, score: findHeader(s.rows, fields).hits + (sheetHint?.test(s.name) ? 100 : 0) }));
        const best = scores.sort((a, b) => b.score - a.score)[0];
        if (!best || !sheets[best.i].rows.length) throw new Error('The file has no rows.');
        return set({ ...open(sheets, best.i, fields, letters), fileName: file.name });
      } catch (e) {
        set(null);
        return setError(`The file could not be read. Save it as .xlsx or .csv and try again. (${e.message})`);
      }
    },
    chooseSheet: (at) => set({ ...state, ...open(state.sheets, at, fields, letters) }),
    chooseHeader: (at) => set({ ...state, headerAt: at, map: autoMap(state.rows[at] ?? [], fields, { letters }) }),
    chooseColumn: (key, column) => set({ ...state, map: { ...state.map, [key]: column } }),
    clear: () => set(null),
  };
}
