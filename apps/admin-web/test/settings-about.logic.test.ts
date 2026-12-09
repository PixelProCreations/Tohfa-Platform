/**
 * Pure logic behind About TOHFA and its legal dialogs
 * (features/settings/settings-about.content.ts). Run with
 * `pnpm --filter @tohfa/admin-web test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LEGAL_LINKS,
  OPEN_SOURCE_LICENSES,
  PRIVACY_POLICY,
  TERMS_AND_CONDITIONS,
  clampSectionIndex,
  nextTabIndex,
  parseLegalDoc,
} from '../src/app/features/settings/settings-about.content';

describe('parseLegalDoc', () => {
  it('accepts the three known dialogs', () => {
    assert.equal(parseLegalDoc('privacy'), 'privacy');
    assert.equal(parseLegalDoc('terms'), 'terms');
    assert.equal(parseLegalDoc('licenses'), 'licenses');
  });

  it('rejects anything else from the URL', () => {
    assert.equal(parseLegalDoc(null), null);
    assert.equal(parseLegalDoc(undefined), null);
    assert.equal(parseLegalDoc(''), null);
    assert.equal(parseLegalDoc('PRIVACY'), null);
    assert.equal(parseLegalDoc('toString'), null);
  });
});

describe('nextTabIndex (vertical tab list keyboard support)', () => {
  it('moves down and wraps from the last section to the first', () => {
    assert.equal(nextTabIndex(0, 'ArrowDown', 9), 1);
    assert.equal(nextTabIndex(8, 'ArrowDown', 9), 0);
  });

  it('moves up and wraps from the first section to the last', () => {
    assert.equal(nextTabIndex(3, 'ArrowUp', 9), 2);
    assert.equal(nextTabIndex(0, 'ArrowUp', 9), 8);
  });

  it('jumps with Home and End', () => {
    assert.equal(nextTabIndex(5, 'Home', 10), 0);
    assert.equal(nextTabIndex(5, 'End', 10), 9);
  });

  it('ignores other keys and empty lists', () => {
    assert.equal(nextTabIndex(2, 'Enter', 9), null);
    assert.equal(nextTabIndex(2, 'Tab', 9), null);
    assert.equal(nextTabIndex(0, 'ArrowDown', 0), null);
  });
});

describe('clampSectionIndex', () => {
  it('keeps valid indexes and falls back to 0 otherwise', () => {
    assert.equal(clampSectionIndex(3, 9), 3);
    assert.equal(clampSectionIndex(9, 9), 0);
    assert.equal(clampSectionIndex(-1, 9), 0);
    assert.equal(clampSectionIndex(1.5, 9), 0);
  });
});

describe('legal content matches the design', () => {
  it('Privacy Policy has the nine designed sections in order', () => {
    assert.deepEqual(
      PRIVACY_POLICY.sections.map((s) => s.navLabel),
      [
        'Overview',
        'Information We Collect',
        'How We Use Information',
        'Data Sharing & Disclosure',
        'Data Security',
        'Your Rights & Choices',
        'Data Retention',
        'Changes to This Policy',
        'Contact Us',
      ],
    );
  });

  it('Terms & Conditions has ten numbered sections and links to the Privacy Policy', () => {
    assert.equal(TERMS_AND_CONDITIONS.sections.length, 10);
    TERMS_AND_CONDITIONS.sections.forEach((s, i) => assert.ok(s.navLabel.startsWith(`${i + 1}. `)));
    assert.equal(TERMS_AND_CONDITIONS.note?.link?.doc, 'privacy');
  });

  it('section ids are unique within each document (they key the tab list)', () => {
    for (const doc of [PRIVACY_POLICY, TERMS_AND_CONDITIONS]) {
      const ids = doc.sections.map((s) => s.id);
      assert.equal(new Set(ids).size, ids.length);
    }
  });

  it('the licenses table is data-driven with unique library names', () => {
    const names = OPEN_SOURCE_LICENSES.rows.map((r) => r.library);
    assert.equal(names.length, 10);
    assert.equal(new Set(names).size, names.length);
  });

  it('every About legal row opens a known dialog', () => {
    assert.deepEqual(
      LEGAL_LINKS.map((l) => parseLegalDoc(l.doc)),
      ['privacy', 'terms', 'licenses'],
    );
  });
});
