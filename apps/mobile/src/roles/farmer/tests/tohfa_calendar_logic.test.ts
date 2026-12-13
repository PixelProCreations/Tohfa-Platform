/**
 * BR-290 (brief 19, M1): the TOHFA Calendar's crop-by-crop maths, computed on
 * the phone from the crop master and the farmer's own plantings. Pure logic,
 * no React. The expected lists for December and June 2026 are the owner's test
 * plan values for the dev crop table (tohfaCalendarFixtures.ts).
 *
 * BR-291a/b (M4): which calendar items are platform events, and the month
 * bounds sent as `from` / `to`.
 */
import { describe, it, expect } from 'vitest';
import {
  TOHFA_CALENDAR_DEFAULTS,
  buildMonthView,
  canShiftYearMonth,
  cropSeason,
  isInYearMonth,
  monthBounds,
  monthOffsetForDays,
  monthRuns,
  normaliseMonths,
  ownHarvestDate,
  ownPlantingsForCrop,
  parseDurationDays,
  platformEventsOf,
  shiftYearMonth,
  toCalendarCrop,
  yearMonthOfIso,
  type OwnPlanting,
} from '../screens/dashboard/tohfaCalendarLogic';
import { DEV_CROP_MASTER, cropId, devCrop } from './tohfaCalendarFixtures';

const CROPS = DEV_CROP_MASTER.map(toCalendarCrop);
const names = (list: ReadonlyArray<{ name: string }>): string[] => list.map((c) => c.name).sort();

function planting(overrides: Partial<OwnPlanting> = {}): OwnPlanting {
  return {
    farmCropId: 'fc-1',
    cropMasterId: cropId('Beans'),
    cropName: 'Beans',
    cropNameTa: null,
    categorySlug: 'vegetables',
    categoryName: 'Vegetables',
    plotName: 'Zone A',
    status: 'GROWING',
    plantedOn: '2026-10-25',
    expectedHarvestOn: '2026-12-29',
    actualHarvestOn: null,
    cropImageUrl: null,
    ...overrides,
  };
}

describe('BR-290c: days-to-harvest text', () => {
  it.each([
    ['70 days', 70, 70],
    ['1 day', 1, 1],
    [' 110 DAYS ', 110, 110],
    ['110', 110, 110],
    ['90 - 120 days', 90, 120],
    ['90–120 days', 90, 120],
    ['90 to 120 days', 90, 120],
  ])('BR-290c: "%s" reads as %i to %i days', (text, min, max) => {
    expect(parseDurationDays(text)).toEqual({ minDays: min, maxDays: max });
  });

  it.each([[null], [undefined], [''], ['3 months'], ['0 days'], ['120 - 90 days'], ['abc'], ['99999 days'], ['3651 days']])(
    'BR-290c: %j is not set (never guessed)',
    (text) => {
      expect(parseDurationDays(text)).toBeNull();
    },
  );

  it('BR-290c: the upper bound 3650 is accepted', () => {
    expect(parseDurationDays('3650 days')).toEqual({ minDays: 3650, maxDays: 3650 });
  });
});

