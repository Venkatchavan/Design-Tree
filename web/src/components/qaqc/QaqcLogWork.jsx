import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { qaqcApi, qaqcFileUrl } from '../../lib/qaqcApi.js';
import { performLogout, takePendingLogout } from '../../lib/session.js';
import DataTable from '../DataTable.jsx';
import KpiCard from '../KpiCard.jsx';
import KpiDropGrid from '../KpiDropGrid.jsx';
import Modal from '../Modal.jsx';
import Panel from '../Panel.jsx';
import Tabs from '../Tabs.jsx';
import { ErrorLine, FollowUpBoard, Pill } from './QaqcCommon.jsx';
import { dayValue, fmt, todayISO } from './qaqcFormat.js';
import VisitDetail from './VisitDetail.jsx';

// 15 Dec 2026 (deck slide 6): QA/QC Log work. Site visits, inspections, audits and
// follow-ups with photographs / reports, submitted to the QA/QC Team Lead for approval.
const BLANK = {
  project: '', activityType: '', date: todayISO(), siteArea: '', inspectionCategory: '', hoursSpent: '', inspectionStatus: '',
  observations: '', correctiveActions: '', nextFollowUpDate: '', raise: false, isNcr: false, severity: '',
  // 19 Dec 2026: Additional visit / Discrepancy found (deck slides 14, 15).
  additionalVisit: false, discrepancyFound: false, sharedWith: [],
  dCategory: '', dDiscipline: '', dSeverity: '', dRaised: '', dDue: '', dIssue: '',
};

const DISCREPANCY_TYPES = ['Drawing', 'Site execution', 'Material', 'Safety', 'Other'];

function formFrom(v) {
  return {
    project: String(v.project?._id ?? v.project ?? ''), activityType: v.activityType || v.visitType || '', date: dayValue(v.date) || todayISO(),
    siteArea: v.siteArea ?? '', inspectionCategory: v.inspectionCategory ?? '', hoursSpent: v.hoursSpent ?? '', inspectionStatus: v.inspectionStatus ?? '',
    observations: v.observations ?? '', correctiveActions: v.correctiveActions ?? '', nextFollowUpDate: dayValue(v.nextFollowUpDate), raise: false, isNcr: false, severity: '',
    additionalVisit: !!v.additionalVisit, discrepancyFound: !!v.discrepancyFound, sharedWith: (v.sharedWith ?? []).map(String),
    // 19 Dec 2026: prefill from the discrepancy linked to the visit (my-visits sends it).
    dCategory: v.discrepancy?.category ?? '', dDiscipline: v.discrepancy?.discipline ?? '', dSeverity: v.discrepancy?.severity ?? '',
    dRaised: dayValue(v.discrepancy?.raised), dDue: dayValue(v.discrepancy?.targetDate), dIssue: v.discrepancy?.issue ?? '',
  };
}

