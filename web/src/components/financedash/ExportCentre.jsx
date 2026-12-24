// Export Centre (section 9.2): every workbook in one place, under the current filters.
import { useState } from 'react';
import Panel from '../Panel.jsx';
import { DEFAULT_SPLIT, DEFAULT_SUPPORT } from '../../lib/financeCalc.js';
import { consolidatedWorkbook, saveWorkbook } from '../../lib/financeDashExport.js';
import { toast } from '../../lib/toast.js';
import { useFin } from './finContext.js';
import { salesRegisterWorkbook, teamCostWorkbook } from './exportMasters.js';
import { summaryWorkbook } from './exportSummaries.js';
import { overheadWorkbook } from './exportOverheads.js';
import { expenseColumns } from './expenseColumns.js';
import { gridModel } from './overheadModel.js';
import { tree } from './finCols.js';
import { GoTo } from './FinBits.jsx';
import { fyMonths } from './finFormat.js';

export default function ExportCentre() {
  const { view, data, calc, names, fy, filters, subtitle, level } = useFin();
  const [busy, setBusy] = useState('');
  const named = () => {
    const report = tree(view, calc);
    return {
      total: report.total,
      departments: report.departments.map((d) => ({ ...d, name: names.department(d.name), hods: d.hods.map((h) => ({ ...h, name: names.person(h.name) })) })),
    };
  };
  const entries = view.expenses.filter((x) => x.kind === 'overhead');
  const items = [
    ['report', 'Consolidated report', 'Grouped rows with SUBTOTAL formulas.', () => consolidatedWorkbook(named(), { fy, subtitle }), `Consolidated report ${fy}`],
    ['depts', 'Department-wise workbook', 'One sheet per department.', () => consolidatedWorkbook(named(), { fy, subtitle, perDepartment: true }), `Consolidated report ${fy} by department`],
    ...(level === 'dept' ? [] : [['sales', 'Sales Distribution register', 'Master format with the nested IF formulas, split % table and team-wise fee pivot.', () => salesRegisterWorkbook(view.invoices, { split: calc.split ?? DEFAULT_SPLIT, fy, subtitle }), `Sales Distribution ${fy}`]]),
    ['team', 'Team cost working (B)', 'Master Team Wise format with ROUND formulas.', () => teamCostWorkbook(named(), { support: calc.support ?? DEFAULT_SUPPORT, fy, subtitle }), `Team cost working ${fy}`],
    ['summaries', 'Summaries', 'Service-wise, project-wise, Team HOD-wise, monthly, annual, travel and expenses.', () => summaryWorkbook({ view, calc, names, fy, subtitle }), `Finance summaries ${fy}`],
    ['overheads', 'Other overheads', 'Category × month, monthly and category summaries, all entries.', () => overheadWorkbook({ model: gridModel(entries, data.masters?.overheadCategories, fyMonths(fy).filter((m) => !filters.month || m === filters.month)), entries, title: `Other Overheads ${fy}`, subtitle, entryColumns: expenseColumns({ names, canEdit: false }) }), `Other overheads ${fy}`],
  ];
  const download = async (key, build, file) => {
    setBusy(key);
    try {
      await saveWorkbook(await build(), file);
    } catch (e) {
      toast.error('The Excel file could not be made.', { description: e.message });
    } finally {
      setBusy('');
    }
  };
  return (
    <Panel title="Export Centre" sub={subtitle}>
      <div className="fin-form">
        {items.map(([key, label, note, build, file]) => (
          <div key={key} className="fin-row between">
            <span><strong>{label}</strong><br /><span className="fin-note">{note}</span></span>
            <button type="button" className="approve-btn" disabled={!!busy} onClick={() => download(key, build, file)}>{busy === key ? 'Preparing…' : 'Download Excel'}</button>
          </div>
        ))}
        <p className="fin-note">For PDF, open the table you need and press its PDF button (A4 landscape). <GoTo section="consolidated" className="fin-link">Open the Consolidated Report</GoTo></p>
      </div>
    </Panel>
  );
}
