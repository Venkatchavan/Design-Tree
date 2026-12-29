import { useState } from 'react';
import { financeTeamApi } from '../../lib/financeTeamApi.js';
import { ErrorLine } from './common.jsx';
import { downloadCsv, downloadExcel, printTab } from './util.js';

// Filter bar with the three downloads and, when `onImport` is given, an Import button. `selects` are [key, label, any-text, options].
export default function Toolbar({ area, filters, onChange, onClear, dirty, searchHint, selects, summary, canDownload, report, onImport }) {
  const [error, setError] = useState(null);
  const set = (key) => (e) => onChange(key, e.target.value);
  // Asks the server first, so a permission withdrawn a moment ago applies at once.
  const download = async (kind) => {
    setError(null);
    try {
      await financeTeamApi.downloadCheck(area);
      if (kind === 'print') return printTab();
      const { name, sheets, tables } = report();
      return kind === 'excel' ? downloadExcel(sheets, name) : downloadCsv(tables, name);
    } catch (err) {
      return setError(err);
    }
  };
  return (
    <div className="ft-toolbar" role="search" aria-label="Filters">
      <div className="ft-filters">
        <label className="ft-search">Search<input type="search" data-no-expand className="form-input" placeholder={searchHint} value={filters.q} onChange={set('q')} /></label>
        <label>From date<input type="date" className="form-input" value={filters.from} max={filters.to || undefined} onChange={set('from')} /></label>
        <label>To date<input type="date" className="form-input" value={filters.to} min={filters.from || undefined} onChange={set('to')} /></label>
        {selects.map(([key, label, any, options]) => (
          <label key={key}>
            {label}
            <select className="filter-select" value={filters[key]} onChange={set(key)}>
              <option value="">{any}</option>
              {options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className="ft-toolbar-foot">
        <div className="ft-buttons">
          <span className="ft-muted" aria-live="polite">{summary}</span>
          <button type="button" className="approve-btn" disabled={!dirty} onClick={onClear}>Clear filters</button>
        </div>
        {(canDownload || onImport) && (
          <div className="ft-buttons">
            {onImport && <button type="button" className="approve-btn" onClick={onImport}>Import</button>}
            {canDownload && <button type="button" className="approve-btn" onClick={() => download('excel')}>Download Excel report</button>}
            {canDownload && <button type="button" className="approve-btn" onClick={() => download('csv')}>Download this tab (CSV)</button>}
            {canDownload && <button type="button" className="approve-btn" onClick={() => download('print')}>Print / PDF</button>}
          </div>
        )}
      </div>
      <ErrorLine error={error} />
    </div>
  );
}
