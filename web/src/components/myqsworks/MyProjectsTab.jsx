// 22 Dec 2026: My Projects tab (spec 4.5): one card per project.
import StatusPill from '../StatusPill.jsx';
import { STATUS_TONE } from '../../lib/qsWorkRules.js';
import { Bar, Loading } from '../qsworks/QsWorksCommon.jsx';
import { fmt, todayKey, useQsList } from '../qsworks/qsWorksUtil.js';

export default function MyProjectsTab({ params }) {
  const q = useQsList('myProjects', params);
  const items = q.data?.items ?? [];
  return (
    <>
      <Loading query={q} />
      {q.data && !items.length && <p className="qsw-empty">No projects yet.</p>}
      <div className="mqw-cards-grid">
        {items.map((p) => (
          <article key={p._id} className="mqw-project">
            <div className="mqw-project-head">
              <h3>{p.name}</h3>
              <StatusPill tone={STATUS_TONE[p.status]}>{p.status}</StatusPill>
            </div>
            <div className="qsw-sub">{[p.code, p.branch, p.stage, p.tl?.name && `from ${p.tl.name}`].filter(Boolean).join(' · ')}</div>
            <p>My works: <b>{p.myWorks.approved}/{p.myWorks.allotted}</b> approved</p>
            <Bar value={p.myWorks.approved} max={p.myWorks.allotted} />
            <p>Whole project: {Math.round(p.progress)}% · BOQ required by <b className={p.requiredBy && p.requiredBy < todayKey() ? 'qsw-overdue' : undefined}>{fmt(p.requiredBy)}</b></p>
            <Bar value={p.progress} />
            <p className="qsw-muted">{p.nextDue ? `Next: ${p.nextWork ? `${p.nextWork.workNo} ${p.nextWork.name} – ` : ''}${fmt(p.nextDue)}` : 'No work due.'}</p>
          </article>
        ))}
      </div>
    </>
  );
}
