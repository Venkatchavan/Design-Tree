import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { transmittalRegisterApi, transmittalsApi } from '../lib/phase3Api.js';
import { projectsApi } from '../lib/api.js';
import Panel from '../components/Panel.jsx';
import KpiCard from '../components/KpiCard.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import EmptyState from '../components/EmptyState.jsx';

const STATUSES = ['Pending', 'Prepared', 'Sent', 'Acknowledged', 'Returned for revision', 'Cancelled'];
const RECIPIENTS = ['Client', 'Architect', 'PMC', 'Contractor', 'Authority', 'Other'];
const METHODS = ['Portal', 'Email', 'Courier', 'Hand delivery', 'Transmittal'];
function drawingOf(row) { return row.drawing ?? {}; }
function projectName(row) { return drawingOf(row).project?.name ?? '—'; }
const TL_COLUMNS = [
  { key: 'date', label: 'Date', render: (r) => (r.date ? new Date(r.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—') },
  { key: 'project', label: 'Project', render: (r) => r.project?.name ?? r.projectName ?? '—' },
  { key: 'service', label: 'Service', render: (r) => r.service ?? '—' },
  { key: 'trNo', label: 'TR no.', render: (r) => <span className="mono">{r.trNo ?? '—'}</span> },
  { key: 'docType', label: 'Document type', render: (r) => r.docType ?? '—' },
  { key: 'print', label: 'Print', render: (r) => r.print ?? '—' },
  { key: 'rev', label: 'Rev', render: (r) => r.rev || '—' },
  { key: 'qty', label: 'Qty', render: (r) => r.qty ?? 0 },
  { key: 'sets', label: 'Sets', render: (r) => r.sets ?? 0 },
  { key: 'total', label: 'Total', render: (r) => r.total ?? 0 },
  { key: 'team', label: 'Team', render: (r) => r.team || '—' },
];

export default function AdminTransmittalPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [project, setProject] = useState('');
  const [status, setStatus] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [issuedTo, setIssuedTo] = useState('Client');
  const [method, setMethod] = useState('Portal');
  const [remarks, setRemarks] = useState('');
  const [drawingId, setDrawingId] = useState('');
  const [importError, setImportError] = useState('');

  const projects = useQuery({ queryKey: ['projects-transmittal'], queryFn: () => projectsApi.list({}) });
  const log = useQuery({
    queryKey: ['transmittals', project, status, search],
    queryFn: () => transmittalsApi.list({ project, status, search }),
  });
  const drawings = useQuery({
    queryKey: ['tl-drawings', project],
    queryFn: () => transmittalsApi.drawings({ project }),
  });
  const tlLog = useQuery({ queryKey: ['transmittal-register', 'admin'], queryFn: () => transmittalRegisterApi.list({}) });
  const tlRows = (tlLog.data?.items ?? []).filter((r) => !project || String(r.project?._id ?? r.project) === project);
  const rows = log.data?.items ?? [];
  const drawingRows = drawings.data?.items ?? [];
  const create = useMutation({
    mutationFn: transmittalsApi.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transmittals'] });
      qc.invalidateQueries({ queryKey: ['tl-drawings'] });
      setModalOpen(false);
    },
  });
  const changeStatus = useMutation({
    mutationFn: ({ id, next }) => transmittalsApi.setStatus(id, next),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transmittals'] });
      qc.invalidateQueries({ queryKey: ['tl-drawings'] });
    },
  });
  const count = (s) => rows.filter((x) => x.status === s).length;
  const pendingDrawings = drawingRows.filter((x) => x.gfc && !x.transmitted).length;

  const columns = useMemo(() => [
    { key: 'id', label: 'ID', render: (r) => <span className="mono">{String(r._id ?? '').slice(-6)}</span> },
    { key: 'trNo', label: 'TR no.', render: (r) => <span className="mono">{r.trNo}</span> },
    { key: 'date', label: 'Date', render: (r) => r.date ? new Date(r.date).toLocaleDateString() : '—' },
    { key: 'project', label: 'Project', render: projectName },
    { key: 'drawing', label: 'Drawing', render: (r) => <><b>{drawingOf(r).drawingNo ?? '—'}</b><br /><span style={{ color: 'var(--ink-muted)' }}>{drawingOf(r).title ?? '—'} · {drawingOf(r).service ?? '—'} · {drawingOf(r).stage ?? '—'}</span></> },
    { key: 'rev', label: 'Rev', render: (r) => r.rev ?? '—' },
    { key: 'issuedTo', label: 'Issued to' },
    { key: 'method', label: 'Method' },
    { key: 'status', label: 'Status', render: (r) => <select aria-label={`Status for ${r.trNo}`} className="filter-select" value={r.status} onChange={(e) => changeStatus.mutate({ id: r._id, next: e.target.value })}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select> },
    { key: 'sentAt', label: 'Sent', render: (r) => r.sentAt ? new Date(r.sentAt).toLocaleDateString() : '—' },
    { key: 'ackAt', label: 'Acknowledged', render: (r) => r.ackAt ? new Date(r.ackAt).toLocaleDateString() : '—' },
    { key: 'handledBy', label: 'Handled by' },
    { key: 'remarks', label: 'Remarks' },
    { key: 'edit', label: '', render: (r) => <button type="button" className="approve-btn" onClick={() => { setDrawingId(drawingOf(r)?._id ?? ''); setIssuedTo(r.issuedTo ?? 'Client'); setMethod(r.method ?? 'Portal'); setRemarks(r.remarks ?? ''); setModalOpen(true); }}>Edit</button> },
  ], [changeStatus]);

  function submitCreate(e) {
    e.preventDefault();
    create.mutate({ drawing: drawingId, issuedTo, method, remarks: remarks || undefined });
  }
  return (
    <div id="view-admtransmittal">
      <div className="page-head">
        <div className="page-title">Transmittal</div>
        <div className="page-sub">Admin · transmittal log.</div>
      </div>
      <div className="kpi-grid cols-5">
        <KpiCard label="Transmittal entries" value={rows.length} accent="blueprint" />
        <KpiCard label="GFC drawings awaiting" value={pendingDrawings} accent="amber" />
        <KpiCard label="Pending / prepared" value={count('Pending') + count('Prepared')} accent="violet" />
        <KpiCard label="Sent, awaiting acknowledgement" value={count('Sent')} accent="copper" />
        <KpiCard label="Acknowledged" value={count('Acknowledged')} accent="forest" />
      </div>
        <Panel title="Transmittal log">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
            <input className="form-input" style={{ maxWidth: 250 }} placeholder="Search TR, drawing, title or ID" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="filter-select" value={project} onChange={(e) => setProject(e.target.value)}><option value="">All projects</option>{(projects.data?.items ?? []).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
            <select className="filter-select" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>

            <button className="approve-btn" type="button" onClick={() => transmittalsApi.pdf({ project, status, search }).catch(e => setImportError(e.message))}>Download PDF</button>
            <button className="approve-btn" type="button" onClick={() => transmittalsApi.export().catch((e) => setImportError(e.message))}>Export to Excel</button>
            <button className="approve-btn" type="button" onClick={() => transmittalsApi.resync({ project }).then((r) => setImportError(`Checked ${r.checked} entries; ${r.issues.length} source drawing issues.`)).catch((e) => setImportError(e.message))}>Re-sync with TL list</button>
          </div>
          {changeStatus.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{changeStatus.error.message}</div>}
          {log.isLoading ? <EmptyState text="Loading transmittals…" /> : <DataTable columns={columns} rows={rows} emptyText="No transmittal entries yet." />}
          {importError && <p style={{ color: 'var(--ink-muted)', marginTop: 10 }}>{importError}</p>}
        </Panel>
        {/* 24 Dec 2026: only the log is kept; what the Team Leads log themselves is listed with it. */}
        <Panel title="Transmittals logged by Team Leads">
          {tlLog.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{tlLog.error.message}</div>}
          <DataTable columns={TL_COLUMNS} rows={tlRows} emptyText={tlLog.isLoading ? 'Loading…' : 'No transmittals logged by Team Leads yet.'} />
        </Panel>

      {modalOpen && <Modal title="Add transmittal" onClose={() => setModalOpen(false)}>
        <form onSubmit={submitCreate} className="field-grid" style={{ gap: '10px 12px', maxWidth: '100%', display: 'flex', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 240px', minWidth: 220 }} className="form-row"><label className="form-label">Transmittal no.</label><input readOnly className="form-input" style={{ width: '100%' }} value="Auto-generated on save" /></div>
          <div className="form-row"><label className="form-label">Date *</label><input type="date" required className="form-input" value={new Date().toISOString().slice(0,10)} onChange={() => {}} /></div>
          <div className="form-row"><label className="form-label">Drawing from the TL drawing list *</label><select className="filter-select" style={{ width: '100%' }} required value={drawingId} onChange={(e) => { const d = drawingRows.find(x => String(x.id) === String(e.target.value)); setDrawingId(d ? d.id : ''); }}><option value="">Select a drawing shared by a TL…</option>{drawingRows.filter((d) => d.gfc).map((d) => <option key={d.id} value={d.id}>{d.project?.name} · {d.drawingNo} · {d.rev ?? 'R00'} · {d.title}</option>)}</select></div>
          <div className="field-grid">
            <div className="form-row"><label className="form-label">Project *</label><input className="form-input" value={drawingId ? (drawingRows.find(d=>String(d.id)===String(drawingId))?.project?.name ?? '') : ''} readOnly /></div>
            <div className="form-row"><label className="form-label">Drawing no. *</label><input className="form-input" value={drawingId ? (drawingRows.find(d=>String(d.id)===String(drawingId))?.drawingNo ?? '') : ''} readOnly /></div>
            <div className="form-row"><label className="form-label">Drawing title</label><input className="form-input" value={drawingId ? (drawingRows.find(d=>String(d.id)===String(drawingId))?.title ?? '') : ''} readOnly /></div>
            <div className="form-row"><label className="form-label">Revision</label><input className="form-input" value={drawingId ? (drawingRows.find(d=>String(d.id)===String(drawingId))?.rev ?? 'R00') : 'R00'} readOnly /></div>
            <div className="form-row"><label className="form-label">Service</label><input className="form-input" value={drawingId ? (drawingRows.find(d=>String(d.id)===String(drawingId))?.service ?? 'Structural') : ''} readOnly /></div>
            <div className="form-row"><label className="form-label">Stage</label><input className="form-input" value={drawingId ? (drawingRows.find(d=>String(d.id)===String(drawingId))?.stage ?? 'GFC') : ''} readOnly /></div>
          </div>
          <div className="field-grid">
            <div className="form-row"><label className="form-label">Issued to *</label><select className="filter-select" style={{ width: '100%' }} required value={issuedTo} onChange={(e) => setIssuedTo(e.target.value)}>{RECIPIENTS.map((x) => <option key={x}>{x}</option>)}</select></div>
            <div className="form-row"><label className="form-label">Method *</label><select className="filter-select" style={{ width: '100%' }} required value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((x) => <option key={x}>{x}</option>)}</select></div>
            <div className="form-row"><label className="form-label">Status *</label><select className="filter-select" style={{ width: '100%' }} value="Pending" onChange={() => {}}><option>Pending</option><option>Sent</option><option>Acknowledged</option></select></div>
            <div className="form-row"><label className="form-label">Handled by</label><input className="form-input" value="Admin user" readOnly /></div>
          </div>
          <div className="field-grid">
            <div className="form-row"><label className="form-label">Date sent</label><input type="date" className="form-input" /></div>
            <div className="form-row"><label className="form-label">Acknowledged on</label><input type="date" className="form-input" /></div>
          </div>
          <div className="form-row"><label className="form-label">Remarks</label><textarea className="form-input" value={remarks} onChange={(e) => setRemarks(e.target.value)} /></div>
          {create.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{create.error.message}</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button type="button" className="approve-btn" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={create.isPending}>{create.isPending ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      </Modal>}
    </div>
  );
}
