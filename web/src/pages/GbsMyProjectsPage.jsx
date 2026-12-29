// 29 Dec 2026: Green Building, My projects (spec 5.4, figure 11): role, stage, my open tasks, stage progress and target
// date. Opening a project shows the shared details, where the person ticks their own tasks and posts an update.
import { MemberPage } from '../components/gbs/common.jsx';
import { EmptyLine } from '../components/gbs/MemberParts.jsx';
import { GbsStatus } from '../components/gbs/ui.jsx';
import { useOpenProject } from '../lib/gbsApi.js';
import { fmtDay } from '../lib/gbsRules.js';

function Projects({ me }) {
  const { open } = useOpenProject();
  if (!me.projects.length) return <div className="gbs-list"><EmptyLine>You are not named on a Green Building project yet, and no task is allocated to you.</EmptyLine></div>;
  return (
    <div className="gbs-table">
      <table className="data gbs-projects">
        <thead>
          <tr><th>Project</th><th>My role</th><th>Stage</th><th>My open tasks</th><th>Stage progress</th><th>Target</th></tr>
        </thead>
        <tbody>
          {me.projects.map((p) => (
            <tr key={p.id} className="row-click" onClick={() => open(p.id)}>
              <td className="gbs-name">
                <button type="button" className="gbs-link" onClick={(e) => { e.stopPropagation(); open(p.id); }}>{p.name}</button>
                <div className="gbs-muted">{[p.client, p.location, p.ratingTarget].filter(Boolean).join(', ')}</div>
              </td>
              <td data-label="My role">{p.myRoleText}</td>
              <td data-label="Stage">{p.completedAt ? 'Completed' : `${p.stage}. ${p.stageName}`}</td>
              <td data-label="My open tasks">{p.onHold || p.completedAt ? '–' : p.myOpenTasks}</td>
              <td data-label="Stage progress">{p.completedAt ? 'All stages done' : `${p.stageDone} of ${p.stageTotal} done`}</td>
              <td data-label="Target">
                <GbsStatus status={p.status}>{p.statusText}</GbsStatus>
                {!p.completedAt && p.targetDate && <div className="gbs-muted">{fmtDay(p.targetDate)}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function GbsMyProjectsPage({ bootstrap, viewKey }) {
  return <MemberPage bootstrap={bootstrap} viewKey={viewKey} sub="My role, stage, open tasks and target date">{(me) => <Projects me={me} />}</MemberPage>;
}
