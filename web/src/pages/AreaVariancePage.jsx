import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { projectsApi } from '../lib/api.js';
import { areaApi, serviceDashboardApi } from '../lib/functionsApi.js';
import { areaVarianceText, fmtArea, hasArea } from '../lib/areaVariance.js';
import { dateInput, fmtDashDate } from '../lib/dates.js';
import { projectNo } from '../lib/projectNo.js';
import AreaVarianceLog from '../components/AreaVarianceLog.jsx';
import DataTable from '../components/DataTable.jsx';
import Panel from '../components/Panel.jsx';

const idOf = (v) => String(v?._id ?? v ?? '');
const EMPTY_REV = { name: '', date: '', reason: '', preparedBy: '', approvedBy: '', document: '' };
const REV_FIELDS = [['name', 'Revision', 'e.g. R01 - baseline'], ['date', 'Date'], ['reason', 'Reason'], ['preparedBy', 'Prepared by'], ['approvedBy', 'Approved by'], ['document', 'Supporting document']];
const AREA_FIELDS = [
  ['workOrderQuotedArea', 'Work order area (sq.ft)', 'number'],
  ['initialArea', 'Initial area (sq.ft)', 'number'],
  ['revisedArea', 'Revised area (sq.ft)', 'number'],
  ['revisedAreaLabel', 'Revision label', 'text'],
  ['areaFinal', 'Final area', 'text'],
];
const text = (v) => String(v ?? '').trim() || undefined;

