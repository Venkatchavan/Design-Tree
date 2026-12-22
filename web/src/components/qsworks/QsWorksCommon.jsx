// 22 Dec 2026: display pieces shared by the QS Head Dashboard and My QS Works.
import StatusPill from '../StatusPill.jsx';
import { STATUS_TONE } from '../../lib/qsWorkRules.js';
import { fmt, isHttp } from './qsWorksUtil.js';

export function ErrorLine({ error }) {
  return error ? <div className="login-error" role="alert" style={{ display: 'block' }}>{error.message ?? String(error)}</div> : null;
}

export function Loading({ query }) {
  if (query.data || query.error) return <ErrorLine error={query.error} />;
  return <p role="status">Loading…</p>;
}

export function HowItWorks({ text }) {
  return (
    <details className="qsw-how">
      <summary>How this works – example</summary>
      <p>{text}</p>
    </details>
  );
}

export function Bar({ value = 0, max = 100, tone = '' }) {
  const pct = max ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return <div className={`qsw-bar ${tone}`} aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>;
}

// Only web links are clickable; a network path (\\server\…) is shown as text.
export function LinkText({ link, children }) {
  if (!link) return children ?? null;
  if (isHttp(link)) return <a href={link} target="_blank" rel="noreferrer">{children ?? link}</a>;
  return <span className="qsw-break">{children ? <>{children} · </> : null}{link}</span>;
}

export function DtTag() {
  return <span className="qsw-tag">DT-MIS</span>;
}

const rowAction = (r) => {
  if (r.can?.allot && r.counts?.unallotted > 0) return ['allot', 'Allot works'];
  if (r.can?.return) return ['return', 'Return'];
  if (r.can?.acknowledge) return ['acknowledge', 'Acknowledge'];
  return null;
};

export function RequestTable({ rows, onOpen, onAction, empty }) {
  if (!rows.length) return <p className="qsw-empty">{empty}</p>;
  const actions = !!onAction && rows.some(rowAction);
  return (
    <div className="qsw-scroll">
      <table className="data fu-stack">
        <thead>
          <tr>
            <th>Project</th><th>Branch</th><th>Stage</th><th>From Str. TL</th><th>QS engineers</th>
            <th>Priority</th><th>Required by</th><th>Status</th><th>Works approved</th><th>Pending with</th>
            {actions && <th>Action</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const action = actions ? rowAction(r) : null;
            const { applicable = 0, approved = 0, awaitingCheck = 0 } = r.counts ?? {};
            return (
              <tr key={r._id} className="row-click" onClick={() => onOpen(r._id)}>
                <td data-label="Project">
                  <button type="button" className="qsw-link" onClick={(e) => { e.stopPropagation(); onOpen(r._id); }}>{r.project?.name || r.number}</button>
                  <div className="qsw-sub">{[...new Set([r.project?.code, r.project?.workOrderNo])].filter(Boolean).join(' · ')}</div>
                </td>
                <td data-label="Branch">{r.project?.branch || '—'}</td>
                <td data-label="Stage">{r.stage || '—'}</td>
                <td data-label="From Str. TL">{r.allocatedBy?.name || '—'}</td>
                <td data-label="QS engineers">{r.engineers?.length ? r.engineers.map((e) => e.name).join(', ') : <span className="qsw-overdue">Not allotted</span>}</td>
                <td data-label="Priority"><span className={r.priority === 'High' ? 'qsw-overdue' : undefined}>{r.priority || '—'}</span></td>
                <td data-label="Required by">
                  <span className={r.overdue ? 'qsw-overdue' : undefined}>{fmt(r.requiredBy)}</span>
                  {r.overdue ? <div className="qsw-overdue qsw-sub">{r.daysLate} days late</div> : null}
                </td>
                <td data-label="Status"><StatusPill tone={STATUS_TONE[r.status]}>{r.status}</StatusPill></td>
                <td data-label="Works approved">
                  <Bar value={approved} max={applicable} />
                  <div className="qsw-sub">{approved}/{applicable}{awaitingCheck ? ` · ${awaitingCheck} to check` : ''}</div>
                </td>
                <td data-label="Pending with">{r.pendingWith || '—'}</td>
                {actions && (
                  <td data-label={action ? 'Action' : ''}>
                    {action && <button type="button" className="approve-btn" onClick={(e) => { e.stopPropagation(); onAction(r._id, action[0]); }}>{action[1]}</button>}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
