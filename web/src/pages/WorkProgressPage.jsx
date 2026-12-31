import { workAllocations } from '../lib/workAllocations.js';
import EntryDocuments from '../components/EntryDocuments.jsx';
import { addHours, businessDate, hoursText, workReportApi } from '../lib/workReport.js';
import WorkReportStatus from '../components/work/WorkReportStatus.jsx';
import WorkProgressLog from '../components/work/WorkProgressLog.jsx';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { attendanceApi, bootstrapApi, teamsApi } from '../lib/api.js';
import { holidaysApi } from '../lib/phase4bApi.js';
import ExtraHoursApprovals from '../components/ExtraHoursApprovals.jsx';
import Panel from '../components/Panel.jsx';
import Tabs from '../components/Tabs.jsx';
import DataTable from '../components/DataTable.jsx';
import StatusPill, { statusTone } from '../components/StatusPill.jsx';
import EmptyState from '../components/EmptyState.jsx';
import KpiDropGrid from '../components/KpiDropGrid.jsx';
import { departmentLabel } from '../lib/services.js';

function toneFor(status) {
  const s = String(status ?? '').toLowerCase().replace(/[\s_]+/g, '');
  if (s === 'open') return 'amber';
  if (s === 'submitted') return 'teal';
  if (s === 'logged') return 'forest';
  return statusTone(status);
}
function wuDisplay(e) {
  return e?.wuNo ?? e?.refNo ?? e?.key ?? '—';
}
function empName(e) {
  if (!e) return '—';
  if (typeof e === 'string') return e;
  return [e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || '—';
}
function empKey(e) {
  const emp = e?.employee;
  if (!emp) return `row-${e?._id ?? Math.random()}`;
  if (typeof emp === 'object') return String(emp._id ?? emp.id ?? empName(emp));
  return String(emp);
}
function deptOf(e) {
  const emp = e?.employee;
  if (emp && typeof emp === 'object') return departmentLabel(emp.department ?? emp.service) ?? '—';
  return departmentLabel(e?.department) ?? '—';
}
function projLabel(p) {
  if (!p) return '—';
  if (typeof p === 'string') return p;
  return p.name ?? p.code ?? '—';
}
function projKey(p) {
  if (!p) return '—';
  if (typeof p === 'string') return p;
  return String(p._id ?? p.id ?? p.name ?? '—');
}
function todayISO() {
  return businessDate();
}
function workText(e) {
  return e?.notes ?? e?.taskActivity ?? e?.deliverable ?? e?.drawing ?? '—';
}
function fmtDayLong(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 10);
  const wd = d.toLocaleString('en-GB', { weekday: 'short', timeZone: 'Asia/Kolkata' });
  const day = String(Number(businessDate(d).slice(8,10))).padStart(2, '0');
  const mon = d.toLocaleString('en-GB', { month: 'short', timeZone: 'Asia/Kolkata' });
  return `${wd}, ${day}-${mon}-${String(Number(businessDate(d).slice(0,4))).slice(2)}`;
}
function fmtShortHoliday(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 10);
  const day = String(Number(businessDate(d).slice(8,10))).padStart(2, '0');
  const mon = d.toLocaleString('en-GB', { month: 'short', timeZone: 'Asia/Kolkata' });
  return `${day}-${mon}-${String(Number(businessDate(d).slice(0,4))).slice(2)}`;
}
function fmtTimeIST(v) {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
}
// Summary-card dropdowns: each takes ready-made lines of text.
function dropCard(key, label, accent, value, lines) {
  return { key, label, accent, value, empty: 'Nothing to show', rows: lines?.map((what, i) => ({ key: i, what })) };
}
function peopleRows(ids, entries, signInRows) {
  const names = new Map([
    ...signInRows.map((r) => [String(r.employee._id ?? r.employee.id ?? r.employee), empName(r.employee)]),
    ...entries.map((e) => [empKey(e), empName(e.employee)]),
  ]);
  return [...ids].map((id) => names.get(id) ?? '—');
}
function hourRows(entries, hoursByEmp) {
  const names = new Map(entries.map((e) => [empKey(e), empName(e.employee)]));
  return [...hoursByEmp].map(([id, hours]) => `${names.get(id) ?? '—'} · ${hoursText(hours)}`);
}
function useBootstrapProp(prop) {
  const q = useQuery({ queryKey: ['bootstrap'], queryFn: bootstrapApi, enabled: !prop });
  return prop ?? q.data ?? null;
}

