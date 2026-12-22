import Panel from '../Panel.jsx';
import { areaLabel, fmtPct, fmtSft, live, pct, periodLabel } from '../../lib/areaRules.js';
import { Empty, Status, Sub, SvcTag } from './areaUi.jsx';
import { builtUp, fdt, findEntry, inFilters, isAwaiting, signed } from './areaFormat.js';

// 22 Dec 2026: Approvals (Admin and heads) or Requests (other roles).
const PROPOSED = { qcArea: 'QC-inspected area', drawingRev: 'Drawing revision', structure: 'Structure', level: 'Floor', category: 'Category', subcategory: 'Subcategory' };
const REQUEST_STATUS = { pending: ['submitted', 'Pending'], approved: ['approved', 'Authorised'], rejected: ['overdue', 'Rejected'] };

function Proposed({ request, entry }) {
  const changes = Object.entries(request.proposed ?? {}).filter(([, v]) => v != null && v !== '');
  if (!changes.length) return '—';
  return changes.map(([key, value]) => {
    const show = (v) => (key === 'area' || key === 'qcArea' ? fmtSft(v) : v || '—');
    const label = key === 'area' ? (entry ? areaLabel(entry) : 'Area') : PROPOSED[key] ?? key;
    // The old value is only meaningful while the request is pending.
    return <div key={key}>{label}: {entry && request.status === 'pending' ? `${show(entry[key])} → ` : ''}<b>{show(value)}</b></div>;
  });
}

