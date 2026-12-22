import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { qsHeadApi } from '../../lib/qsHeadApi.js';
import Modal from '../Modal.jsx';
import StatusPill from '../StatusPill.jsx';
import Tabs from '../Tabs.jsx';
import QsBoqPanel from './QsBoqPanel.jsx';
import { BUCKET_TONE, PRIORITY_TONE, STATUS_TONE, dayValue, fmt, fmtAt, statusLabel } from './qsUtil.js';
import ErrorLine from './ErrorLine.jsx';

const today = () => new Date().toISOString().slice(0, 10);

function Overview({ d, meta, onChanged }) {
  const a = d.item;
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: ({ kind }) => (kind === 'hold' ? qsHeadApi.hold(a._id, reason.trim()) : kind === 'resume' ? qsHeadApi.resume(a._id) : qsHeadApi.complete(a._id)),
    onSuccess: () => { setReason(''); onChanged(); },
  });
  return (
    <div>
      <dl className="qsh-grid">
        {[['Project', a.project.name], ['Work order no.', a.workOrderNo || '-'], ['Branch', a.branch || '-'], ['Structural design stage', a.stage],
          ['QS Team Lead', a.teamLead?.name || 'Not assigned'], ['QS Engineers', a.engineers.map((e) => e.name).join(', ') || 'Not assigned'],
          ['Target submission date', fmt(a.targetSubmissionDate)], ['Priority', a.priority], ['Allocated by', `${a.allocatedByName || '-'} (${fmt(a.allocatedAt)})`],
          ['BOQ completion', `${a.completion.pct}% (${a.completion.done} of ${a.completion.total} activities)`], ['Revisions', a.revisions], ['Latest BOQ', a.latestBoq ? `v${a.latestBoq.version} · ${a.latestBoq.status}` : 'None']]
          .map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <div className="form-label">Scope of work</div>
      <p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, marginTop: 2 }}>{a.scope}</p>
      {a.remarks && <><div className="form-label">Allocation remarks</div><p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, marginTop: 2 }}>{a.remarks}</p></>}
      {a.holdReason && <p style={{ fontSize: 13.5 }}><b>On hold:</b> {a.holdReason}</p>}
      {(a.can.hold || a.can.resume || a.can.complete) && (
        <div className="qsh-box">
          {a.can.hold && <input className="form-input" aria-label="Reason for hold" placeholder="Reason (required to put on hold)" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />}
          <ErrorLine error={act.error} />
          <div className="qsh-row">
            {a.can.hold && <button type="button" className="approve-btn" disabled={act.isPending || !reason.trim()} onClick={() => act.mutate({ kind: 'hold' })}>Put on hold</button>}
            {a.can.resume && <button type="button" className="approve-btn" disabled={act.isPending} onClick={() => act.mutate({ kind: 'resume' })}>Resume</button>}
            {a.can.complete && <button type="button" className="btn-primary" disabled={act.isPending} onClick={() => act.mutate({ kind: 'complete' })}>Mark project completed</button>}
          </div>
        </div>
      )}
      {meta.level === 'head' && <p className="qsh-muted">Engineers prepare the BOQ, the Team Lead reviews it, and you give the final approval from the BOQ tab.</p>}
    </div>
  );
}

