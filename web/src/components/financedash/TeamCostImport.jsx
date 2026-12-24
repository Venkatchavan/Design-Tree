// Team Wise upload: a check of the sheet against the dashboard. Nothing is stored from the rows.
import { useMemo, useState } from 'react';
import Panel from '../Panel.jsx';
import { DEFAULT_SUPPORT } from '../../lib/financeCalc.js';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFin, useFinMutation } from './finContext.js';
import ImportFile from './ImportFile.jsx';
import { useImportFile } from './useImportFile.js';
import FinTable from './FinTable.jsx';
import { ErrorText, Field } from './FinBits.jsx';
import { dataRows, teamFields } from './importSpecs.js';
import { checkTeam, compareSupport, readSupport } from './importCheck.js';
import { money } from './finFormat.js';

export default function TeamCostImport() {
  const { calc, isAdmin } = useFin();
  const support = calc.support ?? DEFAULT_SUPPORT;
  const fields = useMemo(() => teamFields(support), [support]);
  const [reason, setReason] = useState('');
  const save = useFinMutation((body) => financeDashApi.saveParams(body), { done: 'Parameters saved from the sheet' });
  const file = useImportFile(fields, { letters: true, sheetHint: /team wise/i, onChange: () => save.reset() });
  const state = file.state;

  const rows = useMemo(() => (state ? dataRows(state.rows, state.headerAt, fields, state.map) : [])
    .filter((r) => typeof r.values.direct === 'number' && !/total/i.test(`${r.values.department} ${r.values.hod} ${r.values.team}`))
    .map((r) => {
      const check = checkTeam(r.values, state.map, support);
      return {
        key: r.line,
        line: r.line,
        team: r.values.team || r.values.hod || r.values.department,
        direct: check.direct,
        b: check.b,
        ePrime: check.ePrime,
        result: !check.checked ? 'No columns to compare' : check.identical ? 'Identical' : 'Differs',
        differences: check.differences.map((d) => `${d.label}: sheet ${money(d.sheet)}, dashboard ${money(d.ours)}`).join('; '),
      };
    }), [state, fields, support]);
  const sheetSupport = useMemo(() => (state ? readSupport(state.rows, state.map, support) : []), [state, support]);
  const params = useMemo(() => compareSupport(sheetSupport, support), [sheetSupport, support]);
  const differing = params.filter((p) => p.result === 'Differs');
  const useSheet = () => save.mutate({
    reason: reason.trim(),
    support: {
      rows: sheetSupport
        .filter((s) => differing.some((d) => d.key.startsWith(`${s.key}.`)))
        .map((s) => ({ key: s.key, ...(s.annual !== null ? { annual: s.annual } : {}), ...(s.fixedPct !== null ? { fixedPct: s.fixedPct } : {}) })),
    },
  });

  return (
    <Panel title="Team Cost (B) upload & check" sub="Parameter rows 3–5 and every team row are checked against the dashboard’s calculation">
      <ImportFile file={file} fields={fields} />
      {state && !rows.length && <p className="fin-warn">No team rows with a teamwise cost were found under the header row.</p>}
      {rows.length > 0 && (
        <div className="fin-form" style={{ marginTop: 12 }}>
          <p className="fin-note" role="status">{rows.length} team rows · {rows.filter((r) => r.result === 'Identical').length} identical · {rows.filter((r) => r.result === 'Differs').length} differ.</p>
          <FinTable
            title="Team row check"
            subtitle={state.fileName}
            rows={rows}
            columns={[
              { key: 'line', label: 'Sheet row', type: 'num' },
              { key: 'team', label: 'Team' },
              { key: 'direct', label: 'Teamwise cost', type: 'money' },
              { key: 'b', label: 'B', type: 'money' },
              { key: 'ePrime', label: 'E′', type: 'money' },
              { key: 'result', label: 'Against the sheet', render: (r) => <span className={`status-pill ${r.result === 'Identical' ? 'forest' : r.result === 'Differs' ? 'rust' : 'neutral'}`}>{r.result}</span> },
              { key: 'differences', label: 'Differences', wrap: true },
            ]}
          />
          {params.length > 0 && (
            <FinTable
              title="Parameter rows of the sheet"
              subtitle={state.fileName}
              totals={false}
              search={false}
              rows={params}
              columns={[{ key: 'row', label: 'Department' }, { key: 'column', label: 'Parameter' }, { key: 'sheet', label: 'Sheet', type: 'num' }, { key: 'current', label: 'Dashboard', type: 'num' }, { key: 'result', label: 'Result' }]}
            />
          )}
          {differing.length > 0 && isAdmin && (
            <>
              <Field label="Reason for using the sheet’s parameters (required)"><input className="form-input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
              <div className="fin-row"><button type="button" className="btn-primary" disabled={!reason.trim() || save.isPending} onClick={useSheet}>Use the sheet’s parameters</button></div>
            </>
          )}
          <ErrorText error={save.error} />
        </div>
      )}
    </Panel>
  );
}
