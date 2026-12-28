/**
 * BR-312: the pure decisions behind the Inputs & Pest Management home. Plain Node, no React.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  attentionView,
  canViewInputs,
  canViewPests,
  countText,
  inputActivityRows,
  pestActivityRows,
} from '../src/app/features/inputs-pest/inputs-home.logic';
import { NO_VALUE } from '../src/app/features/inputs-pest/inputs-pest.strings';

const makeCan = (codes: readonly string[]) => (code: string): boolean => codes.includes(code);
const NOW = new Date('2026-12-16T10:00:00Z');

describe('BR-312: counts and gating', () => {
  it('BR-312: a count is its integer text, zero is "0", and only a missing value is the dash', () => {
    assert.equal(countText(12), '12');
    assert.equal(countText(0), '0');
    assert.equal(countText(undefined), NO_VALUE);
  });

  it('BR-312: view gates use the existing codes', () => {
    assert.equal(canViewInputs(makeCan(['inputs.catalog.view'])), true);
    assert.equal(canViewInputs(makeCan(['pest.library.view'])), false);
    assert.equal(canViewPests(makeCan(['pest.library.view'])), true);
    assert.equal(canViewPests(makeCan([])), false);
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
    assert.deepEqual(rows.map((r) => [r.title, r.tone, r.badge]), [
      ['Neem oil', 'approved', 'Approved'],
      ['Vermicompost', 'pending', 'Pending'],
      ['Old input', 'inactive', 'Inactive'],
    ]);
    assert.match(rows[0]!.subtitle, /^Updated /);
  });

  it('BR-312: pest rows show the crop count (singular and plural) and no invented severity', () => {
    const rows = pestActivityRows(
      [
        { id: 'p1', name: 'Late blight', category: 'Disease', riskLevel: 'High', cropCount: 1, updatedAt: '2026-12-16T09:00:00Z' },
        { id: 'p2', name: 'Aphids', category: 'Pest', riskLevel: 'Low', cropCount: 3, updatedAt: '2026-12-16T09:00:00Z' },
      ],
      NOW,
    );
    assert.equal(rows[0]!.subtitle.includes('1 crop '), true);
    assert.equal(rows[1]!.subtitle.includes('3 crops '), true);
    assert.equal(rows.every((r) => r.badge === 'Active'), true);
  });
});

describe('BR-312: Attention Required is only input requests waiting for approval', () => {
  it('BR-312: none waiting reads "Nothing needs attention" with no badge', () => {
    const view = attentionView({ pending: 0, latestPending: null });
    assert.deepEqual(view, { needsAttention: false, title: 'Nothing needs attention', badge: null, subtitle: null });
  });

  it('BR-312: one and many requests use the singular and plural line, and name the latest', () => {
    assert.deepEqual(attentionView({ pending: 1, latestPending: { id: 'x', name: 'Bone meal', createdAt: '2026-12-16T00:00:00Z' } }), {
      needsAttention: true,
      title: '1 input request waiting for approval',
      badge: 'Review',
      subtitle: 'Latest request: Bone meal',
    });
    assert.equal(attentionView({ pending: 2, latestPending: null }).title, '2 input requests waiting for approval');
  });
});
