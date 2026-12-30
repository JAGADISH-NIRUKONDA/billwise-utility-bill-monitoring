import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReminderCard } from '../src/components/ReminderCard';
import { ReminderManagement } from '../src/components/ReminderManagement';
import { ReminderStatusBadge } from '../src/components/ReminderStatusBadge';
import {
  createReminderItem, loadReminders, pauseReminderItem, resumeReminderItem, snoozeReminderItem,
  type ReminderExecutionLog, type ReminderItem, type RemindersPage,
} from '../src/components/remindersApi';

const base = 'https://billwise.test/';
const signal = new AbortController().signal;

const sampleReminders: ReminderItem[] = [
  {
    _id: 'r1',
    title: 'Electricity Bill Reminder',
    message: 'Electricity bill due soon.',
    type: 'BILL_DUE',
    frequency: 'MONTHLY',
    interval: 1,
    daysBeforeDue: [7, 5, 3, 1],
    priority: 'HIGH',
    timeZone: 'UTC',
    scheduledAt: '2026-04-01T09:00:00.000Z',
    nextRunAt: '2026-04-01T09:00:00.000Z',
    snoozedUntil: null,
    status: 'SCHEDULED',
    retryCount: 0,
    maxRetries: 3,
    executionHistory: [],
  },
  {
    _id: 'r2',
    title: 'Paused Meter Check',
    message: 'Check water meter reading.',
    type: 'CUSTOM',
    frequency: 'WEEKLY',
    interval: 1,
    daysBeforeDue: [],
    priority: 'LOW',
    timeZone: 'America/New_York',
    scheduledAt: '2026-04-03T12:00:00.000Z',
    nextRunAt: '2026-04-03T12:00:00.000Z',
    snoozedUntil: null,
    status: 'PAUSED',
    retryCount: 0,
    maxRetries: 3,
    executionHistory: [],
  },
];

test('reminder API client handles listing, creation, pause, resume and snooze requests', async t => {
  const requests = t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    assert.equal(init?.credentials, 'include');
    if (url.includes('/snooze') || url.includes('/pause') || url.includes('/resume')) {
      return Response.json({ success: true, data: sampleReminders[0] });
    }
    if (init?.method === 'POST') {
      return Response.json({ success: true, data: sampleReminders[0] }, { status: 201 });
    }
    return Response.json({
      data: sampleReminders,
      summary: { total: 2, upcoming: 1, completed: 0, paused: 1, failed: 0, cancelled: 0 },
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
    });
  });

  const page = await loadReminders(base, {
    status: 'SCHEDULED',
    frequency: 'MONTHLY',
    search: 'Electricity',
    sortBy: 'nextRunAt',
    sortOrder: 'asc',
    page: 1,
  }, signal);
  assert.equal(page.data.length, 2);
  assert.equal(
    requests.mock.calls[0].arguments[0],
    base + 'api/reminders?status=SCHEDULED&frequency=MONTHLY&sortBy=nextRunAt&sortOrder=asc&page=1&limit=20&search=Electricity',
  );

  await createReminderItem(base, {
    title: 'New',
    message: 'Msg',
    type: 'BILL_DUE',
    frequency: 'DAILY',
    interval: 1,
    daysBeforeDue: [7, 3, 1],
    priority: 'MEDIUM',
    timeZone: 'UTC',
    scheduledAt: '2026-04-01T09:00:00.000Z',
  }, signal);
  await snoozeReminderItem(base, 'r1', 60, signal);
  await pauseReminderItem(base, 'r1', signal);
  await resumeReminderItem(base, 'r1', signal);
  assert.equal(requests.mock.callCount(), 5);
});

test('reminder badge, card and management UI render summary cards, form, calendar, history and states', () => {
  for (const status of ['SCHEDULED', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED'] as const) {
    const html = renderToStaticMarkup(<ReminderStatusBadge status={status} />);
    assert.match(html, new RegExp(`data-status="${status}"`));
  }

  const cardHtml = renderToStaticMarkup(
    <ReminderCard
      item={sampleReminders[0]}
      onEdit={() => {}}
      onSnooze={() => {}}
      onPause={() => {}}
      onResume={() => {}}
      onCancel={() => {}}
      onDelete={() => {}}
    />,
  );
  assert.match(cardHtml, /Electricity Bill Reminder/);
  assert.match(cardHtml, /7, 5, 3, 1d before due/);
  assert.match(cardHtml, /Snooze \+1h/);
  assert.match(cardHtml, /Pause/);

  const pausedCardHtml = renderToStaticMarkup(
    <ReminderCard
      item={sampleReminders[1]}
      onEdit={() => {}}
      onSnooze={() => {}}
      onPause={() => {}}
      onResume={() => {}}
      onCancel={() => {}}
      onDelete={() => {}}
    />,
  );
  assert.match(pausedCardHtml, /Resume/);

  const page: RemindersPage = {
    data: sampleReminders,
    summary: { total: 2, upcoming: 1, completed: 3, paused: 1, failed: 1, cancelled: 0 },
    pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
  };
  const history: ReminderExecutionLog[] = [{
    reminderId: 'r1',
    title: 'Electricity Bill Reminder',
    status: 'SUCCEEDED',
    attempt: 1,
    executionKey: 'r1:2026-03-10T09:00',
    executedAt: '2026-03-10T09:00:00.000Z',
  }];

  const listHtml = renderToStaticMarkup(
    <ReminderManagement apiBase={base} initialData={page} initialHistory={history} defaultFormOpen />,
  );
  assert.match(listHtml, /Reminder Scheduling Engine/);
  assert.match(listHtml, /Upcoming/);
  assert.match(listHtml, /Completed/);
  assert.match(listHtml, /Paused/);
  assert.match(listHtml, /Failed/);
  assert.match(listHtml, /Create reminder/);
  assert.match(listHtml, /Recurrence frequency/);
  assert.match(listHtml, /Execution history/);
  assert.match(listHtml, /SUCCEEDED/);

  const calHtml = renderToStaticMarkup(
    <ReminderManagement apiBase={base} initialData={page} initialHistory={history} defaultView="calendar" />,
  );
  assert.match(calHtml, /Upcoming reminder calendar/);
  assert.match(calHtml, /Electricity Bill Reminder/);

  assert.match(renderToStaticMarkup(<ReminderManagement apiBase={base} />), /Loading reminders/);
  assert.match(
    renderToStaticMarkup(<ReminderManagement apiBase={base} initialError="Reminders offline" />),
    /Reminders offline/,
  );
});
