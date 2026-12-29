// 29 Dec 2026: the read-mostly sections of the project details: daily work, site reports, activity, updates.
import { useState } from 'react';
import { gbsApi, useGbsAction } from '../../lib/gbsApi.js';
import { fmtDay, istDay } from '../../lib/gbsRules.js';
import { ErrorLine } from './ui.jsx';

const SHOW = 8;
const hoursText = (h) => `${Math.round(h * 100) / 100} ${Number(h) === 1 ? 'hour' : 'hours'}`;
const fmtDateTime = (at) => {
  const time = new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  return `${fmtDay(istDay(at))}, ${time}`;
};

function More({ total, shown, onMore }) {
  return total > shown ? <button type="button" className="approve-btn gbs-more" onClick={onMore}>Show more ({total - shown} more)</button> : null;
}

// One heading for each person and day, then each activity with its remarks and task progress.
export function DailyWork({ work }) {
  const [shown, setShown] = useState(SHOW);
  const groups = [];
  for (const r of work.rows) {
    const g = groups.find((x) => x.date === r.date && x.employeeId === r.employeeId);
    if (g) g.rows.push(r);
    else groups.push({ date: r.date, employeeId: r.employeeId, name: r.employeeName, rows: [r] });
  }
  return (
    <section className="gbs-section" aria-labelledby="gbs-work-h">
      <h3 className="gbs-h3" id="gbs-work-h">Daily work updates</h3>
      <p className="gbs-muted">{work.totalHours ? `${hoursText(work.totalHours)} logged on this project.` : 'No hours logged on this project yet.'}</p>
      <ul className="gbs-feed">
        {groups.slice(0, shown).map((g) => (
          <li key={`${g.date}|${g.employeeId}`}>
            <div><b>{fmtDay(g.date)}, {g.name}</b> <span className="gbs-muted">{hoursText(g.rows.reduce((n, r) => n + r.hours, 0))}</span></div>
            {g.rows.map((r) => (
              <div key={r.id} className="gbs-feed-row">
                <div>{r.activity ? `${r.activity} (${r.service})` : r.service}: {r.remarks}</div>
                {r.revision && <div className="gbs-muted">Revision {r.revision.no}{r.revision.requestedBy ? `, requested by ${r.revision.requestedBy}` : ''}{r.revision.reason ? `: ${r.revision.reason}` : ''}</div>}
                {r.progress !== null && <div className="gbs-muted">Task progress: {r.progress}%{r.taskTitle ? ` (${r.taskTitle})` : ''}</div>}
              </div>
            ))}
          </li>
        ))}
      </ul>
      <More total={groups.length} shown={shown} onMore={() => setShown((n) => n + SHOW)} />
    </section>
  );
}

export function History({ history }) {
  const [shown, setShown] = useState(SHOW);
  return (
    <section className="gbs-section" aria-labelledby="gbs-hist-h">
      <h3 className="gbs-h3" id="gbs-hist-h">Activity</h3>
      {!history.length && <p className="gbs-muted">Nothing has happened on this project yet.</p>}
      <ul className="gbs-feed">
        {history.slice(0, shown).map((h, i) => (
          <li key={`${h.at}-${i}`}>
            <div>{h.action}</div>
            <div className="gbs-muted">{fmtDateTime(h.at)}{h.byName ? `, ${h.byName}` : ''}</div>
          </li>
        ))}
      </ul>
      <More total={history.length} shown={shown} onMore={() => setShown((n) => n + SHOW)} />
    </section>
  );
}

// Stage 7: the site reports, the next due date (it is the target date of the stage) and the form to log one.
export function SiteReports({ d, project }) {
  const { reports, can, today } = d;
  const { busy, error, setError, run } = useGbsAction();
  const [date, setDate] = useState(today);
  const [remarks, setRemarks] = useState('');
  const [notice, setNotice] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    setNotice('');
    if (!date) return setError('Enter the report date.');
    const res = await run(() => gbsApi.report(project.id, { date, remarks }));
    if (!res.ok) return null;
    setRemarks('');
    return setNotice(`Site report logged. The next report is due ${fmtDay(res.result.nextDue)}.`);
  };
  return (
    <section className="gbs-section" aria-labelledby="gbs-rep-h">
      <h3 className="gbs-h3" id="gbs-rep-h">Site reports</h3>
      <p className="gbs-muted">
        Reports are {reports.frequency === 'quarterly' ? 'every three months' : 'monthly'}.
        {reports.nextDue ? ` Next report due ${fmtDay(reports.nextDue)}.` : ''}
      </p>
      {can.report && (
        <form onSubmit={submit} className="gbs-inline-form" noValidate>
          <label className="gbs-field"><span className="form-label">Report date</span>
            <input type="date" className="form-input" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="gbs-field gbs-grow"><span className="form-label">Remarks (optional)</span>
            <input type="text" className="form-input" maxLength={1000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </label>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Log site report'}</button>
        </form>
      )}
      <ErrorLine message={error} />
      {notice && <p role="status" className="gbs-ok">{notice}</p>}
      {!reports.items.length && <p className="gbs-muted">No site reports logged yet.</p>}
      <ul className="gbs-feed">
        {reports.items.map((r) => (
          <li key={r.id}>
            <div><b>{fmtDay(r.date)}</b>{r.loggedByName ? `, ${r.loggedByName}` : ''}</div>
            {r.remarks && <div>{r.remarks}</div>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// A PM, Sr. Manager or site coordinator posts an update for the Technical Director.
export function PostUpdate({ project }) {
  const { busy, error, setError, run } = useGbsAction();
  const [text, setText] = useState('');
  const [notice, setNotice] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    setNotice('');
    if (!text.trim()) return setError('Enter the update.');
    const res = await run(() => gbsApi.update(project.id, { text }));
    if (!res.ok) return null;
    setText('');
    return setNotice('Update posted for the Technical Director.');
  };
  return (
    <section className="gbs-section" aria-labelledby="gbs-upd-h">
      <h3 className="gbs-h3" id="gbs-upd-h">Post an update</h3>
      <form onSubmit={submit} noValidate>
        <label className="gbs-field"><span className="form-label">Update for the Technical Director</span>
          <textarea className="form-input gbs-text" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
          <span className="gbs-count" aria-live="polite">{text.length} / 1000</span>
        </label>
        <ErrorLine message={error} />
        {notice && <p role="status" className="gbs-ok">{notice}</p>}
        <div className="gbs-actions"><button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Posting…' : 'Post update'}</button></div>
      </form>
    </section>
  );
}

