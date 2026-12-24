import { describe, expect, it } from 'vitest';
import { markMessageReadInList, sortSystemMessages, type SystemMessage } from './systemMessages';

function msg(id: string, startsAt: string, isRead: boolean): SystemMessage {
  return {
    id,
    scope: 'SYSTEM_WIDE',
    type: 'GENERAL',
    title: id,
    body: 'b',
    locale: 'en',
    startsAt,
    endsAt: null,
    createdAt: startsAt,
    isRead,
    readAt: isRead ? startsAt : null,
  };
}

describe('D-15: farmer/customer announcements list helpers', () => {
  it('lists unread first, newest first within each group', () => {
    const out = sortSystemMessages([
      msg('old-unread', '2026-12-01T00:00:00Z', false),
      msg('new-read', '2026-12-20T00:00:00Z', true),
      msg('new-unread', '2026-12-21T00:00:00Z', false),
    ]);
    expect(out.map((m) => m.id)).toEqual(['new-unread', 'old-unread', 'new-read']);
  });

  it('marks only the tapped unread message read, keeping a first readAt', () => {
    const list = [msg('a', '2026-12-01T00:00:00Z', false), msg('b', '2026-12-02T00:00:00Z', true)];
    const out = markMessageReadInList(list, 'a', '2026-12-22T00:00:00Z');
    expect(out[0]).toMatchObject({ id: 'a', isRead: true, readAt: '2026-12-22T00:00:00Z' });
    expect(markMessageReadInList(list, 'b', 'x')[1]?.readAt).toBe('2026-12-02T00:00:00Z');
  });
});
