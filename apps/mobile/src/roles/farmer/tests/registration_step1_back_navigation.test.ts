/**
 * BUG-07: going Back from step 2 to step 1 rebuilt the step-1 form from scratch, so the mobile
 * number the farmer had just proved with an OTP showed as unverified again and Continue demanded
 * a new OTP.
 *
 * Fixed here: the verified number is remembered in memory for the rest of the session (never
 * written to disk), and step 1 starts verified when it reopens with that same number. Editing
 * the number still re-arms verification (useStep1Form compares against the typed number).
 *
 * Not fixed here, pending a product decision: the full Aadhaar. Only `aadhaarLast4` is kept in
 * the draft (BR-33b), so the farmer still has to retype the 12 digits after going Back.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAsyncStorageMock } from '../../../tests/mocks/asyncStorageMock';
import AsyncStorage from '@react-native-async-storage/async-storage';

vi.mock('@react-native-async-storage/async-storage', () => createAsyncStorageMock());

import { useRegistrationDraftStore } from '../storage/registrationDraft';
import { initStep1State } from '../screens/registration/step1Personal/formState';

const MOBILE = '+919777000301';

beforeEach(() => {
  useRegistrationDraftStore.getState().reset();
});

describe('BUG-07: step 1 keeps the OTP-verified mobile across Back navigation', () => {
  it('step 1 reopens verified when the saved mobile is the one verified this session', () => {
    useRegistrationDraftStore.getState().markMobileVerified(MOBILE);
    const state = initStep1State(
      { fullName: 'Back Nav', mobile: MOBILE, aadhaarLast4: '9012' },
      useRegistrationDraftStore.getState().verifiedMobileThisSession,
    );
    expect(state.verifiedMobile).toBe(MOBILE);
    expect(state.mobileNumber).toBe('9777000301');
  });

  it('step 1 is not verified for a different number, or when nothing was verified', () => {
    useRegistrationDraftStore.getState().markMobileVerified('+919777000999');
    expect(
      initStep1State({ mobile: MOBILE }, useRegistrationDraftStore.getState().verifiedMobileThisSession).verifiedMobile,
    ).toBeNull();
    useRegistrationDraftStore.getState().reset();
    expect(
      initStep1State({ mobile: MOBILE }, useRegistrationDraftStore.getState().verifiedMobileThisSession).verifiedMobile,
    ).toBeNull();
  });

  it('the verified mobile is session memory only: it is never written to storage, and reset clears it', async () => {
    useRegistrationDraftStore.getState().markMobileVerified(MOBILE);
    useRegistrationDraftStore.getState().setApplicationId('app-123');
    await new Promise((r) => setTimeout(r, 0));
    const persisted = vi.mocked(AsyncStorage.setItem).mock.calls.map((c) => String(c[1])).join('\n');
    expect(persisted).toContain('app-123');
    expect(persisted).not.toContain('verifiedMobileThisSession');
    useRegistrationDraftStore.getState().reset();
    expect(useRegistrationDraftStore.getState().verifiedMobileThisSession).toBeNull();
  });
});
