// 29 Dec 2026: Green Building, Completed (spec 5.4): the tasks the person has finished. A task can be reopened while
// its stage is still the current one.
import { useState } from 'react';
import { MemberPage } from '../components/gbs/common.jsx';
import { EmptyLine, TaskLine } from '../components/gbs/MemberParts.jsx';
import { ErrorLine } from '../components/gbs/ui.jsx';
import StatusPill from '../components/StatusPill.jsx';
import { gbsApi, useGbsAction, useOpenProject } from '../lib/gbsApi.js';
import { fmtDay } from '../lib/gbsRules.js';

function Completed({ me }) {
  const { open } = useOpenProject();
  const { busy, error, run } = useGbsAction();
  const [notice, setNotice] = useState('');
  const reopen = async (t) => {
    setNotice('');
    const res = await run(() => gbsApi.done(t.projectId, t.stage, t.key, { done: false }));
    if (res.ok) setNotice(`Reopened: ${t.title}. It is back in My tasks.`);
  };
  const [shown, setShown] = useState(25);
  const all = me.tasks.completed;
  const list = all.slice(0, shown);
  return (
    <div className="gbs-list">
      <ErrorLine message={error} />
      {notice && <p role="status" className="gbs-ok gbs-pad">{notice}</p>}
      {!list.length && <EmptyLine>You have not completed a task yet. Tasks you mark done appear here.</EmptyLine>}
      {list.map((t) => (
        <TaskLine key={t.id} task={t} onOpen={open} progress={false}
          side={<>
            <StatusPill tone="forest">{t.doneOn ? `Done on ${fmtDay(t.doneOn)}` : 'Done'}</StatusPill>
            {t.canReopen
              ? <button type="button" className="approve-btn" disabled={busy} onClick={() => reopen(t)} aria-label={`Reopen ${t.title}`}>Reopen</button>
              : <span className="gbs-muted">{t.onHold ? 'Project on hold' : 'Stage finished, cannot be reopened'}</span>}
          </>} />
      ))}
      {all.length > shown && <div className="gbs-pad"><button type="button" className="approve-btn" onClick={() => setShown((n) => n + 25)}>Show more ({all.length - shown} more)</button></div>}
    </div>
  );
}

export default function GbsMyCompletedPage({ bootstrap, viewKey }) {
  return <MemberPage bootstrap={bootstrap} viewKey={viewKey} sub="Tasks I have finished. A task can be reopened while its stage is current.">{(me) => <Completed me={me} />}</MemberPage>;
}
