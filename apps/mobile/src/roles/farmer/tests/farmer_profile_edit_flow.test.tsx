import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import * as fs from 'node:fs';
import * as path from 'node:path';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  // BackHandler .. UIManager: only for the ProfileScreen render (owner 2026-12-14 test).
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  LayoutAnimation: { configureNext: vi.fn(), Presets: { easeInEaseOut: {} } },
  Modal: 'Modal',
  Platform: {
    OS: 'android',
    Version: 33,
    select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'],
  },
  Pressable: 'Pressable',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  Share: { share: vi.fn() },
  StyleSheet: {
    create: (s: Record<string, unknown>) => s,
    flatten: (s: unknown) => s,
    absoluteFill: {},
    hairlineWidth: 1,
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
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
  appAlert: vi.fn(),
  isFarmMapAvailable: () => false,
  useDocumentPreview: () => ({ open: vi.fn(), viewer: null }),
}));

import { createKeychainMock } from '../../../tests/mocks/keychainMock';

vi.mock('react-native-keychain', () => createKeychainMock());

const mockGetProfile = vi.fn();
const mockUpdateProfile = vi.fn();
const mockRequestEmailOtp = vi.fn();
const mockVerifyEmailOtp = vi.fn();

vi.mock('../api/farmer', () => ({
  getMyFarmerProfile: (...args: unknown[]) => mockGetProfile(...args),
  updateMyFarmerProfile: (...args: unknown[]) => mockUpdateProfile(...args),
  requestFarmerEmailOtp: (...args: unknown[]) => mockRequestEmailOtp(...args),
  verifyFarmerEmailOtp: (...args: unknown[]) => mockVerifyEmailOtp(...args),
  maskAadhaar: (l4?: string | null) => (l4 ? `XXXX XXXX ${l4}` : '—'),
  maskMobile: (m?: string | null) => (m ? `xxxxxx${m.slice(-4)}` : '—'),
}));

const mockOpenPhotoMenu = vi.fn();
vi.mock('../screens/profile/profileSections/useProfilePhoto', () => ({
  useProfilePhoto: () => ({ busy: false, openPhotoMenu: mockOpenPhotoMenu }),
}));

// ProfileScreen's data hooks, stubbed the same way profile_expandable_cards.test.tsx does, so
// the ProfileScreen wiring test below renders the real screen instead of grepping its source.
vi.mock('../screens/profile/profileSections/useProfileData', () => ({
  useProfileData: () => ({
    personalDetails: {
      fullName: 'Mahalingam Bellie',
      dob: '1982-04-15',
      mobile: '+919812345678',
      aadhaar: 'XXXX XXXX 4321',
      yearsInOrganic: '14',
      farmingType: 'ORGANIC',
      farmName: 'Home plot',
      location: '14 Aravenu Road',
      photoUrl: null,
    },
    setPersonalDetails: vi.fn(),
    farmDetails: { acres: '4.3', zones: '2', farms: '1', fmbPts: '0', waterSource: 'Well', tags: [] },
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
    certStatTone: { fg: 'green' },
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
    ratingView: { isRated: false, overallRating: null, tierLabelKey: null, modules: [] },
  }),
}));

import { ProfileHeader } from '../screens/profile/profileSections/ProfileHeader';
import { PersonalDetailsScreen } from '../screens/profile/PersonalDetailsScreen';
import { ProfileScreen } from '../screens/profile/ProfileScreen';
import { farmingTypeLabel } from '../screens/profile/profileSections/profileHelpers';
import { t } from '../../../i18n/farmer';
import { ApiError, formatErrorMessage } from '../../../shell/api/client';
import { MIN_TOUCH_TARGET } from '../theme';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';

const FARMER_ROOT = path.resolve(__dirname, '..');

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
  mockGetProfile.mockResolvedValue({
    id: 'f-1',
    tohfaFarmerId: 'TOHFA-F-2026-0002',
    fullName: 'Mahalingam Bellie',
    mobile: '+919812345678',
    altMobile: '+919876500001',
    email: 'bellie@farm.in',
    emailVerified: false,
    aadhaarLast4: '4321',
    dob: '1982-04-15',
    gender: 'MALE',
    farmingExperienceYears: 14,
    farmingType: 'Organic',
    address: '14 Aravenu Road',
    kycStatus: 'VERIFIED',
    subscriptionTier: 'FREE',
    isMarketBlocked: false,
    photoUrl: null,
  });
  mockUpdateProfile.mockImplementation(async (patch: Record<string, unknown>) => ({
    id: 'f-1',
    tohfaFarmerId: 'TOHFA-F-2026-0002',
    fullName: patch['fullName'] ?? 'Mahalingam Bellie',
    mobile: '+919812345678',
    altMobile: patch['altMobile'] ?? '+919876500001',
    email: patch['email'] ?? 'bellie@farm.in',
    emailVerified: false,
    aadhaarLast4: '4321',
    dob: patch['dob'] ?? '1982-04-15',
    gender: patch['gender'] ?? 'MALE',
    farmingExperienceYears: patch['farmingExperienceYears'] ?? 14,
    farmingType: patch['farmingType'] ?? 'NATURAL',
    address: patch['address'] ?? '14 Aravenu Road',
    kycStatus: 'VERIFIED',
    subscriptionTier: 'FREE',
    isMarketBlocked: false,
    photoUrl: null,
  }));
});

