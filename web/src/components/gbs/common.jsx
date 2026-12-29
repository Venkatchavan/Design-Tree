// 29 Dec 2026: pieces shared by the Green Building screens.
import { useMe, useOpenProject, useTd } from '../../lib/gbsApi.js';
import ProjectModal from './ProjectModal.jsx';
import { ErrorLine } from './ui.jsx';
import './Gbs.css';

export function ProjectHost() {
  const { projectId, close } = useOpenProject();
  return projectId ? <ProjectModal key={projectId} projectId={projectId} onClose={close} /> : null;
}

// The frame of every Green Building page: heading, loading and error states, then the page's own content.
function Frame({ title, sub, query, actions, children }) {
  const data = query.data;
  return (
    <div className="gbs-page">
      <div className="page-head gbs-head">
        <div>
          <h1 className="page-title">{title}</h1>
          {sub && <div className="page-sub">{sub}</div>}
        </div>
        {data && actions?.(data)}
      </div>
      {query.isLoading && <p role="status" className="gbs-muted">Loading…</p>}
      {query.error && <ErrorLine message={query.error.message} onRetry={() => query.refetch()} />}
      {data && children(data)}
      <ProjectHost />
    </div>
  );
}

// A Technical Director page.
export function TdPage({ bootstrap, viewKey, sub, actions, children }) {
  return <Frame title={bootstrap?.views?.[viewKey]?.label ?? 'Green Building'} sub={sub} query={useTd()} actions={actions}>{children}</Frame>;
}

// A PM / Sr. Manager / site coordinator page: the content gets the person's own model (GET /api/gbs/me).
export function MemberPage({ bootstrap, viewKey, sub, actions, children }) {
  return <Frame title={bootstrap?.views?.[viewKey]?.label ?? 'Green Building'} sub={sub} query={useMe()} actions={actions}>{children}</Frame>;
}
