import { useMemo, useState } from 'react';
import { filterProjects } from '../lib/projectSearch.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  bootstrapApi,
  meApi,
  projectsApi,
  workEntriesApi,
} from '../lib/api.js';
import {
  drawingsApi,
  tasksApi,
  teamsMineApi,
} from '../lib/workApi.js';
import { holidaysApi, meetingsApi } from '../lib/phase4bApi.js';
import { transmittalsApi } from '../lib/phase3Api.js';
import { rfiApi } from '../lib/functionsApi.js';
import {
  MeetingDetailModal,
  ResponseBox,
  actionLabel,
  fmtDate as mtgFmtDate,
  idOf as mtgIdOf,
  isDueSoonAction,
  isOverdueAction,
  projLabel as mtgProjLabel,
} from '../components/MeetingsCommon.jsx';
import {
  SUPER_ROLES,
  isPendingLogout,
  performLogout,
  takePendingLogout,
} from '../lib/session.js';
import Panel from '../components/Panel.jsx';
import MyAbsencesPanel from '../components/meetings/MyAbsencesPanel.jsx';
import { displayStatus, splitMeetings } from '../lib/meetingsLogic.js';
import ExtraHoursReasonField, { EXTRA_HOURS_AT, extraHoursRequired, isSundayKey } from '../components/ExtraHoursReasonField.jsx';
import { useLoggedHours } from '../lib/loggedHours.js';
import ProjectDeliverables from '../components/ProjectDeliverables.jsx';
import { DRAWING_SUBMITTED, drawingSubmissionLabel } from '../lib/drawingStatus.js';
import Tabs from '../components/Tabs.jsx';
import DataTable from '../components/DataTable.jsx';
import StatusPill, { statusTone } from '../components/StatusPill.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Field from '../components/Field.jsx';
import KpiCard from '../components/KpiCard.jsx';
import KpiDropGrid from '../components/KpiDropGrid.jsx';
import FollowUpsAssignedToMe from '../components/FollowUpsAssignedToMe.jsx';

const EMPTY_LIST = [];

function toneFor(status) {
  const s = String(status ?? '').toLowerCase().replace(/[\s_]+/g, '');
  if (s === 'open') return 'amber';
  if (s === 'resubmitted') return 'teal';
  if (s === 'cleared') return 'forest';
  if (s === 'submitted') return 'teal';
  if (s === 'inprogress' || s === 'in-progress') return 'blueprint';
  return statusTone(status);
}
function wuDisplay(e) {
  return e?.wuNo ?? e?.refNo ?? '—';
}
function isSuperRole(r) {
  return SUPER_ROLES.includes(r);
}
function projLabel(p) {
  if (!p) return '—';
  if (typeof p === 'string') return p;
  return p.name ?? p.code ?? '—';
}
// Summary-card dropdowns for the meetings tab: one row per counted record.
const meetingCard = (key, label, accent, list) => ({
  key, label, accent, value: list.length, empty: 'No meetings',
  rows: list.map((m, i) => ({ key: i, pid: m.project?._id ?? '', project: m.project?._id ? m.project : undefined, what: `${m.title ?? 'Meeting'} · ${displayDate(m.date)}` })),
});
const actionCard = (key, label, accent, list) => ({
  key, label, accent, value: list.length, empty: 'No action items',
  rows: list.map((a, i) => ({ key: i, what: [a.text ?? 'Action item', a.meetingTitle, a.meetingProject].filter(Boolean).join(' · ') })),
});
function fmtDate(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toISOString().slice(0, 10);
}
function displayDate(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });
}
function stageName(stage) {
  return ({
    CD: 'Concept',
    SD: 'Schematic',
    DD: 'Design development',
    TD: 'Tender',
    GFC: 'GFC',
  })[String(stage ?? '').toUpperCase()] ?? stage ?? '—';
}
function projectIdOf(value) {
  return idOf(value?._id ?? value?.id ?? value);
}
function projectTaskOpen(task) {
  return !['approved', 'submitted', 'completed', 'cleared', 'done'].includes(
    String(task.status ?? '').toLowerCase(),
  );
}
function updateStatusLabel(status) {
  const normalized = String(status ?? '').toLowerCase();
  if (normalized === 'pending') return 'Pending review';
  if (normalized === 'needs attention') return 'Revise';
  return status ?? '—';
}
function daysSince(v) {
  if (!v) return '—';
  const date = new Date(v);
  if (Number.isNaN(date.getTime())) return '—';
  return `${Math.max(0, Math.ceil((Date.now() - date.getTime()) / 86400000))}d`;
}

// 19 Dec 2026 (S13): an Internal Team item shows "Internal Team · <team>".
function awaitingOnLabel(r) {
  if (r?.assignedTo === 'Internal Team' && r.team) return `Internal Team · ${r.team}`;
  return r?.assignedTo ?? r?.raisedBy?.role ?? 'External';
}
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}
function idOf(v) {
  if (v == null) return '';
  if (typeof v === 'object') return String(v._id ?? v.id ?? '');
  return String(v);
}
function useBootstrapProp(prop) {
  const q = useQuery({ queryKey: ['bootstrap'], queryFn: bootstrapApi, enabled: !prop });
  return prop ?? q.data ?? null;
}

