import { describe, expect, it } from 'vitest';
import { t, type TranslationKey } from '../../../i18n/farmer';
import type { RegistrationDraft } from '../storage/registrationDraft';
import {
  buildReviewSections,
  formatMobile,
  isUploadedFileUrl,
} from '../screens/registration/step5Review/reviewModel';

const tr = (key: string, params?: Record<string, string | number>) =>
  t(key as TranslationKey, params);
const s5 = (key: string, params?: Record<string, string | number>) =>
  tr(`farmer.registration.step5.${key}`, params);

const BASE: RegistrationDraft = { applicationId: 'app-1', currentStep: 5 };

function sections(draft: Partial<RegistrationDraft>) {
  return buildReviewSections({ ...BASE, ...draft }, tr);
}
function section(draft: Partial<RegistrationDraft>, key: string) {
  const found = sections(draft).filter((s) => s.key === key);
  expect(found.length).toBeGreaterThan(0);
  return found[0]!;
}
function row(draft: Partial<RegistrationDraft>, sectionKey: string, label: string) {
  const r = section(draft, sectionKey).rows.find((x) => x.label === label);
  expect(r, `row "${label}" in ${sectionKey}`).toBeDefined();
  return r!;
}

const FULL_STEP1 = {
  fullName: 'Suresh Kumar',
  mobile: '9876543210',
  dob: '12 / 03 / 1985',
  gender: 'Male',
  aadhaarNumber: '378245910023',
  addressLine1: '12 Tea Estate Road',
  addressLine2: 'Near temple',
  village: 'Kotagiri',
  taluk: 'Kotagiri Taluk',
  district: 'The Nilgiris',
  pincode: '643217',
  zoneId: 'zone-1',
};

