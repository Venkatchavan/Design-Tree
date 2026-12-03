// Shared display helpers for AttendanceDay rows (HR Sign-in / Sign-out and the
// Team Lead's Login hours). Extra hours = beyond 8h on a working day, or the
// whole session on a Sunday / published holiday; both go to TL / PTL approval.
import { useQueries } from '@tanstack/react-query';
import { holidaysApi } from './phase4bApi.js';
import { businessDate } from './workReport.js';
import StatusPill from '../components/StatusPill.jsx';

export const STANDARD_HOURS = 8;
export const LATE_CUTOFF = '09:45';

export const todayIst = () => businessDate();

export function isSundayKey(dateKey) {
  if (!dateKey) return false;
  const d = new Date(`${String(dateKey).slice(0, 10)}T12:00:00+05:30`);
  return !Number.isNaN(d.getTime()) && d.getUTCDay() === 0;
}

// Published holidays for the years covered by from..to, as a Map of
// YYYY-MM-DD -> name.
export function useHolidayNames(from, to = from) {
  const thisYear = new Date().getFullYear();
  const a = Number(String(from ?? '').slice(0, 4)) || thisYear;
  const b = Number(String(to ?? '').slice(0, 4)) || a;
  const years = [];
  for (let y = Math.min(a, b); y <= Math.max(a, b) && years.length < 5; y += 1) years.push(String(y));
  const results = useQueries({
    queries: years.map((year) => ({
      queryKey: ['attendance-holidays', year],
      queryFn: () => holidaysApi.list({ year }),
      staleTime: 10 * 60 * 1000,
    })),
  });
  const map = new Map();
  for (const q of results) {
    for (const h of q.data?.items ?? []) {
      if (h?.date) map.set(businessDate(h.date), h.name ?? 'Holiday');
    }
  }
  return map;
}

// From / To date pickers shared by the attendance tables.
export function DateRange({ from, to, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
      <div className="form-row" style={{ minWidth: 180, flex: '0 1 220px', margin: 0 }}>
        <label className="form-label">From</label>
        <input className="form-input" type="date" value={from} max={to || undefined}
          onChange={(e) => onChange({ from: e.target.value, to: to && e.target.value > to ? e.target.value : to })} />
      </div>
      <div className="form-row" style={{ minWidth: 180, flex: '0 1 220px', margin: 0 }}>
        <label className="form-label">To</label>
        <input className="form-input" type="date" value={to} min={from || undefined}
          onChange={(e) => onChange({ from: from && e.target.value < from ? e.target.value : from, to: e.target.value })} />
      </div>
    </div>
  );
}

// Query params for the attendance list: one day, or a range.
export function rangeParams(from, to) {
  if (from && to && from === to) return { date: from };
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) };
}

export function dayType(row, holidays) {
  const key = String(row?.date ?? '').slice(0, 10);
  if (holidays?.has(key)) return { off: true, label: `Holiday · ${holidays.get(key)}` };
  if (isSundayKey(key)) return { off: true, label: 'Sunday' };
  if (row?.workingDay === false) return { off: true, label: 'Holiday' };
  return { off: false, label: 'Working day' };
}

// Session hours: closed session, or "in session" for one still open today.
export function sessionHours(row) {
  if (!row?.loginAt) return null;
  const end = row.logoutAt ? new Date(row.logoutAt) : null;
  if (!end) return null;
  return Math.round(((end - new Date(row.loginAt)) / 3600000) * 10) / 10;
}

export function sessionHoursText(row) {
  if (!row?.loginAt) return 'No sign-in';
  const h = sessionHours(row);
  return h == null ? 'In session' : h;
}

function loginIstTime(row) {
  if (!row?.loginAt) return '';
  return new Date(row.loginAt).toLocaleTimeString('en-IN', { hour12: false, timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
}

// Did the day count as extra / holiday work (whether or not a reason was given)?
export function isExtraDay(row, holidays) {
  if (row?.extraHoursStatus || row?.extraHoursReason) return true;
  if (!row?.loginAt) return false;
  if (dayType(row, holidays).off) return true;
  const h = sessionHours(row);
  return h != null && h > STANDARD_HOURS;
}

// Reasons still missing for the day (late, early-out, extra / holiday work).
export function missingReasons(row, holidays) {
  const out = [];
  if (!row?.loginAt) return out;
  const off = dayType(row, holidays).off;
  if (!off && !row.lateReason && loginIstTime(row) > LATE_CUTOFF) out.push('late');
  const h = sessionHours(row);
  if (!off && h != null && h < STANDARD_HOURS && !row.earlyLogoutReason) out.push('early-out');
  if (!row.extraHoursReason?.trim() && (off || (h != null && h > STANDARD_HOURS))) out.push(off ? 'holiday work' : 'extra hours');
  return out;
}

const STATUS_LABEL = { pending: 'Pending', approved: 'Approved', declined: 'Declined' };

export function ExtraHoursCell({ row, holidays }) {
  if (!isExtraDay(row, holidays)) return '—';
  const off = dayType(row, holidays).off;
  const hours = row.extraHours ?? (off ? sessionHours(row) : Math.max(0, (sessionHours(row) ?? 0) - STANDARD_HOURS));
  return (
    <div style={{ display: 'grid', gap: 2 }}>
      <div>
        <strong>{hours == null ? '—' : `${Math.round(hours * 10) / 10} h`}</strong>
        {' '}
        <span style={{ color: 'var(--ink-muted)', fontSize: 12 }}>{off ? 'holiday work' : 'beyond 8h'}</span>
      </div>
      {row.extraHoursStatus ? (
        <div><StatusPill tone={row.extraHoursStatus === 'declined' ? 'rust' : undefined} status={STATUS_LABEL[row.extraHoursStatus]}>{STATUS_LABEL[row.extraHoursStatus]}</StatusPill></div>
      ) : (
        <div style={{ color: 'var(--rust, #b42318)', fontSize: 12 }}>{row.loginAt && !row.logoutAt ? 'Asked at sign-out' : 'No request raised'}</div>
      )}
    </div>
  );
}

export function ExtraReasonCell({ row }) {
  if (!row?.extraHoursReason && !row?.extraHoursDecisionReason) return '—';
  return (
    <div style={{ display: 'grid', gap: 2, whiteSpace: 'pre-wrap' }}>
      {row.extraHoursReason && <div>{row.extraHoursReason}</div>}
      {row.extraHoursSource && (
        <div style={{ color: 'var(--ink-muted)', fontSize: 12 }}>
          Given {row.extraHoursSource === 'work-update' ? 'on a work update' : 'at sign-out'}
        </div>
      )}
      {row.extraHoursDecisionReason && (
        <div style={{ color: 'var(--ink-muted)', fontSize: 12 }}>
          {STATUS_LABEL[row.extraHoursStatus] ?? 'Decision'}: {row.extraHoursDecisionReason}
        </div>
      )}
    </div>
  );
}
