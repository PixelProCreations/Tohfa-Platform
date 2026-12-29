/**
 * Farmer registration must send the language the farmer chose as
 * preferredLocale. Before: RegistrationFlowScreen (and the document step's
 * re-create path) always sent 'en', so a farmer who registered in Tamil got an
 * English account.
 *
 * Plain Node + react-test-renderer; the five step screens are mocked so only
 * the flow's own create call is under test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('@tohfa/mobile-ui', () => ({ Icon: 'Icon', SkeletonScreen: 'SkeletonScreen' }));
vi.mock('../assets/icons/AssetIcons', () => ({ BackButtonIcon: 'BackButtonIcon' }));
vi.mock('../screens/registration/Step1Personal', () => ({ Step1Personal: 'Step1Personal' }));
vi.mock('../screens/registration/Step2FarmDetails', () => ({ Step2FarmDetails: 'Step2FarmDetails' }));
vi.mock('../screens/registration/Step3Location', () => ({ Step3Location: 'Step3Location' }));
vi.mock('../screens/registration/Step4Documents', () => ({ Step4Documents: 'Step4Documents' }));
vi.mock('../screens/registration/Step5Review', () => ({ Step5Review: 'Step5Review' }));

const store = vi.hoisted(() => ({
  state: {
    hasHydrated: true,
    draft: { applicationId: 'draft-temp', currentStep: 1, step1: undefined },
    setApplicationId: vi.fn(),
    updateStepAndAdvance: vi.fn(),
    goToStep: vi.fn(),
    goBack: vi.fn(),
    restoreFullDraft: vi.fn(),
  } as Record<string, unknown>,
}));
vi.mock('../storage/registrationDraft', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../storage/registrationDraft')>()),
  useRegistrationDraftStore: (selector: (s: Record<string, unknown>) => unknown) => selector(store.state),
}));

const api = vi.hoisted(() => ({
  createFarmerApplication: vi.fn(),
  getFarmerApplicationDraft: vi.fn(),
  saveFarmerApplicationStep: vi.fn(),
}));
vi.mock('../api/registration', () => api);

import { RegistrationFlowScreen } from '../screens/registration/RegistrationFlowScreen';
import { setLocale } from '../../../i18n/farmer';

async function submitStepOne(): Promise<void> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<RegistrationFlowScreen onNavigate={vi.fn()} />);
  });
  const step1 = tree.root.findAll((n) => (n.type as unknown) === 'Step1Personal');
  expect(step1).toHaveLength(1);
  await act(async () => {
    await step1[0]!.props.onSave({ mobile: '9876543210', fullName: 'Murugan' });
  });
}

beforeEach(() => {
  api.createFarmerApplication.mockReset();
  api.createFarmerApplication.mockResolvedValue({ id: 'app-uuid-1' });
  api.saveFarmerApplicationStep.mockReset();
  api.saveFarmerApplicationStep.mockResolvedValue({});
});

afterEach(() => setLocale('en'));

describe('registration preferredLocale', () => {
  it('a farmer using the app in Tamil registers with preferredLocale "ta"', async () => {
    setLocale('ta');
    await submitStepOne();
    expect(api.createFarmerApplication).toHaveBeenCalledTimes(1);
    expect(api.createFarmerApplication.mock.calls[0]![0]).toMatchObject({ preferredLocale: 'ta' });
  });

  it('a farmer using the app in English registers with preferredLocale "en"', async () => {
    setLocale('en');
    await submitStepOne();
    expect(api.createFarmerApplication.mock.calls[0]![0]).toMatchObject({ preferredLocale: 'en' });
  });
});
