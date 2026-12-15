import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { bimApi } from '../../../lib/bimApi.js';
import { toast } from '../../../lib/toast.js';
import Modal from '../../Modal.jsx';
import StatusPill from '../../StatusPill.jsx';
import { BUCKET_TONE, PRIORITY_TONE, STATUS_TONE, fmtAt, fmtSize, useBimRefresh } from './bimUtil.js';
import './bimTl.css';

export const ErrorLine = ({ error }) => (error ? <div className="login-error" role="alert" style={{ display: 'block' }}>{error.message ?? String(error)}</div> : null);

export const StatusTag = ({ status }) => <StatusPill tone={STATUS_TONE[status] ?? 'neutral'}>{status || '—'}</StatusPill>;
export const PriorityTag = ({ priority }) => <StatusPill tone={PRIORITY_TONE[priority] ?? 'neutral'}>{priority || '—'}</StatusPill>;
export const BucketTag = ({ bucket }) => <StatusPill tone={BUCKET_TONE[bucket] ?? 'neutral'}>{bucket}</StatusPill>;

export function Progress({ value = 0, late = false }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="bimtl-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      <div className={`bimtl-progress${late ? ' bad' : ''}`} role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${v}%` }} /></div>
      <span className="bimtl-muted" style={{ minWidth: 32 }}>{v}%</span>
    </div>
  );
}

// Labelled control: children(id) renders the input so the label stays linked to it.
export function Field({ label, wide, hint, children }) {
  const id = useId();
  return (
    <div className="form-row" style={wide ? { gridColumn: '1 / -1' } : undefined}>
      <label className="form-label" htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <small className="bimtl-muted">{hint}</small>}
    </div>
  );
}

export function Empty({ text }) {
  return <p style={{ color: 'var(--ink-muted)', fontSize: 13.5, padding: '8px 0' }}>{text}</p>;
}

export function Dl({ items }) {
  return (
    <dl className="bimtl-grid">
      {items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
    </dl>
  );
}

// Stored BIM files: each name downloads through the authenticated route.
export function FileList({ files = [], empty = 'No files.' }) {
  if (!files.length) return <span className="bimtl-muted">{empty}</span>;
  const open = (f) => bimApi.downloadStored(f.file, f.name).catch((e) => toast.error('Download failed', { description: e.message }));
  return (
    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
      {files.map((f) => <li key={f._id ?? f.file}><button type="button" className="bimtl-linkbtn" onClick={() => open(f)}>{f.name || f.file}</button>{f.size ? <span className="bimtl-muted"> ({fmtSize(f.size)})</span> : null}</li>)}
    </ul>
  );
}

export function HistoryTable({ rows = [] }) {
  if (!rows.length) return <Empty text="No history yet." />;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="data fu-stack">
        <thead><tr><th>Date &amp; time</th><th>By</th><th>Action</th><th>Note</th></tr></thead>
        <tbody>
          {[...rows].reverse().map((h, i) => (
            <tr key={h._id ?? i}>
              <td data-label="Date & time" style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, whiteSpace: 'nowrap' }}>{fmtAt(h.at)}</td>
              <td data-label="By">{h.byName || '—'}</td>
              <td data-label="Action">{h.action}{h.toStatus ? <span className="bimtl-muted"> {h.fromStatus ? `${h.fromStatus} → ` : '→ '}{h.toStatus}</span> : null}</td>
              <td data-label="Note" style={{ whiteSpace: 'pre-wrap' }}>{h.note || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Branch / Project / Employee / Design stage / Status / Date filters (doc section 10).
export function FilterBar({ meta, projects, value, onChange, statuses }) {
  const set = (k, v) => onChange({ ...value, [k]: v });
  const sel = (key, label, options, all) => (
    <label>{label}
      <select className="filter-select" value={value[key]} onChange={(e) => set(key, e.target.value)}>
        <option value="">{all}</option>
        {options.map((o) => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>)}
      </select>
    </label>
  );
  return (
    <div className="bimtl-filters" role="search" aria-label="Dashboard filters">
      {sel('branch', 'Branch', meta.branches, 'All branches')}
      {sel('project', 'Project', projects, 'All projects')}
      {sel('employee', 'Employee', meta.people.map((p) => ({ value: p._id, label: p.name })), 'All employees')}
      {sel('stage', 'Design stage', meta.stages, 'All stages')}
      {sel('status', 'Status', statuses ?? meta.taskStatuses, 'All statuses')}
      <label>From<input type="date" className="form-input" value={value.from} onChange={(e) => set('from', e.target.value)} /></label>
      <label>To<input type="date" className="form-input" value={value.to} onChange={(e) => set('to', e.target.value)} /></label>
      <button type="button" className="approve-btn" onClick={() => onChange({ branch: '', project: '', employee: '', stage: '', status: '', from: '', to: '' })}>Clear</button>
    </div>
  );
}

// Escalate a delayed activity / unresolved coordination issue to the Technical Director / Design Management Head.
export function EscalateDialog({ meta, kind, id, label, onClose }) {
  const refresh = useBimRefresh();
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => bimApi.escalate({ kind, id, to, reason }),
    onSuccess: () => { toast.success('Escalated', { description: 'The notification and email have been sent.' }); refresh(); onClose(); },
  });
  return (
    <Modal title="Escalate" onClose={onClose}>
      <p style={{ fontSize: 13.5, marginTop: 0 }}>{label}</p>
      <Field label="Escalate to *">
        {(fid) => (
          <select id={fid} className="filter-select" style={{ width: '100%' }} value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Select Technical Director / Design Management Head</option>
            {meta.escalationTargets.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
          </select>
        )}
      </Field>
      <Field label="Reason *">{(fid) => <textarea id={fid} className="form-input" rows={4} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      <ErrorLine error={save.error} />
      <button type="button" className="btn-primary" disabled={save.isPending || !to || !reason.trim()} onClick={() => save.mutate()}>{save.isPending ? 'Escalating…' : 'Escalate'}</button>
    </Modal>
  );
}

