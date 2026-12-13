/**
 * Harvested Crops (farmer app): the data side.
 *
 * HARVESTED farm_crops rows used to appear nowhere in the farmer app (All Active
 * Crops lists only PLANNED / GROWING), so a farmer could not reopen a finished
 * crop to read its milestones, diary and inputs. These tests pin:
 *  - `listAllHarvestedFarmCrops()` asks the per-plot crops endpoint for
 *    `status=HARVESTED` only, on every plot, walking every cursor to the end;
 *  - the pure card mapper and the summary bar helpers (dates, season length,
 *    yield, '—' wherever the server has no value: nothing is invented);
 *  - en/ta parity for every new i18n key, and a source guard that the new
 *    screen carries no hex colour and no inline English text.
 *
 * Plain Node, no React (this app's CLAUDE.md "Testing").
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { listAllHarvestedFarmCrops, type FarmCropResponse } from '../api/crops';
import type { DiaryPlot } from '../api/farmDiary';
import {
  sortHarvestedNewestFirst,
  summarizeHarvestedCrops,
  toHarvestedCropData,
} from '../screens/farm/crops/cropItems';
import { authPalette as P } from '../theme';
import { en, setLocale, t } from '../../../i18n/farmer';
import ta from '../../../i18n/farmer.ta.json';

function plot(overrides: Partial<DiaryPlot> = {}): DiaryPlot {
  return { id: 'plot-1', name: 'Zone A', areaAcres: 1.5, ...overrides };
}

function crop(overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
  return {
    id: 'crop-beans',
    plotId: 'plot-1',
    cropMasterId: 'cm-beans',
    cropName: 'Beans',
    cropNameTa: null,
    cropIconKey: null,
    status: 'HARVESTED',
    plantedOn: '2026-06-01',
    expectedHarvestOn: '2026-08-20',
    actualHarvestOn: '2026-08-25',
    expectedYieldKg: 400,
    actualYieldKg: 380,
    seedVariety: 'French Bush',
    seedCompany: null,
    seedQuantity: null,
    seedQuantityUnit: null,
    seedCostPaise: null,
    expectedGrade: null,
    notes: null,
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

const emptyPage = { items: [], page: { nextCursor: null, hasMore: false } };

afterEach(() => {
  setLocale('en');
  vi.restoreAllMocks();
});

describe('toHarvestedCropData (pure card mapper)', () => {
  it('formats the planted and harvested dates the way the app formats dates elsewhere', () => {
    const card = toHarvestedCropData(crop(), plot());
    expect(card.plantedOnText).toBe('1 Jun 2026');
    expect(card.harvestedOnText).toBe('25 Aug 2026');
    expect(card.datesText).toBe(
      t('farmer.crops.harvestedCrops.plantedToHarvested', { planted: '1 Jun 2026', harvested: '25 Aug 2026' }),
    );
    expect(card.datesText).toBe('Planted 1 Jun 2026 → Harvested 25 Aug 2026');
  });

  it('computes the season length in whole days from planted to actual harvest', () => {
    const card = toHarvestedCropData(crop(), plot());
    expect(card.seasonDays).toBe(85);
    expect(card.seasonText).toBe(t('farmer.crops.harvestedCrops.seasonDays', { days: 85 }));
  });

  it('shows the actual yield in kg, and "—" when no yield was recorded (never the expected yield)', () => {
    expect(toHarvestedCropData(crop(), plot()).yieldText).toBe(
      t('farmer.crops.harvestedCrops.yieldLine', { yield: t('farmer.crops.harvestedCrops.yieldKg', { qty: 380 }) }),
    );
    const noYield = toHarvestedCropData(crop({ actualYieldKg: null, expectedYieldKg: 400 }), plot());
    expect(noYield.yieldKg).toBeNull();
    expect(noYield.yieldText).toBe(t('farmer.crops.harvestedCrops.yieldLine', { yield: '—' }));
    expect(noYield.yieldText).not.toContain('400');
  });

  it('uses "—" for a missing planted or harvest date, and then has no season length', () => {
    const card = toHarvestedCropData(crop({ plantedOn: null, actualHarvestOn: null }), plot());
    expect(card.plantedOnText).toBe('—');
    expect(card.harvestedOnText).toBe('—');
    expect(card.seasonDays).toBeNull();
    expect(card.seasonText).toBe('—');
  });

  it('accepts a full timestamp for the dates (only the calendar day is used)', () => {
    const card = toHarvestedCropData(crop({ actualHarvestOn: '2026-08-25T00:00:00.000Z' }), plot());
    expect(card.harvestedOnText).toBe('25 Aug 2026');
  });

  it('carries the identity block, the real crop id, HARVESTED status and the blue harvested accent', () => {
    const card = toHarvestedCropData(crop(), plot({ name: 'Upper Field', areaAcres: 2 }));
    expect(card.id).toBe('crop-beans');
    expect(card.name).toBe('Beans');
    expect(card.variety).toBe('French Bush');
    expect(card.zone).toBe('Upper Field');
    expect(card.zoneShort).toBe('Upper Field');
    expect(card.area).toBe(t('farmer.crops.activeCrops.areaAcres', { area: 2 }));
    expect(card.cropStatus).toBe('HARVESTED');
    expect(card.accentColor).toBe(P.twBlue600);
    expect(card.statusText).toBe(t('farmer.crops.status.harvested'));
  });

  it('owner 2026-12-14: no seed variety leaves the variety empty (never the crop name), and an empty area when the plot has none', () => {
    const card = toHarvestedCropData(crop({ seedVariety: null }), plot({ areaAcres: null }));
    expect(card.variety).toBe('');
    expect(card.area).toBe('');
  });

  it('renders the dates in Tamil when the locale is Tamil', () => {
    setLocale('ta');
    const card = toHarvestedCropData(crop(), plot());
    expect(card.datesText).not.toContain('Planted');
    expect(card.datesText).toContain('2026');
  });
});

describe('summary bar helpers', () => {
  it('counts the crops, sums the recorded yield and picks the most recent harvest date', () => {
    const cards = [
      toHarvestedCropData(crop({ id: 'a', actualYieldKg: 380, actualHarvestOn: '2026-08-25' }), plot()),
      toHarvestedCropData(crop({ id: 'b', actualYieldKg: 120.5, actualHarvestOn: '2026-09-10' }), plot()),
      toHarvestedCropData(crop({ id: 'c', actualYieldKg: null, actualHarvestOn: null }), plot()),
    ];
    const summary = summarizeHarvestedCrops(cards);
    expect(summary.count).toBe(3);
    expect(summary.totalYieldText).toBe(t('farmer.crops.harvestedCrops.yieldKg', { qty: 500.5 }));
    expect(summary.lastHarvestText).toBe('10 Sep 2026');
  });

  it('does not show float noise when summing decimal yields', () => {
    const cards = [
      toHarvestedCropData(crop({ id: 'a', actualYieldKg: 0.1 }), plot()),
      toHarvestedCropData(crop({ id: 'b', actualYieldKg: 0.2 }), plot()),
    ];
    expect(summarizeHarvestedCrops(cards).totalYieldText).toBe(t('farmer.crops.harvestedCrops.yieldKg', { qty: 0.3 }));
  });

  it('shows "—" for total yield and last harvest when nothing was recorded', () => {
    const cards = [toHarvestedCropData(crop({ actualYieldKg: null, actualHarvestOn: null }), plot())];
    expect(summarizeHarvestedCrops(cards)).toEqual({ count: 1, totalYieldText: '—', lastHarvestText: '—' });
    expect(summarizeHarvestedCrops([])).toEqual({ count: 0, totalYieldText: '—', lastHarvestText: '—' });
  });

  it('orders the list newest harvest first, crops with no harvest date last', () => {
    const cards = [
      toHarvestedCropData(crop({ id: 'old', actualHarvestOn: '2026-03-01' }), plot()),
      toHarvestedCropData(crop({ id: 'none', actualHarvestOn: null }), plot()),
      toHarvestedCropData(crop({ id: 'new', actualHarvestOn: '2026-09-10' }), plot()),
      toHarvestedCropData(crop({ id: 'mid', actualHarvestOn: '2026-08-25' }), plot()),
    ];
    expect(sortHarvestedNewestFirst(cards).map((c) => c.id)).toEqual(['new', 'mid', 'old', 'none']);
    // Pure: the input array is not reordered.
    expect(cards.map((c) => c.id)).toEqual(['old', 'none', 'new', 'mid']);
  });
});

describe('listAllHarvestedFarmCrops()', () => {
  it('asks every plot for status=HARVESTED only, walks each cursor to the end, and shows a crop once', async () => {
    const urls: string[] = [];
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/diary/plots')) {
        return jsonResponse({ items: [plot({ id: 'p1', name: 'Zone A' }), plot({ id: 'p2', name: 'Zone B' })] });
      }
      if (url.includes('/plots/p1/crops')) {
        if (!url.includes('cursor=')) {
          return jsonResponse({ items: [crop({ id: 'h1', plotId: 'p1' })], page: { nextCursor: 'next-1', hasMore: true } });
        }
        return jsonResponse({
          items: [crop({ id: 'h2', plotId: 'p1', cropName: 'Beetroot' }), crop({ id: 'h1', plotId: 'p1' })],
          page: { nextCursor: null, hasMore: false },
        });
      }
      if (url.includes('/plots/p2/crops')) {
        return jsonResponse({ items: [crop({ id: 'h3', plotId: 'p2' })], page: { nextCursor: null, hasMore: false } });
      }
      return jsonResponse(emptyPage);
    }) as typeof fetch;

    const result = await listAllHarvestedFarmCrops();

    const cropUrls = urls.filter((u) => u.includes('/crops'));
    expect(cropUrls.length).toBe(3); // 2 plots + 1 extra page
    expect(cropUrls.every((u) => u.includes('status=HARVESTED'))).toBe(true);
    expect(cropUrls.some((u) => /status=(GROWING|PLANNED|FAILED)/.test(u))).toBe(false);
    expect(cropUrls.some((u) => u.includes('cursor=next-1'))).toBe(true);
    expect(result.items.map((e) => e.crop.id).sort()).toEqual(['h1', 'h2', 'h3']);
    expect(result.items.find((e) => e.crop.id === 'h3')?.plot.name).toBe('Zone B');
    expect(result.plots.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(result.complete).toBe(true);
  });

  it('a farmer with no plots gets an empty list without querying crops', async () => {
    const urls: string[] = [];
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return jsonResponse({ items: [] });
    }) as typeof fetch;

    const result = await listAllHarvestedFarmCrops();
    expect(result.items).toEqual([]);
    expect(urls.filter((u) => u.includes('/crops'))).toEqual([]);
  });

  it('a failed request rejects (the screen shows its retryable error state)', async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/diary/plots')) return jsonResponse({ items: [plot({ id: 'p1' })] });
      return jsonResponse({ type: 'about:blank', title: 'Server error', status: 500, code: 'INTERNAL' }, 500);
    }) as typeof fetch;

    await expect(listAllHarvestedFarmCrops()).rejects.toBeTruthy();
  });
});

const NEW_KEYS = [
  'farmer.crops.harvestedCrops.title',
  'farmer.crops.harvestedCrops.countSubtitle',
  'farmer.crops.harvestedCrops.backA11y',
  'farmer.crops.harvestedCrops.summaryHarvested',
  'farmer.crops.harvestedCrops.summaryTotalYield',
  'farmer.crops.harvestedCrops.summaryLastHarvest',
  'farmer.crops.harvestedCrops.yieldKg',
  'farmer.crops.harvestedCrops.plantedToHarvested',
  'farmer.crops.harvestedCrops.seasonDays',
  'farmer.crops.harvestedCrops.yieldLine',
  'farmer.crops.harvestedCrops.viewDetails',
  'farmer.crops.harvestedCrops.cardA11y',
  'farmer.crops.harvestedCrops.emptyTitle',
  'farmer.crops.activeCrops.harvestedLink',
  'farmer.crops.activeCrops.harvestedLinkNoCount',
  'farmer.crops.activeCrops.harvestedLinkA11y',
] as const;

describe('i18n: every new Harvested Crops key exists in en AND ta', () => {
  const enMap = en as Record<string, string>;
  const taMap = ta as Record<string, string>;

  it.each(NEW_KEYS)('%s is non-empty in en and ta, and translated (not English copied into ta)', (key) => {
    expect(enMap[key]?.trim()).toBeTruthy();
    expect(taMap[key]?.trim()).toBeTruthy();
    expect(taMap[key]).not.toBe(enMap[key]);
  });

  it.each(NEW_KEYS)('%s uses the same {{placeholders}} in en and ta', (key) => {
    const vars = (s: string | undefined) => (s?.match(/\{\{\w+\}\}/g) ?? []).sort();
    expect(vars(taMap[key])).toEqual(vars(enMap[key]));
  });

  it('every farmer.crops.harvestedCrops.* key in either catalogue is in the list above (no orphan, no gap)', () => {
    const prefix = 'farmer.crops.harvestedCrops.';
    const listed = NEW_KEYS.filter((k) => k.startsWith(prefix)).sort();
    expect(Object.keys(enMap).filter((k) => k.startsWith(prefix)).sort()).toEqual(listed);
    expect(Object.keys(taMap).filter((k) => k.startsWith(prefix)).sort()).toEqual(listed);
  });
});

describe('source guard: HarvestedCropsScreen', () => {
  const file = path.resolve(__dirname, '../screens/dashboard/HarvestedCropsScreen.tsx');

  it('exists and contains no hex colour literal', () => {
    const src = fs.readFileSync(file, 'utf8');
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('has no inline English text in JSX (every string is an i18n key)', () => {
    const src = fs.readFileSync(file, 'utf8');
    // A JSX text child that starts with a letter: `>Some words<` or `>Planted {x}`
    // (an arrow `=> f({` is not JSX text, hence the lookbehind).
    expect(src).not.toMatch(/(?<!=)>\s*[A-Za-z][^<>{}=;()]*[<{]/);
    // No hard-coded accessibility label either.
    expect(src).not.toMatch(/accessibilityLabel="/);
  });
});
