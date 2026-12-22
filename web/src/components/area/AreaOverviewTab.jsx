import Panel from '../Panel.jsx';
import { AREA_OF_RECORD, STAGES, STAGE_NAME, fmtPct, fmtSft, pct, periodLabel, stagesFor } from '../../lib/areaRules.js';
import AreaChart from './AreaChart.jsx';
import { Empty, Flag, Status, Sub, SvcTag } from './areaUi.jsx';
import { fdt, inFilters, isAwaiting, signed } from './areaFormat.js';

// 22 Dec 2026: Overview — project and service areas, stage chart, reconciliation and variations.
const STAGE_SERIES = [
  { key: 'CD', label: 'CD', color: 'color-mix(in srgb, var(--blueprint) 30%, var(--surface))' },
  { key: 'TD', label: 'TD', color: 'color-mix(in srgb, var(--blueprint) 60%, var(--surface))' },
  { key: 'GFC', label: 'GFC', color: 'var(--blueprint)' },
  { key: 'Construction', label: 'Construction (reconciled)', color: 'var(--blueprint-dark)' },
];
const MEASURED_SERIES = [
  { key: 'qs', label: 'QS measured', color: 'var(--violet)' },
  { key: 'qa', label: 'QA verified', color: 'var(--teal)' },
  { key: 'qc', label: 'QC inspected', color: 'var(--amber)' },
];
const n = (v) => fmtSft(v || null);
const dash = <span className="pas-faint">—</span>;

