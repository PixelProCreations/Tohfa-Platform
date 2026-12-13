/**
 * Owner decision 2026-12-14 ("yes for 1 2 3"), farmer Crop Milestones screen:
 *  1. The "TARGET DELIVERABLE" label reads "What to achieve", and the whole box
 *     is hidden when the stage has no description (no "—" placeholder box).
 *  2. The target line never says "Day —": date only when the stage has no day
 *     count, day only when there is no date, hidden when it has neither.
 *  3. The farmer can write, change and clear the Field Observation note through
 *     the existing milestone PATCH (`notes`), except on a closed (HARVESTED)
 *     crop, which stays a read-only history like Crop Detail and Inputs.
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
  TextInput: 'TextInput',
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
import { en, setLocale, t } from '../../../i18n/farmer';
import ta from '../../../i18n/farmer.ta.json';

const CROP_ID = '50000000-0000-4000-8000-000000000001';
/** The server's limit (crop-milestones.schema.ts updateMilestoneBody.notes). */
const NOTES_MAX = 2000;

function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}

function textNodes(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAllByType('Text' as unknown as React.ElementType)
    .map((n) => renderedText(n.children as unknown as ReactTestRendererJSON[]).join(''));
}

function textOf(tree: renderer.ReactTestRenderer): string {
  return textNodes(tree).join('\n');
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

function template(overrides: Partial<CropMilestoneTemplateResponse> = {}): CropMilestoneTemplateResponse {
  return {
    id: 'tmpl-1',
    cropMasterId: null,
    stageCode: 'STAGE_SOWING',
    stageName: 'Sowing & Germination',
    description: 'Seed sowing and initial sprout emergence',
    sequenceOrder: 1,
    expectedDaysAfterPlanting: 7,
    ...overrides,
  };
}

function list(items: CropMilestoneResponse[], cropStatus?: FarmCropStatus): CropMilestonesListResponse {
  const completedCount = items.filter((m) => m.status === 'COMPLETED').length;
  return {
    items,
    totalCount: items.length,
    completedCount,
    progressPct: items.length === 0 ? 0 : Math.round((completedCount / items.length) * 100),
    ...(cropStatus !== undefined ? { cropStatus } : {}),
  };
}

function touchables(tree: renderer.ReactTestRenderer) {
  return tree.root.findAllByType('TouchableOpacity' as unknown as React.ElementType);
}

function button(tree: renderer.ReactTestRenderer, label: string) {
  return touchables(tree).find((b) => b.props['accessibilityLabel'] === label);
}

function byTestId(tree: renderer.ReactTestRenderer, testID: string) {
  return tree.root.findAll((n) => n.props['testID'] === testID && typeof n.type === 'string');
}

function noteInput(tree: renderer.ReactTestRenderer) {
  return tree.root.findAllByType('TextInput' as unknown as React.ElementType)[0];
}

async function press(tree: renderer.ReactTestRenderer, label: string): Promise<void> {
  const b = button(tree, label);
  expect(b, `button "${label}"`).toBeDefined();
  expect(b!.props['disabled']).not.toBe(true);
  await act(async () => {
    (b!.props['onPress'] as () => void)();
  });
  await settle();
}

async function typeNote(tree: renderer.ReactTestRenderer, text: string): Promise<void> {
  const input = noteInput(tree);
  expect(input, 'note input').toBeDefined();
  await act(async () => {
    (input!.props['onChangeText'] as (v: string) => void)(text);
  });
}

const ADD_NOTE = () => t('farmer.cropMilestones.noteAdd');
const EDIT_NOTE = () => t('farmer.cropMilestones.noteEdit');
const SAVE = () => t('farmer.common.save');
const CANCEL = () => t('farmer.common.cancel');

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  cropsApi.listCropMilestones.mockResolvedValue(list([milestone()], 'GROWING'));
  cropsApi.listCropMilestoneTemplates.mockResolvedValue([template()]);
  cropsApi.getFarmCrop.mockResolvedValue({
    id: CROP_ID,
    cropMasterId: 'master-beans',
    expectedHarvestOn: '2026-12-05',
  } as unknown as FarmCropResponse);
});

