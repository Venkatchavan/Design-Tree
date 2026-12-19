import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { employeesApi, projectsApi } from '../lib/api.js';
import { TeamAllocationPanel } from './MyCoordinationPage.jsx';

// 09 Dec 2026: the Design Management Head (Santosh Kumar V R) maps the Team Leads
// per project and service; the project's directory is then built automatically.
// 19 Dec 2026: the separate Project panel is gone; the allocation form's own Project select lists every active project.
export default function TlMappingPage({ bootstrap }) {
  const projects = useQuery({
    queryKey: ['projects', 'tl-mapping-all'],
    queryFn: () => projectsApi.directory({ status: 'Active' }),
  });
  const employees = useQuery({ queryKey: ['tl-mapping-employees'], queryFn: () => employeesApi.list({}) });
  const all = useMemo(() => projects.data?.items ?? [], [projects.data]);
  const role = bootstrap?.role?.label;

  return (
    <>
      <div className="page-head">
        <div className="page-title">Service-wise TL mapping</div>
        <div className="page-sub">
          {projects.isLoading ? 'Loading…' : `${all.length} active project(s)`}
          {role ? ` · ${role}` : ''} · Team Leads per project and service; the project directory is built automatically from this mapping.
        </div>
      </div>
      {projects.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{projects.error.message}</div>}
      <TeamAllocationPanel projects={all} employees={employees.data?.items ?? []} />
    </>
  );
}
