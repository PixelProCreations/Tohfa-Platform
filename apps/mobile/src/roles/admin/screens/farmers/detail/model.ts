/**
 * Farmer Detail: every decision the tabbed screen makes, as pure functions so
 * plain-Node vitest covers them (../../../tests/farmerDetail_model.test.ts).
 * The components in this folder only draw what these return.
 *
 * Access is code-only and FAILS CLOSED: no `can` means no permission, and
 * without `farmer.profile.view_all` nothing else is granted and no query is
 * given an id, so nothing is fetched. Scope (BR-108a) is server-side: a farmer
 * outside the caller's scope is a 404, shown as "not found"; nothing here
 * filters by zone or role.
 *
 * Values come from the Phase 1 view-models (api/farmerTypes.ts). A field the
 * API does not send renders as the i18n dash, never as design fixture text.
 * Location GPS/centroid is never copied into a card (only "has boundary").
 *
 * DESIGN-ONLY actions (Disable, Deactivate, plot/soil Verify, Flag a
 * discrepancy, Request a correction, Edit Rating Save) have no endpoint yet.
 * designActionReducer models their modals: confirming only raises the
 * not-available notice; it holds no farmer data, so it cannot change any
 * displayed state.
 */
import { ApiError } from '../../../../../shell/api/client';
import type { AdminFarmerKycStatus, FarmerDocumentType } from '../../../api/farmers';
import type {
  FarmerAddressView,
  FarmerCertificationView,
  FarmerDetailView,
  FarmerDocumentView,
  FarmerRatingView,
  FarmerSoilPlotView,
  FarmerSubscriptionView,
  FarmerUiStatus,
  PayoutDestinationView,
} from '../../../api/farmerTypes';
import { hasKey, t, type TranslationKey } from '../../../i18n';
import type { Can } from '../../../permissions/can';
import type { AdminTone } from '../../../theme';
import { formatAdminDay, istDay } from '../../../utils/datetime';

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

/** The docs/rbac.json codes this screen checks. */
export const FARMER_DETAIL_CODES = {
  view: 'farmer.profile.view_all',
  edit: 'farmer.profile.edit',
  editLockedField: 'farmer.profile.edit_locked_field',
  disable: 'farmer.account.disable',
  deactivate: 'farmer.account.deactivate',
  documentView: 'farmer.document.view',
  documentVerify: 'farmer.document.verify',
  bankAccountView: 'farmer.bank_account.view',
  ratingView: 'farmer.rating.view',
  ratingEdit: 'farmer.rating.edit',
  subscriptionView: 'farmer.subscription.view_tier_limits',
  certificationView: 'certification.view',
  certificationVerify: 'certification.mark_verified',
  soilView: 'farmer.soil.view',
} as const;

/**
 * Codes NOT in docs/rbac.json yet. Nobody holds them, so their controls stay
 * hidden until the owner defines them: `farmer.rating.edit` (Phase 3 adds it,
 * SUPER/TOHFA) and `farmer.account.deactivate` (owner to define Deactivate).
 */
export const PENDING_RBAC_CODES = [FARMER_DETAIL_CODES.ratingEdit, FARMER_DETAIL_CODES.deactivate] as const;

export interface FarmerDetailAccess {
  canView: boolean;
  canEdit: boolean;
  canEditLockedFields: boolean;
  canDisable: boolean;
  canDeactivate: boolean;
  canViewDocuments: boolean;
  canVerifyDocuments: boolean;
  canViewBankAccounts: boolean;
  canViewRating: boolean;
  canEditRating: boolean;
  canViewSubscription: boolean;
  canViewCertifications: boolean;
  canVerifyCertification: boolean;
  /** BR-248: the Soil tab's read-only plots + latest test. */
  canViewSoil: boolean;
  /** Plot/soil Verify, Flag, Request correction: DESIGN-ONLY, shown to whoever may view the page. */
  canUseRecordDesignActions: boolean;
}

