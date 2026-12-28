/**
 * Produce & Crop: calendar grid, dates, titles, counts and list search. Run with `npm run test:unit`.
 * Ported from the Super Admin mobile produceLogic.ts / produceParts.tsx (origin/Dev).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  countText,
  cropCategoryOptions,
  cropKpis,
  dayMarks,
  dayParam,
  daysInMonth,
  diaryKpis,
  diaryRows,
  diarySubKeyFrom,
  eventKpis,
  formatActivityFieldLabel,
  formatActivityFieldValue,
  formatEventDuration,
  formatProduceDate,
  longMonthName,
  matchesSearch,
  monthCells,
  monthParam,
  produceErrorText,
  produceEventTitle,
  recentlyAddedCount,
  shiftMonth,
  taxonomyKeyFrom,
  todayInIndia,
  yearMonthOf,
} from '../src/app/features/produce/produce.logic';
import type { CropMasterDto, PlatformEventDto, ProduceCalendarEventDto } from '../src/app/features/produce/produce.types';

const crop = (over: Partial<CropMasterDto>): CropMasterDto => ({
  id: 'c1', slug: 'carrot', name: 'Carrot', nameTa: null, categoryId: 'k1', botanicalName: null, defaultUnit: 'KG',
  seasonMonths: null, shelfLifeDays: null, iconKey: null, isActive: true, ...over,
});

describe('calendar month math', () => {
  it('writes month and day params with padding', () => {
    assert.equal(monthParam({ year: 2026, month: 3 }), '2026-03');
    assert.equal(dayParam({ year: 2026, month: 3 }, 7), '2026-03-07');
  });
  it('steps across year ends both ways', () => {
    assert.deepEqual(shiftMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 });
    assert.deepEqual(shiftMonth({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 });
  });
  it('knows leap February', () => {
    assert.equal(daysInMonth({ year: 2028, month: 2 }), 29);
    assert.equal(daysInMonth({ year: 2026, month: 2 }), 28);
  });
  it('lays the month out Monday first with full weeks', () => {
    const cells = monthCells({ year: 2026, month: 12 }); // 1 Dec 2026 is a Tuesday
    assert.equal(cells[0], null);
    assert.equal(cells[1], 1);
    assert.equal(cells.length % 7, 0);
    assert.equal(cells.filter((c) => c !== null).length, 31);
    assert.equal(monthCells({ year: 2026, month: 2 })[6], 1); // a Sunday: six leading blanks
  });
  it('reads a year and month from an ISO date', () => {
    assert.deepEqual(yearMonthOf('2026-12-27'), { year: 2026, month: 12 });
  });
  it('takes today from India time, not UTC', () => {
    assert.equal(todayInIndia(new Date('2026-12-26T19:00:00Z')), '2026-12-27');
  });
  it('BR-142: marks a day from recorded counts only and survives a missing activity count', () => {
    const cal = { month: '2026-12', days: [{ date: '2026-12-05', planting: 1, growthStage: 0, harvest: 2 }] };
    assert.deepEqual(dayMarks(cal, '2026-12-05'), { planting: true, growthStage: false, harvest: true, activity: false });
    assert.deepEqual(dayMarks(undefined, '2026-12-05'), { planting: false, growthStage: false, harvest: false, activity: false });
  });
  it('formats dates like mobile', () => {
    assert.equal(formatProduceDate('2026-10-01T10:00:00Z'), '1 Oct 2026');
    assert.equal(formatProduceDate(null), '—');
    assert.equal(formatProduceDate('soon'), '—');
    assert.equal(longMonthName(12), 'December');
  });
});

describe('calendar event cards', () => {
  const base: ProduceCalendarEventDto = {
    eventType: 'PLANTING', date: '2026-12-05', stage: null,
    record: { id: 'r1', crop: null, farmer: { id: 'f1', name: 'Asha' }, zone: null, plot: null }, activity: null,
  };
  it('titles by type, by sub-activity, and neutrally for an unknown type', () => {
    assert.equal(produceEventTitle(base), 'Planting');
    assert.equal(produceEventTitle({ ...base, eventType: 'GROWTH_STAGE' }), 'Crop development');
    assert.equal(
      produceEventTitle({
        ...base, eventType: 'ACTIVITY',
        activity: { id: 'a', categoryKey: 'k', categoryName: 'Feeding', categoryNameTa: null, subActivityKey: 'k.s', subActivityName: 'Fodder', subActivityNameTa: null },
      }),
      'Fodder',
    );
    assert.equal(produceEventTitle({ ...base, eventType: 'ACTIVITY' }), 'Farm activity');
    assert.equal(produceEventTitle({ ...base, eventType: 'MOON' as never }), 'Event');
  });
  it('formats durations and free activity fields', () => {
    assert.equal(formatEventDuration(45), '45m');
    assert.equal(formatEventDuration(60), '1h');
    assert.equal(formatEventDuration(95), '1h 35m');
    assert.equal(formatEventDuration(0), '');
    assert.equal(formatActivityFieldLabel('waterSource_type'), 'Water Source type');
    assert.equal(formatActivityFieldValue([' a ', 2, true, null]), 'a, 2, Yes');
    assert.equal(formatActivityFieldValue({}), null);
  });
});

describe('counts', () => {
  it('counts crops', () => {
    assert.deepEqual(cropKpis([crop({}), crop({ id: 'c2', isActive: false })]), { total: 2, active: 1, inactive: 1 });
    assert.equal(countText(undefined), '—');
    assert.equal(countText(0), '0');
  });
  it('counts crops added in the 7-day India window, boundary included', () => {
    const at = (createdAt?: string) => ({ createdAt });
    assert.equal(recentlyAddedCount([at('2026-12-20T18:30:00Z'), at('2026-12-20T18:29:59Z'), at(), at('bad')], '2026-12-27'), 1);
  });
  it('counts diary categories, dash before load', () => {
    assert.equal(diaryKpis(undefined), undefined);
    assert.deepEqual(diaryKpis([{ key: 'a', name: 'A', isActive: true, subActivities: [{ key: 'a.b' }] }, { key: 'b', name: 'B', isActive: false }]), {
      total: 2, active: 1, subActivities: 1, retired: 1,
    });
  });
  it('counts events only when every event is loaded', () => {
    const ev = (over: Partial<PlatformEventDto>): PlatformEventDto => ({
      id: 'e', title: 'T', description: null, eventType: 'OTHER', eventDate: '2026-12-27', startTime: null, endTime: null,
      locationName: null, targetAudience: 'ALL', isPublished: true, createdAt: '2026-12-01T00:00:00Z', updatedAt: null, ...over,
    });
    assert.deepEqual(eventKpis({ items: [ev({}), ev({ eventDate: '2026-12-26', isPublished: false })], total: 2, page: 1, limit: 100 }, '2026-12-27'), {
      total: 2, upcoming: 1, published: 1, draft: 1,
    });
    assert.deepEqual(eventKpis({ items: [ev({})], total: 101, page: 1, limit: 100 }, '2026-12-27'), { total: 101, upcoming: null, published: null, draft: null });
  });
});

describe('search and taxonomy', () => {
  it('matches any field, trimmed and case-insensitively; blank matches all', () => {
    assert.equal(matchesSearch('  CAR ', 'Carrot', null), true);
    assert.equal(matchesSearch('', undefined), true);
    assert.equal(matchesSearch('x', 'Carrot'), false);
  });
  it('keeps every category, with the design label only for the seeded slugs', () => {
    assert.deepEqual(cropCategoryOptions([{ id: '1', name: 'Vegetables', slug: 'vegetables' }, { id: '2', name: 'Grains', slug: 'grains' }]), [
      { id: '1', label: 'Vegetable' }, { id: '2', label: 'Grains' },
    ]);
    assert.deepEqual(cropCategoryOptions(undefined), []);
  });
  it('searches diary categories by name, key or sub-activity and skips keyless rows', () => {
    const cats = [
      { key: 'soil', name: 'Soil', isActive: true, subActivities: [{ key: 'soil.plough', name: 'Ploughing', isActive: true }] },
      { key: '', name: 'Broken' },
    ];
    assert.equal(diaryRows(cats, '').length, 1);
    assert.equal(diaryRows(cats, 'plough').length, 1);
    assert.equal(diaryRows(cats, 'water').length, 0);
  });
  it('BR-45: derives sub-activity keys within 80 characters', () => {
    assert.equal(taxonomyKeyFrom('  Deep Ploughing! '), 'deep_ploughing');
    assert.equal(diarySubKeyFrom('soil', 'Deep Ploughing', 1), 'soil.deep_ploughing');
    assert.equal(diarySubKeyFrom('soil', 'உழவு', 4), 'soil.4');
    assert.equal(diarySubKeyFrom('soil', 'x'.repeat(200), 1).length, 80);
  });
});

describe('error wording', () => {
  const api = (code: string, meta?: Record<string, unknown>) => ({ problem: { code, status: 409, meta } });
  it('goes reason, then code, then network, then generic', () => {
    assert.equal(produceErrorText(api('CONFLICT', { reason: 'PRICE_NOT_SET' })), 'This product has no price set, so it cannot be sold.');
    assert.equal(produceErrorText(api('CONFLICT', { reason: 'nope' })), 'This was changed by someone else. Refresh and try again.');
    assert.equal(produceErrorText({ status: 0 }), 'No connection. Check your internet and try again.');
    assert.equal(produceErrorText(new Error('x')), 'Something went wrong. Please try again.');
  });
});
