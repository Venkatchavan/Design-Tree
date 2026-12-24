// 22 Dec 2026: Project Area & SFT API. Every permission and check comes from utils/areaRules.js.
import { istDayKey } from '../config/attendance.js';
import { AreaConfig } from '../models/area/AreaConfig.js';
import { AreaEntry } from '../models/area/AreaEntry.js';
import { AreaRequest } from '../models/area/AreaRequest.js';
import { AreaSubmission } from '../models/area/AreaSubmission.js';
import { AreaVariation } from '../models/area/AreaVariation.js';
import { AreaAudit } from '../models/area/AreaAudit.js';
import { Counter } from '../models/Counter.js';
import { Discrepancy } from '../models/Discrepancy.js';
import { Employee } from '../models/Employee.js';
import { userIdsForEmployees } from '../models/Notification.js';
import { Project } from '../models/Project.js';
import { Rfi } from '../models/Rfi.js';
import { SiteVisit } from '../models/SiteVisit.js';
import {
  adminUserIds, approverUserIds, audit, CONFIG_DEFAULTS, departmentLeads, diff, leadNames, loadRulesState, nextSeq, plain,
  shapeConfig, shapeRecord, show, teamUserIds, tell,
} from '../services/areaStore.js';
import { areaAccess } from '../utils/areaAccess.js';
import {
  ALL_SERVICES, AREA_OF_RECORD, CATEGORIES, createAreaRules, DESIGN_SERVICES, live, MILESTONE, periodLabel,
  structuresOf, TAKEOFF, VARIATION_ROLES,
} from '../utils/areaRules.js';
import { QAQC_DEPT } from '../utils/qaqcScope.js';
import {
  approveSchema, configSchema, decideSchema, entrySchema, entryUpdateSchema, exceptionSchema, previousAreaSchema,
  requestSchema, returnSchema, submitSchema, variationSchema, variationUpdateSchema,
} from '../validation/area.schema.js';

const OID = /^[0-9a-fA-F]{24}$/;
const LOCKED = ['submitted', 'resubmitted', 'approved'];
const WAITING = ['submitted', 'resubmitted'];
const DAY_MS = 86400000;
const DISC_SEVERITY = { Minor: 'Low', Major: 'High' };
const sid = (v) => String(v?._id ?? v ?? '');
const today = () => istDayKey(new Date());
const addDays = (day, n) => new Date(new Date(`${day}T00:00:00.000Z`).getTime() + n * DAY_MS);

class Refused extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const refuse = (status, message, extra) => { throw new Refused(status, message, extra); };

// Access is checked once for every endpoint; view-only logins can never write.
const handle = (fn) => async (req, res, next) => {
  try {
    const access = await areaAccess(req.user);
    if (!access.allowed) return res.status(403).json({ message: 'You do not have access to Project Area Variance.' });
    if (req.method !== 'GET' && access.readOnly) return res.status(403).json({ message: 'Your access is view only.' });
    return await fn({ req, res, access, userId: String(req.user.id) });
  } catch (err) {
    if (err instanceof Refused) return res.status(err.status).json({ message: err.message, ...err.extra });
    return next(err);
  }
};
const parse = (schema, body) => {
  const out = schema.safeParse(body ?? {});
  if (out.success) return out.data;
  const issue = out.error.issues[0];
  const where = issue?.path?.join('.');
  return refuse(400, issue?.code === 'unrecognized_keys' ? `Unexpected field: ${issue.keys.join(', ')}.` : `${issue?.message ?? 'Invalid request.'}${issue?.message?.startsWith('Invalid') && where ? ` (${where})` : ''}`);
};

const inScope = (access, project) => access.projectIds == null || access.projectIds.includes(String(project));
const byRef = (Model, field, value) => (OID.test(value) ? Model.findById(value) : Model.findOne({ [field]: String(value) }));
const isDuplicateKey = (err) => err?.code === 11000;

// State and rules of one project the caller can see; 404 outside the scope, 409 before setup.
async function projectContext(ctx, project) {
  if (!inScope(ctx.access, project)) refuse(404, 'Project not found.');
  const state = await loadRulesState(project);
  if (!state.configs[project]) refuse(409, 'This project has no area configuration yet.');
  return { state, config: state.configs[project], rules: createAreaRules(state, today()) };
}

const createRefusal = (access, service, stage) => {
  if (stage === 'CD' && access.role !== 'admin') return 'Only Admin enters Concept Design area.';
  if (stage !== 'CD' && access.role === 'admin') return 'Admin enters Concept Design area only.';
  return `You cannot enter ${service} ${stage} area on this project.`;
};
const lockedMessage = (service, stage, period) => `The ${service} ${stage === 'Construction' ? periodLabel(period) : stage} submission is locked. Raise a change request on approved records, or ask Admin to reopen it.`;

/* ---------------------------------- state ---------------------------------- */

// Other departments' figures needed for comparison: no names, remarks or references.
const REFERENCE_KEYS = ['entryId', 'project', 'stage', 'service', 'period', 'reportDate', 'structure', 'level', 'levels', 'floors', 'category', 'subcategory', 'classification', 'includeInTotal', 'drawingNo', 'drawingRev', 'area', 'qcArea', 'status', 'archived', 'superseded'];
const asReference = (e) => ({ reference: true, ...Object.fromEntries(REFERENCE_KEYS.map((k) => [k, e[k]])), ...(e.exception && { exception: {} }) });
function isReference(access, e) {
  if (!live(e)) return false;
  if (!['qs', 'qshead', 'qaqc', 'qaqchead'].includes(access.role)) return false;
  if (e.service === AREA_OF_RECORD) return e.stage !== 'Construction';
  return access.role.startsWith('qaqc') && e.service === 'QS' && e.stage === 'Construction';
}
const hidesVariation = (access, v) => access.role === 'ptl' && v.intimatedRole === 'PTL' && !!v.department && v.department !== access.dept;

