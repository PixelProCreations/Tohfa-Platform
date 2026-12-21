/**
 * BR-45: Retire on a Farm Data > Diary card asks through the shared AdminConfirmDialog (never Alert.alert), and only
 * the confirm PATCHes the category isActive=false. Also pins the Add Crop popup's close X: inside the box, in the
 * title row at the right, with a 44 touch target and the produce.close label.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import type { Problem } from '@tohfa/shared-types';

const alertMock = vi.hoisted(() => vi.fn());
vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: alertMock },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
    Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Ellipse: 'Ellipse',
  Line: 'Line',
  Path: 'Path',
  Polyline: 'Polyline',
  Rect: 'Rect',
}));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

const hooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCreateCropMaster: vi.fn(),
  useCropMasterList: vi.fn(),
  useDeletePlatformEvent: vi.fn(),
  useDiaryCategoryList: vi.fn(),
  usePlatformEventList: vi.fn(),
  useUpdateCropMaster: vi.fn(),
  useUpdateDiaryCategory: vi.fn(),
}));
vi.mock('../api/produceHooks', () => hooks);

import { CropDataScreen } from '../screens/produce/CropDataScreen';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import { ApiError } from '../../../shell/api/client';
import { makeCan } from '../permissions/can';
import { setLocale, t } from '../i18n';
import { adminSpacing } from '../theme';

const mutation = { mutate: vi.fn(), isPending: false };
const retire = { mutateAsync: vi.fn() };

const LAND = {
  key: 'land_preparation',
  name: 'Land Preparation',
  nameTa: 'நில தயாரிப்பு',
  isActive: true,
  subActivities: [],
};
const DIARY = 'admin.diary_taxonomy.manage';

const byTestId = (tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const openDialog = (tree: renderer.ReactTestRenderer) => tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
async function press(node: ReactTestInstance | undefined): Promise<void> {
  expect(node, 'control not found').toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
}
async function mount(permissions: string[], segment: 'diary_activity' | 'crop_types' = 'diary_activity'): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <CropDataScreen can={makeCan(permissions)} initialSegment={segment} onBack={() => undefined} onNavigateToCreateEvent={() => undefined} />,
    );
  });
  return tree;
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  retire.mutateAsync.mockReset().mockResolvedValue({});
  hooks.useCropMasterList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.usePlatformEventList.mockReturnValue({ data: undefined, isLoading: false, isError: false });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
  hooks.useUpdateDiaryCategory.mockReturnValue(retire);
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [LAND] }, isLoading: false, isError: false, refetch: vi.fn() });
});

describe('BR-45: Retire on a Diary card goes through AdminConfirmDialog', () => {
  it('Retire opens a destructive confirm naming the category, sends nothing yet, and uses no Alert', async () => {
    const tree = await mount([DIARY]);
    expect(tree.root.findAllByType(AdminConfirmDialog)).toHaveLength(0);
    await press(byTestId(tree, 'diaryActivity.retire.land_preparation')[0]);
    const d = openDialog(tree)!;
    expect(d.props.title).toBe(t('produce.diary.retireTitle'));
    expect(d.props.message).toBe(t('produce.diary.retireBody', { name: 'Land Preparation' }));
    expect(d.props.destructive).toBe(true);
    expect(d.props.confirmLabel).toBe(t('produce.action.retire'));
    expect(d.props.cancelLabel).toBe(t('produce.cancel'));
    expect(retire.mutateAsync).not.toHaveBeenCalled();
    expect(alertMock).not.toHaveBeenCalled();
  });

  it('Cancel closes it and calls no API', async () => {
    const tree = await mount([DIARY]);
    await press(byTestId(tree, 'diaryActivity.retire.land_preparation')[0]);
    await act(async () => openDialog(tree)!.props.onCancel());
    expect(openDialog(tree)).toBeUndefined();
    expect(retire.mutateAsync).not.toHaveBeenCalled();
  });

  it('only Confirm PATCHes the category with isActive=false, then a success dialog names the category; OK closes it', async () => {
    const tree = await mount([DIARY]);
    await press(byTestId(tree, 'diaryActivity.retire.land_preparation')[0]);
    await act(async () => openDialog(tree)!.props.onConfirm());
    expect(retire.mutateAsync).toHaveBeenCalledTimes(1);
    expect(retire.mutateAsync).toHaveBeenCalledWith({ key: 'land_preparation', body: { isActive: false } });
    const done = openDialog(tree)!;
    expect(done, 'a success dialog must follow the retire').toBeDefined();
    expect(done.props.variant).toBe('success');
    expect(done.props.title).toBe(t('produce.diary.retiredDoneTitle'));
    expect(done.props.message).toBe(t('produce.diary.retiredDoneBody', { name: 'Land Preparation' }));
    expect(done.props.confirmLabel).toBe(t('produce.ok'));
    expect(done.props.onCancel).toBeUndefined();
    expect(done.props.hideCancel).toBe(true);
    await act(async () => done.props.onConfirm());
    expect(openDialog(tree)).toBeUndefined();
    expect(retire.mutateAsync).toHaveBeenCalledTimes(1);
    expect(alertMock).not.toHaveBeenCalled();
  });

  it('a failed retire shows the mapped error in a notice dialog (OK closes it) and does not pretend it worked', async () => {
    retire.mutateAsync.mockRejectedValueOnce(new ApiError({ type: 'about:blank', title: 'x', status: 422, code: 'VALIDATION_FAILED' } as Problem));
    const tree = await mount([DIARY]);
    await press(byTestId(tree, 'diaryActivity.retire.land_preparation')[0]);
    await act(async () => openDialog(tree)!.props.onConfirm());
    const d = openDialog(tree)!;
    expect(d.props.title).toBe(t('produce.error.title'));
    expect(d.props.message).toBe(t('admin.error.VALIDATION_FAILED'));
    expect(d.props.onCancel).toBeUndefined();
    await act(async () => d.props.onConfirm());
    expect(openDialog(tree)).toBeUndefined();
    expect(retire.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it('no dialog is mounted until Retire is pressed', async () => {
    const tree = await mount([DIARY]);
    expect(tree.root.findAllByType(AdminConfirmDialog)).toHaveLength(0);
  });

  it('the card status button is wired to the confirm flow, not to a stub (no handleRetireActivity left in CropDataScreen)', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../screens/produce/CropDataScreen.tsx'), 'utf8');
    expect(src).not.toContain('handleRetireActivity');
    expect(src).toMatch(/onRetire=\{\(\) => setRetireTarget\(category\)\}/);
  });

  it('without admin.diary_taxonomy.manage there is no card and so no Retire', async () => {
    const tree = await mount(['admin.crop_taxonomy.manage']);
    expect(byTestId(tree, 'diaryActivity.retire.land_preparation')).toHaveLength(0);
    expect(tree.root.findAllByType(AdminConfirmDialog)).toHaveLength(0);
  });
});

describe('BR-45: Activate on a retired Diary card (same flow, non-destructive)', () => {
  const RETIRED = { ...LAND, isActive: false };
  beforeEach(() => {
    hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [RETIRED] }, isLoading: false, isError: false, refetch: vi.fn() });
  });

  it('Activate opens a NON-destructive confirm with its own strings, sends nothing yet', async () => {
    const tree = await mount([DIARY]);
    expect(tree.root.findAllByType(AdminConfirmDialog)).toHaveLength(0);
    await press(byTestId(tree, 'diaryActivity.activate.land_preparation')[0]);
    const d = openDialog(tree)!;
    expect(d.props.title).toBe(t('produce.diary.activateTitle'));
    expect(d.props.message).toBe(t('produce.diary.activateBody', { name: 'Land Preparation' }));
    expect(d.props.destructive).toBeFalsy();
    expect(d.props.variant === undefined || d.props.variant === 'brand').toBe(true);
    expect(d.props.confirmLabel).toBe(t('produce.action.activate'));
    expect(d.props.cancelLabel).toBe(t('produce.cancel'));
    expect(retire.mutateAsync).not.toHaveBeenCalled();
  });

  it('Cancel sends nothing', async () => {
    const tree = await mount([DIARY]);
    await press(byTestId(tree, 'diaryActivity.activate.land_preparation')[0]);
    await act(async () => openDialog(tree)!.props.onCancel());
    expect(openDialog(tree)).toBeUndefined();
    expect(retire.mutateAsync).not.toHaveBeenCalled();
  });

  it('Confirm PATCHes isActive=true, then a success dialog (activated wording); OK closes it', async () => {
    const tree = await mount([DIARY]);
    await press(byTestId(tree, 'diaryActivity.activate.land_preparation')[0]);
    await act(async () => openDialog(tree)!.props.onConfirm());
    expect(retire.mutateAsync).toHaveBeenCalledTimes(1);
    expect(retire.mutateAsync).toHaveBeenCalledWith({ key: 'land_preparation', body: { isActive: true } });
    const done = openDialog(tree)!;
    expect(done.props.variant).toBe('success');
    expect(done.props.title).toBe(t('produce.diary.activatedDoneTitle'));
    expect(done.props.message).toBe(t('produce.diary.activatedDoneBody', { name: 'Land Preparation' }));
    expect(done.props.hideCancel).toBe(true);
    await act(async () => done.props.onConfirm());
    expect(openDialog(tree)).toBeUndefined();
  });

  it('a failed activate shows the mapped error dialog, not the success one', async () => {
    retire.mutateAsync.mockRejectedValueOnce(new ApiError({ type: 'about:blank', title: 'x', status: 422, code: 'VALIDATION_FAILED' } as Problem));
    const tree = await mount([DIARY]);
    await press(byTestId(tree, 'diaryActivity.activate.land_preparation')[0]);
    await act(async () => openDialog(tree)!.props.onConfirm());
    const d = openDialog(tree)!;
    expect(d.props.title).toBe(t('produce.error.title'));
    expect(d.props.message).toBe(t('admin.error.VALIDATION_FAILED'));
  });
});

describe('Popup close X sits inside the box (Add Crop popup)', () => {
  const ancestors = (n: ReactTestInstance): ReactTestInstance[] => {
    const out: ReactTestInstance[] = [];
    for (let p = n.parent; p !== null; p = p.parent) out.push(p);
    return out;
  };

  it('the X is inside the card, in the same row as the title (title left, X right), 44 touch, produce.close label', async () => {
    const tree = await mount(['admin.crop_taxonomy.manage'], 'crop_types');
    const cta = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.findAll((c) => (c.type as unknown) === 'Text' && c.children.includes(t('produce.cta.addCropType'))).length > 0)[0];
    await press(cta);
    const x = byTestId(tree, 'cropData.addCropModal.close')[0]!;
    expect(x.props.accessibilityLabel).toBe(t('produce.close'));
    expect(x.props.hitSlop).toBeGreaterThanOrEqual(adminSpacing.md);
    const title = tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.children.includes(t('produce.addCrop.titleAdd')))[0]!;
    // The title and the X share one row...
    const row = title.parent!;
    expect(ancestors(x)).toContain(row);
    const rowStyle = row.props.style as Record<string, unknown>;
    expect(rowStyle['flexDirection']).toBe('row');
    expect(rowStyle['justifyContent']).toBe('space-between');
    expect(rowStyle['alignItems']).toBe('center');
    // ...and that row is inside the card, which also holds the Save button (so the X is not on the backdrop).
    const card = row.parent!;
    expect(card.findAll((n) => n === x)).toHaveLength(1);
    expect(card.findAll((n) => (n.type as unknown) === 'Text' && n.children.includes(t('produce.save'))).length).toBeGreaterThan(0);
    // The overlay (backdrop) is the card's parent; the X is not one of its direct children.
    expect(card.parent!.children).not.toContain(x);
  });
});
