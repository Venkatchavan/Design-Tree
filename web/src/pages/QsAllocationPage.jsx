import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { qsAllocationApi } from '../lib/qsAllocationApi.js';
import { qsWorksApi } from '../lib/qsWorksApi.js';
import { STATUS_TONE as WORKS_TONE } from '../lib/qsWorkRules.js';
import Panel from '../components/Panel.jsx';
import StatusPill from '../components/StatusPill.jsx';
import Modal from '../components/Modal.jsx';
import Tabs from '../components/Tabs.jsx';
import QsAllocateForm from '../components/qsworks/QsAllocateForm.jsx';
import QsAllocatorCard from '../components/qsworks/QsAllocatorCard.jsx';
import '../components/qsworks/QsWorks.css';

// 04 Dec 2026: Structural → QS allocation.
// Structural AD / TD / ATD / PTL / TL / Sr. TL: "Allocate to QS" (project, stage
// dropdown, QS Head, and the work QS has to do) and "Allocated projects".
// QS Head (Sumathi) and the QS team: "Allocated to QS" and "Completed", with
// accept / pick QS team / In Progress / Completed and comments.
// 22 Dec 2026: allocating now creates a QS works request (spec 5.3); older allocations work as before.
// 15 Dec 2026: the BOQ statuses the QS Head dashboard adds (Allocated reads "Yet to be assigned" there).
const STATUS_TONE = {
  Allocated: 'violet', Accepted: 'teal', 'Not Started': 'neutral', 'In Progress': 'forest', 'Submitted for Review': 'amber', 'Under Review': 'amber',
  'Revision Required': 'rust', Resubmitted: 'amber', Approved: 'forest', 'On Hold': 'neutral', Completed: 'blueprint', Cancelled: 'rust',
};
const DONE = ['Completed', 'Cancelled'];
const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const fmtAt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const pname = (a) => a.project?.name || a.project?.code || '—';
const ErrorLine = ({ error }) => (error ? <div className="login-error" role="alert" style={{ display: 'block' }}>{error.message ?? String(error)}</div> : null);
const toneOf = (a) => (a.flow === 'works' ? WORKS_TONE[a.status] : STATUS_TONE[a.status]);

function AllocateForm({ meta, preselect, onDone }) {
  return (
    <Panel title="Allocate a DT-MIS project for BOQ" sub="Pick the project, the BOQ required-by date and your instructions. The QS Head is notified.">
      <QsAllocateForm stages={meta.stages} preselect={preselect} onSent={onDone} />
    </Panel>
  );
}

function AllocationTable({ rows, onOpen, empty, works }) {
  if (!rows.length) return <p style={{ color: 'var(--ink-muted)', fontSize: 13.5 }}>{empty}</p>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="data fu-stack">
        <thead><tr><th>No.</th><th>Project</th><th>Stage</th><th>Work to be done</th><th>Allocated by</th><th>QS Head / team</th><th>Required by</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a._id} className="row-click" onClick={() => onOpen(a)}>
              <td data-label="No." style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, whiteSpace: 'nowrap' }}>{a.number}</td>
              <td data-label="Project">{pname(a)}</td>
              <td data-label="Stage">{a.stage}</td>
              <td data-label="Work to be done" style={{ maxWidth: 360 }}><div style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{a.scope}</div></td>
              <td data-label="Allocated by">{a.allocatedByName || a.allocatedBy?.name || '—'}<div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{fmt(a.createdAt)}</div></td>
              <td data-label="QS Head / team">{a.qsHeadName || '—'}{a.qsTeam?.length ? <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{a.qsTeam.map((m) => m.name).join(', ')}</div> : null}</td>
              <td data-label="Required by" style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>{fmt(a.requiredBy)}</td>
              <td data-label="Status">
                <StatusPill tone={toneOf(a)}>{a.status}</StatusPill>
                {works.has(a._id) && <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Works approved {works.get(a._id).counts.approved}/{works.get(a._id).counts.applicable}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UpdatesTable({ rows, onOpen, empty }) {
  if (!rows.length) return <p style={{ color: 'var(--ink-muted)', fontSize: 13.5 }}>{empty}</p>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="data fu-stack">
        <thead><tr><th>Date</th><th>Allocation no.</th><th>Project</th><th>Stage</th><th>Update</th><th>Status</th><th>By</th><th>Note</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r._id ?? r.at} className="row-click" onClick={() => onOpen(r.a)}>
              <td data-label="Date" style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, whiteSpace: 'nowrap' }}>{fmtAt(r.at)}</td>
              <td data-label="Allocation no." style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, whiteSpace: 'nowrap' }}>{r.a?.number}</td>
              <td data-label="Project">{pname(r.a)}</td>
              <td data-label="Stage">{r.a?.stage}</td>
              <td data-label="Update">{r.action}</td>
              <td data-label="Status">{[r.fromStatus, r.toStatus].filter(Boolean).join(' → ') || '—'}</td>
              <td data-label="By">{r.byName || '—'}</td>
              <td data-label="Note" style={{ minWidth: 200 }}>{r.note || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TeamPicker({ item, meta, onDone }) {
  const [picked, setPicked] = useState(() => new Set(item.qsTeam.map((m) => String(m._id))));
  const save = useMutation({ mutationFn: () => qsAllocationApi.setTeam(item._id, [...picked]), onSuccess: onDone });
  const toggle = (eid) => setPicked((s) => { const n = new Set(s); if (n.has(eid)) n.delete(eid); else n.add(eid); return n; });
  return (
    <div style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 10, margin: '10px 0' }}>
      <div className="form-label">QS team on this allocation</div>
      {!meta.qsTeam.length ? <p style={{ fontSize: 13 }}>No QS department members found.</p> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 4, margin: '6px 0' }}>
          {meta.qsTeam.map((m) => (
            <label key={m._id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
              <input type="checkbox" checked={picked.has(String(m._id))} onChange={() => toggle(String(m._id))} />
              {m.name}{m.designation ? <span style={{ color: 'var(--ink-muted)' }}> · {m.designation}</span> : null}
            </label>
          ))}
        </div>
      )}
      <ErrorLine error={save.error} />
      <button type="button" className="approve-btn" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save QS team'}</button>
    </div>
  );
}

