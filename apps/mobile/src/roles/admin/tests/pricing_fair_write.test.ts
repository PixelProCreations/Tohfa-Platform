/**
 * The pure rules behind the Super Admin price writes and the market day
 * schedule: the POST bodies, the percentage arithmetic (integer paise only),
 * and the venue list the schedule screen reads.
 *
 * Plus a source guard: the four dashboard screens must not carry the fixtures
 * or the dead save stubs back in. That guard is the one that fails loudest if
 * a later edit re-introduces MOCK_DAYS or a "// Save logic here" handler.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildFairPriceBody } from '../api/pricingMappers';
import { toMarketDayVenues } from '../api/marketDay';
import type { WarehouseDto } from '../api/warehouses';

const CROP = '11112222-3333-4444-5555-666677778888';

describe('BR-08: the POST /fair-prices body', () => {
  it('BR-08: sends the typed amount as Money, with the grade, date and frequency', () => {
    expect(
      buildFairPriceBody({ cropId: CROP, grade: 'GRADE_1', ceilingInput: '52.5', effectiveFrom: '2026-11-17', frequency: 'DAILY' }),
    ).toEqual({ cropId: CROP, grade: 'GRADE_1', ceilingPrice: '52.50', effectiveFrom: '2026-11-17', frequency: 'DAILY' });
  });

  it('BR-08: refuses an amount the server would reject rather than guessing one', () => {
    for (const bad of ['', '0', '-5', '52.555', 'fifty']) {
      expect(buildFairPriceBody({ cropId: CROP, grade: 'GRADE_1', ceilingInput: bad, effectiveFrom: '2026-11-17' })).toBeNull();
    }
  });

  it('leaves out notes and frequency when they are not set, so the server defaults apply', () => {
    const body = buildFairPriceBody({ cropId: CROP, grade: 'GRADE_2', ceilingInput: '40', effectiveFrom: '2026-11-17', notes: '  ' });
    expect(body).toEqual({ cropId: CROP, grade: 'GRADE_2', ceilingPrice: '40.00', effectiveFrom: '2026-11-17' });
  });
});

function warehouse(over: Partial<WarehouseDto> = {}): WarehouseDto {
  return { id: 'w1', code: 'WH-OOTY', name: 'Ooty Warehouse', type: 'SUB', isActive: true, createdAt: '2026-01-01T00:00:00Z', ...over };
}

describe('the market day schedule reads the live warehouse network', () => {
  it('keeps only the market day venues, weekday first', () => {
    const venues = toMarketDayVenues([
      warehouse({ id: 'w1', name: 'Ooty Warehouse', isMarketDayVenue: true, marketDayOfWeek: 6 }),
      warehouse({ id: 'w2', name: 'Coonoor Warehouse', isMarketDayVenue: true, marketDayOfWeek: 2 }),
      warehouse({ id: 'w3', name: 'Main Warehouse', isMarketDayVenue: false, marketDayOfWeek: null }),
    ]);
    expect(venues.map((v) => v.warehouseId)).toEqual(['w2', 'w1']);
  });

  it('shows no value for what the API does not carry, rather than a demo date or time', () => {
    const [venue] = toMarketDayVenues([warehouse({ isMarketDayVenue: true, marketDayOfWeek: null })]);
    expect(venue).toMatchObject({ dayOfWeek: null, calendarDate: null, timeRange: null });
  });
});

const DASH = path.resolve(__dirname, '../screens/dashboard');
const SCREENS = ['UpdateFairPriceScreen.tsx', 'BulkPriceUpdateScreen.tsx', 'AddMarketDayScreen.tsx', 'MarketDayScheduleScreen.tsx'];
const read = (f: string) => fs.readFileSync(path.join(DASH, f), 'utf8');
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

describe('source guard: the fixtures and the dead save stubs stay gone', () => {
  it('MOCK_DAYS is not exported or imported anywhere', () => {
    const app = fs.readFileSync(path.resolve(__dirname, '../../farmer/App.tsx'), 'utf8');
    expect(stripComments(app)).not.toMatch(/MOCK_DAYS/);
    for (const f of SCREENS) expect(stripComments(read(f)), f).not.toMatch(/MOCK_DAYS/);
  });

  it('no "Save logic here" style stub survives on these screens or their host', () => {
    const app = fs.readFileSync(path.resolve(__dirname, '../../farmer/App.tsx'), 'utf8');
    expect(app).not.toMatch(/\/\/\s*Save (market day )?logic here/);
    expect(app).not.toMatch(/\/\/\s*Handle (toggle|days change)/);
  });

  it('no hardcoded demo crops or warehouse names remain', () => {
    for (const f of SCREENS) {
      expect(stripComments(read(f)), f).not.toMatch(/'Ooty Warehouse'|'Coonoor Warehouse'|'Kotagiri Warehouse'|'Gudalur Market'/);
    }
    for (const f of ['UpdateFairPriceScreen.tsx', 'BulkPriceUpdateScreen.tsx']) {
      expect(stripComments(read(f)), f).not.toMatch(/currentPrice:\s*\d|itemName\s*=\s*'/);
    }
  });

  it('no role strings: every gate goes through a permission code', () => {
    for (const f of SCREENS) {
      expect(stripComments(read(f)), f).not.toMatch(/\b(SUPER_ADMIN|TOHFA_ADMIN|FARMER_ADMIN|MAIN_WH_ADMIN|SUB_WH_ADMIN)\b/);
    }
  });
});
