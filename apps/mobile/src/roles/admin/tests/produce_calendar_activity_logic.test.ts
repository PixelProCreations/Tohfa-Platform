/**
 * Produce Calendar: farm diary activity (eventType ACTIVITY) on the admin
 * calendar. Pure parts only (mapper, day marks, title and meta line); the
 * rendered screen is pinned in produceCalendar_activity.test.tsx.
 *
 * The client must survive server/app version skew: an older server omits
 * `activity` and the day `activity` count, a newer one may send an eventType
 * this build has never heard of. Neither may crash the screen.
 */
import { describe, expect, it } from 'vitest';
import { toProduceCalendarEvent, type ProduceCalendarDto, type ProduceCalendarEventDto } from '../api/produce';
import { PRODUCE_DASH, dayMarks, produceEventMeta, produceEventTitle } from '../screens/produce/produceLogic';

const RECORD = {
  id: 'fc-1',
  crop: { id: 'c-1', name: 'Carrot' },
  farmer: { id: 'f-1', name: 'Ravi' },
  zone: { id: 'z-1', name: 'Ooty' },
  plot: { id: 'p-1', name: 'Plot A' },
};

const ACTIVITY = {
  id: 'act-1',
  categoryKey: 'land_preparation',
  categoryName: 'Land Preparation',
  categoryNameTa: 'நில தயாரிப்பு',
  subActivityKey: 'ploughing',
  subActivityName: 'Ploughing/Tilling',
  subActivityNameTa: 'உழவு',
};

function activityEvent(activity: unknown = ACTIVITY): ProduceCalendarEventDto {
  return { eventType: 'ACTIVITY', date: '2026-12-07', stage: null, record: RECORD, activity } as ProduceCalendarEventDto;
}

describe('toProduceCalendarEvent (the events mapper)', () => {
  it('keeps the activity object of an ACTIVITY item', () => {
    const mapped = toProduceCalendarEvent(activityEvent());
    expect(mapped.eventType).toBe('ACTIVITY');
    expect(mapped.activity).toEqual(ACTIVITY);
    expect(mapped.record).toEqual(RECORD);
  });

  it('defaults a missing activity (older server) to null and keeps everything else', () => {
    const old = { eventType: 'PLANTING', date: '2026-12-07', stage: null, record: RECORD } as ProduceCalendarEventDto;
    const mapped = toProduceCalendarEvent(old);
    expect(mapped.activity).toBeNull();
    expect(mapped).toMatchObject({ eventType: 'PLANTING', date: '2026-12-07', stage: null, record: RECORD });
  });
});

describe('dayMarks with farm activity', () => {
  const calendar: ProduceCalendarDto = {
    month: '2026-12',
    days: [
      { date: '2026-12-07', planting: 0, growthStage: 0, harvest: 0, activity: 2 },
      { date: '2026-12-08', planting: 1, growthStage: 0, harvest: 0 },
    ],
  };

  it('marks a day with ACTIVITY events as an activity day, and only that', () => {
    expect(dayMarks(calendar, '2026-12-07')).toEqual({ planting: false, growthStage: false, harvest: false, activity: true });
  });

  it('treats a missing activity count (older server) as no activity', () => {
    expect(dayMarks(calendar, '2026-12-08')).toEqual({ planting: true, growthStage: false, harvest: false, activity: false });
    expect(dayMarks(undefined, '2026-12-08').activity).toBe(false);
  });
});

describe('produceEventTitle', () => {
  it('ACTIVITY: the sub-activity name in English', () => {
    expect(produceEventTitle(activityEvent(), 'en')).toEqual({ text: 'Ploughing/Tilling' });
  });

  it('ACTIVITY: the Tamil sub-activity name when the app is in Tamil and one exists', () => {
    expect(produceEventTitle(activityEvent(), 'ta')).toEqual({ text: 'உழவு' });
  });

  it('ACTIVITY: falls back to the English name in Tamil when there is no Tamil name', () => {
    expect(produceEventTitle(activityEvent({ ...ACTIVITY, subActivityNameTa: null }), 'ta')).toEqual({
      text: 'Ploughing/Tilling',
    });
    expect(produceEventTitle(activityEvent({ ...ACTIVITY, subActivityNameTa: '  ' }), 'ta')).toEqual({
      text: 'Ploughing/Tilling',
    });
  });

  it('ACTIVITY with no activity object degrades to the neutral "Farm activity" title', () => {
    expect(produceEventTitle(activityEvent(null), 'en')).toEqual({ key: 'produce.event.ACTIVITY' });
    // No `activity` key at all (a default parameter would hide this case, so build it by hand).
    const noField = { eventType: 'ACTIVITY', date: '2026-12-07', stage: null, record: RECORD } as ProduceCalendarEventDto;
    expect(produceEventTitle(noField, 'en')).toEqual({ key: 'produce.event.ACTIVITY' });
  });

  it('the three original types keep their catalogue keys', () => {
    for (const type of ['PLANTING', 'GROWTH_STAGE', 'HARVEST'] as const) {
      const item = { eventType: type, date: '2026-12-07', stage: null, record: RECORD } as ProduceCalendarEventDto;
      expect(produceEventTitle(item, 'en')).toEqual({ key: `produce.event.${type}` });
    }
  });

  it('an eventType this build does not know gets a neutral title, never a crash', () => {
    const item = { eventType: 'SOMETHING_NEW', date: '2026-12-07', stage: null, record: RECORD } as unknown as ProduceCalendarEventDto;
    expect(produceEventTitle(item, 'en')).toEqual({ key: 'produce.event.other' });
  });
});

describe('produceEventMeta', () => {
  it('the original types: Crop · Farmer · Zone · Plot, exactly as before', () => {
    const item = { eventType: 'HARVEST', date: '2026-12-07', stage: null, record: RECORD } as ProduceCalendarEventDto;
    expect(produceEventMeta(item, 'en')).toBe('Carrot · Ravi · Ooty · Plot A');
    expect(produceEventMeta({ ...item, record: { ...RECORD, zone: null } }, 'en')).toBe(`Carrot · Ravi · ${PRODUCE_DASH} · Plot A`);
  });

  it('ACTIVITY: prefixed with the category name', () => {
    expect(produceEventMeta(activityEvent(), 'en')).toBe('Land Preparation · Carrot · Ravi · Ooty · Plot A');
  });

  it('ACTIVITY in Tamil: the Tamil category name when there is one, else English', () => {
    expect(produceEventMeta(activityEvent(), 'ta')).toBe('நில தயாரிப்பு · Carrot · Ravi · Ooty · Plot A');
    expect(produceEventMeta(activityEvent({ ...ACTIVITY, categoryNameTa: null }), 'ta')).toBe(
      'Land Preparation · Carrot · Ravi · Ooty · Plot A',
    );
  });

  it('ACTIVITY with no activity object: no prefix, no crash', () => {
    expect(produceEventMeta(activityEvent(null), 'en')).toBe('Carrot · Ravi · Ooty · Plot A');
  });
});
