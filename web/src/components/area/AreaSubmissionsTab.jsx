import Panel from '../Panel.jsx';
import { STAGES, STATUS_LABEL, periodLabel } from '../../lib/areaRules.js';
import { Empty, Status, Sub, SvcTag } from './areaUi.jsx';
import { canSend, fdate, inFilters, isAwaiting, isNotSent } from './areaFormat.js';

// 22 Dec 2026: one row per project, department, stage and reporting period, with workflow actions.
const CHIPS = [
  ['All', 'All', () => true],
  ['attention', 'Needs attention', (x) => x.status === 'returned' || x.overdue],
  ['submitted', 'Awaiting review', (x) => isAwaiting(x.status)],
  ['open', 'Not yet submitted', (x) => isNotSent(x.status)],
  ['approved', 'Approved', (x) => x.status === 'approved'],
];
const MATCH = {
  ...Object.fromEntries(CHIPS.map(([key, , test]) => [key, test])),
  overdue: (x) => x.overdue,
  returned: (x) => x.status === 'returned',
};
const order = (x) => (x.overdue ? 0 : x.status === 'returned' ? 1 : isAwaiting(x.status) ? 2 : x.status === 'approved' ? 4 : 3);

export default function AreaSubmissionsTab({ ctx, subStatus, setSubStatus }) {
  const { rules, access, state, filters, scopeProjects } = ctx;
  const scoped = ctx.expected.filter((x) => scopeProjects.includes(x.project) && inFilters(filters, x));
  const list = scoped.filter(MATCH[subStatus] ?? MATCH.All)
    .sort((a, b) => order(a) - order(b)
      || ctx.projectName(a.project).localeCompare(ctx.projectName(b.project))
      || STAGES.indexOf(b.stage) - STAGES.indexOf(a.stage)
      || b.period.localeCompare(a.period));
  const activeChip = ['overdue', 'returned'].includes(subStatus) ? 'attention' : subStatus;
  const dueDay = state.configs[scopeProjects[0]]?.constructionDueDay ?? 7;
  const act = (label, dialog, tone = '') => <button type="button" className={`approve-btn ${tone}`} onClick={() => ctx.open(dialog)}>{label}</button>;

  return (
    <>
      <div className="subtabs">
        {CHIPS.map(([key, label, test]) => (
          <button key={key} type="button" className={`subtab-btn${activeChip === key ? ' active' : ''}`} aria-pressed={activeChip === key} onClick={() => setSubStatus(key)}>
            {label} <span className="pas-count">{scoped.filter(test).length}</span>
          </button>
        ))}
      </div>
      <Panel
        title="Department submissions"
        sub={`One row per project, service, stage and reporting period. A department’s submission never completes another department’s. Construction reports are due on day ${dueDay} of the following month.`}
      >
        <div className="pas-scroll">
          <table className="data fu-stack">
            <thead><tr><th>Project</th><th>Department</th><th>Assigned person</th><th>Stage</th><th>Reporting period</th><th>Status</th><th>Deadline</th><th>Submitted</th><th /></tr></thead>
            <tbody>
              {list.map((x) => (
                <tr key={x.key}>
                  <td data-label="Project">{ctx.projectName(x.project)}<Sub>{ctx.projectCode(x.project)}</Sub></td>
                  <td data-label="Department"><SvcTag service={x.service} /></td>
                  <td data-label="Assigned person">{x.submission?.submittedByName || ctx.state.leads?.[x.project]?.[x.service] || '—'}</td>
                  <td data-label="Stage">{x.stage}</td>
                  <td data-label="Reporting period">{periodLabel(x.period)}</td>
                  <td data-label="Status">
                    <Status status={x.effective} text={x.overdue ? `Overdue · ${STATUS_LABEL[x.status]}` : undefined} />
                    {x.status === 'returned' && x.submission?.comment && <div className="pas-sub pas-wrap">{x.submission.comment}</div>}
                  </td>
                  <td data-label="Deadline" className="pas-code">{fdate(x.deadline)}</td>
                  <td data-label="Submitted" className="pas-code">{fdate(x.submission?.submittedAt)}</td>
                  <td data-label="">
                    <div className="pas-actions">
                      {canSend(rules, access, x) && act(x.status === 'returned' ? 'Resubmit' : 'Submit', { type: 'submit', key: x.key })}
                      {rules.canApprove(access, x.service) && isAwaiting(x.status) && <>
                        {act('Approve', { type: 'action', action: 'approve', key: x.key }, 'ok')}
                        {act('Return', { type: 'action', action: 'return', key: x.key }, 'danger')}
                      </>}
                      {access.role === 'admin' && isAwaiting(x.status) && act('Reopen', { type: 'action', action: 'reopen', key: x.key })}
                      {act('View', { type: 'viewSub', key: x.key })}
                    </div>
                  </td>
                </tr>
              ))}
              {!list.length && <Empty colSpan={9}>No submissions in this view.</Empty>}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