describe('Farmer Profile & PersonalDetails edit flow', () => {
  it('ProfileHeader renders avatar photo edit without a separate top-card Edit pill button', async () => {
    const onEditPhoto = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ProfileHeader
          personalDetails={{
            fullName: 'Mahalingam Bellie',
            dob: '15 Apr 1982',
            mobile: 'xxxxxx5678',
            aadhaar: 'XXXX XXXX 4321',
            yearsInOrganic: '14',
            farmingType: 'Organic',
            farmName: 'Home plot',
            location: '14 Aravenu Road',
            photoUrl: null,
          }}
          farmerId="TOHFA-F-2026-0002"
          acres="4.3"
          certStatTone={{ fg: '#2E7D32' }}
          certStatLabel="Valid"
          ratingLoading={false}
          ratingView={{ isRated: false, overallRating: 0, tier: null, categoryCount: 0 } as never}
          auditQuickStatValue="None scheduled"
          onBack={vi.fn()}
          onShare={vi.fn()}
          onOpenSettings={vi.fn()}
          onEditPhoto={onEditPhoto}
          onCertPress={vi.fn()}
          onRatingPress={vi.fn()}
          onAuditPress={vi.fn()}
          onAcresPress={vi.fn()}
        />,
      );
    });

    const photoBtn = tree.root.findAll(
      (n) => n.props?.['accessibilityLabel'] === t('farmer.profile.a11y.editPhoto'),
    );
    expect(photoBtn).toHaveLength(1);
    await act(async () => {
      photoBtn[0]!.props.onPress();
    });
    expect(onEditPhoto).toHaveBeenCalledTimes(1);

    expect(byTestId(tree, 'profileHeader.editProfileBtn')).toHaveLength(0);
  });

  it('PersonalDetailsScreen starts in edit mode when startEditing is true and supports altMobile, email, dob, gender, and farmingType', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<PersonalDetailsScreen onBack={vi.fn()} startEditing />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Immediately in edit mode without a second tap
    const inputs = tree.root.findAll((n) => String(n.type) === 'TextInput');
    expect(inputs.length).toBeGreaterThanOrEqual(7);

    // Displays & allows switching fetched farmingType (including 'Organic' normalized to ORGANIC)
    expect(farmingTypeLabel('Organic')).toBe(t('farmer.profile.farmingType.ORGANIC'));
    expect(farmingTypeLabel('Bio-dynamic')).toBe(t('farmer.profile.farmingType.BIODYNAMIC'));

    const altInput = byTestId(tree, 'personalDetails.input.altMobile')[0]!;
    const emailInput = byTestId(tree, 'personalDetails.input.email')[0]!;
    const naturalChip = byTestId(tree, 'personalDetails.farmingType.NATURAL')[0]!;

    await act(async () => {
      altInput.props.onChangeText('9876543211');
      emailInput.props.onChangeText('Bellie.Updated@Farm.IN');
      naturalChip.props.onPress();
    });

    // Trigger Save button (header editBtn switches to Save in edit mode)
    const saveBtn = tree.root.findAll(
      (n) => n.props?.['accessibilityLabel'] === t('farmer.common.save'),
    )[0]!;
    await act(async () => {
      await saveBtn.props.onPress();
    });

    expect(mockUpdateProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: 'Mahalingam Bellie',
        dob: '1982-04-15',
        gender: 'MALE',
        altMobile: '+919876543211',
        farmingType: 'NATURAL',
        farmingExperienceYears: 14,
        address: '14 Aravenu Road',
      }),
    );
    // owner 2026-12-14: the server refuses a changed email in PATCH; it only changes through
    // the code (POST /farmers/me/email/otp + /verify), so Save leaves it out.
    expect(mockUpdateProfile.mock.calls[0]![0]).not.toHaveProperty('email');

    // The typed (unverified) email stays visible with the "not saved yet" notice; the
    // farming type was saved and shows on screen.
    expect(byTestId(tree, 'personalDetails.input.email')[0]!.props.value).toBe('Bellie.Updated@Farm.IN');
    expect(byTestId(tree, 'personalDetails.email.notSavedNotice')).toHaveLength(1);
    expect(allText(tree.root)).toContain(t('farmer.profile.farmingType.NATURAL'));
  });

  it('PersonalDetailsScreen sends email verification OTP and verifies email into Verified badge state', async () => {
    mockRequestEmailOtp.mockResolvedValue({
      email: 'bellie@farm.in',
      expiresAt: '2026-12-14T00:10:00.000Z',
      codeLength: 6,
      _mockCode: '654321',
    });
    mockVerifyEmailOtp.mockResolvedValue({
      id: 'f-1',
      tohfaFarmerId: 'TOHFA-F-2026-0002',
      fullName: 'Mahalingam Bellie',
      mobile: '+919812345678',
      altMobile: '+919876500001',
      email: 'bellie@farm.in',
      emailVerified: true,
      aadhaarLast4: '4321',
      dob: '1982-04-15',
      gender: 'MALE',
      farmingExperienceYears: 14,
      farmingType: 'Organic',
      address: '14 Aravenu Road',
      kycStatus: 'VERIFIED',
      subscriptionTier: 'FREE',
      isMarketBlocked: false,
      photoUrl: null,
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<PersonalDetailsScreen onBack={vi.fn()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const verifyBtn = byTestId(tree, 'personalDetails.email.verifyBtn');
    expect(verifyBtn).toHaveLength(1);

    await act(async () => {
      await verifyBtn[0]!.props.onPress();
    });
    expect(mockRequestEmailOtp).toHaveBeenCalledWith('bellie@farm.in');
    expect(byTestId(tree, 'personalDetails.email.otpBox')).toHaveLength(1);

    const otpInput = byTestId(tree, 'personalDetails.email.otpInput')[0]!;
    await act(async () => {
      otpInput.props.onChangeText('654321');
    });

    const confirmBtn = byTestId(tree, 'personalDetails.email.confirmOtpBtn')[0]!;
    await act(async () => {
      await confirmBtn.props.onPress();
    });

    expect(mockVerifyEmailOtp).toHaveBeenCalledWith({ email: 'bellie@farm.in', code: '654321' });
    expect(byTestId(tree, 'personalDetails.email.otpBox')).toHaveLength(0);
    expect(byTestId(tree, 'personalDetails.email.verifiedBadge')).toHaveLength(1);
  });

  it('ProfileScreen uses inline useProfilePhoto for avatar pencil and opens PersonalDetails in edit mode', async () => {
    // owner 2026-12-14: was a source-text grep; now renders the real ProfileScreen and taps.
    const onNavigateToPersonalDetails = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ProfileScreen onNavigateToPersonalDetails={onNavigateToPersonalDetails} />);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const pencil = tree.root.findAll(
      (n) => n.props?.['accessibilityLabel'] === t('farmer.profile.a11y.editPhoto') && typeof n.props?.['onPress'] === 'function',
    );
    expect(pencil).toHaveLength(1);
    await act(async () => {
      pencil[0]!.props.onPress();
    });
    expect(mockOpenPhotoMenu).toHaveBeenCalledTimes(1);

    const personalEdit = byTestId(tree, 'personalDetailsCard.editBtn');
    expect(personalEdit).toHaveLength(1);
    await act(async () => {
      personalEdit[0]!.props.onPress();
    });
    expect(onNavigateToPersonalDetails).toHaveBeenCalledWith(true);

    // useProfileData is stubbed above, so whether it maps farmingType stays a source check.
    const dataSrc = fs.readFileSync(
      path.join(FARMER_ROOT, 'screens', 'profile', 'profileSections', 'useProfileData.ts'),
      'utf8',
    );
    expect(dataSrc).toContain('farmingType');
  });
});

