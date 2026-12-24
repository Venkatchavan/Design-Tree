// Manpower Cost: the Employees and Allocations tabs, where source values are adjusted.
import { useState } from 'react';
import { monthlyCost } from '../../lib/financeCalc.js';
import { useFin } from './finContext.js';
import FinTable from './FinTable.jsx';
import EditDialog from './EditDialog.jsx';
import { Empty, GoTo, SourceTag } from './FinBits.jsx';
import { STAGES } from './invoiceFields.js';
import { fyMonths, monthText, money, todayIst, unique } from './finFormat.js';

const latestMonth = (fy) => {
  const months = fyMonths(fy);
  const now = todayIst().slice(0, 7);
  return months.filter((m) => m <= now).at(-1) ?? months[0];
};

export function Employees() {
  const { view, data, names, fy, canEdit, subtitle } = useFin();
  const [editing, setEditing] = useState(null);
  const month = latestMonth(fy);
  const rows = view.employees.map((e) => ({ ...e, monthly: e.costs?.length ? monthlyCost(e.costs, month) : null }));
  return (
    <>
      <p className="fin-note">People come from DT-MIS. Cost shown is the one in force in {monthText(month)}. Only Billable employees carry direct cost; supporting and management salaries are recovered through the support percentages.</p>
      <FinTable
        title="Employees"
        subtitle={subtitle}
        rows={rows}
        empty={<Empty title="No employees match these filters" />}
        columns={[
          { key: 'empId', label: 'Employee ID' },
          { key: 'name', label: 'Name' },
          { key: 'department', label: 'Department', value: (e) => names.department(e.department) },
          { key: 'designation', label: 'Designation' },
          { key: 'hod', label: 'Team head (HOD)' },
          { key: 'lead', label: 'Team lead' },
          { key: 'region', label: 'Region', edit: (e) => e.edited?.region },
          { key: 'type', label: 'Type' },
          { key: 'monthly', label: 'Monthly cost', type: 'money', total: false, edit: (e) => e.edited?.monthly, render: (e) => (e.monthly === null ? <span className="fin-flag">Not recorded</span> : money(e.monthly)) },
          { key: 'history', label: 'Effective from', wrap: true, value: (e) => (e.costs ?? []).map((c) => `${monthText(c.from)}: ${money(c.monthly)}`).join('; ') },
          { key: 'source', label: 'Source', value: () => 'DT-MIS', render: () => <SourceTag source="dtmis" /> },
          ...(canEdit ? [{ key: 'act', label: 'Change', value: () => '', render: (e) => <button type="button" className="approve-btn" onClick={() => setEditing(e)}>{e.monthly === null ? 'Add cost' : 'Adjust'}</button> }] : []),
        ]}
        actions={canEdit && <GoTo section="import" tab="other">Upload employee costs</GoTo>}
      />
      {editing && (
        <EditDialog
          title={`${editing.name} — monthly cost and region`}
          intro="A monthly cost applies from the month chosen until a later one. The DT-MIS record is not changed."
          recordType="employee"
          recordId={editing.id}
          edited={editing.edited}
          onClose={() => setEditing(null)}
          fields={[
            { key: 'monthly', label: 'Monthly cost (₹)', type: 'number', value: editing.monthly, group: 'cost', required: true },
            { key: 'from', label: 'Effective from', type: 'month', value: month, group: 'cost', required: true },
            { key: 'region', label: 'Region', type: 'select', value: editing.region, required: true, options: (data.masters?.regions ?? []).map((r) => ({ value: r.key, label: r.name })) },
          ]}
        />
      )}
    </>
  );
}

export function Allocations() {
  const { view, data, names, canEdit, subtitle } = useFin();
  const [editing, setEditing] = useState(null);
  const rows = view.allocations;
  return (
    <>
      <FinTable
        title="Allocations (hours from DT-MIS)"
        subtitle={subtitle}
        rows={rows}
        empty={<Empty title="No hours recorded for these filters">Hours come from DT-MIS daily work entries.</Empty>}
        columns={[
          { key: 'month', label: 'Month', type: 'month' },
          { key: 'employee', label: 'Employee', value: (a) => names.person(a.employee) },
          { key: 'job', label: 'Project no.', value: (a) => names.jobNo(a.project) },
          { key: 'project', label: 'Project', wrap: true, value: (a) => names.project(a.project), edit: (a) => a.edited?.project },
          { key: 'stage', label: 'Stage', edit: (a) => a.edited?.stage },
          { key: 'hours', label: 'Hours', type: 'num', total: true, edit: (a) => a.edited?.hours },
          ...(canEdit ? [{ key: 'act', label: 'Change', value: () => '', render: (a) => <button type="button" className="approve-btn" onClick={() => setEditing(a)}>Adjust</button> }] : []),
        ]}
      />
      {editing && (
        <EditDialog
          title={`Adjust hours — ${names.person(editing.employee)}, ${monthText(editing.month)}`}
          recordType="allocation"
          recordId={editing.id}
          edited={editing.edited}
          onClose={() => setEditing(null)}
          fields={[
            { key: 'hours', label: 'Hours', type: 'number', value: editing.hours, required: true },
            { key: 'project', label: 'Project', type: 'select', value: editing.project, required: true, options: (data.projects ?? []).map((p) => ({ value: p.id, label: `${p.jobNo ?? ''} ${p.name}`.trim() })) },
            { key: 'stage', label: 'Stage', type: 'select', value: editing.stage, options: [{ value: '', label: 'No stage' }, ...unique([...STAGES, editing.stage]).map((s) => ({ value: s, label: s }))] },
          ]}
        />
      )}
    </>
  );
}
