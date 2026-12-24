// Other uploads: choose → map → validate → preview → confirm.
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import Panel from '../Panel.jsx';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFin, useFinMutation } from './finContext.js';
import ImportFile from './ImportFile.jsx';
import { useImportFile } from './useImportFile.js';
import FinTable from './FinTable.jsx';
import { ErrorText, Field } from './FinBits.jsx';
import { EMPLOYEE_FIELDS, OPEX_FIELDS, TRAVEL_FIELDS, dataRows, plainRow } from './importSpecs.js';
import { sendRows } from './importSend.js';

const TYPES = {
  opex: { label: 'Operating expenses', fields: OPEX_FIELDS, ledger: true },
  overheads: { label: 'Other overheads', fields: OPEX_FIELDS, ledger: true },
  employeecost: { label: 'Employee cost updates', fields: EMPLOYEE_FIELDS },
  travel: { label: 'Travel', fields: TRAVEL_FIELDS },
};
const STATUS = { new: 'New', duplicate: 'Already recorded', error: 'Cannot be added' };
const HINT = {
  opex: 'Category must be one from Settings, Masters. Leave Department and Project blank for a common cost.',
  overheads: 'Category must be one of the overhead categories. Leave Department and Project blank for a common cost.',
  employeecost: 'Give the Employee ID (or the exact name), the monthly cost and the month it applies from.',
  travel: 'Give the Employee ID (or the exact name) and the booking date. A trip already in DT-MIS is left out.',
};

function Upload({ type, ledger }) {
  const { data } = useFin();
  const { fields } = TYPES[type];
  const preview = useMutation({ mutationFn: (body) => sendRows(financeDashApi.importPreview, body) });
  const confirm = useFinMutation((body) => sendRows(financeDashApi.importConfirm, body), { done: (r) => `${r.added} ${r.added === 1 ? 'row' : 'rows'} added` });
  const file = useImportFile(fields, { onChange: () => { preview.reset(); confirm.reset(); } });
  const state = file.state;
  const lines = state ? dataRows(state.rows, state.headerAt, fields, state.map) : [];
  const ready = lines.length > 0 && fields.every((f) => !f.required || state.map[f.key] >= 0);
  const body = () => ({ type, fileName: state.fileName, rows: lines.map((r) => plainRow(r.values)), ...(ledger ? { source: 'ledger' } : {}) });
  const served = new Map((confirm.data?.rows ?? preview.data?.rows ?? []).map((r) => [r.index, r]));
  const table = lines.map((r, i) => ({ ...r.values, key: r.line, line: r.line, status: served.has(i) ? STATUS[served.get(i).status] : 'Not checked yet', note: served.get(i)?.message ?? '' }));
  const newCount = preview.data?.counts?.new ?? 0;
  const categories = type === 'opex' ? data.masters?.opexCategories : type === 'overheads' ? data.masters?.overheadCategories : null;

  return (
    <>
      <p className="fin-note">{HINT[type]}{categories ? ` Categories: ${categories.join(', ')}.` : ''}</p>
      <ImportFile file={file} fields={fields} />
      {state && !lines.length && <p className="fin-warn">No rows were found under the header row.</p>}
      {lines.length > 0 && (
        <div className="fin-form" style={{ marginTop: 12 }}>
          <FinTable
            title="Upload preview"
            subtitle={state.fileName}
            rows={table}
            totals={false}
            columns={[
              { key: 'line', label: 'Sheet row', type: 'num' },
              ...fields.filter((f) => state.map[f.key] >= 0).map((f) => ({ key: f.key, label: f.label, type: f.kind === 'amount' ? 'num' : undefined, wrap: f.kind === 'text' })),
              { key: 'status', label: 'Status', render: (r) => <span className={`status-pill ${r.status === 'New' ? 'forest' : r.status === 'Cannot be added' ? 'rust' : 'neutral'}`}>{r.status}</span> },
              { key: 'note', label: 'What to fix', wrap: true },
            ]}
          />
          <div className="fin-row">
            <button type="button" className="approve-btn" disabled={!ready || preview.isPending} onClick={() => preview.mutate(body())}>{preview.isPending ? 'Checking…' : '3. Validate and preview'}</button>
            <button type="button" className="btn-primary" disabled={!newCount || confirm.isPending || confirm.isSuccess} onClick={() => confirm.mutate(body())}>{confirm.isPending ? 'Adding…' : `4. Confirm ${newCount} new rows`}</button>
          </div>
          {preview.data && !confirm.data && <p className="fin-note" role="status">{newCount} new · {preview.data.counts.duplicate ?? 0} already recorded · {preview.data.counts.error ?? 0} with errors. Only new rows are added.</p>}
          {confirm.data && <p className="fin-warn" role="status">{confirm.data.added} added · {confirm.data.duplicates} duplicates left out · {confirm.data.errors} with errors. Batch {confirm.data.batches.join(', ')}.</p>}
          <ErrorText error={preview.error ?? confirm.error} />
        </div>
      )}
    </>
  );
}

export default function OtherImport() {
  const [type, setType] = useState('employeecost');
  const [ledger, setLedger] = useState(true);
  return (
    <Panel title="Other uploads" sub="Each imported row keeps the file name and a batch number">
      <div className="fin-form-grid" style={{ marginBottom: 10 }}>
        <Field label="What are you uploading?">
          <select className="form-input" value={type} onChange={(e) => setType(e.target.value)}>
            {Object.entries(TYPES).map(([key, t]) => <option key={key} value={key}>{t.label}</option>)}
          </select>
        </Field>
        {TYPES[type].ledger && (
          <Field label="Source of the amounts">
            <select className="form-input" value={ledger ? 'ledger' : 'upload'} onChange={(e) => setLedger(e.target.value === 'ledger')}>
              <option value="ledger">Accounts ledger</option>
              <option value="upload">Excel upload</option>
            </select>
          </Field>
        )}
      </div>
      <Upload key={type} type={type} ledger={TYPES[type].ledger && ledger} />
    </Panel>
  );
}
