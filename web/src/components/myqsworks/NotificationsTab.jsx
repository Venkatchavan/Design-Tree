// 22 Dec 2026: Notifications tab (spec 4.8).
import Panel from '../Panel.jsx';
import { Loading } from '../qsworks/QsWorksCommon.jsx';
import { fmtAt, useQsList } from '../qsworks/qsWorksUtil.js';

const tone = (n) => {
  if (/revis|overdue|delay/i.test(n.type)) return 'qsw-alert-rust';
  if (/due|allot/i.test(n.type)) return 'qsw-alert-amber';
  return '';
};

export default function NotificationsTab({ params, onAction }) {
  const q = useQsList('myNotifications', params);
  const items = q.data?.items ?? [];
  return (
    <Panel title="Notifications">
      <Loading query={q} />
      {items.map((n) => (
        <div key={n._id} className={`qsw-alert-row ${tone(n)}`}>
          {n.title}{n.detail ? ` – ${n.detail}` : ''} <span className="qsw-sub">{fmtAt(n.createdAt)}</span>
          {n.link?.view === 'my-qs-works' && n.link.id && <> <button type="button" className="qsw-link" onClick={() => onAction('detail', n.link.id)}>Open</button></>}
        </div>
      ))}
      {q.data && !items.length && <p className="qsw-empty">No notifications.</p>}
    </Panel>
  );
}
