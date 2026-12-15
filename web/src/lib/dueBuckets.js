// Upcoming / Due Today / Overdue / Completed — the same rule as the API
// (api/src/utils/dueBuckets.js): done is Completed, otherwise the due day is
// compared with today in IST. No due date stays Upcoming.
export const DUE_BUCKETS = ['Upcoming', 'Due Today', 'Overdue', 'Completed'];

const istDay = (value = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));

const dayOf = (d) => {
  if (!d) return '';
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? '' : t.toISOString().slice(0, 10);
};

// dueBucket({ dueDate, done }, today?) → one of DUE_BUCKETS
export function dueBucket({ dueDate, done = false } = {}, today = istDay()) {
  if (done) return 'Completed';
  const due = dayOf(dueDate);
  if (!due || due > today) return 'Upcoming';
  if (due === today) return 'Due Today';
  return 'Overdue';
}

// bucketCounts(items, (item) => ({ dueDate, done }), today?) → { Upcoming, 'Due Today', Overdue, Completed }
export function bucketCounts(items, pick, today = istDay()) {
  const counts = Object.fromEntries(DUE_BUCKETS.map((b) => [b, 0]));
  for (const item of items ?? []) counts[dueBucket(pick(item), today)] += 1;
  return counts;
}
