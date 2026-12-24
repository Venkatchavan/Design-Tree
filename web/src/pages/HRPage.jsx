import EmployeeSelect from '../components/EmployeeSelect.jsx';
import { serviceNames, departmentLabel } from '../lib/services.js';
import TravelBookingLog from './TravelBookingLog.jsx';
import { upcoming as upcomingBooking } from '../lib/travelBooking.js';
import { lazy, Suspense, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Title,
  Tooltip,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import * as XLSX from 'xlsx';
import { employeesApi, meApi, request, teamsApi, usersApi, workEntriesApi } from '../lib/api.js';
import { attendanceApi } from '../lib/api.js';
import { DateRange, dayType, ExtraHoursCell, ExtraReasonCell, isExtraDay, missingReasons, rangeParams, sessionHoursText, todayIst, useHolidayNames } from '../lib/attendanceDay.jsx';
import { branchOptionItems, useBranchOptions } from '../lib/branches.js';
import { leaveApi, travelApi, holidaysApi, meetingsApi, employeeMeetingsApi, supportApi } from '../lib/phase4bApi.js';
import { marketingApi } from '../lib/phase4aApi.js';
import { docsApi, fileUrl } from '../lib/docsApi.js';
import Panel from '../components/Panel.jsx';
import Tabs from '../components/Tabs.jsx';
import { designationOptions } from '../lib/designations.js';
import DataTable from '../components/DataTable.jsx';
import StatusPill, { statusTone } from '../components/StatusPill.jsx';
import Modal from '../components/Modal.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Field from '../components/Field.jsx';
import KpiDropGrid from '../components/KpiDropGrid.jsx';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

const LOGIN_ROLES = new Set(['founding_director', 'working_director', 'executive_director', 'hr', 'admin_billing', 'superuser']);

const EMP_STATUSES = ['Active', 'On Leave', 'Exited'];

const EMP_BLANK = {
  salutation: '', firstName: '', middleName: '', lastName: '', shortName: '',
  fatherName: '', motherName: '', dob: '', sex: '', maritalStatus: '', spouseName: '',
  designation: '', qualification: '', department: '', reportingManager: '',
  branch: '', division: '', salaryStructure: '', email: '', phone: '', mobile: '',
  stdCode: '', dateOfJoining: '', salaryFrom: '', leavingDate: '', leavingReason: '',
  pan: '', wardCircle: '', director: '', aadhar: '', remarks: '', rejoinee: false,
  previousEmpId: '', experience: '', status: 'Active', empId: '',
  zeroPT: false, esiApplicable: false, esiNumber: '', esiDispensary: '',
  pfApplicable: false, pfNumber: '', pfFileNumber: '', pfUan: '', pfRestrictPF: false, pfZeroPension: false,
  bankAccount: '', bankName: '', bankIfsc: '',
  addrLine1: '', addrLine2: '', addrCity: '', addrState: '', addrZip: '',
  loginEmail: '', loginPassword: '', loginRole: '',
};

function empFullName(e) {
  return [e.salutation, e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ') || e.empId || '—';
}

function dateOnly(v) {
  if (!v) return '';
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

// Flatten an employee document into the EmployeeForm field shape for editing.
function empToForm(emp = {}) {
  return {
    ...EMP_BLANK,
    _id: emp._id ?? emp.id ?? '',
    salutation: emp.salutation ?? '',
    firstName: emp.firstName ?? '',
    middleName: emp.middleName ?? '',
    lastName: emp.lastName ?? '',
    shortName: emp.shortName ?? '',
    fatherName: emp.fatherName ?? '',
    motherName: emp.motherName ?? '',
    dob: dateOnly(emp.dob),
    sex: emp.sex ?? '',
    maritalStatus: emp.maritalStatus ?? '',
    spouseName: emp.spouseName ?? '',
    designation: emp.designation ?? '',
    qualification: emp.qualification ?? '',
    department: emp.department ?? '',
    reportingManager: emp.reportingManager ?? '',
    branch: emp.branch ?? '',
    division: emp.division ?? '',
    salaryStructure: emp.salaryStructure ?? '',
    email: emp.email ?? '',
    phone: emp.phone ?? '',
    mobile: emp.mobile ?? '',
    stdCode: emp.stdCode ?? '',
    dateOfJoining: dateOnly(emp.dateOfJoining),
    salaryFrom: dateOnly(emp.salaryFrom),
    leavingDate: dateOnly(emp.leavingDate),
    leavingReason: emp.leavingReason ?? '',
    pan: emp.pan ?? '',
    wardCircle: emp.wardCircle ?? '',
    director: emp.director ?? '',
    aadhar: emp.aadhar ?? '',
    remarks: emp.remarks ?? '',
    rejoinee: !!emp.rejoinee,
    previousEmpId: emp.previousEmpId ?? '',
    experience: emp.experience ?? '',
    status: emp.status ?? 'Active',
    empId: emp.empId ?? '',
    zeroPT: !!emp.zeroPT,
    esiApplicable: !!emp.esi?.applicable,
    esiNumber: emp.esi?.number ?? '',
    esiDispensary: emp.esi?.dispensary ?? '',
    pfApplicable: !!emp.pf?.applicable,
    pfNumber: emp.pf?.number ?? '',
    pfFileNumber: emp.pf?.fileNumber ?? '',
    pfUan: emp.pf?.uan ?? '',
    pfRestrictPF: !!emp.pf?.restrictPF,
    pfZeroPension: !!emp.pf?.zeroPension,
    bankAccount: emp.bank?.account ?? '',
    bankName: emp.bank?.name ?? '',
    bankIfsc: emp.bank?.ifsc ?? '',
    addrLine1: emp.address?.line1 ?? '',
    addrLine2: emp.address?.line2 ?? '',
    addrCity: emp.address?.city ?? '',
    addrState: emp.address?.state ?? '',
    addrZip: emp.address?.zip ?? '',
    loginEmail: '',
    loginPassword: '',
    loginRole: '',
  };
}

// Dropdown card: `list` holds the records behind `value`; without a list the card stays plain.
function dropCard(key, label, accent, value, list, what, empty = 'Nobody') {
  return {
    key, label, accent, value, empty,
    rows: list?.map((x, i) => ({ key: i, pid: x.project?._id ?? '', project: x.project?._id ? x.project : undefined, what: what(x) })),
  };
}
const personName = (e) => [e?.firstName, e?.lastName].filter(Boolean).join(' ') || e?.empId || '—';
const empText = (e) => [personName(e), e.empId, e.designation].filter(Boolean).join(' · ');
const leaveText = (r) => `${personName(r.employee)} · ${fmtTripDate(r.from)} → ${fmtTripDate(r.to)}`;
const tripText = (r) => [personName(r.employee), fmtTripDate(r.departureDate), r.purpose].filter(Boolean).join(' · ');
const spendText = (r) => `${tripText(r)} · ₹${spendOf(r).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const dayText = (r) => `${personName(r.employee)} · ${fmtTripDate(r.date)}`;

function OverviewTab() {
  const today = new Date().toISOString().slice(0, 10);
  const dir = useQuery({ queryKey: ['employees-dir'], queryFn: () => employeesApi.list({}) });
  const leaves = useQuery({ queryKey: ['hr-leaves'], queryFn: () => leaveApi.list({}) });
  const todayAttendance = useQuery({
    queryKey: ['hr-attendance', today],
    queryFn: () => attendanceApi.list({ date: today }),
  });
  const travels = useQuery({ queryKey: ['hr-travel-log'], queryFn: () => travelApi.log({}), refetchInterval: 10000 });
  const weekEnd = new Date(new Date(`${today}T00:00:00Z`).getTime() + 7 * 86400000).toISOString().slice(0, 10);
  const items = dir.data?.items ?? [];
  const total = dir.data?.total ?? items.length;
  const onLeave = (leaves.data?.items ?? []).filter((r) => {
    if (r.status !== 'Approved') return false;
    const from = String(r.from ?? '').slice(0, 10);
    const to = String(r.to ?? '').slice(0, 10);
    return from <= today && today <= to;
  });
  const attendanceRows = todayAttendance.data?.items ?? [];
  const presentRows = [...new Map(attendanceRows.map((r) => [String(r.employee?._id ?? r.employee ?? ''), r]).filter(([id]) => id)).values()];
  const present = presentRows.length;
  const travelWeek = (travels.data?.items ?? []).filter((r) => {
    if (r.status !== 'Approved') return false;
    const departure = String(r.departureDate ?? '').slice(0, 10);
    return departure >= today && departure <= weekEnd;
  });
  const pct = total > 0 ? Math.round((present / total) * 100) : 0;
  const upcoming = (travels.data?.items ?? [])
    .filter((r) => r.status === 'Approved' && String(r.returnDate ?? r.departureDate ?? '') >= today)
    .sort((a, b) => String(a.departureDate ?? '').localeCompare(String(b.departureDate ?? '')));
  const fmtDay = (v) => {
    if (!v) return '—';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v);
    return `${d.getDate()}-${d.toLocaleString('en-GB', { month: 'short' })}`;
  };
  const fmtRange = (r) => {
    const dep = r.departureDate ? new Date(r.departureDate) : null;
    const ret = r.returnDate ? new Date(r.returnDate) : null;
    if (!dep || Number.isNaN(dep.getTime())) return fmtDay(r.departureDate);
    if (!ret || Number.isNaN(ret.getTime()) || dep.toDateString() === ret.toDateString()) return fmtDay(r.departureDate);
    if (dep.getMonth() === ret.getMonth()) return `${dep.getDate()}-${ret.getDate()} ${ret.toLocaleString('en-GB', { month: 'short' })}`;
    return `${fmtDay(r.departureDate)} – ${fmtDay(r.returnDate)}`;
  };

  const queryError = [dir, leaves, todayAttendance, travels].find((query) => query.isError);
  if (queryError) {
    return <div className="login-error" role="alert" style={{ display: 'block' }}>{queryError.error.message}</div>;
  }

  return (
    <>
      <KpiDropGrid cards={[
        dropCard('total', 'Total employees', 'blueprint', dir.isLoading ? '…' : total, !dir.isLoading && items.length === total ? items : undefined, empText),
        dropCard('present', 'Present today', 'forest', todayAttendance.isLoading ? '…' : present, todayAttendance.isLoading ? undefined : presentRows, (r) => personName(r.employee)),
        dropCard('leave', 'On leave today', 'amber', leaves.isLoading ? '…' : onLeave.length, leaves.isLoading ? undefined : onLeave, leaveText),
        dropCard('travel', 'Travel this week', 'violet', travels.isLoading ? '…' : travelWeek.length, travels.isLoading ? undefined : travelWeek, tripText),
      ]} />
      <Panel title="Attendance today" sub={`${present} of ${total} present (${pct}%)`}>
        <div className="deliv-bar" style={{ height: 8 }}>
          <div className="deliv-fill" style={{ width: `${pct}%` }} />
        </div>
        <div className="deliv-label" style={{ marginBottom: 14 }}>{`${present} of ${total} present (${pct}%)`}</div>
        <div className="field-grid">
          <div className="field"><div className="field-label">On leave</div><div className="field-value mono">{leaves.isLoading ? '…' : onLeave.length}</div></div>
        </div>
      </Panel>
      <Panel title="Upcoming travel">
        {travels.isLoading ? (
          <EmptyState text="Loading…" />
        ) : travels.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{travels.error.message}</div>
        ) : upcoming.length === 0 ? (
          <EmptyState text="No upcoming approved travel." />
        ) : (
          upcoming.map((t) => {
            const e = t.employee && typeof t.employee === 'object' ? t.employee : {};
            const name = [e.firstName, e.lastName].filter(Boolean).join(' ') || '—';
            const proj = t.project && typeof t.project === 'object' ? (t.project.name ?? '') : String(t.project ?? '');
            const topic = [t.purpose, proj].filter(Boolean).join(' - ') || '—';
            return (
              <div key={String(t._id ?? t.id)} className="mom-item">
                <div className="mom-top">
                  <span className="mono" style={{ fontSize: 12, color: 'var(--ink-faint)' }}>{fmtRange(t)}</span>
                  <span className="mom-teams">{name}</span>
                </div>
                <div className="mom-topic">{topic}</div>
              </div>
            );
          })
        )}
      </Panel>
    </>
  );
}

function AttendancePanel() {
  const q = useQuery({ queryKey: ['hr-leaves'], queryFn: () => leaveApi.list({}) });
  const today = new Date().toISOString().slice(0, 10);
  const onLeave = (q.data?.items ?? []).filter((r) => {
    if (r.status !== 'Approved') return false;
    const from = String(r.from ?? '').slice(0, 10);
    const to = String(r.to ?? '').slice(0, 10);
    return from <= today && today <= to;
  });
  return (
    <Panel title="Attendance today">
      {q.isLoading ? (
        <EmptyState text="Loading…" />
      ) : (
        <DataTable
          columns={[
            { key: 'employee', label: 'Employee', render: (r) => r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : '—' },
            { key: 'branch', label: 'Branch', render: (r) => r.employee?.branch ?? '—' },
            { key: 'service', label: 'Service', render: (r) => departmentLabel(r.employee?.department) ?? '—' },
            { key: 'status', label: "Today's status", render: () => <StatusPill status="On leave">On leave</StatusPill> },
          ]}
          rows={onLeave}
          emptyText="Nobody on approved leave today."
        />
      )}
    </Panel>
  );
}

function fmtTime(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

function fmtMeetingDate(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  });
}

function SignInOutPanel() {
  const [range, setRange] = useState(() => ({ from: todayIst(), to: todayIst() }));
  const [show, setShow] = useState('all');
  const q = useQuery({
    queryKey: ['hr-attendance', range.from, range.to],
    queryFn: () => attendanceApi.list(rangeParams(range.from, range.to)),
  });
  const holidays = useHolidayNames(range.from, range.to);
  const [branch, setBranch] = useState('');
  const [service, setService] = useState('');
  const [team, setTeam] = useState('');
  const branchOptionsQ = useBranchOptions();
  const teamsQ = useQuery({ queryKey: ['hr-lead-teams'], queryFn: () => request('/api/teams/lead-teams'), retry: false });
  const allRows = q.data?.items ?? [];
  const branchChoices = [...new Set([...branchOptionItems(branchOptionsQ.data), ...allRows.map((r) => r.employee?.branch).filter(Boolean)])].sort();
  const serviceChoices = [...new Set(allRows.map((r) => departmentLabel(r.employee?.department)).filter(Boolean))].sort();
  const leadTeamItems = teamsQ.data?.items ?? [];
  const teamIds = new Set(leadTeamItems.find((t) => t.lead._id === team)?.memberIds ?? []);
  const rows = allRows.filter((r) =>
    (!branch || r.employee?.branch === branch)
    && (!service || departmentLabel(r.employee?.department) === service)
    && (!team || teamIds.has(String(r.employee?._id))));
  const shownRows = show === 'extra'
    ? rows.filter((r) => isExtraDay(r, holidays))
    : show === 'holiday'
      ? rows.filter((r) => dayType(r, holidays).off && (r.loginAt || r.extraHoursStatus))
      : show === 'pending'
        ? rows.filter((r) => r.extraHoursStatus === 'pending')
        : show === 'missing'
          ? rows.filter((r) => missingReasons(r, holidays).length)
          : rows;
  const singleDay = range.from && range.from === range.to;
  const signedIn = rows.filter((r) => r.loginAt);
  const lateCount = rows.filter((r) => r.lateReason).length;
  const earlyCount = rows.filter((r) => r.earlyLogoutReason).length;
  const extraRows = rows.filter((r) => isExtraDay(r, holidays));
  const pendingExtra = extraRows.filter((r) => r.extraHoursStatus === 'pending').length;
  const missing = rows.filter((r) => missingReasons(r, holidays).length).length;
  const day = singleDay ? dayType({ date: range.from }, holidays) : null;
  return (
    <Panel
      title="Sign-in / Sign-out"
      sub="Late sign-ins (after 9:45 IST), early sign-outs (under 8 hours), and extra hours (beyond 8 hours, or any work on a Sunday / holiday) with the reasons given and the TL / PTL decision. Sundays and holidays are exempt from the late and early-out rules."
    >
      <div className="kpi-grid cols-5" style={{ marginBottom: 12 }}>
        <KpiDropGrid inline cards={[
          dropCard('signed', 'Signed in', 'blueprint', q.isLoading ? '…' : signedIn.length, q.isLoading ? undefined : signedIn, dayText),
          dropCard('late', 'Late with reason', 'amber', q.isLoading ? '…' : lateCount, q.isLoading ? undefined : rows.filter((r) => r.lateReason), (r) => `${dayText(r)} · ${r.lateReason}`),
          dropCard('early', 'Early out with reason', 'rust', q.isLoading ? '…' : earlyCount, q.isLoading ? undefined : rows.filter((r) => r.earlyLogoutReason), (r) => `${dayText(r)} · ${r.earlyLogoutReason}`),
          dropCard('extra', day?.off ? 'Holiday work' : 'Extra / holiday work', 'teal', q.isLoading ? '…' : `${extraRows.length}${pendingExtra ? ` (${pendingExtra} pending)` : ''}`, q.isLoading ? undefined : extraRows, (r) => `${dayText(r)}${r.extraHoursStatus === 'pending' ? ' · pending' : ''}`),
          dropCard('missing', 'Missing reasons', 'violet', q.isLoading ? '…' : missing, q.isLoading ? undefined : rows.filter((r) => missingReasons(r, holidays).length), (r) => `${dayText(r)} · ${missingReasons(r, holidays).join(', ')}`),
        ]} />
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <DateRange from={range.from} to={range.to} onChange={setRange} />
        <div className="form-row" style={{ minWidth: 200, flex: '0 1 240px', marginBottom: 12 }}>
          <label className="form-label">Show</label>
          <select className="filter-select" value={show} onChange={(e) => setShow(e.target.value)}>
            <option value="all">All sign-ins</option>
            <option value="extra">Extra / holiday work</option>
            <option value="holiday">Sunday / holiday work only</option>
            <option value="pending">Extra hours pending approval</option>
            <option value="missing">Missing reasons</option>
          </select>
        </div>
        <div className="form-row" style={{ minWidth: 140, flex: '0 1 180px', marginBottom: 12 }}>
          <label className="form-label">Branch</label>
          <select className="filter-select" value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="">All branches</option>
            {branchChoices.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        <div className="form-row" style={{ minWidth: 140, flex: '0 1 180px', marginBottom: 12 }}>
          <label className="form-label">Service</label>
          <select className="filter-select" value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">All services</option>
            {serviceChoices.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="form-row" style={{ minWidth: 180, flex: '0 1 240px', marginBottom: 12 }}>
          <label className="form-label">Team</label>
          <select className="filter-select" value={team} onChange={(e) => setTeam(e.target.value)}>
            <option value="">All teams</option>
            {leadTeamItems.map((t) => <option key={t.lead._id} value={t.lead._id}>{t.label}</option>)}
          </select>
        </div>
      </div>
      <div style={{ fontSize: 12, color: 'var(--ink-muted)', margin: '-4px 0 12px' }}>
        {day ? day.label : `${rows.length} day record${rows.length === 1 ? '' : 's'} from ${range.from || 'the start'} to ${range.to || 'today'}${allRows.length >= 1000 ? ' (first 1000 shown, narrow the range)' : ''}`}
      </div>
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
            {
              key: 'missing', label: 'Missing', render: (r) => {
                const m = missingReasons(r, holidays);
                return m.length ? <StatusPill tone="rust">{m.join(', ')}</StatusPill> : '—';
              },
            },
          ]}
          rows={shownRows}
          emptyText={show === 'all' ? 'No sign-ins recorded for these dates.' : 'Nothing matches this filter for these dates.'}
        />
      )}
    </Panel>
  );
}

function TravelPanel() {
  const q = useQuery({ queryKey: ['hr-travel-log'], queryFn: () => travelApi.log({}), refetchInterval: 10000 });
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = (q.data?.items ?? []).filter(
    (r) => r.status === 'Approved' && String(r.returnDate ?? r.departureDate ?? '') >= today,
  );
  return (
    <Panel title="Upcoming travel">
      {q.isLoading ? (
        <EmptyState text="Loading…" />
      ) : (
        <DataTable
          columns={[
            { key: 'employee', label: 'Employee', render: (r) => r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : '—' },
            { key: 'route', label: 'Route', render: (r) => `${r.fromCity ?? '—'} → ${r.toCity ?? '—'}` },
            { key: 'dates', label: 'Dates', render: (r) => `${r.departureDate ? String(r.departureDate).slice(0, 10) : '—'} → ${r.returnDate ? String(r.returnDate).slice(0, 10) : '—'}` },
            { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
          ]}
          rows={upcoming}
          emptyText="No upcoming approved travel."
        />
      )}
    </Panel>
  );
}

const DIRECTOR_ROLES = new Set(['founding_director', 'working_director', 'executive_director']);

function DirectorOverviewTab() {
  const dir = useQuery({ queryKey: ['employees-dir'], queryFn: () => employeesApi.list({}) });
  const leaves = useQuery({ queryKey: ['hr-leaves'], queryFn: () => leaveApi.list({}) });
  const travels = useQuery({ queryKey: ['hr-travel-log'], queryFn: () => travelApi.log({}), refetchInterval: 10000 });
  const today = new Date().toISOString().slice(0, 10);
  const weekEnd = new Date(new Date(`${today}T00:00:00Z`).getTime() + 7 * 86400000).toISOString().slice(0, 10);
  const items = dir.data?.items ?? [];
  const total = dir.data?.total ?? items.length;
  const onLeave = (leaves.data?.items ?? []).filter((r) => {
    if (r.status !== 'Approved') return false;
    const from = String(r.from ?? '').slice(0, 10);
    const to = String(r.to ?? '').slice(0, 10);
    return from <= today && today <= to;
  });
  const present = Math.max(0, total - onLeave.length);
  const pct = total > 0 ? Math.round((present / total) * 100) : 0;
  const leaveIds = new Set(onLeave.map((r) => String(r.employee?._id ?? r.employee ?? '')));
  const presentRows = items.filter((e) => !leaveIds.has(String(e._id ?? e.id)));
  const travelWeek = (travels.data?.items ?? []).filter((r) => {
    if (r.status !== 'Approved') return false;
    const dep = String(r.departureDate ?? '').slice(0, 10);
    return dep >= today && dep <= weekEnd;
  });
  if (dir.isError) {
    return <div className="login-error" role="alert" style={{ display: 'block' }}>{dir.error.message}</div>;
  }
  return (
    <>
      <KpiDropGrid cards={[
        dropCard('total', 'Total employees', 'blueprint', total, !dir.isLoading && items.length === total ? items : undefined, empText),
        dropCard('present', 'Present today', 'forest', present, !dir.isLoading && !leaves.isLoading && presentRows.length === present ? presentRows : undefined, empText),
        dropCard('leave', 'On leave today', 'amber', onLeave.length, leaves.isLoading ? undefined : onLeave, leaveText),
        dropCard('travel', 'Travel this week', 'violet', travelWeek.length, travels.isLoading ? undefined : travelWeek, tripText),
      ]} />
      <Panel title="Attendance today" sub={`${present} of ${total} present (${pct}%)`}>
        <div style={{ display: 'flex', gap: 24, marginBottom: 12 }}>
          <span>On leave <b className="mono">{onLeave.length}</b></span>
        </div>
        {leaves.isLoading ? (
          <EmptyState text="Loading…" />
        ) : (
          <DataTable
            columns={[
              { key: 'employee', label: 'Employee', render: (r) => r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : '—' },
              { key: 'branch', label: 'Branch', render: (r) => r.employee?.branch ?? '—' },
              { key: 'service', label: 'Service', render: (r) => departmentLabel(r.employee?.department) ?? '—' },
              { key: 'status', label: "Today's status", render: () => <StatusPill status="On leave">On leave</StatusPill> },
            ]}
            rows={onLeave}
            emptyText="Nobody on approved leave today."
          />
        )}
      </Panel>
      <Panel title="Upcoming travel">
        {travels.isLoading ? (
          <EmptyState text="Loading…" />
        ) : (
          <DataTable
            columns={[
              { key: 'dates', label: 'Dates', render: (r) => `${r.departureDate ? String(r.departureDate).slice(0, 10) : '—'} → ${r.returnDate ? String(r.returnDate).slice(0, 10) : '—'}` },
              { key: 'employee', label: 'Employee', render: (r) => r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : '—' },
              { key: 'purpose', label: 'Purpose', render: (r) => [r.purpose, r.project?.name ?? r.project].filter(Boolean).join(' — ') || '—' },
            ]}
            rows={(travels.data?.items ?? []).filter(
              (r) => r.status === 'Approved' && String(r.returnDate ?? r.departureDate ?? '') >= today,
            )}
            emptyText="No upcoming approved travel."
          />
        )}
      </Panel>
    </>
  );
}

const LoginHoursReport = lazy(() => import('../components/work/LoginHoursReport.jsx'));
function DirectorLoginHoursTab() { return <Suspense fallback={<p>Loading work report...</p>}><LoginHoursReport /></Suspense>; }

const TRAVEL_PERIODS = [
  { value: 'month', label: 'This month' },
  { value: 'quarter', label: 'This quarter' },
  { value: 'year', label: 'This year' },
  { value: 'all', label: 'All time' },
];

function quarterBounds(todayStr) {
  const [y, m] = todayStr.split('-').map(Number);
  const qStartMonth = Math.floor((m - 1) / 3) * 3;
  const pad = (n) => String(n).padStart(2, '0');
  return { startYm: `${y}-${pad(qStartMonth + 1)}`, endYm: `${y}-${pad(qStartMonth + 3)}` };
}

function spendOf(r) {
  const actual = Number(r.actualExpense ?? 0);
  if (actual > 0) return actual;
  return Number(r.estExpense ?? 0);
}

function fmtSpend(v) {
  const n = Number(v ?? 0);
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

function fmtTripDate(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 10);
  const mon = d.toLocaleString('en-GB', { month: 'short' });
  return `${String(d.getDate()).padStart(2, '0')}-${mon}-${String(d.getFullYear()).slice(2)}`;
}

function tripStatus(r, today) {
  const ret = String(r.returnDate ?? '').slice(0, 10);
  const dep = String(r.departureDate ?? '').slice(0, 10);
  if (ret && ret < today) return 'Completed';
  if (dep && dep > today) return 'Upcoming';
  return 'In progress';
}

function purposeBucket(purpose) {
  const p = String(purpose ?? '').toLowerCase();
  if (p.includes('site')) return 'Site visits';
  if (p.includes('client') || p.includes('meeting')) return 'Client meetings';
  return 'Internal / training';
}

function DirectorTravelLogTab({ showBookings = true }) {
  const q = useQuery({ queryKey: ['hr-travel-log'], queryFn: () => travelApi.log({}), refetchInterval: 10000 });
  const [period, setPeriod] = useState('quarter');
  const today = new Date().toISOString().slice(0, 10);
  const { startYm: qStartYm, endYm: qEndYm } = quarterBounds(today);
  const [startYm, endYm] = {
    month: [today.slice(0, 7), today.slice(0, 7)],
    quarter: [qStartYm, qEndYm],
    year: [`${today.slice(0, 4)}-01`, `${today.slice(0, 4)}-12`],
    all: ['', '9999-12'],
  }[period];
  const periodLabel = TRAVEL_PERIODS.find((p) => p.value === period).label.toLowerCase();
  const items = q.data?.items ?? [];
  const quarterTrips = items.filter((r) => {
    const ym = String(r.departureDate ?? '').slice(0, 7);
    return period === 'all' || (ym >= startYm && ym <= endYm);
  });
  // Bookings use the same rule as the bookings list (not cancelled, departs
  // after today); requests count once approved.
  const upcoming = items.filter((r) =>
    r.source === 'Booking'
      ? upcomingBooking(r)
      : r.status === 'Approved' && String(r.returnDate ?? r.departureDate ?? '') >= today,
  );
  const spendQtr = quarterTrips.reduce((s, r) => s + spendOf(r), 0);
  const avgCost = quarterTrips.length > 0 ? spendQtr / quarterTrips.length : 0;
  const purposeCounts = (() => {
    const c = { 'Site visits': 0, 'Client meetings': 0, 'Internal / training': 0 };
    for (const r of quarterTrips) c[purposeBucket(r.purpose)] += 1;
    return c;
  })();
  const topTravelers = (() => {
    const m = new Map();
    for (const r of quarterTrips) {
      const id = String(r.employee?._id ?? r.employee ?? '');
      let g = m.get(id);
      if (!g) {
        g = {
          id,
          name: r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : '—',
          branch: r.employee?.branch ?? '—',
          trips: 0,
          spend: 0,
        };
        m.set(id, g);
      }
      g.trips += 1;
      g.spend += spendOf(r);
    }
    return [...m.values()].sort((a, b) => b.trips - a.trips || b.spend - a.spend).slice(0, 5);
  })();
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <label htmlFor="hr-travel-period" className="form-label" style={{ margin: 0 }}>Period</label>
        <select id="hr-travel-period" className="filter-select" value={period} onChange={(e) => setPeriod(e.target.value)}>
          {TRAVEL_PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </div>
      <KpiDropGrid cards={[
        dropCard('records', `Records ${periodLabel}`, 'blueprint', quarterTrips.length, q.isLoading ? undefined : quarterTrips, tripText, 'No trips'),
        dropCard('upcoming', 'Upcoming', 'teal', upcoming.length, q.isLoading ? undefined : upcoming, tripText, 'No trips'),
        dropCard('spend', `Travel spend (${periodLabel})`, 'copper', fmtSpend(spendQtr), q.isLoading ? undefined : quarterTrips.filter((r) => spendOf(r) !== 0), spendText, 'No spend'),
        dropCard('avg', 'Avg. cost / trip', 'violet', fmtSpend(avgCost), q.isLoading ? undefined : quarterTrips, spendText, 'No trips'),
      ]} />
      {showBookings && <TravelBookingLog readOnly embedded />}
      <Panel>
        {q.isLoading ? (
          <EmptyState text="Loading…" />
        ) : q.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{q.error.message} <button type="button" onClick={() => q.refetch()}>Retry travel log</button></div>
        ) : (
          <DataTable
            columns={[
              { key: 'source', label: 'Source' },
              { key: 'employee', label: 'Employee', render: (r) => (r.employee ? [r.employee.firstName, r.employee.lastName].filter(Boolean).join(' ') : '') || '—' },
              { key: 'purpose', label: 'Purpose', render: (r) => r.purpose ?? '—' },
              { key: 'location', label: 'Location', render: (r) => [r.project?.name ?? r.project, r.toCity].filter(Boolean).join(', ') || '—' },
              { key: 'departureDate', label: 'Travel date', render: (r) => fmtTripDate(r.departureDate) },
              { key: 'returnDate', label: 'Return date', render: (r) => fmtTripDate(r.returnDate) },
              { key: 'amount', label: 'Amount', render: (r) => (spendOf(r) > 0 ? `₹${spendOf(r).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—') },
              { key: 'status', label: 'Status', render: (r) => <StatusPill status={tripStatus(r, today)}>{tripStatus(r, today)}</StatusPill> },
            ]}
            rows={items}
            emptyText="No saved travel requests or bookings."
          />
        )}
      </Panel>
      <div className="two-col">
        <Panel title={`By purpose, ${periodLabel}`}>
          {q.isLoading ? (
            <EmptyState text="Loading…" />
          ) : (
            <table className="data">
              <tbody>
                {Object.entries(purposeCounts).map(([k, n]) => (<tr key={k}><td>{k}</td><td className="mono">{n}</td></tr>))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title={`Top travelers, ${periodLabel}`}>
          {q.isLoading ? (
            <EmptyState text="Loading…" />
          ) : (
            <DataTable
              columns={[
                { key: 'name', label: 'Employee' },
                { key: 'branch', label: 'Branch' },
                { key: 'trips', label: 'Trips' },
                { key: 'spend', label: 'Total spend', render: (r) => fmtSpend(r.spend) },
              ]}
              rows={topTravelers}
              emptyText={`No trips ${periodLabel}.`}
            />
          )}
        </Panel>
      </div>
    </>
  );
}

const HOLIDAY_TYPES = ['Public holiday', 'Restricted holiday'];

function DirectorHolidaysTab() {
  const year = new Date().getFullYear();
  const qc = useQueryClient();
  const [form, setForm] = useState({ date: '', name: '', type: 'Public holiday' });
  const q = useQuery({ queryKey: ['hr-holidays', year], queryFn: () => holidaysApi.list({ year }) });
  const items = q.data?.items ?? [];
  const holidayDates = (() => {
    const s = new Set();
    for (const h of items) {
      if (h.date) s.add(String(h.date).slice(0, 10));
    }
    return s;
  })();
  const createMut = useMutation({
    mutationFn: (body) => holidaysApi.create(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-holidays', year] });
      setForm({ date: '', name: '', type: 'Public holiday' });
    },
  });
  const removeMut = useMutation({
    mutationFn: (id) => holidaysApi.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr-holidays', year] }),
  });
  const months = useMemo(() => {
    const out = [];
    for (let m = 0; m < 12; m++) {
      const firstWeekday = new Date(year, m, 1).getDay();
      const days = new Date(year, m + 1, 0).getDate();
      const cells = [];
      for (let i = 0; i < firstWeekday; i++) cells.push(null);
      for (let d = 1; d <= days; d++) cells.push(d);
      out.push({ m, cells });
    }
    return out;
  }, [year]);
  const monthName = (m) => new Date(year, m, 1).toLocaleString('en-GB', { month: 'long' });
  const isoOf = (m, d) => `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const err = createMut.error?.message ?? removeMut.error?.message;
  return (
    <>
      <Panel title="Add a holiday" sub="Appears on every employee's calendar and is excluded from working-day counts.">
        <form
          className="field-grid"
          onSubmit={(e) => {
            e.preventDefault();
            createMut.mutate({ date: form.date, name: form.name.trim(), type: form.type });
          }}
        >
          <div className="form-row"><label className="form-label">Date</label><input required type="date" className="form-input" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
          <div className="form-row"><label className="form-label">Holiday name</label><input required className="form-input" placeholder="e.g. Republic Day" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="form-row"><label className="form-label">Type</label><select className="filter-select" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{HOLIDAY_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
          <button type="submit" className="btn-primary" disabled={createMut.isPending}>{createMut.isPending ? 'Adding…' : 'Add holiday'}</button>
        </form>
        {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
      </Panel>
      <Panel title="Holiday calendar" sub={`${year}`}>
        {q.isLoading ? (
          <EmptyState text="Loading…" />
        ) : q.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{q.error.message}</div>
        ) : (
          <div className="cal-year">
            {months.map(({ m, cells }) => (
              <div key={m} className="cal-month">
                <div className="cal-month-name">{monthName(m)}</div>
                <div className="cal-grid">
                  {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i} className="cal-dow">{d}</span>)}
                  {cells.map((d, i) => d == null ? (
                    <span key={i} className="cal-day empty" />
                  ) : (
                    <span key={i} className={`cal-day${holidayDates.has(isoOf(m, d)) ? ' holiday' : ''}`}>{d}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
      <Panel title="Holidays this year">
        {q.isLoading ? (
          <EmptyState text="Loading…" />
        ) : items.length === 0 ? (
          <EmptyState text="No holidays published for this year." />
        ) : (
          <table className="data">
            <tbody>
              {items.map((h) => (
                <tr key={h._id ?? h.id}>
                  <td>{h.date ? new Date(h.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'} — {h.name}</td>
                  <td>{h.type ?? 'Public holiday'}</td>
                  <td><button type="button" className="approve-btn" disabled={removeMut.isPending} onClick={() => removeMut.mutate(h._id ?? h.id)}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

function EmployeeForm({ bootstrap, initial, onDone, heading, hideImport, lockLoginRole }) {
  const queryClient = useQueryClient();
  const [f, setF] = useState(initial ?? { ...EMP_BLANK });
  const [err, setErr] = useState('');
  const canLogin = LOGIN_ROLES.has(bootstrap?.role?.key);
  const isCreate = !f._id;
  const branchOptionsQ = useBranchOptions();
  const branchOptions = branchOptionItems(branchOptionsQ.data);
  const empFiltersQ = useQuery({ queryKey: ['employees-filters-hr'], queryFn: () => employeesApi.filters(), retry: false });
  const designationChoices = designationOptions({ existing: empFiltersQ.data?.designations, department: f.department, current: f.designation });
  const departmentChoices = [...new Set([...(empFiltersQ.data?.departments ?? []), ...(f.department ? [f.department] : [])])].sort();
  // Legacy values predate the branch master — keep displaying them, but any
  // change must pick from the master (unchanged values are not re-sent).
  const branchChoices =
    f.branch && !branchOptions.includes(f.branch)
      ? [f.branch, ...branchOptions]
      : branchOptions;

  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  const save = useMutation({
    mutationFn: async (body) => {
      if (!body._id) return employeesApi.create(body);
      const { _id, loginUpdate, ...payload } = body;
      const updated = await employeesApi.update(_id, payload);
      if (loginUpdate) {
        try {
          await usersApi.update(loginUpdate.id, loginUpdate.patch);
        } catch (loginErr) {
          throw new Error(`Employee details saved, but the login was not updated: ${loginErr.message}`);
        }
      }
      return updated;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['employees-dir'] });
      onDone();
    },
    onError: (e) => {
      const details = e?.data?.errors;
      const extra =
        Array.isArray(details) && details.length > 0
          ? ` (${details
              .slice(0, 3)
              .map((d) => `${(d.path ?? []).join('.') || 'field'}: ${d.message}`)
              .join('; ')})`
          : '';
      setErr(`${e.message}${extra}`);
    },
  });

  function handleSaralFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    file.arrayBuffer().then(
      (buf) => {
        try {
          const wb = XLSX.read(buf, { type: 'array' });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
          const first = rows[0] ?? {};
          const lower = {};
          for (const [k, v] of Object.entries(first)) lower[String(k).toLowerCase().trim()] = v;
          const pick = (...keys) => {
            for (const k of keys) if (lower[k] !== undefined && lower[k] !== '') return String(lower[k]);
            return '';
          };
          setF((p) => ({
            ...p,
            firstName: pick('firstname', 'first name') || p.firstName,
            lastName: pick('lastname', 'last name') || p.lastName,
            empId: pick('empid', 'emp id', 'employee id') || p.empId,
            designation: pick('designation') || p.designation,
            department: pick('department') || p.department,
            branch: pick('branch') || p.branch,
            email: pick('email') || p.email,
            phone: pick('phone') || p.phone,
            mobile: pick('mobile') || p.mobile,
            pan: pick('pan') || p.pan,
            aadhar: pick('aadhar', 'aadhaar') || p.aadhar,
            dateOfJoining: pick('dateofjoining', 'date of joining', 'doj') || p.dateOfJoining,
          }));
          setErr('');
        } catch {
          setErr('Could not parse the Saral file. Use .xlsx/.csv with named columns.');
        }
      },
      () => setErr('Could not read the Saral file.'),
    );
    e.target.value = '';
  }

  function handleSubmit(e) {
    e.preventDefault();
    setErr('');
    if (isCreate && !String(f.firstName ?? '').trim()) {
      setErr('First name is required.');
      return;
    }
    if ((f.loginEmail || f.loginPassword) && !canLogin) {
      setErr('You are not permitted to create logins.');
      return;
    }
    // Mandatory-4 on create (permission-gated): firstName + attached login
    // email/password/role. Update keeps everything optional.
    if (isCreate && canLogin && (!String(f.loginEmail ?? '').trim() || !f.loginPassword || !f.loginRole)) {
      setErr('Login email, password and role are required.');
      return;
    }
    const body = {
      ...(f._id ? { _id: f._id } : {}),
      empId: f.empId || undefined,
      salutation: f.salutation || undefined,
      firstName: f.firstName || undefined,
      middleName: f.middleName || undefined,
      lastName: f.lastName || undefined,
      shortName: f.shortName || undefined,
      fatherName: f.fatherName || undefined,
      motherName: f.motherName || undefined,
      dob: f.dob || undefined,
      sex: f.sex || undefined,
      maritalStatus: f.maritalStatus || undefined,
      spouseName: f.spouseName || undefined,
      designation: f.designation || undefined,
      qualification: f.qualification || undefined,
      department: f.department || undefined,
      reportingManager: f.reportingManager || undefined,
      // Unchanged legacy branches predate the master — don't re-send them.
      branch: (f.branch ?? '') === (initial?.branch ?? '') ? undefined : (f.branch || undefined),
      division: f.division || undefined,
      salaryStructure: f.salaryStructure || undefined,
      bank: { account: f.bankAccount || undefined, name: f.bankName || undefined, ifsc: f.bankIfsc || undefined },
      address: { line1: f.addrLine1 || undefined, line2: f.addrLine2 || undefined, city: f.addrCity || undefined, state: f.addrState || undefined, zip: f.addrZip || undefined },
      email: f.email || undefined,
      phone: f.phone || undefined,
      mobile: f.mobile || undefined,
      stdCode: f.stdCode || undefined,
      dateOfJoining: f.dateOfJoining || undefined,
      salaryFrom: f.salaryFrom || undefined,
      leavingDate: f.leavingDate || undefined,
      leavingReason: f.leavingReason || undefined,
      esi: { applicable: !!f.esiApplicable, number: f.esiNumber || undefined, dispensary: f.esiDispensary || undefined },
      pf: { applicable: !!f.pfApplicable, number: f.pfNumber || undefined, fileNumber: f.pfFileNumber || undefined, uan: f.pfUan || undefined, restrictPF: !!f.pfRestrictPF, zeroPension: !!f.pfZeroPension },
      zeroPT: !!f.zeroPT,
      pan: f.pan || undefined,
      wardCircle: f.wardCircle || undefined,
      director: f.director || undefined,
      aadhar: f.aadhar || undefined,
      remarks: f.remarks || undefined,
      rejoinee: f.rejoinee || undefined,
      previousEmpId: f.previousEmpId || undefined,
      experience: f.experience || undefined,
      status: f.status || undefined,
    };
    // Login stays attached to this same form (create only — updates never
    // provision logins, so everything stays optional there).
    if (isCreate && canLogin && (f.loginEmail || f.loginPassword || f.loginRole)) {
      body.login = { email: f.loginEmail || undefined, password: f.loginPassword || undefined, role: f.loginRole || undefined };
    }
    // Edit, employee has no login yet: provision one (all three fields needed).
    if (!isCreate && canLogin && !f.loginId && (f.loginEmail || f.loginPassword || f.loginRole)) {
      if (!String(f.loginEmail ?? '').trim() || !f.loginPassword || !f.loginRole) {
        setErr('To add a login, enter the login email, password and role.');
        return;
      }
      body.login = { email: f.loginEmail, password: f.loginPassword, role: f.loginRole };
    }
    // Edit: update the already-linked login (email / role / password) — only
    // fields that changed; a blank password keeps the current one.
    if (!isCreate && canLogin && f.loginId) {
      const patch = {};
      const newEmail = String(f.loginEmail ?? '').trim().toLowerCase();
      if (newEmail && newEmail !== String(initial?.loginEmail ?? '').toLowerCase()) patch.email = newEmail;
      if (f.loginRole && f.loginRole !== initial?.loginRole) patch.role = f.loginRole;
      if (f.loginPassword) patch.password = f.loginPassword;
      if (Object.keys(patch).length > 0) body.loginUpdate = { id: f.loginId, patch };
    }
    save.mutate(body);
  }

  const I = (k, props = {}) => (
    <input id={`hr-${k}`} className="form-input" value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} {...props} />
  );

  return (
    <form onSubmit={handleSubmit}>
      <h4 style={{ fontSize: 13, margin: '6px 0 12px' }}>{heading}</h4>
      {!hideImport && (
        <>
          <div className="section-label">Saral import (fills this form, client-side only)</div>
          <div className="form-row">
            <input type="file" accept=".xlsx,.csv" onChange={handleSaralFile} aria-label="Saral import file" />
          </div>
        </>
      )}
      <div className="section-label">Identity</div>
      <div className="field-grid">
        <div className="form-row"><label className="form-label">Emp ID (blank = auto)</label>{I('empId')}</div>
        <div className="form-row"><label className="form-label">Salutation</label>{I('salutation')}</div>
        <div className="form-row"><label className="form-label" htmlFor="hr-firstName">First name {isCreate ? '*' : ''}</label>{I('firstName', { required: isCreate })}</div>
        <div className="form-row"><label className="form-label">Middle name</label>{I('middleName')}</div>
        <div className="form-row"><label className="form-label" htmlFor="hr-lastName">Last name</label>{I('lastName')}</div>
        <div className="form-row"><label className="form-label">Short name</label>{I('shortName')}</div>
        <div className="form-row"><label className="form-label">Father name</label>{I('fatherName')}</div>
        <div className="form-row"><label className="form-label">Mother name</label>{I('motherName')}</div>
        <div className="form-row"><label className="form-label">DOB</label>{I('dob', { type: 'date' })}</div>
        <div className="form-row"><label className="form-label">Sex</label>{I('sex')}</div>
        <div className="form-row"><label className="form-label">Marital status</label>{I('maritalStatus')}</div>
        <div className="form-row"><label className="form-label">Spouse name</label>{I('spouseName')}</div>
      </div>
      <div className="section-label">Employment</div>
      <div className="field-grid">
        <div className="form-row"><label className="form-label" htmlFor="hr-designation">Designation</label>
          <select id="hr-designation" className="form-input" value={f.designation ?? ''} onChange={(e) => set('designation', e.target.value)}>
            <option value="">—</option>
            {designationChoices.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div className="form-row"><label className="form-label">Qualification</label>{I('qualification')}</div>
        <div className="form-row"><label className="form-label" htmlFor="hr-department">Department</label>
          <select id="hr-department" className="form-input" value={f.department ?? ''} onChange={(e) => set('department', e.target.value)}>
            <option value="">—</option>
            {departmentChoices.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div className="form-row"><label className="form-label">Reporting manager</label>{I('reportingManager')}</div>
        <div className="form-row"><label className="form-label" htmlFor="hr-branch">Branch</label>
          <select id="hr-branch" className="form-input" value={f.branch ?? ''} onChange={(e) => set('branch', e.target.value)}>
            <option value="">—</option>
            {branchChoices.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
        </div>
        <div className="form-row"><label className="form-label">Division</label>{I('division')}</div>
        <div className="form-row"><label className="form-label">Salary structure</label>{I('salaryStructure')}</div>
        <div className="form-row"><label className="form-label" htmlFor="hr-dateOfJoining">Date of joining</label>{I('dateOfJoining', { type: 'date' })}</div>
        <div className="form-row"><label className="form-label">Salary from</label>{I('salaryFrom', { type: 'date' })}</div>
        <div className="form-row"><label className="form-label">Leaving date</label>{I('leavingDate', { type: 'date' })}</div>
        <div className="form-row"><label className="form-label">Leaving reason</label>{I('leavingReason')}</div>
        <div className="form-row"><label className="form-label">Status</label><select className="form-input" value={f.status ?? 'Active'} onChange={(e) => set('status', e.target.value)}>{EMP_STATUSES.map((s) => (<option key={s} value={s}>{s}</option>))}</select></div>
        <div className="form-row"><label className="form-label">Experience</label>{I('experience')}</div>
        <div className="form-row"><label className="form-label" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!!f.rejoinee} onChange={(e) => set('rejoinee', e.target.checked)} /> Rejoinee</label></div>
        <div className="form-row"><label className="form-label">Previous emp ID</label>{I('previousEmpId')}</div>
      </div>
      <div className="section-label">Contact & address</div>
      <div className="field-grid">
        <div className="form-row"><label className="form-label">Email</label>{I('email', { type: 'email' })}</div>
        <div className="form-row"><label className="form-label">Phone</label>{I('phone')}</div>
        <div className="form-row"><label className="form-label">Mobile</label>{I('mobile')}</div>
        <div className="form-row"><label className="form-label">STD code</label>{I('stdCode')}</div>
        <div className="form-row"><label className="form-label">Address line 1</label>{I('addrLine1')}</div>
        <div className="form-row"><label className="form-label">Address line 2</label>{I('addrLine2')}</div>
        <div className="form-row"><label className="form-label">City</label>{I('addrCity')}</div>
        <div className="form-row"><label className="form-label">State</label>{I('addrState')}</div>
        <div className="form-row"><label className="form-label">ZIP</label>{I('addrZip')}</div>
      </div>
      <div className="section-label">Bank</div>
      <div className="field-grid">
        <div className="form-row"><label className="form-label">Account</label>{I('bankAccount')}</div>
        <div className="form-row"><label className="form-label">Bank name</label>{I('bankName')}</div>
        <div className="form-row"><label className="form-label">IFSC</label>{I('bankIfsc')}</div>
      </div>
      <div className="section-label">Statutory (ESI / PF / PT)</div>
      <div className="field-grid">
        <div className="form-row"><label className="form-label" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!!f.esiApplicable} onChange={(e) => set('esiApplicable', e.target.checked)} /> ESI applicable</label></div>
        <div className="form-row"><label className="form-label">ESI number</label>{I('esiNumber')}</div>
        <div className="form-row"><label className="form-label">ESI dispensary</label>{I('esiDispensary')}</div>
        <div className="form-row"><label className="form-label" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!!f.pfApplicable} onChange={(e) => set('pfApplicable', e.target.checked)} /> PF applicable</label></div>
        <div className="form-row"><label className="form-label">PF number</label>{I('pfNumber')}</div>
        <div className="form-row"><label className="form-label">PF file number</label>{I('pfFileNumber')}</div>
        <div className="form-row"><label className="form-label">UAN</label>{I('pfUan')}</div>
        <div className="form-row"><label className="form-label" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!!f.pfRestrictPF} onChange={(e) => set('pfRestrictPF', e.target.checked)} /> Restrict PF</label></div>
        <div className="form-row"><label className="form-label" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!!f.pfZeroPension} onChange={(e) => set('pfZeroPension', e.target.checked)} /> Zero pension</label></div>
        <div className="form-row"><label className="form-label" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!!f.zeroPT} onChange={(e) => set('zeroPT', e.target.checked)} /> Zero PT</label></div>
        <div className="form-row"><label className="form-label">PAN</label>{I('pan')}</div>
        <div className="form-row"><label className="form-label">Ward / circle</label>{I('wardCircle')}</div>
        <div className="form-row"><label className="form-label">Director</label>{I('director')}</div>
        <div className="form-row"><label className="form-label">Aadhar</label>{I('aadhar')}</div>
      </div>
      <div className="form-row"><label className="form-label">Remarks</label><textarea className="form-input" value={f.remarks ?? ''} onChange={(e) => set('remarks', e.target.value)} /></div>

      {canLogin && (
        <>
          <div className="section-label">{!isCreate && !f.loginId ? 'Add login (optional — no login linked yet)' : 'Login (restricted)'}</div>
          <div className="field-grid">
            <div className="form-row"><label className="form-label" htmlFor="hr-loginEmail">Login email {isCreate ? '*' : ''}</label>{I('loginEmail', { type: 'email', required: isCreate })}</div>
            <div className="form-row"><label className="form-label" htmlFor="hr-loginPassword">{isCreate ? 'Password *' : 'New password'}</label>{I('loginPassword', { type: 'password', required: isCreate, minLength: 8, autoComplete: 'new-password', placeholder: isCreate ? undefined : 'Leave blank to keep current' })}</div>
            <div className="form-row">
              <label className="form-label" htmlFor="hr-loginRole">Role {isCreate ? '*' : ''}</label>
              <select id="hr-loginRole" className="filter-select" style={{ width: '100%' }} value={f.loginRole ?? ''} onChange={(e) => set('loginRole', e.target.value)} required={isCreate} disabled={!isCreate && !!lockLoginRole} title={!isCreate && lockLoginRole ? 'You cannot change your own role.' : undefined}>
                <option value="">Select role</option>
                {(bootstrap?.roles ?? []).filter(r => bootstrap?.role?.key !== 'hr' || !['client','architect'].includes(r.key)).map((r) => (
                  <option key={r.key ?? r.value ?? r} value={r.key ?? r.value ?? r}>
                    {r.label ?? r.key ?? r}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </>
      )}

      {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
      <button type="submit" className="btn-primary" disabled={save.isPending}>
        {save.isPending ? 'Saving…' : 'Save employee'}
      </button>
    </form>
  );
}

// Changes the linked login's role (e.g. Peer Reviewer -> Engineer / Drafter).
// The employee edit form only provisions logins on create, so role changes
// are saved here straight to the user record.
function LoginRoleEditor({ bootstrap, login, loginId, onSaved }) {
  const [role, setRole] = useState(login.role ?? '');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const save = useMutation({
    mutationFn: () => usersApi.update(loginId, { role }),
    onSuccess: () => { setErr(''); setMsg('Role updated. It applies the next time they sign in.'); onSaved?.(); },
    onError: (e) => { setMsg(''); setErr(e.message); },
  });
  const hr = bootstrap?.role?.key === 'hr';
  const options = (bootstrap?.roles ?? []).filter((r) => !hr || !['client', 'architect'].includes(r.key));
  return (
    <div className="form-row">
      <label className="form-label" htmlFor="hr-linked-role">Role</label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <select id="hr-linked-role" className="filter-select" value={role} onChange={(e) => { setRole(e.target.value); setMsg(''); setErr(''); }}>
          {!options.some((r) => r.key === role) && <option value={role}>{role}</option>}
          {options.map((r) => <option key={r.key} value={r.key}>{r.label ?? r.key}</option>)}
        </select>
        <button type="button" className="approve-btn" disabled={save.isPending || role === login.role} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving…' : 'Save role'}
        </button>
      </div>
      {msg && <p role="status" style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>{msg}</p>}
      {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
    </div>
  );
}

// 15 Dec 2026: superuser-only review of employee records that look like the same person.
// "Keep this record" moves the other record's links and login onto it and removes the other.
function DuplicatesPanel() {
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState(null); // { keep, drop }
  const [err, setErr] = useState('');
  const groupsQ = useQuery({ queryKey: ['employee-duplicates'], queryFn: employeesApi.duplicates });
  const merge = useMutation({
    mutationFn: ({ keep, drop }) => employeesApi.merge(drop._id, keep._id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employee-duplicates'] });
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['employees-dir'] });
    },
    onError: (e) => setErr(e.message),
  });
  const groups = groupsQ.data?.groups ?? [];
  if (groupsQ.isLoading || groupsQ.isError || groups.length === 0) return null;
  return (
    <Panel title="Possible duplicates" sub="Records with the same name. Keep one: the others' links and login move onto it and the others are removed.">
      {groups.map((g) => (
        <div key={g.key} style={{ marginBottom: 14 }}>
          <div className="section-label">{g.name}</div>
          <DataTable
            columns={[
              { key: 'empId', label: 'Emp ID', render: (e) => e.empId ?? '—' },
              { key: 'designation', label: 'Designation', render: (e) => e.designation || '—' },
              { key: 'branch', label: 'Branch', render: (e) => e.branch || '—' },
              { key: 'email', label: 'Email', render: (e) => e.email || '—' },
              { key: 'status', label: 'Status', render: (e) => <StatusPill tone={statusTone(e.status)}>{e.status ?? '—'}</StatusPill> },
              { key: 'login', label: 'Login', render: (e) => e.login?.email ?? 'None' },
              { key: 'references', label: 'Linked records', render: (e) => e.references },
              {
                key: 'keep',
                label: '',
                render: (e) => (
                  <button
                    type="button"
                    className="approve-btn"
                    onClick={() => { setErr(''); setConfirm({ keep: e, drop: g.employees.filter((o) => o._id !== e._id) }); }}
                  >
                    Keep this record, remove the others
                  </button>
                ),
              },
            ]}
            rows={g.employees}
            emptyText="No records."
          />
        </div>
      ))}
      {confirm && (
        <Modal title="Remove duplicate record" onClose={() => { setConfirm(null); setErr(''); }}>
          <p style={{ fontSize: 13 }}>
            Keep {confirm.keep.name} ({confirm.keep.empId}) and permanently remove {confirm.drop.map((d) => d.empId).join(', ')}?
            Team memberships, allocations, work entries and every other record linked to the removed
            {confirm.drop.length > 1 ? ' records move' : ' record moves'} to {confirm.keep.empId}, and a login on the removed record moves across if {confirm.keep.empId} has none. This cannot be undone.
          </p>
          {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
            <button type="button" className="approve-btn" onClick={() => { setConfirm(null); setErr(''); }}>Cancel</button>
            <button
              type="button"
              className="btn-primary"
              disabled={merge.isPending}
              onClick={async () => {
                setErr('');
                for (const drop of confirm.drop) {
                  try { await merge.mutateAsync({ keep: confirm.keep, drop }); } catch { return; }
                }
                setConfirm(null);
              }}
            >
              {merge.isPending ? 'Merging…' : 'Remove duplicate'}
            </button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}

function ManageTab({ bootstrap }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [branch, setBranch] = useState('');
  const [department, setDepartment] = useState('');
  const [status, setStatus] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [profileId, setProfileId] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmMode, setConfirmMode] = useState(null);
  const [leavingDate, setLeavingDate] = useState(new Date().toISOString().slice(0, 10));
  const [leavingReason, setLeavingReason] = useState('');
  const [toggleErr, setToggleErr] = useState('');

  const meQ = useQuery({ queryKey: ['me'], queryFn: meApi });
  const me = meQ.data?.user ?? null;

  const dir = useQuery({
    queryKey: ['employees', { search, branch, department, status }],
    queryFn: () => employeesApi.list({ search, branch, department, status }),
  });
  const filters = useQuery({ queryKey: ['employees-filters'], queryFn: employeesApi.filters });
  const profile = useQuery({
    queryKey: ['employee', profileId],
    queryFn: () => employeesApi.get(profileId),
    enabled: !!profileId,
  });

  const items = dir.data?.items ?? [];

  // Coupled activate/deactivate: employee status + linked login isActive
  // move together so an exited employee cannot still sign in.
  const toggle = useMutation({
    mutationFn: async ({ emp, loginId, activate, leavingDate: ld, leavingReason: lr }) => {
      const updated = await employeesApi.update(emp._id ?? emp.id, {
        status: activate ? 'Active' : 'Exited',
        ...(activate ? {} : { leavingDate: ld || undefined, leavingReason: lr || undefined }),
      });
      if (loginId) {
        try {
          await usersApi.update(loginId, { isActive: activate });
        } catch (loginErr) {
          const err = new Error(
            activate
              ? `Employee activated, but re-enabling the login failed: ${loginErr.message}`
              : `Employee marked exited, but disabling the login failed: ${loginErr.message}`,
          );
          err.employeeUpdated = updated;
          throw err;
        }
      }
      return updated;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['employee', profileId] });
      queryClient.invalidateQueries({ queryKey: ['employees-dir'] });
      setConfirmMode(null);
      setLeavingReason('');
      setToggleErr('');
    },
    onError: (e) => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['employee', profileId] });
      setToggleErr(e.message);
    },
  });

  return (
    <>
      {bootstrap?.role?.key === 'superuser' && <DuplicatesPanel />}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <input className="form-input" style={{ maxWidth: 220 }} placeholder="Search employees" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="filter-select" value={branch} onChange={(e) => setBranch(e.target.value)}>
          <option value="">All branches</option>
          {(filters.data?.branches ?? []).map((b) => (<option key={b} value={b}>{b}</option>))}
        </select>
        <select className="filter-select" value={department} onChange={(e) => setDepartment(e.target.value)}>
          <option value="">All departments</option>
          {(filters.data?.departments ?? []).map((d) => (<option key={d} value={d}>{d}</option>))}
        </select>
        <select className="filter-select" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {EMP_STATUSES.map((s) => (<option key={s} value={s}>{s}</option>))}
        </select>
        <button type="button" className="btn-primary" onClick={() => setAddOpen(true)}>Add employee</button>
      </div>
      {dir.isError ? (
        <div className="login-error" role="alert" style={{ display: 'block' }}>{dir.error.message}</div>
      ) : dir.isLoading ? (
        <EmptyState text="Loading…" />
      ) : (
        <DataTable
          columns={[
            { key: 'name', label: 'Employee', render: empFullName },
            { key: 'empId', label: 'Emp ID', render: (e) => e.empId ?? '—' },
            { key: 'designation', label: 'Designation' },
            { key: 'department', label: 'Department' },
            { key: 'branch', label: 'Branch' },
            { key: 'status', label: 'Status', render: (e) => <StatusPill tone={statusTone(e.status)}>{e.status ?? '—'}</StatusPill> },
          ]}
          rows={items}
          emptyText="No employees match these filters."
          onRowClick={(e) => setProfileId(e._id ?? e.id)}
        />
      )}
      {addOpen && (
        <Modal title="Add employee" wide onClose={() => setAddOpen(false)}>
          <EmployeeForm
            bootstrap={bootstrap}
            heading="Payroll form — all sections"
            onDone={() => {
              setAddOpen(false);
              queryClient.invalidateQueries({ queryKey: ['employees'] });
            }}
          />
        </Modal>
      )}
      {profileId && (
        <Modal title="Employee profile" wide onClose={() => { setProfileId(null); setToggleErr(''); }}>
          {profile.isLoading ? (
            <EmptyState text="Loading…" />
          ) : profile.isError ? (
            <div className="login-error" role="alert" style={{ display: 'block' }}>{profile.error.message}</div>
          ) : (
            (() => {
              const emp = profile.data?.employee ?? {};
              const login = emp.user ?? null;
              const loginId = login?._id ?? login?.id ?? (typeof login === 'string' ? login : null);
              const isExited = String(emp.status ?? '').toLowerCase() === 'exited';
              const isSelf =
                (me?.id && loginId && String(me.id) === String(loginId)) ||
                (me?.employee && (emp._id ?? emp.id) && String(me.employee) === String(emp._id ?? emp.id));
              return (
                <>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                    <button type="button" className="approve-btn" onClick={() => setEditOpen(true)}>Edit details</button>
                    <button
                      type="button"
                      className="approve-btn"
                      disabled={toggle.isPending || !!isSelf}
                      title={isSelf ? 'You cannot deactivate your own login.' : undefined}
                      onClick={() => {
                        setToggleErr('');
                        setLeavingDate(new Date().toISOString().slice(0, 10));
                        setLeavingReason('');
                        setConfirmMode(isExited ? 'activate' : 'deactivate');
                      }}
                    >
                      {isExited ? 'Activate' : 'Deactivate'}
                    </button>
                  </div>
                  {isSelf && (
                    <p style={{ fontSize: 12, color: 'var(--ink-muted)' }}>This is your own account — activation cannot be changed here.</p>
                  )}
                  <div className="field-grid">
                    <Field label="Name" value={empFullName(emp)} />
                    <Field label="Emp ID" value={emp.empId} mono />
                    <Field label="Designation" value={emp.designation} />
                    <Field label="Department" value={departmentLabel(emp.department)} />
                    <Field label="Branch" value={emp.branch} />
                    <Field label="Date of joining" value={emp.dateOfJoining} />
                    <Field label="Email" value={emp.email} />
                    <Field label="Mobile" value={emp.mobile} />
                    <Field label="Status" value={emp.status} />
                  </div>
                  <EmployeeDocuments empId={emp._id ?? emp.id} docs={emp.documents ?? []} />
                  <div className="section-label" style={{ marginTop: 12 }}>Linked login</div>
                  {!login ? (
                    <>
                      <EmptyState text="No login linked to this employee." />
                      {LOGIN_ROLES.has(bootstrap?.role?.key) && (
                        <button type="button" className="approve-btn" onClick={() => setEditOpen(true)}>Add login</button>
                      )}
                    </>
                  ) : (
                    <div className="field-grid">
                      <Field label="Email" value={login.email} />
                      {LOGIN_ROLES.has(bootstrap?.role?.key) && loginId && !isSelf
                        ? <LoginRoleEditor key={`${loginId}:${login.role}`} bootstrap={bootstrap} login={login} loginId={loginId} onSaved={() => {
                          queryClient.invalidateQueries({ queryKey: ['employee', profileId] });
                          queryClient.invalidateQueries({ queryKey: ['employees'] });
                        }} />
                        : <Field label="Role" value={login.role} />}
                      <Field label="Active" value={String(login.isActive)} />
                    </div>
                  )}
                  {toggleErr && <div className="login-error" role="alert" style={{ display: 'block' }}>{toggleErr}</div>}
                </>
              );
            })()
          )}
        </Modal>
      )}
      {editOpen && profileId && !profile.isLoading && !profile.isError && (
        <Modal title="Edit employee" wide onClose={() => setEditOpen(false)}>
          <EmployeeForm
            key={String(profileId)}
            bootstrap={bootstrap}
            heading="Edit all sections"
            hideImport
            lockLoginRole={(() => {
              const emp = profile.data?.employee ?? {};
              const login = emp.user ?? null;
              const lid = login?._id ?? login?.id ?? (typeof login === 'string' ? login : null);
              return !!((me?.id && lid && String(me.id) === String(lid)) ||
                (me?.employee && (emp._id ?? emp.id) && String(me.employee) === String(emp._id ?? emp.id)));
            })()}
            initial={(() => {
              const emp = profile.data?.employee ?? {};
              const login = emp.user && typeof emp.user === 'object' ? emp.user : null;
              return {
                ...empToForm(emp),
                ...(login ? { loginId: login._id ?? login.id, loginEmail: login.email ?? '', loginRole: login.role ?? '' } : {}),
              };
            })()}
            onDone={() => {
              setEditOpen(false);
              queryClient.invalidateQueries({ queryKey: ['employees'] });
              queryClient.invalidateQueries({ queryKey: ['employee', profileId] });
              queryClient.invalidateQueries({ queryKey: ['employees-dir'] });
            }}
          />
        </Modal>
      )}
      {confirmMode && profileId && !profile.isLoading && !profile.isError && (
        <Modal
          title={confirmMode === 'deactivate' ? 'Deactivate employee' : 'Activate employee'}
          onClose={() => { setConfirmMode(null); setToggleErr(''); }}
        >
          {(() => {
            const emp = profile.data?.employee ?? {};
            const login = emp.user ?? null;
            const loginId = login?._id ?? login?.id ?? (typeof login === 'string' ? login : null);
            const name = empFullName(emp);
            return (
              <>
                <p style={{ fontSize: 13 }}>
                  {confirmMode === 'deactivate'
                    ? `Deactivate ${name}? HR status becomes Exited and their login will be disabled — they cannot sign in.`
                    : `Activate ${name}? HR status becomes Active and their login will be re-enabled.`}
                </p>
                {!loginId && (
                  <p style={{ fontSize: 12, color: 'var(--ink-muted)' }}>No login linked — HR status only.</p>
                )}
                {confirmMode === 'deactivate' && (
                  <>
                    <div className="form-row">
                      <label className="form-label">Leaving date</label>
                      <input className="form-input" type="date" value={leavingDate} onChange={(e) => setLeavingDate(e.target.value)} />
                    </div>
                    <div className="form-row">
                      <label className="form-label">Leaving reason *</label>
                      <input className="form-input" value={leavingReason} onChange={(e) => setLeavingReason(e.target.value)} placeholder="e.g. Resigned" />
                    </div>
                  </>
                )}
                {toggleErr && <div className="login-error" role="alert" style={{ display: 'block' }}>{toggleErr}</div>}
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
                  <button type="button" className="approve-btn" onClick={() => { setConfirmMode(null); setToggleErr(''); }}>Cancel</button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={toggle.isPending || (confirmMode === 'deactivate' && !leavingReason.trim())}
                    onClick={() => toggle.mutate({
                      emp,
                      loginId,
                      activate: confirmMode === 'activate',
                      leavingDate,
                      leavingReason: leavingReason.trim(),
                    })}
                  >
                    {toggle.isPending ? 'Saving…' : confirmMode === 'deactivate' ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              </>
            );
          })()}
        </Modal>
      )}
    </>
  );
}

function EmployeeDocuments({ empId, docs }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function upload(e) {
    e.preventDefault();
    if (!file) {
      setErr('Choose a file first.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await docsApi.employeeDoc(empId, file, name);
      setName('');
      setFile(null);
      queryClient.invalidateQueries({ queryKey: ['employee', empId] });
      queryClient.invalidateQueries({ queryKey: ['employees'] });
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="section-label" style={{ marginTop: 12 }}>Documents</div>
      {(docs ?? []).length === 0 ? (
        <EmptyState text="No documents on file for this employee." />
      ) : (
        <DataTable
          columns={[
            { key: 'name', label: 'Document' },
            {
              key: 'at', label: 'Uploaded', render: (d) => (d.at ? String(d.at).slice(0, 10) : '—'),
            },
            {
              key: 'file', label: 'File', render: (d) => (d.file ? <a href={fileUrl(d.file)} download>Download</a> : '—'),
            },
          ]}
          rows={docs ?? []}
          emptyText="No documents on file for this employee."
        />
      )}
      <form onSubmit={upload} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
        <input
          className="form-input"
          style={{ maxWidth: 220 }}
          placeholder="Document name (e.g. Aadhaar)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button type="submit" className="approve-btn" disabled={busy}>
          {busy ? 'Uploading…' : 'Upload'}
        </button>
      </form>
      {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
    </>
  );
}

function fmtDoj(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  const day = String(d.getDate()).padStart(2, '0');
  const mon = d.toLocaleString('en-GB', { month: 'short' });
  return `${day}-${mon}-${d.getFullYear()}`;
}

function TrackTab() {
  const [selectedId, setSelectedId] = useState('');

  const allQ = useQuery({
    queryKey: ['employees-track-all'],
    queryFn: () => employeesApi.list({}),
    retry: false,
  });
  const employees = allQ.data?.items ?? [];
  const detailQ = useQuery({
    queryKey: ['employee', selectedId],
    queryFn: () => employeesApi.get(selectedId),
    enabled: !!selectedId,
  });
  const teamsQ = useQuery({
    queryKey: ['teams'],
    queryFn: teamsApi.list,
    enabled: !!selectedId,
  });
  const leaveQ = useQuery({
    queryKey: ['track-leave', selectedId],
    queryFn: () => leaveApi.list({ employee: selectedId }),
    enabled: !!selectedId,
  });
  const travelQ = useQuery({
    queryKey: ['track-travel', selectedId],
    queryFn: () => travelApi.list({ employee: selectedId }),
    enabled: !!selectedId,
  });
  const holidaysQ = useQuery({
    queryKey: ['holidays-track'],
    queryFn: () => holidaysApi.list({}),
    retry: false,
    enabled: !!selectedId,
  });
  const employeeMeetingsQ = useQuery({
    queryKey: ['hr-employee-meetings', selectedId],
    queryFn: () => employeeMeetingsApi.list({ employee: selectedId }),
    enabled: !!selectedId,
  });

  const emp = detailQ.data?.employee ?? null;
  const empName = emp ? ([emp.firstName, emp.lastName].filter(Boolean).join(' ') || emp.empId) : '';
  const teams = teamsQ.data?.items ?? [];
  const memberships = useMemo(() => {
    if (!selectedId || !teamsQ.data?.items) return [];
    return teamsQ.data.items.filter((t) =>
      (t.members ?? []).some((m) => {
        const eid = typeof m.employee === 'object' ? (m.employee?._id ?? m.employee?.id) : m.employee;
        return String(eid) === String(selectedId);
      }),
    );
  }, [teamsQ.data, selectedId]);
  const leadTeams = useMemo(() => {
    if (!selectedId || !teamsQ.data?.items) return [];
    return teamsQ.data.items.filter((t) => {
      const lead = t.lead;
      const lid = typeof lead === 'object' ? (lead?._id ?? lead?.id) : lead;
      return String(lid) === String(selectedId);
    });
  }, [teamsQ.data, selectedId]);
  const currentTeam = leadTeams[0] ?? memberships[0] ?? null;
  const currentTeamLabel = currentTeam
    ? leadTeams.length > 0
      ? `Leads own team, ${currentTeam.service ?? currentTeam.name ?? ''}`.trim()
      : (currentTeam.service ?? currentTeam.name ?? '')
    : '—';
  const activeProject = currentTeam?.projects?.[0];
  const activeProjectLabel = typeof activeProject === 'object'
    ? (activeProject?.name ?? activeProject?.code ?? '—')
    : (activeProject ?? '—');

  const empLeaves = leaveQ.data?.items ?? [];
  const year = String(new Date().getFullYear());
  const todayKey = new Date().toISOString().slice(0, 10);
  const upcomingHolidays = (holidaysQ.data?.items ?? []).filter((h) => {
    const d = String(h.date ?? '').slice(0, 10);
    return d && d.slice(0, 4) === year && d >= todayKey;
  }).length;
  const usedLeaveDays = empLeaves
    .filter((r) => String(r.status ?? '').toLowerCase() === 'approved' && String(r.from ?? r.createdAt ?? '').slice(0, 4) === year)
    .reduce((s, r) => s + (Number(r.days) || 0), 0);
  const leaveBalance = `${Math.max(0, upcomingHolidays - usedLeaveDays)} days`;

  const empTravels = travelQ.data?.items ?? [];
  const lastTravel = [...empTravels].sort((a, b) =>
    String(b.departureDate ?? b.createdAt ?? '').localeCompare(String(a.departureDate ?? a.createdAt ?? '')))[0] ?? null;
  const lastTravelLabel = lastTravel
    ? ([lastTravel.fromCity, lastTravel.toCity].filter(Boolean).join(' → ') || lastTravel.purpose || lastTravel.mode || '—')
    : 'None on record';

  return (
    <>
      <div className="form-row" style={{ maxWidth: 360 }}>
        <label className="form-label">Employee</label>
        <EmployeeSelect employees={employees}
          className="filter-select"
          style={{ width: '100%' }}
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
        >
          <option value="">Select employee</option>
          {employees.map((e) => {
            const name = [e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || '—';
            return (
              <option key={String(e._id ?? e.id)} value={String(e._id ?? e.id)}>
                {name}{e.empId ? ` — ${e.empId}` : ''}
              </option>
            );
          })}
        </EmployeeSelect>
      </div>
      {!selectedId ? (
        <EmptyState text="Pick an employee to see their track record." />
      ) : detailQ.isLoading ? (
        <EmptyState text="Loading…" />
      ) : detailQ.isError ? (
        <div className="login-error" role="alert" style={{ display: 'block' }}>{detailQ.error.message}</div>
      ) : (
        <>
          <Panel title="Joining and role">
            <div className="field-grid">
              <Field label="Joining date" value={emp?.dateOfJoining ? fmtDoj(emp.dateOfJoining) : null} />
              <Field label="Designation" value={emp?.designation} />
              <Field
                label="Branch / service"
                value={[emp?.branch, departmentLabel(emp?.department)].filter(Boolean).join(' / ') || null}
              />
              <Field label="Reporting manager" value={emp?.reportingManager} />
            </div>
          </Panel>
          <Panel title="Team and project history">
            <div className="field-grid">
              <Field label="Current team" value={teamsQ.isLoading ? 'Loading…' : currentTeamLabel} />
              <Field label="Active project" value={teamsQ.isLoading ? 'Loading…' : activeProjectLabel} />
              <Field label="Transfers / promotions" value="None on record" />
            </div>
          </Panel>
          <Panel title="Performance">
            <div className="field-grid">
              <Field label="Performance record" value={null} />
            </div>
          </Panel>
          <Panel title="Meeting history">
            {employeeMeetingsQ.isLoading ? (
              <EmptyState text="Loading…" />
            ) : employeeMeetingsQ.isError ? (
              <div className="login-error" role="alert" style={{ display: 'block' }}>{employeeMeetingsQ.error.message}</div>
            ) : (
              <DataTable
                columns={[
                  { key: 'date', label: 'Date', render: (r) => fmtMeetingDate(r.date) },
                  { key: 'type', label: 'Type' },
                  { key: 'topic', label: 'Topic' },
                  { key: 'conductedBy', label: 'Conducted by' },
                  { key: 'notes', label: 'Notes' },
                ]}
                rows={employeeMeetingsQ.data?.items ?? []}
                emptyText="No meetings recorded for this employee."
              />
            )}
          </Panel>
          <Panel title="Leave and travel history">
            <div className="field-grid">
              <Field
                label="Leave balance"
                value={(leaveQ.isLoading || holidaysQ.isLoading) ? 'Loading…' : leaveBalance}
              />
              <Field
                label="Last travel"
                value={travelQ.isLoading ? 'Loading…' : lastTravelLabel}
              />
            </div>
          </Panel>
        </>
      )}
    </>
  );
}

function RecruitmentTab({ bootstrap }) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState(null);
  const [status, setStatus] = useState('');
  const [err, setErr] = useState('');
  const roleKey = bootstrap?.role?.key ?? '';

  const listQ = useQuery({
    queryKey: ['recruitment'],
    queryFn: () => request('/api/work/recruitment'),
  });
  const items = listQ.data?.items ?? [];

  const setStatusMut = useMutation({
    mutationFn: ({ id, st }) =>
      request(`/api/work/recruitment/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: st }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recruitment'] });
      setSelected(null);
      setStatus('');
      setErr('');
    },
    onError: (e) => setErr(e.message),
  });

  if (!['hr', 'founding_director', 'working_director', 'executive_director'].includes(roleKey)) {
    return <EmptyState text="Recruitment requests are visible to HR and directors only." />;
  }

  return (
    <>
      <Panel title="Recruitment requests">
        {listQ.isLoading ? <EmptyState text="Loading…" /> : listQ.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{listQ.error.message}</div>
        ) : (
          <DataTable
            columns={[
              { key: 'role', label: 'Role', render: (r) => r.role ?? r.designation ?? r.title ?? '—' },
              { key: 'team', label: 'Team', render: (r) => r.team?.name ?? r.team ?? '—' },
              { key: 'count', label: 'Count', render: (r) => r.count ?? r.headcount ?? '—' },
              { key: 'status', label: 'Status', render: (r) => r.status ? <StatusPill tone={statusTone(r.status)}>{r.status}</StatusPill> : '—' },
            ]}
            rows={items}
            emptyText="No recruitment requests yet."
            onRowClick={(r) => {
              setSelected(r);
              setStatus(r.status ?? '');
              setErr('');
            }}
          />
        )}
      </Panel>
      {selected && (
        <Modal title="Update recruitment status" onClose={() => setSelected(null)}>
          <div className="form-row">
            <label className="form-label">Status</label>
            <select className="filter-select" style={{ width: '100%' }} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Select status</option>
              {['Open', 'In Progress', 'On Hold', 'Closed', 'Cancelled'].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
          <button
            type="button"
            className="btn-primary"
            disabled={setStatusMut.isPending || !status}
            onClick={() => setStatusMut.mutate({ id: selected._id ?? selected.id, st: status })}
          >
            {setStatusMut.isPending ? 'Saving…' : 'Save status'}
          </button>
        </Modal>
      )}
    </>
  );
}

