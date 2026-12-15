import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { bimEngineerApi } from '../../../lib/bimEngineerApi.js';
import { toast } from '../../../lib/toast.js';
import Panel from '../../Panel.jsx';
import { Empty, ErrorLine } from './shared.jsx';
import { cleanFilters, fmt, fmtSize } from './engineerUtil.js';

function Versions({ id }) {
  const q = useQuery({ queryKey: ['bim-engineer', 'file-versions', id], queryFn: () => bimEngineerApi.fileVersions(id) });
  const open = (f) => bimEngineerApi.downloadFile(f._id, f.originalName).catch((e) => toast.error('Download failed', { description: e.message }));
  if (q.isLoading) return <p className="bimeng-muted" role="status">Loading versions…</p>;
  if (!q.data) return <ErrorLine error={q.error} />;
  return (
    <table className="data" style={{ margin: '6px 0 2px' }}>
      <thead><tr><th>Version</th><th>Revision</th><th>Uploaded</th><th>Approved</th><th>Size</th><th>Download</th></tr></thead>
      <tbody>{q.data.items.map((f) => (
        <tr key={f._id}>
          <td>v{f.version}</td><td>{f.revision || '—'}</td><td>{fmt(f.updatedAt)}</td>
          <td>{f.approved ? <span className="bimeng-approved">Approved</span> : '—'}</td>
          <td>{fmtSize(f.size)}</td>
          <td><button type="button" className="bimeng-linkbtn" onClick={() => open(f)}>{f.originalName || 'Download'}</button></td>
        </tr>
      ))}</tbody>
    </table>
  );
}

// Section 7: latest revision of every drawing / document, with the latest approved revision marked
// so the engineer models from the approved drawing even when a newer one is still unapproved.
export default function DocumentsTab() {
  const [category, setCategory] = useState('');
  const [project, setProject] = useState('');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(null);
  const metaQ = useQuery({ queryKey: ['bim-engineer', 'meta'], queryFn: () => bimEngineerApi.meta() });
  const projects = useQuery({ queryKey: ['bim-engineer', 'projects'], queryFn: () => bimEngineerApi.projects() });
  const q = useQuery({
    queryKey: ['bim-engineer', 'files', category, project, search],
    queryFn: () => bimEngineerApi.files(cleanFilters({ category, project, q: search })),
  });
  const rows = q.data?.items ?? [];
  const open = (f) => bimEngineerApi.downloadFile(f._id, f.originalName).catch((e) => toast.error('Download failed', { description: e.message }));
  return (
    <Panel title="Drawings & documents" sub="Latest revisions on my projects, with the approved revision marked">
      <div className="bimeng-filters">
        <label>Project<select value={project} onChange={(e) => setProject(e.target.value)}><option value="">All my projects</option>{(projects.data?.items ?? []).map((p) => <option key={p.projectId} value={p.projectId}>{p.projectName}</option>)}</select></label>
        <label>Category<select value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All</option>{(metaQ.data?.fileCategories ?? []).map((c) => <option key={c}>{c}</option>)}</select></label>
      </div>
      <div style={{ marginBottom: 10 }}>
        <input type="search" className="form-input" style={{ maxWidth: 280 }} placeholder="Search drawings and documents" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <ErrorLine error={q.error} />
      {rows.length === 0 ? <Empty text={q.isLoading ? 'Loading…' : 'No documents match these filters.'} /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data fu-stack">
            <thead><tr><th>Type</th><th>Document</th><th>Project</th><th>Latest revision</th><th>Approved revision to model from</th><th>Updated</th><th>Download latest</th><th>Versions</th></tr></thead>
            <tbody>{rows.map((f) => (
              <Fragment key={f._id}>
                <tr>
                  <td data-label="Type">{f.category}</td>
                  <td data-label="Document">{f.name}</td>
                  <td data-label="Project">{f.projectName || '—'}</td>
                  <td data-label="Latest revision">{f.revision || `v${f.version}`}{f.approved ? <div className="bimeng-approved">Approved</div> : null}</td>
                  <td data-label="Approved revision to model from">{f.latestApproved ? `${f.latestApproved.revision || `v${f.latestApproved.version}`}` : <span className="bimeng-muted">Not approved</span>}</td>
                  <td data-label="Updated">{fmt(f.updatedAt)}</td>
                  <td data-label="Download latest"><button type="button" className="bimeng-linkbtn" onClick={() => open(f)}>{f.originalName || 'Download'}</button></td>
                  <td data-label="Versions"><button type="button" className="bimeng-linkbtn" onClick={() => setExpanded(expanded === f._id ? null : f._id)}>{f.versions} · {expanded === f._id ? 'Hide' : 'Show'}</button></td>
                </tr>
                {expanded === f._id && <tr><td colSpan={8}><Versions id={f._id} /></td></tr>}
              </Fragment>
            ))}</tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
