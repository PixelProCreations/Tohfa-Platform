/**
 * Pure logic behind the Notifications module (features/notifications/notifications.logic.ts),
 * mirrored from the Super Admin mobile NotificationsFlow (origin/Dev apps/mobile/src/roles/admin/
 * api/notifications.ts, screens/warehouse/notifications/{mappers,NotificationParts,
 * useNotificationsData}.ts, screens/dashboard/superAdminHomeFigures.ts unreadBadgeText).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CATEGORY_FILTERS,
  NOTIFICATION_FILTERS,
  applyReadLocally,
  filterByCategory,
  formatAdminDate,
  listQueryParams,
  mergePage,
  notificationCategoryOf,
  relativeTime,
  systemMessageAccess,
  systemMessageQueryParams,
  systemMessageWindow,
  toNotificationItem,
  toSystemMessageRow,
  unreadBadgeText,
  unreadCountQueryParams,
  unreadOnlyOf,
  type NotificationDto,
  type NotificationItem,
  type SystemMessageDto,
} from '../src/app/features/notifications/notifications.logic';

const NOW = new Date('2026-12-23T06:30:00.000Z'); // 12:00 PM IST

function dto(over: Partial<NotificationDto> = {}): NotificationDto {
  return { id: 'n1', title: 'Order placed', body: 'ORD-1 placed', createdAt: '2026-12-23T06:20:00.000Z', readAt: null, ...over };
}

describe('GET /notifications query params', () => {
  it('sends only what is set; unreadOnly only when true (false is the server default)', () => {
    assert.deepEqual(listQueryParams({}), {});
    assert.deepEqual(listQueryParams({ unreadOnly: false }), {});
    assert.deepEqual(listQueryParams({ unreadOnly: true }), { unreadOnly: 'true' });
    assert.deepEqual(listQueryParams({ cursor: 'abc', limit: 20, unreadOnly: true }), { cursor: 'abc', limit: '20', unreadOnly: 'true' });
  });

  it('the bell count asks for limit=1 unread only', () => {
    assert.deepEqual(unreadCountQueryParams(), { limit: '1', unreadOnly: 'true' });
  });

  it('GET /system-messages sends cursor, limit, status when set', () => {
    assert.deepEqual(systemMessageQueryParams({}), {});
    assert.deepEqual(systemMessageQueryParams({ cursor: 'c', limit: 10, status: 'all' }), { cursor: 'c', limit: '10', status: 'all' });
  });
});

describe('tabs', () => {
  it('All / Unread are the server tabs; Unread maps to unreadOnly', () => {
    assert.deepEqual([...NOTIFICATION_FILTERS], ['All', 'Unread']);
    assert.equal(unreadOnlyOf('All'), false);
    assert.equal(unreadOnlyOf('Unread'), true);
  });

  it('category tabs are the mobile list, in order', () => {
    assert.deepEqual(
      [...CATEGORY_FILTERS],
      ['Orders', 'Inventory', 'Receiving', 'Finance', 'Returns', 'Quality', 'System', 'Messages', 'Farmers', 'Disputes', 'Audits'],
    );
  });

  it('a category tab narrows the loaded rows; Farmers matches nothing', () => {
    const rows = [
      { id: 'a', category: 'order' },
      { id: 'b', category: 'received' },
      { id: 'c', category: 'message' },
    ] as NotificationItem[];
    assert.deepEqual(filterByCategory(rows, null).map((r) => r.id), ['a', 'b', 'c']);
    assert.deepEqual(filterByCategory(rows, 'Orders').map((r) => r.id), ['a']);
    assert.deepEqual(filterByCategory(rows, 'Receiving').map((r) => r.id), ['b']);
    assert.deepEqual(filterByCategory(rows, 'Farmers').map((r) => r.id), []);
  });
});

describe('cursor paging', () => {
  it('a reset page replaces, a next page appends without duplicates', () => {
    const first = mergePage<{ id: string }>([], [{ id: '1' }, { id: '2' }], true);
    assert.deepEqual(first.map((r) => r.id), ['1', '2']);
    const next = mergePage(first, [{ id: '2' }, { id: '3' }], false);
    assert.deepEqual(next.map((r) => r.id), ['1', '2', '3']);
    assert.deepEqual(mergePage(next, [{ id: '9' }], true).map((r) => r.id), ['9']);
  });
});

describe('category from data (mappers.ts notificationCategoryOf)', () => {
  it('reads data.refType first', () => {
    assert.equal(notificationCategoryOf({ refType: 'ORDER' }), 'order');
    assert.equal(notificationCategoryOf({ refType: 'GOODS_RECEIPT' }), 'received');
    assert.equal(notificationCategoryOf({ refType: 'RETURN_REQUEST' }), 'returns');
    assert.equal(notificationCategoryOf({ refType: 'INVENTORY_BATCH' }), 'inventory');
    assert.equal(notificationCategoryOf({ refType: 'WAREHOUSE' }), 'message');
  });

  it('an unknown refType is neutral even when event keys are present', () => {
    assert.equal(notificationCategoryOf({ refType: 'PAYOUT', orderId: 'x' }), 'message');
  });

  it('falls back to known event keys, then neutral', () => {
    assert.equal(notificationCategoryOf({ orderId: 'x' }), 'order');
    assert.equal(notificationCategoryOf({ orderNumber: 'ORD-1' }), 'order');
    assert.equal(notificationCategoryOf({ grnNumber: 'GRN-1' }), 'received');
    assert.equal(notificationCategoryOf({ orderId: null }), 'message');
    assert.equal(notificationCategoryOf({ amount: '10.00' }), 'message');
    assert.equal(notificationCategoryOf(undefined), 'message');
  });
});

describe('toNotificationItem', () => {
  it('maps title (null -> empty), body, read state, IST times and the reference', () => {
    const item = toNotificationItem(dto({ title: null, data: { orderNumber: 'ORD-77' } }), NOW);
    assert.equal(item.title, '');
    assert.equal(item.message, 'ORD-1 placed');
    assert.equal(item.isRead, false);
    assert.equal(item.category, 'order');
    assert.equal(item.reference, 'ORD-77');
    assert.equal(item.timestamp, '10 minutes ago');
    assert.equal(item.date, 'Today · 11:50 AM');
  });

  it('a read row with no reference', () => {
    const item = toNotificationItem(dto({ readAt: '2026-12-23T06:25:00.000Z', data: {} }), NOW);
    assert.equal(item.isRead, true);
    assert.equal(item.reference, undefined);
  });
});

describe('IST date words (mobile utils/datetime)', () => {
  it('relativeTime steps', () => {
    assert.equal(relativeTime('2026-12-23T06:29:40.000Z', NOW), 'Just now');
    assert.equal(relativeTime('2026-12-23T06:29:00.000Z', NOW), '1 minute ago');
    assert.equal(relativeTime('2026-12-23T05:30:00.000Z', NOW), '1 hour ago');
    assert.equal(relativeTime('2026-12-23T02:30:00.000Z', NOW), '4 hours ago');
    assert.equal(relativeTime('2026-12-22T00:00:00.000Z', NOW), 'Yesterday');
    assert.equal(relativeTime('2026-12-20T06:00:00.000Z', NOW), '3 days ago');
    assert.equal(relativeTime('2026-12-01T06:00:00.000Z', NOW), '1 Dec 2026');
    assert.equal(relativeTime('nope', NOW), '');
  });

  it('formatAdminDate: Today / Yesterday / date, with the IST time', () => {
    assert.equal(formatAdminDate('2026-12-22T14:50:00.000Z', NOW), 'Yesterday · 08:20 PM');
    assert.equal(formatAdminDate('2026-11-05T03:30:00.000Z', NOW), '5 Nov 2026 · 09:00 AM');
  });
});

describe('bell badge (superAdminHomeFigures.unreadBadgeText)', () => {
  it('the count as text when a positive integer, else no badge', () => {
    assert.equal(unreadBadgeText(3), '3');
    assert.equal(unreadBadgeText(150), '150');
    assert.equal(unreadBadgeText(0), null);
    assert.equal(unreadBadgeText(-1), null);
    assert.equal(unreadBadgeText(1.5), null);
    assert.equal(unreadBadgeText(undefined), null);
  });
});

describe('mark read locally', () => {
  const rows = [
    { id: 'a', isRead: false },
    { id: 'b', isRead: false },
  ] as NotificationItem[];

  it('All tab: the row turns read in place', () => {
    const next = applyReadLocally(rows, 'a', false);
    assert.deepEqual(next.map((r) => [r.id, r.isRead]), [['a', true], ['b', false]]);
    assert.equal(rows[0]!.isRead, false, 'input untouched');
  });

  it('Unread tab: the row leaves the list (as the refetch would)', () => {
    assert.deepEqual(applyReadLocally(rows, 'a', true).map((r) => r.id), ['b']);
  });
});

describe('system messages', () => {
  const sm: SystemMessageDto = {
    id: 's1',
    scope: 'SYSTEM_WIDE',
    title: 'Maintenance',
    body: 'Down for upgrade',
    locale: 'en',
    startsAt: '2026-12-23T14:30:00.000Z',
    endsAt: '2026-12-23T15:30:00.000Z',
    createdAt: '2026-12-20T00:00:00.000Z',
    isRead: false,
    readAt: null,
  };

  it('window: same day, later day, open ended', () => {
    assert.equal(systemMessageWindow(sm.startsAt, sm.endsAt), '08:00 PM – 09:00 PM');
    assert.equal(systemMessageWindow(sm.startsAt, '2026-12-24T15:30:00.000Z'), '08:00 PM – 24 Dec 2026 · 09:00 PM');
    assert.equal(systemMessageWindow(sm.startsAt, null), 'From 08:00 PM');
  });

  it('row carries only API fields', () => {
    assert.deepEqual(toSystemMessageRow(sm), {
      id: 's1',
      title: 'Maintenance',
      message: 'Down for upgrade',
      isRead: false,
      date: '23 Dec 2026',
      window: '08:00 PM – 09:00 PM',
    });
  });

  it('access: entry on notification.own.view, mark-read also needs notification.own.mark_read', () => {
    assert.deepEqual(systemMessageAccess(() => true), { view: true, markRead: true });
    assert.deepEqual(systemMessageAccess((c) => c === 'notification.own.view'), { view: true, markRead: false });
    assert.deepEqual(systemMessageAccess((c) => c === 'notification.own.mark_read'), { view: false, markRead: false });
  });
});
