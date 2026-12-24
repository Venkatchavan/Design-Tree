// Section 4, Revenue & Billing: order items, project / service / stage / team views, pending, notes, region, edit log.
import { useMemo, useState } from 'react';
import { splitInvoice, DEFAULT_SPLIT, normName, toNumber } from '../../lib/financeCalc.js';
import { useFin } from './finContext.js';
import FinTable from './FinTable.jsx';
import EditDialog from './EditDialog.jsx';
import InvoicesTab from './InvoicesTab.jsx';
import SetupNotice from './SetupNotice.jsx';
import { auditRows, AUDIT_COLUMNS, useAudit } from './auditData.js';
import { Empty, ErrorText, SourceTag } from './FinBits.jsx';
import { FEE_KEYS, FEE_SERVICE } from './invoiceFields.js';
import { groupRows, monthText, sumBy, todayIst, unique } from './finFormat.js';

const fees = (key, label) => ({ key, label, type: 'money' });

// Invoice amounts (sales) and credited fees (A) side by side for any grouping.
function useBilling() {
  const { view, data, calc } = useFin();
  return useMemo(() => {
    const split = calc.split ?? DEFAULT_SPLIT;
    const byId = new Map((data.invoices ?? []).map((v) => [String(v.id), v]));
    const invoices = view.invoices.filter((v) => !v.excluded).map((v) => ({ ...v, calc: splitInvoice(v, split), sales: toNumber(v.salesAmount) || 0 }));
    return { invoices, feeLines: view.feeLines, byId };
  }, [view, data, calc]);
}

function combine(billing, invoiceKey, lineKey, label) {
  const inv = groupRows(billing.invoices, invoiceKey);
  const fee = groupRows(billing.feeLines, (l) => lineKey(l, billing.byId.get(String(l.invoice))));
  return unique([...inv.keys(), ...fee.keys()].map(String)).map((key) => {
    const list = inv.get(key) ?? [];
    const lines = fee.get(key) ?? [];
    return { key, name: label(key, list, lines), invoices: list.length, sales: sumBy(list, 'sales'), reco: sumBy(list, (v) => v.calc.reco), A: sumBy(lines, 'amount'), first: list[0] };
  }).sort((a, b) => b.A - a.A || b.sales - a.sales);
}

const summaryColumns = (label, level) => [
  { key: 'name', label, wrap: true },
  ...(level === 'dept' ? [] : [{ key: 'invoices', label: 'Invoice lines', type: 'num', total: true }, fees('sales', 'Sales amount')]),
  fees('A', 'Fee billed (A)'),
  ...(level === 'dept' ? [] : [fees('reco', 'RECO')]),
];

