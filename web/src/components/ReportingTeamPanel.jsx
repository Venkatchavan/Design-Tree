import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Panel from './Panel.jsx';
import DataTable from './DataTable.jsx';
import EmptyState from './EmptyState.jsx';
import Field from './Field.jsx';
import StatusPill from './StatusPill.jsx';
import { workEntriesApi } from '../lib/api.js';
import { tasksApi } from '../lib/workApi.js';
import { departmentLabel } from '../lib/services.js';

const idOf = (v) => String(v?._id ?? v?.id ?? v ?? '');
const norm = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const fullName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ') || e?.empId || 'Not recorded';
const day = (d) => (d ? String(d).slice(0, 10) : '—');
const projectText = (p) => [p?.jobNumber || p?.code, p?.name].filter(Boolean).join(' · ') || '—';
const experienceText = (e) => {
  const t = String(e?.experience ?? '').trim();
  return !t ? 'Not recorded' : /^\d+(\.\d+)?$/.test(t) ? `${t} yrs` : t;
};

// The TL / ATD's team as saved from the company employee list (Excel import):
// everyone in their reporting chain. Nothing is listed until an employee is
// picked from the dropdown; then that person's details, assigned tasks and
// recent work updates are shown.
// `people` (optional) overrides the query rows, e.g. a TL's list narrowed to
// their own service.
export default function ReportingTeamPanel({ query, people: shownPeople = null }) {
  const people = shownPeople ?? query.data?.employees ?? [];
  const [sel, setSel] = useState('');
  const entriesQ = useQuery({
    queryKey: ['member-work-entries', sel],
    queryFn: () => workEntriesApi.list({ employee: sel }),
    enabled: !!sel,
  });
  const tasksQ = useQuery({
    queryKey: ['tasks', { member: sel }],
    queryFn: () => tasksApi.list({ member: sel }),
    enabled: !!sel,
  });
  if (query.isLoading) return <Panel title="My team"><EmptyState text="Loading team…" /></Panel>;
  if (query.isError) return <Panel title="My team"><div role="alert">{query.error.message}</div></Panel>;
  const byKey = new Map();
  for (const e of people) for (const k of [e.empId, e.email, fullName(e), [e.firstName, e.lastName].filter(Boolean).join(' ')]) if (k) byKey.set(norm(k), e);
  const sorted = [...people].sort((a, b) => fullName(a).localeCompare(fullName(b)));
  const member = sel ? people.find((e) => idOf(e) === sel) ?? null : null;
  const manager = member ? byKey.get(norm(member.reportingManager)) : null;
  const tasks = tasksQ.data?.items ?? [];
  const entries = entriesQ.data?.items ?? [];
  const totalHours = entries.reduce((sum, w) => sum + (Number(w.hours) || 0), 0);
  const taskColumns = [
    { key: 'project', label: 'Project', render: (t) => projectText(t.project) },
    { key: 'stage', label: 'Stage', render: (t) => t.stage || '—' },
    { key: 'deliverable', label: 'Deliverable', render: (t) => t.deliverable || '—' },
    { key: 'due', label: 'Due', render: (t) => day(t.dueDate) },
    { key: 'status', label: 'Status', render: (t) => <StatusPill status={t.status}>{t.status}</StatusPill> },
  ];
  const entryColumns = [
    { key: 'date', label: 'Date', render: (w) => day(w.date) },
    { key: 'project', label: 'Project', render: (w) => projectText(w.project) },
    { key: 'stage', label: 'Stage', render: (w) => w.stage || '—' },
    { key: 'hours', label: 'Hours', render: (w) => (Number(w.hours) || 0).toFixed(1) },
    { key: 'status', label: 'Status', render: (w) => <StatusPill status={w.status}>{w.status}</StatusPill> },
  ];
  const picker = people.length ? (
    <select className="filter-select" aria-label="Select an employee" value={sel} onChange={(e) => setSel(e.target.value)}>
      <option value="">Select an employee</option>
      {sorted.map((e) => (
        <option key={idOf(e)} value={idOf(e)}>{fullName(e)}{e.designation ? ` · ${e.designation}` : ''}</option>
      ))}
    </select>
  ) : null;
  return (
    <Panel title="My team" sub={`${people.length} people in your saved reporting team`} actions={picker}>
      {people.length === 0 ? (
        <EmptyState text="No reporting team is saved for you yet. Ask HR to verify the reporting manager links from the employee list." />
      ) : !member ? (
        <EmptyState text="Select an employee to see their details." />
      ) : (
        <>
          <div className="field-grid">
            <Field label="Name" value={fullName(member)} />
            <Field label="Designation" value={member.designation || 'Not recorded'} />
            <Field label="Department" value={departmentLabel(member.department) || 'Not recorded'} />
            <Field label="Experience" value={experienceText(member)} />
            <Field label="Branch" value={member.branch || 'Not recorded'} />
            <Field label="Reports to" value={manager ? fullName(manager) : member.reportingManager || 'Not recorded'} />
          </div>
          <div className="section-label" style={{ margin: '14px 0 6px' }}>Tasks assigned</div>
          {tasksQ.isError ? <div role="alert">{tasksQ.error.message}</div>
            : tasksQ.isLoading ? <EmptyState text="Loading tasks…" />
              : <DataTable columns={taskColumns} rows={tasks} emptyText="No tasks assigned to this employee." />}
          <div className="section-label" style={{ margin: '14px 0 6px' }}>Recent work updates</div>
          {entriesQ.isError ? <div role="alert">{entriesQ.error.message}</div>
            : entriesQ.isLoading ? <EmptyState text="Loading work updates…" />
              : (
                <>
                  <DataTable columns={entryColumns} rows={entries.slice(0, 20)} emptyText="No work updates logged by this employee." />
                  {entries.length > 0 && (
                    <p className="page-sub" style={{ marginTop: 6 }}>
                      Total hours (latest {entries.length} updates): {totalHours.toFixed(1)}
                    </p>
                  )}
                </>
              )}
        </>
      )}
    </Panel>
  );
}
