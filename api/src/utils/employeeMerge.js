// Superuser merge of two Employee records for the same person (15 Dec 2026).
// The duplicate is removed and everything that pointed at it moves to the kept
// record. There is no multi-document transaction in this app, so the steps are
// ordered to stay safe if one fails part-way: 1) repoint references (idempotent,
// both records are the same person), 2) move the login, 3) delete the duplicate,
// 4) fill the kept record. A failure in 4 puts the duplicate back.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { Employee } from '../models/Employee.js';
import { User } from '../models/User.js';
import { employeeRefPaths } from './blrDuplicateRepair.js';
import { normalizedName } from './blrEmployeeImport.js';

const id = (value) => String(value?._id ?? value ?? '');
const blank = (value) => value === undefined || value === null || String(value).trim() === '';
const AUTO_EMP_ID = /^EMP-\d+$/i;
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fullName = (e) => [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ');
const MODELS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../models');
// Membership lists where two entries for the same person are meaningless.
const DEDUPE_PATHS = new Set(['Team.members.employee']);
// Other employees point at one another by empId text, not by id.
const TEXT_REF_FIELDS = ['reportingManager', 'director', 'teamViewOf'];
// Never copied from the duplicate onto the kept record.
const NO_FILL = new Set(['_id', '__v', 'empId', 'user', 'status', 'createdAt', 'updatedAt', 'documents', 'headOfDepartments']);

export class MergeError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Models register lazily; load them all so every Employee reference is found.
async function loadAllModels() {
  for (const file of fs.readdirSync(MODELS_DIR)) if (file.endsWith('.js')) await import(pathToFileURL(path.join(MODELS_DIR, file)).href);
}

// Where the reference sits: inside document arrays (their full paths) and/or is itself an array of ids.
function shapeOf(modelName, fullPath) {
  let schema = mongoose.model(modelName).schema;
  const segs = fullPath.split('.');
  const arrays = [];
  let rel = '', leaf = null;
  for (let i = 0; i < segs.length; i++) {
    rel = rel ? `${rel}.${segs[i]}` : segs[i];
    const type = schema.path(rel);
    if (!type) continue;
    if (i === segs.length - 1) { leaf = type; break; }
    if (type.$isMongooseDocumentArray) arrays.push(segs.slice(0, i + 1).join('.'));
    if (type.schema) { schema = type.schema; rel = ''; }
  }
  return { arrays, leafIsArray: Boolean(leaf && leaf.instance === 'Array' && !leaf.$isMongooseDocumentArray) };
}

async function repointReferences(fromId, toId) {
  const touched = [];
  for (const [modelName, fullPath] of employeeRefPaths(mongoose)) {
    const Model = mongoose.model(modelName);
    const { arrays, leafIsArray } = shapeOf(modelName, fullPath);
    const label = `${modelName}.${fullPath}`;
    try {
      let n = 0;
      if (!arrays.length && !leafIsArray) {
        n = (await Model.collection.updateMany({ [fullPath]: fromId }, { $set: { [fullPath]: toId } })).modifiedCount;
      } else if (!arrays.length) {
        n = (await Model.collection.updateMany({ [fullPath]: fromId }, { $addToSet: { [fullPath]: toId } })).modifiedCount;
        await Model.collection.updateMany({ [fullPath]: fromId }, { $pull: { [fullPath]: fromId } });
      } else if (!leafIsArray) {
        if (DEDUPE_PATHS.has(label) && arrays.length === 1) {
          const rest = fullPath.slice(arrays[0].length + 1);
          await Model.collection.updateMany({ $and: [{ [fullPath]: fromId }, { [fullPath]: toId }] }, { $pull: { [arrays[0]]: { [rest]: fromId } } });
        }
        // Each array on the way gets a positional identifier; only the innermost is filtered on the id.
        const segs = fullPath.split('.');
        let target = '';
        const filters = [];
        segs.forEach((seg, i) => {
          const prefix = segs.slice(0, i + 1).join('.');
          target += (target ? '.' : '') + seg;
          const at = arrays.indexOf(prefix);
          if (at >= 0) {
            target += `.$[a${at}]`;
            filters.push(at === arrays.length - 1 ? { [`a${at}.${fullPath.slice(prefix.length + 1)}`]: fromId } : { [`a${at}`]: { $exists: true } });
          }
        });
        n = (await Model.collection.updateMany({ [fullPath]: fromId }, { $set: { [target]: toId } }, { arrayFilters: filters })).modifiedCount;
      } else {
        throw new MergeError(500, `${label} cannot be repointed automatically.`);
      }
      if (n) touched.push(`${label} (${n})`);
    } catch (error) {
      if (error instanceof MergeError) throw error;
      if (error?.code === 11000) throw new MergeError(409, `Cannot merge: the kept record already has a conflicting entry in ${label}. Resolve that first.`);
      throw error;
    }
  }
  return touched;
}

async function loginOf(employee) {
  if (employee.user) {
    const linked = await User.findById(employee.user).select('_id email employee').lean();
    if (linked) return linked;
  }
  return User.findOne({ employee: employee._id }).select('_id email employee').lean();
}

// Groups of employees sharing the same normalized name, for the superuser review panel.
export async function duplicateGroups() {
  await loadAllModels();
  const employees = await Employee.find({}).select('empId firstName middleName lastName email designation department branch status user dateOfJoining createdAt').lean();
  const groups = new Map();
  for (const e of employees) {
    const key = normalizedName(fullName(e));
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  const dupes = [...groups.entries()].filter(([, list]) => list.length > 1);
  const members = dupes.flatMap(([, list]) => list);
  const users = await User.find({ $or: [{ _id: { $in: members.map((e) => e.user).filter(Boolean) } }, { employee: { $in: members.map((e) => e._id) } }] }).select('email role isActive employee').lean();
  const refPaths = employeeRefPaths(mongoose);
  const referenceTotal = async (employeeId) => {
    const counts = await Promise.all(refPaths.map(([model, p]) => mongoose.model(model).countDocuments({ [p]: employeeId })));
    return counts.reduce((a, b) => a + b, 0);
  };
  const out = [];
  for (const [key, list] of dupes) {
    const rows = [];
    for (const e of list) {
      const login = users.find((u) => id(u._id) === id(e.user)) ?? users.find((u) => id(u.employee) === id(e._id));
      rows.push({
        _id: id(e), empId: e.empId, name: fullName(e), email: e.email ?? '', designation: e.designation ?? '', department: e.department ?? '',
        branch: e.branch ?? '', status: e.status ?? '', dateOfJoining: e.dateOfJoining ?? null,
        login: login ? { email: login.email, role: login.role, isActive: login.isActive !== false } : null,
        references: await referenceTotal(e._id),
      });
    }
    out.push({ key, name: rows[0].name, employees: rows });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function mergeEmployees({ duplicateId, keepId }) {
  if (!mongoose.isValidObjectId(duplicateId) || !mongoose.isValidObjectId(keepId)) throw new MergeError(400, 'Invalid employee id.');
  if (id(duplicateId) === id(keepId)) throw new MergeError(400, 'Choose a different record to keep.');
  await loadAllModels();
  const [dup, keep] = await Promise.all([Employee.findById(duplicateId), Employee.findById(keepId)]);
  if (!dup || !keep) throw new MergeError(404, 'Employee not found.');
  const [dupLogin, keepLogin] = await Promise.all([loginOf(dup), loginOf(keep)]);
  if (dupLogin && keepLogin && id(dupLogin) !== id(keepLogin)) {
    throw new MergeError(409, 'Both records have a login. Deactivate one login first, then merge.');
  }
  const snapshot = dup.toObject();
  const summary = { removed: { _id: id(dup), empId: dup.empId, name: fullName(dup) }, kept: { _id: id(keep), name: fullName(keep) }, loginMoved: false, repointed: [] };

  // 1. References (safe to repeat; the two records are the same person).
  summary.repointed = await repointReferences(dup._id, keep._id);
  const newEmpId = (blank(keep.empId) || AUTO_EMP_ID.test(String(keep.empId))) && !AUTO_EMP_ID.test(String(dup.empId ?? '')) && !blank(dup.empId) ? dup.empId : keep.empId;
  if (!blank(dup.empId)) {
    const sameId = new RegExp(`^${escapeRegExp(String(dup.empId))}$`, 'i');
    for (const field of TEXT_REF_FIELDS) {
      await Employee.collection.updateMany({ _id: { $nin: [dup._id, keep._id] }, [field]: sameId }, { $set: { [field]: newEmpId } });
    }
  }
  const emailClash = !blank(dup.email) && Boolean(await Employee.exists({ email: dup.email, _id: { $nin: [dup._id, keep._id] } }));

  // 2. Login.
  if (dupLogin && !keepLogin) {
    await User.updateOne({ _id: dupLogin._id }, { $set: { employee: keep._id } });
    summary.loginMoved = true;
  }

  // 3. Remove the duplicate (frees its unique EMP ID), 4. fill the kept record.
  await Employee.deleteOne({ _id: dup._id });
  try {
    if (newEmpId !== keep.empId) keep.empId = newEmpId;
    if (summary.loginMoved) keep.user = dupLogin._id;
    Employee.schema.eachPath((p, type) => {
      if (NO_FILL.has(p) || !['String', 'Date'].includes(type.instance)) return;
      if (blank(keep.get(p)) && !blank(dup.get(p))) {
        if (p === 'email' && emailClash) return;
        keep.set(p, dup.get(p));
      }
    });
    if (!keep.hourlyRate && dup.hourlyRate) keep.hourlyRate = dup.hourlyRate;
    if (dup.headOfDepartments?.length) keep.headOfDepartments = [...new Set([...(keep.headOfDepartments ?? []), ...dup.headOfDepartments])];
    if (dup.documents?.length) keep.documents = [...(keep.documents ?? []), ...dup.documents];
    await keep.save();
  } catch (error) {
    // Put the duplicate (and its login link) back exactly as it was.
    await Employee.collection.insertOne(snapshot);
    if (summary.loginMoved) await User.updateOne({ _id: dupLogin._id }, { $set: { employee: dup._id } });
    throw error?.code === 11000 ? new MergeError(409, 'Cannot merge: EMP ID or email clashes with another record.') : error;
  }
  summary.kept.empId = keep.empId;
  return summary;
}
