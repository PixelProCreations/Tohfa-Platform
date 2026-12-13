import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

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

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  Skeleton: 'Skeleton',
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  ModalSafeArea: 'ModalSafeArea',
  appAlert: vi.fn(),
}));

vi.mock('../api/auth', () => ({ logout: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../api/farmer', () => ({
  getMyFarmerProfile: vi.fn().mockResolvedValue({
    id: 'f-1',
    tohfaFarmerId: 'F-001',
    fullName: 'Velu',
    mobile: '9876543210',
    aadhaarLast4: '4321',
    farmingExperienceYears: 12,
    address: 'Kothagiri, Nilgiris',
    preferredLocale: 'en',
  }),
  maskMobile: (m?: string) => (m ? `xxxxxx${m.slice(-4)}` : '—'),
  updateMyFarmerProfile: vi.fn().mockResolvedValue({ preferredLocale: 'en' }),
}));
vi.mock('../api/farms', () => ({
  getFarms: vi.fn().mockResolvedValue([
    { id: 'farm-1', name: 'Green Plot', district: 'Erode', village: 'Sathy', isPrimary: true },
  ]),
}));
vi.mock('../api/notificationPreferences', () => ({
  getMyNotificationPreferences: vi.fn().mockResolvedValue([]),
  updateNotificationPreference: vi.fn().mockResolvedValue({ category: 'WEATHER', enabled: true }),
}));

import { SettingsScreen } from '../screens/profile/SettingsScreen';
import { t } from '../../../i18n/farmer';
import en from '../../../i18n/farmer.en.json';
import ta from '../../../i18n/farmer.ta.json';

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => n.props?.['testID'] === id);
}

function allText(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  if (!Array.isArray(node.children)) return '';
  return node.children.map((c) => allText(c as ReactTestInstance | string)).join(' ');
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Farmer SettingsScreen profile accordion', () => {
  it('makes only the Farmer Profile card an accordion and leaves Preferences/Security/Support/Account always open', async () => {
    const onNavigateToProfile = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <SettingsScreen
          onBack={vi.fn()}
          onNavigateToProfile={onNavigateToProfile}
          onSignOut={vi.fn()}
          onSwitchAccount={vi.fn().mockResolvedValue(undefined)}
        />,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Other sections are NOT accordions — their cards are immediately visible
    for (const sec of ['preferences', 'security', 'support', 'account'] as const) {
      expect(byTestId(tree, `farmerSettings.section.${sec}.header`)).toHaveLength(0);
    }
    const initialText = allText(tree.root);
    expect(initialText).toContain(t('farmer.profile.settings.language'));
    expect(initialText).toContain(t('farmer.profile.settings.notifications'));
    expect(initialText).toContain(t('farmer.profile.settings.dataStorage'));
    expect(initialText).toContain(t('farmer.profile.settings.changePassword'));
    expect(initialText).toContain(t('farmer.profile.settings.aboutSupport'));
    expect(initialText).toContain(t('farmer.profile.settings.switchAccount'));
    expect(initialText).toContain(t('farmer.common.signOut'));

    // Profile card starts collapsed as an accordion button
    const profileHdr = byTestId(tree, 'farmerSettings.profile.header');
    expect(profileHdr).toHaveLength(1);
    expect(profileHdr[0]!.props.accessibilityRole).toBe('button');
    expect(profileHdr[0]!.props.accessibilityState).toEqual({ expanded: false });
    expect(byTestId(tree, 'farmerSettings.profile.body')).toHaveLength(0);

    // Tapping Profile header expands profile details inside Settings
    await act(async () => {
      profileHdr[0]!.props.onPress();
    });
    expect(byTestId(tree, 'farmerSettings.profile.header')[0]!.props.accessibilityState).toEqual({
      expanded: true,
    });
    const body = byTestId(tree, 'farmerSettings.profile.body');
    expect(body).toHaveLength(1);
    const bodyText = allText(body[0]!);
    expect(bodyText).toContain('F-001');
    expect(bodyText).toContain('Green Plot');
    expect(bodyText).toContain('xxxxxx3210');
    expect(bodyText).toContain('Kothagiri, Nilgiris');

    // View full profile button inside expanded body navigates to PersonalDetails
    const fullBtn = byTestId(tree, 'farmerSettings.profile.viewFullBtn');
    expect(fullBtn).toHaveLength(1);
    await act(async () => {
      fullBtn[0]!.props.onPress();
    });
    expect(onNavigateToProfile).toHaveBeenCalledTimes(1);

    // Tapping Profile header again collapses it
    await act(async () => {
      byTestId(tree, 'farmerSettings.profile.header')[0]!.props.onPress();
    });
    expect(byTestId(tree, 'farmerSettings.profile.header')[0]!.props.accessibilityState).toEqual({
      expanded: false,
    });
    expect(byTestId(tree, 'farmerSettings.profile.body')).toHaveLength(0);
  });

  it('owner 2026-12-14: the profile header is announced as expand/collapse with its state, not "View farmer profile"', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<SettingsScreen onBack={vi.fn()} onSignOut={vi.fn()} />);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const header = () => byTestId(tree, 'farmerSettings.profile.header')[0]!;
    expect(header().props.accessibilityRole).toBe('button');
    expect(header().props.accessibilityLabel).toBe(
      `${t('farmer.profile.settings.expandProfileA11y')}, ${t('farmer.profile.settings.sectionCollapsed')}`,
    );
    expect(header().props.accessibilityLabel).not.toContain(t('farmer.profile.settings.viewProfileA11y'));

    await act(async () => {
      header().props.onPress();
    });
    expect(header().props.accessibilityState).toEqual({ expanded: true });
    expect(header().props.accessibilityLabel).toBe(
      `${t('farmer.profile.settings.collapseProfileA11y')}, ${t('farmer.profile.settings.sectionExpanded')}`,
    );
  });

  it('has English and Tamil accordion accessibility and profile action strings', () => {
    for (const k of [
      'farmer.profile.settings.sectionExpanded',
      'farmer.profile.settings.sectionCollapsed',
      'farmer.profile.settings.viewFullProfile',
    ] as const) {
      expect((en as Record<string, string>)[k]?.trim()).toBeTruthy();
      expect((ta as Record<string, string>)[k]?.trim()).toBeTruthy();
    }
  });
});
