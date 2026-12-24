// Sales Distribution upload: recalculate every line, compare with the sheet, add the new lines.
import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import Panel from '../Panel.jsx';
import { DEFAULT_SPLIT, FEE_KEYS } from '../../lib/financeCalc.js';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFin, useFinMutation } from './finContext.js';
import ImportFile from './ImportFile.jsx';
import { useImportFile } from './useImportFile.js';
import FinTable from './FinTable.jsx';
import { ErrorText } from './FinBits.jsx';
import { SALES_FIELDS, dataRows, salesRow } from './importSpecs.js';
import { checkSales, compareSplit, readSplitTable } from './importCheck.js';
import { sendRows } from './importSend.js';
import { toNumber } from './importRead.js';
import { money, sumBy } from './finFormat.js';

const STATUS = { new: 'New', duplicate: 'Already recorded', error: 'Cannot be added' };
const describe = (check) => check.differences.map((d) => `${d.label}: sheet ${money(d.sheet)}, dashboard ${money(d.ours)}`).join('; ');

export default function SalesImport() {
  const { calc } = useFin();
  const split = calc.split ?? DEFAULT_SPLIT;
  const [typed, setTyped] = useState(false);
  const preview = useMutation({ mutationFn: (body) => sendRows(financeDashApi.importPreview, body) });
  const confirm = useFinMutation((body) => sendRows(financeDashApi.importConfirm, body), { done: (r) => `${r.added} invoice ${r.added === 1 ? 'line' : 'lines'} added` });
  const file = useImportFile(SALES_FIELDS, { letters: true, sheetHint: /sales report|sales distribution/i, onChange: () => { preview.reset(); confirm.reset(); } });
  const state = file.state;

  const lines = useMemo(() => {
    if (!state) return [];
    return dataRows(state.rows, state.headerAt, SALES_FIELDS, state.map).map((r) => ({ ...r, check: checkSales(r.values, state.map, split) }));
  }, [state, split]);
  const splitCheck = useMemo(() => (state ? compareSplit(readSplitTable(state.rows), split) : []), [state, split]);
  const ready = state && lines.length > 0 && SALES_FIELDS.every((f) => !f.required || state.map[f.key] >= 0);

  // "Typed fees": keep the sheet's amount where it differs from the formula.
  const rows = () => lines.map((r) => {
    const row = salesRow(r.values);
    if (!typed) return row;
    const feeOverride = {};
    for (const d of FEE_KEYS) {
      const sheet = toNumber(r.values[`fee_${d}`]);
      if (state.map[`fee_${d}`] >= 0 && Number.isFinite(sheet) && r.check.differences.some((x) => Math.abs(x.sheet - sheet) < 0.5)) feeOverride[d] = sheet;
    }
    return { ...row, feeOverride };
  });
  const body = () => ({ type: 'sales', fileName: state.fileName, rows: rows() });

  const served = new Map((confirm.data?.rows ?? preview.data?.rows ?? []).map((r) => [r.index, r]));
  const table = lines.map((r, i) => ({
    key: r.line,
    line: r.line,
    invoiceNo: r.values.invoiceNo,
    service: r.values.service,
    projectType: r.values.projectType,
    sales: toNumber(r.values.salesAmount) || 0,
    total: r.check.total,
    result: !r.check.checked ? 'No fee columns to compare' : r.check.identical ? 'Identical' : 'Differs',
    differences: describe(r.check),
    status: served.has(i) ? STATUS[served.get(i).status] : 'Not checked yet',
    note: served.get(i)?.message ?? '',
  }));
  const differs = table.filter((r) => r.result === 'Differs').length;
  const identical = table.filter((r) => r.result === 'Identical').length;
  const newCount = preview.data?.counts?.new ?? 0;

  return (
    <Panel title="Sales Distribution upload & check" sub="Every line is recalculated with the split % of Settings, Calculation logic">
      <ImportFile file={file} fields={SALES_FIELDS} />
      {state && !lines.length && <p className="fin-warn">No invoice lines were found under the header row.</p>}
      {lines.length > 0 && (
        <div className="fin-form" style={{ marginTop: 12 }}>
          <p className="fin-note" role="status">
            {lines.length} lines · {identical} identical · {differs} differ. Sheet total billed {money(sumBy(lines, (r) => r.check.sheetTotal))}, dashboard total billed {money(sumBy(lines, (r) => r.check.total))}.
          </p>
          <FinTable
            title="Line check"
            subtitle={state.fileName}
            rows={table}
            totals
            columns={[
              { key: 'line', label: 'Sheet row', type: 'num' },
              { key: 'invoiceNo', label: 'Invoice no.' },
              { key: 'service', label: 'Service' },
              { key: 'projectType', label: 'Project type' },
              { key: 'sales', label: 'Sales amount', type: 'money' },
              { key: 'total', label: 'Total billed', type: 'money' },
              { key: 'result', label: 'Against the sheet', render: (r) => <span className={`status-pill ${r.result === 'Identical' ? 'forest' : r.result === 'Differs' ? 'rust' : 'neutral'}`}>{r.result}</span> },
              { key: 'differences', label: 'Differences', wrap: true },
              { key: 'status', label: 'Upload status' },
              { key: 'note', label: 'Note', wrap: true },
            ]}
          />
          {splitCheck.length > 0 && (
            <FinTable
              title="Split % table of the sheet"
              subtitle={state.fileName}
              totals={false}
              search={false}
              rows={splitCheck}
              columns={[{ key: 'row', label: 'Project type' }, { key: 'column', label: 'Column' }, { key: 'sheet', label: 'Sheet %', type: 'num' }, { key: 'current', label: 'Dashboard %', type: 'num' }, { key: 'result', label: 'Result' }]}
            />
          )}
          {differs > 0 && (
            <label className="fin-row fin-note">
              <input type="checkbox" checked={typed} onChange={(e) => { setTyped(e.target.checked); preview.reset(); confirm.reset(); }} />
              Keep the sheet’s fee amounts where they differ (saved as typed fees)
            </label>
          )}
          <div className="fin-row">
            <button type="button" className="approve-btn" disabled={!ready || preview.isPending} onClick={() => preview.mutate(body())}>{preview.isPending ? 'Checking…' : '3. Preview upload'}</button>
            <button type="button" className="btn-primary" disabled={!newCount || confirm.isPending || confirm.isSuccess} onClick={() => confirm.mutate(body())}>{confirm.isPending ? 'Adding…' : `4. Add ${newCount} new lines`}</button>
          </div>
          {preview.data && !confirm.data && <p className="fin-note" role="status">{newCount} new · {preview.data.counts.duplicate ?? 0} already recorded · {preview.data.counts.error ?? 0} cannot be added.</p>}
          {confirm.data && <p className="fin-warn" role="status">{confirm.data.added} added · {confirm.data.duplicates} duplicates left out · {confirm.data.errors} with errors. Batch {confirm.data.batches.join(', ')}.</p>}
          <ErrorText error={preview.error ?? confirm.error} />
        </div>
      )}
    </Panel>
  );
}
