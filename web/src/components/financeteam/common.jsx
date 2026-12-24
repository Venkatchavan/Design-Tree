import { financeTeamApi } from '../../lib/financeTeamApi.js';
import { fmtDateTime, historyText, money, plural } from '../../lib/financeTeamRules.js';
import DataTable from '../DataTable.jsx';
import KpiCard from '../KpiCard.jsx';
import Panel from '../Panel.jsx';
import StatusPill from '../StatusPill.jsx';

const TONE = {
  Pending: 'amber', 'In Review': 'blueprint', Verified: 'teal', Approved: 'forest', Rejected: 'rust', Raised: 'violet',
  Paid: 'forest', Closed: 'neutral', Open: 'blueprint', Completed: 'forest', 'Pending approval': 'amber', 'Bills awaited': 'amber', Yes: 'forest', No: 'rust',
};
export const Pill = ({ value }) => <StatusPill tone={TONE[value] ?? 'neutral'}>{value}</StatusPill>;

export function ErrorLine({ error }) {
  return error ? <div className="login-error" role="alert" style={{ display: 'block' }}>{error.message ?? String(error)}</div> : null;
}

export function Cards({ cards, onPick }) {
  return (
    <div className="ft-cards">
      {cards.map((c) => (
        <KpiCard key={c.key} label={c.label} accent={c.tone ?? 'blueprint'} onClick={() => onPick(c.key)} value={(
          <>
            <span className={`ft-card-count${c.tone === 'rust' && c.count ? ' ft-red' : ''}`}>{c.count}</span>
            <span className="ft-card-total">{money(c.total)}</span>
            <span className="ft-card-note">{c.note}</span>
          </>
        )} />
      ))}
    </div>
  );
}

export const TabLabel = ({ label, count }) => <>{label}<span className="ft-badge">{count}</span></>;

export function Table({ columns, rows, empty }) {
  return <div className="ft-table"><DataTable columns={columns} rows={rows} emptyText={empty} /></div>;
}

export function NeedsAction({ items, onAct }) {
  return (
    <Panel title="Needs action" sub={`${plural(items.length, 'item')} · most urgent first`}>
      {!items.length && <p className="ft-muted">Nothing needs action.</p>}
      {items.map((x) => (
        <div key={x.key} className={`ft-need ${x.tone}`}>
          <div>
            <div className="ft-strong">{x.title}</div>
            <div className="ft-muted">{x.detail}</div>
            <div className="ft-num">{money(x.amount)}</div>
          </div>
          <button type="button" className="approve-btn" onClick={() => onAct(x)}>{x.action}</button>
        </div>
      ))}
    </Panel>
  );
}

export function Bars({ title, rows }) {
  const max = Math.max(1, ...rows.map((r) => r.total));
  return (
    <Panel title={title}>
      {!rows.length && <p className="ft-muted">Nothing to show.</p>}
      {rows.map((r) => (
        <div key={r.name} className="ft-bar-row">
          <div><span>{r.name}</span><span className="ft-num">{money(r.total)}</span></div>
          <div className="ft-bar" aria-hidden="true"><span style={{ width: `${(r.total / max) * 100}%` }} /></div>
        </div>
      ))}
    </Panel>
  );
}

export function Docs({ kind, record }) {
  if (!record.files?.length) return <span className="ft-muted">None</span>;
  return (
    <div className="ft-docs">
      {record.files.map((f) => <a key={f._id} href={financeTeamApi.fileUrl(kind, record._id, f._id)} title={f.name} download>{f.name}</a>)}
    </div>
  );
}

export function ActivityTable({ rows }) {
  return (
    <Table empty="No changes recorded." rows={rows.map((r, i) => ({ ...r, key: `${r.id}-${i}` }))} columns={[
      { key: 'at', label: 'Date and time', render: (r) => <span className="ft-num">{fmtDateTime(r.at)}</span> },
      { key: 'byName', label: 'User' },
      { key: 'reference', label: 'Reference', render: (r) => <span className="ft-num">{r.reference}</span> },
      { key: 'text', label: 'Change', render: (r) => <div className="ft-wrap">{r.text}</div> },
    ]} />
  );
}

export function History({ record }) {
  if (!record?.history?.length) return null;
  return (
    <details>
      <summary className="ft-muted">History ({record.history.length})</summary>
      <ul className="ft-history">
        {[...record.history].reverse().map((h, i) => <li key={i}>{fmtDateTime(h.at)} · {h.byName} · {historyText(h)}</li>)}
      </ul>
    </details>
  );
}
