import { istDayKey } from '../config/attendance.js';

// Upcoming / Due Today / Overdue / Completed, worked out from the due date with
// the same rule as derivedStatus() in controllers/spocFollowUp.controller.js:
// anything done is Completed, otherwise the due day is compared with today (IST).
// A record with no due date has nothing to be late against, so it stays Upcoming.
export const DUE_BUCKETS = ['Upcoming', 'Due Today', 'Overdue', 'Completed'];

const dayOf = (d) => {
  if (!d) return '';
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? '' : t.toISOString().slice(0, 10);
};

// dueBucket({ dueDate, done }, today?) → one of DUE_BUCKETS
export function dueBucket({ dueDate, done = false } = {}, today = istDayKey()) {
  if (done) return 'Completed';
  const due = dayOf(dueDate);
  if (!due || due > today) return 'Upcoming';
  if (due === today) return 'Due Today';
  return 'Overdue';
}

// bucketCounts(items, (item) => ({ dueDate, done }), today?) → { Upcoming, 'Due Today', Overdue, Completed }
export function bucketCounts(items, pick, today = istDayKey()) {
  const counts = Object.fromEntries(DUE_BUCKETS.map((b) => [b, 0]));
  for (const item of items ?? []) counts[dueBucket(pick(item), today)] += 1;
  return counts;
}