// ──────────────────────────────────────────────────────────────────────────
// owner 2026-12-14: Personal Details edit fixes (alternate mobile, email code box,
// accessibility, touch targets, colour tokens, i18n).
// ──────────────────────────────────────────────────────────────────────────

const OTP_SENT = {
  email: 'bellie@farm.in',
  expiresAt: '2026-12-14T00:10:00.000Z',
  codeLength: 6,
};

const VERIFIED_PROFILE = {
  id: 'f-1',
  tohfaFarmerId: 'TOHFA-F-2026-0002',
  fullName: 'Mahalingam Bellie',
  mobile: '+919812345678',
  altMobile: '+919876500001',
  email: 'bellie@farm.in',
  emailVerified: true,
  aadhaarLast4: '4321',
  dob: '1982-04-15',
  gender: 'MALE',
  farmingExperienceYears: 14,
  farmingType: 'Organic',
  address: '14 Aravenu Road',
  kycStatus: 'VERIFIED',
  subscriptionTier: 'FREE',
  isMarketBlocked: false,
  photoUrl: null,
};

function problem(init: Record<string, unknown>): ApiError {
  return new ApiError({ type: 'about:blank', title: 'Error', ...init } as never);
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mountDetails(startEditing: boolean): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<PersonalDetailsScreen onBack={vi.fn()} startEditing={startEditing} />);
  });
  await flush();
  return tree;
}

async function pressSave(tree: renderer.ReactTestRenderer): Promise<void> {
  const saveBtn = tree.root.findAll((n) => n.props?.['accessibilityLabel'] === t('farmer.common.save'))[0]!;
  await act(async () => {
    await saveBtn.props.onPress();
  });
}

async function typeInto(tree: renderer.ReactTestRenderer, testID: string, value: string): Promise<void> {
  await act(async () => {
    byTestId(tree, testID)[0]!.props.onChangeText(value);
  });
}

async function openCodeBox(tree: renderer.ReactTestRenderer): Promise<void> {
  await act(async () => {
    await byTestId(tree, 'personalDetails.email.verifyBtn')[0]!.props.onPress();
  });
}

function textNodesEqualTo(tree: renderer.ReactTestRenderer, text: string): ReactTestInstance[] {
  return tree.root.findAll((n) => String(n.type) === 'Text' && allText(n).trim() === text);
}

function digitsOf(value: string): string {
  return value.replace(/\D/g, '');
}

function flatStyle(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) return Object.assign({}, ...style.filter(Boolean).map(flatStyle));
  return (style ?? {}) as Record<string, unknown>;
}

function tapHeight(node: ReactTestInstance): number {
  const height = Number(flatStyle(node.props['style'])['height'] ?? 0);
  const slop = (node.props['hitSlop'] ?? {}) as { top?: number; bottom?: number };
  return height + (slop.top ?? 0) + (slop.bottom ?? 0);
}

describe('owner 2026-12-14: Personal Details validation blocks a bad save', () => {
  it('owner 2026-12-14: a bad email blocks save and shows the email error', async () => {
    const tree = await mountDetails(true);
    await typeInto(tree, 'personalDetails.input.email', 'bad-email');
    await pressSave(tree);
    expect(mockUpdateProfile).not.toHaveBeenCalled();
    expect(allText(tree.root)).toContain(t('farmer.validation.emailInvalid'));
  });

  it('owner 2026-12-14: a bad alternate mobile blocks save and shows the mobile error', async () => {
    const tree = await mountDetails(true);
    await typeInto(tree, 'personalDetails.input.altMobile', '12345');
    await pressSave(tree);
    expect(mockUpdateProfile).not.toHaveBeenCalled();
    expect(allText(tree.root)).toContain(t('farmer.validation.mobileInvalid'));
  });

  it('owner 2026-12-14: an alternate mobile equal to the primary is blocked before any request', async () => {
    const tree = await mountDetails(true);
    // Primary is +919812345678 (see beforeEach); typed in the friendly format.
    await typeInto(tree, 'personalDetails.input.altMobile', '98123 45678');
    await pressSave(tree);
    expect(mockUpdateProfile).not.toHaveBeenCalled();
    expect(allText(tree.root)).toContain(t('farmer.profile.personal.altMobileSameAsPrimary'));
  });

  it('owner 2026-12-14: a server 422 for altMobile (equals primary) shows the field error, not a page error', async () => {
    const serverDetail = 'Alternate mobile must differ from your primary registered mobile number.';
    mockUpdateProfile.mockRejectedValueOnce(
      problem({
        status: 422,
        code: 'VALIDATION_FAILED',
        detail: serverDetail,
        errors: { 'body.altMobile': ['Alternate mobile must differ from primary mobile.'] },
      }),
    );
    const tree = await mountDetails(true);
    await typeInto(tree, 'personalDetails.input.altMobile', '9876543211');
    await pressSave(tree);
    expect(mockUpdateProfile).toHaveBeenCalledTimes(1);
    expect(textNodesEqualTo(tree, t('farmer.profile.personal.altMobileSameAsPrimary'))).toHaveLength(1);
    expect(allText(tree.root)).not.toContain(serverDetail);

    // Editing the number clears the server's field error.
    await typeInto(tree, 'personalDetails.input.altMobile', '9876543212');
    expect(textNodesEqualTo(tree, t('farmer.profile.personal.altMobileSameAsPrimary'))).toHaveLength(0);
  });
});

