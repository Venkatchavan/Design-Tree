// Section 6: Department → Team HOD → Team, Excel layout, grand total pinned at the bottom.
import { useMemo, useRef, useState } from 'react';
import { useFin } from './finContext.js';
import { consolidatedWorkbook, REPORT_COLUMNS, reportHeading, saveWorkbook } from '../../lib/financeDashExport.js';
import { toast } from '../../lib/toast.js';
import SetupNotice from './SetupNotice.jsx';
import { Empty } from './FinBits.jsx';
import { tree } from './finCols.js';
import { byText, money, sumBy } from './finFormat.js';
import { printNode } from './finPrint.js';

const KEYS = REPORT_COLUMNS.map(([k]) => k);
const totalOf = (rows) => Object.fromEntries(KEYS.map((k) => [k, sumBy(rows, k)]));

// Display names, the search box and the sort, with totals taken from the rows that are shown.
function shape(report, names, query, sort) {
  const needle = query.trim().toLowerCase();
  const order = (a, b) => {
    if (sort.key === 'name') return (sort.dir === 'asc' ? 1 : -1) * byText(a.name, b.name);
    const x = (a.total ?? a)[sort.key];
    const y = (b.total ?? b)[sort.key];
    return (sort.dir === 'asc' ? 1 : -1) * (x - y);
  };
  const departments = report.departments.map((d) => {
    const hods = d.hods.map((h) => {
      const name = names.person(h.name);
      const all = !needle || name.toLowerCase().includes(needle);
      const teams = h.teams.filter((t) => all || t.name.toLowerCase().includes(needle)).sort(order);
      return { id: `${d.name}|${h.name}`, key: h.name, name, teams, total: totalOf(teams) };
    }).filter((h) => h.teams.length).sort(order);
    return { id: d.name, key: d.name, name: names.department(d.name), hods, total: totalOf(hods.map((h) => h.total)) };
  }).filter((d) => d.hods.length).sort(order);
  return { departments, total: totalOf(departments.map((d) => d.total)) };
}

export default function ConsolidatedSection() {
  const { view, calc, names, fy, subtitle, openDrill, normName } = useFin();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState({ key: 'name', dir: 'asc' });
  const [closed, setClosed] = useState(() => new Set());
  const box = useRef(null);
  const report = useMemo(() => tree(view, calc), [view, calc]);
  const shown = useMemo(() => shape(report, names, query, sort), [report, names, query, sort]);

  const searching = !!query.trim();
  const toggle = (id) => setClosed((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const hodIds = () => shown.departments.flatMap((d) => d.hods.map((h) => h.id));
  const sortBy = (key) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }));

  // While searching, the drill-down keeps to the rows on screen.
  const visible = useMemo(() => new Set(shown.departments.flatMap((d) => d.hods.flatMap((h) => h.teams.map((t) => `${d.key}|${h.key}|${t.key}`)))), [shown]);
  const match = searching ? (l) => visible.has(`${l.department}|${l.hod}|${l.employee || `name:${normName(l.name)}`}`) : undefined;

  const cells = (row, title, scope) => KEYS.map((k) => (
    <td key={k} className="r">
      <button type="button" className="fin-link" onClick={() => openDrill({ column: k, title: `${title}`, match, ...scope })}>{money(row[k])}</button>
    </td>
  ));

  const download = async (perDepartment) => {
    try {
      const wb = await consolidatedWorkbook(shown, { fy, subtitle, perDepartment });
      await saveWorkbook(wb, `Consolidated report ${fy}${perDepartment ? ' by department' : ''}`);
    } catch (e) {
      toast.error('The Excel file could not be made.', { description: e.message });
    }
  };

  if (!report.departments.length) {
    return (
      <>
        <SetupNotice />
        <Empty title="Nothing to report for these filters">The report fills in from invoices, employee costs, hours, travel and expenses. Clear the filters or choose another financial year.</Empty>
      </>
    );
  }
  return (
    <>
      <SetupNotice />
      <div className="fin-toolbar">
        <input type="search" className="form-input" aria-label="Search employee or team head" placeholder="Search employee or Team HOD" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button type="button" className="approve-btn" onClick={() => setClosed(new Set())}>Expand all</button>
        <button type="button" className="approve-btn" onClick={() => setClosed(new Set(hodIds()))}>Collapse to HOD</button>
        <button type="button" className="approve-btn" onClick={() => setClosed(new Set(shown.departments.map((d) => d.id)))}>Collapse to Dept</button>
        <span className="fin-spacer" />
        <button type="button" className="approve-btn" onClick={() => download(false)}>Excel</button>
        <button type="button" className="approve-btn" onClick={() => download(true)}>Department-wise Excel</button>
        <button type="button" className="approve-btn" onClick={() => printNode(box.current, `Consolidated Report ${fy}`, subtitle)}>PDF</button>
      </div>
      <div ref={box}>
        <div className="fin-scroll">
          <table className="fin-table fin-report">
            <thead>
              <tr>
                <th scope="col" aria-sort={sort.key === 'name' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" onClick={() => sortBy('name')}>Department / Team HOD / Team{sort.key === 'name' ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>
                </th>
                {REPORT_COLUMNS.map(([k, label]) => (
                  <th key={k} scope="col" className="r" aria-sort={sort.key === k ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" onClick={() => sortBy(k)}>{reportHeading(k, label, fy)}{sort.key === k ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.departments.map((d) => {
                const deptOpen = searching || !closed.has(d.id);
                return [
                  <tr key={d.id} className="dept">
                    <td>
                      <button type="button" className="fin-caret" aria-expanded={deptOpen} aria-label={`${deptOpen ? 'Collapse' : 'Expand'} ${d.name}`} onClick={() => toggle(d.id)}>{deptOpen ? '▾' : '▸'}</button>
                      {d.name}
                    </td>
                    {cells(d.total, d.name, { department: d.key })}
                  </tr>,
                  ...(deptOpen ? d.hods.flatMap((h) => {
                    const hodOpen = searching || !closed.has(h.id);
                    return [
                      <tr key={h.id} className="hod">
                        <td>
                          <button type="button" className="fin-caret" aria-expanded={hodOpen} aria-label={`${hodOpen ? 'Collapse' : 'Expand'} ${h.name}`} onClick={() => toggle(h.id)}>{hodOpen ? '▾' : '▸'}</button>
                          {h.name}
                        </td>
                        {cells(h.total, `${d.name} · ${h.name}`, { department: d.key, hod: h.key })}
                      </tr>,
                      ...(hodOpen ? h.teams.map((t) => (
                        <tr key={`${h.id}|${t.key}`} className="team">
                          <td>{t.name}{t.notInDtmis && <span className="fin-flag">Team not in DT-MIS</span>}</td>
                          {cells(t, t.name, { department: d.key, hod: h.key, team: t.key })}
                        </tr>
                      )) : []),
                    ];
                  }) : []),
                ];
              })}
              {!shown.departments.length && <tr><td colSpan={KEYS.length + 1}>No employee or Team HOD matches this search.</td></tr>}
            </tbody>
            <tfoot>
              <tr>
                <td>Grand Total</td>
                {cells(shown.total, 'Grand Total', {})}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      <p className="fin-note">Click any amount for the drill-down. Team rows are rounded first; every total is the sum of the rows shown. Net Fee after All Expenses also includes travel.</p>
    </>
  );
}
