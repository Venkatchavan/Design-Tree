import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { peerReviewCommentsApi } from '../lib/peerReviewCommentsApi.js';
import { day as dayOf, today as todayIst } from '../lib/stageTimeline.js';
import Panel from './Panel.jsx';
import KpiDropGrid from './KpiDropGrid.jsx';
import StatusPill from './StatusPill.jsx';
import Tabs from './Tabs.jsx';

// 09 Dec 2026: Peer Review Comments & Follow-up. The peer reviewers are outside
// DT-MIS, so the SPOC enters their comments (drawings, DBR, soil report) and
// assigns each to the PTL / TL / Sr TL / ATD of the service. The assignees answer
// with a status and a note. What each login may create or answer comes from the API.
//   projectId  - one project (project page); omitted: every project the login can see
//   service    - a service label such as 'Structural'; locks the service filter and form
const TABS = [{ key: 'drawings', label: 'Drawings' }, { key: 'dbr-soil', label: 'DBR & Soil Report' }];
const ITEM_TYPES = { drawings: ['Drawing'], 'dbr-soil': ['DBR', 'Soil Report'] };
const ROLES = ['PTL', 'TL', 'Sr TL', 'ATD'];
const STATUSES = ['New', 'Pending with Team', 'In Progress', 'Addressed by Team', 'Resubmitted to Peer Reviewer', 'Further Revision Required', 'Closed'];
const TEAM_STATUSES = ['Pending with Team', 'In Progress', 'Addressed by Team'];
const TONE = {
  New: 'violet', 'Pending with Team': 'amber', 'In Progress': 'blueprint', 'Addressed by Team': 'teal',
  'Resubmitted to Peer Reviewer': 'blueprint', 'Further Revision Required': 'rust', Closed: 'forest',
};
const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
const fmtAt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const mono = { fontFamily: 'var(--font-mono)', fontSize: 12.5 };
const personName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ') || '—';
const ErrorLine = ({ error }) => (error ? <div className="login-error" role="alert" style={{ display: 'block' }}>{error.message ?? String(error)}</div> : null);

