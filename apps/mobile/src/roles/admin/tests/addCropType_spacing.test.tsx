/**
 * Add / Edit Crop Type spacing, owner 12/8 (second pass): in Section 1 the "Crop category *" label looked crammed
 * under the Crop Name box and over its picker (the Crop Code field and its helper line were removed, BR-257k), the "Crop Description" label and box looked squeezed, and the
 * upload controls looked off. The margins were already lg above / sm below; what made the text collide was the line
 * box: fieldLabel, helperText and the picker text spread adminType.caption (a 10px style, 14 line height) and then
 * raised only the font size, so 12px Poppins sat in a 14px line. Pinned here, for all four sections:
 *   - every field label keeps lg above and sm below AND a line box taller than its glyphs (line height >= 1.3 x size (the body token ratio));
 *   - a helper line is separated from the next label by the next label's lg margin, with no negative margin anywhere;
 *   - the multiline box (description) has a roomy minHeight from the token scale and token paddings (the Notes box
 *     was removed by the owner 12/9);
 *   - the Section 1 crop image box spans the card and keeps its helper sm below. (The notes-row image and
 *     document upload buttons were removed by the owner 12/8; the Section 1 control is the only upload, BR-263.)
 * StyleSheet.create is the identity here, so a node's style prop holds the real style objects.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: () => undefined },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
    Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

const hooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCreateCropMaster: vi.fn(),
  useUpdateCropMaster: vi.fn(),
  useCropGrowthPatterns: vi.fn(),
  useCropAttributeOptions: vi.fn(),
  // BR-307: Edit mounts the Reference values card; it stays in its loading state here (own tests: cropReference_section).
  useCropReferenceValues: vi.fn(() => ({ data: undefined, isError: false, refetch: vi.fn() })),
  usePutCropReferenceValues: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));
vi.mock('../api/produceHooks', () => hooks);

import { AddCropTypeScreen } from '../screens/produce/AddCropTypeScreen';
import { makeCan } from '../permissions/can';
import { setLocale, t } from '../i18n';
import { adminSpacing } from '../theme';
import { UPLOAD_MAX_MEBIBYTES } from '@tohfa/shared-types';
import { tokens } from '@tohfa/design-tokens';

type Style = Record<string, unknown>;
const PATTERNS = [
  { key: 'pods', name: 'Pods', nameTa: null, sortOrder: 5, stages: [
    { name: 'Sowing', nameTa: null, sortOrder: 1 },
    { name: 'Flowering', nameTa: null, sortOrder: 2 },
    { name: 'Pod picking', nameTa: null, sortOrder: 3 },
  ] },
];
const mutation = { mutate: vi.fn(), isPending: false };

function flat(style: unknown): Style {
  if (!style) return {};
  if (Array.isArray(style)) return style.reduce<Style>((acc, s) => ({ ...acc, ...flat(s) }), {});
  return style as Style;
}
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
const LINE_BOX_RATIO = 1.3;
/** Large enough for a 3-line description; the token scale's page step doubled (also the warehouse expense notes box). */
const TEXTAREA_MIN_HEIGHT = adminSpacing.page * 2;

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  const found = tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
  expect(found.length, `testID ${id}`).toBe(1);
  return found[0]!;
}
function textNode(tree: renderer.ReactTestRenderer, text: string): ReactTestInstance {
  const found = tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.children.filter((c) => typeof c === 'string').join('') === text);
  expect(found.length, `Text "${text}"`).toBeGreaterThan(0);
  return found[0]!;
}
function sibling(node: ReactTestInstance, offset: number): ReactTestInstance {
  const kids = node.parent!.children.filter((c): c is ReactTestInstance => typeof c !== 'string');
  const s = kids[kids.indexOf(node) + offset];
  expect(s, 'sibling').toBeDefined();
  return s!;
}
/** The label Text above a control (the control itself, or the row that holds a picker). */
const labelAbove = (control: ReactTestInstance): ReactTestInstance => sibling(control, -1);
const expectLineBoxFitsGlyphs = (style: unknown, what: string): void => {
  const s = flat(style);
  expect(num(s.lineHeight), `${what}: line height`).toBeGreaterThanOrEqual(num(s.fontSize) * LINE_BOX_RATIO);
};

async function mount(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<AddCropTypeScreen can={makeCan(['admin.crop_taxonomy.manage'])} onBack={() => undefined} />);
  });
  return tree;
}

beforeEach(() => {
  setLocale('en');
  mutation.mutate.mockReset();
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCropGrowthPatterns.mockReturnValue({ data: { items: PATTERNS }, isLoading: false, isError: false });
  hooks.useCropAttributeOptions.mockReturnValue({
    data: { botanicalNames: [], families: [], classifications: [], varieties: [] },
    isLoading: false,
    isError: false,
  });
});

