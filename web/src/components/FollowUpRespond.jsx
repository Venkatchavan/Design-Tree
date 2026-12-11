import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { spocApi } from '../lib/spocApi.js';

// 09 Dec 2026: the person a SPOC follow-up is assigned to answers it here.
// Shared by the follow-up panel and the "Follow-ups assigned to me" list.
const FOLLOW_UP_RESPONSES = ['Acknowledged', 'In Progress', 'Done', 'Need More Info'];

export default function FollowUpRespond({ f }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('');
  const [note, setNote] = useState('');
  const send = useMutation({
    mutationFn: () => spocApi.followUpRespond(f._id, { status, note: note.trim() || undefined }),
    onSuccess: () => {
      setStatus('');
      setNote('');
      queryClient.invalidateQueries({ queryKey: ['spoc-follow-ups'] });
      queryClient.invalidateQueries({ queryKey: ['spoc-follow-up-activity'] });
    },
  });
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (status) send.mutate(); }}
      style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}
    >
      <select className="filter-select" aria-label="Your response" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">Respond…</option>
        {FOLLOW_UP_RESPONSES.map((s) => <option key={s}>{s}</option>)}
      </select>
      <input className="form-input" aria-label="Note" placeholder="Note (optional)" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} style={{ minWidth: 120, flex: 1 }} />
      <button type="submit" className="approve-btn" disabled={!status || send.isPending}>{send.isPending ? 'Sending…' : 'Send'}</button>
      {send.error && <span className="login-error" role="alert" style={{ display: 'block', width: '100%' }}>{send.error.message}</span>}
    </form>
  );
}

// The assignee's latest answer, as a short line.
export function LastResponse({ f }) {
  const r = f.lastResponse;
  if (!r?.status) return <span style={{ color: 'var(--ink-muted)' }}>—</span>;
  return (
    <span>
      <b>{r.status}</b>
      {r.note ? ` · ${r.note}` : ''}
      <span style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-muted)' }}>
        {r.byName ? `${r.byName} · ` : ''}{r.at ? new Date(r.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
      </span>
    </span>
  );
}