function EntryForm({ tab, projectId, service, data, onDone }) {
  const queryClient = useQueryClient();
  const types = ITEM_TYPES[tab];
  const [form, setForm] = useState({
    itemType: types[0], project: projectId ?? '', service: service ?? '', ref: '', title: '', rev: '', reviewerName: '',
    commentDate: todayIst(), assignedRole: '', assignedTo: [], target: '', comment: '',
  });
  const [err, setErr] = useState('');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const projects = data?.projects ?? [];
  const project = projects.find((p) => String(p._id) === form.project);
  const serviceOptions = [...new Set([...(service ? [service] : []), ...(project?.services ?? [])])];
  const peopleQ = useQuery({
    queryKey: ['peer-review-assignees', form.project, form.service],
    queryFn: () => peerReviewCommentsApi.assignees({ project: form.project, service: form.service }),
    enabled: !!form.project && !!form.service,
  });
  const people = (peopleQ.data?.items ?? []).filter((p) => !form.assignedRole || p.role === form.assignedRole);
  const save = useMutation({
    mutationFn: () => peerReviewCommentsApi.create({
      project: form.project, service: form.service, itemType: form.itemType, ref: form.ref.trim(),
      title: form.title.trim() || undefined, rev: form.rev.trim() || undefined, reviewerName: form.reviewerName.trim() || undefined,
      commentDate: form.commentDate || undefined, comment: form.comment.trim(), assignedRole: form.assignedRole || undefined,
      assignedTo: form.assignedTo, target: form.target,
    }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['peer-review-comments'] }); onDone(); },
    onError: (e) => setErr(e.message),
  });
  const submit = (e) => {
    e.preventDefault();
    const missing = [['project', 'Project name'], ['service', 'Service / discipline'], ['ref', 'Drawing number / document reference'], ['target', 'Target completion'], ['comment', 'Peer review comment']]
      .filter(([k]) => !String(form[k] ?? '').trim()).map(([, l]) => l);
    if (missing.length) return setErr(`Fill in: ${missing.join(', ')}.`);
    setErr('');
    return save.mutate();
  };
  const toggle = (id) => set('assignedTo', form.assignedTo.includes(id) ? form.assignedTo.filter((x) => x !== id) : [...form.assignedTo, id]);
  return (
    <form onSubmit={submit} noValidate style={{ borderBottom: '1px solid var(--line, #e5e7eb)', paddingBottom: 14, marginBottom: 14 }}>
      <div className="field-grid">
        <div className="form-row">
          <label className="form-label" htmlFor="prc-type">Item type *</label>
          <select id="prc-type" className="filter-select" style={{ width: '100%' }} value={form.itemType} onChange={(e) => set('itemType', e.target.value)}>
            {types.map((t) => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="prc-project">Project name *</label>
          <select id="prc-project" className="filter-select" style={{ width: '100%' }} value={form.project} disabled={!!projectId}
            onChange={(e) => setForm((f) => ({ ...f, project: e.target.value, service: service ?? '', assignedTo: [] }))}>
            <option value="">Select project</option>
            {projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="prc-service">Service / discipline *</label>
          <select id="prc-service" className="filter-select" style={{ width: '100%' }} value={form.service} disabled={!!service}
            onChange={(e) => setForm((f) => ({ ...f, service: e.target.value, assignedTo: [] }))}>
            <option value="">Select service</option>
            {serviceOptions.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="prc-ref">Drawing number / document reference *</label>
          <input id="prc-ref" className="form-input" maxLength={200} value={form.ref} onChange={(e) => set('ref', e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="prc-title">Title</label>
          <input id="prc-title" className="form-input" maxLength={300} value={form.title} onChange={(e) => set('title', e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="prc-rev">Revision</label>
          <input id="prc-rev" className="form-input" maxLength={40} value={form.rev} onChange={(e) => set('rev', e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="prc-reviewer">Peer reviewer name</label>
          <input id="prc-reviewer" className="form-input" maxLength={200} value={form.reviewerName} onChange={(e) => set('reviewerName', e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="prc-date">Date of comment</label>
          <input id="prc-date" type="date" className="form-input" value={form.commentDate} onChange={(e) => set('commentDate', e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="prc-role">Assigned to (role)</label>
          <select id="prc-role" className="filter-select" style={{ width: '100%' }} value={form.assignedRole} onChange={(e) => setForm((f) => ({ ...f, assignedRole: e.target.value, assignedTo: [] }))}>
            <option value="">Any role</option>
            {ROLES.map((r) => <option key={r}>{r}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="prc-target">Target completion *</label>
          <input id="prc-target" type="date" className="form-input" value={form.target} onChange={(e) => set('target', e.target.value)} />
        </div>
        <div className="form-row" style={{ gridColumn: '1 / -1' }}>
          <span className="form-label">Assigned to (people)</span>
          {!form.project || !form.service ? (
            <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '4px 0' }}>Select the project and service to list the team leads.</p>
          ) : peopleQ.isLoading ? <p style={{ fontSize: 13, margin: '4px 0' }}>Loading…</p> : !people.length ? (
            <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '4px 0' }}>No {form.assignedRole || 'team lead'} is mapped to this service yet.</p>
          ) : (
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 4 }}>
              {people.map((p) => (
                <label key={p.employee} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                  <input type="checkbox" checked={form.assignedTo.includes(p.employee)} onChange={() => toggle(p.employee)} />
                  {p.name} <StatusPill tone="violet">{p.role}</StatusPill>
                </label>
              ))}
            </div>
          )}
        </div>
        <div className="form-row" style={{ gridColumn: '1 / -1' }}>
          <label className="form-label" htmlFor="prc-comment">Peer review comment / observation *</label>
          <textarea id="prc-comment" className="form-input" rows={3} maxLength={5000} value={form.comment} onChange={(e) => set('comment', e.target.value)} />
        </div>
      </div>
      {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
      <button type="submit" className="btn-primary" disabled={save.isPending} style={{ marginTop: 8 }}>{save.isPending ? 'Saving…' : 'Save comment'}</button>
    </form>
  );
}

// Status control for one row: assignees / leads answer with a note; the SPOC sets any status.
function RowActions({ c, canCreate }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('');
  const [note, setNote] = useState('');
  const done = () => { setStatus(''); setNote(''); queryClient.invalidateQueries({ queryKey: ['peer-review-comments'] }); };
  const respond = useMutation({ mutationFn: () => peerReviewCommentsApi.respond(c._id, { status, note: note.trim() || undefined }), onSuccess: done });
  const update = useMutation({ mutationFn: () => peerReviewCommentsApi.update(c._id, { status, note: note.trim() || undefined }), onSuccess: done });
  const spoc = canCreate;
  if (!spoc && !c.canRespond) return null;
  const mutation = spoc ? update : respond;
  const options = spoc ? STATUSES : TEAM_STATUSES;
  if (!spoc && c.status === 'Closed') return null;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (status) mutation.mutate(); }} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 6 }}>
      <select className="filter-select" aria-label="Set status" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">{spoc ? 'Set status…' : 'Respond…'}</option>
        {options.filter((s) => s !== c.status).map((s) => <option key={s}>{s}</option>)}
      </select>
      <input className="form-input" aria-label="Note" placeholder="Note (optional)" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} style={{ minWidth: 110, flex: 1 }} />
      <button type="submit" className="approve-btn" disabled={!status || mutation.isPending}>{mutation.isPending ? 'Saving…' : 'Save'}</button>
      <ErrorLine error={mutation.error} />
    </form>
  );
}

export default function PeerReviewComments({ projectId, service }) {
  const [tab, setTab] = useState('drawings');
  const [showForm, setShowForm] = useState(false);
  const [fProject, setFProject] = useState('');
  const [fService, setFService] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [fAssignee, setFAssignee] = useState('');
  const q = useQuery({
    queryKey: ['peer-review-comments', projectId ?? 'all', service ?? ''],
    queryFn: () => peerReviewCommentsApi.list({ project: projectId, service }),
    refetchInterval: 60000,
    refetchOnWindowFocus: true,
  });
  const canCreate = !!q.data?.canCreate;
  const today = todayIst();
  const inTab = useMemo(() => (q.data?.items ?? []).filter((c) => c.tab === tab), [q.data, tab]);
  const count = (s) => inTab.filter((c) => c.status === s).length;
  const overdueRows = inTab.filter((c) => c.status !== 'Closed' && dayOf(c.target) < today);
  const overdue = overdueRows.length;
  const card = (label, value, accent, list) => ({
    key: label, label, value, accent, empty: 'No comments',
    rows: list.map((c) => ({
      key: c._id, pid: c.project?._id ?? '', project: c.project?._id ? c.project : undefined,
      what: [c.ref, c.title, c.status].filter(Boolean).join(' · ') || 'Comment',
    })),
  });
  const statusCard = (label, status, accent) => card(label, count(status), accent, inTab.filter((c) => c.status === status));
  const projects = useMemo(() => [...new Map(inTab.map((c) => [String(c.project?._id ?? c.project), c.project?.name || c.project?.code || '—'])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [inTab]);
  const services = useMemo(() => [...new Set(inTab.map((c) => c.service))].sort(), [inTab]);
  const assignees = useMemo(() => [...new Map(inTab.flatMap((c) => (c.assignedTo ?? []).map((e) => [String(e._id), personName(e)]))).entries()].sort((a, b) => a[1].localeCompare(b[1])), [inTab]);
  const shown = inTab.filter((c) => (!fProject || String(c.project?._id ?? c.project) === fProject)
    && (!fService || c.service === fService)
    && (!fStatus || c.status === fStatus)
    && (!fAssignee || (c.assignedTo ?? []).some((e) => String(e._id) === fAssignee)));

  return (
    <div>
      <Panel
        title="Peer Review Comments & Follow-up"
        sub="Internal tracker for SPOCs and project teams. Peer Reviewers have no DT-MIS access."
        actions={canCreate && (
          <button type="button" className="btn-primary" onClick={() => setShowForm((v) => !v)}>
            {showForm ? 'Hide comment form' : '+ Enter new comment'}
          </button>
        )}
      >
        <ErrorLine error={q.error} />
        <Tabs tabs={TABS} active={tab} onChange={(k) => { setTab(k); setShowForm(false); }} />
        {canCreate && showForm && <EntryForm key={tab} tab={tab} projectId={projectId} service={service} data={q.data} onDone={() => setShowForm(false)} />}
        <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', margin: '14px 0' }}>
          <KpiDropGrid inline cards={[
            card('Total comments', inTab.length, undefined, inTab),
            statusCard('New', 'New', 'blueprint'),
            statusCard('Pending with Team', 'Pending with Team', 'amber'),
            statusCard('In progress', 'In Progress', 'blueprint'),
            statusCard('Addressed by team', 'Addressed by Team', 'forest'),
            statusCard('Resubmitted', 'Resubmitted to Peer Reviewer', 'blueprint'),
            statusCard('Further revision', 'Further Revision Required', 'rust'),
            statusCard('Closed', 'Closed', 'forest'),
            card('Overdue', overdue, 'rust', overdueRows),
          ]} />
        </div>
        <div className="fu-filters">
          {!projectId && (
            <select className="filter-select" aria-label="Project" value={fProject} onChange={(e) => setFProject(e.target.value)}>
              <option value="">All projects</option>
              {projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          )}
          {!service && (
            <select className="filter-select" aria-label="Service" value={fService} onChange={(e) => setFService(e.target.value)}>
              <option value="">All services</option>
              {services.map((s) => <option key={s}>{s}</option>)}
            </select>
          )}
          <select className="filter-select" aria-label="Status" value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className="filter-select" aria-label="Assignee" value={fAssignee} onChange={(e) => setFAssignee(e.target.value)}>
            <option value="">All assignees</option>
            {assignees.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        {!shown.length ? (
          <p style={{ color: 'var(--ink-muted)', fontSize: 13.5 }}>
            {q.isLoading ? 'Loading…' : inTab.length ? 'No comments match the filters.' : 'No peer review comments yet.'}
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead>
                <tr><th>Type</th><th>Ref</th><th>Rev</th><th>Project</th><th>Service</th><th>Peer reviewer</th><th>Comment</th><th>Assigned to</th><th>Target</th><th>Status</th></tr>
              </thead>
              <tbody>
                {shown.map((c) => {
                  const late = c.status !== 'Closed' && dayOf(c.target) < today;
                  return (
                    <tr key={c._id} className={late ? 'fu-row-overdue' : undefined}>
                      <td data-label="Type">{c.itemType}</td>
                      <td data-label="Ref">{c.ref}{c.title && <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{c.title}</div>}</td>
                      <td data-label="Rev">{c.rev || '—'}</td>
                      <td data-label="Project">{c.project?.name || c.project?.code || '—'}</td>
                      <td data-label="Service">{c.service}</td>
                      <td data-label="Peer reviewer">{c.reviewerName || '—'}{c.commentDate && <div style={{ ...mono, fontSize: 11.5 }}>{fmt(c.commentDate)}</div>}</td>
                      <td data-label="Comment" style={{ whiteSpace: 'pre-wrap', minWidth: 180 }}>{c.comment}</td>
                      <td data-label="Assigned to">
                        {(c.assignedTo ?? []).length ? c.assignedTo.map((e) => personName(e)).join(', ') : '—'}
                        {c.assignedRole && <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{c.assignedRole}</div>}
                      </td>
                      <td data-label="Target"><span style={mono}>{fmt(c.target)}</span>{late && <div><StatusPill tone="rust">Overdue</StatusPill></div>}</td>
                      <td data-label="Status" style={{ minWidth: 200 }}>
                        <StatusPill tone={TONE[c.status]}>{c.status}</StatusPill>
                        {(c.responses ?? []).length > 0 && (
                          <details style={{ marginTop: 4, fontSize: 12.5 }}>
                            <summary style={{ cursor: 'pointer' }}>History ({c.responses.length})</summary>
                            <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
                              {[...c.responses].reverse().map((r, i) => (
                                <li key={i}>{r.status}{r.note ? ` — ${r.note}` : ''} · {r.byName || '—'} · {fmtAt(r.at)}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                        <RowActions c={c} canCreate={canCreate} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
