// Profitability: by department, service, project and team, month on month, year on year.
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import Panel from '../Panel.jsx';
import { applyFilters, buildLines, summary } from '../../lib/financeCalc.js';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFin } from './finContext.js';
import FinTable from './FinTable.jsx';
import SetupNotice from './SetupNotice.jsx';
import { ErrorText } from './FinBits.jsx';
import { MonthlyColumns } from './Charts.jsx';
import { grouped, groupNames, LABELS, money } from './finCols.js';
import { filterText } from './finFilters.js';
import { fyMonths, monthText } from './finFormat.js';

const PNL = ['A', 'E', 'F', 'C', 'T', 'O', 'H'];
const columns = (first, label) => [
  { key: first, label, wrap: true },
  ...PNL.map((k) => money(k)),
  { key: 'margin', label: LABELS.margin, type: 'pct' },
];

// BIM STR and BIM MEP fees belong with the BIM team's cost.
const byService = (lines) => {
  const merge = (l) => (String(l.service).startsWith('BIM') ? { ...l, service: 'BIM' } : l);
  return { costLines: lines.costLines.map(merge), feeLines: lines.feeLines.map(merge) };
};

function Group({ by, title, label }) {
  const { view, calc, names, subtitle, openDrill } = useFin();
  const rows = useMemo(() => {
    const lines = by === 'service' ? byService(view) : view;
    return grouped(lines, calc, by, groupNames(names)[by]).filter((r) => PNL.some((k) => Math.abs(r[k]) >= 0.5)).sort((a, b) => b.H - a.H);
  }, [view, calc, names, by]);
  const match = (r) => (l) => {
    if (by === 'employee') return (l.employee || `name:${String(l.name).trim().replace(/\s+/g, ' ').toLowerCase()}`) === r.key;
    if (by === 'service' && r.key === 'BIM') return String(l.service).startsWith('BIM');
    return (l[by] ?? 'Not mapped') === r.key;
  };
  return (
    <FinTable
      title={title}
      subtitle={subtitle}
      rows={rows}
      onRowClick={(r) => openDrill({ column: 'H', title: `${r.label} — profitability`, match: match(r) })}
      columns={columns('label', label)}
    />
  );
}

function useMonthly() {
  const { view, calc, fy, filters } = useFin();
  return useMemo(() => {
    const byMonth = new Map(grouped(view, calc, 'month').map((r) => [r.key, r]));
    return fyMonths(fy).filter((m) => !filters.month || m === filters.month).map((m, i, shown) => {
      const r = byMonth.get(m);
      const row = { key: m, month: m, margin: r?.margin ?? null, ...Object.fromEntries(PNL.map((k) => [k, r?.[k] ?? 0])) };
      return { ...row, change: i ? row.H - (byMonth.get(shown[i - 1])?.H ?? 0) : null };
    });
  }, [view, calc, fy, filters.month]);
}

function Monthly() {
  const { subtitle } = useFin();
  const rows = useMonthly();
  return (
    <FinTable
      title="Monthly comparison"
      subtitle={subtitle}
      search={false}
      rows={rows}
      columns={[{ key: 'month', label: 'Month', type: 'month' }, ...columns('x', '').slice(1), { key: 'change', label: 'Change in H vs previous month', type: 'money', total: false }]}
    />
  );
}

function Annual() {
  const { lines, calc, fy, filters, names } = useFin();
  const start = Number(fy.slice(0, 4));
  const last = `${start - 1}-${String(start % 100).padStart(2, '0')}`;
  const before = useQuery({ queryKey: ['finance-dash', 'data', last], queryFn: () => financeDashApi.data(last) });
  // A month belongs to one year, so the year comparison ignores the month filter.
  const same = useMemo(() => ({ ...filters, month: '' }), [filters]);
  const now = useMemo(() => summary(applyFilters(lines, same), calc), [lines, calc, same]);
  const then = useMemo(() => (before.data ? summary(applyFilters(buildLines(before.data), same), before.data.params ?? {}) : null), [before.data, same]);
  if (before.isLoading) return <p role="status" className="fin-note">Loading {last}…</p>;
  if (before.error) return <ErrorText error={before.error} />;
  const rows = ['A', 'direct', 'B', 'E', 'F', 'C', 'G', 'T', 'O', 'H'].map((k) => ({ key: k, name: LABELS[k], previous: then?.[k] ?? 0, current: now[k], change: now[k] - (then?.[k] ?? 0), pct: then?.[k] ? (now[k] - then[k]) / Math.abs(then[k]) : null }));
  return (
    <>
      {filters.month && <p className="fin-note">The month filter does not apply to the year-on-year view.</p>}
      <FinTable
        title={`Annual comparison ${last} and ${fy}`}
        subtitle={filterText(same, fy, names)}
        search={false}
        totals={false}
        rows={rows}
        columns={[{ key: 'name', label: 'Figure' }, { key: 'previous', label: last, type: 'money' }, { key: 'current', label: fy, type: 'money' }, { key: 'change', label: 'Change', type: 'money' }, { key: 'pct', label: 'Change %', type: 'pct' }]}
      />
    </>
  );
}

function Trend() {
  const { subtitle } = useFin();
  const rows = useMonthly();
  const data = rows.map((r) => ({ month: r.month, a: r.A, b: r.E + r.C + r.T + r.O }));
  return (
    <>
      <Panel title="Revenue vs expenditure" sub="Expenditure = manpower (E) + operating + travel + other overheads">
        <MonthlyColumns data={data} />
      </Panel>
      <FinTable
        title="Revenue vs expenditure"
        subtitle={subtitle}
        search={false}
        rows={data.map((d) => ({ ...d, key: d.month, name: monthText(d.month), net: d.a - d.b }))}
        columns={[{ key: 'name', label: 'Month' }, { key: 'a', label: 'Revenue (A)', type: 'money' }, { key: 'b', label: 'Expenditure', type: 'money' }, { key: 'net', label: 'Net (H)', type: 'money' }]}
      />
    </>
  );
}

export default function ProfitabilitySection({ tab }) {
  return (
    <>
      <SetupNotice />
      {tab === 'department' && <Group key="department" by="department" title="Profitability by department" label="Department" />}
      {tab === 'service' && <Group key="service" by="service" title="Profitability by service" label="Service" />}
      {tab === 'project' && <Group key="project" by="project" title="Profitability by project" label="Project" />}
      {tab === 'team' && <Group key="team" by="employee" title="Profitability by team" label="Team" />}
      {tab === 'monthly' && <Monthly />}
      {tab === 'annual' && <Annual />}
      {tab === 'trend' && <Trend />}
    </>
  );
}