function AllocationForm({ d, meta, onChanged }) {
  const a = d.item;
  const [form, setForm] = useState(() => ({
    qsTeamLead: a.teamLead?._id ?? '', engineers: a.engineers.map((e) => String(e._id)), workOrderNo: a.workOrderNo ?? '',
    priority: a.priority ?? 'Medium', targetSubmissionDate: dayValue(a.targetSubmissionDate), remarks: a.remarks ?? '',
  }));
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggle = (eid) => setForm((f) => ({ ...f, engineers: f.engineers.includes(eid) ? f.engineers.filter((x) => x !== eid) : [...f.engineers, eid] }));
  const [err, setErr] = useState('');
  const save = useMutation({ mutationFn: () => qsHeadApi.assign(a._id, { ...form, workOrderNo: form.workOrderNo || undefined, remarks: form.remarks || undefined }), onSuccess: () => { setErr(''); onChanged(); } });
  const submit = (e) => {
    e.preventDefault();
    if (!form.qsTeamLead) return setErr('Select the QS Team Lead.');
    if (!form.engineers.length) return setErr('Assign at least one QS Engineer.');
    if (!form.targetSubmissionDate) return setErr('Set the target submission date.');
    setErr('');
    return save.mutate();
  };
  return (
    <form onSubmit={submit} noValidate>
      <p className="qsh-muted" style={{ marginTop: 0 }}>{a.project.name} · {a.stage} · {a.teamLead ? 'Reassign the team, priority or target date.' : 'Allocate this project to a QS Team Lead and the QS Engineers.'}</p>
      <div className="field-grid">
        <div className="form-row">
          <label className="form-label" htmlFor="qsh-tl">QS Team Lead *</label>
          <select id="qsh-tl" className="filter-select" style={{ width: '100%' }} value={form.qsTeamLead} onChange={(e) => set('qsTeamLead', e.target.value)}>
            <option value="">Select QS Team Lead</option>
            {meta.teamLeads.map((p) => <option key={p._id} value={p._id}>{p.name}{p.designation ? ` · ${p.designation}` : ''}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="qsh-wo">Work order number</label>
          <input id="qsh-wo" className="form-input" maxLength={80} value={form.workOrderNo} placeholder={a.project.jobNumber || a.project.code || ''} onChange={(e) => set('workOrderNo', e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="qsh-prio">Priority *</label>
          <select id="qsh-prio" className="filter-select" style={{ width: '100%' }} value={form.priority} onChange={(e) => set('priority', e.target.value)}>{meta.priorities.map((p) => <option key={p}>{p}</option>)}</select>
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="qsh-target">Target submission date *</label>
          <input id="qsh-target" type="date" className="form-input" value={form.targetSubmissionDate} onChange={(e) => set('targetSubmissionDate', e.target.value)} />
        </div>
      </div>
      <div className="form-label">QS Engineers *</div>
      <div className="qsh-pick">
        {meta.engineers.filter((p) => p._id !== form.qsTeamLead).map((p) => (
          <label key={p._id}><input type="checkbox" checked={form.engineers.includes(String(p._id))} onChange={() => toggle(String(p._id))} />{p.name}{p.designation ? <span className="qsh-muted"> · {p.designation}</span> : null}</label>
        ))}
      </div>
      <div className="form-row">
        <label className="form-label" htmlFor="qsh-rem">Remarks</label>
        <textarea id="qsh-rem" className="form-input" rows={3} maxLength={2000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} />
      </div>
      {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
      <ErrorLine error={save.error} />
      <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : a.teamLead ? 'Save reassignment' : 'Allocate'}</button>
    </form>
  );
}

function Activities({ d, onChanged }) {
  const a = d.item;
  const set = useMutation({ mutationFn: ({ key, body }) => qsHeadApi.setActivity(a._id, key, body), onSuccess: onChanged });
  return (
    <div>
      <ErrorLine error={set.error} />
      <div className="qsh-scroll">
        <table className="data fu-stack">
          <thead><tr><th>Activity</th><th>Status</th><th>Quantity</th><th>Unit</th><th>Remarks</th><th>Updated</th></tr></thead>
          <tbody>
            {d.activities.flatMap((x, i) => [
              ...(i === 0 || d.activities[i - 1].group !== x.group ? [<tr key={`g-${x.group}`}><td colSpan={6} style={{ fontWeight: 700, background: 'var(--control-bg-hover)' }}>{x.group}</td></tr>] : []),
              <ActivityRow key={x.key} x={x} can={a.can.activity} busy={set.isPending} onSave={(body) => set.mutate({ key: x.key, body })} />,
            ])}
          </tbody>
        </table>
      </div>
    </div>
  );
}
function ActivityRow({ x, can, busy, onSave }) {
  const [v, setV] = useState({ status: x.status, quantity: x.quantity ?? '', unit: x.unit ?? '', remarks: x.remarks ?? '' });
  const dirty = v.status !== x.status || String(v.quantity) !== String(x.quantity ?? '') || v.unit !== (x.unit ?? '') || v.remarks !== (x.remarks ?? '');
  const statuses = ['Not Started', 'In Progress', 'Completed', 'Not Applicable'];
  return (
    <tr>
      <td data-label="Activity">{x.label}</td>
      <td data-label="Status">{can ? <select className="filter-select" aria-label={`${x.label} status`} value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>{statuses.map((s) => <option key={s}>{s}</option>)}</select> : x.status}</td>
      <td data-label="Quantity">{can ? <input className="form-input" type="number" min="0" step="any" aria-label={`${x.label} quantity`} style={{ minWidth: 80 }} value={v.quantity} onChange={(e) => setV({ ...v, quantity: e.target.value })} /> : (x.quantity ?? '-')}</td>
      <td data-label="Unit">{can ? <input className="form-input" maxLength={20} aria-label={`${x.label} unit`} style={{ minWidth: 60 }} value={v.unit} onChange={(e) => setV({ ...v, unit: e.target.value })} /> : x.unit}</td>
      <td data-label="Remarks">{can ? <input className="form-input" maxLength={1000} aria-label={`${x.label} remarks`} value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} /> : (x.remarks || '-')}</td>
      <td data-label="Updated">{can && dirty
        ? <button type="button" className="approve-btn" disabled={busy} onClick={() => onSave({ status: v.status, quantity: v.quantity === '' ? null : Number(v.quantity), unit: v.unit || undefined, remarks: v.remarks || undefined })}>Save</button>
        : <span className="qsh-sub">{x.updatedByName ? `${x.updatedByName}, ${fmtAt(x.updatedAt)}` : '-'}</span>}</td>
    </tr>
  );
}

function Documents({ d, meta, onChanged }) {
  const a = d.item;
  const [category, setCategory] = useState(meta.docCategories[0]);
  const [note, setNote] = useState('');
  const [file, setFile] = useState(null);
  const up = useMutation({ mutationFn: () => qsHeadApi.addDocument(a._id, category, note.trim(), [file]), onSuccess: () => { setFile(null); setNote(''); onChanged(); } });
  return (
    <div>
      {a.can.upload && (
        <div className="qsh-box">
          <div className="form-label">Add a project document</div>
          <div className="qsh-row">
            <select className="filter-select" aria-label="Document category" value={category} onChange={(e) => setCategory(e.target.value)}>{meta.docCategories.map((c) => <option key={c}>{c}</option>)}</select>
            <input className="form-input qsh-grow" aria-label="Note" placeholder="Note (optional)" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
            <input type="file" aria-label="File" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <button type="button" className="approve-btn" disabled={up.isPending || !file} onClick={() => up.mutate()}>{up.isPending ? 'Uploading…' : 'Upload'}</button>
          </div>
          <ErrorLine error={up.error} />
        </div>
      )}
      {meta.docCategories.map((cat) => {
        const items = d.documents.filter((x) => x.category === cat);
        return (
          <div key={cat} className="qsh-section" style={{ marginBottom: 10 }}>
            <h4>{cat} <span className="qsh-sub">({items.length})</span></h4>
            {items.length ? (
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                {items.map((x, i) => (
                  <li key={`${x._id ?? 'r'}-${i}`}>
                    {x.downloadable ? <button type="button" className="qsh-link" onClick={() => qsHeadApi.downloadFile(a._id, x._id, x.name).catch(() => {})}>{x.name}</button> : <b>{x.name}</b>}
                    <span className="qsh-sub"> · {x.source} · {x.byName || '-'} · {fmtAt(x.at)}</span>
                    {x.note && <div className="qsh-sub" style={{ whiteSpace: 'pre-wrap' }}>{x.note}</div>}
                  </li>
                ))}
              </ul>
            ) : <p className="qsh-muted" style={{ margin: 0 }}>None yet.</p>}
          </div>
        );
      })}
    </div>
  );
}

function Coordination({ d, meta, onChanged }) {
  const a = d.item;
  const [form, setForm] = useState({ kind: meta.coordinationKinds[0], subject: '', details: '' });
  const [err, setErr] = useState('');
  const add = useMutation({ mutationFn: () => qsHeadApi.addCoordination(a._id, { ...form, details: form.details || undefined }), onSuccess: () => { setForm({ ...form, subject: '', details: '' }); setErr(''); onChanged(); } });
  const resolve = useMutation({ mutationFn: ({ cid, status, response }) => qsHeadApi.updateCoordination(a._id, cid, { status, response }, []), onSuccess: onChanged });
  return (
    <div>
      <p className="qsh-muted" style={{ marginTop: 0 }}>Coordinate with the Structural Design Team. The person who allocated this project is notified.</p>
      {a.can.coordinate && (
        <div className="qsh-box">
          <div className="qsh-row">
            <select className="filter-select" aria-label="Coordination type" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>{meta.coordinationKinds.map((k) => <option key={k}>{k}</option>)}</select>
            <input className="form-input qsh-grow" aria-label="Subject" placeholder="Subject" maxLength={300} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
          </div>
          <textarea className="form-input" aria-label="Details" rows={2} maxLength={2000} placeholder="Details (optional)" value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} />
          {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
          <ErrorLine error={add.error} />
          <button type="button" className="btn-primary" disabled={add.isPending} onClick={() => (form.subject.trim() ? add.mutate() : setErr('Enter the subject.'))}>Raise with Structural team</button>
        </div>
      )}
      <ErrorLine error={resolve.error} />
      {d.coordination.length ? (
        <div className="qsh-scroll">
          <table className="data fu-stack">
            <thead><tr><th>Type</th><th>Subject</th><th>Raised</th><th>Status</th><th>Response</th><th /></tr></thead>
            <tbody>
              {d.coordination.map((x) => (
                <CoordRow key={x._id} x={x} can={a.can.coordinate} busy={resolve.isPending} onSet={(status, response) => resolve.mutate({ cid: x._id, status, response })} />
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="qsh-muted">No coordination items.</p>}
    </div>
  );
}
function CoordRow({ x, can, busy, onSet }) {
  const [response, setResponse] = useState(x.response ?? '');
  return (
    <tr>
      <td data-label="Type">{x.kind}</td>
      <td data-label="Subject">{x.subject}{x.details ? <div className="qsh-sub" style={{ whiteSpace: 'pre-wrap' }}>{x.details}</div> : null}</td>
      <td data-label="Raised">{x.raisedByName || '-'}<div className="qsh-sub">{fmtAt(x.raisedAt)}</div></td>
      <td data-label="Status"><StatusPill tone={x.status === 'Open' ? 'amber' : 'forest'}>{x.status}</StatusPill></td>
      <td data-label="Response">{can ? <input className="form-input" aria-label="Response" maxLength={2000} value={response} onChange={(e) => setResponse(e.target.value)} /> : (x.response || '-')}</td>
      <td>{can && (x.status === 'Open'
        ? <button type="button" className="approve-btn" disabled={busy} onClick={() => onSet('Resolved', response.trim() || undefined)}>Mark resolved</button>
        : <button type="button" className="approve-btn" disabled={busy} onClick={() => onSet('Open', response.trim() || undefined)}>Reopen</button>)}</td>
    </tr>
  );
}

function FollowUps({ allocId, list, canEdit, canAdd, onChanged }) {
  const [form, setForm] = useState({ due: '', remarks: '' });
  const [err, setErr] = useState('');
  const add = useMutation({ mutationFn: () => qsHeadApi.addFollowUp(allocId, form), onSuccess: () => { setForm({ due: '', remarks: '' }); setErr(''); onChanged(); } });
  const update = useMutation({ mutationFn: ({ fid, body }) => qsHeadApi.updateFollowUp(allocId, fid, body), onSuccess: onChanged });
  return (
    <div>
      {canAdd && (
        <div className="qsh-box">
          <div className="qsh-row">
            <input type="date" className="form-input" aria-label="Follow-up due date" min={today()} value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} />
            <input className="form-input qsh-grow" aria-label="Follow-up remarks" placeholder="Follow-up remarks" maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
            <button type="button" className="btn-primary" disabled={add.isPending} onClick={() => (form.due && form.remarks.trim() ? add.mutate() : setErr('Enter the due date and remarks.'))}>Add follow-up</button>
          </div>
          {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
          <ErrorLine error={add.error} />
        </div>
      )}
      <ErrorLine error={update.error} />
      <p className="qsh-muted" style={{ margin: '4px 0' }}>Entries marked Auto are created and closed by the workflow (allocation, submission, review, revision).</p>
      {list.length ? (
        <div className="qsh-scroll">
          <table className="data fu-stack">
            <thead><tr><th>Due</th><th>Remarks</th><th>Owner</th><th>Action taken</th><th>Revised deadline</th><th>Status</th>{canEdit && <th />}</tr></thead>
            <tbody>
              {list.map((f) => <FollowUpRow key={f._id} f={f} canEdit={canEdit} busy={update.isPending} onSave={(body) => update.mutate({ fid: f._id, body })} />)}
            </tbody>
          </table>
        </div>
      ) : <p className="qsh-muted">No follow-ups yet.</p>}
    </div>
  );
}
function FollowUpRow({ f, canEdit, busy, onSave }) {
  const [action, setAction] = useState(f.actionTaken ?? '');
  const [revised, setRevised] = useState('');
  const open = f.status === 'Open';
  return (
    <tr>
      <td data-label="Due" className="qsh-num">{fmt(f.due)}</td>
      <td data-label="Remarks">{f.remarks}{f.auto ? <span className="qsh-sub"> · Auto{f.stage ? ` (${f.stage})` : ''}</span> : null}</td>
      <td data-label="Owner">{f.ownerName || '-'}</td>
      <td data-label="Action taken">{canEdit && open ? <input className="form-input" aria-label="Action taken" maxLength={1000} value={action} onChange={(e) => setAction(e.target.value)} /> : (f.actionTaken || '-')}</td>
      <td data-label="Revised deadline" className="qsh-num">{canEdit && open ? <input type="date" className="form-input" aria-label="Revised deadline" min={today()} value={revised} onChange={(e) => setRevised(e.target.value)} /> : fmt(f.revisedDue)}</td>
      <td data-label="Status"><StatusPill tone={BUCKET_TONE[f.bucket]}>{f.bucket}</StatusPill></td>
      {canEdit && <td>{open && (
        <span className="qsh-row">
          <button type="button" className="approve-btn" disabled={busy || (!action.trim() && !revised)} onClick={() => onSave({ ...(action.trim() ? { actionTaken: action.trim() } : {}), ...(revised ? { revisedDue: revised } : {}) })}>Save</button>
          <button type="button" className="approve-btn" disabled={busy} onClick={() => onSave({ ...(action.trim() ? { actionTaken: action.trim() } : {}), done: true })}>Close</button>
        </span>
      )}</td>}
    </tr>
  );
}

function Escalation({ d, meta, onChanged }) {
  const a = d.item;
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const esc = useMutation({ mutationFn: () => qsHeadApi.escalate(a._id, { to, reason: reason.trim() }), onSuccess: () => { setReason(''); setErr(''); onChanged(); } });
  const resolve = useMutation({ mutationFn: (eid) => qsHeadApi.resolveEscalation(a._id, eid, ''), onSuccess: onChanged });
  return (
    <div>
      {a.can.escalate && (
        <div className="qsh-box">
          <div className="form-label">Escalate a delayed project to the Design Management Head or a Director</div>
          <div className="qsh-row">
            <select className="filter-select" aria-label="Escalate to" value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Select who to escalate to</option>
              {meta.escalateTo.map((u) => <option key={u._id} value={u._id}>{u.name} · {u.role.replace(/_/g, ' ')}</option>)}
            </select>
            <input className="form-input qsh-grow" aria-label="Reason for escalation" placeholder="Reason for escalation" maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
          <ErrorLine error={esc.error} />
          <button type="button" className="btn-primary" disabled={esc.isPending} onClick={() => (to && reason.trim() ? esc.mutate() : setErr('Choose who to escalate to and enter the reason.'))}>Escalate</button>
        </div>
      )}
      <ErrorLine error={resolve.error} />
      {d.escalations.length ? (
        <div className="qsh-scroll">
          <table className="data fu-stack">
            <thead><tr><th>Escalated to</th><th>Reason</th><th>By</th><th>Status</th><th /></tr></thead>
            <tbody>
              {d.escalations.map((e) => (
                <tr key={e._id}>
                  <td data-label="Escalated to">{e.toName}<div className="qsh-sub">{String(e.toRole ?? '').replace(/_/g, ' ')}</div></td>
                  <td data-label="Reason" style={{ whiteSpace: 'pre-wrap' }}>{e.reason}{e.resolution ? <div className="qsh-sub">Resolution: {e.resolution}</div> : null}</td>
                  <td data-label="By">{e.byName}<div className="qsh-sub">{fmtAt(e.at)}</div></td>
                  <td data-label="Status"><StatusPill tone={e.status === 'Open' ? 'rust' : 'forest'}>{e.status}</StatusPill></td>
                  <td>{a.can.escalate && e.status === 'Open' && <button type="button" className="approve-btn" disabled={resolve.isPending} onClick={() => resolve.mutate(e._id)}>Mark resolved</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="qsh-muted">Nothing escalated.</p>}
    </div>
  );
}

function History({ d }) {
  return (
    <div className="qsh-scroll">
      <table className="data fu-stack">
        <thead><tr><th>Date &amp; time</th><th>By</th><th>Action</th><th>Status change</th><th>Note</th></tr></thead>
        <tbody>
          {d.log.map((h) => (
            <tr key={h._id}>
              <td data-label="Date & time" className="qsh-num">{fmtAt(h.at)}</td><td data-label="By">{h.byName || '-'}</td><td data-label="Action">{h.action}</td>
              <td data-label="Status change">{h.fromStatus || h.toStatus ? `${h.fromStatus ?? ''} -> ${h.toStatus ?? ''}` : '-'}</td>
              <td data-label="Note" style={{ whiteSpace: 'pre-wrap' }}>{h.note || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function QsProjectDialog({ id, meta, startTab, onClose, onChanged }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ['qs-head', 'detail', id], queryFn: () => qsHeadApi.detail(id) });
  const [tab, setTab] = useState(startTab ?? 'overview');
  const changed = () => {
    queryClient.invalidateQueries({ queryKey: ['qs-head'] });
    onChanged?.();
  };
  const d = q.data;
  const a = d?.item;
  const tabs = [['overview', 'Overview'], ...(meta.level === 'head' ? [['allocation', a?.teamLead ? 'Reassign' : 'Allocate']] : []),
    ['activities', 'Activities'], ['boq', 'BOQ'], ['documents', 'Documents'], ['coordination', 'Coordination'], ['followups', 'Follow-ups'],
    ...(meta.level === 'head' || d?.escalations?.length ? [['escalation', 'Escalation']] : []), ['history', 'Activity log']];
  return (
    <Modal title={a ? `${a.number} · ${a.project.name}` : 'QS project'} onClose={onClose} wide>
      {q.isLoading && <p role="status">Loading…</p>}
      <ErrorLine error={q.error} />
      {a && (
        <div className="qsh">
          <div className="qsh-row" style={{ marginTop: 0 }}>
            <StatusPill tone={STATUS_TONE[a.status]}>{statusLabel(a.status)}</StatusPill>
            <StatusPill tone="neutral">{a.stage}</StatusPill>
            <StatusPill tone={PRIORITY_TONE[a.priority]}>{a.priority} priority</StatusPill>
            {a.overdue && <StatusPill tone="rust">Overdue</StatusPill>}
            {a.escalated && <StatusPill tone="rust">Escalated</StatusPill>}
          </div>
          <Tabs tabs={tabs.map(([key, label]) => ({ key, label }))} active={tab} onChange={setTab} />
          {tab === 'overview' && <Overview d={d} meta={meta} onChanged={changed} />}
          {tab === 'allocation' && <AllocationForm key={`${a.teamLead?._id}-${a.engineers.length}`} d={d} meta={meta} onChanged={changed} />}
          {tab === 'activities' && <Activities d={d} onChanged={changed} />}
          {tab === 'boq' && <QsBoqPanel detail={d} meta={meta} onChanged={changed} />}
          {tab === 'documents' && <Documents d={d} meta={meta} onChanged={changed} />}
          {tab === 'coordination' && <Coordination d={d} meta={meta} onChanged={changed} />}
          {tab === 'followups' && <FollowUps allocId={a._id} list={d.followUps} canEdit={a.can.followUp} canAdd={a.can.followUp} onChanged={changed} />}
          {tab === 'escalation' && <Escalation d={d} meta={meta} onChanged={changed} />}
          {tab === 'history' && <History d={d} />}
        </div>
      )}
    </Modal>
  );
}
