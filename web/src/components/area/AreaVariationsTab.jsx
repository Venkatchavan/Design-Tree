import Panel from '../Panel.jsx';
import { STAGES, STAGE_NAME, TOLERANCE, fmtSft, pct } from '../../lib/areaRules.js';
import { Empty, Sub } from './areaUi.jsx';
import { changeText, fdt, signed } from './areaFormat.js';

// 22 Dec 2026: Variations — a separate record per stage, with add, edit and history.
const WHO = { CD: 'Admin only', TD: 'PTL or QS', GFC: 'PTL or QS', Construction: 'QS or QA/QC' };

export default function AreaVariationsTab({ ctx, stage, onStage }) {
  const { rules, access, state, scopeProjects } = ctx;
  const inScope = state.variations.filter((v) => scopeProjects.includes(v.project));
  const net = (list) => list.reduce((a, v) => a + rules.variationDelta(v), 0);
  const rows = inScope.filter((v) => v.stage === stage).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const canAdd = scopeProjects.some((p) => rules.canAddVariation(access, p, stage));
  const manyProjects = scopeProjects.length > 1;

  return (
    <>
      <div className="subtabs">
        {STAGES.map((s) => {
          const list = inScope.filter((v) => v.stage === s);
          return (
            <button key={s} type="button" className={`subtab-btn${s === stage ? ' active' : ''}`} aria-pressed={s === stage} onClick={() => onStage(s)}>
              {s} – {STAGE_NAME[s]} <span className="pas-count">{list.length}{list.length ? ` · ${signed(net(list))} SFT` : ''}</span>
            </button>
          );
        })}
      </div>
      <Panel
        title={`${stage} variations`}
        sub={`Updated by ${WHO[stage]}${stage === 'CD' ? '' : ' (Admin can record on their behalf)'}. These records do not change area entries or other stages.`}
        actions={canAdd
          ? <button type="button" className="btn-primary" onClick={() => ctx.open({ type: 'variationForm', stage })}>Add {stage} variation</button>
          : <span className="status-pill neutral">View only for your role</span>}
      >
        <div className="pas-scroll">
          <table className="data fu-stack">
            <thead><tr>
              <th>ID</th>
              {manyProjects && <th>Project</th>}
              <th>Location</th><th className="num">Previous SFT</th><th className="num">Revised SFT</th><th className="num">Variation</th>
              <th>Reason</th><th>Intimated by</th><th>Reference</th><th>Last updated</th><th />
            </tr></thead>
            <tbody>
              {rows.map((v) => {
                const percent = pct(v.revisedArea, v.previousArea);
                return (
                  <tr key={v.variationId}>
                    <td data-label="ID" className="pas-code">{v.variationId}</td>
                    {manyProjects && <td data-label="Project">{ctx.projectName(v.project)}<Sub>{ctx.projectCode(v.project)}</Sub></td>}
                    <td data-label="Location">{v.structure} · {v.level}<Sub>{v.subcategory}</Sub></td>
                    <td data-label="Previous SFT" className="num">{fmtSft(v.previousArea)}</td>
                    <td data-label="Revised SFT" className="num"><b>{fmtSft(v.revisedArea)}</b></td>
                    <td data-label="Variation" className={`num${percent != null && Math.abs(percent) > TOLERANCE ? ' pas-over' : ''}`}>{changeText(rules.variationDelta(v), percent)}</td>
                    <td data-label="Reason" className="pas-wrap">{v.reason}</td>
                    <td data-label="Intimated by">{v.intimatedRole}<Sub>{v.intimatedBy}</Sub></td>
                    <td data-label="Reference">{v.reference || '—'}</td>
                    <td data-label="Last updated">{fdt(v.updatedAt)}<Sub>{v.updatedByName}</Sub></td>
                    <td data-label="">
                      <div className="pas-actions">
                        {rules.canEditVariation(access, v) && <button type="button" className="approve-btn" onClick={() => ctx.open({ type: 'variationForm', stage, id: v.variationId })}>Edit</button>}
                        <button type="button" className="approve-btn" onClick={() => ctx.open({ type: 'variationHistory', id: v.variationId })}>History ({v.history?.length ?? 0})</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {rows.length > 0 ? (
                <tr className="tot">
                  <td data-label="" colSpan={manyProjects ? 5 : 4}>Net {stage} variation</td>
                  <td data-label="" className="num">{signed(net(rows))} SFT</td>
                  <td className="pas-blank" colSpan={5} />
                </tr>
              ) : (
                <Empty colSpan={manyProjects ? 11 : 10}>No {stage} variations recorded{ctx.filters.project !== 'All' ? ` for ${ctx.projectName(ctx.filters.project)}` : ''} yet.</Empty>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
