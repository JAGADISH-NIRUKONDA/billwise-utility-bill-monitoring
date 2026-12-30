import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NotificationBell } from '../src/components/NotificationBell';
import { NotificationCard } from '../src/components/NotificationCard';
import { NotificationCenter } from '../src/components/NotificationCenter';
import {
  bulkNotificationAction, loadNotifications, loadUnreadNotificationCount, markAllNotificationsRead,
  type NotificationItem, type NotificationsPage,
} from '../src/components/notificationsApi';

const base = 'https://billwise.test/';
const signal = new AbortController().signal;

const sampleItems: NotificationItem[] = [
  {
    _id: 'n1',
    title: 'Overdue Water Bill',
    message: 'Water bill is 16 days overdue.',
    category: 'OVERDUE_ALERT',
    priority: 'CRITICAL',
    isRead: false,
    isArchived: false,
    createdAt: '2026-03-15T10:00:00.000Z',
  },
  {
    _id: 'n2',
    title: 'Electricity Goal Exceeded',
    message: 'Current usage is 120% of monthly goal.',
    category: 'GOAL_ALERT',
    priority: 'HIGH',
    isRead: true,
    isArchived: false,
    createdAt: '2026-03-14T08:00:00.000Z',
  },
];

test('notification API client handles listing, filtering, unread count and bulk actions', async t => {
  const requests = t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url.includes('/unread-count')) return Response.json({ success: true, data: { unreadCount: 4 } });
    if (url.includes('/read-all')) return Response.json({ success: true, data: { modifiedCount: 2 } });
    if (url.includes('/bulk')) return Response.json({ success: true, data: { affectedCount: 2 } });
    assert.equal(init?.credentials, 'include');
    return Response.json({
      data: sampleItems,
      unreadCount: 1,
      pagination: { page: 1, limit: 10, total: 2, totalPages: 1 },
    });
  });

  const page = await loadNotifications(base, {
    tab: 'unread',
    category: 'OVERDUE_ALERT',
    priority: 'CRITICAL',
    startDate: '2026-03-01',
    endDate: '2026-03-15',
    search: 'Water',
    page: 2,
  }, signal);
  assert.equal(page.data.length, 2);
  assert.equal(
    requests.mock.calls[0].arguments[0],
    base + 'api/notifications?tab=unread&page=2&limit=10&category=OVERDUE_ALERT&priority=CRITICAL&startDate=2026-03-01&endDate=2026-03-15&search=Water',
  );

  assert.equal(await loadUnreadNotificationCount(base, signal), 4);
  assert.equal((await markAllNotificationsRead(base, signal)).data.modifiedCount, 2);
  assert.equal((await bulkNotificationAction(base, ['n1', 'n2'], 'read', signal)).data.affectedCount, 2);
});

test('notification bell, card and center render tabs, filters, priority badges, states and empty view', () => {
  const bellHtml = renderToStaticMarkup(
    <NotificationBell
      apiBase={base}
      onOpenCenter={() => {}}
      initialUnreadCount={5}
      initialOpen
      initialItems={sampleItems}
    />,
  );
  assert.match(bellHtml, /Notifications \(5 unread\)/);
  assert.match(bellHtml, /Overdue Water Bill/);
  assert.match(bellHtml, /Open Notification Center/);
  assert.match(bellHtml, /sev-critical/);

  const cardHtml = renderToStaticMarkup(
    <NotificationCard
      item={sampleItems[0]}
      selected
      onToggleSelect={() => {}}
      onToggleRead={() => {}}
      onToggleArchive={() => {}}
      onDelete={() => {}}
    />,
  );
  assert.match(cardHtml, /Overdue alert/);
  assert.match(cardHtml, /Critical/);
  assert.match(cardHtml, /Unread/);
  assert.match(cardHtml, /Mark read/);
  assert.match(cardHtml, /Archive/);
  assert.match(cardHtml, /Delete/);

  const pageData: NotificationsPage = {
    data: sampleItems,
    unreadCount: 1,
    pagination: { page: 1, limit: 10, total: 12, totalPages: 2 },
  };
  const centerHtml = renderToStaticMarkup(<NotificationCenter apiBase={base} initialData={pageData} />);
  assert.match(centerHtml, /Notification Center/);
  assert.match(centerHtml, /1 unread notification/);
  assert.match(centerHtml, /All/);
  assert.match(centerHtml, /Unread/);
  assert.match(centerHtml, /Read/);
  assert.match(centerHtml, /Archived/);
  assert.match(centerHtml, /Search notifications/);
  assert.match(centerHtml, /Select all on page/);
  assert.match(centerHtml, /Page 1 of 2/);

  const emptyPage: NotificationsPage = {
    data: [],
    unreadCount: 0,
    pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
  };
  assert.match(
    renderToStaticMarkup(<NotificationCenter apiBase={base} initialData={emptyPage} />),
    /No notifications match the current filters\./,
  );
  assert.match(
    renderToStaticMarkup(<NotificationCenter apiBase={base} />),
    /Loading notifications/,
  );
  assert.match(
    renderToStaticMarkup(<NotificationCenter apiBase={base} initialError="Service offline" />),
    /Service offline/,
  );
});
