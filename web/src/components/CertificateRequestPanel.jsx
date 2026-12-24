import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_BASE, projectsApi } from '../lib/api.js';
import { certificatesApi } from '../lib/phase3Api.js';
import DataTable from './DataTable.jsx';
import Panel from './Panel.jsx';

// 24 Dec 2026: Admin picks the certificate type, enters the details and gets a link to email to
// the client. Clients have no DT-MIS login, so Admin also keeps the request status.
// Types come from the certificate templates; until those are loaded, one type per service.
const DEFAULT_TYPES = ['Structural', 'PHE', 'Fire', 'Electrical', 'HVAC', 'MEP', 'SMEP', 'SMEPF', 'BIM', 'GBS'].map((s) => `${s} Completion Certificate`);
const STATUSES = [['Sent', 'Request placed with client'], ['Received', 'Received from client']];
const BLANK = { project: '', category: '', clientName: '', clientEmail: '', stage: '', scope: '', completionDate: '', remarks: '' };
const fmt = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

function mailto(r, url) {
  const subject = `${r.category}: ${r.projectName}`;
  const body = [`Dear ${r.clientName || 'Sir / Madam'},`, '', `Please find below the link for the ${r.category} of ${r.projectName}.`, '', url, '', 'Kindly download the format, complete it and upload the signed certificate through the same link.', '', 'Regards,', 'DesignTree Service Consultants Pvt Ltd'].join('\n');
  return `mailto:${encodeURIComponent(r.clientEmail ?? '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export default function CertificateRequestPanel({ certificates = [] }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(BLANK);
  const [share, setShare] = useState(null);
  const [copied, setCopied] = useState('');
  const projects = useQuery({ queryKey: ['projects-certs'], queryFn: () => projectsApi.list({}) });
  const templates = useQuery({ queryKey: ['certificate-templates'], queryFn: certificatesApi.templates });
  const requests = useQuery({ queryKey: ['certificate-requests'], queryFn: () => certificatesApi.requests({}) });
  const list = projects.data?.items ?? [];
  const rows = requests.data?.items ?? [];
  const templateRows = templates.data?.items ?? [];
  const types = templateRows.length ? templateRows.map((t) => t.category) : DEFAULT_TYPES;
  const template = templateRows.find((t) => t.category === form.category);

  const showLink = async (r) => {
    const link = await certificatesApi.requestLink(r._id);
    setCopied('');
    setShare({ ...r, projectName: r.projectName ?? r.project?.name ?? '', url: link.url || `${window.location.origin}${link.path}` });
  };
  const create = useMutation({
    mutationFn: async () => {
      const { item } = await certificatesApi.request(Object.fromEntries(Object.entries(form).filter(([, v]) => v)));
      await qc.invalidateQueries({ queryKey: ['certificate-requests'] });
      await showLink({ ...item, projectName: list.find((p) => p._id === form.project)?.name });
    },
    onSuccess: () => setForm(BLANK),
  });
  const relink = useMutation({ mutationFn: showLink });
  const setStatus = useMutation({
    mutationFn: ({ id, status }) => certificatesApi.requestStatus(id, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['certificate-requests'] }),
  });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const pickProject = (e) => {
    const p = list.find((x) => x._id === e.target.value);
    setForm((f) => ({ ...f, project: e.target.value, clientName: p?.contacts?.client?.name || p?.clientName || '', clientEmail: p?.contacts?.client?.email || '' }));
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(share.url); setCopied('Link copied.'); } catch { setCopied('Select the link above and copy it.'); }
  };
  const uploadedFile = (r) => certificates.find((c) => String(c._id) === String(r.uploadedCertificate ?? '') && c.file);
  const error = create.error ?? relink.error ?? setStatus.error ?? requests.error;
  const input = (key, label, props = {}) => (
    <div className="form-row"><label className="form-label" htmlFor={`cert-${key}`}>{label}</label><input id={`cert-${key}`} className="form-input" value={form[key]} onChange={set(key)} {...props} /></div>
  );

  return (
    <>
      <Panel title="Completion certificate request" sub="Choose the certificate type, enter the details and generate the link to email to the client.">
        <form className="field-grid" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <div className="form-row"><label className="form-label" htmlFor="cert-project">Project *</label>
            <select id="cert-project" required className="filter-select" style={{ width: '100%' }} value={form.project} onChange={pickProject}><option value="">Select project</option>{list.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select></div>
          <div className="form-row"><label className="form-label" htmlFor="cert-category">Certificate type *</label>
            <select id="cert-category" required className="filter-select" style={{ width: '100%' }} value={form.category} onChange={set('category')}><option value="">Select certificate type</option>{types.map((t) => <option key={t} value={t}>{t}</option>)}</select>
            {form.category && <p style={{ fontSize: 12.5, color: 'var(--ink-muted)', margin: '4px 0 0' }}>{template
              ? <button type="button" className="approve-btn" onClick={() => certificatesApi.downloadTemplate(template._id)}>Download template</button>
              : 'The template for this type is not loaded yet. The client can still upload the signed certificate.'}</p>}
          </div>
          {input('clientName', 'Client name')}
          {input('clientEmail', 'Client email', { type: 'email' })}
          {input('stage', 'Stage', { placeholder: 'e.g. GFC' })}
          {input('completionDate', 'Completion date', { type: 'date' })}
          {input('scope', 'Scope of work covered')}
          {input('remarks', 'Remarks')}
          <button type="submit" className="btn-primary" disabled={create.isPending}>{create.isPending ? 'Generating…' : 'Generate link'}</button>
        </form>
        {error && <div className="login-error" role="alert" style={{ display: 'block', marginTop: 10 }}>{error.message}</div>}
        {share && (
          <div role="status" style={{ marginTop: 14 }}>
            <p style={{ margin: '0 0 6px' }}><b>{share.projectName}</b> · {share.category}. Share this link with the client. A new link replaces the earlier one.</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input className="form-input" aria-label="Client certificate link" readOnly value={share.url} style={{ flex: '1 1 320px' }} onFocus={(e) => e.target.select()} />
              <button type="button" className="approve-btn" onClick={copy}>Copy link</button>
              <a className="approve-btn" href={mailto(share, share.url)}>Email to client</a>
            </div>
            {copied && <p style={{ fontSize: 13, color: 'var(--ink-muted)' }}>{copied}</p>}
          </div>
        )}
      </Panel>
      <Panel title="Certificate requests" sub={`${rows.length} placed · ${rows.filter((r) => ['Uploaded', 'Received'].includes(r.status)).length} received`}>
        <DataTable
          rows={rows}
          emptyText={requests.isLoading ? 'Loading…' : 'No certificate requests yet.'}
          columns={[
            { key: 'project', label: 'Project', render: (r) => r.project?.name ?? '—' },
            { key: 'category', label: 'Certificate type' },
            { key: 'client', label: 'Client', render: (r) => <>{r.clientName || '—'}{r.clientEmail && <><br /><small>{r.clientEmail}</small></>}</> },
            { key: 'createdAt', label: 'Requested', render: (r) => fmt(r.createdAt) },
            { key: 'status', label: 'Status', render: (r) => (
              <select className="filter-select" aria-label={`Status of ${r.category}`} disabled={setStatus.isPending} value={r.status === 'Sent' ? 'Sent' : 'Received'} onChange={(e) => setStatus.mutate({ id: r._id, status: e.target.value })}>
                {STATUSES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            ) },
            { key: 'file', label: 'Certificate', render: (r) => { const f = uploadedFile(r); return f ? <a href={`${API_BASE}/api/certificates/${f._id}/file`} download>Download</a> : '—'; } },
            { key: 'link', label: '', render: (r) => (r.status === 'Sent' ? <button type="button" className="approve-btn" disabled={relink.isPending} onClick={() => relink.mutate(r)}>New link</button> : null) },
          ]}
        />
      </Panel>
    </>
  );
}
