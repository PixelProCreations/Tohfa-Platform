/**
 * Farm-record null safety (diary FARM entries): a farm diary entry is either a
 * CROP entry (one field + one crop) or a FARM entry (livestock / farm
 * maintenance: no crop, field optional = whole farm). The admin screens that
 * draw a diary entry must show "Farm" where the crop would be and the plot name
 * (else "Whole farm") where the field would be, and never print "null" or
 * "undefined", or throw. Rendered with react-test-renderer against mocked produce
 * hooks, in plain Node: the produce calendar's ACTIVITY card is the admin screen
 * that draws a diary entry's crop and field.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: () => undefined },
  Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? children : null),
  Pressable: 'Pressable',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: {
    create: (s: Record<string, unknown>) => s,
    flatten: (s: unknown) => s,
    absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  },
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  Dimensions: { get: () => ({ width: 360, height: 800 }) },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Ellipse: 'Ellipse',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

const hooks = vi.hoisted(() => ({
  useProduceCalendar: vi.fn(),
  useProduceCalendarEvents: vi.fn(),
  useProduceFilterOptions: vi.fn(),
  useProduceRecordCount: vi.fn(),
  useProduceRecordList: vi.fn(),
}));
vi.mock('../api/produceHooks', () => hooks);
vi.mock('../api/farmerHooks', () => ({
  useFarmerList: () => ({ items: [], isLoading: false, error: null }),
}));

import { ProduceCalendarView } from '../screens/produce/ProduceCalendarView';
import { produceEventMeta } from '../screens/produce/produceLogic';
import type { ProduceCalendarEventDto } from '../api/produce';
import { makeCan } from '../permissions/can';
import { setLocale } from '../i18n';
import en from '../i18n/en.json';
import ta from '../i18n/ta.json';
import { todayInIndia } from '../api/pricingMappers';

const can = makeCan(['produce.calendar.view_consolidated']);
const TODAY = todayInIndia();
const TODAY_DAY = String(Number(TODAY.slice(8, 10)));

const CROP_ENTRY = {
  id: 'fc-1',
  crop: { id: 'c-1', name: 'Carrot' },
  farmer: { id: 'f-1', name: 'Ravi' },
  zone: { id: 'z-1', name: 'Ooty' },
  plot: { id: 'p-1', name: 'Plot A' },
};
/** A FARM entry: no crop, no field (whole farm). */
const FARM_WHOLE = { ...CROP_ENTRY, crop: null, plot: null };
/** A FARM entry on one field: no crop, a named plot. */
const FARM_ON_PLOT = { ...CROP_ENTRY, crop: null };

function ev(eventType: string, extra: Record<string, unknown> = {}) {
  return { eventType, date: TODAY, stage: null, record: CROP_ENTRY, activity: null, ...extra };
}

function setData(opts: { days?: Record<string, unknown>[]; items?: Record<string, unknown>[] }) {
  hooks.useProduceCalendar.mockReturnValue({
    data: { month: TODAY.slice(0, 7), days: opts.days ?? [] },
    isLoading: false,
    error: null,
  });
  hooks.useProduceCalendarEvents.mockReturnValue({ items: opts.items ?? [], isLoading: false, error: null });
}

beforeEach(() => {
  hooks.useProduceRecordCount.mockReturnValue({ data: { items: [], page: { nextCursor: null, hasMore: false, total: 1 } } });
  hooks.useProduceRecordList.mockReturnValue({ items: [], isLoading: false, error: null });
  hooks.useProduceFilterOptions.mockReturnValue({ data: { zones: [], crops: [] } });
  setData({});
});

afterEach(() => {
  setLocale('en');
});

function flat(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) return Object.assign({}, ...style.filter(Boolean).map(flat));
  return (style ?? {}) as Record<string, unknown>;
}

async function mount(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ProduceCalendarView can={can} onBack={() => undefined} onOpenCropData={() => undefined} />);
  });
  const dayButton = tree.root.find(
    (n) =>
      (n.type as unknown) === 'TouchableOpacity' &&
      n.findAll((c) => (c.type as unknown) === 'Text' && c.children[0] === TODAY_DAY).length === 1 &&
      Boolean(n.parent) &&
      flat(n.parent!.props.style).width === '14.28%',
  );
  await act(async () => {
    dayButton.props.onPress();
  });
  return tree;
}

