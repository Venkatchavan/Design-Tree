// 22 Dec 2026: helpers and hooks shared by the QS Head Dashboard and My QS Works.
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { qsWorksApi } from '../../lib/qsWorksApi.js';

const IST = 'Asia/Kolkata';
const istKey = new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' });
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}($|T00:00:00(\.000)?Z$)/;

export const todayKey = () => istKey.format(new Date());
export const addDays = (day, n) => {
  const t = new Date(`${day}T00:00:00.000Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
export const dayValue = (d) => (d ? String(d).slice(0, 10) : '');
export const istDayOf = (d) => (d ? istKey.format(new Date(d)) : '');
export const fmt = (d) => (d
  ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: DATE_ONLY.test(String(d)) ? 'UTC' : IST })
  : '—');
export const fmtAt = (d) => (d
  ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: IST })
  : '—');

export const isHttp = (link) => /^https?:\/\//i.test(String(link ?? ''));
export const roleLabel = (role) => String(role ?? '').replace(/_/g, ' ');
export const CHECK_STATUSES = ['Submitted', 'Resubmitted'];
export const isQueryOpen = (q) => q.state !== 'Closed';

export const FLOW_STEPS = [
  'Structural Design TL allocates DT-MIS project for BOQ',
  'QS Head allots works to QS engineers',
  'Engineers prepare & submit each work',
  'QS Head approves or asks to revise',
  'All works approved → returned to the Structural Design TL',
  'TL acknowledges',
];

export const HOW = {
  overview: 'Example: a Structural Design TL allocates a DT-MIS project for BOQ and it appears under "New – works to allot". Once the works are allotted and started the request moves to "Works in progress". Click a summary card to filter the list; click it again to show all.',
  requests: 'Example: open "City Mall Retrofit" from this list to see its DT-MIS details, every work with its engineer and target date, the follow-ups, queries, documents and the activity log.',
  allotment: 'Example: choose the project, untick the works it does not need (N.A.), pick an engineer and a target date on a stage row and click "Apply to stage". Each change saves at once; a target later than the BOQ required-by date is flagged.',
  checks: 'Example: an engineer submits "Compound Wall BOQ" with a self-check. Approve it, or click Revise and write what to correct (R1). When the last required work is approved, return the project to the Structural Design TL from this tab.',
  pending: 'Example: sending a work back creates a follow-up due in 3 days that closes when the engineer resubmits. Setting "Awaiting design input" creates one due in 5 days.',
  performance: 'Example: an engineer with 10 approved works that had targets, 8 of them submitted on or before target, shows 80% under "On time vs target".',
  coordination: 'Example: raise a "Missing drawings" query; the allocating Structural Design TL replies here, and closing the query clears "Awaiting design input" on the project.',
  notifications: 'Example: new BOQ requests, submitted works, engineer messages and overdue works appear here. The activity log below records who did what and when.',
};

export function filterByCard(rows, card) {
  const test = {
    new: (r) => r.status === 'New – awaiting allotment',
    inProgress: (r) => r.status === 'In Progress',
    awaitingCheck: (r) => r.counts?.awaitingCheck > 0,
    revision: (r) => r.status === 'Revision Required',
    toReturn: (r) => r.status === 'All Works Approved',
    returned: (r) => r.status === 'Returned to Structural Design',
    overdue: (r) => r.overdue,
    completed: (r) => r.status === 'Completed',
  }[card];
  return test ? rows.filter(test) : rows;
}

export function useDebounced(value, ms = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

// A list query that keeps the last rows on screen while a filter change loads.
export function useQsList(name, params = {}) {
  return useQuery({
    queryKey: ['qs-works', name, params],
    queryFn: () => qsWorksApi[name](params),
    placeholderData: (prev) => prev,
  });
}

export function useRefreshQs() {
  const queryClient = useQueryClient();
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['qs-works'] }),
    queryClient.invalidateQueries({ queryKey: ['qs-allocations'] }),
  ]);
}

// A write: stays pending until the screens have reloaded, and reloads on refusal too.
export function useQsAction(mutationFn, { onDone } = {}) {
  const refresh = useRefreshQs();
  return useMutation({
    mutationFn,
    onSuccess: async (data, vars) => {
      await refresh();
      onDone?.(data, vars);
    },
    onError: () => refresh(),
  });
}