describe('owner 2026-12-14: alternate mobile input keeps every digit', () => {
  it.each(['+91 98765 43210', '98765 43210', '09876543210'])(
    'owner 2026-12-14: typing %s keeps all digits and sends +919876543210',
    async (typed) => {
      const tree = await mountDetails(true);
      await typeInto(tree, 'personalDetails.input.altMobile', typed);
      const input = byTestId(tree, 'personalDetails.input.altMobile')[0]!;
      expect(digitsOf(String(input.props.value))).toBe(digitsOf(typed));
      // The native maxLength must never cut a digit off what the farmer typed or pasted.
      expect(input.props.maxLength ?? Number.POSITIVE_INFINITY).toBeGreaterThanOrEqual(typed.length);

      await pressSave(tree);
      expect(mockUpdateProfile).toHaveBeenLastCalledWith(expect.objectContaining({ altMobile: '+919876543210' }));
      // Back in view mode the saved number reads in the same friendly format.
      expect(allText(tree.root)).toContain('+91 98765 43210');
    },
  );

  it('owner 2026-12-14: view and edit mode show the alternate mobile in the same +91 format', async () => {
    const view = await mountDetails(false);
    const viewText = allText(view.root);
    expect(viewText).toContain('+91 98765 00001');
    expect(viewText).not.toContain('+919876500001');

    const edit = await mountDetails(true);
    expect(byTestId(edit, 'personalDetails.input.altMobile')[0]!.props.value).toBe('+91 98765 00001');
  });
});

describe('owner 2026-12-14: email verification code box', () => {
  it('owner 2026-12-14: an OTP request error appears under the email row, not at the top of the page', async () => {
    const err = problem({ status: 503, code: 'EMAIL_NOT_CONFIGURED', detail: 'Email delivery is not configured.' });
    mockRequestEmailOtp.mockRejectedValueOnce(err);
    const tree = await mountDetails(false);
    await openCodeBox(tree);

    // owner 2026-12-14: shown in the farmer's language, not the server's English detail.
    const message = t('error.EMAIL_NOT_CONFIGURED');
    expect(message).not.toBe(formatErrorMessage(err, t('error.generic')));
    const underEmail = byTestId(tree, 'personalDetails.email.requestError');
    expect(underEmail).toHaveLength(1);
    expect(allText(underEmail[0]!).trim()).toBe(message);
    // Shown once: the page-level save error stays empty.
    expect(textNodesEqualTo(tree, message)).toHaveLength(1);
    expect(byTestId(tree, 'personalDetails.email.otpBox')).toHaveLength(0);
  });

  it('owner 2026-12-14: the resend cooldown disables Resend, then re-enables it; a server retryAfter restarts it', async () => {
    mockRequestEmailOtp.mockResolvedValue(OTP_SENT);
    const tree = await mountDetails(false);
    vi.useFakeTimers();
    try {
      await openCodeBox(tree);
      const resend = () => byTestId(tree, 'personalDetails.email.resendBtn')[0]!;
      expect(resend().props.disabled).toBe(true);
      expect(resend().props.accessibilityState).toMatchObject({ disabled: true });

      let ticks = 0;
      while (resend().props.disabled && ticks < 300) {
        await act(async () => {
          vi.advanceTimersByTime(1000);
        });
        ticks += 1;
      }
      expect(ticks).toBeGreaterThan(1);
      expect(resend().props.disabled).toBe(false);
      expect(resend().props.accessibilityLabel).toBe(t('farmer.profile.personal.a11yResendCode'));

      // The server refuses the resend and says how long to wait (problem meta).
      mockRequestEmailOtp.mockRejectedValueOnce(
        problem({ status: 429, code: 'OTP_RESEND_TOO_SOON', detail: 'Wait 42 seconds.', meta: { retryAfterSeconds: 42 } }),
      );
      await act(async () => {
        await resend().props.onPress();
      });
      expect(resend().props.disabled).toBe(true);
      expect(resend().props.accessibilityLabel).toBe(t('farmer.profile.personal.a11yResendIn', { seconds: 42 }));
    } finally {
      vi.useRealTimers();
    }
  });

  it('owner 2026-12-14: Cancel closes the code box (box Cancel and the edit-mode Cancel)', async () => {
    mockRequestEmailOtp.mockResolvedValue(OTP_SENT);
    const view = await mountDetails(false);
    await openCodeBox(view);
    expect(byTestId(view, 'personalDetails.email.otpBox')).toHaveLength(1);
    await act(async () => {
      byTestId(view, 'personalDetails.email.cancelOtpBtn')[0]!.props.onPress();
    });
    expect(byTestId(view, 'personalDetails.email.otpBox')).toHaveLength(0);

    const edit = await mountDetails(true);
    await openCodeBox(edit);
    expect(byTestId(edit, 'personalDetails.email.otpBox')).toHaveLength(1);
    const cancelEdit = edit.root.findAll(
      (n) => String(n.type) === 'Pressable' && allText(n).trim() === t('farmer.common.cancel'),
    );
    expect(cancelEdit).toHaveLength(1);
    await act(async () => {
      cancelEdit[0]!.props.onPress();
    });
    expect(byTestId(edit, 'personalDetails.email.otpBox')).toHaveLength(0);
  });

  it('owner 2026-12-14: the Verify button needs the full code length the server sent', async () => {
    mockRequestEmailOtp.mockResolvedValue(OTP_SENT);
    const tree = await mountDetails(false);
    await openCodeBox(tree);
    const confirm = () => byTestId(tree, 'personalDetails.email.confirmOtpBtn')[0]!;

    await typeInto(tree, 'personalDetails.email.otpInput', '1234');
    expect(confirm().props.disabled).toBe(true);
    await typeInto(tree, 'personalDetails.email.otpInput', '12345');
    expect(confirm().props.disabled).toBe(true);
    await typeInto(tree, 'personalDetails.email.otpInput', '123456');
    expect(confirm().props.disabled).toBe(false);
  });

  it('owner 2026-12-14: editing the email while a code is being verified never overwrites the newer typing', async () => {
    mockRequestEmailOtp.mockResolvedValue(OTP_SENT);
    let resolveVerify!: (p: unknown) => void;
    mockVerifyEmailOtp.mockImplementation(() => new Promise((resolve) => { resolveVerify = resolve; }));
    const tree = await mountDetails(true);
    await openCodeBox(tree);
    await typeInto(tree, 'personalDetails.email.otpInput', '654321');
    await act(async () => {
      void byTestId(tree, 'personalDetails.email.confirmOtpBtn')[0]!.props.onPress();
    });

    await typeInto(tree, 'personalDetails.input.email', 'newer@farm.in');
    // Changing the address closes the box for the old one.
    expect(byTestId(tree, 'personalDetails.email.otpBox')).toHaveLength(0);

    await act(async () => {
      resolveVerify(VERIFIED_PROFILE);
    });
    await flush();
    expect(byTestId(tree, 'personalDetails.input.email')[0]!.props.value).toBe('newer@farm.in');
    expect(byTestId(tree, 'personalDetails.email.otpBox')).toHaveLength(0);
  });
});

