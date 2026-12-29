// 29 Dec 2026: Green Building, the PM / Sr. Manager / site coordinator pages and their daily work.
import { fail, handle, memberContext } from '../services/gbs/core.js';
import { memberModel } from '../services/gbs/views.js';
import { dayView, recent, saveDay } from '../services/gbs/work.js';
import { isDay } from '../utils/gbsRules.js';

export const me = handle(async (req, res) => res.json(await memberModel(await memberContext(req.user))));
export const workList = handle(async (req, res) => {
  const { from, to } = req.query;
  res.json(await recent(await memberContext(req.user), from ? String(from) : undefined, to ? String(to) : undefined));
});
export const workDay = handle(async (req, res) => {
  const ctx = await memberContext(req.user);
  if (!isDay(req.params.date)) throw fail(400, 'Enter the work date as YYYY-MM-DD.');
  res.json(await dayView(ctx, req.params.date));
});
export const saveWorkDay = handle(async (req, res) => res.json(await saveDay(await memberContext(req.user), req.params.date, req.body)));