export const state = handle(async (ctx) => {
  const { access } = ctx;
  const configs = await AreaConfig.find(access.projectIds == null ? {} : { project: { $in: access.projectIds } }).lean();
  const projects = await Project.find({ _id: { $in: configs.map((c) => c.project) } }).select('name code jobNumber branch').sort({ name: 1 }).lean();
  const ids = projects.map((p) => p._id);
  const inIds = { project: { $in: ids } };
  const mine = { ...inIds, service: { $in: access.services } };
  const seesVisits = ['admin', 'qaqc', 'qaqchead'].includes(access.role);
  const [entries, submissions, requests, variations, history, siteVisits] = await Promise.all([
    AreaEntry.find(inIds).sort({ _id: 1 }).lean(),
    AreaSubmission.find(mine).lean(),
    AreaRequest.find(mine).sort({ _id: -1 }).lean(),
    AreaVariation.find(inIds).sort({ _id: 1 }).lean(),
    AreaAudit.find({ ...inIds, service: { $in: [...access.services, null] } }).sort({ at: -1, _id: -1 }).limit(500).lean(),
    seesVisits ? SiteVisit.find(inIds).select('visitId date visitType project').sort({ date: -1 }).lean() : [],
  ]);
  const rows = entries.map(shapeRecord);
  const [leads, discrepancies] = await Promise.all([
    leadNames(ids, configs),
    Discrepancy.find({ _id: { $in: rows.map((e) => e.discrepancy).filter(Boolean) } }).select('status').lean(),
  ]);
  const discStatus = new Map(discrepancies.map((d) => [sid(d), d.status]));
  for (const e of rows) if (e.discrepancy) e.discrepancyStatus = discStatus.get(e.discrepancy) ?? '';
  const known = new Set(ids.map(String));
  const body = {
    today: today(),
    access: {
      allowed: true, role: access.role, label: access.label, name: access.name, services: access.services, approves: access.approves,
      readOnly: access.readOnly, dept: access.dept, projectIds: access.projectIds,
    },
    projects: projects.map((p) => ({ _id: sid(p), name: p.name, code: p.jobNumber || p.code, branch: p.branch ?? '' })),
    configs: Object.fromEntries(configs.filter((c) => known.has(sid(c.project))).map((c) => [sid(c.project), shapeConfig(c)])),
    entries: rows.filter((e) => access.services.includes(e.service)),
    references: rows.filter((e) => !access.services.includes(e.service) && isReference(access, e)).map(asReference),
    leads: Object.fromEntries(Object.entries(leads).map(([p, row]) => [p, Object.fromEntries(Object.entries(row).filter(([s]) => access.services.includes(s)))])),
    submissions: submissions.map(shapeRecord),
    requests: requests.map(shapeRecord),
    variations: variations.map(shapeRecord).filter((v) => !hidesVariation(access, v)),
    audit: history.map(shapeRecord),
    siteVisits: plain(siteVisits.map((v) => ({ _id: v._id, visitId: v.visitId, date: v.date, visitType: v.visitType, project: v.project }))),
  };
  if (access.role === 'ptl') {
    // Projects this Team Lead can open for area entry: their own, and those of their branch.
    const rows = await Project.find({ status: { $nin: ['Completed', 'Cancelled'] }, $or: [{ _id: { $in: access.projectIds } }, ...(access.branch ? [{ branch: access.branch }] : [])] })
      .select('name code jobNumber').sort({ name: 1 }).lean();
    const setUp = new Map((await AreaConfig.find({ project: { $in: rows.map((p) => p._id) } }).select('project services').lean()).map((c) => [sid(c.project), c.services]));
    body.startable = rows.filter((p) => !(known.has(sid(p)) && setUp.get(sid(p))?.includes(access.dept)))
      .map((p) => ({ _id: sid(p), name: p.name, code: p.jobNumber || p.code, configured: setUp.has(sid(p)) }));
  }
  if (access.role === 'admin') {
    const [unconfigured, people] = await Promise.all([
      Project.find({ _id: { $nin: ids } }).select('name code jobNumber').sort({ name: 1 }).lean(),
      Employee.find({ department: QAQC_DEPT, status: { $ne: 'Exited' } }).select('firstName lastName empId designation').sort({ firstName: 1 }).lean(),
    ]);
    body.unconfigured = unconfigured.map((p) => ({ _id: sid(p), name: p.name, code: p.jobNumber || p.code }));
    body.employees = people.map((e) => ({ _id: sid(e), name: [e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId, designation: e.designation ?? '' }));
  }
  return ctx.res.json(body);
});

/* --------------------------------- config ---------------------------------- */

const RESERVED = ['basement', 'podium', 'clubhouse', 'amenities', 'site services', 'ancillary', 'external'];
const describeTowers = (towers) => towers.map((t) => `${t.name} G+${t.floors}${t.refuge.length ? ` (refuge ${t.refuge.join(', ')})` : ''}${t.service.length ? ` (service ${t.service.join(', ')})` : ''}`).join('; ');

function configChanges(before, after, leadName) {
  const rows = [
    ['Towers', describeTowers(before.towers), describeTowers(after.towers)],
    ...[['basements', 'Basements'], ['podiums', 'Podium levels'], ['stilts', 'Stilt floors'], ['clubhouses', 'Clubhouses'], ['clubFloors', 'Floors per clubhouse'],
      ['parkingLevels', 'Parking levels'], ['units', 'Residential units'], ['stageReached', 'Stage reached'], ['constructionDueDay', 'Construction report due day']]
      .map(([k, label]) => [label, before[k], after[k]]),
    ['Ancillary structures', before.ancillary.join(', '), after.ancillary.join(', ')],
    ['Services tracked', before.services.join(', '), after.services.join(', ')],
    ['QA/QC lead', leadName(before.qaqcLead), leadName(after.qaqcLead)],
    ...['CD', 'TD', 'GFC'].flatMap((st) => ALL_SERVICES.map((s) => [`Deadline ${st} ${s}`, before.deadlines[st]?.[s], after.deadlines[st]?.[s]])),
    ...[['drawingNo', 'Drawing number mandatory'], ['drawingRev', 'Drawing revision mandatory'], ['measRef', 'Measurement reference mandatory']]
      .map(([k, label]) => [label, !!before.mandatory[k], !!after.mandatory[k]]),
  ];
  return rows.map(([field, from, to]) => ({ field, from: show(from), to: show(to) })).filter((c) => c.from !== c.to);
}

// A tower, floor or service that has live records cannot disappear.
async function refuseRemoval(project, before, after) {
  const entries = await AreaEntry.find({ project, archived: false, superseded: false }).select('service structure level levels').lean();
  const gone = before.services.find((s) => !after.services.includes(s) && entries.some((e) => e.service === s));
  if (gone) refuse(409, `${gone} has area records and cannot be removed.`);
  const was = new Map(structuresOf(before).map((s) => [s.name, s]));
  const now = new Map(structuresOf(after).map((s) => [s.name, s]));
  for (const e of entries) {
    const old = was.get(e.structure);
    if (!old) continue;
    const next = now.get(e.structure);
    if (!next) refuse(409, `${e.structure} has area records and cannot be removed.`);
    const lost = (e.levels?.length ? e.levels : [e.level]).find((l) => old.levels.includes(l) && !next.levels.includes(l));
    if (lost) refuse(409, `${e.structure} ${lost} has area records and cannot be removed.`);
  }
}

export const saveConfig = handle(async (ctx) => {
  const { access, req, res } = ctx;
  if (!['admin', 'ptl'].includes(access.role)) refuse(403, 'Only Admin or a Team Lead sets up project areas.');
  if (!OID.test(req.params.projectId)) refuse(404, 'Project not found.');
  const project = req.params.projectId.toLowerCase();
  const body = parse(configSchema, req.body);
  const [found, existing] = await Promise.all([Project.findById(project).select('name code jobNumber branch').lean(), AreaConfig.findOne({ project }).lean()]);
  if (!found || (access.role === 'ptl' && !inScope(access, project) && (!access.branch || found.branch !== access.branch))) refuse(404, 'Project not found.');
  // A Team Lead sets the towers and floors only where nobody has, or where they did it themselves;
  // otherwise the saved structure stays and only their own service is added.
  const joins = access.role === 'ptl' && existing && sid(existing.setupBy) !== sid(access.employee);
  if (access.role === 'ptl') {
    for (const k of ['deadlines', 'constructionDueDay', 'mandatory', 'qaqcLead']) delete body[k];
    if (joins) for (const k of Object.keys(body)) delete body[k];
    body.services = [...new Set([...(existing?.services ?? ['Structural']), access.dept])];
  }
  const before = shapeConfig(existing ?? CONFIG_DEFAULTS);
  const merged = { ...before, ...body, deadlines: { ...before.deadlines, ...body.deadlines } };
  if (body.qaqcLead === '') merged.qaqcLead = null;
  merged.services = ALL_SERVICES.filter((s) => merged.services.includes(s));
  merged.towers = merged.towers.map((t) => ({ name: t.name, floors: t.floors, refuge: t.refuge ?? [], service: t.service ?? [] }));
  merged.mandatory = { ...before.mandatory, ...body.mandatory };
  merged.deadlines = Object.fromEntries(['CD', 'TD', 'GFC'].map((st) => [st, Object.fromEntries(Object.entries(merged.deadlines?.[st] ?? {}).filter(([, v]) => v))]));
  if (!merged.services.length) refuse(400, 'Select at least one service.');
  const names = merged.towers.map((t) => t.name.toLowerCase());
  if (new Set(names).size !== names.length) refuse(400, 'Tower names must be different.');
  const reserved = merged.towers.find((t) => RESERVED.includes(t.name.toLowerCase()));
  if (reserved) refuse(400, `"${reserved.name}" is a built-in structure. Give the tower another name.`);
  for (const t of merged.towers) {
    if ([...t.refuge, ...t.service].some((n) => n < 1 || n > t.floors)) refuse(400, `${t.name}: refuge and service floors must be between 1 and ${t.floors}.`);
  }
  if (merged.qaqcLead && !(await Employee.exists({ _id: merged.qaqcLead, department: QAQC_DEPT, status: { $ne: 'Exited' } }))) refuse(400, 'Choose the QA/QC lead from the QA/QC department.');
  if (existing) await refuseRemoval(project, before, merged);

  const leads = await Employee.find({ _id: { $in: [before.qaqcLead, merged.qaqcLead].filter(Boolean) } }).select('firstName lastName empId').lean();
  const leadName = (v) => { const e = leads.find((x) => sid(x) === sid(v)); return e ? [e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId : ''; };
  const changes = configChanges(before, merged, leadName);
  const opens = access.role === 'ptl' ? { $addToSet: { entryLeads: access.employee }, ...(!existing && { $setOnInsert: { setupBy: access.employee } }) } : {};
  if (existing && !changes.length && !opens.$addToSet) return res.json({ item: before });
  const saved = await AreaConfig.findOneAndUpdate({ project }, { $set: merged, ...opens }, { upsert: true, returnDocument: 'after' }).lean();
  await audit(ctx, { project, action: existing ? 'Configuration changed' : 'Configuration created', ref: found.jobNumber || found.code, changes });
  return res.json({ item: shapeConfig(saved) });
});

/* --------------------------------- entries --------------------------------- */

// Turns structure + level (+ levelTo, or an 'L1–L5' label) into the stored location.
function locate(config, { structure, level, levelTo, stage, service }) {
  let from = level ?? '';
  let to = levelTo ?? '';
  if (from.includes('–')) {
    const [a, b] = from.split('–');
    from = a; to = to || b;
  }
  if (!structure) {
    if (from) refuse(400, 'Choose the tower / structure first.');
    return { structure: '', level: '', levels: [], floors: 1 };
  }
  const s = structuresOf(config).find((x) => x.name === structure);
  if (!s) refuse(400, `This project has no structure called ${structure}.`);
  if (!from) return { structure, level: '', levels: [], floors: 1 };
  if (from === 'All levels') {
    if (!(service === 'QS' && stage !== 'Construction')) refuse(400, '"All levels" is only for the QS take-off.');
    return { structure, level: from, levels: [...s.levels], floors: 1 };
  }
  const start = s.levels.indexOf(from);
  if (start < 0) refuse(400, `${structure} has no floor ${from}.`);
  if (!to || to === from) return { structure, level: from, levels: [from], floors: 1 };
  if (stage === 'Construction') refuse(400, 'A range of floors is only for the design stages.');
  const end = s.levels.indexOf(to);
  if (end <= start || !/^L\d+$/.test(to)) refuse(400, 'The last floor of the range must be a higher floor of the same structure.');
  const levels = s.levels.slice(start, end + 1);
  return { structure, level: `${levels[0]}–${levels.at(-1)}`, levels, floors: levels.length };
}

function checkCategory({ category, subcategory, service }) {
  if (!subcategory) return;
  const allowed = [...(CATEGORIES[category] ?? []), ...(service === 'QS' ? [TAKEOFF] : [])];
  if (!allowed.includes(subcategory)) refuse(400, 'The area subcategory does not belong to the area category.');
}

const TEXT_KEYS = ['category', 'subcategory', 'drawingNo', 'drawingRev', 'detail', 'measRef', 'boqRef', 'variationReason', 'remarks'];
const num = (v) => (v === '' || v == null ? null : v);
const ENTRY_FIELDS = [
  ['period', 'Reporting period'], ['reportDate', 'Reporting date'], ['structure', 'Structure'], ['level', 'Level'], ['category', 'Category'],
  ['subcategory', 'Subcategory'], ['classification', 'Classification'], ['includeInTotal', 'Include in total'], ['drawingNo', 'Drawing number'],
  ['drawingRev', 'Drawing revision'], ['area', 'Area'], ['qcArea', 'QC-inspected area'], ['detail', 'Details'], ['measRef', 'Measurement ref'],
  ['boqRef', 'BOQ ref'], ['siteVisitNo', 'Site visit'], ['variationReason', 'Variation reason'], ['remarks', 'Remarks'],
];
const entryRef = (e) => [e.entryId, [e.structure, e.level].filter(Boolean).join(' '), e.subcategory].filter(Boolean).join(' · ');

function periodFor(stage, period) {
  if (stage !== 'Construction') return MILESTONE;
  if (!period || period === MILESTONE) refuse(400, 'Select the reporting month.');
  if (period > today().slice(0, 7)) refuse(400, 'The reporting month cannot be in the future.');
  return period;
}

async function visitFor(service, project, id) {
  if (!id) return { siteVisit: null, siteVisitNo: '' };
  if (service !== 'QA/QC') refuse(400, 'Only QA/QC entries link a site visit.');
  const visit = await SiteVisit.findOne({ _id: id, project }).select('visitId').lean();
  if (!visit) refuse(400, 'Choose a site visit of this project.');
  return { siteVisit: id, siteVisitNo: visit.visitId ?? '' };
}

function checkDiscrepancy(access, service, input, existing) {
  if (!input) return;
  if (service !== 'QA/QC' || !access.role.startsWith('qaqc')) refuse(403, 'Only QA/QC can log a Structural area discrepancy.');
  if (existing?.discrepancy) refuse(409, `This record is already linked to ${existing.discrepancyNo}.`);
}

function checkDuplicate(rules, candidate, confirmed) {
  if (confirmed || !candidate.structure || !candidate.level || !candidate.subcategory) return;
  const other = rules.duplicateOf(candidate);
  if (other) refuse(409, `${other.entryId} already records ${candidate.subcategory} for ${candidate.structure} ${other.level}. Saving flags both as possible duplicates.`, { duplicateOf: other.entryId });
}

// The discrepancy goes into the existing QA/QC Discrepancy Log, the RFI into the Design RFI log.
// The site visit is named in the text, not linked: editing that visit would overwrite a linked row.
async function raiseDiscrepancy(ctx, entry, input) {
  const day = today();
  const year = new Date().getFullYear();
  const counter = await Counter.findOneAndUpdate({ name: `discrepancy-${year}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  const where = [[entry.structure, entry.level].filter(Boolean).join(' '), `area entry ${entry.entryId}`, entry.siteVisitNo && `site visit ${entry.siteVisitNo}`].filter(Boolean).join(', ');
  const severity = DISC_SEVERITY[input.severity] ?? input.severity ?? 'High';
  const doc = await Discrepancy.create({
    project: entry.project,
    discId: `DA-${year}-${String(counter.seq).padStart(2, '0')}`,
    kind: 'Drawing', category: 'Drawing', qaqc: true, discipline: AREA_OF_RECORD,
    issue: `${input.issue} (${where})`, severity,
    raised: new Date(), due: addDays(day, 3), targetDate: addDays(day, 3), status: 'Open',
    raisedByEmployee: ctx.access.employee || undefined, createdBy: ctx.userId,
    history: [{ by: ctx.userId, byName: ctx.access.name, action: 'Discrepancy raised', toStatus: 'Open', note: input.issue.slice(0, 500) }],
  });
  const link = { discrepancy: doc._id, discrepancyNo: doc.discId };
  const leads = await departmentLeads(entry.project, AREA_OF_RECORD);
  if (input.raiseRfi) {
    const rfiCounter = await Counter.findOneAndUpdate({ name: `rfi-${year}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
    const rfi = await Rfi.create({
      project: entry.project,
      rfiNo: `RFI-${year}-${String(rfiCounter.seq).padStart(3, '0')}`,
      type: 'Design Issue',
      description: `Area discrepancy ${doc.discId}: ${input.issue} (${where})`,
      team: AREA_OF_RECORD, service: AREA_OF_RECORD, raisedBy: ctx.userId,
      assignedTo: leads.map((l) => l.name).filter(Boolean).join(', ') || 'Structural team (PTL)',
      assignedLead: leads[0]?.employee,
      due: addDays(day, 7), status: 'Open',
    });
    Object.assign(link, { rfi: rfi._id, rfiNo: rfi.rfiNo });
  }
  await AreaEntry.updateOne({ _id: entry._id }, { $set: link });
  await audit(ctx, { project: entry.project, service: 'QA/QC', stage: entry.stage, action: 'Discrepancy raised', ref: `${[link.discrepancyNo, link.rfiNo].filter(Boolean).join(' + ')} for ${entry.entryId}`, reason: input.issue });
  await tell(ctx, {
    users: async () => [...(await userIdsForEmployees(leads.map((l) => l.employee))), ...(await approverUserIds('QA/QC'))],
    project: entry.project, type: 'area-discrepancy',
    title: `Structural area discrepancy ${link.discrepancyNo}`, detail: `${input.issue} (${where})${link.rfiNo ? ` · ${link.rfiNo}` : ''}`,
  });
}

async function entryResponse(ctx, id, rules, status = 200) {
  const item = shapeRecord(await AreaEntry.findById(id).lean());
  return ctx.res.status(status).json({ item, missing: rules.missing(item) });
}

export const createEntry = handle(async (ctx) => {
  const { access, req } = ctx;
  const b = parse(entrySchema, req.body);
  const { project, stage, service } = b;
  const { config, rules } = await projectContext(ctx, project);
  if (!rules.canCreate(access, project, service, stage)) refuse(403, createRefusal(access, service, stage));
  const period = periodFor(stage, b.period);
  if (rules.isLocked(project, stage, service, period)) refuse(409, lockedMessage(service, stage, period));
  const entry = {
    project, stage, service, period, reportDate: b.reportDate || today(),
    ...locate(config, { structure: b.structure, level: b.level, levelTo: b.levelTo, stage, service }),
    ...Object.fromEntries(TEXT_KEYS.map((k) => [k, b[k] ?? ''])),
    classification: b.classification ?? 'Built-up', includeInTotal: b.includeInTotal ?? true,
    area: num(b.area), qcArea: service === 'QA/QC' ? num(b.qcArea) : null,
    ...(await visitFor(service, project, b.siteVisit)),
  };
  checkCategory(entry);
  checkDiscrepancy(access, service, b.discrepancy);
  checkDuplicate(rules, entry, b.confirmDuplicate);
  const now = new Date();
  const doc = await AreaEntry.create({
    ...entry, entryId: await nextSeq('area-entry', 'AR'), status: 'draft',
    enteredBy: ctx.userId, enteredByName: access.name, enteredAt: now, modifiedByName: access.name, modifiedAt: now,
  });
  // A submission sent while this was being saved must not gain an unchecked record.
  if (await AreaSubmission.exists({ project, stage, service, period, status: { $in: LOCKED } })) {
    const removed = await AreaEntry.deleteOne({ _id: doc._id, status: 'draft' });
    if (removed.deletedCount) refuse(409, lockedMessage(service, stage, period));
  }
  await audit(ctx, { project, service, stage, action: 'Entry created', ref: entryRef(doc), changes: diff({}, doc, ENTRY_FIELDS.filter(([k]) => ['area', 'qcArea'].includes(k))) });
  if (b.discrepancy) await raiseDiscrepancy(ctx, doc.toObject(), b.discrepancy);
  return entryResponse(ctx, doc._id, rules, 201);
});

// The record, its project's rules, and 404 when the caller may not see it.
async function entryContext(ctx, ref) {
  const raw = await byRef(AreaEntry, 'entryId', ref).lean();
  if (!raw || !inScope(ctx.access, raw.project) || !ctx.access.services.includes(raw.service)) refuse(404, 'Record not found.');
  const entry = shapeRecord(raw);
  return { raw, entry, ...(await projectContext(ctx, entry.project)) };
}
function requireEditable(ctx, rules, entry) {
  if (!live(entry)) refuse(409, 'This record was archived or replaced.');
  if (!['draft', 'returned'].includes(entry.status) || rules.isLocked(entry.project, entry.stage, entry.service, entry.period)) refuse(409, lockedMessage(entry.service, entry.stage, entry.period));
  if (!rules.canEdit(ctx.access, entry)) refuse(403, createRefusal(ctx.access, entry.service, entry.stage));
}
const unchanged = (raw) => ({ _id: raw._id, status: raw.status, archived: false, superseded: false, modifiedAt: raw.modifiedAt });
const STALE = 'This record was changed by someone else. Refresh and try again.';

export const updateEntry = handle(async (ctx) => {
  const { access, req } = ctx;
  const b = parse(entryUpdateSchema, req.body);
  const { raw, entry, config, rules } = await entryContext(ctx, req.params.id);
  requireEditable(ctx, rules, entry);
  if ((b.project && b.project !== entry.project) || (b.stage && b.stage !== entry.stage) || (b.service && b.service !== entry.service)) refuse(400, 'The project, department and stage of a record cannot be changed.');
  const { project, stage, service } = entry;
  const next = { ...entry };
  if (b.period) next.period = periodFor(stage, b.period);
  if (next.period !== entry.period && rules.isLocked(project, stage, service, next.period)) refuse(409, lockedMessage(service, stage, next.period));
  if (b.reportDate) next.reportDate = b.reportDate;
  if (b.structure !== undefined || b.level !== undefined || b.levelTo !== undefined) {
    const structure = b.structure === undefined ? entry.structure : b.structure ?? '';
    const sendsLevel = b.level !== undefined;
    Object.assign(next, locate(config, {
      structure, stage, service,
      level: sendsLevel ? b.level : entry.level,
      levelTo: b.levelTo,
    }));
  }
  for (const k of TEXT_KEYS) if (b[k] !== undefined) next[k] = b[k] ?? '';
  if (b.classification) next.classification = b.classification;
  if (b.includeInTotal !== undefined) next.includeInTotal = b.includeInTotal;
  if (b.area !== undefined) next.area = num(b.area);
  if (b.qcArea !== undefined && service === 'QA/QC') next.qcArea = num(b.qcArea);
  if (b.siteVisit !== undefined && sid(b.siteVisit) !== sid(entry.siteVisit)) Object.assign(next, await visitFor(service, project, b.siteVisit));
  checkCategory(next);
  checkDiscrepancy(access, service, b.discrepancy, entry);
  checkDuplicate(rules, next, b.confirmDuplicate);

  const changes = diff(entry, next, ENTRY_FIELDS);
  if (changes.length || sid(next.siteVisit) !== sid(entry.siteVisit)) {
    // An authorised exception was for the old figure and place.
    if (next.area !== entry.area || next.structure !== entry.structure || next.level !== entry.level) next.exception = null;
    const keys = ['period', 'reportDate', 'structure', 'level', 'levels', 'floors', 'classification', 'includeInTotal', 'area', 'qcArea', 'siteVisit', 'siteVisitNo', 'exception', ...TEXT_KEYS];
    const saved = await AreaEntry.findOneAndUpdate(unchanged(raw), { $set: { ...Object.fromEntries(keys.map((k) => [k, next[k]])), modifiedByName: access.name, modifiedAt: new Date() } }, { returnDocument: 'after' }).lean();
    if (!saved) refuse(409, STALE);
    await audit(ctx, { project, service, stage, action: 'Entry updated', ref: entryRef(next), changes });
  }
  if (b.discrepancy) await raiseDiscrepancy(ctx, { ...next, _id: raw._id }, b.discrepancy);
  return entryResponse(ctx, raw._id, rules);
});

export const deleteEntry = handle(async (ctx) => {
  const { access, req, res } = ctx;
  const { raw, entry, rules } = await entryContext(ctx, req.params.id);
  requireEditable(ctx, rules, entry);
  const archive = { byName: access.name, at: new Date().toISOString(), reason: 'Draft deleted by owner' };
  const saved = await AreaEntry.findOneAndUpdate(unchanged(raw), { $set: { archived: true, archive } }, { returnDocument: 'after' }).lean();
  if (!saved) refuse(409, STALE);
  await audit(ctx, { project: entry.project, service: entry.service, stage: entry.stage, action: 'Draft deleted', ref: entryRef(entry), reason: archive.reason });
  return res.json({ item: shapeRecord(saved) });
});

export const authoriseException = handle(async (ctx) => {
  const { access, req, res } = ctx;
  if (access.role !== 'admin') refuse(403, 'Only Admin authorises areas above GFC.');
  const b = parse(exceptionSchema, req.body);
  const { raw, entry, rules } = await entryContext(ctx, req.params.id);
  if (!live(entry) || !rules.isAboveGfc(entry)) refuse(409, 'This record is not above the GFC area.');
  if (entry.exception) refuse(409, 'An exception is already authorised for this record.');
  const exception = { byName: access.name, at: new Date().toISOString(), note: b.note ?? '' };
  const saved = await AreaEntry.findOneAndUpdate({ _id: raw._id, exception: null, area: raw.area, archived: false, superseded: false }, { $set: { exception } }, { returnDocument: 'after' }).lean();
  if (!saved) refuse(409, STALE);
  await audit(ctx, { project: entry.project, service: entry.service, stage: entry.stage, action: 'Variation exception authorised', ref: entryRef(entry), changes: [{ field: 'Exception', from: 'Not authorised', to: 'Authorised' }], reason: b.note || entry.variationReason });
  await tell(ctx, { users: entry.enteredBy ? [entry.enteredBy] : [], project: entry.project, type: 'area-exception', title: 'Area above GFC authorised', detail: entryRef(entry) });
  return res.json({ item: shapeRecord(saved) });
});

/* ------------------------------- submissions ------------------------------- */

const keyOf = ({ project, stage, service, period }) => ({ project, stage, service, period });
function checkPeriod({ stage, period }) {
  if ((stage === 'Construction') === (period === MILESTONE)) refuse(400, 'Select the reporting period.');
}
const submissionRef = (k) => `${k.stage} · ${k.service} · ${periodLabel(k.period)}`;
const liveRows = (k) => ({ ...k, archived: false, superseded: false });

export const submit = handle(async (ctx) => {
  const { access, req, res } = ctx;
  const b = parse(submitSchema, req.body);
  checkPeriod(b);
  const key = keyOf(b);
  const { project, stage, service, period } = key;
  const { rules } = await projectContext(ctx, project);
  if (!rules.canCreate(access, project, service, stage)) refuse(403, createRefusal(access, service, stage));
  const previous = await AreaSubmission.findOne(key).lean();
  if (previous && previous.status !== 'returned') refuse(409, `This submission is already ${previous.status}.`);

  // Claim first so no record can be added while the checklist runs; undone if it fails.
  const status = previous ? 'resubmitted' : 'submitted';
  const now = new Date();
  const fields = { status, checking: true, submittedBy: ctx.userId, submittedByName: access.name, submittedAt: now, approvedByName: '', approvedAt: null, comment: '' };
  const event = { at: now, by: ctx.userId, byName: access.name, action: previous ? 'Resubmitted' : 'Submitted', comment: '' };
  let claim;
  if (previous) claim = await AreaSubmission.findOneAndUpdate({ _id: previous._id, status: 'returned' }, { $set: fields, $push: { history: event } }, { returnDocument: 'after' }).lean();
  else claim = await AreaSubmission.create({ ...key, ...fields, history: [event] }).catch((err) => (isDuplicateKey(err) ? null : Promise.reject(err)));
  if (!claim) refuse(409, 'This submission was changed by someone else. Refresh and try again.');
  const undo = () => (previous ? AreaSubmission.replaceOne({ _id: previous._id }, previous) : AreaSubmission.deleteOne({ _id: claim._id }));

  let checklist;
  try {
    const fresh = await loadRulesState(project);
    checklist = createAreaRules(fresh, today()).checklist(project, stage, service, period, { confirmedDuplicates: !!b.confirmedDuplicates });
    if (checklist.every((c) => c.ok)) {
      await AreaEntry.updateMany(liveRows(key), { $set: { status, submittedAt: now } });
      await AreaSubmission.updateOne({ _id: claim._id }, { $unset: { checking: 1 } });
    }
  } catch (err) {
    await undo();
    throw err;
  }
  if (!checklist.every((c) => c.ok)) {
    await undo();
    refuse(409, 'Complete the checklist before submitting.', { checklist });
  }
  await audit(ctx, { project, service, stage, action: event.action, ref: submissionRef(key), changes: [{ field: 'Status', from: previous ? 'Returned for Correction' : 'Not submitted', to: previous ? 'Resubmitted' : 'Submitted' }] });
  await tell(ctx, { users: () => approverUserIds(service), project, type: 'area-submission', title: 'Area submission awaiting review', detail: `${submissionRef(key)} · ${access.name}` });
  return res.json({ item: shapeRecord(await AreaSubmission.findById(claim._id).lean()) });
});

// Approve, return and reopen: one atomic move of a waiting submission and its records.
async function decideSubmission(ctx, { key, to, action, comment = '' }) {
  const { access, res } = ctx;
  checkPeriod(key);
  await projectContext(ctx, key.project);
  const now = new Date();
  const approved = to === 'approved';
  const before = await AreaSubmission.findOneAndUpdate(
    // Admin's reopen also frees a submission whose checklist run was interrupted.
    { ...key, status: { $in: WAITING }, ...(action === 'Reopened' ? {} : { checking: { $ne: true } }) },
    { $set: { status: to, approvedByName: approved ? access.name : '', approvedAt: approved ? now : null, comment }, $unset: { checking: 1 }, $push: { history: { at: now, by: ctx.userId, byName: access.name, action, comment } } },
    { returnDocument: 'before' },
  ).lean();
  if (!before) refuse(409, 'There is nothing waiting for review here.');
  await AreaEntry.updateMany({ ...liveRows(key), status: { $in: WAITING } }, { $set: { status: to, approvedAt: approved ? now : null } });
  const label = { submitted: 'Submitted', resubmitted: 'Resubmitted', approved: 'Approved', returned: 'Returned for Correction' };
  await audit(ctx, { project: key.project, service: key.service, stage: key.stage, action, ref: submissionRef(key), changes: [{ field: 'Status', from: label[before.status], to: label[to] }], reason: comment });
  await tell(ctx, {
    users: before.submittedBy ? [before.submittedBy] : [], project: key.project, type: approved ? 'area-approved' : 'area-returned',
    title: `Area submission ${action.toLowerCase()}`, detail: `${submissionRef(key)}${comment ? ` · ${comment}` : ''}`,
  });
  return res.json({ item: shapeRecord(await AreaSubmission.findById(before._id).lean()) });
}
function requireApprover(access, service) {
  if (!access.approves.includes(service)) refuse(403, `You cannot approve ${service} records.`);
}

export const approve = handle(async (ctx) => {
  const b = parse(approveSchema, ctx.req.body);
  requireApprover(ctx.access, b.service);
  return decideSubmission(ctx, { key: keyOf(b), to: 'approved', action: 'Approved' });
});
export const returnSubmission = handle(async (ctx) => {
  const b = parse(returnSchema, ctx.req.body);
  requireApprover(ctx.access, b.service);
  return decideSubmission(ctx, { key: keyOf(b), to: 'returned', action: 'Returned for correction', comment: b.comment });
});
export const reopen = handle(async (ctx) => {
  if (ctx.access.role !== 'admin') refuse(403, 'Only Admin reopens a submission.');
  const b = parse(returnSchema, ctx.req.body);
  return decideSubmission(ctx, { key: keyOf(b), to: 'returned', action: 'Reopened', comment: b.comment });
});

/* --------------------------- change requests ------------------------------- */

const PROPOSED_FIELDS = [['area', 'Area'], ['qcArea', 'QC-inspected area'], ['drawingRev', 'Drawing revision'], ['structure', 'Structure'], ['level', 'Level'], ['category', 'Category'], ['subcategory', 'Subcategory']];

// The record as it would be after the correction, validated against the configuration.
function corrected(config, entry, proposed) {
  const next = { ...entry, ...proposed };
  if (proposed.structure !== undefined || proposed.level !== undefined) {
    Object.assign(next, locate(config, { structure: next.structure, level: next.level, stage: entry.stage, service: entry.service }));
  }
  checkCategory(next);
  return next;
}

export const createRequest = handle(async (ctx) => {
  const { access, req, res } = ctx;
  const b = parse(requestSchema, req.body);
  const { entry, config, rules } = await entryContext(ctx, b.entryId);
  if (!live(entry) || entry.status !== 'approved') refuse(409, 'Only approved records are changed through a request.');
  if (!rules.canRequest(access, entry)) refuse(403, createRefusal(access, entry.service, entry.stage));
  if (b.reason === 'Other' && !b.remarks) refuse(400, 'Remarks are mandatory when the reason is "Other".');
  let proposed = null;
  if (b.type === 'correction') {
    const sent = Object.entries(b.proposed ?? {}).filter(([k, v]) => v != null && v !== '' && (k !== 'qcArea' || entry.service === 'QA/QC'));
    const next = corrected(config, entry, Object.fromEntries(sent));
    proposed = Object.fromEntries(PROPOSED_FIELDS.filter(([k]) => next[k] !== entry[k]).map(([k]) => [k, next[k]]));
    if (!Object.keys(proposed).length) refuse(400, 'Enter the corrected values.');
  }
  if (await AreaRequest.exists({ entryId: entry.entryId, status: 'pending' })) refuse(409, 'A request is already waiting for this record.');
  const doc = await AreaRequest.create({
    requestId: await nextSeq('area-request', 'RQ'), type: b.type, project: entry.project, service: entry.service, stage: entry.stage,
    entryId: entry.entryId, reason: b.reason, remarks: b.remarks ?? '', proposed, byName: access.name, by: ctx.userId, at: new Date(),
  }).catch((err) => (isDuplicateKey(err) ? refuse(409, 'A request is already waiting for this record.') : Promise.reject(err)));
  const reason = [b.reason, b.remarks].filter(Boolean).join(' — ');
  await audit(ctx, { project: entry.project, service: entry.service, stage: entry.stage, action: b.type === 'archive' ? 'Archive requested' : 'Correction requested', ref: `${entry.entryId} (${doc.requestId})`, changes: diff(entry, { ...entry, ...proposed }, PROPOSED_FIELDS), reason });
  await tell(ctx, { users: () => approverUserIds(entry.service), project: entry.project, type: 'area-request', title: `Area ${b.type} request awaiting authorisation`, detail: `${entry.entryId} · ${reason}` });
  return res.status(201).json({ item: shapeRecord(doc.toObject()) });
});

async function applyRequest(ctx, request) {
  const { entry, raw, config } = await entryContext(ctx, request.entryId);
  const still = { _id: raw._id, status: 'approved', archived: false, superseded: false };
  const gone = 'This record was already archived or replaced.';
  const now = new Date();
  if (request.type === 'archive') {
    const archive = { byName: ctx.access.name, at: now.toISOString(), reason: [request.reason, request.remarks].filter(Boolean).join(' — ') };
    const saved = await AreaEntry.findOneAndUpdate(still, { $set: { archived: true, archive } }, { returnDocument: 'after' }).lean();
    if (!saved) refuse(409, gone);
    return { entry, saved, changes: [{ field: 'Record', from: 'In totals', to: 'Archived' }] };
  }
  const next = corrected(config, entry, request.proposed ?? {});
  const rev = (entry.rev || 0) + 1;
  const entryId = `${entry.entryId.replace(/-r\d+$/, '')}-r${rev}`;
  const claimed = await AreaEntry.findOneAndUpdate(still, { $set: { superseded: true, supersededBy: entryId } }, { returnDocument: 'after' }).lean();
  if (!claimed) refuse(409, gone);
  const moved = next.area !== entry.area || next.structure !== entry.structure || next.level !== entry.level;
  const { _id, ...copy } = claimed;
  const changed = Object.fromEntries([...PROPOSED_FIELDS.map(([k]) => k), 'levels', 'floors'].map((k) => [k, next[k]]));
  let saved;
  try {
    saved = await AreaEntry.create({
      ...copy, ...changed, entryId, rev, prevEntryId: entry.entryId, supersededBy: null, superseded: false, status: 'approved',
      exception: moved ? null : copy.exception, modifiedByName: ctx.access.name, modifiedAt: now, approvedAt: now,
      remarks: [copy.remarks, `Revision via ${request.requestId}: ${request.reason}`].filter(Boolean).join(' | '),
    });
  } catch (err) {
    await AreaEntry.updateOne({ _id: raw._id }, { $set: { superseded: false, supersededBy: null } });
    throw err;
  }
  return { entry, saved: saved.toObject(), changes: diff(entry, next, PROPOSED_FIELDS) };
}

export const decideRequest = handle(async (ctx) => {
  const { access, req, res } = ctx;
  const b = parse(decideSchema, req.body);
  const found = await byRef(AreaRequest, 'requestId', req.params.id).lean();
  if (!found || !inScope(access, found.project) || !access.services.includes(found.service)) refuse(404, 'Request not found.');
  requireApprover(access, found.service);
  const request = await AreaRequest.findOneAndUpdate(
    { _id: found._id, status: 'pending' },
    { $set: { status: b.approve ? 'approved' : 'rejected', decidedByName: access.name, decidedAt: new Date(), decisionNote: b.note ?? '' } },
    { returnDocument: 'after' },
  ).lean();
  if (!request) refuse(409, 'This request was already decided.');
  let result = null;
  if (b.approve) {
    try {
      result = await applyRequest(ctx, request);
    } catch (err) {
      await AreaRequest.updateOne({ _id: request._id }, { $set: { status: 'pending', decidedByName: '', decidedAt: null, decisionNote: '' } });
      throw err;
    }
  }
  const project = sid(request.project);
  const verb = b.approve ? 'authorised' : 'rejected';
  const kind = request.type === 'archive' ? 'Archive' : 'Correction';
  await audit(ctx, { project, service: request.service, stage: request.stage, action: `${kind} request ${verb}`, ref: `${request.entryId} (${request.requestId})`, changes: result?.changes ?? [], reason: [request.reason, b.note].filter(Boolean).join(' — ') });
  await tell(ctx, { users: request.by ? [request.by] : [], project, type: 'area-decision', title: `Area ${kind.toLowerCase()} request ${verb}`, detail: `${request.entryId}${b.note ? ` · ${b.note}` : ''}` });
  return res.json({ item: shapeRecord(request), entry: result ? shapeRecord(result.saved) : null });
});

/* -------------------------------- variations ------------------------------- */

const VARIATION_FIELDS = [
  ['structure', 'Structure'], ['level', 'Floor'], ['category', 'Category'], ['subcategory', 'Subcategory'], ['previousArea', 'Previous area'],
  ['revisedArea', 'Revised area'], ['reason', 'Reason'], ['reference', 'Reference'], ['remarks', 'Remarks'], ['intimatedRole', 'Intimated by (team)'], ['intimatedBy', 'Intimated by'],
];
const serviceOf = (role, department) => (role === 'PTL' ? department : role === 'Admin' ? null : role);
const variationRef = (v) => `${v.variationId} · ${v.stage} · ${v.structure} ${v.level}`;

// Admin records on behalf of a team; everyone else is recorded as their own team.
function source(ctx, config, stage, body, current) {
  const { access } = ctx;
  if (access.role !== 'admin') {
    if (current) return { intimatedRole: current.intimatedRole, intimatedBy: current.intimatedBy, department: current.department };
    const role = access.role === 'ptl' ? 'PTL' : access.role.startsWith('qs') ? 'QS' : 'QA/QC';
    return { intimatedRole: role, intimatedBy: access.name, department: role === 'PTL' ? access.dept : null };
  }
  const role = body.intimatedRole ?? current?.intimatedRole;
  if (!role) refuse(400, 'Select who intimated the variation.');
  const sameTeam = current?.intimatedRole === role;
  if (!sameTeam && role !== 'Admin' && !VARIATION_ROLES[stage].includes(role)) refuse(400, `${role} does not intimate ${stage} variations.`);
  let department = null;
  if (role === 'PTL') {
    department = current?.department ?? (config.services.includes(AREA_OF_RECORD) ? AREA_OF_RECORD : DESIGN_SERVICES.find((s) => config.services.includes(s)));
    if (!department) refuse(400, 'This project tracks no design service.');
  } else if (!sameTeam && role !== 'Admin' && !config.services.includes(role)) refuse(400, `${role} is not tracked on this project.`);
  const same = sameTeam ? current.intimatedBy : '';
  const by = role === 'Admin' ? same || access.name : body.intimatedBy || same;
  if (!by) refuse(400, 'Enter who intimated the variation.');
  return { intimatedRole: role, intimatedBy: by, department };
}

function variationPlace(config, v) {
  const s = structuresOf(config).find((x) => x.name === v.structure);
  if (!s) refuse(400, `This project has no structure called ${v.structure}.`);
  if (v.level !== 'All levels' && !s.levels.includes(v.level)) refuse(400, `${v.structure} has no floor ${v.level}.`);
  if (![...CATEGORIES[v.category], TAKEOFF].includes(v.subcategory)) refuse(400, 'The area subcategory does not belong to the area category.');
}

export const previousArea = handle(async (ctx) => {
  const q = parse(previousAreaSchema, ctx.req.query);
  const { state: data, rules } = await projectContext(ctx, q.project);
  // It reads across departments, so only those who record variations here may ask.
  if (!rules.canAddVariation(ctx.access, q.project, q.stage)) refuse(403, `You cannot add ${q.stage} variations on this project.`);
  const visible = { ...data, variations: data.variations.filter((v) => !hidesVariation(ctx.access, v)) };
  return ctx.res.json({ previousArea: createAreaRules(visible, today()).previousArea(q) });
});

export const createVariation = handle(async (ctx) => {
  const { access, req, res } = ctx;
  const b = parse(variationSchema, req.body);
  const { project, stage } = b;
  const { config, rules, state: data } = await projectContext(ctx, project);
  if (!rules.canAddVariation(access, project, stage)) refuse(403, `You cannot add ${stage} variations on this project.`);
  const who = source(ctx, config, stage, b);
  variationPlace(config, b);
  const visible = { ...data, variations: data.variations.filter((v) => !hidesVariation(access, v)) };
  const before = b.previousArea ?? createAreaRules(visible, today()).previousArea(b);
  if (before == null) refuse(400, 'Enter the previous area in SFT.');
  const now = new Date();
  const doc = await AreaVariation.create({
    variationId: await nextSeq('area-variation', 'VAR'), project, stage, ...who,
    structure: b.structure, level: b.level, category: b.category, subcategory: b.subcategory,
    previousArea: before, revisedArea: b.revisedArea, reference: b.reference ?? '', reason: b.reason, remarks: b.remarks ?? '',
    createdBy: ctx.userId, createdByName: access.name, createdAt: now, updatedAt: now, updatedByName: access.name,
    history: [{ at: now, byName: access.name, role: access.label, action: 'Added', changes: [{ field: `${stage} area`, from: show(before), to: show(b.revisedArea) }] }],
  });
  const service = serviceOf(who.intimatedRole, who.department);
  await audit(ctx, { project, service, stage, action: 'Variation added', ref: variationRef(doc), changes: [{ field: `${stage} area`, from: show(before), to: show(b.revisedArea) }], reason: b.reason });
  const detail = `${variationRef(doc)} · ${show(before)} → ${show(b.revisedArea)} SFT`;
  if (access.role !== 'admin') await tell(ctx, { users: adminUserIds, project, type: 'area-variation', title: `New ${stage} variation from ${who.intimatedRole}`, detail: `${detail} · ${access.name}` });
  else if (who.intimatedRole !== 'Admin') await tell(ctx, { users: () => teamUserIds({ project, role: who.intimatedRole, department: who.department, config }), project, type: 'area-variation', title: 'Variation recorded from your intimation', detail });
  return res.status(201).json({ item: shapeRecord(doc.toObject()) });
});

export const updateVariation = handle(async (ctx) => {
  const { access, req, res } = ctx;
  const b = parse(variationUpdateSchema, req.body);
  const raw = await byRef(AreaVariation, 'variationId', req.params.id).lean();
  if (!raw || !inScope(access, raw.project) || hidesVariation(access, raw)) refuse(404, 'Variation not found.');
  const current = shapeRecord(raw);
  const { config, rules } = await projectContext(ctx, current.project);
  if (!rules.canEditVariation(access, current)) refuse(403, 'You can edit only the variations your own team intimated.');
  if ((b.project && b.project !== current.project) || (b.stage && b.stage !== current.stage)) refuse(400, 'The project and stage of a variation cannot be changed.');
  const next = { ...current, ...source(ctx, config, current.stage, b, current) };
  for (const k of ['structure', 'level', 'category', 'subcategory', 'revisedArea', 'reason']) if (b[k] !== undefined) next[k] = b[k];
  if (b.previousArea != null) next.previousArea = b.previousArea;
  for (const k of ['reference', 'remarks']) if (b[k] !== undefined) next[k] = b[k] ?? '';
  if (['structure', 'level', 'category', 'subcategory'].some((k) => next[k] !== current[k])) variationPlace(config, next);
  const changes = diff(current, next, VARIATION_FIELDS);
  if (!changes.length) return res.json({ item: current });
  const now = new Date();
  const keys = ['department', ...VARIATION_FIELDS.map(([k]) => k)];
  const saved = await AreaVariation.findOneAndUpdate(
    { _id: raw._id, updatedAt: raw.updatedAt },
    { $set: { ...Object.fromEntries(keys.map((k) => [k, next[k]])), updatedAt: now, updatedByName: access.name }, $push: { history: { at: now, byName: access.name, role: access.label, action: 'Updated', changes } } },
    { returnDocument: 'after' },
  ).lean();
  if (!saved) refuse(409, 'This variation was changed by someone else. Refresh and try again.');
  await audit(ctx, { project: current.project, service: serviceOf(next.intimatedRole, next.department), stage: current.stage, action: 'Variation updated', ref: variationRef(next), changes, reason: next.reason });
  return res.json({ item: shapeRecord(saved) });
});
