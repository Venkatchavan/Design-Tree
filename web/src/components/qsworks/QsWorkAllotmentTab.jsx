// 22 Dec 2026: Work Allotment sheet (spec 5.4). Every change saves at once through PUT /items/allot.
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import Panel from '../Panel.jsx';
import StatusPill from '../StatusPill.jsx';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { QS_WORK_STAGES, STATUS_TONE, isItemOpen, itemLabel } from '../../lib/qsWorkRules.js';
import { DtTag, ErrorLine, HowItWorks, Loading } from './QsWorksCommon.jsx';
import { HOW, dayValue, fmt, useQsAction, useQsList, useRefreshQs } from './qsWorksUtil.js';
import { bulkText } from './qsAllotUtil.js';

const LATE_NOTE = 'Target is later than the BOQ required-by date';
const isLate = (target, requiredBy) => !!target && !!requiredBy && target > dayValue(requiredBy);

// Bulk and stage saves report one line for the whole call.
function useBulk(requestId, onDone) {
  return useQsAction((body) => qsWorksApi.allot({ request: requestId, ...body }), { onDone });
}

function BulkFeedback({ save }) {
  return (
    <>
      {save.data && !save.isPending && <div className="qsw-saved" role="status">{bulkText(save.data)}</div>}
      <ErrorLine error={save.error} />
    </>
  );
}

function AllotRow({ request, item, engineers, editable }) {
  const [draft, setDraft] = useState({});
  const [status, setStatus] = useState(null);
  const refresh = useRefreshQs();
  // Saves of one row run one after another, so a quick second change is never dropped.
  const save = useMutation({
    scope: { id: `qsw-allot-${item._id}` },
    mutationFn: (patch) => qsWorksApi.allot({ request: request._id, workNos: [item.workNo], ...patch }),
    onMutate: () => setStatus(null),
    onSuccess: async (res, patch) => {
      await refresh();
      setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k, v]) => !(k in patch) || v !== patch[k])));
      setStatus({ saved: true });
    },
    onError: async (e, patch) => {
      await refresh();
      setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !(k in patch))));
      setStatus({ error: e.message });
    },
  });

  const saved = { startDate: dayValue(item.startDate), targetDate: dayValue(item.targetDate), instructions: item.instructions ?? '' };
  const value = (k) => draft[k] ?? saved[k];
  const commit = (k, el) => {
    const v = k === 'instructions' ? el.value.trim() : el.value;
    if (el.validity.badInput || v === saved[k]) return;
    save.mutate({ [k]: v });
  };
  const field = (k, label, type) => (
    <input type={type} className="form-input qsw-row-input" aria-label={`${item.workNo} ${label}`} value={value(k)}
      {...(type === 'text' ? { maxLength: 1000, placeholder: 'Instructions to engineer' } : {})}
      onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
      onBlur={(e) => commit(k, e.target)} />
  );
  const open = editable && isItemOpen(item);
  const current = item.engineer?._id ?? '';
  // Show the choice just made while it is being saved.
  const sending = save.isPending ? save.variables : {};
  const picked = sending.engineer !== undefined ? sending.engineer ?? '' : current;
  const late = isItemOpen(item) && isLate(value('targetDate'), request.requiredBy);
  return (
    <tr>
      <td data-label="Required">
        <input type="checkbox" aria-label={`${item.workNo} required`} checked={sending.required ?? item.status !== 'N.A.'}
          disabled={!editable || save.isPending || !['Not started', 'N.A.'].includes(item.status)}
          onChange={(e) => save.mutate({ required: e.target.checked })} />
      </td>
      <td data-label="Work" className="qsw-wrap">{item.workNo} {item.name}{item.hours ? <div className="qsw-sub">{item.hours} h logged</div> : null}</td>
      <td data-label="QS engineer">
        {open ? (
          <select className="filter-select qsw-row-input" aria-label={`${item.workNo} engineer`} value={picked} disabled={save.isPending}
            onChange={(e) => save.mutate({ engineer: e.target.value || null })}>
            <option value="">— not allotted —</option>
            {current && !engineers.some((e) => e._id === current) && <option value={current}>{item.engineer.name}</option>}
            {engineers.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}
          </select>
        ) : (item.engineer?.name || '—')}
      </td>
      <td data-label="Start date">{open ? field('startDate', 'start date', 'date') : fmt(item.startDate)}</td>
      <td data-label="Target date">
        {open ? field('targetDate', 'target date', 'date') : fmt(item.targetDate)}
        {late && <div className="qsw-warn">{LATE_NOTE}</div>}
      </td>
      <td data-label="Instructions">{open ? field('instructions', 'instructions', 'text') : (item.instructions || '—')}</td>
      <td data-label="Status">
        <StatusPill tone={STATUS_TONE[item.status]}>{itemLabel(item)}</StatusPill>
        <div role="status">
          {save.isPending && <div className="qsw-sub">Saving…</div>}
          {!save.isPending && status?.saved && <div className="qsw-saved">Saved</div>}
        </div>
        {status?.error && <div className="qsw-overdue qsw-sub" role="alert">{status.error}</div>}
      </td>
    </tr>
  );
}

