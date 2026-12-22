import { fmtSft } from '../../lib/areaRules.js';

// 22 Dec 2026: grouped CSS bars, one group per project; the tables above are the table view.
const STEPS = [1, 0.75, 0.5, 0.25, 0];

// Next round number above the largest value, so the axis reads in clean steps.
function niceMax(value) {
  if (!value) return 100;
  const unit = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 4, 5, 8, 10].map((m) => m * unit).find((m) => m >= value);
}
const tick = (v) => (v >= 1e5 ? `${+(v / 1e5).toFixed(2)} L` : v.toLocaleString('en-IN'));

export default function AreaChart({ groups, series, onSelect }) {
  const max = niceMax(Math.max(0, ...groups.flatMap((g) => g.values)));
  return (
    <div className="pas-chart">
      <div className="pas-plot">
        <div className="pas-axis" aria-hidden="true">{STEPS.map((s) => <span key={s} style={{ bottom: `${s * 100}%` }}>{tick(max * s)}</span>)}</div>
        <div className="pas-chart-scroll">
          <div className="pas-groups">
            {groups.map((g) => (
              <div key={g.id} className="pas-group">
                <div className="pas-bars">
                  {series.map((s, i) => {
                    const text = `${g.label} · ${s.label}: ${fmtSft(g.values[i])} SFT`;
                    return (
                      <button key={s.key} type="button" className="pas-bar-hit" title={text} aria-label={text} onClick={() => onSelect(g.id, s.key)}>
                        <span style={{ height: `${g.values[i] / max * 100}%`, background: s.color }} />
                      </button>
                    );
                  })}
                </div>
                <div className="pas-group-label" title={g.label}>{g.label}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="pas-legend">{series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}</div>
    </div>
  );
}