describe('owner 2026-12-14: "What to achieve" box', () => {
  it('owner 2026-12-14: the TARGET DELIVERABLE label is renamed to "What to achieve" (Tamil updated too)', async () => {
    expect(en['farmer.cropMilestones.targetDeliverable']).toBe('What to achieve');
    expect(ta['farmer.cropMilestones.targetDeliverable']).toBe('என்ன சாதிக்க வேண்டும்');

    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    const text = textOf(tree);
    expect(text).toContain('What to achieve');
    expect(text).not.toContain('TARGET DELIVERABLE');
  });

  it('owner 2026-12-14: the box is shown with the stage description when there is one', async () => {
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    const text = textOf(tree);
    expect(text).toContain(t('farmer.cropMilestones.targetDeliverable'));
    expect(text).toContain('Seed sowing and initial sprout emergence');
  });

  it.each([
    ['null', null],
    ['empty', ''],
    ['blank', '   '],
  ])('owner 2026-12-14: the box is hidden when the description is %s; Recorded outcome stays', async (_label, description) => {
    cropsApi.listCropMilestoneTemplates.mockResolvedValue([template({ description })]);
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    const nodes = textNodes(tree);
    expect(nodes.join('\n')).not.toContain(t('farmer.cropMilestones.targetDeliverable'));
    expect(nodes).not.toContain('—');
    expect(nodes).toContain(t('farmer.cropMilestones.recordedOutcome'));
    expect(nodes).toContain(t('farmer.cropMilestones.outcomePending'));
  });

  it('owner 2026-12-14: the box is hidden when the milestone has no template at all', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([milestone({ templateId: null })], 'GROWING'));
    cropsApi.listCropMilestoneTemplates.mockResolvedValue([]);
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    expect(textOf(tree)).not.toContain(t('farmer.cropMilestones.targetDeliverable'));
  });
});

describe('owner 2026-12-14: target line', () => {
  it('owner 2026-12-14: day and date -> "Target: Day 7 · 2 Sep 2026"', async () => {
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    expect(textOf(tree)).toContain('Target: Day 7 · 2 Sep 2026');
  });

  it('owner 2026-12-14: no day count -> date only ("Target: 2 Sep 2026"), never "Day —"', async () => {
    cropsApi.listCropMilestoneTemplates.mockResolvedValue([template({ expectedDaysAfterPlanting: null })]);
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    const text = textOf(tree);
    expect(text).toContain('Target: 2 Sep 2026');
    expect(text).not.toContain('Day —');
    expect(text).not.toMatch(/Target: Day/);
  });

  it('owner 2026-12-14: no template at all -> date only, never "Day —"', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([milestone({ templateId: null })], 'GROWING'));
    cropsApi.listCropMilestoneTemplates.mockResolvedValue([]);
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    const text = textOf(tree);
    expect(text).toContain('Target: 2 Sep 2026');
    expect(text).not.toContain('Day —');
  });

  it('owner 2026-12-14: no date -> day only ("Target: Day 7"), never "· —"', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([milestone({ targetDate: null })], 'GROWING'));
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    const nodes = textNodes(tree);
    expect(nodes).toContain('Target: Day 7');
    expect(nodes.join('\n')).not.toContain('· —');
  });

  it('owner 2026-12-14: neither a day count nor a date -> the target line is hidden', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(
      list([milestone({ templateId: null, targetDate: null })], 'GROWING'),
    );
    cropsApi.listCropMilestoneTemplates.mockResolvedValue([]);
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    const nodes = textNodes(tree);
    expect(nodes.join('\n')).not.toContain('Target:');
    expect(nodes.join('\n')).not.toContain('Day —');
    // (The crop title "Beans — Ooty Local" carries its own dash, so look for a bare "—" line.)
    expect(nodes).not.toContain('—');
  });

  it('owner 2026-12-14: the new target wordings exist in English and Tamil', () => {
    for (const key of ['farmer.cropMilestones.targetDateOnly', 'farmer.cropMilestones.targetDayOnly'] as const) {
      expect(en[key], key).toBeTruthy();
      expect((ta as Record<string, string>)[key], key).toBeTruthy();
    }
  });
});