function DetailDialog({ item, meta, onClose, onChanged }) {
  const [a, setA] = useState(item);
  const [note, setNote] = useState('');
  const done = (r) => { setA(r.item); setNote(''); onChanged(); };
  const status = useMutation({ mutationFn: (s) => qsAllocationApi.setStatus(a._id, { status: s, ...(note.trim() ? { note: note.trim() } : {}) }), onSuccess: done });
  const comment = useMutation({ mutationFn: () => qsAllocationApi.note(a._id, note.trim()), onSuccess: done });
  const cancel = useMutation({ mutationFn: () => qsAllocationApi.cancel(a._id, note.trim()), onSuccess: done });
  const busy = status.isPending || comment.isPending || cancel.isPending;
  const next = a.status === 'Accepted' ? 'In Progress' : a.status === 'In Progress' ? 'Completed' : null;
  return (
    <Modal title={`${a.number} · ${pname(a)}`} onClose={onClose} wide>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <StatusPill tone={STATUS_TONE[a.status]}>{a.status}</StatusPill>
        <StatusPill tone="neutral">{a.stage}</StatusPill>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, fontSize: 13, margin: 0 }}>
        {[['Project', pname(a)], ['Stage', a.stage], ['Allocated by', `${a.allocatedByName || a.allocatedBy?.name || '—'}${a.allocatedByDesignation ? ` · ${a.allocatedByDesignation}` : ''}`],
          ['Allocated on', fmtAt(a.createdAt)], ['QS Head', a.qsHeadName || '—'], ['QS team', a.qsTeam?.map((m) => m.name).join(', ') || '—'],
          ['Required by', fmt(a.requiredBy)], ['Completed', fmtAt(a.completedAt)]]
          .map(([k, v]) => <div key={k}><dt className="form-label">{k}</dt><dd style={{ margin: 0 }}>{v}</dd></div>)}
      </dl>
      <h4 style={{ margin: '12px 0 4px' }}>Work to be done</h4>
      <p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, marginTop: 0 }}>{a.scope}</p>
      {a.can?.team && <TeamPicker key={a.qsTeam.map((m) => m._id).join()} item={a} meta={meta} onDone={done} />}
      <div className="form-row">
        <label className="form-label" htmlFor="qsa-note">Note / comment{a.can?.cancel ? ' (a reason is required to cancel)' : ''}</label>
        <textarea id="qsa-note" className="form-input" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <ErrorLine error={status.error || comment.error || cancel.error} />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '6px 0 10px' }}>
        {a.can?.accept && <button type="button" className="btn-primary" disabled={busy} onClick={() => status.mutate('Accepted')}>Accept</button>}
        {a.can?.progress && next && <button type="button" className="btn-primary" disabled={busy} onClick={() => status.mutate(next)}>Mark {next}</button>}
        <button type="button" className="approve-btn" disabled={busy || !note.trim()} onClick={() => comment.mutate()}>Add comment</button>
        {a.can?.cancel && <button type="button" className="approve-btn" disabled={busy || !note.trim()} onClick={() => cancel.mutate()}>Cancel allocation</button>}
      </div>
      <History log={a.log} />
    </Modal>
  );
}

