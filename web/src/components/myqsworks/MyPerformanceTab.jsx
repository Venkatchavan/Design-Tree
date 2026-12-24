// 22 Dec 2026: My Performance tab (spec 4.9).
import Panel from '../Panel.jsx';
import KpiDropGrid from '../KpiDropGrid.jsx';
import { workLabel } from './workView.js';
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

const istDay = (at) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const two = (n) => Math.round(n * 100) / 100;
const hoursOf = (works) => two(works.reduce((sum, i) => sum + (i.hours ?? 0), 0));

// The engineer's works behind a measure. A list is offered only when it gives the same figure.
function measureWorks(key, d, items) {
  const approved = items.filter((i) => i.status === 'Approved');
  const line = (i, extra) => [workLabel(i), extra].filter(Boolean).join(' · ');
  const out = (works, matches, extra) => (matches ? works.map((i) => ({ key: i._id, pid: i.project?._id ?? '', project: i.project, what: line(i, extra?.(i)) })) : undefined);
  switch (key) {
    case 'allotted': return out(items, items.length === d.allotted, (i) => i.status);
    case 'approved': return out(approved, approved.length === d.approved);
    case 'approvalRate': return out(items, items.length === d.allotted && approved.length === d.approved, (i) => i.status);
    case 'onTimePct': {
      const works = approved.filter((i) => i.targetDate && i.approvedAt);
      const onTime = (i) => istDay(i.approvedAt) <= String(i.targetDate).slice(0, 10);
      const pct = works.length ? Math.round((works.filter(onTime).length / works.length) * 100) : null;
      return out(works, pct !== null && pct === d.onTimePct, (i) => (onTime(i) ? 'on time' : 'late'));
    }
    case 'revisions': {
      const works = items.filter((i) => i.revisionNo > 0);
      return out(works, works.reduce((sum, i) => sum + i.revisionNo, 0) === d.revisions, (i) => `R${i.revisionNo}`);
    }
    case 'avgDays': {
      const works = approved.filter((i) => i.approvedAt && i.startedAt);
      return out(works, works.length > 0, (i) => `${Math.round(((new Date(i.approvedAt) - new Date(i.startedAt)) / 86400000) * 10) / 10} days`);
    }
    case 'hours': {
      const works = items.filter((i) => i.hours);
      return out(works, hoursOf(works) === d.hours, (i) => `${i.hours} h`);
    }
    case 'avgHoursPerApproved':
      return out(approved, approved.length > 0 && two(hoursOf(approved) / approved.length) === d.avgHoursPerApproved, (i) => `${i.hours ?? 0} h`);
    case 'unexplained': {
      const works = items.filter((i) => i.overdue && i.delayUnexplained);
      return out(works, works.length === d.unexplained);
    }
    default: return undefined;
  }
}

export default function MyPerformanceTab({ params, items = [] }) {
  const q = useQsList('myPerformance', params);
  const d = q.data;
  return (
    <>
      <Loading query={q} />
      {d && (
        <>
          <div className="mqw-stats">
            <KpiDropGrid inline cards={MEASURES.map(([key, label, unit]) => ({
              key, label, value: show(d[key], unit), empty: 'No works', rows: measureWorks(key, d, items),
            }))} />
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
