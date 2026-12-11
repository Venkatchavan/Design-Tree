import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { attendanceApi } from '../lib/api.js';
import { DateRange, dayType, ExtraHoursCell, ExtraReasonCell, isExtraDay, rangeParams, sessionHoursText, todayIst, useHolidayNames } from '../lib/attendanceDay.jsx';
import Panel from './Panel.jsx';
import DataTable from './DataTable.jsx';
import EmptyState from './EmptyState.jsx';

function fmtTime(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

// Login hours of the people on the Team Lead's / PTL's team (the API limits the
// list to that team), with extra / Sunday / holiday work and its approval state.
export default function TeamLoginHours() {
  const [range, setRange] = useState(() => ({ from: todayIst(), to: todayIst() }));
  const q = useQuery({
    queryKey: ['team-login-hours', range.from, range.to],
    queryFn: () => attendanceApi.list(rangeParams(range.from, range.to)),
  });
  const holidays = useHolidayNames(range.from, range.to);
  // 09 Dec 2026: narrow to the days with extra / Sunday / holiday work (client side).
  const [show, setShow] = useState('all');
  const all = q.data?.items ?? [];
  const rows = show === 'extra' ? all.filter((r) => isExtraDay(r, holidays)) : all;
  return (
    <Panel title="Login hours" sub="Sign-in / sign-out, hours worked, and extra or holiday work by the employees on my team">
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <DateRange from={range.from} to={range.to} onChange={setRange} />
        <div className="form-row" style={{ minWidth: 180, margin: 0 }}>
          <label className="form-label" htmlFor="tlh-show">Show</label>
          <select id="tlh-show" className="filter-select" value={show} onChange={(e) => setShow(e.target.value)}>
            <option value="all">All sign-ins</option>
            <option value="extra">Extra or holiday work only</option>
          </select>
        </div>
      </div>
      {range.from && range.from === range.to && (
        <div style={{ fontSize: 12, color: 'var(--ink-muted)', margin: '-4px 0 12px' }}>{dayType({ date: range.from }, holidays).label}</div>
      )}
      {q.isLoading ? (
        <EmptyState text="Loading…" />
      ) : q.isError ? (
        <div className="login-error" role="alert" style={{ display: 'block' }}>{q.error.message}</div>
      ) : (
        <DataTable
          columns={[
            { key: 'employee', label: 'Employee', render: (r) => (r.employee ? [r.employee.firstName, r.employee.lastName].filter(Boolean).join(' ') || '—' : '—') },
            { key: 'date', label: 'Date', render: (r) => r.date ?? '—' },
            { key: 'workingDay', label: 'Day', render: (r) => dayType(r, holidays).label },
            { key: 'loginAt', label: 'Sign-in', render: (r) => fmtTime(r.loginAt) },
            { key: 'logoutAt', label: 'Sign-out', render: (r) => fmtTime(r.logoutAt) },
            { key: 'duration', label: 'Hours', render: (r) => sessionHoursText(r) },
            { key: 'lateReason', label: 'Late reason', render: (r) => r.lateReason ?? '—' },
            { key: 'earlyLogoutReason', label: 'Early-out reason', render: (r) => r.earlyLogoutReason ?? '—' },
            { key: 'extraHours', label: 'Extra / holiday work', render: (r) => <ExtraHoursCell row={r} holidays={holidays} /> },
            { key: 'extraHoursReason', label: 'Extra-hours reason', render: (r) => <ExtraReasonCell row={r} /> },
          ]}
          rows={rows}
          emptyText={show === 'extra' ? 'No extra or holiday work for my team on these dates.' : 'No sign-ins recorded for my team on these dates.'}
        />
      )}
    </Panel>
  );
}
