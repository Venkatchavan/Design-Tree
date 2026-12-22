import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { spocApi } from '../lib/spocApi.js';
import Panel from './Panel.jsx';
import Modal from './Modal.jsx';
import DataTable from './DataTable.jsx';

// 02 Dec 2026: SPOC dashboard — the SPOC adds services to an already allocated
// project, and revises an allocated service together with its target date.
const SPOC_SERVICES = ['SMEPF', 'SMEP', 'MEP', 'STR', 'PHE', 'ELE', 'HVAC', 'FIRE', 'BIM', 'GBS', 'Peer Review'];
const OTHER = '__other__';

const projectId = (a) => String(a?.project?._id ?? a?.project ?? '');
const projectLabel = (a) => a?.project?.name ?? a?.project?.code ?? 'Project';
const dayOf = (value) => (value ? String(value).slice(0, 10) : '');
const fmt = (value) =>
  value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—';
const dateFor = (alloc, service) => (alloc.serviceDates ?? []).find((d) => d.service === service)?.date ?? null;

function ServicePicker({ id, value, custom, onChange, onCustom, exclude = [], label = 'Service' }) {
  const choices = SPOC_SERVICES.filter((s) => s === value || !exclude.includes(s));
  return (
    <div className="form-row">
      <label className="form-label" htmlFor={id}>{label}</label>
      <select id={id} className="form-input" required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Select service</option>
        {choices.map((s) => <option key={s} value={s}>{s}</option>)}
        {value && value !== OTHER && !SPOC_SERVICES.includes(value) && <option value={value}>{value}</option>}
        <option value={OTHER}>Other…</option>
      </select>
      {value === OTHER && (
        <input aria-label={`${label} name`} className="form-input" style={{ marginTop: 6 }} required placeholder="Service name" value={custom} onChange={(e) => onCustom(e.target.value)} />
      )}
    </div>
  );
}

const pick = (value, custom) => (value === OTHER ? custom.trim() : value);