function HrAttendanceLeaveTab() {
  const q = useQuery({ queryKey: ['hr-leaves-all'], queryFn: () => leaveApi.list({}) });
  const rows = q.data?.items ?? [];
  return (
    <>
      <AttendancePanel />
      <SignInOutPanel />
      <Panel title="Leave requests">
        {q.isLoading ? (
          <EmptyState text="Loading…" />
        ) : q.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{q.error.message}</div>
        ) : (
          <DataTable
            columns={[
              { key: 'employee', label: 'Employee', render: (r) => r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : '—' },
              { key: 'leaveType', label: 'Type', render: (r) => r.leaveType ?? '—' },
              { key: 'from', label: 'From', render: (r) => r.from ? String(r.from).slice(0, 10) : '—' },
              { key: 'to', label: 'To', render: (r) => r.to ? String(r.to).slice(0, 10) : '—' },
              { key: 'days', label: 'Days', render: (r) => r.days ?? '—' },
              { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
            ]}
            rows={rows}
            emptyText="No leave requests yet."
          />
        )}
      </Panel>
    </>
  );
}

function HrMeetingLogTab() {
  const queryClient = useQueryClient();
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [form, setForm] = useState({
    employee: '',
    date: new Date().toISOString().slice(0, 10),
    type: '1:1 check-in',
    topic: '',
    conductedBy: '',
    notes: '',
  });
  const employeesQ = useQuery({ queryKey: ['employees-dir'], queryFn: () => employeesApi.list({}) });
  const meQ = useQuery({ queryKey: ['me'], queryFn: meApi });
  const q = useQuery({
    queryKey: ['hr-employee-meeting-log', employeeFilter],
    queryFn: () => employeeMeetingsApi.list(employeeFilter ? { employee: employeeFilter } : {}),
  });
  const currentUserName = meQ.data?.user?.name ?? '';
  const save = useMutation({
    mutationFn: (body) => employeeMeetingsApi.create(body),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['hr-employee-meeting-log'] }),
        queryClient.invalidateQueries({ queryKey: ['hr-employee-meetings', form.employee] }),
      ]);
      setForm({
        employee: '',
        date: new Date().toISOString().slice(0, 10),
        type: '1:1 check-in',
        topic: '',
        conductedBy: '',
        notes: '',
      });
    },
  });
  const rows = q.data?.items ?? [];
  return (
    <>
      <Panel title="Log a meeting" sub="Recorded against the employee's record — visible in Track record too">
        {employeesQ.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{employeesQ.error.message}</div>
        ) : (
          <form
            className="field-grid"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate({ ...form, conductedBy: form.conductedBy || currentUserName });
            }}
          >
            <div className="form-row">
              <label className="form-label" htmlFor="hr-meeting-employee">Employee</label>
              <EmployeeSelect employees={(employeesQ.data?.items ?? [])}
                id="hr-meeting-employee"
                className="filter-select"
                value={form.employee}
                onChange={(e) => setForm((prev) => ({ ...prev, employee: e.target.value }))}
                required
              >
                <option value="">Select employee</option>
                {(employeesQ.data?.items ?? []).map((employee) => (
                  <option key={employee._id ?? employee.id} value={employee._id ?? employee.id}>
                    {empFullName(employee)}
                  </option>
                ))}
              </EmployeeSelect>
            </div>
            <div className="form-row">
              <label className="form-label" htmlFor="hr-meeting-date">Meeting date</label>
              <input
                id="hr-meeting-date"
                className="form-input"
                type="date"
                value={form.date}
                onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
                required
              />
            </div>
            <div className="form-row">
              <label className="form-label" htmlFor="hr-meeting-type">Meeting type</label>
              <select
                id="hr-meeting-type"
                className="filter-select"
                value={form.type}
                onChange={(e) => setForm((prev) => ({ ...prev, type: e.target.value }))}
              >
                {['1:1 check-in', 'Team meeting', 'Disciplinary', 'Performance review'].map((type) => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
            </div>
            <div className="form-row">
              <label className="form-label" htmlFor="hr-meeting-conducted-by">Conducted by</label>
              <input
                id="hr-meeting-conducted-by"
                className="form-input"
                value={form.conductedBy || currentUserName}
                onChange={(e) => setForm((prev) => ({ ...prev, conductedBy: e.target.value }))}
                required
              />
            </div>
            <div className="form-row">
              <label className="form-label" htmlFor="hr-meeting-topic">Topic / agenda</label>
              <input
                id="hr-meeting-topic"
                className="form-input"
                placeholder="e.g. Quarterly performance check-in"
                value={form.topic}
                onChange={(e) => setForm((prev) => ({ ...prev, topic: e.target.value }))}
                required
              />
            </div>
            <div className="form-row">
              <label className="form-label" htmlFor="hr-meeting-notes">Notes / outcome</label>
              <textarea
                id="hr-meeting-notes"
                className="form-input"
                placeholder="Key discussion points and outcome"
                value={form.notes}
                onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                required
                rows={3}
              />
            </div>
            {save.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{save.error.message}</div>}
            <button type="submit" className="btn-primary" disabled={save.isPending}>
              {save.isPending ? 'Logging…' : 'Log meeting'}
            </button>
          </form>
        )}
      </Panel>
      <Panel title="Meeting log">
        <div className="form-row" style={{ maxWidth: 320 }}>
          <label className="form-label" htmlFor="hr-meeting-filter">Employee</label>
          <EmployeeSelect employees={(employeesQ.data?.items ?? [])}
            id="hr-meeting-filter"
            className="filter-select"
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
          >
            <option value="">All employees</option>
            {(employeesQ.data?.items ?? []).map((employee) => (
              <option key={employee._id ?? employee.id} value={employee._id ?? employee.id}>
                {empFullName(employee)}
              </option>
            ))}
          </EmployeeSelect>
        </div>
        {q.isLoading ? (
          <EmptyState text="Loading…" />
        ) : q.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{q.error.message}</div>
        ) : (
          <DataTable
            columns={[
              { key: 'date', label: 'Date', render: (r) => fmtMeetingDate(r.date) },
              { key: 'employee', label: 'Employee', render: (r) => r.employee ? empFullName(r.employee) : '—' },
              { key: 'type', label: 'Type' },
              { key: 'topic', label: 'Topic' },
              { key: 'conductedBy', label: 'Conducted by' },
              { key: 'notes', label: 'Notes' },
            ]}
            rows={rows}
            emptyText="No meetings logged yet."
          />
        )}
      </Panel>
    </>
  );
}

