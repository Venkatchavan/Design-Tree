import { useQuery } from '@tanstack/react-query';
import { spocApi } from '../lib/spocApi.js';
import Panel from './Panel.jsx';
import SpocServicesPanel from './SpocServicesPanel.jsx';

// 24 Dec 2026: Admin adds and revises a project's services with their dates on the project page,
// with the same form the SPOC uses. The services belong to the project's SPOC allocation.
export default function ProjectServicesPanel({ projectId }) {
  const q = useQuery({ queryKey: ['spoc-allocations-mine'], queryFn: spocApi.allocationsMine });
  const mine = (q.data?.items ?? []).filter((a) => String(a.project?._id ?? a.project) === String(projectId));
  if (q.isLoading) return null;
  if (q.isError) return <Panel title="Services"><div className="login-error" role="alert" style={{ display: 'block' }}>{q.error.message}</div></Panel>;
  if (!mine.length) return <Panel title="Services"><p style={{ fontSize: 13.5, margin: 0 }}>Assign a SPOC to this project first. Services and their dates can then be added here.</p></Panel>;
  return <SpocServicesPanel myAllocs={mine} canEdit showSpoc />;
}
