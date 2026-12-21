/**
 * BR-312: the Inputs & Pest Management home with its two summary queries mocked (plain-Node vitest cannot run
 * TanStack Query). Pins: real values on the six cards and the three sections, the empty ("Nothing yet") and
 * "Nothing needs attention" states, the loading dash, an honest error line with Retry, and the no-access treatment
 * (no request is enabled, the list screens' no-access lines are shown).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o['ios'] ?? o['default'] },
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', G: 'G', Line: 'Line', Path: 'Path', Rect: 'Rect', Polyline: 'Polyline', Polygon: 'Polygon',
}));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar' }));
vi.mock('../components/OverviewDashboardCard', () => ({
  OverviewCardsGrid: ({ children }: { children: React.ReactNode }) => React.createElement('Grid', null, children),
  OverviewDashboardCard: (p: Record<string, unknown>) => React.createElement('Card', p),
}));

const hooks = vi.hoisted(() => ({ useAdminInputsSummary: vi.fn(), useAdminPestLibrarySummary: vi.fn() }));
vi.mock('../api/inputsPestSummaryHooks', () => hooks);

import { InputsPestHomeScreen } from '../screens/inputs/InputsPestHomeScreen';
import { makeCan } from '../permissions/can';
import { t } from '../i18n';
import { ADMIN_NO_VALUE } from '../utils/noValue';

const BOTH = makeCan(['inputs.catalog.view', 'pest.library.view']);
const refetchInputs = vi.fn();
const refetchPests = vi.fn();

const query = (over: Record<string, unknown>, refetch: () => void) => ({
  data: undefined,
  isError: false,
  isLoading: false,
  dataUpdatedAt: 1,
  refetch,
  ...over,
});

const INPUTS = {
  total: 14,
  approved: 9,
  pending: 3,
  inactive: 2,
  recent: [
    { id: 'i1', code: 'IN-1', name: 'Neem oil', status: 'APPROVED', updatedAt: new Date().toISOString() },
    { id: 'i2', code: 'IN-2', name: 'Bone meal', status: 'PENDING', updatedAt: new Date().toISOString() },
  ],
  latestPending: { id: 'i2', name: 'Bone meal', createdAt: new Date().toISOString() },
};
const PESTS = {
  pests: 21,
  guides: 7,
  recentPests: [{ id: 'p1', name: 'Late blight', category: 'Disease', riskLevel: 'High', cropCount: 2, updatedAt: new Date().toISOString() }],
};

function setup(inputs: Record<string, unknown>, pests: Record<string, unknown>): void {
  hooks.useAdminInputsSummary.mockReturnValue(query(inputs, refetchInputs));
  hooks.useAdminPestLibrarySummary.mockReturnValue(query(pests, refetchPests));
}

async function mount(can: ReturnType<typeof makeCan> | undefined = BOTH): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<InputsPestHomeScreen can={can} onNavigateApprovedInputs={vi.fn()} />);
  });
  return tree;
}
const textOf = (n: ReactTestInstance): string[] =>
  n.findAll((x) => (x.type as unknown) === 'Text').flatMap((x) => x.children.filter((c): c is string => typeof c === 'string'));
const allText = (tree: renderer.ReactTestRenderer): string => textOf(tree.root).join('\n');
const ids = (tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const cardValues = (tree: renderer.ReactTestRenderer): Array<[unknown, unknown]> =>
  tree.root.findAll((n) => (n.type as unknown) === 'Card').map((n) => [n.props.title, n.props.value]);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('BR-312: Inputs & Pest home', () => {
  it('BR-312: shows the real counts on the six cards and the real rows, in the existing layout', async () => {
    setup({ data: INPUTS }, { data: PESTS });
    const tree = await mount();
    expect(cardValues(tree)).toEqual([
      ['Total Inputs', '14'],
      ['Approved Inputs', '9'],
      ['Pending Review', '3'],
      ['Inactive / Expired', '2'],
      ['Pest & Disease Records', '21'],
      ['Application Guides', '7'],
    ]);
    const text = allText(tree);
    for (const fixed of ['Input Catalog Activity', 'Pest & Disease Library', 'Attention Required', 'Quick Actions', 'Inactive / Expired follows the configured status']) {
      expect(text).toContain(fixed);
    }
    expect(text).toContain('Neem oil');
    expect(text).toContain('Approved');
    expect(text).toContain('Bone meal');
    expect(text).toContain('Late blight');
    expect(text).toContain('3 input requests waiting for approval');
    expect(ids(tree, 'inputsHome.retry')).toHaveLength(0);
    expect(text).not.toContain(ADMIN_NO_VALUE + '\n' + ADMIN_NO_VALUE);
  });

  it('BR-312: an empty catalogue reads "Nothing yet" and "Nothing needs attention", never a dash', async () => {
    setup(
      { data: { total: 0, approved: 0, pending: 0, inactive: 0, recent: [], latestPending: null } },
      { data: { pests: 0, guides: 0, recentPests: [] } },
    );
    const tree = await mount();
    expect(cardValues(tree).every(([, v]) => v === '0')).toBe(true);
    expect(ids(tree, 'inputsHome.activity.empty')).toHaveLength(1);
    expect(ids(tree, 'inputsHome.pest.empty')).toHaveLength(1);
    const text = allText(tree);
    expect(text).toContain(t('inputsPestHome.live.nothingYet'));
    expect(text).toContain('Nothing needs attention');
  });

  it('BR-312: while loading, the cards and sections hold the dash and no error line shows', async () => {
    setup({ isLoading: true }, { isLoading: true });
    const tree = await mount();
    expect(cardValues(tree).every(([, v]) => v === ADMIN_NO_VALUE)).toBe(true);
    expect(ids(tree, 'inputsHome.activity.pending')).toHaveLength(1);
    expect(ids(tree, 'inputsHome.retry')).toHaveLength(0);
  });

  it('BR-312: a failed load says so honestly and Retry refetches both queries', async () => {
    setup({ isError: true }, { isError: true });
    const tree = await mount();
    expect(allText(tree)).toContain(t('inputsPestHome.live.loadError'));
    const retry = ids(tree, 'inputsHome.retry')[0]!;
    await act(async () => {
      (retry.props.onPress as () => void)();
    });
    expect(refetchInputs).toHaveBeenCalledTimes(1);
    expect(refetchPests).toHaveBeenCalledTimes(1);
  });

  it('BR-312: without the view permissions no request is enabled and the no-access lines show instead of figures', async () => {
    setup({}, {});
    const tree = await mount(makeCan([]));
    expect(hooks.useAdminInputsSummary).toHaveBeenCalledWith({ enabled: false });
    expect(hooks.useAdminPestLibrarySummary).toHaveBeenCalledWith({ enabled: false });
    expect(ids(tree, 'inputsHome.activity.noAccess')).toHaveLength(1);
    expect(ids(tree, 'inputsHome.pest.noAccess')).toHaveLength(1);
    expect(ids(tree, 'inputsHome.attention.noAccess')).toHaveLength(1);
    expect(ids(tree, 'inputsHome.retry')).toHaveLength(0);
  });

  it('BR-312: one permission only enables its own request and keeps the other side no-access', async () => {
    setup({ data: INPUTS }, {});
    const tree = await mount(makeCan(['inputs.catalog.view']));
    expect(hooks.useAdminInputsSummary).toHaveBeenCalledWith({ enabled: true });
    expect(hooks.useAdminPestLibrarySummary).toHaveBeenCalledWith({ enabled: false });
    expect(ids(tree, 'inputsHome.pest.noAccess')).toHaveLength(1);
    expect(ids(tree, 'inputsHome.activity.i1')).toHaveLength(1);
    expect(cardValues(tree)[0]).toEqual(['Total Inputs', '14']);
    expect(cardValues(tree)[4]).toEqual(['Pest & Disease Records', ADMIN_NO_VALUE]);
  });
});
