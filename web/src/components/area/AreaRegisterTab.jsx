import Panel from '../Panel.jsx';
import { STAGES, fmtSft, levelOrder, live, periodLabel, total } from '../../lib/areaRules.js';
import { Empty, EntryStatus, Flags, Sub, SvcTag } from './areaUi.jsx';
import { BLANK_REG, builtUp } from './areaFormat.js';

// 22 Dec 2026: Area register — every own entry in scope, with filters, flags and record details.
const STATUSES = [['All', 'All'], ['draft', 'Draft'], ['submitted', 'Submitted'], ['returned', 'Returned'], ['resubmitted', 'Resubmitted'], ['approved', 'Approved']];
const FLAGS = [['', 'Any'], ['var', 'Above GFC'], ['dup', 'Possible duplicate'], ['inc', 'Incomplete'], ['disc', 'Linked discrepancy'], ['discopen', 'Open discrepancy']];
const uniq = (list) => [...new Set(list.filter(Boolean))];
const levelsOf = (e) => (e.levels?.length ? e.levels : [e.level]);
const SEARCHED = ['entryId', 'drawingNo', 'remarks', 'measRef', 'boqRef', 'subcategory', 'structure', 'enteredByName', 'siteVisitNo', 'discrepancyNo'];
const LIMIT = 400;

function Filter({ label, value, options, onChange }) {
  return (
    <label><span>{label}</span>
      <select className="filter-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
}

export default function AreaRegisterTab({ ctx, reg, setReg }) {
  const { rules, access, visibleEntries, scopeProjects } = ctx;
  const duplicates = rules.duplicateIds();
  const set = (key, value) => setReg({ ...reg, [key]: value });

  const periods = uniq(visibleEntries.map((e) => e.period)).sort();
  const structures = uniq(visibleEntries.map((e) => e.structure)).sort();
  const levels = uniq(visibleEntries.flatMap(levelsOf)).sort((a, b) => levelOrder(a) - levelOrder(b));
  const period = periods.includes(reg.period) ? reg.period : 'All';
  const structure = structures.includes(reg.structure) ? reg.structure : 'All';
  const level = levels.includes(reg.level) ? reg.level : 'All';

  const flag = {
    var: (e) => live(e) && rules.isAboveGfc(e),
    dup: (e) => duplicates.has(e.entryId),
    inc: (e) => ['draft', 'returned'].includes(e.status) && rules.missing(e).length > 0,
    disc: (e) => !!e.discrepancy,
    discopen: (e) => !!e.discrepancy && e.discrepancyStatus !== 'Closed',
  }[reg.flag];
  const q = reg.q.trim().toLowerCase();

  const list = visibleEntries
    .filter((e) => (reg.archived || live(e))
      && (reg.status === 'All' || e.status === reg.status)
      && (period === 'All' || e.period === period)
      && (structure === 'All' || e.structure === structure)
      && (level === 'All' || e.level === level || levelsOf(e).includes(level))
      && (!flag || flag(e))
      && (!q || SEARCHED.map((k) => e[k]).join(' ').toLowerCase().includes(q)))
    .sort((a, b) => scopeProjects.indexOf(a.project) - scopeProjects.indexOf(b.project)
      || STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage)
      || a.service.localeCompare(b.service)
      || a.structure.localeCompare(b.structure)
      || levelOrder(a.level) - levelOrder(b.level));

  const act = (dialog) => (event) => { event.stopPropagation(); ctx.open(dialog); };

  return (
    <>
      <div className="pas-filters">
        <Filter label="Status" value={reg.status} options={STATUSES} onChange={(v) => set('status', v)} />
        <Filter label="Reporting period" value={period} options={[['All', 'All'], ...periods.map((p) => [p, periodLabel(p)])]} onChange={(v) => set('period', v)} />
        <Filter label="Tower / structure" value={structure} options={['All', ...structures].map((s) => [s, s])} onChange={(v) => set('structure', v)} />
        <Filter label="Floor" value={level} options={['All', ...levels].map((s) => [s, s])} onChange={(v) => set('level', v)} />
        <Filter label="Flag" value={reg.flag} options={FLAGS} onChange={(v) => set('flag', v)} />
        <label><span>Search</span>
          <input type="search" className="form-input" value={reg.q} onChange={(e) => set('q', e.target.value)} placeholder="ID, drawing, BOQ, visit…" />
        </label>
        <label className="pas-check-wrap"><input type="checkbox" checked={reg.archived} onChange={(e) => set('archived', e.target.checked)} /> Archived / superseded</label>
        <button type="button" className="approve-btn" onClick={() => setReg(BLANK_REG)}>Clear filters</button>
      </div>
      <Panel title="Area register" sub={`${list.length} entries · ${fmtSft(builtUp(list.filter(live)))} SFT built-up across the listed entries`}>
        <div className="pas-scroll">
          <table className="data fu-stack">
            <thead><tr><th>Entry</th><th>Project</th><th>Service</th><th>Structure / level</th><th>Category</th><th className="num">Area SFT</th><th className="num">Total SFT</th><th>Drawing</th><th>Status</th><th /></tr></thead>
            <tbody>
              {list.slice(0, LIMIT).map((e) => (
                <tr key={e.entryId} className="row-click" onClick={() => ctx.open({ type: 'entryDetail', id: e.entryId })}>
                  <td data-label="Entry" className="pas-code">
                    <button type="button" className="pas-link">{e.entryId}</button>
                    {e.rev > 0 && <Sub>r{e.rev}</Sub>}
                  </td>
                  <td data-label="Project">{ctx.projectName(e.project)}<Sub>{periodLabel(e.period)}</Sub></td>
                  <td data-label="Service"><SvcTag service={e.service} /><Sub>{e.stage}</Sub></td>
                  <td data-label="Structure / level">{e.structure}<Sub>{e.level}{e.floors > 1 ? ` · ×${e.floors}` : ''}</Sub></td>
                  <td data-label="Category">{e.subcategory || '—'}<Sub>{e.category} · {e.classification}</Sub></td>
                  <td data-label="Area SFT" className="num">{fmtSft(e.area)}{e.service === 'QA/QC' && <Sub>QC {fmtSft(e.qcArea)}</Sub>}</td>
                  <td data-label="Total SFT" className="num"><b>{fmtSft(total(e))}</b></td>
                  <td data-label="Drawing" className="pas-code">{e.drawingNo || '—'}<Sub>{e.drawingRev}</Sub></td>
                  <td data-label="Status"><EntryStatus e={e} rules={rules} /><div><Flags e={e} rules={rules} duplicates={duplicates} /></div></td>
                  <td data-label="">
                    <div className="pas-actions">
                      {rules.canEdit(access, e) && <>
                        <button type="button" className="approve-btn" onClick={act({ type: 'entryForm', id: e.entryId })}>Edit</button>
                        <button type="button" className="approve-btn danger" onClick={act({ type: 'action', action: 'delete', id: e.entryId })}>Delete</button>
                      </>}
                      {rules.canRequest(access, e) && <button type="button" className="approve-btn" onClick={act({ type: 'request', id: e.entryId })}>Request change</button>}
                    </div>
                  </td>
                </tr>
              ))}
              {!list.length && <Empty colSpan={10}>No entries match these filters.</Empty>}
            </tbody>
          </table>
        </div>
        {list.length > LIMIT && <div className="pas-how">Showing the first {LIMIT} entries — narrow the filters to see the rest.</div>}
      </Panel>
    </>
  );
}