describe('BR-290d: sowing and harvest months', () => {
  it.each([
    [45, 1],
    [70, 2],
    [75, 2],
    [80, 3],
    [100, 3],
    [110, 4],
    [120, 4],
    [150, 5],
  ])('BR-290d: %i days is %i months after sowing', (days, months) => {
    expect(monthOffsetForDays(days)).toBe(months);
  });

  it('BR-290d: Beans, sown Mar-Jun and Sep-Oct, 70 days, is harvested May-Aug and Nov-Dec', () => {
    const season = cropSeason(devCrop('Beans'));
    expect(season.sowMonths).toEqual([3, 4, 5, 6, 9, 10]);
    expect(season.harvestMonths).toEqual([5, 6, 7, 8, 11, 12]);
    expect(season.perennial).toBe(false);
    expect(season.duration).toEqual({ minDays: 70, maxDays: 70 });
  });

  it('BR-290d: harvest months wrap the year end', () => {
    expect(cropSeason(devCrop('Radish')).harvestMonths).toEqual([1, 2, 3, 4, 11, 12]);
    expect(cropSeason(devCrop('Peas')).harvestMonths).toEqual([1, 2, 3, 4, 5]);
    expect(cropSeason(devCrop('Finger Millet')).harvestMonths).toEqual([1, 2, 12]);
  });

  it('BR-290d: a perennial crop shows its season as harvest only, not shifted; the switch restores the annual rule', () => {
    const orange = cropSeason(devCrop('Orange'));
    expect(orange.sowMonths).toEqual([]);
    expect(orange.harvestMonths).toEqual([1, 2, 11, 12]);
    expect(orange.perennial).toBe(true);
    expect(orange.harvestSeasonOnly).toBe(true);

    const annualRule = cropSeason(devCrop('Orange'), { ...TOHFA_CALENDAR_DEFAULTS, perennialSeasonIsHarvest: false });
    expect(annualRule.sowMonths).toEqual([1, 2, 11, 12]);
    // 225 days -> 7 months later.
    expect(annualRule.harvestMonths).toEqual([6, 7, 8, 9]);
    expect(annualRule.perennial).toBe(true);
    expect(annualRule.harvestSeasonOnly).toBe(false);
  });

  it('BR-290d: a crop missing isPerennial (older server) follows the annual rule', () => {
    const { isPerennial: _dropped, ...coffeeWithout } = devCrop('Coffee');
    const season = cropSeason(coffeeWithout);
    expect(season.perennial).toBe(false);
    expect(season.sowMonths).toEqual([1, 2, 11, 12]);
  });

  it('BR-290d: a crop sown in all 12 months is harvested in all 12', () => {
    const twelve = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    expect(cropSeason(devCrop('Tea')).sowMonths).toEqual(twelve);
    expect(cropSeason(devCrop('Tea')).harvestMonths).toEqual(twelve);
    expect(cropSeason(devCrop('Banana')).harvestMonths).toEqual(twelve);
  });

  it('BR-290d: a range of 90-120 days sown in January is harvested in April and May', () => {
    expect(cropSeason({ seasonMonths: [1], durationDays: '90 - 120 days' }).harvestMonths).toEqual([4, 5]);
  });

  it('BR-290d: an annual crop with no readable duration has no harvest months', () => {
    expect(cropSeason({ seasonMonths: [1, 2], durationDays: null }).harvestMonths).toEqual([]);
    expect(cropSeason({ seasonMonths: [1, 2], durationDays: '3 months' }).harvestMonths).toEqual([]);
  });

  it('BR-290d: bad months (0, 13, 2.5, duplicates) are dropped', () => {
    expect(normaliseMonths([0, 13, 2.5, 4, 4, 1, -1])).toEqual([1, 4]);
    expect(normaliseMonths(null)).toEqual([]);
    expect(normaliseMonths(undefined)).toEqual([]);
  });
});

