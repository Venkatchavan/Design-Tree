import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { qaqcApi, qaqcFileUrl } from '../../lib/qaqcApi.js';
import { DUE_BUCKETS } from '../../lib/dueBuckets.js';
import DataTable from '../DataTable.jsx';
import StatusPill from '../StatusPill.jsx';
import Tabs from '../Tabs.jsx';
import { fmt, fmtAt, todayISO } from './qaqcFormat.js';
import './Qaqc.css';

// Shared pieces of the QA/QC Log work screen and the QA/QC TL dashboard.

const TONE = {
  Draft: 'violet', Submitted: 'teal', Returned: 'rust', 'Info Requested': 'amber', Forwarded: 'blueprint', Approved: 'forest',
  Completed: 'forest', 'In Progress': 'blueprint', Pending: 'amber', 'Re-inspection Required': 'rust',
  Open: 'amber', 'Under Review': 'teal', 'Action Assigned': 'violet', 'Rectification in Progress': 'blueprint', 'Awaiting Re-inspection': 'amber', Closed: 'forest',
  Allocated: 'violet', 'Under Inspection': 'forest', 'On Hold': 'amber', Cancelled: 'rust',
  Upcoming: 'teal', 'Due Today': 'amber', Overdue: 'rust',
};
export const Pill = ({ value }) => (value ? <StatusPill tone={TONE[value] ?? 'neutral'}>{value}</StatusPill> : <span>—</span>);

export const ErrorLine = ({ error }) => (error ? <div className="login-error" role="alert" style={{ display: 'block' }}>{error.message ?? String(error)}</div> : null);

export function Details({ items }) {
  return (
    <dl className="qaqc-grid">
      {items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v === undefined || v === null || v === '' ? '—' : v}</dd></div>)}
    </dl>
  );
}

// Photographs as thumbnails, reports / evidence as links.
export function Files({ photos = [], reports = [] }) {
  if (!photos.length && !reports.length) return <p className="qaqc-muted">No files uploaded.</p>;
  return (
    <>
      {photos.length > 0 && (
        <div className="qaqc-photos">
          {photos.map((p) => <a key={p} href={qaqcFileUrl(p)} target="_blank" rel="noreferrer"><img src={qaqcFileUrl(p)} alt="Site photograph" loading="lazy" /></a>)}
        </div>
      )}
      {reports.length > 0 && (
        <div className="qaqc-files">
          {reports.map((r) => <a key={r.file} href={qaqcFileUrl(r.file)} target="_blank" rel="noreferrer">{r.name || 'File'}{r.note ? ` · ${r.note}` : ''}</a>)}
        </div>
      )}
    </>
  );
}

export function HistoryTable({ rows = [] }) {
  return (
    <div className="qaqc-scroll">
      <DataTable
        emptyText="No history yet."
        rows={[...rows].reverse()}
        columns={[
          { key: 'at', label: 'Date & time', render: (h) => fmtAt(h.at) },
          { key: 'byName', label: 'By' },
          { key: 'action', label: 'Action' },
          { key: 'step', label: 'Status', render: (h) => (h.fromStatus || h.toStatus ? `${h.fromStatus ?? '—'} → ${h.toStatus ?? '—'}` : '—') },
          { key: 'note', label: 'Note', render: (h) => <span style={{ whiteSpace: 'pre-wrap' }}>{h.note || '—'}</span> },
        ]}
      />
    </div>
  );
}

// Upcoming / Due Today / Overdue / Completed. `load` returns { counts, items } for the filters in `extra`.
export function FollowUpBoard({ queryKey, load, extra = {}, meta }) {
  const queryClient = useQueryClient();
  const [view, setView] = useState('Overdue');
  const [type, setType] = useState('');
  const [dates, setDates] = useState({});
  const q = useQuery({ queryKey: [...queryKey, type, extra], queryFn: () => load({ ...extra, ...(type ? { type } : {}) }), refetchInterval: 60000 });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['qaqc'] });
  const act = useMutation({ mutationFn: ({ id, body }) => qaqcApi.followUp(id, body), onSuccess: refresh });
  const counts = q.data?.counts ?? {};
  const rows = (q.data?.items ?? []).filter((i) => i.bucket === view);
  const canAct = (i) => i.kind === 'visit' && i.type === 'Site follow-up';
  return (
    <>
      <div className="fu-filters">
        <select className="filter-select" aria-label="Follow-up type" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All follow-ups</option>
          {(meta?.followUpTypes ?? []).map((t) => <option key={t}>{t}</option>)}
        </select>
      </div>
      <Tabs label="Follow-up views" tabs={DUE_BUCKETS.map((b) => ({ key: b, label: `${b} (${counts[b] ?? 0})` }))} active={view} onChange={setView} />
      <ErrorLine error={q.error || act.error} />
      <div className="qaqc-scroll">
        <DataTable
          emptyText={q.isLoading ? 'Loading…' : `Nothing ${view === 'Completed' ? 'completed' : view.toLowerCase()}.`}
          rows={rows}
          columns={[
            { key: 'dueDate', label: 'Due', render: (i) => <span style={{ whiteSpace: 'nowrap' }}>{i.dueDate ? fmt(i.dueDate) : 'No date'}</span> },
            { key: 'type', label: 'Type' },
            { key: 'projectName', label: 'Project' },
            { key: 'title', label: 'Item', render: (i) => <>{i.ref ? <span className="qaqc-muted">{i.ref} · </span> : null}{i.title}</> },
            { key: 'employeeName', label: 'Responsible' },
            { key: 'status', label: 'Status' },
            {
              key: 'act', label: '',
              render: (i) => {
                if (!canAct(i)) return null;
                if (i.done) return <button type="button" className="approve-btn" disabled={act.isPending} onClick={() => act.mutate({ id: i.id, body: { done: false } })}>Reopen</button>;
                return (
                  <div className="qaqc-actions" style={{ margin: 0 }}>
                    <button type="button" className="approve-btn" disabled={act.isPending} onClick={() => act.mutate({ id: i.id, body: { done: true } })}>Done</button>
                    <input type="date" className="form-input" aria-label="New follow-up date" style={{ width: 138 }} min={todayISO()} value={dates[i.key] ?? ''} onChange={(e) => setDates((d) => ({ ...d, [i.key]: e.target.value }))} />
                    <button type="button" className="approve-btn" disabled={act.isPending || !dates[i.key]} onClick={() => act.mutate({ id: i.id, body: { nextFollowUpDate: dates[i.key] } })}>Reschedule</button>
                  </div>
                );
              },
            },
          ]}
        />
      </div>
    </>
  );
}
