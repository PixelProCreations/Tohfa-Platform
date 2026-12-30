/**
 * Farmer Detail (Farmers Management, Phase 2C): the pure decisions behind the
 * 9-tab screen in screens/farmers/detail/. No React renderer exists in this
 * app's plain-Node vitest, so every gate, every value and every DESIGN-ONLY
 * action lives in detail/model.ts and is tested here; the wiring between the
 * shell and the hooks is checked on the source in farmerDetail_wiring.test.ts.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ApiError, NetworkError } from '../../../shell/api/client';
import type {
  FarmerDetailView,
  FarmerDocumentView,
  FarmerRatingView,
  FarmerSoilPlotView,
  FarmerSoilTestView,
  FarmerSubscriptionView,
  PayoutDestinationView,
} from '../api/farmerTypes';
import { formatAdminDay } from '../utils/datetime';
import en from '../i18n/farmerDetail.en.json';
import {
  accountBadge,
  certificationBadge,
  designActionReducer,
  DESIGN_ACTION_IDLE,
  documentRows,
  bankRows,
  editRatingDraft,
  EDIT_RATING_SAVE_AVAILABLE,
  FARMER_DETAIL_CODES,
  FARMER_DETAIL_TABS,
  farmerDetailAccess,
  farmerDetailFetchIds,
  farmerDetailViewState,
  isNotFoundError,
  kycBadge,
  farmLandHeader,
  landLocationCards,
  maskAadhaar,
  normalizeDetailTab,
  PENDING_RBAC_CODES,
  personalRows,
  ratingCategoryRows,
  ratingHero,
  ratingTierCapsule,
  farmingTypeLabel,
  auditRows,
  soilCards,
  soilGroups,
  soilLabelTone,
  subscriptionRows,
} from '../screens/farmers/detail/model';

const RBAC = fs.readFileSync(path.resolve(__dirname, '../../../../../../docs/rbac.json'), 'utf8');
const DASH = en['farmerDetail.noValue'];

const allow = (codes: readonly string[]) => (c: string) => codes.includes(c);
const ALL = Object.values(FARMER_DETAIL_CODES);

function problem(code: string, status: number) {
  return new ApiError({ type: 'about:blank', title: code, status, code } as never);
}

function farmer(over: Partial<FarmerDetailView> = {}): FarmerDetailView {
  return {
    id: 'f-1',
    farmerCode: 'TOHFA-F-2026-0042',
    name: 'Lakshmi Devi',
    initials: 'LD',
    mobile: '+919000000042',
    email: null,
    status: 'active',
    accountStatus: 'ACTIVE',
    applicationStatus: 'APPROVED',
    kycStatus: 'VERIFIED',
    zoneId: 'z-1',
    zoneName: 'Kotagiri',
    aadhaarLast4: '4321',
    dob: null,
    gender: null,
    farmingExperienceYears: null,
    address: { line1: '4 Tea Estate Road', line2: null, village: 'Kil Kotagiri', taluk: null, district: 'Nilgiris', pincode: '643217' },
    isMarketBlocked: false,
    marketBlockReason: null,
    landLocations: [
      {
        id: 'loc-1',
        name: 'North slope',
        surveyNumber: '112/3',
        areaAcres: 2.5,
        address: null,
        village: 'Kil Kotagiri',
        taluk: null,
        district: 'Nilgiris',
        centroid: { lat: 11.4321, lng: 76.8765 },
        hasBoundary: true,
        boundary: null,
        isPrimary: true,
        createdAt: '2026-03-01T04:30:00Z',
        waterSources: [],
        notes: null,
        boundaryAreaAcres: null,
        plots: [{ id: 'p-1', name: 'Bed A', areaAcres: 0.5, soilType: 'Clay loam', irrigationType: 'Drip', sunExposure: null }],
      },
    ],
    certification: { total: 1, verifiedCurrent: 0, verifiedExpired: 1, unverified: 0, rejected: 0, expired: 1, qualifying: 0, nextQualifyingExpiry: null },
    overallRating: 74,
    ratingTierCode: 'GOOD',
    ratingTierLabel: 'Good',
    registeredAt: '2026-01-10T04:30:00Z',
    approvedAt: '2026-01-12T05:00:00Z',
    farmingType: null,
    farmProfile: null,
    lifecycle: null,
    lastAuditAt: null,
    ...over,
  };
}

function doc(over: Partial<FarmerDocumentView> = {}): FarmerDocumentView {
  return {
    id: 'd-1',
    docType: 'ID_PROOF',
    mimeType: 'application/pdf',
    sizeBytes: 1000,
    isMandatory: true,
    verificationStatus: 'UNVERIFIED',
    isVerified: false,
    verifiedAt: null,
    rejectReason: null,
    uploadedAt: '2026-01-10T04:30:00Z',
    readUrl: null,
    fileName: null,
    ...over,
  };
}

describe('Farmer Detail access (fail closed, code-only)', () => {
  it('missing can denies everything', () => {
    const a = farmerDetailAccess(undefined);
    expect(Object.values(a).every((v) => v === false)).toBe(true);
  });

  it('without farmer.profile.view_all nothing else is granted, whatever else is held', () => {
    const a = farmerDetailAccess(allow(ALL.filter((c) => c !== FARMER_DETAIL_CODES.view)));
    expect(Object.values(a).every((v) => v === false)).toBe(true);
  });

  it('Edit is hidden without farmer.profile.edit', () => {
    expect(farmerDetailAccess(allow([FARMER_DETAIL_CODES.view])).canEdit).toBe(false);
    expect(farmerDetailAccess(allow([FARMER_DETAIL_CODES.view, 'farmer.profile.edit'])).canEdit).toBe(true);
  });

  it('Disable needs farmer.account.disable', () => {
    expect(farmerDetailAccess(allow([FARMER_DETAIL_CODES.view])).canDisable).toBe(false);
    expect(farmerDetailAccess(allow([FARMER_DETAIL_CODES.view, 'farmer.account.disable'])).canDisable).toBe(true);
  });

  it('Deactivate stays hidden when can has no farmer.account.deactivate (nobody holds it yet)', () => {
    const tohfaLike = allow(ALL.filter((c) => c !== 'farmer.account.deactivate'));
    expect(farmerDetailAccess(tohfaLike).canDeactivate).toBe(false);
    expect(farmerDetailAccess(tohfaLike).canDisable).toBe(true);
  });

  it('Verify document only with farmer.document.verify (and the documents themselves need farmer.document.view)', () => {
    const viewer = farmerDetailAccess(allow([FARMER_DETAIL_CODES.view, 'farmer.document.view']));
    expect(viewer.canViewDocuments).toBe(true);
    expect(viewer.canVerifyDocuments).toBe(false);
    const verifier = farmerDetailAccess(allow([FARMER_DETAIL_CODES.view, 'farmer.document.view', 'farmer.document.verify']));
    expect(verifier.canVerifyDocuments).toBe(true);
  });

  it('Edit Rating hidden without farmer.rating.edit', () => {
    expect(farmerDetailAccess(allow(ALL.filter((c) => c !== 'farmer.rating.edit'))).canEditRating).toBe(false);
    expect(farmerDetailAccess(allow([FARMER_DETAIL_CODES.view, 'farmer.rating.edit'])).canEditRating).toBe(true);
  });

  it('BR-53a: bank accounts only with farmer.bank_account.view', () => {
    expect(farmerDetailAccess(allow([FARMER_DETAIL_CODES.view])).canViewBankAccounts).toBe(false);
    expect(farmerDetailAccess(allow([FARMER_DETAIL_CODES.view, 'farmer.bank_account.view'])).canViewBankAccounts).toBe(true);
  });

  it('plot/soil design actions follow viewing the page (owner: bring the design, decide later)', () => {
    expect(farmerDetailAccess(allow([FARMER_DETAIL_CODES.view])).canUseRecordDesignActions).toBe(true);
    expect(farmerDetailAccess(allow([])).canUseRecordDesignActions).toBe(false);
  });

  it('BR-248: the Soil tab needs farmer.soil.view on top of view_all, and fails closed without it', () => {
    expect(FARMER_DETAIL_CODES.soilView).toBe('farmer.soil.view');
    expect(RBAC.includes('"farmer.soil.view"')).toBe(true);
    expect(farmerDetailAccess(undefined).canViewSoil).toBe(false);
    expect(farmerDetailAccess(allow([FARMER_DETAIL_CODES.view])).canViewSoil).toBe(false);
    expect(farmerDetailAccess(allow(['farmer.soil.view'])).canViewSoil).toBe(false);
    expect(farmerDetailAccess(allow([FARMER_DETAIL_CODES.view, 'farmer.soil.view'])).canViewSoil).toBe(true);
  });

  it('every code it checks exists in docs/rbac.json, except the two the owner has not defined yet', () => {
    for (const c of ALL) {
      if ((PENDING_RBAC_CODES as readonly string[]).includes(c)) continue;
      expect(RBAC.includes(`"${c}"`), c).toBe(true);
    }
    expect([...PENDING_RBAC_CODES].sort()).toEqual(['farmer.account.deactivate', 'farmer.rating.edit']);
  });
});

describe('Farmer Detail fetch gating (no API call without view_all)', () => {
  it('without view_all no query gets an id', () => {
    const ids = farmerDetailFetchIds(farmerDetailAccess(allow(ALL.filter((c) => c !== FARMER_DETAIL_CODES.view))), 'f-1');
    expect(ids).toEqual({ farmer: undefined, documents: undefined, bankAccounts: undefined, subscription: undefined, rating: undefined, soil: undefined });
  });

  it('missing can: no query gets an id', () => {
    const ids = farmerDetailFetchIds(farmerDetailAccess(undefined), 'f-1');
    expect(Object.values(ids).every((v) => v === undefined)).toBe(true);
  });

  it('each tab query needs its own read code too', () => {
    const ids = farmerDetailFetchIds(farmerDetailAccess(allow([FARMER_DETAIL_CODES.view])), 'f-1');
    expect(ids).toEqual({ farmer: 'f-1', documents: undefined, bankAccounts: undefined, subscription: undefined, rating: undefined, soil: undefined });
    const all = farmerDetailFetchIds(farmerDetailAccess(allow(ALL)), 'f-1');
    expect(all).toEqual({ farmer: 'f-1', documents: 'f-1', bankAccounts: 'f-1', subscription: 'f-1', rating: 'f-1', soil: 'f-1' });
  });
});

describe('Farmer Detail view state', () => {
  const base = { canView: true, hasFarmerId: true, isLoading: false, error: null, hasFarmer: false };

  it('denied without view_all (a neutral not-available state)', () => {
    expect(farmerDetailViewState({ ...base, canView: false, hasFarmer: true })).toBe('denied');
  });

  it('loading while the profile is fetched', () => {
    expect(farmerDetailViewState({ ...base, isLoading: true })).toBe('loading');
  });

  it('BR-108a: a 404 (out of scope or missing) is the not-found state, not an error', () => {
    expect(isNotFoundError(problem('NOT_FOUND', 404))).toBe(true);
    expect(farmerDetailViewState({ ...base, error: problem('NOT_FOUND', 404) })).toBe('notFound');
  });

  it('any other failure is the error state', () => {
    expect(isNotFoundError(new NetworkError('offline'))).toBe(false);
    expect(farmerDetailViewState({ ...base, error: new NetworkError('offline') })).toBe('error');
    expect(farmerDetailViewState({ ...base, error: problem('INTERNAL', 500) })).toBe('error');
  });

  it('no farmer id is not found', () => {
    expect(farmerDetailViewState({ ...base, hasFarmerId: false })).toBe('notFound');
  });

  it('a loaded profile is ready even while a refresh fails', () => {
    expect(farmerDetailViewState({ ...base, hasFarmer: true, error: new NetworkError('x') })).toBe('ready');
  });
});

describe('Farmer Detail tabs', () => {
  it('the design tabs, in order (Farmer Records and Payout restored between Audit and History)', () => {
    expect(FARMER_DETAIL_TABS).toEqual([
      'Personal',
      'Farm & land',
      'Soil',
      'Product listing',
      'KYC',
      'Ratings',
      'Audit',
      'Farmer Records',
      'Payout',
      'History',
    ]);
  });

  it("Dev's old tab names still land on the right tab (App.tsx keeps 'Overview'/'Farm')", () => {
    expect(normalizeDetailTab(undefined)).toBe('Personal');
    expect(normalizeDetailTab('Overview')).toBe('Personal');
    expect(normalizeDetailTab('Farm')).toBe('Farm & land');
    expect(normalizeDetailTab('KYC')).toBe('KYC');
  });
});

describe('Personal tab', () => {
  it('BR-33b: Aadhaar is never shown beyond the last four digits', () => {
    expect(maskAadhaar('4321')).toBe('XXXX XXXX 4321');
    expect(maskAadhaar(null)).toBe(DASH);
    expect(maskAadhaar('123456789012')).toBe(DASH);
    const rows = personalRows(farmer({ aadhaarLast4: '4321' }));
    const aadhaar = rows.find((r) => r.label === en['farmerDetail.personal.aadhaar']);
    expect(aadhaar?.value).toBe('XXXX XXXX 4321');
    expect(aadhaar?.locked).toBe(true);
    expect(JSON.stringify(rows)).not.toMatch(/[0-9]{5,}4321/);
  });

  it('shows the API values and the locked mobile (Dev behaviour preserved)', () => {
    const rows = personalRows(farmer());
    const byLabel = Object.fromEntries(rows.map((r) => [r.label, r]));
    expect(byLabel[en['farmerDetail.personal.name']]?.value).toBe('Lakshmi Devi');
    expect(byLabel[en['farmerDetail.personal.farmerId']]?.value).toBe('TOHFA-F-2026-0042');
    expect(byLabel[en['farmerDetail.personal.phone']]?.value).toBe('+919000000042');
    expect(byLabel[en['farmerDetail.personal.phone']]?.locked).toBe(true);
    expect(byLabel[en['farmerDetail.personal.zone']]?.value).toBe('Kotagiri');
    expect(byLabel[en['farmerDetail.personal.address']]?.value).toBe('4 Tea Estate Road, Kil Kotagiri, Nilgiris, 643217');
  });

  it('fields with no API show a dash, never fixture text', () => {
    const rows = personalRows(farmer({ zoneName: null }));
    const byLabel = Object.fromEntries(rows.map((r) => [r.label, r.value]));
    expect(byLabel[en['farmerDetail.personal.farmingType']]).toBe(DASH);
    expect(byLabel[en['farmerDetail.personal.farmProfile']]).toBe(DASH);
    expect(byLabel[en['farmerDetail.personal.zone']]).toBe(DASH);
    expect(JSON.stringify(rows)).not.toMatch(/Natural|Mixed vegetable|Coonoor|Ramesh/);
  });

  const farmProfileRow = (over: Partial<FarmerDetailView>): string | undefined =>
    personalRows(farmer(over)).find((r) => r.label === en['farmerDetail.personal.farmProfile'])?.value;

  it('BR-108h: Farm profile reads as farms · acres · crops · water from the API summary', () => {
    expect(farmProfileRow({ farmProfile: { farmCount: 2, totalAreaAcres: 5.5, cropNames: ['Tea', 'Coffee'], waterSources: ['Stream', 'Open well'] } })).toBe(
      '2 farms · 5.5 acres · Tea, Coffee · Water: Stream, Open well',
    );
  });

  it('BR-108h: one farm is singular, area is rounded to two places, more than three crops collapse to +N', () => {
    expect(
      farmProfileRow({
        farmProfile: { farmCount: 1, totalAreaAcres: 4.3333, cropNames: ['Beans', 'Beetroot', 'Cabbage', 'Carrot', 'Potato'], waterSources: [] },
      }),
    ).toBe('1 farm · 4.33 acres · Beans, Beetroot, Cabbage +2');
  });

  it('BR-108h: missing parts are skipped; a dash only when there is truly no farm data', () => {
    expect(farmProfileRow({ farmProfile: { farmCount: 1, totalAreaAcres: null, cropNames: [], waterSources: [] } })).toBe('1 farm');
    expect(farmProfileRow({ farmProfile: { farmCount: 0, totalAreaAcres: null, cropNames: [], waterSources: [] } })).toBe(DASH);
    expect(farmProfileRow({ farmProfile: null })).toBe(DASH);
  });

  it('Personal tab: email, DOB, gender and experience rows, in order, with values', () => {
    const rows = personalRows(
      farmer({ email: 'lakshmi@example.com', dob: '1984-03-09', gender: 'FEMALE', farmingExperienceYears: 12 }),
    );
    expect(rows.map((r) => r.label)).toEqual([
      en['farmerDetail.personal.name'],
      en['farmerDetail.personal.farmerId'],
      en['farmerDetail.personal.phone'],
      en['farmerDetail.personal.email'],
      en['farmerDetail.personal.aadhaar'],
      en['farmerDetail.personal.dob'],
      en['farmerDetail.personal.gender'],
      en['farmerDetail.personal.address'],
      en['farmerDetail.personal.zone'],
      en['farmerDetail.personal.farmingType'],
      en['farmerDetail.personal.experience'],
      en['farmerDetail.personal.farmProfile'],
      en['farmerDetail.personal.registered'],
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.label, r.value]));
    expect(by[en['farmerDetail.personal.email']]).toBe('lakshmi@example.com');
    expect(by[en['farmerDetail.personal.dob']]).toBe(formatAdminDay('1984-03-09'));
    expect(by[en['farmerDetail.personal.gender']]).toBe(en['farmerDetail.personal.gender.FEMALE']);
    expect(by[en['farmerDetail.personal.experience']]).toBe('12 years');
  });

  it('Personal tab: experience is singular for 1 and 0 is a value, not a dash', () => {
    const exp = (n: number | null): string | undefined =>
      personalRows(farmer({ farmingExperienceYears: n })).find((r) => r.label === en['farmerDetail.personal.experience'])?.value;
    expect(exp(1)).toBe('1 year');
    expect(exp(0)).toBe('0 years');
    expect(exp(null)).toBe(DASH);
  });

  it('Personal tab: each gender enum value has a label; null/blank email/dob show the dash', () => {
    for (const g of ['MALE', 'FEMALE', 'OTHER', 'UNDISCLOSED'] as const) {
      const v = personalRows(farmer({ gender: g })).find((r) => r.label === en['farmerDetail.personal.gender'])?.value;
      expect(v).toBe(en[`farmerDetail.personal.gender.${g}` as keyof typeof en]);
    }
    const by = Object.fromEntries(personalRows(farmer({ email: '  ', dob: null, gender: null })).map((r) => [r.label, r.value]));
    expect(by[en['farmerDetail.personal.email']]).toBe(DASH);
    expect(by[en['farmerDetail.personal.dob']]).toBe(DASH);
    expect(by[en['farmerDetail.personal.gender']]).toBe(DASH);
  });

  it('a DISABLED farmer is shown as Disabled, never as Pending', () => {
    expect(accountBadge('disabled')).toEqual({ label: en['farmerDetail.status.disabled'], tone: 'danger' });
    expect(accountBadge('active').tone).toBe('success');
  });

  it('badges come from the API: KYC status and the certification summary', () => {
    expect(kycBadge('VERIFIED')).toEqual({ label: en['farmerDetail.badge.kycVerified'], tone: 'success' });
    expect(kycBadge('PENDING').tone).toBe('warning');
    expect(certificationBadge(farmer().certification)).toEqual({ label: en['farmerDetail.badge.certExpired'], tone: 'danger' });
    expect(certificationBadge({ ...farmer().certification, expired: 0, verifiedExpired: 0, verifiedCurrent: 1 })?.tone).toBe('success');
    expect(certificationBadge({ ...farmer().certification, total: 0, expired: 0, verifiedExpired: 0 })).toBeNull();
  });

  it("the rating tier capsule shows the API's 0-100 score and tier label (Dev behaviour, not converted to stars)", () => {
    expect(ratingTierCapsule(farmer())).toBe('★ 74 · Good');
    expect(ratingTierCapsule(farmer({ overallRating: null, ratingTierLabel: null }))).toBe('★ Not rated');
  });
});

describe('header farming-type pill', () => {
  it("shows the farmer's registered farming type, and a dash only when it is absent", () => {
    expect(farmingTypeLabel(farmer({ farmingType: 'Organic' }))).toBe('Organic');
    expect(farmingTypeLabel(farmer({ farmingType: null }))).toBe(DASH);
    expect(farmingTypeLabel(farmer({ farmingType: '  ' }))).toBe(DASH);
  });
});

const LOC = farmer().landLocations[0]!;

describe('Farm & land tab', () => {
  it('cards come from the land locations, plots read-only; admin sees coordinates from centroid', () => {
    const cards = landLocationCards(farmer());
    expect(cards).toHaveLength(1);
    expect(cards[0]?.title).toBe('North slope');
    expect(cards[0]?.plots.map((p) => p.name)).toEqual(['Bed A']);
    expect(cards[0]?.hasBoundary).toBe(true);
    expect(cards[0]?.coordinates).toBe('11.43210, 76.87650');
  });

  it('coordinates are empty when centroid is null', () => {
    const cards = landLocationCards(farmer({ landLocations: [{ ...farmer().landLocations[0]!, centroid: null }] }));
    expect(cards[0]?.coordinates).toBe('');
  });

  it('plot codes have no API: never PLT-00124-1', () => {
    const card = landLocationCards(farmer())[0];
    expect(JSON.stringify(card)).not.toMatch(/PLT-|Tomato|Rectangular/);
  });

  it('BR-108i: the card date is the location createdAt ("Added"), formatted like every admin day; the dash only when absent', () => {
    expect(landLocationCards(farmer())[0]?.added).toBe(formatAdminDay('2026-03-01T04:30:00Z'));
    expect(landLocationCards(farmer({ landLocations: [{ ...LOC, createdAt: null }] }))[0]?.added).toBe(DASH);
    expect(en['farmerDetail.farm.added']).toContain('{{date}}');
  });

  it('BR-108i: water sources, notes, address and boundary area are shown only when present', () => {
    const empty = landLocationCards(farmer())[0]!;
    expect(empty).toMatchObject({ waterSources: null, notes: null, address: null, boundaryArea: null });
    const full = landLocationCards(
      farmer({ landLocations: [{ ...LOC, waterSources: ['Stream', 'Open well'], notes: '  Terraced <b>slope</b>  ', address: ' 4 Tea Estate Road ', boundaryAreaAcres: 2.4 }] }),
    )[0]!;
    expect(full.waterSources).toBe(en['farmerDetail.farm.water'].replace('{{sources}}', 'Stream, Open well'));
    // Plain text, rendered in a <Text>: never parsed as markup.
    expect(full.notes).toBe('Terraced <b>slope</b>');
    expect(full.address).toBe('4 Tea Estate Road');
    expect(full.boundaryArea).toBe(en['farmerDetail.farm.boundaryArea'].replace('{{value}}', '2.4'));
    // Both areas are shown; no tolerance exists in rules.md or system_config, so no mismatch is judged.
    expect(full.meta).toContain('2.5');
    expect(JSON.stringify(full)).not.toMatch(/mismatch/i);
  });

  it('summary line: total acres from the land locations (never adding plots), location and plot counts', () => {
    const two = farmer({
      landLocations: [
        { ...LOC, areaAcres: 2.5 },
        { ...LOC, id: 'loc-2', areaAcres: 1.234, plots: [] },
        { ...LOC, id: 'loc-3', areaAcres: null },
      ],
    });
    const header = farmLandHeader(two);
    expect(header.summary).toBe(
      [
        en['farmerDetail.farm.acres'].replace('{{value}}', '3.73'),
        en['farmerDetail.farm.summary.locationsOther'].replace('{{count}}', '3'),
        en['farmerDetail.farm.summary.plotsOther'].replace('{{count}}', '2'),
      ].join(' · '),
    );
    expect(farmLandHeader(farmer()).summary).toBe(
      [
        en['farmerDetail.farm.acres'].replace('{{value}}', '2.5'),
        en['farmerDetail.farm.summary.locationsOne'].replace('{{count}}', '1'),
        en['farmerDetail.farm.summary.plotsOne'].replace('{{count}}', '1'),
      ].join(' · '),
    );
    expect(farmLandHeader(farmer({ landLocations: [] })).summary).toBeNull();
  });

  it('the farming type is shown in the tab header when the farmer recorded one, hidden otherwise', () => {
    expect(farmLandHeader(farmer({ farmingType: ' Organic ' })).farmingType).toBe('Organic');
    expect(farmLandHeader(farmer({ farmingType: null })).farmingType).toBeNull();
    expect(farmLandHeader(farmer({ farmingType: '  ' })).farmingType).toBeNull();
  });

  const TEST: FarmerSoilTestView = {
    testDate: '2026-12-07',
    nextDueDate: '2027-12-07',
    ph: 6.5,
    organicCarbonPct: 0.75,
    ecDsPerM: 0.45,
    tdsPpm: 225,
    nitrogenKgPerHa: 280,
    phosphorusKgPerHa: 24,
    potassiumKgPerHa: 195,
    limeStatus: 'Slight',
    phLabel: 'Neutral',
    organicCarbonLabel: 'Medium',
    ecLabel: 'Normal',
    tdsLabel: 'Normal',
    nitrogenLabel: 'Medium',
    phosphorusLabel: 'High',
    potassiumLabel: 'Medium',
  };
  const NOW = new Date('2026-12-21T06:00:00.000Z');
  const soilPlot = (over: Partial<FarmerSoilPlotView> = {}): FarmerSoilPlotView => ({
    plotId: 'p-1',
    plotName: 'Bed A',
    farmId: 'farm-1',
    farmName: 'Hill Farm',
    soilType: 'Clay loam',
    sampleDate: '2026-12-07',
    latestTest: TEST,
    reportUrl: 'https://blob.test/signed/1',
    ...over,
  });

  it('BR-248: one Soil card per plot with its title, latest sample date and soil type from the API', () => {
    const [card] = soilCards([soilPlot()], NOW);
    expect(card?.key).toBe('p-1');
    expect(card?.title).toBe('Bed A');
    expect(card?.soilType).toBe('Clay loam');
    expect(card?.sampleDate).not.toBe(DASH);
    expect(card?.reportUrl).toBe('https://blob.test/signed/1');
  });

  it('BR-248c: a plot with no soil test says "Not tested yet", keeps soil type and has no readings or due date', () => {
    const [card] = soilCards(
      [soilPlot({ plotId: 'p-2', plotName: ' ', soilType: 'Red soil', sampleDate: null, latestTest: null, reportUrl: null })],
      NOW,
    );
    expect(card?.tested).toBe(false);
    expect(card?.notTestedText).toBe(en['farmerDetail.soil.notTested']);
    expect(card?.readings).toEqual([]);
    expect(card?.nextDue).toBeNull();
    expect(card?.sampleDate).toBe(DASH);
    expect(card?.soilType).toBe('Red soil');
    expect(card?.title).toBe(DASH);
    expect(card?.reportUrl).toBeNull();
    expect(soilCards([], NOW)).toEqual([]);
  });

  it('soilCards chips take the tone of their server label', () => {
    const [card] = soilCards([soilPlot()], NOW);
    for (const r of card?.readings ?? []) {
      if (r.chip) expect(r.chip.tone).toBe(soilLabelTone(r.chip.label));
    }
  });

  it('BR-40: readings carry the server label as the chip and the schema units, in a fixed order', () => {
    const [card] = soilCards([soilPlot()], NOW);
    expect(card?.tested).toBe(true);
    expect(card?.readings.map((r) => [r.label, r.value, r.chip?.label])).toEqual([
      [en['farmerDetail.soil.ph'], '6.5', 'Neutral'],
      [en['farmerDetail.soil.organicCarbon'], '0.75 %', 'Medium'],
      [en['farmerDetail.soil.ec'], '0.45 dS/m', 'Normal'],
      [en['farmerDetail.soil.tds'], '225 ppm', 'Normal'],
      [en['farmerDetail.soil.nitrogen'], '280 kg/ha', 'Medium'],
      [en['farmerDetail.soil.phosphorus'], '24 kg/ha', 'High'],
      [en['farmerDetail.soil.potassium'], '195 kg/ha', 'Medium'],
      [en['farmerDetail.soil.lime'], 'Slight', undefined],
    ]);
  });

  it('BR-40: null optional readings are skipped, never invented', () => {
    const bare: FarmerSoilTestView = {
      ...TEST,
      tdsPpm: null,
      tdsLabel: null,
      nitrogenKgPerHa: null,
      nitrogenLabel: null,
      phosphorusKgPerHa: null,
      phosphorusLabel: null,
      potassiumKgPerHa: null,
      potassiumLabel: null,
      limeStatus: null,
    };
    const [card] = soilCards([soilPlot({ latestTest: bare })], NOW);
    expect(card?.readings.map((r) => r.label)).toEqual([
      en['farmerDetail.soil.ph'],
      en['farmerDetail.soil.organicCarbon'],
      en['farmerDetail.soil.ec'],
    ]);
  });

  it('the next test due date is plain when in the future, flagged Overdue when past, absent when missing', () => {
    const [future] = soilCards([soilPlot()], NOW);
    expect(future?.nextDue?.label).toBe(en['farmerDetail.soil.nextDue']);
    expect(future?.nextDue?.chip).toBeUndefined();
    expect(future?.nextDue?.tone).toBeUndefined();

    const [past] = soilCards([soilPlot({ latestTest: { ...TEST, nextDueDate: '2026-12-01' } })], NOW);
    expect(past?.nextDue?.chip).toEqual({ label: en['farmerDetail.soil.overdue'], tone: 'warning' });
    expect(past?.nextDue?.tone).toBe('warning');

    // due today is not overdue (IST calendar day of NOW is 2026-12-21)
    const [today] = soilCards([soilPlot({ latestTest: { ...TEST, nextDueDate: '2026-12-21' } })], NOW);
    expect(today?.nextDue?.chip).toBeUndefined();

    const [missing] = soilCards([soilPlot({ latestTest: { ...TEST, nextDueDate: '' } })], NOW);
    expect(missing?.nextDue).toBeNull();
  });

  it('plots are grouped under their farm in first-seen order, falling back when the farm name is blank', () => {
    const groups = soilGroups(
      [
        soilPlot({ plotId: 'a', farmId: 'f1', farmName: 'Hill Farm' }),
        soilPlot({ plotId: 'b', farmId: 'f2', farmName: '  ' }),
        soilPlot({ plotId: 'c', farmId: 'f1', farmName: 'Hill Farm' }),
      ],
      NOW,
    );
    expect(groups.map((g) => [g.farmId, g.farmName, g.cards.map((c) => c.key)])).toEqual([
      ['f1', 'Hill Farm', ['a', 'c']],
      ['f2', DASH, ['b']],
    ]);
  });
});

describe('KYC tab', () => {
  it('rows are the API documents; Verify only with farmer.document.verify and only for an unverified document', () => {
    const docs = [doc(), doc({ id: 'd-2', docType: 'FARM_DOC', verificationStatus: 'VERIFIED', isVerified: true })];
    const viewer = documentRows(docs, farmerDetailAccess(allow([FARMER_DETAIL_CODES.view, 'farmer.document.view'])));
    expect(viewer.map((r) => r.canVerify)).toEqual([false, false]);
    const verifier = documentRows(
      docs,
      farmerDetailAccess(allow([FARMER_DETAIL_CODES.view, 'farmer.document.view', 'farmer.document.verify'])),
    );
    expect(verifier.map((r) => r.canVerify)).toEqual([true, false]);
    expect(verifier[0]?.label).toBe(en['farmerDetail.kyc.docType.ID_PROOF']);
    expect(verifier[1]?.status).toBe(en['farmerDetail.kyc.status.VERIFIED']);
  });

  it('BR-53a: bank rows carry the last four digits only', () => {
    const dest: PayoutDestinationView = {
      id: 'b-1',
      kind: 'BANK',
      accountHolderName: 'Lakshmi Devi',
      accountNumberLast4: '9876',
      ifsc: 'SBIN0001234',
      bankName: 'State Bank',
      branchName: null,
      upiVpa: null,
      isVerified: true,
      isDefault: true,
    };
    const rows = bankRows([dest]);
    expect(rows[0]?.value).toBe('State Bank · XXXX 9876');
    expect(rows[0]?.tone).toBe('success');
  });
});

describe('Ratings tab (read-only, BR-06)', () => {
  const rating: FarmerRatingView = {
    isRated: true,
    status: 'COMPLETE',
    overallRating: 74,
    ratingTierCode: 'GOOD',
    ratedAt: '2026-10-15T05:00:00Z',
    periodLabel: '2026-Q4',
    source: 'AUDIT',
    sourceAuditId: 'a-1',
    categories: [
      { code: 'CERTIFICATION', score: 8, maxScore: 10 },
      { code: 'NEW_CODE', score: null, maxScore: 10 },
    ],
    history: null,
  };

  it('the hero shows the API figure out of 100, not stars', () => {
    expect(ratingHero(rating).score).toBe('74 / 100');
    expect(ratingHero({ ...rating, isRated: false, overallRating: null, ratedAt: null }).score).toBe(`${DASH} / 100`);
  });

  it('category labels are the client catalogue; an unknown code shows the code', () => {
    const rows = ratingCategoryRows(rating);
    expect(rows[0]).toEqual({ code: 'CERTIFICATION', label: en['farmerDetail.rating.category.CERTIFICATION'], score: '8/10' });
    expect(rows[1]).toEqual({ code: 'NEW_CODE', label: 'NEW_CODE', score: `${DASH}/10` });
  });

  it('Edit Rating Save is unwired: no endpoint (DESIGN-ONLY, owner decision pending)', () => {
    expect(EDIT_RATING_SAVE_AVAILABLE).toBe(false);
    expect(editRatingDraft(rating)).toEqual({ CERTIFICATION: 8, NEW_CODE: null });
  });
});

describe('Subscription and Audit tabs', () => {
  it('subscription rows come from the API; plan name and payment history have no API', () => {
    const sub: FarmerSubscriptionView = {
      hasSubscription: true,
      tier: 'PAID',
      status: 'ACTIVE',
      periodStart: '2026-01-10T00:00:00Z',
      periodEnd: '2027-01-10T00:00:00Z',
      limitsEnforced: false,
      listingLimit: null,
      planName: null,
      paymentHistory: null,
    };
    const rows = Object.fromEntries(subscriptionRows(sub).map((r) => [r.label, r.value]));
    expect(rows[en['farmerDetail.subscription.plan']]).toBe(en['farmerDetail.subscription.tier.PAID']);
    expect(rows[en['farmerDetail.subscription.status']]).toBe(en['farmerDetail.subscription.state.ACTIVE']);
    expect(rows[en['farmerDetail.subscription.paymentHistory']]).toBe(DASH);
    expect(JSON.stringify(rows)).not.toMatch(/Basic/);
  });

  it('audit rows: certification from the summary, audit fields a dash', () => {
    const rows = Object.fromEntries(auditRows(farmer()).map((r) => [r.label, r.value]));
    expect(rows[en['farmerDetail.audit.certification']]).toBe(en['farmerDetail.audit.cert.expired']);
    expect(rows[en['farmerDetail.audit.latestAudit']]).toBe(DASH);
    expect(rows[en['farmerDetail.audit.nextAudit']]).toBe(DASH);
    expect(JSON.stringify(rows)).not.toMatch(/AUD-2026/);
  });
});

describe('DESIGN-ONLY actions (Disable, Deactivate, plot/soil Verify, Flag, Request correction)', () => {
  it('opening a modal remembers the record; confirming changes nothing and shows the not-available note', () => {
    let s = designActionReducer(DESIGN_ACTION_IDLE, { type: 'open', kind: 'verify', record: 'North slope' });
    expect(s).toMatchObject({ kind: 'verify', record: 'North slope', notice: false });
    const before = landLocationCards(farmer());
    s = designActionReducer(s, { type: 'confirm' });
    expect(s).toMatchObject({ kind: 'verify', record: 'North slope', notice: true });
    // The displayed state is derived from the API view only: nothing a confirm does can change it.
    expect(landLocationCards(farmer())).toEqual(before);
  });

  it('a reason-required action asks for the reason first, and still never succeeds', () => {
    for (const kind of ['flag', 'correction', 'disable', 'deactivate'] as const) {
      let s = designActionReducer(DESIGN_ACTION_IDLE, { type: 'open', kind, record: 'X' });
      s = designActionReducer(s, { type: 'confirm' });
      expect(s).toMatchObject({ kind, reasonMissing: true, notice: false });
      s = designActionReducer(s, { type: 'reason', value: 'Boundary looks wrong' });
      s = designActionReducer(s, { type: 'confirm' });
      expect(s).toMatchObject({ kind, reasonMissing: false, notice: true });
    }
  });

  it('close resets to idle', () => {
    const s = designActionReducer({ ...DESIGN_ACTION_IDLE, kind: 'flag', reason: 'x' }, { type: 'close' });
    expect(s).toEqual(DESIGN_ACTION_IDLE);
  });
});

describe('soilLabelTone (presentation tone of the server label only, BR-40)', () => {
  it('maps good-like labels to success, case-insensitively', () => {
    for (const l of ['Good', 'GOOD', ' good ', 'Normal', 'Optimal', 'Adequate']) expect(soilLabelTone(l)).toBe('success');
  });
  it('maps medium-like labels to warning', () => {
    for (const l of ['Medium', 'MEDIUM', 'Moderate', 'Fair', 'Slight']) expect(soilLabelTone(l)).toBe('warning');
  });
  it('maps low/high/poor-like labels to danger', () => {
    for (const l of ['Low', 'High', 'POOR', 'Acidic', 'Alkaline', 'Saline', 'Deficient', 'Excess', 'Critical'])
      expect(soilLabelTone(l)).toBe('danger');
  });
  it('keeps unknown, empty and null labels neutral', () => {
    for (const l of ['Whatever', '', '   ', null, undefined]) expect(soilLabelTone(l)).toBe('neutral');
  });
});
