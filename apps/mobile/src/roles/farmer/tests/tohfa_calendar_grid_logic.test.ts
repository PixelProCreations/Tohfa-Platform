/**
 * BR-292 (owner request 2026-12-10, "we need calendar view"): the pure logic of
 * the TOHFA Calendar month grid. The 6 x 7 day cells (Sunday first, with the
 * neighbouring months' leading / trailing days), month lengths incl. leap
 * years, and the farmer's harvests + TOHFA events keyed by day.
 */
import { describe, it, expect } from 'vitest';
import {
  CALENDAR_WEEK_STARTS_ON,
  buildMonthGrid,
  dayItemsOf,
  daysInMonth,
  itemsByDay,
  weekdayOfIso,
} from '../screens/dashboard/tohfaCalendarGrid';
import { addDaysIso, type OwnHarvestRow, type OwnPlanting, type PlatformEventRow } from '../screens/dashboard/tohfaCalendarLogic';

const flat = <T>(rows: T[][]): T[] => rows.flat();

function harvest(id: string, date: string, estimated = false): OwnHarvestRow {
  const planting: OwnPlanting = {
    farmCropId: id,
    cropMasterId: `crop-${id}`,
    cropName: id,
    cropNameTa: null,
    categorySlug: null,
    categoryName: null,
    plotName: 'Zone A',
    status: 'GROWING',
    plantedOn: null,
    expectedHarvestOn: date,
    actualHarvestOn: null,
    cropImageUrl: null,
  };
  return { planting, date, estimated };
}

function event(id: string, date: string, startTime: string | null = null): PlatformEventRow {
  return { id, title: id, description: null, date, eventType: 'WORKSHOP', startTime, endTime: null, locationName: null };
}

