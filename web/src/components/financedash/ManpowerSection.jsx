// Manpower Cost (section 7.3): groupings, the Team Wise working, supporting and management cost, regions.
import { useMemo } from 'react';
import { DEFAULT_SUPPORT } from '../../lib/financeCalc.js';
import { saveWorkbook } from '../../lib/financeDashExport.js';
import { toast } from '../../lib/toast.js';
import { useFin } from './finContext.js';
import FinTable from './FinTable.jsx';
import SetupNotice from './SetupNotice.jsx';
import { Employees, Allocations } from './PeopleTabs.jsx';
import { teamCostWorkbook } from './exportMasters.js';
import { grouped, groupNames, money, tree } from './finCols.js';
import { fyMonths, monthText, sumBy, unique } from './finFormat.js';

const COST = [money('direct'), money('supporting'), money('B'), money('management'), money('E')];
const heads = (lines) => new Set(lines.filter((l) => l.direct > 0).map((l) => l.employee)).size;

function GroupTable({ by, title, label }) {
  const { view, calc, names, subtitle, openDrill } = useFin();
  const rows = useMemo(() => grouped(view, calc, by, groupNames(names)[by]).filter((r) => r.direct || r.hours)
    .map((r) => ({ ...r, people: heads(view.costLines.filter((l) => l[by] === r.key)) }))
    .sort((a, b) => b.E - a.E), [view, calc, names, by]);
  return (
    <FinTable
      title={title}
      subtitle={subtitle}
      rows={rows}
      onRowClick={(r) => openDrill({ column: 'E', title: `${r.label} — manpower cost`, match: (l) => l[by] === r.key })}
      columns={[{ key: 'label', label, wrap: true }, { key: 'people', label: 'Employees', type: 'num' }, { key: 'hours', label: 'Hours', type: 'num', total: true }, ...COST]}
    />
  );
}

// Team rows of the engine's Department → HOD → Team tree, flattened.
function useTeams() {
  const { view, calc, names } = useFin();
  return useMemo(() => {
    const report = tree(view, calc);
    const named = {
      total: report.total,
      departments: report.departments.map((d) => ({ ...d, name: names.department(d.name), key: d.name, hods: d.hods.map((h) => ({ ...h, name: names.person(h.name) })) })),
    };
    const rows = named.departments.flatMap((d) => d.hods.flatMap((h) => h.teams.filter((t) => t.direct).map((t) => ({ ...t, key: `${d.key}|${h.name}|${t.key}`, department: d.name, hod: h.name }))));
    return { named, rows };
  }, [view, calc, names]);
}

function Working() {
  const { calc, fy, subtitle } = useFin();
  const { named, rows } = useTeams();
  const support = calc.support ?? DEFAULT_SUPPORT;
  const others = support.rows.filter((r) => r.key !== 'director');
  const director = support.rows.find((r) => r.key === 'director');
  const part = (c) => ({ key: `p:${c.key}`, label: c.name, type: 'money', value: (r) => r.parts?.[c.key] ?? 0 });
  const download = async () => {
    try {
      await saveWorkbook(await teamCostWorkbook(named, { support, fy, subtitle }), `Team cost working ${fy}`);
    } catch (e) {
      toast.error('The Excel file could not be made.', { description: e.message });
    }
  };
  return (
    <>
      <p className="fin-note">Each supporting column = ROUND(teamwise cost × %, 0). B = teamwise cost + supporting columns; E = B + Director.</p>
      <FinTable
        title="Team cost working (B)"
        subtitle={subtitle}
        rows={rows}
        actions={<button type="button" className="approve-btn" disabled={!rows.length} onClick={download}>Master format Excel</button>}
        columns={[
          { key: 'department', label: 'Department' },
          { key: 'hod', label: 'Team HOD' },
          { key: 'name', label: 'Team' },
          money('direct'),
          ...others.map(part),
          money('B'),
          ...(director ? [part(director)] : []),
          money('E'),
        ]}
      />
    </>
  );
}

function Supporting() {
  const { calc, subtitle } = useFin();
  const { named } = useTeams();
  const columns = (calc.support ?? DEFAULT_SUPPORT).rows.filter((r) => r.key !== 'director');
  const rows = named.departments.map((d) => ({ key: d.key, name: d.name, direct: d.total.direct, supporting: d.total.B - d.total.direct, parts: d.total.parts })).filter((r) => r.direct);
  return (
    <FinTable
      title="Supporting department cost"
      subtitle={subtitle}
      rows={rows}
      columns={[{ key: 'name', label: 'Department' }, money('direct'), ...columns.map((c) => ({ key: `p:${c.key}`, label: c.name, type: 'money', value: (r) => r.parts?.[c.key] ?? 0 })), money('supporting')]}
    />
  );
}

