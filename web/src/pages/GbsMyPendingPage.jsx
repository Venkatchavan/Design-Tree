// 29 Dec 2026: Green Building, Pending from my team (spec 5.3, figure 10). Only a Project Lead sees it: the open tasks of
// the other people in the projects they lead, and a stage that is waiting for the Technical Director.
import { MemberPage } from '../components/gbs/common.jsx';
import { DuePill, EmptyLine, TaskLine } from '../components/gbs/MemberParts.jsx';
import { ProjectLine } from '../components/gbs/ui.jsx';
import StatusPill from '../components/StatusPill.jsx';
import { useOpenProject } from '../lib/gbsApi.js';

function Pending({ me }) {
  const { open } = useOpenProject();
  return (
    <div className="gbs-list">
      {!me.pending.length && <EmptyLine>Nothing is pending from your team. Open tasks of other people in the projects you lead appear here.</EmptyLine>}
      {me.pending.map((p) => {
        if (p.kind === 'complete') {
          return (
            <ProjectLine key={p.id} project={{ id: p.projectId, name: p.projectName }} onOpen={open} sub={`Stage ${p.stage}: ${p.stageName}, all tasks are done`}>
              <StatusPill tone="blueprint">Waiting for the Technical Director to complete the stage</StatusPill>
            </ProjectLine>
          );
        }
        return (
          <TaskLine key={p.id} task={p} onOpen={open} who={p.kind === 'allocate' ? 'not allocated' : p.assigneeName}
            side={p.kind === 'allocate'
              ? <StatusPill tone="neutral">Waiting for the Technical Director to allocate</StatusPill>
              : <>{p.progress !== null && <StatusPill tone="blueprint">{p.progress}% complete</StatusPill>}<DuePill task={p} /></>}
            progress={false} />
        );
      })}
    </div>
  );
}

export default function GbsMyPendingPage({ bootstrap, viewKey }) {
  return <MemberPage bootstrap={bootstrap} viewKey={viewKey} sub="Open tasks of the people in the projects I lead">{(me) => <Pending me={me} />}</MemberPage>;
}