describe('registration step 5 review model', () => {
  it('personal rows include DOB, gender, address, village, taluk, district and pincode', () => {
    const p = section({ step1: FULL_STEP1 }, 'personal');
    const byLabel = Object.fromEntries(p.rows.map((r) => [r.label, r.value]));
    expect(byLabel[s5('dobLabel')]).toBe('12 / 03 / 1985');
    expect(byLabel[s5('genderLabel')]).toBe(tr('farmer.registration.step1.genderMale'));
    expect(byLabel[s5('addressLabel')]).toContain('12 Tea Estate Road');
    expect(byLabel[s5('villageOnlyLabel')]).toBe('Kotagiri');
    expect(byLabel[s5('talukLabel')]).toBe('Kotagiri Taluk');
    expect(byLabel[s5('districtLabel')]).toBe('The Nilgiris');
    expect(byLabel[s5('pincodeLabel')]).toBe('643217');
  });

  it('formats the mobile number with country code and grouping', () => {
    expect(formatMobile('9876543210')).toBe('+91 98765 43210');
    expect(formatMobile('+91 98765-43210')).toBe('+91 98765 43210');
    expect(formatMobile('919876543210')).toBe('+91 98765 43210');
  });

  it('BR-33b: review never shows more than the last 4 Aadhaar digits', () => {
    const all = (d: Partial<RegistrationDraft>) =>
      JSON.stringify(sections(d).map((s) => s.rows));
    // Full number present in the local draft.
    const withFull = all({ step1: FULL_STEP1 });
    expect(withFull).not.toContain('378245910023');
    expect(withFull).not.toContain('3782');
    expect(withFull).not.toContain('45910023');
    expect(row({ step1: FULL_STEP1 }, 'personal', s5('aadhaarLabel')).value).toBe(
      s5('aadhaarMasked', { last4: '0023' }),
    );
    // A (mis-saved) over-long last4 is still cut down to 4 digits.
    const longLast4 = row(
      { step1: { aadhaarLast4: '378245910023' } },
      'personal',
      s5('aadhaarLabel'),
    ).value;
    expect(longLast4).toBe(s5('aadhaarMasked', { last4: '0023' }));
    // Spaced number.
    expect(
      row({ step1: { aadhaarNumber: '3782 4591 0023' } }, 'personal', s5('aadhaarLabel')).value,
    ).toBe(s5('aadhaarMasked', { last4: '0023' }));
  });

  it('placeholder or empty fileUrl counts as not uploaded for every document type', () => {
    expect(isUploadedFileUrl('')).toBe(false);
    expect(isUploadedFileUrl(undefined)).toBe(false);
    expect(isUploadedFileUrl('placeholder-not-yet-wired')).toBe(false);
    expect(isUploadedFileUrl('https://cdn.example/x.pdf')).toBe(true);

    const docs = (['ID_PROOF', 'FARM_DOC', 'CERTIFICATE'] as const).flatMap((docType) => [
      { docType, fileUrl: '', fileName: 'a.pdf' },
      { docType, fileUrl: 'placeholder-not-yet-wired', fileName: 'b.pdf' },
    ]);
    const d = section({ step4: { documents: docs } }, 'documents');
    expect(d.rows).toHaveLength(3);
    for (const r of d.rows) {
      expect(r.value).toBe(s5('notUploaded'));
      expect(r.highlight).toBeFalsy();
    }
  });

  it('document row shows the sub-type and the file name', () => {
    const d = section(
      {
        step4: {
          documents: [
            {
              docType: 'ID_PROOF',
              fileUrl: 'https://cdn.example/id.jpg',
              fileName: 'aadhaar-front.jpg',
              docSubType: 'Aadhaar Card',
            },
            { docType: 'FARM_DOC', fileUrl: 'https://cdn.example/p.pdf', docSubType: 'Patta' },
          ],
        },
      },
      'documents',
    );
    const id = d.rows.find((r) => r.label === s5('docIdProof'))!;
    expect(id.value).toBe('aadhaar-front.jpg');
    expect(id.caption).toBe('Aadhaar Card');
    expect(id.highlight).toBe(true);
    // No file name captured: falls back to the generic "Uploaded" text, never undefined.
    const farm = d.rows.find((r) => r.label === s5('docFarm'))!;
    expect(farm.value).toBe(s5('uploaded'));
    expect(farm.caption).toBe('Patta');
  });

  it('missing values show the not-provided text, never a dash, undefined or NaN', () => {
    const all = sections({});
    const text = JSON.stringify(all);
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('NaN');
    expect(text).not.toContain('"—"');
    for (const s of all) {
      for (const r of s.rows) {
        expect([s5('notProvided'), s5('notUploaded')]).toContain(r.value);
      }
    }
    // Zero years is a real answer, not "missing".
    expect(row({ step2: { experienceYears: 0 } }, 'farm', s5('experienceLabel')).value).toBe(
      s5('yearsValue', { years: 0 }),
    );
  });

  it('rounds acreage float noise for display', () => {
    const draft: Partial<RegistrationDraft> = {
      step2: { totalAreaAcres: 2.5, numberOfFarms: 2 },
      step3: {
        locations: [
          { id: 'a', label: 'A', areaAcres: 1.1, latitude: 11.4, longitude: 76.7 },
          { id: 'b', label: 'B', areaAcres: 1.4, latitude: 11.5, longitude: 76.8 },
        ],
      } as never,
    };
    const marked = row(draft, 'farm', s5('areaMarked')).value;
    expect(marked).toBe(s5('acresValue', { acres: 2.5 }));
    expect(marked).not.toContain('0000');
    // Float noise must not produce a phantom difference row.
    const labels = section(draft, 'farm').rows.map((r) => r.label);
    expect(labels).not.toContain(s5('areaDifference'));
  });

  it('shows water source and primary crops only when present', () => {
    const none = section({ step2: { farmName: 'X' } }, 'farm').rows.map((r) => r.label);
    expect(none).not.toContain(s5('waterSourceLabel'));
    const some = section(
      { step2: { farmName: 'X', waterSource: 'Borewell', primaryCrops: ['Tea', 'Coffee'] } },
      'farm',
    );
    expect(some.rows.find((r) => r.label === s5('waterSourceLabel'))!.value).toBe('Borewell');
    expect(some.rows.find((r) => r.label === s5('primaryCropsLabel'))!.value).toBe('Tea, Coffee');
  });
});
