import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { qsHeadApi } from '../../lib/qsHeadApi.js';
import { DUE_BUCKETS } from '../../lib/dueBuckets.js';
import StatusPill from '../StatusPill.jsx';
import { BUCKET_TONE, STATUS_TONE, fmt, statusLabel } from './qsUtil.js';
import ErrorLine from './ErrorLine.jsx';

// Pending & Follow-ups: eight pending lists plus the follow-up log with due buckets.
export default function QsPendingPanel({ filters, onOpen }) {
  const q = useQuery({ queryKey: ['qs-head', 'pending', filters], queryFn: () => qsHeadApi.pending(filters), refetchInterval: 60000 });
  const [open, setOpen] = useState('overdueSubmissions');
  const [bucket, setBucket] = useState('');
  if (q.isLoading) return <p role="status">Loading…</p>;
  if (q.isError) return <ErrorLine error={q.error} />;
  const d = q.data;
  const section = d.sections.find((s) => s.key === open) ?? d.sections[0];
  const fus = d.followUps.filter((f) => !bucket || f.bucket === bucket);
  return (
    <div className="qsh-lane">
      <div className="qsh-cards" role="group" aria-label="Pending sections">
        {d.sections.map((s) => (
          <button key={s.key} type="button" className={`kpi-card clickable${open === s.key ? ' active' : ''}`} style={{ textAlign: 'left', font: 'inherit', cursor: 'pointer' }} aria-pressed={open === s.key} onClick={() => setOpen(s.key)}>
            <div className="kpi-label">{s.label}</div>
            <div className="kpi-value plain">{s.count}</div>
          </button>
        ))}
      </div>
      <div>
        <h4 style={{ margin: '0 0 6px' }}>{section.label}</h4>
        {section.items.length ? (
          <div className="qsh-scroll">
            <table className="data fu-stack">
              <thead><tr><th>Project</th><th>Branch</th><th>Stage</th><th>Team Lead</th><th>Engineers</th><th>Target date</th><th>Status</th></tr></thead>
              <tbody>
                {section.items.map((r) => (
                  <tr key={r._id} className="row-click" onClick={() => onOpen(r._id)}>
                    <td data-label="Project">{r.project.name}<div className="qsh-sub">{r.number}</div></td>
                    <td data-label="Branch">{r.branch || '-'}</td><td data-label="Stage">{r.stage}</td>
                    <td data-label="Team Lead">{r.teamLead?.name || 'Not allocated'}</td>
                    <td data-label="Engineers">{r.engineers.map((e) => e.name).join(', ') || '-'}</td>
                    <td data-label="Target date" className="qsh-num">{fmt(r.targetSubmissionDate)}</td>
                    <td data-label="Status"><StatusPill tone={STATUS_TONE[r.status]}>{statusLabel(r.status)}</StatusPill></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="qsh-muted">Nothing here.</p>}
      </div>
      <div>
        <div className="qsh-row" style={{ justifyContent: 'space-between' }}>
          <h4 style={{ margin: 0 }}>Follow-up log</h4>
          <select className="filter-select" aria-label="Follow-up bucket" value={bucket} onChange={(e) => setBucket(e.target.value)}>
            <option value="">All ({d.followUps.length})</option>
            {DUE_BUCKETS.map((b) => <option key={b} value={b}>{b} ({d.buckets[b]})</option>)}
          </select>
        </div>
        {fus.length ? (
          <div className="qsh-scroll">
            <table className="data fu-stack">
              <thead><tr><th>Project</th><th>Due</th><th>Revised deadline</th><th>Remarks</th><th>Action taken</th><th>Owner</th><th>Status</th></tr></thead>
              <tbody>
                {fus.map((f) => (
                  <tr key={f._id} className="row-click" onClick={() => onOpen(f.allocation, 'followups')}>
                    <td data-label="Project">{f.project}<div className="qsh-sub">{f.number} · {f.stage}</div></td>
                    <td data-label="Due" className="qsh-num">{fmt(f.due)}</td>
                    <td data-label="Revised deadline" className="qsh-num">{fmt(f.revisedDue)}</td>
                    <td data-label="Remarks">{f.remarks}{f.auto ? <span className="qsh-sub"> · Auto</span> : null}</td>
                    <td data-label="Action taken">{f.actionTaken || '-'}</td>
                    <td data-label="Owner">{f.ownerName || f.teamLead || '-'}</td>
                    <td data-label="Status"><StatusPill tone={BUCKET_TONE[f.bucket]}>{f.bucket}</StatusPill></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="qsh-muted">No follow-ups.</p>}
      </div>
    </div>
  );
}
