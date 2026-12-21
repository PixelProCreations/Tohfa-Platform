/**
 * Verifies every produce.* & async.* i18n key used across all Farm Data files exists non-empty in BOTH en.json and ta.json,
 * with identical interpolation placeholder sets.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import en from '../i18n/en.json';
import ta from '../i18n/ta.json';

const PRODUCE_DIR = path.resolve(__dirname, '../screens/produce');
const FARM_DATA_FILES = [
  'CropDataScreen.tsx',
  'FarmDataStatStrip.tsx',
  'CatalogKpiCards.tsx',
  'CatalogOptionListSection.tsx',
  'CatalogOptionForm.tsx',
  'CropCategoryFilterSheet.tsx',
  'produceLogic.ts',
  'catalogOptionLogic.ts',
];

function placeholders(str: string): string[] {
  return [...new Set([...str.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]!))].sort();
}

describe('Farm Data i18n completeness (en + ta)', () => {
  it('every key used in the Farm Data screens exists non-empty in both en.json and ta.json with matching placeholders', () => {
    const enDict = en as Record<string, string>;
    const taDict = ta as Record<string, string>;
    const keys = new Set<string>();
    const re = /['"]((?:produce|async)\.[A-Za-z0-9_.]+)['"]/g;
    for (const f of FARM_DATA_FILES) {
      const src = fs.readFileSync(path.join(PRODUCE_DIR, f), 'utf8');
      for (const m of src.matchAll(re)) keys.add(m[1]!);
    }
    for (const c of ['GROWTH_STAGE', 'HARVEST', 'PLANTING']) keys.add(`produce.event.${c}`);
    for (const t of ['COMMUNITY_MEET', 'MARKET_DAY', 'OTHER', 'TRAINING', 'WORKSHOP']) keys.add(`produce.eventType.${t}`);
    for (const a of ['ALL', 'CUSTOMER', 'FARMER']) keys.add(`produce.audience.${a}`);

    const missingEn: string[] = [];
    const missingTa: string[] = [];
    const mismatched: string[] = [];

    for (const k of [...keys].sort()) {
      const ev = enDict[k];
      const tv = taDict[k];
      if (!ev || ev.trim() === '') missingEn.push(k);
      if (!tv || tv.trim() === '') missingTa.push(k);
      if (ev && tv && JSON.stringify(placeholders(ev)) !== JSON.stringify(placeholders(tv))) {
        mismatched.push(k);
      }
    }

    expect(missingEn, 'missing English keys').toEqual([]);
    expect(missingTa, 'missing Tamil keys').toEqual([]);
    expect(mismatched, 'placeholder mismatches').toEqual([]);
  });
});
