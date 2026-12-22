// 22 Dec 2026: Work & Checks tab (spec 5.5).
import { useState } from 'react';
import Panel from '../Panel.jsx';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import QsCheckActions from './QsItemActions.jsx';
import { ErrorLine, HowItWorks, LinkText, Loading } from './QsWorksCommon.jsx';
import { HOW, dayValue, fmtAt, istDayOf, useQsAction, useQsList } from './qsWorksUtil.js';

function ReturnRow({ r, onOpen }) {
  const [note, setNote] = useState('');
  const back = useQsAction(() => qsWorksApi.returnToTl(r._id, note.trim() || undefined));
  return (
    <div className="qsw-list-block">
      <div className="qsw-list-item">
        <button type="button" className="qsw-link" onClick={() => onOpen(r._id)}>{r.project?.name}</button>
        <span className="qsw-list-right">to {r.allocatedBy?.name || '—'}</span>
      </div>
      {r.can?.return && (
        <div className="qsw-row">
          <input className="form-input qsw-grow" aria-label={`Return note for ${r.project?.name}`} maxLength={2000} placeholder="Optional note" value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="btn-primary" disabled={back.isPending} onClick={() => back.mutate()}>{back.isPending ? 'Returning…' : `Return to ${r.allocatedBy?.name || 'Structural Design TL'}`}</button>
        </div>
      )}
      <ErrorLine error={back.error} />
    </div>
  );
}

export default function QsWorkChecksTab({ params, meta, onOpen, onAllot }) {
  const q = useQsList('checks', params);
  const d = q.data;
  const isHead = meta.level === 'head';
  return (
    <>
      <HowItWorks text={HOW.checks} />
      <Loading query={q} />
      {d && (
        <>
          <Panel title={<>Works awaiting my check <span className="qsw-count">{d.awaiting.length}</span></>} sub="Approve, or ask the engineer to revise with remarks.">
            {!d.awaiting.length ? <p className="qsw-empty">No works are awaiting a check.</p> : (
              <div className="qsw-scroll">
                <table className="data fu-stack">
                  <thead><tr><th>Project</th><th>Work</th><th>Engineer</th><th>Hours logged</th><th>Submitted</th><th>Engineer note</th>{isHead && <th>Check</th>}</tr></thead>
                  <tbody>
                    {d.awaiting.map((i) => (
                      <tr key={i._id}>
                        <td data-label="Project">
                          <button type="button" className="qsw-link" onClick={() => onOpen(i.requestId)}>{i.project?.name}</button>
                          <div className="qsw-sub">{i.request?.number}</div>
                        </td>
                        <td data-label="Work" className="qsw-wrap">{i.workNo} {i.name}<div className="qsw-sub">{i.stage}{i.revisionNo ? ` · R${i.revisionNo}` : ''}</div></td>
                        <td data-label="Engineer">{i.engineer?.name || '—'}</td>
                        <td data-label="Hours logged">{i.hours ?? 0}</td>
                        <td data-label="Submitted">
                          {fmtAt(i.submittedAt)}
                          {i.targetDate && istDayOf(i.submittedAt) > dayValue(i.targetDate) && <div className="qsw-overdue qsw-sub">After target</div>}
                        </td>
                        <td data-label="Engineer note" className="qsw-wrap">
                          {i.engineerNote || '—'}
                          {i.outputLink && <div className="qsw-sub">Output: <LinkText link={i.outputLink} /></div>}
                          {i.lateReason && <div className="qsw-overdue qsw-sub">Late reason: {i.lateReason}</div>}
                          {i.selfCheckedAt && <div className="qsw-saved">✓ Self-checked by engineer</div>}
                        </td>
                        {isHead && <td data-label="Check"><QsCheckActions item={i} /></td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <div className="qsw-two-col">
            <Panel title="New requests – works to allot" sub="Requests with un-allotted works.">
              {d.toAllot.map((r) => (
                <div key={r._id} className="qsw-list-item">
                  <button type="button" className="qsw-link" onClick={() => onOpen(r._id)}>{r.project?.name}</button>
                  <span className="qsw-list-right">
                    {r.counts?.unallotted} to allot
                    {r.can?.allot && <> <button type="button" className="approve-btn" onClick={() => onAllot(r._id)}>Allot works</button></>}
                  </span>
                </div>
              ))}
              {!d.toAllot.length && <p className="qsw-empty">Nothing to allot.</p>}
            </Panel>
            <Panel title="Ready to return to Structural Design" sub="Requests with all works approved.">
              {d.toReturn.map((r) => <ReturnRow key={r._id} r={r} onOpen={onOpen} />)}
              {!d.toReturn.length && <p className="qsw-empty">No requests are ready to return.</p>}
            </Panel>
          </div>
          <Panel title="Revision history" sub="All approvals, revisions, resubmissions and returns.">
            {d.history.length ? (
              <div className="qsw-scroll">
                <table className="data fu-stack">
                  <thead><tr><th>When</th><th>Project</th><th>Action</th><th>Work</th><th>Details</th><th>By</th></tr></thead>
                  <tbody>
                    {d.history.map((h) => (
                      <tr key={h._id}>
                        <td data-label="When">{fmtAt(h.at)}</td>
                        <td data-label="Project"><button type="button" className="qsw-link" onClick={() => onOpen(h.request?._id)}>{h.project?.name || h.request?.number}</button></td>
                        <td data-label="Action">{h.action}</td>
                        <td data-label="Work">{h.workNo || '—'}</td>
                        <td data-label="Details" className="qsw-wrap">{h.note || '—'}</td>
                        <td data-label="By">{h.byName || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="qsw-empty">No revision history yet.</p>}
          </Panel>
        </>
      )}
    </>
  );
}