function Orders({ pending }) {
  const { data, names, canEdit, filters, subtitle } = useFin();
  const [editing, setEditing] = useState(null);
  const thisMonth = todayIst().slice(0, 7);
  const rows = useMemo(() => (data.orders ?? [])
    .filter((o) => (!filters.project || String(o.project) === filters.project) && (!filters.service || normName(o.service) === normName(filters.service)))
    .map((o) => {
      const mine = (data.invoices ?? []).filter((v) => !v.excluded && String(v.project) === String(o.project) && normName(v.service) === normName(o.service));
      const billed = sumBy(mine, (v) => toNumber(v.salesAmount) || 0);
      const due = (o.stages ?? []).filter((s) => s.dueMonth && s.dueMonth < thisMonth && !mine.some((v) => normName(v.stage) === normName(s.stage)));
      const fee = o.excluded ? 0 : Number(o.fee) || 0;
      return { ...o, billed, pending: Math.max(0, fee - billed), feeCounted: fee, due };
    })
    .filter((o) => !pending || o.pending > 0 || o.due.length), [data, filters.project, filters.service, pending, thisMonth]);

  if (!(data.orders ?? []).length) {
    return (
      <Empty title={pending ? 'Pending billing needs the order items' : 'No Salesforce order items yet'}>
        Work orders, order items and their stage billing schedule come from Salesforce. The Salesforce order object is not configured yet, so this stays empty; invoices are still counted from the Sales Distribution upload or manual lines.
      </Empty>
    );
  }
  return (
    <>
      <FinTable
        title={pending ? 'Pending billing' : 'Salesforce billing data (order items)'}
        subtitle={subtitle}
        rows={rows}
        columns={[
          { key: 'jobNo', label: 'JOB', value: (o) => o.jobNo || names.jobNo(o.project) },
          { key: 'project', label: 'Project', wrap: true, value: (o) => names.project(o.project) },
          { key: 'workOrderNo', label: 'Work order' },
          { key: 'orderNo', label: 'Order no.' },
          { key: 'service', label: 'Service' },
          fees('woValue', 'WO value'),
          { key: 'fee', label: 'Item fee', type: 'money', value: (o) => o.feeCounted, edit: (o) => o.edited?.fee },
          fees('billed', 'Billed'),
          fees('pending', 'Not yet billed'),
          { key: 'stages', label: pending ? 'Stages due, not invoiced' : 'Stage schedule', wrap: true, value: (o) => (pending ? o.due : o.stages ?? []).map((s) => `${s.stage} ${s.pct ?? ''}%${s.dueMonth ? ` · ${monthText(s.dueMonth)}` : ''}`).join('; ') },
          { key: 'source', label: 'Source', value: () => 'Salesforce', render: () => <SourceTag source="salesforce" /> },
          ...(canEdit && !pending ? [{ key: 'act', label: 'Change', value: () => '', render: (o) => <button type="button" className="approve-btn" onClick={() => setEditing(o)}>Adjust</button> }] : []),
        ]}
      />
      {editing && (
        <EditDialog
          title={`Adjust order item ${editing.orderNo || editing.workOrderNo}`}
          recordType="order"
          recordId={editing.id}
          edited={editing.edited}
          onClose={() => setEditing(null)}
          fields={[
            { key: 'woValue', label: 'WO value (₹)', type: 'number', value: editing.woValue, required: true },
            { key: 'fee', label: 'Item fee (₹)', type: 'number', value: editing.fee, required: true },
            { key: 'excluded', label: 'Exclude this item', type: 'checkbox', value: editing.excluded },
          ]}
        />
      )}
    </>
  );
}

function ProjectWise() {
  const { names, subtitle, level } = useFin();
  const billing = useBilling();
  const keyOf = (v) => (v.project ? String(v.project) : `job:${v.jobNo ?? ''}`);
  const rows = combine(billing, keyOf, (l, v) => (l.project ? String(l.project) : `job:${v?.jobNo ?? ''}`), (key, list) => (key.startsWith('job:') ? list[0]?.projectName || `JOB ${key.slice(4) || 'not stated'}` : names.project(key)))
    .map((r) => ({ ...r, jobNo: r.key.startsWith('job:') ? r.key.slice(4) : names.jobNo(r.key), client: names.projectOf(r.key)?.client || r.first?.client || '', city: names.projectOf(r.key)?.city ?? '' }));
  return <FinTable title="Billing project-wise" subtitle={subtitle} rows={rows} columns={[{ key: 'jobNo', label: 'JOB' }, ...summaryColumns('Project', level), { key: 'client', label: 'Client', wrap: true }, { key: 'city', label: 'City' }]} />;
}

function ServiceWise() {
  const { subtitle, level } = useFin();
  const billing = useBilling();
  const packages = combine(billing, (v) => v.service || 'Not stated', (l) => l.invoiceService || 'Not stated', (k) => k);
  const columns = FEE_KEYS.map((k) => ({ key: k, name: FEE_SERVICE[k], A: sumBy(billing.feeLines.filter((l) => l.column === k), 'amount') })).filter((r) => r.A);
  return (
    <>
      <FinTable title="By invoice service package" subtitle={subtitle} rows={packages} columns={summaryColumns('Service package', level)} />
      <FinTable title="By fee column (team service)" subtitle={subtitle} rows={columns} columns={[{ key: 'name', label: 'Service' }, fees('A', 'Fee billed (A)')]} />
    </>
  );
}

function StageWise() {
  const { subtitle, level } = useFin();
  const billing = useBilling();
  const rows = combine(billing, (v) => v.stage || 'Not stated', (l) => l.stage || 'Not stated', (k) => k);
  return <FinTable title="Billing stage-wise" subtitle={subtitle} rows={rows} columns={summaryColumns('Stage', level)} />;
}

