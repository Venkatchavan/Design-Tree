import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { bimApi } from '../../../lib/bimApi.js';
import KpiCard from '../../KpiCard.jsx';
import Modal from '../../Modal.jsx';
import Panel from '../../Panel.jsx';
import { BucketTag, Empty, ErrorLine, PriorityTag, Progress, StatusTag } from './shared.jsx';
import { cleanFilters, fmt } from './bimUtil.js';

// Section 1: ten clickable summary cards. A card opens the projects and tasks behind its number.
function CardDetail({ cardKey, filters, onClose, onOpenTab }) {
  const q = useQuery({ queryKey: ['bim', 'card', cardKey, filters], queryFn: () => bimApi.card(cardKey, cleanFilters(filters)) });
  const d = q.data;
  return (
    <Modal title={d ? `${d.label} · ${d.count}` : 'Loading…'} onClose={onClose} wide>
      <ErrorLine error={q.error} />
      {q.isLoading && <p role="status">Loading…</p>}
      {d && (
        <>
          {(d.projects.length > 0 || d.pool.length > 0) && (
            <>
              <h4 className="bimtl-sub">Projects</h4>
              <div style={{ overflowX: 'auto' }}>
                <table className="data fu-stack">
                  <thead><tr><th>Project</th><th>Branch</th><th>Stage</th><th>BIM Engineer / Modeller</th><th>Priority</th><th>Target</th><th>Status</th><th>Progress</th></tr></thead>
                  <tbody>
                    {d.projects.map((a) => (
                      <tr key={a._id}>
                        <td data-label="Project">{a.projectName}<div className="bimtl-muted">{a.number}</div></td>
                        <td data-label="Branch">{a.branch || '—'}</td>
                        <td data-label="Stage">{a.stage}</td>
                        <td data-label="Team">{[...a.engineers, ...a.modellers].map((p) => p?.name).filter(Boolean).join(', ') || '—'}</td>
                        <td data-label="Priority"><PriorityTag priority={a.priority} /></td>
                        <td data-label="Target">{fmt(a.targetDate)}</td>
                        <td data-label="Status"><StatusTag status={a.derivedStatus} /></td>
                        <td data-label="Progress"><Progress value={a.progressPct} late={a.overdue} /></td>
                      </tr>
                    ))}
                    {d.pool.map((p) => (
                      <tr key={p._id}>
                        <td data-label="Project">{p.name}<div className="bimtl-muted">{p.jobNumber || p.code}</div></td>
                        <td data-label="Branch">{p.branch || '—'}</td>
                        <td data-label="Stage">{p.stage || '—'}</td>
                        <td data-label="Team">Not allocated</td>
                        <td data-label="Priority">{'—'}</td><td data-label="Target">{'—'}</td>
                        <td data-label="Status"><StatusTag status="Yet to be Assigned" /></td>
                        <td data-label="Progress">{'—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {d.pool.length > 0 && <button type="button" className="approve-btn" style={{ marginTop: 8 }} onClick={() => { onClose(); onOpenTab('allocation'); }}>Go to Allocation</button>}
            </>
          )}
          {d.tasks.length > 0 && (
            <>
              <h4 className="bimtl-sub">Tasks</h4>
              <div style={{ overflowX: 'auto' }}>
                <table className="data fu-stack">
                  <thead><tr><th>Task</th><th>Project</th><th>Assigned to</th><th>Due</th><th>Priority</th><th>Status</th><th>Due state</th></tr></thead>
                  <tbody>
                    {d.tasks.map((t) => (
                      <tr key={t._id}>
                        <td data-label="Task">{t.activity}<div className="bimtl-muted">{t.category} · {t.number}</div></td>
                        <td data-label="Project">{t.projectName}</td>
                        <td data-label="Assigned to">{t.assignee?.name || '—'}</td>
                        <td data-label="Due">{fmt(t.dueDate)}</td>
                        <td data-label="Priority"><PriorityTag priority={t.priority} /></td>
                        <td data-label="Status"><StatusTag status={t.status} /></td>
                        <td data-label="Due state"><BucketTag bucket={t.bucket} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {d.issues.length > 0 && (
            <>
              <h4 className="bimtl-sub">Coordination issues</h4>
              <div style={{ overflowX: 'auto' }}>
                <table className="data fu-stack">
                  <thead><tr><th>No.</th><th>Project</th><th>Type</th><th>Element</th><th>Responsible</th><th>Status</th></tr></thead>
                  <tbody>
                    {d.issues.map((i) => (
                      <tr key={i._id}>
                        <td data-label="No.">{i.number}</td><td data-label="Project">{i.projectName}</td><td data-label="Type">{i.type}</td>
                        <td data-label="Element">{i.element || '—'}</td><td data-label="Responsible">{i.assignee?.name || i.team || '—'}</td>
                        <td data-label="Status"><StatusTag status={i.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {!d.projects.length && !d.pool.length && !d.tasks.length && !d.issues.length && <Empty text="Nothing here right now." />}
        </>
      )}
    </Modal>
  );
}

export default function OverviewTab({ filters, onOpenTab }) {
  const [openKey, setOpenKey] = useState(null);
  const q = useQuery({ queryKey: ['bim', 'dashboard', filters], queryFn: () => bimApi.dashboard(cleanFilters(filters)), refetchInterval: 60000 });
  if (q.isLoading) return <p role="status">Loading…</p>;
  const d = q.data;
  if (!d) return <ErrorLine error={q.error} />;
  const accents = { overdue: 'rust', revision: 'rust', approved: 'forest', completed: 'blueprint', yet: 'amber' };
  return (
    <>
      <div className="kpi-grid cols-5">
        {d.cards.map((c) => <KpiCard key={c.key} label={c.label} value={c.count} accent={accents[c.key]} onClick={() => setOpenKey(c.key)} />)}
      </div>
      <Panel title="Task deadlines" sub="All tasks in the current filter, by due date">
        <div className="bimtl-chips">
          {Object.entries(d.buckets).map(([k, v]) => <button key={k} type="button" className="bimtl-chip" onClick={() => onOpenTab('followups', { bucket: k })}>{k}: <strong>{v}</strong></button>)}
        </div>
      </Panel>
      <Panel title="Branch-wise projects" sub="Projects allocated to BIM, by branch">
        {d.branchSummary.length === 0 ? <Empty text="No allocations yet." /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Branch</th><th>Projects</th><th>In progress</th><th>Completed</th><th>Past target date</th></tr></thead>
              <tbody>{d.branchSummary.map((b) => (
                <tr key={b.branch}><td data-label="Branch">{b.branch}</td><td data-label="Projects">{b.projects}</td><td data-label="In progress">{b.inProgress}</td><td data-label="Completed">{b.completed}</td><td data-label="Past target date">{b.overdue}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      {openKey && <CardDetail cardKey={openKey} filters={filters} onClose={() => setOpenKey(null)} onOpenTab={onOpenTab} />}
    </>
  );
}
