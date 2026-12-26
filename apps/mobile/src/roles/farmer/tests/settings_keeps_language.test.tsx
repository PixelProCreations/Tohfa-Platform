/**
 * A2: opening Settings must not throw away the farmer's language.
 *
 * SettingsScreen ran `setLocale(profileRes.preferredLocale ?? 'en')` when the profile loaded. Since
 * setLocale now also saves the language on the phone (locale_persistence.test.tsx), a profile with no
 * language on it turned a Tamil app into English — permanently, across restarts. A profile without a
 * language now keeps the current one; a language the server does hold still applies, as before.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({
  Skeleton: 'Skeleton',
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  ModalSafeArea: 'ModalSafeArea',
  appAlert: vi.fn(),
}));

const disk = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (k: string) => disk.map.get(k) ?? null),
    setItem: vi.fn(async (k: string, v: string) => {
      disk.map.set(k, v);
    }),
    removeItem: vi.fn(async (k: string) => {
      disk.map.delete(k);
    }),
  },
}));

const profile = vi.hoisted(() => ({ preferredLocale: null as 'en' | 'ta' | null }));
vi.mock('../api/auth', () => ({ logout: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../api/farmer', () => ({
  getMyFarmerProfile: vi.fn(async () => ({
    id: 'f-1',
    tohfaFarmerId: 'F-001',
    fullName: 'Velu',
    mobile: '9876543210',
    aadhaarLast4: '4321',
    preferredLocale: profile.preferredLocale,
  })),
  maskMobile: (m?: string) => (m ? `xxxxxx${m.slice(-4)}` : '—'),
  updateMyFarmerProfile: vi.fn(),
}));
vi.mock('../api/farms', () => ({ getFarms: vi.fn().mockResolvedValue([]) }));
vi.mock('../api/notificationPreferences', () => ({
  getMyNotificationPreferences: vi.fn().mockResolvedValue([]),
  updateNotificationPreference: vi.fn(),
}));

import { SettingsScreen } from '../screens/profile/SettingsScreen';
import { getLocale, setLocale } from '../../../i18n/farmer';
import { readSavedLocale } from '../../../i18n/savedLocale';

async function openSettings(): Promise<void> {
  await act(async () => {
    renderer.create(<SettingsScreen onBack={vi.fn()} onSignOut={vi.fn()} />);
  });
  for (let i = 0; i < 3; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

beforeEach(() => {
  disk.map.clear();
});

describe('Settings keeps the language when the profile has none', () => {
  it('a Tamil app stays Tamil, on screen and on the phone, when the profile has no language', async () => {
    setLocale('ta');
    profile.preferredLocale = null;
    await openSettings();
    expect(getLocale()).toBe('ta');
    expect(await readSavedLocale()).toBe('ta');
  });

  it('a language the server holds still applies (server English over a Tamil app)', async () => {
    setLocale('ta');
    profile.preferredLocale = 'en';
    await openSettings();
    expect(getLocale()).toBe('en');
    expect(await readSavedLocale()).toBe('en');
  });

  it('a language the server holds still applies (server Tamil over an English app)', async () => {
    setLocale('en');
    profile.preferredLocale = 'ta';
    await openSettings();
    expect(getLocale()).toBe('ta');
    expect(await readSavedLocale()).toBe('ta');
  });
});
