import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { qaqcApi, qaqcReportUrl } from '../../lib/qaqcApi.js';
import DataTable from '../DataTable.jsx';
import Panel from '../Panel.jsx';
import Modal from '../Modal.jsx';
import { ErrorLine } from './QaqcCommon.jsx';

const METRICS = [
  ['projectsAssigned', 'Projects assigned'], ['siteVisitsCompleted', 'Site visits completed'], ['reportsSubmitted', 'Inspection reports submitted'],
  ['reportsApproved', 'Reports approved'], ['reportsReturned', 'Reports returned for revision'], ['openObservations', 'Open observations'],
  ['rectificationsCompleted', 'Rectifications completed'], ['pendingFollowUps', 'Pending follow-ups'], ['manHours', 'Man-hours logged'],
];
const PROJECT_METRICS = [
  ['engineers', 'Engineers'], ['siteVisits', 'Site visits'], ['siteVisitsCompleted', 'Completed visits'], ['reportsApproved', 'Reports approved'], ['reportsReturned', 'Returned for revision'],
  ['openObservations', 'Open observations'], ['closedObservations', 'Closed observations'], ['pendingFollowUps', 'Pending follow-ups'], ['manHours', 'Man-hours'],
];

// Employee-wise and project-wise performance, comparable by any metric (doc section 7).
export function Performance({ meta }) {
  const [f, setF] = useState({ from: '', to: '', branch: '' });
  const [sort, setSort] = useState('manHours');
  const q = useQuery({ queryKey: ['qaqc', 'performance', f], queryFn: () => qaqcApi.performance(f) });
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const desc = (key) => (a, b) => (b[key] ?? 0) - (a[key] ?? 0);
  const employees = [...(q.data?.employees ?? [])].sort(desc(sort));
  const projects = [...(q.data?.projects ?? [])].sort(desc(PROJECT_METRICS.some(([k]) => k === sort) ? sort : 'manHours'));
  const branches = [...new Set(meta.engineers.map((e) => e.branch).filter(Boolean))];
  return (
    <>
      <Panel title="Team performance" sub="Employee-wise tracking. Pick a measure to rank the team and the projects against each other.">
        <div className="fu-filters">
          <input type="date" className="form-input" aria-label="From date" value={f.from} onChange={(e) => set('from', e.target.value)} style={{ maxWidth: 160 }} />
          <input type="date" className="form-input" aria-label="To date" value={f.to} onChange={(e) => set('to', e.target.value)} style={{ maxWidth: 160 }} />
          <select className="filter-select" aria-label="Branch" value={f.branch} onChange={(e) => set('branch', e.target.value)}><option value="">All branches</option>{branches.map((b) => <option key={b}>{b}</option>)}</select>
          <select className="filter-select" aria-label="Compare by" value={sort} onChange={(e) => setSort(e.target.value)}>{METRICS.map(([k, l]) => <option key={k} value={k}>Compare by: {l}</option>)}</select>
        </div>
        <ErrorLine error={q.error} />
        <div className="qaqc-scroll">
          <DataTable
            emptyText={q.isLoading ? 'Loading…' : 'No QA/QC employees found.'}
            rows={employees.map((e) => ({ ...e, key: e.employee }))}
            columns={[{ key: 'name', label: 'Employee' }, ...METRICS.map(([key, label]) => ({ key, label, render: (r) => r[key] ?? 0 }))]}
          />
        </div>
      </Panel>
      <Panel title="Project-wise performance" sub="The same measures per project.">
        <div className="qaqc-scroll">
          <DataTable
            emptyText={q.isLoading ? 'Loading…' : 'No project activity yet.'}
            rows={projects.map((p) => ({ ...p, key: p.project }))}
            columns={[{ key: 'name', label: 'Project' }, { key: 'branch', label: 'Branch' }, ...PROJECT_METRICS.map(([key, label]) => ({ key, label, render: (r) => r[key] ?? 0 }))]}
          />
        </div>
      </Panel>
    </>
  );
}

// The eight downloadable reports (doc section 10).
export function Reports({ meta }) {
  const [f, setF] = useState({ from: '', to: '', branch: '', employee: '' });
  const [view, setView] = useState(null);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
  const branches = [...new Set(meta.engineers.map((e) => e.branch).filter(Boolean))];
  return (
    <Panel title="Reports" sub="Download any report as Excel or PDF, or view it on screen. The filters below apply to every report.">
      <div className="fu-filters">
        <input type="date" className="form-input" aria-label="From date" value={f.from} onChange={(e) => set('from', e.target.value)} style={{ maxWidth: 160 }} />
        <input type="date" className="form-input" aria-label="To date" value={f.to} onChange={(e) => set('to', e.target.value)} style={{ maxWidth: 160 }} />
        <select className="filter-select" aria-label="Branch" value={f.branch} onChange={(e) => set('branch', e.target.value)}><option value="">All branches</option>{branches.map((b) => <option key={b}>{b}</option>)}</select>
        <select className="filter-select" aria-label="Employee" value={f.employee} onChange={(e) => set('employee', e.target.value)}><option value="">All employees</option>{meta.engineers.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}</select>
      </div>
      <div className="qaqc-scroll">
        <DataTable
          rows={meta.reportTypes.map((r) => ({ ...r, key: r.key }))}
          columns={[
            { key: 'label', label: 'Report' },
            {
              key: 'act', label: '',
              render: (r) => (
                <div className="qaqc-actions" style={{ margin: 0 }}>
                  <button type="button" className="approve-btn" onClick={() => setView(r)}>View</button>
                  <a className="approve-btn" href={qaqcReportUrl(r.key, 'xlsx', params)} download>Excel</a>
                  <a className="approve-btn" href={qaqcReportUrl(r.key, 'pdf', params)} download>PDF</a>
                </div>
              ),
            },
          ]}
        />
      </div>
      {view && <ReportView report={view} params={params} onClose={() => setView(null)} />}
    </Panel>
  );
}

function ReportView({ report, params, onClose }) {
  const q = useQuery({ queryKey: ['qaqc', 'report', report.key, params], queryFn: () => qaqcApi.reportJson(report.key, params) });
  return (
    <Modal title={report.label} onClose={onClose} wide>
      <ErrorLine error={q.error} />
      <p className="qaqc-muted">{q.data ? `${q.data.rows.length} rows` : 'Loading…'}</p>
      {q.data && (
        <div className="qaqc-scroll">
          <DataTable
            emptyText="No records match these filters."
            rows={q.data.rows.slice(0, 500).map((r, i) => ({ ...r, key: i }))}
            columns={q.data.columns.map((c) => ({ key: c.key, label: c.label }))}
          />
        </div>
      )}
      <div className="qaqc-actions">
        <a className="approve-btn" href={qaqcReportUrl(report.key, 'xlsx', params)} download>Excel</a>
        <a className="approve-btn" href={qaqcReportUrl(report.key, 'pdf', params)} download>PDF</a>
      </div>
    </Modal>
  );
}
