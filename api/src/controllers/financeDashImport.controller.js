// 24 Dec 2026: upload preview and confirm.
import { nextNumber } from '../models/Counter.js';
import { FinEmployeeCost } from '../models/finance/FinEmployeeCost.js';
import { FinExpense } from '../models/finance/FinExpense.js';
import { FinImportBatch } from '../models/finance/FinImportBatch.js';
import { FinInvoiceLine } from '../models/finance/FinInvoiceLine.js';
import { FinTravelEdit } from '../models/finance/FinTravelEdit.js';
import { actor, audit, handle, loadMasters, parse } from '../services/financeDash.js';
import { checkRows, compareParams, invoiceKey } from '../services/financeDashImport.js';
import { importSchema } from '../validation/financeDash.schema.js';

const countsOf = (rows) => {
  const counts = { new: 0, duplicate: 0, error: 0, identical: 0, differs: 0 };
  for (const r of rows) {
    counts[r.status] += 1;
    if (r.compare) counts[r.compare.result] += 1;
  }
  return counts;
};

const check = async (req) => {
  const body = parse(importSchema, req.body);
  const { masters, params } = await loadMasters();
  const rows = await checkRows(body, masters, params);
  return { body, rows, params };
};

export const preview = handle(async (req, res) => {
  const { body, rows, params } = await check(req);
  res.json({ type: body.type, rows, counts: countsOf(rows), paramDifferences: compareParams(body, params) });
});

const TARGETS = {
  sales: [FinInvoiceLine, (d, extra, source) => ({ ...d, ...extra, source: source === 'manual' ? 'manual' : 'upload', dedupKey: invoiceKey(d) })],
  opex: [FinExpense, (d, extra, source) => ({ ...d, ...extra, source: source ?? 'upload' })],
  overheads: [FinExpense, (d, extra, source) => ({ ...d, ...extra, source: source ?? 'upload' })],
  employeecost: [FinEmployeeCost, (d, extra, source) => ({ ...d, ...extra, source: source ?? 'upload' })],
  travel: [FinTravelEdit, (d, extra) => ({ ...d, ...extra })],
};

// Another upload may have saved the same line meanwhile: the unique index counts it as a duplicate.
async function insert(Model, docs) {
  if (!docs.length) return 0;
  try {
    return (await Model.insertMany(docs, { ordered: false })).length;
  } catch (err) {
    const writes = err.writeErrors ?? [];
    if (!writes.length || writes.some((w) => (w.code ?? w.err?.code) !== 11000)) throw err;
    return docs.length - writes.length;
  }
}

export const confirm = handle(async (req, res) => {
  const { body, rows } = await check(req);
  const counts = countsOf(rows);
  const who = await actor(req);
  const batch = await nextNumber('finance-import', 'FIN-IMP');
  const fileName = body.fileName ?? '';
  let added = 0;
  // A Team Cost upload is only a check against the sheet; nothing is stored from it.
  if (TARGETS[body.type]) {
    const [Model, document] = TARGETS[body.type];
    const extra = { batch, fileName, createdBy: who.by };
    added = await insert(Model, rows.filter((r) => r.status === 'new').map((r) => document(r.data, extra, body.source)));
  }
  const duplicates = counts.duplicate + (TARGETS[body.type] ? counts.new - added : 0);
  await FinImportBatch.create({ _id: batch, type: body.type, fileName, ...who, rows: rows.length, added, duplicates, errorCount: counts.error });
  await audit(req, 'Imported', {
    recordType: 'import', recordId: batch, record: `${body.type} ${fileName}`.trim(),
    after: { rows: rows.length, added, duplicates, errors: counts.error, identical: counts.identical, differs: counts.differs },
  });
  res.status(201).json({ ok: true, batch, added, duplicates, errors: counts.error, counts, rows });
});
