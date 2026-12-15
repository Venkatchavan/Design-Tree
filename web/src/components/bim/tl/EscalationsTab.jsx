import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { bimApi } from '../../../lib/bimApi.js';
import { exportXlsx } from '../../../lib/exportXlsx.js';
import Panel from '../../Panel.jsx';
import { Empty, ErrorLine, EscalateDialog } from './shared.jsx';
import { cleanFilters, fmt, fmtAt } from './bimUtil.js';

// Section 9 (escalations) and section 10 (complete activity log): delayed activities and unresolved
// coordination issues escalated to the Technical Director / Design Management Head, and the audit trail.
export default function EscalationsTab({ filters, meta }) {
  const [target, setTarget] = useState(null);
  const f = cleanFilters(filters);
  const lateQ = useQuery({ queryKey: ['bim', 'follow-ups', filters, 'Overdue', '', ''], queryFn: () => bimApi.followUps({ ...f, bucket: 'Overdue' }) });
  const escQ = useQuery({ queryKey: ['bim', 'escalations'], queryFn: bimApi.escalations });
  const auditQ = useQuery({ queryKey: ['bim', 'audit', filters.project], queryFn: () => bimApi.audit({ project: filters.project, limit: 300 }) });
  const late = (lateQ.data?.items ?? []).filter((r) => r.refType === 'task' || r.refType === 'issue');
  const audit = auditQ.data?.items ?? [];
  return (
    <>
      <Panel title="Delayed activities and unresolved issues" sub="Overdue items you can escalate to the Technical Director / Design Management Head">
        <ErrorLine error={lateQ.error} />
        {late.length === 0 ? <Empty text={lateQ.isLoading ? 'Loading…' : 'Nothing is overdue.'} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Project</th><th>Item</th><th>Assigned to</th><th>Due</th><th>Status</th><th /></tr></thead>
              <tbody>{late.map((r) => (
                <tr key={r.key}><td data-label="Project">{r.project}</td><td data-label="Item">{r.activity}<div className="bimtl-muted">{r.kind}</div></td><td data-label="Assigned to">{r.assignee || '—'}</td><td data-label="Due">{fmt(r.dueDate)}</td><td data-label="Status">{r.status}</td>
                  <td>{meta.canWrite && <button type="button" className="approve-btn" onClick={() => setTarget(r)}>Escalate</button>}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel title="Escalations sent" sub="Each sends a DT-MIS notification and an email">
        <ErrorLine error={escQ.error} />
        {(escQ.data?.items ?? []).length === 0 ? <Empty text={escQ.isLoading ? 'Loading…' : 'No escalations yet.'} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Date</th><th>Escalated to</th><th>Project</th><th>Item</th><th>Reason</th></tr></thead>
              <tbody>{escQ.data.items.map((e) => <tr key={e._id}><td data-label="Date">{fmtAt(e.at)}</td><td data-label="Escalated to">{e.toName}</td><td data-label="Project">{e.project}</td><td data-label="Item">{e.number} · {e.label}</td><td data-label="Reason" style={{ whiteSpace: 'pre-wrap' }}>{e.reason}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel title="Audit trail" sub={`${auditQ.data?.total ?? 0} logged action(s) across allocations, tasks, coordination issues and documents`}
        actions={<button type="button" className="approve-btn" disabled={!audit.length} onClick={() => exportXlsx(audit.map((r) => ({ at: r.at, kind: r.kind, reference: r.ref, project: r.project, by: r.byName, action: r.action, from: r.fromStatus, to: r.toStatus, note: r.note })), 'bim-audit-trail', { sheet: 'Audit' })}>Export Excel</button>}>
        <ErrorLine error={auditQ.error} />
        {audit.length === 0 ? <Empty text={auditQ.isLoading ? 'Loading…' : 'No activity logged.'} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data fu-stack">
              <thead><tr><th>Date &amp; time</th><th>Type</th><th>Reference</th><th>Project</th><th>By</th><th>Action</th><th>Note</th></tr></thead>
              <tbody>{audit.map((r, i) => (
                <tr key={`${r.at}-${i}`}><td data-label="Date & time" style={{ whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>{fmtAt(r.at)}</td><td data-label="Type">{r.kind}</td><td data-label="Reference">{r.ref}</td><td data-label="Project">{r.project}</td><td data-label="By">{r.byName || '—'}</td>
                  <td data-label="Action">{r.action}{r.toStatus ? <span className="bimtl-muted"> → {r.toStatus}</span> : null}</td><td data-label="Note" style={{ whiteSpace: 'pre-wrap', maxWidth: 320 }}>{r.note || '—'}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      {target && <EscalateDialog meta={meta} kind={target.refType} id={target.refId} label={`${target.project} · ${target.activity}`} onClose={() => setTarget(null)} />}
    </>
  );
}
