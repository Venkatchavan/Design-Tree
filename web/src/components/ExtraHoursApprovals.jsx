import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { attendanceApi } from '../lib/api.js';
import Panel from './Panel.jsx';
import DataTable from './DataTable.jsx';

const empName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ') || e?.empId || 'Not recorded';
const dateText = (d) => String(d ?? '').slice(0, 10) || '—';

// Extra hours (beyond 8h of login) and Sunday / holiday work logged at sign-out by
// people in the caller's reporting chain, team or project. The TL / PTL (or mapped
// director) approves or declines; BOTH need a reason, which is recorded with the
// decision. Renders nothing when the caller has nobody to approve for.
export default function ExtraHoursApprovals() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(null); // { id, status }
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  // 09 Dec 2026: optional From / To dates (empty = latest requests) and a status filter.
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState('');
  const q = useQuery({
    queryKey: ['extra-hours', from, to, status],
    queryFn: () => attendanceApi.extraHours({ from: from || undefined, to: to || undefined, status: status || undefined }),
    refetchInterval: 30000,
    placeholderData: keepPreviousData,
  });
  const decide = useMutation({
    mutationFn: ({ id, ...body }) => attendanceApi.decideExtraHours(id, body),
    onSuccess: () => { setOpen(null); setReason(''); setErr(''); queryClient.invalidateQueries({ queryKey: ['extra-hours'] }); },
    onError: (e) => setErr(e.message),
  });
  const items = q.data?.items ?? [];
  // View-only roles (e.g. Founding Director) see the requests but cannot decide.
  const canDecide = q.data?.canDecide !== false;
  // Hidden only when the caller has nobody to approve for; filters never hide the panel.
  if (q.isLoading || q.isError || q.data?.inScope === false) return null;
  const pending = items.filter((i) => i.extraHoursStatus === 'pending');

  function submit() {
    if (!reason.trim()) { setErr(`A reason is required to ${open.status === 'approved' ? 'approve' : 'decline'} extra hours.`); return; }
    setErr('');
    decide.mutate({ id: open.id, status: open.status, reason: reason.trim() });
  }
  function start(row, status) { setOpen({ id: row._id, status }); setReason(''); setErr(''); }

  return (
    <Panel title="Extra hours approvals" sub={`${pending.length} awaiting a decision${canDecide ? '' : ' (view only)'} · extra hours beyond 8 hours (sign-out or work update), and Sunday / holiday work`}
      actions={(
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input type="date" className="form-input" aria-label="From date" style={{ maxWidth: 160 }} value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          <span className="page-sub">to</span>
          <input type="date" className="form-input" aria-label="To date" style={{ maxWidth: 160 }} value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          <select className="filter-select" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="declined">Declined</option>
          </select>
        </div>
      )}>
      <DataTable rows={items} emptyText="No extra-hours requests for these dates." columns={[
        { key: 'date', label: 'Date', render: (r) => dateText(r.date) },
        { key: 'who', label: 'Employee', render: (r) => <>{empName(r.employee)}{r.employee?.designation ? <span style={{ color: 'var(--ink-muted)' }}> · {r.employee.designation}</span> : null}</> },
        { key: 'hours', label: 'Extra hours', render: (r) => <>{r.extraHours != null ? `${r.extraHours} h` : '—'}{r.workingDay === false && <span className="load-badge" style={{ marginLeft: 6 }}>Sunday / holiday</span>}</> },
        { key: 'why', label: 'Reason given', render: (r) => r.extraHoursReason || '—' },
        { key: 'source', label: 'From', render: (r) => (r.extraHoursSource === 'work-update' ? 'Work update' : 'Sign-out') },
        {
          key: 'status', label: 'Decision', render: (r) => {
            if (r.extraHoursStatus === 'pending') {
              if (!canDecide) return <span style={{ color: 'var(--ink-muted)' }}>Awaiting decision · view only</span>;
              if (open?.id === r._id) {
                return (
                  <div style={{ minWidth: 240 }}>
                    <textarea
                      className="form-input"
                      aria-label={open.status === 'approved' ? 'Reason for approving' : 'Reason for declining'}
                      placeholder={open.status === 'approved' ? 'Reason for approving *' : 'Reason for declining *'}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
                    <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                      <button type="button" className="btn-primary" disabled={decide.isPending} onClick={submit}>
                        {open.status === 'approved' ? 'Confirm approve' : 'Confirm decline'}
                      </button>
                      <button type="button" className="approve-btn" onClick={() => setOpen(null)}>Cancel</button>
                    </div>
                  </div>
                );
              }
              return (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="approve-btn" onClick={() => start(r, 'approved')}>Approve</button>
                  <button type="button" className="approve-btn" onClick={() => start(r, 'declined')}>Decline</button>
                </div>
              );
            }
            return <>{r.extraHoursStatus === 'approved' ? 'Approved' : 'Declined'}{r.extraHoursDecisionReason ? ` — ${r.extraHoursDecisionReason}` : ''}</>;
          },
        },
      ]} />
    </Panel>
  );
}
