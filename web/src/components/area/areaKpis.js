// 22 Dec 2026: role-specific summary counts (spec 3.2). `go` says which records a count opens.
import { AREA_OF_RECORD, fmtPct, fmtSft, pct } from '../../lib/areaRules.js';
import { inFilters, isAwaiting, isNotSent } from './areaFormat.js';

export function areaKpis({ rules, access, state, filters, allProjects, scopeProjects, visibleEntries, expected }) {
  const sumD = (stage, service) => scopeProjects.reduce((a, p) => a + rules.designTotal(p, stage, service), 0);
  const rec = { total: 0, qs: 0, qa: 0, qc: 0, locations: [] };
  for (const p of scopeProjects) {
    const r = rules.reconcile(p);
    for (const k of ['total', 'qs', 'qa', 'qc']) rec[k] += r[k];
    rec.locations.push(...r.locations);
  }
  const rows = expected.filter((x) => scopeProjects.includes(x.project) && inFilters(filters, x));
  const awaiting = rows.filter((x) => isAwaiting(x.status)).length;
  const returned = rows.filter((x) => x.status === 'returned').length;
  const overdue = rows.filter((x) => x.overdue).length;
  const gfc = sumD('GFC', AREA_OF_RECORD);
  const above = visibleEntries.filter((e) => !e.archived && !e.superseded && rules.isAboveGfc(e));
  const linked = visibleEntries.filter((e) => !e.archived && !e.superseded && e.discrepancy && e.discrepancyStatus !== 'Closed').length;

  const cards = [];
  const card = (label, value, sub, go, tone = 'plain') => cards.push({ label, value, sub, go, tone });
  const register = (stage, service) => ({ tab: 'register', filters: { ...(stage && { stage }), ...(service && { service }) } });
  const recon = { tab: 'overview', recon: true };
  const submissions = (sub) => ({ tab: 'submissions', sub });
  const awaitingReturned = () => card('Awaiting / returned', `${awaiting} / ${returned}`, `${overdue} overdue`, submissions('attention'), 'neg');

  if (access.role === 'admin' || access.role === 'lead') {
    const reached = (stage) => scopeProjects.filter((p) => rules.designTotal(p, stage, AREA_OF_RECORD)).length;
    card('CD total', fmtSft(sumD('CD', AREA_OF_RECORD)), 'SFT, Structural record', register('CD', AREA_OF_RECORD));
    card('TD total', fmtSft(sumD('TD', AREA_OF_RECORD)), `${reached('TD')} project(s) at TD or later`, register('TD', AREA_OF_RECORD));
    card('GFC total', fmtSft(gfc), `${reached('GFC')} project(s) at GFC or later`, register('GFC', AREA_OF_RECORD));
    card('Reconciled construction', fmtSft(rec.total), `${rec.locations.length} unique locations`, recon);
    card('Construction progress', gfc ? `${(rec.total / gfc * 100).toFixed(1)}%` : '—', `Balance ${fmtSft(gfc - rec.total)} SFT`, recon, 'pos');
    card('Awaiting approval', awaiting, 'department submissions', access.role === 'admin' ? { tab: 'approvals' } : submissions('submitted'), 'neg');
    card('Returned for correction', returned, '', submissions('returned'), 'neg');
    card('Overdue submissions', overdue, 'escalated to Admin', submissions('overdue'), 'neg');
    card('Above GFC', above.length, `${above.filter((e) => !e.exception).length} need an exception`, { tab: 'register', flag: 'var' }, 'neg');
    card('QA-verified', fmtSft(rec.qa), 'SFT, kept separate', register('Construction', 'QA/QC'));
    card('QC-inspected', fmtSft(rec.qc), 'SFT, kept separate', register('Construction', 'QA/QC'));
    card('Open area discrepancies', linked, 'Structural, in Discrepancy Log', { tab: 'register', flag: 'discopen' }, 'neg');
  } else if (access.role === 'ptl') {
    const dept = access.dept;
    const revisions = state.entries.filter((e) => allProjects.includes(e.project) && e.service === dept && e.rev > 0).length;
    const sent = rows.filter((x) => x.submission?.submittedAt);
    const onTime = sent.filter((x) => !x.deadline || x.submission.submittedAt.slice(0, 10) <= x.deadline).length;
    card(`CD area – ${dept}`, fmtSft(sumD('CD', dept)), 'SFT', register('CD'));
    card(`TD area – ${dept}`, fmtSft(sumD('TD', dept)), `${fmtPct(pct(sumD('TD', dept), sumD('CD', dept)))} vs CD`, register('TD'));
    card(`GFC area – ${dept}`, fmtSft(sumD('GFC', dept)), `${fmtPct(pct(sumD('GFC', dept), sumD('TD', dept)))} vs TD`, register('GFC'));
    card('Open deliverables', rows.filter((x) => isNotSent(x.status)).length, 'stage submissions not yet sent', submissions('open'), 'neg');
    card('Returned / overdue', returned + overdue, `${returned} returned · ${overdue} overdue`, submissions('attention'), 'neg');
    card('On-time submissions', sent.length ? `${Math.round(onTime / sent.length * 100)}%` : '—', `${revisions} revision(s) logged`, { tab: 'audit' }, 'pos');
  } else if (access.services[0] === 'QS') {
    const takeoff = sumD('GFC', 'QS');
    card('GFC area (project record)', fmtSft(gfc), 'Structural, read-only', { tab: 'overview' });
    card('QS GFC take-off', fmtSft(takeoff), `${fmtPct(pct(takeoff, gfc))} vs record`, register('GFC'));
    card('Measured to date', fmtSft(rec.qs), 'SFT actual', register('Construction'));
    card('Balance to measure', fmtSft(gfc - rec.qs), 'GFC − measured', recon, 'pos');
    card('Above GFC', above.length, 'need a reason and exception', { tab: 'register', flag: 'var' }, 'neg');
    awaitingReturned();
  } else {
    card('QS measured (reference)', fmtSft(rec.qs), 'read-only', recon);
    card('QA-verified', fmtSft(rec.qa), 'SFT', register('Construction'));
    card('QC-inspected', fmtSft(rec.qc), 'SFT, kept separate', register('Construction'));
    card('Measured, not yet verified', rec.locations.filter((l) => l.QS != null && !l.verified).length, 'locations', recon, 'neg');
    card('Open area discrepancies', linked, 'Structural only', { tab: 'register', flag: 'discopen' }, 'neg');
    awaitingReturned();
  }
  return cards;
}