describe('BR-290e: the farmer\'s own harvest dates', () => {
  const beans70 = { minDays: 70, maxDays: 70 };

  it('BR-290e: a GROWING crop due 2026-12-29 is in December 2026, not January 2027', () => {
    const date = ownHarvestDate(planting(), beans70);
    expect(date).toEqual({ date: '2026-12-29', estimated: false });
    expect(isInYearMonth(date!.date, { year: 2026, month: 12 })).toBe(true);
    expect(isInYearMonth(date!.date, { year: 2027, month: 1 })).toBe(false);
  });

  it('BR-290e: with no expected date, planted 2026-10-25 + 70 days is an estimated 2027-01-03', () => {
    expect(ownHarvestDate(planting({ expectedHarvestOn: null }), beans70)).toEqual({ date: '2027-01-03', estimated: true });
  });

  it('BR-290e: a range estimates from its shortest duration', () => {
    expect(ownHarvestDate(planting({ expectedHarvestOn: null, plantedOn: '2026-01-01' }), { minDays: 90, maxDays: 120 })).toEqual({
      date: '2026-04-01',
      estimated: true,
    });
  });

  it('BR-290e: a HARVESTED crop uses actualHarvestOn, else expectedHarvestOn', () => {
    expect(ownHarvestDate(planting({ status: 'HARVESTED', actualHarvestOn: '2026-12-03' }), beans70)).toEqual({
      date: '2026-12-03',
      estimated: false,
    });
    expect(ownHarvestDate(planting({ status: 'HARVESTED', actualHarvestOn: null }), beans70)).toEqual({
      date: '2026-12-29',
      estimated: false,
    });
  });

  it('BR-290e: a FAILED crop is never shown', () => {
    expect(ownHarvestDate(planting({ status: 'FAILED' }), beans70)).toBeNull();
    const view = buildMonthView({ crops: CROPS, plantings: [planting({ status: 'FAILED' })], ym: { year: 2026, month: 12 }, today: '2026-12-10', category: null });
    expect(view.yourHarvests).toEqual([]);
    expect(ownPlantingsForCrop([planting({ status: 'FAILED' })], cropId('Beans'), '2026-12-10', beans70)).toEqual([]);
  });

  it('BR-290e: no dates at all means no harvest date yet (null), never a guess', () => {
    expect(ownHarvestDate(planting({ plantedOn: null, expectedHarvestOn: null }), beans70)).toBeNull();
    expect(ownHarvestDate(planting({ expectedHarvestOn: null }), null)).toBeNull();
  });

  it('BR-290e: a harvested planting older than the 365-day lookback is dropped', () => {
    const old = planting({ farmCropId: 'old', status: 'HARVESTED', actualHarvestOn: '2025-12-09' });
    const recent = planting({ farmCropId: 'recent', status: 'HARVESTED', actualHarvestOn: '2025-12-10' });
    expect(TOHFA_CALENDAR_DEFAULTS.harvestedLookbackDays).toBe(365);
    const dec2025 = buildMonthView({ crops: CROPS, plantings: [old, recent], ym: { year: 2025, month: 12 }, today: '2026-12-10', category: null });
    expect(dec2025.yourHarvests.map((r) => r.planting.farmCropId)).toEqual(['recent']);
    expect(ownPlantingsForCrop([old, recent], cropId('Beans'), '2026-12-10', beans70).map((r) => r.planting.farmCropId)).toEqual(['recent']);
  });

  it('BR-290e: the month view lists own harvests of the month by date, with the estimate flag', () => {
    const tea = planting({ farmCropId: 'tea', cropMasterId: cropId('Tea'), cropName: 'Tea', categorySlug: 'dry-goods', expectedHarvestOn: '2026-12-14', plantedOn: '2026-10-15' });
    const beans = planting({ farmCropId: 'beans' });
    const estimated = planting({ farmCropId: 'est', cropMasterId: cropId('Radish'), cropName: 'Radish', expectedHarvestOn: null, plantedOn: '2026-11-01' });
    const view = buildMonthView({ crops: CROPS, plantings: [beans, tea, estimated], ym: { year: 2026, month: 12 }, today: '2026-12-10', category: null });
    // Radish 45 d from 1 Nov = 16 Dec, estimated.
    expect(view.yourHarvests.map((r) => [r.planting.farmCropId, r.date, r.estimated])).toEqual([
      ['tea', '2026-12-14', false],
      ['est', '2026-12-16', true],
      ['beans', '2026-12-29', false],
    ]);
  });

  it('BR-290e: the detail lists a crop\'s plantings newest first, harvested ones within the lookback', () => {
    const rows = ownPlantingsForCrop(
      [
        planting({ farmCropId: 'a', plantedOn: '2026-03-01', status: 'HARVESTED', actualHarvestOn: '2026-05-10' }),
        planting({ farmCropId: 'b', plantedOn: '2026-10-25' }),
        planting({ farmCropId: 'c', plantedOn: null, expectedHarvestOn: null, status: 'PLANNED' }),
        planting({ farmCropId: 'other', cropMasterId: cropId('Tea') }),
      ],
      cropId('Beans'),
      '2026-12-10',
      { minDays: 70, maxDays: 70 },
    );
    expect(rows.map((r) => [r.planting.farmCropId, r.harvest])).toEqual([
      ['b', { date: '2026-12-29', estimated: false }],
      ['a', { date: '2026-05-10', estimated: false }],
      ['c', null],
    ]);
  });
});