export function UpdateProgressForm({ ptlProjects, hierarchyProjects = [], allProjects = [], activeProjects, myTasks = [], teams = [] }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [project, setProject] = useState('');
  const [projectSearch, setProjectSearch] = useState('');
  const [assignedId, setAssignedId] = useState('');
  const [hours, setHours] = useState('');
  const [drawing, setDrawing] = useState('');
  const [taskActivity, setTaskActivity] = useState('');
  const [otherRows, setOtherRows] = useState([]);
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(todayISO());
  const [extraHoursReason, setExtraHoursReason] = useState('');
  const [err, setErr] = useState('');
  const [showTeam, setShowTeam] = useState(false);
  const pendingLogout = isPendingLogout();
  // Day's extra-hours threshold mirrors EXTRA_HOURS_THRESHOLD in
  // api/src/config/attendance.js; the server enforces it as well.
  const totalHours =
    (Number(hours) || 0) +
    otherRows.reduce((s, r) => s + (Number(r.hours) || 0), 0);
  // The server also counts hours already logged on this date.
  const loggedToday = useLoggedHours(date);
  const dayTotal = totalHours + loggedToday;

  // 03 Dec 2026: "Projects under my PTL" = my team projects + everything allotted up
  // my TL's reporting hierarchy; "Add other projects" = the remaining projects I
  // can access. No project appears in both lists.
  // 07 Dec 2026: "Add other projects" = every running DT-MIS project except the ones
  // already assigned to me (Projects under my PTL); one search box filters both lists
  // by project name, code or job number.
  const pid = (p) => String(p?._id ?? p?.id ?? '');
  const underPtl = useMemo(
    () => [...new Map([...(ptlProjects ?? []), ...(hierarchyProjects ?? [])].map((p) => [pid(p), p])).values()]
      .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''))),
    [ptlProjects, hierarchyProjects],
  );
  const otherProjects = useMemo(() => {
    const taken = new Set(underPtl.map(pid));
    return [...new Map([...(activeProjects ?? []), ...(allProjects ?? [])].filter((p) => !taken.has(pid(p))).map((p) => [pid(p), p])).values()]
      .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')));
  }, [underPtl, activeProjects, allProjects]);
  const searchText = projectSearch.trim().toLowerCase();
  const matchesSearch = (p) => !searchText
    || [p.name, p.code, p.jobNumber, p.clientName].some((v) => String(v ?? '').toLowerCase().includes(searchText));
  // The selected project stays in its list even when the search no longer matches it.
  const shownUnderPtl = underPtl.filter((p) => pid(p) === project || matchesSearch(p));
  const shownOther = otherProjects.filter((p) => pid(p) === project || matchesSearch(p));
  const selectedOption = [...underPtl, ...otherProjects, ...(activeProjects ?? [])].find((p) => pid(p) === project);
  const pickedOther = otherProjects.some((p) => pid(p) === project) && !underPtl.some((p) => pid(p) === project);
  const previewQ = useQuery({
    queryKey: ['project', project],
    queryFn: () => projectsApi.get(project),
    enabled: !!project,
  });
  const preview = previewQ.data?.project ?? previewQ.data?.item ?? previewQ.data ?? selectedOption ?? null;
  const projectTasks = (myTasks ?? []).filter((t) => String(t.project?._id ?? t.project?.id ?? t.project ?? '') === project);
  const selectedTask = projectTasks.find((t) => String(t._id ?? t.id) === assignedId) ?? null;
  const projectTeam = useMemo(() => {
    const lines = [];
    const team = (teams ?? []).find((tm) => (tm.projects ?? []).some((p) => String(p?._id ?? p?.id ?? p ?? '') === project));
    if (team) {
      const lead = team.lead && typeof team.lead === 'object'
        ? [team.lead.firstName, team.lead.lastName].filter(Boolean).join(' ')
        : '';
      // 21 Dec 2026: the team lead's name is not shown.
      for (const m of team.members ?? []) {
        const e = m.employee && typeof m.employee === 'object' ? m.employee : null;
        if (!e) continue;
        const name = [e.firstName, e.lastName].filter(Boolean).join(' ');
        if (!name || name === lead) continue;
        lines.push(`${name}${e.designation ? ` · ${e.designation}` : ''}`);
      }
    }
    return lines;
  }, [teams, project]);

  const create = useMutation({
    meta: { success: 'Submitted for team lead action.' },
    mutationFn: (body) => workEntriesApi.create(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-work-entries'] });
      queryClient.invalidateQueries({ queryKey: ['work-entries'] });
      setErr('');
      setAssignedId('');
      setHours('');
      setDrawing('');
      setTaskActivity('');
      setOtherRows([]);
      setNotes('');
      setExtraHoursReason('');
      if (takePendingLogout()) {
        performLogout(queryClient).finally(() => navigate('/'));
      }
    },
    onError: (e) => {
      setErr(e.message);
    },
  });

  function pickProject(id) {
    setProject(id);
    setAssignedId('');
    setShowTeam(false);
  }

  function handleSubmit(e) {
    e.preventDefault();
    setErr('');
    if (!project) {
      setErr('Select a project.');
      return;
    }
    const h = Number(hours);
    if (!hours || Number.isNaN(h) || h <= 0) {
      setErr('Hourly work handled must be greater than 0.');
      return;
    }
    if (!date) {
      setErr('Select a date.');
      return;
    }
    if (otherRows.some((r) => r.taskActivity.trim() && !(r.project && Number(r.hours) > 0))) {
      setErr('Select the project and enter its hours for each other project.');
      return;
    }
    const otherHours = otherRows
      .filter((r) => r.project && Number(r.hours) > 0)
      .map((r) => ({ project: r.project, hours: Number(r.hours), taskActivity: r.taskActivity.trim() || undefined }));
    const total = h + otherHours.reduce((s, r) => s + r.hours, 0);
    if (extraHoursRequired(total + loggedToday, date) && !extraHoursReason.trim()) {
      setErr(isSundayKey(date)
        ? 'A reason is required for working on a Sunday. Fill in "Reason for extra hours".'
        : `A reason is required for extra hours (over ${EXTRA_HOURS_AT}h in a day). Fill in "Reason for extra hours".`);
      return;
    }
    create.mutate({
      project,
      date,
      hours: h,
      stage: selectedTask?.stage || undefined,
      category: selectedTask ? 'Assigned Daily Work' : 'Hourly',
      deliverable: selectedTask?.deliverable || undefined,
      taskActivity: taskActivity.trim() || undefined,
      drawing: drawing.trim() || undefined,
      notes: notes.trim() || undefined,
      otherHours: otherHours.length > 0 ? otherHours : undefined,
      extraHoursReason: extraHoursReason.trim() || undefined,
    });
  }

  const optionLabel = (p) => `${p.name ?? '—'}${p.jobNumber ?? p.code ? ` (${p.jobNumber ?? p.code})` : ''}`;

  return (
    <>
      {pendingLogout && (
        <div className="login-error" role="alert" style={{ display: 'block', marginBottom: 12 }}>
          Mandatory hours pending: submitting today&apos;s update will complete sign-out.
        </div>
      )}
      <Panel title="1. Select project">
        <div className="form-row" style={{ marginBottom: 6 }}>
          <label className="form-label" htmlFor="mw-project-search">Search projects</label>
          <input
            id="mw-project-search"
            type="search"
            className="form-input"
            style={{ width: '100%' }}
            placeholder="Search by project name or code"
            value={projectSearch}
            onChange={(e) => setProjectSearch(e.target.value)}
          />
        </div>
        <div className="field-grid">
          <div className="form-row" style={{ marginBottom: 6 }}>
            <label className="form-label" htmlFor="mw-ptl-project">Projects under my PTL</label>
            <select id="mw-ptl-project" className="filter-select" style={{ width: '100%' }} value={pickedOther ? '' : project} onChange={(e) => pickProject(e.target.value)}>
              <option value="">{!underPtl.length ? 'No projects under your PTL yet' : shownUnderPtl.length ? `Select project (${shownUnderPtl.length})` : 'No matching projects'}</option>
              {shownUnderPtl.map((p) => (
                <option key={pid(p)} value={pid(p)}>{optionLabel(p)}</option>
              ))}
            </select>
          </div>
          <div className="form-row" style={{ marginBottom: 6 }}>
            <label className="form-label" htmlFor="mw-other-project">Add other projects</label>
            <select id="mw-other-project" className="filter-select" style={{ width: '100%' }} value={pickedOther ? project : ''} onChange={(e) => pickProject(e.target.value)}>
              <option value="">{!otherProjects.length ? 'No other projects available' : shownOther.length ? `Select another project (${shownOther.length})` : 'No matching projects'}</option>
              {shownOther.map((p) => (
                <option key={pid(p)} value={pid(p)}>{optionLabel(p)}</option>
              ))}
            </select>
          </div>
        </div>
        {project && (
          <>
            <div className="field-grid" style={{ marginTop: 14 }}>
              <Field label="Job no." value={preview?.jobNumber ?? preview?.job ?? selectedOption?.jobNumber ?? selectedOption?.code} mono />
              <Field label="Client" value={preview?.clientName ?? preview?.client} />
              <Field label="Branch" value={preview?.branch} />
              <Field label="Current stage" value={preview?.currentStage ?? preview?.stage} />
            </div>
            <button
              type="button"
              className="approve-btn"
              style={{ marginTop: 14, marginBottom: 8 }}
              aria-expanded={showTeam}
              onClick={() => setShowTeam((v) => !v)}
            >
              Project team ({projectTeam.length}) {showTeam ? '▾' : '▸'}
            </button>
            {showTeam && (projectTeam.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>No team data available.</div>
            ) : (
              projectTeam.map((line) => (
                <div key={line} style={{ fontSize: 14 }}>{line}</div>
              ))
            ))}
          </>
        )}
      </Panel>
      <Panel title="2. What are you logging work against?">
        <div className="form-row" style={{ marginBottom: 0, maxWidth: 420 }}>
          <label className="form-label">Assigned Daily Work from PTL/TL</label>
          <select
            className="filter-select"
            style={{ width: '100%' }}
            value={assignedId}
            disabled={!project}
            onChange={(e) => setAssignedId(e.target.value)}
          >
            <option value="">General / other work — no specific daily assignment for this project</option>
            {projectTasks.map((t) => (
              <option key={String(t._id ?? t.id)} value={String(t._id ?? t.id)}>
                {[t.stage, t.deliverable].filter(Boolean).join(' · ') || 'Assigned task'} (from PTL/TL)
              </option>
            ))}
          </select>
        </div>
      </Panel>
      <Panel title="3. Update work progress">
        <form onSubmit={handleSubmit}>
          <div className="field-grid">
            <div className="form-row">
              <label className="form-label">Hourly work handled</label>
              <input
                type="number"
                min="0"
                max="16"
                step="0.5"
                className="form-input"
                placeholder="e.g. 4.5"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            </div>
            <div className="form-row">
              <label className="form-label">Drawing</label>
              <input
                className="form-input"
                placeholder="e.g. S-302 Column layout, R01"
                value={drawing}
                onChange={(e) => setDrawing(e.target.value)}
              />
            </div>
          </div>
          <div className="form-row">
            <label className="form-label">Task / Activity</label>
            <input
              className="form-input"
              placeholder="e.g. Column layout detailing"
              value={taskActivity}
              onChange={(e) => setTaskActivity(e.target.value)}
            />
          </div>
          <div className="form-row">
            <label className="form-label">Worked on other projects too? Add their hours</label>
            {otherRows.map((r, i) => (
              <div key={i} style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                <select
                  className="filter-select"
                  style={{ flex: 2 }}
                  value={r.project}
                  onChange={(e) => setOtherRows((rs) => rs.map((x, j) => (j === i ? { ...x, project: e.target.value } : x)))}
                >
                  <option value="">Select project</option>
                  {[...underPtl, ...otherProjects].filter((p) => String(p._id ?? p.id) !== project).map((p) => (
                    <option key={String(p._id ?? p.id)} value={String(p._id ?? p.id)}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  className="form-input"
                  style={{ flex: 1 }}
                  placeholder="Hours"
                  value={r.hours}
                  onChange={(e) => setOtherRows((rs) => rs.map((x, j) => (j === i ? { ...x, hours: e.target.value } : x)))}
                />
                <button type="button" className="approve-btn" onClick={() => setOtherRows((rs) => rs.filter((_, j) => j !== i))}>
                  Remove
                </button>
                </div>
                {/* 2 Jan 2027: each other project has its own Task / Activity. */}
                <label className="form-label" htmlFor={`mw-other-task-${i}`}>Task / Activity</label>
                <input
                  id={`mw-other-task-${i}`}
                  className="form-input"
                  placeholder="e.g. Column layout detailing"
                  value={r.taskActivity}
                  onChange={(e) => setOtherRows((rs) => rs.map((x, j) => (j === i ? { ...x, taskActivity: e.target.value } : x)))}
                />
              </div>
            ))}
            <button
              type="button"
              className="approve-btn"
              style={{ marginTop: 2 }}
              onClick={() => setOtherRows((rs) => [...rs, { project: '', hours: '', taskActivity: '' }])}
            >
              Add other project hours
            </button>
          </div>
          <div className="form-row">
            <label className="form-label">Remarks</label>
            <textarea
              className="form-input"
              rows={3}
              style={{ resize: 'vertical' }}
              placeholder="Describe the work completed in this update"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <ExtraHoursReasonField
            value={extraHoursReason}
            onChange={setExtraHoursReason}
            dayTotal={dayTotal}
            loggedToday={loggedToday}
            dateKey={date}
          />
          <div className="form-row" style={{ maxWidth: 250 }}>
            <label className="form-label">Date</label>
            <input
              type="date"
              className="form-input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
          <button type="submit" className="btn-primary" disabled={create.isPending}>
            {create.isPending ? 'Submitting…' : 'Submit for team lead action'}
          </button>
        </form>
      </Panel>
    </>
  );
}

function MyMeetingsTab() {
  const queryClient = useQueryClient();
  const [detailId, setDetailId] = useState(null);
  const [momId, setMomId] = useState(null);

  const meQ = useQuery({ queryKey: ['me'], queryFn: meApi });
  const myEmpId = meQ.data?.user?.employee
    ? String(typeof meQ.data.user.employee === 'object' ? (meQ.data.user.employee._id ?? meQ.data.user.employee.id ?? '') : meQ.data.user.employee)
    : '';
  const listQ = useQuery({ queryKey: ['meetings', 'mine'], queryFn: () => meetingsApi.list({ mine: true }) });
  const items = listQ.data?.items ?? [];

  const momList = items.filter((m) => {
    const mom = m.mom && typeof m.mom === 'object' ? m.mom : {};
    return !!((mom.discussion ?? '').trim() || (mom.decisions ?? '').trim() || m.momDoc);
  });
  const momMeeting = momId ? items.find((m) => String(m._id ?? m.id) === String(momId)) : null;

  const myActions = useMemo(() => {
    const out = [];
    for (const m of items) {
      for (const a of m.actions ?? []) {
        const ownerId = mtgIdOf(a.owner);
        if (myEmpId && ownerId && ownerId === String(myEmpId)) {
          out.push({
            ...a,
            meetingId: m._id ?? m.id,
            meetingTitle: m.title,
            meetingDate: m.date,
            meetingMomNo: m.momNo,
            meetingProject: mtgProjLabel(m.project),
          });
        }
      }
    }
    return out;
  }, [items, myEmpId]);

  const flip = useMutation({
    mutationFn: ({ meetingId, actionId, status }) => meetingsApi.actionStatus(meetingId, actionId, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['meetings'] });
    },
  });

  const saveNote = useMutation({
    mutationFn: ({ meetingId, actionId, note }) => meetingsApi.actionNote(meetingId, actionId, { note }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['meetings'] });
    },
  });

  // ---- Employee-dashboard derivations (§5, §11) ----
  const dayKey = (d) => {
    if (!d) return '';
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toISOString().slice(0, 10);
  };
  const todayKey = dayKey(new Date());
  const myInviteOf = (m) => (m.invites ?? []).find((v) => mtgIdOf(v.employee) === String(myEmpId)) ?? null;
  const momAvailable = (m) => {
    const mom = m.mom && typeof m.mom === 'object' ? m.mom : {};
    return !!((mom.discussion ?? '').trim() || (mom.decisions ?? '').trim() || m.momDoc);
  };
  // Employee-facing status (§11.1) — shared with the Meetings page and the
  // project Meetings tab so all three show the same log.
  const empStatus = displayStatus;
  const { upcoming, log } = splitMeetings(items);
  const todayMeetings = upcoming.filter((m) => dayKey(m.date) === todayKey);
  const pendingResponses = upcoming.filter((m) => {
    const inv = myInviteOf(m);
    return !inv || (inv.response !== 'Available' && inv.response !== 'Not Available');
  });
  const openActions = myActions.filter((a) => ['Pending', 'Open', 'In Progress'].includes(a.status));
  const overdueActions = openActions.filter((a) => isOverdueAction(a));
  const attended = log.filter((m) => {
    const att = (m.attendance ?? []).find((x) => mtgIdOf(x.employee) === String(myEmpId));
    return att?.present;
  });

  const [inviteFilter, setInviteFilter] = useState('all');
  const [logProject, setLogProject] = useState('');
  const [logMom, setLogMom] = useState('all');
  const [actionFilter, setActionFilter] = useState('open');
  const [confirmMsg, setConfirmMsg] = useState('');

  const filteredInvites = upcoming.filter((m) => {
    if (inviteFilter === 'awaiting') return pendingResponses.includes(m);
    if (inviteFilter === 'responded') return !pendingResponses.includes(m);
    return true;
  });
  const projectOptions = useMemo(() => {
    const map = new Map();
    for (const m of log) {
      const id = mtgIdOf(m.project);
      if (id && !map.has(id)) map.set(id, mtgProjLabel(m.project));
    }
    return [...map.entries()];
  }, [log]);
  const filteredLog = log.filter((m) => {
    if (logProject && mtgIdOf(m.project) !== logProject) return false;
    if (logMom === 'available' && !momAvailable(m)) return false;
    if (logMom === 'pending' && !(m.status === 'Held' && !momAvailable(m))) return false;
    return true;
  });
  const filteredActions = myActions.filter((a) => {
    if (actionFilter === 'open') return ['Pending', 'In Progress'].includes(a.status);
    if (actionFilter === 'overdue') return isOverdueAction(a);
    if (actionFilter === 'completed') return a.status === 'Completed';
    return true;
  });

  function setStatusWithConfirm(meetingId, actionId, status) {
    flip.mutate(
      { meetingId, actionId, status },
      { onSuccess: () => setConfirmMsg(`Status set to ${status}.`) },
    );
  }

  return (
    <>
      <KpiDropGrid cards={[
        meetingCard('today', "Today's meetings", 'blueprint', todayMeetings),
        meetingCard('upcoming', 'Upcoming meetings', 'teal', upcoming),
        meetingCard('responses', 'Pending responses', pendingResponses.length > 0 ? 'amber' : 'neutral', pendingResponses),
        actionCard('open', 'Open action items', 'violet', openActions),
        actionCard('overdue', 'Overdue action items', overdueActions.length > 0 ? 'rust' : 'neutral', overdueActions),
        meetingCard('attended', 'Meetings attended', 'forest', attended),
      ]} />
      {listQ.isError && (
        <div className="login-error" role="alert" style={{ display: 'block' }}>{listQ.error.message}</div>
      )}
      <Panel title="Today's meetings">
        {listQ.isLoading ? <EmptyState text="Loading…" /> : todayMeetings.length === 0 ? (
          <EmptyState text="No meetings today." />
        ) : (
          todayMeetings.map((m) => (
            <MeetingCard key={String(m._id ?? m.id)} m={m} myEmpId={myEmpId} onDetails={setDetailId} />
          ))
        )}
      </Panel>
      <Panel title="Upcoming meetings">
        {listQ.isLoading ? <EmptyState text="Loading…" /> : (
          <DataTable
            columns={[
              { key: 'date', label: 'Date', render: (r) => dayLabel(r.date) },
              { key: 'title', label: 'Title', render: (r) => r.title ?? '—' },
              { key: 'project', label: 'Project', render: (r) => mtgProjLabel(r.project) },
              { key: 'time', label: 'Time', render: (r) => [r.startTime, r.endTime].filter(Boolean).join('–') || '—' },
              { key: 'type', label: 'Type', render: (r) => r.type ?? '—' },
              { key: 'response', label: 'Response', render: (r) => <ResponseLabel meeting={r} myEmpId={myEmpId} /> },
            ]}
            rows={upcoming.filter((m) => dayLabel(m.date) !== 'Today')}
            emptyText="No other upcoming meetings."
            onRowClick={(r) => setDetailId(r._id ?? r.id)}
          />
        )}
      </Panel>
      <MyAbsencesPanel />
      <Panel title="Pending availability responses">
        {pendingResponses.length === 0 ? (
          <EmptyState text="You have responded to every invitation." />
        ) : (
          pendingResponses.map((m) => (
            <MeetingCard key={String(m._id ?? m.id)} m={m} myEmpId={myEmpId} onDetails={setDetailId} />
          ))
        )}
      </Panel>
      <Panel title="My action items (up to 5 open)">
        <DataTable
          columns={[
            { key: 'text', label: 'Action', render: (a) => a.text ?? '—' },
            { key: 'due', label: 'Due', render: (a) => `${mtgFmtDate(a.due)} · ${actionLabel(a)}` },
            { key: 'status', label: 'Status', render: (a) => <StatusPill tone={statusTone(a.status)}>{a.status ?? '—'}</StatusPill> },
            { key: 'project', label: 'Project', render: (a) => a.meetingProject ?? '—' },
          ]}
          rows={[...openActions].sort((a, b) => String(a.due ?? '') < String(b.due ?? '') ? -1 : 1).slice(0, 5)}
          emptyText="No open action items."
        />
      </Panel>
      <Panel title="Meeting invitations">
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          {[
            ['all', 'All upcoming'],
            ['awaiting', 'Awaiting my response'],
            ['responded', 'Responded'],
          ].map(([k, label]) => (
            <button key={k} type="button" className={`tab-btn${inviteFilter === k ? ' active' : ''}`} onClick={() => setInviteFilter(k)}>
              {label}{k === 'awaiting' && pendingResponses.length > 0 ? ` (${pendingResponses.length})` : ''}
            </button>
          ))}
        </div>
        {listQ.isLoading ? <EmptyState text="Loading…" /> : filteredInvites.length === 0 ? (
          <EmptyState text="No invitations in this view." />
        ) : (
          filteredInvites.map((m) => (
            <MeetingCard key={String(m._id ?? m.id)} m={m} myEmpId={myEmpId} onDetails={setDetailId} />
          ))
        )}
      </Panel>
      <Panel title="Meeting log">
        <div className="field-grid" style={{ marginBottom: 10 }}>
          <div className="form-row">
            <label className="form-label">Project</label>
            <select className="filter-select" style={{ width: '100%' }} value={logProject} onChange={(e) => setLogProject(e.target.value)}>
              <option value="">All my projects</option>
              {projectOptions.map(([id, label]) => (<option key={id} value={id}>{label}</option>))}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label">MOM</label>
            <select className="filter-select" style={{ width: '100%' }} value={logMom} onChange={(e) => setLogMom(e.target.value)}>
              <option value="all">All</option>
              <option value="available">MOM available</option>
              <option value="pending">MOM pending</option>
            </select>
          </div>
        </div>
        <DataTable
          columns={[
            { key: 'datetime', label: 'Date & time', render: (r) => `${mtgFmtDate(r.date)}${r.startTime ? ` ${r.startTime}` : ''}${r.endTime ? `–${r.endTime}` : ''}` },
            { key: 'project', label: 'Project', render: (r) => mtgProjLabel(r.project) },
            { key: 'meeting', label: 'Meeting', render: (r) => `${r.title ?? '—'} · ${r.type ?? ''}` },
            { key: 'link', label: 'Link', render: (r) => r.mode === 'Online' && r.link ? <a href={r.link} target="_blank" rel="noreferrer">Join</a> : r.mode === 'Online' ? '—' : `Offline: ${r.location ?? '—'}` },
            { key: 'organiser', label: 'Organiser', render: (r) => r.responsible ?? '—' },
            { key: 'invited', label: 'Invited', render: (r) => (r.invites ?? []).length || (r.participants ?? []).length || '—' },
            { key: 'attended', label: 'Attended', render: (r) => attendanceNames(r) },
            { key: 'unavailable', label: 'Unavailable & reason', render: (r) => unavailableList(r) },
            { key: 'you', label: 'You', render: (r) => myAttendance(r, myEmpId) },
            { key: 'status', label: 'Status', render: (r) => <StatusPill tone={empStatusTone(empStatus(r))}>{empStatus(r)}</StatusPill> },
            { key: 'mom', label: 'MOM', render: (r) => momAvailable(r) ? <StatusPill tone="forest">Available</StatusPill> : r.status === 'Held' ? <StatusPill tone="amber">Pending</StatusPill> : '—' },
          ]}
          rows={filteredLog}
          emptyText="Meetings move here automatically once they are held. Open one to read the MOM and your action items."
          onRowClick={(r) => setDetailId(r._id ?? r.id)}
        />
      </Panel>
      <Panel title="MOM view">
        {momList.length === 0 ? <EmptyState text="No MOM published yet." /> : (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              {momList.map((m) => (
                <button key={String(m._id ?? m.id)} type="button" className={`tab-btn${String(momId) === String(m._id ?? m.id) ? ' active' : ''}`} onClick={() => setMomId(m._id ?? m.id)}>
                  {m.momNo ?? m.title ?? '—'}
                </button>
              ))}
            </div>
            {!momMeeting ? <EmptyState text="Select a meeting to read its MOM." /> : (
              <MomViewer meeting={momMeeting} />
            )}
          </>
        )}
      </Panel>
      <Panel title={`My action items (${myActions.length})`}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          {[
            ['open', 'Open'],
            ['overdue', 'Overdue'],
            ['completed', 'Completed'],
            ['all', 'All'],
          ].map(([k, label]) => (
            <button key={k} type="button" className={`tab-btn${actionFilter === k ? ' active' : ''}`} onClick={() => setActionFilter(k)}>
              {label}{k === 'overdue' && overdueActions.length > 0 ? ` (${overdueActions.length})` : ''}
            </button>
          ))}
        </div>
        {confirmMsg && <p style={{ fontSize: 12.5, color: 'var(--forest-dark)' }}>{confirmMsg}</p>}
        <DataTable
          columns={[
            { key: 'text', label: 'Action / task', render: (a) => <><div>{a.text ?? '—'}</div><div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{a.note ?? ''}</div></> },
            { key: 'project', label: 'Project', render: (a) => a.meetingProject ?? '—' },
            { key: 'meeting', label: 'From meeting', render: (a) => <button type="button" className="approve-btn" onClick={() => setDetailId(a.meetingId)}>{a.meetingMomNo ?? a.meetingTitle ?? 'Open'}</button> },

            {
              key: 'due', label: 'Due date', render: (a) => {
                const over = isOverdueAction(a);
                const days = over && a.due ? Math.ceil((Date.now() - new Date(a.due).getTime()) / 86400000) : 0;
                return <span style={{ color: over ? 'var(--rust-dark)' : isDueSoonAction(a) ? 'var(--amber-dark)' : undefined }}>
                  {mtgFmtDate(a.due)}{over ? ` · ${days}d overdue` : ''}
                </span>;
              },
            },
            {
              key: 'status', label: 'Status', render: (a) => (
                <select
                  className="filter-select"
                  value={a.status ?? 'Pending'}
                  onChange={(e) => setStatusWithConfirm(a.meetingId, a._id ?? a.id, e.target.value)}
                >
                  <option>Pending</option>
                  <option>In Progress</option>
                  <option>Completed</option>
                </select>
              ),
            },
            { key: 'completed', label: 'Completed', render: (a) => (a.completedAt ? mtgFmtDate(a.completedAt) : '—') },
            {
              key: 'note', label: 'Update note', render: (a) => (
                <input
                  className="form-input"
                  style={{ minWidth: 140 }}
                  placeholder="Progress update for SPOC"
                  defaultValue={a.note ?? ''}
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v !== (a.note ?? '')) {
                      saveNote.mutate(
                        { meetingId: a.meetingId, actionId: a._id ?? a.id, note: v },
                        { onSuccess: () => setConfirmMsg('Update saved.') },
                      );
                    }
                  }}
                />
              ),
            },
          ]}
          rows={filteredActions}
          emptyText="No action items in this view."
        />
      </Panel>
      {detailId && <MeetingDetailModal meetingId={detailId} onClose={() => setDetailId(null)} />}
    </>
  );
}

