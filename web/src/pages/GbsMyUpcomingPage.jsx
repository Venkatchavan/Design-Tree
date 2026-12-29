// 29 Dec 2026: Green Building, Upcoming tasks (spec 5.4): tasks allocated in advance for later stages. They move to
// My tasks when their stage starts (rule 5).
import { MemberPage } from '../components/gbs/common.jsx';
import { DuePill, EmptyLine, TaskLine } from '../components/gbs/MemberParts.jsx';
import StatusPill from '../components/StatusPill.jsx';
import { useOpenProject } from '../lib/gbsApi.js';

function Upcoming({ me }) {
  const { open } = useOpenProject();
  const list = me.tasks.upcoming;
  return (
    <div className="gbs-list">
      {!list.length && <EmptyLine>You have no tasks for later stages. When the Technical Director allocates a task in advance, it appears here.</EmptyLine>}
      {list.map((t) => (
        <TaskLine key={t.id} task={t} onOpen={open} progress={false}
          side={<><DuePill task={t} /><StatusPill tone="neutral">Starts with stage {t.stage}</StatusPill></>} />
      ))}
    </div>
  );
}

export default function GbsMyUpcomingPage({ bootstrap, viewKey }) {
  return <MemberPage bootstrap={bootstrap} viewKey={viewKey} sub="Tasks allocated for later stages. They move to My tasks when their stage starts.">{(me) => <Upcoming me={me} />}</MemberPage>;
}
