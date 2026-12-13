/**
 * Produce Calendar (M4-S01) with farm diary activity: rendered with
 * react-test-renderer against mocked produce hooks, in plain Node.
 *
 * Pins, additive only: a day with ACTIVITY events gets its own marker dot in
 * a colour none of the other three markers use; the legend gains exactly one
 * item, "Farm activity", drawn like the others; an ACTIVITY card is titled with
 * the sub-activity (Tamil when the app is in Tamil and a Tamil name exists) and
 * its meta line is prefixed with the category; the three original event types
 * render exactly as before; an unknown eventType or an ACTIVITY item with no
 * `activity` object degrades to a neutral title instead of crashing.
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
vi.mock('../api/produce', async (importOriginal) => {
  const actual = await importOriginal<typeof ProduceModule>();
  return { ...actual, getProduceRecordDetail: vi.fn(async () => null) };
});
vi.mock('../api/adminFarmRecords', () => ({
  getAdminDiaryEntry: vi.fn(async () => null),
}));

import type * as ProduceModule from '../api/produce';
import { ProduceCalendarView } from '../screens/produce/ProduceCalendarView';
import { makeCan } from '../permissions/can';
import { setLocale } from '../i18n';
import { adminColors } from '../theme';
import { todayInIndia } from '../api/pricingMappers';

const can = makeCan(['produce.calendar.view_consolidated']);
const TODAY = todayInIndia();
const TODAY_DAY = String(Number(TODAY.slice(8, 10)));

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
const WEED = {
  id: 'act-2',
  categoryKey: 'weed_management',
  categoryName: 'Weed Management',
  categoryNameTa: null,
  subActivityKey: 'weeding',
  subActivityName: 'Weeding',
  subActivityNameTa: null,
};

function ev(eventType: string, extra: Record<string, unknown> = {}) {
  return { eventType, date: TODAY, stage: null, record: RECORD, activity: null, ...extra };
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

async function mount(openToday = false): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ProduceCalendarView can={can} onBack={() => undefined} onOpenCropData={() => undefined} />);
  });
  if (openToday) {
    const cell = dayCell(tree, TODAY_DAY);
    await act(async () => {
      cell.props.onPress();
    });
  }
  return tree;
}

function flat(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) return Object.assign({}, ...style.filter(Boolean).map(flat));
  return (style ?? {}) as Record<string, unknown>;
}

function textNodes(tree: renderer.ReactTestRenderer, text: string): ReactTestInstance[] {
  return tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.children.length === 1 && n.children[0] === text);
}

function onlyText(tree: renderer.ReactTestRenderer, text: string): ReactTestInstance {
  const nodes = textNodes(tree, text);
  expect(nodes, `expected exactly one Text "${text}"`).toHaveLength(1);
  return nodes[0]!;
}

function dayCell(tree: renderer.ReactTestRenderer, day: string): ReactTestInstance {
  return tree.root.find(
    (n) =>
      (n.type as unknown) === 'TouchableOpacity' &&
      n.findAll((c) => (c.type as unknown) === 'Text' && c.children[0] === day).length === 1 &&
      Boolean(n.parent) &&
      flat(n.parent!.props.style).width === '14.28%',
  );
}

/** The marker dot colours drawn in the grid cell for day `day`. */
function dayDotColours(tree: renderer.ReactTestRenderer, day: string): unknown[] {
  const cell = dayCell(tree, day);
  const dotsRow = cell.findAll((n) => (n.type as unknown) === 'View')[0]!;
  return dotsRow.children.map((c) => flat((c as ReactTestInstance).props.style).backgroundColor);
}

