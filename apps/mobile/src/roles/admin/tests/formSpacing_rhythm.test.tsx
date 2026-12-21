/**
 * Form spacing, owner 12/8: "no proper spacing at all, everything is overlapping and squeezed; refer my design
 * branch for spacing". The design branch's own reference form is CreateEventScreen: a field is a GROUP (label +
 * control, gap xs) and groups are md apart. Pinned here for the two ported forms (Add / Edit Crop Type, and the
 * Farm Records form Farm Data opens, every tab and every Livestock step):
 *   - a field label sits sm above its control and lg below the previous group (owner 12/8: more air for headers);
 *   - every card opens with a label, and the card's top padding plus that label's top margin is xl, so the first
 *     header has air under the card edge;
 *   - a helper text sits sm under its control and adds nothing below (the next label brings the lg);
 *   - single-line inputs use minHeight, not a fixed height (large font scales must not clip);
 *   - buttons in one row (Save Crop / Cancel, Back / Next) share one top edge and one height, and a lone Save /
 *     Next starts the same distance below its card as a row does.
 * Also: the Farm Data crop card's line 1 shows the server crop code (CRP-001), not the slug; the Plants /
 * Livestock / Assets no-access lines (which replaced their placeholders) have padding; no hex colour in the changed style blocks.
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
    BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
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
  useCreateDiaryActivities: vi.fn(),
  useCropMasterList: vi.fn(),
  useDeletePlatformEvent: vi.fn(),
  useDiaryCategoryList: vi.fn(),
  usePlatformEventList: vi.fn(),
  useUpdateCropMaster: vi.fn(),
  useCropGrowthPatterns: vi.fn(),
  useCropAttributeOptions: vi.fn(),
  // BR-307: Edit mounts the Reference values card; it stays in its loading state here (own tests: cropReference_section).
  useCropReferenceValues: vi.fn(() => ({ data: undefined, isError: false, refetch: vi.fn() })),
  usePutCropReferenceValues: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useCreateAdminAnimal: vi.fn(),
  useCreateAdminDiaryEntry: vi.fn(),
  useCreateAdminFarmAsset: vi.fn(),
  useUpdateAdminFarmAsset: vi.fn(),
}));
vi.mock('../api/produceHooks', () => hooks);
vi.mock('../api/adminFarmRecordsHooks', () => ({
  useCreateAdminAnimal: hooks.useCreateAdminAnimal,
  useCreateAdminDiaryEntry: hooks.useCreateAdminDiaryEntry,
  useCreateAdminFarmAsset: hooks.useCreateAdminFarmAsset,
  useUpdateAdminFarmAsset: hooks.useUpdateAdminFarmAsset,
}));

import { AddCropTypeScreen } from '../screens/produce/AddCropTypeScreen';
import { CropDataScreen } from '../screens/produce/CropDataScreen';
import { AdminAddFarmRecordScreen, type AddRecordTab } from '../screens/farmers/AdminAddFarmRecordScreen';
import { makeCan } from '../permissions/can';
import { setLocale, t } from '../i18n';
import { adminSpacing } from '../theme';

type Style = Record<string, unknown>;
const mutation = { mutate: vi.fn(), isPending: false };

/** Merges a style prop (object, array, falsy entries) the way React Native does. */
function flat(style: unknown): Style {
  if (!style) return {};
  if (Array.isArray(style)) return style.reduce<Style>((acc, s) => ({ ...acc, ...flat(s) }), {});
  return style as Style;
}
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  const found = tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
  expect(found.length, `testID ${id}`).toBe(1);
  return found[0]!;
}
const textOf = (n: ReactTestInstance): string =>
  n.findAll((c) => (c.type as unknown) === 'Text').flatMap((c) => c.children.filter((x): x is string => typeof x === 'string')).join('');
