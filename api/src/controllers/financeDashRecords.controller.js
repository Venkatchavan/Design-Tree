// 24 Dec 2026: adjustments, operating expense / overhead entries and their files.
import path from 'node:path';
import { FinAdjustment } from '../models/finance/FinAdjustment.js';
import { FinExpense } from '../models/finance/FinExpense.js';
import { fyMonths, normName } from '../utils/financeCalc.js';
import { removeFile, sendDownload, uploadSingle } from '../utils/storage.js';
import { actor, audit, fail, handle, id, isId, loadMasters, needId, parse } from '../services/financeDash.js';
import { adjust, byRecord, expenseShape } from '../services/financeDashShapes.js';
import { categoryOf, expenseFields, loadRecord, recordAdjustment, revert } from '../services/financeDashRecords.js';
import {
  CHANGE_SCHEMAS, adjustSchema, expenseCreateSchema, expenseDeleteSchema, expenseUpdateSchema, gridSchema, revertSchema,
} from '../validation/financeDash.schema.js';

export const createAdjustment = handle(async (req, res) => {
  const body = parse(adjustSchema, req.body);
  const changes = parse(CHANGE_SCHEMAS[body.recordType], body.changes);
  res.status(201).json({ ok: true, ...(await recordAdjustment(req, body.recordType, body.id, changes, body.reason)) });
});

export const revertAdjustment = handle(async (req, res) => {
  const body = parse(revertSchema, req.body);
  res.json({ ok: true, ...(await revert(req, req.params.id, body)) });
});

