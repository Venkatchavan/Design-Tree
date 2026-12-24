// Click any amount: by project, service, employee, stage and month, then the source lines behind it.
import { useMemo, useState } from 'react';
import Modal from '../Modal.jsx';
import Tabs from '../Tabs.jsx';
import FinTable from './FinTable.jsx';
import { useFin } from './finContext.js';
import { grouped, groupNames, money, LABELS } from './finCols.js';
import { monthText, money as rupees, sumBy } from './finFormat.js';

const SHOW = {
  A: ['A'], direct: ['direct'], supporting: ['direct', 'supporting'], B: ['direct', 'supporting', 'B'], management: ['B', 'management'],
  E: ['direct', 'supporting', 'management', 'E'], F: ['A', 'E', 'F'], C: ['C'], G: ['F', 'C', 'G'], T: ['T'], O: ['O'], H: ['A', 'E', 'C', 'T', 'O', 'H'],
};
const WITH_FEES = new Set(['A', 'F', 'G', 'H']);
const WITH_COSTS = new Set(['direct', 'supporting', 'B', 'management', 'E', 'F', 'C', 'G', 'T', 'O', 'H']);

export default function DrillDialog({ spec, onClose }) {
  const { view, data, names, calc, subtitle, normName } = useFin();
  const column = SHOW[spec.column] ? spec.column : 'H';
  const [tab, setTab] = useState('project');

  const lines = useMemo(() => {
    const inScope = (l) => (spec.department === undefined || l.department === spec.department)
      && (spec.hod === undefined || l.hod === spec.hod)
      && (spec.team === undefined || (l.employee || `name:${normName(l.name)}`) === spec.team)
      && (!spec.match || spec.match(l));
    return { costLines: view.costLines.filter(inScope), feeLines: view.feeLines.filter(inScope) };
  }, [view, spec, normName]);

  const whole = useMemo(() => grouped(lines, calc, 'department'), [lines, calc]);
  const total = sumBy(whole, column);
  const tabs = [
    ['project', 'By project'], ['service', 'By service'], ['employee', 'By employee'], ['stage', 'By stage'], ['month', 'By month'],
    ...(WITH_FEES.has(column) ? [['invoices', 'Invoice lines']] : []),
    ...(WITH_COSTS.has(column) ? [['costs', 'DT-MIS cost lines']] : []),
  ];
  const nameFor = groupNames(names);
  const invoices = new Map((data.invoices ?? []).map((v) => [String(v.id), v]));
  const sub = `${spec.title} · ${subtitle}`;

  let table;
  if (tab === 'invoices') {
    table = (
      <FinTable
        key="invoices"
        title="Source invoice lines"
        subtitle={sub}
        rows={lines.feeLines}
        columns={[
          { key: 'date', label: 'Invoice date', type: 'date' },
          { key: 'invoiceNo', label: 'Invoice no.', edit: (l) => { const e = invoices.get(String(l.invoice))?.edited; return e ? Object.values(e)[0] : null; } },
          { key: 'project', label: 'Project', wrap: true, value: (l) => invoices.get(String(l.invoice))?.projectName || names.project(l.project) },
          { key: 'invoiceService', label: 'Invoice service' },
          { key: 'stage', label: 'Stage' },
          { key: 'service', label: 'Fee column' },
          { key: 'name', label: 'Credited to' },
          { key: 'amount', label: 'Fee', type: 'money' },
        ]}
      />
    );
  } else if (tab === 'costs') {
    table = (
      <FinTable
        key="costs"
        title="DT-MIS cost lines"
        subtitle={sub}
        rows={lines.costLines}
        columns={[
          { key: 'month', label: 'Month', type: 'month' },
          { key: 'name', label: 'Employee' },
          { key: 'project', label: 'Project', wrap: true, value: (l) => nameFor.project(l.project) },
          { key: 'stage', label: 'Stage' },
          { key: 'hours', label: 'Hours', type: 'num', total: true },
          money('direct'),
          { key: 'opex', label: 'Operating share', type: 'money' },
          { key: 'travel', label: 'Travel', type: 'money' },
          { key: 'overhead', label: 'Overhead share', type: 'money' },
        ]}
      />
    );
  } else {
    let rows = grouped(lines, calc, tab, nameFor[tab]).filter((r) => SHOW[column].some((k) => Math.abs(r[k]) >= 0.005));
    if (tab === 'month') rows = rows.map((r) => ({ ...r, label: monthText(r.key) })).sort((a, b) => String(a.key).localeCompare(String(b.key)));
    table = (
      <FinTable
        key={tab}
        title={`${LABELS[column]} by ${tab}`}
        subtitle={sub}
        rows={rows}
        columns={[{ key: 'label', label: tab[0].toUpperCase() + tab.slice(1), wrap: true }, ...SHOW[column].map((k) => money(k))]}
      />
    );
  }

  return (
    <Modal title={spec.title} onClose={onClose} wide>
      <div className="fin-drill">
        <p className="fin-note">{LABELS[column]}: <strong>{rupees(total)}</strong> · {subtitle}</p>
        <div className="fin-tabs"><Tabs label="Drill-down" active={tab} onChange={setTab} tabs={tabs.map(([key, label]) => ({ key, label }))} /></div>
        <div style={{ marginTop: 10 }}>{table}</div>
      </div>
    </Modal>
  );
}