function textNode(tree: renderer.ReactTestRenderer, text: string): ReactTestInstance {
  const found = tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.children.filter((c) => typeof c === 'string').join('') === text);
  expect(found.length, `Text "${text}"`).toBeGreaterThan(0);
  return found[0]!;
}
/** The host sibling just before / after a node inside its parent. */
function sibling(node: ReactTestInstance, offset: number): ReactTestInstance {
  const kids = node.parent!.children.filter((c): c is ReactTestInstance => typeof c !== 'string');
  const s = kids[kids.indexOf(node) + offset];
  expect(s, 'sibling').toBeDefined();
  return s!;
}
function buttonsByLabel(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance[] {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
    .filter((n) => n.findAll((c) => (c.type as unknown) === 'Text' && c.children.join('') === label).length > 0);
}

/**
 * Card rule: every View carrying the form-card style opens with a Text carrying the field-label style, and the
 * card's top padding plus the label's top margin is xl.
 */
function expectCardsOpenWithLabel(tree: renderer.ReactTestRenderer, cardStyle: unknown, labelStyle: unknown, where: string): number {
  const cards = tree.root.findAll((n) => (n.type as unknown) === 'View' && n.props.style === cardStyle);
  for (const card of cards) {
    const first = card.children.find((c): c is ReactTestInstance => typeof c !== 'string');
    expect(first?.type, `${where}: card opens with a label`).toBe('Text');
    expect(first!.props.style, `${where}: card opens with a field label`).toBe(labelStyle);
    expect(num(flat(cardStyle).paddingTop) + num(flat(labelStyle).marginTop), `${where}: first field inset`).toBe(adminSpacing.xl);
  }
  return cards.length;
}

beforeEach(() => {
  setLocale('en');
  mutation.mutate.mockReset();
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useCropMasterList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.usePlatformEventList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [] }, isLoading: false, isError: false });
  hooks.useCropGrowthPatterns.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useCropAttributeOptions.mockReturnValue({
    data: { botanicalNames: [], families: [], classifications: [], varieties: [] },
    isLoading: false,
    isError: false,
  });
  for (const h of [
    hooks.useCreateCropMaster,
    hooks.useCreateDiaryActivities,
    hooks.useUpdateCropMaster,
    hooks.useDeletePlatformEvent,
    hooks.useCreateAdminAnimal,
    hooks.useCreateAdminDiaryEntry,
    hooks.useCreateAdminFarmAsset,
    hooks.useUpdateAdminFarmAsset,
  ]) {
    h.mockReturnValue(mutation);
  }
});

describe('Add / Edit Crop Type: CreateEventScreen field rhythm', () => {
  async function mount(): Promise<renderer.ReactTestRenderer> {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AddCropTypeScreen can={makeCan(['admin.crop_taxonomy.manage'])} onBack={() => undefined} />);
    });
    return tree;
  }

  it('a field label is lg below the previous group and sm above its control', async () => {
    const tree = await mount();
    const label = flat(sibling(byTestId(tree, 'addCrop.input.name'), -1).props.style);
    expect(label.marginTop).toBe(adminSpacing.lg);
    expect(label.marginBottom).toBe(adminSpacing.sm);
  });

  it('every card opens with a label and the first label sits xl from the card top', async () => {
    const tree = await mount();
    const nameInput = byTestId(tree, 'addCrop.input.name');
    const cards = expectCardsOpenWithLabel(tree, nameInput.parent!.props.style, sibling(nameInput, -1).props.style, 'crop form');
    // Sections 1-4; the fifth (Notes) card was removed by the owner 12/9.
    expect(cards).toBe(4);
  });

  it('the stages helper sits sm under its section title and sm above its card (the Crop Code helper was removed, BR-257k)', async () => {
    const tree = await mount();
    const hint = flat(textNode(tree, t('produce.addCrop.stagesHint')).props.style);
    expect(hint.marginTop).toBe(adminSpacing.sm);
    expect(hint.marginBottom).toBe(adminSpacing.sm);
  });

  it('single-line inputs and dropdowns use minHeight, not a fixed height', async () => {
    const tree = await mount();
    for (const id of ['addCrop.input.name', 'addCrop.input.harvestDays', 'addCrop.select.family']) {
      const s = flat(byTestId(tree, id).props.style);
      expect(s.height, id).toBeUndefined();
      expect(num(s.minHeight), id).toBeGreaterThanOrEqual(42);
    }
  });

  it('Save Crop and Cancel share one top edge and one height; the row is md below the card', async () => {
    const tree = await mount();
    const save = byTestId(tree, 'addCrop.save');
    const cancel = byTestId(tree, 'addCrop.cancel');
    expect(save.parent).toBe(cancel.parent);
    const s = flat(save.props.style);
    const c = flat(cancel.props.style);
    expect(num(s.marginTop)).toBe(num(c.marginTop));
    expect(s.height).toBe(46);
    expect(c.height).toBe(46);
    expect(num(flat(save.parent!.props.style).marginTop) + num(s.marginTop)).toBe(adminSpacing.md);
    expect(flat(save.parent!.props.style).gap).toBe(adminSpacing.sm);
  });

  it('section titles have lg above and md below', async () => {
    const tree = await mount();
    const title = flat(textNode(tree, t('produce.addCrop.section2')).props.style);
    expect(title.marginTop).toBe(adminSpacing.lg);
    expect(title.marginBottom).toBe(adminSpacing.md);
  });
});

