import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { bimApi } from '../../../lib/bimApi.js';
import { toast } from '../../../lib/toast.js';
import Modal from '../../Modal.jsx';
import Panel from '../../Panel.jsx';
import StatusPill from '../../StatusPill.jsx';
import { Empty, ErrorLine, Field } from './shared.jsx';
import { fmtAt, fmtSize, useBimRefresh } from './bimUtil.js';

// Section 8: project-wise document and model storage with version control, upload history and
// revision tracking. Model files up to 200 MB. The latest approved revision is clearly marked.
const MAX_MB = 200;

function VersionsDialog({ file, onClose }) {
  const q = useQuery({ queryKey: ['bim', 'file-versions', file._id], queryFn: () => bimApi.fileVersions(file._id) });
  const fail = (e) => toast.error('Download failed', { description: e.message });
  return (
    <Modal title={`${file.name} · upload history`} onClose={onClose} wide>
      <ErrorLine error={q.error} />
      <div style={{ overflowX: 'auto' }}>
        <table className="data fu-stack">
          <thead><tr><th>Version</th><th>Revision</th><th>Uploaded</th><th>By</th><th>Size</th><th>Remarks</th><th>State</th><th /></tr></thead>
          <tbody>{(q.data?.items ?? []).map((v) => (
            <tr key={v._id}><td data-label="Version">v{v.version}</td><td data-label="Revision">{v.revision || '—'}</td><td data-label="Uploaded">{fmtAt(v.createdAt)}</td><td data-label="By">{v.uploadedByName || '—'}</td>
              <td data-label="Size">{fmtSize(v.size)}</td><td data-label="Remarks">{v.remarks || '—'}</td>
              <td data-label="State">{v.isLatest ? <StatusPill tone="forest">Latest</StatusPill> : <StatusPill tone="neutral">Superseded</StatusPill>}{v.approved ? <StatusPill tone="blueprint">Approved</StatusPill> : null}</td>
              <td><button type="button" className="approve-btn" onClick={() => bimApi.downloadFile(v._id, v.originalName).catch(fail)}>Download</button></td></tr>
          ))}</tbody>
        </table>
      </div>
    </Modal>
  );
}

export default function DocumentsTab({ meta, projects }) {
  const refresh = useBimRefresh();
  const fileRef = useRef(null);
  const [project, setProject] = useState('');
  const [category, setCategory] = useState('');
  const [latest, setLatest] = useState(true);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({ project: '', category: '', name: '', revision: '', remarks: '' });
  const [file, setFile] = useState(null);
  const [err, setErr] = useState('');
  const [versions, setVersions] = useState(null);
  const q = useQuery({ queryKey: ['bim', 'files', project, category, latest, search], queryFn: () => bimApi.files({ project, category, latest: latest ? 1 : '', q: search }) });
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const upload = useMutation({
    mutationFn: () => bimApi.uploadFile(form, file),
    onSuccess: (r) => {
      toast.success(r.supersededVersion ? `Uploaded as version ${r.item.version}` : 'Uploaded', { description: r.supersededVersion ? `Version ${r.supersededVersion} is now superseded.` : undefined });
      setFile(null);
      setForm({ ...form, name: '', revision: '', remarks: '' });
      if (fileRef.current) fileRef.current.value = '';
      refresh();
    },
    onError: (e) => setErr(e.message),
  });
  const approve = useMutation({ mutationFn: (id) => bimApi.approveFile(id), onSuccess: refresh });
  const submit = (e) => {
    e.preventDefault();
    if (!form.project || !form.category || !form.name.trim() || !file) return setErr('Select the project, document type, name and file.');
    if (file.size > MAX_MB * 1024 * 1024) return setErr(`The file is larger than ${MAX_MB} MB.`);
    setErr('');
    return upload.mutate();
  };
  const rows = q.data?.items ?? [];
  const fail = (e) => toast.error('Download failed', { description: e.message });
  return (
    <>
      {meta.canWrite && (
        <Panel title="Upload a document or model" sub={`Structural drawings, Revit models, IFC files, linked models, reports and approved deliverables (up to ${MAX_MB} MB each). Uploading the same name again creates the next version.`}>
          <form onSubmit={submit} noValidate>
            <div className="field-grid">
              <Field label="Project *">{(id) => <select id={id} className="filter-select" style={{ width: '100%' }} value={form.project} onChange={(e) => set('project', e.target.value)}><option value="">Select project</option>{projects.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>}</Field>
              <Field label="Document type *">{(id) => <select id={id} className="filter-select" style={{ width: '100%' }} value={form.category} onChange={(e) => set('category', e.target.value)}><option value="">Select type</option>{meta.fileCategories.map((c) => <option key={c}>{c}</option>)}</select>}</Field>
              <Field label="Document name *" hint="Use the same name to add a new version.">{(id) => <input id={id} className="form-input" maxLength={200} value={form.name} onChange={(e) => set('name', e.target.value)} />}</Field>
              <Field label="Drawing / model revision">{(id) => <input id={id} className="form-input" maxLength={20} value={form.revision} onChange={(e) => set('revision', e.target.value)} placeholder="e.g. R2" />}</Field>
              <Field label="File *">{(id) => <input id={id} ref={fileRef} type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}</Field>
              <Field label="Remarks">{(id) => <input id={id} className="form-input" maxLength={2000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} />}</Field>
            </div>
            {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
            <button type="submit" className="btn-primary" disabled={upload.isPending}>{upload.isPending ? 'Uploading…' : 'Upload'}</button>
          </form>
        </Panel>
      )}
      <Panel title="Project documents" sub="Version control, upload history and revision tracking">
        <div className="fu-filters">
          <input className="form-input" aria-label="Search documents" placeholder="Search document name" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="filter-select" aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}><option value="">All projects</option>{projects.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
          <select className="filter-select" aria-label="Document type" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All types</option>{meta.fileCategories.map((c) => <option key={c}>{c}</option>)}</select>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={latest} onChange={(e) => setLatest(e.target.checked)} />Latest versions only</label>
        </div>
        <ErrorLine error={q.error || approve.error} />
        {rows.length === 0 ? <Empty text={q.isLoading ? 'Loading…' : 'No documents yet.'} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Document</th><th>Project</th><th>Type</th><th>Version</th><th>Revision</th><th>Uploaded</th><th>State</th><th /></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r._id}>
                  <td data-label="Document">{r.name}<div className="bimtl-muted">{r.originalName} {fmtSize(r.size)}</div></td><td data-label="Project">{r.projectName}</td><td data-label="Type">{r.category}</td>
                  <td data-label="Version">v{r.version}</td><td data-label="Revision">{r.revision || '—'}</td><td data-label="Uploaded">{fmtAt(r.createdAt)}<div className="bimtl-muted">{r.uploadedByName}</div></td>
                  <td data-label="State">{r.isLatest ? <StatusPill tone="forest">Latest</StatusPill> : <StatusPill tone="neutral">Superseded</StatusPill>} {r.approved ? <StatusPill tone="blueprint">Approved revision</StatusPill> : null}</td>
                  <td><div className="bimtl-row">
                    <button type="button" className="approve-btn" onClick={() => bimApi.downloadFile(r._id, r.originalName).catch(fail)}>Download</button>
                    <button type="button" className="approve-btn" onClick={() => setVersions(r)}>History</button>
                    {meta.canWrite && r.isLatest && !r.approved && <button type="button" className="approve-btn" disabled={approve.isPending} onClick={() => approve.mutate(r._id)}>Mark approved</button>}
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      {versions && <VersionsDialog file={versions} onClose={() => setVersions(null)} />}
    </>
  );
}
