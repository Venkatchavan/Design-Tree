// 22 Dec 2026: Due Dates tab (spec 4.7).
import Panel from '../Panel.jsx';
import StatusPill from '../StatusPill.jsx';
import { STATUS_TONE, itemLabel } from '../../lib/qsWorkRules.js';
import { fmt } from '../qsworks/qsWorksUtil.js';
import { dueGroups, workLabel } from './workView.js';

export default function DueDatesTab({ items, onAction }) {
  return (
    <Panel>
      {dueGroups(items).map((group) => (
        <section key={group.label}>
          <h3 className="qsw-h3">{group.label} <span className="qsw-count">{group.items.length}</span></h3>
          {group.items.map((i) => (
            <div key={i._id} className="qsw-alert-row">
              <b>{fmt(i.targetDate)}</b> · <button type="button" className="qsw-link" onClick={() => onAction('detail', i._id)}>{workLabel(i)}</button> – {i.project?.name}{' '}
              <StatusPill tone={STATUS_TONE[i.status]}>{itemLabel(i)}</StatusPill>
            </div>
          ))}
          {!group.items.length && <p className="qsw-empty">Nothing.</p>}
        </section>
      ))}
    </Panel>
  );
}
