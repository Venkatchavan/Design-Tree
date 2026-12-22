import Modal from '../Modal.jsx';
import ErrorLine from '../qs/ErrorLine.jsx';
import { areaLabel, counts, fmtPct, fmtSft, live, pct, periodLabel, subKey, total } from '../../lib/areaRules.js';
import { EntryStatus, Flags, Foot, Note, Section, Timeline } from './areaUi.jsx';
import { changeText, fdate, fdt, findEntry } from './areaFormat.js';

// 22 Dec 2026: entry detail — full record, flags, breakdown, submission history and revisions.
function Rows({ rows }) {
  return (
    <dl className="pas-dl">
      {rows.filter(Boolean).map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value || '—'}</dd></div>)}
    </dl>
  );
}

export default function AreaEntryDetailDialog({ ctx, dialog, onClose }) {
  const { rules, access, state } = ctx;
  const e = findEntry(ctx.ownEntries, dialog.id);
  if (!e) {
    return (
      <Modal title="Entry detail" onClose={onClose}>
        <ErrorLine error="This record is outside your access." />
      </Modal>
    );
  }

  const submission = state.submissions.find((s) => subKey(s.project, s.stage, s.service, s.period) === subKey(e.project, e.stage, e.service, e.period));
  const gfc = e.stage === 'Construction' ? rules.gfcArea(e.project, e.structure, e.level) : null;
  const change = rules.change(e);
  const previous = findEntry(ctx.ownEntries, e.prevEntryId);
  const next = findEntry(ctx.ownEntries, e.supersededBy);
  // Audit references start with the entry number; a revision has its own number (-r1).
  const mentions = new RegExp(`${e.entryId}(?![\\w-])`);
  const history = state.audit.filter((a) => mentions.test(a.ref ?? ''));
  const link = (other, lead) => (
    <li key={lead}>{lead} <button type="button" className="pas-link" onClick={() => ctx.open({ type: 'entryDetail', id: other.entryId })}>{other.entryId}</button> · {fmtSft(total(other))} SFT{other.drawingRev ? ` · ${other.drawingRev}` : ''}</li>
  );

  return (
    <Modal title={`${e.entryId}${e.rev > 0 ? ` · r${e.rev}` : ''}`} onClose={onClose} wide>
      <div className="pas-form">
        <div className="pas-muted pas-para">{ctx.projectLabel(e.project)} · {e.service} · {e.stage} · {periodLabel(e.period)} · <EntryStatus e={e} rules={rules} /></div>
        <div><Flags e={e} rules={rules} duplicates={rules.duplicateIds()} /></div>

        <div className="pas-grid2">
          <div>
            <Section title="Entry details" />
            <Rows rows={[
              ['Structure', e.structure],
              ['Floor / level', e.level && `${e.level}${e.floors > 1 ? ` (${e.floors} identical floors)` : ''}`],
              ['Category', e.category],
              ['Subcategory', e.subcategory],
              ['Classification', `${e.classification}${e.includeInTotal === false ? ' · memo' : ''}`],
              ['Drawing', [e.drawingNo, e.drawingRev].filter(Boolean).join(' ')],
              [e.service === 'QA/QC' ? 'Verification date' : 'Reporting date', fdate(e.reportDate)],
              e.measRef && ['Measurement ref', e.measRef],
              e.boqRef && ['BOQ / BBS ref', e.boqRef],
              e.siteVisitNo && ['Site visit', e.siteVisitNo],
              e.detail && ['Details', e.detail],
              change.ref && change.delta != null && ['Variation', `${changeText(change.delta, change.pct)} vs ${change.ref.label}`],
              e.variationReason && ['Variation reason', e.variationReason],
              ['Remarks', e.remarks],
            ]} />
          </div>
          <div>
            <Section title="Measurement breakdown" />
            <div className="pas-calc">
              {e.stage !== 'Construction' ? (
                <>{fmtSft(e.area)} SFT × {e.floors || 1} floor{e.floors > 1 ? 's' : ''} = <b>{fmtSft(total(e))} SFT</b></>
              ) : (
                <>
                  {areaLabel(e)}: <b>{fmtSft(e.area)} SFT</b>
                  {e.service === 'QA/QC' && <><br />QC-inspected: <b>{fmtSft(e.qcArea)} SFT</b></>}
                  <br />Approved GFC (same floor): {fmtSft(gfc)} SFT
                  <br />Balance: {gfc == null ? '—' : fmtSft(gfc - (e.area || 0))} SFT · {fmtPct(gfc == null || e.area == null ? null : pct(e.area, gfc))}
                </>
              )}
              {!counts(e) && <><br /><span className="pas-faint">Not counted in built-up totals.</span></>}
            </div>
            {e.exception && <Note>Exception authorised by {e.exception.byName} on {fdt(e.exception.at)}{e.exception.note ? ` — ${e.exception.note}` : ''}</Note>}
            {e.discrepancy && <Note>Discrepancy {e.discrepancyNo}{e.rfi ? ` and ${e.rfiNo}` : ''}. Track and close it in the QA/QC Discrepancy Log.</Note>}
            {e.archived && <Note kind="warn">Archived by {e.archive?.byName} on {fdt(e.archive?.at)} — {e.archive?.reason}</Note>}
            <Section title="System record" />
            <Rows rows={[
              ['Entered by', `${e.enteredByName} · ${fdt(e.enteredAt)}`],
              ['Last modified', `${e.modifiedByName} · ${fdt(e.modifiedAt)}`],
              ['Submitted', fdt(e.submittedAt)],
              ['Approved', fdt(e.approvedAt)],
              ['Revision', `${e.rev ?? 0}${e.prevEntryId ? ` (from ${e.prevEntryId})` : ''}`],
            ]} />
          </div>
        </div>

        <div className="pas-grid2">
          <div>
            <Section title="Submission history" />
            {submission?.history?.length ? <Timeline items={submission.history} /> : <div className="pas-muted">Not yet submitted.</div>}
          </div>
          <div>
            <Section title="Revisions and changes" />
            {(previous || next) && <ul className="pas-tl">{next && link(next, 'Superseded by')}{previous && link(previous, 'Previous')}</ul>}
            {history.length > 0 && <Timeline items={history} />}
            {!previous && !next && !history.length && <div className="pas-muted">No changes recorded.</div>}
          </div>
        </div>

        <Foot>
          {rules.canEdit(access, e) && (
            <>
              <button type="button" className="approve-btn danger" onClick={() => ctx.open({ type: 'action', action: 'delete', id: e.entryId })}>Delete draft</button>
              <button type="button" className="approve-btn" onClick={() => ctx.open({ type: 'entryForm', id: e.entryId })}>Edit</button>
            </>
          )}
          {live(e) && rules.canRequest(access, e) && <button type="button" className="approve-btn" onClick={() => ctx.open({ type: 'request', id: e.entryId })}>Request correction / archive</button>}
          <button type="button" className="btn-primary" onClick={onClose}>Close</button>
        </Foot>
      </div>
    </Modal>
  );
}
