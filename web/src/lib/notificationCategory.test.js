import test from 'node:test';
import assert from 'node:assert/strict';
import { notificationCategory, defaultNotificationTab } from './notificationCategory.js';

test('notificationCategory: meeting / project / other samples', () => {
  assert.equal(notificationCategory({ type: 'meeting' }), 'meetings');
  assert.equal(notificationCategory({ type: 'meeting-response' }), 'meetings');
  assert.equal(notificationCategory({ type: 'reschedule' }), 'meetings');
  assert.equal(notificationCategory({ type: 'cancel' }), 'meetings');
  assert.equal(notificationCategory({ type: 'action' }), 'meetings');
  assert.equal(notificationCategory({ link: { view: 'meetings' } }), 'meetings');
  assert.equal(notificationCategory({ link: { view: 'my-meetings' } }), 'meetings');
  assert.equal(notificationCategory({ title: 'Meeting on site' }), 'meetings');
  assert.equal(notificationCategory({ title: 'MOM circulated' }), 'meetings');
  assert.equal(notificationCategory({ project: 'p1' }), 'projects');
  assert.equal(notificationCategory({}), 'others');
});

// 19 Dec 2026: shapes the API really sends (meetings.controller links view 'meeting' and sets project).
test('notificationCategory: real API notification shapes', () => {
  assert.equal(notificationCategory({ type: 'meeting', link: { view: 'meeting', id: 'm1' }, project: 'p1' }), 'meetings');
  assert.equal(notificationCategory({ link: { view: 'meeting', id: 'm1' }, project: 'p1' }), 'meetings');
  assert.equal(notificationCategory({ type: 'action', project: 'p1', title: 'Action assigned: x' }), 'meetings');
  assert.equal(notificationCategory({ type: 'project-created', project: 'p1', title: 'New project: X (P-1)' }), 'projects');
  assert.equal(notificationCategory({ type: 'project-status', project: 'p1', title: 'X: On Hold' }), 'projects');
  assert.equal(notificationCategory({ type: 'leave', title: 'Leave approved' }), 'others');
  assert.equal(notificationCategory({ type: 'announcement', title: 'Holiday' }), 'others');
});

test('defaultNotificationTab: the newest unread decides', () => {
  const items = [
    { type: 'meeting', at: '2026-12-19T10:00:00.000Z', read: false },
    { project: 'p1', at: '2026-12-19T11:00:00.000Z', read: true },
    { type: 'leave', at: '2026-12-18T09:00:00.000Z', read: false },
  ];
  assert.equal(defaultNotificationTab(items), 'meetings');
  assert.equal(defaultNotificationTab([]), 'others');
});
