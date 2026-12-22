// 22 Dec 2026: Pending & Follow-ups tab (spec 5.7).
import Panel from '../Panel.jsx';
import QsFollowUps, { FollowUpAddForm } from './QsFollowUps.jsx';
import { HowItWorks, Loading } from './QsWorksCommon.jsx';
import { HOW, fmt, useQsList } from './qsWorksUtil.js';

// The right-hand note of each row: what makes it pending in that list.
function detail(key, kind, x) {
  if (kind === 'item') return `${x.workNo} · ${x.engineer?.name ?? '—'} · target ${fmt(x.targetDate)}`;
  if (key === 'new') return `from ${x.allocatedBy?.name ?? '—'} · ${fmt(x.allocatedOn)}`;
  if (key === 'toReturn') return `to ${x.allocatedBy?.name ?? '—'}`;
  if (key === 'returned') return `${x.allocatedBy?.name ?? '—'} · ${fmt(x.returnedOn)}`;
  if (x.daysLate) return `${x.daysLate} days late`;
  if (x.awaitingInput) return x.awaitingInput;
  return fmt(x.requiredBy);
}

export default function QsPendingTab({ params, meta, onOpen }) {
  const q = useQsList('pending', params);
  const all = useQsList('overview', params);
  const d = q.data;
  const isHead = meta.level === 'head';
  const requests = all.data?.items ?? [];
  return (
    <>
      <HowItWorks text={HOW.pending} />
      <Loading query={q} />
      {d && (
        <>
          <div className="qsw-list-grid">
            {d.lists.map((list) => (
              <Panel key={list.key} title={<>{list.label} <span className="qsw-count">{list.items.length}</span></>}>
                <div className="qsw-list-scroll">
                  {list.items.map((x) => (
                    <div key={x._id} className="qsw-list-item">
                      <button type="button" className="qsw-link" onClick={() => onOpen(x.requestId)}>{x.project?.name}</button>
                      <span className="qsw-list-right">{detail(list.key, list.kind, x)}</span>
                    </div>
                  ))}
                  {!list.items.length && <p className="qsw-empty">Nothing.</p>}
                </div>
              </Panel>
            ))}
          </div>
          <Panel title="Follow-up log" sub="Created automatically when a work is sent back or design input is awaited; closes on resubmission.">
            {isHead && <FollowUpAddForm projects={requests.filter((r) => r.status !== 'Completed')} />}
            <QsFollowUps rows={d.followUps} showProject canEdit={isHead} onOpen={onOpen}
              canEscalate={(id) => !!requests.find((r) => r._id === id)?.can?.escalate} escalateTo={meta.escalateTo} />
          </Panel>
        </>
      )}
    </>
  );
}
