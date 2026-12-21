/**
 * Owner decision 2026-12-15: the farmer 'Crop Management' hub only ever led to
 * three places (Input, Soil, Pest Management), so its full screen is replaced
 * by a popup opened from the same entry points (home grid tile, home search,
 * the milestones tile's no-crop fallback, and the Farm hub card).
 *
 *  - Three rows, each with one plain-language line.
 *  - Tapping a row closes the popup, then opens that module.
 *  - The close button, the backdrop and Android back close it with nothing opened.
 *  - Every string exists in English and Tamil.
 *
 * Plain Node + react-test-renderer, mocked the way dashboard_crop_milestones_tile.test.tsx does.
 */
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Modal: 'Modal',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
  Rect: 'Rect',
}));

import { CropManagementSheet, CROP_MANAGEMENT_SHEET_TEST_ID } from '../screens/farm/crops/CropManagementSheet';
import { en } from '../../../i18n/farmer';
import ta from '../../../i18n/farmer.ta.json';
import { authPalette as P } from '../theme';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = CROP_MANAGEMENT_SHEET_TEST_ID;

function textsOf(node: renderer.ReactTestInstance): string[] {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => ([] as unknown[]).concat(n.props.children).join(''));
}

function byTestId(tree: renderer.ReactTestRenderer, testID: string): renderer.ReactTestInstance {
  return tree.root.find((n) => typeof n.type === 'string' && n.props.testID === testID);
}

function rowsOf(tree: renderer.ReactTestRenderer): renderer.ReactTestInstance[] {
  return tree.root.findAll(
    (n) =>
      (n.type as unknown) === 'TouchableOpacity' &&
      typeof n.props.testID === 'string' &&
      (n.props.testID as string).startsWith(`${ID}.row.`),
  );
}

function luminance(hexColour: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hexColour.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function flatStyle(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...([] as unknown[]).concat(style).filter(Boolean)) as Record<string, unknown>;
}

function renderSheet() {
  const calls: string[] = [];
  const onClose = vi.fn(() => calls.push('close'));
  const onNavigateToInputManagement = vi.fn(() => calls.push('input'));
  const onNavigateToSoilManagement = vi.fn(() => calls.push('soil'));
  const onNavigateToPestManagement = vi.fn(() => calls.push('pest'));
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <CropManagementSheet
        visible
        onClose={onClose}
        onNavigateToInputManagement={onNavigateToInputManagement}
        onNavigateToSoilManagement={onNavigateToSoilManagement}
        onNavigateToPestManagement={onNavigateToPestManagement}
      />,
    );
  });
  return { tree, calls, onClose, onNavigateToInputManagement, onNavigateToSoilManagement, onNavigateToPestManagement };
}

describe('owner 2026-12-15: Crop Management is a popup, not a screen', () => {
  it('renders the title and exactly three rows (Input, Soil, Pest) with a plain one-line description each', () => {
    const { tree } = renderSheet();
    const modal = byTestId(tree, ID);
    expect(modal.props.visible).toBe(true);
    expect(textsOf(modal)).toContain('Crop Management');

    const rows = rowsOf(tree);
    expect(rows.map((r) => r.props.testID)).toEqual([`${ID}.row.input`, `${ID}.row.soil`, `${ID}.row.pest`]);
    expect(textsOf(rows[0]!)).toEqual(['Input Management', 'Log fertilizers and sprays you applied']);
    expect(textsOf(rows[1]!)).toEqual(['Soil Management', 'Soil tests and soil health']);
    expect(textsOf(rows[2]!)).toEqual(['Pest Management', 'Report a pest or disease, see treatments']);
    for (const row of rows) {
      expect(row.props.accessibilityRole).toBe('button');
      expect(typeof row.props.accessibilityLabel).toBe('string');
    }
  });

  it.each([
    ['input', P.paleMintBg, P.forestGreen],
    ['soil', P.paleCreamBg, P.earthBrown],
    ['pest', P.twRed100, P.twRed600],
  ] as const)(
    'the %s icon square is a light tint (luminance >= 0.6) holding a strong-coloured icon, like the Home grid tiles',
    (rowId, tint, strong) => {
      const { tree } = renderSheet();
      const row = byTestId(tree, `${ID}.row.${rowId}`);
      const box = row.find(
        (n) => (n.type as unknown) === 'View' && flatStyle(n.props.style).backgroundColor !== undefined,
      );
      const bg = flatStyle(box.props.style).backgroundColor as string;
      expect(bg).toBe(tint);
      expect(luminance(bg)).toBeGreaterThanOrEqual(0.6);
      const svg = box.find((n) => (n.type as unknown) === 'Svg');
      const paints = svg
        .findAll((n) => typeof n.type === 'string' && (n.props.stroke !== undefined || n.props.fill !== undefined))
        .flatMap((n) => [n.props.stroke, n.props.fill])
        .filter((c): c is string => typeof c === 'string' && c !== 'none');
      expect(paints.length).toBeGreaterThan(0);
      for (const c of paints) expect(c).toBe(strong);
    },
  );

  it.each([
    ['input', 'onNavigateToInputManagement'],
    ['soil', 'onNavigateToSoilManagement'],
    ['pest', 'onNavigateToPestManagement'],
  ] as const)('tapping the %s row closes the popup first, then opens only that module', (rowId, handler) => {
    const rendered = renderSheet();
    act(() => byTestId(rendered.tree, `${ID}.row.${rowId}`).props.onPress());
    expect(rendered.calls).toEqual(['close', rowId]);
    for (const other of [
      'onNavigateToInputManagement',
      'onNavigateToSoilManagement',
      'onNavigateToPestManagement',
    ] as const) {
      expect(rendered[other]).toHaveBeenCalledTimes(other === handler ? 1 : 0);
    }
  });

  it('the close button (44pt, labelled) closes with nothing opened', () => {
    const { tree, calls } = renderSheet();
    const close = byTestId(tree, `${ID}.close`);
    expect(close.props.accessibilityRole).toBe('button');
    expect(close.props.accessibilityLabel).toBe(en['farmer.common.close']);
    act(() => close.props.onPress());
    expect(calls).toEqual(['close']);
  });

  it('tapping the backdrop closes with nothing opened', () => {
    const { tree, calls } = renderSheet();
    act(() => byTestId(tree, `${ID}.backdrop`).props.onPress());
    expect(calls).toEqual(['close']);
  });

  it('Android back (onRequestClose) closes with nothing opened', () => {
    const { tree, calls } = renderSheet();
    act(() => byTestId(tree, ID).props.onRequestClose());
    expect(calls).toEqual(['close']);
  });

  it('a row with no handler still closes the popup and does not throw', () => {
    const onClose = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<CropManagementSheet visible onClose={onClose} />);
    });
    act(() => byTestId(tree, `${ID}.row.soil`).props.onPress());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('every popup string exists in English and Tamil', () => {
    const enCatalogue = en as Record<string, string>;
    const taCatalogue = ta as Record<string, string>;
    for (const key of [
      'farmer.cropManagementSheet.title',
      'farmer.cropManagementSheet.subtitle',
      'farmer.cropManagementSheet.input.title',
      'farmer.cropManagementSheet.input.desc',
      'farmer.cropManagementSheet.soil.title',
      'farmer.cropManagementSheet.soil.desc',
      'farmer.cropManagementSheet.pest.title',
      'farmer.cropManagementSheet.pest.desc',
    ]) {
      expect(enCatalogue[key], key).toBeTruthy();
      expect(taCatalogue[key], key).toBeTruthy();
      expect(taCatalogue[key], key).not.toBe(enCatalogue[key]);
    }
  });
});
