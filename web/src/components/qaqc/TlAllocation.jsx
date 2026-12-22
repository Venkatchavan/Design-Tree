import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { qaqcApi } from '../../lib/qaqcApi.js';
import DataTable from '../DataTable.jsx';
import Modal from '../Modal.jsx';
import Panel from '../Panel.jsx';
import { Details, ErrorLine, HistoryTable, Pill } from './QaqcCommon.jsx';
import { dayValue, fmt, todayISO } from './qaqcFormat.js';

const STATUSES = ['Allocated', 'Under Inspection', 'On Hold', 'Completed', 'Cancelled'];

// Engineers (with workload) and the responsibilities of each one picked.
function EngineerPicker({ engineers, value, onChange }) {
  const toggle = (id) => {
    const next = { ...value };
    if (id in next) delete next[id]; else next[id] = '';
    onChange(next);
  };
  return (
    <div className="qaqc-pick">
      {engineers.map((e) => (
        <label key={e._id}>
          <input type="checkbox" checked={e._id in value} onChange={() => toggle(e._id)} />
          <span style={{ flex: 1 }}>
            {e.name}<span className="qaqc-muted"> · {e.designation || 'QA/QC'}{e.branch ? ` · ${e.branch}` : ''} · {e.activeProjects} active project{e.activeProjects === 1 ? '' : 's'}</span>
            {e._id in value && (
              <input className="form-input" aria-label={`Responsibilities of ${e.name}`} placeholder="Responsibilities" maxLength={2000} value={value[e._id]} onChange={(ev) => onChange({ ...value, [e._id]: ev.target.value })} />
            )}
          </span>
        </label>
      ))}
    </div>
  );
}
const toRows = (picked) => Object.entries(picked).map(([employee, responsibilities]) => ({ employee, ...(responsibilities.trim() ? { responsibilities: responsibilities.trim() } : {}) }));

function AllocateDialog({ project, meta, onClose }) {
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState({});
  const [form, setForm] = useState({ location: project.location ?? '', client: project.clientName ?? '', branch: project.branch ?? '', allocationDate: todayISO(), targetInspectionDate: '', remarks: '' });
  const [err, setErr] = useState('');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = useMutation({
    mutationFn: () => qaqcApi.allocate({
      project: project._id, engineers: toRows(picked), location: form.location || undefined, client: form.client || undefined, branch: form.branch || undefined,
      allocationDate: form.allocationDate || undefined, targetInspectionDate: form.targetInspectionDate || undefined, remarks: form.remarks || undefined,
    }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['qaqc'] }); onClose(); },
    onError: (e) => setErr(e.message),
  });
  return (
    <Modal title={`Allocate ${project.name}`} onClose={onClose} wide>
      <Details items={[['Job number', project.jobNumber || project.code], ['Branch', project.branch], ['Services', (project.services ?? []).join(', ')]]} />
      <div className="form-label" style={{ marginTop: 12 }}>QA/QC engineers (choose one or more) *</div>
      <EngineerPicker engineers={meta.engineers} value={picked} onChange={setPicked} />
      <div className="field-grid">
        <div className="form-row"><label className="form-label" htmlFor="al-loc">Project location</label><input id="al-loc" className="form-input" value={form.location} onChange={(e) => set('location', e.target.value)} /></div>
        <div className="form-row"><label className="form-label" htmlFor="al-client">Client name</label><input id="al-client" className="form-input" value={form.client} onChange={(e) => set('client', e.target.value)} /></div>
        <div className="form-row"><label className="form-label" htmlFor="al-branch">Branch</label><input id="al-branch" className="form-input" value={form.branch} onChange={(e) => set('branch', e.target.value)} /></div>
        <div className="form-row"><label className="form-label" htmlFor="al-date">Allocation date</label><input id="al-date" type="date" className="form-input" value={form.allocationDate} onChange={(e) => set('allocationDate', e.target.value)} /></div>
        <div className="form-row"><label className="form-label" htmlFor="al-target">Target inspection date</label><input id="al-target" type="date" className="form-input" value={form.targetInspectionDate} onChange={(e) => set('targetInspectionDate', e.target.value)} /></div>
        <div className="form-row" style={{ gridColumn: '1 / -1' }}><label className="form-label" htmlFor="al-remarks">Remarks</label><textarea id="al-remarks" className="form-input" rows={2} maxLength={2000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></div>
      </div>
      <ErrorLine error={err ? { message: err } : null} />
      <button type="button" className="btn-primary" disabled={save.isPending || !Object.keys(picked).length} onClick={() => { setErr(''); save.mutate(); }}>{save.isPending ? 'Allocating…' : 'Allocate'}</button>
    </Modal>
  );
}

