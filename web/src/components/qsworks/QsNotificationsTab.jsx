// 22 Dec 2026: Notifications & activity log tab (spec 5.10).
import Panel from '../Panel.jsx';
import { HowItWorks, Loading } from './QsWorksCommon.jsx';
import { HOW, fmtAt, useQsList } from './qsWorksUtil.js';

const tone = (n) => {
  if (/overdue|revise|delay|escalat/i.test(n.type)) return 'qsw-alert-rust';
  if (/request|allocat|due/i.test(n.type)) return 'qsw-alert-amber';
  return '';
};

export default function QsNotificationsTab({ params, onOpen }) {
  const q = useQsList('activity', params);
  const d = q.data;
  return (
    <>
      <HowItWorks text={HOW.notifications} />
      <Loading query={q} />
      {d && (
        <>
          <Panel title={<>Notifications <span className="qsw-count">{d.notifications.length}</span></>}>
            <div className="qsw-list-scroll">
              {d.notifications.map((n) => (
                <div key={n._id} className={`qsw-alert-row ${tone(n)}`}>
                  {n.title}{n.detail ? ` – ${n.detail}` : ''} <span className="qsw-sub">{fmtAt(n.createdAt)}</span>
                  {n.link?.id && n.link.view !== 'my-qs-works' && <> <button type="button" className="qsw-link" onClick={() => onOpen(n.link.id)}>Open</button></>}
                </div>
              ))}
              {!d.notifications.length && <p className="qsw-empty">No notifications.</p>}
            </div>
          </Panel>
          <Panel title="Activity log & audit trail" sub="Every allocation, allotment, submission, approval, revision, return and acknowledgement.">
            {d.log.length ? (
              <div className="qsw-scroll">
                <table className="data fu-stack">
                  <thead><tr><th>When</th><th>Project</th><th>Action</th><th>Details</th><th>By</th></tr></thead>
                  <tbody>
                    {d.log.map((h) => (
                      <tr key={h._id}>
                        <td data-label="When">{fmtAt(h.at)}</td>
                        <td data-label="Project"><button type="button" className="qsw-link" onClick={() => onOpen(h.requestId)}>{h.project?.name || h.number}</button></td>
                        <td data-label="Action">{h.action}</td>
                        <td data-label="Details" className="qsw-wrap">{[h.workNo, h.note].filter(Boolean).join(' · ') || '—'}</td>
                        <td data-label="By">{h.byName || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="qsw-empty">No activity yet.</p>}
          </Panel>
        </>
      )}
    </>
  );
}
