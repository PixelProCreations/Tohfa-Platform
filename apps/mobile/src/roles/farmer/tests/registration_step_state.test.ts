/**
 * Farmer Registration bug-sheet fixes (multi-step state, step-4 "already uploaded", editing
 * step 1 from the review screen, keyboard covering the last field).
 *
 * Pure state only -- vitest runs in plain Node here (see apps/mobile/CLAUDE.md "Testing").
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAsyncStorageMock } from '../../../tests/mocks/asyncStorageMock';
import AsyncStorage from '@react-native-async-storage/async-storage';

vi.mock('@react-native-async-storage/async-storage', () => createAsyncStorageMock());

import {
  useRegistrationDraftStore,
  stepInitialData,
  isNewApplicant,
} from '../storage/registrationDraft';
import { initStep1State } from '../screens/registration/step1Personal/formState';
import { collectStep1Errors } from '../screens/registration/step1Personal/validate';
import { restoredDocState, isUploadedFileUrl } from '../screens/registration/step4Documents/types';
import { formKeyboardBehavior } from '../utils/formKeyboard';

const MOBILE = '+919777000401';
const store = () => useRegistrationDraftStore.getState();

beforeEach(() => {
  store().reset();
});

describe('Bug 1: values typed on a step survive Back / Edit / reopen', () => {
  it('values on a step that was left with Back come back when the step reopens', () => {
    store().setApplicationId('8f4c2d1e-0000-4000-8000-000000000001');
    store().updateStepAndAdvance(1, { fullName: 'Step State', mobile: MOBILE, aadhaarLast4: '9012' });
    // On step 2, type something, then go Back without pressing Continue.
    store().saveStepInProgress(2, { farmName: 'Half typed farm', experienceYears: 4 });
    store().goBack();
    expect(store().draft.currentStep).toBe(1);
    store().goToStep(2);
    expect(stepInitialData(store().draft, 2)).toEqual({ farmName: 'Half typed farm', experienceYears: 4 });
  });

  it('Continue replaces the in-progress copy with the saved step, and review data is the saved one', () => {
    store().saveStepInProgress(2, { farmName: 'Typed' });
    store().updateStepAndAdvance(2, { farmName: 'Saved farm' });
    expect(store().draft.step2).toEqual({ farmName: 'Saved farm' });
    expect(store().draft.inProgress?.[2]).toBeUndefined();
    expect(stepInitialData(store().draft, 2)).toEqual({ farmName: 'Saved farm' });
  });

  it('an unsaved edit never leaks into the reviewed/submitted step data', () => {
    store().updateStepAndAdvance(2, { farmName: 'Saved farm' });
    store().saveStepInProgress(2, { farmName: 'Not continued' });
    expect(store().draft.step2).toEqual({ farmName: 'Saved farm' });
  });

  it('in-progress values are persisted, so a reopened app shows them', async () => {
    store().saveStepInProgress(2, { farmName: 'Persist me' });
    await new Promise((r) => setTimeout(r, 0));
    const persisted = vi.mocked(AsyncStorage.setItem).mock.calls.map((c) => String(c[1])).join('\n');
    expect(persisted).toContain('Persist me');
  });

  it('BR-33b: a full Aadhaar typed on an unfinished step 1 is never written to storage', async () => {
    store().saveStepInProgress(1, { fullName: 'Aadhaar Typist', aadhaarNumber: '123456789012' });
    await new Promise((r) => setTimeout(r, 0));
    const persisted = vi.mocked(AsyncStorage.setItem).mock.calls.map((c) => String(c[1])).join('\n');
    expect(persisted).toContain('Aadhaar Typist');
    expect(persisted).not.toContain('123456789012');
  });

  it('a step opened with Edit from the review screen returns to review on Continue', () => {
    store().updateStepAndAdvance(4, { documents: [] });
    expect(store().draft.currentStep).toBe(5);
    store().editStepFromReview(2);
    expect(store().draft.currentStep).toBe(2);
    store().updateStepAndAdvance(2, { farmName: 'Edited' });
    expect(store().draft.currentStep).toBe(5);
    // A normal (non-review) pass still walks forward one step.
    store().goToStep(1);
    store().updateStepAndAdvance(1, { fullName: 'Walk' });
    expect(store().draft.currentStep).toBe(2);
  });
});

describe('Bug 2: step 4 shows "uploaded" only for a real upload of this application', () => {
  it('empty, placeholder and non-URL file values restore as not uploaded, for every doc type', () => {
    for (const docType of ['ID_PROOF', 'FARM_DOC', 'CERTIFICATE'] as const) {
      for (const fileUrl of ['', '   ', 'placeholder-not-yet-wired', 'undefined', 'null']) {
        const state = restoredDocState({ documents: [{ docType, fileUrl }] }, docType);
        expect(state.fileUrl, `${docType} ${JSON.stringify(fileUrl)}`).toBeNull();
      }
      expect(restoredDocState(undefined, docType).fileUrl).toBeNull();
      expect(restoredDocState({ documents: [] }, docType).fileUrl).toBeNull();
    }
    expect(isUploadedFileUrl('https://cdn.example/app/doc.pdf')).toBe(true);
  });

  it('a real upload restores as uploaded and keeps its file name', () => {
    const state = restoredDocState(
      { documents: [{ docType: 'FARM_DOC', fileUrl: 'https://cdn.example/a/patta.pdf', fileName: 'patta.pdf' }] },
      'FARM_DOC',
    );
    expect(state.fileUrl).toBe('https://cdn.example/a/patta.pdf');
    expect(state.savedFileName).toBe('patta.pdf');
  });

  it('a different mobile on step 1 is a new applicant: the old draft documents are dropped', () => {
    store().setApplicationId('8f4c2d1e-0000-4000-8000-0000000000aa');
    store().updateStepAndAdvance(1, { fullName: 'Old applicant', mobile: '+919777000111' });
    store().updateStepAndAdvance(4, {
      documents: [{ docType: 'ID_PROOF', fileUrl: 'https://cdn.example/old/id.pdf' }],
    });
    expect(isNewApplicant(store().draft, '+919777000222')).toBe(true);
    expect(isNewApplicant(store().draft, '+919777000111')).toBe(false);
    store().startNewApplicant();
    expect(store().draft.applicationId).toBe('draft-temp');
    expect(store().draft.step4).toBeUndefined();
    expect(store().draft.step2).toBeUndefined();
  });

  it('a resubmission keeps its application even if the number field differs', () => {
    store().restoreFullDraft(
      { applicationId: '8f4c2d1e-0000-4000-8000-0000000000bb', currentStep: 1, step1Personal: { mobile: '+919777000111' } },
      { isResubmit: true },
    );
    expect(isNewApplicant(store().draft, '+919777000222')).toBe(false);
  });

  it('a draft that never got past step 1 is not a "new applicant" case', () => {
    expect(isNewApplicant(store().draft, MOBILE)).toBe(false);
  });
});

describe('Bug 3: editing Personal details from review', () => {
  it('BR-32: the saved, already-verified mobile is not asked for an OTP again', () => {
    const state = initStep1State(
      { fullName: 'Edit From Review', mobile: MOBILE, aadhaarLast4: '9012' },
      null,
      MOBILE,
    );
    expect(state.verifiedMobile).toBe(MOBILE);
  });

  it('BR-32: changing the number still needs a fresh OTP', () => {
    const state = initStep1State({ mobile: MOBILE }, null, '+919777000999');
    expect(state.verifiedMobile).toBeNull();
  });

  it('BR-33b: the saved Aadhaar is kept as last 4 only and need not be retyped', () => {
    const state = initStep1State(
      {
        fullName: 'Edit From Review',
        mobile: MOBILE,
        dob: '01 / 01 / 1980',
        gender: 'MALE',
        aadhaarLast4: '9012',
        addressLine1: '1 Main Rd',
        village: 'Kotagiri',
        taluk: 'Kotagiri',
        district: 'The Nilgiris',
        pincode: '643217',
      },
      null,
      MOBILE,
    );
    // The 4 digits are not put into the 12-digit input (that is what failed validation).
    expect(state.aadhaarNumber).toBe('');
    expect(state.savedAadhaarLast4).toBe('9012');
    const { errors, aadhaarLast4 } = collectStep1Errors(state, true);
    expect(errors.aadhaarNumber).toBeUndefined();
    expect(aadhaarLast4).toBe('9012');
  });

  it('BR-33b: a newly typed full number replaces the saved last 4; a partial one is an error', () => {
    const base = initStep1State({ aadhaarLast4: '9012' }, null, null);
    const typed = collectStep1Errors({ ...base, aadhaarNumber: '123456785555' }, true);
    expect(typed.errors.aadhaarNumber).toBeUndefined();
    expect(typed.aadhaarLast4).toBe('5555');
    const partial = collectStep1Errors({ ...base, aadhaarNumber: '12345' }, true);
    expect(partial.errors.aadhaarNumber).toBeDefined();
  });

  it('with nothing saved, Aadhaar is still required', () => {
    const { errors } = collectStep1Errors(initStep1State(undefined, null, null), true);
    expect(errors.aadhaarNumber).toBeDefined();
  });
});

describe('Bug 6: the keyboard must not cover the last field', () => {
  it('forms avoid the keyboard on Android too (edge-to-edge ignores adjustResize)', () => {
    expect(formKeyboardBehavior('android')).toBe('padding');
    expect(formKeyboardBehavior('ios')).toBe('padding');
  });
});
