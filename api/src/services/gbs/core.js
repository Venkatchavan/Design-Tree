// 29 Dec 2026: what every Green Building endpoint shares: errors, access, the master lists, the project list.
import { SpocAllocation } from '../../models/SpocAllocation.js';
import { Project } from '../../models/Project.js';
import { GbsHistory } from '../../models/gbs/GbsHistory.js';
import { GbsMaster, masterDefaults } from '../../models/gbs/GbsMaster.js';
import { GbsProject } from '../../models/gbs/GbsProject.js';
import { GbsTask } from '../../models/gbs/GbsTask.js';
import { gbsContext } from '../../utils/gbsAccess.js';
import { istDay } from '../../utils/gbsRules.js';

export const STALE = 'This project was changed by someone else. Refresh and try again.';
export const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, expected: true, extra });
export const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err?.expected) return res.status(err.status).json({ message: err.message, ...err.extra });
    if (err?.name === 'VersionError') return res.status(409).json({ message: STALE });
    return next(err);
  }
  return undefined;
};
const OID = /^[0-9a-fA-F]{24}$/;
export const isOid = (v) => OID.test(String(v ?? ''));
export const id = (v) => String(v?._id ?? v ?? '');
export const today = () => istDay();
export const empName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ').trim() || e?.empId || '';

export function parse(schema, body) {
  const r = schema.safeParse(body ?? {});
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  if (issue.code === 'unrecognized_keys') throw fail(400, `These fields cannot be set: ${issue.keys.join(', ')}.`);
  throw fail(400, issue.message);
}

// ---- access -------------------------------------------------------------------------
const NO_TD = 'Only the Technical Director of Green Building can do this.';
const NO_MEMBER = 'This page is for the Green Building team.';
export async function tdContext(user) {
  const c = await gbsContext(user);
  if (!c.access.td) throw fail(403, NO_TD);
  return c;
}
export async function memberContext(user) {
  const c = await gbsContext(user);
  if (!c.access.member) throw fail(403, NO_MEMBER);
  return c;
}
export async function anyContext(user) {
  const c = await gbsContext(user);
  if (!c.access.td && !c.access.member) throw fail(403, 'You do not have access to Green Building.');
  return c;
}

// ---- master lists: seeded in code on the first read, the saved document wins afterwards --------------
export async function getMaster() {
  const saved = await GbsMaster.findById('gbs').lean();
  if (saved) return saved;
  try {
    await GbsMaster.create(masterDefaults());
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }
  return GbsMaster.findById('gbs').lean();
}
export const taskDefs = (master) => master.stages.flatMap((s) => s.tasks.map((t) => ({ ...t, stage: s.no, stageName: s.name })));

// ---- which DT-MIS projects are Green Building projects -----------------------------------------
const GBS_WORD = /(^|[^a-z])gbs([^a-z]|$)/i;
// A project has the GBS service when its services, a service team lead row, its activation or its SPOC allocation says so.
export async function gbsServiceProjects() {
  const alloc = await SpocAllocation.find({ active: { $ne: false }, services: GBS_WORD }).select('project').lean();
  return Project.find({
    $or: [{ services: GBS_WORD }, { 'principalTeamLeads.service': GBS_WORD }, { 'activation.service': GBS_WORD }, { _id: { $in: alloc.map((a) => a.project) } }],
  }).select('status createdBy createdAt').lean();
}

let ready;
// Idempotent (unique index on project): creates the Green Building record at stage 1, stage start today.
// Called by the TD and member reads; there is no hook on project creation.
export async function ensureGbsProjects() {
  ready ??= Promise.all([GbsProject.init(), GbsTask.init()]);
  await ready;
  const [projects, have] = await Promise.all([gbsServiceProjects(), GbsProject.distinct('project')]);
  const haveSet = new Set(have.map(String));
  const todo = projects.filter((p) => !haveSet.has(String(p._id)) && p.status !== 'Completed');
  if (!todo.length) return projects;
  const day = today();
  try {
    await GbsProject.insertMany(todo.map((p) => ({ project: p._id, stage: 1, stageStart: day })), { ordered: false });
  } catch (err) {
    // Another request created the same record first.
    if (!(err?.writeErrors ?? [err]).every((e) => (e.code ?? e.err?.code) === 11000)) throw err;
  }
  return projects;
}

export async function addHistory(ctx, project, actions) {
  const list = [actions].flat().filter(Boolean);
  if (!list.length) return;
  const at = new Date();
  await GbsHistory.insertMany(list.map((action) => ({ project, at, by: ctx.userId, byName: ctx.name, action })));
}
