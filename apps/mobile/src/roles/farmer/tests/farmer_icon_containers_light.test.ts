/**
 * Owner complaint: the coloured squares/circles BEHIND icons in the farmer Pest Management hub and
 * Input Management looked too dark. They now follow the Home grid tiles: a very light tint behind
 * the icon, the icon drawn in the strong colour. Only the icon containers are pinned here, not the
 * cards or the action buttons around them.
 */
import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

vi.mock('react-native', () => ({
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
}));

import { styles } from '../screens/farm/pest/pestManagement/styles';

/** WCAG relative luminance of a #rrggbb colour (0 = black, 1 = white). */
function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

describe('farmer icon containers are light tints, not dark fills', () => {
  const featureBoxes = {
    featureIconBoxForest: styles.featureIconBoxForest,
    featureIconBoxBrand: styles.featureIconBoxBrand,
    featureIconBoxOrange: styles.featureIconBoxOrange,
    featureIconBoxBlue: styles.featureIconBoxBlue,
  } as Record<string, { backgroundColor: string }>;

  for (const [name, style] of Object.entries(featureBoxes)) {
    it(`${name} background has luminance >= 0.6`, () => {
      expect(luminance(style.backgroundColor)).toBeGreaterThanOrEqual(0.6);
    });
  }

  it('the Pest hub feature icons are no longer drawn in white on the tinted box', () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, '../screens/farm/pest/pestManagement/PestHubView.tsx'),
      'utf8',
    );
    const featureBlock = source.slice(source.indexOf('styles.featureIconBoxForest'));
    expect(featureBlock.match(/size=\{22\} color=\{P\.white\}/g) ?? []).toHaveLength(0);
  });

  it('the Input Management Fertigation icon circle is a light tint, not translucent white over dark', () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, '../screens/farm/crops/InputManagementScreen.tsx'),
      'utf8',
    );
    expect(source).toMatch(/cardIconCircle: \{[^}]*backgroundColor: P\.paleMintBg/);
  });
});