describe('Farm Records form (Farm Data): the same rhythm on every tab and Livestock step', () => {
  async function mount(initialTab: AddRecordTab): Promise<renderer.ReactTestRenderer> {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AdminAddFarmRecordScreen initialTab={initialTab} saveEnabled={false} onBack={() => undefined} />);
    });
    return tree;
  }
  async function pressNext(tree: renderer.ReactTestRenderer): Promise<void> {
    const [next] = buttonsByLabel(tree, 'Next');
    expect(next, 'Next').toBeDefined();
    await act(async () => {
      (next!.props.onPress as () => void)();
    });
  }
  /** fieldLabel and formCard style objects, taken from the Diary tab's first field. */
  async function sharedStyles(): Promise<{ label: unknown; card: unknown }> {
    const tree = await mount('Diary');
    const label = textNode(tree, t('produce.diaryForm.categoryLabel'));
    return { label: label.props.style, card: label.parent!.props.style };
  }

  it('fieldLabel is lg below the previous group and sm above its control', async () => {
    const { label } = await sharedStyles();
    expect(flat(label).marginTop).toBe(adminSpacing.lg);
    expect(flat(label).marginBottom).toBe(adminSpacing.sm);
  });

  it.each(['Diary', 'Plant', 'Crops', 'Assets'] as const)('%s: every card opens with a label at the xl inset', async (tab) => {
    const { label, card } = await sharedStyles();
    const tree = await mount(tab);
    expect(expectCardsOpenWithLabel(tree, card, label, tab)).toBeGreaterThan(0);
  });

  it('Livestock steps 1-5: every card opens with a label at the xl inset', async () => {
    const { label, card } = await sharedStyles();
    const tree = await mount('Livestock');
    for (let step = 1; step <= 5; step++) {
      expect(textOf(tree.root)).toContain(`Step ${step}:`);
      expect(expectCardsOpenWithLabel(tree, card, label, `Livestock step ${step}`)).toBeGreaterThan(0);
      if (step < 5) await pressNext(tree);
    }
  });

  it('Crops tab: Save Crop and Cancel share one top edge and one height, md below the card', async () => {
    const tree = await mount('Crops');
    const save = byTestId(tree, 'farmrec.add.crops.save');
    const [cancel] = buttonsByLabel(tree, 'Cancel');
    expect(cancel!.parent).toBe(save.parent);
    const s = flat(save.props.style);
    const c = flat(cancel!.props.style);
    expect(num(s.marginTop)).toBe(num(c.marginTop));
    expect(s.height).toBe(46);
    expect(c.height).toBe(46);
    expect(num(flat(save.parent!.props.style).marginTop) + num(s.marginTop)).toBe(adminSpacing.md);
  });

  it('Livestock steps 2-5: Back and Next / Save share one top edge and one height; step 1 Next starts at the same offset', async () => {
    const tree = await mount('Livestock');
    const [next1] = buttonsByLabel(tree, 'Next');
    expect(num(flat(next1!.props.style).marginTop)).toBe(adminSpacing.md);
    for (let step = 2; step <= 5; step++) {
      await pressNext(tree);
      const [back] = buttonsByLabel(tree, 'Back');
      const row = back!.parent!;
      const buttons = row.children.filter((c): c is ReactTestInstance => typeof c !== 'string');
      expect(buttons.length, `step ${step} row`).toBe(2);
      const [a, b] = buttons.map((n) => flat(n.props.style));
      expect(num(a!.marginTop), `step ${step}`).toBe(num(b!.marginTop));
      expect(a!.height).toBe(46);
      expect(b!.height).toBe(46);
      expect(num(flat(row.props.style).marginTop) + num(a!.marginTop), `step ${step}`).toBe(adminSpacing.md);
    }
  });

  it('a lone Save (Diary, Plant, Assets) starts md below its card, like a button row', async () => {
    for (const [tab, id] of [
      ['Diary', 'farmrec.add.diary.save'],
      ['Plant', 'farmrec.add.plant.save'],
      ['Assets', 'farmrec.add.assets.save'],
    ] as const) {
      const tree = await mount(tab);
      expect(num(flat(byTestId(tree, id).props.style).marginTop), tab).toBe(adminSpacing.md);
    }
  });

  it('helper text sits sm under its control; inputs use minHeight', async () => {
    const tree = await mount('Crops');
    const hint = textNode(tree, 'The code is a permanent identifier and cannot be changed.');
    const next = flat(sibling(hint, 1).props.style);
    expect(flat(hint.props.style).marginTop).toBe(adminSpacing.sm);
    expect(num(flat(hint.props.style).marginBottom) + num(next.marginTop)).toBe(adminSpacing.lg);
    const nameInput = flat(sibling(textNode(tree, 'Crop Name *'), 1).props.style);
    expect(nameInput.height).toBeUndefined();
    expect(num(nameInput.minHeight)).toBeGreaterThanOrEqual(42);
  });
});

