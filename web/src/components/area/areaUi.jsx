import { cloneElement, isValidElement } from 'react';
import { STATUS_LABEL, STATUS_TONE, fmtPct } from '../../lib/areaRules.js';
import StatusPill from '../StatusPill.jsx';
import { fdt } from './areaFormat.js';

// 22 Dec 2026: small display pieces shared by the Project Area & SFT tabs and dialogs.
const SVC_CLASS = {
  Structural: 'svc-structural', Electrical: 'svc-electrical', Mechanical: 'svc-mechanical',
  Plumbing: 'svc-plumbing', Fire: 'svc-fire', QS: 'svc-qs', 'QA/QC': 'svc-coordinator',
};

export function SvcTag({ service }) {
  return <span className={`svc-tag ${SVC_CLASS[service] ?? ''}`}>{service}</span>;
}

export function Status({ status, text }) {
  return <StatusPill tone={STATUS_TONE[status] ?? 'neutral'}>{text ?? STATUS_LABEL[status] ?? status}</StatusPill>;
}

export function Flag({ kind, title, children }) {
  return <span className={`pas-flag ${kind}`} title={title}>{children}</span>;
}

export function Flags({ e, rules, duplicates }) {
  const live = !e.archived && !e.superseded;
  const above = live && rules.isAboveGfc(e);
  const change = live && !above ? rules.change(e) : null;
  const missing = live && ['draft', 'returned'].includes(e.status) ? rules.missing(e) : [];
  return (
    <>
      {duplicates.has(e.entryId) && <Flag kind="dup" title="Same project, stage, service, structure, floor, category and classification">DUPLICATE?</Flag>}
      {above && (e.exception ? <Flag kind="ok">EXCEPTION OK</Flag> : <Flag kind="var">ABOVE GFC</Flag>)}
      {change?.highlight && <Flag kind="var" title={`${change.ref.label}${e.variationReason ? ` — ${e.variationReason}` : ''}`}>Δ {fmtPct(change.pct)}</Flag>}
      {e.includeInTotal === false && <Flag kind="memo">MEMO</Flag>}
      {missing.length > 0 && <Flag kind="inc" title={missing.join(', ')}>INCOMPLETE</Flag>}
      {e.discrepancy && <Flag kind="disc">{[e.discrepancyNo || 'DISCREPANCY', e.discrepancyStatus].filter(Boolean).join(' · ')}</Flag>}
      {e.rfi && <Flag kind="disc">{e.rfiNo || 'RFI'}</Flag>}
      {e.archived && <Flag kind="memo">ARCHIVED</Flag>}
      {e.superseded && <Flag kind="memo">SUPERSEDED</Flag>}
    </>
  );
}

export function EntryStatus({ e, rules }) {
  if (e.archived) return <StatusPill tone="neutral">Archived</StatusPill>;
  if (e.superseded) return <StatusPill tone="neutral">Superseded</StatusPill>;
  if (e.status === 'draft') return <Status status={rules.missing(e).length ? 'draft' : 'inprogress'} />;
  return <Status status={e.status} />;
}

export function Section({ title }) {
  return <div className="pas-sec">{title}</div>;
}

// Wraps its control in the label; selects also get an aria-label, which the styled dropdown copies.
export function Field({ label, required, wide, children }) {
  const control = isValidElement(children) && children.type === 'select' ? cloneElement(children, { 'aria-label': label }) : children;
  return (
    <label className={`form-row pas-field${wide ? ' pas-wide' : ''}`}>
      <span className="form-label">{label}{required && <span className="pas-req"> *</span>}</span>
      {control}
    </label>
  );
}

export function Calc({ label, warn, children }) {
  return (
    <div className="form-row pas-field">
      <span className="form-label">{label}</span>
      <div className={`pas-calc${warn ? ' pas-over' : ''}`}>{children}</div>
    </div>
  );
}

export function Note({ kind = 'info', children }) {
  return children ? <div className={`pas-msg ${kind}`} role={kind === 'warn' ? 'alert' : undefined}>{children}</div> : null;
}

export function Foot({ children }) {
  return <div className="pas-foot">{children}</div>;
}

export function Empty({ colSpan, children }) {
  return <tr><td className="pas-empty" colSpan={colSpan}>{children}</td></tr>;
}

export function Sub({ children }) {
  return <div className="pas-sub">{children}</div>;
}

export function Timeline({ items }) {
  return (
    <ul className="pas-tl">
      {items.map((h, i) => (
        <li key={`${h.at}-${i}`}>
          <b>{h.action}</b> · {h.byName} <span className="pas-faint">{fdt(h.at)}</span>
          {h.changes?.map((c, j) => <div key={j}>{c.field}: {c.from} → <b>{c.to}</b></div>)}
          {(h.comment || h.reason) && <Sub>{h.comment || h.reason}</Sub>}
        </li>
      ))}
    </ul>
  );
}
