import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { bimApi } from '../../../lib/bimApi.js';
import Modal from '../../Modal.jsx';
import Panel from '../../Panel.jsx';
import { Dl, Empty, ErrorLine, Field, FileList, HistoryTable, PriorityTag, StatusTag } from './shared.jsx';
import { cleanFilters, fmt, fmtAt, useBimRefresh } from './bimUtil.js';

// Section 4: model review and quality check.
// BIM Engineer / Modeller -> BIM Team Lead -> QA/QC or Peer Review (where applicable) -> Final submission.
const CHECKS = [
  ['completeness', 'Model is complete'], ['accuracy', 'Model is accurate'], ['standards', 'Modelling standards and naming conventions followed'],
  ['alignment', 'Aligned with the approved structural drawings'], ['clashesResolved', 'Coordination issues and clashes resolved'],
];

function ReviewDialog({ id, onClose }) {
  const refresh = useBimRefresh();
  const q = useQuery({ queryKey: ['bim', 'task', id], queryFn: () => bimApi.task(id) });
  const [checks, setChecks] = useState({});
  const [remarks, setRemarks] = useState('');
  const t = q.data?.item;
  const done = () => { refresh(); setRemarks(''); };
  const run = useMutation({ mutationFn: (fn) => fn(), onSuccess: done });
  if (!t) return <Modal title="Review" onClose={onClose}>{q.error ? <ErrorLine error={q.error} /> : <p role="status">Loading…</p>}</Modal>;
  const sub = t.submissions?.at(-1);
  const waiting = ['Submitted for Review', 'Resubmitted', 'Under Review'].includes(t.status);
  const withStage = t.status === 'Approved' && ['QA/QC', 'Peer Review'].includes(t.reviewStage);
  const readyFinal = t.status === 'Approved' && !withStage;
  const need = !remarks.trim();
  const post = (fn) => () => run.mutate(fn);
  return (
    <Modal title={`${t.number} · ${t.activity}`} onClose={onClose} wide>
      <div className="bimtl-row" style={{ marginBottom: 8 }}><StatusTag status={t.status} /><PriorityTag priority={t.priority} />{t.reviewStage !== 'Team Lead' && <span className="bimtl-muted">Stage: {t.reviewStage}</span>}</div>
      <Dl items={[['Project', t.projectName], ['Submitted by', t.assignee?.name], ['Due', fmt(t.dueDate)], ['Revisions so far', String(t.revisions ?? 0)], ['Latest version', sub ? `v${sub.version} · ${fmtAt(sub.date)}` : '—']]} />
      {sub && (
        <div className="bimtl-box">
          <strong>Submission v{sub.version}</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 6 }}>
            <div><div className="bimtl-muted">Model / Revit file</div><FileList files={sub.modelFile ? [sub.modelFile] : []} empty="—" /></div>
            <div><div className="bimtl-muted">IFC file</div><FileList files={sub.ifcFile ? [sub.ifcFile] : []} empty="—" /></div>
            <div><div className="bimtl-muted">Supporting drawings</div><FileList files={sub.supportingDrawings} empty="—" /></div>
          </div>
          {sub.remarks && <p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, marginBottom: 0 }}>{sub.remarks}</p>}
        </div>
      )}
      {waiting && (
        <>
          <h4 className="bimtl-sub">Quality check</h4>
          <div className="bimtl-checks">
            {CHECKS.map(([k, label]) => <label key={k}><input type="checkbox" checked={!!checks[k]} onChange={(e) => setChecks({ ...checks, [k]: e.target.checked })} />{label}</label>)}
          </div>
        </>
      )}
      {(waiting || withStage || readyFinal) && (
        <Field label={waiting ? 'Remarks (mandatory when returning for correction)' : 'Remarks'}>{(fid) => <textarea id={fid} className="form-input" rows={3} maxLength={2000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />}</Field>
      )}
      <ErrorLine error={run.error} />
      <div className="bimtl-row" style={{ margin: '8px 0' }}>
        {t.status === 'Submitted for Review' || t.status === 'Resubmitted' ? <button type="button" className="approve-btn" disabled={run.isPending} onClick={post(() => bimApi.startReview(id))}>Start review</button> : null}
        {waiting && <button type="button" className="btn-primary" disabled={run.isPending} onClick={post(() => bimApi.approve(id, { note: remarks.trim() || undefined, checks }))}>Approve</button>}
        {waiting && <button type="button" className="approve-btn" disabled={run.isPending} onClick={post(() => bimApi.approve(id, { note: remarks.trim() || undefined, checks, forwardTo: 'QA/QC' }))}>Approve &amp; forward to QA/QC</button>}
        {waiting && <button type="button" className="approve-btn" disabled={run.isPending} onClick={post(() => bimApi.approve(id, { note: remarks.trim() || undefined, checks, forwardTo: 'Peer Review' }))}>Approve &amp; forward to Peer Review</button>}
        {(waiting || withStage) && <button type="button" className="approve-btn" disabled={run.isPending || need} title={need ? 'Enter the remarks first' : undefined}
          onClick={post(() => (waiting ? bimApi.returnModel(id, { remarks: remarks.trim(), checks }) : bimApi.stageResult(id, { result: 'returned', note: remarks.trim() })))}>Return for correction</button>}
        {withStage && <button type="button" className="btn-primary" disabled={run.isPending} onClick={post(() => bimApi.stageResult(id, { result: 'cleared', note: remarks.trim() || undefined }))}>{t.reviewStage} cleared</button>}
        {readyFinal && <button type="button" className="btn-primary" disabled={run.isPending} onClick={post(() => bimApi.finalize(id, { note: remarks.trim() || undefined }))}>Final submission (complete)</button>}
        {readyFinal && <button type="button" className="approve-btn" disabled={run.isPending} onClick={post(() => bimApi.forward(id, { to: 'QA/QC', note: remarks.trim() || undefined }))}>Forward to QA/QC</button>}
        {readyFinal && <button type="button" className="approve-btn" disabled={run.isPending} onClick={post(() => bimApi.forward(id, { to: 'Peer Review', note: remarks.trim() || undefined }))}>Forward to Peer Review</button>}
      </div>
      <h4 className="bimtl-sub">Revision history</h4>
      {!t.submissions?.length ? <Empty text="Nothing submitted yet." /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data fu-stack">
            <thead><tr><th>Version</th><th>Submitted</th><th>Status</th><th>Review comments</th></tr></thead>
            <tbody>{[...t.submissions].reverse().map((s) => (
              <tr key={s._id}><td data-label="Version">v{s.version}</td><td data-label="Submitted">{fmtAt(s.date)}{s.remarks ? <div className="bimtl-muted">{s.remarks}</div> : null}</td><td data-label="Status"><StatusTag status={s.status} /></td>
                <td data-label="Review comments">{(s.reviewComments ?? []).length ? s.reviewComments.map((c) => <div key={c._id}><strong>{c.decision}</strong> · {c.byName} · {fmtAt(c.at)}<div style={{ whiteSpace: 'pre-wrap' }}>{c.text}</div></div>) : '—'}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <h4 className="bimtl-sub">Activity log</h4>
      <HistoryTable rows={t.history} />
    </Modal>
  );
}

function Queue({ title, sub, rows, action, onOpen }) {
  return (
    <Panel title={`${title} · ${rows.length}`} sub={sub}>
      {rows.length === 0 ? <Empty text="Nothing here." /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data fu-stack">
            <thead><tr><th>Task</th><th>Project</th><th>Submitted by</th><th>Version</th><th>Submitted</th><th>Status</th><th /></tr></thead>
            <tbody>{rows.map((t) => (
              <tr key={t._id} className="row-click" onClick={() => onOpen(t._id)}>
                <td data-label="Task">{t.activity}<div className="bimtl-muted">{t.category} · {t.number}</div></td><td data-label="Project">{t.projectName}</td>
                <td data-label="Submitted by">{t.assignee?.name || '—'}</td><td data-label="Version">v{t.latestSubmission?.version ?? '—'}</td><td data-label="Submitted">{fmt(t.latestSubmission?.date)}</td>
                <td data-label="Status"><StatusTag status={t.status} />{t.reviewStage && t.reviewStage !== 'Team Lead' && t.reviewStage !== 'Final' ? <div className="bimtl-muted">With {t.reviewStage}</div> : null}</td>
                <td><button type="button" className="approve-btn" onClick={(e) => { e.stopPropagation(); onOpen(t._id); }}>{action}</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export default function ReviewTab({ filters }) {
  const [openId, setOpenId] = useState(null);
  const q = useQuery({ queryKey: ['bim', 'reviews', filters], queryFn: () => bimApi.reviews(cleanFilters(filters)), refetchInterval: 60000 });
  const d = q.data;
  return (
    <>
      <p className="bimtl-muted" style={{ marginTop: 0 }}>Workflow: BIM Engineer / Modeller → BIM Team Lead → QA/QC or Peer Review (where applicable) → Final submission.</p>
      <ErrorLine error={q.error} />
      {q.isLoading && <p role="status">Loading…</p>}
      {d && (
        <>
          <Queue title="Awaiting Team Lead review" sub="Submitted or resubmitted models" rows={d.pending} action="Review" onOpen={setOpenId} />
          <Queue title="With QA/QC or Peer Review" sub="Approved by you and forwarded" rows={d.forwarded} action="Open" onOpen={setOpenId} />
          <Queue title="Returned for correction" sub="Waiting for the engineer's revised model" rows={d.returned} action="Open" onOpen={setOpenId} />
          <Queue title="Approved models" sub="Approved or completed" rows={d.approved} action="Open" onOpen={setOpenId} />
        </>
      )}
      {openId && <ReviewDialog id={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}
