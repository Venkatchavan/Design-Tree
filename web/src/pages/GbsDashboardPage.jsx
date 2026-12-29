// 29 Dec 2026: Green Building, Technical Director dashboard (spec 4.1): six key figures and projects by stage.
import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TdPage } from '../components/gbs/common.jsx';
import { useOpenProject } from '../lib/gbsApi.js';
import { GbsStatus, ProjectLine } from '../components/gbs/ui.jsx';
import KpiCard from '../components/KpiCard.jsx';
import Panel from '../components/Panel.jsx';
import { plural, statusTone } from '../lib/gbsRules.js';

const CARD_TONE = { green: 'forest', amber: 'amber', red: 'rust', grey: 'neutral' };
const leadText = (r) => (r.leadName ? `lead: ${r.leadName}` : 'Project Lead not chosen');

// The six key figures, each with the list it opens.
const FIGURES = [
  { key: 'active', label: 'Active', accent: 'blueprint', title: 'Active projects', pick: (r) => !r.completedAt },
  { key: 'overdue', label: 'Overdue', accent: 'rust', title: 'Overdue projects', pick: (r) => r.status === 'overdue' },
  { key: 'soon', label: 'Due within 14 days', accent: 'amber', title: 'Projects due within 14 days', pick: (r) => r.status === 'soon' },
  { key: 'open', label: 'Open tasks', accent: 'blueprint', title: 'Projects with open tasks', pick: (r) => r.openTasks > 0, tail: (r) => plural(r.openTasks, 'open task') },
  { key: 'allocate', label: 'Tasks to allocate', accent: 'amber', title: 'Projects with tasks to allocate', pick: (r) => r.toAllocate > 0, tail: (r) => plural(r.toAllocate, 'task') + ' to allocate' },
  { key: 'completed', label: 'Completed', accent: 'forest', title: 'Completed projects', pick: (r) => r.status === 'completed' },
];
const KPI_KEY = { active: 'active', overdue: 'overdue', soon: 'soon', open: 'openTasks', allocate: 'toAllocate', completed: 'completed' };

function Dashboard({ td }) {
  const { open } = useOpenProject();
  const [params, setParams] = useSearchParams();
  const list = params.get('list') ?? '';
  const listRef = useRef(null);
  const choose = (key) => setParams((p) => { const n = new URLSearchParams(p); if (!key || key === list) n.delete('list'); else n.set('list', key); return n; });
  useEffect(() => { if (list) listRef.current?.scrollIntoView({ block: 'nearest' }); }, [list]);

  const byId = new Map(td.projects.map((r) => [r.id, r]));
  const figure = FIGURES.find((f) => f.key === list);
  const stageNo = /^stage-(\d+)$/.exec(list)?.[1];
  const stage = stageNo ? td.stages.find((s) => s.no === Number(stageNo)) : null;
  const shown = figure ? td.projects.filter(figure.pick) : stage ? td.projects.filter((r) => !r.completedAt && r.stage === stage.no) : null;
  const title = figure ? figure.title : stage ? `Projects in stage ${stage.no}, ${stage.name}` : '';

  return (
    <>
      <div className="gbs-kpis">
        {FIGURES.map((f) => (
          <KpiCard key={f.key} label={f.label} accent={f.accent} value={td.kpis[KPI_KEY[f.key]]} open={list === f.key} onClick={() => choose(f.key)} />
        ))}
      </div>
      {shown && (
        <div className="gbs-list" ref={listRef} role="region" aria-label={title}>
          <div className="gbs-panel-head">
            <span className="gbs-strong">{title} <span className="gbs-muted">({shown.length})</span></span>
            <button type="button" className="approve-btn" onClick={() => choose('')}>Close list</button>
          </div>
          {!shown.length && <p className="gbs-muted">No projects here.</p>}
          {shown.map((r) => (
            <ProjectLine key={r.id} project={r} onOpen={open} sub={`Stage ${r.stage}: ${r.stageName}, ${leadText(r)}${figure?.tail ? `, ${figure.tail(r)}` : ''}`}>
              <GbsStatus status={r.status}>{r.statusText}</GbsStatus>
            </ProjectLine>
          ))}
        </div>
      )}
      <Panel title="Projects by stage">
        <ul className="gbs-legend" aria-label="What the colours mean">
          <li><GbsStatus status="ontrack">On track</GbsStatus></li>
          <li><GbsStatus status="soon">Due within 14 days</GbsStatus></li>
          <li><GbsStatus status="overdue">Overdue</GbsStatus></li>
          <li><GbsStatus status="none">No date or on hold</GbsStatus></li>
        </ul>
        <div className="gbs-board">
          {td.board.map((col) => {
            const projects = col.ids.map((id) => byId.get(id)).filter(Boolean);
            return (
              <div key={col.no} className="gbs-col">
                <button type="button" className="gbs-col-head" aria-pressed={list === `stage-${col.no}`} onClick={() => choose(`stage-${col.no}`)}
                  aria-label={`Stage ${col.no}, ${col.name}, ${plural(projects.length, 'project')}`}>
                  <span className="gbs-col-count">{projects.length}</span>
                  <span className="gbs-col-name">{col.name}</span>
                </button>
                <div className="gbs-cards">
                  {projects.map((r) => (
                    <button key={r.id} type="button" className={`gbs-card ${CARD_TONE[statusTone(r.status)]}`} onClick={() => open(r.id)}>
                      <b>{r.name}</b>
                      <span>{r.statusText}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Panel>
    </>
  );
}

export default function GbsDashboardPage({ bootstrap, viewKey }) {
  return <TdPage bootstrap={bootstrap} viewKey={viewKey} sub="Green Building projects by stage and status">{(td) => <Dashboard td={td} />}</TdPage>;
}
