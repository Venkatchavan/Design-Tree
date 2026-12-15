import { useId } from 'react';
import { bimEngineerApi } from '../../../lib/bimEngineerApi.js';
import { toast } from '../../../lib/toast.js';
import KpiCard from '../../KpiCard.jsx';
import StatusPill from '../../StatusPill.jsx';
import { BUCKET_TONE, PRIORITY_TONE, STATUS_TONE, fmtAt, fmtSize } from './engineerUtil.js';
import './engineer.css';

export const ErrorLine = ({ error }) => (error ? <div className="login-error" role="alert" style={{ display: 'block' }}>{error.message ?? String(error)}</div> : null);

export const StatusTag = ({ status }) => <StatusPill tone={STATUS_TONE[status] ?? 'neutral'}>{status || '—'}</StatusPill>;
export const PriorityTag = ({ priority }) => <StatusPill tone={PRIORITY_TONE[priority] ?? 'neutral'}>{priority || '—'}</StatusPill>;
export const BucketTag = ({ bucket }) => <StatusPill tone={BUCKET_TONE[bucket] ?? 'neutral'}>{bucket}</StatusPill>;

export function Progress({ value = 0, late = false }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="bimeng-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      <div className={`bimeng-progress${late ? ' bad' : ''}`} role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${v}%` }} /></div>
      <span className="bimeng-muted" style={{ minWidth: 32 }}>{v}%</span>
    </div>
  );
}

export function Field({ label, wide, hint, children }) {
  const id = useId();
  return (
    <div className="form-row" style={wide ? { gridColumn: '1 / -1' } : undefined}>
      <label className="form-label" htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <small className="bimeng-muted">{hint}</small>}
    </div>
  );
}

export const Empty = ({ text }) => <p style={{ color: 'var(--ink-muted)', fontSize: 13.5, padding: '8px 0' }}>{text}</p>;

export function Dl({ items }) {
  return (
    <dl className="bimeng-grid">
      {items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
    </dl>
  );
}

export function FileList({ files = [], empty = 'No files.' }) {
  if (!files.length) return <span className="bimeng-muted">{empty}</span>;
  const open = (f) => bimEngineerApi.downloadStored(f.file, f.name).catch((e) => toast.error('Download failed', { description: e.message }));
  return (
    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
      {files.map((f) => <li key={f._id ?? f.file}><button type="button" className="bimeng-linkbtn" onClick={() => open(f)}>{f.name || f.file}</button>{f.size ? <span className="bimeng-muted"> ({fmtSize(f.size)})</span> : null}</li>)}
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
              <td data-label="Action">{h.action}{h.toStatus ? <span className="bimeng-muted"> {h.fromStatus ? `${h.fromStatus} → ` : '→ '}{h.toStatus}</span> : null}</td>
              <td data-label="Note" style={{ whiteSpace: 'pre-wrap' }}>{h.note || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// A row of summary tiles reused by the overview and the performance screen.
export function KpiRow({ cards, onOpen }) {
  return <div className="kpi-grid cols-5">{cards.map((c) => (
    <KpiCard key={c.key} label={c.label} value={c.count ?? c.value} accent={c.accent} onClick={onOpen ? () => onOpen(c.key) : undefined} />
  ))}</div>;
}
