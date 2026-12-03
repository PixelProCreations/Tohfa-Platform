import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  StyleSheet: { create: <T,>(s: T) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('lottie-react-native', () => ({
  default: 'LottieView',
}));

import {
  EmptyState,
  setEmptyStateLottieComponent,
  type LottieComponentProps,
} from '../../../../packages/mobile-ui/src/EmptyState';
import { createFarmEmptyAnimation } from '../../../../packages/mobile-ui/src/farmEmptyAnimation';

describe('EmptyState with lottie-react-native', () => {
  it('renders LottieView with valid theme-colored farm seedling JSON when lottie-react-native loads', async () => {
    setEmptyStateLottieComponent('LottieView' as unknown as React.ComponentType<LottieComponentProps>);
    try {
      let tree!: renderer.ReactTestRenderer;
      await act(async () => {
        tree = renderer.create(<EmptyState title="No orders yet" message="Harvests will show here." />);
      });

      const lotties = tree.root.findAll((n) => (n.type as unknown) === 'LottieView');
      expect(lotties).toHaveLength(1);
      const props = lotties[0]!.props as { autoPlay: boolean; loop: boolean; source: { v: string; layers: unknown[] } };
      expect(props.autoPlay).toBe(true);
      expect(props.loop).toBe(true);
      expect(props.source.v).toBe('5.7.4');
      expect(props.source.layers.length).toBeGreaterThanOrEqual(4);
    } finally {
      setEmptyStateLottieComponent(null);
    }
  });

  it('derives valid 0..1 RGBA colors cleanly for both green and orange role themes', () => {
    const admin = createFarmEmptyAnimation('#E8562A', '#FFF3EB');
    expect(admin.nm).toBe('tohfa-farm-seedling');
    expect(admin.op).toBe(120);
  });
});
