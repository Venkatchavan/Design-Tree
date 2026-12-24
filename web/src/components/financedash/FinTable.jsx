// Every table of the dashboard: sort, search, totals, Excel and PDF of what is shown.
import { useMemo, useRef, useState } from 'react';
import { toast } from '../../lib/toast.js';
import { cellValue, exportTable, isSummable } from '../../lib/financeDashExport.js';
import { byText, dateText, decimal, money, monthText, sumBy } from './finFormat.js';
import { printNode } from './finPrint.js';
import { EditedValue } from './FinBits.jsx';

const PAGE = 250;
const RIGHT = new Set(['money', 'num', 'pct']);

function shown(col, value) {
  if (value === null || value === undefined || value === '') return '—';
  if (col.type === 'money') return money(value);
  if (col.type === 'num') return decimal(value);
  if (col.type === 'pct') return `${(value * 100).toFixed(1)}%`;
  if (col.type === 'date') return dateText(value);
  if (col.type === 'month') return monthText(value);
  return String(value);
}

export default function FinTable({ title, columns, rows, subtitle = '', onRowClick, empty, search = true, totals = true, actions, fileName }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(null);
  const [limit, setLimit] = useState(PAGE);
  const box = useRef(null);

  const list = useMemo(() => {
    const needle = query.trim().toLowerCase();
    let out = needle
      ? rows.filter((r) => columns.some((c) => String(cellValue(c, r) ?? '').toLowerCase().includes(needle)))
      : rows;
    const col = sort && columns.find((c) => c.key === sort.key);
    if (col) {
      out = [...out].sort((a, b) => {
        const x = cellValue(col, a);
        const y = cellValue(col, b);
        const d = RIGHT.has(col.type) ? (Number(x) || 0) - (Number(y) || 0) : byText(x, y);
        return sort.dir === 'asc' ? d : -d;
      });
    }
    return out;
  }, [rows, columns, query, sort]);

  if (!rows.length && empty) return empty;

  const toggle = (key) => setSort((s) => (s?.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null));
  const summed = totals && columns.some(isSummable);
  const excel = async () => {
    try {
      await exportTable(fileName ?? title, { title, subtitle, columns, rows: list, totals });
    } catch (e) {
      toast.error('The Excel file could not be made.', { description: e.message });
    }
  };
  const pdf = () => {
    // Print every matching row, not only the page shown on screen.
    setLimit(Number.MAX_SAFE_INTEGER);
    setTimeout(() => { printNode(box.current, title, subtitle); setLimit(PAGE); }, 50);
  };

  return (
    <div>
      <div className="fin-toolbar">
        {search && rows.length > 8 && (
          <input type="search" className="form-input" aria-label={`Search ${title}`} placeholder="Search this table" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} />
        )}
        <span className="fin-note">{list.length} {list.length === 1 ? 'row' : 'rows'}</span>
        <span className="fin-spacer" />
        {actions}
        <button type="button" className="approve-btn" disabled={!list.length} onClick={excel}>Excel</button>
        <button type="button" className="approve-btn" disabled={!list.length} onClick={pdf}>PDF</button>
      </div>
      <div ref={box}>
        <div className="fin-scroll">
          <table className="fin-table">
            <caption className="sr-only" style={{ position: 'absolute', left: -9999 }}>{title}</caption>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.key} scope="col" className={RIGHT.has(c.type) ? 'r' : undefined} aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" onClick={() => toggle(c.key)}>{c.label}{sort?.key === c.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.slice(0, limit).map((row, i) => (
                <tr key={row.key ?? row.id ?? i} className={onRowClick ? 'clickable' : undefined} onClick={onRowClick ? () => onRowClick(row) : undefined}>
                  {columns.map((c, at) => {
                    const info = c.edit?.(row);
                    const value = cellValue(c, row);
                    let body = c.render ? c.render(row) : shown(c, value);
                    if (info) body = <EditedValue info={info}>{body}</EditedValue>;
                    // The first cell is a real button so keyboard users can open the row.
                    if (at === 0 && onRowClick) body = <button type="button" className="fin-link" onClick={(e) => { e.stopPropagation(); onRowClick(row); }}>{body}</button>;
                    return <td key={c.key} className={`${RIGHT.has(c.type) ? 'r' : ''}${c.wrap ? ' wrap' : ''}`.trim() || undefined}>{body}</td>;
                  })}
                </tr>
              ))}
              {!list.length && <tr><td colSpan={columns.length}>{rows.length ? 'Nothing matches this search.' : 'No records for the filters chosen.'}</td></tr>}
            </tbody>
            {summed && list.length > 0 && (
              <tfoot>
                <tr>
                  {columns.map((c, i) => (
                    <td key={c.key} className={RIGHT.has(c.type) ? 'r' : undefined}>
                      {isSummable(c) ? shown(c, sumBy(list, (r) => cellValue(c, r))) : i === 0 ? 'Total' : ''}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
      {list.length > limit && (
        <button type="button" className="approve-btn" style={{ marginTop: 8 }} onClick={() => setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - limit)} more of {list.length - limit}</button>
      )}
    </div>
  );
}
