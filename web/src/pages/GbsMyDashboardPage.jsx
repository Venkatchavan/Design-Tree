// 29 Dec 2026: Green Building, PM / Sr. Manager dashboard (spec 5.1, figure 8): five key figures and My tasks.
// The first three figures filter the task list. Mark done can be undone.
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { MemberPage } from '../components/gbs/common.jsx';
import { DuePill, EmptyLine, TaskLine } from '../components/gbs/MemberParts.jsx';
import { ErrorLine } from '../components/gbs/ui.jsx';
import KpiCard from '../components/KpiCard.jsx';
import { gbsApi, useGbsAction, useOpenProject } from '../lib/gbsApi.js';

const FILTERS = {
  open: { title: 'My tasks', empty: 'You have no open tasks. Tasks appear here when the Technical Director allocates them to you.', pick: () => true },
  overdue: { title: 'My overdue tasks', empty: 'None of your tasks is overdue.', pick: (t) => t.status === 'overdue' },
  soon: { title: 'My tasks due within 14 days', empty: 'None of your tasks is due within 14 days.', pick: (t) => t.status === 'soon' },
};

function Dashboard({ me, workPath }) {
  const navigate = useNavigate();
  const { open } = useOpenProject();
  const [params, setParams] = useSearchParams();
  const { busy, error, run } = useGbsAction();
  // Tasks marked done in this visit, each with an Undo, until the person undoes it or leaves the page.
  const [undo, setUndo] = useState([]);
  const list = FILTERS[params.get('list')] ? params.get('list') : 'open';
  const filter = FILTERS[list];
  const choose = (key) => setParams((p) => { const n = new URLSearchParams(p); if (key === 'open') n.delete('list'); else n.set('list', key); return n; }, { replace: true });
  const shown = me.tasks.current.filter(filter.pick);

  const markDone = async (t) => {
    const res = await run(() => gbsApi.done(t.projectId, t.stage, t.key, { done: true }));
    if (res.ok) setUndo((all) => [{ id: t.id, projectId: t.projectId, stage: t.stage, key: t.key, title: t.title }, ...all.filter((u) => u.id !== t.id)]);
  };
  const undoDone = async (u) => {
    const res = await run(() => gbsApi.done(u.projectId, u.stage, u.key, { done: false }));
    if (res.ok) setUndo((all) => all.filter((x) => x.id !== u.id));
  };
  const updateProgress = (t) => navigate(`${workPath}?for=${t.projectId}&task=${encodeURIComponent(t.key)}`);
  const k = me.kpis;

  return (
    <>
      <div className="gbs-kpis gbs-kpis-5">
        <KpiCard label="My open tasks" accent="blueprint" value={k.open} open={list === 'open'} onClick={() => choose('open')} />
        <KpiCard label="Overdue" accent="rust" value={k.overdue} open={list === 'overdue'} onClick={() => choose('overdue')} />
        <KpiCard label="Due within 14 days" accent="amber" value={k.soon} open={list === 'soon'} onClick={() => choose('soon')} />
        <KpiCard label="Projects I lead" accent="blueprint" value={k.projectsILead} />
        <KpiCard label="Tasks completed" accent="forest" value={k.completed} />
      </div>
      <div className="gbs-list">
        <div className="gbs-panel-head">
          <h2 className="gbs-h2">{filter.title}</h2>
          {list !== 'open' && <span className="gbs-muted">Showing {shown.length} of {k.open} open tasks. <button type="button" className="gbs-link gbs-inline-link" onClick={() => choose('open')}>Show all my open tasks</button></span>}
        </div>
        <ErrorLine message={error} />
        {undo.map((u) => (
          <div key={u.id} className="gbs-undo" role="status">
            <span>Marked done: <b>{u.title}</b></span>
            <button type="button" className="approve-btn" disabled={busy} onClick={() => undoDone(u)}>Undo</button>
          </div>
        ))}
        {!shown.length && <EmptyLine>{filter.empty}</EmptyLine>}
        {shown.map((t) => (
          <TaskLine key={t.id} task={t} onOpen={open}
            side={<>
              <DuePill task={t} />
              <button type="button" className="approve-btn" onClick={() => updateProgress(t)}>Update progress</button>
              <button type="button" className="btn-primary" disabled={busy} onClick={() => markDone(t)}>Mark done</button>
            </>} />
        ))}
      </div>
    </>
  );
}

export default function GbsMyDashboardPage({ bootstrap, viewKey }) {
  const workPath = bootstrap?.views?.['gbs-my-work']?.path ?? '/green-building/my/daily-work';
  return <MemberPage bootstrap={bootstrap} viewKey={viewKey} sub="My Green Building tasks">{(me) => <Dashboard me={me} workPath={workPath} />}</MemberPage>;
}