function AllocationDialog({ item, meta, onClose }) {
  const queryClient = useQueryClient();
  const [a, setA] = useState(item);
  const [picked, setPicked] = useState(() => Object.fromEntries(item.engineers.map((e) => [String(e.employee), e.responsibilities ?? ''])));
  const [target, setTarget] = useState(dayValue(item.targetInspectionDate));
  const [status, setStatus] = useState(item.status);
  const [note, setNote] = useState('');
  const save = useMutation({
    mutationFn: () => qaqcApi.updateAllocation(a._id, {
      engineers: toRows(picked), targetInspectionDate: target, ...(status !== a.status ? { status } : {}), ...(note.trim() ? { note: note.trim() } : {}),
    }),
    onSuccess: (r) => { setA(r.item); setNote(''); queryClient.invalidateQueries({ queryKey: ['qaqc'] }); },
  });
  const locked = a.status === 'Cancelled';
  return (
    <Modal title={`${a.number || 'Allocation'} · ${a.projectName}`} onClose={onClose} wide>
      <div className="qaqc-chips"><Pill value={a.status} /></div>
      <Details items={[
        ['Project name', a.projectName], ['Job number', a.projectCode], ['Branch', a.branch], ['Project location', a.location], ['Client name', a.client],
        ['Allocation date', fmt(a.allocationDate)], ['Target inspection date', fmt(a.targetInspectionDate)], ['Remarks', a.remarks],
      ]}
      />
      {!locked && (
        <>
          <h4 style={{ margin: '12px 0 4px' }}>Reassign engineers / update</h4>
          <EngineerPicker engineers={meta.engineers} value={picked} onChange={setPicked} />
          <div className="field-grid">
            <div className="form-row"><label className="form-label" htmlFor="ad-target">Target inspection date</label><input id="ad-target" type="date" className="form-input" value={target} onChange={(e) => setTarget(e.target.value)} /></div>
            <div className="form-row">
              <label className="form-label" htmlFor="ad-status">Project status</label>
              <select id="ad-status" className="filter-select" style={{ width: '100%' }} value={status} onChange={(e) => setStatus(e.target.value)}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
            </div>
            <div className="form-row" style={{ gridColumn: '1 / -1' }}><label className="form-label" htmlFor="ad-note">Note{status === 'Cancelled' ? ' (reason required)' : ''}</label><input id="ad-note" className="form-input" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
          </div>
          <ErrorLine error={save.error} />
          <button type="button" className="btn-primary" disabled={save.isPending || !Object.keys(picked).length} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save changes'}</button>
        </>
      )}
      <h4 style={{ margin: '12px 0 6px' }}>Allocation history</h4>
      <HistoryTable rows={a.history ?? []} />
    </Modal>
  );
}

