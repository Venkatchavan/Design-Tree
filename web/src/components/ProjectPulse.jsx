import { Fragment, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { employeesApi, projectsApi, workEntriesApi } from '../lib/api.js';
import { billingApi } from '../lib/phase3Api.js';
import { revisionsApi } from '../lib/workApi.js';
import { departmentLabel } from '../lib/services.js';
import EmptyState from './EmptyState.jsx';
import Panel from './Panel.jsx';
import StatusPill from './StatusPill.jsx';
import Tabs from './Tabs.jsx';

const PULSE_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'manhours', label: 'Man-hours & cost' },
  { key: 'timeline', label: 'Timeline' },
  { key: 'delays', label: 'Delays & changes' },
];

const DAY = 86400000;

const idOf = (v) => {
  if (v && typeof v === 'object') return String(v._id ?? v.id ?? '');
  return String(v ?? '');
};

const inr = (v) => `₹${Math.round(Number(v ?? 0)).toLocaleString('en-IN')}`;

const fmtDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

const fmtShort = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleString('en-GB', { month: 'short' })} ’${String(d.getFullYear()).slice(2)}`;
};

const daysBetween = (a, b) => {
  const t1 = Date.parse(a);
  const t2 = Date.parse(b);
  if (Number.isNaN(t1) || Number.isNaN(t2)) return null;
  return Math.round((t2 - t1) / DAY);
};

const empDisplay = (e) => {
  if (!e || typeof e !== 'object') return '—';
  return [e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || e.email || '—';
};

const normRaisedBy = (v) => {
  const s = String(v ?? '').trim().toLowerCase();
  if (s.startsWith('client')) return 'Client';
  if (s.startsWith('architect')) return 'Architect';
  return s ? String(v).trim() : '—';
};

const isExternalReason = (reason) =>
  /client|architect|consultant|authority|site|external|information pending/i.test(String(reason ?? ''));

const SERVICE_DEPT = {
  structural: 'Structural', structure: 'Structural', str: 'Structural',
  electrical: 'Electrical', ele: 'Electrical',
  mechanical: 'Mechanical', hvac: 'Mechanical', mep: 'Mechanical',
  plumbing: 'Plumbing', phe: 'Plumbing',
  fire: 'Fire',
  qs: 'QS', 'qs/boq': 'QS',
  'qa/qc': 'QA/QC', qaqc: 'QA/QC',
  bim: 'BIM', gbs: 'GBS',
  'peer review': 'Peer Review', peer: 'Peer Review',
};
const deptOfService = (s) => SERVICE_DEPT[String(s ?? '').trim().toLowerCase()] ?? String(s ?? '').trim() ?? 'Unassigned';

const REASON_CODES = [
  { title: 'Normal design work', color: 'var(--blueprint)', codes: ['Planned Design', 'Planned Drafting', 'Planned BIM', 'Planned QA/QC'] },
  { title: 'Revision', color: 'var(--forest)', codes: ['Client Revision', 'Architect Revision', 'Internal Revision', 'QA/QC Revision', 'Peer Review Revision', 'Site Revision'] },
  { title: 'Delay', color: 'var(--amber)', codes: ['Internal Delay', 'Client Delay', 'Architect Delay', 'Consultant Delay', 'Approval Delay', 'Information Pending'] },
  { title: 'Rework', color: 'var(--copper)', codes: ['Design Error', 'Coordination Error', 'Documentation Error', 'QA/QC Observation', 'Peer Review Observation'] },
  { title: 'Change', color: 'var(--violet)', codes: ['Scope Change', 'Client Requirement Change', 'Architect Requirement Change', 'Authority Requirement', 'Site Requirement'] },
];

function Tile({ label, value, sub, tone }) {
  return (
    <div className="kpi-card">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value plain">{value}</div>
      {sub ? <div className={`dtp-sub${tone ? ` ${tone}` : ''}`}>{sub}</div> : null}
    </div>
  );
}

export default function ProjectPulse({ filter = '' }) {
  const [projectId, setProjectId] = useState('');
  const [tab, setTab] = useState('overview');
  const [expanded, setExpanded] = useState(null);

  const projectsQ = useQuery({ queryKey: ['pulse-projects'], queryFn: () => projectsApi.list({}) });
  const projectList = useMemo(() => {
    const items = projectsQ.data?.items ?? projectsQ.data ?? [];
    return Array.isArray(items) ? items : [];
  }, [projectsQ.data]);

  const selectedId = useMemo(() => {
    if (projectId && projectList.some((p) => String(p._id ?? p.id) === projectId)) return projectId;
    const f = String(filter ?? '').trim().toLowerCase();
    if (f) {
      const hit = projectList.find((p) => String(p.name ?? '').toLowerCase().includes(f));
      if (hit) return String(hit._id ?? hit.id);
    }
    const first = projectList[0];
    return first ? String(first._id ?? first.id) : '';
  }, [projectId, projectList, filter]);

  const detailQ = useQuery({
    queryKey: ['pulse-project', selectedId],
    queryFn: () => projectsApi.get(selectedId),
    enabled: !!selectedId,
    retry: false,
  });
  const stagesQ = useQuery({
    queryKey: ['pulse-stages', selectedId],
    queryFn: () => billingApi.stages({ project: selectedId }),
    enabled: !!selectedId,
    retry: false,
  });
  const revisionsQ = useQuery({
    queryKey: ['pulse-revisions', selectedId],
    queryFn: () => revisionsApi.list({ project: selectedId }),
    enabled: !!selectedId,
    retry: false,
  });
  const entriesQ = useQuery({
    queryKey: ['pulse-entries', selectedId],
    queryFn: () => workEntriesApi.list({ project: selectedId }),
    enabled: !!selectedId,
    retry: false,
  });
  const employeesQ = useQuery({ queryKey: ['pulse-employees'], queryFn: () => employeesApi.list({}) });
  const revenueQ = useQuery({ queryKey: ['pulse-revenue'], queryFn: billingApi.revenueByProject });

  const project = detailQ.data?.project ?? {};
  const pid = selectedId;

  const empById = useMemo(() => {
    const m = new Map();
    const items = employeesQ.data?.items ?? employeesQ.data ?? [];
    for (const e of Array.isArray(items) ? items : []) m.set(String(e._id ?? e.id), e);
    return m;
  }, [employeesQ.data]);

  const entries = useMemo(() => {
    const items = entriesQ.data?.items ?? entriesQ.data ?? [];
    return (Array.isArray(items) ? items : []).filter((e) => idOf(e.project) === pid);
  }, [entriesQ.data, pid]);

  const stageRows = useMemo(() => {
    const items = stagesQ.data?.items ?? [];
    return (Array.isArray(items) ? items : []).filter((s) => idOf(s.project) === pid);
  }, [stagesQ.data, pid]);

  const revisions = useMemo(() => {
    const items = revisionsQ.data?.items ?? [];
    return (Array.isArray(items) ? items : []).filter((r) => idOf(r.project) === pid);
  }, [revisionsQ.data, pid]);

  const revenueRow = useMemo(() => {
    const items = revenueQ.data?.items ?? [];
    return (Array.isArray(items) ? items : []).find((r) => String(r.id) === pid);
  }, [revenueQ.data, pid]);

  const costOf = (e) => Number(e.hours ?? 0) * Number(empById.get(idOf(e.employee))?.hourlyRate ?? 0);

  const totals = useMemo(() => {
    let regH = 0; let revH = 0; let rewH = 0; let regC = 0; let revC = 0; let rewC = 0;
    for (const e of entries) {
      const h = Number(e.hours ?? 0);
      const c = costOf(e);
      if (e.type === 'Revision') { revH += h; revC += c; }
      else if (e.type === 'Rework') { rewH += h; rewC += c; }
      else { regH += h; regC += c; }
    }
    return {
      regH, revH, rewH, totH: regH + revH + rewH,
      regC, revC, rewC, totC: regC + revC + rewC,
      avgRate: regH + revH + rewH > 0 ? (regC + revC + rewC) / (regH + revH + rewH) : 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, empById]);

  // Revision-type hours attributed to Client / Architect change classes.
  const changeAgg = useMemo(() => {
    const byDrawing = new Map();
    for (const r of revisions) {
      const d = String(r.drawing ?? '').trim();
      if (!d) continue;
      if (!byDrawing.has(d)) byDrawing.set(d, []);
      byDrawing.get(d).push(r);
    }
    const cls = { Client: { req: 0, hrs: 0 }, Architect: { req: 0, hrs: 0 } };
    for (const r of revisions) {
      const c = normRaisedBy(r.raisedBy);
      if (cls[c]) cls[c].req += 1;
    }
    const stageClass = new Map();
    for (const r of revisions) {
      const st = r.stage ?? '—';
      const c = normRaisedBy(r.raisedBy);
      if (!cls[c]) continue;
      const g = stageClass.get(st) ?? { Client: 0, Architect: 0 };
      g[c] += 1;
      stageClass.set(st, g);
    }
    const pickClass = (entry) => {
      const d = String(entry.drawing ?? '').trim();
      if (d && byDrawing.has(d)) {
        const list = byDrawing.get(d);
        const c0 = normRaisedBy(list[0]?.raisedBy);
        if (cls[c0]) return c0;
      }
      const g = stageClass.get(entry.stage ?? '—');
      if (g) return g.Client >= g.Architect ? 'Client' : 'Architect';
      return cls.Client.req >= cls.Architect.req ? 'Client' : 'Architect';
    };
    for (const e of entries) {
      if (e.type !== 'Revision') continue;
      cls[pickClass(e)].hrs += Number(e.hours ?? 0);
    }
    return cls;
  }, [entries, revisions]);

  // Delay log derived from StageStatus delay days + reason classification.
  const delayInfo = useMemo(() => {
    const rows = stageRows
      .filter((s) => Number(s.delayDays ?? 0) > 0)
      .map((s) => ({
        date: s.updatedAt ?? s.createdAt,
        stage: s.stage ?? '—',
        dept: deptOfService(s.service),
        service: s.service ?? '—',
        external: isExternalReason(s.reason),
        reason: s.reason || 'Delay recorded without a reason',
        days: Number(s.delayDays ?? 0),
      }))
      .sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')));
    const stageRate = new Map();
    const stageRework = new Map();
    const stageRevision = new Map();
    for (const e of entries) {
      const st = e.stage ?? '—';
      const eid = idOf(e.employee);
      const rate = Number(empById.get(eid)?.hourlyRate ?? 0);
      if (e.type === 'Rework') stageRework.set(st, (stageRework.get(st) ?? 0) + Number(e.hours ?? 0));
      if (e.type === 'Revision') stageRevision.set(st, (stageRevision.get(st) ?? 0) + Number(e.hours ?? 0));
      const g = stageRate.get(st) ?? { sum: 0, n: 0 };
      g.sum += rate; g.n += 1;
      stageRate.set(st, g);
    }
    const withCost = rows.map((r) => {
      const pool = r.external ? (stageRevision.get(r.stage) ?? 0) : (stageRework.get(r.stage) ?? 0);
      const peers = rows.filter((x) => x.stage === r.stage && x.external === r.external).length || 1;
      const hrs = Math.round((pool / peers) * 10) / 10;
      const g = stageRate.get(r.stage);
      const rate = g && g.n > 0 ? g.sum / g.n : totals.avgRate;
      return { ...r, hrs, cost: Math.round(hrs * rate) };
    });
    const sum = (list, k) => list.reduce((s, r) => s + Number(r[k] ?? 0), 0);
    const internal = withCost.filter((r) => !r.external);
    const external = withCost.filter((r) => r.external);
    return {
      rows: withCost,
      internal: { days: sum(internal, 'days'), hrs: sum(internal, 'hrs'), cost: sum(internal, 'cost'), events: internal.length },
      external: { days: sum(external, 'days'), hrs: sum(external, 'hrs'), cost: sum(external, 'cost'), events: external.length },
      totalDays: sum(withCost, 'days'),
      slipDays: withCost.reduce((m, r) => Math.max(m, r.days), 0),
    };
  }, [stageRows, entries, empById, totals.avgRate]);

  const reasonDays = useMemo(() => {
    const m = new Map();
    for (const r of delayInfo.rows) m.set(r.reason, (m.get(r.reason) ?? 0) + r.days);
    return [...m.entries()].map(([reason, days]) => ({ reason, days })).sort((a, b) => b.days - a.days);
  }, [delayInfo.rows]);

  // Stage performance: grouped StageStatus rows + entry-only stages.
  const stagePerf = useMemo(() => {
    const groups = new Map();
    for (const s of stageRows) {
      const k = s.stage ?? '—';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(s);
    }
    const entryStages = new Map();
    for (const e of entries) {
      const k = e.stage ?? '—';
      if (!entryStages.has(k)) entryStages.set(k, { min: null, max: null });
      const g = entryStages.get(k);
      if (e.date) {
        if (!g.min || e.date < g.min) g.min = e.date;
        if (!g.max || e.date > g.max) g.max = e.date;
      }
    }
    const today = new Date().toISOString().slice(0, 10);
    const out = [];
    for (const [stage, list] of groups) {
      const starts = list.map((s) => s.createdAt).filter(Boolean);
      const plannedEnds = list.map((s) => s.plannedCompletion).filter(Boolean);
      const plannedStart = starts.length ? starts.reduce((a, b) => (a < b ? a : b)) : null;
      const plannedEnd = plannedEnds.length ? plannedEnds.reduce((a, b) => (a > b ? a : b)) : null;
      const completed = list.filter((s) => String(s.currentStatus ?? '').toLowerCase() === 'completed');
      const actualEnd = completed.length
        ? completed.map((s) => s.updatedAt ?? s.plannedCompletion).filter(Boolean).reduce((a, b) => (a > b ? a : b))
        : today;
      const lower = list.map((s) => String(s.currentStatus ?? '').toLowerCase());
      const status = lower.every((v) => v === 'completed')
        ? 'Completed'
        : lower.some((v) => ['in progress', 'inprogress', 'ongoing', 'revision', 'on hold', 'onhold'].includes(v))
          ? 'In progress'
          : 'Not started';
      const delay = list.reduce((m, s) => Math.max(m, Number(s.delayDays ?? 0)), 0);
      const reason = (list.find((s) => s.reason)?.reason) ?? (status === 'In progress' ? 'In progress' : status === 'Completed' ? '—' : 'Not started');
      const order = ['Billed', 'Ready for billing', 'Pending'];
      const billing = list.map((s) => s.billingReadiness).filter(Boolean).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0] ?? '—';
      const services = [...new Set(list.map((s) => s.service).filter(Boolean))];
      out.push({ stage, services, plannedStart, plannedEnd, actualStart: plannedStart, actualEnd, status, delay, reason, billing });
    }
    for (const [stage, g] of entryStages) {
      if (groups.has(stage)) continue;
      out.push({
        stage, services: [], plannedStart: null, plannedEnd: null,
        actualStart: g.min, actualEnd: g.max ?? today,
        status: 'In progress', delay: 0, reason: 'Logged effort, no stage tracker', billing: '—',
      });
    }
    out.sort((a, b) => String(a.actualStart ?? a.plannedStart ?? '').localeCompare(String(b.actualStart ?? b.plannedStart ?? '')));
    return out;
  }, [stageRows, entries]);

  const gantt = useMemo(() => {
    const points = [];
    for (const s of stagePerf) {
      if (s.plannedStart) points.push(s.plannedStart);
      if (s.plannedEnd) points.push(s.plannedEnd);
      if (s.actualStart) points.push(s.actualStart);
      if (s.actualEnd) points.push(s.actualEnd);
    }
    if (!points.length) return null;
    const min = points.reduce((a, b) => (a < b ? a : b)).slice(0, 10);
    const maxRaw = points.reduce((a, b) => (a > b ? a : b)).slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    const max = maxRaw < today ? today : maxRaw;
    const span = Math.max(1, daysBetween(min, max) ?? 1);
    const pos = (d) => {
      if (!d) return null;
      const v = daysBetween(min, String(d).slice(0, 10));
      if (v == null) return null;
      return Math.min(100, Math.max(0, (v / span) * 100));
    };
    const months = [];
    const cursor = new Date(`${min}T00:00:00`);
    cursor.setDate(1);
    const endD = new Date(`${max}T00:00:00`);
    while (cursor <= endD) {
      const iso = cursor.toISOString().slice(0, 10);
      months.push({ iso, label: `${cursor.toLocaleString('en-GB', { month: 'short' })} ’${String(cursor.getFullYear()).slice(2)}` });
      cursor.setMonth(cursor.getMonth() + 1);
      if (months.length > 24) break;
    }
    return { min, max, today, span, pos, months };
  }, [stagePerf]);

  const deptAgg = useMemo(() => {
    const m = new Map();
    for (const e of entries) {
      const emp = empById.get(idOf(e.employee));
      const dept = departmentLabel(emp?.department) ?? 'Unassigned';
      const h = Number(e.hours ?? 0);
      const c = costOf(e);
      const g = m.get(dept) ?? { dept, hrs: 0, cost: 0, rework: 0, revH: 0 };
      g.hrs += h; g.cost += c;
      if (e.type === 'Rework') g.rework += h;
      if (e.type === 'Revision') g.revH += h;
      m.set(dept, g);
    }
    const revByStage = new Map();
    for (const r of revisions) {
      const st = r.stage ?? '—';
      revByStage.set(st, (revByStage.get(st) ?? 0) + 1);
    }
    const stageDept = new Map();
    for (const e of entries) {
      const st = e.stage ?? '—';
      const emp = empById.get(idOf(e.employee));
      const dept = departmentLabel(emp?.department) ?? 'Unassigned';
      const g = stageDept.get(st) ?? new Map();
      g.set(dept, (g.get(dept) ?? 0) + Number(e.hours ?? 0));
      stageDept.set(st, g);
    }
    const deptRevisions = new Map();
    const deptDelays = new Map();
    for (const [st, n] of revByStage) {
      const g = stageDept.get(st);
      if (!g) continue;
      const top = [...g.entries()].sort((a, b) => b[1] - a[1])[0][0];
      deptRevisions.set(top, (deptRevisions.get(top) ?? 0) + n);
    }
    for (const s of stageRows) {
      const d = deptOfService(s.service);
      deptDelays.set(d, (deptDelays.get(d) ?? 0) + Number(s.delayDays ?? 0));
    }
    return [...m.values()]
      .map((g) => ({
        ...g,
        hrs: Math.round(g.hrs * 10) / 10,
        cost: Math.round(g.cost),
        rework: Math.round(g.rework * 10) / 10,
        revisions: deptRevisions.get(g.dept) ?? 0,
        delayDays: deptDelays.get(g.dept) ?? 0,
      }))
      .sort((a, b) => b.hrs - a.hrs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, empById, revisions, stageRows]);

  const empAgg = useMemo(() => {
    const m = new Map();
    for (const e of entries) {
      const eid = idOf(e.employee);
      const h = Number(e.hours ?? 0);
      const c = costOf(e);
      const g = m.get(eid) ?? { emp: empById.get(eid), reg: 0, rev: 0, rew: 0, cost: 0 };
      if (e.type === 'Revision') g.rev += h;
      else if (e.type === 'Rework') g.rew += h;
      else g.reg += h;
      g.cost += c;
      m.set(eid, g);
    }
    return [...m.values()]
      .map((g) => ({
        ...g,
        total: Math.round((g.reg + g.rev + g.rew) * 10) / 10,
        cost: Math.round(g.cost),
        share: totals.totC > 0 ? (g.cost / totals.totC) * 100 : 0,
        rate: (g.reg + g.rev + g.rew) > 0 ? g.cost / (g.reg + g.rev + g.rew) : 0,
      }))
      .sort((a, b) => b.cost - a.cost);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, empById, totals.totC]);

  const revAnalysis = useMemo(() => {
    const byDrawing = new Map();
    for (const r of revisions) {
      const d = String(r.drawing ?? '').trim();
      if (!byDrawing.has(d)) byDrawing.set(d, []);
      byDrawing.get(d).push(r);
    }
    const direct = new Map();
    const pool = new Map();
    for (const e of entries) {
      if (e.type !== 'Revision') continue;
      const d = String(e.drawing ?? '').trim();
      const h = Number(e.hours ?? 0);
      if (d && byDrawing.has(d)) {
        const list = byDrawing.get(d);
        const each = h / list.length;
        for (const r of list) direct.set(r, (direct.get(r) ?? 0) + each);
      } else {
        const st = e.stage ?? '—';
        pool.set(st, (pool.get(st) ?? 0) + h);
      }
    }
    const rows = revisions.map((r) => {
      let hrs = direct.get(r) ?? 0;
      if (hrs === 0) {
        const st = r.stage ?? '—';
        const peers = revisions.filter((x) => (x.stage ?? '—') === st && !(direct.get(x) > 0));
        const share = (pool.get(st) ?? 0) / (peers.length || 1);
        if (peers.includes(r)) hrs = share;
      }
      return {
        rev: r,
        date: r.dateRaised ?? r.createdAt,
        stage: r.stage ?? '—',
        drawing: r.drawing || '—',
        reason: `${normRaisedBy(r.raisedBy) === '—' ? '' : `${normRaisedBy(r.raisedBy)} · `}${r.details ?? '—'}`,
        hrs: Math.round(hrs * 10) / 10,
      };
    }).sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')));
    const revHrsByStage = new Map();
    for (const e of entries) {
      if (e.type !== 'Revision') continue;
      const st = e.stage ?? '—';
      revHrsByStage.set(st, (revHrsByStage.get(st) ?? 0) + Number(e.hours ?? 0));
    }
    return {
      rows,
      byStage: [...revHrsByStage.entries()].map(([stage, hrs]) => ({ stage, hrs: Math.round(hrs * 10) / 10 })).sort((a, b) => b.hrs - a.hrs),
      totHrs: Math.round(totals.revH * 10) / 10,
      cost: Math.round(totals.revC),
    };
  }, [entries, revisions, totals.revH, totals.revC]);

  const quotedFee = Number(revenueRow?.contract ?? project.quotedFee ?? 0);
  const marginNow = quotedFee - totals.totC;
  const marginPct = quotedFee > 0 ? (marginNow / quotedFee) * 100 : 0;

  const contacts = project.contacts ?? {};
  const loc = project.location ?? {};
  const slip = delayInfo.slipDays;
  const isDelayed = slip > 0;
  const plannedCompletion = project.expectedCompletion;
  const currentExpected = plannedCompletion && slip > 0
    ? new Date(Date.parse(plannedCompletion) + slip * DAY).toISOString()
    : plannedCompletion;
  const asOf = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  const loading = detailQ.isLoading || stagesQ.isLoading || revisionsQ.isLoading || entriesQ.isLoading;
  const loadError = detailQ.error ?? stagesQ.error ?? revisionsQ.error ?? entriesQ.error;

  const toggle = (k) => setExpanded((prev) => (prev === k ? null : k));

  if (projectsQ.isLoading) return <div id="view-designtreepulse"><EmptyState text="Loading projects…" /></div>;
  if (projectList.length === 0) return <div id="view-designtreepulse"><EmptyState text="No projects found." /></div>;

  const statusLabel = project.status === 'Completed' ? 'Completed' : isDelayed ? 'Delayed' : (project.status ?? '—');
  const metaItems = [
    ['Client', contacts.client?.company || contacts.client?.name || project.clientName || '—'],
    ['Architect', contacts.architect?.company || contacts.architect?.name || '—'],
    ['Location', [loc.city, loc.state].filter(Boolean).join(', ') || loc.label || '—'],
    ['Project type', project.projectType || '—'],
    ['Start date', fmtDate(project.startDate)],
    ['Planned completion', fmtDate(plannedCompletion)],
    ['Current expected', fmtDate(currentExpected)],
    ['Actual completion', project.actualCompletion ? fmtDate(project.actualCompletion) : 'In progress'],
  ];
  const delayTotal = delayInfo.internal.days + delayInfo.external.days;

  return (
    <div id="view-designtreepulse">
      <Panel
        title="Project"
        sub={`Data as of ${asOf}`}
        actions={(
          <div className="dtp-project-ctl">
            <select
              id="dtp-project-select"
              className="filter-select"
              aria-label="Project"
              value={selectedId}
              onChange={(e) => { setProjectId(e.target.value); setExpanded(null); }}
            >
              {projectList.map((p) => (
                <option key={String(p._id ?? p.id)} value={String(p._id ?? p.id)}>
                  {p.jobNumber ? `${p.jobNumber} — ` : ''}{p.name}
                </option>
              ))}
            </select>
            <StatusPill status={statusLabel} />
          </div>
        )}
      >
        <div className="dtp-meta">
          {metaItems.map(([k, v]) => (
            <div className="field" key={k}>
              <div className="field-label">{k}</div>
              <div className="field-value">{v}</div>
            </div>
          ))}
        </div>
      </Panel>

      {loading ? (
        <EmptyState text="Loading project performance…" />
      ) : loadError ? (
        <div className="login-error" role="alert" style={{ display: 'block' }}>Could not load project data: {loadError.message}</div>
      ) : (
        <>
          <Tabs tabs={PULSE_TABS} active={tab} onChange={setTab} label="Project cost and performance" />

          {tab === 'overview' && (
            <>
              <Panel title="Management summary" sub="Cost, schedule and the extra effort behind any variance, from work records, the delay log and the revision log.">
                <div className="kpi-grid">
                  <Tile label="Planned cost" value="—" sub="No cost baseline tracked" />
                  <Tile label="Actual cost" value={inr(totals.totC)} />
                  <Tile label="Cost variance" value="—" sub="Needs a planned baseline" />
                  <Tile label="Planned hours" value="—" sub="No hours baseline tracked" />
                  <Tile label="Actual hours" value={`${Math.round(totals.totH).toLocaleString('en-IN')} hrs`} />
                  <Tile label="Additional hours" value={`+${Math.round((totals.revH + totals.rewH)).toLocaleString('en-IN')} hrs`} sub="Revision + rework" tone="up" />
                  <Tile label="Total revisions" value={revisions.length} />
                  <Tile label="Total rework hours" value={`${Math.round(totals.rewH).toLocaleString('en-IN')} hrs`} />
                  <Tile label="Client waiting days" value={`${delayInfo.external.days} days`} />
                  <Tile label="Internal delay days" value={`${delayInfo.internal.days} days`} />
                  <Tile label="External delay days" value={`${delayInfo.external.days} days`} />
                  <Tile label="Additional days (net)" value={`+${slip} days`} sub="vs. planned completion" tone={slip > 0 ? 'up' : undefined} />
                </div>
                <p className="page-sub dtp-note">Planned cost and hours show — until a baseline is tracked; every other figure is live. <a className="dtp-link" href="/work-progress">View daily log →</a></p>
              </Panel>

              <Panel title="Project cost summary" sub="Employee cost is hours × that employee’s configured hourly rate. Labour cost sums every employee’s cost, with no manual entry and no blended rate.">
                <div className="kpi-grid cols-3">
                  <Tile label="Planned man-hours" value="—" />
                  <Tile label="Actual man-hours" value={`${Math.round(totals.totH).toLocaleString('en-IN')} hrs`} />
                  <Tile label="Remaining man-hours" value="—" sub="Needs a planned baseline" />
                  <Tile label="Planned labour cost" value="—" />
                  <Tile label="Actual labour cost" value={inr(totals.totC)} />
                  <Tile label="Cost variance %" value="—" sub="Needs a planned baseline" />
                  <Tile label="Total rework hours" value={`${Math.round(totals.rewH).toLocaleString('en-IN')} hrs`} />
                  <Tile label="Total revision hours" value={`${Math.round(totals.revH).toLocaleString('en-IN')} hrs`} />
                  <Tile label="Total delay days" value={`${delayInfo.totalDays} days`} />
                </div>
                <p className="page-sub dtp-note"><a className="dtp-link" href="/work-progress">View daily log →</a></p>
              </Panel>

              <Panel title="Quoted fee and margin" sub="What is left of the quoted fee once real labour cost is netted out.">
                <div className="kpi-grid cols-3">
                  <Tile label="Quoted fee" value={inr(quotedFee)} />
                  <Tile label="Margin at quote time" value="—" sub="Needs a planned cost baseline" />
                  <Tile label="Margin remaining now" value={inr(marginNow)} sub={quotedFee > 0 ? `${marginPct >= 0 ? '+' : ''}${marginPct.toFixed(1)}% of quote` : ''} tone={marginNow < 0 ? 'up' : 'down'} />
                </div>
                <div className="margin-legend">
                  <span className="li"><span className="sw" style={{ background: 'var(--blueprint)' }} />Actual cost</span>
                  <span className="li"><span className="sw" style={{ background: 'var(--ink)', width: 2 }} />Quoted fee</span>
                </div>
                {quotedFee > 0 ? (
                  <div className="margin-track">
                    <div className="margin-actual" style={{ width: `${Math.min(100, (totals.totC / quotedFee) * 100)}%`, background: marginNow < 0 ? 'var(--rust)' : 'var(--blueprint)' }} />
                    <div className="margin-quotemark" style={{ left: '100%' }} />
                  </div>
                ) : (
                  <EmptyState text="No quoted fee set for this project." />
                )}
                <p className="page-sub dtp-note">{inr(marginNow)} of margin remaining on this project — {marginPct >= 0 ? '+' : ''}{marginPct.toFixed(1)}% of the {inr(quotedFee)} quoted fee.</p>
              </Panel>

              <Panel title="Completion variance" sub="How the expected finish date has moved since kickoff.">
                {plannedCompletion ? (
                  <div className="ctimeline">
                    <div className="line" />
                    <span className="pt" style={{ left: '8%', background: 'var(--blueprint)' }} />
                    <span className="pt-label" style={{ left: '8%' }}>Planned</span>
                    <span className="pt-date" style={{ left: '8%' }}>{fmtDate(plannedCompletion)}</span>
                    <span className="pt" style={{ left: '88%', background: isDelayed ? 'var(--rust)' : 'var(--blueprint)' }} />
                    <span className="pt-label end" style={{ left: '88%' }}>Revised / current expected</span>
                    <span className="pt-date end" style={{ left: '88%' }}>{fmtDate(currentExpected)}</span>
                  </div>
                ) : (
                  <EmptyState text="No planned completion date set for this project." />
                )}
                <div className="kpi-grid cols-4">
                  <Tile label="Planned duration" value={plannedCompletion && project.startDate ? `${daysBetween(project.startDate, plannedCompletion) ?? '—'} days` : '—'} />
                  <Tile label="Elapsed so far" value={project.startDate ? `${daysBetween(project.startDate, new Date().toISOString()) ?? '—'} days` : '—'} />
                  <Tile label="Additional days" value={`+${slip} days`} tone={slip > 0 ? 'up' : undefined} />
                  <Tile label="Change-driven delay days" value={`${delayInfo.external.days} days`} />
                </div>
              </Panel>
            </>
          )}

          {tab === 'manhours' && (
            <>
              <Panel title="Man-hours by department" sub="Actual hours logged per department; the outline marks the planned budget once one is tracked.">
                <div className="bbar-legend">
                  <span className="li"><span className="sw planned" />Planned</span>
                  <span className="li"><span className="sw actual" />Actual</span>
                </div>
                {deptAgg.length === 0 && <EmptyState text="No hours logged on this project yet." />}
                {deptAgg.map((d) => {
                  const max = Math.max(1, ...deptAgg.map((x) => x.hrs));
                  return (
                    <div className="bbar-row" key={d.dept}>
                      <span className="bbar-label">{d.dept}</span>
                      <span className="bbar-track">
                        <span className="bbar-actual" style={{ width: `${(d.hrs / max) * 100}%` }} />
                      </span>
                      <span className="bbar-meta"><b>{Math.round(d.hrs)} hrs</b> actual · planned —</span>
                    </div>
                  );
                })}
                <p className="page-sub dtp-note">Department hour budgets are not tracked yet, so no planned outlines or variances can be shown. Actuals are live from work entries.</p>
              </Panel>

              <Panel title="Department-wise cost and delay" sub="Click a department to see the employees behind its numbers. Cost is always hours × each employee’s configured rate.">
                {deptAgg.length === 0 ? <EmptyState text="No hours logged on this project yet." /> : (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="data">
                      <thead>
                        <tr><th>Department</th><th>Planned hrs</th><th>Actual hrs</th><th>Cost</th><th>Rework hrs</th><th>Revisions</th><th>Delay days</th></tr>
                      </thead>
                      <tbody>
                        {deptAgg.map((d) => {
                          const key = `dept-${d.dept}`;
                          const open = expanded === key;
                          const people = empAgg.filter((p) => (departmentLabel(p.emp?.department) ?? 'Unassigned') === d.dept);
                          return (
                            <Fragment key={key}>
                              <tr className="row-click" aria-expanded={open} onClick={() => toggle(key)}>
                                <td><span className="chev">▸</span>{d.dept}</td>
                                <td className="mono">—</td>
                                <td className="mono">{d.hrs}</td>
                                <td className="mono">{inr(d.cost)}</td>
                                <td className="mono">{d.rework}</td>
                                <td className="mono">{d.revisions}</td>
                                <td className="mono">{d.delayDays}</td>
                              </tr>
                              {open && (
                                <tr key={`${key}-detail`} className="dtp-detail">
                                  <td colSpan={7}>
                                    <table className="data">
                                      <thead><tr><th>Employee</th><th>Hours</th><th>Cost</th></tr></thead>
                                      <tbody>
                                        {people.map((p) => (
                                          <tr key={idOf(p.emp?._id ?? p.emp)}>
                                            <td>{empDisplay(p.emp)} · {p.emp?.designation ?? '—'}</td>
                                            <td className="mono">{p.total}</td>
                                            <td className="mono">{inr(p.cost)}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>

              <Panel title="Cost impact of delays" sub={`Planned labour cost of — grew to ${inr(totals.totC)}, split by the kind of additional effort that caused it.`}>
                <div className="kpi-grid">
                  <Tile label="Internal rework" value={inr(totals.rewC)} sub={`${Math.round(totals.rewH)} hrs`} />
                  <Tile label="Client changes" value={inr(changeAgg.Client.hrs * totals.avgRate)} sub={`${Math.round(changeAgg.Client.hrs)} hrs`} />
                  <Tile label="Architect changes" value={inr(changeAgg.Architect.hrs * totals.avgRate)} sub={`${Math.round(changeAgg.Architect.hrs)} hrs`} />
                  <Tile label="Coordination" value={inr(Math.max(0, totals.revC - (changeAgg.Client.hrs + changeAgg.Architect.hrs) * totals.avgRate))} sub="Other revision effort" />
                  <Tile label="QA/QC rework" value={inr((deptAgg.find((d) => d.dept === 'QA/QC')?.rework ?? 0) * totals.avgRate)} sub={`${deptAgg.find((d) => d.dept === 'QA/QC')?.rework ?? 0} hrs`} />
                  <Tile label="Total additional cost" value={inr(totals.revC + totals.rewC)} sub="Revision + rework" />
                  <Tile label="Total actual labour cost" value={inr(totals.totC)} />
                </div>
              </Panel>
            </>
          )}

          {tab === 'timeline' && (
            <>
              <Panel title="Stage-wise performance" sub="Every tracked stage, planned against actual. Scroll sideways to see the full timeline.">
                <div className="bbar-legend">
                  <span className="li"><span className="sw planned" />Planned window</span>
                  <span className="li"><span className="sw actual" />Actual — on time</span>
                  <span className="li"><span className="sw" style={{ background: 'var(--copper)' }} />Actual — delayed</span>
                  <span className="li"><span className="sw" style={{ background: 'var(--amber)' }} />In progress</span>
                  <span className="li"><span className="sw" style={{ background: 'var(--rust)', width: 2 }} />Today</span>
                </div>
                {!gantt && <EmptyState text="No stage windows tracked for this project yet." />}
                {gantt && (
                  <div className="gantt-wrap">
                    <div className="gantt-inner">
                      <div className="gantt-scale">
                        {gantt.months.map((m) => (
                          <span key={m.iso} style={{ left: `${gantt.pos(m.iso) ?? 0}%` }}>{m.label}</span>
                        ))}
                      </div>
                      <div className="gantt">
                        {stagePerf.map((s) => {
                          const p0 = gantt.pos(s.plannedStart);
                          const p1 = gantt.pos(s.plannedEnd);
                          const a0 = gantt.pos(s.actualStart);
                          const a1 = gantt.pos(s.actualEnd ?? gantt.today);
                          const cls = s.status === 'Completed' ? (s.delay > 0 ? 'late' : 'ontime') : 'progress';
                          return (
                            <div className="gantt-row" key={s.stage}>
                              <div className="gantt-rowlabel">
                                <div className="abbr">{s.stage}</div>
                                <div className="full">{s.services.join(', ') || '—'}</div>
                              </div>
                              <div className="gantt-track">
                                {p0 != null && p1 != null && (
                                  <div className="gantt-planned" style={{ left: `${p0}%`, width: `${Math.max(1, p1 - p0)}%` }} />
                                )}
                                {a0 != null && a1 != null ? (
                                  <div className={`gantt-actual ${cls}`} style={{ left: `${a0}%`, width: `${Math.max(1.5, a1 - a0)}%` }} />
                                ) : (
                                  <span className="gantt-notstarted" style={{ left: '2%' }}>not started</span>
                                )}
                                <div className="gantt-today" style={{ left: `${gantt.pos(gantt.today) ?? 100}%` }} />
                              </div>
                              <div className="gantt-delta">
                                {s.status === 'In progress' ? 'in progress' : s.delay > 0 ? `+${s.delay}d` : s.status === 'Completed' ? 'on time' : 'pending'}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </Panel>

              <Panel title="Stage detail" sub="Planned and actual windows, delay and billing status for each stage of the workflow.">
                {stagePerf.length === 0 ? <EmptyState text="No stages tracked for this project yet." /> : (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="data">
                      <thead>
                        <tr><th>Stage</th><th>Planned window</th><th>Actual window</th><th>Delay</th><th>Delay reason</th><th>Billing status</th></tr>
                      </thead>
                      <tbody>
                        {stagePerf.map((s) => (
                          <tr key={s.stage}>
                            <td><div className="proj-name">{s.stage}</div><div className="proj-code">{s.services.join(', ') || '—'}</div></td>
                            <td className="mono">{s.plannedStart || s.plannedEnd ? `${fmtShort(s.plannedStart)} – ${fmtShort(s.plannedEnd)}` : '—'}</td>
                            <td className="mono">{s.actualStart || s.actualEnd ? `${fmtShort(s.actualStart)} – ${s.status === 'In progress' ? 'ongoing' : fmtShort(s.actualEnd)}` : '—'}</td>
                            <td className="mono">{s.delay > 0 ? `+${s.delay}d` : s.status === 'In progress' ? '—' : '—'}</td>
                            <td>{s.reason}</td>
                            <td>{s.billing}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
            </>
          )}

          {tab === 'delays' && (
            <>
              <Panel title="Internal vs external delay" sub="Every day of slip is attributed to a documented internal or external cause. Delay hours are the rework (internal) and revision (external) hours logged against the delayed stages, costed at the rates of the people who logged them.">
                <div className="section-label">Internal delay</div>
                <div className="kpi-grid">
                  <Tile label="Total days" value={`${delayInfo.internal.days}d`} />
                  <Tile label="Total hours" value={`${delayInfo.internal.hrs} hrs`} />
                  <Tile label="Cost impact" value={inr(delayInfo.internal.cost)} />
                  <Tile label="Events" value={delayInfo.internal.events} />
                </div>
                <div className="section-label">External delay</div>
                <div className="kpi-grid">
                  <Tile label="Total days" value={`${delayInfo.external.days}d`} />
                  <Tile label="Total hours" value={`${delayInfo.external.hrs} hrs`} />
                  <Tile label="Cost impact" value={inr(delayInfo.external.cost)} />
                  <Tile label="Events" value={delayInfo.external.events} />
                </div>
                {delayTotal > 0 && (
                  <>
                    <div className="stackbar">
                      <div style={{ width: `${(delayInfo.internal.days / delayTotal) * 100}%`, background: 'var(--blueprint)' }} />
                      <div style={{ width: `${(delayInfo.external.days / delayTotal) * 100}%`, background: 'var(--copper)' }} />
                    </div>
                    <div className="stackbar-legend">
                      <span className="li"><span className="sw" style={{ background: 'var(--blueprint)' }} />Internal: {delayInfo.internal.days} days ({Math.round((delayInfo.internal.days / delayTotal) * 100)}%)</span>
                      <span className="li"><span className="sw" style={{ background: 'var(--copper)' }} />External: {delayInfo.external.days} days ({Math.round((delayInfo.external.days / delayTotal) * 100)}%)</span>
                    </div>
                  </>
                )}
              </Panel>

              <Panel title="Delay analysis log" sub="Every delay is tied to a stage, date, reason, hours and cost. Click a row for the full record.">
                {delayInfo.rows.length === 0 ? <EmptyState text="No delayed stages on this project." /> : (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="data">
                      <thead>
                        <tr><th>Date</th><th>Stage</th><th>Dept.</th><th>Type</th><th>Reason</th><th>Days</th><th>Hours</th><th>Cost impact</th></tr>
                      </thead>
                      <tbody>
                        {delayInfo.rows.map((r, i) => {
                          const key = `delay-${i}`;
                          const open = expanded === key;
                          return (
                            <Fragment key={key}>
                              <tr className="row-click" aria-expanded={open} onClick={() => toggle(key)}>
                                <td className="mono">{fmtShort(r.date)}</td>
                                <td>{r.stage}</td>
                                <td>{r.dept}</td>
                                <td><StatusPill tone={r.external ? 'amber' : 'neutral'}>{r.external ? 'External' : 'Internal'}</StatusPill></td>
                                <td>{r.reason}</td>
                                <td className="mono">{r.days}</td>
                                <td className="mono">{r.hrs}</td>
                                <td className="mono">{inr(r.cost)}</td>
                              </tr>
                              {open && (
                                <tr key={`${key}-detail`} className="dtp-detail">
                                  <td colSpan={8}>
                                    <div className="dtp-meta">
                                      {[
                                        ['Service', r.service],
                                        ['Type', r.external ? 'External' : 'Internal'],
                                        ['Reason', r.reason],
                                        ['Days', r.days],
                                        ['Hours', r.hrs],
                                        ['Cost impact', inr(r.cost)],
                                      ].map(([k, v]) => (
                                        <div className="field" key={k}>
                                          <div className="field-label">{k}</div>
                                          <div className="field-value">{v}</div>
                                        </div>
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>

              <Panel title="Delay days by reason" sub="Ranked from the log above. The longest bars are where a recurring process fix would pay off most.">
                {reasonDays.length === 0 && <EmptyState text="No delays logged." />}
                {reasonDays.map((r) => {
                  const max = Math.max(1, ...reasonDays.map((x) => x.days));
                  return (
                    <div className="rbar-row" key={r.reason}>
                      <span className="rbar-label">{r.reason}</span>
                      <span className="rbar-track"><span className="rbar-fill" style={{ width: `${(r.days / max) * 100}%` }} /></span>
                      <span className="rbar-val">{r.days}d</span>
                    </div>
                  );
                })}
              </Panel>

              <Panel title="Revision and rework analysis" sub="Revision cost is revision hours × the average hourly rate of the department that did the work.">
                {revAnalysis.rows.length === 0 ? <EmptyState text="No revisions logged on this project." /> : (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="data">
                      <thead>
                        <tr><th>Date</th><th>Stage</th><th>Drawing</th><th>Reason</th><th>Hours</th></tr>
                      </thead>
                      <tbody>
                        {revAnalysis.rows.map((r, i) => (
                          <tr key={i}>
                            <td className="mono">{fmtShort(r.date)}</td>
                            <td>{r.stage}</td>
                            <td className="mono">{r.drawing}</td>
                            <td>{r.reason}</td>
                            <td className="mono">{r.hrs || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="section-label" style={{ marginTop: 20 }}>Revision hours by stage</div>
                {revAnalysis.byStage.map((s) => {
                  const max = Math.max(1, ...revAnalysis.byStage.map((x) => x.hrs));
                  return (
                    <div className="rbar-row" key={s.stage}>
                      <span className="rbar-label">{s.stage}</span>
                      <span className="rbar-track"><span className="rbar-fill" style={{ width: `${(s.hrs / max) * 100}%` }} /></span>
                      <span className="rbar-val">{s.hrs}h</span>
                    </div>
                  );
                })}
                <div className="kpi-grid cols-3" style={{ marginTop: 16 }}>
                  <Tile label="Total revisions" value={revisions.length} />
                  <Tile label="Revision hours" value={`${revAnalysis.totHrs} hrs`} />
                  <Tile label="Revision cost" value={inr(revAnalysis.cost)} />
                </div>
              </Panel>

              <Panel title="Continuous input and change impact" sub="Architect- and client-driven change requests, shown apart from normal design effort so the additional cost is never mistaken for underperformance. Hours are revision-type work entries attributed to each class by drawing match, then by stage; days per change request are not tracked.">
                <div className="section-label">Architect changes</div>
                <div className="kpi-grid">
                  <Tile label="Requests" value={changeAgg.Architect.req} />
                  <Tile label="Additional hours" value={`${Math.round(changeAgg.Architect.hrs)} hrs`} />
                  <Tile label="Additional cost" value={inr(changeAgg.Architect.hrs * totals.avgRate)} />
                  <Tile label="Additional days" value="—" />
                </div>
                <div className="section-label">Client changes</div>
                <div className="kpi-grid">
                  <Tile label="Requests" value={changeAgg.Client.req} />
                  <Tile label="Additional hours" value={`${Math.round(changeAgg.Client.hrs)} hrs`} />
                  <Tile label="Additional cost" value={inr(changeAgg.Client.hrs * totals.avgRate)} />
                  <Tile label="Additional days" value="—" />
                </div>
              </Panel>
            </>
          )}

          {tab === 'people' && (
            <>
              <Panel title="Employee-wise project cost" sub={`Every person’s cost is hours worked × their own configured hourly rate. Share of team shows how the ${inr(totals.totC)} labour cost is allotted across the ${empAgg.length} people who worked on it.`}>
                <div className="section-label">Cost allocation by team member</div>
                {empAgg.map((p) => (
                  <div className="rbar-row" key={idOf(p.emp?._id ?? p.emp)}>
                    <span className="rbar-label">{empDisplay(p.emp)}</span>
                    <span className="rbar-track"><span className="rbar-fill" style={{ width: `${totals.totC > 0 ? (p.cost / totals.totC) * 100 : 0}%` }} /></span>
                    <span className="rbar-val">{inr(p.cost)}</span>
                  </div>
                ))}
                {empAgg.length === 0 && <EmptyState text="No hours logged on this project yet." />}
                {empAgg.length > 0 && (
                  <div style={{ overflowX: 'auto', marginTop: 16 }}>
                    <table className="data">
                      <thead>
                        <tr><th>Employee</th><th>Role</th><th>Department</th><th>Regular hrs</th><th>Revision hrs</th><th>Rework hrs</th><th>Total hrs</th><th>Labour cost</th><th>Share of team</th></tr>
                      </thead>
                      <tbody>
                        {empAgg.map((p) => (
                          <tr key={idOf(p.emp?._id ?? p.emp)}>
                            <td><div className="proj-name">{empDisplay(p.emp)}</div></td>
                            <td>{p.emp?.designation ?? '—'}</td>
                            <td>{departmentLabel(p.emp?.department) ?? 'Unassigned'}</td>
                            <td className="mono">{Math.round(p.reg * 10) / 10}</td>
                            <td className="mono">{Math.round(p.rev * 10) / 10}</td>
                            <td className="mono">{Math.round(p.rew * 10) / 10}</td>
                            <td className="mono">{p.total}</td>
                            <td><div className="mono">{inr(p.cost)}</div><div className="proj-code">{p.total} hrs × {inr(p.rate)}/hr</div></td>
                            <td>
                              <span className="share-cell">
                                <span className="share-track"><span className="share-fill" style={{ width: `${Math.min(100, p.share)}%` }} /></span>
                                <span className="share-pct">{p.share.toFixed(1)}%</span>
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>

              <Panel title="Reason-code reference" sub="Every additional hour and every delay is logged against one of these firm-wide codes, so planned effort can be told apart from additional effort at a glance.">
                <div className="reason-grid">
                  {REASON_CODES.map((g) => (
                    <div className="reason-card" key={g.title}>
                      <div className="bar" style={{ background: g.color }} />
                      <div className="inner">
                        <div className="section-label">{g.title}</div>
                        <div className="chip-list">
                          {g.codes.map((c) => <span className="status-pill neutral" key={c}>{c}</span>)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>
            </>
          )}
        </>
      )}
    </div>
  );
}
