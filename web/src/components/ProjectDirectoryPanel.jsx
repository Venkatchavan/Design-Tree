import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { employeesApi } from '../lib/api.js';
import { projectDirectoryApi } from '../lib/projectDirectoryApi.js';
import { serviceNames } from '../lib/services.js';
import { ALL_SERVICE_NAMES } from '../lib/allServices.js';
import Panel from './Panel.jsx';
import DataTable from './DataTable.jsx';
import EmptyState from './EmptyState.jsx';
import Field from './Field.jsx';
import EmployeeSelect from './EmployeeSelect.jsx';

const PERSON_COLUMNS = [
  { key: 'name', label: 'Name', render: (r) => r.name || '—' },
  { key: 'designation', label: 'Designation', render: (r) => r.designation || '—' },
  { key: 'email', label: 'Email', render: (r) => r.email || '—' },
  { key: 'phone', label: 'Phone', render: (r) => r.phone || '—' },
];
const empId = (e) => String(e?._id ?? e?.id ?? '');
const empLabel = (e) => [e?.firstName, e?.lastName].filter(Boolean).join(' ') || e?.empId || '';
const safeName = (value) => String(value ?? '').replace(/[^\w.-]+/g, '_');

// Automatic Project Directory (09 Dec 2026): common contacts, per-service teams
// and external contacts, built by the server. canAddMembers (the project's SPOC)
// adds / removes working members. 21 Dec 2026: adding one also allocates the project to them.
export default function ProjectDirectoryPanel({ projectId, canAddMembers = false, canDownload = false }) {
  const qc = useQueryClient();
  const [service, setService] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ service: '', employee: '' });
  const [err, setErr] = useState('');
  const dir = useQuery({
    queryKey: ['project-directory', projectId],
    queryFn: () => projectDirectoryApi.get(projectId),
    enabled: !!projectId,
  });
  const empQ = useQuery({
    queryKey: ['employees-coord-dir'],
    queryFn: () => employeesApi.list({}),
    enabled: !!projectId && canAddMembers && adding,
  });
  const employees = useMemo(() => (empQ.data?.items ?? []).filter((e) => e.status !== 'Exited'), [empQ.data]);
  const data = dir.data;
  const services = useMemo(() => data?.services ?? [], [data]);
  const shownServices = services.filter((s) => !service || s.service === service);
  const workingMembers = services.flatMap((s) => s.rows.filter((r) => r.source === 'spoc').map((r) => ({ service: r.service, employee: r.employee })));
  // 21 Dec 2026: every service is offered on every project, whatever is mapped so far.
  const serviceChoices = useMemo(() => {
    const listed = new Set(ALL_SERVICE_NAMES.map((s) => serviceNames([s]).join()));
    return [...ALL_SERVICE_NAMES, ...services.map((s) => s.service).filter((s) => !listed.has(serviceNames([s]).join()))];
  }, [services]);

  const save = useMutation({
    mutationFn: (members) => projectDirectoryApi.saveMembers(projectId, members),
    onSuccess: () => {
      for (const key of [['project-directory', projectId], ['project', projectId], ['project-team', projectId], ['teams'], ['my-teams']]) qc.invalidateQueries({ queryKey: key });
      setForm({ service: form.service, employee: '' });
      setErr('');
    },
    onError: (e) => setErr(e.message),
  });

  function addMember(event) {
    event.preventDefault();
    if (!form.service || !form.employee) { setErr('Choose the service and the employee.'); return; }
    if (workingMembers.some((m) => m.service === form.service && m.employee === form.employee)) { setErr('This person is already listed for the service.'); return; }
    save.mutate([...workingMembers, { service: form.service, employee: form.employee }]);
  }
  function removeMember(row) {
    setErr('');
    save.mutate(workingMembers.filter((m) => !(m.service === row.service && m.employee === row.employee)));
  }

  async function downloadExcel() {
    const XLSX = await import('xlsx');
    const p = data.project;
    const aoa = [
      ['Project Directory'],
      ['Project', p.name],
      ['Job number', p.jobNumber],
      ['Client', p.clientName],
      ['Location', p.location],
      [],
      ['COMMON CONTACTS'],
      ['S.No', 'Role', 'Name', 'Designation', 'Email', 'Phone'],
      ...data.common.map((r, i) => [i + 1, r.role, r.name, r.designation, r.email, r.phone]),
      [],
      ['SERVICE TEAMS'],
      ['S.No', 'Service', 'Role', 'Name', 'Designation', 'Email', 'Phone'],
      ...shownServices.flatMap((s) => s.rows.map((r) => [s.service, r.role, r.name, r.designation, r.email, r.phone]))
        .map((row, i) => [i + 1, ...row]),
      [],
      ['EXTERNAL CONTACTS'],
      ['S.No', 'Role', 'Name', 'Designation', 'Company', 'Email', 'Phone'],
      ...data.external.map((r, i) => [i + 1, r.role, r.name, r.designation, r.company, r.email, r.phone]),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 7 }, { wch: 24 }, { wch: 28 }, { wch: 30 }, { wch: 34 }, { wch: 18 }, { wch: 18 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Project Directory');
    XLSX.writeFile(wb, `project-directory-${safeName(p.jobNumber || p.code || p._id)}.xlsx`);
  }

  if (dir.isLoading) return <Panel title="Project directory"><EmptyState text="Loading…" /></Panel>;
  if (dir.isError) return <Panel title="Project directory"><div className="login-error" role="alert" style={{ display: 'block' }}>{dir.error.message}</div></Panel>;
  if (!data) return null;

  const actions = (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <select className="filter-select" aria-label="Directory service" value={service} onChange={(e) => setService(e.target.value)}>
        <option value="">All services</option>
        {services.map((s) => <option key={s.service} value={s.service}>{serviceNames([s.service]).join(' + ') || s.service}</option>)}
      </select>
      {canAddMembers && <button type="button" className="approve-btn" onClick={() => { setAdding((v) => !v); setErr(''); }}>{adding ? 'Hide form' : '+ Add working member'}</button>}
      {canDownload && <button type="button" className="approve-btn" onClick={downloadExcel}>Download Excel</button>}
    </div>
  );

  return (
    <Panel title="Project directory" sub="Built automatically from the project's team mapping, service teams and contacts." actions={actions}>
      <div className="field-grid">
        <Field label="Project" value={data.project.name || '—'} />
        <Field label="Job number" value={data.project.jobNumber || '—'} />
        <Field label="Client" value={data.project.clientName || '—'} />
        <Field label="Location" value={data.project.location || '—'} />
      </div>

      {canAddMembers && adding && (
        <form onSubmit={addMember} style={{ margin: '12px 0' }}>
          <div className="field-grid">
            <div className="form-row">
              <label className="form-label">Service</label>
              <select className="filter-select" style={{ width: '100%' }} aria-label="Working member service" value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })}>
                <option value="">Select service</option>
                {serviceChoices.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="form-row">
              <label className="form-label">Employee</label>
              <EmployeeSelect employees={employees} aria-label="Working member" className="filter-select" style={{ width: '100%' }} value={form.employee} onChange={(e) => setForm({ ...form, employee: e.target.value })} disabled={empQ.isLoading}>
                <option value="">{empQ.isLoading ? 'Loading employees…' : 'Select employee'}</option>
                {employees.map((e) => <option key={empId(e)} value={empId(e)}>{empLabel(e)}{e.designation ? ` · ${e.designation}` : ''}</option>)}
              </EmployeeSelect>
            </div>
          </div>
          <button type="submit" className="btn-primary" disabled={save.isPending} style={{ marginTop: 8 }}>{save.isPending ? 'Saving…' : 'Add and allocate'}</button>
          <p style={{ fontSize: 12.5, color: 'var(--ink-muted)', margin: '6px 0 0' }}>The person is added to the directory, allocated to this project for the service, and notified.</p>
        </form>
      )}
      {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}

      <div className="section-label" style={{ marginTop: 12 }}>Common contacts</div>
      <DataTable columns={PERSON_COLUMNS} rows={data.common.map((r, i) => ({ ...r, key: `${r.role}-${i}` }))} emptyText="No common contacts." />

      {shownServices.length === 0 && <EmptyState text="No service team has been mapped to this project yet." />}
      {shownServices.map((s) => (
        <div key={s.service} style={{ marginTop: 16 }}>
          <div className="section-label">{s.service}</div>
          <DataTable
            columns={[
              ...PERSON_COLUMNS,
              ...(canAddMembers ? [{ key: 'remove', label: '', render: (r) => r.source === 'spoc' ? <button type="button" className="approve-btn" disabled={save.isPending} onClick={() => removeMember(r)}>Delete</button> : null }] : []),
            ]}
            rows={s.rows.map((r, i) => ({ ...r, key: `${r.role}-${r.name}-${i}` }))}
            emptyText="No members yet."
          />
        </div>
      ))}

      <div className="section-label" style={{ marginTop: 16 }}>External contacts</div>
      <DataTable
        columns={[{ key: 'role', label: 'Role' }, ...PERSON_COLUMNS.slice(0, 2), { key: 'company', label: 'Company', render: (r) => r.company || '—' }, ...PERSON_COLUMNS.slice(2)]}
        rows={data.external.map((r) => ({ ...r, key: r.role }))}
        emptyText="No client, architect, PMC or peer review contacts recorded."
      />
    </Panel>
  );
}