export function farmerDetailAccess(can: Can | undefined): FarmerDetailAccess {
  const has = (code: string): boolean => can !== undefined && can(code) === true;
  const canView = has(FARMER_DETAIL_CODES.view);
  const viewAnd = (code: string): boolean => canView && has(code);
  const canEdit = viewAnd(FARMER_DETAIL_CODES.edit);
  const canViewDocuments = viewAnd(FARMER_DETAIL_CODES.documentView);
  const canViewCertifications = viewAnd(FARMER_DETAIL_CODES.certificationView);
  return {
    canView,
    canEdit,
    canEditLockedFields: canEdit && has(FARMER_DETAIL_CODES.editLockedField),
    canDisable: viewAnd(FARMER_DETAIL_CODES.disable),
    canDeactivate: viewAnd(FARMER_DETAIL_CODES.deactivate),
    canViewDocuments,
    canVerifyDocuments: canViewDocuments && has(FARMER_DETAIL_CODES.documentVerify),
    canViewBankAccounts: viewAnd(FARMER_DETAIL_CODES.bankAccountView),
    canViewRating: viewAnd(FARMER_DETAIL_CODES.ratingView),
    canEditRating: viewAnd(FARMER_DETAIL_CODES.ratingEdit),
    canViewSubscription: viewAnd(FARMER_DETAIL_CODES.subscriptionView),
    canViewCertifications,
    canVerifyCertification: canViewCertifications && has(FARMER_DETAIL_CODES.certificationVerify),
    canViewSoil: viewAnd(FARMER_DETAIL_CODES.soilView),
    canUseRecordDesignActions: canView,
  };
}

export interface FarmerDetailFetchIds {
  farmer: string | undefined;
  documents: string | undefined;
  bankAccounts: string | undefined;
  subscription: string | undefined;
  rating: string | undefined;
  soil: string | undefined;
}

/** The id each hook gets; undefined disables that query, so nothing is fetched without the code. */
export function farmerDetailFetchIds(access: FarmerDetailAccess, farmerId: string | undefined): FarmerDetailFetchIds {
  const when = (granted: boolean): string | undefined => (granted ? farmerId : undefined);
  return {
    farmer: when(access.canView),
    documents: when(access.canViewDocuments),
    bankAccounts: when(access.canViewBankAccounts),
    subscription: when(access.canViewSubscription),
    rating: when(access.canViewRating),
    soil: when(access.canViewSoil),
  };
}

// ---------------------------------------------------------------------------
// View state and tabs
// ---------------------------------------------------------------------------

export type FarmerDetailViewState = 'denied' | 'loading' | 'notFound' | 'error' | 'ready';

/** A 404: the farmer is missing or outside the caller's scope (BR-108a). */
export function isNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && error.is('NOT_FOUND');
}

export function farmerDetailViewState(input: {
  canView: boolean;
  hasFarmerId: boolean;
  isLoading: boolean;
  error: unknown;
  hasFarmer: boolean;
}): FarmerDetailViewState {
  if (!input.canView) return 'denied';
  if (!input.hasFarmerId) return 'notFound';
  // A profile already on screen wins over a failed refresh.
  if (input.hasFarmer) return 'ready';
  if (input.isLoading) return 'loading';
  if (isNotFoundError(input.error)) return 'notFound';
  if (input.error !== null && input.error !== undefined) return 'error';
  return 'loading';
}

/**
 * The design's tabs, in its order (origin/Superadmin-main AdminFarmerDetailScreen).
 * 'Farmer Records' (design tab 10) and 'Payout' (tab 11) sit between Audit and
 * History. The design's 'Compliance' tab (between Subscription and Audit) is
 * not drawn here: callers asking for it land on KYC (normalizeDetailTab).
 */
export const FARMER_DETAIL_TABS = [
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
] as const;

export type FarmerDetailTab = (typeof FARMER_DETAIL_TABS)[number];

/** Every tab name a caller may pass: the design tabs plus Dev's 'Overview' and 'Farm' (App.tsx keeps them). */
export type FarmerDetailTabType = FarmerDetailTab | 'Overview' | 'Farm' | 'Verification & Compliance';

export function normalizeDetailTab(tab: FarmerDetailTabType | undefined): FarmerDetailTab {
  if (tab === undefined || tab === 'Overview') return 'Personal';
  if (tab === 'Farm') return 'Farm & land';
  if (tab === 'Verification & Compliance') return 'KYC';
  return tab;
}

/** One catalogue key per tab; the two restored tabs' labels live in wiringFarmers.en.json. */
const DETAIL_TAB_LABEL_KEYS: Record<FarmerDetailTab, TranslationKey> = {
  Personal: 'farmerDetail.tab.Personal',
  'Farm & land': 'farmerDetail.tab.Farm & land',
  Soil: 'farmerDetail.tab.Soil',
  'Product listing': 'farmerDetail.tab.Product listing',
  KYC: 'farmerDetail.tab.KYC',
  Ratings: 'farmerDetail.tab.Ratings',
  Audit: 'farmerDetail.tab.Audit',
  'Farmer Records': 'wiringFarmers.detailTab.farmerRecords',
  Payout: 'wiringFarmers.detailTab.payout',
  History: 'farmerDetail.tab.History',
};

