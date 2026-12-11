import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { employeesApi, projectsApi } from '../lib/api.js';
import Panel from '../components/Panel.jsx';
import EmptyState from '../components/EmptyState.jsx';
import ProjectDirectoryPanel from '../components/ProjectDirectoryPanel.jsx';
import { TeamAllocationPanel } from './MyCoordinationPage.jsx';

const idOf = (p) => String(p?._id ?? p?.id ?? '');

// 09 Dec 2026: the Design Management Head (Santosh Kumar V R) maps the Team Leads
// per project and service; the project's directory is then built automatically.
export default function TlMappingPage({ bootstrap }) {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [projectId, setProjectId] = useState('');
  // The chosen project is kept so it stays selectable when a new search drops it from the results.
  const [picked, setPicked] = useState(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  // Search runs on the server: there are more active projects than one page (200) returns.
  const projects = useQuery({
    queryKey: ['projects', 'tl-mapping', debounced],
    queryFn: () => projectsApi.list({ status: 'Active', search: debounced, limit: 200 }),
    placeholderData: (prev) => prev,
  });
  const employees = useQuery({ queryKey: ['tl-mapping-employees'], queryFn: () => employeesApi.list({}) });
  const all = useMemo(() => projects.data?.items ?? [], [projects.data]);
  const matches = useMemo(
    () => (picked && !all.some((p) => idOf(p) === projectId) ? [picked, ...all] : all),
    [all, picked, projectId],
  );
  const selected = matches.find((p) => idOf(p) === projectId) ?? null;
  const role = bootstrap?.role?.label;

  return (
    <>
      <div className="page-head">
        <div className="page-title">Service-wise TL mapping</div>
        <div className="page-sub">
          {projects.isLoading ? 'Loading…' : `${projects.data?.total ?? all.length} active project(s)${debounced ? ` matching "${debounced}"` : ''}`}
          {role ? ` · ${role}` : ''} · Team Leads per project and service; the project directory is built automatically from this mapping.
        </div>
      </div>
      {projects.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{projects.error.message}</div>}
      <Panel title="Project" search={{ value: search, onChange: setSearch, placeholder: 'Search projects' }}>
        <select className="filter-select" style={{ width: '100%' }} aria-label="Project" value={projectId} onChange={(e) => { setProjectId(e.target.value); setPicked(matches.find((p) => idOf(p) === e.target.value) ?? null); }}>
          <option value="">{projects.isLoading ? 'Loading projects…' : 'Select a project'}</option>
          {matches.map((p) => <option key={idOf(p)} value={idOf(p)}>{p.jobNumber ? `${p.jobNumber} · ` : ''}{p.name ?? p.code ?? '—'}</option>)}
        </select>
      </Panel>
      {!selected ? (
        <Panel title="Team Lead mapping"><EmptyState text="Select a project to map its Team Leads service-wise." /></Panel>
      ) : (
        <>
          <TeamAllocationPanel key={projectId} projects={[selected]} employees={employees.data?.items ?? []} defaultProject={projectId} />
          <ProjectDirectoryPanel projectId={projectId} canAddMembers={false} />
        </>
      )}
    </>
  );
}
