/**
 * Farm Data stat strip: one compact horizontal card replacing the 2x2 KPI grid across all 6 tabs.
 * Pins layout rhythm, tone colouring, sentence-case labels, a11y label contract, and strict token/typography guards.
 */
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  View: 'View',
}));

import { FarmDataStatStrip } from '../screens/produce/FarmDataStatStrip';
import { overviewCardA11yLabel, overviewCardToneColors } from '../components/overviewDashboardCardStyle';
import { toSentenceCase } from '../components/OverviewDashboardCard';
import { adminColors, adminRadius, adminType } from '../theme';

type Style = Record<string, unknown>;
const flat = (style: unknown): Style =>
  Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity).filter(Boolean)) : ((style ?? {}) as Style);

function mountStrip(props: React.ComponentProps<typeof FarmDataStatStrip>): renderer.ReactTestRenderer {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<FarmDataStatStrip {...props} />);
  });
  return tree;
}

describe('FarmDataStatStrip', () => {
  it('renders 4 stat cells in a single horizontal row inside one card', () => {
    const tree = mountStrip({
      testID: 'strip',
      stats: [
        { label: 'TOTAL', value: '12' },
        { label: 'ACTIVE', value: '10', tone: 'success' },
        { label: 'INACTIVE', value: '2', tone: 'warning' },
        { label: 'RECENTLY ADDED (7D)', value: '1' },
      ],
    });
    const root = tree.root.find((n) => typeof n.type === 'string' && n.props.testID === 'strip');
    const rootStyle = flat(root.props.style);
    expect(rootStyle.flexDirection).toBe('row');
    expect(rootStyle.borderRadius).toBe(adminRadius.lg);
    expect(rootStyle.paddingHorizontal).toBeUndefined();
    const cells = tree.root.findAll((n) => typeof n.type === 'string' && /^strip\.cell\.\d+$/.test(String(n.props.testID ?? '')));
    expect(cells).toHaveLength(4);
  });

  it('puts value above muted label with 2-line minHeight, uses adminType.readableLabel (never caption), applies toSentenceCase, tones and overviewCardA11yLabel', () => {
    const tree = mountStrip({
      testID: 'strip',
      stats: [
        { label: 'TOTAL', value: '12' },
        { label: 'ACTIVE', value: '10', tone: 'success' },
      ],
    });
    const labels = tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID?.endsWith('.label'));
    expect(labels.map((l) => l.children.join(''))).toEqual([toSentenceCase('TOTAL'), toSentenceCase('ACTIVE')]);
    for (const labelNode of labels) {
      const s = flat(labelNode.props.style);
      expect(s.fontSize).toBe(adminType.readableLabel.fontSize);
      expect(s.lineHeight).toBe(adminType.readableLabel.lineHeight);
      expect(s.minHeight).toBe(adminType.readableLabel.lineHeight * 2);
      expect(s.color).toBe(adminColors.muted);
      expect(labelNode.props.adjustsFontSizeToFit).toBe(true);
      expect(labelNode.props.numberOfLines).toBeGreaterThanOrEqual(2);
    }

    const activeCell = tree.root.find((n) => typeof n.type === 'string' && n.props.testID === 'strip.cell.1') as ReactTestInstance;
    expect(activeCell.props.accessibilityLabel).toBe(overviewCardA11yLabel('ACTIVE', '10', undefined));
    const childTestIds = activeCell.children.map((c) => (typeof c === 'object' && 'props' in c ? c.props.testID : undefined));
    expect(childTestIds).toEqual(['strip.cell.1.value', 'strip.cell.1.label']);
    const activeVal = tree.root.find((n) => typeof n.type === 'string' && n.props.testID === 'strip.cell.1.value');
    expect(flat(activeVal.props.style).color).toBe(overviewCardToneColors('success').value);
    const activeLabel = tree.root.find((n) => typeof n.type === 'string' && n.props.testID === 'strip.cell.1.label');
    expect(flat(activeLabel.props.style).color).toBe(adminColors.muted);
  });
});

describe('FarmDataStatStrip & CatalogKpiCards source guard', () => {
  const dir = path.resolve(__dirname, '../screens/produce');
  const files = ['FarmDataStatStrip.tsx', 'CatalogKpiCards.tsx'];

  it.each(files)('%s: no hex colour, no adminType.caption, no half-step spacing, and no bare size/spacing numbers', (file) => {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    expect(src).not.toMatch(/['"]#[0-9a-fA-F]{3,8}['"]/);
    expect(src).not.toMatch(/adminType\.caption/);
    expect(src).not.toMatch(/\b(xsSm|smMd|mdLg)\b/);
    const idx = src.indexOf('StyleSheet.create(');
    if (idx >= 0) {
      const block = src.slice(idx);
      const hits = [...block.matchAll(/\b(margin\w*|padding\w*|gap|rowGap|columnGap|width|minWidth|maxWidth|height|minHeight|maxHeight|fontSize|lineHeight): -?\d+(?:\.\d+)?\b/g)].map(
        (m) => m[0],
      );
      expect(hits).toEqual([]);
    }
  });
});