function fmtShort(d) {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  const day = String(dt.getDate()).padStart(2, '0');
  const mon = dt.toLocaleString('en-GB', { month: 'short' });
  return `${day} ${mon} ${String(dt.getFullYear()).slice(2)}`;
}

function HrSupportTab() {
  const qc = useQueryClient();
  const [typeFilter, setTypeFilter] = useState('');
  const [edits, setEdits] = useState({});
  const q = useQuery({
    queryKey: ['hr-support'],
    queryFn: () => supportApi.list({}),
  });
  const save = useMutation({
    mutationFn: ({ id, body }) => supportApi.update(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-support'] });
      setEdits({});
    },
  });
  const items = q.data?.items ?? [];
  const byRecent = [...items].sort((a, b) =>
    String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
  const slips = byRecent.filter((r) => r.kind === 'salary-slip');
  const others = byRecent.filter((r) =>
    r.kind !== 'salary-slip' && (!typeFilter || r.kind === typeFilter));
  const editFor = (id) => edits[id] ?? {};
  const setEdit = (id, patch) => setEdits((prev) => ({ ...prev, [id]: { ...(prev[id] ?? {}), ...patch } }));
  const empNameOf = (e) => (e && typeof e === 'object'
    ? ([e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || '—')
    : '—');
  const kindLabel = (k) => (k ? k.charAt(0).toUpperCase() + k.slice(1) : '—');
  return (
    <>
      <Panel title="Salary slip requests" sub="Process and issue salary slips requested by employees">
        {q.isLoading ? (
          <EmptyState text="Loading…" />
        ) : q.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{q.error.message}</div>
        ) : (
          <DataTable
            columns={[
              { key: 'employee', label: 'Employee', render: (r) => empNameOf(r.employee) },
              { key: 'role', label: 'Role', render: (r) => r.employee?.designation ?? departmentLabel(r.employee?.department) ?? '—' },
              { key: 'month', label: 'Month', render: (r) => r.month ?? '—' },
              { key: 'requested', label: 'Requested on', render: (r) => fmtShort(r.createdAt) },
              { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status ?? '—'}</StatusPill> },
              { key: 'issued', label: 'Issued on', render: (r) => fmtShort(r.issuedAt) },
              {
                key: 'action',
                label: '',
                render: (r) => r.status === 'Issued'
                  ? <span style={{ color: 'var(--ink-faint)', fontSize: 12 }}>Done</span>
                  : (
                    <button
                      type="button"
                      className="approve-btn"
                      disabled={save.isPending}
                      onClick={() => save.mutate({ id: String(r._id ?? r.id), body: { status: 'Issued' } })}
                    >
                      Mark issued
                    </button>
                  ),
              },
            ]}
            rows={slips}
            emptyText="No salary slip requests yet."
          />
        )}
      </Panel>
      <Panel title="Complaints, suggestions & queries" sub="Categorize, assign to the concerned person/team, update status and add remarks — full history is kept per ticket">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <select className="filter-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">All types</option>
            <option value="complaint">Complaint</option>
            <option value="suggestion">Suggestion</option>
            <option value="query">Query</option>
          </select>
        </div>
        {q.isLoading ? (
          <EmptyState text="Loading…" />
        ) : q.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{q.error.message}</div>
        ) : (
          <DataTable
            columns={[
              { key: 'id', label: 'ID', render: (r) => String(r._id ?? r.id ?? '').slice(-6).toUpperCase() || '—' },
              { key: 'type', label: 'Type', render: (r) => kindLabel(r.kind) },
              { key: 'employee', label: 'Employee', render: (r) => empNameOf(r.employee) },
              { key: 'category', label: 'Category', render: (r) => r.category ?? '—' },
              { key: 'subject', label: 'Subject', render: (r) => r.subject ?? r.details ?? '—' },
              { key: 'submitted', label: 'Submitted', render: (r) => fmtShort(r.createdAt) },
              { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status ?? '—'}</StatusPill> },
              { key: 'assigned', label: 'Assigned to', render: (r) => r.assignedTo ?? '—' },
              {
                key: 'remark',
                label: 'Latest remark',
                render: (r) => (r.remarks ?? []).length > 0 ? r.remarks[r.remarks.length - 1].text ?? '—' : '—',
              },
              {
                key: 'add', label: '', render: (r) => {
                  const id = String(r._id ?? r.id);
                  const ed = editFor(id);
                  return (
                    <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <select
                        className="filter-select"
                        value={ed.status ?? r.status ?? ''}
                        onChange={(e) => setEdit(id, { status: e.target.value })}
                      >
                        {['Open', 'In Progress', 'Resolved'].map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                      <input
                        className="form-input"
                        style={{ maxWidth: 140 }}
                        placeholder="Assignee"
                        value={ed.assignedTo ?? r.assignedTo ?? ''}
                        onChange={(e) => setEdit(id, { assignedTo: e.target.value })}
                      />
                      <input
                        className="form-input"
                        style={{ maxWidth: 160 }}
                        placeholder="Remark"
                        value={ed.remark ?? ''}
                        onChange={(e) => setEdit(id, { remark: e.target.value })}
                      />
                      <button
                        type="button"
                        className="approve-btn"
                        disabled={save.isPending || Object.keys(ed).length === 0}
                        onClick={() => save.mutate({ id, body: { status: ed.status, assignedTo: ed.assignedTo, remark: ed.remark || undefined } })}
                      >
                        Add remark
                      </button>
                    </span>
                  );
                },
              },
            ]}
            rows={others}
            emptyText="No complaints, suggestions or queries yet."
          />
        )}
      </Panel>
      {save.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{save.error.message}</div>}
    </>
  );
}

