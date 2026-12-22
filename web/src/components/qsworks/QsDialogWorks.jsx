// 22 Dec 2026: the 39 works of one request, grouped by stage, inside the project dialog (spec 5.6).
import { useState } from 'react';
import StatusPill from '../StatusPill.jsx';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { QS_WORK_STAGES, STATUS_TONE, isItemOpen, itemLabel } from '../../lib/qsWorkRules.js';
import QsCheckActions, { QsItemMessage } from './QsItemActions.jsx';
import { ErrorLine, LinkText } from './QsWorksCommon.jsx';
import { fmt, fmtAt, useQsAction } from './qsWorksUtil.js';
import { bulkText } from './qsAllotUtil.js';

function EngineerPick({ engineers, value, onChange, label, placeholder }) {
  return (
    <select className="filter-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {engineers.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}
    </select>
  );
}

// "Allot all un-allotted works" and "Allot stage".
function BulkAllot({ requestId, engineers, workNos, placeholder, button, label, primary }) {
  const [engineer, setEngineer] = useState('');
  const allot = useQsAction(() => qsWorksApi.allot({ request: requestId, workNos, engineer }), { onDone: () => setEngineer('') });
  return (
    <div className="qsw-actions">
      <div className="qsw-row">
        <EngineerPick engineers={engineers} value={engineer} onChange={setEngineer} label={label} placeholder={placeholder} />
        <button type="button" className={primary ? 'btn-primary' : 'approve-btn'} disabled={allot.isPending || !engineer || !workNos.length} onClick={() => allot.mutate()}>
          {allot.isPending ? 'Allotting…' : button}
        </button>
      </div>
      {allot.data && <div className="qsw-saved" role="status">{bulkText(allot.data)}</div>}
      <ErrorLine error={allot.error} />
    </div>
  );
}

function WorkRow({ item, requestId, engineers, messages, editable, isHead }) {
  const allot = useQsAction((patch) => qsWorksApi.allot({ request: requestId, workNos: [item.workNo], ...patch }));
  const open = isItemOpen(item);
  const current = item.engineer?._id ?? '';
  const listed = engineers.some((e) => e._id === current);
  return (
    <tr>
      <td data-label="Work" className="qsw-wrap">
        {item.workNo} {item.name}
        {item.instructions && <div className="qsw-sub">Instructions: {item.instructions}</div>}
        {item.engineerNote && <div className="qsw-sub">Engineer: {item.engineerNote}</div>}
        {item.outputLink && <div className="qsw-sub">Output: <LinkText link={item.outputLink} /></div>}
        {item.selfCheckedAt && <div className="qsw-saved">✓ Self-checked by engineer · {fmtAt(item.selfCheckedAt)}</div>}
        {item.lateReason && <div className="qsw-overdue qsw-sub">Late reason: {item.lateReason}</div>}
        {item.delay && <div className="qsw-warn">Delay: {item.delay.reason} · expected {fmt(item.delay.expected)} – {item.delay.details}</div>}
        {item.delayUnexplained && <div className="qsw-overdue qsw-sub">Delay not explained</div>}
        {item.headRemark && <div className="qsw-overdue qsw-sub">QS Head remark: {item.headRemark}</div>}
        {messages.map((m) => <div key={m._id} className="qsw-sub"><b>{m.fromName}</b> · {fmtAt(m.at)}: {m.text}</div>)}
      </td>
      <td data-label="QS engineer">
        {editable && open ? (
          <select className="filter-select qsw-row-input" aria-label={`${item.workNo} engineer`} disabled={allot.isPending}
            value={allot.isPending && allot.variables.engineer !== undefined ? allot.variables.engineer ?? '' : current}
            onChange={(e) => allot.mutate({ engineer: e.target.value || null })}>
            <option value="">— not allotted —</option>
            {current && !listed && <option value={current}>{item.engineer.name}</option>}
            {engineers.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}
          </select>
        ) : (item.engineer?.name || '— not allotted —')}
      </td>
      <td data-label="Target">
        <span className={item.overdue ? 'qsw-overdue' : undefined}>{fmt(item.targetDate)}</span>
        {item.hours > 0 && <div className="qsw-sub">{item.hours} h logged</div>}
      </td>
      <td data-label="Status">
        <StatusPill tone={STATUS_TONE[item.status]}>{itemLabel(item)}</StatusPill>
        {item.revisionNo > 0 && <div className="qsw-sub">Revision R{item.revisionNo}</div>}
      </td>
      {isHead && (
        <td data-label="Actions">
          {editable && <QsCheckActions item={item} />}
          {editable && item.status === 'Not started' && <button type="button" className="qsw-link" disabled={allot.isPending} onClick={() => allot.mutate({ required: false })}>Mark N.A.</button>}
          {editable && item.status === 'N.A.' && <button type="button" className="qsw-link" disabled={allot.isPending} onClick={() => allot.mutate({ required: true })}>Restore</button>}
          {editable && item.engineer && <QsItemMessage item={item} />}
          <ErrorLine error={allot.error} />
        </td>
      )}
    </tr>
  );
}

export default function QsDialogWorks({ requestId, works, engineers, messages, editable, isHead }) {
  const applicable = works.filter((i) => i.status !== 'N.A.');
  const unallotted = works.filter((i) => isItemOpen(i) && !i.engineer).map((i) => i.workNo);
  return (
    <section>
      <div className="qsw-section-head">
        <h3>QS works <span className="qsw-sub">{applicable.filter((i) => i.status === 'Approved').length}/{applicable.length} approved</span></h3>
        {editable && (
          <BulkAllot requestId={requestId} engineers={engineers} workNos={unallotted} primary
            label="Engineer for all un-allotted works" placeholder="Choose engineer…" button="Allot all un-allotted works" />
        )}
      </div>
      <p className="qsw-muted">The QS Head allots each work to an engineer (or marks it N.A.). The engineer starts and submits it; the QS Head approves or asks to revise with remarks.</p>
      {QS_WORK_STAGES.map((stage) => {
        const rows = works.filter((i) => i.stageNo === stage.no);
        if (!rows.length) return null;
        const inScope = rows.filter((i) => i.status !== 'N.A.');
        return (
          <div key={stage.no} className="qsw-work-group">
            <div className="qsw-work-group-head">
              <span>{stage.no}. {stage.name} <span className="qsw-sub">{inScope.filter((i) => i.status === 'Approved').length}/{inScope.length} approved</span></span>
              {editable && (
                <BulkAllot requestId={requestId} engineers={engineers} workNos={rows.filter(isItemOpen).map((i) => i.workNo)}
                  label={`Engineer for stage ${stage.no}`} placeholder="Allot stage to…" button="Allot stage" />
              )}
            </div>
            <div className="qsw-scroll">
              <table className="data fu-stack">
                <thead><tr><th>Work</th><th>QS engineer</th><th>Target</th><th>Status</th>{isHead && <th>Actions</th>}</tr></thead>
                <tbody>
                  {rows.map((i) => (
                    <WorkRow key={i._id} item={i} requestId={requestId} engineers={engineers} editable={editable} isHead={isHead}
                      messages={messages.filter((m) => m.itemId === i._id)} />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </section>
  );
}
