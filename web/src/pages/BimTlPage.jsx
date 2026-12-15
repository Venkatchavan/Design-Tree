import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { bimApi } from '../lib/bimApi.js';
import AllocationTab from '../components/bim/tl/AllocationTab.jsx';
import CoordinationTab from '../components/bim/tl/CoordinationTab.jsx';
import DocumentsTab from '../components/bim/tl/DocumentsTab.jsx';
import EscalationsTab from '../components/bim/tl/EscalationsTab.jsx';
import FollowUpsTab from '../components/bim/tl/FollowUpsTab.jsx';
import OverviewTab from '../components/bim/tl/OverviewTab.jsx';
import PerformanceTab from '../components/bim/tl/PerformanceTab.jsx';
import ReviewTab from '../components/bim/tl/ReviewTab.jsx';
import TasksTab from '../components/bim/tl/TasksTab.jsx';
import { BLANK_FILTERS } from '../components/bim/tl/bimUtil.js';
import { ErrorLine, FilterBar } from '../components/bim/tl/shared.jsx';
import Tabs from '../components/Tabs.jsx';

// 15 Dec 2026: BIM Team Lead dashboard. Receive projects, allocate BIM Engineers and Modellers, track
// modelling / coordination / deliverables, review and quality-check models, follow up deadlines,
// monitor performance, coordinate with other teams, manage models with version control and escalate.
// BIM only: no QS / BOQ work is mixed in.
const TABS = [
  ['overview', 'Overview'], ['allocation', 'Allocation & team'], ['tasks', 'Activities'], ['review', 'Review & QC'], ['followups', 'Pending & Follow-ups'],
  ['performance', 'Performance'], ['coordination', 'Coordination'], ['documents', 'Documents & models'], ['escalations', 'Escalations & audit'],
];

export default function BimTlPage({ bootstrap, viewKey = 'bim-tl' }) {
  const def = bootstrap?.views?.[viewKey];
  const [tab, setTab] = useState('overview');
  const [filters, setFilters] = useState(BLANK_FILTERS);
  const [followBucket, setFollowBucket] = useState('');
  const metaQ = useQuery({ queryKey: ['bim', 'meta'], queryFn: bimApi.meta });
  const allocQ = useQuery({ queryKey: ['bim', 'allocations', 'options'], queryFn: () => bimApi.allocations({}), enabled: !!metaQ.data });
  const poolQ = useQuery({ queryKey: ['bim', 'pool', false], queryFn: () => bimApi.pool(false), enabled: !!metaQ.data });
  const meta = metaQ.data;

  const head = (
    <div className="page-head">
      <div className="page-title">{def?.label ?? 'BIM TL dashboard'}</div>
      <div className="page-sub">{def?.sub ?? 'BIM allocation, tasks, review, issues and files'}</div>
    </div>
  );
  if (metaQ.isLoading) return <>{head}<p role="status">Loading…</p></>;
  if (!meta) return <>{head}<ErrorLine error={metaQ.error} /></>;

  const byId = new Map();
  for (const a of allocQ.data?.items ?? []) byId.set(a.projectId, a.projectName);
  const projects = [...byId].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  const docProjects = [...projects];
  for (const p of poolQ.data?.items ?? []) if (!byId.has(String(p._id))) docProjects.push({ value: String(p._id), label: p.name });

  const open = (next, extra = {}) => {
    if (next === 'followups') setFollowBucket(extra.bucket ?? '');
    setTab(next);
  };

  return (
    <>
      {head}
      <Tabs label="BIM Team Lead sections" tabs={TABS.map(([key, label]) => ({ key, label }))} active={tab} onChange={setTab} />
      <FilterBar meta={meta} projects={projects} value={filters} onChange={setFilters} />
      {tab === 'overview' && <OverviewTab filters={filters} onOpenTab={open} />}
      {tab === 'allocation' && <AllocationTab filters={filters} meta={meta} />}
      {tab === 'tasks' && <TasksTab filters={filters} meta={meta} />}
      {tab === 'review' && <ReviewTab filters={filters} />}
      {tab === 'followups' && <FollowUpsTab key={followBucket} filters={filters} meta={meta} initialBucket={followBucket} />}
      {tab === 'performance' && <PerformanceTab filters={filters} />}
      {tab === 'coordination' && <CoordinationTab filters={filters} meta={meta} projects={projects} />}
      {tab === 'documents' && <DocumentsTab meta={meta} projects={docProjects} />}
      {tab === 'escalations' && <EscalationsTab filters={filters} meta={meta} />}
    </>
  );
}
