/**
 * Shared module mocks for the r14_*.test.tsx files (vitest hoists vi.mock per
 * file, so each file still declares them and only the bodies live here).
 * BackHandler follows React Native: last added is asked first, stop at `true`.
 */
import React from 'react';
import { act, type ReactTestRenderer } from 'react-test-renderer';
import { flush } from './w1_harness';

export const backListeners: (() => boolean)[] = [];
export const alerts: unknown[][] = [];

export function rnMock() {
  const names = [
    'ActivityIndicator', 'Image', 'KeyboardAvoidingView', 'Modal', 'Pressable', 'RefreshControl', 'SafeAreaView',
    'ScrollView', 'StatusBar', 'Switch', 'Text', 'TextInput', 'TouchableOpacity', 'TouchableWithoutFeedback', 'View',
  ];
  return {
    ...Object.fromEntries(names.map((n) => [n, n])),
    // A closed Modal draws nothing, as on a phone.
    Modal: (p: { visible?: boolean; children?: React.ReactNode }) => (p.visible === false ? null : <>{p.children}</>),
    FlatList: (p: {
      data?: unknown[];
      renderItem: (i: { item: unknown; index: number }) => React.ReactNode;
      ListHeaderComponent?: React.ReactNode;
      ListEmptyComponent?: React.ReactNode;
    }) => (
      <>
        {p.ListHeaderComponent}
        {(p.data ?? []).length === 0 ? p.ListEmptyComponent : (p.data ?? []).map((item, index) => <React.Fragment key={index}>{p.renderItem({ item, index })}</React.Fragment>)}
      </>
    ),
    Alert: { alert: (...a: unknown[]) => void alerts.push(a) },
    Animated: {
      View: 'View',
      Value: class {
        interpolate() { return 0; }
        setValue() { /* no animation in tests */ }
      },
      timing: () => ({ start: (cb?: () => void) => cb?.(), stop: () => undefined }),
      loop: () => ({ start: () => undefined, stop: () => undefined }),
      sequence: () => ({ start: () => undefined, stop: () => undefined }),
    },
    AppState: { addEventListener: () => ({ remove: () => undefined }), currentState: 'active' },
    BackHandler: {
      addEventListener: (_e: string, fn: () => boolean) => {
        backListeners.push(fn);
        return { remove: () => void backListeners.splice(backListeners.lastIndexOf(fn), 1) };
      },
    },
    Dimensions: { get: () => ({ width: 390, height: 844 }) },
    Linking: { openURL: async () => undefined },
    PixelRatio: { roundToNearestPixel: (n: number) => n, getFontScale: () => 1 },
    Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
    Share: { share: async () => ({}) },
    StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s, absoluteFill: {}, absoluteFillObject: {}, hairlineWidth: 1 },
    useWindowDimensions: () => ({ width: 390, height: 844 }),
  };
}

export function svgMock() {
  const names = ['Circle', 'ClipPath', 'Defs', 'Ellipse', 'G', 'Line', 'LinearGradient', 'Path', 'Polygon', 'Polyline', 'Rect', 'Stop', 'Text'];
  return { default: 'Svg', Svg: 'Svg', ...Object.fromEntries(names.map((n) => [n, `Svg${n}`])) };
}

export function uiMock() {
  return {
    Icon: 'Icon',
    SafeAreaView: 'SafeAreaView',
    ScreenStatusBar: 'ScreenStatusBar',
    SkeletonScreen: 'SkeletonScreen',
    useDocumentPreview: () => ({ open: () => undefined, openingKey: null, viewer: null }),
    ThemeProvider: (p: { children?: React.ReactNode }) => <>{p.children}</>,
    buildThemeForRole: () => ({}),
    EmptyState: (p: { title: string; message?: string; testID?: string }) =>
      React.createElement('View', { testID: p.testID }, React.createElement('Text', null, p.title), React.createElement('Text', null, p.message)),
  };
}

/** Android back: true when some screen handled it, false when it left the app shell. */
export async function hardwareBack(): Promise<boolean> {
  let handled = false;
  await act(async () => {
    for (const fn of [...backListeners].reverse()) {
      if (fn()) {
        handled = true;
        break;
      }
    }
  });
  await flush();
  return handled;
}

/** Presses the first touchable holding exactly this text (the outermost one, as drawn). */
export async function pressText(tree: ReactTestRenderer, text: string, index = 0) {
  const hits = tree.root.findAll(
    (n) => typeof n.type === 'string' && typeof n.props.onPress === 'function' && n.findAll((c) => c.children.length === 1 && c.children[0] === text).length > 0,
  );
  const node = hits[index];
  if (node === undefined) throw new Error(`nothing to press with text "${text}"`);
  await act(async () => (node.props.onPress as (e: unknown) => void)({ stopPropagation: () => undefined }));
  await flush();
}

export async function pressId(tree: ReactTestRenderer, id: string) {
  const node = tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id)[0];
  if (node === undefined) throw new Error(`no element with testID ${id}`);
  if (node.props.disabled === true) throw new Error(`${id} is disabled`);
  await act(async () => (node.props.onPress as (e: unknown) => void)({ stopPropagation: () => undefined }));
  await flush();
}

export async function pressLabel(tree: ReactTestRenderer, label: string) {
  const node = tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === label)[0];
  if (node === undefined) throw new Error(`no element labelled ${label}`);
  await act(async () => (node.props.onPress as () => void)());
  await flush();
}
