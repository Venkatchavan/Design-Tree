import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { billingApi } from '../lib/phase3Api.js';
import EmptyState from '../components/EmptyState.jsx';
import Panel from '../components/Panel.jsx';

// 24 Dec 2026: project-wise report with the stage-wise billed breakup under each project,
// from the billing entries and receipts Admin records on the Billing page.
const money = (v) => `₹${Number(v ?? 0).toLocaleString('en-IN')}`;
const STAGES = { CD: 'Concept', SD: 'Schematic', DD: 'Design Development', TD: 'Tender', GFC: 'GFC' };

export default function ProjectWiseReportPage() {
  const [filter, setFilter] = useState('');
  const [billedOnly, setBilledOnly] = useState(true);
  const revenue = useQuery({ queryKey: ['revenue-full'], queryFn: billingApi.revenueByProject });
  const text = filter.trim().toLowerCase();
  const rows = (revenue.data?.items ?? []).filter((r) => (!text || `${r.name} ${r.jobNumber ?? ''} ${r.code ?? ''}`.toLowerCase().includes(text))
    && (text || !billedOnly || r.stages?.length || r.received || r.contract));
  return (
    <div id="view-finance-project-report">
      <div className="page-head">
        <div className="page-title">Project-wise Report</div>
        <div className="page-sub">All services of a project together, with each project&apos;s billed amount broken up stage-wise below it.</div>
      </div>
      <Panel title="Project-wise report" sub="Follows the entries on the Billing page: a billing entry counts as billed once Admin marks it billed or ready for billing.">
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          <input className="form-input" style={{ maxWidth: 280 }} aria-label="Filter by project" placeholder="Filter by project or job number" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <label style={{ fontSize: 13.5, display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={billedOnly} onChange={(e) => setBilledOnly(e.target.checked)} /> Only projects with a contract value or billing
          </label>
        </div>
        {revenue.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{revenue.error.message}</div>}
        {revenue.isLoading ? <EmptyState text="Loading…" /> : !rows.length ? <EmptyState text={text ? 'No project matches.' : 'No billing has been entered yet. Admin enters it on the Billing page.'} /> : (
          <div className="table-wrap" style={{ overflowX: 'auto' }}>
            <table className="data">
              <thead><tr><th>Job no.</th><th>Project</th><th>Services covered</th><th>Contract value</th><th>Billed (invoiced)</th><th>% collected</th><th>Outstanding</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <Fragment key={r.id}>
                    <tr>
                      <td className="mono">{r.jobNumber || r.code}</td><td><b>{r.name}</b></td><td>{r.services?.join(', ') || '—'}</td>
                      <td className="mono">{money(r.contract)}</td><td className="mono">{money(r.invoiced)}</td><td className="mono">{r.pct}%</td><td className="mono">{money(r.outstanding)}</td>
                    </tr>
                    {r.stages?.length > 0 && (
                      <tr className="stage-breakup"><td colSpan={7} style={{ background: 'var(--surface-2, rgba(88,120,200,.08))', fontSize: 11.5, letterSpacing: '.04em', color: 'var(--ink-muted)' }}>STAGE-WISE BILLED BREAKUP — {r.name.toUpperCase()}</td></tr>
                    )}
                    {(r.stages ?? []).map((s) => (
                      <tr key={s.stage} className="stage-breakup" style={{ background: 'var(--surface-2, rgba(88,120,200,.08))' }}>
                        <td /><td>{STAGES[s.stage] ?? s.stage}</td><td>{s.services.join(', ')}</td>
                        <td style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>{s.pending ? `${money(s.pending)} entered, not billed yet` : ''}</td>
                        <td className="mono">{money(s.invoiced)}</td><td className="mono">{s.pct}%</td><td className="mono">{money(s.invoiced - s.received)}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