function History({ log }) {
  return (
    <>
      <h4 style={{ margin: '12px 0 6px' }}>History</h4>
      <div style={{ overflowX: 'auto' }}>
        <table className="data fu-stack">
          <thead><tr><th>Date &amp; time</th><th>By</th><th>Action</th><th>Note</th></tr></thead>
          <tbody>
            {[...(log ?? [])].reverse().map((h) => (
              <tr key={h._id}>
                <td data-label="Date & time" style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>{fmtAt(h.at)}</td>
                <td data-label="By">{h.byName || '—'}</td>
                <td data-label="Action">{h.action}</td>
                <td data-label="Note" style={{ whiteSpace: 'pre-wrap' }}>{h.note || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// A works request is run from the QS dashboards, so none of the old buttons apply here.
function WorksDialog({ a, row, queries, userId, dashboard, onClose }) {
  const navigate = useNavigate();
  return (
    <Modal title={`${a.number} · ${pname(a)}`} onClose={onClose} wide>
      {row
        ? <QsAllocatorCard row={row} allocation={a} queries={queries} userId={userId} />
        : <div style={{ marginBottom: 8 }}><StatusPill tone={toneOf(a)}>{a.status}</StatusPill></div>}
      <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
        Allocated by {a.allocatedByName || a.allocatedBy?.name || '—'} on {fmt(a.createdAt ?? a.allocatedOn)}{a.qsHeadName ? ` · QS Head ${a.qsHeadName}` : ''}
      </p>
      <h4 style={{ margin: '12px 0 4px' }}>Work to be done</h4>
      <p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, marginTop: 0 }}>{a.scope}</p>
      {dashboard && <button type="button" className="btn-primary" onClick={() => navigate(dashboard.to)}>{dashboard.label}</button>}
      <History log={a.log} />
    </Modal>
  );
}

export default function QsAllocationPage({ bootstrap }) {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const metaQ = useQuery({ queryKey: ['qs-allocation-meta'], queryFn: qsAllocationApi.meta });
  const listQ = useQuery({ queryKey: ['qs-allocations'], queryFn: qsAllocationApi.list, refetchInterval: 60000 });
  const [tab, setTab] = useState(null);
  const [openItem, setOpenItem] = useState(null);
  const [search, setSearch] = useState('');
  const [fStage, setFStage] = useState('');
  const [fStatus, setFStatus] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['qs-allocations'] });
  const meta = metaQ.data;

  // Progress, queries and hand-back of works requests; engineers get these on My QS Works.
  const hasWorks = !!listQ.data?.items?.some((a) => a.flow === 'works');
  const worksMetaQ = useQuery({ queryKey: ['qs-works', 'meta'], queryFn: qsWorksApi.meta, enabled: hasWorks && !!meta && !meta.logOnly });
  const worksMeta = worksMetaQ.data;
  const screens = hasWorks && !!worksMeta && worksMeta.level !== 'engineer';
  const worksQ = useQuery({ queryKey: ['qs-works', 'overview', {}], queryFn: () => qsWorksApi.overview(), enabled: screens });
  const coordQ = useQuery({ queryKey: ['qs-works', 'coordination', {}], queryFn: () => qsWorksApi.coordination(), enabled: screens });

  if (metaQ.isLoading) return <p role="status">Loading…</p>;
  if (metaQ.isError) return <ErrorLine error={metaQ.error} />;

  const all = listQ.data?.items ?? [];
  const needle = search.trim().toLowerCase();
  const filtered = all.filter((a) => (!fStage || a.stage === fStage) && (!fStatus || a.status === fStatus)
    && (!needle || [a.number, pname(a), a.scope, a.allocatedByName, a.qsHeadName].some((v) => String(v ?? '').toLowerCase().includes(needle))));

  const updates = all.flatMap((a) => (a.log ?? []).filter((l) => String(l.by?._id ?? l.by) !== String(a.allocatedBy?._id ?? a.allocatedBy)).map((l) => ({ ...l, a }))).sort((x, y) => String(y.at ?? '').localeCompare(String(x.at ?? '')));

  const tabs = [];
  if (meta.canAllocate) tabs.push(['allocate', 'Allocate to QS'], ['allocated', 'Allocated projects']);
  if (meta.canAllocate) tabs.push(['updates', 'Updates from QS']);
  if (meta.isQsMember) tabs.push(['inbox', 'Allocated to QS'], ['completed', 'Completed']);
  if (meta.logOnly) tabs.push(['allocated', 'Allocated projects'], ['updates', 'Updates from QS']);
  if (!tabs.length) tabs.push(['allocated', 'Allocated projects']);
  const active = tab ?? (meta.isQsMember && !meta.canAllocate ? 'inbox' : tabs[0][0]);
  const views = {
    allocated: ['Allocated projects', 'Projects allocated to QS, with the stage and the work to be done', filtered],
    inbox: ['Allocated to QS', 'Open allocations from Structural', filtered.filter((a) => !DONE.includes(a.status))],
    completed: ['Completed', 'Completed and cancelled allocations', filtered.filter((a) => DONE.includes(a.status))],
  };
  const listView = views[active];

  const works = new Map((worksQ.data?.items ?? []).map((r) => [r._id, r]));
  const queries = coordQ.data?.queries ?? [];
  const cards = active === 'allocated' ? filtered.filter((a) => works.has(a._id)) : [];
  const tableRows = listView ? listView[2].filter((a) => !cards.includes(a)) : [];
  const dashboard = (a) => {
    if (bootstrap?.nav?.some((n) => n.view === 'qs-head-dashboard')) return { to: `/qs/head?request=${a._id}`, label: 'Open in QS Head Dashboard' };
    return meta.isQsMember ? { to: '/qs/my-works', label: 'Open My QS Works' } : null;
  };
  const opened = openItem && (openItem.flow === 'works' || meta.logOnly) ? all.find((a) => a._id === openItem._id) ?? openItem : null;

  return (
    <>
      <div className="page-head">
        <div className="page-title">{bootstrap?.nav?.find((n) => n.view === 'qs-allocation')?.label ?? 'QS Allocation'}</div>
        <div className="page-sub">
          {meta.canAllocate
            ? 'Allocate DT-MIS projects to the QS team for BOQ. QS can work on a project only after it is allocated here.'
            : meta.logOnly ? 'Log of the QS allocations on the projects nominated under you.'
            : 'Projects Structural has allocated to QS, with the stage and the work to be done.'}
        </div>
      </div>
      <ErrorLine error={listQ.error || worksMetaQ.error || worksQ.error || coordQ.error} />
      <Tabs tabs={tabs.map(([key, label]) => ({ key, label }))} active={active} onChange={setTab} />
      {active === 'allocate' && <AllocateForm meta={meta} preselect={searchParams.get('project') ?? ''} onDone={(item) => { refresh(); setTab('allocated'); setOpenItem(item); }} />}
      {active === 'updates' && (
        <Panel title="Updates from QS" sub="QS log entries that were not added by the allocator">
          <UpdatesTable rows={updates} onOpen={setOpenItem} empty={listQ.isLoading ? 'Loading…' : 'No updates here.'} />
        </Panel>
      )}
      {listView && (
        <Panel title={listView[0]} sub={`${listView[1]} · ${listView[2].length} of ${all.length}`}>
          <div className="fu-filters">
            <input className="form-input" aria-label="Search allocations" placeholder="Search number, project, work, people" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="filter-select" aria-label="Stage" value={fStage} onChange={(e) => setFStage(e.target.value)}>
              <option value="">All stages</option>
              {meta.stages.map((s) => <option key={s}>{s}</option>)}
            </select>
            <select className="filter-select" aria-label="Status" value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
              <option value="">All statuses</option>
              {meta.statuses.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          {cards.map((a) => (
            <QsAllocatorCard key={a._id} row={works.get(a._id)} allocation={a} queries={queries} userId={worksMeta?._id}>
              <button type="button" className="qsw-link" onClick={() => setOpenItem(a)}>Details and history</button>
            </QsAllocatorCard>
          ))}
          {(tableRows.length > 0 || !cards.length) && (
            <AllocationTable rows={tableRows} onOpen={setOpenItem} works={works} empty={listQ.isLoading ? 'Loading…' : 'No allocations here.'} />
          )}
        </Panel>
      )}
      {openItem && !opened && <DetailDialog key={openItem._id} item={openItem} meta={meta} onClose={() => setOpenItem(null)} onChanged={refresh} />}
      {opened && <WorksDialog a={opened} row={works.get(opened._id)} queries={queries} userId={worksMeta?._id} dashboard={dashboard(opened)} onClose={() => setOpenItem(null)} />}
    </>
  );
}