export function detailTabLabel(tab: FarmerDetailTab): string {
  return t(DETAIL_TAB_LABEL_KEYS[tab]);
}

// ---------------------------------------------------------------------------
// Shared value helpers
// ---------------------------------------------------------------------------

export function noValue(): string {
  return t('farmerDetail.noValue');
}

function orDash(value: string | null | undefined): string {
  if (value === null || value === undefined) return noValue();
  const trimmed = value.trim();
  return trimmed === '' ? noValue() : trimmed;
}

function dayOrDash(iso: string | null | undefined): string {
  if (iso === null || iso === undefined) return noValue();
  return orDash(formatAdminDay(iso));
}

function numberOrDash(value: number | null | undefined): string {
  return value === null || value === undefined ? noValue() : String(value);
}

export interface Badge {
  label: string;
  tone: AdminTone;
}

export interface DetailRow {
  label: string;
  value: string;
  /** Dev's "Locked" pill (mobile, Aadhaar: BR-33). */
  locked?: boolean;
  tone?: AdminTone;
  /** A pill beside the value, e.g. the server's soil band label (BR-40). */
  chip?: { label: string; tone: AdminTone | 'neutral' };
}

// ---------------------------------------------------------------------------
// Header + Personal tab
// ---------------------------------------------------------------------------

const ACCOUNT_BADGES: Readonly<Record<FarmerUiStatus, Badge>> = {
  active: { label: 'farmerDetail.status.active', tone: 'success' },
  pending: { label: 'farmerDetail.status.pending', tone: 'warning' },
  disabled: { label: 'farmerDetail.status.disabled', tone: 'danger' },
  unknown: { label: 'farmerDetail.status.unknown', tone: 'brandSoft' },
};

/** A DISABLED farmer reads "Disabled", never "Pending". */
export function accountBadge(status: FarmerUiStatus): Badge {
  const b = ACCOUNT_BADGES[status];
  return { label: t(b.label as TranslationKey), tone: b.tone };
}

export function kycBadge(status: AdminFarmerKycStatus): Badge {
  if (status === 'VERIFIED') return { label: t('farmerDetail.badge.kycVerified'), tone: 'success' };
  if (status === 'REJECTED') return { label: t('farmerDetail.badge.kycRejected'), tone: 'danger' };
  return { label: t('farmerDetail.badge.kycPending'), tone: 'warning' };
}

/** From the server's certification summary (BR-108c); null when the farmer has none. */
export function certificationBadge(c: FarmerCertificationView): Badge | null {
  if (c.total === 0) return null;
  if (c.expired > 0 || c.verifiedExpired > 0) return { label: t('farmerDetail.badge.certExpired'), tone: 'danger' };
  if (c.verifiedCurrent > 0) return { label: t('farmerDetail.badge.certified'), tone: 'success' };
  return { label: t('farmerDetail.badge.certUnverified'), tone: 'warning' };
}

/** Dev's rating capsule: the API's 0-100 score and the server's tier label (not converted to stars). */
export function ratingTierCapsule(f: Pick<FarmerDetailView, 'overallRating' | 'ratingTierLabel'>): string {
  // A rating exists only after a completed audit; until then say so rather than show a bare dash.
  if (f.overallRating === null) return t('farmerDetail.rating.capsuleNotRated');
  const score = numberOrDash(f.overallRating);
  return f.ratingTierLabel === null
    ? t('farmerDetail.rating.capsule', { score })
    : t('farmerDetail.rating.capsuleTier', { score, tier: f.ratingTierLabel });
}

/** The header's farming-type pill: the registration's own answer (BR-302), a dash only when absent. */
export function farmingTypeLabel(f: Pick<FarmerDetailView, 'farmingType'>): string {
  return orDash(f.farmingType);
}

export function sinceLabel(f: Pick<FarmerDetailView, 'registeredAt'>): string {
  return t('farmerDetail.badge.since', { date: dayOrDash(f.registeredAt) });
}

/** BR-33b: only ever "XXXX XXXX 1234"; anything that is not exactly four digits is a dash. */
export function maskAadhaar(last4: string | null): string {
  return last4 !== null && /^[0-9]{4}$/.test(last4) ? t('farmerDetail.personal.aadhaarMasked', { last4 }) : noValue();
}