describe('BR-290f: the month view', () => {
  const DEC_SOW = [
    'Banana', 'Beetroot', 'Broccoli', 'Cabbage', 'Carrot', 'Cauliflower', 'Celery', 'Coriander', 'Garlic',
    'Leek', 'Lettuce', 'Peas', 'Potato', 'Radish', 'Spinach', 'Strawberry', 'Tea',
  ];
  const DEC_HARVEST = [
    'Banana', 'Beans', 'Coriander', 'Finger Millet', 'Mint', 'Potato', 'Radish', 'Rajma', 'Spinach', 'Tea',
    'Black Pepper', 'Coffee', 'Orange',
  ];

  it('BR-290f: December 2026 has the owner\'s 17 crops to sow and 13 in harvest season', () => {
    const view = buildMonthView({ crops: CROPS, plantings: [], ym: { year: 2026, month: 12 }, today: '2026-12-10', category: null });
    expect(names(view.sow)).toEqual([...DEC_SOW].sort());
    expect(view.sow).toHaveLength(17);
    expect(names(view.harvest)).toEqual([...DEC_HARVEST].sort());
    expect(view.harvest).toHaveLength(13);
    expect(view.sow.map((c) => c.name)).not.toContain('Beans');
  });

  it('BR-290f: June 2026 matches the owner\'s lists', () => {
    const view = buildMonthView({ crops: CROPS, plantings: [], ym: { year: 2026, month: 6 }, today: '2026-12-10', category: null });
    expect(names(view.sow)).toEqual(['Banana', 'Beans', 'Mint', 'Potato', 'Tea']);
    expect(names(view.harvest)).toEqual(
      [
        'Banana', 'Beans', 'Beetroot', 'Cabbage', 'Carrot', 'Cauliflower', 'Celery', 'Leek', 'Lettuce', 'Potato',
        'Strawberry', 'Tea', 'Passion Fruit', 'Peach', 'Pear', 'Plum',
      ].sort(),
    );
  });

  it('BR-290f: the category narrows every list, own harvests included', () => {
    const beans = planting({ farmCropId: 'beans' });
    const view = buildMonthView({ crops: CROPS, plantings: [beans], ym: { year: 2026, month: 12 }, today: '2026-12-10', category: 'fruits' });
    expect(names(view.sow)).toEqual(['Banana', 'Strawberry']);
    expect(names(view.harvest)).toEqual(['Banana', 'Orange']);
    expect(view.yourHarvests).toEqual([]);
  });

  it('BR-290f: rows follow the category order, then the crop name', () => {
    const view = buildMonthView({ crops: CROPS, plantings: [], ym: { year: 2026, month: 12 }, today: '2026-12-10', category: null });
    expect(view.harvest.map((c) => c.name)).toEqual([
      'Beans', 'Potato', 'Radish', 'Spinach', // vegetables
      'Banana', 'Orange', // fruits
      'Black Pepper', // spices
      'Coriander', 'Mint', // herbs-greens
      'Finger Millet', 'Rajma', // grains
      'Coffee', 'Tea', // dry-goods
    ]);
  });

  it('BR-290f: a crop with no season months is in neither list', () => {
    const blank = toCalendarCrop({ ...devCrop('Tea'), id: 'blank', name: 'Blank', seasonMonths: null });
    const view = buildMonthView({ crops: [blank], plantings: [], ym: { year: 2026, month: 12 }, today: '2026-12-10', category: null });
    expect(view.sow).toEqual([]);
    expect(view.harvest).toEqual([]);
  });

  it('BR-290f: monthRuns groups contiguous months across the year end', () => {
    expect(monthRuns([11, 12, 1, 2])).toEqual([{ from: 11, to: 2 }]);
    expect(monthRuns([1, 2, 3, 9, 10, 11, 12])).toEqual([{ from: 9, to: 3 }]);
    expect(monthRuns([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])).toEqual([{ from: 1, to: 12 }]);
    expect(monthRuns([3, 4, 5, 6, 9, 10])).toEqual([{ from: 3, to: 6 }, { from: 9, to: 10 }]);
    expect(monthRuns([5])).toEqual([{ from: 5, to: 5 }]);
    expect(monthRuns([])).toEqual([]);
  });

  it('BR-290f: year-month arithmetic wraps the year', () => {
    expect(shiftYearMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftYearMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
    expect(shiftYearMonth({ year: 2026, month: 12 }, -12)).toEqual({ year: 2025, month: 12 });
    expect(shiftYearMonth({ year: 2026, month: 12 }, 25)).toEqual({ year: 2029, month: 1 });
    expect(yearMonthOfIso('2026-12-10')).toEqual({ year: 2026, month: 12 });
  });

  it('BR-290f: the month picker window is 12 months back and 12 ahead of today', () => {
    const today = { year: 2026, month: 12 };
    expect(TOHFA_CALENDAR_DEFAULTS.monthRange).toBe(12);
    expect(canShiftYearMonth({ year: 2026, month: 1 }, -1, today)).toBe(true);
    expect(canShiftYearMonth({ year: 2025, month: 12 }, -1, today)).toBe(false);
    expect(canShiftYearMonth({ year: 2027, month: 11 }, 1, today)).toBe(true);
    expect(canShiftYearMonth({ year: 2027, month: 12 }, 1, today)).toBe(false);
  });
});

describe('BR-291: platform events on the month (M4)', () => {
  it('BR-291b: the month is asked as its first and last day', () => {
    expect(monthBounds({ year: 2026, month: 10 })).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(monthBounds({ year: 2026, month: 11 })).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(monthBounds({ year: 2028, month: 2 })).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthBounds({ year: 2027, month: 2 })).toEqual({ from: '2027-02-01', to: '2027-02-28' });
  });

  it('BR-291a: only PLATFORM_EVENT items are kept, in date then start-time order', () => {
    const events = platformEventsOf([
      { id: 'h', category: 'CROP_HARVEST', title: 'Harvest: Beans', description: null, date: '2026-10-02' },
      { id: 'p2', category: 'PLATFORM_EVENT', title: 'Market day', description: null, date: '2026-10-28', metadata: { eventType: 'MARKET_DAY', startTime: '09:00:00' } },
      { id: 'a', category: 'AUDIT', title: 'Audit', description: null, date: '2026-10-01' },
      { id: 'p3', category: 'PLATFORM_EVENT', title: 'Training', description: null, date: '2026-10-30', metadata: { eventType: 'TRAINING' } },
      { id: 'p1b', category: 'PLATFORM_EVENT', title: 'Workshop pm', description: null, date: '2026-10-25', metadata: { eventType: 'WORKSHOP', startTime: '14:00:00' } },
      { id: 'p1a', category: 'PLATFORM_EVENT', title: 'Workshop am', description: 'Soil', date: '2026-10-25', metadata: { eventType: 'WORKSHOP', startTime: '10:00:00', endTime: '12:30:00', locationName: 'Ooty' } },
    ]);
    expect(events.map((e) => e.id)).toEqual(['p1a', 'p1b', 'p2', 'p3']);
    expect(events[0]).toEqual({
      id: 'p1a',
      title: 'Workshop am',
      description: 'Soil',
      date: '2026-10-25',
      eventType: 'WORKSHOP',
      startTime: '10:00',
      endTime: '12:30',
      locationName: 'Ooty',
    });
    expect(events[3]).toMatchObject({ eventType: 'TRAINING', startTime: null, endTime: null, locationName: null });
  });
});
