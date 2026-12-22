// 22 Dec 2026: what an engineer may do with a work, and how due dates group.
import { isItemOpen, isItemOverdue } from '../../lib/qsWorkRules.js';
import { CHECK_STATUSES, addDays, dayValue, todayKey } from '../qsworks/qsWorksUtil.js';

export const targetPassed = (i) => isItemOverdue(i, todayKey());
export const workLabel = (i) => `${i.workNo} ${i.name}`;
export const canLog = (i) => !i.locked && ['Not started', 'In progress', 'Revise'].includes(i.status);
export const canExplainDelay = (i) => targetPassed(i) && !CHECK_STATUSES.includes(i.status);
export const dueSoon = (i) => isItemOpen(i) && !targetPassed(i) && !!i.targetDate && dayValue(i.targetDate) <= addDays(todayKey(), 2);

export function dueGroups(items) {
  const today = todayKey();
  const week = addDays(today, 7);
  const next = addDays(today, 14);
  const open = items.filter(isItemOpen).sort((a, b) => (dayValue(a.targetDate) || '9999').localeCompare(dayValue(b.targetDate) || '9999'));
  const groupOf = (i) => {
    const due = dayValue(i.targetDate);
    if (!due || due > next) return 'Later';
    if (due < today) return 'Overdue';
    return due <= week ? 'This week (next 7 days)' : 'Next week';
  };
  return ['Overdue', 'This week (next 7 days)', 'Next week', 'Later'].map((label) => ({ label, items: open.filter((i) => groupOf(i) === label) }));
}
