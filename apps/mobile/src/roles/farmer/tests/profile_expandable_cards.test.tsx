/**
 * ProfileScreen section cards (Personal Details, Farm & FMB, Certifications, Audits,
 * Farm Rating, Soil Test) use a consistent expandable card pattern: each header toggles
 * its body while keeping its dedicated action button (e.g. Personal Details "Edit"),
 * and the top profile hero card retains its Edit Profile button.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance, type ReactTestRendererJSON } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  LayoutAnimation: {
    configureNext: vi.fn(),
    Presets: { easeInEaseOut: {} },
  },
  Modal: 'Modal',
  Platform: {
    OS: 'android',
    Version: 33,
    select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'],
  },
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  Share: { share: vi.fn() },
  StyleSheet: {
    create: (s: Record<string, unknown>) => s,
    hairlineWidth: 1,
    absoluteFill: {},
  },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  UIManager: { setLayoutAnimationEnabledExperimental: vi.fn() },
  View: 'View',
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
  Polygon: 'Polygon',
  Polyline: 'Polyline',
  Rect: 'Rect',
}));

vi.mock('react-native-image-picker', () => ({
  launchCamera: vi.fn(),
  launchImageLibrary: vi.fn(),
}));

vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  FARM_MAP_FALLBACK_CENTER: [76.87, 11.41],
  FarmBoundaryMap: 'FarmBoundaryMap',
  Icon: 'Icon',
  ModalSafeArea: 'ModalSafeArea',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
  appAlert: vi.fn(),
  isFarmMapAvailable: () => false,
  useDocumentPreview: () => ({ open: vi.fn(), viewer: null }),
}));

import { createKeychainMock } from '../../../tests/mocks/keychainMock';

vi.mock('react-native-keychain', () => createKeychainMock());

vi.mock('../screens/profile/profileSections/useProfileData', () => ({
  useProfileData: () => ({
    personalDetails: {
      fullName: 'Mahalingam Bellie',
      dob: '1972-06-14',
      mobile: '+919871100001',
      aadhaar: 'XXXX XXXX 4821',
      yearsInOrganic: '26',
      farmingType: 'ORGANIC',
      farmName: 'Home plot',
      location: '14 Aravenu Road',
      photoUrl: null,
    },
    setPersonalDetails: vi.fn(),
    farmDetails: {
      acres: '4.3',
      zones: '2',
      farms: '1',
      fmbPts: '0',
      waterSource: 'Well',
      tags: [],
    },
    setFarmDetails: vi.fn(),
    farmsList: [],
    farmsLoading: false,
    farmerId: 'TOHFA-F-2026-0002',
    latestSoilTest: null,
    soilLoading: false,
    selectedLocale: 'en',
    setSelectedLocale: vi.fn(),
    previewMapFailed: false,
    setPreviewMapFailed: vi.fn(),
    loadFarms: vi.fn(),
  }),
}));

vi.mock('../screens/profile/profileSections/useProfileCertifications', () => ({
  useProfileCertifications: () => ({
    certsLoading: false,
    certsError: null,
    retryCerts: vi.fn(),
    certSummary: [],
    worstCert: null,
    certStatTone: { fg: '#2E7D32' },
    certStatLabel: 'Valid',
  }),
}));

vi.mock('../screens/profile/profileSections/useProfileAudits', () => ({
  useProfileAudits: () => ({
    auditsState: { kind: 'ready', data: [] },
    retryAudits: vi.fn(),
    auditItems: [],
    nextAudit: null,
    pastAudits: [],
    auditsDoneThisYear: 0,
    auditQuickStatValue: 'None scheduled',
  }),
}));

vi.mock('../screens/profile/profileSections/useProfileRating', () => ({
  useProfileRating: () => ({
    ratingLoading: false,
    ratingView: {
      isRated: false,
      overallRating: null,
      tierLabelKey: null,
      modules: [
        { categoryCode: 'SOIL', nameKey: 'farmer.profile.rating.notRatedTitle', score: null, isRated: false },
      ],
    },
  }),
}));

import { ProfileScreen } from '../screens/profile/ProfileScreen';

function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => n.props?.testID === id);
}

async function mount(props: React.ComponentProps<typeof ProfileScreen> = {}): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ProfileScreen {...props} />);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return tree;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ProfileScreen expandable section cards & edit buttons', () => {
  it('removes the top hero card Edit button while Personal Details card retains its Edit button', async () => {
    const onNavigateToPersonalDetails = vi.fn();
    const tree = await mount({ onNavigateToPersonalDetails });

    expect(byTestId(tree, 'profileHeader.editProfileBtn')).toHaveLength(0);

    const personalEdit = byTestId(tree, 'personalDetailsCard.editBtn');
    expect(personalEdit).toHaveLength(1);
    act(() => {
      personalEdit[0]!.props.onPress();
    });
    expect(onNavigateToPersonalDetails).toHaveBeenCalledTimes(1);
    expect(onNavigateToPersonalDetails).toHaveBeenLastCalledWith(true);
  });

  it('all 6 profile section cards are expandable/collapsible with Farm & FMB open by default', async () => {
    const tree = await mount();

    const sectionIds = ['personal', 'farm', 'certifications', 'audits', 'rating', 'soil'] as const;
    for (const id of sectionIds) {
      const header = byTestId(tree, `profile.section.${id}.header`);
      expect(header, `missing header for ${id}`).toHaveLength(1);
      const expectedExpanded = id === 'farm';
      expect(header[0]!.props.accessibilityState?.expanded).toBe(expectedExpanded);
    }

    // Personal Details starts collapsed (full details body hidden), then expands on tap
    expect(byTestId(tree, 'profile.section.personal.body')).toHaveLength(0);
    act(() => {
      byTestId(tree, 'profile.section.personal.header')[0]!.props.onPress();
    });
    expect(byTestId(tree, 'profile.section.personal.header')[0]!.props.accessibilityState?.expanded).toBe(true);
    expect(byTestId(tree, 'profile.section.personal.body')).toHaveLength(1);
    expect(renderedText(tree.toJSON()).join('\n')).toContain('XXXX XXXX 4821');

    // Farm & FMB starts expanded and collapses when its header is tapped
    expect(byTestId(tree, 'profile.section.farm.body')).toHaveLength(1);
    act(() => {
      byTestId(tree, 'profile.section.farm.header')[0]!.props.onPress();
    });
    expect(byTestId(tree, 'profile.section.farm.body')).toHaveLength(0);

    // Remaining sections expand cleanly when tapped
    for (const id of ['certifications', 'audits', 'rating', 'soil'] as const) {
      expect(byTestId(tree, `profile.section.${id}.body`)).toHaveLength(0);
      act(() => {
        byTestId(tree, `profile.section.${id}.header`)[0]!.props.onPress();
      });
      expect(byTestId(tree, `profile.section.${id}.header`)[0]!.props.accessibilityState?.expanded).toBe(true);
      expect(byTestId(tree, `profile.section.${id}.body`)).toHaveLength(1);
    }
  });
});
