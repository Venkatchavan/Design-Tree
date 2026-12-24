// Monthly snapshots (section 12.3): frozen figures and the change since they were taken.
import { useState } from 'react';
import Panel from '../Panel.jsx';
import { applyFilters, consolidated } from '../../lib/financeCalc.js';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFin, useFinMutation } from './finContext.js';
import FinTable from './FinTable.jsx';
import { Empty, ErrorText, Field } from './FinBits.jsx';
import { LABELS } from './finCols.js';
import { dateTimeText, fyMonths, monthText, todayIst } from './finFormat.js';

const KEYS = ['A', 'B', 'E', 'C', 'T', 'O', 'H'];

export default function SnapshotsTab() {
  const { data, lines, calc, names, fy, canEdit } = useFin();
  const snapshots = [...(data.snapshots ?? [])].reverse();
  const months = fyMonths(fy).filter((m) => m <= todayIst().slice(0, 7));
  const [month, setMonth] = useState(months.at(-1) ?? '');
  const [chosen, setChosen] = useState('');
  const save = useFinMutation((body) => financeDashApi.saveSnapshot(body), { done: 'Snapshot saved' });
  const snap = snapshots.find((s) => String(s.id) === chosen) ?? snapshots[0];

  // Today's figures for the snapshot's month, unfiltered, so only later corrections show.
  const rowsOf = () => {
    if (!snap) return [];
    const report = consolidated(applyFilters(lines, { month: snap.month }), calc);
    const current = new Map(report.departments.map((d) => [d.name, d.total]));
    const frozen = new Map((snap.figures?.departments ?? []).map((d) => [d.name, d]));
    const list = [
      ...(snap.figures?.company ? [['Company', snap.figures.company, report.total]] : []),
      ...[...new Set([...frozen.keys(), ...current.keys()])].map((key) => [names.department(key), frozen.get(key), current.get(key)]),
    ];
    return list.flatMap(([name, then, now]) => KEYS.map((k) => ({
      key: `${name}|${k}`,
      name,
      figure: LABELS[k],
      then: then?.[k] ?? 0,
      now: now?.[k] ?? 0,
      change: Math.abs((now?.[k] ?? 0) - (then?.[k] ?? 0)) < 0.5 ? 0 : (now?.[k] ?? 0) - (then?.[k] ?? 0),
    })));
  };
  const rows = rowsOf();

  return (
    <>
      {canEdit && (
        <Panel title="Freeze a month" sub="Company and department figures are stored as they are now; all history is kept">
          <div className="fin-form">
            <div className="fin-form-grid">
              <Field label="Month">
                <select className="form-input" value={month} onChange={(e) => setMonth(e.target.value)}>
                  {months.map((m) => <option key={m} value={m}>{monthText(m)}</option>)}
                </select>
              </Field>
              <div className="fin-row"><button type="button" className="btn-primary" disabled={!month || save.isPending} onClick={() => save.mutate({ month })}>{save.isPending ? 'Saving…' : 'Save snapshot'}</button></div>
            </div>
            <ErrorText error={save.error} />
          </div>
        </Panel>
      )}
      {!snap ? (
        <Empty title="No snapshots for this financial year">{canEdit ? 'Freeze a month above; later corrections then show as the change since the snapshot.' : 'Finance freezes each month; the history appears here.'}</Empty>
      ) : (
        <Panel title="Change since the snapshot">
          <Field label="Snapshot">
            <select className="form-input" value={String(snap.id)} onChange={(e) => setChosen(e.target.value)}>
              {snapshots.map((s) => <option key={s.id} value={String(s.id)}>{`${monthText(s.month)} — saved ${dateTimeText(s.at)}${s.by ? ` by ${s.by}` : ''}`}</option>)}
            </select>
          </Field>
          <div style={{ marginTop: 10 }}>
            <FinTable
              title={`Snapshot of ${monthText(snap.month)}`}
              subtitle={`Saved ${dateTimeText(snap.at)}`}
              totals={false}
              rows={rows}
              columns={[{ key: 'name', label: 'Company / department' }, { key: 'figure', label: 'Figure' }, { key: 'then', label: 'At the snapshot', type: 'money' }, { key: 'now', label: 'Now', type: 'money' }, { key: 'change', label: 'Change', type: 'money' }]}
            />
          </div>
        </Panel>
      )}
    </>
  );
}
