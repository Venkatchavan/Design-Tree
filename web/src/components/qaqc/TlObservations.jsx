import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { qaqcApi } from '../../lib/qaqcApi.js';
import DataTable from '../DataTable.jsx';
import Modal from '../Modal.jsx';
import Panel from '../Panel.jsx';
import { Details, ErrorLine, Files, HistoryTable, Pill } from './QaqcCommon.jsx';
import { dayValue, fmt, todayISO } from './qaqcFormat.js';

// Quality observation / NCR management (doc section 5).
function ObservationDialog({ item, meta, onClose }) {
  const queryClient = useQueryClient();
  const [o, setO] = useState(item);
  const [remarks, setRemarks] = useState('');
  const [assign, setAssign] = useState({ assignee: item.assignee?._id ?? '', assigneeTeam: item.assigneeTeam ?? '', correctiveAction: item.correctiveAction ?? '', targetDate: dayValue(item.targetDate) });
  const [reinspect, setReinspect] = useState(dayValue(item.reinspectionDate));
  const [err, setErr] = useState('');
  const act = useMutation({
    mutationFn: (body) => qaqcApi.observationAction(o._id, body),
    onSuccess: (r) => { setO(r.item); setRemarks(''); setErr(''); queryClient.invalidateQueries({ queryKey: ['qaqc'] }); },
    onError: (e) => setErr(e.message),
  });
  const run = (body, needRemarks) => {
    if (needRemarks && !remarks.trim()) { setErr(`Enter the ${needRemarks}.`); return; }
    setErr('');
    act.mutate({ ...body, ...(remarks.trim() ? { remarks: remarks.trim() } : {}) });
  };
  const closed = o.status === 'Closed';
  const busy = act.isPending;
  return (
    <Modal title={`${o.discId} · ${o.projectName}`} onClose={onClose} wide>
      <div className="qaqc-chips"><Pill value={o.status} />{o.isNcr && <Pill value={o.ncrApprovedAt ? 'Approved' : 'Pending'} />}{o.isNcr && <span className="qaqc-muted">NCR{o.ncrApprovedAt ? ' verified' : ' awaiting verification'}</span>}</div>
      <Details items={[
        ['Raised by', o.raisedByName], ['Raised on', fmt(o.raised)], ['Site visit', o.visitRef], ['Severity', o.severity], ['Discipline', o.discipline],
        ['Responsible', [o.assigneeName, o.assigneeTeam].filter(Boolean).join(' / ')], ['Target rectification date', fmt(o.targetDate)], ['Re-inspection', fmt(o.reinspectionDate)],
        ['NCR approved by', o.ncrApprovedBy?.name],
      ]}
      />
      <h4 style={{ margin: '12px 0 2px' }}>Observation</h4>
      <p className="qaqc-pre">{o.issue}</p>
      {o.correctiveAction && (<><h4 style={{ margin: '4px 0 2px' }}>Corrective action</h4><p className="qaqc-pre">{o.correctiveAction}</p></>)}
      <h4 style={{ margin: '4px 0 2px' }}>Rectification evidence</h4>
      <Files reports={(o.evidence ?? []).map((e) => ({ file: e.file, name: e.name, note: e.note }))} photos={(o.evidence ?? []).filter((e) => /\.(jpe?g|png|gif|webp)$/i.test(e.file)).map((e) => e.file)} />
      {!closed && o.can?.review && (
        <div className="qaqc-box">
          <div className="form-label">Team Lead actions</div>
          <div className="qaqc-actions">
            {['Open', 'In Progress'].includes(o.status) && <button type="button" className="approve-btn" disabled={busy} onClick={() => run({ action: 'review' })}>Verify (under review)</button>}
            {(o.isNcr && !o.ncrApprovedAt) || (!o.isNcr && ['Open', 'Under Review'].includes(o.status)) ? <button type="button" className="approve-btn" disabled={busy} onClick={() => run({ action: 'approve-ncr' })}>{o.isNcr ? 'Verify and approve NCR' : 'Raise as NCR and approve'}</button> : null}
          </div>
          <div className="form-label" style={{ marginTop: 6 }}>Assign corrective action</div>
          <div className="field-grid">
            <div className="form-row">
              <label className="form-label" htmlFor="ob-assignee">Responsible engineer</label>
              <select id="ob-assignee" className="filter-select" style={{ width: '100%' }} value={assign.assignee} onChange={(e) => setAssign((a) => ({ ...a, assignee: e.target.value }))}>
                <option value="">Select person</option>{meta.engineers.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}
              </select>
            </div>
            <div className="form-row"><label className="form-label" htmlFor="ob-team">Responsible team (optional)</label><input id="ob-team" className="form-input" maxLength={200} value={assign.assigneeTeam} onChange={(e) => setAssign((a) => ({ ...a, assigneeTeam: e.target.value }))} /></div>
            <div className="form-row"><label className="form-label" htmlFor="ob-target">Target rectification date *</label><input id="ob-target" type="date" className="form-input" min={todayISO()} value={assign.targetDate} onChange={(e) => setAssign((a) => ({ ...a, targetDate: e.target.value }))} /></div>
            <div className="form-row" style={{ gridColumn: '1 / -1' }}><label className="form-label" htmlFor="ob-ca">Corrective action *</label><textarea id="ob-ca" className="form-input" rows={2} maxLength={4000} value={assign.correctiveAction} onChange={(e) => setAssign((a) => ({ ...a, correctiveAction: e.target.value }))} /></div>
          </div>
          <div className="qaqc-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => {
              if ((!assign.assignee && !assign.assigneeTeam.trim()) || !assign.correctiveAction.trim() || !assign.targetDate) { setErr('Select the responsible person or team, the corrective action and the target date.'); return; }
              run({ action: 'assign', assignee: assign.assignee || undefined, assigneeTeam: assign.assigneeTeam.trim() || undefined, correctiveAction: assign.correctiveAction.trim(), targetDate: assign.targetDate });
            }}>{o.status === 'Action Assigned' || o.correctiveAction ? 'Update corrective action' : 'Assign corrective action'}</button>
          </div>
          <div className="qaqc-actions">
            <input type="date" className="form-input" aria-label="Re-inspection date" style={{ width: 160 }} min={todayISO()} value={reinspect} onChange={(e) => setReinspect(e.target.value)} />
            <button type="button" className="approve-btn" disabled={busy || !reinspect} onClick={() => run({ action: 'reinspect', reinspectionDate: reinspect })}>Schedule re-inspection</button>
          </div>
          <textarea className="form-input" rows={2} maxLength={2000} aria-label="Remarks" placeholder="Remarks (needed to return, or to close without a re-inspection)" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          <div className="qaqc-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => run({ action: 'close' }, o.status === 'Awaiting Re-inspection' ? '' : 'remarks for closing this observation')}>Approve closure</button>
            {o.status === 'Awaiting Re-inspection' && <button type="button" className="approve-btn" disabled={busy} onClick={() => run({ action: 'return' }, 'remarks explaining the further action required')}>Return for further action</button>}
          </div>
        </div>
      )}
      <ErrorLine error={err ? { message: err } : null} />
      <h4 style={{ margin: '12px 0 6px' }}>History of observation and corrective actions</h4>
      <HistoryTable rows={o.history ?? []} />
    </Modal>
  );
}

