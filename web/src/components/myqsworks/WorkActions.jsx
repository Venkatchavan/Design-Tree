// 22 Dec 2026: Start / Log work / Submit / Resubmit / Explain delay for one work (spec 3 and 4.1).
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { ErrorLine } from '../qsworks/QsWorksCommon.jsx';
import { useQsAction } from '../qsworks/qsWorksUtil.js';
import { canExplainDelay } from './workView.js';

export default function WorkActions({ item, readOnly, onAction }) {
  const start = useQsAction(() => qsWorksApi.startWork(item._id));
  if (item.locked) return item.status === 'Approved' ? null : <div className="mqw-muted">Read-only: request {item.request?.status}</div>;
  if (readOnly) return null;
  const button = (kind, label, cls = 'approve-btn') => (
    <button type="button" className={cls} onClick={(e) => { e.stopPropagation(); onAction(kind, item._id); }}>{label}</button>
  );
  return (
    <div className="mqw-actions">
      {item.status === 'Not started' && (
        <button type="button" className="approve-btn" disabled={start.isPending} onClick={(e) => { e.stopPropagation(); start.mutate(); }}>
          {start.isPending ? 'Starting…' : 'Start'}
        </button>
      )}
      {['In progress', 'Revise'].includes(item.status) && button('log', 'Log work')}
      {item.status === 'In progress' && button('submit', 'Submit for check', 'btn-primary')}
      {item.status === 'Revise' && button('submit', 'Resubmit', 'btn-primary')}
      {canExplainDelay(item) && button('delay', item.delay ? 'Update delay' : 'Explain delay')}
      <ErrorLine error={start.error} />
    </div>
  );
}
