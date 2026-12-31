// 22 Dec 2026: Overview tab (spec 5.1).
import Panel from '../Panel.jsx';
import KpiCard from '../KpiCard.jsx';
import { Bar, HowItWorks, Loading, RequestTable } from './QsWorksCommon.jsx';
import { HOW, filterByCard, useQsList } from './qsWorksUtil.js';

const ACCENT = {
  requests: 'blueprint', new: 'amber', inProgress: 'blueprint', awaitingCheck: 'amber',
  revision: 'rust', toReturn: 'forest', returned: 'blueprint', overdue: 'rust', completed: 'forest',
};
const STATUS_BAR = { 'Revision Required': 'rust', 'All Works Approved': '', 'Returned to Structural Design': '', Completed: '' };

// `plain` leaves out the explanation and the two summary panels; `dropRows` lists a card's requests inside the open card.
export default function QsOverviewTab({ params, card, onCard, onOpen, onAction, plain = false, dropRows = false }) {
  const q = useQsList('overview', params);
  const d = q.data;
  const rows = filterByCard(d?.items ?? [], card);
  const most = Math.max(1, ...(d?.statusSummary ?? []).map((s) => s.count));
  return (
    <>
      {!plain && <HowItWorks text={HOW.overview} />}
      <Loading query={q} />
      {d && (
        <>
          <div className="qsw-cards" role="group" aria-label="Summary">
            {d.cards.map((c) => (
              <KpiCard key={c.key} label={c.label} value={c.count} accent={ACCENT[c.key]} open={card === c.key}
                onClick={() => onCard(card === c.key ? '' : c.key)}>
                {dropRows && card === c.key ? (rows.length ? rows.map((r) => (
                  <div key={r._id} className="kpi-drop-row" role="button" tabIndex={0} onClick={() => onOpen(r._id)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); onOpen(r._id); } }}>
                    <span>{r.project?.name || r.number}<br /><small style={{ color: 'var(--ink-muted)' }}>{[r.stage, r.status].filter(Boolean).join(' · ')}</small></span>
                    <b>{r.project?.code ?? ''}</b>
                  </div>
                )) : <div className="kpi-drop-row">No requests</div>) : null}
              </KpiCard>
            ))}
          </div>
          {!plain && <div className="qsw-two-col">
            <Panel title="Status summary" sub="BOQ requests in the current filter.">
              {d.statusSummary.map((s) => (
                <div key={s.status} className="qsw-bar-row">
                  <span>{s.status}</span>
                  <Bar value={s.count} max={most} tone={STATUS_BAR[s.status] ?? 'blue'} />
                  <span className="qsw-num">{s.count}</span>
                </div>
              ))}
              {!d.statusSummary.length && <p className="qsw-empty">No requests match.</p>}
            </Panel>
            <Panel title="Work items by stage" sub="Approved / applicable work items across requests in view.">
              {d.byStage.map((s) => (
                <div key={s.no} className="qsw-bar-row">
                  <span>{s.no}. {s.name}</span>
                  <Bar value={s.approved} max={s.applicable} />
                  <span className="qsw-num">{s.approved}/{s.applicable}</span>
                </div>
              ))}
              {!d.byStage.length && <p className="qsw-empty">No work items.</p>}
            </Panel>
          </div>}
          <Panel title={d.cards.find((c) => c.key === card)?.label ?? 'BOQ requests from Structural Design'}
            sub={`${rows.length} request${rows.length === 1 ? '' : 's'}${card ? ' · click the card again to show all' : ''}`}>
            <RequestTable rows={rows} onOpen={onOpen} onAction={onAction} empty="No BOQ requests match the current filter." />
          </Panel>
        </>
      )}
    </>
  );
}