describe('Farm Data crop card and placeholders', () => {
  async function mount(segment: 'crop_types' | 'plants' | 'livestock' | 'assets'): Promise<renderer.ReactTestRenderer> {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <CropDataScreen
          can={makeCan(['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage'])}
          initialSegment={segment}
          onBack={() => undefined}
          onNavigateToCreateEvent={() => undefined}
        />,
      );
    });
    return tree;
  }

  it('line 1 of a crop card is "<crop code> · <name>" from the server code, not the slug', async () => {
    hooks.useCatalogCategories.mockReturnValue({ data: { items: [{ id: 'c-veg', name: 'Vegetables', slug: 'vegetables' }] }, isLoading: false, isError: false });
    hooks.useCropMasterList.mockReturnValue({
      data: { items: [{ id: 'k-1', code: 'CRP-001', slug: 'avocado', name: 'Avocado', nameTa: null, categoryId: 'c-veg', isActive: true }] },
      isLoading: false,
      isError: false,
    });
    const tree = await mount('crop_types');
    const lines = tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.children.filter((c) => typeof c === 'string').join(''));
    expect(lines).toContain('CRP-001 · Avocado');
    expect(lines).not.toContain('avocado · Avocado');
  });

  // The placeholders were replaced by the master lists; this mount lacks admin.catalog_options.manage, so the
  // tab shows the no-access line in the same padded block (catalogOptions_spacing pins the list and its form).
  it.each(['plants', 'livestock', 'assets'] as const)('the %s no-access line (which replaced the placeholder) has comfortable padding', async (segment) => {
    const tree = await mount(segment);
    expect(tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === `cropData.${segment}Placeholder`)).toHaveLength(0);
    const s = flat(byTestId(tree, 'catalog.noAccess').props.style);
    expect(num(s.paddingVertical)).toBeGreaterThanOrEqual(adminSpacing.lg);
    expect(num(s.paddingHorizontal)).toBeGreaterThanOrEqual(adminSpacing.sm);
  });
});

describe('source guard: every label-like style shares one spacing', () => {
  const root = path.resolve(__dirname, '..');
  const files = ['screens/produce/AddCropTypeScreen.tsx', 'screens/farmers/AdminAddFarmRecordScreen.tsx'];
  // A style counts as label-like when its name says label/header/title-of-a-field; avatarPhotoLabel is a photo caption.
  const read = (src: string, name: string): { top: string; bottom: string } => {
    const body = src.slice(src.indexOf(`\n  ${name}: {`)).split('\n  },')[0]!;
    return {
      top: /marginTop: (adminSpacing\.\w+)/.exec(body)?.[1] ?? 'none',
      bottom: /marginBottom: (adminSpacing\.\w+)/.exec(body)?.[1] ?? 'none',
    };
  };
  it('all fieldLabel-style input headers in both screens use the same marginTop and marginBottom', () => {
    const seen = new Set<string>();
    for (const file of files) {
      const src = fs.readFileSync(path.join(root, file), 'utf8');
      const block = src.slice(src.indexOf('StyleSheet.create('));
      const names = [...block.matchAll(/\n {2}(\w*(?:[Ll]abel|[Ff]ieldHeader|[Ii]nputHeader)\w*): \{/g)].map((m) => m[1]!).filter((n) => n !== 'avatarPhotoLabel');
      expect(names, file).toContain('fieldLabel');
      for (const n of names) {
        const { top, bottom } = read(block, n);
        seen.add(`${top}/${bottom}`);
      }
    }
    expect([...seen]).toEqual(['adminSpacing.lg/adminSpacing.sm']);
  });
});

describe('source guard: no hex colour in the style blocks of the respaced screens', () => {
  const root = path.resolve(__dirname, '..');
  it.each(['screens/produce/AddCropTypeScreen.tsx', 'screens/farmers/AdminAddFarmRecordScreen.tsx', 'screens/produce/CropDataScreen.tsx'])('%s', (file) => {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    const block = src.slice(src.indexOf('StyleSheet.create('));
    expect(block.length).toBeGreaterThan(0);
    expect(block).not.toMatch(/['"]#[0-9a-fA-F]{3,8}['"]/);
  });
});
