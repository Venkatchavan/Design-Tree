// 22 Dec 2026: Project Area & SFT rules, ported from the client's working prototype.
// Keep web/src/lib/areaRules.js and api/src/utils/areaRules.js identical (a test compares them):
// the API enforces these rules and the page shows the same figures.
export const STAGES = ['CD', 'TD', 'GFC', 'Construction'];
export const STAGE_NAME = { CD: 'Concept Design', TD: 'Tender Design', GFC: 'Good for Construction', Construction: 'Construction' };
export const DESIGN_SERVICES = ['Structural', 'Electrical', 'Mechanical', 'Plumbing', 'Fire'];
export const ALL_SERVICES = [...DESIGN_SERVICES, 'QS', 'QA/QC'];
export const AREA_OF_RECORD = 'Structural';
export const MILESTONE = 'Milestone';
export const CATEGORIES = {
  Towers: ['Ground floor', 'Typical floors', 'Non-typical floors', 'Refuge floors', 'Service floors', 'Terrace and covered service areas'],
  Basements: ['Basement parking', 'Driveways and circulation', 'Services and utility areas'],
  Podium: ['Parking areas', 'Recreational areas', 'Covered common facilities'],
  Stilt: ['Covered parking', 'Common facilities'],
  Clubhouse: ['Community hall', 'Gymnasium', 'Indoor games', 'Guest rooms', 'Multipurpose hall'],
  Amenities: ['Swimming pool – covered area', "Children's play area", 'Indoor and covered facilities', 'Sports and recreational facilities'],
  'Common Areas': ['Entrance lobby', 'Lift lobby', 'Corridors', 'Staircases', 'Common facilities'],
  'Services and Utilities': ['STP', 'WTP', 'Pump room', 'DG room', 'Electrical substation', 'Transformer room', 'HVAC plant room', 'Fire control room', 'Utility buildings'],
  'Ancillary Structures': ['Security cabin', 'Maintenance block', 'Staff facilities', 'Service buildings'],
  'External Covered Structures': ['Covered walkways', 'Entrance structures', 'Other covered structures'],
};
export const TAKEOFF = 'BOQ take-off (all levels)';
export const CLASSES = ['Built-up', 'Carpet', 'Saleable', 'Open / Uncovered'];
export const REASONS = ['Wrong area', 'Wrong tower/floor', 'Duplicate entry', 'Incorrect measurement', 'Drawing revision', 'Wrong category', 'Other'];
export const STATUS_LABEL = { notstarted: 'Not Started', draft: 'Draft', inprogress: 'In Progress', submitted: 'Submitted', returned: 'Returned for Correction', resubmitted: 'Resubmitted', approved: 'Approved', overdue: 'Overdue' };
export const STATUS_TONE = { notstarted: 'neutral', draft: 'neutral', inprogress: 'teal', submitted: 'blueprint', resubmitted: 'blueprint', returned: 'amber', approved: 'forest', overdue: 'rust' };
// Who may add variations at each stage (spec 5.2). Admin may always.
export const VARIATION_ROLES = { CD: ['Admin'], TD: ['PTL', 'QS'], GFC: ['PTL', 'QS'], Construction: ['QS', 'QA/QC'] };
export const TOLERANCE = 1; // %
const LOCKED = ['submitted', 'resubmitted', 'approved'];
const PREV = { TD: 'CD', GFC: 'TD' };

