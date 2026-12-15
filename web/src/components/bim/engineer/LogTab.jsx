import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { bimEngineerApi } from '../../../lib/bimEngineerApi.js';
import Panel from '../../Panel.jsx';
import { Empty, ErrorLine, FileList } from './shared.jsx';
import { cleanFilters, fmt } from './engineerUtil.js';

// Section 4: every daily work log entry the engineer has recorded, by date and project.
export default function LogTab() {
  const [project, setProject] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const projects = useQuery({ queryKey: ['bim-engineer', 'projects'], queryFn: () => bimEngineerApi.projects() });
  const q = useQuery({
    queryKey: ['bim-engineer', 'daily-log', project, from, to],
    queryFn: () => bimEngineerApi.dailyLog(cleanFilters({ project, from, to })),
  });
  const rows = q.data?.items ?? [];
  return (
    <Panel title="Daily work log" sub="My daily progress entries">
      <div className="bimeng-filters">
        <label>Project<select value={project} onChange={(e) => setProject(e.target.value)}><option value="">All my projects</option>{(projects.data?.items ?? []).map((p) => <option key={p.projectId} value={p.projectId}>{p.projectName}</option>)}</select></label>
        <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <ErrorLine error={q.error} />
      {rows.length === 0 ? <Empty text={q.isLoading ? 'Loading…' : 'No daily updates recorded for these dates.'} /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data fu-stack">
            <thead><tr><th>Date</th><th>Project</th><th>Task</th><th>Activity / element</th><th>Work completed</th><th>Progress</th><th>Pending / issues / support</th><th>Expected completion</th><th>Files</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r._id}>
                <td data-label="Date">{fmt(r.date)}</td>
                <td data-label="Project">{r.projectName}<div className="bimeng-muted">{r.number}</div></td>
                <td data-label="Task">{r.task}</td>
                <td data-label="Activity / element">{r.activity || '—'}{r.element ? <div className="bimeng-muted">{r.element}</div> : null}</td>
                <td data-label="Work completed" style={{ whiteSpace: 'pre-wrap' }}>{r.workCompleted || '—'}</td>
                <td data-label="Progress">{r.progressPct ?? '—'}{r.progressPct !== undefined ? '%' : ''}</td>
                <td data-label="Pending / issues / support">
                  {[r.pendingWork && `Pending: ${r.pendingWork}`, r.issuesFaced && `Issues: ${r.issuesFaced}`, r.supportRequired && `Support: ${r.supportRequired}`].filter(Boolean).join(' · ') || '—'}
                </td>
                <td data-label="Expected completion">{fmt(r.expectedCompletion)}</td>
                <td data-label="Files"><FileList files={r.screenshots} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