describe('owner 2026-12-14: accessibility labels, roles and touch targets', () => {
  it('owner 2026-12-14: the email code box controls have spoken labels and roles', async () => {
    mockRequestEmailOtp.mockResolvedValue(OTP_SENT);
    const tree = await mountDetails(false);

    const verify = byTestId(tree, 'personalDetails.email.verifyBtn')[0]!;
    expect(verify.props.accessibilityRole).toBe('button');
    expect(verify.props.accessibilityLabel).toBe(t('farmer.profile.personal.verifyEmail'));
    expect(verify.props.hitSlop).toBeDefined();

    await openCodeBox(tree);
    const input = byTestId(tree, 'personalDetails.email.otpInput')[0]!;
    expect(input.props.accessibilityLabel).toBe(t('farmer.profile.personal.a11yEmailCode'));

    const confirm = byTestId(tree, 'personalDetails.email.confirmOtpBtn')[0]!;
    expect(confirm.props.accessibilityRole).toBe('button');
    expect(confirm.props.accessibilityLabel).toBe(t('farmer.profile.personal.a11yVerifyEmailCode'));
    expect(confirm.props.accessibilityState).toMatchObject({ disabled: true });

    const resend = byTestId(tree, 'personalDetails.email.resendBtn')[0]!;
    expect(resend.props.accessibilityRole).toBe('button');
    expect(String(resend.props.accessibilityLabel)).toMatch(/\d+/);
    expect(resend.props.hitSlop).toBeDefined();

    const cancel = byTestId(tree, 'personalDetails.email.cancelOtpBtn')[0]!;
    expect(cancel.props.accessibilityRole).toBe('button');
    expect(cancel.props.accessibilityLabel).toBe(t('farmer.profile.personal.a11yCancelEmailCode'));
    expect(cancel.props.hitSlop).toBeDefined();
  });

  it('owner 2026-12-14: farming-type chips are radio options that announce which one is selected', async () => {
    const tree = await mountDetails(true);
    const organic = byTestId(tree, 'personalDetails.farmingType.ORGANIC')[0]!;
    const natural = byTestId(tree, 'personalDetails.farmingType.NATURAL')[0]!;
    expect(organic.props.accessibilityRole).toBe('radio');
    expect(organic.props.accessibilityLabel).toBe(farmingTypeLabel('ORGANIC'));
    expect(organic.props.accessibilityState).toMatchObject({ selected: true });
    expect(natural.props.accessibilityState).toMatchObject({ selected: false });
    expect(organic.props.hitSlop).toBeDefined();
  });

  it('owner 2026-12-14: the Personal Details camera badge reaches the minimum touch target', async () => {
    const tree = await mountDetails(false);
    const badge = tree.root.findAll(
      (n) => n.props?.['accessibilityLabel'] === t('farmer.profile.a11y.editPhoto') && typeof n.props?.['onPress'] === 'function',
    );
    expect(badge).toHaveLength(1);
    expect(badge[0]!.props.accessibilityRole).toBe('button');
    expect(tapHeight(badge[0]!)).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
  });

  it('owner 2026-12-14: the Profile avatar pencil is a labelled button with a full-size tap area', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ProfileHeader
          personalDetails={{
            fullName: 'Mahalingam Bellie',
            dob: '15 Apr 1982',
            mobile: 'xxxxxx5678',
            aadhaar: 'XXXX XXXX 4321',
            yearsInOrganic: '14',
            farmingType: 'Organic',
            farmName: 'Home plot',
            location: '14 Aravenu Road',
            photoUrl: null,
          }}
          farmerId="TOHFA-F-2026-0002"
          acres="4.3"
          certStatTone={{ fg: 'green' }}
          certStatLabel="Valid"
          ratingLoading={false}
          ratingView={{ isRated: false, overallRating: 0, tier: null, categoryCount: 0 } as never}
          auditQuickStatValue="None scheduled"
          onBack={vi.fn()}
          onShare={vi.fn()}
          onOpenSettings={vi.fn()}
          onEditPhoto={vi.fn()}
          onCertPress={vi.fn()}
          onRatingPress={vi.fn()}
          onAuditPress={vi.fn()}
          onAcresPress={vi.fn()}
        />,
      );
    });
    const pencil = tree.root.findAll((n) => n.props?.['accessibilityLabel'] === t('farmer.profile.a11y.editPhoto'))[0]!;
    expect(pencil.props.accessibilityRole).toBe('button');
    expect(tapHeight(pencil)).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
  });
});

