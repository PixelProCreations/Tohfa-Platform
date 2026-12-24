/**
 * D-16 / D-17 (docs/test-cases/results/notifications-live-check.md):
 *
 *  D-16  System Messages showed "Message Type: —" and "Message ID: —" although
 *        GET /system-messages carries `id` and `type` (docs/openapi.yaml
 *        SystemMessage, BR-134). The row now carries a localised type label and
 *        the id.
 *  D-17  More > Notifications & Tasks showed no tasks although GET /admin/tasks
 *        returns them. The flow offers an Assigned Tasks entry on
 *        task.own.view, with the open count from GET /admin/tasks/summary.
 */
import { describe, expect, it } from 'vitest';
import type { SystemMessageDto } from '../api/notifications';
import en from '../i18n/en.json';
import ta from '../i18n/ta.json';
import {
  SYSTEM_MESSAGE_TYPE_LABEL,
  TASK_CODES,
  systemMessageTypeLabel,
  taskAccess,
  taskEntrySubtitle,
  toSystemMessageRow,
} from '../screens/warehouse/notifications/mappers';

const ID = '6f0c6a53-9d1e-4f6e-8a55-1f6b2d0f5a11';

function message(overrides: Partial<SystemMessageDto> = {}): SystemMessageDto {
  return {
    id: ID,
    scope: 'SYSTEM_WIDE',
    type: 'MAINTENANCE',
    title: 'Maintenance',
    body: 'Down tonight.',
    locale: 'en',
    startsAt: '2026-10-11T14:30:00Z',
    endsAt: null,
    createdAt: '2026-10-11T14:00:00Z',
    isRead: false,
    readAt: null,
    ...overrides,
  };
}

describe('D-16: system message type and id come from the API', () => {
  it('maps every SystemMessage.type enum value to its own catalogue label (en and ta)', () => {
    for (const type of ['GENERAL', 'MAINTENANCE', 'ALERT', 'PROMOTION'] as const) {
      const key = SYSTEM_MESSAGE_TYPE_LABEL[type];
      expect(en).toHaveProperty([key]);
      expect(ta).toHaveProperty([key]);
      expect(systemMessageTypeLabel(type)).toBe((en as Record<string, string>)[key]);
    }
  });

  it('shows the dash for a type the app does not know or a missing one (never the raw code)', () => {
    expect(systemMessageTypeLabel('SOMETHING_NEW')).toBe('—');
    expect(systemMessageTypeLabel(undefined)).toBe('—');
  });

  it('the row carries the type label, the short id and the full id', () => {
    const row = toSystemMessageRow(message());
    expect(row.typeLabel).toBe(en['systemMessages.type.MAINTENANCE']);
    expect(row.shortId).toBe('6F0C6A53');
    expect(row.id).toBe(ID);
  });

  it('a GENERAL message is labelled, not dashed', () => {
    const label = toSystemMessageRow(message({ type: 'GENERAL' })).typeLabel;
    expect(label).toBe('General');
    expect(label).not.toBe('—');
  });
});

describe('D-17: assigned tasks in Notifications & Tasks', () => {
  it('offers tasks only on task.own.view (docs/rbac.json)', () => {
    expect(TASK_CODES.view).toBe('task.own.view');
    expect(taskAccess((code) => code === 'task.own.view')).toBe(true);
    expect(taskAccess(() => false)).toBe(false);
  });

  it('subtitle: the open count when the summary is known, a neutral line otherwise (never a fake 0)', () => {
    expect(taskEntrySubtitle(3)).toBe('3 open tasks');
    expect(taskEntrySubtitle(1)).toBe('1 open task');
    expect(taskEntrySubtitle(0)).toBe(en['notifications.tasks.entry.none']);
    expect(taskEntrySubtitle(undefined)).toBe(en['notifications.tasks.entry.subtitle']);
  });
});
