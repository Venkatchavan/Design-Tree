// Section 5: nine summary cards, revenue vs expenditure, fee-to-net bridge, departments, projects, data health.
import { useMemo } from 'react';
import { exceptions, summary } from '../../lib/financeCalc.js';
import { useFin } from './finContext.js';
import { Bars, Bridge, MonthlyColumns } from './Charts.jsx';
import Panel from '../Panel.jsx';
import TeamLogPanel from './TeamLogPanel.jsx';
import SetupNotice from './SetupNotice.jsx';
import { grouped, groupNames, LABELS } from './finCols.js';
import { fyMonths, money, percent, shortMoney } from './finFormat.js';

const CARDS = [
  { key: 'A', label: 'Total Fee Billed', note: 'A' },
  { key: 'E', label: 'Total Manpower Cost', note: 'E · team + supporting + management' },
  { key: 'supporting', label: 'Supporting Dept Cost', note: 'B − teamwise cost' },
  { key: 'management', label: 'Management Supporting Cost', note: 'E − B (Director)' },
  { key: 'C', label: 'Total Operating Expenses', note: 'C' },
  { key: 'T', label: 'Travel Expenses', note: 'T' },
  { key: 'O', label: 'Other Overheads', note: 'O' },
  { key: 'F', label: 'Net Fee After Manpower Cost', note: 'F = A − E' },
  { key: 'H', label: 'Net Fee After All Expenses', note: 'H = A − E − C − T − O' },
];

const HEALTH = [
  ['Invoice lines with RECO', ['reco', 'no-split-rule', 'sales-not-number']],
  ['Teams not found in DT-MIS', ['team-not-in-dtmis', 'no-team-named']],
  ['JOB not in project list', ['job-not-found']],
  ['Duplicate entries', ['duplicate-invoice', 'duplicate-travel', 'duplicate-expense']],
  ['Employees without monthly cost', ['no-monthly-cost']],
  ['Travel not settled or over 25% off', ['travel-not-settled', 'travel-variance']],
  ['Order and stage checks', ['order-without-hours', 'billed-over-order', 'stage-not-invoiced', 'hours-without-order']],
  ['Expenses with no team cost to carry them', ['expense-unallocated']],
];

export default function DashboardSection() {
  const { data, fy, view, lines, calc, names, level, filters, openDrill, go, setFilter, bootstrap } = useFin();
  const totals = useMemo(() => summary(view, calc), [view, calc]);
  const nameFor = useMemo(() => groupNames(names), [names]);
  const months = useMemo(() => {
    const byMonth = new Map(grouped(view, calc, 'month').map((r) => [r.key, r]));
    return fyMonths(fy)
      .filter((m) => !filters.month || m === filters.month)
      .map((m) => {
        const r = byMonth.get(m);
        return { month: m, a: r?.A ?? 0, b: r ? r.E + r.C + r.T + r.O : 0 };
      });
  }, [view, calc, fy, filters.month]);
  const departments = useMemo(() => grouped(view, calc, 'department', nameFor.department).sort((a, b) => b.H - a.H), [view, calc, nameFor]);
  const projects = useMemo(() => grouped(view, calc, 'project', nameFor.project).filter((r) => r.key !== 'DT-INT' && r.A > 0).sort((a, b) => b.A - a.A).slice(0, 8), [view, calc, nameFor]);
  const issues = useMemo(() => exceptions(data, lines), [data, lines]);
  const count = (codes) => issues.filter((x) => codes.includes(x.code)).length;
  const drill = (column, title, extra = {}) => openDrill({ column, title, ...extra });
  const showLog = !!bootstrap?.capabilities?.finance?.team?.log;
  const anything = view.costLines.length || view.feeLines.length;

  return (
    <>
      <SetupNotice />
      <div className="fin-cards">
        {CARDS.map((card) => (
          <button key={card.key} type="button" className={`fin-card${totals[card.key] < 0 ? ' neg' : ''}`} onClick={() => drill(card.key, card.label)}>
            <span>{card.label}</span>
            <b>{money(totals[card.key])}</b>
            <small>{card.note}{card.key === 'H' && totals.A ? ` · margin ${percent(totals.H, totals.A)}` : ''}</small>
          </button>
        ))}
      </div>
      {anything ? (
        <div className="fin-charts">
          <Panel title="Revenue vs expenditure" sub="Fee billed against manpower, operating, travel and overhead cost">
            <MonthlyColumns data={months} onPick={(m) => setFilter('month', filters.month === m ? '' : m)} />
          </Panel>
          <Panel title="Fee to net" sub="How Fee Billed becomes the net after all expenses">
            <div className="fin-chart"><Bridge row={totals} onPick={(k) => drill(k, LABELS[k])} /></div>
          </Panel>
          <Panel title="Department profitability" sub="Net fee after all expenses, with net margin">
            <Bars label="Department profitability" items={departments.map((d) => ({
              key: d.key, name: d.label, value: d.H,
              text: `${shortMoney(d.H)}${d.A ? ` · ${percent(d.H, d.A)}` : ''}`,
              onClick: () => drill('H', `${d.label} — net fee after all expenses`, { department: d.key }),
            }))} />
          </Panel>
          <Panel title="Top projects" sub="By fee billed, with the net after all expenses">
            {projects.length ? (
              <Bars label="Top projects by fee billed" items={projects.map((p) => ({
                key: p.key, name: p.label, value: p.A,
                text: `${shortMoney(p.A)} · net ${shortMoney(p.H)}`,
                onClick: () => drill('H', p.label, { match: (l) => l.project === p.key }),
              }))} />
            ) : <p className="fin-note">No fee billed on any project for these filters.</p>}
          </Panel>
        </div>
      ) : <p className="fin-note">No amounts for {filters.month || filters.department || filters.project ? 'these filters' : `financial year ${fy}`} yet.</p>}
      <Panel title="Data health" sub="Checks across the whole financial year">
        <div className="fin-health">
          {HEALTH.map(([label, codes]) => (
            <button key={label} type="button" onClick={() => level !== 'dept' && go('recon', 'exceptions')} disabled={level === 'dept'}>
              <span>{label}</span><strong>{count(codes)}</strong>
            </button>
          ))}
        </div>
      </Panel>
      {showLog && <TeamLogPanel bootstrap={bootstrap} />}
    </>
  );
}
