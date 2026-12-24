// Plain SVG / CSS charts. Every mark has its value in text, on the chart or directly under it.
import { useCallback, useRef, useState } from 'react';
import { money, monthText, shortMoney } from './finFormat.js';

export function Bars({ items, label }) {
  const values = items.map((i) => Number(i.value) || 0);
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const zero = (-min / span) * 100;
  return (
    <div className="fin-bars" role="list" aria-label={label}>
      {items.map((item, i) => {
        const v = values[i];
        const width = (Math.abs(v) / span) * 100;
        const style = v < 0 ? { left: `${zero - width}%`, width: `${width}%` } : { left: `${zero}%`, width: `${width}%` };
        const body = (
          <>
            <span className="fin-bar-name" title={item.name}>{item.name}</span>
            <span className="fin-bar-track" aria-hidden="true">
              {min < 0 && <em style={{ left: `${zero}%` }} />}
              {v !== 0 && <i className={v < 0 ? 'neg' : item.alt ? 'alt' : undefined} style={style} />}
            </span>
            <span className="fin-bar-value">{item.text ?? money(v)}</span>
          </>
        );
        return item.onClick
          ? <button key={item.key ?? item.name} type="button" role="listitem" className="fin-bar" onClick={item.onClick}>{body}</button>
          : <div key={item.key ?? item.name} role="listitem" className="fin-bar">{body}</div>;
      })}
    </div>
  );
}

// A − E = F, then − C, T, O = H. Deductions float from the running total.
export function Bridge({ row, onPick }) {
  const n = (v) => Number(v) || 0;
  const steps = [
    { key: 'A', name: 'Fee billed (A)', from: 0, to: n(row.A), value: n(row.A) },
    { key: 'E', name: 'Less manpower cost (E)', from: n(row.A), to: n(row.F), value: -n(row.E), alt: true },
    { key: 'F', name: 'Net after manpower (F)', from: 0, to: n(row.F), value: n(row.F) },
    { key: 'C', name: 'Less operating expenses (C)', from: n(row.F), to: n(row.G), value: -n(row.C), alt: true },
    { key: 'T', name: 'Less travel (T)', from: n(row.G), to: n(row.G) - n(row.T), value: -n(row.T), alt: true },
    { key: 'O', name: 'Less other overheads (O)', from: n(row.G) - n(row.T), to: n(row.H), value: -n(row.O), alt: true },
    { key: 'H', name: 'Net after all expenses (H)', from: 0, to: n(row.H), value: n(row.H) },
  ];
  const all = steps.flatMap((s) => [s.from, s.to]);
  const max = Math.max(0, ...all);
  const min = Math.min(0, ...all);
  const span = max - min || 1;
  const pos = (v) => ((v - min) / span) * 100;
  return (
    <div className="fin-bars" role="list" aria-label="Fee to net bridge">
      {steps.map((s) => (
        <button key={s.key} type="button" role="listitem" className="fin-bar" onClick={() => onPick?.(s.key)}>
          <span className="fin-bar-name" title={s.name}>{s.name}</span>
          <span className="fin-bar-track" aria-hidden="true">
            {min < 0 && <em style={{ left: `${pos(0)}%` }} />}
            {s.value !== 0 && (
              <i className={s.alt ? 'alt' : s.value < 0 ? 'neg' : undefined} style={{ left: `${pos(Math.min(s.from, s.to))}%`, width: `${(Math.abs(s.to - s.from) / span) * 100}%` }} />
            )}
          </span>
          <span className="fin-bar-value">{money(s.value)}</span>
        </button>
      ))}
    </div>
  );
}

const H = 230;
const LEFT = 62;
const BOTTOM = 24;
const TOP = 10;

// The drawing is as wide as its box, so axis text keeps its size on a phone and on a wide screen.
function useWidth() {
  const [width, setWidth] = useState(560);
  const observer = useRef(null);
  const ref = useCallback((node) => {
    observer.current?.disconnect();
    if (!node || typeof ResizeObserver !== 'function') return;
    observer.current = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry.contentRect.width))));
    observer.current.observe(node);
  }, []);
  return [ref, width];
}

