import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { bimEngineerApi } from '../../../lib/bimEngineerApi.js';
import Modal from '../../Modal.jsx';
import Panel from '../../Panel.jsx';
import { BucketTag, Empty, ErrorLine, KpiRow, PriorityTag, Progress, StatusTag } from './shared.jsx';
import { fmt } from './engineerUtil.js';

// Section 1: the ten clickable summary cards of the BIM Engineer document.
function CardDetail({ cardKey, onClose, onOpenTab }) {
  const q = useQuery({ queryKey: ['bim-engineer', 'card', cardKey], queryFn: () => bimEngineerApi.card(cardKey) });
  const d = q.data;
  return (
    <Modal title={d ? `${d.label} · ${d.count}` : 'Loading…'} onClose={onClose} wide>
      <ErrorLine error={q.error} />
      {q.isLoading && <p role="status">Loading…</p>}
      {d && (
        <>
          {d.projects.length > 0 && (
            <>
              <h4 className="bimeng-sub">Projects</h4>
              <div style={{ overflowX: 'auto' }}>
                <table className="data fu-stack">
                  <thead><tr><th>Project</th><th>Branch</th><th>Stage</th><th>Team Lead</th><th>Target</th><th>Status</th><th>Progress</th></tr></thead>
                  <tbody>{d.projects.map((a) => (
                    <tr key={a._id}>
                      <td data-label="Project">{a.projectName}<div className="bimeng-muted">{a.number}</div></td>
                      <td data-label="Branch">{a.branch || '—'}</td><td data-label="Stage">{a.stage}</td>
                      <td data-label="Team Lead">{a.leadName || '—'}</td><td data-label="Target">{fmt(a.targetDate)}</td>
                      <td data-label="Status"><StatusTag status={a.derivedStatus} /></td>
                      <td data-label="Progress"><Progress value={a.progressPct} late={a.overdue} /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
          {d.tasks.length > 0 && (
            <>
              <h4 className="bimeng-sub">Tasks</h4>
              <div style={{ overflowX: 'auto' }}>
                <table className="data fu-stack">
                  <thead><tr><th>Task</th><th>Project</th><th>Due</th><th>Priority</th><th>Status</th><th>Due state</th></tr></thead>
                  <tbody>{d.tasks.map((t) => (
                    <tr key={t._id}>
                      <td data-label="Task">{t.activity}<div className="bimeng-muted">{t.category} · {t.number}</div></td>
                      <td data-label="Project">{t.projectName}</td><td data-label="Due">{fmt(t.dueDate)}</td>
                      <td data-label="Priority"><PriorityTag priority={t.priority} /></td>
                      <td data-label="Status"><StatusTag status={t.status} /></td>
                      <td data-label="Due state"><BucketTag bucket={t.bucket} /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
          {d.issues.length > 0 && (
            <>
              <h4 className="bimeng-sub">Coordination issues</h4>
              <div style={{ overflowX: 'auto' }}>
                <table className="data fu-stack">
                  <thead><tr><th>No.</th><th>Project</th><th>Type</th><th>Element</th><th>Concerned team</th><th>Status</th></tr></thead>
                  <tbody>{d.issues.map((i) => (
                    <tr key={i._id}>
                      <td data-label="No.">{i.number}</td><td data-label="Project">{i.projectName}</td><td data-label="Type">{i.type}</td>
                      <td data-label="Element">{i.element || '—'}</td><td data-label="Team">{i.team || '—'}</td>
                      <td data-label="Status"><StatusTag status={i.status} /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
          {!d.projects.length && !d.tasks.length && !d.issues.length && <Empty text="Nothing here right now." />}
          {d.tasks.length > 0 && <button type="button" className="approve-btn" style={{ marginTop: 8 }} onClick={() => { onClose(); onOpenTab('tasks'); }}>Go to my tasks</button>}
          {d.issues.length > 0 && <button type="button" className="approve-btn" style={{ marginTop: 8, marginLeft: 8 }} onClick={() => { onClose(); onOpenTab('issues'); }}>Go to coordination issues</button>}
        </>
      )}
    </Modal>
  );
}

export default function OverviewTab({ onOpenTab }) {
  const [openKey, setOpenKey] = useState(null);
  const q = useQuery({ queryKey: ['bim-engineer', 'dashboard'], queryFn: () => bimEngineerApi.dashboard(), refetchInterval: 60000 });
  if (q.isLoading) return <p role="status">Loading…</p>;
  const d = q.data;
  if (!d) return <ErrorLine error={q.error} />;
  const accents = { overdue: 'rust', revision: 'rust', completed: 'blueprint', submitted: 'teal', clashes: 'amber' };
  const cards = d.cards.map((c) => ({ ...c, accent: accents[c.key] }));
  return (
    <>
      <KpiRow cards={cards} onOpen={setOpenKey} />
      <Panel title="Task deadlines" sub="My tasks by due date">
        <div className="bimeng-chips">
          {Object.entries(d.buckets).map(([k, v]) => <button key={k} type="button" className="bimeng-chip" onClick={() => onOpenTab('followups', { bucket: k })}>{k}: <strong>{v}</strong></button>)}
        </div>
      </Panel>
      <Panel title="My projects" sub={`${d.projects} project${d.projects === 1 ? '' : 's'} assigned to me by the BIM Team Lead`}>
        <button type="button" className="approve-btn" onClick={() => onOpenTab('projects')}>Open my projects</button>
      </Panel>
      {openKey && <CardDetail cardKey={openKey} onClose={() => setOpenKey(null)} onOpenTab={onOpenTab} />}
    </>
  );
}
