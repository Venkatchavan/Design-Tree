// 22 Dec 2026: Timesheet tab (spec 4.6).
import Panel from '../Panel.jsx';
import KpiCard from '../KpiCard.jsx';
import { Bar, Loading } from '../qsworks/QsWorksCommon.jsx';
import { addDays, fmt, todayKey, useQsList } from '../qsworks/qsWorksUtil.js';

const total = (rows) => Math.round(rows.reduce((sum, r) => sum + r.hours, 0) * 100) / 100;
const weekday = (day) => new Date(`${day}T00:00:00.000Z`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' });

function Bars({ rows }) {
  const most = Math.max(1, ...rows.map((r) => r.hours));
  return rows.map((r) => (
    <div key={r.key} className="qsw-bar-row">
      <span>{r.label}</span>
      <Bar value={r.hours} max={most} />
      <span className="qsw-num">{r.hours ? `${r.hours} h` : '—'}</span>
    </div>
  ));
}

export default function TimesheetTab({ params, readOnly, onLog, onEdit }) {
  const q = useQsList('myTimesheet', params);
  const d = q.data;
  const today = todayKey();
  const since = addDays(today, -29);
  return (
    <Panel title="My timesheet" sub="Hours and progress logged against allotted works. An entry can be corrected for 2 days, then it is locked."
      actions={readOnly ? null : <button type="button" className="btn-primary" onClick={onLog}>+ Log today’s work</button>}>
      <Loading query={q} />
      {d && (
        <>
          <div className="mqw-stats">
            <KpiCard label="Today" value={`${total(d.days.filter((x) => x.date === today))} h`} />
            <KpiCard label="Last 7 days" value={`${total(d.days.slice(-7))} h`} />
            <KpiCard label="Last 30 days" value={`${total(d.byProject)} h`} />
            <KpiCard label="Works logged on (30 days)" value={new Set(d.entries.filter((e) => e.date >= since).map((e) => e.itemId)).size} />
          </div>
          <div className="qsw-two-col">
            <section>
              <h3 className="qsw-h3">Hours per day – last 14 days</h3>
              <Bars rows={d.days.map((x) => ({ key: x.date, label: weekday(x.date), hours: x.hours }))} />
            </section>
            <section>
              <h3 className="qsw-h3">Hours by project – last 30 days</h3>
              <Bars rows={d.byProject.map((x) => ({ key: x.projectId, label: x.project, hours: x.hours }))} />
              {!d.byProject.length && <p className="qsw-empty">No hours logged.</p>}
            </section>
          </div>
          <h3 className="qsw-h3">Entries</h3>
          {d.entries.length ? (
            <div className="qsw-scroll">
              <table className="data fu-stack">
                <thead><tr><th>Date</th><th>Project</th><th>Work</th><th>Hours</th><th>Progress</th><th>What was done</th>{!readOnly && <th>Correct</th>}</tr></thead>
                <tbody>
                  {d.entries.map((e) => (
                    <tr key={e._id}>
                      <td data-label="Date">{fmt(e.date)}</td>
                      <td data-label="Project">{e.project}<div className="qsw-sub">{e.code}</div></td>
                      <td data-label="Work" className="qsw-wrap">{e.workNo} {e.name}</td>
                      <td data-label="Hours" className="qsw-num">{e.hours}</td>
                      <td data-label="Progress" className="qsw-num">{e.progress}%</td>
                      <td data-label="What was done" className="qsw-wrap">{e.remark}</td>
                      {!readOnly && (
                        <td data-label="Correct">
                          {e.editable ? <button type="button" className="approve-btn" onClick={() => onEdit(e)}>Edit</button> : <span className="qsw-sub">Locked</span>}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="qsw-empty">No entries yet.</p>}
        </>
      )}
    </Panel>
  );
}