function Management() {
  const { subtitle } = useFin();
  const { named } = useTeams();
  const rows = named.departments.flatMap((d) => d.hods.map((h) => ({ key: `${d.key}|${h.name}`, department: d.name, hod: h.name, B: h.total.B, management: h.total.E - h.total.B, E: h.total.E }))).filter((r) => r.B);
  return <FinTable title="Management supporting cost (Director)" subtitle={subtitle} rows={rows} columns={[{ key: 'department', label: 'Department' }, { key: 'hod', label: 'Team HOD' }, money('B'), money('management'), money('E')]} />;
}

function Total() {
  const { view, calc, names, fy, filters, subtitle } = useFin();
  const months = fyMonths(fy).filter((m) => !filters.month || m === filters.month);
  const rows = useMemo(() => {
    const byDepartment = new Map();
    for (const month of months) {
      const slice = { costLines: view.costLines.filter((l) => l.month === month), feeLines: [] };
      if (!slice.costLines.length) continue;
      for (const r of grouped(slice, calc, 'department')) {
        if (!byDepartment.has(r.key)) byDepartment.set(r.key, { key: r.key, name: names.department(r.key), total: 0 });
        const row = byDepartment.get(r.key);
        row[month] = r.E;
        row.total += r.E;
      }
    }
    return [...byDepartment.values()].filter((r) => r.total);
  }, [view, calc, names, months]);
  return (
    <>
      <p className="fin-note">Total manpower cost (E) by department and month. Each month’s support cost is rounded on that month, so the year here can differ from the report by a few rupees.</p>
      <FinTable title="Total manpower cost" subtitle={subtitle} rows={rows} columns={[{ key: 'name', label: 'Department' }, ...months.map((m) => ({ key: m, label: monthText(m), type: 'money' })), { key: 'total', label: 'Total', type: 'money' }]} />
    </>
  );
}

function Regions() {
  const { view, calc, names, subtitle } = useFin();
  const rows = grouped(view, calc, 'region').filter((r) => r.direct).map((r) => {
    const people = heads(view.costLines.filter((l) => l.region === r.key));
    return { ...r, name: r.key, people, average: people ? r.E / people : 0 };
  });
  const departments = unique(view.costLines.filter((l) => l.direct > 0).map((l) => l.department));
  const matrix = rows.map((r) => {
    const own = { costLines: view.costLines.filter((l) => l.region === r.key), feeLines: [] };
    const byDepartment = new Map(grouped(own, calc, 'department').map((d) => [d.key, d.E]));
    return { key: r.key, name: r.name, ...Object.fromEntries(departments.map((d) => [`d:${d}`, byDepartment.get(d) ?? 0])), total: r.E };
  });
  return (
    <>
      <p className="fin-note">Region of cost is the employee’s base office in DT-MIS.</p>
      <FinTable
        title="Region-wise manpower cost"
        subtitle={subtitle}
        rows={rows}
        columns={[{ key: 'name', label: 'Region' }, { key: 'people', label: 'Headcount', type: 'num', total: true }, ...COST, { key: 'average', label: 'Average cost per person', type: 'money', total: false }]}
      />
      <FinTable title="Region by department (E)" subtitle={subtitle} rows={matrix} columns={[{ key: 'name', label: 'Region' }, ...departments.map((d) => ({ key: `d:${d}`, label: names.department(d), type: 'money' })), { key: 'total', label: 'Total', type: 'money' }]} />
    </>
  );
}

export default function ManpowerSection({ tab }) {
  const { view } = useFin();
  if (tab === 'employees') return <Employees />;
  if (tab === 'allocations') return <Allocations />;
  const unallocated = sumBy(view.costLines.filter((l) => l.project === 'DT-INT'), 'direct');
  return (
    <>
      <SetupNotice needs={['costs']} />
      {unallocated > 0 && <p className="fin-note">Includes months with no hours, shown under “Internal / Non-billable”.</p>}
      {tab === 'department' && <GroupTable key="department" by="department" title="Manpower cost department-wise" label="Department" />}
      {tab === 'hod' && <GroupTable key="hod" by="hod" title="Manpower cost Team Head-wise" label="Team head" />}
      {tab === 'team' && <GroupTable key="lead" by="lead" title="Manpower cost team-wise (Lead)" label="Team lead" />}
      {tab === 'project' && <GroupTable key="project" by="project" title="Manpower cost project-wise" label="Project" />}
      {tab === 'working' && <Working />}
      {tab === 'supporting' && <Supporting />}
      {tab === 'management' && <Management />}
      {tab === 'total' && <Total />}
      {tab === 'region' && <Regions />}
    </>
  );
}
