// 22 Dec 2026: Team Performance tab (spec 5.8).
import Panel from '../Panel.jsx';
import { Bar, HowItWorks, Loading } from './QsWorksCommon.jsx';
import { HOW, useQsList } from './qsWorksUtil.js';

const pct = (v) => (v === null || v === undefined ? '—' : `${Math.round(v)}%`);
const days = (v) => (v === null || v === undefined ? '—' : Number(v).toFixed(1));
const flag = (n) => (n ? <span className="qsw-overdue">{n}</span> : 0);

const COLUMNS = [
  ['Projects', (e) => e.projects],
  ['Works allotted', (e) => e.allotted],
  ['Approved', (e) => e.approved],
  ['Awaiting check', (e) => e.awaitingCheck],
  ['In hand', (e) => e.inHand],
  ['Completion', (e) => pct(e.completionPct)],
  ['Past target', (e) => flag(e.pastTarget)],
  ['On time vs target', (e) => pct(e.onTimePct)],
  ['Revisions', (e) => flag(e.revisions)],
  ['Avg days start → approval', (e) => days(e.avgDays)],
  ['Hours logged', (e) => e.hours],
  ['Delays reported', (e) => e.delays],
];

export default function QsPerformanceTab({ params }) {
  const q = useQsList('performance', params);
  const d = q.data;
  const onTime = d?.handBacks?.onTime ?? 0;
  const delayed = d?.handBacks?.delayed ?? 0;
  return (
    <>
      <HowItWorks text={HOW.performance} />
      <Loading query={q} />
      {d && (
        <>
          <Panel title="QS engineer workload & performance" sub="Based on the work items allotted by the QS Head.">
            {d.engineers.length ? (
              <div className="qsw-scroll">
                <table className="data fu-stack">
                  <thead><tr><th>QS engineer</th>{COLUMNS.map(([label]) => <th key={label}>{label}</th>)}</tr></thead>
                  <tbody>
                    {d.engineers.map((e) => (
                      <tr key={e._id}>
                        <td data-label="QS engineer">{e.name}</td>
                        {COLUMNS.map(([label, value]) => <td key={label} data-label={label} className="qsw-num">{value(e)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="qsw-empty">No works have been allotted for this filter.</p>}
          </Panel>
          <div className="qsw-two-col">
            <Panel title="Requests by Structural Design TL" sub="Turnaround is from allocation to return.">
              {d.tls.length ? (
                <div className="qsw-scroll">
                  <table className="data fu-stack">
                    <thead><tr><th>Structural Design TL</th><th>Requests</th><th>Open</th><th>Returned</th><th>Acknowledged</th><th>Avg turnaround (days)</th></tr></thead>
                    <tbody>
                      {d.tls.map((t) => (
                        <tr key={t._id}>
                          <td data-label="Structural Design TL">{t.name}</td>
                          <td data-label="Requests" className="qsw-num">{t.requests}</td>
                          <td data-label="Open" className="qsw-num">{t.open}</td>
                          <td data-label="Returned" className="qsw-num">{t.returned}</td>
                          <td data-label="Acknowledged" className="qsw-num">{t.acknowledged}</td>
                          <td data-label="Avg turnaround (days)" className="qsw-num">{days(t.avgTurnaroundDays)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="qsw-empty">No requests for this filter.</p>}
            </Panel>
            <Panel title="On-time vs delayed hand-backs" sub="Returned to the Structural Design TL on or before the required date.">
              <div className="qsw-bar-row"><span>On time</span><Bar value={onTime} max={onTime + delayed} /><span className="qsw-num">{onTime}</span></div>
              <div className="qsw-bar-row"><span>Delayed</span><Bar value={delayed} max={onTime + delayed} tone="rust" /><span className="qsw-num">{delayed}</span></div>
            </Panel>
          </div>
        </>
      )}
    </>
  );
}
