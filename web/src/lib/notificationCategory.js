// 19 Dec 2026 (S40 / D17): bell notification categories for the NotifBell tabs.
export const NOTIFICATION_TABS = ['meetings', 'projects', 'others'];
const MEETING_TYPES = ['meeting', 'meeting-response', 'reschedule', 'cancel', 'action'];

export function notificationCategory(n) {
  if (MEETING_TYPES.includes(String(n?.type ?? ''))) return 'meetings';
  // 19 Dec 2026: meetings.controller links use view 'meeting' (singular).
  if (['meeting', 'meetings', 'my-meetings'].includes(n?.link?.view)) return 'meetings';
  if (/meeting|\bMOM\b/i.test(String(n?.title ?? ''))) return 'meetings';
  if (n?.project) return 'projects';
  return 'others';
}

// The default tab is the one holding the newest unread notification.
export function defaultNotificationTab(items) {
  const list = items ?? [];
  const source = list.some((n) => !n.read) ? list.filter((n) => !n.read) : list;
  if (!source.length) return 'others';
  const newest = source.reduce((a, b) => (String(b.at ?? b.createdAt ?? '') > String(a.at ?? a.createdAt ?? '') ? b : a));
  return notificationCategory(newest);
}
