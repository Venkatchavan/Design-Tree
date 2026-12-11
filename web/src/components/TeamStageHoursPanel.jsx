import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { request, toQuery } from '../lib/api.js';
import Panel from './Panel.jsx';
import DataTable from './DataTable.jsx';
import EmptyState from './EmptyState.jsx';

const empName = (e) => [e?.firstName, e?.lastName].filter(Boolean).join(' ') || e?.empId || 'Not recorded';
const projName = (p) => [p?.jobNumber || p?.code, p?.name].filter(Boolean).join(' · ') || 'Project';
const hrs = (v) => `${Math.round(Number(v ?? 0) * 10) / 10} h`;
const ymd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
function monthStart() {
  const now = new Date();
  return ymd(new Date(now.getFullYear(), now.getMonth(), 1));
}

// 13 Nov 2026: TL and above see the man-hours spent on each project stage and
// the login hours (sign-in → sign-out) of the people in their scope.
// 08 Dec 2026: one panel (client: club both and keep it simple).
// 09 Dec 2026: compact columns, extra hours, other-project hours in man-hours.
export default function TeamStageHoursPanel({ project, onOpenExtraHours }) {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(ymd(new Date()));
  const q = useQuery({
    queryKey: ['team-stage-hours', from, to, project ?? ''],
    queryFn: () => request(`/api/reports/team-stage-hours${toQuery({ from: from || undefined, to: to || undefined, project: project || undefined })}`),
    refetchInterval: 30000,
  });
  const stages = q.data?.stages ?? [];
  const people = q.data?.people ?? [];
  const totalMan = stages.reduce((s, r) => s + Number(r.hours ?? 0), 0);
  const totalLogin = people.reduce((s, r) => s + Number(r.loginHours ?? 0), 0);
  const totalExtra = people.reduce((s, r) => s + Number(r.extraHours ?? 0), 0);
  const muted = { color: 'var(--ink-muted)', fontSize: 12 };
  const periodLabel = from && to ? `${from} to ${to}` : 'All dates';
  return (
    <Panel
      title="Man-hours & login hours"
      sub={`${periodLabel} · ${hrs(totalMan)} man-hours · ${hrs(totalLogin)} login hours · ${hrs(totalExtra)} extra hours`}
      actions={(
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input id="tsh-from" type="date" className="form-input" aria-label="From" style={{ maxWidth: 160 }} value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); if (to && e.target.value > to) setTo(e.target.value); }} />
          <span className="page-sub">to</span>
          <input id="tsh-to" type="date" className="form-input" aria-label="To" style={{ maxWidth: 160 }} value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); if (from && e.target.value < from) setFrom(e.target.value); }} />
        </div>
      )}
    >
      {q.isLoading ? <EmptyState text="Loading hours…" /> : q.isError ? (
        <div className="login-error" role="alert" style={{ display: 'block' }}>{q.error.message}</div>
      ) : (
        <>
          <p style={{ ...muted, margin: '0 0 10px' }}>
            Man-hours = hours in your team's work updates (pending + approved, incl. other-project hours). Login hours = sign-in to sign-out; days without a sign-out are not counted. Extra hours = extra / Sunday hours requested at sign-out or in a work update.
            {onOpenExtraHours && (
              <> <button type="button" style={{ background: 'none', border: 0, padding: 0, color: 'var(--accent, inherit)', cursor: 'pointer', textDecoration: 'underline', font: 'inherit' }} onClick={onOpenExtraHours}>Review extra hours →</button></>
            )}
          </p>
          <DataTable
            rows={people}
            emptyText="No sign-in or work hours in this period."
            columns={[
              { key: 'name', label: 'Employee', render: (r) => (
                <>
                  {empName(r.employee)}
                  {r.employee?.designation ? <div style={muted}>{r.employee.designation}</div> : null}
                </>
              ) },
              { key: 'days', label: 'Days', render: (r) => `${r.days ?? 0}${r.noSignOutDays ? ` · ${r.noSignOutDays} no sign-out` : ''}` },
              { key: 'loginHours', label: 'Login h', render: (r) => hrs(r.loginHours) },
              { key: 'manHours', label: 'Man-hours', render: (r) => hrs(r.manHours) },
              { key: 'extraHours', label: 'Extra h', render: (r) => (
                <>
                  {hrs(r.extraHours)}
                  {r.extraPending > 0 && <span className="load-badge" style={{ marginLeft: 6 }}>{r.extraPending} pending</span>}
                </>
              ) },
            ]}
          />
          {stages.length > 0 && (
            <details style={{ marginTop: 16 }}>
              <summary className="section-label" style={{ cursor: 'pointer' }}>By project stage</summary>
              <DataTable
                rows={stages}
                columns={[
                  { key: 'project', label: 'Project', render: (r) => projName(r.project) },
                  { key: 'stage', label: 'Stage' },
                  { key: 'hours', label: 'Man-hours', render: (r) => hrs(r.hours) },
                ]}
              />
            </details>
          )}
        </>
      )}
    </Panel>
  );
}
