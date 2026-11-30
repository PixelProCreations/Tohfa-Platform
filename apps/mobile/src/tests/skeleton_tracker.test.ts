import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Animated: {},
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  View: 'View',
}));

import {
  getActiveSkeletonLoads,
  SkeletonScreen,
  subscribeSkeletonLoads,
} from '@tohfa/mobile-ui';

describe('SkeletonScreen tracking', () => {
  it('tracks active loading skeletons and cleans up on unmount', () => {
    const snapshots: number[] = [];
    const unsubscribe = subscribeSkeletonLoads((loads) => {
      snapshots.push(loads.length);
    });

    let tree: renderer.ReactTestRenderer | undefined;
    act(() => {
      tree = renderer.create(React.createElement(SkeletonScreen, { screenName: 'TestCatalogScreen', variant: 'cards' }));
    });

    const active = getActiveSkeletonLoads();
    expect(active.some((l) => l.screen === 'TestCatalogScreen')).toBe(true);
    expect(snapshots[snapshots.length - 1]).toBeGreaterThanOrEqual(1);

    act(() => {
      tree?.unmount();
    });

    expect(getActiveSkeletonLoads().some((l) => l.screen === 'TestCatalogScreen')).toBe(false);
    unsubscribe();
  });
});