describe('owner 2026-12-14: Field Observation note is editable', () => {
  it('owner 2026-12-14: "Add note" enters edit mode with an empty box, the placeholder and a counter', async () => {
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    expect(noteInput(tree)).toBeUndefined();

    await press(tree, ADD_NOTE());
    const input = noteInput(tree);
    expect(input).toBeDefined();
    expect(input!.props['value']).toBe('');
    expect(input!.props['multiline']).toBe(true);
    expect(input!.props['placeholder']).toBe(t('farmer.cropMilestones.notePlaceholder'));
    expect(input!.props['accessibilityLabel']).toBe(t('farmer.cropMilestones.noteInputA11y'));
    expect(textOf(tree)).toContain(t('farmer.cropMilestones.noteCounter', { count: 0, max: NOTES_MAX }));
    expect(button(tree, SAVE())).toBeDefined();
    expect(button(tree, CANCEL())).toBeDefined();
  });

  it('owner 2026-12-14: tapping the saved note text enters edit mode with the note filled in', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([milestone({ notes: 'Leaves curling' })], 'GROWING'));
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    expect(textOf(tree)).toContain('Leaves curling');

    const noteText = byTestId(tree, 'cropMilestones.noteText')[0];
    expect(noteText, 'tappable note text').toBeDefined();
    await act(async () => {
      (noteText!.props['onPress'] as () => void)();
    });
    expect(noteInput(tree)!.props['value']).toBe('Leaves curling');
  });

  it('owner 2026-12-14: Save sends the trimmed notes through the milestone update API and shows the new text', async () => {
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    await press(tree, ADD_NOTE());
    await typeNote(tree, '  Seedlings up, even rows  ');

    cropsApi.updateCropMilestone.mockResolvedValue({
      ...milestone({ notes: 'Seedlings up, even rows' }),
      cropStatus: 'GROWING',
    });
    await press(tree, SAVE());

    expect(cropsApi.updateCropMilestone).toHaveBeenCalledTimes(1);
    expect(cropsApi.updateCropMilestone).toHaveBeenCalledWith(CROP_ID, 'm-1', { notes: 'Seedlings up, even rows' });
    expect(noteInput(tree)).toBeUndefined();
    const text = textOf(tree);
    expect(text).toContain('Seedlings up, even rows');
    expect(text).not.toContain(t('farmer.cropMilestones.noNote'));
    // The note now exists, so the action reads "Edit note".
    expect(button(tree, EDIT_NOTE())).toBeDefined();
  });

  it('owner 2026-12-14: saving an empty box clears the note to null', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([milestone({ notes: 'Old note' })], 'GROWING'));
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    await press(tree, EDIT_NOTE());
    await typeNote(tree, '   ');

    cropsApi.updateCropMilestone.mockResolvedValue({ ...milestone({ notes: null }), cropStatus: 'GROWING' });
    await press(tree, SAVE());

    expect(cropsApi.updateCropMilestone).toHaveBeenCalledWith(CROP_ID, 'm-1', { notes: null });
    const text = textOf(tree);
    expect(text).not.toContain('Old note');
    expect(text).toContain(t('farmer.cropMilestones.noNote'));
  });

  it('owner 2026-12-14: Cancel leaves the saved note unchanged and sends nothing', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(list([milestone({ notes: 'Old note' })], 'GROWING'));
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    await press(tree, EDIT_NOTE());
    await typeNote(tree, 'Changed my mind');
    await press(tree, CANCEL());

    expect(cropsApi.updateCropMilestone).not.toHaveBeenCalled();
    expect(noteInput(tree)).toBeUndefined();
    expect(textOf(tree)).toContain('Old note');
  });

  it('owner 2026-12-14: a failed save keeps the typed text, says so, and Retry saves it', async () => {
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    await press(tree, ADD_NOTE());
    await typeNote(tree, 'Aphids on the lower leaves');

    cropsApi.updateCropMilestone.mockRejectedValueOnce(new Error('network down'));
    await press(tree, SAVE());

    // Still editing, nothing lost, and the failure is said out loud.
    expect(noteInput(tree)!.props['value']).toBe('Aphids on the lower leaves');
    expect(textOf(tree)).toContain(t('farmer.cropMilestones.noteSaveError'));
    expect(cropsApi.updateCropMilestone).toHaveBeenCalledTimes(1);

    cropsApi.updateCropMilestone.mockResolvedValueOnce({
      ...milestone({ notes: 'Aphids on the lower leaves' }),
      cropStatus: 'GROWING',
    });
    await press(tree, t('farmer.cropMilestones.retry'));

    expect(cropsApi.updateCropMilestone).toHaveBeenCalledTimes(2);
    expect(cropsApi.updateCropMilestone).toHaveBeenLastCalledWith(CROP_ID, 'm-1', {
      notes: 'Aphids on the lower leaves',
    });
    expect(noteInput(tree)).toBeUndefined();
    const text = textOf(tree);
    expect(text).toContain('Aphids on the lower leaves');
    expect(text).not.toContain(t('farmer.cropMilestones.noteSaveError'));
  });

  it('owner 2026-12-14: Save shows a busy state and cannot be pressed twice while saving', async () => {
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    await press(tree, ADD_NOTE());
    await typeNote(tree, 'Flowers opening');

    let resolveSave!: (v: unknown) => void;
    cropsApi.updateCropMilestone.mockReturnValueOnce(new Promise((r) => (resolveSave = r)));
    await act(async () => {
      (button(tree, SAVE())!.props['onPress'] as () => void)();
    });

    const save = button(tree, SAVE())!;
    expect(save.props['disabled']).toBe(true);
    expect(save.props['accessibilityState']).toMatchObject({ busy: true });
    await act(async () => {
      (save.props['onPress'] as () => void)();
    });
    expect(cropsApi.updateCropMilestone).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSave({ ...milestone({ notes: 'Flowers opening' }), cropStatus: 'GROWING' });
    });
    await settle();
    expect(textOf(tree)).toContain('Flowers opening');
  });

  it('owner 2026-12-14: a closed (HARVESTED) crop shows the note read-only, with no edit control', async () => {
    cropsApi.listCropMilestones.mockResolvedValue(
      list([milestone({ status: 'COMPLETED', completedOn: '2026-09-03', notes: 'Good harvest' })], 'HARVESTED'),
    );
    const tree = await mount(<CropMilestonesScreen crop={makeCrop({ cropStatus: 'HARVESTED' })} />);

    expect(textOf(tree)).toContain('Good harvest');
    expect(button(tree, ADD_NOTE())).toBeUndefined();
    expect(button(tree, EDIT_NOTE())).toBeUndefined();
    expect(byTestId(tree, 'cropMilestones.noteText')).toHaveLength(0);
    expect(noteInput(tree)).toBeUndefined();
  });

  it('owner 2026-12-14: the note box enforces the server limit (2000 characters)', async () => {
    const tree = await mount(<CropMilestonesScreen crop={makeCrop()} />);
    await press(tree, ADD_NOTE());
    expect(noteInput(tree)!.props['maxLength']).toBe(NOTES_MAX);

    await typeNote(tree, 'a'.repeat(NOTES_MAX + 100));
    expect((noteInput(tree)!.props['value'] as string).length).toBe(NOTES_MAX);
    expect(textOf(tree)).toContain(t('farmer.cropMilestones.noteCounter', { count: NOTES_MAX, max: NOTES_MAX }));

    cropsApi.updateCropMilestone.mockResolvedValue({ ...milestone({ notes: 'a'.repeat(NOTES_MAX) }), cropStatus: 'GROWING' });
    await press(tree, SAVE());
    const body = cropsApi.updateCropMilestone.mock.calls[0]?.[2] as { notes: string };
    expect(body.notes).toHaveLength(NOTES_MAX);
  });

  it('owner 2026-12-14: the note strings exist in English and Tamil', () => {
    const keys = [
      'farmer.cropMilestones.noteAdd',
      'farmer.cropMilestones.noteEdit',
      'farmer.cropMilestones.notePlaceholder',
      'farmer.cropMilestones.noteInputA11y',
      'farmer.cropMilestones.noteCounter',
      'farmer.cropMilestones.noteSaveError',
      'farmer.cropMilestones.noteSaving',
      'farmer.cropMilestones.noteTapToEditHint',
    ] as const;
    for (const key of keys) {
      expect(en[key], key).toBeTruthy();
      expect((ta as Record<string, string>)[key], key).toBeTruthy();
    }
  });
});
