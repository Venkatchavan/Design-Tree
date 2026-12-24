import { useQuery } from '@tanstack/react-query';
import { API_BASE } from '../lib/api.js';
import { certificatesApi } from '../lib/phase3Api.js';
import Panel from '../components/Panel.jsx';
import CertificateRequestPanel from '../components/CertificateRequestPanel.jsx';
import DataTable from '../components/DataTable.jsx';
import StatusPill from '../components/StatusPill.jsx';

export default function CertificatesPage({ bootstrap }) {
  const roleKey = bootstrap?.role?.key ?? '';
  // Read-only log view for directors + AssocTD + DMH + HR (Admin reflection, no inputs).
  // Only admin_billing has write access on this page.
  const isReadonly = new Set(['founding_director', 'working_director', 'executive_director', 'associate_director', 'technical_director', 'assoc_technical_director', 'design_mgmt_head', 'hr']).has(roleKey);
  const isAdmin = roleKey === 'admin_billing';
  const list = useQuery({ queryKey: ['certificates'], queryFn: () => certificatesApi.list({}) });
  const requests = useQuery({ queryKey: ['certificate-requests'], queryFn: () => certificatesApi.requests({}) });
  const allRequests = requests.data?.items ?? [];
  const uploadedCount = allRequests.filter((r) => ['Uploaded', 'Received'].includes(r.status)).length;
  const awaitingCount = allRequests.length - uploadedCount;
  const uploadedFileFor = (r) => {
    const cert = (list.data?.items ?? []).find((c) => c.status === 'Uploaded' && String(c.project?._id ?? c.project ?? '') === String(r.project?._id ?? r.project ?? '') && (c.certType ?? '') === (r.category ?? ''));
    const id = cert?._id ?? cert?.id;
    return cert?.file && id ? { id, name: cert.file.split('/').pop() } : null;
  };
  const fmtCertDate = (v) => {
    if (!v) return '—';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '—';
    const day = String(d.getDate()).padStart(2, '0');
    const mon = d.toLocaleString('en-GB', { month: 'short' });
    return `${day}-${mon}-${String(d.getFullYear()).slice(2)}`;
  };
  if (isReadonly) {
    return (
      <div id="view-completioncerts">
        <div className="page-head"><div className="page-title">Completion Certificates</div><div className="page-sub">Issued certificates, templates, and client-uploaded certificate requests</div></div>
        <Panel title="Completion Certificates" sub="Issued on completion of a project stage or discipline scope">
          {list.isLoading ? <p>Loading certificates…</p> : list.isError ? (
            <div className="login-error" role="alert" style={{ display: 'block' }}>{list.error.message}</div>
          ) : <DataTable columns={[
          { key: 'project', label: 'Project', render: (r) => r.project?.name ?? '—' },
          { key: 'certType', label: 'Certificate type', render: (r) => r.certType ?? '—' },
          { key: 'stage', label: 'Stage' },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status ?? '—'}</StatusPill> },
          { key: 'issuedDate', label: 'Issued date', render: (r) => fmtCertDate(r.issuedDate) },
          { key: 'issuedBy', label: 'Issued by', render: (r) => r.issuedBy ?? '—' },
        ]} rows={list.data?.items ?? []} emptyText="No completion certificates yet." />}
        </Panel>
        <Panel
          title="Client-uploaded certificates"
          sub={`${allRequests.length} requested · ${uploadedCount} uploaded · ${awaitingCount} awaiting client`}
        >
          {requests.isLoading || list.isLoading ? <p>Loading client certificate requests…</p> : requests.isError ? (
            <div className="login-error" role="alert" style={{ display: 'block' }}>{requests.error.message}</div>
          ) : list.isError ? (
            <div className="login-error" role="alert" style={{ display: 'block' }}>{list.error.message}</div>
          ) : <DataTable columns={[
            { key: 'project', label: 'Project', render: (r) => r.project?.name ?? '—' },
            { key: 'category', label: 'Category', render: (r) => r.category ?? '—' },
            { key: 'createdAt', label: 'Requested', render: (r) => fmtCertDate(r.createdAt) },
            { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status ?? '—'}</StatusPill> },
            { key: 'file', label: 'Uploaded file', render: (r) => {
              const f = uploadedFileFor(r);
              return f ? <a href={`${API_BASE}/api/certificates/${f.id}/file`} download>{f.name}</a> : '—';
            } },
            { key: 'download', label: '', render: (r) => {
              const f = uploadedFileFor(r);
              return f ? <a href={`${API_BASE}/api/certificates/${f.id}/file`} download>Download</a> : '—';
            } },
          ]} rows={allRequests.filter((r) => r.status === 'Uploaded')} emptyText="No client-uploaded certificates yet." />}
        </Panel>
      </div>
    );
  }

  if (isAdmin) {
    return (
      <div id="view-completioncerts">
        <div className="page-head"><div className="page-title">Completion Certificates</div><div className="page-sub">Issued certificates, templates, and client-uploaded certificate requests</div></div>
        <CertificateRequestPanel certificates={list.data?.items ?? []} />
        <Panel title="Completion Certificates" sub="Issued on completion of a project stage or discipline scope"><DataTable columns={[
          { key: 'project', label: 'Project', render: (r) => r.project?.name ?? '—' },
          { key: 'certType', label: 'Certificate type' }, { key: 'stage', label: 'Stage' },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
          { key: 'issuedDate', label: 'Issued date', render: (r) => fmtCertDate(r.issuedDate) },
          { key: 'issuedBy', label: 'Issued by', render: (r) => r.issuedBy ?? '—' },
        ]} rows={list.data?.items ?? []} emptyText="No certificates issued yet." /></Panel>
      </div>
    );
  }

  return null;
}