describe('Section 1: Crop category sits clear of the Crop Name box and its picker', () => {
  it('the category label is at least lg below the Crop Name box, which is the node right above it', async () => {
    const tree = await mount();
    const row = byTestId(tree, 'addCrop.select.category').parent!;
    const label = labelAbove(row);
    expect(sibling(label, -1)).toBe(byTestId(tree, 'addCrop.input.name'));
    expect(num(flat(label.props.style).marginTop)).toBeGreaterThanOrEqual(adminSpacing.lg);
  });

  it('the label is sm above the picker row and the picker adds no margin of its own', async () => {
    const tree = await mount();
    const select = byTestId(tree, 'addCrop.select.category');
    const label = flat(labelAbove(select.parent!).props.style);
    expect(label.marginBottom).toBe(adminSpacing.sm);
    expect(flat(select.props.style).marginTop).toBeUndefined();
    expect(flat(select.parent!.props.style).marginTop).toBeUndefined();
  });

  it('BR-257k: the Crop Code row and its Generate button are gone', async () => {
    const tree = await mount();
    for (const id of ['addCrop.input.code', 'addCrop.generate']) {
      expect(tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id), id).toHaveLength(0);
    }
  });
});

describe('every label, helper line and picker text has a line box taller than its glyphs', () => {
  it('field labels (all four sections), helper lines and the picker placeholder', async () => {
    const tree = await mount();
    const labelStyle = labelAbove(byTestId(tree, 'addCrop.input.name')).props.style;
    const labels = tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.props.style === labelStyle);
    // name, category, local name, description, 4 botanical, 5 growing, growth pattern (the Notes label went with its
    // box, owner 12/9). BR-264: a new crop starts with no stage rows (they come from the picked pattern), so the old 7
    // fixed stage labels are not counted; the stage rows' labels are pinned in the BR-264 block below.
    expect(labels.length).toBeGreaterThanOrEqual(14);
    expectLineBoxFitsGlyphs(labelStyle, 'field label');
    expectLineBoxFitsGlyphs(textNode(tree, t('produce.addCrop.stagesHint')).props.style, 'stages helper');
    expectLineBoxFitsGlyphs(textNode(tree, t('produce.addCrop.categoryPlaceholder')).props.style, 'picker placeholder');
  });

  it('every field label in the form is lg above and sm below', async () => {
    const tree = await mount();
    const labelStyle = labelAbove(byTestId(tree, 'addCrop.input.name')).props.style;
    for (const label of tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.props.style === labelStyle)) {
      expect(flat(label.props.style).marginTop).toBe(adminSpacing.lg);
      expect(flat(label.props.style).marginBottom).toBe(adminSpacing.sm);
    }
  });
});

describe('Section 1: Crop Description has air above and a roomy box', () => {
  it('the description label is at least lg below the Local / Alternative Name box and sm above its own', async () => {
    const tree = await mount();
    const box = byTestId(tree, 'addCrop.input.description');
    const label = labelAbove(box);
    expect(textOf(label)).toBe(t('produce.addCrop.description'));
    expect(sibling(label, -1)).toBe(byTestId(tree, 'addCrop.input.localName'));
    expect(num(flat(label.props.style).marginTop)).toBeGreaterThanOrEqual(adminSpacing.lg);
    expect(flat(label.props.style).marginBottom).toBe(adminSpacing.sm);
  });

  it.each(['addCrop.input.description'])('%s: minHeight from the token scale, token paddings, text starts at the top', async (id) => {
    const tree = await mount();
    const s = flat(byTestId(tree, id).props.style);
    expect(s.height).toBeUndefined();
    expect(num(s.minHeight)).toBeGreaterThanOrEqual(TEXTAREA_MIN_HEIGHT);
    expect(s.paddingVertical).toBe(adminSpacing.sm);
    expect(s.paddingHorizontal).toBe(adminSpacing.sm);
    expect(s.textAlignVertical).toBe('top');
    expectLineBoxFitsGlyphs(s, id);
  });
});

describe('the Notes box is gone (owner 12/9)', () => {
  it('no notes input, so the stages card is the last card before Save / Cancel', async () => {
    const tree = await mount();
    expect(tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'addCrop.input.notes')).toHaveLength(0);
    const total = byTestId(tree, 'addCrop.total');
    const stagesCard = total.parent!.parent!;
    const btnRow = byTestId(tree, 'addCrop.save').parent!;
    // The button row follows the stages card directly and keeps its own md top margin.
    expect(sibling(stagesCard, 1)).toBe(btnRow);
    expect(flat(btnRow.props.style).marginTop).toBe(adminSpacing.md);
  });
});

describe('upload controls: the Section 1 crop image box only', () => {
  it('the notes-row image and document upload buttons are gone', async () => {
    const tree = await mount();
    for (const id of ['addCrop.upload.image', 'addCrop.upload.document']) {
      expect(tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id), id).toHaveLength(0);
    }
  });

  it('the Section 1 dashed box spans the card width and keeps its helper sm below', async () => {
    const tree = await mount();
    const box = flat(byTestId(tree, 'addCrop.upload.box').parent!.props.style);
    expect(box.alignSelf === undefined || box.alignSelf === 'stretch').toBe(true);
    expect(box.width).toBeUndefined();
    expect(box.borderStyle).toBe('dashed');
    const hint = textNode(tree, t('produce.addCrop.image.hint', { maxMb: UPLOAD_MAX_MEBIBYTES }));
    expect(flat(hint.props.style).marginTop).toBe(adminSpacing.sm);
    expectLineBoxFitsGlyphs(hint.props.style, 'upload hint');
  });
});