function StageRows({ stage, rows, request, engineers, editable }) {
  const [pick, setPick] = useState({ engineer: '', targetDate: '' });
  const save = useBulk(request._id, () => setPick({ engineer: '', targetDate: '' }));
  const open = rows.filter(isItemOpen);
  const allRequired = rows.every((i) => i.status !== 'N.A.');
  const toggle = (required) => {
    const workNos = rows.filter((i) => i.status === (required ? 'N.A.' : 'Not started')).map((i) => i.workNo);
    if (workNos.length) save.mutate({ workNos, required });
  };
  return (
    <>
      <tr className="qsw-stage-row">
        <td data-label="Required">
          <input type="checkbox" aria-label={`Stage ${stage.no} required`} checked={allRequired}
            disabled={!editable || save.isPending || !rows.some((i) => ['Not started', 'N.A.'].includes(i.status))}
            onChange={(e) => toggle(e.target.checked)} />
        </td>
        <td data-label="Stage">{stage.no}. {stage.name}<BulkFeedback save={save} /></td>
        {editable ? (
          <>
            <td data-label="Allot stage to">
              <select className="filter-select qsw-row-input" aria-label={`Engineer for stage ${stage.no}`} value={pick.engineer} onChange={(e) => setPick({ ...pick, engineer: e.target.value })}>
                <option value="">Allot stage to…</option>
                {engineers.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}
              </select>
            </td>
            <td data-label="" />
            <td data-label="Stage target date">
              <input type="date" className="form-input qsw-row-input" aria-label={`Target date for stage ${stage.no}`} value={pick.targetDate} onChange={(e) => setPick({ ...pick, targetDate: e.target.value })} />
              {isLate(pick.targetDate, request.requiredBy) && <div className="qsw-warn">{LATE_NOTE}</div>}
            </td>
            <td data-label="" />
            <td data-label="">
              <button type="button" className="approve-btn" disabled={save.isPending || !pick.engineer || !open.length}
                onClick={() => save.mutate({ workNos: open.map((i) => i.workNo), engineer: pick.engineer, ...(pick.targetDate ? { targetDate: pick.targetDate } : {}) })}>Apply to stage</button>
            </td>
          </>
        ) : <td colSpan={5} data-label="" />}
      </tr>
      {rows.map((i) => <AllotRow key={i._id} request={request} item={i} engineers={engineers} editable={editable} />)}
    </>
  );
}

function BulkBar({ request, works, engineers }) {
  const [form, setForm] = useState({ engineer: '', startDate: '', targetDate: '' });
  const save = useBulk(request._id);
  const open = works.filter(isItemOpen);
  const unallotted = open.filter((i) => !i.engineer);
  const apply = (items) => save.mutate({
    workNos: items.map((i) => i.workNo),
    engineer: form.engineer,
    ...(form.startDate ? { startDate: form.startDate } : {}),
    ...(form.targetDate ? { targetDate: form.targetDate } : {}),
  });
  return (
    <div className="qsw-box">
      <div className="qsw-row qsw-end">
        <label className="qsw-filter"><span className="qsw-filter-label">Engineer</span>
          <select className="filter-select" value={form.engineer} onChange={(e) => setForm({ ...form, engineer: e.target.value })}>
            <option value="">Engineer…</option>
            {engineers.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}
          </select></label>
        <label className="qsw-filter"><span className="qsw-filter-label">Start</span>
          <input type="date" className="form-input" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></label>
        <label className="qsw-filter"><span className="qsw-filter-label">Target</span>
          <input type="date" className="form-input" value={form.targetDate} onChange={(e) => setForm({ ...form, targetDate: e.target.value })} /></label>
        <button type="button" className="btn-primary" disabled={save.isPending || !form.engineer || !unallotted.length} onClick={() => apply(unallotted)}>Apply to un-allotted works</button>
        <button type="button" className="approve-btn" disabled={save.isPending || !form.engineer || !open.length} onClick={() => apply(open)}>Apply to all required works</button>
      </div>
      {isLate(form.targetDate, request.requiredBy) && <div className="qsw-warn">{LATE_NOTE}</div>}
      <BulkFeedback save={save} />
    </div>
  );
}

