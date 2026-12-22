// 22 Dec 2026: My Performance tab (spec 4.9).
import Panel from '../Panel.jsx';
import KpiCard from '../KpiCard.jsx';
import { Bar, Loading } from '../qsworks/QsWorksCommon.jsx';
import { useQsList } from '../qsworks/qsWorksUtil.js';

const MEASURES = [
  ['allotted', 'Works allotted'], ['approved', 'Approved'], ['approvalRate', 'Approval rate', '%'],
  ['onTimePct', 'On time vs target', '%'], ['submittedOnTimePct', 'Submitted on or before target', '%'],
  ['revisions', 'Revisions asked'], ['avgDays', 'Avg days start → approval'], ['hours', 'Hours logged (total)'],
  ['avgHoursPerApproved', 'Avg hours per approved work'], ['delays', 'Delays reported'], ['unexplained', 'Overdue – not explained'],
];
// Nothing to divide comes as null.
const show = (v, unit = '') => (v === null || v === undefined ? '—' : `${v}${unit}`);

export default function MyPerformanceTab({ params }) {
  const q = useQsList('myPerformance', params);
  const d = q.data;
  return (
    <>
      <Loading query={q} />
      {d && (
        <>
          <div className="mqw-stats">
            {MEASURES.map(([key, label, unit]) => <KpiCard key={key} label={label} value={show(d[key], unit)} />)}
          </div>
          <div className="qsw-two-col">
            <Panel title="By stage" sub="Approved / allotted works per QS stage.">
              {d.byStage.map((s) => (
                <div key={s.stage} className="qsw-bar-row">
                  <span>{s.stage}</span>
                  <Bar value={s.approved} max={s.allotted} />
                  <span className="qsw-num">{s.approved}/{s.allotted}</span>
                </div>
              ))}
              {!d.byStage.length && <p className="qsw-empty">No works yet.</p>}
            </Panel>
            <Panel title="By project">
              {d.byProject.length ? (
                <div className="qsw-scroll">
                  <table className="data fu-stack">
                    <thead><tr><th>Project</th><th>My works</th><th>Approved</th><th>Overdue</th><th>Revisions</th></tr></thead>
                    <tbody>
                      {d.byProject.map((p, i) => (
                        <tr key={`${p.project}-${i}`}>
                          <td data-label="Project">{p.project}</td>
                          <td data-label="My works" className="qsw-num">{p.works}</td>
                          <td data-label="Approved" className="qsw-num">{p.approved}</td>
                          <td data-label="Overdue" className="qsw-num">{p.overdue}</td>
                          <td data-label="Revisions" className="qsw-num">{p.revisions}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="qsw-empty">No works yet.</p>}
            </Panel>
          </div>
        </>
      )}
    </>
  );
}
