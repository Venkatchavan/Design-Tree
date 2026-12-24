// Operating Expenses (section 7.4): entries, category × month, region-wise and allocation views.
import { useState } from 'react';
import { useFin } from './finContext.js';
import FinTable from './FinTable.jsx';
import ExpenseDialog from './ExpenseDialog.jsx';
import { Empty, GoTo } from './FinBits.jsx';
import { counted, expenseColumns } from './expenseColumns.js';
import { fyMonths, groupRows, money, monthText, sumBy, unique } from './finFormat.js';

const ADMINISTRATIVE = /office|rent|electric|utilit|communication|other admin|administrat/i;

function CategoryMonth({ rows }) {
  const { fy, filters, subtitle } = useFin();
  const months = fyMonths(fy).filter((m) => !filters.month || m === filters.month);
  const table = [...groupRows(rows.filter((x) => !x.excluded), (x) => x.category)].map(([category, list]) => ({
    key: category,
    category,
    ...Object.fromEntries(months.map((m) => [m, sumBy(list.filter((x) => x.month === m), 'amount')])),
    total: sumBy(list, 'amount'),
  })).sort((a, b) => b.total - a.total);
  return (
    <FinTable
      title="Operating expenses, category by month"
      subtitle={subtitle}
      rows={table}
      columns={[{ key: 'category', label: 'Category' }, ...months.map((m) => ({ key: m, label: monthText(m), type: 'money' })), { key: 'total', label: 'Total', type: 'money' }]}
    />
  );
}

function RegionWise({ rows }) {
  const { data, subtitle } = useFin();
  const regions = (data.masters?.regions ?? []).map((r) => r.key);
  const people = (data.employees ?? []).filter((e) => !e.employedTo || e.employedTo >= fyMonths(data.fy)[0]);
  const heads = Object.fromEntries(regions.map((r) => [r, people.filter((e) => e.region === r).length]));
  const totalHeads = sumBy(Object.values(heads).map((n) => ({ n })), 'n');
  const table = unique([...regions, ...rows.map((x) => x.region)]).map((region) => ({ key: region, region, headcount: heads[region] ?? 0, admin: 0, operating: 0 }));
  const at = new Map(table.map((r) => [r.region, r]));
  let unplaced = 0;
  for (const x of rows) {
    const field = ADMINISTRATIVE.test(x.category) ? 'admin' : 'operating';
    if (x.region && at.has(x.region)) at.get(x.region)[field] += counted(x);
    else if (totalHeads) for (const r of table) r[field] += (counted(x) * r.headcount) / totalHeads;
    else unplaced += counted(x);
  }
  return (
    <>
      <p className="fin-note">Office costs go to their region; company-wide costs are split by headcount. Administrative = office administration, rent, electricity, communication and other administrative. Operating = the rest (software, IT, training and added categories).</p>
      {unplaced > 0 && <p className="fin-warn">{money(unplaced)} of company-wide cost could not be split: no employee has a region recorded.</p>}
      <FinTable
        title="Region-wise administrative and operating expenses"
        subtitle={subtitle}
        rows={table.map((r) => ({ ...r, total: r.admin + r.operating }))}
        columns={[
          { key: 'region', label: 'Region' },
          { key: 'headcount', label: 'Headcount', type: 'num', total: true },
          { key: 'admin', label: 'Administrative', type: 'money' },
          { key: 'operating', label: 'Operating', type: 'money' },
          { key: 'total', label: 'Total', type: 'money' },
        ]}
      />
    </>
  );
}

function Allocation({ rows }) {
  const { names, subtitle } = useFin();
  const table = [...groupRows(rows.filter((x) => !x.excluded), (x) => `${x.allocation}|${x.allocation === 'department' ? x.department : x.allocation === 'project' ? x.project : ''}`)]
    .map(([key, list]) => {
      const [kind, target] = key.split('|');
      return {
        key,
        kind: kind === 'common' ? 'Common' : kind === 'department' ? 'Department' : 'Project',
        name: kind === 'department' ? names.department(target) : kind === 'project' ? `${names.jobNo(target)} ${names.project(target)}` : 'Shared by all billable work in proportion to direct cost',
        entries: list.length,
        amount: sumBy(list, 'amount'),
      };
    }).sort((a, b) => a.kind.localeCompare(b.kind) || b.amount - a.amount);
  return (
    <FinTable
      title="Department and project allocation"
      subtitle={subtitle}
      rows={table}
      columns={[{ key: 'kind', label: 'Allocation' }, { key: 'name', label: 'Charged to', wrap: true }, { key: 'entries', label: 'Entries', type: 'num', total: true }, { key: 'amount', label: 'Amount', type: 'money' }]}
    />
  );
}

export default function OpexSection({ tab }) {
  const { view, data, names, canEdit, subtitle, filters } = useFin();
  const partShown = ['service', 'hod', 'lead', 'employee', 'stage'].some((k) => filters[k]);
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  const rows = view.expenses.filter((x) => x.kind === 'opex');
  const any = (data.expenses ?? []).some((x) => x.kind === 'opex');
  const add = canEdit && <button type="button" className="btn-primary" onClick={() => setAdding(true)}>+ Add expense</button>;

  return (
    <>
      {!any ? (
        <Empty
          title="No operating expenses for this financial year yet"
          actions={canEdit && <>{add}<GoTo section="import" tab="other">Upload from the accounts ledger</GoTo></>}
        >
          Operating Expenses (C) stays at zero until entries are added or uploaded: office administration, rent, electricity, software, IT, communication, training and other administrative costs.
        </Empty>
      ) : (
        <>
          <p className="fin-note">Common entries are shared over the month’s billable work in proportion to direct cost; department and project entries stay with that department or project.{partShown ? ' Entries are listed in full; the cards and the report show the share that falls inside the filters chosen.' : ''}</p>
          {tab === 'entries' && <FinTable title="Operating expense entries" subtitle={subtitle} rows={rows} columns={expenseColumns({ names, canEdit, onEdit: setEditing })} actions={add} />}
          {tab === 'category' && <CategoryMonth rows={rows} />}
          {tab === 'region' && <RegionWise rows={rows} />}
          {tab === 'allocation' && <Allocation rows={rows} />}
        </>
      )}
      {adding && <ExpenseDialog kind="opex" recurring onClose={() => setAdding(false)} />}
      {editing && <ExpenseDialog kind="opex" entry={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
