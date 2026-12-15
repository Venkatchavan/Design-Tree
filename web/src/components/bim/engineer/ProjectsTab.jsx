import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { bimEngineerApi } from '../../../lib/bimEngineerApi.js';
import { toast } from '../../../lib/toast.js';
import Modal from '../../Modal.jsx';
import Panel from '../../Panel.jsx';
import { BucketTag, Dl, Empty, ErrorLine, FileList, PriorityTag, Progress, StatusTag } from './shared.jsx';
import { CATEGORY_LABEL, fmt } from './engineerUtil.js';

// Section 2: the projects the BIM Team Lead assigned to me, with activities, instructions
// and the project documents (the latest approved drawing revision is marked).
function ProjectDialog({ id, onClose }) {
  const q = useQuery({ queryKey: ['bim-engineer', 'project', id], queryFn: () => bimEngineerApi.project(id) });
  const d = q.data;
  const openFile = (f) => bimEngineerApi.downloadFile(f._id, f.name).catch((e) => toast.error('Download failed', { description: e.message }));
  return (
    <Modal title={d ? d.item.projectName : 'Project'} onClose={onClose} wide>
      <ErrorLine error={q.error} />
      {q.isLoading && <p role="status">Loading…</p>}
      {d && (
        <>
          <div className="bimeng-row" style={{ marginBottom: 8 }}><StatusTag status={d.item.derivedStatus} /><PriorityTag priority={d.item.priority} /><span className="bimeng-muted">{d.item.stage} · {d.item.branch}</span></div>
          <Dl items={[
            ['Project ID / work order', d.item.workOrderNo || d.item.projectCode], ['Branch', d.item.branch], ['Location', d.item.location],
            ['Structural design stage', d.item.stage], ['Assigned BIM Team Lead', d.item.leadName], ['Target submission date', fmt(d.item.targetDate)],
            ['Current status', d.item.derivedStatus], ['Allocation number', d.item.number],
          ]} />
          <Progress value={d.item.progressPct} late={d.item.overdue} />
          <h4 className="bimeng-sub">Project scope</h4>
          <p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, marginTop: 0 }}>{d.item.scope || '—'}</p>
          <h4 className="bimeng-sub">My activities on this project</h4>
          {!d.tasks.length ? <Empty text="No activities assigned to me yet." /> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data fu-stack">
                <thead><tr><th>Activity</th><th>Type</th><th>Assigned</th><th>Due</th><th>Priority</th><th>Status</th><th>Progress</th></tr></thead>
                <tbody>{d.tasks.map((t) => (
                  <tr key={t._id}>
                    <td data-label="Activity">{t.activity}{t.element ? <div className="bimeng-muted">{t.element}</div> : null}</td>
                    <td data-label="Type">{CATEGORY_LABEL[t.category]}</td><td data-label="Assigned">{fmt(t.assignedDate)}</td>
                    <td data-label="Due">{fmt(t.dueDate)} <BucketTag bucket={t.bucket} /></td>
                    <td data-label="Priority"><PriorityTag priority={t.priority} /></td><td data-label="Status"><StatusTag status={t.status} /></td>
                    <td data-label="Progress"><Progress value={t.done ? 100 : t.progressPct} late={t.overdue} /></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <h4 className="bimeng-sub">Team Lead instructions and reference drawings</h4>
          {!d.tasks.some((t) => t.tlRemarks || t.attachments?.length) ? <Empty text="No instructions yet." /> : d.tasks.filter((t) => t.tlRemarks || t.attachments?.length).map((t) => (
            <div key={t._id} className="bimeng-box">
              <strong>{t.activity}</strong>
              {t.tlRemarks && <p style={{ margin: '4px 0', fontSize: 13 }}>{t.tlRemarks}</p>}
              <FileList files={t.attachments} empty="No reference files." />
            </div>
          ))}
          <h4 className="bimeng-sub">Drawings and documents</h4>
          {!d.files.length ? <Empty text="No documents uploaded for this project." /> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data fu-stack">
                <thead><tr><th>Type</th><th>Document</th><th>Latest revision</th><th>Approved revision to model from</th><th>Download</th></tr></thead>
                <tbody>{d.files.map((f) => (
                  <tr key={f._id}>
                    <td data-label="Type">{f.category}</td><td data-label="Document">{f.name}<div className="bimeng-muted">v{f.version} · {fmt(f.updatedAt)}</div></td>
                    <td data-label="Latest revision">{f.revision || `v${f.version}`}{f.approved ? <div className="bimeng-approved">Approved</div> : null}</td>
                    <td data-label="Approved revision">{f.latestApproved ? `${f.latestApproved.revision || `v${f.latestApproved.version}`}` : 'Not approved'}</td>
                    <td data-label="Download"><button type="button" className="bimeng-linkbtn" onClick={() => openFile(f)}>{f.originalName || 'Download'}</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <h4 className="bimeng-sub">Coordination issues on this project</h4>
          {!d.issues.length ? <Empty text="No issues raised." /> : (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
              {d.issues.map((i) => <li key={i._id}>{i.number} · {i.type} · {i.element || i.description.slice(0, 60)} · <StatusTag status={i.status} /></li>)}
            </ul>
          )}
        </>
      )}
    </Modal>
  );
}

export default function ProjectsTab() {
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState(null);
  const q = useQuery({ queryKey: ['bim-engineer', 'projects', search], queryFn: () => bimEngineerApi.projects({ q: search }) });
  const rows = q.data?.items ?? [];
  return (
    <>
      <Panel title="My projects" sub="Only the projects the BIM Team Lead assigned to me" search={{ value: search, onChange: setSearch, placeholder: 'Search my projects' }}>
        <ErrorLine error={q.error} />
        {rows.length === 0 ? <Empty text={q.isLoading ? 'Loading…' : 'No projects assigned yet.'} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Project</th><th>Work order</th><th>Branch / location</th><th>Stage</th><th>Team Lead</th><th>Target</th><th>Status</th><th>My tasks</th><th>Progress</th></tr></thead>
              <tbody>{rows.map((a) => (
                <tr key={a._id} className="row-click" onClick={() => setOpenId(a.projectId)}>
                  <td data-label="Project">{a.projectName}<div className="bimeng-muted">{a.projectCode}</div></td>
                  <td data-label="Work order">{a.workOrderNo || '—'}</td>
                  <td data-label="Branch / location">{a.branch || '—'}{a.location ? <div className="bimeng-muted">{a.location}</div> : null}</td>
                  <td data-label="Stage">{a.stage}</td><td data-label="Team Lead">{a.leadName || '—'}</td>
                  <td data-label="Target">{fmt(a.targetDate)}</td><td data-label="Status"><StatusTag status={a.derivedStatus} /></td>
                  <td data-label="My tasks">{a.taskCounts.mine}{a.taskCounts.overdue ? <span className="bimeng-muted"> · {a.taskCounts.overdue} overdue</span> : null}</td>
                  <td data-label="Progress"><Progress value={a.progressPct} late={a.overdue} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      {openId && <ProjectDialog id={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}