const SERVICE_CODES = {
  structural: 'S',
  mechanical: 'M',
  electrical: 'E',
  plumbing: 'P',
  fire: 'F',
  'mep coordination': 'MC',
};

function serviceCodes(services) {
  return (services ?? []).map((s) => {
    const key = String(s ?? '').toLowerCase();
    return SERVICE_CODES[key] ?? String(s ?? '').slice(0, 1).toUpperCase();
  });
}

function dayLabel(d) {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  const key = dt.toISOString().slice(0, 10);
  const now = new Date();
  const todayK = now.toISOString().slice(0, 10);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (key === todayK) return 'Today';
  if (key === tomorrow.toISOString().slice(0, 10)) return 'Tomorrow';
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function empStatusTone(s) {
  const v = String(s ?? '').toLowerCase();
  if (v === 'upcoming') return 'teal';
  if (v === 'rescheduled') return 'amber';
  if (v === 'awaiting update') return 'neutral';
  if (v === 'completed') return 'forest';
  if (v === 'completed · mom pending') return 'amber';
  if (v === 'cancelled') return 'rust';
  return statusTone(s);
}

function ResponseLabel({ meeting, myEmpId }) {
  const inv = (meeting?.invites ?? []).find(
    (v) => String(typeof v.employee === 'object' ? (v.employee?._id ?? v.employee?.id ?? '') : v.employee) === String(myEmpId),
  );
  if (!inv || (inv.response !== 'Available' && inv.response !== 'Not Available')) {
    return <StatusPill tone="amber">Response needed</StatusPill>;
  }
  return inv.response === 'Available'
    ? <StatusPill tone="forest">You: available</StatusPill>
    : <StatusPill tone="rust">You: not available</StatusPill>;
}

function inviteeNames(meeting) {
  const names = [];
  for (const p of meeting?.participants ?? []) {
    if (p.employee) continue;
    if (p.name) names.push(p.name);
  }
  return names;
}

function MeetingCard({ m, myEmpId, onDetails }) {
  const inv = (m.invites ?? []).find(
    (v) => String(typeof v.employee === 'object' ? (v.employee?._id ?? v.employee?.id ?? '') : v.employee) === String(myEmpId),
  );
  const proj = m.project ?? {};
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12, marginBottom: 10 }}>
      <div style={{ fontSize: 11, color: 'var(--ink-faint)' }}>
        {proj.jobNumber || proj.code || ''}{(proj.jobNumber || proj.code) && proj.name ? ' · ' : ''}{proj.name ?? ''}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '4px 0' }}>
        <b style={{ fontSize: 14 }}>{m.title ?? '—'}</b>
        <ResponseLabel meeting={m} myEmpId={myEmpId} />
        <button type="button" className="approve-btn" onClick={() => onDetails(m._id ?? m.id)}>Details</button>
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
        {dayLabel(m.date)}
        {[m.startTime, m.endTime].filter(Boolean).length > 0 && ` · ${[m.startTime, m.endTime].filter(Boolean).join('–')}`}
        {` · ${m.type ?? ''} · ${m.mode ?? ''}`}
      </div>
      <div style={{ fontSize: 12.5, marginTop: 4 }}>
        Organised by (SPOC): {m.responsible ?? '—'}
        {m.mode === 'Online' && m.link && (
          <> · <a href={m.link} target="_blank" rel="noreferrer">Meeting link</a>{' '}
          <button type="button" className="approve-btn" onClick={() => navigator.clipboard?.writeText(m.link)}>Copy link</button></>
        )}
        {m.mode !== 'Online' && m.location && <> · {m.location}</>}
      </div>
      <div style={{ fontSize: 12.5, marginTop: 4 }}>
        Services: {serviceCodes(m.services).join(', ') || '—'}
      </div>
      <div style={{ fontSize: 12.5, marginTop: 4 }}>
        Participants: {(m.invites ?? []).map((v, i) => {
          const emp = v.employee ?? {};
          const name = [emp.firstName, emp.lastName].filter(Boolean).join(' ') || emp.empId || '—';
          const you = String(emp._id ?? emp.id ?? '') === String(myEmpId);
          return <span key={i}>{i > 0 ? ', ' : ''}{name}{you ? ' (YOU)' : ''}</span>;
        })}
        {inviteeNames(m).map((n, i) => <span key={`x${i}`}>, {n}</span>)}
      </div>
      {m.agenda && <div style={{ fontSize: 12.5, marginTop: 4 }}><b>Agenda / purpose:</b> {m.agenda}</div>}
      {(m.refDocs ?? []).length > 0 && (
        <div style={{ fontSize: 12.5, marginTop: 4 }}>
          Reference documents: {(m.refDocs ?? []).map((d, i) => <span key={i}>{i > 0 ? ', ' : ''}{String(d).split('/').pop()}</span>)}
        </div>
      )}
      <div style={{ fontSize: 11.5, color: 'var(--ink-faint)', marginTop: 4 }}>
        Invitation received {inv?.invitedAt ? new Date(inv.invitedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
        {m.momNo ? ` · ${m.momNo}` : ''}
      </div>
      <ResponseBox meeting={m} myEmpId={myEmpId} organiser={m.responsible} />
    </div>
  );
}

