import { useState } from 'react';
import ProjectPulse from '../components/ProjectPulse.jsx';

// 24 Dec 2026: Project cost & performance has its own menu item.
export default function ProjectCostPage() {
  const [filter, setFilter] = useState('');
  return (
    <div id="view-finance-project-cost">
      <div className="page-head">
        <div className="page-title">Project Cost &amp; Performance</div>
        <div className="page-sub">Man-hours, cost, timeline and delays per project.</div>
      </div>
      <input className="form-input" style={{ maxWidth: 260, marginBottom: 14 }} aria-label="Filter by project" placeholder="Filter by project" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <ProjectPulse filter={filter} />
    </div>
  );
}