function VisitForm({ meta, editing, onDone, onCancel }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const projectsQ = useQuery({ queryKey: ['qaqc', 'my-projects'], queryFn: qaqcApi.myProjects });
  const [form, setForm] = useState(() => (editing ? formFrom(editing) : BLANK));
  const [photos, setPhotos] = useState([]);
  const [reports, setReports] = useState([]);
  const [existing, setExisting] = useState({ photos: editing?.photos ?? [], reports: editing?.reports ?? [] });
  const [dPhotos, setDPhotos] = useState([]);
  const [err, setErr] = useState('');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const projects = projectsQ.data?.items ?? [];
  const project = projects.find((p) => p._id === form.project);

  const pickProject = (id) => {
    const p = projects.find((x) => x._id === id);
    setForm((f) => ({ ...f, project: id, siteArea: f.siteArea || p?.location || '' }));
  };

  const run = useMutation({
    mutationFn: async (submit) => {
      const hours = form.hoursSpent === '' ? undefined : Number(form.hoursSpent);
      const body = {
        activityType: form.activityType, date: form.date, siteArea: form.siteArea || undefined, inspectionCategory: form.inspectionCategory || undefined,
        hoursSpent: hours, inspectionStatus: form.inspectionStatus || undefined, observations: form.observations || undefined,
        correctiveActions: form.correctiveActions || undefined, nextFollowUpDate: form.nextFollowUpDate || undefined,
        ...(form.raise ? { raiseObservation: { isNcr: form.isNcr || undefined, severity: form.severity || undefined } } : {}),
        // 19 Dec 2026: discrepancy details and the STR team leads it is shared with.
        additionalVisit: form.additionalVisit, discrepancyFound: form.discrepancyFound,
        ...(form.discrepancyFound ? {
          sharedWith: form.sharedWith,
          discrepancy: {
            category: form.dCategory, discipline: form.dDiscipline || undefined, severity: form.dSeverity || undefined,
            raised: form.dRaised || form.date || undefined, due: form.dDue || undefined, issue: form.dIssue,
          },
        } : {}),
      };
      const saved = editing ? await qaqcApi.updateVisit(editing._id, body) : await qaqcApi.createVisit({ project: form.project, ...body });
      const id = saved.item._id;
      if (photos.length || reports.length) await qaqcApi.uploadVisitFiles(id, { photos, reports });
      if (form.discrepancyFound && dPhotos.length) await qaqcApi.uploadDiscrepancyPhotos(id, dPhotos);
      if (submit) await qaqcApi.submitVisit(id);
      return id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['qaqc'] });
      onDone();
      // Sign-out was waiting for today's hours: saving them completes it.
      if (Number(form.hoursSpent) > 0 && form.date === todayISO() && takePendingLogout()) performLogout(queryClient).finally(() => navigate('/'));
    },
    onError: (e) => setErr(e.message),
  });

  const removeFile = useMutation({
    mutationFn: (file) => qaqcApi.removeVisitFile(editing._id, file),
    onSuccess: (r) => setExisting({ photos: r.item.photos ?? [], reports: r.item.reports ?? [] }),
    onError: (e) => setErr(e.message),
  });

  function go(submit) {
    const missing = [];
    if (!form.project && !editing) missing.push('Project');
    if (!form.activityType) missing.push('Activity type');
    if (!form.date) missing.push('Visit date');
    if (submit) {
      if (form.hoursSpent === '') missing.push('Hours spent');
      if (!form.inspectionStatus) missing.push('Inspection status');
      if (!form.observations.trim() && !photos.length && !reports.length && !existing.photos.length && !existing.reports.length) missing.push('Observations / findings (or a photograph / report)');
    }
    if (form.discrepancyFound && !form.dCategory) missing.push('Discrepancy type');
    if (form.discrepancyFound && !form.dIssue.trim()) missing.push('Discrepancy issue');
    if (form.raise && !form.observations.trim()) missing.push('Observations / findings (to raise as an observation)');
    if (form.hoursSpent !== '' && (Number(form.hoursSpent) < 0 || Number(form.hoursSpent) > 24)) missing.push('Hours spent (0 to 24)');
    if (missing.length) { setErr(`Fill in: ${missing.join(', ')}.`); return; }
    setErr('');
    run.mutate(submit);
  }

  const pending = run.isPending || removeFile.isPending;
  return (
    <Panel
      title={editing ? `Edit ${editing.visitId || 'visit'}${editing.approvalStatus === 'Returned' || editing.approvalStatus === 'Info Requested' ? ' and resubmit' : ''}` : 'Log a site visit / inspection'}
      sub="Site visits, quality inspections, audits and follow-ups. The report goes to the QA/QC approvers for approval."
    >
      {editing?.reviewRemarks && (editing.approvalStatus === 'Returned' || editing.approvalStatus === 'Info Requested') && (
        <div className="login-error" role="status" style={{ display: 'block', marginBottom: 10 }}>Team Lead remarks: {editing.reviewRemarks}</div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); go(true); }} noValidate>
        <div className="field-grid">
          <div className="form-row">
            <label className="form-label" htmlFor="qa-project">Project *</label>
            <select id="qa-project" className="filter-select" style={{ width: '100%' }} value={form.project} disabled={!!editing} onChange={(e) => pickProject(e.target.value)}>
              <option value="">{projectsQ.isLoading ? 'Loading…' : projects.length ? 'Select project' : 'No project is allocated to you yet'}</option>
              {projects.map((p) => <option key={p._id} value={p._id}>{p.name}{p.branch ? ` · ${p.branch}` : ''}{p.allocated ? '' : ' (via team)'}</option>)}
            </select>
            {project?.responsibilities && <small className="qaqc-muted">Your responsibilities: {project.responsibilities}</small>}
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="qa-activity">Activity type *</label>
            <select id="qa-activity" className="filter-select" style={{ width: '100%' }} value={form.activityType} onChange={(e) => set('activityType', e.target.value)}>
              <option value="">Select activity</option>
              {meta.activityTypes.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="qa-date">Visit date *</label>
            <input id="qa-date" type="date" className="form-input" value={form.date} onChange={(e) => set('date', e.target.value)} />
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="qa-area">Site location / area</label>
            <input id="qa-area" className="form-input" maxLength={300} value={form.siteArea} onChange={(e) => set('siteArea', e.target.value)} placeholder="e.g. Block A, level 3 slab" />
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="qa-category">Inspection category</label>
            <select id="qa-category" className="filter-select" style={{ width: '100%' }} value={form.inspectionCategory} onChange={(e) => set('inspectionCategory', e.target.value)}>
              <option value="">Select category</option>
              {meta.inspectionCategories.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="qa-hours">Hours spent</label>
            <input id="qa-hours" type="number" step="0.25" min="0" max="24" className="form-input" value={form.hoursSpent} onChange={(e) => set('hoursSpent', e.target.value)} />
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="qa-status">Inspection status</label>
            <select id="qa-status" className="filter-select" style={{ width: '100%' }} value={form.inspectionStatus} onChange={(e) => set('inspectionStatus', e.target.value)}>
              <option value="">Select status</option>
              {meta.inspectionStatuses.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="qa-next">Next follow-up date</label>
            <input id="qa-next" type="date" className="form-input" value={form.nextFollowUpDate} onChange={(e) => set('nextFollowUpDate', e.target.value)} />
            <small className="qaqc-muted">Appears under Pending &amp; Follow-ups.</small>
          </div>
          <div className="form-row" style={{ gridColumn: '1 / -1' }}>
            <label className="form-label" htmlFor="qa-obs">Observations / findings</label>
            <textarea id="qa-obs" className="form-input" rows={4} maxLength={4000} value={form.observations} onChange={(e) => set('observations', e.target.value)} />
          </div>
          <div className="form-row" style={{ gridColumn: '1 / -1' }}>
            <label className="form-label" htmlFor="qa-actions">Corrective actions / remarks</label>
            <textarea id="qa-actions" className="form-input" rows={3} maxLength={4000} value={form.correctiveActions} onChange={(e) => set('correctiveActions', e.target.value)} />
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="qa-photos">Site photographs</label>
            <input id="qa-photos" type="file" accept="image/*" multiple onChange={(e) => setPhotos([...e.target.files])} />
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="qa-reports">Inspection reports</label>
            <input id="qa-reports" type="file" multiple onChange={(e) => setReports([...e.target.files])} />
          </div>
        </div>
        {(existing.photos.length > 0 || existing.reports.length > 0) && (
          <div className="qaqc-box">
            <div className="form-label">Already uploaded</div>
            <div className="qaqc-files">
              {existing.photos.map((p) => <span key={p}><a href={qaqcFileUrl(p)} target="_blank" rel="noreferrer">Photograph</a> <button type="button" className="approve-btn" disabled={pending} onClick={() => removeFile.mutate(p)}>Remove</button></span>)}
              {existing.reports.map((r) => <span key={r.file}><a href={qaqcFileUrl(r.file)} target="_blank" rel="noreferrer">{r.name || 'Report'}</a> <button type="button" className="approve-btn" disabled={pending} onClick={() => removeFile.mutate(r.file)}>Remove</button></span>)}
            </div>
          </div>
        )}
        <div className="qaqc-checks">
          {!editing && <label><input type="checkbox" checked={form.raise} onChange={(e) => set('raise', e.target.checked)} /> Raise these findings as a quality observation</label>}
          {!editing && form.raise && <label><input type="checkbox" checked={form.isNcr} onChange={(e) => set('isNcr', e.target.checked)} /> This is a non-conformance (NCR)</label>}
          {!editing && form.raise && (
            <select className="filter-select" aria-label="Severity" value={form.severity} onChange={(e) => set('severity', e.target.value)}>
              <option value="">Severity</option>
              {meta.severities.map((s) => <option key={s}>{s}</option>)}
            </select>
          )}
          <label><input type="checkbox" checked={form.additionalVisit} onChange={(e) => set('additionalVisit', e.target.checked)} /> Additional visit</label>
          <label><input type="checkbox" checked={form.discrepancyFound} onChange={(e) => set('discrepancyFound', e.target.checked)} /> Discrepancy found</label>
        </div>
        {form.discrepancyFound && (
          <div className="qaqc-box">
            <div className="field-grid">
              <div className="form-row">
                <label className="form-label" htmlFor="qa-dtype">Discrepancy type *</label>
                <select id="qa-dtype" className="filter-select" style={{ width: '100%' }} value={form.dCategory} onChange={(e) => set('dCategory', e.target.value)}>
                  <option value="">Select type</option>
                  {DISCREPANCY_TYPES.map((t) => <option key={t}>{t}</option>)}
                </select>
              </div>
              <div className="form-row">
                <label className="form-label" htmlFor="qa-ddisc">Discipline</label>
                <input id="qa-ddisc" className="form-input" maxLength={100} value={form.dDiscipline} onChange={(e) => set('dDiscipline', e.target.value)} />
              </div>
              <div className="form-row">
                <label className="form-label" htmlFor="qa-dsev">Severity</label>
                <select id="qa-dsev" className="filter-select" style={{ width: '100%' }} value={form.dSeverity} onChange={(e) => set('dSeverity', e.target.value)}>
                  <option value="">Select severity</option>
                  {meta.severities.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div className="form-row">
                <label className="form-label" htmlFor="qa-draised">Raised</label>
                <input id="qa-draised" type="date" className="form-input" value={form.dRaised || form.date} onChange={(e) => set('dRaised', e.target.value)} />
              </div>
              <div className="form-row">
                <label className="form-label" htmlFor="qa-ddue">Due</label>
                <input id="qa-ddue" type="date" className="form-input" value={form.dDue} onChange={(e) => set('dDue', e.target.value)} />
              </div>
              <div className="form-row">
                <label className="form-label" htmlFor="qa-dphotos">Discrepancy photos</label>
                <input id="qa-dphotos" type="file" accept="image/*" multiple onChange={(e) => setDPhotos([...e.target.files])} />
              </div>
              <div className="form-row" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label" htmlFor="qa-dissue">Issue *</label>
                <textarea id="qa-dissue" className="form-input" rows={3} maxLength={4000} value={form.dIssue} onChange={(e) => set('dIssue', e.target.value)} />
              </div>
              <div className="form-row" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label" htmlFor="qa-dshare">Share with STR team leads</label>
                <select id="qa-dshare" className="filter-select" style={{ width: '100%' }} value="" onChange={(e) => e.target.value && set('sharedWith', [...new Set([...form.sharedWith, e.target.value])])}>
                  <option value="">{(meta.strTeamLeads ?? []).length ? 'Add a team lead' : 'No Structural team leads found'}</option>
                  {(meta.strTeamLeads ?? []).filter((p) => !form.sharedWith.includes(String(p._id))).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </select>
                <div className="qaqc-files">
                  {form.sharedWith.map((id) => (
                    <span key={id}>{(meta.strTeamLeads ?? []).find((p) => String(p._id) === id)?.name || 'Team lead'} <button type="button" className="approve-btn" aria-label="Remove" onClick={() => set('sharedWith', form.sharedWith.filter((x) => x !== id))}>×</button></span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
        <ErrorLine error={err ? { message: err } : null} />
        <div className="qaqc-actions">
          <button type="submit" className="btn-primary" disabled={pending}>{run.isPending ? 'Saving…' : editing && editing.approvalStatus !== 'Draft' ? 'Share with team (resubmit)' : 'Share with team'}</button>
          <button type="button" className="approve-btn" disabled={pending} onClick={() => go(false)}>Save as draft</button>
          {editing && <button type="button" className="approve-btn" disabled={pending} onClick={onCancel}>Cancel</button>}
        </div>
      </form>
    </Panel>
  );
}

function MyVisits({ onEdit }) {
  const queryClient = useQueryClient();
  const [project, setProject] = useState('');
  const [approval, setApproval] = useState('');
  const [open, setOpen] = useState(null);
  const projectsQ = useQuery({ queryKey: ['qaqc', 'my-projects'], queryFn: qaqcApi.myProjects });
  const q = useQuery({ queryKey: ['qaqc', 'my-visits', project, approval], queryFn: () => qaqcApi.myVisits({ project, approval }) });
  const submit = useMutation({ mutationFn: (id) => qaqcApi.submitVisit(id), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['qaqc'] }) });
  const items = q.data?.items ?? [];
  const hours = items.reduce((n, v) => n + (v.hoursSpent ?? 0), 0);
  return (
    <Panel title="My site visits and history" sub={`${items.length} visits · ${Math.round(hours * 100) / 100} hours logged`}>
      <div className="fu-filters">
        <select className="filter-select" aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">All projects</option>
          {(projectsQ.data?.items ?? []).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
        </select>
        <select className="filter-select" aria-label="Approval status" value={approval} onChange={(e) => setApproval(e.target.value)}>
          <option value="">All approval statuses</option>
          {['Draft', 'Submitted', 'Returned', 'Info Requested', 'Forwarded', 'Approved'].map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <ErrorLine error={q.error || submit.error} />
      <div className="qaqc-scroll">
        <DataTable
          emptyText={q.isLoading ? 'Loading…' : 'No site visits logged yet.'}
          rows={items}
          onRowClick={setOpen}
          columns={[
            { key: 'date', label: 'Date', render: (v) => fmt(v.date) },
            { key: 'visitId', label: 'Visit' },
            { key: 'projectName', label: 'Project' },
            { key: 'activityType', label: 'Activity', render: (v) => v.activityType || v.visitType },
            { key: 'inspectionCategory', label: 'Category' },
            { key: 'hoursSpent', label: 'Hours' },
            { key: 'inspectionStatus', label: 'Inspection', render: (v) => <Pill value={v.inspectionStatus} /> },
            { key: 'approvalStatus', label: 'Approval', render: (v) => <Pill value={v.approvalStatus || (v.status === 'Approved' ? 'Approved' : '')} /> },
            { key: 'nextFollowUpDate', label: 'Follow-up', render: (v) => (v.nextFollowUpDate ? `${fmt(v.nextFollowUpDate)}${v.followUpDone ? ' (done)' : ''}` : '—') },
            {
              key: 'act', label: '',
              render: (v) => (
                <div className="qaqc-actions" style={{ margin: 0 }} onClick={(e) => e.stopPropagation()}>
                  {v.can?.edit && <button type="button" className="approve-btn" onClick={() => onEdit(v)}>{v.approvalStatus === 'Draft' ? 'Edit' : 'Correct'}</button>}
                  {v.can?.submit && v.approvalStatus === 'Draft' && <button type="button" className="approve-btn" disabled={submit.isPending} onClick={() => submit.mutate(v._id)}>Submit</button>}
                </div>
              ),
            },
          ]}
        />
      </div>
      {open && <VisitDetail visit={open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

function ObservationUpdate({ o, onClose }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState(o.status === 'Action Assigned' ? 'Rectification in Progress' : 'Awaiting Re-inspection');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState([]);
  const save = useMutation({
    mutationFn: async () => {
      if (files.length) await qaqcApi.addEvidence(o._id, files, note.trim() || undefined);
      return qaqcApi.progress(o._id, { status, note: note.trim() || undefined });
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['qaqc'] }); onClose(); },
  });
  return (
    <Modal title={`Update ${o.discId}`} onClose={onClose}>
      <p className="qaqc-pre">{o.issue}</p>
      {o.correctiveAction && <p className="qaqc-pre"><strong>Corrective action:</strong> {o.correctiveAction}{o.targetDate ? ` (target ${fmt(o.targetDate)})` : ''}</p>}
      <div className="form-row">
        <label className="form-label" htmlFor="qo-status">Status after rectification</label>
        <select id="qo-status" className="filter-select" style={{ width: '100%' }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option>Rectification in Progress</option>
          <option>Awaiting Re-inspection</option>
        </select>
      </div>
      <div className="form-row">
        <label className="form-label" htmlFor="qo-note">Progress note</label>
        <textarea id="qo-note" className="form-input" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="form-row">
        <label className="form-label" htmlFor="qo-files">Rectification evidence / photographs</label>
        <input id="qo-files" type="file" multiple onChange={(e) => setFiles([...e.target.files])} />
      </div>
      <ErrorLine error={save.error} />
      <button type="button" className="btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save update'}</button>
    </Modal>
  );
}

function MyObservations() {
  const q = useQuery({ queryKey: ['qaqc', 'my-observations'], queryFn: qaqcApi.myObservations, refetchInterval: 60000 });
  const [open, setOpen] = useState(null);
  const items = q.data?.items ?? [];
  const pending = items.filter((o) => o.status !== 'Closed');
  const closed = items.filter((o) => o.status === 'Closed');
  const columns = [
    { key: 'discId', label: 'Ref' },
    { key: 'projectName', label: 'Project' },
    { key: 'issue', label: 'Observation', render: (o) => <span style={{ whiteSpace: 'pre-wrap' }}>{o.issue}</span> },
    { key: 'severity', label: 'Severity' },
    { key: 'isNcr', label: 'NCR', render: (o) => (o.isNcr ? 'Yes' : 'No') },
    { key: 'correctiveAction', label: 'Corrective action' },
    { key: 'targetDate', label: 'Target', render: (o) => fmt(o.targetDate) },
    { key: 'status', label: 'Status', render: (o) => <Pill value={o.status} /> },
    { key: 'act', label: '', render: (o) => (o.can?.progress ? <button type="button" className="approve-btn" onClick={() => setOpen(o)}>Update status</button> : null) },
  ];
  return (
    <>
      <Panel title="Pending observations" sub="Observations and NCRs raised by you or assigned to you. Update the status after rectification.">
        <ErrorLine error={q.error} />
        <div className="qaqc-scroll"><DataTable emptyText={q.isLoading ? 'Loading…' : 'No pending observations.'} rows={pending} columns={columns} /></div>
      </Panel>
      {closed.length > 0 && (
        <Panel title="Closed observations">
          <div className="qaqc-scroll"><DataTable rows={closed} columns={columns.slice(0, 8)} /></div>
        </Panel>
      )}
      {open && <ObservationUpdate o={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export default function QaqcLogWork() {
  const metaQ = useQuery({ queryKey: ['qaqc', 'meta'], queryFn: qaqcApi.meta });
  const visitsQ = useQuery({ queryKey: ['qaqc', 'my-visits', '', ''], queryFn: () => qaqcApi.myVisits({}) });
  const fuQ = useQuery({ queryKey: ['qaqc', 'my-follow-ups-count'], queryFn: () => qaqcApi.myFollowUps({}), refetchInterval: 60000 });
  const [tab, setTab] = useState('log');
  const [editing, setEditing] = useState(null);
  const [formKey, setFormKey] = useState(0);
  if (metaQ.isLoading) return <p role="status">Loading…</p>;
  if (metaQ.isError) return <ErrorLine error={metaQ.error} />;
  const meta = metaQ.data;
  const visits = visitsQ.data?.items ?? [];
  const month = todayISO().slice(0, 7);
  const monthHours = visits.filter((v) => dayValue(v.date).startsWith(month)).reduce((n, v) => n + (v.hoursSpent ?? 0), 0);
  const counts = fuQ.data?.counts ?? {};
  const done = () => { setEditing(null); setFormKey((k) => k + 1); setTab('visits'); };
  return (
    <>
      <div className="kpi-grid cols-4">
        <KpiCard label="Visits logged" value={visits.length} accent="blueprint" onClick={() => setTab('visits')} />
        <KpiDropGrid inline cards={[{
          key: 'hours', label: 'Hours this month', value: Math.round(monthHours * 100) / 100, accent: 'teal', empty: 'No hours logged this month',
          rows: visits.filter((v) => dayValue(v.date).startsWith(month) && v.hoursSpent)
            .map((v, i) => ({ key: i, what: `${v.visitId ?? 'Visit'} · ${dayValue(v.date)} · ${v.hoursSpent} h` })),
        }]} />
        <KpiCard label="Returned for correction" value={visits.filter((v) => ['Returned', 'Info Requested'].includes(v.approvalStatus)).length} accent="rust" onClick={() => setTab('visits')} />
        <KpiCard label="Overdue follow-ups" value={counts.Overdue ?? 0} accent="amber" onClick={() => setTab('followups')} />
      </div>
      <Tabs
        label="QA/QC log work"
        tabs={[{ key: 'log', label: editing ? 'Correct a visit' : 'Log a visit' }, { key: 'visits', label: 'My visits & history' }, { key: 'observations', label: 'Pending observations' }, { key: 'followups', label: 'Follow-ups' }]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'log' && <VisitForm key={`${editing?._id ?? 'new'}-${formKey}`} meta={meta} editing={editing} onDone={done} onCancel={() => { setEditing(null); setTab('visits'); }} />}
      {tab === 'visits' && <MyVisits onEdit={(v) => { setEditing(v); setTab('log'); }} />}
      {tab === 'observations' && <MyObservations />}
      {tab === 'followups' && (
        <Panel title="Pending & Follow-ups" sub="Follow-up dates you entered, reports waiting to be submitted or approved, and open observations assigned to you.">
          <FollowUpBoard queryKey={['qaqc', 'my-follow-ups']} load={qaqcApi.myFollowUps} meta={meta} />
        </Panel>
      )}
    </>
  );
}