function MomViewer({ meeting }) {
  const mom = meeting?.mom && typeof meeting.mom === 'object' ? meeting.mom : {};
  return (
    <div className="field-grid">
      <div><div className="form-label">Key discussion points</div><p style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{mom.discussion?.trim() || '—'}</p></div>
      <div><div className="form-label">Decisions taken</div><p style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{mom.decisions?.trim() || '—'}</p></div>
      <div><div className="form-label">Follow-up requirements</div><p style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{mom.followUp?.trim() || '—'}</p></div>
      <div><div className="form-label">Next meeting date</div><p style={{ fontSize: 13 }}>{mom.nextMeeting ? new Date(mom.nextMeeting).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</p></div>
      <div>
        <div className="form-label">MOM document</div>
        <p style={{ fontSize: 13 }}>{meeting?.momDoc ?? 'Entered in system'}</p>
      </div>
      <div>
        <div className="form-label">Download</div>
        <a className="approve-btn" style={{ textDecoration: 'none', display: 'inline-block' }} href={meetingsApi.momDownloadUrl(meeting._id ?? meeting.id)} download>
          Download MOM
        </a>
      </div>
    </div>
  );
}

function attendanceNames(m) {
  const att = m.attendance ?? [];
  if (att.length === 0) return 'Not marked';
  return att
    .filter((x) => x.present)
    .map((x) => {
      const e = x.employee ?? {};
      return typeof e === 'string' ? e : ([e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || '—');
    })
    .join(', ') || '—';
}

function unavailableList(m) {
  const out = [];
  for (const x of m.attendance ?? []) {
    if (x.present) continue;
    const e = x.employee ?? {};
    const name = typeof e === 'string' ? e : ([e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || '—');
    out.push(`${name}${x.reason ? ` — ${x.reason}` : ''}`);
  }
  if (out.length > 0) return out.join('; ');
  const resp = (m.invites ?? [])
    .filter((v) => v.response === 'Not Available')
    .map((v) => {
      const e = v.employee ?? {};
      const name = typeof e === 'string' ? e : ([e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || '—');
      return `${name}${v.reason ? ` — ${v.reason}` : ' — Not given'}`;
    });
  return resp.join('; ') || '—';
}

function myAttendance(m, myEmpId) {
  const att = (m.attendance ?? []).find(
    (x) => String(typeof x.employee === 'object' ? (x.employee?._id ?? x.employee?.id ?? '') : x.employee) === String(myEmpId),
  );
  if (!att) return 'Not marked';
  return att.present ? 'Attended' : `Absent${att.reason ? ` – ${att.reason}` : ''}`;
}

export default function MyWorkPage({ bootstrap: bootstrapProp, user }) {
  const bootstrap = useBootstrapProp(bootstrapProp);
  const role = bootstrap?.role?.key ?? '';
  // 19 Dec 2026 (S13): only engineer drafters get the Internal Team option.
  const isEngineerRole = role === 'engineer_drafter';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('overview');
  const [projectSearch, setProjectSearch] = useState('');
  const [openKpi, setOpenKpi] = useState('');
  const [awaitProject, setAwaitProject] = useState('');
  const [awaitItem, setAwaitItem] = useState('');
  const [awaitingOn, setAwaitingOn] = useState('Client');
  const [awaitTeam, setAwaitTeam] = useState('');
  const [awaitErr, setAwaitErr] = useState('');
  const [taskStage, setTaskStage] = useState('');
  const [subStatus, setSubStatus] = useState('');
  const [workDay, setWorkDay] = useState(todayISO());
  const [drawFrom, setDrawFrom] = useState('');
  const [drawTo, setDrawTo] = useState('');

  const meQ = useQuery({ queryKey: ['me'], queryFn: meApi });
  const teamsQ = useQuery({ queryKey: ['my-teams'], queryFn: teamsMineApi.list, refetchInterval: 10000 });
  const tasksMineQ = useQuery({ queryKey: ['tasks-mine'], queryFn: tasksApi.mine });
  // 27 Nov 2026: only the drawings I submitted myself; the team's drawings show
  // on the TL / PTL / ATD dashboard. Refreshes so their status decisions show up.
  const drawingsQ = useQuery({ queryKey: ['drawings-recent'], queryFn: () => drawingsApi.list({ mine: true }), refetchInterval: 15000 });
  const rfisMineQ = useQuery({ queryKey: ['my-work-rfis'], queryFn: () => rfiApi.list({ mine: true }) });
  const transmittalsMineQ = useQuery({ queryKey: ['my-work-transmittals'], queryFn: transmittalsApi.teamScope });
  const entriesMineQ = useQuery({
    queryKey: ['my-work-entries'],
    queryFn: () => workEntriesApi.list({ mine: true }),
  });
  const activeQ = useQuery({
    queryKey: ['active-projects'],
    queryFn: () => projectsApi.list({ status: 'Active' }),
  });
  // 03 Dec 2026: projects allotted up the TL's reporting hierarchy (TL → ATD / TD / AD / ED).
  const hierarchyQ = useQuery({
    queryKey: ['ptl-hierarchy-projects'],
    queryFn: projectsApi.ptlHierarchy,
    enabled: role === 'engineer_drafter',
    staleTime: 60000,
  });
  // 07 Dec 2026: "Add other projects" lists every running DT-MIS project.
  const allProjectsQ = useQuery({
    queryKey: ['work-log-project-options'],
    queryFn: projectsApi.workLogOptions,
    enabled: role === 'engineer_drafter',
    staleTime: 60000,
  });

  const teams = teamsQ.data?.items ?? EMPTY_LIST;
  const me = meQ.data?.user ?? user ?? {};
  const myEmployeeId = String(me.employee?._id ?? me.employee?.id ?? me.employee ?? '');
  const myTeam = teams.find((team) =>
    String(team.lead?._id ?? team.lead?.id ?? team.lead ?? '') === myEmployeeId
    || (team.members ?? []).some((member) => idOf(member.employee) === myEmployeeId),
  );
  const myEmployee = (myTeam?.members ?? []).find((member) => idOf(member.employee) === myEmployeeId)?.employee;
  const myLead = myTeam?.lead;
  const ownName = [myEmployee?.firstName, myEmployee?.lastName].filter(Boolean).join(' ')
    || (idOf(myLead) === myEmployeeId ? [myLead?.firstName, myLead?.lastName].filter(Boolean).join(' ') : '')
    || me.name
    || '';
  const ownDesignation = myEmployee?.designation
    ?? (idOf(myLead) === myEmployeeId ? myLead?.designation : '')
    ?? bootstrap?.role?.designation
    ?? '';
  const profileSummary = [
    ownName,
    ownDesignation,
  ].filter(Boolean).join(' · ');
  const ptlProjects = useMemo(() => {
    const out = [];
    for (const t of teams) {
      for (const p of t.projects ?? []) {
        const projectId = idOf(p);
        const existing = out.find((entry) => idOf(entry) === projectId);
        if (existing) {
          existing.teamServices = [...new Set([...existing.teamServices, t.service].filter(Boolean))];
          existing.teamLeads = [...new Map(
            [...existing.teamLeads, t.lead].filter(Boolean).map((lead) => [idOf(lead), lead]),
          ).values()];
          continue;
        }
        out.push({
          ...p,
          teamName: t.name,
          teamServices: t.service ? [t.service] : [],
          teamLeads: t.lead ? [t.lead] : [],
        });
      }
    }
    return out;
  }, [teams]);
  const ptlProjectIds = useMemo(() => new Set(ptlProjects.map((p) => String(p._id ?? p.id))), [ptlProjects]);
  const activeProjects = activeQ.data?.items ?? EMPTY_LIST;
  const availableProjects = ptlProjects.length ? ptlProjects : activeProjects;
  const myTasks = tasksMineQ.data?.items ?? tasksMineQ.data?.tasks ?? EMPTY_LIST;
  const myEntries = entriesMineQ.data?.items ?? EMPTY_LIST;
  const drawings = drawingsQ.data?.items ?? EMPTY_LIST;
  const myRfis = rfisMineQ.data?.items ?? EMPTY_LIST;
  const myTransmittals = transmittalsMineQ.data?.items ?? EMPTY_LIST;

  const today = todayISO();
  const dayEntriesQ = useQuery({
    queryKey: ['my-work-entries', 'day', workDay],
    queryFn: () => workEntriesApi.list({ mine: true, from: workDay, to: `${workDay}T23:59:59.999Z` }),
    enabled: workDay !== today,
  });
  const dayEntries = useMemo(
    () => (workDay === today ? myEntries : (dayEntriesQ.data?.items ?? EMPTY_LIST))
      .filter((e) => String(e.date ?? '').slice(0, 10) === workDay),
    [workDay, today, myEntries, dayEntriesQ.data],
  );
  const dayHours = dayEntries.reduce((s, e) => s + Number(e.hours ?? 0), 0);

  const weekStart = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d;
  }, []);
  const weekEntries = useMemo(
    () => myEntries.filter((e) => e.date && new Date(e.date) >= weekStart),
    [myEntries, weekStart],
  );
  const byStage = useMemo(() => {
    const m = new Map();
    for (const e of weekEntries) {
      const k = e.stage || '—';
      m.set(k, (m.get(k) ?? 0) + Number(e.hours ?? 0));
    }
    return [...m.entries()];
  }, [weekEntries]);
  const sundayEntries = useMemo(
    () => myEntries.filter((e) => e.date && new Date(e.date).getDay() === 0),
    [myEntries],
  );
  const byProject = useMemo(() => {
    const m = new Map();
    for (const e of weekEntries) {
      const k = projLabel(e.project);
      m.set(k, (m.get(k) ?? 0) + Number(e.hours ?? 0));
    }
    return [...m.entries()];
  }, [weekEntries]);
  const holidayYear = new Date().getFullYear();
  const holidaysQ = useQuery({
    queryKey: ['holidays', holidayYear],
    queryFn: () => holidaysApi.list({ year: holidayYear }),
    retry: false,
  });
  const holidayEntries = useMemo(() => {
    const set = new Set(
      (holidaysQ.data?.items ?? []).map((h) => String(h.date ?? '').slice(0, 10)),
    );
    if (set.size === 0) return [];
    return myEntries.filter((e) => {
      const k = String(e.date ?? '').slice(0, 10);
      if (!set.has(k)) return false;
      const d = new Date(e.date);
      if (!Number.isNaN(d.getTime()) && d.getDay() === 0) return false;
      return true;
    });
  }, [myEntries, holidaysQ.data]);
  const pendingTasks = useMemo(
    () => myTasks.filter((t) => !['completed', 'cleared', 'approved', 'done'].includes(String(t.status ?? '').toLowerCase())),
    [myTasks],
  );
  const extraHoursDay = Math.max(0, dayHours - 8);
  const dayPendingTasks = workDay === today
    ? pendingTasks
    : pendingTasks.filter((t) => !t.createdAt || String(t.createdAt).slice(0, 10) <= workDay);

  const myEntryStatuses = entriesMineQ.data?.statusCounts ?? myEntries.reduce((counts, entry) => {
    const status = String(entry.status ?? '').toLowerCase();
    if (status === 'approved') counts.approved += 1;
    else if (status === 'needs attention') counts.needsAttention += 1;
    else if (status === 'pending') counts.pending += 1;
    return counts;
  }, { approved: 0, needsAttention: 0, pending: 0 });
  const stageOptions = [...new Set(myTasks.map((task) => task.stage).filter(Boolean))];
  const visibleTasks = taskStage ? myTasks.filter((task) => task.stage === taskStage) : myTasks;
  const tasksByStage = useMemo(() => {
    const groups = new Map();
    for (const task of visibleTasks) {
      const key = task.stage || 'All stages';
      groups.set(key, [...(groups.get(key) ?? []), task]);
    }
    return [...groups.entries()];
  }, [visibleTasks]);
  const awaitingRfis = myRfis.filter((rfi) => ['open', 'in progress', 'escalated'].includes(String(rfi.status ?? '').toLowerCase()));
  const projectSummaryRows = ptlProjects.map((project) => {
    const projectId = idOf(project);
    const tasks = myTasks.filter((task) => idOf(task.project) === projectId);
    const projectEntries = myEntries.filter((entry) => idOf(entry.project) === projectId);
    const projectRfis = awaitingRfis.filter((rfi) => idOf(rfi.project) === projectId);
    const projectDrawings = drawings.filter((drawing) => idOf(drawing.project) === projectId);
    const projectTransmittals = myTransmittals.filter((transmittal) => idOf(transmittal.drawing?.project) === projectId);
    const openTasks = tasks.filter(projectTaskOpen);
    const overdueProjectTasks = openTasks.filter((task) => task.dueDate && new Date(task.dueDate) < new Date());
    const latestUpdate = projectEntries[0];
    const latestTransmittal = projectTransmittals[0];
    const gfcDrawing = projectDrawings.find((drawing) => String(drawing.stage ?? '').toLowerCase() === 'gfc');
    const gfcUpdate = gfcDrawing && projectEntries.find((entry) =>
      String(entry.drawing ?? '').toLowerCase() === String(gfcDrawing.drawingNo ?? '').toLowerCase(),
    );
    const currentStatus = String(project.status ?? '').toLowerCase() === 'active'
      ? 'In progress'
      : project.status ?? '—';
    const completion = project.completion == null ? '—' : `${project.completion}% actual`;
    const plannedDate = project.expectedCompletion ? `Planned by ${displayDate(project.expectedCompletion)}` : 'No planned completion date';
    const services = project.teamServices?.length
      ? project.teamServices.join(', ')
      : project.services?.map((service) => typeof service === 'string' ? service : service.service).filter(Boolean).join(', ')
        || project.scope?.map((scope) => scope.service).filter(Boolean).join(', ');
    const roleSummary = myEmployee?.designation ?? ownDesignation;
    const clientDetails = [
      project.clientName ?? project.client?.company ?? project.client?.name,
      project.description ?? project.projectType,
    ].filter(Boolean).join(' · ');
    const revisedEntries = projectEntries.filter((entry) => String(entry.status ?? '').toLowerCase() === 'needs attention');
    const transmittalSummary = latestTransmittal
      ? `Last sent ${displayDate(latestTransmittal.createdAt)} · ${latestTransmittal.status ?? 'Sent'}`
      : 'None yet';

    return {
      project,
      projectId,
      clientDetails,
      roleSummary: roleSummary || '—',
      services: services || '—',
      currentStatus,
      plannedActual: `${plannedDate} · ${completion}`,
      pendingTasks: `${openTasks.length} open`,
      submission: latestUpdate
        ? `${updateStatusLabel(latestUpdate.status)}${latestUpdate.deliverable ? ` · ${latestUpdate.deliverable}` : ''}${latestUpdate.progressPct == null ? '' : ` · ${latestUpdate.progressPct}%`}`
        : 'No submissions yet',
      timing: `${revisedEntries.length} item(s) revised${overdueProjectTasks.length ? `, ${overdueProjectTasks.length} overdue` : ', otherwise on time'}`,
      gfc: gfcDrawing
        ? `${gfcDrawing.title || gfcDrawing.drawingNo}${gfcUpdate?.progressPct == null ? '' : ` · ${gfcUpdate.progressPct}% complete`}`
        : 'No GFC drawing recorded',
      awaiting: projectRfis.length
        ? projectRfis.map((rfi) => rfi.description).join('; ')
        : 'None currently with me',
      transmittal: transmittalSummary,
    };
  });
  const overdueTasks = useMemo(() => {
    const now = new Date();
    return myTasks.filter((t) => {
      if (!t.dueDate) return false;
      const d = new Date(t.dueDate);
      if (Number.isNaN(d.getTime())) return false;
      const s = String(t.status ?? '').toLowerCase();
      return d < now && !['completed', 'cleared', 'approved', 'done'].includes(s);
    });
  }, [myTasks]);
  const myProjectDrawings = useMemo(() => {
    if (ptlProjectIds.size === 0) return drawings;
    return drawings.filter((d) => ptlProjectIds.has(idOf(d.project)));
  }, [drawings, ptlProjectIds]);
  const datedDrawings = useMemo(
    () => myProjectDrawings.filter((d) => inDateRange(d.date ?? d.createdAt, drawFrom, drawTo)),
    [myProjectDrawings, drawFrom, drawTo],
  );
  const gfcDrawings = datedDrawings.filter((d) =>
    String(d.stage ?? '').toLowerCase().includes('gfc'),
  );

  const setTaskStatus = useMutation({
    mutationFn: ({ id, status }) => tasksApi.setStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks-mine'] });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
  const createAwaitingItem = useMutation({
    mutationFn: (body) => rfiApi.create(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-work-rfis'] });
      setAwaitProject('');
      setAwaitItem('');
      setAwaitErr('');
    },
    onError: (e) => setAwaitErr(e.message),
  });
  return (
    <>
      <div className="page-head">
        <div className="page-title">My work</div>
        <div className="page-sub">
          {profileSummary || 'Engineer / drafter workspace'}
          {role && isSuperRole(role) ? ' · super preview' : ''}
        </div>
      </div>
      <div className="kpi-grid">
        {[{ key: 'projects', label: 'My Projects', held: false, accent: 'blueprint' }, { key: 'on-hold', label: 'Projects on Hold', held: true, accent: 'amber' }].map(group => {
          const projects = ptlProjects.filter(p => (p.status === 'On Hold') === group.held);
          return <KpiCard key={group.key} label={group.label} value={projects.length} accent={group.accent} open={tab === group.key} onClick={() => setTab(current => current === group.key ? 'overview' : group.key)}>
            {projects.length ? projects.map(p => <div key={idOf(p)} className="kpi-drop-row"><span>{p.name}</span><b>{p.jobNumber || p.code}</b></div>) : <div className="kpi-drop-row">No projects</div>}
          </KpiCard>;
        })}
        {/* 13 Nov 2026: the update cards open a dropdown of their work updates,
            like My Projects / Projects on Hold. */}
        {[
          { key: 'updates', label: 'Total updates', value: entriesMineQ.data?.total ?? myEntries.length, accent: 'blueprint', status: null },
          { key: 'approved', label: 'Approved', value: myEntryStatuses.Approved ?? myEntryStatuses.approved, accent: 'forest', status: 'approved' },
          { key: 'attention', label: 'Needs attention', value: myEntryStatuses['Needs Attention'] ?? myEntryStatuses.needsAttention, accent: 'rust', status: 'needs attention' },
          { key: 'pending', label: 'Pending review', value: myEntryStatuses.Pending ?? myEntryStatuses.pending, accent: 'amber', status: 'pending' },
        ].map(card => {
          const rows = myEntries.filter(e => !card.status || String(e.status ?? '').toLowerCase() === card.status);
          return <KpiCard key={card.key} label={card.label} value={card.value ?? 0} accent={card.accent} open={openKpi === card.key} onClick={() => setOpenKpi(current => current === card.key ? '' : card.key)}>
            {rows.length ? rows.slice(0, 25).map(e => (
              <div key={idOf(e)} className="kpi-drop-row">
                <span>{[e.wuNo, e.project?.name, e.stage, e.deliverable ?? e.taskActivity].filter(Boolean).join(' · ') || 'Work update'}</span>
                <b>{e.date ? String(e.date).slice(0, 10) : (e.status ?? '')}</b>
              </div>
            )) : <div className="kpi-drop-row">No updates</div>}
          </KpiCard>;
        })}
      </div>
      <Tabs
        tabs={[
          { key: 'overview', label: 'Overview' },
          { key: 'projects', label: 'My Projects' },
          { key: 'on-hold', label: 'Projects on Hold' },
          { key: 'progress', label: 'Work Progress' },
          { key: 'deliverables', label: 'Deliverables & Drawings' },
          { key: 'update', label: 'Update progress' },
          { key: 'submissions', label: 'My submissions' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'overview' && (
        <>
          <Panel title="Assigned to me" sub="Tasks assigned to me">
            <div className="mw-filter">
              <select aria-label="Filter by stage" id="my-work-stage-filter" className="filter-select" value={taskStage} onChange={(e) => setTaskStage(e.target.value)}>
                <option value="">All stages</option>
                {stageOptions.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
              </select>
            </div>
            {tasksMineQ.isLoading ? <EmptyState text="Loading assigned tasks…" /> : tasksMineQ.isError ? (
              <div className="login-error" role="alert" style={{ display: 'block' }}>{tasksMineQ.error.message}</div>
            ) : visibleTasks.length === 0 ? <EmptyState text="No tasks assigned to you." /> : (
              <div className="mw-list">
                {tasksByStage.map(([stage, stageTasks]) => (
                  <section key={stage} className="mw-group">
                    <div className="mw-group-head">{stage}</div>
                    {stageTasks.map((task) => (
                      <div className="mw-row" key={task._id ?? task.id}>
                        <div className="mw-row-main">
                          {projLabel(task.project)} · {task.deliverable ?? task.notes ?? '—'}
                          <div className="mw-row-actions">
                            <button type="button" className="approve-btn" disabled={setTaskStatus.isPending} onClick={() => setTaskStatus.mutate({ id: task._id ?? task.id, status: 'Open' })}>Acknowledge</button>
                            <button type="button" className="approve-btn" disabled={setTaskStatus.isPending} onClick={() => setTaskStatus.mutate({ id: task._id ?? task.id, status: 'In Progress' })}>Start</button>
                            <button type="button" className="approve-btn" disabled={setTaskStatus.isPending} onClick={() => setTaskStatus.mutate({ id: task._id ?? task.id, status: 'Submitted' })}>Submit</button>
                          </div>
                        </div>
                        <div className="mw-row-meta">
                          <StatusPill tone={toneFor(task.status)}>{task.status ?? '—'}</StatusPill>
                          <span className="mw-due">Due {displayDate(task.dueDate)}</span>
                        </div>
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            )}
            {setTaskStatus.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{setTaskStatus.error.message}</div>}
          </Panel>

          <FollowUpsAssignedToMe />

          <Panel title="Awaiting response - items with me" sub="Logged by you against your own work">
            {rfisMineQ.isLoading ? <EmptyState text="Loading your waiting items…" /> : rfisMineQ.isError ? (
              <div className="login-error" role="alert" style={{ display: 'block' }}>{rfisMineQ.error.message}</div>
            ) : awaitingRfis.length === 0 ? <EmptyState text="Nothing is awaiting a response." /> : (
              <div className="mw-list">
                {awaitingRfis.map((rfi) => (
                  <div className="mw-row" key={rfi._id ?? rfi.id}>
                    <div className="mw-row-main">{projLabel(rfi.project)} · {rfi.description}</div>
                    <div className="mw-row-meta">
                      <span className="mw-due">{awaitingOnLabel(rfi)} · {daysSince(rfi.createdAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <form className="field-grid" style={{ marginTop: 16 }} onSubmit={(e) => {
              e.preventDefault();
              setAwaitErr('');
              if (!awaitProject || !awaitItem.trim()) {
                setAwaitErr('Select a project and describe the blocked item.');
                return;
              }
              if (awaitingOn === 'Internal Team' && !awaitTeam) {
                setAwaitErr('Select the internal team.');
                return;
              }
              createAwaitingItem.mutate({
                project: awaitProject,
                type: 'Awaiting response',
                description: awaitItem.trim(),
                assignedTo: awaitingOn,
                ...(awaitingOn === 'Internal Team' ? { team: awaitTeam } : {}),
              });
            }}>
              <div className="form-row">
                <label className="form-label">Project</label>
                <select className="filter-select" value={awaitProject} onChange={(e) => setAwaitProject(e.target.value)} required>
                  <option value="">Select project</option>
                  {availableProjects.map((project) => <option key={String(project._id ?? project.id)} value={String(project._id ?? project.id)}>{project.name}</option>)}
                </select>
              </div>
              <div className="form-row">
                <label className="form-label">Item · What&apos;s blocked</label>
                <input className="form-input" value={awaitItem} onChange={(e) => setAwaitItem(e.target.value)} required />
              </div>
              <div className="form-row">
                <label className="form-label">Waiting on</label>
                <select className="filter-select" value={awaitingOn} onChange={(e) => setAwaitingOn(e.target.value)}>
                  <option>Client</option><option>Architect</option><option>PMC</option>
                  {isEngineerRole && <option>Internal Team</option>}
                </select>
              </div>
              {isEngineerRole && awaitingOn === 'Internal Team' && (
                <div className="form-row">
                  <label className="form-label">Internal team</label>
                  <select className="filter-select" value={awaitTeam} onChange={(e) => setAwaitTeam(e.target.value)} required>
                    <option value="">Select team</option>
                    {['S', 'M', 'E', 'P', 'F', 'Other'].map((t) => <option key={t}>{t}</option>)}
                  </select>
                </div>
              )}
              {awaitErr && <div className="login-error" role="alert" style={{ display: 'block', gridColumn: '1 / -1' }}>{awaitErr}</div>}
              <button type="submit" className="btn-primary" disabled={createAwaitingItem.isPending}>{createAwaitingItem.isPending ? 'Saving…' : 'Log item'}</button>
            </form>
          </Panel>
        </>
      )}

      {['projects', 'on-hold'].includes(tab) && (
        <Panel title={tab === 'on-hold' ? 'Projects on Hold' : 'My Projects'} search={{ value: projectSearch, onChange: setProjectSearch }}>
          {filterProjects(projectSummaryRows, projectSearch, row => row.project).filter(row => (row.project.status === 'On Hold') === (tab === 'on-hold')).length === 0 ? (
            <>
              <EmptyState text={projectSearch.trim() ? 'No projects match your search.' : tab === 'on-hold' ? 'No assigned projects on hold.' : 'No assigned projects in this section.'} />
              <p style={{ fontSize: 12.5, color: 'var(--ink-muted)', margin: '8px 0' }}>
                Active projects are not shown as assigned projects unless a team allocation exists.
              </p>
            </>
          ) : (
            <div className="teams-grid">
              {filterProjects(projectSummaryRows, projectSearch, row => row.project).filter(row => (row.project.status === 'On Hold') === (tab === 'on-hold')).map((row) => {
                const { project } = row;
                return (
                <article className="team-card" key={row.projectId}>
                  <div className="team-card-head">
                    <span className="team-card-name">{project.name ?? '—'}</span>
                    <StatusPill tone={toneFor(row.currentStatus)}>{row.currentStatus}</StatusPill>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginBottom: 8 }}>
                    {[project.jobNumber || project.code, project.branch].filter(Boolean).join(' · ') || '—'}
                  </div>
                  <div className="deliv-label">Client: {row.clientDetails || project.clientName || '—'}</div>
                  {project.status === 'On Hold' && <p>Hold reason: {project.hold?.reason || 'No reason recorded for this older hold.'}</p>}
                  <div className="field-grid" style={{ marginTop: 12 }}>
                    <Field label="My role" value={row.roleSummary} />
                    <Field label="Department / service" value={row.services} />
                    <Field label="Project stage" value={stageName(project.currentStage)} />
                    <Field label="Current status" value={row.currentStatus} />
                    <Field label="Planned vs. actual completion" value={row.plannedActual} />
                    <Field label="Pending tasks" value={row.pendingTasks} />
                    <Field label="Submission status" value={row.submission} />
                    <Field label="Delayed / on-time" value={row.timing} />
                    <Field label="GFC status" value={row.gfc} />
                    <Field label="Awaiting response" value={row.awaiting} />
                    <Field label="Transmittal status" value={row.transmittal} />
                  </div>
                  <button type="button" className="approve-btn" style={{ marginTop: 10 }} onClick={() => navigate(`/projects/${row.projectId}/stage-timeline`)}>Stage dates &amp; approvals</button>
                </article>
                );
              })}
            </div>
          )}
        </Panel>
      )}

      {tab === 'progress' && (
        <>
          <Panel
            title={workDay === today ? 'Work logged today' : `Work logged on ${displayDate(workDay)}`}
            sub={dayEntries.length === 0
              ? (workDay === today ? 'Nothing logged yet today' : 'Nothing logged on this date')
              : `${dayEntries.length} update(s) logged ${workDay === today ? 'today' : 'on this date'}`}
            actions={(
              <input
                type="date"
                aria-label="Work log date"
                className="form-input"
                style={{ maxWidth: 170 }}
                max={today}
                value={workDay}
                onChange={(e) => setWorkDay(e.target.value || today)}
              />
            )}
          >
            {dayEntriesQ.isLoading && workDay !== today ? (
              <EmptyState text="Loading…" />
            ) : (
              <div className="field-grid">
                <div className="field"><div className="field-label">Hours logged</div><div className="field-value mono">{dayHours.toFixed(1)}</div></div>
                <div className="field"><div className="field-label">Updates logged</div><div className="field-value mono">{dayEntries.length}</div></div>
                <div className="field"><div className="field-label">Extra hours (beyond 8h)</div><div className="field-value mono">{extraHoursDay.toFixed(1)}</div></div>
                <div className="field"><div className="field-label">Pending / overdue tasks</div><div className="field-value mono" style={dayPendingTasks.length > 0 ? { color: 'var(--rust)' } : undefined}>{dayPendingTasks.length}</div></div>
              </div>
            )}
          </Panel>
          <div className="two-col">
            <Panel title="Stage-wise progress">
              {byStage.length === 0 ? (
                <EmptyState text="No hours this week." />
              ) : (
                <table className="data">
                  <thead><tr><th>Stage</th><th>Hours this week</th></tr></thead>
                  <tbody>
                    {byStage.map(([s, h]) => (
                      <tr key={s}><td>{s}</td><td className="mono">{Number(h).toFixed(1)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
            <Panel title="Project-wise progress">
              {byProject.length === 0 ? (
                <EmptyState text="No hours this week." />
              ) : (
                <table className="data">
                  <thead><tr><th>Project</th><th>Hours this week</th></tr></thead>
                  <tbody>
                    {byProject.map(([p, h]) => (
                      <tr key={p}><td>{p}</td><td className="mono">{Number(h).toFixed(1)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
          </div>
          <div className="two-col">
            <Panel title="Sunday work">
              <DataTable
                columns={[
                  { key: 'date', label: 'Date', render: (e) => displayDate(e.date) },
                  { key: 'project', label: 'Project', render: (e) => projLabel(e.project) },
                  { key: 'hours', label: 'Hours', render: (e) => (e.hours == null ? '—' : Number(e.hours).toFixed(1)) },
                  { key: 'reason', label: 'Reason', render: (e) => e.notes ?? e.extraHoursReason ?? '—' },
                ]}
                rows={sundayEntries}
                emptyText="No Sunday work logged."
              />
            </Panel>
            <Panel title="Other holiday work">
              <DataTable
                columns={[
                  { key: 'date', label: 'Date', render: (e) => displayDate(e.date) },
                  { key: 'project', label: 'Project', render: (e) => projLabel(e.project) },
                  { key: 'hours', label: 'Hours', render: (e) => (e.hours == null ? '—' : Number(e.hours).toFixed(1)) },
                  { key: 'reason', label: 'Reason', render: (e) => e.notes ?? e.extraHoursReason ?? '—' },
                ]}
                rows={holidayEntries}
                emptyText="No holiday work logged."
              />
            </Panel>
          </div>
          <Panel
            title="Pending / overdue tasks"
            sub="Assigned by my team lead, who takes the follow-up action and approves my logged hours"
          >
            <DataTable
              columns={[
                { key: 'project', label: 'Project', render: (t) => projLabel(t.project) },
                { key: 'stage', label: 'Stage', render: (t) => t.stage ?? '—' },
                { key: 'deliverable', label: 'Deliverable', render: (t) => t.deliverable ?? t.notes ?? '—' },
                { key: 'due', label: 'Due', render: (t) => <>{displayDate(t.dueDate)}{t.dueDateHistory?.length ? <span className="load-badge" style={{ marginLeft: 6 }} title={`Original due ${displayDate(t.dueDateHistory[0].from)} · revised ${t.dueDateHistory.length}×`}>Revised</span> : null}</> },
                { key: 'priority', label: 'Priority', render: (t) => (t.priority ? <StatusPill tone={String(t.priority).toLowerCase() === 'high' ? 'amber' : 'neutral'}>{t.priority}</StatusPill> : '—') },
                { key: 'status', label: 'Status', render: (t) => <StatusPill tone={toneFor(t.status)}>{t.status ?? '—'}</StatusPill> },
              ]}
              rows={pendingTasks}
              emptyText="No pending tasks."
            />
          </Panel>
        </>
      )}

      {tab === 'deliverables' && (
        <>
          <ProjectDeliverables projects={availableProjects} showList={false} />
          <Panel title="Filter by date">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
              <div className="form-row" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="mw-draw-from">From</label>
                <input
                  id="mw-draw-from"
                  type="date"
                  className="form-input"
                  max={drawTo || undefined}
                  value={drawFrom}
                  onChange={(e) => setDrawFrom(e.target.value)}
                />
              </div>
              <div className="form-row" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="mw-draw-to">To</label>
                <input
                  id="mw-draw-to"
                  type="date"
                  className="form-input"
                  min={drawFrom || undefined}
                  value={drawTo}
                  onChange={(e) => setDrawTo(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="approve-btn"
                disabled={!drawFrom && !drawTo}
                onClick={() => { setDrawFrom(''); setDrawTo(''); }}
              >
                Clear
              </button>
            </div>
          </Panel>
          <Panel title="Drawing submission status" sub="Stage-wise, drawings I submitted">
            <DataTable
              columns={[
                { key: 'date', label: 'Date', render: (d) => displayDate(d.date ?? d.createdAt) },
                { key: 'project', label: 'Project', render: (d) => projLabel(d.project) },
                { key: 'stage', label: 'Stage', render: (d) => d.stage ?? '—' },
                { key: 'drawingNo', label: 'Drawing no.', render: (d) => d.drawingNo ?? d.drawing ?? '—' },
                { key: 'rev', label: 'Rev', render: (d) => d.rev ?? '—' },
                { key: 'submission', label: 'Submission status', render: (d) => (
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                    <StatusPill tone={toneFor(d.status === 'Resubmit' ? 'Awaiting' : d.status ?? DRAWING_SUBMITTED)}>{drawingSubmissionLabel(d)}</StatusPill>
                    {d.statusRemark && <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{d.statusRemark}</span>}
                  </span>
                ) },
                { key: 'delay', label: 'Delay / on-time', render: (d) => {
                  const v = d.delay ?? d.delayStatus ?? '—';
                  return /late|overdue|blocked/i.test(String(v)) ? <span style={{ color: 'var(--rust)' }}>{v}</span> : v;
                } },
              ]}
              rows={datedDrawings}
              emptyText={drawFrom || drawTo ? 'No drawings in this date range.' : 'You have not submitted any drawings yet.'}
            />
          </Panel>
          <Panel title="GFC drawing status">
            <DataTable
              columns={[
                { key: 'date', label: 'Date', render: (d) => displayDate(d.date ?? d.createdAt) },
                { key: 'drawing', label: 'Drawing', render: (d) => d.title ?? d.drawingNo ?? d.drawing ?? '—' },
                { key: 'project', label: 'Project', render: (d) => projLabel(d.project) },
                { key: 'status', label: 'Status', render: (d) => (d.progressPct != null && d.status == null ? `${d.progressPct}% complete` : <StatusPill tone={toneFor(d.status === 'Resubmit' ? 'Awaiting' : d.status ?? DRAWING_SUBMITTED)}>{drawingSubmissionLabel(d)}</StatusPill>) },
              ]}
              rows={gfcDrawings}
              emptyText={drawFrom || drawTo ? 'No drawings in this date range.' : 'No GFC drawings for your projects.'}
            />
          </Panel>
          <Panel title="Pending / awaiting responses">
            {rfisMineQ.isLoading ? <EmptyState text="Loading your waiting items…" /> : rfisMineQ.isError ? (
              <div className="login-error" role="alert" style={{ display: 'block' }}>{rfisMineQ.error.message}</div>
            ) : awaitingRfis.length === 0 ? <EmptyState text="Nothing is awaiting a response." /> : (
              <div className="teams-grid">
                {awaitingRfis.map((rfi) => (
                  <article className="team-card" key={rfi._id ?? rfi.id}>
                    <div className="team-card-name">{projLabel(rfi.project)} · {rfi.description ?? rfi.item ?? '—'}</div>
                    <div className="deliv-label">{awaitingOnLabel(rfi)} · {daysSince(rfi.createdAt)}</div>
                  </article>
                ))}
              </div>
            )}
          </Panel>
          <Panel title="Transmittal details">
            <MyTransmittals from={drawFrom} to={drawTo} />
          </Panel>
        </>
      )}

      {tab === 'update' && (
        <UpdateProgressForm ptlProjects={ptlProjects} hierarchyProjects={hierarchyQ.data?.items ?? EMPTY_LIST} allProjects={allProjectsQ.data?.items ?? EMPTY_LIST} activeProjects={activeProjects} myTasks={myTasks} teams={teams} />
      )}

      {tab === 'submissions' && (
        <Panel title="My submissions">
          <div className="form-row" style={{ maxWidth: 260 }}>
            <label className="form-label" htmlFor="my-submissions-status-filter">Status</label>
            <select
              id="my-submissions-status-filter"
              className="filter-select"
              value={subStatus}
              onChange={(e) => setSubStatus(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="approved">Approved</option>
              <option value="revise">Revise</option>
              <option value="awaiting response">Awaiting response</option>
              <option value="pending review">Pending review</option>
            </select>
          </div>
          <DataTable
            columns={[
              { key: 'wu', label: 'WU / Ref', render: (e) => wuDisplay(e) },
              { key: 'date', label: 'Date', render: (e) => fmtDate(e.date) },
              {
                key: 'project',
                label: 'Project',
                render: (e) => (
                  <>
                    {projLabel(e.project)}
                    {(e.otherHours ?? []).filter((r) => r?.project).map((r, i) => (
                      <div key={i} style={{ fontSize: 12, color: 'var(--ink-muted)' }}>Other project: {projLabel(r.project)} · {Number(r.hours ?? 0)} h{r.taskActivity ? ` · ${r.taskActivity}` : ''}</div>
                    ))}
                  </>
                ),
              },
              {
                key: 'hours',
                label: 'Hours',
                render: (e) => {
                  const other = (e.otherHours ?? []).reduce((sum, r) => sum + (Number(r?.hours) || 0), 0);
                  return `${Number(e.hours ?? 0)} h${other > 0 ? ` (+${Math.round(other * 100) / 100} h other)` : ''}`;
                },
              },
              { key: 'deliverable', label: 'Deliverable', render: (e) => e.deliverable ?? e.taskActivity ?? '—' },
              { key: 'progressPct', label: 'Progress %', render: (e) => e.progressPct ?? '—' },
              { key: 'status', label: 'Status', render: (e) => <StatusPill tone={toneFor(e.status)}>{updateStatusLabel(e.status)}</StatusPill> },
            ]}
            rows={subStatus ? myEntries.filter((e) => {
              const label = String(updateStatusLabel(e.status)).toLowerCase();
              if (subStatus === 'awaiting response') return label.includes('await');
              return label === subStatus;
            }) : myEntries}
            emptyText={subStatus ? 'No submissions in this status.' : 'No submissions yet.'}
          />
        </Panel>
      )}


    </>
  );
}

// YYYY-MM-DD key of a date-ish value, or '' when missing/invalid.
function dateKeyOf(v) {
  if (!v) return '';
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

// True when `v` falls inside the optional from / to (inclusive) range.
function inDateRange(v, from, to) {
  if (!from && !to) return true;
  const k = dateKeyOf(v);
  if (!k) return false;
  if (from && k < from) return false;
  if (to && k > to) return false;
  return true;
}

function MyTransmittals({ from = '', to = '' }) {
  const scopeQ = useQuery({
    queryKey: ['transmittals-mine'],
    queryFn: () => transmittalsApi.teamScope(),
  });
  const allRows = scopeQ.data?.items ?? EMPTY_LIST;
  const rows = useMemo(
    () => allRows.filter((r) => inDateRange(r.date, from, to)),
    [allRows, from, to],
  );
  if (scopeQ.isLoading) return <EmptyState text="Loading…" />;
  if (scopeQ.isError) {
    return <EmptyState text="Transmittal details are unavailable for this role." />;
  }
  return (
    <DataTable
      columns={[
        { key: 'trNo', label: 'TR no.', render: (r) => <span className="mono">{r.trNo}</span> },
        { key: 'project', label: 'Project', render: (r) => r.drawing?.project?.name ?? projLabel(r.drawing?.project) },
        { key: 'date', label: 'Date', render: (r) => (r.date ? displayDate(r.date) : '—') },
        { key: 'ack', label: 'Ack. status', render: (r) => <StatusPill tone={toneFor(r.status)}>{r.status ?? '—'}</StatusPill> },
      ]}
      rows={rows}
      emptyText={from || to ? 'No transmittals in this date range.' : 'No transmittals for your projects yet.'}
    />
  );
}
