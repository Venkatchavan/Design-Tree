// 29 Dec 2026: Green Building, Task allocation (spec 4.2, figures 2 and 3).
import { useState } from 'react';
import { TdPage } from '../components/gbs/common.jsx';
import { useOpenProject } from '../lib/gbsApi.js';
import ProjectModal from '../components/gbs/ProjectModal.jsx';
import { ProjectLine } from '../components/gbs/ui.jsx';
import StatusPill from '../components/StatusPill.jsx';
import { fmtDay, plural } from '../lib/gbsRules.js';

function Allocation({ td }) {
  const { open } = useOpenProject();
  const [allocating, setAllocating] = useState('');
  const byId = new Map(td.projects.map((r) => [r.id, r]));
  const rows = td.allocation.map((id) => byId.get(id)).filter(Boolean);
  return (
    <>
      <div className="gbs-list">
        <div className="gbs-note">To change an allocation or plan a later stage, open the project.</div>
        {!rows.length && <p className="gbs-muted">Nothing is waiting for allocation.</p>}
        {rows.map((r) => (
          <ProjectLine key={r.id} project={r} onOpen={open}
            sub={`Stage ${r.stage}: ${r.stageName}, ${r.targetDate ? `target ${fmtDay(r.targetDate)}` : 'no target date'}`}>
            {r.needsLead && <StatusPill tone="amber">Project Lead not chosen</StatusPill>}
            {r.toAllocate > 0 && <StatusPill tone="amber">{plural(r.toAllocate, 'task')} to allocate</StatusPill>}
            <button type="button" className="btn-primary" aria-label={`Allocate tasks of ${r.name}`} onClick={() => setAllocating(r.id)}>Allocate</button>
          </ProjectLine>
        ))}
      </div>
      {allocating && <ProjectModal key={allocating} projectId={allocating} startMode="allocate" onClose={() => setAllocating('')} />}
    </>
  );
}

export default function GbsAllocationPage({ bootstrap, viewKey }) {
  return <TdPage bootstrap={bootstrap} viewKey={viewKey} sub="Projects with no Project Lead or tasks still to allocate">{(td) => <Allocation td={td} />}</TdPage>;
}
