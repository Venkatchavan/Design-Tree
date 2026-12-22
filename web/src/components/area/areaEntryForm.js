// 22 Dec 2026: values, defaults and the request body of the area entry form (spec 4).
import { MILESTONE, TAKEOFF, stagesFor, structuresOf } from '../../lib/areaRules.js';
import { currentMonth, previousMonth } from './areaFormat.js';

const isTakeoff = (f) => f.service === 'QS' && f.stage !== 'Construction';

// Months that can still take records: those already reported on, plus this month and last month.
export function openPeriods({ rules, state }, project, service) {
  const months = new Set([...rules.constructionPeriods(project), previousMonth(state.today), currentMonth(state.today)]);
  return [...months].sort().filter((p) => p <= currentMonth(state.today) && !rules.isLocked(project, 'Construction', service, p));
}

const defaultPeriod = (ctx, f) => {
  if (f.stage !== 'Construction') return MILESTONE;
  const open = openPeriods(ctx, f.project, f.service);
  const now = currentMonth(ctx.state.today);
  return open.includes(now) ? now : open.at(-1) ?? now;
};

const firstLevel = (structure) => structure?.levels[0] ?? '';

// Re-derives period, floor and subcategory after the project, department or stage changes.
function place(ctx, f) {
  const structures = structuresOf(ctx.state.configs[f.project]);
  const structure = structures.find((s) => s.name === f.structure) ?? structures[0];
  const out = { ...f, structure: structure?.name ?? '' };
  out.period = defaultPeriod(ctx, out);
  if (isTakeoff(out)) return { ...out, level: 'All levels', levelTo: '', subcategory: TAKEOFF };
  if (!structure?.levels.includes(out.level)) { out.level = firstLevel(structure); out.levelTo = ''; }
  if (out.subcategory === TAKEOFF) out.subcategory = '';
  return out;
}

export const creatableStages = ({ rules, access }, project, service) => stagesFor(service).filter((s) => rules.canCreate(access, project, service, s));

// A new record starts on the first open project / department / stage that matches the filters.
export function newEntry(ctx) {
  const { rules, access, state, filters } = ctx;
  const pairs = ctx.allProjects.flatMap((project) => access.services.flatMap((service) => creatableStages(ctx, project, service).map((stage) => ({ project, service, stage }))));
  const open = (x) => (x.stage === 'Construction' ? openPeriods(ctx, x.project, x.service).length > 0 : !rules.isLocked(x.project, x.stage, x.service, MILESTONE));
  const fit = pairs.filter((x) => ['project', 'service', 'stage'].every((k) => filters[k] === 'All' || x[k] === filters[k]));
  const pick = fit.find(open) ?? pairs.find(open) ?? fit[0] ?? pairs[0];
  if (!pick) return null;
  return place(ctx, {
    ...pick, reportDate: state.today, structure: '', level: '', levelTo: '', category: 'Towers', subcategory: '', classification: 'Built-up',
    includeInTotal: true, drawingNo: '', drawingRev: '', area: '', qcArea: '', detail: '', measRef: '', boqRef: '', siteVisit: '',
    variationReason: '', remarks: '',
  });
}

export function entryToForm(e) {
  const ranged = e.levels?.length > 1 && e.level !== 'All levels';
  const text = (k) => e[k] ?? '';
  return {
    project: e.project, service: e.service, stage: e.stage, period: e.period, reportDate: text('reportDate'),
    structure: text('structure'), level: ranged ? e.levels[0] : text('level'), levelTo: ranged ? e.levels.at(-1) : '',
    category: text('category'), subcategory: text('subcategory'), classification: e.classification ?? 'Built-up', includeInTotal: e.includeInTotal !== false,
    drawingNo: text('drawingNo'), drawingRev: text('drawingRev'), area: e.area ?? '', qcArea: e.qcArea ?? '', detail: text('detail'),
    measRef: text('measRef'), boqRef: text('boqRef'), siteVisit: text('siteVisit'), variationReason: text('variationReason'), remarks: text('remarks'),
  };
}

export function changeForm(ctx, form, key, value) {
  const next = { ...form, [key]: value };
  if (key === 'project') {
    if (!creatableStages(ctx, value, next.service).length) next.service = ctx.access.services.find((s) => creatableStages(ctx, value, s).length) ?? next.service;
    const structure = structuresOf(ctx.state.configs[value])[0];
    Object.assign(next, { structure: structure?.name ?? '', level: firstLevel(structure), levelTo: '', siteVisit: '' });
  }
  if (key === 'project' || key === 'service' || key === 'stage') {
    const stages = creatableStages(ctx, next.project, next.service);
    if (!stages.includes(next.stage)) next.stage = stages[0] ?? next.stage;
    return place(ctx, next);
  }
  if (key === 'structure') {
    if (next.level !== 'All levels') next.level = firstLevel(structuresOf(ctx.state.configs[next.project]).find((s) => s.name === value));
    next.levelTo = '';
  }
  if (key === 'level') next.levelTo = '';
  if (key === 'category') next.subcategory = '';
  return next;
}

// The floors covered and the label the server will store ('L1–L5').
export function rangeOf(form, levels) {
  if (form.stage !== 'Construction' && form.level !== 'All levels' && form.levelTo) {
    const from = levels.indexOf(form.level);
    const to = levels.indexOf(form.levelTo);
    if (from >= 0 && to > from) return { floors: to - from + 1, label: `${form.level}–${form.levelTo}` };
  }
  return { floors: 1, label: form.level };
}

const num = (v) => (v === '' || v == null ? null : Number(v));

// Only the fields that apply are sent; the API rejects unknown keys.
export function entryBody(form) {
  const keys = ['project', 'stage', 'service', 'structure', 'level', 'category', 'subcategory', 'classification', 'includeInTotal', 'drawingNo', 'drawingRev', 'variationReason', 'remarks'];
  const body = { ...Object.fromEntries(keys.map((k) => [k, form[k]])), area: num(form.area) };
  if (form.reportDate) body.reportDate = form.reportDate;
  if (form.stage === 'Construction') body.period = form.period;
  else if (form.levelTo && form.level !== 'All levels') body.levelTo = form.levelTo;
  if (form.service === 'QS') Object.assign(body, { measRef: form.measRef, boqRef: form.boqRef });
  if (form.service === 'QA/QC') Object.assign(body, { measRef: form.measRef, qcArea: num(form.qcArea), detail: form.detail, siteVisit: form.siteVisit || null });
  return body;
}