const CAPACITY_SERVICES = ['Structural', 'Electrical', 'Mechanical', 'Plumbing', 'Fire', 'QS'];
// Department labels (Structure, PHE, HVAC, F&LS) resolve to the same service
// keys as the capacity list (Structural, Plumbing, Mechanical, Fire).
const deptKey = (d) => (serviceNames([d])[0] ?? '').toLowerCase() || '—';
const capacityTone = (c) => (c === 'Overloaded' ? 'rust' : c === 'Busy' ? 'amber' : 'forest');

function HrReportsTab() {
  const dir = useQuery({ queryKey: ['employees-dir'], queryFn: () => employeesApi.list({}) });
  const entries = useQuery({ queryKey: ['hr-work-entries'], queryFn: () => workEntriesApi.list({}) });
  const recruits = useQuery({ queryKey: ['recruitment-reports'], queryFn: () => request('/api/work/recruitment'), retry: false });
  const items = dir.data?.items ?? [];
  const total = dir.data?.total ?? items.length;
  const now = Date.now();
  const year = new Date().getFullYear();

  const tenures = items
    .map((e) => (e.dateOfJoining ? (now - new Date(e.dateOfJoining).getTime()) / (365.25 * 86400000) : null))
    .filter((t) => t != null && !Number.isNaN(t) && t >= 0);
  const avgTenure = tenures.length > 0 ? tenures.reduce((s, t) => s + t, 0) / tenures.length : 0;
  const exitedRows = items.filter((e) => {
    const s = String(e.status ?? '').toLowerCase();
    if (!['exited', 'relieved', 'resigned', 'terminated', 'inactive'].includes(s)) return false;
    const lv = e.leavingDate ? new Date(e.leavingDate).getFullYear() : null;
    return lv == null || lv === year;
  });
  const exitedYtd = exitedRows.length;
  const attrition = total > 0 ? (exitedYtd / total) * 100 : 0;
  const openRequests = (recruits.data?.items ?? [])
    .filter((r) => ['Submitted', 'Under Review'].includes(r.status));
  const openPositions = openRequests.reduce((s, r) => s + (Number(r.headcount) || 0), 0);
  const tenureOf = (e) => (e.dateOfJoining ? (now - new Date(e.dateOfJoining).getTime()) / (365.25 * 86400000) : -1);

  const byBranch = useMemo(() => {
    const m = new Map();
    for (const e of items) {
      const k = e.branch || '—';
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [dir.data]);
  const byService = useMemo(() => {
    const m = new Map();
    for (const e of items) {
      const k = departmentLabel(e.department) || '—';
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [dir.data]);

  const deptOf = useMemo(() => {
    const m = new Map(items.map((e) => [String(e._id ?? e.id), deptKey(e.department)]));
    return m;
  }, [dir.data]);
  const weekAgo = now - 7 * 86400000;
  const monthAgo = now - 30 * 86400000;
  const capacityRows = useMemo(() => {
    const all = entries.data?.items ?? [];
    return CAPACITY_SERVICES.map((svc) => {
      const key = deptKey(svc);
      const headcount = items.filter((e) => deptKey(e.department) === key).length;
      const recent = all.filter((en) => {
        if (deptOf.get(String(en.employee?._id ?? en.employee ?? '')) !== key) return false;
        const t = en.date ? new Date(en.date).getTime() : NaN;
        return !Number.isNaN(t) && t >= monthAgo;
      });
      const weekHours = recent
        .filter((en) => {
          const t = en.date ? new Date(en.date).getTime() : NaN;
          return !Number.isNaN(t) && t >= weekAgo;
        })
        .reduce((s, en) => s + (Number(en.hours) || 0), 0);
      const activeProjects = new Set(
        recent.map((en) => String(en.project?._id ?? en.project ?? '')).filter(Boolean),
      ).size;
      const load = headcount > 0 ? weekHours / headcount : 0;
      const capacity = load >= 7 ? 'Overloaded' : load >= 5.5 ? 'Busy' : 'Balanced';
      return { service: svc, headcount, activeProjects, load: Number(load.toFixed(1)), capacity };
    });
  }, [entries.data, deptOf, items, weekAgo, monthAgo]);

  const barOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
  };
  if (dir.isError) {
    return <div className="login-error" role="alert" style={{ display: 'block' }}>{dir.error.message}</div>;
  }
  return (
    <>
      <KpiDropGrid cards={[
        dropCard('tenure', 'Average tenure', 'blueprint', dir.isLoading ? '…' : `${avgTenure.toFixed(1)} yrs`, dir.isLoading ? undefined : items.filter((e) => tenureOf(e) >= 0), (e) => `${personName(e)} · ${tenureOf(e).toFixed(1)} yrs`),
        dropCard('attrition', 'Attrition (ytd)', 'amber', dir.isLoading ? '…' : `${attrition.toFixed(1)}%`, dir.isLoading ? undefined : exitedRows, empText, 'No exits this year'),
        dropCard('positions', 'Open positions', 'violet', recruits.isLoading ? '…' : openPositions, recruits.isLoading ? undefined : openRequests, (r) => `${r.position ?? 'Position'} · ${r.department ?? '—'} · ${Number(r.headcount) || 0}`, 'No open positions'),
      ]} />
      <Panel title="Headcount by branch">
        {dir.isLoading ? <EmptyState text="Loading…" /> : byBranch.length === 0 ? (
          <EmptyState text="No branch breakdown yet." />
        ) : (
          <div className="chart-wrap">
            <Bar
              data={{ labels: byBranch.map(([b]) => b), datasets: [{ data: byBranch.map(([, n]) => n) }] }}
              options={barOptions}
            />
          </div>
        )}
      </Panel>
      <Panel title="Headcount by service">
        {dir.isLoading ? <EmptyState text="Loading…" /> : byService.length === 0 ? (
          <EmptyState text="No service breakdown yet." />
        ) : (
          <div className="chart-wrap">
            <Bar
              data={{ labels: byService.map(([s]) => s), datasets: [{ data: byService.map(([, n]) => n) }] }}
              options={barOptions}
            />
          </div>
        )}
      </Panel>
      <Panel title="Team-wise capacity" sub="Headcount against active project load, for hiring and allocation planning">
        {dir.isLoading || entries.isLoading ? <EmptyState text="Loading…" /> : (
          <DataTable
            columns={[
              { key: 'service', label: 'Service' },
              { key: 'headcount', label: 'Headcount', render: (r) => r.headcount },
              { key: 'activeProjects', label: 'Active projects', render: (r) => r.activeProjects },
              { key: 'load', label: 'Load / person', render: (r) => r.load },
              { key: 'capacity', label: 'Capacity', render: (r) => <StatusPill tone={capacityTone(r.capacity)}>{r.capacity}</StatusPill> },
            ]}
            rows={capacityRows}
            emptyText="No capacity data yet."
          />
        )}
      </Panel>
    </>
  );
}

function ExternalAccessTab() {
  // Client / Architect portal logins. Externals are outside Datum, not
  // employees: these logins never create employee records and never appear
  // in headcount, attendance, or leave. Project assignment stays Admin-only
  // per project (Project Detail → Directory access).
  const qc = useQueryClient();
  const [f, setF] = useState({ name: '', email: '', password: '', role: 'client' });
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [resetFor, setResetFor] = useState(null);
  const [newPass, setNewPass] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const usersQ = useQuery({ queryKey: ['users-external'], queryFn: () => usersApi.list({}) });
  const rows = (usersQ.data?.items ?? []).filter((u) => u.role === 'client' || u.role === 'architect');

  const contactsQ = useQuery({
    queryKey: ['external-contact-search', q],
    queryFn: () => marketingApi.contacts.list({ search: q }),
    enabled: q.trim().length >= 2,
  });
  const hits = contactsQ.data?.items ?? [];

  function invalidate() {
    qc.invalidateQueries({ queryKey: ['users-external'] });
  }

  const create = useMutation({
    mutationFn: (body) => usersApi.createPortal(body),
    onSuccess: () => {
      invalidate();
      setF({ name: '', email: '', password: '', role: 'client' });
      setQ('');
      setErr('');
    },
    onError: (e) => setErr(e.message),
  });

  const save = useMutation({
    mutationFn: ({ id, body }) => usersApi.update(id, body),
    onSuccess: () => {
      invalidate();
      setResetFor(null);
      setNewPass('');
      setErr('');
    },
    onError: (e) => setErr(e.message),
  });

  function submit(e) {
    e.preventDefault();
    setErr('');
    if (!f.name.trim() || !f.email.trim() || !f.password) {
      setErr('Name, email and password are required.');
      return;
    }
    if (f.password.length < 8) {
      setErr('Password must be at least 8 characters.');
      return;
    }
    create.mutate({ name: f.name.trim(), email: f.email.trim(), password: f.password, role: f.role });
  }

  function pickContact(c) {
    if (c?.name && !f.name.trim()) setF((prev) => ({ ...prev, name: c.name }));
    if (c?.email) setF((prev) => ({ ...prev, email: c.email }));
    setQ('');
  }

  return (
    <>
      <Panel title="New external login" sub="Client / Architect portal access. No employee record is created.">
        <form onSubmit={submit}>
          <div className="field-grid">
            <div className="form-row">
              <label className="form-label" htmlFor="ext-role">Role</label>
              <select id="ext-role" className="filter-select" style={{ width: '100%' }} value={f.role} onChange={set('role')}>
                <option value="client">Client</option>
                <option value="architect">Architect</option>
              </select>
            </div>
            <div className="form-row">
              <label className="form-label">From contacts directory (optional)</label>
              <input
                className="form-input"
                placeholder="Search contacts to prefill…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          </div>
          {q.trim().length >= 2 && (
            <div className="location-results" style={{ marginBottom: 12 }}>
              {contactsQ.isLoading ? <div className="location-result-row">Searching…</div>
                : hits.length === 0 ? <div className="location-result-row">No matches.</div>
                  : hits.slice(0, 8).map((c) => (
                    <div
                      key={String(c._id ?? c.id ?? c.email)}
                      className="location-result-row"
                      role="button"
                      tabIndex={0}
                      onClick={() => pickContact(c)}
                      onKeyDown={(e) => { if (e.key === 'Enter') pickContact(c); }}
                    >
                      <b>{c.name}</b>{c.organization ? ` · ${c.organization}` : ''}{c.email ? ` · ${c.email}` : ''}
                    </div>
                  ))}
            </div>
          )}
          <div className="field-grid">
            <div className="form-row"><label className="form-label" htmlFor="ext-name">Name *</label><input id="ext-name" className="form-input" value={f.name} onChange={set('name')} /></div>
            <div className="form-row"><label className="form-label" htmlFor="ext-email">Email *</label><input id="ext-email" className="form-input" type="email" value={f.email} onChange={set('email')} /></div>
          </div>
          <div className="form-row" style={{ maxWidth: 320 }}>
            <label className="form-label" htmlFor="ext-password">Password * (min 8 characters)</label>
            <input id="ext-password" className="form-input" type="password" value={f.password} onChange={set('password')} />
          </div>
          {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
          <button type="submit" className="btn-primary" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create external login'}
          </button>
        </form>
      </Panel>
      <Panel title="External logins">
        {usersQ.isLoading ? (
          <EmptyState text="Loading…" />
        ) : usersQ.isError ? (
          <div className="login-error" role="alert" style={{ display: 'block' }}>{usersQ.error.message}</div>
        ) : (
          <DataTable
            columns={[
              { key: 'name', label: 'Name', render: (r) => r.name ?? '—' },
              { key: 'email', label: 'Email', render: (r) => r.email ?? '—' },
              { key: 'role', label: 'Role', render: (r) => <StatusPill status={r.role}>{r.role}</StatusPill> },
              { key: 'status', label: 'Status', render: (r) => (r.isActive === false ? 'Disabled' : 'Active') },
              {
                key: 'employee', label: 'Employee link', render: (r) => r.employee ? (
                  <span style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <StatusPill status="Needs Attention">Linked — unlink</StatusPill>
                    <button
                      type="button"
                      className="approve-btn"
                      disabled={save.isPending}
                      onClick={() => save.mutate({ id: String(r._id ?? r.id), body: { employeeId: null } })}
                    >
                      Unlink
                    </button>
                  </span>
                ) : '—',
              },
              {
                key: 'actions', label: 'Actions', render: (r) => {
                  const id = String(r._id ?? r.id);
                  return (
                    <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="approve-btn"
                        disabled={save.isPending}
                        onClick={() => save.mutate({ id, body: { isActive: r.isActive === false } })}
                      >
                        {r.isActive === false ? 'Enable' : 'Disable'}
                      </button>
                      <button type="button" className="approve-btn" onClick={() => { setResetFor(id); setNewPass(''); }}>
                        Reset password
                      </button>
                    </span>
                  );
                },
              },
            ]}
            rows={rows}
            emptyText="No client / architect logins yet."
          />
        )}
        {resetFor && (
          <form
            style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'end' }}
            onSubmit={(e) => {
              e.preventDefault();
              if (newPass.length < 8) {
                setErr('Password must be at least 8 characters.');
                return;
              }
              save.mutate({ id: resetFor, body: { password: newPass } });
            }}
          >
            <div className="form-row" style={{ maxWidth: 280, marginBottom: 0 }}>
              <label className="form-label">New password (min 8 characters)</label>
              <input className="form-input" type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
            </div>
            <button type="submit" className="btn-primary" disabled={save.isPending}>Save password</button>
            <button type="button" className="approve-btn" onClick={() => { setResetFor(null); setNewPass(''); }}>Cancel</button>
          </form>
        )}
      </Panel>
    </>
  );
}

export default function HRPage({ bootstrap }) {
  const roleKey = bootstrap?.role?.key ?? '';
  const isSuperuser = roleKey === 'superuser';
  const [tab, setTab] = useState(isSuperuser ? 'manage' : 'overview');
  const isDirector = DIRECTOR_ROLES.has(roleKey);
  const isHr = roleKey === 'hr';
  // External portal logins are provisioned by login-admin roles only.
  const canExternal = !isDirector && (isSuperuser || roleKey === 'admin_billing');
  const tabs = isSuperuser
    ? [
        { key: 'manage', label: 'Employee management' },
        { key: 'external', label: 'External access' },
      ]
    : isDirector
    ? [
        { key: 'overview', label: 'Overview' },
        { key: 'loginhours', label: 'Login Hours' },
        { key: 'travellog', label: 'Travel log' },
      ]
    : isHr
    ? [
        { key: 'overview', label: 'Overview' },
        { key: 'manage', label: 'Employee management' },
        { key: 'track', label: 'Track record' },
        { key: 'attendance', label: 'Attendance and leave' },
        { key: 'loginhours', label: 'Login Hours' },
        { key: 'travellog', label: 'Travel log' },
        { key: 'meetings', label: 'Meeting log' },
        { key: 'holidays', label: 'Holiday calendar' },
        { key: 'support', label: 'Employee support' },
        { key: 'recruitment', label: 'Recruitment requests' },
        { key: 'reports', label: 'Reports and analytics' },
      ]
    : [
        { key: 'overview', label: 'Overview' },
        { key: 'manage', label: 'Employee management' },
        { key: 'external', label: 'External access' },
        { key: 'track', label: 'Track record' },
        { key: 'recruitment', label: 'Recruitment' },
      ];
  // Associate/Technical Directors have no HR access (no nav entry, canAccess
  // false). Belt-and-braces: deny render even if the route is force-mounted.
  // Placed after hooks so hook order stays stable.
  if (roleKey === 'associate_director' || roleKey === 'technical_director') {
    return (
      <>
        <div className="page-head">
          <div className="page-title">HR</div>
          <div className="page-sub">Employee records and workforce administration, company-wide</div>
        </div>
        <Panel title="Access denied">
          <EmptyState text="You do not have access to this area." />
        </Panel>
      </>
    );
  }
  return (
    <>
      <div className="page-head">
        <div className="page-title">HR</div>
        <div className="page-sub">Employee records and workforce administration, company-wide</div>
      </div>
      <Tabs
        tabs={tabs}
        active={tab}
        onChange={setTab}
      />
      {tab === 'overview' && (isDirector ? <DirectorOverviewTab /> : <OverviewTab />)}
      {!isDirector && tab === 'manage' && <ManageTab bootstrap={bootstrap} />}
      {canExternal && tab === 'external' && <ExternalAccessTab />}
      {!isDirector && tab === 'track' && <TrackTab />}
      {!isDirector && tab === 'recruitment' && <RecruitmentTab bootstrap={bootstrap} />}
      {isDirector && tab === 'loginhours' && <DirectorLoginHoursTab />}
      {(isDirector || isHr) && tab === 'travellog' && <DirectorTravelLogTab showBookings={['manage', 'read'].includes(bootstrap?.capabilities?.travel)} />}
      {isHr && tab === 'holidays' && <DirectorHolidaysTab />}
      {isHr && tab === 'attendance' && <HrAttendanceLeaveTab />}
      {isHr && tab === 'loginhours' && <DirectorLoginHoursTab />}
      {isHr && tab === 'meetings' && <HrMeetingLogTab />}
      {isHr && tab === 'support' && <HrSupportTab />}
      {isHr && tab === 'reports' && <HrReportsTab />}
    </>
  );
}
