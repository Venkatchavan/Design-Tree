// 29 Dec 2026: pieces shared by the Green Building screens.
import { useOpenProject, useTd } from '../../lib/gbsApi.js';
import ProjectModal from './ProjectModal.jsx';
import { ErrorLine } from './ui.jsx';
import './Gbs.css';

export function ProjectHost() {
  const { projectId, close } = useOpenProject();
  return projectId ? <ProjectModal key={projectId} projectId={projectId} onClose={close} /> : null;
}

// The frame of a Technical Director page: heading, loading and error states, then the page's own content.
export function TdPage({ bootstrap, viewKey, sub, actions, children }) {
  const query = useTd();
  const td = query.data;
  return (
    <div className="gbs-page">
      <div className="page-head gbs-head">
        <div>
          <h1 className="page-title">{bootstrap?.views?.[viewKey]?.label ?? 'Green Building'}</h1>
          {sub && <div className="page-sub">{sub}</div>}
        </div>
        {td && actions?.(td)}
      </div>
      {query.isLoading && <p role="status" className="gbs-muted">Loading…</p>}
      {query.error && <ErrorLine message={query.error.message} onRetry={() => query.refetch()} />}
      {td && children(td)}
      <ProjectHost />
    </div>
  );
}