export function addressLabel(a: FarmerAddressView): string {
  const parts = [a.line1, a.line2, a.village, a.taluk, a.district, a.pincode]
    .map((p) => (p === null ? '' : p.trim()))
    .filter((p) => p !== '');
  return parts.length === 0 ? noValue() : parts.join(', ');
}

function genderOrDash(gender: FarmerDetailView['gender']): string {
  return gender === null ? noValue() : t(`farmerDetail.personal.gender.${gender}`);
}

/** The catalogue has no plural runtime, so singular/plural are two keys. 0 is a real answer, not a dash. */
function experienceOrDash(years: number | null): string {
  if (years === null) return noValue();
  return t(years === 1 ? 'farmerDetail.personal.yearsOne' : 'farmerDetail.personal.yearsOther', { count: years });
}

/** How many crop names the Farm profile row spells out before collapsing the rest to "+N". */
const FARM_PROFILE_CROPS_SHOWN = 3;

/**
 * BR-108h: "2 farms · 5.5 acres · Tea, Coffee · Water: Stream". Each part is skipped when the API
 * has nothing for it; the dash only when no part is left (no live farm and nothing else recorded).
 */
export function farmProfileLabel(f: Pick<FarmerDetailView, 'farmProfile'>): string {
  const p = f.farmProfile;
  if (p === null) return noValue();
  const farms =
    p.farmCount > 0
      ? t(p.farmCount === 1 ? 'farmerDetail.personal.farmProfile.farmsOne' : 'farmerDetail.personal.farmProfile.farmsOther', { count: p.farmCount })
      : null;
  const area = p.totalAreaAcres === null ? null : acres(Math.round(p.totalAreaAcres * 100) / 100);
  const shown = p.cropNames.slice(0, FARM_PROFILE_CROPS_SHOWN).join(', ');
  const hidden = p.cropNames.length - FARM_PROFILE_CROPS_SHOWN;
  const crops =
    p.cropNames.length === 0
      ? null
      : hidden > 0
        ? t('farmerDetail.personal.farmProfile.cropsMore', { crops: shown, count: hidden })
        : shown;
  const water = p.waterSources.length === 0 ? null : t('farmerDetail.personal.farmProfile.water', { sources: p.waterSources.join(', ') });
  return joinDot([farms, area, crops, water]);
}

/** The Personal tab table: the design's rows plus Dev's masked Aadhaar row; mobile and Aadhaar locked. */
export function personalRows(f: FarmerDetailView): DetailRow[] {
  return [
    { label: t('farmerDetail.personal.name'), value: orDash(f.name) },
    { label: t('farmerDetail.personal.farmerId'), value: orDash(f.farmerCode) },
    { label: t('farmerDetail.personal.phone'), value: orDash(f.mobile), locked: true },
    { label: t('farmerDetail.personal.email'), value: orDash(f.email) },
    { label: t('farmerDetail.personal.aadhaar'), value: maskAadhaar(f.aadhaarLast4), locked: true },
    { label: t('farmerDetail.personal.dob'), value: dayOrDash(f.dob) },
    { label: t('farmerDetail.personal.gender'), value: genderOrDash(f.gender) },
    { label: t('farmerDetail.personal.address'), value: addressLabel(f.address) },
    { label: t('farmerDetail.personal.zone'), value: orDash(f.zoneName) },
    // farmingType is from the farmer's registration; farmProfile is the BR-108h live-farm summary.
    { label: t('farmerDetail.personal.farmingType'), value: orDash(f.farmingType) },
    { label: t('farmerDetail.personal.experience'), value: experienceOrDash(f.farmingExperienceYears) },
    { label: t('farmerDetail.personal.farmProfile'), value: farmProfileLabel(f) },
    { label: t('farmerDetail.personal.registered'), value: dayOrDash(f.registeredAt) },
  ];
}

export interface LifecycleEvent {
  time: string;
  label: string;
}

/** The lifecycle API does not exist; the one real event the profile carries is the approval. */
export function lifecycleEvents(f: Pick<FarmerDetailView, 'approvedAt'>): LifecycleEvent[] {
  return f.approvedAt === null ? [] : [{ time: dayOrDash(f.approvedAt), label: t('farmerDetail.lifecycle.approved') }];
}

// ---------------------------------------------------------------------------
// Farm & land / Soil
// ---------------------------------------------------------------------------

export interface PlotLine {
  id: string;
  name: string;
  meta: string;
}