function textNodes(tree: renderer.ReactTestRenderer, text: string): ReactTestInstance[] {
  return tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.children.length === 1 && n.children[0] === text);
}

/** The activity cards: each is the View holding the "Recorded" badge row and the meta/date lines. */
function cards(tree: renderer.ReactTestRenderer) {
  return textNodes(tree, 'Recorded').map((badgeText) => {
    let card: ReactTestInstance = badgeText.parent!;
    while (!((card.type as unknown) === 'View' && card.findAll((n) => (n.type as unknown) === 'Text').length >= 4)) {
      card = card.parent!;
    }
    const texts = card
      .findAll((n) => (n.type as unknown) === 'Text')
      .map((n) => n.children.filter((c): c is string => typeof c === 'string').join(''));
    return { texts };
  });
}

const CATEGORY = {
  id: 'act-9',
  categoryKey: 'livestock',
  categoryName: 'Livestock',
  categoryNameTa: null,
  subActivityKey: 'livestock.vaccination',
  subActivityName: 'Vaccination',
  subActivityNameTa: null,
};

function allText(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => n.children.filter((c): c is string => typeof c === 'string').join(''));
}

describe('Farm records: FARM diary entry null safety', () => {
  it('a FARM entry with no crop and no plot shows "Farm" and "Whole farm"', async () => {
    setData({ items: [ev('ACTIVITY', { activity: CATEGORY, record: FARM_WHOLE })] });
    const tree = await mount();
    const [card] = cards(tree);
    expect(card!.texts).toContain('Livestock');
    expect(card!.texts).toContain('Farm');
    expect(card!.texts).toContain('Whole farm');
  });

  it('a FARM entry with no crop but a plot shows "Farm" and the plot name', async () => {
    setData({ items: [ev('ACTIVITY', { activity: CATEGORY, record: FARM_ON_PLOT })] });
    const tree = await mount();
    const [card] = cards(tree);
    expect(card!.texts).toContain('Farm');
    expect(card!.texts).toContain('Plot A');
  });

  it('a CROP entry shows crop, plot and farmer details', async () => {
    setData({ items: [ev('ACTIVITY', { activity: CATEGORY }), ev('HARVEST')] });
    const tree = await mount();
    const got = cards(tree);
    expect(got[0]!.texts).toContain('Livestock');
    expect(got[0]!.texts).toContain('Carrot');
    expect(got[0]!.texts).toContain('Plot A');
    expect(got[1]!.texts).toContain('Carrot');
    expect(got[1]!.texts).toContain('Ravi');
  });

  it('no Text on the screen contains "null" or "undefined" for a FARM entry', async () => {
    setData({
      items: [
        ev('ACTIVITY', { activity: CATEGORY, record: FARM_WHOLE }),
        ev('ACTIVITY', { activity: CATEGORY, record: FARM_ON_PLOT }),
        ev('ACTIVITY', { activity: CATEGORY, record: { ...FARM_WHOLE, zone: null } }),
      ],
    });
    const tree = await mount();
    for (const text of allText(tree)) {
      expect(text).not.toMatch(/null|undefined/i);
      expect(text).not.toMatch(/ · {2}·|· $/);
    }
  });

  it('the meta line is built without throwing for every null combination, in Tamil too', () => {
    const base = ev('ACTIVITY', { activity: CATEGORY }) as unknown as ProduceCalendarEventDto;
    for (const locale of ['en', 'ta']) {
      for (const record of [FARM_WHOLE, FARM_ON_PLOT, { ...CROP_ENTRY, plot: null }]) {
        const meta = produceEventMeta({ ...base, record } as ProduceCalendarEventDto, locale);
        expect(meta).not.toMatch(/null|undefined/i);
      }
    }
    setLocale('ta');
    expect(
      produceEventMeta({ ...base, record: FARM_WHOLE } as ProduceCalendarEventDto, 'ta'),
    ).toBe('Livestock · பண்ணை · Ravi · Ooty · முழு பண்ணை');
  });

  it('the new i18n keys exist in en and ta', () => {
    const enMap = en as Record<string, string>;
    const taMap = ta as Record<string, string>;
    expect(enMap['produce.activity.farm']).toBe('Farm');
    expect(enMap['produce.activity.wholeFarm']).toBe('Whole farm');
    expect(taMap['produce.activity.farm']).toBe('பண்ணை');
    expect(taMap['produce.activity.wholeFarm']).toBe('முழு பண்ணை');
  });
});
