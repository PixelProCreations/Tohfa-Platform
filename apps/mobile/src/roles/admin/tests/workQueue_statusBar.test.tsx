/**
 * Work Queue status bar (owner report 2026-12-11): the strip above the brand
 * header was painted the app root's default (green) colour because the screen
 * mounted no ScreenStatusBar. The screen now sets the strip to the header's
 * own colour (adminColors.brand) with light icons, as the Market & Pricing
 * home does.
 */
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  BackHandler: { addEventListener: vi.fn(() => ({ remove: () => undefined })) },
  Modal: 'Modal',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Defs: 'Defs',
  Line: 'Line',
  LinearGradient: 'LinearGradient',
  Path: 'Path',
  Rect: 'Rect',
  Stop: 'Stop',
}));
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  EmptyState: ({ title, message }: { title?: string; message?: string }) =>
    React.createElement('View', null, title ?? '', message ?? ''),
  SkeletonScreen: ({ label }: { label?: string }) => React.createElement('View', null, label ?? 'Loading'),
  ThemeProvider: ({ children }: { children?: React.ReactNode }) => children ?? null,
  buildThemeForRole: () => ({}),
}));
vi.mock('../api/tasks', () => ({
  listTasks: vi.fn(async () => ({ items: [], page: { nextCursor: null, hasMore: false } })),
  getTaskSummary: vi.fn(async () => ({ open: 0, byType: {} })),
  markTaskDone: vi.fn(),
}));
vi.mock('../api/warehouseList', () => ({
  listAllWarehouses: vi.fn(async () => []),
}));

import { WorkQueueScreen } from '../screens/work-queue';
import { workQueueStyles } from '../screens/work-queue/workQueueStyles';
import { makeCan } from '../permissions/can';
import { adminColors } from '../theme';

async function mount(): Promise<renderer.ReactTestRenderer> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <QueryClientProvider client={client}>
        <WorkQueueScreen can={makeCan(['task.own.view'])} onBack={() => undefined} />
      </QueryClientProvider>,
    );
  });
  return tree;
}

describe('Work Queue: the status bar strip matches the brand header', () => {
  it('mounts one ScreenStatusBar in the header colour with light icons', async () => {
    const tree = await mount();
    const bars = tree.root.findAll((n) => String(n.type) === 'ScreenStatusBar');
    expect(bars.length).toBe(1);
    expect(bars[0]!.props.backgroundColor).toBe(workQueueStyles.headerBanner.backgroundColor);
    expect(bars[0]!.props.backgroundColor).toBe(adminColors.brand);
    expect(bars[0]!.props.barStyle).toBe('light-content');
  });
});
