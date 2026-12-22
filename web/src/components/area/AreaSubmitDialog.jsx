import { useState } from 'react';
import Modal from '../Modal.jsx';
import ErrorLine from '../qs/ErrorLine.jsx';
import { areaApi } from '../../lib/areaApi.js';
import { fmtSft, periodLabel } from '../../lib/areaRules.js';
import { Foot, Note, Section, Sub, Timeline } from './areaUi.jsx';
import { builtUp, canSend } from './areaFormat.js';
import { useAreaMutation } from './areaHooks.js';

// 22 Dec 2026: submit / resubmit a department's records after the checklist.
const REVIEWER = { QS: 'the QS Head and Admin are', 'QA/QC': 'the QA/QC Specifications Head and Admin are' };

export default function AreaSubmitDialog({ ctx, dialog, onClose }) {
  const { rules, access } = ctx;
  const [project, stage, service, period] = dialog.key.split('||');
  const [confirmedDuplicates, setConfirmed] = useState(false);
  const row = rules.submissionState(project, stage, service, period);
  const resubmit = row.status === 'returned';
  const checklist = rules.checklist(project, stage, service, period, { confirmedDuplicates });
  const blocked = checklist.some((i) => !i.ok);
  const incomplete = row.entries.filter((e) => rules.missing(e).length);
  const send = useAreaMutation(() => areaApi.submit({ project, stage, service, period, ...(confirmedDuplicates && { confirmedDuplicates }) }));
  const submit = () => send.mutate(undefined, {
    onSuccess: () => { ctx.notify(resubmit ? 'Resubmitted for review' : 'Submitted for review'); onClose(); },
  });
  // The server's list is shown when it refuses something this page did not.
  const refused = send.error?.data?.checklist?.filter((i) => !i.ok) ?? [];

  return (
    <Modal title={`${resubmit ? 'Resubmit' : 'Submit'} ${service} · ${stage} · ${periodLabel(period)}`} onClose={onClose} wide>
      <div className="pas-form">
        <div className="pas-muted pas-para">{ctx.projectLabel(project)} · {row.entries.length} entries · {fmtSft(builtUp(row.entries))} SFT built-up</div>
        <ul className="pas-check">
          {checklist.map((i) => <li key={i.text} className={i.ok ? '' : i.duplicates ? 'wn' : 'no'}>{i.text}</li>)}
        </ul>
        {checklist.some((i) => i.duplicates) && (
          <label className="pas-check-wrap pas-gap">
            <input type="checkbox" checked={confirmedDuplicates} onChange={(e) => setConfirmed(e.target.checked)} /> I have reviewed the possible duplicate entries
          </label>
        )}
        {incomplete.length > 0 && (
          <table className="data fu-stack pas-gap">
            <thead><tr><th>Entry</th><th>Missing</th></tr></thead>
            <tbody>
              {incomplete.map((e) => (
                <tr key={e.entryId}>
                  <td data-label="Entry" className="pas-code">{e.entryId}<Sub>{e.structure} · {e.level}</Sub></td>
                  <td data-label="Missing" className="pas-over">{rules.missing(e).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {row.submission?.history?.length > 0 && (
          <>
            <Section title="Submission history" />
            <Timeline items={row.submission.history} />
          </>
        )}
        {blocked
          ? <Note kind="warn">Submission is blocked until every item above is complete.</Note>
          : <Note>After submitting, these records are locked and {REVIEWER[service] ?? 'Admin is'} notified for review.</Note>}
        <ErrorLine error={send.error} />
        {refused.length > 0 && <ul className="pas-check">{refused.map((i) => <li key={i.text} className="no">{i.text}</li>)}</ul>}
        <Foot>
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" disabled={send.isPending || blocked || !canSend(rules, access, row)} onClick={submit}>{resubmit ? 'Resubmit' : 'Submit'}</button>
        </Foot>
      </div>
    </Modal>
  );
}
