// Invoice-wise (Sales Distribution) and credit / debit notes: each line split into the eight fee columns.
import { useMemo, useState } from 'react';
import { splitInvoice, DEFAULT_SPLIT } from '../../lib/financeCalc.js';
import { toast } from '../../lib/toast.js';
import { saveWorkbook } from '../../lib/financeDashExport.js';
import { useFin } from './finContext.js';
import FinTable from './FinTable.jsx';
import EditDialog from './EditDialog.jsx';
import ManualInvoiceDialog from './ManualInvoiceDialog.jsx';
import { salesRegisterWorkbook } from './exportMasters.js';
import { Empty, GoTo, SourceTag } from './FinBits.jsx';
import { FEE_KEYS, FEE_LABEL, TEAM_LABEL, invoiceFields } from './invoiceFields.js';
import { money } from './finFormat.js';

export default function InvoicesTab({ notes = false }) {
  const { view, data, calc, canEdit, subtitle, fy, level, filters } = useFin();
  const partShown = ['department', 'service', 'hod', 'lead', 'employee'].some((k) => filters[k]);
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  const split = calc.split ?? DEFAULT_SPLIT;
  const rows = useMemo(() => view.invoices
    .filter((v) => !notes || (v.kind ?? 'invoice') !== 'invoice')
    .map((v) => ({ ...v, calc: splitInvoice(v, split) })), [view.invoices, split, notes]);

  if (level === 'dept') {
    return (
      <FinTable
        title="Fee lines of your department"
        subtitle={subtitle}
        rows={view.feeLines}
        empty={<Empty title="No fee billed to your department for these filters" />}
        columns={[
          { key: 'date', label: 'Invoice date', type: 'date' },
          { key: 'invoiceNo', label: 'Invoice no.' },
          { key: 'invoiceService', label: 'Invoice service' },
          { key: 'stage', label: 'Stage' },
          { key: 'service', label: 'Fee column' },
          { key: 'name', label: 'Credited to' },
          { key: 'amount', label: 'Fee', type: 'money' },
        ]}
      />
    );
  }

  const actions = (
    <>
      {canEdit && <button type="button" className="btn-primary" onClick={() => setAdding(true)}>{notes ? 'Add credit / debit note' : 'Add invoice line'}</button>}
      {!notes && (
        <button
          type="button"
          className="approve-btn"
          disabled={!rows.length}
          onClick={async () => {
            try {
              await saveWorkbook(await salesRegisterWorkbook(view.invoices, { split, fy, subtitle }), `Sales Distribution ${fy}`);
            } catch (e) {
              toast.error('The Excel file could not be made.', { description: e.message });
            }
          }}
        >
          Register in master format
        </button>
      )}
    </>
  );

  const columns = [
    { key: 'date', label: 'Invoice date', type: 'date', edit: (v) => v.edited?.date },
    { key: 'invoiceNo', label: notes ? 'Note no.' : 'Invoice no.' },
    ...(notes ? [
      { key: 'kind', label: 'Type', value: (v) => (v.kind === 'credit' ? 'Credit note' : 'Debit note') },
      { key: 'refInvoice', label: 'Against invoice' },
      { key: 'reason', label: 'Reason', wrap: true },
    ] : [{ key: 'voucherType', label: 'Voucher type' }]),
    { key: 'jobNo', label: 'JOB' },
    { key: 'projectName', label: 'Project', wrap: true },
    { key: 'client', label: 'Client', wrap: true },
    { key: 'projectType', label: 'Project type', edit: (v) => v.edited?.projectType },
    { key: 'service', label: 'Service', edit: (v) => v.edited?.service },
    { key: 'stage', label: 'Stage', edit: (v) => v.edited?.stage },
    { key: 'invoiceAmount', label: 'Invoice amount (with GST)', type: 'money' },
    { key: 'salesAmount', label: 'Sales amount', type: 'money', edit: (v) => v.edited?.salesAmount },
    ...FEE_KEYS.map((k) => ({
      key: `fee_${k}`,
      label: FEE_LABEL[k],
      type: 'money',
      value: (v) => (v.excluded ? 0 : v.calc.fees[k]),
      edit: (v) => (v.edited?.feeOverride && Number.isFinite(Number(v.feeOverride?.[k])) && v.feeOverride?.[k] !== '' ? v.edited.feeOverride : null),
    })),
    { key: 'total', label: 'Total billed', type: 'money', value: (v) => (v.excluded ? 0 : v.calc.total) },
    { key: 'reco', label: 'RECO', type: 'money', value: (v) => (v.excluded ? 0 : v.calc.reco) },
    { key: 'teams', label: 'Teams named', wrap: true, value: (v) => FEE_KEYS.filter((k) => v.teams?.[k]).map((k) => `${TEAM_LABEL[k]}: ${v.teams[k]}`).join(', '), edit: (v) => v.edited?.teams },
    { key: 'source', label: 'Source', value: (v) => v.source, render: (v) => <SourceTag source={v.source} /> },
    { key: 'excluded', label: 'Counted', value: (v) => (v.excluded ? 'Excluded' : 'Yes'), edit: (v) => v.edited?.excluded },
    ...(canEdit ? [{ key: 'act', label: 'Change', value: () => '', render: (v) => <button type="button" className="approve-btn" onClick={() => setEditing(v)}>Edit</button> }] : []),
  ];

  const empty = !rows.length && !(data.invoices ?? []).length ? (
    <Empty
      title={notes ? 'No credit or debit notes' : 'No invoices for this financial year yet'}
      actions={canEdit && <>{actions}<GoTo section="import" tab="sales">Upload the Sales Distribution sheet</GoTo></>}
    >
      {notes ? 'Credit notes are negative lines and debit notes positive lines; they are added here or come in with the Sales Distribution upload.' : 'Upload the Sales Distribution sheet or add a line. Salesforce billing is not connected yet.'}
    </Empty>
  ) : null;

  return (
    <>
      {empty ?? (
        <>
          <p className="fin-note">RECO = Sales amount − Total billed. RECO total for the lines shown: <strong>{money(rows.reduce((s, v) => s + (v.excluded ? 0 : v.calc.reco), 0))}</strong>.</p>
          {partShown && <p className="fin-note">Whole invoice lines are listed. The cards and the report count only the fee credited inside the filters chosen.</p>}
          <FinTable title={notes ? 'Credit and debit notes' : 'Sales Distribution'} subtitle={subtitle} rows={rows} columns={columns} actions={actions} />
        </>
      )}
      {editing && (
        <EditDialog
          title={`Edit ${editing.invoiceNo} · ${editing.service}`}
          intro="The received line is not overwritten. A fee typed here replaces the formula; leave it blank to use the split %."
          recordType="invoice"
          recordId={editing.id}
          edited={editing.edited}
          fields={invoiceFields(editing, data)}
          onClose={() => setEditing(null)}
        />
      )}
      {adding && <ManualInvoiceDialog note={notes} onClose={() => setAdding(false)} />}
    </>
  );
}
