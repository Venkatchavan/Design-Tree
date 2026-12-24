// Section 10, Other Overheads: cards, monthly chart, category shares, the editable grid and summaries.
import { useMemo, useRef, useState } from 'react';
import Panel from '../Panel.jsx';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { saveWorkbook } from '../../lib/financeDashExport.js';
import { toast } from '../../lib/toast.js';
import { useFin, useFinMutation } from './finContext.js';
import FinTable from './FinTable.jsx';
import ExpenseDialog from './ExpenseDialog.jsx';
import LineDialog, { CategoryDialog } from './LineDialog.jsx';
import OverheadsGrid from './OverheadsGrid.jsx';
import { Bars } from './Charts.jsx';
import { expenseColumns } from './expenseColumns.js';
import { overheadWorkbook } from './exportOverheads.js';
import { categorySummary, cellState, gridModel, liveTotals, monthlySummary, typedAmount } from './overheadModel.js';
import { useUnsavedWarning } from './useUnsavedWarning.js';
import { Empty, ErrorText, Field, GoTo } from './FinBits.jsx';
import { fyMonths, money, monthText, percent, shortMoney } from './finFormat.js';
import { printNode } from './finPrint.js';

export default function OverheadsSection() {
  const { view, data, fy, canEdit, filters, subtitle, names, guardRef } = useFin();
  const [drafts, setDrafts] = useState({});
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const [dialog, setDialog] = useState(null);
  const box = useRef(null);
  const entries = useMemo(() => view.expenses.filter((x) => x.kind === 'overhead'), [view.expenses]);
  const categories = useMemo(() => data.masters?.overheadCategories ?? [], [data]);
  const months = useMemo(() => fyMonths(fy).filter((m) => !filters.month || m === filters.month), [fy, filters.month]);
  const year = useMemo(() => gridModel(filters.month ? data.expenses.filter((x) => x.kind === 'overhead') : entries, categories, fyMonths(fy)), [data, entries, categories, fy, filters.month]);
  const model = useMemo(() => ({ ...year, months }), [year, months]);
  // Editing a part of the entries would be guesswork, so these filters lock the boxes.
  const locked = !!(filters.department || filters.project);
  const readOnly = !canEdit || locked;

  const changes = useMemo(() => Object.fromEntries(Object.entries(drafts).map(([k, d]) => [k, d.text])), [drafts]);
  const pending = Object.values(drafts).map((d) => ({ ...d, cell: cellState(model, changes, d.category, d.line, d.month) })).filter((d) => d.cell.changed);
  const totals = useMemo(() => liveTotals(model, changes), [model, changes]);
  const dirty = pending.length > 0;
  useUnsavedWarning(dirty, guardRef);
  const needsReason = pending.some((d) => d.cell.entries.some((x) => x.source !== 'manual' || x.edited));

  const save = useFinMutation((body) => financeDashApi.saveGrid(body), {
    done: 'Overheads saved',
    onSuccess: () => { setDrafts({}); setReason(''); },
  });
  const submit = () => {
    if (!dirty || readOnly || save.isPending) return;
    const bad = pending.find((d) => Number.isNaN(typedAmount(d.text)));
    if (bad) return setProblem(`${bad.category}, ${monthText(bad.month)}: "${bad.text}" is not a number.`);
    if (needsReason && !reason.trim()) return setProblem('Some of these amounts came from the ledger or were edited before. Write the reason for the change.');
    setProblem('');
    save.mutate({ fy, kind: 'overhead', cells: pending.map((d) => ({ category: d.category, line: d.line, month: d.month, amount: typedAmount(d.text) })), ...(reason.trim() ? { reason: reason.trim() } : {}) });
  };
  const discard = () => { setDrafts({}); setReason(''); setProblem(''); save.reset(); };

  const monthly = monthlySummary(totals, months);
  const byCategory = categorySummary(totals, months);
  const withCost = monthly.filter((r) => r.amount);
  const latest = withCost.at(-1);
  const before = latest ? monthly[monthly.indexOf(latest) - 1] : null;
  const download = async () => {
    try {
      const wb = await overheadWorkbook({ model, entries, title: `Other Overheads ${fy}`, subtitle, entryColumns: expenseColumns({ names, canEdit: false }) });
      await saveWorkbook(wb, `Other overheads ${fy}`);
    } catch (e) {
      toast.error('The Excel file could not be made.', { description: e.message });
    }
  };
  const actions = canEdit && (
    <>
      <button type="button" className="btn-primary" onClick={() => setDialog({ type: 'add' })}>+ Add expense</button>
      <button type="button" className="approve-btn" onClick={() => setDialog({ type: 'category' })}>+ Category</button>
    </>
  );

  return (
    <>
      {!(data.expenses ?? []).some((x) => x.kind === 'overhead') && (
        <Empty title="No overhead amounts for this financial year yet" actions={canEdit && <GoTo section="import" tab="other">Upload from the accounts ledger</GoTo>}>
          {canEdit ? 'Type amounts into the grid below and press Save, add a recurring cost with “+ Add expense”, or upload them.' : 'Finance enters insurance, legal and professional fees, marketing, recruitment, bank charges and depreciation here.'}
        </Empty>
      )}
      <div className="fin-cards">
        <div className="fin-card" style={{ cursor: 'default' }}><span>Year to date</span><b>{money(totals.total)}</b><small>{fy}</small></div>
        <div className="fin-card" style={{ cursor: 'default' }}><span>Latest month vs previous</span><b>{latest ? money(latest.amount) : '—'}</b><small>{latest ? `${monthText(latest.month)}${before ? ` · ${latest.change >= 0 ? '+' : ''}${money(latest.change)} on ${monthText(before.month)}` : ''}` : 'No amounts yet'}</small></div>
        <div className="fin-card" style={{ cursor: 'default' }}><span>Monthly average</span><b>{money(withCost.length ? totals.total / withCost.length : 0)}</b><small>over {withCost.length} {withCost.length === 1 ? 'month' : 'months'} with costs</small></div>
        <div className="fin-card" style={{ cursor: 'default' }}><span>Largest category</span><b>{byCategory[0] ? money(byCategory[0].total) : '—'}</b><small>{byCategory[0]?.category ?? 'No amounts yet'}</small></div>
      </div>
      {totals.total !== 0 && (
        <div className="fin-charts">
          <Panel title="Monthly overheads">
            <Bars label="Monthly overheads" items={monthly.map((r) => ({ key: r.month, name: monthText(r.month), value: r.amount, text: shortMoney(r.amount) }))} />
          </Panel>
          <Panel title="Category share">
            <Bars label="Category share" items={byCategory.map((r) => ({ key: r.category, name: r.category, value: r.total, text: `${shortMoney(r.total)} · ${percent(r.total, totals.total)}` }))} />
          </Panel>
        </div>
      )}
      <Panel title="Category × month" sub="Clearing a box removes the amount">
        <div className="fin-toolbar">
          {actions}
          <span className="fin-spacer" />
          <button type="button" className="approve-btn" disabled={dirty} title={dirty ? 'Save or discard first' : undefined} onClick={download}>Excel</button>
          <button type="button" className="approve-btn" onClick={() => printNode(box.current, `Other Overheads ${fy}`, subtitle)}>PDF</button>
        </div>
        {canEdit && locked && <p className="fin-warn">Clear the Department and Project filters to edit amounts.</p>}
        <div ref={box}>
          <OverheadsGrid
            model={model}
            changes={changes}
            totals={totals}
            readOnly={readOnly}
            onType={(key, text, at) => setDrafts((d) => ({ ...d, [key]: { ...at, text } }))}
            onUndo={(key) => setDrafts((d) => { const next = { ...d }; delete next[key]; return next; })}
            onSave={submit}
            onLine={(line) => setDialog({ type: 'line', line })}
          />
        </div>
        {dirty && (
          <div className="fin-savebar" role="region" aria-label="Unsaved changes">
            <span>{pending.length} {pending.length === 1 ? 'box' : 'boxes'} changed</span>
            <Field label={needsReason ? 'Reason (required)' : 'Reason (optional)'}>
              <input className="form-input" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <div className="fin-row">
              <button type="button" className="approve-btn" onClick={discard}>Discard</button>
              <button type="button" className="btn-primary" disabled={save.isPending || readOnly} onClick={submit}>{save.isPending ? 'Saving…' : 'Save changes'}</button>
            </div>
          </div>
        )}
        {problem && <p className="fin-error" role="alert">{problem}</p>}
        <ErrorText error={save.error} />
      </Panel>
      <Panel title="Monthly summary">
        <FinTable
          title="Overheads monthly summary"
          subtitle={subtitle}
          search={false}
          totals={false}
          rows={monthly}
          columns={[{ key: 'month', label: 'Month', type: 'month' }, { key: 'amount', label: 'Amount', type: 'money' }, { key: 'change', label: 'Change vs previous month', type: 'money' }, { key: 'ytd', label: 'Year to date', type: 'money' }]}
        />
      </Panel>
      <Panel title="Category summary">
        <FinTable
          title="Overheads category summary"
          subtitle={subtitle}
          rows={byCategory}
          columns={[{ key: 'category', label: 'Category' }, { key: 'total', label: 'Total', type: 'money' }, { key: 'average', label: 'Average', type: 'money', total: false }, { key: 'share', label: 'Share', type: 'pct' }]}
        />
      </Panel>
      <Panel title="All entries">
        <FinTable title="Overhead entries" subtitle={subtitle} rows={entries} columns={expenseColumns({ names, canEdit, onEdit: (entry) => setDialog({ type: 'edit', entry }) })} />
      </Panel>
      {dialog?.type === 'add' && <ExpenseDialog kind="overhead" recurring onClose={() => setDialog(null)} />}
      {dialog?.type === 'edit' && <ExpenseDialog kind="overhead" entry={dialog.entry} onClose={() => setDialog(null)} />}
      {dialog?.type === 'category' && <CategoryDialog onClose={() => setDialog(null)} />}
      {dialog?.type === 'line' && <LineDialog line={dialog.line} categories={categories} onClose={() => setDialog(null)} />}
    </>
  );
}
