// 29 Dec 2026: Green Building, Projects (spec 4.5, figure 6): search, filters, sort and Export CSV of every project.
import { useState } from 'react';
import { TdPage } from '../components/gbs/common.jsx';
import { downloadProjectsCsv, useOpenProject } from '../lib/gbsApi.js';
import { GbsStatus } from '../components/gbs/ui.jsx';
import { fmtDay } from '../lib/gbsRules.js';

const STATUS = [
  ['', 'All'], ['active', 'All active (not completed)'], ['overdue', 'Overdue'], ['soon', 'Due within 14 days'],
  ['ontrack', 'On track'], ['none', 'No target date'], ['hold', 'On hold'], ['completed', 'Completed'],
];
const SORTS = [['target', 'Target date'], ['stage', 'Stage'], ['name', 'Name'], ['longest', 'Longest in stage']];
const byName = (a, b) => a.name.localeCompare(b.name);
const SORT_FN = {
  target: (a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999') || byName(a, b),
  stage: (a, b) => a.stage - b.stage || byName(a, b),
  name: byName,
  longest: (a, b) => b.daysInStage - a.daysInStage || byName(a, b),
};

function Projects({ td }) {
  const { open } = useOpenProject();
  const [f, setF] = useState({ q: '', stage: '', status: '', lead: '', sort: 'target' });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const q = f.q.trim().toLowerCase();
  const leads = [...new Map(td.projects.filter((r) => r.leadId).map((r) => [r.leadId, r.leadName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const rows = td.projects
    .filter((r) => !q || [r.name, r.jobNumber, r.client, r.location, r.leadName, r.pmName, r.smName].some((v) => String(v ?? '').toLowerCase().includes(q)))
    .filter((r) => !f.stage || r.stage === Number(f.stage))
    .filter((r) => !f.status || (f.status === 'active' ? !r.completedAt : r.status === f.status))
    .filter((r) => !f.lead || (f.lead === 'none' ? !r.leadId : r.leadId === f.lead))
    .sort(SORT_FN[f.sort]);
  const filtered = !!(q || f.stage || f.status || f.lead);

  return (
    <div className="gbs-table">
      <div className="gbs-filters" role="search" aria-label="Find projects">
        <label className="gbs-search">Search
          <input type="search" data-no-expand className="form-input" placeholder="Project, client, location or person" value={f.q} onChange={set('q')} />
        </label>
        <label>Stage
          <select className="filter-select" aria-label="Stage" value={f.stage} onChange={set('stage')}>
            <option value="">All</option>
            {td.stages.map((s) => <option key={s.no} value={s.no}>{`${s.no}. ${s.name}`}</option>)}
          </select>
        </label>
        <label>Status
          <select className="filter-select" aria-label="Status" value={f.status} onChange={set('status')}>
            {STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label>Project Lead
          <select className="filter-select" aria-label="Project Lead" value={f.lead} onChange={set('lead')}>
            <option value="">All</option>
            <option value="none">Not chosen</option>
            {leads.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label>Sort by
          <select className="filter-select" aria-label="Sort by" value={f.sort} onChange={set('sort')}>
            {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>
      <div className="gbs-count-line" aria-live="polite">{rows.length} of {td.projects.length} projects{filtered ? ' (filtered)' : ''}</div>
      {!rows.length && <p className="gbs-muted gbs-empty">{td.projects.length ? 'No project matches. Clear a filter or change the search.' : 'There are no Green Building projects yet.'}</p>}
      {rows.length > 0 && (
        <table className="data gbs-projects">
          <thead>
            <tr><th>Project</th><th>Stage</th><th>Lead</th><th>Tasks</th><th>Days in stage</th><th>Target</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="row-click" onClick={() => open(r.id)}>
                <td className="gbs-name">
                  <button type="button" className="gbs-link" onClick={(e) => { e.stopPropagation(); open(r.id); }}>{r.name}</button>
                  <div className="gbs-muted">{[r.client, r.location, r.ratingTarget].filter(Boolean).join(', ')}</div>
                </td>
                <td data-label="Stage">{r.completedAt ? 'Completed' : r.stageName}</td>
                <td data-label="Lead">{r.leadName || <span className="gbs-muted">Not chosen</span>}</td>
                <td data-label="Tasks">{r.tasksDone} of {r.tasksTotal}</td>
                <td data-label="Days in stage">{r.daysInStage}</td>
                <td data-label="Target">
                  <GbsStatus status={r.status}>{r.statusText}</GbsStatus>
                  {(r.completedAt || r.targetDate) && <div className="gbs-muted">{fmtDay(r.completedAt || r.targetDate)}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function GbsProjectsPage({ bootstrap, viewKey }) {
  return (
    <TdPage bootstrap={bootstrap} viewKey={viewKey} sub="Every Green Building project"
      actions={(td) => <button type="button" className="approve-btn" onClick={() => downloadProjectsCsv(td.projects, td.today)}>Export CSV</button>}>
      {(td) => <Projects td={td} />}
    </TdPage>
  );
}
