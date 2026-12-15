import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { qsHeadApi } from '../../lib/qsHeadApi.js';
import StatusPill from '../StatusPill.jsx';
import { BOQ_TONE, fmtAt } from './qsUtil.js';
import ErrorLine from './ErrorLine.jsx';

const blankRow = () => ({ element: '', item: '', unit: '', quantity: '', remarks: '' });
const num = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));

// Element-wise quantity breakup (draft), with files, submit, review and download.
function BoqEditor({ boq, meta, onChanged }) {
  const [rows, setRows] = useState(() => (boq.elements?.length ? boq.elements.map((e) => ({ ...e })) : [blankRow()]));
  const [remarks, setRemarks] = useState(boq.remarks ?? '');
  const [checks, setChecks] = useState({ drawingVerified: !!boq.drawingVerified, reconciled: !!boq.reconciled });
  const [category, setCategory] = useState(meta.fileCategories[0]);
  const [file, setFile] = useState(null);
  const [err, setErr] = useState('');
  const body = () => ({
    elements: rows.filter((r) => r.element || r.item || r.quantity !== '').map((r) => ({ element: r.element, item: r.item, unit: r.unit || undefined, quantity: num(r.quantity), remarks: r.remarks || undefined })),
    remarks, ...checks,
  });
  const valid = () => {
    const els = body().elements;
    if (els.some((e) => !e.element || !e.item?.trim() || Number.isNaN(e.quantity))) { setErr('Every BOQ item needs the element, a description and a quantity.'); return false; }
    setErr('');
    return true;
  };
  const save = useMutation({ mutationFn: () => qsHeadApi.updateBoq(boq._id, body()), onSuccess: onChanged });
  const submit = useMutation({
    mutationFn: async () => { await qsHeadApi.updateBoq(boq._id, body()); return qsHeadApi.submitBoq(boq._id, { remarks }); },
    onSuccess: onChanged,
  });
  const upload = useMutation({
    mutationFn: () => qsHeadApi.addBoqFiles(boq._id, category, [file]),
    onSuccess: () => { setFile(null); onChanged(); },
  });
  const drop = useMutation({ mutationFn: (fid) => qsHeadApi.removeBoqFile(boq._id, fid), onSuccess: onChanged });
  const setRow = (i, k, v) => setRows((list) => list.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const busy = save.isPending || submit.isPending || upload.isPending || drop.isPending;
  return (
    <div className="qsh-box">
      <div className="form-label">Element-wise quantity breakup (draft v{boq.version})</div>
      <div className="qsh-scroll">
        <table className="data qsh-elem">
          <thead><tr><th>Element</th><th>Item</th><th>Unit</th><th>Quantity</th><th>Remarks</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td><select className="filter-select" aria-label="Element" value={r.element} onChange={(e) => setRow(i, 'element', e.target.value)}><option value="">Select</option>{meta.elements.map((x) => <option key={x}>{x}</option>)}</select></td>
                <td><input className="form-input" aria-label="Item" maxLength={200} value={r.item} onChange={(e) => setRow(i, 'item', e.target.value)} /></td>
                <td><input className="form-input" aria-label="Unit" maxLength={20} style={{ minWidth: 60 }} value={r.unit ?? ''} onChange={(e) => setRow(i, 'unit', e.target.value)} /></td>
                <td><input className="form-input" aria-label="Quantity" type="number" min="0" step="any" value={r.quantity} onChange={(e) => setRow(i, 'quantity', e.target.value)} /></td>
                <td><input className="form-input" aria-label="Remarks" maxLength={500} value={r.remarks ?? ''} onChange={(e) => setRow(i, 'remarks', e.target.value)} /></td>
                <td><button type="button" className="approve-btn" aria-label="Remove item" onClick={() => setRows((l) => (l.length > 1 ? l.filter((_, j) => j !== i) : [blankRow()]))}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="qsh-row">
        <button type="button" className="approve-btn" onClick={() => setRows((l) => [...l, blankRow()])}>+ Add item</button>
        <label style={{ fontSize: 13 }}><input type="checkbox" checked={checks.drawingVerified} onChange={(e) => setChecks((c) => ({ ...c, drawingVerified: e.target.checked }))} /> Drawing and BOQ cross-verified</label>
        <label style={{ fontSize: 13 }}><input type="checkbox" checked={checks.reconciled} onChange={(e) => setChecks((c) => ({ ...c, reconciled: e.target.checked }))} /> Quantities reconciled</label>
      </div>
      <div className="form-row">
        <label className="form-label" htmlFor="qsh-boq-remarks">Remarks for the reviewer</label>
        <textarea id="qsh-boq-remarks" className="form-input" rows={2} maxLength={2000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </div>
      <div className="form-label">Files (BOQ Excel, calculation sheets, drawings)</div>
      {boq.files?.length ? (
        <ul style={{ margin: '4px 0', paddingLeft: 18, fontSize: 13 }}>
          {boq.files.map((f) => <li key={f._id}>{f.category}: {f.name} <button type="button" className="qsh-link" disabled={busy} onClick={() => drop.mutate(f._id)}>remove</button></li>)}
        </ul>
      ) : <p className="qsh-muted" style={{ margin: '4px 0' }}>No files attached yet.</p>}
      <div className="qsh-row">
        <select className="filter-select" aria-label="File category" value={category} onChange={(e) => setCategory(e.target.value)}>{meta.fileCategories.map((c) => <option key={c}>{c}</option>)}</select>
        <input type="file" aria-label="File" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button type="button" className="approve-btn" disabled={busy || !file} onClick={() => upload.mutate()}>{upload.isPending ? 'Uploading…' : 'Attach file'}</button>
      </div>
      {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
      <ErrorLine error={save.error || submit.error || upload.error || drop.error} />
      <div className="qsh-row">
        <button type="button" className="approve-btn" disabled={busy} onClick={() => valid() && save.mutate()}>{save.isPending ? 'Saving…' : 'Save draft'}</button>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => valid() && submit.mutate()}>{submit.isPending ? 'Submitting…' : boq.version > 1 ? 'Resubmit for review' : 'Submit for review'}</button>
      </div>
    </div>
  );
}

function ReviewBox({ boq, mode, onChanged }) {
  const [remarks, setRemarks] = useState('');
  const [err, setErr] = useState('');
  const run = useMutation({
    mutationFn: (decision) => (mode === 'tl' ? qsHeadApi.tlReview : qsHeadApi.headReview)(boq._id, { decision, remarks: remarks.trim() || undefined }),
    onSuccess: () => { setRemarks(''); onChanged(); },
  });
  const decide = (decision) => {
    if (decision === 'return' && !remarks.trim()) { setErr('Remarks are mandatory when returning a BOQ for revision.'); return; }
    setErr('');
    run.mutate(decision);
  };
  const yes = mode === 'tl' ? 'forward' : 'approve';
  return (
    <div className="qsh-box">
      <div className="form-label">{mode === 'tl' ? 'Team Lead review' : 'QS Head review'} of v{boq.version}</div>
      <textarea className="form-input" aria-label="Review remarks" rows={3} maxLength={2000} value={remarks} placeholder="Remarks (mandatory when sending back for revision)" onChange={(e) => setRemarks(e.target.value)} />
      {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
      <ErrorLine error={run.error} />
      <div className="qsh-row">
        <button type="button" className="btn-primary" disabled={run.isPending} onClick={() => decide(yes)}>{mode === 'tl' ? 'Forward to QS Head' : 'Approve (final approval)'}</button>
        <button type="button" className="approve-btn" disabled={run.isPending} onClick={() => decide('return')}>Send back for revision</button>
      </div>
    </div>
  );
}

function Compare({ allocId, boqs }) {
  const versions = boqs.map((b) => b.version);
  const [from, setFrom] = useState(String(versions.at(-2) ?? ''));
  const [to, setTo] = useState(String(versions.at(-1) ?? ''));
  const q = useQuery({ queryKey: ['qs-head', 'compare', allocId, from, to], queryFn: () => qsHeadApi.compare(allocId, from, to), enabled: versions.length > 1 && !!from && !!to && from !== to, retry: false });
  if (versions.length < 2) return <p className="qsh-muted">Comparison is available once a second version is prepared.</p>;
  const d = q.data;
  return (
    <div>
      <div className="qsh-row">
        <select className="filter-select" aria-label="Previous version" value={from} onChange={(e) => setFrom(e.target.value)}>{versions.map((v) => <option key={v} value={v}>v{v}</option>)}</select>
        <span>compared with</span>
        <select className="filter-select" aria-label="Revised version" value={to} onChange={(e) => setTo(e.target.value)}>{versions.map((v) => <option key={v} value={v}>v{v}</option>)}</select>
      </div>
      <ErrorLine error={q.error} />
      {d && (
        <>
          <p className="qsh-muted" style={{ margin: '4px 0 8px' }}>
            {d.summary.added} added · {d.summary.removed} removed · {d.summary.changed} changed · {d.summary.unchanged} unchanged · {d.summary.deviations} deviation(s) (change of {d.threshold}% or more, or an item added / removed)
          </p>
          <div className="qsh-scroll">
            <table className="data fu-stack">
              <thead><tr><th>Element</th><th>Item</th><th>Unit</th><th>v{d.from.version}</th><th>v{d.to.version}</th><th>Change</th><th>%</th><th>Deviation</th></tr></thead>
              <tbody>
                {d.rows.map((r, i) => (
                  <tr key={i} className={r.change === 'Added' ? 'qsh-add' : r.change === 'Removed' ? 'qsh-del' : r.change === 'Changed' ? 'qsh-chg' : ''}>
                    <td data-label="Element">{r.element}</td><td data-label="Item">{r.item}</td><td data-label="Unit">{r.unit}</td>
                    <td data-label="Previous" className="qsh-num">{r.from ?? '-'}</td><td data-label="Revised" className="qsh-num">{r.to ?? '-'}</td>
                    <td data-label="Change" className="qsh-num">{r.change}{r.delta ? ` (${r.delta > 0 ? '+' : ''}${r.delta})` : ''}</td>
                    <td data-label="%" className="qsh-num">{r.pct ?? '-'}</td>
                    <td data-label="Deviation" className={r.deviation ? 'qsh-dev' : ''}>{r.deviation ? 'Yes' : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="form-label" style={{ marginTop: 10 }}>Element-wise totals</div>
          <div className="qsh-scroll">
            <table className="data fu-stack">
              <thead><tr><th>Element</th><th>Unit</th><th>v{d.from.version}</th><th>v{d.to.version}</th><th>Difference</th><th>%</th></tr></thead>
              <tbody>
                {d.byElement.map((r) => (
                  <tr key={`${r.element}-${r.unit}`}><td data-label="Element">{r.element}</td><td data-label="Unit">{r.unit}</td><td data-label="Previous" className="qsh-num">{r.from}</td><td data-label="Revised" className="qsh-num">{r.to}</td><td data-label="Difference" className="qsh-num">{r.delta}</td><td data-label="%" className="qsh-num">{r.pct ?? '-'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export default function QsBoqPanel({ detail, meta, onChanged }) {
  const { item, boqs } = detail;
  const [openId, setOpenId] = useState(null);
  const [showCompare, setShowCompare] = useState(false);
  const start = useMutation({ mutationFn: () => qsHeadApi.startBoq(item._id), onSuccess: (r) => { setOpenId(r.item._id); onChanged(); } });
  const dl = useMutation({ mutationFn: ({ id, format }) => qsHeadApi.downloadBoq(id, format, `BOQ-${item.number}`) });
  const current = boqs.find((b) => b._id === (openId ?? boqs.at(-1)?._id));
  return (
    <div>
      <div className="qsh-row">
        {item.can.startBoq && <button type="button" className="btn-primary" disabled={start.isPending} onClick={() => start.mutate()}>{boqs.length ? `Start revision v${boqs.length + 1}` : 'Start BOQ preparation'}</button>}
        {boqs.length > 1 && <button type="button" className="approve-btn" onClick={() => setShowCompare((v) => !v)}>{showCompare ? 'Hide comparison' : 'Compare versions'}</button>}
      </div>
      <ErrorLine error={start.error || dl.error} />
      {!boqs.length && <p className="qsh-muted">No BOQ has been prepared yet.{item.role === 'engineer' ? '' : ' The QS Engineer on this project starts the BOQ.'}</p>}
      {showCompare && <Compare allocId={item._id} boqs={boqs} />}
      {boqs.length > 0 && (
        <div className="qsh-scroll">
          <table className="data fu-stack">
            <thead><tr><th>Version</th><th>Status</th><th>Prepared by</th><th>Submitted</th><th>Items</th><th>Team Lead</th><th>QS Head</th><th /></tr></thead>
            <tbody>
              {[...boqs].reverse().map((b) => (
                <tr key={b._id} className="row-click" onClick={() => setOpenId(b._id)} style={b._id === current?._id ? { background: 'var(--control-bg-hover)' } : undefined}>
                  <td data-label="Version" className="qsh-num">v{b.version}</td>
                  <td data-label="Status"><StatusPill tone={BOQ_TONE[b.status]}>{b.status}</StatusPill></td>
                  <td data-label="Prepared by">{b.engineerName || '-'}</td>
                  <td data-label="Submitted" className="qsh-num">{fmtAt(b.submittedAt)}</td>
                  <td data-label="Items">{b.elements?.length ?? 0}</td>
                  <td data-label="Team Lead">{b.tlReview ? `${b.tlReview.decision}${b.tlReview.remarks ? `: ${b.tlReview.remarks}` : ''}` : '-'}</td>
                  <td data-label="QS Head">{b.headReview ? `${b.headReview.decision}${b.headReview.remarks ? `: ${b.headReview.remarks}` : ''}` : '-'}</td>
                  <td>{b.can.download && (
                    <span className="qsh-row" onClick={(e) => e.stopPropagation()}>
                      <button type="button" className="approve-btn" disabled={dl.isPending} onClick={() => dl.mutate({ id: b._id, format: 'xlsx' })}>Excel</button>
                      <button type="button" className="approve-btn" disabled={dl.isPending} onClick={() => dl.mutate({ id: b._id, format: 'pdf' })}>PDF</button>
                    </span>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {current && (
        <>
          {current.can.edit
            ? <BoqEditor key={`${current._id}-${current.updatedAt}`} boq={current} meta={meta} onChanged={onChanged} />
            : (
              <div className="qsh-box">
                <div className="form-label">v{current.version} element-wise quantities · {current.drawingVerified ? 'drawing cross-verified' : 'not cross-verified'} · {current.reconciled ? 'reconciled' : 'not reconciled'}</div>
                {current.elements?.length ? (
                  <div className="qsh-scroll">
                    <table className="data fu-stack">
                      <thead><tr><th>Element</th><th>Item</th><th>Unit</th><th>Quantity</th><th>Remarks</th></tr></thead>
                      <tbody>{current.elements.map((e, i) => <tr key={i}><td data-label="Element">{e.element}</td><td data-label="Item">{e.item}</td><td data-label="Unit">{e.unit}</td><td data-label="Quantity" className="qsh-num">{e.quantity}</td><td data-label="Remarks">{e.remarks || '-'}</td></tr>)}</tbody>
                    </table>
                  </div>
                ) : <p className="qsh-muted">No items.</p>}
                {current.remarks && <p style={{ fontSize: 13 }}><b>Engineer remarks:</b> {current.remarks}</p>}
                {current.files?.length > 0 && (
                  <ul style={{ margin: '6px 0', paddingLeft: 18, fontSize: 13 }}>
                    {current.files.map((f) => <li key={f._id}>{f.category}: <button type="button" className="qsh-link" onClick={() => qsHeadApi.downloadFile(item._id, f._id, f.name).catch(() => {})}>{f.name}</button></li>)}
                  </ul>
                )}
              </div>
            )}
          {current.can.tlReview && <ReviewBox boq={current} mode="tl" onChanged={onChanged} />}
          {current.can.headReview && <ReviewBox boq={current} mode="head" onChanged={onChanged} />}
          <div className="form-label" style={{ marginTop: 10 }}>Approval history of v{current.version}</div>
          <div className="qsh-scroll">
            <table className="data fu-stack">
              <thead><tr><th>Date &amp; time</th><th>By</th><th>Action</th><th>Note</th></tr></thead>
              <tbody>{[...(current.history ?? [])].reverse().map((h) => <tr key={h._id}><td data-label="Date & time" className="qsh-num">{fmtAt(h.at)}</td><td data-label="By">{h.byName || '-'}</td><td data-label="Action">{h.action}</td><td data-label="Note" style={{ whiteSpace: 'pre-wrap' }}>{h.note || '-'}</td></tr>)}</tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
