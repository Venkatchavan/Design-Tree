// Calculation logic: the split % table and supporting-cost parameters. Admin only; audited.
import { useState } from 'react';
import Panel from '../Panel.jsx';
import { DEFAULT_SPLIT, DEFAULT_SUPPORT, supportCost } from '../../lib/financeCalc.js';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFin, useFinMutation } from './finContext.js';
import { ErrorText, Field } from './FinBits.jsx';
import { SPLIT_ROWS } from './exportMasters.js';
import { decimal, money } from './finFormat.js';

const SPLIT_KEYS = [['STR', 'STR'], ['MEP', 'MEP'], ['PHE', 'PHE'], ['FIRE', 'FIRE'], ['ELE', 'ELE'], ['HVAC', 'HVAC'], ['BIMSTR', 'SBIM'], ['BIMMEP', 'BIM MEP'], ['IGBC', 'IGBC']];
const MEP_PARTS = ['PHE', 'FIRE', 'ELE', 'HVAC'];
const CHECK_COST = 24000000;
const valid = (v, max) => String(v).trim() !== '' && Number(v) >= 0 && (max === undefined || Number(v) <= max);

export default function CalculationTab() {
  const { calc, isAdmin } = useFin();
  const split = calc.split ?? DEFAULT_SPLIT;
  const support = calc.support ?? DEFAULT_SUPPORT;
  const [edits, setEdits] = useState({});
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const done = () => { setEdits({}); setReason(''); };
  const save = useFinMutation((body) => financeDashApi.saveParams(body), { done: 'Parameters saved', onSuccess: done });
  const reset = useFinMutation((body) => financeDashApi.resetParams(body), { done: 'Parameters reset to the master values', onSuccess: done });

  const get = (key, fallback) => edits[key] ?? String(fallback ?? '');
  const set = (key) => (e) => setEdits((s) => ({ ...s, [key]: e.target.value }));
  const splitValue = (row, k) => (k === 'MEP' ? MEP_PARTS.reduce((s, p) => s + (Number(get(`s.${row}.${p}`, split[row]?.[p])) || 0), 0) : get(`s.${row}.${k}`, split[row]?.[k]));
  const total = get('total', support.totalEmployeeCost);
  const rows = support.rows.map((r) => ({ ...r, use: get(`r.${r.key}.use`, r.use), annual: get(`r.${r.key}.annual`, r.annual), fixedPct: get(`r.${r.key}.fixedPct`, r.fixedPct) }));
  const preview = supportCost(CHECK_COST, { totalEmployeeCost: Number(total) || 0, rows });

  const submit = () => {
    if (!reason.trim()) return setProblem('Write the reason for changing the parameters.');
    const nextSplit = {};
    for (const [key, value] of Object.entries(edits)) {
      const [kind, row, column] = key.split('.');
      if (kind !== 's') continue;
      if (!valid(value, 100)) return setProblem('Every split % must be a number from 0 to 100.');
      nextSplit[row] = { ...nextSplit[row], [column]: Number(value) };
    }
    if (!valid(total) || !Number(total)) return setProblem('The total employee cost must be a number above zero.');
    const changed = [];
    for (const r of rows) {
      if (!['use', 'annual', 'fixedPct'].some((f) => edits[`r.${r.key}.${f}`] !== undefined)) continue;
      if (r.use === 'annual' && !valid(r.annual)) return setProblem(`Enter the annual cost for ${r.name}.`);
      if (r.use === 'fixed' && !valid(r.fixedPct, 100)) return setProblem(`Enter the fixed % for ${r.name}.`);
      changed.push({ key: r.key, use: r.use, ...(valid(r.annual) ? { annual: Number(r.annual) } : {}), fixedPct: valid(r.fixedPct, 100) ? Number(r.fixedPct) : null });
    }
    const supportBody = { ...(edits.total !== undefined ? { totalEmployeeCost: Number(total) } : {}), ...(changed.length ? { rows: changed } : {}) };
    if (!Object.keys(nextSplit).length && !Object.keys(supportBody).length) return setProblem('Nothing has changed.');
    setProblem('');
    return save.mutate({ reason: reason.trim(), ...(Object.keys(nextSplit).length ? { split: nextSplit } : {}), ...(Object.keys(supportBody).length ? { support: supportBody } : {}) });
  };
  const restore = () => {
    if (!reason.trim()) return setProblem('Write the reason for resetting to the master values.');
    setProblem('');
    return reset.mutate({ reason: reason.trim() });
  };
  const box = (label, key, value, readOnly) => (
    <input className="form-input" type="number" step="any" min="0" aria-label={label} value={value} readOnly={readOnly || !isAdmin} onChange={key ? set(key) : undefined} style={{ width: String(value).length > 6 ? 140 : 96, minWidth: 0 }} />
  );

  return (
    <>
      <Panel title="Split % table (rows 2–5 of the Sales Distribution master)" sub="MEP is the sum of PHE to HVAC. Structure on SMEP – Commercial uses the SMEP – Residential factor, as in the master.">
        <div className="fin-scroll">
          <table className="fin-table">
            <thead><tr><th scope="col">Project type</th>{SPLIT_KEYS.map(([k, label]) => <th key={k} scope="col" className="r">{label} %</th>)}</tr></thead>
            <tbody>
              {SPLIT_ROWS.map(([row, label]) => (
                <tr key={row}>
                  <td>{label}</td>
                  {SPLIT_KEYS.map(([k, column]) => <td key={k} className="r">{box(`${label} ${column} %`, k === 'MEP' ? null : `s.${row}.${k}`, splitValue(row, k), k === 'MEP')}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Supporting cost parameters (rows 3–5 of the Team Wise master)">
        <div className="fin-form">
          <Field label="Total employee cost (₹)">{box('Total employee cost', 'total', total)}</Field>
          <div className="fin-scroll">
            <table className="fin-table">
              <thead><tr><th scope="col">Column</th><th scope="col" className="r">Annual cost (row 5)</th><th scope="col" className="r">% of total (row 4)</th><th scope="col" className="r">Fixed % (row 3)</th><th scope="col">Formula uses</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <td>{r.name}</td>
                    <td className="r">{box(`${r.name} annual cost`, `r.${r.key}.annual`, r.annual)}</td>
                    <td className="r">{Number(total) ? `${((Number(r.annual) / Number(total)) * 100).toFixed(3)}%` : '—'}</td>
                    <td className="r">{box(`${r.name} fixed %`, `r.${r.key}.fixedPct`, r.fixedPct)}</td>
                    <td>
                      <select className="form-input" aria-label={`${r.name} formula uses`} value={r.use} disabled={!isAdmin} onChange={set(`r.${r.key}.use`)}>
                        <option value="annual">% of total (row 4)</option>
                        <option value="fixed">Fixed % (row 3)</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fin-note">Check value: teamwise cost {money(CHECK_COST)} → B {money(preview.b)} and E′ {money(preview.ePrime)}. The master gives ₹2,91,89,618 and ₹3,00,84,652. Total employee cost in use: ₹{decimal(Number(total) || 0)}.</p>
        </div>
      </Panel>
      {isAdmin ? (
        <Panel title="Save changes">
          <div className="fin-form">
            <Field label="Reason (required)"><input className="form-input" value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} /></Field>
            {problem && <p className="fin-error" role="alert">{problem}</p>}
            <ErrorText error={save.error ?? reset.error} />
            <div className="fin-row end">
              <button type="button" className="approve-btn" disabled={reset.isPending} onClick={restore}>Reset to master values</button>
              <button type="button" className="approve-btn" disabled={!Object.keys(edits).length} onClick={done}>Discard</button>
              <button type="button" className="btn-primary" disabled={!Object.keys(edits).length || save.isPending} onClick={submit}>{save.isPending ? 'Saving…' : 'Save parameters'}</button>
            </div>
          </div>
        </Panel>
      ) : <p className="fin-note">Only the Admin changes the calculation parameters.</p>}
    </>
  );
}