export default function AreaOverviewTab({ ctx }) {
  const { rules, access, state, filters, scopeProjects } = ctx;
  const expected = ctx.expected.filter((x) => inFilters(filters, x));
  const full = access.role === 'admin' || access.role === 'lead';
  const dept = access.role === 'ptl' ? access.dept : null;
  const mode = full ? 'full' : dept ? 'dept' : access.services[0] === 'QS' ? 'qs' : 'qa';
  const measured = mode === 'qs' || mode === 'qa';
  const total = (p, stage, service = AREA_OF_RECORD) => rules.designTotal(p, stage, service);
  const recon = Object.fromEntries(scopeProjects.map((p) => [p, rules.reconcile(p)]));

  const columns = {
    dept: ['CD SFT', 'TD SFT', 'GFC SFT', 'Change'],
    qs: ['GFC record', 'QS take-off', 'Measured', 'Balance', 'Above GFC'],
    qa: ['QS measured', 'QA verified', 'QC inspected', 'Unverified'],
    full: ['CD', 'TD', 'GFC', 'Reconciled', 'QA verified', 'QC inspected', 'Progress'],
  }[mode];

  const cells = (p) => {
    const r = recon[p];
    const gfc = total(p, 'GFC');
    if (mode === 'dept') {
      const [cd, td, gf] = ['CD', 'TD', 'GFC'].map((s) => total(p, s, dept));
      return [n(cd), n(td), n(gf), (gf || td) && cd ? fmtPct(pct(gf || td, cd)) : '—'];
    }
    if (mode === 'qs') return [n(gfc), n(total(p, 'GFC', 'QS')), n(r.qs), fmtSft(gfc ? gfc - r.qs : null), r.locations.filter((l) => l.diff > 0).length];
    if (mode === 'qa') return [n(r.qs), n(r.qa), n(r.qc), r.locations.filter((l) => l.QS != null && !l.verified).length];
    return [n(total(p, 'CD')), n(total(p, 'TD')), n(gfc), n(r.total), n(r.qa), n(r.qc), gfc && r.total ? `${(r.total / gfc * 100).toFixed(0)}%` : '—'];
  };

  const status = (p) => {
    const rows = expected.filter((x) => x.project === p);
    const attention = rows.filter((x) => x.status === 'returned' || x.overdue).length;
    const pending = rows.filter((x) => isAwaiting(x.status)).length;
    if (attention) return <Status status="overdue" text={`${attention} need attention`} />;
    if (pending) return <Status status="submitted" text={`${pending} awaiting review`} />;
    return <Status status="approved" text="Up to date" />;
  };

  const serviceRows = scopeProjects.flatMap((p) => rules.servicesOf(p)
    .filter((s) => access.services.includes(s) && (filters.service === 'All' || s === filters.service))
    .map((service) => ({ p, service, last: expected.filter((x) => x.project === p && x.service === service).at(-1) })));

  const series = measured ? MEASURED_SERIES
    : STAGE_SERIES.filter((s) => !(dept && s.key === 'Construction') && (filters.stage === 'All' || s.key === filters.stage));
  const chartGroups = scopeProjects.map((p) => ({
    id: p,
    label: ctx.projectName(p),
    values: series.map((s) => (measured ? recon[p][s.key] : s.key === 'Construction' ? recon[p].total : total(p, s.key, dept ?? AREA_OF_RECORD))),
  }));
  const openBar = (p, key) => ctx.goRegister({ project: p, stage: measured ? 'Construction' : key, service: 'All' });

  const locations = dept ? [] : scopeProjects.flatMap((p) => recon[p].locations.map((l) => ({ p, l })));
  const sums = locations.reduce((a, { l }) => ({
    gfc: a.gfc + (l.gfc || 0), qs: a.qs + (l.QS || 0), qa: a.qa + (l.QA || 0), qc: a.qc + (l.QC || 0), rec: a.rec + l.reconciled,
  }), { gfc: 0, qs: 0, qa: 0, qc: 0, rec: 0 });
  const siteEntry = (p, l, service) => rules.find({ project: p, stage: 'Construction', service, structure: l.structure })
    .find((e) => e.level === l.level && e.category === l.category && e.subcategory === l.subcategory);

  return (
    <>
      <Panel title="Project-wise area" sub={`${dept ? `${dept} department figures only. ` : ''}Built-up SFT. Click a project to focus the dashboard on it.`}>
        <div className="pas-scroll">
          <table className="data fu-stack">
            <thead><tr><th>Project</th>{columns.map((h) => <th key={h} className="num">{h}</th>)}<th>Status</th></tr></thead>
            <tbody>
              {scopeProjects.map((p) => (
                <tr key={p} className="row-click" onClick={() => ctx.setFilter('project', p)}>
                  <td data-label="Project">
                    <button type="button" className="pas-link pas-plain">{ctx.projectName(p)}</button>
                    <Sub>{[ctx.projectCode(p), STAGE_NAME[state.configs[p].stageReached ?? 'CD']].filter(Boolean).join(' · ')}</Sub>
                  </td>
                  {cells(p).map((c, i) => <td key={columns[i]} data-label={columns[i]} className="num">{c}</td>)}
                  <td data-label="Status">{status(p)}</td>
                </tr>
              ))}
              {!scopeProjects.length && <Empty colSpan={columns.length + 2}>No projects in your scope.</Empty>}
            </tbody>
          </table>
        </div>
      </Panel>

      {(full || access.approves.length > 0) && (
        <Panel title="Service-wise area and latest submission" sub="Each department records its own discipline-wise area. Structural is the project area of record; QS and QA/QC figures are never added to it.">
          <div className="pas-scroll">
            <table className="data fu-stack">
              <thead><tr><th>Project</th><th>Service</th>{STAGES.map((s) => <th key={s} className="num">{s}</th>)}<th>Latest submission</th></tr></thead>
              <tbody>
                {serviceRows.map(({ p, service, last }) => (
                  <tr key={`${p}|${service}`} className="row-click" onClick={() => ctx.goRegister({ project: p, service, stage: 'All' })}>
                    <td data-label="Project"><button type="button" className="pas-link pas-plain">{ctx.projectName(p)}</button></td>
                    <td data-label="Service"><SvcTag service={service} /><Sub>{state.leads?.[p]?.[service] || '—'}</Sub></td>
                    {STAGES.map((s) => (
                      <td key={s} data-label={s} className="num">
                        {!stagesFor(service).includes(s) ? dash
                          : s === 'Construction' ? n(service === 'QS' ? recon[p].qs : service === 'QA/QC' ? recon[p].qa : 0)
                            : n(total(p, s, service))}
                      </td>
                    ))}
                    <td data-label="Latest submission">
                      {last ? <><Status status={last.effective} /><Sub>{last.stage} · {periodLabel(last.period)}</Sub></> : '—'}
                    </td>
                  </tr>
                ))}
                {!serviceRows.length && <Empty colSpan={7}>No services in scope.</Empty>}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Panel title={measured ? 'Measured vs verified vs inspected by project' : 'Stage-wise area by project'} sub="Click a bar to open its records">
        <AreaChart groups={chartGroups} series={series} onSelect={openBar} />
      </Panel>

      {locations.length > 0 && (
        <div id="pas-recon">
          <Panel title="Construction reconciliation by location" sub="Each location counts once: QS measurement of record, else QA-verified, else QC-inspected. QA and QC figures are shown beside it, never added.">
            <div className="pas-scroll">
              <table className="data fu-stack">
                <thead><tr><th>Location</th><th>Period</th><th className="num">GFC</th><th className="num">QS measured</th><th className="num">QA verified</th><th className="num">QC inspected</th><th className="num">Reconciled</th><th className="num">Δ vs GFC</th><th>Flags</th></tr></thead>
                <tbody>
                  {locations.map(({ p, l }) => {
                    const qsEntry = siteEntry(p, l, 'QS');
                    const qaEntry = siteEntry(p, l, 'QA/QC');
                    return (
                      <tr key={`${p}|${l.key}`} className="row-click" onClick={() => ctx.goRegister({ project: p, stage: 'Construction', service: 'All' }, { structure: l.structure, level: l.level })}>
                        <td data-label="Location">
                          {scopeProjects.length > 1 && <Sub>{ctx.projectName(p)}</Sub>}
                          <button type="button" className="pas-link pas-plain">{l.structure} · {l.level}</button>
                          <Sub>{l.subcategory}</Sub>
                        </td>
                        <td data-label="Period">{periodLabel(l.period)}</td>
                        <td data-label="GFC" className="num">{fmtSft(l.gfc)}</td>
                        <td data-label="QS measured" className="num">{fmtSft(l.QS)}</td>
                        <td data-label="QA verified" className="num">{fmtSft(l.QA)}</td>
                        <td data-label="QC inspected" className="num">{fmtSft(l.QC)}</td>
                        <td data-label="Reconciled" className="num"><b>{fmtSft(l.reconciled)}</b></td>
                        <td data-label="Δ vs GFC" className={`num${l.diff > 0 ? ' pas-over' : ''}`}>{l.diff == null ? '—' : signed(l.diff)}</td>
                        <td data-label="Flags">
                          {l.diff > 0 && (qsEntry?.exception ? <Flag kind="ok">EXCEPTION OK</Flag> : <Flag kind="var">ABOVE GFC</Flag>)}
                          {!l.verified && <Flag kind="memo">UNVERIFIED</Flag>}
                          {qaEntry?.discrepancy && <Flag kind="disc">{[qaEntry.discrepancyNo || 'DISCREPANCY', qaEntry.discrepancyStatus].filter(Boolean).join(' · ')}</Flag>}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="tot">
                    <td data-label="" colSpan={2}>Total</td>
                    <td data-label="GFC" className="num">{fmtSft(sums.gfc)}</td>
                    <td data-label="QS measured" className="num">{fmtSft(sums.qs)}</td>
                    <td data-label="QA verified" className="num">{fmtSft(sums.qa)}</td>
                    <td data-label="QC inspected" className="num">{fmtSft(sums.qc)}</td>
                    <td data-label="Reconciled" className="num">{fmtSft(sums.rec)}</td>
                    <td className="pas-blank" colSpan={2} />
                  </tr>
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}

      <Panel title="Stage-wise variations" sub="Net variation recorded at each stage. Click a project to open its variation records.">
        <div className="pas-scroll">
          <table className="data fu-stack">
            <thead><tr><th>Project</th>{STAGES.map((s) => <th key={s} className="num">{s}</th>)}<th>Last updated</th></tr></thead>
            <tbody>
              {scopeProjects.map((p) => {
                const summary = rules.variationSummary(p);
                const last = state.variations.filter((v) => v.project === p)
                  .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
                return (
                  <tr key={p} className="row-click" onClick={() => { ctx.setFilter('project', p); ctx.setTab('variation'); }}>
                    <td data-label="Project"><button type="button" className="pas-link pas-plain">{ctx.projectName(p)}</button></td>
                    {STAGES.map((s) => (
                      <td key={s} data-label={s} className="num">
                        {summary[s].count ? <>{signed(summary[s].net)} SFT<Sub>{summary[s].count} record{summary[s].count > 1 ? 's' : ''}</Sub></> : dash}
                      </td>
                    ))}
                    <td data-label="Last updated">{last ? <>{fdt(last.updatedAt)}<Sub>{last.updatedByName} · {last.stage}</Sub></> : '—'}</td>
                  </tr>
                );
              })}
              {!scopeProjects.length && <Empty colSpan={6}>No projects in scope.</Empty>}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="How the totals are calculated">
        <div className="pas-how">
          Only <b>built-up</b> entries count; carpet, saleable and open / uncovered areas are reported separately and never enter built-up SFT. Entries marked <Flag kind="memo">MEMO</Flag> sit inside a tower or podium total and are excluded to prevent double counting. Design total = area per floor × number of identical floors. Construction progress = reconciled area ÷ GFC; balance = GFC − reconciled. A QS measurement above GFC for the same floor needs a reason and Admin’s exception or a GFC revision.
        </div>
      </Panel>
    </>
  );
}