const textOf = (n: ReactTestInstance): string =>
  n.findAll((c) => (c.type as unknown) === 'Text').flatMap((c) => c.children.filter((x): x is string => typeof x === 'string')).join('');

describe('BR-264: the growth pattern picker and the editable stage rows keep the field rhythm', () => {
  async function mountWithStages(): Promise<renderer.ReactTestRenderer> {
    const tree = await mount();
    await act(async () => {
      (byTestId(tree, 'addCrop.select.growthPattern').props.onPress as () => void)();
    });
    await act(async () => {
      (byTestId(tree, 'addCrop.option.pods').props.onPress as () => void)();
    });
    return tree;
  }

  it('the Growth pattern label is a field label, lg above and sm above its picker', async () => {
    const tree = await mountWithStages();
    const nameLabelStyle = labelAbove(byTestId(tree, 'addCrop.input.name')).props.style;
    const label = labelAbove(byTestId(tree, 'addCrop.select.growthPattern').parent!);
    expect(label.props.style).toBe(nameLabelStyle);
    expect(textOf(label)).toBe(t('produce.addCrop.growthPattern'));
  });

  it('every stage row has its own "Stage n" field label right above it, lg above and sm below', async () => {
    const tree = await mountWithStages();
    const nameLabelStyle = labelAbove(byTestId(tree, 'addCrop.input.name')).props.style;
    for (const i of [0, 1, 2]) {
      const rowView = byTestId(tree, `addCrop.stage.${i}.name`).parent!;
      expect(byTestId(tree, `addCrop.stage.${i}.days`).parent).toBe(rowView);
      const label = labelAbove(rowView);
      expect(label.props.style, `stage ${i} label`).toBe(nameLabelStyle);
      expect(textOf(label)).toBe(t('produce.addCrop.stages.rowLabel', { n: i + 1 }));
      expect(flat(label.props.style).marginTop).toBe(adminSpacing.lg);
      expect(flat(label.props.style).marginBottom).toBe(adminSpacing.sm);
      expect(flat(rowView.props.style).marginTop).toBeUndefined();
    }
    // name, category, local name, description, 4 botanical, 5 growing, growth pattern, 3 stages (no Notes, owner 12/9)
    expect(tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.props.style === nameLabelStyle).length).toBeGreaterThanOrEqual(17);
  });

  it('stage inputs use the form input style (minHeight, no fixed height)', async () => {
    const tree = await mountWithStages();
    for (const id of ['addCrop.stage.0.name', 'addCrop.stage.0.days']) {
      const s = flat(byTestId(tree, id).props.style);
      expect(s.height, id).toBeUndefined();
      expect(num(s.minHeight), id).toBeGreaterThanOrEqual(42);
      expect(s.paddingHorizontal, id).toBe(adminSpacing.sm);
    }
  });

  it('move up / down / remove are buttons with a label and at least a minTouchTarget hit area', async () => {
    const tree = await mountWithStages();
    for (const c of ['up', 'down', 'remove']) {
      const btn = byTestId(tree, `addCrop.stage.1.${c}`);
      expect(btn.props.accessibilityRole).toBe('button');
      expect(typeof btn.props.accessibilityLabel).toBe('string');
      expect(btn.props.accessibilityLabel.length).toBeGreaterThan(0);
      const s = flat(btn.props.style);
      expect(num(s.minWidth), c).toBeGreaterThanOrEqual(tokens.size.minTouchTarget);
      expect(num(s.minHeight), c).toBeGreaterThanOrEqual(tokens.size.minTouchTarget);
    }
  });

  it('"+ Add stage" uses the same outline button look as "+ Add"', async () => {
    const tree = await mountWithStages();
    const add = byTestId(tree, 'addCrop.addStage');
    const plusAdd = byTestId(tree, 'addCrop.add.family');
    expect(flat(add.props.style).borderColor).toBe(flat(plusAdd.props.style).borderColor);
    expect(flat(add.props.style).minHeight).toBe(flat(plusAdd.props.style).minHeight);
    expect(textOf(add)).toBe(t('produce.addCrop.stages.add'));
    expect(add.props.accessibilityRole).toBe('button');
  });
});

describe('source guard: Add Crop Type styles', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../screens/produce/AddCropTypeScreen.tsx'), 'utf8');
  const block = src.slice(src.indexOf('StyleSheet.create('));
  it('no negative margins, no absolute positioning except the modal dismiss layer', () => {
    expect(block).not.toMatch(/margin\w*: -/);
    expect(block.match(/position: 'absolute'/g) ?? []).toHaveLength(0);
  });
  it('multiline boxes take their paddings and gaps from adminSpacing', () => {
    for (const name of ['textArea']) {
      const body = block.slice(block.indexOf(`\n  ${name}: {`)).split('\n  },')[0]!;
      expect(body, name).not.toMatch(/(?:padding\w*|gap|margin\w*): \d/);
    }
  });
});
