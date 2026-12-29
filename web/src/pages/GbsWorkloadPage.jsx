// 29 Dec 2026: Green Building, Team workload (spec 4.4, figure 5): open tasks of each person in the current stage of
// every active project, with the unallocated tasks as a separate line.
import { TdPage } from '../components/gbs/common.jsx';

function Workload({ td }) {
  const { people, unallocated } = td.workload;
  const lines = [{ id: 'unallocated', name: 'Not allocated', open: unallocated, unallocated: true }, ...people];
  const max = Math.max(1, ...lines.map((l) => l.open));
  const empty = !people.length && !unallocated;
  return (
    <div className="gbs-list">
      {empty && <p className="gbs-muted">There are no open tasks in the current stages.</p>}
      {!empty && (
        <ul className="gbs-bars">
          {lines.map((l) => (
            <li key={l.id} className={`gbs-bar-row${l.unallocated ? ' unallocated' : ''}`}>
              <span className="gbs-bar-name">{l.name}</span>
              <span className="gbs-bar" aria-hidden="true"><span style={{ width: `${(l.open / max) * 100}%`, ...(l.open ? {} : { display: 'none' }) }} /></span>
              <span className="gbs-bar-count">{l.open} open</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function GbsWorkloadPage({ bootstrap, viewKey }) {
  return <TdPage bootstrap={bootstrap} viewKey={viewKey} sub="Open tasks in the current stage of every active project">{(td) => <Workload td={td} />}</TdPage>;
}
