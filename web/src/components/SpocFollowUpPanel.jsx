import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { spocApi } from '../lib/spocApi.js';
import { calendarDays, today as todayIst } from '../lib/stageTimeline.js';
import Panel from './Panel.jsx';
import DataTable from './DataTable.jsx';
import StatusPill from './StatusPill.jsx';
import Modal from './Modal.jsx';

// 03 Dec 2026: the SPOC enters due dates for commitments made in meetings,
// revision follow-ups and submission follow-ups. Status against the due date is
// worked out automatically, and every change plus the automatic due / overdue
// reminders (hourly sweep on the API) are kept as a log.
const KINDS = ['Meeting commitment', 'Revision follow-up', 'Submission follow-up'];
const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

function dueState(f, today) {
  if (f.status === 'Done') return { tone: 'forest', label: `Done ${fmt(f.doneAt)}` };
  const n = calendarDays(today, day(f.dueDate));
  if (n > 0) return { tone: 'rust', label: `Overdue ${n} d` };
  if (n === 0) return { tone: 'amber', label: 'Due today' };
  if (n === -1) return { tone: 'amber', label: 'Due tomorrow' };
  return { tone: 'blueprint', label: `Due in ${-n} d` };
}

export default function SpocFollowUpPanel({ projectId, canEdit }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ['spoc-follow-ups', projectId], queryFn: () => spocApi.followUps(projectId), enabled: !!projectId, refetchInterval: 60000 });
  const blank = { kind: KINDS[0], item: '', party: '', meetingDate: '', dueDate: '' };
  const [form, setForm] = useState(blank);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState(null);
  const [filter, setFilter] = useState('');
  const today = q.data?.today ?? todayIst();
  const items = q.data?.items ?? [];
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['spoc-follow-ups', projectId] });

  const create = useMutation({
    mutationFn: () => spocApi.followUpCreate({
      project: projectId,
      kind: form.kind,
      item: form.item,
      ...(form.party.trim() ? { party: form.party.trim() } : {}),
      ...(form.kind === 'Meeting commitment' && form.meetingDate ? { meetingDate: form.meetingDate } : {}),
      dueDate: form.dueDate,
    }),
    onSuccess: () => { setForm(blank); setErr(''); refresh(); },
    onError: (e) => setErr(e.message),
  });
  const update = useMutation({
    mutationFn: ({ id, body }) => spocApi.followUpUpdate(id, body),
    onSuccess: () => { setEdit(null); refresh(); },
  });

  const shown = items.filter((f) => !filter || f.kind === filter);
  const log = items
    .flatMap((f) => (f.log ?? []).map((l, i) => ({ key: `${f._id}-${i}`, at: l.at, kind: f.kind, item: f.item, text: l.text, auto: l.auto, by: l.by?.name })))
    .filter((l) => !filter || l.kind === filter)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const open = items.filter((f) => f.status !== 'Done');
  const overdue = open.filter((f) => calendarDays(today, day(f.dueDate)) > 0).length;

  return (
    <>
      <Panel
        title="Due dates & follow-ups"
        sub={`Commitments from meetings, revision and submission follow-ups · ${open.length} open${overdue ? ` · ${overdue} overdue` : ''}`}
        actions={(
          <select className="form-input panel-search" aria-label="Follow-up type" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">All types</option>
            {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        )}
      >
        {canEdit && (
          <form onSubmit={(e) => { e.preventDefault(); if (!form.item.trim()) return setErr('Describe the commitment or follow-up.'); if (!form.dueDate) return setErr('Enter the due date.'); create.mutate(); }}>
            <div className="field-grid">
              <div className="form-row">
                <label className="form-label" htmlFor="fu-kind">Type</label>
                <select id="fu-kind" className="filter-select" style={{ width: '100%' }} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                  {KINDS.map((k) => <option key={k}>{k}</option>)}
                </select>
              </div>
              <div className="form-row">
                <label className="form-label" htmlFor="fu-party">Committed by / awaited from</label>
                <input id="fu-party" className="form-input" placeholder="Client, Architect, PMC, Structural team…" value={form.party} onChange={(e) => setForm({ ...form, party: e.target.value })} />
              </div>
              <div className="form-row" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label" htmlFor="fu-item">Commitment / follow-up</label>
                <input id="fu-item" className="form-input" maxLength={1000} placeholder="e.g. Architect to share revised basement layout" value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} />
              </div>
              {form.kind === 'Meeting commitment' && (
                <div className="form-row">
                  <label className="form-label" htmlFor="fu-meeting">Meeting date</label>
                  <input id="fu-meeting" type="date" className="form-input" value={form.meetingDate} onChange={(e) => setForm({ ...form, meetingDate: e.target.value })} />
                </div>
              )}
              <div className="form-row">
                <label className="form-label" htmlFor="fu-due">Due date</label>
                <input id="fu-due" type="date" className="form-input" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
              </div>
            </div>
            {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
            <button type="submit" className="btn-primary" disabled={create.isPending} style={{ marginTop: 8 }}>{create.isPending ? 'Saving…' : 'Add due date'}</button>
          </form>
        )}
        <div style={{ marginTop: canEdit ? 16 : 0 }}>
          <DataTable
            columns={[
              { key: 'kind', label: 'Type' },
              { key: 'item', label: 'Commitment / follow-up' },
              { key: 'party', label: 'From', render: (f) => f.party || '—' },
              { key: 'dueDate', label: 'Due date', render: (f) => fmt(f.dueDate) },
              { key: 'state', label: 'Status', render: (f) => { const s = dueState(f, today); return <StatusPill tone={s.tone}>{s.label}</StatusPill>; } },
              ...(canEdit ? [{
                key: 'act', label: '', render: (f) => (
                  <span style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="approve-btn" disabled={update.isPending} onClick={() => update.mutate({ id: f._id, body: { status: f.status === 'Done' ? 'Open' : 'Done' } })}>{f.status === 'Done' ? 'Reopen' : 'Mark done'}</button>
                    {f.status !== 'Done' && <button type="button" className="approve-btn" onClick={() => setEdit({ f, dueDate: day(f.dueDate), note: '' })}>Change date</button>}
                  </span>
                ),
              }] : []),
            ]}
            rows={shown}
            emptyText={q.isLoading ? 'Loading…' : 'No due dates recorded for this project yet.'}
          />
        </div>
      </Panel>

      <Panel title="Follow-up log" sub="Every entry, date change and completion, plus automatic due-tomorrow / due-today / overdue reminders">
        <DataTable
          columns={[
            { key: 'at', label: 'When', render: (l) => fmt(l.at) },
            { key: 'kind', label: 'Type' },
            { key: 'item', label: 'Commitment / follow-up' },
            { key: 'text', label: 'Log', render: (l) => (l.auto ? <StatusPill tone={/overdue/i.test(l.text) ? 'rust' : 'amber'}>{l.text}</StatusPill> : l.text) },
            { key: 'by', label: 'By', render: (l) => (l.auto ? 'Automatic' : l.by || '—') },
          ]}
          rows={log}
          emptyText="Nothing logged yet."
        />
      </Panel>

      {edit && (
        <Modal title="Change due date" onClose={() => setEdit(null)}>
          <form onSubmit={(e) => { e.preventDefault(); update.mutate({ id: edit.f._id, body: { dueDate: edit.dueDate, note: edit.note } }); }}>
            <p style={{ fontSize: 13 }}>{edit.f.item}</p>
            <div className="form-row">
              <label className="form-label" htmlFor="fu-new-due">New due date</label>
              <input id="fu-new-due" type="date" className="form-input" required value={edit.dueDate} onChange={(e) => setEdit({ ...edit, dueDate: e.target.value })} />
            </div>
            <div className="form-row">
              <label className="form-label" htmlFor="fu-note">Reason</label>
              <input id="fu-note" className="form-input" required maxLength={500} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
            </div>
            {update.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{update.error.message}</div>}
            <button type="submit" className="btn-primary" disabled={update.isPending}>{update.isPending ? 'Saving…' : 'Save'}</button>
          </form>
        </Modal>
      )}
    </>
  );
}