describe('BR-292a: the 6 x 7 month grid', () => {
  it('BR-292a: weeks start on Sunday, as the farm diary calendar does', () => {
    expect(CALENDAR_WEEK_STARTS_ON).toBe(0);
    expect(weekdayOfIso('2026-12-10')).toBe(4); // Thursday
    expect(weekdayOfIso('2026-11-29')).toBe(0); // Sunday
  });

  it('BR-292a: December 2026 is 42 cells from Sun 29 Nov 2026 to Sat 9 Jan 2027', () => {
    const rows = buildMonthGrid({ year: 2026, month: 12 });
    expect(rows).toHaveLength(6);
    for (const row of rows) expect(row).toHaveLength(7);
    const cells = flat(rows);
    expect(cells).toHaveLength(42);
    expect(cells[0]).toEqual({ iso: '2026-11-29', day: 29, weekday: 0, inMonth: false });
    expect(cells[1]).toEqual({ iso: '2026-11-30', day: 30, weekday: 1, inMonth: false });
    expect(cells[2]).toEqual({ iso: '2026-12-01', day: 1, weekday: 2, inMonth: true });
    expect(cells[32]).toEqual({ iso: '2026-12-31', day: 31, weekday: 4, inMonth: true });
    expect(cells[33]).toEqual({ iso: '2027-01-01', day: 1, weekday: 5, inMonth: false });
    expect(cells[41]).toEqual({ iso: '2027-01-09', day: 9, weekday: 6, inMonth: false });
    expect(cells.filter((c) => c.inMonth)).toHaveLength(31);
  });

  it('BR-292a: every row is seven consecutive days, Sunday to Saturday', () => {
    const cells = flat(buildMonthGrid({ year: 2026, month: 12 }));
    expect(cells).toHaveLength(42);
    for (let i = 1; i < cells.length; i += 1) expect(cells[i]!.iso).toBe(addDaysIso(cells[i - 1]!.iso, 1));
    for (const row of buildMonthGrid({ year: 2026, month: 12 })) {
      expect(row.map((c) => c.weekday)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    }
  });

  it('BR-292a: a month that starts on Sunday has no leading day (February 2026)', () => {
    const cells = flat(buildMonthGrid({ year: 2026, month: 2 }));
    expect(cells[0]).toEqual({ iso: '2026-02-01', day: 1, weekday: 0, inMonth: true });
    expect(cells.filter((c) => c.inMonth)).toHaveLength(28);
    // 28 days + 14 trailing March days.
    expect(cells[28]).toEqual({ iso: '2026-03-01', day: 1, weekday: 0, inMonth: false });
    expect(cells[41]!.iso).toBe('2026-03-14');
  });

  it('BR-292a: a Monday-first grid is available for a future owner decision', () => {
    const cells = flat(buildMonthGrid({ year: 2026, month: 12 }, 1));
    expect(cells[0]).toEqual({ iso: '2026-11-30', day: 30, weekday: 1, inMonth: false });
    expect(cells[1]!.iso).toBe('2026-12-01');
    expect(cells).toHaveLength(42);
  });
});

describe('BR-292b: month lengths and year wrap', () => {
  it('BR-292b: 31, 30 and 28 day months', () => {
    expect(daysInMonth({ year: 2026, month: 1 })).toBe(31);
    expect(daysInMonth({ year: 2026, month: 4 })).toBe(30);
    expect(daysInMonth({ year: 2026, month: 12 })).toBe(31);
    expect(daysInMonth({ year: 2027, month: 2 })).toBe(28);
  });

  it('BR-292b: leap years (2028 and 2000 have 29 February; 2100 does not)', () => {
    expect(daysInMonth({ year: 2028, month: 2 })).toBe(29);
    expect(daysInMonth({ year: 2000, month: 2 })).toBe(29);
    expect(daysInMonth({ year: 2100, month: 2 })).toBe(28);
  });

  it('BR-292b: February 2028 (leap) is 42 cells with 29 days, from Sun 30 Jan to Sat 11 Mar', () => {
    const cells = flat(buildMonthGrid({ year: 2028, month: 2 }));
    expect(cells).toHaveLength(42);
    const inMonth = cells.filter((c) => c.inMonth);
    expect(inMonth).toHaveLength(29);
    expect(inMonth.at(-1)!.iso).toBe('2028-02-29');
    expect(cells[0]!.iso).toBe('2028-01-30');
    expect(cells[2]!.iso).toBe('2028-02-01');
    expect(cells[41]!.iso).toBe('2028-03-11');
  });

  it('BR-292b: January 2027 leads with the last days of December 2026', () => {
    const cells = flat(buildMonthGrid({ year: 2027, month: 1 }));
    // 1 Jan 2027 is a Friday: five leading days, 27-31 Dec 2026.
    expect(cells.slice(0, 5).map((c) => c.iso)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']);
    expect(cells.slice(0, 5).every((c) => !c.inMonth)).toBe(true);
    expect(cells[5]).toEqual({ iso: '2027-01-01', day: 1, weekday: 5, inMonth: true });
  });
});

describe('BR-292c: items by day', () => {
  it('BR-292c: harvests and events are keyed by their own date, with a count', () => {
    const map = itemsByDay({
      ym: { year: 2026, month: 12 },
      harvests: [harvest('tea', '2026-12-14'), harvest('beans', '2026-12-29'), harvest('radish', '2026-12-29', true)],
      events: [event('market', '2026-12-29', '08:00'), event('workshop', '2026-12-05')],
    });
    expect([...map.keys()].sort()).toEqual(['2026-12-05', '2026-12-14', '2026-12-29']);
    const d29 = dayItemsOf(map, '2026-12-29');
    expect(d29.harvests.map((h) => h.planting.farmCropId)).toEqual(['beans', 'radish']);
    expect(d29.harvests[1]!.estimated).toBe(true);
    expect(d29.events.map((e) => e.id)).toEqual(['market']);
    expect(d29.count).toBe(3);
    expect(dayItemsOf(map, '2026-12-14').count).toBe(1);
    expect(dayItemsOf(map, '2026-12-05').harvests).toEqual([]);
  });

  it('BR-292c: a day with nothing is an empty entry, never undefined', () => {
    const map = itemsByDay({ ym: { year: 2026, month: 12 }, harvests: [], events: [] });
    expect(map.size).toBe(0);
    expect(dayItemsOf(map, '2026-12-10')).toEqual({ harvests: [], events: [], count: 0 });
  });

  it('BR-292c: only days inside the chosen month are kept', () => {
    const map = itemsByDay({
      ym: { year: 2026, month: 10 },
      harvests: [harvest('beans', '2026-12-29')],
      events: [event('late', '2026-11-02'), event('workshop', '2026-10-25'), event('early', '2026-09-30')],
    });
    expect([...map.keys()]).toEqual(['2026-10-25']);
  });

  it('BR-292c: events on one day keep their date-then-time order', () => {
    const map = itemsByDay({
      ym: { year: 2026, month: 10 },
      harvests: [],
      events: [event('a', '2026-10-28', '08:00'), event('b', '2026-10-28', '14:00')],
    });
    expect(dayItemsOf(map, '2026-10-28').events.map((e) => e.id)).toEqual(['a', 'b']);
  });
});