export default function WorkProgressPage({ bootstrap: bootstrapProp }) {
  const bootstrap = useBootstrapProp(bootstrapProp);
  const isDirector = new Set(['founding_director', 'working_director', 'executive_director']).has(bootstrap?.role?.key ?? '');
  // Assoc Technical Director + PTL (team_lead): organisation-wide today view (spec layout).
  const isAssocTD = ['assoc_technical_director', 'team_lead'].includes(bootstrap?.role?.key ?? '');
  const [date, setDate] = useState(todayISO());
  const [tab, setTab] = useState('wise');
  const [fDept, setFDept] = useState('');

  const entriesQ = useQuery({
    queryKey: ['work-entries-day', date],
    queryFn: () => workReportApi.list({ from: date, to: date }),
    refetchInterval: 10000,
  });
  const entries = useMemo(() => entriesQ.data?.items ?? [], [entriesQ.data]);

  const teamsQ = useQuery({ queryKey: ['teams'], queryFn: teamsApi.list });
  const teams = useMemo(() => {
    const d = teamsQ.data;
    if (!d) return [];
    if (Array.isArray(d)) return d;
    return d.items ?? d.teams ?? [];
  }, [teamsQ.data]);

  // TL / ATD view: only the saved reporting team counts toward "Not logged in",
  // never the whole company. Same directory as My Team (self excluded, Exited out).
  const teamQ = useQuery({ queryKey: ['reporting-directory-progress'], queryFn: () => teamsApi.directory(false, ''), enabled: isAssocTD, retry: false });
  const teamEmployees = useMemo(
    () => (teamQ.data?.employees ?? []).filter((e) => String(e.status ?? 'Active') !== 'Exited'),
    [teamQ.data],
  );
  // Sign-ins for the selected day. The API scopes a TL / PTL / ATD to their own team.
  const isLead = isAssocTD;
  const signInsQ = useQuery({
    queryKey: ['work-progress-signins', date],
    queryFn: () => attendanceApi.list({ date }),
    enabled: isLead,
    refetchInterval: 10000,
    retry: false,
  });
  const signIns = useMemo(
    () => (signInsQ.data?.items ?? []).filter((d) => d.loginAt && d.employee),
    [signInsQ.data],
  );
  const hoursByEmp = useMemo(() => {
    const m = new Map();
    for (const e of entries) m.set(empKey(e), addHours(m.get(empKey(e)) ?? 0, e.hours));
    return m;
  }, [entries]);
  const signInRows = useMemo(
    () => signIns.map((d) => {
      const id = String(d.employee._id ?? d.employee.id ?? d.employee);
      return {
        key: String(d._id ?? id),
        employee: d.employee,
        loginAt: d.loginAt,
        logoutAt: d.logoutAt,
        logged: hoursByEmp.get(id) ?? 0,
      };
    }).sort((a, b) => new Date(a.loginAt) - new Date(b.loginAt)),
    [signIns, hoursByEmp],
  );
  // 27 Nov 2026: "Not logged in" — people of my team who have not signed in on
  // the selected date (team size minus today's sign-ins), for TL / PTL / ATD.
  const notLoggedIn = useMemo(() => {
    const signedIn = new Set(signInRows.map((r) => String(r.employee._id ?? r.employee.id ?? r.employee)));
    return teamEmployees.filter((e) => !signedIn.has(String(e._id ?? e.id ?? '')));
  }, [signInRows, teamEmployees]);
  const notLoggedInCount = notLoggedIn.length;

  const totalHours = entries.reduce((s, e) => addHours(s,e.hours), 0);
  const empIds = useMemo(() => {
    const s = new Set(entries.map(empKey));
    for (const r of signInRows) s.add(String(r.employee._id ?? r.employee.id ?? r.employee));
    return s;
  }, [entries, signInRows]);
  const departments = useMemo(() => {
    const s = new Set();
    for (const e of entries) s.add(deptOf(e));
    return [...s].filter((d) => d && d !== '—');
  }, [entries]);

  const byDept = useMemo(() => {
    const m = new Map();
    for (const e of entries) {
      const d = deptOf(e);
      const cur = m.get(d) ?? { department: d, count: 0, hours: 0 };
      cur.count += 1;
      cur.hours = addHours(cur.hours,e.hours);
      m.set(d, cur);
    }
    return [...m.values()];
  }, [entries]);

  const byProjectStage = useMemo(() => {
    const m = new Map();
    for (const e of entries.flatMap(workAllocations)) {
      const k = `${projKey(e.project)}|||${e.stage ?? 'Not recorded'}`;
      const cur = m.get(k) ?? {
        key: k,
        project: projLabel(e.project),
        stage: e.stage ?? 'Not recorded',
        count: 0,
        hours: 0,
      };
      cur.count += 1;
      cur.hours = addHours(cur.hours,e.hours);
      m.set(k, cur);
    }
    return [...m.values()];
  }, [entries]);

  const extraDays = useMemo(() => {
    const m = new Map();
    for (const e of entries) {
      const k = `${empKey(e)}|||${(e.workDate ?? businessDate(e.date))}`;
      const cur = m.get(k) ?? {
        key: k,
        employee: empName(e.employee),
        department: deptOf(e),
        date: (e.workDate ?? businessDate(e.date)) || '—',
        hours: 0,
        notes: [],
        byProject: new Map(),
      };
      cur.hours = addHours(cur.hours,e.hours);
      if (e.notes) cur.notes.push(e.notes);
      for (const allocation of workAllocations(e)) {
        const pk = projKey(allocation.project);
        const ph = cur.byProject.get(pk) ?? { label: projLabel(allocation.project), hours: 0 };
        ph.hours = addHours(ph.hours,allocation.hours);
        cur.byProject.set(pk, ph);
      }
      m.set(k, cur);
    }
    return [...m.values()]
      .filter((d) => d.hours > 8)
      .map((d) => ({
        ...d,
        project: [...d.byProject.values()].sort((a, b) => b.hours - a.hours)[0]?.label ?? '—',
      }));
  }, [entries]);

  const sundayEntries = useMemo(
    () => entries.filter((e) => e.date && new Date(`${e.workDate}T12:00:00Z`).getUTCDay() === 0),
    [entries],
  );

  const year = String(date).slice(0, 4);
  const directorYearQ = useQuery({
    queryKey: ['work-entries-year', year, date],
    queryFn: () => workReportApi.list({ from: `${year}-01-01`, to: date }),
    enabled: isDirector,
    refetchInterval: 10000,
  });
  const directorSundayRows = (directorYearQ.data?.items ?? []).filter(
    (e) => e.date && new Date(`${e.workDate}T12:00:00Z`).getUTCDay() === 0,
  );

  const deptOptions = useMemo(() => {
    const s = new Set();
    for (const e of entries) {
      const d = deptOf(e);
      if (d && d !== '—') s.add(d);
    }
    return [...s].sort();
  }, [entries]);
  const wiseFiltered = useMemo(
    () => entries.flatMap(workAllocations).filter((e) => !fDept || deptOf(e) === fDept),
    [entries, fDept],
  );

  const assocRows = useMemo(() => wiseFiltered.map((e) => ({
    ...e,
    _role: e.employee?.designation ?? '—',
    _status: e.hours != null && Number(e.hours) > 0 ? 'Logged' : 'Pending',
  })), [wiseFiltered]);

  const loggedEmpNames = useMemo(() => {
    const s = new Set();
    for (const e of entries) s.add(empName(e.employee).toLowerCase());
    return s;
  }, [entries]);

  const noEntryToday = useMemo(() => {
    const out = [];
    for (const t of teams) {
      for (const m of t.members ?? []) {
        const emp = typeof m.employee === 'object' && m.employee ? m.employee : null;
        const name = emp ? empName(emp) : String(m.employee ?? '—');
        if (!loggedEmpNames.has(String(name).toLowerCase())) {
          out.push({ team: t.name ?? '—', member: name });
          if (out.length >= 50) return out;
        }
      }
    }
    return out;
  }, [teams, loggedEmpNames]);

  if (isAssocTD) {
    return (
      <>
        <WorkReportStatus query={entriesQ} /><div className="page-head">
          <div className="page-title">Work Progress</div>
          <div className="page-sub">Saved activity for the selected IST date across your authorized employee scope</div>
        </div>
        <div className="form-row" style={{ maxWidth: 240 }}>
          <label className="form-label">Date</label>
          <input aria-label="Work progress date" type="date" className="form-input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <KpiDropGrid cards={[
          dropCard('hours', `Total hours logged (${date}, IST)`, 'blueprint', entriesQ.isLoading || entriesQ.isError ? '—' : hoursText(totalHours), entriesQ.isLoading || entriesQ.isError ? undefined : hourRows(entries, hoursByEmp)),
          dropCard('logged', 'Employees logged in', 'forest', entriesQ.isLoading || signInsQ.isLoading ? '…' : empIds.size, entriesQ.isLoading || signInsQ.isLoading ? undefined : peopleRows(empIds, entries, signInRows)),
          dropCard('out', 'Not logged in', 'rust', teamQ.isLoading || signInsQ.isLoading ? '…' : teamQ.isError || signInsQ.isError ? '—' : notLoggedInCount,
            teamQ.isLoading || signInsQ.isLoading || teamQ.isError || signInsQ.isError ? undefined : notLoggedIn.map(empName)),
        ]} />
        {isLead && (
          <Panel title={`Logged in - ${date} (IST)`} sub="Team members who have signed in on this date">
            {signInsQ.isLoading ? (
              <EmptyState text="Loading…" />
            ) : signInsQ.isError ? (
              <div className="login-error" role="alert" style={{ display: 'block' }}>{signInsQ.error.message}</div>
            ) : (
              <DataTable
                columns={[
                  { key: 'employee', label: 'Employee', render: (r) => empName(r.employee) },
                  { key: 'role', label: 'Role', render: (r) => r.employee.designation ?? '—' },
                  { key: 'department', label: 'Department', render: (r) => departmentLabel(r.employee.department) ?? '—' },
                  { key: 'loginAt', label: 'Signed in', render: (r) => fmtTimeIST(r.loginAt) },
                  { key: 'logoutAt', label: 'Signed out', render: (r) => (r.logoutAt ? fmtTimeIST(r.logoutAt) : 'Still in') },
                  { key: 'logged', label: 'Work logged', render: (r) => (r.logged > 0 ? hoursText(r.logged) : 'Not yet') },
                ]}
                rows={signInRows}
                emptyText="No one in your team has signed in on this date."
              />
            )}
          </Panel>
        )}
        <Panel title={`Activity by department - ${date} (IST)`} sub="Admin and HR entries are administrative work, not billable project hours">
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
            <select className="filter-select" value={fDept} onChange={(e) => setFDept(e.target.value)}>
              <option value="">All departments</option>
              {deptOptions.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          {entriesQ.isLoading ? (
            <EmptyState text="Loading…" />
          ) : entriesQ.isError ? (
            <div className="login-error" role="alert" style={{ display: 'block' }}>
              {entriesQ.error.message}
            </div>
          ) : (
            <DataTable
              columns={[
                { key: 'employee', label: 'Employee', render: (e) => empName(e.employee) },
                { key: 'role', label: 'Role', render: (e) => e._role },
                { key: 'department', label: 'Department', render: (e) => deptOf(e) },
                { key: 'source', label: 'Source' },
                { key: 'service', label: 'Service' },
                  { key: 'work', label: 'Saved work', render: (e) => <details><summary>{workText(e)}</summary><EntryDocuments entry={e} spoc={e.source === 'SpocEntry'} readOnly /></details> },
                { key: 'hours', label: 'Hours', render: (e) => (e.hours == null ? '—' : Number(e.hours)) },
                { key: 'status', label: 'Status', render: (e) => <StatusPill tone={toneFor(e._status)}>{e._status}</StatusPill> },
              ]}
              rows={assocRows}
              emptyText="No work logged for this date."
            />
          )}
        </Panel>
      </>
    );
  }

  return (
    <>
      <WorkReportStatus query={entriesQ} /><div className="page-head">
        <div className="page-title">Work progress</div>
        <div className="page-sub">Day-wise logged work from work entries and SPOC daily work (IST).</div>
      </div>
      <div className="form-row" style={{ maxWidth: 240 }}>
        <label className="form-label">Date</label>
        <input aria-label="Work progress date" type="date" className="form-input" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>

      <div className="kpi-grid">
        <KpiDropGrid inline cards={[
          dropCard('hours', 'Total hours', 'blueprint', entriesQ.isLoading || entriesQ.isError ? '—' : hoursText(totalHours), entriesQ.isLoading || entriesQ.isError ? undefined : hourRows(entries, hoursByEmp)),
          dropCard('logged', 'Employees logged in', 'forest', empIds.size, peopleRows(empIds, entries, signInRows)),
          dropCard('departments', 'Departments covered', 'amber', departments.length, departments),
          dropCard('missing', `No entry on ${date}`, 'rust', noEntryToday.length, noEntryToday.map((r) => `${r.member} · ${r.team}`)),
        ]} />
      </div>

      <Tabs
        tabs={[
          { key: 'wise', label: 'Department / Project / Stage-wise' },
          { key: 'extra', label: 'Extra Hours' },
          { key: 'sunday', label: 'Sunday Work' },
          { key: 'holiday', label: 'Other Holiday Work' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'wise' && (
        isDirector ? (
          <WorkProgressLog entries={entries} date={date} loading={entriesQ.isLoading} error={entriesQ.isError ? entriesQ.error : null} />
        ) : (
        <>
          <Panel title={`By department — ${date}`}>
            {entriesQ.isLoading ? (
              <EmptyState text="Loading…" />
            ) : entriesQ.isError ? (
              <div className="login-error" role="alert" style={{ display: 'block' }}>
                {entriesQ.error.message}
              </div>
            ) : (
              <DataTable
                columns={[
                  { key: 'department', label: 'Department' },
                  { key: 'count', label: 'Saved work' },
                  { key: 'hours', label: 'Hours', render: (r) => Number(r.hours) },
                  {
                    key: 'status',
                    label: 'Status (derived)',
                    render: (r) => (
                      <StatusPill tone={toneFor(r.hours > 0 ? 'Logged' : 'Pending')}>
                        {r.hours > 0 ? `Logged (${r.count})` : 'No entry'}
                      </StatusPill>
                    ),
                  },
                ]}
                rows={byDept}
                emptyText="No work logged for this date."
              />
            )}
          </Panel>
          <Panel title="By project × stage">
            <DataTable
              columns={[
                { key: 'project', label: 'Project' },
                { key: 'stage', label: 'Stage' },
                { key: 'count', label: 'Entries' },
                { key: 'hours', label: 'Hours', render: (r) => Number(r.hours) },
              ]}
              rows={byProjectStage}
              emptyText="No work logged for this date."
            />
          </Panel>
          <Panel title={`No entry on ${date} (team members without entries)`}>
            {noEntryToday.length === 0 ? (
              <EmptyState text="Everyone in the team list has an entry, or the team list is empty." />
            ) : (
              <DataTable
                columns={[{ key: 'member', label: 'Member' }, { key: 'team', label: 'Team' }]}
                rows={noEntryToday}
                emptyText="Everyone has an entry on this date."
              />
            )}
          </Panel>
        </>
        ))}

      {/* 30 Dec 2026 (client PDF p4): moved here from the Management dashboard for the four founding directors. */}
      {tab === 'extra' && bootstrap?.capabilities?.foundingDirector && <ExtraHoursApprovals />}
      {tab === 'extra' && (
        isDirector ? (
          <Panel title="Extra hours worked" sub={`Employees logging beyond 8 hours on ${date} (IST)`}>
            <DataTable
              columns={[
                { key: 'employee', label: 'Employee' },
                { key: 'department', label: 'Department' },
                { key: 'project', label: 'Project' },
                { key: 'hours', label: 'Hours', render: (d) => Number(d.hours) },
              ]}
              rows={extraDays}
              emptyText="No extra-hours days."
            />
          </Panel>
        ) : (
        <Panel title={`Extra hours — employee-day sums over 8h (${date})`}>
          <DataTable
            columns={[
              { key: 'employee', label: 'Employee' },
              { key: 'date', label: 'Date' },
              { key: 'hours', label: 'Hours', render: (d) => Number(d.hours) },
              { key: 'reason', label: 'Reason (notes)', render: (d) => (d.notes ?? []).join(' · ') || '—' },
            ]}
            rows={extraDays}
            emptyText="No extra-hours days."
          />
        </Panel>
        )
      )}

      {tab === 'sunday' && (
        isDirector ? (
          <Panel title={`Sunday work record - ${year}-01-01 to ${date} (IST)`}><WorkReportStatus query={directorYearQ} />
            {directorYearQ.isLoading ? (
              <EmptyState text="Loading…" />
            ) : directorYearQ.isError ? (
              <div className="login-error" role="alert" style={{ display: 'block' }}>
                {directorYearQ.error.message}
              </div>
            ) : (
              <DataTable
                columns={[
                  { key: 'employee', label: 'Employee', render: (e) => empName(e.employee) },
                  { key: 'department', label: 'Department', render: (e) => deptOf(e) },
                  { key: 'project', label: 'Project', render: (e) => projLabel(e.project) },
                  { key: 'date', label: 'Date', render: (e) => fmtDayLong(e.date) },
                  { key: 'hours', label: 'Hours', render: (e) => (e.hours == null ? '—' : Number(e.hours)) },
                  { key: 'reason', label: 'Reason', render: (e) => workText(e) },
                ]}
                rows={directorSundayRows}
                emptyText="No Sunday work in this period."
              />
            )}
          </Panel>
        ) : (
        <Panel title="Sunday work (entries whose date is a Sunday)">
          <DataTable
            columns={[
              { key: 'source', label: 'Source' },
                  { key: 'wu', label: 'WU / Ref', render: (e) => wuDisplay(e) },
              { key: 'employee', label: 'Employee', render: (e) => empName(e.employee) },
              { key: 'project', label: 'Project', render: (e) => projLabel(e.project) },
              { key: 'hours', label: 'Hours' },
              { key: 'date', label: 'Date', render: (e) => (e.workDate ?? businessDate(e.date)) },
            ]}
            rows={sundayEntries}
            emptyText="No Sunday work in this filter."
          />
        </Panel>
        )
      )}

      {tab === 'holiday' && (
        isDirector ? <DirectorHolidayWork date={date} /> : <HolidayWork date={date} />
      )}
    </>
  );
}

function DirectorHolidayWork({ date }) {
  const year = String(date).slice(0, 4);
  const holidaysQ = useQuery({
    queryKey: ['holidays', year],
    queryFn: () => holidaysApi.list({ year }),
    refetchInterval: 10000,
  });
  const yearQ = useQuery({
    queryKey: ['work-entries-year', year, date],
    queryFn: () => workReportApi.list({ from: `${year}-01-01`, to: date }),
    refetchInterval: 10000,
  });
  const holidays = holidaysQ.data?.items ?? [];
  const holidayNames = new Map(
    holidays.map((h) => [String(h.date ?? '').slice(0, 10), h.name ?? '']),
  );
  const rows = (yearQ.data?.items ?? []).filter((e) =>
    holidayNames.has((e.workDate ?? businessDate(e.date))),
  );
  return (
    <Panel title={`Other holiday work record - ${year}-01-01 to ${date} (IST)`}><WorkReportStatus query={yearQ} />
      {holidaysQ.isLoading || yearQ.isLoading ? (
        <EmptyState text="Loading…" />
      ) : holidaysQ.isError ? (
        <div className="login-error" role="alert" style={{ display: 'block' }}>
          {holidaysQ.error.message} <button onClick={() => holidaysQ.refetch()}>Retry holiday calendar</button>
        </div>
      ) : yearQ.isError ? (
        <div className="login-error" role="alert" style={{ display: 'block' }}>
          {yearQ.error.message}
        </div>
      ) : (
        <DataTable
          columns={[
            { key: 'employee', label: 'Employee', render: (e) => empName(e.employee) },
            { key: 'department', label: 'Department', render: (e) => deptOf(e) },
            { key: 'project', label: 'Project', render: (e) => projLabel(e.project) },
            {
              key: 'date',
              label: 'Date',
              render: (e) => {
                const iso = (e.workDate ?? businessDate(e.date));
                const name = holidayNames.get(iso);
                return `${fmtShortHoliday(e.date)}${name ? ` (${name})` : ''}`;
              },
            },
            { key: 'hours', label: 'Hours', render: (e) => (e.hours == null ? '—' : Number(e.hours)) },
            { key: 'reason', label: 'Reason', render: (e) => workText(e) },
          ]}
          rows={rows}
          emptyText="No work logged on holidays in this period."
        />
      )}
    </Panel>
  );
}

function HolidayWork({ date }) {
  const year = String(date).slice(0, 4);
  const holidaysQ = useQuery({
    queryKey: ['holidays', year],
    queryFn: () => holidaysApi.list({ year }),
    refetchInterval: 10000,
  });
  const yearQ = useQuery({
    queryKey: ['work-entries-year', year, date],
    queryFn: () => workReportApi.list({ from: `${year}-01-01`, to: date }),
    refetchInterval: 10000,
  });
  const holidays = holidaysQ.data?.items ?? [];
  const holidaySet = new Set(
    holidays.map((h) => String(h.date ?? '').slice(0, 10)),
  );
  const rows = (yearQ.data?.items ?? []).filter((e) =>
    holidaySet.has((e.workDate ?? businessDate(e.date))),
  );
  return (
    <>
      <Panel title={`Holiday calendar — ${year}`}>
        <DataTable
          columns={[
            { key: 'date', label: 'Date', render: (h) => String(h.date ?? '').slice(0, 10) },
            { key: 'name', label: 'Holiday' },
          ]}
          rows={holidays}
          emptyText="No holidays in the calendar yet. HR adds them in HR → Holiday calendar."
        />
      </Panel>
      <Panel title={`Work on other holidays - ${year}-01-01 to ${date} (IST)`}><WorkReportStatus query={yearQ} />
        <DataTable
          columns={[
            { key: 'source', label: 'Source' },
                  { key: 'wu', label: 'WU / Ref', render: (e) => wuDisplay(e) },
            { key: 'employee', label: 'Employee', render: (e) => empName(e.employee) },
            { key: 'project', label: 'Project', render: (e) => projLabel(e.project) },
            { key: 'hours', label: 'Hours' },
            { key: 'date', label: 'Date', render: (e) => (e.workDate ?? businessDate(e.date)) },
          ]}
          rows={rows}
          emptyText="No work logged on holidays in this period."
        />
      </Panel>
    </>
  );
}