export interface LandLocationCard {
  id: string;
  title: string;
  location: string;
  coordinates: string;
  meta: string;
  /** BR-108i: the day the location was added (`createdAt`); the dash only when an older API sent none. */
  added: string;
  /** The location's own address line; null hides the line. */
  address: string | null;
  /** BR-108i: "Water: …"; null hides the line. */
  waterSources: string | null;
  /** BR-108i: farmer's free-text notes, trimmed; plain text only. Null hides the line. */
  notes: string | null;
  /**
   * BR-108i: the drawn boundary's area, shown next to the declared area in `meta`. No mismatch is
   * judged: no tolerance exists in rules.md or system_config (BR-108 rule 3b).
   */
  boundaryArea: string | null;
  hasBoundary: boolean;
  isPrimary: boolean;
  plots: PlotLine[];
}

function acres(value: number | null): string | null {
  return value === null ? null : t('farmerDetail.farm.acres', { value });
}

function joinDot(parts: readonly (string | null)[]): string {
  const kept = parts.filter((p): p is string => p !== null && p.trim() !== '');
  return kept.length === 0 ? noValue() : kept.join(' · ');
}

function present(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

const roundAcres = (value: number): number => Math.round(value * 100) / 100;

/** One card per land location. Admin view: centroid shown as coordinates. */
export function landLocationCards(f: Pick<FarmerDetailView, 'landLocations'>): LandLocationCard[] {
  return f.landLocations.map((loc) => ({
    id: loc.id,
    title: orDash(loc.name),
    location: joinDot([loc.village, loc.taluk, loc.district]),
    coordinates: loc.centroid !== null ? `${loc.centroid.lat.toFixed(5)}, ${loc.centroid.lng.toFixed(5)}` : '',
    meta: joinDot([acres(loc.areaAcres), loc.surveyNumber === null ? null : t('farmerDetail.farm.survey', { value: loc.surveyNumber })]),
    added: dayOrDash(loc.createdAt),
    address: present(loc.address),
    waterSources: (() => {
      const sources = loc.waterSources.map((w) => w.trim()).filter((w) => w !== '');
      return sources.length === 0 ? null : t('farmerDetail.farm.water', { sources: sources.join(', ') });
    })(),
    notes: present(loc.notes),
    boundaryArea:
      loc.boundaryAreaAcres === null ? null : t('farmerDetail.farm.boundaryArea', { value: roundAcres(loc.boundaryAreaAcres) }),
    hasBoundary: loc.hasBoundary,
    isPrimary: loc.isPrimary,
    plots: loc.plots.map((p) => ({
      id: p.id,
      name: orDash(p.name),
      meta: joinDot([acres(p.areaAcres), p.soilType, p.irrigationType, p.sunExposure]),
    })),
  }));
}

export interface FarmLandHeader {
  /** "3.73 acres · 3 land locations · 2 plots"; null when there is no land location. */
  summary: string | null;
  /** The farmer's recorded farming type; null hides the row. */
  farmingType: string | null;
}

/**
 * The Farm & land tab header. Total acres is the sum of the LOCATIONS' declared areas (plots sit
 * inside a location, so adding them would count land twice); a location without an area adds
 * nothing. It equals `farmProfile.totalAreaAcres` (both sum live farms' `area_acres`), but is
 * computed here so it always matches the cards shown below it.
 */
export function farmLandHeader(f: Pick<FarmerDetailView, 'landLocations' | 'farmingType'>): FarmLandHeader {
  const locations = f.landLocations;
  const areas = locations.map((l) => l.areaAcres).filter((a): a is number => a !== null);
  const plotCount = locations.reduce((n, l) => n + l.plots.length, 0);
  const summary =
    locations.length === 0
      ? null
      : joinDot([
          areas.length === 0 ? null : acres(roundAcres(areas.reduce((a, b) => a + b, 0))),
          t(locations.length === 1 ? 'farmerDetail.farm.summary.locationsOne' : 'farmerDetail.farm.summary.locationsOther', { count: locations.length }),
          t(plotCount === 1 ? 'farmerDetail.farm.summary.plotsOne' : 'farmerDetail.farm.summary.plotsOther', { count: plotCount }),
        ]);
  return { summary, farmingType: present(f.farmingType) };
}

/** One design Soil card, filled for one plot (BR-248). */
export interface SoilCard {
  key: string;
  title: string;
  sampleDate: string;
  soilType: string;
  /** False = never tested: the card shows `notTestedText` and no readings. */
  tested: boolean;
  notTestedText: string;
  /** BR-40: reading rows; the chip is the server's label, null optional readings are skipped. */
  readings: DetailRow[];
  /** The next test due date; null when the API sent none. Past due = warning tone + Overdue chip. */
  nextDue: DetailRow | null;
  /** The signed lab report link; null hides "View report". */
  reportUrl: string | null;
}

const SOIL_TONES: Readonly<Record<string, AdminTone>> = {
  good: 'success',
  normal: 'success',
  optimal: 'success',
  adequate: 'success',
  medium: 'warning',
  moderate: 'warning',
  fair: 'warning',
  slight: 'warning',
  low: 'danger',
  high: 'danger',
  poor: 'danger',
  acidic: 'danger',
  alkaline: 'danger',
  saline: 'danger',
  deficient: 'danger',
  excess: 'danger',
  critical: 'danger',
};

/**
 * Presentation tone for a server soil label (traffic light). BR-40: the label itself, and the
 * numeric bands behind it, come from the server (system_config, admin-editable free text); this
 * only colours a known word and never classifies a value. Unknown or empty labels stay neutral.
 */
export function soilLabelTone(label: string | null | undefined): AdminTone | 'neutral' {
  const key = (label ?? '').trim().toLowerCase();
  return SOIL_TONES[key] ?? 'neutral';
}

function chipOf(label: string | null): DetailRow['chip'] {
  const text = present(label);
  return text === null ? undefined : { label: text, tone: soilLabelTone(text) };
}

function soilReading(
  labelKey: TranslationKey,
  unitKey: TranslationKey | null,
  value: number | null,
  label: string | null,
): DetailRow | null {
  if (value === null) return null;
  const text = unitKey === null ? String(value) : t(unitKey, { value: String(value) });
  const chip = chipOf(label);
  return chip === undefined ? { label: t(labelKey), value: text } : { label: t(labelKey), value: text, chip };
}

function limeRow(status: string | null): DetailRow | null {
  const text = present(status);
  if (text === null) return null;
  const key = `farmerDetail.soil.lime.${text}`;
  return { label: t('farmerDetail.soil.lime'), value: hasKey(key) ? t(key as TranslationKey) : text };
}

/** Due strictly before today's IST day is overdue; the IST day comes from the shared clock helper. */
function nextDueRow(nextDueDate: string, now: Date): DetailRow | null {
  const day = present(nextDueDate);
  if (day === null) return null;
  const label = t('farmerDetail.soil.nextDue');
  const value = dayOrDash(day);
  if (day >= istDay(now)) return { label, value };
  return { label, value, tone: 'warning', chip: { label: t('farmerDetail.soil.overdue'), tone: 'warning' } };
}

/** The design card repeated per plot: a never-tested plot says so instead of showing dashes (BR-248c). */
export function soilCards(plots: readonly FarmerSoilPlotView[], now: Date): SoilCard[] {
  return plots.map((p) => {
    const test = p.latestTest;
    const readings =
      test === null
        ? []
        : [
            soilReading('farmerDetail.soil.ph', null, test.ph, test.phLabel),
            soilReading('farmerDetail.soil.organicCarbon', 'farmerDetail.soil.unit.percent', test.organicCarbonPct, test.organicCarbonLabel),
            soilReading('farmerDetail.soil.ec', 'farmerDetail.soil.unit.dsPerM', test.ecDsPerM, test.ecLabel),
            soilReading('farmerDetail.soil.tds', 'farmerDetail.soil.unit.ppm', test.tdsPpm, test.tdsLabel),
            soilReading('farmerDetail.soil.nitrogen', 'farmerDetail.soil.unit.kgPerHa', test.nitrogenKgPerHa, test.nitrogenLabel),
            soilReading('farmerDetail.soil.phosphorus', 'farmerDetail.soil.unit.kgPerHa', test.phosphorusKgPerHa, test.phosphorusLabel),
            soilReading('farmerDetail.soil.potassium', 'farmerDetail.soil.unit.kgPerHa', test.potassiumKgPerHa, test.potassiumLabel),
            limeRow(test.limeStatus),
          ].filter((r): r is DetailRow => r !== null);
    return {
      key: p.plotId,
      title: orDash(p.plotName),
      sampleDate: dayOrDash(p.sampleDate),
      soilType: orDash(p.soilType),
      tested: test !== null,
      notTestedText: t('farmerDetail.soil.notTested'),
      readings,
      nextDue: test === null ? null : nextDueRow(test.nextDueDate, now),
      reportUrl: p.reportUrl,
    };
  });
}

export interface SoilFarmGroup {
  farmId: string;
  farmName: string;
  cards: SoilCard[];
}

/** Plots of one farm together under the farm's name; first-seen order keeps the API order stable. */
export function soilGroups(plots: readonly FarmerSoilPlotView[], now: Date): SoilFarmGroup[] {
  const cards = soilCards(plots, now);
  const groups = new Map<string, SoilFarmGroup>();
  plots.forEach((p, i) => {
    const card = cards[i];
    if (card === undefined) return;
    const group = groups.get(p.farmId);
    if (group === undefined) groups.set(p.farmId, { farmId: p.farmId, farmName: orDash(p.farmName), cards: [card] });
    else group.cards.push(card);
  });
  return [...groups.values()];
}

// ---------------------------------------------------------------------------
// KYC
// ---------------------------------------------------------------------------

export interface DocumentRow {
  id: string;
  label: string;
  status: string;
  tone: AdminTone;
  canVerify: boolean;
  readUrl: string | null;
}

const DOC_TONE: Readonly<Record<FarmerDocumentView['verificationStatus'], AdminTone>> = {
  VERIFIED: 'success',
  UNVERIFIED: 'warning',
  REJECTED: 'danger',
};

function docTypeLabel(type: FarmerDocumentType): string {
  const key = `farmerDetail.kyc.docType.${type}`;
  return hasKey(key) ? t(key) : type;
}

/** Verify only for an unverified document and only with farmer.document.verify. */
export function documentRows(docs: readonly FarmerDocumentView[], access: FarmerDetailAccess): DocumentRow[] {
  return docs.map((d) => ({
    id: d.id,
    label: docTypeLabel(d.docType),
    status: t(`farmerDetail.kyc.status.${d.verificationStatus}`),
    tone: DOC_TONE[d.verificationStatus],
    canVerify: access.canVerifyDocuments && d.verificationStatus === 'UNVERIFIED',
    readUrl: d.readUrl,
  }));
}

export interface BankRow {
  id: string;
  value: string;
  status: string;
  tone: AdminTone;
}

/** BR-53a: the account number only as its last four digits; a UPI handle is not shown. */
export function bankRows(destinations: readonly PayoutDestinationView[]): BankRow[] {
  return destinations.map((d) => {
    const kind = d.kind === 'BANK' ? t('farmerDetail.kyc.bankKindBANK') : t('farmerDetail.kyc.bankKindUPI');
    const value =
      d.kind === 'BANK' && d.accountNumberLast4 !== null
        ? t('farmerDetail.kyc.bankAccount', { bank: d.bankName ?? kind, last4: d.accountNumberLast4 })
        : orDash(d.kind === 'BANK' ? d.bankName : kind);
    return {
      id: d.id,
      value,
      status: d.isVerified ? t('farmerDetail.kyc.bankVerified') : t('farmerDetail.kyc.bankUnverified'),
      tone: d.isVerified ? 'success' : 'warning',
    };
  });
}

// ---------------------------------------------------------------------------
// Ratings (read-only, BR-06)
// ---------------------------------------------------------------------------

export function ratingHero(r: FarmerRatingView): { score: string; date: string } {
  return {
    score: t('farmerDetail.rating.score', { score: numberOrDash(r.overallRating) }),
    date:
      r.ratedAt === null
        ? t('farmerDetail.rating.notRated')
        : t('farmerDetail.rating.lastRated', { date: dayOrDash(r.ratedAt) }),
  };
}

export function ratingCategoryLabel(code: string): string {
  const key = `farmerDetail.rating.category.${code}`;
  return hasKey(key) ? t(key) : code;
}

export function ratingCategoryRows(r: FarmerRatingView): { code: string; label: string; score: string }[] {
  return r.categories.map((c) => ({
    code: c.code,
    label: ratingCategoryLabel(c.code),
    score: t('farmerDetail.rating.categoryScore', { score: numberOrDash(c.score), max: c.maxScore }),
  }));
}

export function ratingFarmInfo(f: Pick<FarmerDetailView, 'registeredAt' | 'zoneName'>): DetailRow[] {
  const year = /^([0-9]{4})-/.exec(f.registeredAt)?.[1] ?? null;
  return [
    // No farm name / last audit in the API.
    { label: t('farmerDetail.rating.farm'), value: noValue() },
    { label: t('farmerDetail.rating.zone'), value: orDash(f.zoneName) },
    { label: t('farmerDetail.rating.farmerSince'), value: orDash(year) },
    { label: t('farmerDetail.rating.lastAudit'), value: noValue() },
  ];
}

/**
 * DESIGN-ONLY: no endpoint yet, owner decision pending. Rating edit was removed
 * server-side (BR-06e); the owner is reversing it, the backend comes later.
 */
export const EDIT_RATING_SAVE_AVAILABLE = false;

/** The Edit Rating view starts from the API's category scores, never from fixtures. */
export function editRatingDraft(r: FarmerRatingView): Record<string, number | null> {
  return Object.fromEntries(r.categories.map((c) => [c.code, c.score]));
}

// ---------------------------------------------------------------------------
// Subscription / Audit
// ---------------------------------------------------------------------------

export function subscriptionRows(s: FarmerSubscriptionView): DetailRow[] {
  return [
    { label: t('farmerDetail.subscription.plan'), value: s.tier === null ? noValue() : t(`farmerDetail.subscription.tier.${s.tier}`) },
    { label: t('farmerDetail.subscription.status'), value: s.status === null ? noValue() : t(`farmerDetail.subscription.state.${s.status}`) },
    { label: t('farmerDetail.subscription.validFrom'), value: dayOrDash(s.periodStart) },
    { label: t('farmerDetail.subscription.validUntil'), value: dayOrDash(s.periodEnd) },
    // No payment-history API.
    { label: t('farmerDetail.subscription.paymentHistory'), value: noValue() },
  ];
}

export function auditRows(f: Pick<FarmerDetailView, 'certification'>): DetailRow[] {
  const c = f.certification;
  const cert: DetailRow =
    c.total === 0
      ? { label: t('farmerDetail.audit.certification'), value: t('farmerDetail.audit.cert.none') }
      : c.expired > 0 || c.verifiedExpired > 0
        ? { label: t('farmerDetail.audit.certification'), value: t('farmerDetail.audit.cert.expired'), tone: 'danger' }
        : c.verifiedCurrent > 0
          ? { label: t('farmerDetail.audit.certification'), value: t('farmerDetail.audit.cert.valid'), tone: 'success' }
          : { label: t('farmerDetail.audit.certification'), value: t('farmerDetail.audit.cert.unverified') };
  return [
    cert,
    { label: t('farmerDetail.audit.expiry'), value: dayOrDash(c.nextQualifyingExpiry) },
    // No audit API in this module.
    { label: t('farmerDetail.audit.latestAudit'), value: noValue() },
    { label: t('farmerDetail.audit.nextAudit'), value: noValue() },
    { label: t('farmerDetail.audit.openActions'), value: noValue() },
  ];
}

// ---------------------------------------------------------------------------
// DESIGN-ONLY action modals
// ---------------------------------------------------------------------------

export type DesignActionKind = 'deactivate' | 'disable' | 'preview' | 'verify' | 'flag' | 'correction';

export interface DesignActionState {
  kind: DesignActionKind | null;
  /** What the modal names in its "Record" row (a land location name, or the farmer). */
  record: string;
  reason: string;
  note: string;
  reasonMissing: boolean;
  /** The not-available notice: the only thing a confirm ever does. */
  notice: boolean;
}

export const DESIGN_ACTION_IDLE: DesignActionState = {
  kind: null,
  record: '',
  reason: '',
  note: '',
  reasonMissing: false,
  notice: false,
};

export type DesignAction =
  | { type: 'open'; kind: DesignActionKind; record: string }
  | { type: 'reason'; value: string }
  | { type: 'note'; value: string }
  | { type: 'confirm' }
  | { type: 'close' };

const REASON_REQUIRED: ReadonlySet<DesignActionKind> = new Set(['deactivate', 'disable', 'flag', 'correction']);

export function designActionNeedsReason(kind: DesignActionKind | null): boolean {
  return kind !== null && REASON_REQUIRED.has(kind);
}

/** DESIGN-ONLY: no endpoint yet, owner decision pending. Confirm never succeeds and never changes data. */
export function designActionReducer(state: DesignActionState, action: DesignAction): DesignActionState {
  switch (action.type) {
    case 'open':
      return { ...DESIGN_ACTION_IDLE, kind: action.kind, record: action.record };
    case 'reason':
      return { ...state, reason: action.value, reasonMissing: false };
    case 'note':
      return { ...state, note: action.value };
    case 'confirm':
      if (designActionNeedsReason(state.kind) && state.reason.trim() === '') {
        return { ...state, reasonMissing: true, notice: false };
      }
      return { ...state, reasonMissing: false, notice: true };
    case 'close':
      return DESIGN_ACTION_IDLE;
  }
}