function AddServicesModal({ allocs, initialId, onClose, onSaved }) {
  const [allocId, setAllocId] = useState(initialId ?? allocs[0]?._id ?? '');
  const [rows, setRows] = useState([{ service: '', custom: '', date: '' }]);
  const [reason, setReason] = useState('');
  const alloc = allocs.find((a) => a._id === allocId);
  const taken = alloc?.services ?? [];
  const save = useMutation({
    mutationFn: () =>
      spocApi.addServices(allocId, {
        services: rows.map((r) => ({ service: pick(r.service, r.custom), date: r.date })),
        reason,
      }),
    onSuccess: (data) => onSaved(data, 'Services added.'),
  });
  const patch = (i, changes) => setRows((prev) => prev.map((r, n) => (n === i ? { ...r, ...changes } : r)));
  const chosen = rows.map((r) => r.service);
  return (
    <Modal title="Add services" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="form-row">
          <label className="form-label" htmlFor="add-svc-project">Allocated project</label>
          <select id="add-svc-project" className="form-input" required value={allocId} onChange={(e) => setAllocId(e.target.value)}>
            {allocs.map((a) => <option key={a._id} value={a._id}>{projectLabel(a)}</option>)}
          </select>
        </div>
        {alloc && (
          <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '4px 0 8px' }}>
            Already allocated: {taken.length ? taken.join(', ') : 'none'}
          </p>
        )}
        {rows.map((r, i) => (
          <div className="field-grid" key={i}>
            <ServicePicker
              id={`add-svc-${i}`}
              label={rows.length > 1 ? `Service ${i + 1}` : 'Service'}
              value={r.service}
              custom={r.custom}
              exclude={[...taken, ...chosen.filter((_, n) => n !== i)]}
              onChange={(service) => patch(i, { service })}
              onCustom={(custom) => patch(i, { custom })}
            />
            <div className="form-row">
              <label className="form-label" htmlFor={`add-svc-date-${i}`}>Revised date</label>
              <input id={`add-svc-date-${i}`} className="form-input" type="date" required value={r.date} onChange={(e) => patch(i, { date: e.target.value })} />
            </div>
            {rows.length > 1 && (
              <button type="button" className="approve-btn" style={{ alignSelf: 'end' }} onClick={() => setRows((prev) => prev.filter((_, n) => n !== i))}>
                Remove
              </button>
            )}
          </div>
        ))}
        <button type="button" className="approve-btn" style={{ marginTop: 8 }} onClick={() => setRows((prev) => [...prev, { service: '', custom: '', date: '' }])}>
          Add another service
        </button>
        <div className="form-row" style={{ marginTop: 10 }}>
          <label className="form-label" htmlFor="add-svc-reason">Remarks (optional)</label>
          <textarea id="add-svc-reason" className="form-input" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        {save.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{save.error.message}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={save.isPending || !allocId}>{save.isPending ? 'Adding…' : 'Add services'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ReviseServiceModal({ alloc, service, onClose, onSaved }) {
  const current = dateFor(alloc, service);
  const known = SPOC_SERVICES.includes(service);
  const [next, setNext] = useState(known ? service : OTHER);
  const [custom, setCustom] = useState(known ? '' : service);
  const [date, setDate] = useState(dayOf(current));
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => spocApi.reviseService(alloc._id, { service, newService: pick(next, custom), date, reason }),
    onSuccess: (data) => onSaved(data, 'Service revised.'),
  });
  return (
    <Modal title="Revise service" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p style={{ fontSize: 13.5, margin: '0 0 10px' }}>
          <b>{projectLabel(alloc)}</b> · currently <b>{service}</b>, target date <b>{fmt(current)}</b>
        </p>
        <div className="field-grid">
          <ServicePicker
            id="rev-svc"
            label="Revised service"
            value={next}
            custom={custom}
            exclude={(alloc.services ?? []).filter((s) => s !== service)}
            onChange={setNext}
            onCustom={setCustom}
          />
          <div className="form-row">
            <label className="form-label" htmlFor="rev-svc-date">Revised date</label>
            <input id="rev-svc-date" className="form-input" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <div className="form-row" style={{ marginTop: 10 }}>
          <label className="form-label" htmlFor="rev-svc-reason">Reason for revision</label>
          <textarea id="rev-svc-reason" className="form-input" required value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        {save.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{save.error.message}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save revision'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function SpocServicesPanel({ myAllocs = [], canEdit = false, showSpoc = false }) {
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(null); // allocation id to preselect, or '' for none
  const [revising, setRevising] = useState(null); // { alloc, service }
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const allocs = useMemo(() => myAllocs.filter((a) => projectId(a) && a.active !== false), [myAllocs]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allocs
      .filter((a) => !q || `${projectLabel(a)} ${a.project?.jobNumber ?? ''} ${a.project?.code ?? ''}`.toLowerCase().includes(q))
      .flatMap((a) => {
        const services = a.services ?? [];
        if (!services.length) return [{ key: `${a._id}-none`, alloc: a, service: null }];
        return services.map((s) => {
          const last = [...(a.serviceRevisions ?? [])].reverse().find((r) => r.toService === s);
          return { key: `${a._id}-${s}`, alloc: a, service: s, date: dateFor(a, s), last };
        });
      });
  }, [allocs, search]);

  const history = useMemo(
    () =>
      allocs
        .flatMap((a) => (a.serviceRevisions ?? []).map((r, i) => ({ ...r, key: `${a._id}-${i}`, project: projectLabel(a) })))
        .sort((x, y) => new Date(y.at) - new Date(x.at)),
    [allocs],
  );

  function saved(data, text) {
    queryClient.setQueryData(['spoc-allocations-mine'], (old) =>
      old?.items ? { ...old, items: old.items.map((a) => (a._id === data.item._id ? data.item : a)) } : old,
    );
    queryClient.invalidateQueries({ queryKey: ['spoc-allocations-mine'] });
    queryClient.invalidateQueries({ queryKey: ['stage-timeline'] });
    setAdding(null);
    setRevising(null);
    setMessage(text);
  }

  return (
    <>
      <Panel
        title="Allocated services"
        sub={showSpoc ? 'Services allotted to each SPOC, with their target dates. Add services to an allocated project, or revise a service along with its date.' : "Services allotted to you on each project, with their target dates. Add services to an allocated project, or revise a service along with its date."}
        search={{ value: search, onChange: setSearch }}
      >
        {canEdit && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <button type="button" className="btn-primary" disabled={!allocs.length} onClick={() => { setMessage(''); setAdding(''); }}>
              Add services
            </button>
          </div>
        )}
        {message && <p role="status" style={{ fontSize: 13, color: 'var(--ink-muted)' }}>{message}</p>}
        <DataTable
          columns={[
            { key: 'project', label: 'Project', render: (r) => projectLabel(r.alloc) },
            ...(showSpoc ? [{ key: 'spoc', label: 'SPOC', render: (r) => [r.alloc.coordinator?.firstName, r.alloc.coordinator?.lastName].filter(Boolean).join(' ') || '—' }] : []),
            { key: 'service', label: 'Service', render: (r) => r.service ?? <span style={{ color: 'var(--ink-muted)' }}>No services yet</span> },
            { key: 'date', label: 'Revised date', render: (r) => (r.service ? fmt(r.date) : '—') },
            {
              key: 'last',
              label: 'Last change',
              render: (r) => (r.last ? `${r.last.action} ${fmt(r.last.at)}${r.last.byName ? ` · ${r.last.byName}` : ''}` : '—'),
            },
            ...(canEdit
              ? [{
                  key: 'actions',
                  label: 'Actions',
                  render: (r) => (
                    r.service ? (
                      <button type="button" className="approve-btn" onClick={() => { setMessage(''); setRevising({ alloc: r.alloc, service: r.service }); }}>
                        Revise
                      </button>
                    ) : '—'
                  ),
                }]
              : []),
          ]}
          rows={rows}
          emptyText={search.trim() ? 'No projects match your search.' : 'No allocated projects.'}
        />
      </Panel>

      <Panel title="Service revision history" sub="Every service added or revised on your allocated projects.">
        <DataTable
          columns={[
            { key: 'at', label: 'When', render: (r) => fmt(r.at) },
            { key: 'project', label: 'Project' },
            { key: 'action', label: 'Action' },
            {
              key: 'service',
              label: 'Service',
              render: (r) => (r.fromService && r.fromService !== r.toService ? `${r.fromService} → ${r.toService}` : r.toService),
            },
            {
              key: 'date',
              label: 'Target date',
              render: (r) => (r.action === 'Revised' ? `${fmt(r.fromDate)} → ${fmt(r.toDate)}` : fmt(r.toDate)),
            },
            { key: 'reason', label: 'Reason / remarks', render: (r) => r.reason || '—' },
            { key: 'byName', label: 'By', render: (r) => r.byName || '—' },
          ]}
          rows={history}
          emptyText="No services added or revised yet."
        />
      </Panel>

      {adding !== null && (
        <AddServicesModal allocs={allocs} initialId={adding || undefined} onClose={() => setAdding(null)} onSaved={saved} />
      )}
      {revising && (
        <ReviseServiceModal alloc={revising.alloc} service={revising.service} onClose={() => setRevising(null)} onSaved={saved} />
      )}
    </>
  );
}