/** The activity cards: each is the View holding the "Recorded" badge row and the meta/date lines. */
function cards(tree: renderer.ReactTestRenderer) {
  return textNodes(tree, 'Recorded').map((badgeText) => {
    // Walk up from the badge to the card: the first View holding title, badge, meta and date.
    let card: ReactTestInstance = badgeText.parent!;
    while (!((card.type as unknown) === 'View' && card.findAll((n) => (n.type as unknown) === 'Text').length >= 4)) {
      card = card.parent!;
    }
    const texts = card
      .findAll((n) => (n.type as unknown) === 'Text')
      .map((n) => n.children.filter((c): c is string => typeof c === 'string').join(''));
    const titleDot = card.findAll((n) => (n.type as unknown) === 'View' && flat(n.props.style).width === 9)[0];
    return { texts, dotColour: titleDot ? flat(titleDot.props.style).backgroundColor : undefined };
  });
}

describe('Produce Calendar: farm activity markers', () => {
  it('a day with ACTIVITY events gets its own dot, in a colour no other marker uses', async () => {
    setData({ days: [{ date: TODAY, planting: 0, growthStage: 0, harvest: 0, activity: 3 }] });
    const tree = await mount();
    expect(dayDotColours(tree, TODAY_DAY)).toEqual([adminColors.platform.purple]);
    expect([adminColors.platform.info, adminColors.brand, adminColors.platform.success]).not.toContain(
      adminColors.platform.purple,
    );
  });

  it('activity sits after the original three markers; the original three are unchanged', async () => {
    setData({ days: [{ date: TODAY, planting: 1, growthStage: 1, harvest: 1, activity: 1 }] });
    const tree = await mount();
    expect(dayDotColours(tree, TODAY_DAY)).toEqual([
      adminColors.platform.info,
      adminColors.brand,
      adminColors.platform.success,
      adminColors.platform.purple,
    ]);
  });

  it('an older server with no activity count draws no activity dot', async () => {
    setData({ days: [{ date: TODAY, planting: 1, growthStage: 0, harvest: 0 }] });
    const tree = await mount();
    expect(dayDotColours(tree, TODAY_DAY)).toEqual([adminColors.platform.info]);
  });
});

describe('Produce Calendar: legend', () => {
  it('shows five items, the original four then "Farm activity"', async () => {
    const tree = await mount();
    const labels = ['Planting', 'Growth stage', 'Expected harvest', 'Past harvest', 'Farm activity'];
    const items = labels.map((l) => onlyText(tree, l).parent!);
    const row = items[0]!.parent!;
    for (const item of items) expect(item.parent).toBe(row);
    expect(row.children).toHaveLength(5);
    expect(row.children.map((c) => c as ReactTestInstance)).toEqual(items);
  });

  it('"Farm activity" uses the same item and dot style as "Planting", in the activity colour', async () => {
    const tree = await mount();
    const planting = onlyText(tree, 'Planting').parent!;
    const activity = onlyText(tree, 'Farm activity').parent!;
    expect(activity.props.style).toEqual(planting.props.style);
    const plantingDot = flat((planting.children[0] as ReactTestInstance).props.style);
    const activityDot = flat((activity.children[0] as ReactTestInstance).props.style);
    expect({ ...activityDot, backgroundColor: undefined }).toEqual({ ...plantingDot, backgroundColor: undefined });
    expect(activityDot.backgroundColor).toBe(adminColors.platform.purple);
    expect((activity.children[1] as ReactTestInstance).props.style).toEqual(
      (planting.children[1] as ReactTestInstance).props.style,
    );
  });
});