function AreaForm({ projectId, dashboard, onSaved }) {
  const d = dashboard ?? {};
  const [form, setForm] = useState(() => Object.fromEntries(AREA_FIELDS.map(([key]) => [key, d[key] ?? ''])));
  const [revisions, setRevisions] = useState(() => (d.areaRevisions ?? []).map((r) => ({ ...Object.fromEntries(REV_FIELDS.map(([k]) => [k, r[k] ?? ''])), date: dateInput(r.date) })));
  const [rev, setRev] = useState(EMPTY_REV);
  const save = useMutation({ mutationFn: (body) => serviceDashboardApi.save(body), onSuccess: onSaved });

  function submit(e) {
    e.preventDefault();
    // A revision typed but not yet added is saved with the form instead of being lost.
    const all = rev.name.trim() ? [...revisions, rev] : revisions;
    save.mutate({
      project: projectId,
      service: 'QS',
      ...Object.fromEntries(AREA_FIELDS.map(([key, , type]) => [key, type === 'number' ? (form[key] === '' ? undefined : Number(form[key])) : text(form[key])])),
      areaRevisions: all.map((r) => ({ ...Object.fromEntries(REV_FIELDS.map(([k]) => [k, text(r[k])])), date: r.date || undefined })),
    });
  }

  return (
    <form onSubmit={submit}>
      <div className="field-grid">
        {AREA_FIELDS.map(([key, label, type]) => (
          <div className="form-row" key={key}>
            <label className="form-label" htmlFor={`area-${key}`}>{label}</label>
            <input id={`area-${key}`} className="form-input" type={type} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 'any' : undefined} value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
          </div>
        ))}
      </div>
      <div className="section-label">Area revisions</div>
      {revisions.map((r, i) => (
        <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13.5, marginBottom: 6 }}>
          <span style={{ flex: 1 }}>{r.name || '—'} · {r.date ? fmtDashDate(r.date) : '—'} · {r.reason || '—'}</span>
          <button type="button" className="approve-btn" onClick={() => setRevisions((x) => x.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <div className="field-grid">
        {REV_FIELDS.map(([key, label, hint]) => (
          <div className="form-row" key={key}>
            <label className="form-label" htmlFor={`area-rev-${key}`}>{label}</label>
            <input id={`area-rev-${key}`} className="form-input" type={key === 'date' ? 'date' : 'text'} placeholder={hint} value={rev[key]} onChange={(e) => setRev((r) => ({ ...r, [key]: e.target.value }))} />
          </div>
        ))}
      </div>
      <button type="button" className="approve-btn" disabled={!rev.name.trim()} onClick={() => { setRevisions((x) => [...x, rev]); setRev(EMPTY_REV); }}>+ Add revision</button>
      {save.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{save.error.message}</div>}
      <div style={{ marginTop: 14 }}>
        <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save area'}</button>
      </div>
    </form>
  );
}

// 21 Dec 2026: Admin enters project areas here; every entry shows in the log below and
// on the project page.
export default function AreaVariancePage() {
  const qc = useQueryClient();
  const [project, setProject] = useState('');
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const projectsQ = useQuery({ queryKey: ['projects', 'area-variance'], queryFn: () => projectsApi.directory({}) });
  const dashQ = useQuery({ queryKey: ['service-dashboards', 'QS'], queryFn: () => serviceDashboardApi.list({ service: 'QS' }) });
  // 22 Dec 2026: the areas QS records in its settlement register, read-only here.
  const settleQ = useQuery({ queryKey: ['area-settlements', 'area-variance'], queryFn: () => areaApi.list({}) });
  const projects = useMemo(() => [...(projectsQ.data?.items ?? [])].sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''))), [projectsQ.data]);
  const byId = useMemo(() => new Map(projects.map((p) => [idOf(p), p])), [projects]);
  const dashboards = dashQ.data?.items ?? [];
  const current = dashboards.find((d) => idOf(d.project) === project);
  const needle = search.trim().toLowerCase();
  const rows = dashboards
    .filter(hasArea)
    .map((d) => ({ ...d, key: idOf(d), pid: idOf(d.project), p: byId.get(idOf(d.project)) }))
    .filter((r) => r.p && (!needle || `${r.p.name} ${projectNo(r.p)}`.toLowerCase().includes(needle)));
  const settlements = (settleQ.data?.items ?? [])
    .map((s) => ({ ...s, key: idOf(s), p: s.project }))
    .filter((r) => r.p && (!needle || `${r.p.name} ${projectNo(r.p)}`.toLowerCase().includes(needle)));
  const pick = (id) => { setProject(id); setMessage(''); };

  return (
    <>
      <div className="page-head">
        <div className="page-title">Project Area Variance</div>
        <div className="page-sub">Enter the project area here. Each entry is kept in the area variance log.</div>
      </div>
      <Panel title="Enter project area">
        <div className="form-row">
          <label className="form-label" htmlFor="area-project">Project</label>
          <select id="area-project" className="filter-select" style={{ width: '100%' }} value={project} onChange={(e) => pick(e.target.value)}>
            <option value="">{projectsQ.isLoading ? 'Loading projects…' : 'Select project'}</option>
            {projects.map((p) => <option key={idOf(p)} value={idOf(p)}>{[projectNo(p), p.name].filter(Boolean).join(' · ')}</option>)}
          </select>
        </div>
        {(projectsQ.isError || dashQ.isError) && <div className="login-error" role="alert" style={{ display: 'block' }}>{(projectsQ.error ?? dashQ.error).message}</div>}
        {project && dashQ.isSuccess && (
          <AreaForm
            key={`${project}|${current?.updatedAt ?? ''}`}
            projectId={project}
            dashboard={current}
            onSaved={() => {
              setMessage('Area saved.');
              qc.invalidateQueries({ queryKey: ['service-dashboards'] });
              qc.invalidateQueries({ queryKey: ['project-service-dashboards', project] });
            }}
          />
        )}
        {message && <p role="status" style={{ fontSize: 13, color: 'var(--ink-muted)' }}>{message}</p>}
      </Panel>
      {current && <AreaVarianceLog dashboard={current} title={`Area variance: ${byId.get(project)?.name ?? ''}`} />}
      <Panel title="Area variance log" search={{ value: search, onChange: setSearch }}>
        <DataTable
          columns={[
            { key: 'job', label: 'Job number', render: (r) => projectNo(r.p) || '—' },
            { key: 'name', label: 'Project', render: (r) => r.p.name },
            { key: 'wo', label: 'Work order area', render: (r) => fmtArea(r.workOrderQuotedArea) },
            { key: 'initial', label: 'Initial area', render: (r) => fmtArea(r.initialArea) },
            { key: 'revised', label: 'Revised area', render: (r) => fmtArea(r.revisedArea) },
            { key: 'final', label: 'Final area', render: (r) => r.areaFinal || 'Pending' },
            { key: 'variance', label: 'Variance', render: (r) => areaVarianceText(r) },
            { key: 'updatedAt', label: 'Updated', render: (r) => fmtDashDate(r.updatedAt) },
            { key: 'open', label: '', render: (r) => <button type="button" className="approve-btn" onClick={() => { pick(r.pid); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button> },
          ]}
          rows={rows}
          emptyText={dashQ.isLoading ? 'Loading…' : needle ? 'No projects match your search.' : 'No project areas entered yet.'}
        />
      </Panel>
      <Panel title="Areas entered by QS" sub="From the QS area settlement register, by zone">
        {settleQ.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{settleQ.error.message}</div>}
        <DataTable
          columns={[
            { key: 'job', label: 'Job number', render: (r) => projectNo(r.p) || '—' },
            { key: 'name', label: 'Project', render: (r) => r.p.name },
            { key: 'zone', label: 'Zone', render: (r) => r.zone },
            { key: 'initial', label: 'Initial area', render: (r) => fmtArea(r.initial) },
            { key: 'revised', label: 'Revised area', render: (r) => fmtArea(r.revised) },
            { key: 'variance', label: 'Variance', render: (r) => areaVarianceText({ workOrderQuotedArea: r.initial, revisedArea: r.revised }) },
            { key: 'remarks', label: 'Remarks', render: (r) => r.remarks || '—' },
            { key: 'updatedAt', label: 'Updated', render: (r) => fmtDashDate(r.updatedAt) },
          ]}
          rows={settlements}
          emptyText={settleQ.isLoading ? 'Loading…' : needle ? 'No projects match your search.' : 'QS has not entered any areas yet.'}
        />
      </Panel>
    </>
  );
}