const monthsBetween = (from, to) => {
  const [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  const count = (ty - y) * 12 + tm - m + 1;
  if (count < 1 || count > 36) throw fail('The last month must be after the first, within 36 months.');
  return Array.from({ length: count }, (_, i) => `${y + Math.floor((m - 1 + i) / 12)}-${String(((m - 1 + i) % 12) + 1).padStart(2, '0')}`);
};
const label = (x) => `${x.category} ${x.month} ${x.description ?? ''}`.trim();
const auditExpense = (req, action, x, extra) => audit(req, action, {
  recordType: 'expense', recordId: id(x), record: label(x),
  department: x.allocation === 'department' ? x.department : undefined, ...extra,
});

export const createExpense = handle(async (req, res) => {
  const { toMonth, ...body } = parse(expenseCreateSchema, req.body);
  const { masters } = await loadMasters();
  const fields = await expenseFields(masters, body);
  const who = await actor(req);
  const docs = await FinExpense.insertMany(monthsBetween(body.month, toMonth ?? body.month)
    .map((month) => ({ ...body, ...fields, month, source: 'manual', createdBy: who.by })));
  for (const doc of docs) await auditExpense(req, 'Added', doc, { after: expenseShape(doc) });
  const items = docs.map(expenseShape);
  res.status(201).json({ ok: true, item: items[0], items });
});

const changedOf = (record, changes) => Object.fromEntries(Object.entries(changes)
  .filter(([k, v]) => String(record[k] ?? '') !== String(v ?? '')));

export const updateExpense = handle(async (req, res) => {
  const { reason, ...body } = parse(expenseUpdateSchema, req.body);
  const rid = needId(req.params.id, 'entry');
  const current = await loadRecord('expense', rid);
  const changes = changedOf(current.record, body);
  if (!Object.keys(changes).length) throw fail('Nothing has changed.');
  // Uploaded and ledger amounts stay as received; so does an entry that already carries edits.
  if (current.record.source !== 'manual' || current.adjusted) {
    if (!reason) throw fail('Enter the reason for this change.');
    const result = await recordAdjustment(req, 'expense', rid, changes, reason);
    return res.json({ ok: true, item: result.record });
  }
  const fields = await expenseFields(current.masters, { ...current.record, ...changes });
  const doc = await FinExpense.findByIdAndUpdate(rid, { $set: { ...changes, ...fields } }, { returnDocument: 'after', runValidators: true }).lean();
  await auditExpense(req, 'Edited', doc, {
    before: Object.fromEntries(Object.keys(changes).map((k) => [k, current.record[k]])), after: changes, reason,
  });
  res.json({ ok: true, item: expenseShape(doc) });
});

async function removeExpense(req, doc, reason) {
  await FinExpense.deleteOne({ _id: doc._id });
  await FinAdjustment.updateMany({ recordType: 'expense', recordId: id(doc), active: true }, { $set: { active: false } });
  for (const f of doc.files ?? []) removeFile(f.file);
  await auditExpense(req, 'Deleted', doc, { before: expenseShape(doc), reason });
}

export const deleteExpense = handle(async (req, res) => {
  const { reason } = parse(expenseDeleteSchema, req.body);
  const doc = await FinExpense.findById(needId(req.params.id, 'entry')).lean();
  if (!doc) throw fail('That entry was not found. Reload the page.', 404);
  if (doc.source !== 'manual') throw fail('An uploaded or ledger amount is not deleted. Exclude it with Edit and give a reason.');
  await removeExpense(req, doc, reason);
  res.json({ ok: true });
});

// The category x month grid: each box is one line of one month.
export const saveGrid = handle(async (req, res) => {
  const body = parse(gridSchema, req.body);
  const { masters } = await loadMasters();
  const months = fyMonths(body.fy);
  const [docs, adjustments] = await Promise.all([
    FinExpense.find({ kind: body.kind }).lean(),
    FinAdjustment.find({ recordType: 'expense', active: true }).sort({ at: 1 }).lean(),
  ]);
  const of = byRecord(adjustments);
  const cellKey = (category, line, month) => `${normName(category)}|${normName(line)}|${month}`;
  const cells = new Map();
  for (const doc of docs) {
    const x = adjust(expenseShape(doc), of('expense', id(doc)));
    if (x.excluded || !months.includes(x.month)) continue;
    const key = cellKey(x.category, x.description, x.month);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push({ doc, x });
  }
  // Every box is checked before any is written.
  const plan = [];
  for (const cell of body.cells) {
    if (!months.includes(cell.month)) throw fail(`${cell.month} is not in the year ${body.fy}.`);
    const category = categoryOf(masters, body.kind, cell.category);
    const entries = cells.get(cellKey(category, cell.line, cell.month)) ?? [];
    const amount = cell.amount || null;
    if ((entries[0]?.x.amount ?? null) === amount && entries.length <= 1) continue;
    if (entries.length > 1) throw fail(`${category} ${cell.line} ${cell.month} is made of several entries. Change them in All Entries.`);
    const [entry] = entries;
    const sourced = entry && (entry.x.source !== 'manual' || of('expense', entry.x.id).length);
    if (sourced && !body.reason) throw fail(`${category} ${cell.line} ${cell.month} came from the ledger or an upload. Enter a reason to change it.`);
    plan.push({ cell: { ...cell, category }, amount, entry, sourced });
  }
  const who = await actor(req);
  const done = { created: 0, updated: 0, removed: 0 };
  for (const { cell, amount, entry, sourced } of plan) {
    if (!entry) {
      if (amount === null) continue;
      const doc = await FinExpense.create({
        kind: body.kind, category: cell.category, description: cell.line, month: cell.month, amount, allocation: 'common', source: 'manual', createdBy: who.by,
      });
      await auditExpense(req, 'Added', doc, { after: { amount } });
      done.created += 1;
    } else if (sourced) {
      await recordAdjustment(req, 'expense', entry.x.id, amount === null ? { excluded: true } : { amount }, body.reason);
      done[amount === null ? 'removed' : 'updated'] += 1;
    } else if (amount === null) {
      await removeExpense(req, entry.doc, body.reason);
      done.removed += 1;
    } else {
      await FinExpense.updateOne({ _id: entry.doc._id }, { $set: { amount } });
      await auditExpense(req, 'Edited', entry.doc, { before: { amount: entry.x.amount }, after: { amount }, reason: body.reason });
      done.updated += 1;
    }
  }
  res.json({ ok: true, ...done });
});

// ---- supporting documents ---------------------------------------------------
const TYPES = ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.xlsx', '.xls', '.csv', '.doc', '.docx'];

async function expenseFor(req) {
  const rid = req.params.id;
  if (!isId(rid)) throw fail('That entry was not found. Reload the page.', 404);
  const { record } = await loadRecord('expense', rid);
  const { level, department } = req.dash;
  if (level === 'dept' && !(record.allocation === 'department' && record.department === department)) {
    throw fail('That entry was not found. Reload the page.', 404);
  }
  return record;
}
const fileOf = async (req) => {
  await expenseFor(req);
  const doc = await FinExpense.findById(req.params.id).lean();
  const file = doc.files.find((f) => id(f) === req.params.fileId);
  if (!file) throw fail('That file was not found. Reload the page.', 404);
  return { doc, file };
};

const receive = uploadSingle('file', 'finance-expenses');
export const addFile = handle(async (req, res) => {
  const record = await expenseFor(req);
  await new Promise((resolve, reject) => {
    receive(req, res, (err) => (err ? reject(fail(err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 10 MB.' : 'Attach one file.')) : resolve()));
  });
  if (!req.file) throw fail('Choose a file to attach.');
  const stored = `finance-expenses/${req.file.filename}`;
  if (!TYPES.includes(path.extname(req.file.originalname).toLowerCase())) {
    removeFile(stored);
    throw fail('Attach a PDF, image, Excel or Word file.');
  }
  const who = await actor(req);
  const doc = await FinExpense.findByIdAndUpdate(
    record.id,
    { $push: { files: { name: req.file.originalname, file: stored, size: req.file.size, byName: who.byName } } },
    { returnDocument: 'after' },
  ).lean();
  await auditExpense(req, 'File attached', record, { after: { file: req.file.originalname } });
  res.status(201).json({ ok: true, items: expenseShape(doc).files });
});

export const listFiles = handle(async (req, res) => {
  const record = await expenseFor(req);
  res.json({ items: record.files });
});
export const downloadFile = handle(async (req, res, next) => {
  const { file } = await fileOf(req);
  sendDownload(res, file.file, next);
});
export const deleteFile = handle(async (req, res) => {
  const { doc, file } = await fileOf(req);
  await FinExpense.updateOne({ _id: doc._id }, { $pull: { files: { _id: file._id } } });
  removeFile(file.file);
  await auditExpense(req, 'File removed', doc, { before: { file: file.name } });
  res.json({ ok: true });
});