describe('owner 2026-12-14: colour tokens and translations', () => {
  it.each([
    ['profileSections/profileStyles.ts'],
    ['profileSections/ProfileHeader.tsx'],
    ['PersonalDetailsScreen.tsx'],
  ])('owner 2026-12-14: %s has no hex or rgb/rgba colour literal', (rel) => {
    const src = fs.readFileSync(path.join(FARMER_ROOT, 'screens', 'profile', rel), 'utf8');
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/rgba?\(/);
  });

  const NEW_KEYS = [
    // Restored after an older-copy save erased them.
    'farmer.dashboard.menu.milestones',
    'farmer.dashboard.menu.milestonesSubtitle',
    'farmer.dashboard.menu.milestonesSubtitleOne',
    'farmer.dashboard.menu.milestonesSubtitleNone',
    'farmer.dashboard.milestonesPicker.title',
    'farmer.dashboard.milestonesPicker.subtitle',
    'farmer.dashboard.crops.plotLinePlanting',
    'farmer.dashboard.crops.plannedNotStarted',
    // Profile edit fixes.
    'farmer.profile.personal.altMobileSameAsPrimary',
    'farmer.profile.personal.a11yEmailCode',
    'farmer.profile.personal.a11yVerifyEmailCode',
    'farmer.profile.personal.a11yResendCode',
    'farmer.profile.personal.a11yResendIn',
    'farmer.profile.personal.a11yCancelEmailCode',
    'farmer.profile.settings.expandProfileA11y',
    'farmer.profile.settings.collapseProfileA11y',
    // Email changes go through the code only (new server contract).
    'farmer.profile.personal.emailNotSavedNotice',
    'farmer.profile.personal.emailInUse',
    'farmer.profile.personal.emailCodeWrong',
    'farmer.profile.personal.emailCodeWrongAttempts',
    'farmer.profile.personal.emailCodeLocked',
    // Canaries for the stale-save overwrites.
    'farmer.cropMilestones.noteAdd',
    'farmer.crops.newCropScreen.dates.perennialHint',
  ];

  const placeholders = (s: string) => [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();

  it('owner 2026-12-14: every new key is in en and ta, non-empty, with the same placeholders', () => {
    const en = farmerEn as Record<string, string>;
    const ta = farmerTa as Record<string, string>;
    for (const key of NEW_KEYS) {
      expect(en[key]?.trim(), `en ${key}`).toBeTruthy();
      expect(ta[key]?.trim(), `ta ${key}`).toBeTruthy();
      expect(placeholders(ta[key]!), `placeholders ${key}`).toEqual(placeholders(en[key]!));
    }
  });

  it('owner 2026-12-14: the unused farmingType.notSavedNote key is gone from en and ta', () => {
    expect((farmerEn as Record<string, string>)['farmer.profile.farmingType.notSavedNote']).toBeUndefined();
    expect((farmerTa as Record<string, string>)['farmer.profile.farmingType.notSavedNote']).toBeUndefined();
  });
});

// ──────────────────────────────────────────────────────────────────────────
// owner 2026-12-14: new server contract -- PATCH /farmers/me accepts `email` only as null
// (remove) or the current address; a new address changes only through
// POST /farmers/me/email/otp + /verify.
// ──────────────────────────────────────────────────────────────────────────

const NEW_EMAIL = 'new.mail@farm.in';

function emailInputValue(tree: renderer.ReactTestRenderer): unknown {
  return byTestId(tree, 'personalDetails.input.email')[0]?.props.value;
}

function lastPatch(): Record<string, unknown> {
  return mockUpdateProfile.mock.calls[mockUpdateProfile.mock.calls.length - 1]![0] as Record<string, unknown>;
}

async function pressEditCancel(tree: renderer.ReactTestRenderer): Promise<void> {
  const cancel = tree.root.findAll(
    (n) => String(n.type) === 'Pressable' && allText(n).trim() === t('farmer.common.cancel'),
  )[0]!;
  await act(async () => {
    cancel.props.onPress();
  });
}

async function verifyWithCode(tree: renderer.ReactTestRenderer, code: string): Promise<void> {
  await typeInto(tree, 'personalDetails.email.otpInput', code);
  await act(async () => {
    await byTestId(tree, 'personalDetails.email.confirmOtpBtn')[0]!.props.onPress();
  });
}

describe('owner 2026-12-14: Save never carries a changed email', () => {
  it('owner 2026-12-14: PATCH body never contains a changed email', async () => {
    const tree = await mountDetails(true);
    await typeInto(tree, 'personalDetails.input.email', NEW_EMAIL);
    await typeInto(tree, 'personalDetails.input.fullName', 'Mahalingam B');
    await pressSave(tree);
    expect(mockUpdateProfile).toHaveBeenCalledTimes(1);
    expect(lastPatch()).toMatchObject({ fullName: 'Mahalingam B' });
    expect(lastPatch()).not.toHaveProperty('email');
    expect(JSON.stringify(lastPatch())).not.toContain(NEW_EMAIL);
  });

  it('owner 2026-12-14: PATCH body contains email: null when the farmer cleared it', async () => {
    const tree = await mountDetails(true);
    await typeInto(tree, 'personalDetails.input.email', '');
    await pressSave(tree);
    expect(mockUpdateProfile).toHaveBeenCalledTimes(1);
    expect(lastPatch()).toHaveProperty('email', null);
  });

  it('owner 2026-12-14: an unchanged email is not sent as a change', async () => {
    const tree = await mountDetails(true);
    await typeInto(tree, 'personalDetails.input.fullName', 'Mahalingam B');
    await pressSave(tree);
    const sent = lastPatch()['email'];
    expect(sent === undefined || sent === 'bellie@farm.in').toBe(true);
    // Nothing pending: back to view mode, no notice.
    expect(byTestId(tree, 'personalDetails.input.email')).toHaveLength(0);
    expect(byTestId(tree, 'personalDetails.email.notSavedNotice')).toHaveLength(0);
  });

  it('owner 2026-12-14: an unverified typed email shows the notice, stays typed and is not sent', async () => {
    const tree = await mountDetails(true);
    await typeInto(tree, 'personalDetails.input.email', NEW_EMAIL);
    await typeInto(tree, 'personalDetails.input.address', '22 Ooty Road');
    await pressSave(tree);

    // The other fields were saved.
    expect(lastPatch()).toMatchObject({ address: '22 Ooty Road' });
    expect(lastPatch()).not.toHaveProperty('email');
    // The typed address is kept on screen with a clear notice under the email row.
    expect(emailInputValue(tree)).toBe(NEW_EMAIL);
    const notice = byTestId(tree, 'personalDetails.email.notSavedNotice');
    expect(notice).toHaveLength(1);
    expect(allText(notice[0]!).trim()).toBe(t('farmer.profile.personal.emailNotSavedNotice'));
    // The saved address keeps no Verified claim for the typed one; Verify is offered for it.
    expect(byTestId(tree, 'personalDetails.email.verifiedBadge')).toHaveLength(0);
    expect(byTestId(tree, 'personalDetails.email.verifyBtn')).toHaveLength(1);
  });

  it('owner 2026-12-14: discard resets the typed email to the saved one', async () => {
    const tree = await mountDetails(true);
    await typeInto(tree, 'personalDetails.input.email', NEW_EMAIL);
    await pressSave(tree);
    expect(emailInputValue(tree)).toBe(NEW_EMAIL);

    await pressEditCancel(tree);
    expect(byTestId(tree, 'personalDetails.email.notSavedNotice')).toHaveLength(0);
    const viewText = allText(tree.root);
    expect(viewText).toContain('bellie@farm.in');
    expect(viewText).not.toContain(NEW_EMAIL);

    // Opening edit again starts from the saved address, not the discarded typing.
    const editBtn = tree.root.findAll((n) => n.props?.['accessibilityLabel'] === t('farmer.common.edit'))[0]!;
    await act(async () => {
      editBtn.props.onPress();
    });
    expect(emailInputValue(tree)).toBe('bellie@farm.in');
  });

  it('owner 2026-12-14: a saved, verified email shows the Verified badge', async () => {
    mockGetProfile.mockResolvedValueOnce({ ...VERIFIED_PROFILE });
    const tree = await mountDetails(false);
    expect(byTestId(tree, 'personalDetails.email.verifiedBadge')).toHaveLength(1);
    expect(byTestId(tree, 'personalDetails.email.verifyBtn')).toHaveLength(0);
  });
});

describe('owner 2026-12-14: verifying a new email with a code', () => {
  it('owner 2026-12-14: verify success updates the shown email and badge and refreshes the profile data', async () => {
    mockRequestEmailOtp.mockResolvedValue({ email: NEW_EMAIL, expiresAt: '2026-12-14T00:10:00.000Z', codeLength: 4 });
    mockVerifyEmailOtp.mockResolvedValue({ ...VERIFIED_PROFILE, email: NEW_EMAIL, emailVerified: true });
    const tree = await mountDetails(true);
    await typeInto(tree, 'personalDetails.input.email', NEW_EMAIL);
    await openCodeBox(tree);

    // The code is requested for the TYPED address, and the box uses the server's code length.
    expect(mockRequestEmailOtp).toHaveBeenCalledWith(NEW_EMAIL);
    expect(byTestId(tree, 'personalDetails.email.otpInput')[0]!.props.maxLength).toBe(4);

    await verifyWithCode(tree, '1234');
    expect(mockVerifyEmailOtp).toHaveBeenCalledWith({ email: NEW_EMAIL, code: '1234' });
    expect(byTestId(tree, 'personalDetails.email.otpBox')).toHaveLength(0);
    expect(byTestId(tree, 'personalDetails.email.verifiedBadge')).toHaveLength(1);
    expect(byTestId(tree, 'personalDetails.email.notSavedNotice')).toHaveLength(0);
    expect(emailInputValue(tree)).toBe(NEW_EMAIL);

    // The screen's profile is the verify response: Save then leaves email out (already saved),
    // and the view shows the new address with its badge. The server now holds the new address,
    // so its PATCH response carries it.
    mockUpdateProfile.mockResolvedValueOnce({ ...VERIFIED_PROFILE, email: NEW_EMAIL, emailVerified: true });
    await pressSave(tree);
    const sent = lastPatch()['email'];
    expect(sent === undefined || sent === NEW_EMAIL).toBe(true);
    expect(byTestId(tree, 'personalDetails.input.email')).toHaveLength(0);
    expect(allText(tree.root)).toContain(NEW_EMAIL);
    expect(byTestId(tree, 'personalDetails.email.verifiedBadge')).toHaveLength(1);
  });

  it('owner 2026-12-14: view mode verify success replaces the displayed email from the response', async () => {
    mockRequestEmailOtp.mockResolvedValue(OTP_SENT);
    mockVerifyEmailOtp.mockResolvedValue({ ...VERIFIED_PROFILE, email: 'bellie@farm.in' });
    const tree = await mountDetails(false);
    await openCodeBox(tree);
    await verifyWithCode(tree, '654321');
    expect(byTestId(tree, 'personalDetails.email.verifiedBadge')).toHaveLength(1);
    expect(byTestId(tree, 'personalDetails.email.verifyBtn')).toHaveLength(0);
  });

  it('owner 2026-12-14: the code box falls back to 6 digits when the server sends no code length', async () => {
    mockRequestEmailOtp.mockResolvedValue({ email: 'bellie@farm.in', expiresAt: '2026-12-14T00:10:00.000Z' });
    const tree = await mountDetails(false);
    await openCodeBox(tree);
    expect(byTestId(tree, 'personalDetails.email.otpInput')[0]!.props.maxLength).toBe(6);
  });
});

describe('owner 2026-12-14: email code errors show under the email row', () => {
  it.each([
    ['409 CONFLICT', { status: 409, code: 'CONFLICT', detail: 'Email already used.' }, () => t('farmer.profile.personal.emailInUse')],
    ['503 EMAIL_NOT_CONFIGURED', { status: 503, code: 'EMAIL_NOT_CONFIGURED', detail: 'x' }, () => t('error.EMAIL_NOT_CONFIGURED')],
    ['502 EMAIL_DELIVERY_FAILED', { status: 502, code: 'EMAIL_DELIVERY_FAILED', detail: 'x' }, () => t('error.EMAIL_DELIVERY_FAILED')],
    ['422 VALIDATION_FAILED', { status: 422, code: 'VALIDATION_FAILED', detail: 'x', errors: { 'body.email': ['bad'] } }, () => t('farmer.validation.emailInvalid')],
  ])('owner 2026-12-14: requesting a code, %s maps to its message', async (_label, init, expected) => {
    mockRequestEmailOtp.mockRejectedValueOnce(problem(init));
    const tree = await mountDetails(false);
    await openCodeBox(tree);
    const under = byTestId(tree, 'personalDetails.email.requestError');
    expect(under).toHaveLength(1);
    expect(allText(under[0]!).trim()).toBe(expected());
  });

  it.each([
    ['OTP_INVALID with remaining attempts', { status: 422, code: 'OTP_INVALID', detail: 'x', meta: { remainingAttempts: 2 } }, () => t('farmer.profile.personal.emailCodeWrongAttempts', { count: 2 })],
    ['OTP_INVALID without attempts', { status: 422, code: 'OTP_INVALID', detail: 'x' }, () => t('farmer.profile.personal.emailCodeWrong')],
    ['OTP_EXPIRED', { status: 422, code: 'OTP_EXPIRED', detail: 'x' }, () => t('error.OTP_EXPIRED')],
    ['OTP_LOCKED', { status: 429, code: 'OTP_LOCKED', detail: 'x' }, () => t('farmer.profile.personal.emailCodeLocked')],
    ['409 CONFLICT', { status: 409, code: 'CONFLICT', detail: 'x' }, () => t('farmer.profile.personal.emailInUse')],
  ])('owner 2026-12-14: verifying a code, %s maps to its message', async (_label, init, expected) => {
    mockRequestEmailOtp.mockResolvedValue(OTP_SENT);
    mockVerifyEmailOtp.mockRejectedValueOnce(problem(init));
    const tree = await mountDetails(false);
    await openCodeBox(tree);
    await verifyWithCode(tree, '123456');
    const inBox = byTestId(tree, 'personalDetails.email.otpError');
    expect(inBox).toHaveLength(1);
    expect(allText(inBox[0]!).trim()).toBe(expected());
    // The code box stays open so the farmer can retry or resend.
    expect(byTestId(tree, 'personalDetails.email.otpBox')).toHaveLength(1);
  });

  it('owner 2026-12-14: a 429 on the first request disables Verify and shows the wait from meta.retryAfterSeconds', async () => {
    mockRequestEmailOtp.mockRejectedValueOnce(
      problem({ status: 429, code: 'RATE_LIMITED', detail: 'Slow down.', meta: { retryAfterSeconds: 30 } }),
    );
    const tree = await mountDetails(false);
    vi.useFakeTimers();
    try {
      await openCodeBox(tree);
      const verify = () => byTestId(tree, 'personalDetails.email.verifyBtn')[0]!;
      const message = () => byTestId(tree, 'personalDetails.email.requestError')[0];
      expect(allText(message()!).trim()).toBe(t('error.RATE_LIMITED.seconds', { seconds: 30 }));
      expect(verify().props.disabled).toBe(true);

      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(allText(message()!).trim()).toBe(t('error.RATE_LIMITED.seconds', { seconds: 29 }));

      for (let i = 0; i < 29; i += 1) {
        await act(async () => {
          vi.advanceTimersByTime(1000);
        });
      }
      expect(verify().props.disabled).toBe(false);
      expect(message()).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('owner 2026-12-14: a resend refused with OTP_RESEND_TOO_SOON shows the wait and disables Resend', async () => {
    mockRequestEmailOtp.mockResolvedValueOnce(OTP_SENT);
    const tree = await mountDetails(false);
    vi.useFakeTimers();
    try {
      await openCodeBox(tree);
      for (let i = 0; i < 70; i += 1) {
        await act(async () => {
          vi.advanceTimersByTime(1000);
        });
      }
      const resend = () => byTestId(tree, 'personalDetails.email.resendBtn')[0]!;
      expect(resend().props.disabled).toBe(false);

      mockRequestEmailOtp.mockRejectedValueOnce(
        problem({ status: 429, code: 'OTP_RESEND_TOO_SOON', detail: 'Wait.', meta: { retryAfterSeconds: 42 } }),
      );
      await act(async () => {
        await resend().props.onPress();
      });
      expect(resend().props.disabled).toBe(true);
      const inBox = byTestId(tree, 'personalDetails.email.otpError');
      expect(allText(inBox[0]!).trim()).toBe(t('error.OTP_RESEND_TOO_SOON.seconds', { seconds: 42 }));
    } finally {
      vi.useRealTimers();
    }
  });
});
