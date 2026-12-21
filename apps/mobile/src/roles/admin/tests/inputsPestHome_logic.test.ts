/**
 * BR-312: the pure decisions behind the Inputs & Pest Management home. Plain Node, no React.
 */
import { describe, expect, it } from 'vitest';
import {
  attentionView,
  canViewInputs,
  canViewPests,
  countText,
  inputActivityRows,
  pestActivityRows,
} from '../screens/inputs/inputsPestHomeLogic';
import { makeCan } from '../permissions/can';
import { setLocale, t } from '../i18n';
import { ADMIN_NO_VALUE } from '../utils/noValue';

const NOW = new Date('2026-12-16T10:00:00Z');

describe('BR-312: counts and gating', () => {
  it('BR-312: a count is its integer text, zero is "0", and only a missing value is the dash', () => {
    expect(countText(12)).toBe('12');
    expect(countText(0)).toBe('0');
    expect(countText(undefined)).toBe(ADMIN_NO_VALUE);
  });

  it('BR-312: view gates use the existing codes and fail closed without `can`', () => {
    expect(canViewInputs(makeCan(['inputs.catalog.view']))).toBe(true);
    expect(canViewInputs(makeCan(['pest.library.view']))).toBe(false);
    expect(canViewPests(makeCan(['pest.library.view']))).toBe(true);
    expect(canViewPests(makeCan([]))).toBe(false);
    expect(canViewInputs(undefined)).toBe(false);
    expect(canViewPests(undefined)).toBe(false);
  });
});

describe('BR-312: rows', () => {
  it('BR-312: input rows carry the name, the status badge tone and an "Updated" line', () => {
    const rows = inputActivityRows(
      [
        { id: 'a', code: 'IN-1', name: 'Neem oil', status: 'APPROVED', updatedAt: '2026-12-16T09:00:00Z' },
        { id: 'b', code: 'IN-2', name: 'Vermicompost', status: 'PENDING', updatedAt: '2026-12-16T08:00:00Z' },
        { id: 'c', code: 'IN-3', name: 'Old input', status: 'INACTIVE', updatedAt: '2026-12-16T07:00:00Z' },
      ],
      NOW,
    );
    expect(rows.map((r) => [r.title, r.tone, r.badge])).toEqual([
      ['Neem oil', 'approved', 'Approved'],
      ['Vermicompost', 'pending', 'Pending'],
      ['Old input', 'inactive', 'Inactive'],
    ]);
    expect(rows[0]!.subtitle).toMatch(/^Updated /);
  });

  it('BR-312: pest rows show the crop count (singular and plural) and no invented severity', () => {
    const rows = pestActivityRows(
      [
        { id: 'p1', name: 'Late blight', category: 'Disease', riskLevel: 'High', cropCount: 1, updatedAt: '2026-12-16T09:00:00Z' },
        { id: 'p2', name: 'Aphids', category: 'Pest', riskLevel: 'Low', cropCount: 3, updatedAt: '2026-12-16T09:00:00Z' },
      ],
      NOW,
    );
    expect(rows[0]!.subtitle).toContain('1 crop ');
    expect(rows[1]!.subtitle).toContain('3 crops ');
    expect(rows.every((r) => r.badge === 'Active')).toBe(true);
  });
});

describe('BR-312: Attention Required is only input requests waiting for approval', () => {
  it('BR-312: none waiting reads "Nothing needs attention" with no badge', () => {
    const view = attentionView({ pending: 0, latestPending: null });
    expect(view).toMatchObject({ needsAttention: false, title: 'Nothing needs attention', badge: null, subtitle: null });
  });

  it('BR-312: one and many requests use the singular and plural line, and name the latest', () => {
    expect(attentionView({ pending: 1, latestPending: { id: 'x', name: 'Bone meal', createdAt: '2026-12-16T00:00:00Z' } })).toMatchObject({
      needsAttention: true,
      title: '1 input request waiting for approval',
      subtitle: 'Latest request: Bone meal',
    });
    expect(attentionView({ pending: 2, latestPending: null }).title).toBe('2 input requests waiting for approval');
  });
});

describe('BR-312: Tamil', () => {
  it('BR-312: every new home key has a Tamil string that differs from English', () => {
    const keys = [
      'inputsPestHome.live.attentionNone',
      'inputsPestHome.live.nothingYet',
      'inputsPestHome.live.loadError',
      'inputsPestHome.live.retry',
      'adminSession.loadError',
    ] as const;
    setLocale('en');
    const en = keys.map((k) => t(k));
    setLocale('ta');
    const ta = keys.map((k) => t(k));
    setLocale('en');
    keys.forEach((_, i) => expect(ta[i]).not.toBe(en[i]));
  });
});
