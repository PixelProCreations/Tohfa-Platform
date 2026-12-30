/**
 * BUG-10 / BR-214g: an OTP sign-in for a number whose application is still a DRAFT must resume
 * registration, never show "Application Submitted!".
 *
 * A draft's stored status is SUBMITTED server-side (BR-214 §1). OtpScreen used to send any
 * no-account verify carrying an `applicationId` straight to ApplicationStatus, and the status
 * endpoint answered SUBMITTED for a draft, so a farmer mid-registration was told the application
 * had been submitted and had no way back into it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';
import type * as RegistrationApi from '../api/registration';
import type * as AuthApi from '../api/auth';
import type * as OtpModule from '../../../shell/otp';
import { createAsyncStorageMock } from '../../../tests/mocks/asyncStorageMock';

vi.mock('@react-native-async-storage/async-storage', () => createAsyncStorageMock());
vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: <T,>(s: T): T => s },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('@tohfa/mobile-ui', () => ({
  ErrorState: 'ErrorState',
  Icon: 'Icon',
  SafeAreaView: 'SafeAreaView',
  Skeleton: 'Skeleton',
}));
vi.mock('../assets/icons/AssetIcons', () => ({
  BackButtonIcon: 'BackButtonIcon',
  LockIcon: 'LockIcon',
}));
vi.mock('../../../shell/otp', async (importOriginal) => ({
  ...(await importOriginal<typeof OtpModule>()),
  useOtpSmsAutofill: () => undefined,
}));

const apiMocks = vi.hoisted(() => ({
  getFarmerApplicationDraft: vi.fn(),
  fetchApplicationStatus: vi.fn(),
  verifyOtp: vi.fn(),
}));

vi.mock('../api/registration', async (importOriginal) => ({
  ...(await importOriginal<typeof RegistrationApi>()),
  getFarmerApplicationDraft: apiMocks.getFarmerApplicationDraft,
}));
vi.mock('../api/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof AuthApi>()),
  verifyOtp: apiMocks.verifyOtp,
  fetchApplicationStatus: apiMocks.fetchApplicationStatus,
  renderOtpState: () => ({ canResend: false, isLocked: false, secondsUntilResend: 30 }),
}));

import { useRegistrationDraftStore } from '../storage/registrationDraft';
import { resumeStepFor, routeForExistingApplication } from '../utils/resumeApplication';
import { OtpScreen } from '../screens/auth/OtpScreen';
import { ApplicationStatusScreen } from '../screens/auth/ApplicationStatusScreen';
import { t } from '../../../i18n/farmer';

const APP_ID = '9a4d5f80-1111-4444-8888-333333333333';

function serverDraft(overrides: Record<string, unknown> = {}) {
  return {
    id: APP_ID,
    mobile: '+919777000301',
    fullName: 'Draft Farmer',
    status: 'SUBMITTED',
    isDraft: true,
    currentStep: 2,
    completedSteps: [1, 2],
    step1Personal: { fullName: 'Draft Farmer', mobile: '+919777000301', aadhaarLast4: '9012' },
    step2FarmDetails: { farmName: 'Draft Farms', experienceYears: 3 },
    step3Location: {},
    step4Documents: {},
    submittedAt: null,
    createdAt: '2026-12-16T05:00:00Z',
    ...overrides,
  };
}

function texts(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(texts);
  return (node.children ?? []).flatMap(texts);
}

beforeEach(() => {
  vi.clearAllMocks();
  (globalThis as { __DEV__?: boolean }).__DEV__ = false;
  useRegistrationDraftStore.setState({ draft: { applicationId: 'draft-temp', currentStep: 1 }, hasHydrated: true });
});

describe('BR-214g: resuming a draft application', () => {
  it('BR-214g: resumeStepFor picks the first step not yet saved, capped at 5', () => {
    expect(resumeStepFor({ currentStep: 1, completedSteps: [] })).toBe(1);
    expect(resumeStepFor({ currentStep: 2, completedSteps: [1, 2] })).toBe(3);
    expect(resumeStepFor({ currentStep: 4, completedSteps: [1, 2, 3, 4] })).toBe(5);
    expect(resumeStepFor({ currentStep: 5, completedSteps: [1, 2, 3, 4, 5] })).toBe(5);
    // A gap resumes at the gap, not past it.
    expect(resumeStepFor({ currentStep: 3, completedSteps: [1, 3] })).toBe(2);
  });

  it('BR-214g: an unsubmitted draft restores the server draft locally and routes to Register', async () => {
    apiMocks.getFarmerApplicationDraft.mockResolvedValueOnce(serverDraft());
    const route = await routeForExistingApplication(APP_ID);
    expect(route).toEqual({ name: 'Register' });
    const draft = useRegistrationDraftStore.getState().draft;
    expect(draft.applicationId).toBe(APP_ID);
    expect(draft.currentStep).toBe(3);
    expect(draft.step2?.farmName).toBe('Draft Farms');
    expect(draft.isResubmit).toBeUndefined();
  });

  it('BR-214g: steps saved only on the phone are merged when the application id matches', async () => {
    useRegistrationDraftStore.setState({
      draft: {
        applicationId: APP_ID,
        currentStep: 4,
        step1: { fullName: 'Local', mobile: '+919777000301' },
        step3: { locations: [{ id: 'farm-1', label: 'Home', areaAcres: 1 }] },
      },
    });
    apiMocks.getFarmerApplicationDraft.mockResolvedValueOnce(serverDraft());
    await routeForExistingApplication(APP_ID);
    const draft = useRegistrationDraftStore.getState().draft;
    expect(draft.step1?.fullName).toBe('Draft Farmer'); // server wins where it has data
    expect(draft.step3?.locations).toHaveLength(1); // phone-only step kept
    expect(draft.currentStep).toBe(4);
  });

  it('goBack clears returnToReview so a replaced document is saved on Continue', () => {
    useRegistrationDraftStore.setState({ draft: { applicationId: APP_ID, currentStep: 4, returnToReview: true } });
    useRegistrationDraftStore.getState().goBack();
    const draft = useRegistrationDraftStore.getState().draft;
    expect(draft.currentStep).toBe(3);
    expect(draft.returnToReview).toBeUndefined();
  });

  it('BR-214g: a submitted application routes to ApplicationStatus and leaves the local draft alone', async () => {
    apiMocks.getFarmerApplicationDraft.mockResolvedValueOnce(serverDraft({ isDraft: false, status: 'DOCS_REVIEW' }));
    const route = await routeForExistingApplication(APP_ID);
    expect(route).toEqual({ name: 'ApplicationStatus', params: { applicationId: APP_ID } });
    expect(useRegistrationDraftStore.getState().draft.applicationId).toBe('draft-temp');
  });

  it('BR-214g: OTP sign-in for a number with a draft application resumes registration, not ApplicationStatus', async () => {
    apiMocks.verifyOtp.mockResolvedValueOnce({
      verified: true,
      mobile: '+919777000301',
      purpose: 'LOGIN',
      applicationId: APP_ID,
    });
    apiMocks.getFarmerApplicationDraft.mockResolvedValueOnce(serverDraft());
    const onNavigate = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<OtpScreen mobile="+919777000301" challengeId="c1" onNavigate={onNavigate} />);
    });
    await act(async () => {
      tree.root.findByType('TextInput' as never).props.onChangeText('123456');
    });
    await act(async () => {
      await tree.root.find((n) => n.props.testID === 'otp-verify' && typeof n.type === 'string').props.onPress();
    });
    expect(onNavigate).toHaveBeenCalledWith('Register', undefined);
    expect(onNavigate).not.toHaveBeenCalledWith('ApplicationStatus', expect.anything());
  });

  it('BR-214g: the status screen never shows "Application Submitted" for a DRAFT, and resumes registration', async () => {
    apiMocks.fetchApplicationStatus.mockResolvedValueOnce({
      applicationId: APP_ID,
      status: 'DRAFT',
      submittedAt: null,
      expectedDecisionBy: null,
      infoRequest: null,
      steps: [],
    });
    apiMocks.getFarmerApplicationDraft.mockResolvedValueOnce(serverDraft());
    const onNavigate = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ApplicationStatusScreen applicationId={APP_ID} onNavigate={onNavigate} />);
    });
    expect(onNavigate).toHaveBeenCalledWith('Register');
    expect(texts(tree.toJSON()).join('\n')).not.toContain(t('farmer.applicationStatus.submitted.title'));
  });
});
