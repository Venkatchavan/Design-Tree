import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { billingApi } from '../lib/phase3Api.js';
import { dateOnly, calendarDays, today, varianceLabel } from '../lib/stageTimeline.js';
import { ALL_SERVICES, coversStageService } from '../lib/allServices.js';
import Panel from './Panel.jsx';
import Modal from './Modal.jsx';
const NAMES = {
  CD: 'Concept Design',
  SD: 'Schematic Design',
  DD: 'Design Development',
  TD: 'Tender Design',
  GFC: 'Sub Structure',
  'GFC-SUPER': 'Super Structure'
};
// 04 Dec 2026: GFC is tracked as GFC – Sub Structure and GFC – Super Structure.
const stageLabel = stage => stage === 'GFC-SUPER' ? 'GFC – Super Structure' : `${stage} – ${NAMES[stage] ?? stage}`;
const stageShort = stage => stage === 'GFC-SUPER' ? 'GFC Super' : stage === 'GFC' ? 'GFC Sub' : stage;
const COLORS = {
  red: '#a12c28',
  green: '#1b6b49',
  amber: '#8c5900',
  blue: '#245d9c',
  grey: '#666'
};
function Chip({
  metrics
}) {
  return <span style={{
    color: COLORS[metrics.color],
    fontWeight: 600
  }}>{metrics.label}</span>;
}
function Approval({
  row,
  onProgress,
  busy
}) {
  // 09 Dec 2026: TL / PTL → SPOC. The SPOC's approval completes the stage (stored
  // as 'TD Approved'); a legacy 'SPOC Confirmed' row is completed by the SPOC's next click.
  const n = row.confirmationStatus === 'PTL Requested' ? 1 : ['SPOC Confirmed', 'TD Approved'].includes(row.confirmationStatus) ? 2 : 0;
  const status = row.confirmationStatus === 'PTL Requested' ? 'PTL Completed · awaiting SPOC' : !row.confirmationStatus || row.confirmationStatus === 'None' ? (row.progressStatus || 'Not started') : row.confirmationStatus === 'SPOC Confirmed' ? 'SPOC approved · completing' : row.confirmationStatus === 'TD Approved' ? 'Completed' : row.confirmationStatus;
  // One compact line of steps (never wraps per step), with the status underneath.
  return <div className="stage-approval">
    <span className="stage-approval-steps" role="img" aria-label={`${n} of 2 approvals: ${status}`}>{['TL', 'SPOC'].map((label, i) => <span key={label} className={`stage-approval-step${n > i ? ' is-done' : ''}`}>
      {i > 0 && <span className="stage-approval-link" aria-hidden="true" />}
      <span className="stage-approval-dot" aria-hidden="true" />{label}
    </span>)}</span>
    {onProgress && row.permissions?.progress ? <select className="filter-select" aria-label={`${row.service} ${stageLabel(row.stage)} stage status`} disabled={busy} value={row.progressStatus || ''} onChange={e => onProgress(row, e.target.value)}>
      <option value="" disabled>Not started</option>
      <option value="Started">Started</option>
      <option value="In progress">In progress</option>
      <option value="Completed" disabled={!row.startDate || !row.plannedCompletion}>{row.startDate && row.plannedCompletion ? 'Completed' : 'Completed (set dates first)'}</option>
    </select> : <small className="stage-approval-status">{status}</small>}
  </div>;
}
export default function StageTimelinePanel({
  projectId,
  showSummaries = true,
  serviceFilter = false
}) {
  const qc = useQueryClient();
  const [dialog, setDialog] = useState(null);
  const [svc, setSvc] = useState('');
  const list = useQuery({
    queryKey: ['stage-approvals', projectId],
    queryFn: () => billingApi.timeline(projectId),
    enabled: !!projectId
  });
  const save = useMutation({
    mutationFn: billingApi.saveStage,
    onSuccess: result => {
      for (const key of ['stage-approvals', 'project-stages', 'billing-status-stages', 'billing-stages', 'notifications']) qc.invalidateQueries({
        queryKey: [key]
      });
      // Only a PTL / TD / ATD who can set dates is asked to plan the next stage.
      if (result.nextStage?.canPlan) {
        const target = result.nextStage;
        setDialog({
          mode: 'plan',
          row: {
            ...target,
            __v: target.expectedVersion
          },
          startDate: dateOnly(target.startDate) || target.defaultStartDate || '',
          plannedCompletion: dateOnly(target.plannedCompletion),
          reason: '',
          heading: `${stageLabel(result.item.stage)} completed — Plan the ${stageLabel(target.stage)} stage`,
          previous: target.previousActualCompletion
        });
      } else setDialog(null);
    }
  });
  const allRows = list.data?.items ?? [],
    rows = serviceFilter && svc ? allRows.filter(r => coversStageService(svc, r.service)) : allRows,
    summaries = list.data?.summaries ?? [];
  function openPlan(row) {
    save.reset();
    setDialog({
      mode: 'plan',
      row,
      startDate: dateOnly(row.startDate) || row.planningTarget?.defaultStartDate || '',
      plannedCompletion: dateOnly(row.plannedCompletion),
      reason: '',
      heading: `${row.baselineCompletion ? 'Revise' : 'Plan'} the ${stageLabel(row.stage)} stage`,
      previous: row.planningTarget?.previousActualCompletion
    });
  }
  function submit(event) {
    event.preventDefault();
    const {
      row,
      mode
    } = dialog;
    save.mutate({
      project: projectId,
      service: row.service,
      stage: row.stage,
      expectedVersion: row.__v ?? 0,
      ...(mode === 'plan' ? {
        planDates: true,
        startDate: dialog.startDate,
        plannedCompletion: dialog.plannedCompletion,
        ...(row.baselineCompletion ? {
          reason: dialog.reason
        } : {})
      } : {
        requestCompletion: true,
        actualCompletion: dialog.actualCompletion
      })
    });
  }
  function act(row, action, value = true) {
    save.reset();
    save.mutate({
      project: projectId,
      service: row.service,
      stage: row.stage,
      expectedVersion: row.__v ?? 0,
      [action]: value
    });
  }
  // PTL stage status: Started / In progress are saved directly; Completed opens the
  // existing completion submission, which the SPOC then approves.
  function setProgress(row, value) {
    if (value === 'Completed') {
      save.reset();
      setDialog({
        mode: 'submit',
        row,
        actualCompletion: today(),
        heading: `Submit ${stageLabel(row.stage)} completion`
      });
      return;
    }
    act(row, 'progressStatus', value);
  }
  function action(row) {
    // A fully approved stage shows as Completed (it used to show a bare dash).
    if (row.confirmationStatus === 'TD Approved' || row.billingReadiness === 'Billed') return <span style={{ color: COLORS.green, fontWeight: 600 }}>Completed{row.billingReadiness === 'Billed' ? ' · Billed' : ''}</span>;
    if (!row.isCurrent) return <span>Awaiting {stageShort(row.currentStage)}</span>;
    const p = row.permissions;
    if (!row.startDate || !row.plannedCompletion) return p.plan ? <button type="button" className="approve-btn" onClick={() => openPlan(row)}>Set dates</button> : <span>Dates not set · TL to set</span>;
    if (p.request) return <button type="button" className="btn-primary" disabled={save.isPending} onClick={() => {
      save.reset();
      setDialog({
        mode: 'submit',
        row,
        actualCompletion: today(),
        heading: `Submit ${stageLabel(row.stage)} completion`
      });
    }}>Mark complete</button>;
    if (p.confirm) return <button type="button" className="btn-primary" disabled={save.isPending} onClick={() => act(row, 'confirmCompletion')}>SPOC approve (completes stage)</button>;
    if (['PTL Requested', 'SPOC Confirmed'].includes(row.confirmationStatus)) return <span>Awaiting SPOC approval</span>;
    return '—';
  }
  const duration = dialog?.mode === 'plan' ? calendarDays(dialog.plannedCompletion, dialog.startDate) : null;
  // 19 Dec 2026: the project-detail approvals table drops the summary chips and gets a Service dropdown.
  const svcActions = serviceFilter ? <select className="filter-select" aria-label="Service" value={svc} onChange={e => setSvc(e.target.value)}><option value="">Services: all</option>{ALL_SERVICES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}{[...new Set(allRows.map(r => r.service))].filter(s => !ALL_SERVICES.some(a => coversStageService(a.value, s))).map(s => <option key={s} value={s}>{s}</option>)}</select> : undefined;
  return <Panel title="Stage completion approvals" actions={svcActions} sub="The TL / PTL sets each stage's start and target completion dates (visible to the whole project team) and marks the stage Started / In progress / Completed → the assigned SPOC approves, which completes the stage and emails Billing. Dates and variance use calendar days.">
    {list.isLoading && <p role="status">Loading stage timeline…</p>}
    {list.isError && <p role="alert">{list.error.message}</p>}
    {save.isError && !dialog && <p role="alert">{save.error.message}</p>}
    {/* Per-service summary strip (one per service), styled so it never reads as a table row. */}
    {showSummaries && summaries.length > 0 && <div className="stage-summaries">{summaries.map(s => <div key={s.service} className="stage-summary" role="group" aria-label={`${s.service} stage summary`}>
      <span className="stage-summary-service">{s.service}</span>
      {[['Stages completed', `${s.completed} / ${s.total}`], ['On time / early', s.onTime], ['Delayed', s.delayed], ['Net variance', `${s.netVariance} d`], ['Original baseline', `${s.baselineNetVariance} d`], ['Current stage', `${s.currentStage ? stageShort(s.currentStage) : 'All completed'}${s.currentStatus && s.currentStatus !== '—' ? ` · ${s.currentStatus}` : ''}`]].map(([label, value]) => <span key={label} className="stage-summary-stat"><span>{label}</span><b>{value}</b></span>)}
    </div>)}</div>}
    {list.data?.project?.servicesDerived && <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>No services are saved on this project, so the stages are shown for {summaries.map(s => s.service).join(', ')}. Admin can set the project's services to narrow this.</p>}
    {!list.isLoading && !list.isError && rows.length === 0 && <p>{svc && allRows.length > 0 ? 'No stages for this service on this project.' : 'No services or stages on this project yet.'}</p>}
    {rows.length > 0 && <div style={{
      overflowX: 'auto'
    }}><table className="data stage-timeline"><thead><tr>{['Service', 'Stage', 'PTL / SPOC', 'Start Date', 'Planned Completion', 'Actual Completion', 'Variance', 'Complete Stage'].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={`${row.service}-${row.stage}`} data-service={row.service} data-stage={row.stage} aria-current={row.isCurrent ? 'step' : undefined} style={row.isCurrent ? {
            background: '#eef5ff'
          } : undefined}>
      <td>{row.service}</td><td>{stageLabel(row.stage)}</td><td><Approval row={row} onProgress={setProgress} busy={save.isPending} /></td>
      <td>{dateOnly(row.startDate) || (row.planningTarget.previousStage ? `Set on ${stageShort(row.planningTarget.previousStage)} completion` : 'Dates not set')}</td>
      <td>{dateOnly(row.plannedCompletion) || '—'}{row.metrics.plannedDuration !== null && <small style={{
                display: 'block'
              }}>{row.metrics.plannedDuration} d planned</small>}{row.plannedCompletion && row.permissions.plan && <button type="button" className="approve-btn" onClick={() => openPlan(row)}>Edit dates</button>}</td>
      <td>{dateOnly(row.actualCompletion) || '—'}{row.metrics.actualDuration !== null && <small style={{
                display: 'block'
              }}>{row.metrics.actualDuration} d taken</small>}</td>
      <td><Chip metrics={row.metrics} />{row.baselineCompletion && dateOnly(row.baselineCompletion) !== dateOnly(row.plannedCompletion) && <small style={{
                display: 'block'
              }}>Original baseline {dateOnly(row.baselineCompletion)}: {row.actualCompletion ? varianceLabel(row.actualCompletion, row.baselineCompletion) : 'submission pending'}</small>}{row.planRevisions?.length > 0 && <details><summary>{row.planRevisions.length} revision(s)</summary>{row.planRevisions.map((rev, i) => <p key={i}>{dateOnly(rev.at)}: {dateOnly(rev.previousPlannedCompletion)} → {dateOnly(rev.plannedCompletion)} · {rev.reason}</p>)}</details>}</td>
      <td>{action(row)}</td>
    </tr>)}</tbody></table></div>}
    {dialog && <Modal title={dialog.heading} onClose={() => {
      if (!save.isPending) setDialog(null);
    }}><form onSubmit={submit}>
      <p>{dialog.row.service} · {stageLabel(dialog.row.stage)}</p>
      {dialog.mode === 'plan' ? <>
        <p>Previous stage submission: {dateOnly(dialog.previous) || 'Unknown / not recorded'}</p>
        <label className="form-row">Start Date<input className="form-input" type="date" required min={dateOnly(dialog.previous) || undefined} value={dialog.startDate} onChange={e => setDialog({
              ...dialog,
              startDate: e.target.value
            })} /></label>
        <label className="form-row">Expected Completion Date<input className="form-input" type="date" required min={dialog.startDate || undefined} value={dialog.plannedCompletion} onChange={e => setDialog({
              ...dialog,
              plannedCompletion: e.target.value
            })} /></label>
        <p aria-live="polite">Planned duration: {duration !== null ? `${duration} days (${(duration / 7).toFixed(1)} weeks)` : 'Enter both dates'}</p>
        {dialog.row.baselineCompletion && <><p>Locked original baseline: {dateOnly(dialog.row.baselineCompletion)}</p><label className="form-row">Revision reason<input className="form-input" required value={dialog.reason} onChange={e => setDialog({
                ...dialog,
                reason: e.target.value
              })} /></label></>}
      </> : <>
        <label className="form-row">Actual Completion Date<input className="form-input" type="date" required min={dateOnly(dialog.row.startDate)} max={today()} value={dialog.actualCompletion} onChange={e => setDialog({
              ...dialog,
              actualCompletion: e.target.value
            })} /></label>
        <p aria-live="polite">Variance: {varianceLabel(dialog.actualCompletion, dialog.row.plannedCompletion)}</p>
      </>}
      {save.isError && <p role="alert">{save.error.message} Refresh the timeline if another user changed this stage.</p>}
      <div style={{
          display: 'flex',
          gap: 10,
          marginTop: 12
        }}><button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : dialog.mode === 'plan' ? 'Save dates' : 'Submit completion'}</button><button type="button" className="approve-btn" disabled={save.isPending} onClick={() => setDialog(null)}>{dialog.mode === 'plan' ? 'Remind me later' : 'Cancel'}</button></div>
    </form></Modal>}
  </Panel>;
}