function TeamFee() {
  const { view, names, subtitle } = useFin();
  const rows = [...groupRows(view.feeLines, (l) => `${l.department}|${l.employee || normName(l.name)}`)].map(([key, list]) => ({
    key,
    department: names.department(list[0].department),
    name: list[0].name,
    missing: !list[0].inDtmis,
    ...Object.fromEntries(FEE_KEYS.map((k) => [k, sumBy(list.filter((l) => l.column === k), 'amount')])),
    A: sumBy(list, 'amount'),
  })).sort((a, b) => a.department.localeCompare(b.department) || b.A - a.A);
  return (
    <FinTable
      title="Team-wise fee"
      subtitle={subtitle}
      rows={rows}
      columns={[
        { key: 'department', label: 'Department' },
        { key: 'name', label: 'Team', render: (r) => <>{r.name}{r.missing && <span className="fin-flag">Team not in DT-MIS</span>}</> },
        ...FEE_KEYS.map((k) => fees(k, FEE_SERVICE[k])),
        fees('A', 'Total (A)'),
      ]}
    />
  );
}

function RegionWise() {
  const { view, names, subtitle } = useFin();
  const services = unique(view.feeLines.map((l) => l.service));
  const byRegion = [...groupRows(view.feeLines, (l) => l.region)].map(([region, list]) => ({
    key: region,
    name: region,
    projects: new Set(list.map((l) => l.project || l.invoiceNo)).size,
    ...Object.fromEntries(services.map((s) => [`s:${s}`, sumBy(list.filter((l) => l.service === s), 'amount')])),
    A: sumBy(list, 'amount'),
  })).sort((a, b) => b.A - a.A);
  const projects = [...groupRows(view.feeLines, (l) => `${l.region}|${l.project ?? ''}`)].map(([key, list]) => ({
    key,
    region: list[0].region,
    job: names.jobNo(list[0].project),
    name: list[0].project ? names.project(list[0].project) : 'JOB not in project list',
    city: names.projectOf(list[0].project)?.city ?? '',
    A: sumBy(list, 'amount'),
  })).sort((a, b) => a.region.localeCompare(b.region) || b.A - a.A);
  return (
    <>
      <p className="fin-note">Region of revenue is the project location.</p>
      <FinTable title="Revenue by region and service" subtitle={subtitle} rows={byRegion} columns={[{ key: 'name', label: 'Region' }, { key: 'projects', label: 'Projects', type: 'num', total: true }, ...services.map((s) => fees(`s:${s}`, s)), fees('A', 'Fee billed (A)')]} />
      <FinTable title="Projects by region" subtitle={subtitle} rows={projects} columns={[{ key: 'region', label: 'Region' }, { key: 'job', label: 'JOB' }, { key: 'name', label: 'Project', wrap: true }, { key: 'city', label: 'City' }, fees('A', 'Fee billed (A)')]} />
    </>
  );
}

function FeeLog() {
  const audit = useAudit();
  if (audit.isLoading) return <p role="status" className="fin-note">Loading the edit log…</p>;
  if (audit.error) return <ErrorText error={audit.error} />;
  const rows = auditRows(audit.data).filter((a) => a.recordType === 'invoice' || a.recordType === 'order');
  return (
    <FinTable
      title="Fee edit log"
      subtitle="Changes to billing lines: previous and new value, user, date and reason"
      totals={false}
      rows={rows}
      columns={AUDIT_COLUMNS.filter((c) => c.key !== 'field')}
      empty={<Empty title="No billing line has been changed yet">When a Sales Amount, date, stage, service, team or fee is edited, the previous value, new value, user, time and reason appear here.</Empty>}
    />
  );
}

export default function RevenueSection({ tab }) {
  const { level } = useFin();
  if (tab === 'orders' || tab === 'pending') {
    return level === 'dept'
      ? <Empty title="Order items are not shown to department logins">Ask Finance for the billing schedule of your projects.</Empty>
      : <Orders key={tab} pending={tab === 'pending'} />;
  }
  if (tab === 'feelog') return <FeeLog />;
  return (
    <>
      <SetupNotice needs={['invoices']} />
      {tab === 'project' && <ProjectWise />}
      {tab === 'service' && <ServiceWise />}
      {tab === 'stage' && <StageWise />}
      {tab === 'invoices' && <InvoicesTab />}
      {tab === 'teamfee' && <TeamFee />}
      {tab === 'notes' && <InvoicesTab notes />}
      {tab === 'region' && <RegionWise />}
    </>
  );
}
