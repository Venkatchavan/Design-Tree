// 22 Dec 2026: My Works tab (spec 4.1): revisions first, then the works with filters.
import { useState } from 'react';
import Panel from '../Panel.jsx';
import StatusPill from '../StatusPill.jsx';
import { ITEM_STATUSES, STATUS_TONE, isItemOpen, itemLabel } from '../../lib/qsWorkRules.js';
import { Bar } from '../qsworks/QsWorksCommon.jsx';
import { fmt } from '../qsworks/qsWorksUtil.js';
import WorkActions from './WorkActions.jsx';
import { dueSoon, targetPassed, workLabel } from './workView.js';

function SentBack({ items, readOnly, onAction }) {
  if (!items.length) return null;
  return (
    <Panel title={<>Sent back for revision <span className="qsw-count">{items.length}</span></>} sub="Correct these first, then resubmit.">
      {items.map((i) => (
        <div key={i._id} className="mqw-revise">
          <div>
            <button type="button" className="qsw-link" onClick={() => onAction('detail', i._id)}>{workLabel(i)}</button>
            <span className="qsw-sub"> · {i.project?.name} · R{i.revisionNo}</span>
            <div className="mqw-remark">QS Head: {i.headRemark}</div>
          </div>
          <WorkActions item={i} readOnly={readOnly} onAction={onAction} />
        </div>
      ))}
    </Panel>
  );
}

function DelayStatus({ item }) {
  if (item.delayUnexplained) return <span className="qsw-overdue">Delay not explained</span>;
  if (item.delay && isItemOpen(item)) return <>{item.delay.reason}<div className="qsw-sub">expected {fmt(item.delay.expected)}</div></>;
  return '—';
}

export default function MyWorksTab({ items, readOnly, onAction }) {
  const [project, setProject] = useState('');
  const [status, setStatus] = useState('Open');
  const [search, setSearch] = useState('');
  const projects = [...new Map(items.map((i) => [i.project?._id, i.project])).values()];
  const needle = search.trim().toLowerCase();
  // The server sends revisions first, then overdue, then by target date.
  const rows = items.filter((i) => (!project || i.project?._id === project)
    && (!status || (status === 'Open' ? isItemOpen(i) : i.status === status))
    && (!needle || [workLabel(i), i.stage, i.project?.name, i.project?.code].some((v) => String(v ?? '').toLowerCase().includes(needle))));
  return (
    <>
      <SentBack items={items.filter((i) => i.status === 'Revise')} readOnly={readOnly} onAction={onAction} />
      <Panel title="My works" sub="Sorted by what needs attention first: revisions, overdue, then target date.">
        <div className="mqw-filters">
          <label className="qsw-filter"><span className="qsw-filter-label">Project</span>
            <select className="filter-select" value={project} onChange={(e) => setProject(e.target.value)}>
              <option value="">All projects</option>
              {projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </select></label>
          <label className="qsw-filter"><span className="qsw-filter-label">Status</span>
            <select className="filter-select" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="Open">Open (not approved)</option>
              <option value="">All</option>
              {ITEM_STATUSES.filter((s) => s !== 'N.A.').map((s) => <option key={s}>{s}</option>)}
            </select></label>
          <label className="qsw-filter"><span className="qsw-filter-label">Search</span>
            <input type="search" className="form-input" placeholder="Work or project" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        </div>
        {!rows.length ? <p className="qsw-empty">{items.length ? 'No works match the filters.' : 'No works have been allotted to you yet.'}</p> : (
          <div className="qsw-scroll">
            <table className="data fu-stack">
              <thead><tr><th>Project</th><th>Work</th><th>Start</th><th>Target</th><th>Status</th><th>Progress</th><th>Instructions / QS Head remarks</th><th>Delay status</th><th>Actions</th></tr></thead>
              <tbody>
                {rows.map((i) => (
                  <tr key={i._id} className="row-click" onClick={() => onAction('detail', i._id)}>
                    <td data-label="Project">{i.project?.name}<div className="qsw-sub">{i.project?.code}</div></td>
                    <td data-label="Work" className="qsw-wrap">
                      <button type="button" className="qsw-link" onClick={(e) => { e.stopPropagation(); onAction('detail', i._id); }}>{workLabel(i)}</button>
                      <div className="qsw-sub">{i.stage}</div>
                    </td>
                    <td data-label="Start">{fmt(i.startDate)}</td>
                    <td data-label="Target">
                      <span className={targetPassed(i) ? 'qsw-overdue' : undefined}>{fmt(i.targetDate)}</span>
                      {targetPassed(i) && <div className="qsw-overdue qsw-sub">{i.daysLate} days late</div>}
                      {dueSoon(i) && <div className="qsw-warn">Due soon</div>}
                    </td>
                    <td data-label="Status"><StatusPill tone={STATUS_TONE[i.status]}>{itemLabel(i)}</StatusPill></td>
                    <td data-label="Progress">
                      <Bar value={i.progress} />
                      <div className="qsw-sub">{i.progress}% · {i.hours} h</div>
                    </td>
                    <td data-label="Instructions / QS Head remarks" className="qsw-wrap">
                      {i.instructions}
                      {i.headRemark && <div className="mqw-remark">QS Head: {i.headRemark}</div>}
                      {!i.instructions && !i.headRemark && '—'}
                    </td>
                    <td data-label="Delay status"><DelayStatus item={i} /></td>
                    <td data-label="Actions" onClick={(e) => e.stopPropagation()}><WorkActions item={i} readOnly={readOnly} onAction={onAction} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
