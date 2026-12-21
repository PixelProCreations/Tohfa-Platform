/**
 * Spacing and line-height guards for the catalog option (master list) files on Farm Data > Plants / Livestock /
 * Assets. Same rules as formSpacing_rhythm and addCropType_spacing:
 *   - every form label sits lg below the previous group and sm above its control, with a line box taller than
 *     its glyphs (line height >= 1.3 x size; adminType.caption is a 10px style and must never be bumped in size
 *     without its line height);
 *   - single-line inputs use minHeight, not a fixed height;
 *   - the style blocks hold no hex colour and no bare spacing number (only tokens; a 1px stroke width and flex
 *     ratios are the allowed literals, as elsewhere in the admin screens).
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
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
    Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', Line: 'Line', Path: 'Path', Polyline: 'Polyline', Rect: 'Rect' }));

const catalogHooks = vi.hoisted(() => ({
  useCatalogOptionList: vi.fn(),
  useCreateCatalogOption: vi.fn(),
  useUpdateCatalogOption: vi.fn(),
}));
vi.mock('../api/catalogOptionsHooks', () => catalogHooks);

import { CatalogOptionForm } from '../screens/produce/CatalogOptionForm';
import { setLocale, t } from '../i18n';
import { adminSpacing } from '../theme';

const LINE_BOX_RATIO = 1.3;
type Style = Record<string, unknown>;
const flat = (style: unknown): Style =>
  Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity).filter(Boolean)) : ((style ?? {}) as Style);
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
const byTestId = (tree: renderer.ReactTestRenderer, id: string): ReactTestInstance =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id)[0]!;
function textNode(tree: renderer.ReactTestRenderer, text: string): ReactTestInstance {
  const found = tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.children.filter((c) => typeof c === 'string').join('') === text);
  expect(found.length, `Text "${text}"`).toBeGreaterThan(0);
  return found[0]!;
}

beforeEach(() => {
  setLocale('en');
  catalogHooks.useCreateCatalogOption.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
  catalogHooks.useUpdateCatalogOption.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
});

async function mountForm(breed: boolean): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <CatalogOptionForm
        scope={breed ? { kind: 'LIVESTOCK_BREED', parent: { id: 'sp-1', name: 'Cow' } } : { kind: 'PLANT_TYPE' }}
        locale="en"
        onClose={() => undefined}
      />,
    );
  });
  return tree;
}

describe('catalog option form rhythm', () => {
  it.each([false, true])('labels: lg above, sm below, line box fits the glyphs (breed form: %s)', async (breed) => {
    const tree = await mountForm(breed);
    const labels = ['produce.catalog.form.name', 'produce.catalog.form.nameTa', 'produce.catalog.form.sortOrder'] as const;
    for (const key of labels) {
      const s = flat(textNode(tree, t(key)).props.style);
      expect(s.marginTop, `${key} marginTop`).toBe(adminSpacing.lg);
      expect(s.marginBottom, `${key} marginBottom`).toBe(adminSpacing.sm);
      expect(num(s.lineHeight), `${key} line height`).toBeGreaterThanOrEqual(num(s.fontSize) * LINE_BOX_RATIO);
    }
    if (breed) {
      const s = flat(textNode(tree, t('produce.catalog.form.parent')).props.style);
      expect(num(s.lineHeight)).toBeGreaterThanOrEqual(num(s.fontSize) * LINE_BOX_RATIO);
    }
  });

  it('inputs use minHeight and no fixed height', async () => {
    const tree = await mountForm(false);
    for (const id of ['catalogForm.name', 'catalogForm.nameTa', 'catalogForm.sortOrder']) {
      const s = flat(byTestId(tree, id).props.style);
      expect(s.height, id).toBeUndefined();
      expect(num(s.minHeight), id).toBeGreaterThan(0);
    }
  });

  it('the helper and the inline error keep a readable line box', async () => {
    const tree = await mountForm(false);
    const helper = flat(textNode(tree, t('produce.catalog.form.sortOrderHelper')).props.style);
    expect(num(helper.lineHeight)).toBeGreaterThanOrEqual(num(helper.fontSize) * LINE_BOX_RATIO);
    expect(helper.marginTop).toBe(adminSpacing.sm);
  });
});

describe('source guard: tokens only in the catalog option files', () => {
  const root = path.resolve(__dirname, '../screens/produce');
  const files = ['CatalogOptionListSection.tsx', 'CatalogOptionForm.tsx'];

  it.each(files)('%s: no hex colour and no bare number in its style block except 1px strokes and flex ratios', (file) => {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    const block = src.slice(src.indexOf('StyleSheet.create('));
    expect(block.length).toBeGreaterThan(20);
    expect(block).not.toMatch(/['"]#[0-9a-fA-F]{3,8}['"]/);
    const numbers = [...block.matchAll(/\b(\w+): (-?\d+(?:\.\d+)?)\b/g)].map((m) => `${m[1]}: ${m[2]}`);
    // A 1px stroke (borderWidth / borderTopWidth) is a hairline, not spacing; flex values are ratios.
    const allowed = (n: string) => /^border\w*Width: 1$/.test(n) || /^flex(Shrink|Grow)?: [01]$/.test(n);
    expect(numbers.filter((n) => !allowed(n))).toEqual([]);
  });

  it.each(files)('%s: every label-like style carries a line height', (file) => {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    const block = src.slice(src.indexOf('StyleSheet.create('));
    const names = [...block.matchAll(/\n {2}(\w*[Ll]abel\w*): \{/g)].map((m) => m[1]!);
    for (const n of names) {
      const body = block.slice(block.indexOf(`\n  ${n}: {`)).split('\n  },')[0]!;
      // Either an explicit lineHeight, or a spread type style that is not the bare 10px caption.
      const ok = /lineHeight:/.test(body) || (/\.\.\.adminType\.\w+/.test(body) && !/fontSize:/.test(body) && !/adminType\.caption/.test(body));
      expect(ok, `${file} ${n}`).toBe(true);
    }
  });
});
