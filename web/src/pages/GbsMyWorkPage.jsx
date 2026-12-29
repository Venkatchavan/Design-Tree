// 29 Dec 2026: Green Building, Daily work (spec 5.2, figure 9): the form and the recent entries, which can be edited.
import { useState } from 'react';
import { MemberPage } from '../components/gbs/common.jsx';
import DailyWorkForm from '../components/gbs/DailyWorkForm.jsx';
import { EmptyLine } from '../components/gbs/MemberParts.jsx';
import { ErrorLine } from '../components/gbs/ui.jsx';
import Panel from '../components/Panel.jsx';
import { useOpenProject, useWorkList } from '../lib/gbsApi.js';
import { fmtDay } from '../lib/gbsRules.js';
import { hoursText, weekHours } from '../lib/gbsWork.js';

function Recent({ today, onEdit }) {
  const query = useWorkList();
  const { open } = useOpenProject();
  const data = query.data;
  const rows = data ? data.days.flatMap((d) => d.rows) : [];
  return (
    <Panel title="Recent entries" sub={data ? <><b>{hoursText(weekHours(data.dayHours, today))}</b> recorded this week. This includes the other DT-MIS form.</> : undefined}>
      {query.isLoading && <p role="status" className="gbs-muted">Loading…</p>}
      {query.error && <ErrorLine message={query.error.message} onRetry={() => query.refetch()} />}
      {data && !rows.length && <EmptyLine>No daily work saved in the last 14 days.</EmptyLine>}
      {rows.length > 0 && (
        <div className="gbs-recent">
          <table className="data gbs-projects gbs-recent-table">
            <thead>
              <tr><th>Date</th><th>Project</th><th>Work done</th><th>Task progress</th><th>Hours</th><th><span className="gbs-sr">Edit</span></th></tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td className="gbs-nowrap" data-label="Date">{fmtDay(r.date)}</td>
                  <td className="gbs-name">
                    <button type="button" className="gbs-link gbs-inline-link" onClick={() => open(r.projectId)}>{r.projectName}</button>
                    <div className="gbs-muted">{r.service}</div>
                  </td>
                  <td data-label="Work done" className="gbs-work-done">
                    <b>{r.activity}:</b> {r.remarks}
                    {r.taskTitle && <div className="gbs-muted">Task: {r.taskTitle}</div>}
                    {r.revision && <div className="gbs-muted">Revision {r.revision.no}{r.revision.requestedBy ? `, requested by ${r.revision.requestedBy}` : ''}{r.revision.reason ? `: ${r.revision.reason}` : ''}</div>}
                  </td>
                  <td data-label="Task progress">{r.progress === null ? '–' : `${r.progress}%`}</td>
                  <td data-label="Hours">{r.hours}</td>
                  <td className="gbs-act">
                    <button type="button" className="approve-btn" aria-label={`${r.locked ? 'View' : 'Edit'} ${fmtDay(r.date)}, ${r.projectName}, row ${i + 1}`} onClick={() => onEdit(r.date)}>{r.locked ? 'View' : 'Edit'}</button>
                    {r.locked && <div className="gbs-muted">Approved</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function Work({ me }) {
  const [target, setTarget] = useState(null);
  const edit = (date) => {
    setTarget({ date, at: Date.now() });
    document.getElementById('dw-date')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  return (
    <>
      <DailyWorkForm me={me} target={target} />
      <Recent today={me.today} onEdit={edit} />
    </>
  );
}

export default function GbsMyWorkPage({ bootstrap, viewKey }) {
  return <MemberPage bootstrap={bootstrap} viewKey={viewKey} sub="Record daily work and task progress">{(me) => <Work me={me} />}</MemberPage>;
}