describe('Produce Calendar: day popup', () => {
  it('does not render day entries inline below the calendar; tapping a day opens them in a centered floating popup with details', async () => {
    setData({ items: [ev('ACTIVITY', { activity: ACTIVITY })] });
    const closed = await mount(false);
    expect(cards(closed)).toHaveLength(0);
    const opened = await mount(true);
    expect(cards(opened)).toHaveLength(1);
    const overlay = opened.root.find(
      (n) => (n.type as unknown) === 'View' && flat(n.props.style).justifyContent === 'center' && flat(n.props.style).alignItems === 'center',
    );
    const floatingCard = overlay.find(
      (n) => (n.type as unknown) === 'View' && flat(n.props.style).borderRadius === 24,
    );
    expect(flat(floatingCard.props.style).maxHeight).toBe('82%');
    const cardTexts = cards(opened)[0]!.texts;
    expect(cardTexts).toContain('Category');
    expect(cardTexts).toContain('Land Preparation');
    expect(cardTexts).toContain('Crop');
    expect(cardTexts).toContain('Carrot');
    expect(cardTexts).toContain('Farmer');
    expect(cardTexts).toContain('Ravi');
    expect(cardTexts).toContain('Zone');
    expect(cardTexts).toContain('Ooty');
  });

  it('an ACTIVITY card shows the sub-activity title, localized category and detail rows without a repeated summary line or notes (English)', async () => {
    setData({ items: [ev('ACTIVITY', { activity: ACTIVITY }), ev('ACTIVITY', { activity: WEED })] });
    const tree = await mount(true);
    const [first, second] = cards(tree);
    expect(first!.texts.slice(0, 2)).toEqual(['Ploughing/Tilling', 'Recorded']);
    expect(first!.texts).not.toContain('Land Preparation · Carrot · Ravi · Ooty · Plot A');
    expect(first!.texts).not.toContain('Notes');
    expect(first!.texts).toContain('Land Preparation');
    expect(first!.dotColour).toBe(adminColors.platform.purple);
    expect(second!.texts.slice(0, 2)).toEqual(['Weeding', 'Recorded']);
    expect(second!.texts).toContain('Weed Management');
  });

  it('in Tamil the card uses the Tamil sub-activity and category names, falling back to English', async () => {
    setLocale('ta');
    setData({ items: [ev('ACTIVITY', { activity: ACTIVITY }), ev('ACTIVITY', { activity: WEED })] });
    const tree = await mount(true);
    const [first, second] = cards(tree);
    expect(first!.texts[0]).toBe('உழவு');
    expect(first!.texts).toContain('நில தயாரிப்பு');
    expect(first!.texts).toContain('Carrot');
    expect(second!.texts[0]).toBe('Weeding');
    expect(second!.texts).toContain('Weed Management');
  });

  it('the three original types render with bright marker colours', async () => {
    setData({ items: [ev('PLANTING'), ev('GROWTH_STAGE', { stage: { code: 'FLOWERING', name: 'Flowering' } }), ev('HARVEST')] });
    const tree = await mount(true);
    const got = cards(tree);
    expect(got.map((c) => c.texts.slice(0, 2))).toEqual([
      ['Planting', 'Recorded'],
      ['Crop development', 'Recorded'],
      ['Harvest', 'Recorded'],
    ]);
    expect(got[1]!.texts).toContain('Flowering (FLOWERING)');
    expect(got.map((c) => c.dotColour)).toEqual([
      adminColors.platform.info,
      adminColors.brand,
      adminColors.platform.success,
    ]);
  });

  it('an item with no activity field at all (older server) still renders the original card', async () => {
    const { activity: _drop, ...noField } = ev('HARVEST');
    void _drop;
    setData({ items: [noField] });
    const tree = await mount(true);
    const [card] = cards(tree);
    expect(card!.texts.slice(0, 2)).toEqual(['Harvest', 'Recorded']);
    expect(card!.texts).toContain('Carrot');
  });

  it('an unknown eventType renders a neutral title and dot instead of crashing', async () => {
    setData({ items: [ev('SOMETHING_NEW')] });
    const tree = await mount(true);
    const [card] = cards(tree);
    expect(card!.texts.slice(0, 2)).toEqual(['Event', 'Recorded']);
    expect(card!.dotColour).toBe(adminColors.muted);
  });

  it('an ACTIVITY item with no activity object degrades to the neutral "Farm activity" title', async () => {
    setData({ items: [ev('ACTIVITY', { activity: null })] });
    const tree = await mount(true);
    const [card] = cards(tree);
    expect(card!.texts.slice(0, 2)).toEqual(['Farm activity', 'Recorded']);
    expect(card!.dotColour).toBe(adminColors.platform.purple);
  });
});