function niceStep(max) {
  const raw = max / 4 || 1;
  const base = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * base).find((s) => s >= raw) ?? base * 10;
}

// data: [{ month, a, b }]
export function MonthlyColumns({ data, series = ['Revenue', 'Expenditure'], onPick }) {
  const [hover, setHover] = useState(null);
  const [box, W] = useWidth();
  const values = data.flatMap((d) => [Number(d.a) || 0, Number(d.b) || 0]);
  const top = Math.max(0, ...values);
  const low = Math.min(0, ...values);
  const step = niceStep(Math.max(top, -low));
  const max = Math.max(step, Math.ceil(top / step) * step);
  const min = Math.floor(low / step) * step;
  const y = (v) => TOP + ((max - v) / (max - min)) * (H - TOP - BOTTOM);
  const slot = (W - LEFT) / (data.length || 1);
  const width = Math.max(3, Math.min(18, (slot - 8) / 2));
  const bar = (x, v, color) => {
    if (!v) return null;
    const h = Math.abs(y(v) - y(0));
    const r = Math.min(4, h, width / 2);
    const end = y(v);
    const base = y(0);
    const dir = v > 0 ? 1 : -1;
    return <path d={`M${x},${base} V${end + r * dir} Q${x},${end} ${x + r},${end} H${x + width - r} Q${x + width},${end} ${x + width},${end + r * dir} V${base} Z`} fill={color} />;
  };
  const ticks = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(v);
  const active = data.find((d) => d.month === hover);
  return (
    <div className="fin-chart" ref={box}>
      <div className="fin-legend">
        <span><i style={{ background: 'var(--fin-series-1)' }} />{series[0]}</span>
        <span><i style={{ background: 'var(--fin-series-2)' }} />{series[1]}</span>
      </div>
      <p className="fin-note" aria-live="polite" style={{ minHeight: 19 }}>
        {active ? `${monthText(active.month)}: ${series[0]} ${money(active.a)}, ${series[1]} ${money(active.b)}` : 'Point at a month to read its figures.'}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`${series[0]} and ${series[1]} by month`}>
        {ticks.map((v) => (
          <g key={v}>
            <line className="grid" x1={LEFT} x2={W} y1={y(v)} y2={y(v)} />
            <text x={LEFT - 6} y={y(v) + 4} textAnchor="end">{shortMoney(v)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = LEFT + i * slot + (slot - width * 2 - 2) / 2;
          const text = `${monthText(d.month)}: ${series[0]} ${money(d.a)}, ${series[1]} ${money(d.b)}`;
          return (
            <g key={d.month} tabIndex={0} role="button" aria-label={text} style={{ cursor: onPick ? 'pointer' : 'default' }}
              onMouseEnter={() => setHover(d.month)} onFocus={() => setHover(d.month)} onClick={() => onPick?.(d.month)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick?.(d.month); } }}>
              <rect x={LEFT + i * slot} y={TOP} width={slot} height={H - TOP - BOTTOM} fill="transparent" />
              {bar(x, Number(d.a) || 0, 'var(--fin-series-1)')}
              {bar(x + width + 2, Number(d.b) || 0, 'var(--fin-series-2)')}
              <text x={LEFT + i * slot + slot / 2} y={H - 8} textAnchor="middle">{monthText(d.month).slice(0, slot < 24 ? 1 : 3)}</text>
            </g>
          );
        })}
      </svg>
      <details>
        <summary className="fin-note">Show the figures</summary>
        <div className="fin-scroll" style={{ marginTop: 6 }}>
          <table className="fin-table">
            <thead><tr><th scope="col">Month</th><th scope="col" className="r">{series[0]}</th><th scope="col" className="r">{series[1]}</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.month}><td>{monthText(d.month)}</td><td className="r">{money(d.a)}</td><td className="r">{money(d.b)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
