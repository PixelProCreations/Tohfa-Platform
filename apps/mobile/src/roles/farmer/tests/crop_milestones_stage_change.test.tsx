/**
 * BR-254: completing / reverting a growth milestone moves the crop between
 * PLANNED -> GROWING -> HARVESTED (and back). The server owns the transition;
 * the milestone PATCH and list responses carry the crop's status AFTER the
 * call as `cropStatus` (optional: an older server omits it).
 *
 * The Milestones screen must:
 *  - tell the farmer, in a small inline notice, when the stage changed;
 *  - hand the new status up (onCropStatusChange) so the App-level selected-crop
 *    snapshot is not stale when the farmer navigates back;
 *  - on 409 CROP_PLOT_ALREADY_GROWING say why, and leave the milestone unticked;
 *  - not crash or announce anything when `cropStatus` is absent;
 *  - let a PLANNED crop's first milestone be ticked (that is how it starts).
 *
 * Plain Node + react-test-renderer, API module mocked (same approach as
 * crop_milestones_screen.test.tsx).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';
import type {
  CropMilestoneResponse,
  CropMilestonesListResponse,
  CropMilestoneTemplateResponse,
  FarmCropResponse,
  FarmCropStatus,
} from '../api/crops';
import type * as CropsApi from '../api/crops';
import type { CropItem } from '../screens/farm/crops/cropItems';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
}));

const cropsApi = vi.hoisted(() => ({
  listCropMilestones: vi.fn(),
  listCropMilestoneTemplates: vi.fn(),
  updateCropMilestone: vi.fn(),
  getFarmCrop: vi.fn(),
}));
vi.mock('../api/crops', async (importOriginal) => ({
  ...(await importOriginal<typeof CropsApi>()),
  ...cropsApi,
}));

import { CropMilestonesScreen } from '../screens/farm/crops/CropMilestonesScreen';
import { ApiError } from '../api/crops';
import { en, t } from '../../../i18n/farmer';
import ta from '../../../i18n/farmer.ta.json';

const CROP_ID = '50000000-0000-4000-8000-000000000001';

function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}

function textOf(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAllByType('Text' as unknown as React.ElementType)
    .map((n) => renderedText(n.children as unknown as ReactTestRendererJSON[]).join(''))
    .join('\n');
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mount(element: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  await settle();
  return tree;
}

function makeCrop(overrides: Partial<CropItem> = {}): CropItem {
  return {
    id: CROP_ID,
    name: 'Beans',
    variety: 'Ooty Local',
    cropType: 'custom',
    zone: 'Plot North',
    zoneShort: 'Plot North',
    area: '0.5 acres',
    daysOld: 40,
    statusType: 'harvest',
    statusDays: 30,
    statusText: 'Harvest in 30 days',
    accentColor: 'green',
    ...overrides,
  };
}

function milestone(overrides: Partial<CropMilestoneResponse> = {}): CropMilestoneResponse {
  return {
    id: 'm-1',
    farmerId: 'farmer-1',
    farmCropId: CROP_ID,
    templateId: 'tmpl-1',
    stageCode: 'STAGE_SOWING',
    stageName: 'Sowing & Germination',
    sequenceOrder: 1,
    status: 'PENDING',
    targetDate: '2026-09-02',
    completedOn: null,
    notes: null,
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

const TEMPLATES: CropMilestoneTemplateResponse[] = [
  {
    id: 'tmpl-1',
    cropMasterId: null,
    stageCode: 'STAGE_SOWING',
    stageName: 'Sowing & Germination',
    description: 'Seed sowing and initial sprout emergence',
    sequenceOrder: 1,
    expectedDaysAfterPlanting: 7,
  },
];

const FIRST = milestone();
const FIRST_DONE = milestone({ status: 'COMPLETED', completedOn: '2026-09-03' });
const LAST = milestone({
  id: 'm-2',
  templateId: null,
  stageCode: 'STAGE_HARVEST',
  stageName: 'Harvest',
  sequenceOrder: 2,
});
const LAST_DONE = { ...LAST, status: 'COMPLETED' as const, completedOn: '2026-12-01' };

function list(
  items: CropMilestoneResponse[],
  cropStatus?: FarmCropStatus,
): CropMilestonesListResponse {
  const completedCount = items.filter((m) => m.status === 'COMPLETED').length;
  return {
    items,
    totalCount: items.length,
    completedCount,
    progressPct: items.length === 0 ? 0 : Math.round((completedCount / items.length) * 100),
    ...(cropStatus !== undefined ? { cropStatus } : {}),
  };
}

function button(tree: renderer.ReactTestRenderer, label: string) {
  return tree.root
    .findAllByType('TouchableOpacity' as unknown as React.ElementType)
    .find((b) => b.props['accessibilityLabel'] === label);
}

async function press(tree: renderer.ReactTestRenderer, label: string): Promise<void> {
  const b = button(tree, label);
  expect(b, `button "${label}"`).toBeDefined();
  await act(async () => {
    (b!.props['onPress'] as () => void)();
  });
  await settle();
}

const NOTICE_KEYS = [
  'farmer.cropMilestones.stageNowPlanned',
  'farmer.cropMilestones.stageNowGrowing',
  'farmer.cropMilestones.stageNowHarvested',
] as const;

function expectNoStageNotice(text: string): void {
  for (const key of NOTICE_KEYS) expect(text).not.toContain(t(key));
}

beforeEach(() => {
  vi.clearAllMocks();
  cropsApi.listCropMilestoneTemplates.mockResolvedValue(TEMPLATES);
  cropsApi.getFarmCrop.mockResolvedValue({
    id: CROP_ID,
    cropMasterId: 'master-beans',
    expectedHarvestOn: '2026-12-05',
  } as unknown as FarmCropResponse);
});

describe('BR-254: milestones drive the crop status (Milestones screen)', () => {
  it("BR-254: a PLANNED crop's first milestone is tickable (that is how it starts growing)", async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST, LAST], 'PLANNED'));
    const tree = await mount(<CropMilestonesScreen crop={makeCrop({ cropStatus: 'PLANNED' })} />);

    const markDone = button(tree, t('farmer.cropMilestones.markCompletedA11y'));
    expect(markDone).toBeDefined();
    expect(markDone!.props['disabled']).toBe(false);

    cropsApi.updateCropMilestone.mockResolvedValue({ ...FIRST_DONE, cropStatus: 'GROWING' });
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST_DONE, LAST], 'GROWING'));
    await press(tree, t('farmer.cropMilestones.markCompletedA11y'));

    expect(cropsApi.updateCropMilestone).toHaveBeenCalledWith(CROP_ID, 'm-1', { status: 'COMPLETED' });
  });

  it('BR-254: ticking the first milestone of a PLANNED crop says "Crop is now Growing" and reports GROWING', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST, LAST], 'PLANNED'));
    const onCropStatusChange = vi.fn();
    const tree = await mount(
      <CropMilestonesScreen crop={makeCrop()} onCropStatusChange={onCropStatusChange} />,
    );
    expectNoStageNotice(textOf(tree));

    cropsApi.updateCropMilestone.mockResolvedValue({ ...FIRST_DONE, cropStatus: 'GROWING' });
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST_DONE, LAST], 'GROWING'));
    await press(tree, t('farmer.cropMilestones.markCompletedA11y'));

    const text = textOf(tree);
    expect(text).toContain(t('farmer.cropMilestones.stageNowGrowing'));
    expect(text).not.toContain(t('farmer.cropMilestones.updateError'));
    expect(onCropStatusChange).toHaveBeenCalledWith('GROWING');
  });

  it('BR-254: ticking the last milestone of a GROWING crop says "Crop marked Harvested" and reports HARVESTED', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST_DONE, LAST], 'GROWING'));
    const onCropStatusChange = vi.fn();
    const tree = await mount(
      <CropMilestonesScreen crop={makeCrop()} onCropStatusChange={onCropStatusChange} />,
    );

    cropsApi.updateCropMilestone.mockResolvedValue({ ...LAST_DONE, cropStatus: 'HARVESTED' });
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST_DONE, LAST_DONE], 'HARVESTED'));
    await press(tree, t('farmer.cropMilestones.markCompletedA11y'));

    const text = textOf(tree);
    expect(text).toContain(t('farmer.cropMilestones.stageNowHarvested'));
    expect(text).toContain('100%');
    expect(onCropStatusChange).toHaveBeenCalledWith('HARVESTED');
  });

  it('BR-254: reverting the last milestone of a HARVESTED crop says it is Growing again', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([LAST_DONE], 'HARVESTED'));
    const onCropStatusChange = vi.fn();
    const tree = await mount(
      <CropMilestonesScreen crop={makeCrop({ cropStatus: 'HARVESTED' })} onCropStatusChange={onCropStatusChange} />,
    );

    cropsApi.updateCropMilestone.mockResolvedValue({ ...LAST, cropStatus: 'GROWING' });
    cropsApi.listCropMilestones.mockResolvedValue(list([LAST], 'GROWING'));
    await press(tree, t('farmer.cropMilestones.markInProgressA11y'));

    expect(textOf(tree)).toContain(t('farmer.cropMilestones.stageNowGrowing'));
    expect(onCropStatusChange).toHaveBeenCalledWith('GROWING');
  });

  it('BR-254: reverting the only completed milestone of a GROWING crop says it is back to Planned', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST_DONE], 'GROWING'));
    const onCropStatusChange = vi.fn();
    const tree = await mount(
      <CropMilestonesScreen crop={makeCrop()} onCropStatusChange={onCropStatusChange} />,
    );

    cropsApi.updateCropMilestone.mockResolvedValue({ ...FIRST, cropStatus: 'PLANNED' });
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST], 'PLANNED'));
    await press(tree, t('farmer.cropMilestones.markInProgressA11y'));

    expect(textOf(tree)).toContain(t('farmer.cropMilestones.stageNowPlanned'));
    expect(onCropStatusChange).toHaveBeenCalledWith('PLANNED');
  });

  it('BR-254: a tick that leaves the stage unchanged shows no stage notice and reports nothing', async () => {
    const middle = milestone({ id: 'm-3', templateId: null, sequenceOrder: 2, stageCode: 'STAGE_VEGETATIVE', stageName: 'Vegetative' });
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST_DONE, middle, LAST], 'GROWING'));
    const onCropStatusChange = vi.fn();
    const tree = await mount(
      <CropMilestonesScreen crop={makeCrop()} onCropStatusChange={onCropStatusChange} />,
    );

    const middleDone = { ...middle, status: 'COMPLETED' as const, completedOn: '2026-10-01' };
    cropsApi.updateCropMilestone.mockResolvedValue({ ...middleDone, cropStatus: 'GROWING' });
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST_DONE, middleDone, LAST], 'GROWING'));
    await press(tree, t('farmer.cropMilestones.markCompletedA11y'));

    expectNoStageNotice(textOf(tree));
    expect(onCropStatusChange).not.toHaveBeenCalled();
  });

  it('BR-254: 409 CROP_PLOT_ALREADY_GROWING explains why and leaves the milestone unticked', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST, LAST], 'PLANNED'));
    const onCropStatusChange = vi.fn();
    const tree = await mount(
      <CropMilestonesScreen crop={makeCrop({ cropStatus: 'PLANNED' })} onCropStatusChange={onCropStatusChange} />,
    );

    cropsApi.updateCropMilestone.mockRejectedValue(
      new ApiError({ type: 'about:blank', title: 'Conflict', status: 409, code: 'CROP_PLOT_ALREADY_GROWING' }),
    );
    await press(tree, t('farmer.cropMilestones.markCompletedA11y'));

    const text = textOf(tree);
    expect(text).toContain(t('farmer.cropMilestones.plotAlreadyGrowing'));
    expect(text).not.toContain(t('farmer.cropMilestones.updateError'));
    expectNoStageNotice(text);
    // Still unticked: the button offers "Mark Done" again, nothing is shown completed.
    expect(button(tree, t('farmer.cropMilestones.markCompletedA11y'))).toBeDefined();
    expect(button(tree, t('farmer.cropMilestones.markInProgressA11y'))).toBeUndefined();
    expect(text).toContain(t('farmer.cropMilestones.outcomePending'));
    expect(text).toContain(t('farmer.cropMilestones.doneBadge', { done: 0, total: 2 }));
    expect(text).toContain('0%');
    expect(onCropStatusChange).not.toHaveBeenCalled();
  });

  it('BR-254: any other failure still shows the generic update error, not the plot message', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST, LAST], 'PLANNED'));
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);

    cropsApi.updateCropMilestone.mockRejectedValue(
      new ApiError({ type: 'about:blank', title: 'Conflict', status: 409, code: 'CONFLICT' }),
    );
    await press(tree, t('farmer.cropMilestones.markCompletedA11y'));

    const text = textOf(tree);
    expect(text).toContain(t('farmer.cropMilestones.updateError'));
    expect(text).not.toContain(t('farmer.cropMilestones.plotAlreadyGrowing'));
  });

  it('BR-254: a response without cropStatus (older server) does not crash and announces nothing', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST, LAST]));
    const onCropStatusChange = vi.fn();
    const tree = await mount(
      <CropMilestonesScreen crop={makeCrop()} onCropStatusChange={onCropStatusChange} />,
    );

    cropsApi.updateCropMilestone.mockResolvedValue(FIRST_DONE);
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST_DONE, LAST]));
    await press(tree, t('farmer.cropMilestones.markCompletedA11y'));

    const text = textOf(tree);
    expect(text).toContain('50%');
    expect(text).not.toContain(t('farmer.cropMilestones.updateError'));
    expectNoStageNotice(text);
    expect(onCropStatusChange).not.toHaveBeenCalled();
  });

  it('BR-254: the next toggle clears the previous stage notice', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST, LAST], 'PLANNED'));
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);

    cropsApi.updateCropMilestone.mockResolvedValue({ ...FIRST_DONE, cropStatus: 'GROWING' });
    cropsApi.listCropMilestones.mockResolvedValue(list([FIRST_DONE, LAST], 'GROWING'));
    await press(tree, t('farmer.cropMilestones.markCompletedA11y'));
    expect(textOf(tree)).toContain(t('farmer.cropMilestones.stageNowGrowing'));

    // Ticking the (now selected) first milestone again fails: the old notice must not linger.
    cropsApi.updateCropMilestone.mockRejectedValue(new Error('offline'));
    await press(tree, t('farmer.cropMilestones.markInProgressA11y'));
    const text = textOf(tree);
    expect(text).not.toContain(t('farmer.cropMilestones.stageNowGrowing'));
    expect(text).toContain(t('farmer.cropMilestones.updateError'));
  });
});

describe('BR-254 strings: en/ta parity', () => {
  const NEW_KEYS = [...NOTICE_KEYS, 'farmer.cropMilestones.plotAlreadyGrowing'] as const;

  it('every new key exists, non-empty, in both catalogues and the Tamil differs from English', () => {
    const taCatalogue = ta as Record<string, string>;
    const enCatalogue = en as Record<string, string>;
    for (const key of NEW_KEYS) {
      expect(enCatalogue[key], `en ${key}`).toBeTruthy();
      expect(taCatalogue[key], `ta ${key}`).toBeTruthy();
      expect(taCatalogue[key], `ta ${key} is untranslated`).not.toBe(enCatalogue[key]);
    }
  });

  it('the English strings say what the brief asked for', () => {
    expect(t('farmer.cropMilestones.stageNowGrowing')).toBe('Crop is now Growing');
    expect(t('farmer.cropMilestones.stageNowHarvested')).toBe('Crop marked Harvested');
    expect(t('farmer.cropMilestones.plotAlreadyGrowing')).toBe(
      'Another crop is already growing in this zone. Mark its harvest milestone first.',
    );
  });
});