export default function AreaApprovalsTab({ ctx }) {
  const { rules, access, state, filters, scopeProjects, ownEntries } = ctx;
  const inScope = (x) => scopeProjects.includes(x.project) && inFilters(filters, x);
  const approver = access.approves.length > 0;
  const pending = approver
    ? ctx.expected.filter((x) => inScope(x) && isAwaiting(x.status) && rules.canApprove(access, x.service))
    : [];
  const requests = state.requests.filter((r) => inScope(r) && access.services.includes(r.service))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const above = access.role === 'admin'
    ? ownEntries.filter((e) => live(e) && !e.exception && inScope(e) && rules.isAboveGfc(e))
    : [];
  const openEntry = (ref) => <button type="button" className="pas-link" onClick={() => ctx.open({ type: 'entryDetail', id: ref })}>{ref}</button>;
  const act = (label, dialog, tone = '') => <button type="button" className={`approve-btn ${tone}`} onClick={() => ctx.open(dialog)}>{label}</button>;

  return (
    <>
      {approver && (
        <Panel title="Submissions awaiting your review" sub={access.role === 'admin' ? 'All departments' : `Your department (${access.approves.join(', ')})`}>
          <div className="pas-scroll">
            <table className="data fu-stack">
              <thead><tr><th>Project</th><th>Department</th><th>Stage</th><th>Period</th><th>Submitted by</th><th className="num">Entries</th><th className="num">SFT</th><th>Checks</th><th /></tr></thead>
              <tbody>
                {pending.map((x) => {
                  const failed = rules.checklist(x.project, x.stage, x.service, x.period).filter((i) => !i.ok);
                  return (
                    <tr key={x.key}>
                      <td data-label="Project">{ctx.projectName(x.project)}<Sub>{ctx.projectCode(x.project)}</Sub></td>
                      <td data-label="Department"><SvcTag service={x.service} /></td>
                      <td data-label="Stage">{x.stage}</td>
                      <td data-label="Period">{periodLabel(x.period)}</td>
                      <td data-label="Submitted by">{x.submission?.submittedByName || '—'}<Sub>{fdt(x.submission?.submittedAt)}</Sub></td>
                      <td data-label="Entries" className="num">{x.entries.length}</td>
                      <td data-label="SFT" className="num">{fmtSft(builtUp(x.entries))}</td>
                      <td data-label="Checks">
                        {failed.length ? failed.map((i) => <div key={i.text} className="pas-sub pas-caution">{i.text}</div>) : <Sub>All checks pass</Sub>}
                      </td>
                      <td data-label="">
                        <div className="pas-actions">
                          {act('Review', { type: 'viewSub', key: x.key })}
                          {act('Approve', { type: 'action', action: 'approve', key: x.key }, 'ok')}
                          {act('Return', { type: 'action', action: 'return', key: x.key }, 'danger')}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!pending.length && <Empty colSpan={9}>Nothing waiting for review.</Empty>}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Panel title="Correction and archive requests" sub="Approved records are never edited in place. A correction creates a new revision; an archive removes the record from totals but keeps it in the register.">
        <div className="pas-scroll">
          <table className="data fu-stack">
            <thead><tr><th>Request</th><th>Type / reason</th><th>Entry</th><th>Proposed change</th><th>Raised by</th><th>Status</th><th /></tr></thead>
            <tbody>
              {requests.map((r) => {
                const entry = findEntry(ownEntries, r.entryId);
                const [tone, text] = REQUEST_STATUS[r.status] ?? ['draft', r.status];
                return (
                  <tr key={r.requestId}>
                    <td data-label="Request" className="pas-code">{r.requestId}</td>
                    <td data-label="Type / reason">{r.type === 'archive' ? 'Archive / delete' : 'Correction (new revision)'}<Sub>{r.reason}{r.remarks ? ` — ${r.remarks}` : ''}</Sub></td>
                    <td data-label="Entry" className="pas-code">
                      {openEntry(r.entryId)}
                      {entry && <Sub>{ctx.projectName(entry.project)} · {entry.structure} {entry.level}</Sub>}
                    </td>
                    <td data-label="Proposed change"><Proposed request={r} entry={entry} /></td>
                    <td data-label="Raised by">{r.byName}<Sub>{fdt(r.at)}</Sub></td>
                    <td data-label="Status">
                      <Status status={tone} text={text} />
                      {r.decidedByName && <Sub>{r.decidedByName}</Sub>}
                      {r.decisionNote && <Sub>{r.decisionNote}</Sub>}
                    </td>
                    <td data-label="">
                      {r.status === 'pending' && rules.canApprove(access, r.service) && (
                        <div className="pas-actions">
                          {act('Authorise', { type: 'action', action: 'authorise', id: r.requestId }, 'ok')}
                          {act('Reject', { type: 'action', action: 'reject', id: r.requestId }, 'danger')}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!requests.length && <Empty colSpan={7}>No requests.</Empty>}
            </tbody>
          </table>
        </div>
      </Panel>

      {access.role === 'admin' && (
        <Panel title="Variation exceptions — measured above GFC">
          <div className="pas-scroll">
            <table className="data fu-stack">
              <thead><tr><th>Entry</th><th>Location</th><th className="num">GFC</th><th className="num">Measured</th><th className="num">Excess</th><th>Reason given by QS</th><th /></tr></thead>
              <tbody>
                {above.map((e) => {
                  const gfc = rules.gfcArea(e.project, e.structure, e.level);
                  return (
                    <tr key={e.entryId}>
                      <td data-label="Entry" className="pas-code">{openEntry(e.entryId)}</td>
                      <td data-label="Location">{ctx.projectName(e.project)}<Sub>{e.structure} · {e.level} · {periodLabel(e.period)}</Sub></td>
                      <td data-label="GFC" className="num">{fmtSft(gfc)}</td>
                      <td data-label="Measured" className="num">{fmtSft(e.area)}</td>
                      <td data-label="Excess" className="num pas-over">{signed(e.area - gfc)} ({fmtPct(pct(e.area, gfc))})</td>
                      <td data-label="Reason given by QS" className="pas-wrap">{e.variationReason || <span className="pas-over">No reason given</span>}</td>
                      <td data-label="">{act('Authorise exception', { type: 'action', action: 'exception', id: e.entryId }, 'ok')}</td>
                    </tr>
                  );
                })}
                {!above.length && <Empty colSpan={7}>No unauthorised variations.</Empty>}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
}
