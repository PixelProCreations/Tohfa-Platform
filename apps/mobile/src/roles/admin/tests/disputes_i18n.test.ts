/**
 * Phase 4: every string of the disputes flow is in the i18n catalogue, in
 * English and Tamil, with the same {{placeholders}} in both; and every
 * `disputesAdmin.*` key the disputes code names exists.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../i18n/disputesAdmin.en.json';
import ta from '../i18n/disputesAdmin.ta.json';
import homeEn from '../i18n/homeDashboards.en.json';
import homeTa from '../i18n/homeDashboards.ta.json';

const placeholders = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
const EN = en as Record<string, string>;
const TA = ta as Record<string, string>;

describe('disputes catalogue', () => {
  it('Tamil has every English key, non-empty, with the same placeholders, and nothing else', () => {
    expect(Object.keys(TA).sort()).toEqual(Object.keys(EN).sort());
    for (const [key, value] of Object.entries(EN)) {
      expect(value.trim(), key).not.toBe('');
      expect(TA[key]?.trim(), key).toBeTruthy();
      expect(placeholders(TA[key] ?? ''), key).toEqual(placeholders(value));
    }
  });

  it('the Home dispute card strings exist in English and Tamil with the same placeholders', () => {
    const H_EN = homeEn as Record<string, string>;
    const H_TA = homeTa as Record<string, string>;
    for (const key of ['disputeMeta', 'disputeEmpty', 'disputeMore', 'disputeError'].map((k) => `homeDashboards.fa.attention.${k}`)) {
      expect(H_EN[key], key).toBeTruthy();
      expect(H_TA[key], key).toBeTruthy();
      expect(placeholders(H_TA[key] ?? ''), key).toEqual(placeholders(H_EN[key] ?? ''));
    }
    expect(H_EN['homeDashboards.fa.attention.disputeMeta']).not.toContain('Farmer vs Farmer');
  });

  it('every disputesAdmin.* key named in the disputes code exists', () => {
    const dir = path.resolve(__dirname, '../screens/disputes');
    const files = fs.readdirSync(dir).filter((f) => /\.tsx?$/.test(f));
    const used = new Set<string>();
    for (const file of files) {
      const src = fs.readFileSync(path.join(dir, file), 'utf8');
      for (const m of src.matchAll(/'(disputesAdmin\.[\w.]+)'/g)) used.add(m[1]!);
    }
    expect(used.size).toBeGreaterThan(0);
    for (const key of used) expect(EN[key], key).toBeTruthy();
  });

  it('no English text literal inside a disputes screen <Text>', () => {
    const dir = path.resolve(__dirname, '../screens/disputes');
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.tsx'))) {
      const src = fs.readFileSync(path.join(dir, file), 'utf8');
      expect(src, file).not.toMatch(/<Text[^>]*>\s*[A-Za-z][A-Za-z ]+\s*</);
    }
  });
});
