import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';
import { dtPrAccess } from '../controllers/dtPeerReview.controller.js';
import { WorkbenchDoc } from '../models/WorkbenchDoc.js';
import { User } from '../models/User.js';

// Peer Review dashboard tab in DT Peer Review (01 Dec 2026): the Structural Peer
// Review board page (/peer-board) keeps reviews, checklists, registers and
// packages as documents. They are stored as JSON text in WorkbenchDoc under
// prboard/{collection}/{id}. Same people as DT Peer Review: the review team, the
// Peer Review Head and the Admin allotters edit; directors and other readers view.
const router = Router();
router.use(requireAuth, requireInternal());

const COLLECTIONS = new Set(['reviews', 'checklists', 'registers', 'packages']);
const ID_RE = /^[A-Za-z0-9_.-]{1,160}$/;
const PREFIX = 'prboard/';
const fail = (status, message) => Object.assign(new Error(message), { status });

async function gate(req, write = false) {
  const a = await dtPrAccess(req.user);
  if (!a.read) throw fail(403, 'You do not have access to the Peer Review dashboard.');
  const canWrite = !!((a.reviewer || a.head || a.allot) && !a.viewer);
  if (write && !canWrite) throw fail(403, 'View only: you cannot change the Peer Review dashboard.');
  return { canWrite };
}
const parse = (d) => { try { return JSON.parse(d.json); } catch { return {}; } };
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// update = deep merge; a null value removes that field (sign-off withdrawn, release withdrawn…).
function merge(base, patch) {
  const out = plain(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k];
    else if (plain(v)) out[k] = merge(out[k], v);
    else out[k] = v;
  }
  return out;
}
const strip = (v) => (plain(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => [k, strip(x)])) : v);

router.get('/me', async (req, res, next) => {
  try {
    const { canWrite } = await gate(req);
    const me = await User.findById(req.user.id).select('name').lean();
    res.json({ id: String(req.user.id), name: me?.name ?? '', canWrite });
  } catch (e) { next(e); }
});

router.get('/col', async (req, res, next) => {
  try {
    await gate(req);
    const col = String(req.query.name ?? '');
    if (!COLLECTIONS.has(col)) throw fail(400, 'Unknown collection.');
    const rows = await WorkbenchDoc.find({ parent: PREFIX + col }).sort({ createdAt: 1 }).lean();
    res.json({ docs: rows.map((d) => ({ id: d.path.slice(PREFIX.length + col.length + 1), data: parse(d) })) });
  } catch (e) { next(e); }
});

router.put('/doc', async (req, res, next) => {
  try {
    await gate(req, true);
    const { col, id, data, mode } = req.body ?? {};
    if (!COLLECTIONS.has(col) || !ID_RE.test(String(id ?? '')) || !plain(data) || !['set', 'update'].includes(mode)) throw fail(400, 'Bad document.');
    const parent = PREFIX + col;
    const path = `${parent}/${id}`;
    const prev = mode === 'update' ? await WorkbenchDoc.findOne({ path }).lean() : null;
    if (mode === 'update' && !prev) throw fail(404, 'This review no longer exists. Refresh the dashboard.');
    const next = mode === 'set' ? strip(data) : merge(parse(prev), data);
    await WorkbenchDoc.updateOne(
      { path },
      { $set: { parent, json: JSON.stringify(next), at: new Date().toISOString(), updatedBy: req.user.id } },
      { upsert: true },
    );
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.delete('/doc', async (req, res, next) => {
  try {
    await gate(req, true);
    const col = String(req.query.col ?? '');
    const id = String(req.query.id ?? '');
    if (!COLLECTIONS.has(col) || !ID_RE.test(id)) throw fail(400, 'Bad document.');
    await WorkbenchDoc.deleteOne({ path: `${PREFIX}${col}/${id}` });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

export default router;
