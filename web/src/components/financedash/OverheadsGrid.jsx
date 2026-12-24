// Every amount is an editable box. Tab / Enter next box, ↑ ↓ line above / below, Esc undo box, Ctrl+S save.
import { Fragment, useRef } from 'react';
import { cellState, lineKey } from './overheadModel.js';
import { editedTitle, money, monthText } from './finFormat.js';

export default function OverheadsGrid({ model, changes, totals, readOnly, onType, onUndo, onSave, onLine }) {
  const table = useRef(null);
  const { months, groups } = model;
  const focusAt = (row, col) => {
    const box = table.current?.querySelector(`input[data-r="${row}"][data-c="${col}"]`);
    if (!box) return false;
    box.focus();
    box.select();
    return true;
  };
  const keys = (e, row, col, key) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); onSave(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      // Next box along; past the last month, the first box of the next line. Locked boxes are skipped.
      for (let r = row, c = col + 1; r < 2000; c += 1) {
        if (c >= months.length) { r += 1; c = 0; if (!table.current?.querySelector(`input[data-r="${r}"]`)) return; }
        if (focusAt(r, c)) return;
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      focusAt(row + (e.key === 'ArrowDown' ? 1 : -1), col);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onUndo(key);
    }
  };

  const lineAt = new Map(groups.flatMap((g) => g.lines).map((l, i) => [lineKey(l.category, l.line), i]));
  return (
    <div className="fin-scroll">
      <table className="fin-table fin-grid" ref={table}>
        <thead>
          <tr>
            <th scope="col">Category / line</th>
            {months.map((m) => <th key={m} scope="col" className="r">{monthText(m)}</th>)}
            <th scope="col" className="r">Total</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.category}>
              {g.lines.map((l) => {
                const row = lineAt.get(lineKey(l.category, l.line));
                const label = l.line || g.category;
                return (
                  <tr key={lineKey(l.category, l.line)}>
                    <td>
                      {l.line ? <span title={g.category}>{l.line}</span> : <span className="fin-note">{g.category}</span>}
                      {!readOnly && l.entries.length > 0 && <button type="button" className="fin-link fin-noprint" style={{ marginLeft: 6 }} aria-label={`Rename, move or delete ${label}`} title="Rename, move or delete" onClick={() => onLine(l)}>✎</button>}
                    </td>
                    {months.map((m, col) => {
                      const cell = cellState(model, changes, l.category, l.line, m);
                      const edited = cell.entries.find((x) => x.edited)?.edited;
                      const many = cell.entries.length > 1;
                      return (
                        <td key={m} className={`r${cell.changed ? ' changed' : ''}${edited ? ' edited' : ''}`}>
                          {readOnly || many ? (
                            <span title={many ? `${cell.entries.length} entries make this amount. Change them in All entries.` : edited ? editedTitle(Object.values(edited)[0]) : undefined}>
                              {cell.saved === null ? '—' : money(cell.saved)}{many ? ' *' : ''}
                            </span>
                          ) : (
                            <input
                              type="text"
                              inputMode="decimal"
                              data-r={row}
                              data-c={col}
                              aria-label={`${g.category}, ${l.line || 'amount'}, ${monthText(m)}`}
                              aria-invalid={cell.invalid || undefined}
                              title={edited ? editedTitle(Object.values(edited)[0]) : undefined}
                              value={cell.text}
                              onChange={(e) => onType(cell.key, e.target.value, { category: l.category, line: l.line, month: m })}
                              onKeyDown={(e) => keys(e, row, col, cell.key)}
                              onFocus={(e) => e.target.select()}
                            />
                          )}
                        </td>
                      );
                    })}
                    <td className="r">{money(totals.byLine[lineKey(l.category, l.line)] ?? 0)}</td>
                  </tr>
                );
              })}
              <tr className="subtotal">
                <td>{g.category} total</td>
                {months.map((m) => <td key={m} className="r">{money(totals.byCategoryMonth[`${g.category}\u0001${m}`] ?? 0)}</td>)}
                <td className="r">{money(totals.byCategory[g.category] ?? 0)}</td>
              </tr>
            </Fragment>
          ))}
          <tr className="subtotal">
            <td>Year to date</td>
            {months.map((m, i) => <td key={m} className="r">{money(months.slice(0, i + 1).reduce((s, x) => s + totals.byMonth[x], 0))}</td>)}
            <td className="r">{money(totals.total)}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td>Monthly total</td>
            {months.map((m) => <td key={m} className="r">{money(totals.byMonth[m])}</td>)}
            <td className="r">{money(totals.total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