export const pct = (a, b) => (b ? ((a - b) / b) * 100 : null);
export const fmtSft = (n) => (n == null || n === '' || Number.isNaN(+n) ? '—' : Math.round(+n).toLocaleString('en-IN'));
export const fmtPct = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`);
export const periodLabel = (p) => {
  if (!p) return '—';
  if (p === MILESTONE) return 'Stage milestone';
  return new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
};
export const live = (e) => !e.archived && !e.superseded;
export const counts = (e) => e.classification === 'Built-up' && e.includeInTotal !== false;
export const total = (e) => (+e.area || 0) * (e.stage === 'Construction' ? 1 : (+e.floors || 1));
// Admin alone enters Concept Design, for the design services, so QS has no CD submission.
export const stagesFor = (service) => (service === 'QS' ? ['TD', 'GFC', 'Construction'] : service === 'QA/QC' ? ['Construction'] : ['CD', 'TD', 'GFC']);
export const subKey = (project, stage, service, period) => [project, stage, service, period].join('||');
export const areaLabel = (e) => (e.service === 'QA/QC' ? 'QA-verified area' : e.service === 'QS' ? (e.stage === 'Construction' ? 'Actual measured area' : 'Take-off area') : 'Design area per floor');
export function levelOrder(l) {
  if (!l) return 0;
  let m;
  if ((m = /^B(\d+)/.exec(l))) return -10 - +m[1];
  if (/^(G|GL|Stilt)/.test(l)) return 0;
  if (/^P(\d+)/.test(l)) return 0.5;
  if ((m = /^L(\d+)/.exec(l))) return +m[1];
  return l === 'Terrace' ? 999 : 500;
}

// Towers, basements, podium … and their levels, generated from the Admin configuration.
export function structuresOf(config) {
  if (!config) return [];
  const range = (n, f) => Array.from({ length: Math.max(0, +n || 0) }, (_, i) => f(i + 1));
  const out = (config.towers ?? []).map((t) => ({ name: t.name, kind: 'tower', levels: [+config.stilts > 0 ? 'Stilt' : 'G', ...range(t.floors, (i) => `L${i}`), 'Terrace'], refuge: (t.refuge ?? []).map((n) => `L${n}`), service: (t.service ?? []).map((n) => `L${n}`) }));
  if (+config.basements > 0) out.push({ name: 'Basement', kind: 'basement', levels: range(config.basements, (i) => `B${i}`).reverse() });
  if (+config.podiums > 0) out.push({ name: 'Podium', kind: 'podium', levels: range(config.podiums, (i) => `P${i}`) });
  if (+config.clubhouses > 0) out.push({ name: 'Clubhouse', kind: 'clubhouse', levels: ['G', ...range((+config.clubFloors || 1) - 1, (i) => `L${i}`)] });
  for (const name of ['Amenities', 'Site Services', 'Ancillary', 'External']) out.push({ name, kind: 'site', levels: ['GL'] });
  return out;
}

// state: { configs: { [projectId]: config }, entries: [], submissions: [], variations: [] }
// `project` is always a project id string. today: 'YYYY-MM-DD' (IST).
export function createAreaRules(state, today) {
  const configs = state.configs ?? {};
  const entries = state.entries ?? [];
  const variations = state.variations ?? [];
  const subs = new Map((state.submissions ?? []).map((s) => [subKey(s.project, s.stage, s.service, s.period), s]));
  const servicesOf = (p) => configs[p]?.services ?? [];
  const find = (f) => entries.filter((e) => live(e) && Object.entries(f).every(([k, v]) => v == null || v === 'All' || e[k] === v));
  const levelsOf = (e) => (e.levels?.length ? e.levels : [String(e.level ?? '').split('–')[0]]);

  const designTotal = (project, stage, service, structure) => find({ project, stage, service, structure }).filter(counts).reduce((a, e) => a + total(e), 0);
  // The Structural GFC record of a floor (area of record, per floor); `approvedOnly` is used for the Above GFC flag.
  const gfcFloor = (project, structure, level) => find({ project, stage: 'GFC', service: AREA_OF_RECORD, structure }).find((e) => counts(e) && levelsOf(e).includes(level)) ?? null;
  const gfcArea = (project, structure, level) => { const g = gfcFloor(project, structure, level); return g ? +g.area : null; };
  const isAboveGfc = (e) => {
    if (e.stage !== 'Construction' || e.service !== 'QS') return false;
    const g = gfcArea(e.project, e.structure, e.level);
    return g != null && (+e.area || 0) > g;
  };

  // Each construction location counted once: QS measured, else QA-verified, else QC-inspected.
  function reconcile(project, period) {
    const map = new Map();
    for (const e of find({ project, stage: 'Construction', period }).filter(counts)) {
      const key = [e.structure, e.level, e.category, e.subcategory].join('|');
      if (!map.has(key)) map.set(key, { key, project, structure: e.structure, level: e.level, category: e.category, subcategory: e.subcategory, period: e.period, QS: null, QA: null, QC: null });
      const r = map.get(key);
      if (e.service === 'QS') { r.QS = +e.area || 0; r.period = e.period; }
      if (e.service === 'QA/QC') { r.QA = e.area != null ? +e.area : null; r.QC = e.qcArea != null ? +e.qcArea : null; }
    }
    const out = { locations: [], total: 0, qs: 0, qa: 0, qc: 0, gfc: 0, verified: 0 };
    for (const r of map.values()) {
      r.reconciled = r.QS ?? r.QA ?? r.QC ?? 0;
      r.gfc = gfcArea(project, r.structure, r.level);
      r.diff = r.gfc != null && r.QS != null ? r.QS - r.gfc : null;
      r.verified = r.QA != null || r.QC != null;
      out.total += r.reconciled; out.qs += r.QS || 0; out.qa += r.QA || 0; out.qc += r.QC || 0; out.gfc += r.gfc || 0;
      if (r.verified) out.verified += r.reconciled;
      out.locations.push(r);
    }
    out.locations.sort((a, b) => a.structure.localeCompare(b.structure) || levelOrder(a.level) - levelOrder(b.level));
    return out;
  }

  const dupKey = (e) => [e.project, e.stage, e.service, e.structure, e.level, e.category, e.subcategory, e.classification].join('|');
  // Construction is reported monthly, so the same floor in two months is still the same area: flagged as in the prototype.
  function duplicateIds() {
    const seen = new Map(); const out = new Set();
    for (const e of entries.filter(live)) { const k = dupKey(e); if (seen.has(k)) { out.add(e.entryId); out.add(seen.get(k)); } else seen.set(k, e.entryId); }
    return out;
  }
  const duplicateOf = (e) => entries.find((x) => live(x) && x.entryId !== e.entryId && dupKey(x) === dupKey(e)) ?? null;

  function mandatoryFields(e) {
    const m = configs[e.project]?.mandatory ?? {};
    const f = [['reportDate', 'Reporting date'], ['structure', 'Tower / structure'], ['level', 'Floor / level'], ['category', 'Area category'], ['subcategory', 'Area subcategory'], ['classification', 'Classification'], ['area', areaLabel(e)]];
    if (e.service === 'QA/QC') f.push(['qcArea', 'QC-inspected area'], ['detail', 'Verification / inspection details']);
    if (e.stage !== 'Construction') { if (m.drawingNo) f.push(['drawingNo', 'Drawing number']); if (m.drawingRev) f.push(['drawingRev', 'Drawing revision']); }
    if (['QS', 'QA/QC'].includes(e.service) && m.measRef) f.push(['measRef', 'Measurement reference']);
    return f;
  }
  const missing = (e) => mandatoryFields(e).filter(([k]) => e[k] == null || e[k] === '' || (['area', 'qcArea'].includes(k) && !(+e[k] > 0))).map(([, label]) => label);

  // What an entry is compared with: TD vs CD, GFC vs TD, QS take-off vs the Structural record,
  // QS measured vs GFC, QA/QC vs QS measured (else GFC).
  function reference(e) {
    const level = levelsOf(e)[0];
    if (e.stage === 'Construction') {
      if (e.service === 'QA/QC') {
        const q = find({ project: e.project, stage: 'Construction', service: 'QS', structure: e.structure }).find((x) => x.level === e.level && x.subcategory === e.subcategory);
        if (q) return { label: 'QS measured area, this floor', area: +q.area };
      }
      const g = gfcArea(e.project, e.structure, level);
      return g == null ? null : { label: 'GFC area, this floor', area: g };
    }
    if (e.service === 'QS') { const t = designTotal(e.project, e.stage, AREA_OF_RECORD, e.structure); return t ? { label: `Structural ${e.stage} record, ${e.structure}`, area: t } : null; }
    if (!PREV[e.stage]) return null;
    const r = find({ project: e.project, stage: PREV[e.stage], service: e.service, structure: e.structure }).find((x) => x.subcategory === e.subcategory && x.classification === e.classification && levelsOf(x).includes(level));
    return r ? { label: `${PREV[e.stage]} area, same floor (per floor)`, area: +r.area } : null;
  }
  function change(e) {
    const ref = reference(e);
    if (!ref || e.area == null || e.area === '') return { ref, delta: null, pct: null, highlight: false };
    const delta = +e.area - ref.area; const p = pct(+e.area, ref.area);
    return { ref, delta, pct: p, highlight: (p != null && Math.abs(p) > TOLERANCE) || (e.service === 'QS' && e.stage === 'Construction' && delta > 0) };
  }

  function constructionPeriods(project) {
    const set = new Set(find({ project, stage: 'Construction' }).map((e) => e.period));
    for (const s of subs.values()) if (s.project === project && s.stage === 'Construction') set.add(s.period);
    if (configs[project]?.stageReached === 'Construction') set.add(today.slice(0, 7));
    const all = [...set].sort();
    if (!all.length) return [];
    const out = []; let [y, m] = all[0].split('-').map(Number); const last = all[all.length - 1];
    for (let guard = 0; guard < 600; guard += 1) { const p = `${y}-${String(m).padStart(2, '0')}`; if (p > last) break; out.push(p); m += 1; if (m > 12) { m = 1; y += 1; } }
    return out;
  }
  function deadline(project, stage, service, period) {
    const c = configs[project]; if (!c) return null;
    if (stage !== 'Construction') return c.deadlines?.[stage]?.[service] || null;
    let [y, m] = period.split('-').map(Number); m += 1; if (m > 12) { m = 1; y += 1; }
    return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(+c.constructionDueDay || 7, 28)).padStart(2, '0')}`;
  }
  function submissionState(project, stage, service, period) {
    const sub = subs.get(subKey(project, stage, service, period)) ?? null;
    const rows = find({ project, stage, service, period });
    const status = sub?.status ?? (!rows.length ? 'notstarted' : rows.some((e) => missing(e).length) ? 'draft' : 'inprogress');
    const due = deadline(project, stage, service, period);
    const overdue = !!due && due < today && !LOCKED.includes(status);
    return { key: subKey(project, stage, service, period), project, stage, service, period, status, overdue, effective: overdue ? 'overdue' : status, deadline: due, submission: sub, entries: rows };
  }
  // One row per project, department, stage (and month for Construction) that is due so far.
  function expected(projects, services) {
    const out = [];
    for (const p of projects) {
      const reached = STAGES.indexOf(configs[p]?.stageReached ?? 'CD');
      for (const s of servicesOf(p).filter((x) => services.includes(x))) {
        STAGES.slice(0, 3).forEach((st, i) => { if (i <= reached && stagesFor(s).includes(st)) out.push(submissionState(p, st, s, MILESTONE)); });
        if (reached >= 3 && stagesFor(s).includes('Construction')) for (const per of constructionPeriods(p)) out.push(submissionState(p, 'Construction', s, per));
      }
    }
    return out;
  }
  const isLocked = (project, stage, service, period) => LOCKED.includes(subs.get(subKey(project, stage, service, period))?.status);

  // Items with ok:false and no warn block the submission. confirmedDuplicates: the user ticked "reviewed".
  function checklist(project, stage, service, period, { confirmedDuplicates = false } = {}) {
    const rows = find({ project, stage, service, period }); const out = [];
    out.push({ text: rows.length ? `${rows.length} entries saved` : 'At least one entry saved', ok: rows.length > 0 });
    const inc = rows.filter((e) => missing(e).length);
    out.push({ text: inc.length ? `${inc.length} ${inc.length > 1 ? 'entries' : 'entry'} missing mandatory fields` : 'All mandatory fields complete', ok: !inc.length });
    if (stage !== 'Construction' && service === AREA_OF_RECORD) {
      const have = new Set(rows.map((e) => e.structure));
      const miss = structuresOf(configs[project]).filter((s) => s.kind !== 'site' && !have.has(s.name)).map((s) => s.name);
      out.push({ text: miss.length ? `No entries yet for: ${miss.join(', ')}` : 'Every configured structure covered', ok: !miss.length });
    }
    if (service === 'QS' && stage === 'Construction') {
      const v = rows.filter((e) => isAboveGfc(e) && !e.variationReason);
      out.push({ text: v.length ? `${v.length} area(s) above GFC need a reason` : 'Areas above GFC explained', ok: !v.length });
    }
    const dup = duplicateIds(); const n = rows.filter((e) => dup.has(e.entryId)).length;
    if (n) out.push({ text: `${n} possible duplicate entries: review before submitting`, ok: confirmedDuplicates, duplicates: true });
    return out;
  }

  // Variations tab. delta = revised - previous.
  const variationDelta = (v) => (+v.revisedArea || 0) - (+v.previousArea || 0);
  function areaAt(project, stage, structure, level, subcategory) {
    const pref = stage === 'Construction' ? ['QS', 'QA/QC'] : [AREA_OF_RECORD, 'QS'];
    const rows = find({ project, stage, structure }).filter((x) => pref.includes(x.service) && x.subcategory === subcategory && x.level !== 'All levels' && (x.level === level || (x.levels ?? []).includes(level)));
    rows.sort((a, b) => pref.indexOf(a.service) - pref.indexOf(b.service));
    return rows[0] ? +rows[0].area : null;
  }
  // Previous area: the last variation here, else the area entry, else the previous stage.
  function previousArea({ project, stage, structure, level, subcategory, skipId }) {
    const last = variations.filter((v) => v.variationId !== skipId && v.project === project && v.stage === stage && v.structure === structure && v.level === level && v.subcategory === subcategory)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
    if (last) return +last.revisedArea;
    const here = areaAt(project, stage, structure, level, subcategory);
    if (here != null) return here;
    const i = STAGES.indexOf(stage);
    return i > 0 ? areaAt(project, STAGES[i - 1], structure, level, subcategory) : null;
  }
  const variationSummary = (project) => Object.fromEntries(STAGES.map((st) => {
    const rows = variations.filter((v) => v.project === project && v.stage === st);
    return [st, { count: rows.length, net: rows.reduce((a, v) => a + variationDelta(v), 0), last: rows.map((v) => v.updatedAt).sort((a, b) => String(b).localeCompare(String(a)))[0] ?? null }];
  }));

  // ---- permissions (access = areaAccess() of the API, sent to the page as `access`) ----
  const inScope = (a, project) => a.projectIds == null || a.projectIds.includes(project);
  const canView = (a, e) => !!a.allowed && inScope(a, e.project) && a.services.includes(e.service);
  function canCreate(a, project, service, stage) {
    if (!a.allowed || a.readOnly || !inScope(a, project) || !a.services.includes(service) || !servicesOf(project).includes(service) || !stagesFor(service).includes(stage)) return false;
    if (stage === 'CD') return a.role === 'admin' && DESIGN_SERVICES.includes(service);
    return a.role !== 'admin';
  }
  const canEdit = (a, e) => live(e) && canView(a, e) && canCreate(a, e.project, e.service, e.stage) && !isLocked(e.project, e.stage, e.service, e.period) && ['draft', 'returned'].includes(e.status);
  const canApprove = (a, service) => !!a.allowed && !a.readOnly && a.approves.includes(service);
  const canRequest = (a, e) => live(e) && e.status === 'approved' && canView(a, e) && canCreate(a, e.project, e.service, e.stage);
  const variationRole = (a) => (a.role === 'admin' ? 'Admin' : a.role === 'ptl' ? 'PTL' : ['qs', 'qshead'].includes(a.role) ? 'QS' : ['qaqc', 'qaqchead'].includes(a.role) ? 'QA/QC' : null);
  function canAddVariation(a, project, stage) {
    if (!a.allowed || a.readOnly || !inScope(a, project) || !configs[project]) return false;
    if (a.role === 'admin') return true;
    const r = variationRole(a);
    if (!VARIATION_ROLES[stage]?.includes(r)) return false;
    return servicesOf(project).includes(r === 'PTL' ? a.dept : r);
  }
  const canEditVariation = (a, v) => canAddVariation(a, v.project, v.stage) && (a.role === 'admin' || (v.intimatedRole === variationRole(a) && (a.role !== 'ptl' || !v.department || v.department === a.dept)));

  return {
    servicesOf, find, designTotal, gfcFloor, gfcArea, isAboveGfc, reconcile, duplicateIds, duplicateOf, mandatoryFields, missing, reference, change,
    constructionPeriods, deadline, submissionState, expected, isLocked, checklist, variationDelta, previousArea, variationSummary,
    canView, canCreate, canEdit, canApprove, canRequest, variationRole, canAddVariation, canEditVariation,
  };
}