export default function TlObservations({ meta }) {
  const [f, setF] = useState({ status: 'open', ncr: '', q: '' });
  const [open, setOpen] = useState(null);
  const q = useQuery({ queryKey: ['qaqc', 'observations', f], queryFn: () => qaqcApi.observations(f), refetchInterval: 60000 });
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Panel title="Quality observations and NCRs" sub="Observations raised during site visits. Verify NCRs, assign corrective actions with target dates, review the evidence and approve closure.">
      <div className="fu-filters">
        <input className="form-input" aria-label="Search observations" placeholder="Search reference, observation or project" value={f.q} onChange={(e) => set('q', e.target.value)} />
        <select className="filter-select" aria-label="Status" value={f.status} onChange={(e) => set('status', e.target.value)}>
          <option value="">All statuses</option><option value="open">All open</option>{meta.observationStatuses.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className="filter-select" aria-label="Type" value={f.ncr} onChange={(e) => set('ncr', e.target.value)}><option value="">Observations and NCRs</option><option value="1">NCRs only</option></select>
      </div>
      <ErrorLine error={q.error} />
      <div className="qaqc-scroll">
        <DataTable
          emptyText={q.isLoading ? 'Loading…' : 'No observations match these filters.'}
          rows={q.data?.items ?? []}
          onRowClick={setOpen}
          columns={[
            { key: 'discId', label: 'Ref' },
            { key: 'projectName', label: 'Project' },
            { key: 'issue', label: 'Observation', render: (o) => <span style={{ display: 'block', maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.issue}</span> },
            { key: 'severity', label: 'Severity' },
            { key: 'isNcr', label: 'NCR', render: (o) => (o.isNcr ? (o.ncrApprovedAt ? 'Approved' : 'To verify') : 'No') },
            { key: 'raisedByName', label: 'Raised by' },
            { key: 'assigneeName', label: 'Responsible', render: (o) => [o.assigneeName, o.assigneeTeam].filter(Boolean).join(' / ') },
            { key: 'targetDate', label: 'Target date', render: (o) => fmt(o.targetDate) },
            { key: 'status', label: 'Status', render: (o) => <Pill value={o.status} /> },
          ]}
        />
      </div>
      {open && <ObservationDialog key={open._id} item={open} meta={meta} onClose={() => setOpen(null)} />}
    </Panel>
  );
}
