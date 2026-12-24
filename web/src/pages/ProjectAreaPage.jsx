import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { areaApi } from '../lib/areaApi.js';
import { STAGES, STAGE_NAME, createAreaRules, stagesFor } from '../lib/areaRules.js';
import Tabs from '../components/Tabs.jsx';
import Panel from '../components/Panel.jsx';
import ErrorLine from '../components/qs/ErrorLine.jsx';
import { BLANK_FILTERS, BLANK_REG, isAwaiting } from '../components/area/areaFormat.js';
import { areaKpis } from '../components/area/areaKpis.js';
import AreaOverviewTab from '../components/area/AreaOverviewTab.jsx';
import AreaVariationsTab from '../components/area/AreaVariationsTab.jsx';
import AreaRegisterTab from '../components/area/AreaRegisterTab.jsx';
import AreaSubmissionsTab from '../components/area/AreaSubmissionsTab.jsx';
import AreaApprovalsTab from '../components/area/AreaApprovalsTab.jsx';
import AreaAuditTab from '../components/area/AreaAuditTab.jsx';
import AreaConfigTab from '../components/area/AreaConfigTab.jsx';
import AreaStartPanel from '../components/area/AreaStartPanel.jsx';
import AreaDialogs from '../components/area/AreaDialogs.jsx';
import '../components/area/ProjectArea.css';

// 22 Dec 2026: Project Area & SFT — scope bar, filters, summary counts, tabs and dialogs.
const SUB_TXT = {
  admin: 'Full access — all projects and departments: create, edit, approve, return, reopen, authorise corrections and configure areas.',
  lead: 'Read-only view across all projects and departments.',
  ptl: 'on your projects: design-stage area entries, submissions, revisions and progress.',
  qs: 'QS records only: BOQ take-off, measured quantities and balance area.',
  qshead: 'QS records across the QS team; you approve QS submissions.',
  qaqc: 'QA/QC records: construction verification and inspection, site-visit links, Structural area discrepancies and RFIs.',
  qaqchead: 'QA/QC records across projects; you approve QA/QC submissions.',
};
// These roles only see projects that track their service.
const SERVICE_BOUND = ['qs', 'qshead', 'qaqc', 'qaqchead'];

