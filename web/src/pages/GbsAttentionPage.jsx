// 29 Dec 2026: Green Building, Needs attention (spec 4.3, figure 4): overdue, due within 14 days, or ready to complete.
import { TdPage } from '../components/gbs/common.jsx';
import { useOpenProject } from '../lib/gbsApi.js';
import { GbsStatus, ProjectLine } from '../components/gbs/ui.jsx';
import StatusPill from '../components/StatusPill.jsx';
import { plural } from '../lib/gbsRules.js';

function Attention({ td }) {
  const { open } = useOpenProject();
  const byId = new Map(td.projects.map((r) => [r.id, r]));
  const rows = td.attention.map((id) => byId.get(id)).filter(Boolean);
  return (
    <div className="gbs-list">
      {!rows.length && <p className="gbs-muted">Nothing needs attention right now.</p>}
      {rows.map((r) => (
        <ProjectLine key={r.id} project={r} onOpen={open}
          sub={`${r.stageName}, ${r.readyToComplete ? 'all tasks done' : plural(r.openTasks, 'open task')}, ${r.leadName ? `lead: ${r.leadName}` : 'Project Lead not chosen'}`}>
          {r.readyToComplete && <StatusPill tone="blueprint">Ready to complete the stage</StatusPill>}
          {['overdue', 'soon'].includes(r.status) && <GbsStatus status={r.status}>{r.statusText}</GbsStatus>}
        </ProjectLine>
      ))}
    </div>
  );
}

export default function GbsAttentionPage({ bootstrap, viewKey }) {
  return <TdPage bootstrap={bootstrap} viewKey={viewKey} sub="Most urgent first">{(td) => <Attention td={td} />}</TdPage>;
}