function Sheet({ request, works, engineers, onOpen }) {
  const editable = !!request.can?.allot;
  return (
    <>
      <dl className="qsw-grid">
        <div><dt>Project <DtTag /></dt><dd>{request.project?.name}</dd></div>
        <div><dt>Code / WO <DtTag /></dt><dd>{[...new Set([request.project?.code, request.project?.workOrderNo])].filter(Boolean).join(' · ') || '—'}</dd></div>
        <div><dt>Branch · stage <DtTag /></dt><dd>{request.project?.branch || '—'} · {request.stage}</dd></div>
        <div><dt>From Str. TL</dt><dd>{request.allocatedBy?.name || '—'} · {fmt(request.allocatedOn)}</dd></div>
        <div><dt>BOQ required by</dt><dd className={request.overdue ? 'qsw-overdue' : undefined}>{fmt(request.requiredBy)}</dd></div>
        <div><dt>Status</dt><dd><StatusPill tone={STATUS_TONE[request.status]}>{request.status}</StatusPill></dd></div>
      </dl>
      <div className="qsw-filter-label">Instructions from Structural Design</div>
      <p className="qsw-pre">{request.scope || '—'}</p>
      <p className="qsw-muted">Current open works per engineer: {engineers.length ? engineers.map((e) => `${e.name} ${e.openWorks ?? 0}`).join(' · ') : 'No QS engineers found'}</p>
      <div className="qsw-row">
        <button type="button" className="qsw-link" onClick={() => onOpen(request._id)}>Open project detail</button>
      </div>
      {editable
        ? <BulkBar request={request} works={works} engineers={engineers} />
        : <p className="qsw-muted">This sheet is read-only for you in the request&apos;s current state.</p>}
      <div className="qsw-scroll">
        <table className="data fu-stack qsw-allot-table">
          <thead><tr><th>Required</th><th>Work</th><th>QS engineer</th><th>Start date</th><th>Target date</th><th>Instructions</th><th>Status</th></tr></thead>
          <tbody>
            {QS_WORK_STAGES.map((stage) => {
              const rows = works.filter((i) => i.stageNo === stage.no);
              return rows.length ? <StageRows key={stage.no} stage={stage} rows={rows} request={request} engineers={engineers} editable={editable} /> : null;
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

const toAllot = (r) => Number(!!r.can?.allot && r.counts?.unallotted > 0);

export default function QsWorkAllotmentTab({ params, meta, initialId, onOpen }) {
  const list = useQsList('overview', params);
  const requests = [...(list.data?.items ?? [])].sort((a, b) => toAllot(b) - toAllot(a) || String(a.requiredBy).localeCompare(String(b.requiredBy)));
  const [picked, setPicked] = useState(initialId ?? '');
  // Hold the first choice, so allotting its last work does not jump to another project.
  if (requests.length && !requests.some((r) => r._id === picked)) setPicked(requests[0]._id);
  const current = requests.find((r) => r._id === picked);
  const detail = useQuery({
    queryKey: ['qs-works', 'request', current?._id],
    queryFn: () => qsWorksApi.requestDetail(current._id),
    enabled: !!current,
  });
  return (
    <>
      <HowItWorks text={HOW.allotment} />
      <Panel title="Work allotment sheet" sub="Tick the works required, choose the engineer, and set start date, target date and instructions. Changes save as you go."
        actions={requests.length ? (
          <label className="qsw-filter qsw-project-pick"><span className="qsw-filter-label">Project</span>
            <select className="filter-select" value={current?._id ?? ''} onChange={(e) => setPicked(e.target.value)}>
              {requests.map((r) => <option key={r._id} value={r._id}>{r.project?.name} ({r.project?.code}){r.counts?.unallotted ? ` – ${r.counts.unallotted} to allot` : ''}</option>)}
            </select></label>
        ) : null}>
        <Loading query={list} />
        {list.data && !requests.length && <p className="qsw-empty">No BOQ requests match the current filter.</p>}
        {current && <Loading query={detail} />}
        {current && detail.data && (
          <Sheet key={current._id} request={detail.data.item} works={detail.data.works ?? []} engineers={meta.engineers ?? []} onOpen={onOpen} />
        )}
      </Panel>
    </>
  );
}
