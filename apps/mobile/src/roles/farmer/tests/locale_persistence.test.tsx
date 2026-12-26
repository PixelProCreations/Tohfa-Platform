/**
 * The app's language survives a restart, and registration sends it.
 *
 * Before: the farmer and customer i18n kept the chosen locale in memory only,
 * so every cold start came back in English; farmer registration always sent
 * preferredLocale 'en'. Now:
 *  - choosing a language (farmer Welcome picker, or the customer side) saves it
 *    with AsyncStorage (already installed);
 *  - the app root waits for the saved language before rendering its first
 *    screen, for both the farmer and the customer catalogues;
 *  - admin i18n is unchanged (nothing saved, nothing restored);
 *  - registration's preferredLocale is the language the farmer chose.
 *
 * A "restart" is vi.resetModules() + a fresh import: in-memory state is lost,
 * only the (mocked) device storage survives.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import type * as FarmerI18n from '../../../i18n/farmer';
import type * as CustomerI18n from '../../../i18n/customer';
import type * as AdminI18n from '../../admin/i18n';
import type * as LocaleGateModule from '../../../i18n/LocaleGate';

/** The device's storage: kept outside the mock factory so it survives vi.resetModules(). */
const disk = vi.hoisted(() => ({ map: new Map<string, string>(), failReads: false }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (k: string) => {
      if (disk.failReads) throw new Error('storage unavailable');
      return disk.map.get(k) ?? null;
    }),
    setItem: vi.fn(async (k: string, v: string) => {
      disk.map.set(k, v);
    }),
    removeItem: vi.fn(async (k: string) => {
      disk.map.delete(k);
    }),
  },
}));

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Image: 'Image',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {}, flatten: (s: unknown) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('@tohfa/mobile-ui', () => ({
  Button: 'Button',
  Icon: 'Icon',
  ScreenStatusBar: 'ScreenStatusBar',
  SkeletonScreen: 'SkeletonScreen',
}));
vi.mock('../screens/auth/GradientOverlay', () => ({ GradientOverlay: 'GradientOverlay' }));
vi.mock('../assets/tohfa-logo.png', () => ({ default: 1 }));
vi.mock('../assets/welcome-bg.jpg', () => ({ default: 2 }));

type I18nModule = typeof FarmerI18n;

async function restart(): Promise<{
  farmer: I18nModule;
  customer: typeof CustomerI18n;
  admin: typeof AdminI18n;
  gate: typeof LocaleGateModule;
}> {
  vi.resetModules();
  const farmer = await import('../../../i18n/farmer');
  const customer = await import('../../../i18n/customer');
  const admin = await import('../../admin/i18n');
  const gate = await import('../../../i18n/LocaleGate');
  return { farmer, customer, admin, gate };
}

const textOf = (n: renderer.ReactTestInstance | string): string =>
  typeof n === 'string' ? n : n.children.map(textOf).join('');

/** Mounts the app root through the same wrapper index.js uses, and lets the saved locale load. */
async function bootApp(
  gate: typeof LocaleGateModule,
  farmer: I18nModule,
): Promise<{ tree: renderer.ReactTestRenderer; firstRender: string | null }> {
  function FirstScreen(): React.JSX.Element {
    return React.createElement('Text', null, farmer.t('farmer.auth.splash.retry'));
  }
  const Root = gate.withSavedLocale(FirstScreen);
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(React.createElement(Root));
  });
  const firstRender = tree.toJSON() === null ? null : textOf(tree.root);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return { tree, firstRender };
}

beforeEach(() => {
  disk.map.clear();
  disk.failReads = false;
});

describe('the chosen language survives a restart', () => {
  it('Tamil picked on the farmer Welcome screen is still Tamil after a restart, before the first screen shows', async () => {
    let app = await restart();
    const { WelcomeScreen } = await import('../screens/auth/WelcomeScreen');
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(React.createElement(WelcomeScreen, { onNavigate: vi.fn() }));
    });
    // Open the language pill, then pick Tamil.
    const pill = tree.root.findAll((n) => (n.type as unknown) === 'Pressable' && textOf(n) === 'English');
    expect(pill).toHaveLength(1);
    act(() => {
      pill[0]!.props.onPress();
    });
    const tamil = tree.root.findAll((n) => (n.type as unknown) === 'Pressable' && textOf(n) === 'தமிழ்');
    expect(tamil.length).toBeGreaterThan(0);
    await act(async () => {
      tamil[0]!.props.onPress();
    });
    expect(app.farmer.getLocale()).toBe('ta');

    app = await restart();
    expect(app.farmer.getLocale()).toBe('en'); // in memory only, before the saved value is read
    const { tree: root, firstRender } = await bootApp(app.gate, app.farmer);
    // Nothing is shown in English first: the root waits for the saved language.
    expect(firstRender).toBeNull();
    expect(app.farmer.getLocale()).toBe('ta');
    expect(app.customer.getLocale()).toBe('ta');
    expect(textOf(root.root)).toBe(app.farmer.t('farmer.auth.splash.retry'));
    expect(textOf(root.root)).not.toBe('Retry');
  });

  it('a language set on the customer side is restored for the customer app too', async () => {
    let app = await restart();
    app.customer.setLocale('ta');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    app = await restart();
    await bootApp(app.gate, app.farmer);
    expect(app.customer.getLocale()).toBe('ta');
  });

  it('switching back to English is remembered as well', async () => {
    let app = await restart();
    app.farmer.setLocale('ta');
    app.farmer.setLocale('en');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    app = await restart();
    await bootApp(app.gate, app.farmer);
    expect(app.farmer.getLocale()).toBe('en');
  });

  it('with nothing saved, or unreadable storage, the app still opens (in English)', async () => {
    let app = await restart();
    let booted = await bootApp(app.gate, app.farmer);
    expect(app.farmer.getLocale()).toBe('en');
    expect(textOf(booted.tree.root)).toBe('Retry');

    disk.map.set('@tohfa_locale', 'ta');
    disk.failReads = true;
    app = await restart();
    booted = await bootApp(app.gate, app.farmer);
    expect(app.farmer.getLocale()).toBe('en');
    expect(booted.tree.toJSON()).not.toBeNull();
  });

  it('a stored value that is not a known language is ignored', async () => {
    disk.map.set('@tohfa_locale', 'fr');
    const app = await restart();
    await bootApp(app.gate, app.farmer);
    expect(app.farmer.getLocale()).toBe('en');
  });
});

describe('admin i18n is unchanged', () => {
  it('admin setLocale saves nothing, and a restart does not change the admin locale', async () => {
    let app = await restart();
    app.admin.setLocale('ta');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(disk.map.size).toBe(0);

    app.farmer.setLocale('ta');
    app = await restart();
    await bootApp(app.gate, app.farmer);
    expect(app.admin.getLocale()).toBe('en');
  });
});
