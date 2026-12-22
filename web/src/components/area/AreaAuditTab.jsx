import Panel from '../Panel.jsx';
import { Empty, Sub } from './areaUi.jsx';
import { fdt, inFilters } from './areaFormat.js';

// 22 Dec 2026: revision and audit history (append-only).
const LIMIT = 300;

export default function AreaAuditTab({ ctx }) {
  const { access, state, filters, scopeProjects } = ctx;
  const full = access.role === 'admin' || access.role === 'lead';
  const list = state.audit.filter((a) => scopeProjects.includes(a.project) && inFilters(filters, a) && (full || !a.service || access.services.includes(a.service)))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));

  return (
    <Panel title="Revision and audit history" sub="Every save, submission, approval, return, reopen, correction and archive in your scope, with previous and revised values. The log is append-only.">
      <div className="pas-scroll">
        <table className="data fu-stack">
          <thead><tr><th>Date / time</th><th>Changed by</th><th>Project</th><th>Action</th><th>Reference</th><th>Previous → revised</th><th>Reason</th></tr></thead>
          <tbody>
            {list.slice(0, LIMIT).map((a) => (
              <tr key={a._id}>
                <td data-label="Date / time" className="pas-code">{fdt(a.at)}</td>
                <td data-label="Changed by">{a.byName}<Sub>{a.role}</Sub></td>
                <td data-label="Project">{ctx.projectName(a.project)}{a.service && <Sub>{a.service}</Sub>}</td>
                <td data-label="Action">{a.action}</td>
                <td data-label="Reference" className="pas-wrap">{a.ref}</td>
                <td data-label="Previous → revised" className="pas-wrap">
                  {a.changes?.length ? a.changes.map((c, i) => <div key={i}>{c.field}: <span className="pas-faint">{c.from}</span> → <b>{c.to}</b></div>) : '—'}
                </td>
                <td data-label="Reason" className="pas-wrap">{a.reason || '—'}</td>
              </tr>
            ))}
            {!list.length && <Empty colSpan={7}>No history yet.</Empty>}
          </tbody>
        </table>
      </div>
      {list.length > LIMIT && <div className="pas-how">Showing the latest {LIMIT} changes — filter by project to see older ones.</div>}
    </Panel>
  );
}