export default function TlAllocation({ meta }) {
  const [filters, setFilters] = useState({ status: '', branch: '', employee: '', q: '' });
  const [pool, setPool] = useState({ branch: '', service: '', q: '', all: false });
  const [open, setOpen] = useState(null);
  const [allocating, setAllocating] = useState(null);
  const listQ = useQuery({ queryKey: ['qaqc', 'allocations', filters], queryFn: () => qaqcApi.allocations(filters) });
  const poolQ = useQuery({ queryKey: ['qaqc', 'unallocated', pool], queryFn: () => qaqcApi.unallocated({ branch: pool.branch, service: pool.service, q: pool.q, all: pool.all ? '1' : '' }) });
  const items = listQ.data?.items ?? [];
  const branches = [...new Set([...items.map((i) => i.branch), ...meta.engineers.map((e) => e.branch)].filter(Boolean))];
  const setF = (k, v) => setFilters((f) => ({ ...f, [k]: v }));
  const setP = (k, v) => setPool((f) => ({ ...f, [k]: v }));
  return (
    <>
      <Panel title="Project allocation" sub="Projects allocated to QA/QC engineers. Select a project to reassign engineers, change dates or see its allocation history.">
        <div className="fu-filters">
          <input className="form-input" aria-label="Search allocations" placeholder="Search project, code, location, client" value={filters.q} onChange={(e) => setF('q', e.target.value)} />
          <select className="filter-select" aria-label="Status" value={filters.status} onChange={(e) => setF('status', e.target.value)}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
          <select className="filter-select" aria-label="Branch" value={filters.branch} onChange={(e) => setF('branch', e.target.value)}><option value="">All branches</option>{branches.map((b) => <option key={b}>{b}</option>)}</select>
          <select className="filter-select" aria-label="Engineer" value={filters.employee} onChange={(e) => setF('employee', e.target.value)}><option value="">All engineers</option>{meta.engineers.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}</select>
        </div>
        <ErrorLine error={listQ.error} />
        <div className="qaqc-scroll">
          <DataTable
            emptyText={listQ.isLoading ? 'Loading…' : 'No projects are allocated yet.'}
            rows={items}
            onRowClick={setOpen}
            columns={[
              { key: 'projectName', label: 'Project name' },
              { key: 'projectCode', label: 'Job number' },
              { key: 'branch', label: 'Branch' },
              { key: 'location', label: 'Project location' },
              { key: 'client', label: 'Client name' },
              { key: 'engineers', label: 'Assigned QA/QC engineer', render: (x) => x.engineers.map((e) => e.name).join(', ') },
              { key: 'allocationDate', label: 'Allocation date', render: (x) => fmt(x.allocationDate) },
              { key: 'targetInspectionDate', label: 'Target inspection', render: (x) => fmt(x.targetInspectionDate) },
              { key: 'status', label: 'Project status', render: (x) => <Pill value={x.status} /> },
            ]}
          />
        </div>
      </Panel>
      <Panel title="Unallocated projects" sub="Projects received for QA/QC that are not allocated to an engineer yet. Pick by branch, service and each engineer's workload.">
        <div className="fu-filters">
          <input className="form-input" aria-label="Search unallocated projects" placeholder="Search project or code" value={pool.q} onChange={(e) => setP('q', e.target.value)} />
          <select className="filter-select" aria-label="Branch" value={pool.branch} onChange={(e) => setP('branch', e.target.value)}><option value="">All branches</option>{branches.map((b) => <option key={b}>{b}</option>)}</select>
          <input className="form-input" aria-label="Service" placeholder="Service (e.g. STR)" value={pool.service} onChange={(e) => setP('service', e.target.value)} style={{ maxWidth: 170 }} />
          <label className="qaqc-checks" style={{ margin: 0 }}><input type="checkbox" checked={pool.all} onChange={(e) => setP('all', e.target.checked)} /> Include every active project</label>
        </div>
        <ErrorLine error={poolQ.error} />
        <div className="qaqc-scroll">
          <DataTable
            emptyText={poolQ.isLoading ? 'Loading…' : pool.all ? 'Every active project is allocated.' : 'No unallocated QA/QC projects. Tick "Include every active project" to pick any other project.'}
            rows={poolQ.data?.items ?? []}
            columns={[
              { key: 'name', label: 'Project name' }, { key: 'code', label: 'Code' }, { key: 'branch', label: 'Branch' }, { key: 'location', label: 'Location' },
              { key: 'clientName', label: 'Client' }, { key: 'services', label: 'Services', render: (p) => (p.services ?? []).join(', ') },
              { key: 'act', label: '', render: (p) => <button type="button" className="approve-btn" onClick={() => setAllocating(p)}>Allocate</button> },
            ]}
          />
        </div>
      </Panel>
      {open && <AllocationDialog key={open._id} item={open} meta={meta} onClose={() => setOpen(null)} />}
      {allocating && <AllocateDialog project={allocating} meta={meta} onClose={() => setAllocating(null)} />}
    </>
  );
}
