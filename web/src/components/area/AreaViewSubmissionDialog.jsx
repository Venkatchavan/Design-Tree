import Modal from '../Modal.jsx';
import { fmtSft, periodLabel, total } from '../../lib/areaRules.js';
import { Empty, EntryStatus, Flags, Foot, Section, Status, Timeline } from './areaUi.jsx';
import { canSend, fdate, isAwaiting } from './areaFormat.js';

// 22 Dec 2026: a department submission's entries and approval history.
export default function AreaViewSubmissionDialog({ ctx, dialog, onClose }) {
  const { rules, access } = ctx;
  const { key } = dialog;
  const [project, stage, service, period] = key.split('||');
  const row = rules.submissionState(project, stage, service, period);
  const duplicates = rules.duplicateIds();

  return (
    <Modal title={`${service} · ${stage} · ${periodLabel(period)}`} onClose={onClose} wide>
      <div className="pas-form">
        <div className="pas-muted pas-para">{ctx.projectLabel(project)} · <Status status={row.effective} /> · due {fdate(row.deadline)}</div>
        <div className="pas-scroll">
          <table className="data fu-stack pas-tight">
            <thead><tr><th>Entry</th><th>Structure / level</th><th>Category</th><th className="num">SFT</th><th>Status</th></tr></thead>
            <tbody>
              {row.entries.map((e) => (
                <tr key={e.entryId} className="row-click" onClick={() => ctx.open({ type: 'entryDetail', id: e.entryId })}>
                  <td data-label="Entry" className="pas-code"><button type="button" className="pas-link">{e.entryId}</button></td>
                  <td data-label="Structure / level">{e.structure} · {e.level}</td>
                  <td data-label="Category">{e.subcategory || '—'}</td>
                  <td data-label="SFT" className="num">{fmtSft(total(e))}</td>
                  <td data-label="Status"><EntryStatus e={e} rules={rules} /><div><Flags e={e} rules={rules} duplicates={duplicates} /></div></td>
                </tr>
              ))}
              {!row.entries.length && <Empty colSpan={5}>No entries yet.</Empty>}
            </tbody>
          </table>
        </div>
        {row.submission?.history?.length > 0 && (
          <>
            <Section title="Submission and approval history" />
            <Timeline items={row.submission.history} />
          </>
        )}
        <Foot>
          <button type="button" className="approve-btn" onClick={onClose}>Close</button>
          {canSend(rules, access, row) && (
            <button type="button" className="btn-primary" onClick={() => ctx.open({ type: 'submit', key })}>{row.status === 'returned' ? 'Resubmit' : 'Submit'}</button>
          )}
          {rules.canApprove(access, service) && isAwaiting(row.status) && (
            <>
              <button type="button" className="approve-btn danger" onClick={() => ctx.open({ type: 'action', action: 'return', key })}>Return</button>
              <button type="button" className="btn-primary" onClick={() => ctx.open({ type: 'action', action: 'approve', key })}>Approve</button>
            </>
          )}
        </Foot>
      </div>
    </Modal>
  );
}
