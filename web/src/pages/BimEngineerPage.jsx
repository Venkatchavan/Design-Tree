import { useState } from 'react';
import DocumentsTab from '../components/bim/engineer/DocumentsTab.jsx';
import FollowUpsTab from '../components/bim/engineer/FollowUpsTab.jsx';
import IssuesTab from '../components/bim/engineer/IssuesTab.jsx';
import LogTab from '../components/bim/engineer/LogTab.jsx';
import OverviewTab from '../components/bim/engineer/OverviewTab.jsx';
import PerformanceTab from '../components/bim/engineer/PerformanceTab.jsx';
import ProjectsTab from '../components/bim/engineer/ProjectsTab.jsx';
import TasksTab from '../components/bim/engineer/TasksTab.jsx';
import Tabs from '../components/Tabs.jsx';

// 15 Dec 2026: BIM Engineer dashboard. The engineer / modeller sees only their own projects and tasks,
// records daily progress, submits models for the Team Lead's review, raises coordination / clash issues,
// reads the latest approved drawings, follows up pending work and tracks their own performance.
const TABS = [
  ['overview', 'Overview'], ['projects', 'My projects'], ['tasks', 'My tasks'], ['log', 'Daily work log'],
  ['issues', 'Coordination issues'], ['documents', 'Drawings & documents'], ['followups', 'Pending & Follow-ups'], ['performance', 'My performance'],
];

export default function BimEngineerPage({ bootstrap, viewKey = 'bim-engineer' }) {
  const def = bootstrap?.views?.[viewKey];
  const [tab, setTab] = useState('overview');
  const [extra, setExtra] = useState({});
  const open = (next, more = {}) => { setExtra(more); setTab(next); };

  return (
    <>
      <div className="page-head">
        <div className="page-title">{def?.label ?? 'BIM dashboard'}</div>
        <div className="page-sub">{def?.sub ?? 'My BIM projects, daily progress, model submissions, issues, drawings and performance'}</div>
      </div>
      <Tabs label="BIM Engineer sections" tabs={TABS.map(([key, label]) => ({ key, label }))} active={tab} onChange={(k) => open(k)} />
      {tab === 'overview' && <OverviewTab onOpenTab={open} />}
      {tab === 'projects' && <ProjectsTab />}
      {tab === 'tasks' && <TasksTab key={extra.taskId ?? 'tasks'} initial={extra} />}
      {tab === 'log' && <LogTab />}
      {tab === 'issues' && <IssuesTab />}
      {tab === 'documents' && <DocumentsTab />}
      {tab === 'followups' && <FollowUpsTab key={extra.bucket ?? 'followups'} initial={extra} />}
      {tab === 'performance' && <PerformanceTab />}
    </>
  );
}