function Workspace({ state }) {
  const { access } = state;
  const [filters, setFilters] = useState(BLANK_FILTERS);
  const [tab, setTab] = useState('overview');
  const [vstage, setVstage] = useState('CD');
  const [reg, setReg] = useState(BLANK_REG);
  const [subStatus, setSubStatus] = useState('All');
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const [starting, setStarting] = useState(false);
  const [enterFor, setEnterFor] = useState('');
  const tabsRef = useRef(null);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const rules = useMemo(() => createAreaRules({
    configs: state.configs,
    entries: [...state.entries, ...state.references],
    submissions: state.submissions,
    variations: state.variations,
  }, state.today), [state]);

  const allProjects = useMemo(() => state.projects.map((p) => p._id).filter((id) => state.configs[id]
    && (access.projectIds == null || access.projectIds.includes(id))
    && (!SERVICE_BOUND.includes(access.role) || rules.servicesOf(id).some((s) => access.services.includes(s)))), [state, access, rules]);
  const expected = useMemo(() => rules.expected(allProjects, access.services), [rules, allProjects, access]);

  // A filter value that is no longer on offer counts as "All".
  const view = {
    project: allProjects.includes(filters.project) ? filters.project : 'All',
    service: access.services.includes(filters.service) ? filters.service : 'All',
    stage: filters.stage,
  };
  const scopeProjects = view.project === 'All' ? allProjects : [view.project];
  const ownEntries = state.entries.filter((e) => rules.canView(access, e));
  const visibleEntries = ownEntries.filter((e) => scopeProjects.includes(e.project)
    && (view.service === 'All' || e.service === view.service) && (view.stage === 'All' || e.stage === view.stage));

  const project = (id) => state.projects.find((p) => p._id === id);
  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value }));
  const goRegister = (filterPatch, regPatch) => {
    setFilters((f) => ({ ...f, ...filterPatch }));
    setReg({ ...BLANK_REG, ...regPatch });
    setTab('register');
  };

  const ctx = {
    state, rules, access, filters: view, allProjects, scopeProjects, ownEntries, visibleEntries, expected,
    projectName: (id) => project(id)?.name ?? '—',
    projectCode: (id) => project(id)?.code ?? '',
    projectLabel: (id) => [project(id)?.name ?? '—', project(id)?.code].filter(Boolean).join(' · '),
    open: (next) => { setEnterFor(''); setDialog(next); },
    notify: setNotice,
    setFilter,
    setTab,
    goRegister,
  };

  const openCard = (go) => {
    setFilters((f) => ({ ...f, ...go.filters }));
    setReg({ ...BLANK_REG, flag: go.flag ?? '' });
    setSubStatus(go.sub ?? 'All');
    setTab(go.tab);
    requestAnimationFrame(() => {
      const target = go.recon ? document.getElementById('pas-recon') : tabsRef.current;
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  // After a Team Lead opens a project, its entry form opens as soon as the project is in the list.
  const started = (id) => { setStarting(false); setFilters({ ...BLANK_FILTERS, project: id }); setEnterFor(id); };
  const shownDialog = dialog ?? (allProjects.includes(enterFor) ? { type: 'entryForm' } : null);

  let waiting = 0;
  if (access.approves.length) {
    waiting = expected.filter((x) => isAwaiting(x.status) && rules.canApprove(access, x.service)).length
      + state.requests.filter((r) => r.status === 'pending' && allProjects.includes(r.project) && rules.canApprove(access, r.service)).length;
    if (access.role === 'admin') waiting += ownEntries.filter((e) => !e.archived && !e.superseded && !e.exception && allProjects.includes(e.project) && rules.isAboveGfc(e)).length;
  }
  const tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'variation', label: 'Variations' },
    { key: 'register', label: 'Area register' },
    { key: 'submissions', label: 'Submissions' },
    {
      key: 'approvals',
      label: access.approves.length
        ? <>Approvals{waiting > 0 && <span className="status-pill rust pas-badge">{waiting}</span>}</>
        : 'Requests',
    },
    { key: 'audit', label: 'Revision history' },
    ...(access.role === 'admin' ? [{ key: 'settings', label: 'Area configuration' }] : []),
  ];
  const activeTab = tabs.some((t) => t.key === tab) ? tab : 'overview';
  const toast = notice && <div className="pas-toast" role="status">{notice}</div>;

  if (!allProjects.length) {
    return (
      <>
        {toast}
        {access.role === 'admin'
          ? <AreaConfigTab ctx={ctx} setup />
          : access.role === 'ptl' ? <AreaStartPanel ctx={ctx} onStarted={started} />
          : <Panel><div className="pas-empty">No project areas are set up for you yet.</div></Panel>}
      </>
    );
  }

  const stageOptions = STAGES.filter((s) => access.services.some((svc) => stagesFor(svc).includes(s)));
  const canAdd = allProjects.some((p) => access.services.some((s) => STAGES.some((st) => rules.canCreate(access, p, s, st))));

  return (
    <>
      <div className="pas-scope">
        <span>Signed in as <b>{access.name}</b> ({access.label})</span>
        <span>Projects in scope: <b>{allProjects.length}</b></span>
        <span>Services: <b>{access.services.join(', ')}</b></span>
        {access.readOnly && <span className="status-pill neutral">View only</span>}
        <span>Unit: <b>SFT</b></span>
      </div>
      <div className="pas-filters">
        <label><span>Project</span>
          <select className="filter-select" aria-label="Project" value={view.project} onChange={(e) => setFilter('project', e.target.value)}>
            <option value="All">All projects in scope</option>
            {allProjects.map((id) => <option key={id} value={id}>{ctx.projectLabel(id)}</option>)}
          </select>
        </label>
        <label><span>Service / department</span>
          <select className="filter-select" aria-label="Service / department" value={access.services.length > 1 ? view.service : access.services[0]} onChange={(e) => setFilter('service', e.target.value)}>
            {access.services.length > 1 && <option value="All">All services</option>}
            {access.services.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label><span>Stage</span>
          <select className="filter-select" aria-label="Stage" value={view.stage} onChange={(e) => setFilter('stage', e.target.value)}>
            <option value="All">All stages</option>
            {stageOptions.map((s) => <option key={s} value={s}>{s} – {STAGE_NAME[s]}</option>)}
          </select>
        </label>
        <div className="pas-grow" />
        {access.role === 'ptl' && !starting && <button type="button" className="approve-btn" onClick={() => setStarting(true)}>Another project</button>}
        {canAdd && <button type="button" className="btn-primary" onClick={() => setDialog({ type: 'entryForm' })}>{access.role === 'admin' ? 'Add CD area' : 'Add area entry'}</button>}
      </div>

      {starting && <AreaStartPanel ctx={ctx} onStarted={started} onClose={() => setStarting(false)} />}

      <div className="pas-kpis" role="group" aria-label="Summary counts">
        {areaKpis(ctx).map((c) => (
          <button key={c.label} type="button" className="kpi-card clickable" title="Open the records behind this figure" onClick={() => openCard(c.go)}>
            <span className="kpi-label">{c.label}</span>
            <span className={`kpi-value ${c.tone}`}>{c.value}</span>
            {c.sub && <span className="pas-kpi-sub">{c.sub}</span>}
          </button>
        ))}
      </div>

      <div ref={tabsRef} className="pas-tabs">
        <Tabs tabs={tabs} active={activeTab} onChange={(key) => { setSubStatus('All'); setTab(key); }} label="Project Area Variance sections" />
        {activeTab === 'overview' && <AreaOverviewTab ctx={ctx} />}
        {activeTab === 'variation' && <AreaVariationsTab ctx={ctx} stage={vstage} onStage={setVstage} />}
        {activeTab === 'register' && <AreaRegisterTab ctx={ctx} reg={reg} setReg={setReg} />}
        {activeTab === 'submissions' && <AreaSubmissionsTab ctx={ctx} subStatus={subStatus} setSubStatus={setSubStatus} />}
        {activeTab === 'approvals' && <AreaApprovalsTab ctx={ctx} />}
        {activeTab === 'audit' && <AreaAuditTab ctx={ctx} />}
        {activeTab === 'settings' && <AreaConfigTab ctx={ctx} />}
      </div>

      {toast}
      {shownDialog && <AreaDialogs ctx={ctx} dialog={shownDialog} onClose={() => { setDialog(null); setEnterFor(''); }} />}
    </>
  );
}

export default function ProjectAreaPage({ bootstrap, viewKey = 'area-sft' }) {
  const def = bootstrap?.views?.[viewKey];
  const { data, error, isPending } = useQuery({ queryKey: ['area', 'state'], queryFn: areaApi.state });
  const role = data?.access?.role;
  const sub = role === 'ptl' ? `Your department (${data.access.dept}) ${SUB_TXT.ptl}` : SUB_TXT[role];

  return (
    <div className="pas-root">
      <div className="page-head">
        <div className="page-title">{def?.label ?? 'Project Area Variance'}</div>
        {sub && <div className="page-sub">{sub}</div>}
      </div>
      <ErrorLine error={error} />
      {isPending && <p role="status">Loading…</p>}
      {data && <Workspace key={role} state={data} />}
    </div>
  );
}
