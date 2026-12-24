import { isUploadedFileUrl } from '../step4Documents/types';
import type {
  DocumentItemData,
  FarmLocationData,
  RegistrationDraft,
} from '../../../storage/registrationDraft';

/** Plain-data model of the review screen. No React, so it runs under plain-Node vitest. */

export type Translate = (key: string, params?: Record<string, string | number>) => string;

export interface ReviewRow {
  label: string;
  value: string;
  /** Secondary line under the value (e.g. a document's sub-type). */
  caption?: string;
  /** Rendered in the brand colour: a positive confirmation such as "uploaded". */
  highlight?: boolean;
  /** Long, unbreakable values (file names) are truncated to one line instead of wrapping. */
  singleLine?: boolean;
}

export interface ReviewSection {
  /** Stable key: 'personal' | 'farm' | 'location' | 'documents'. */
  key: string;
  title: string;
  /** Registration step the Edit link jumps back to. */
  step: number;
  rows: ReviewRow[];
}

const K = 'farmer.registration.step5.';

/**
 * Float hygiene, NOT a business tolerance. Parcel acreages are decimals that get summed, so
 * 1.1 + 1.4 lands on 2.5000000000000004 and would report a phantom difference against a stated
 * 2.5. There is no "acceptable variance" in acreage: any real gap between the farmer's stated
 * holding and the land they have marked is shown exactly as it is, and never blocks submission.
 */
const AREA_COMPARISON_EPSILON_ACRES = 0.01;

/**
 * A fileUrl only counts as uploaded when it is a real URL. Empty strings and the legacy
 * placeholder are NOT uploads, for every document type alike.
 */
// One definition shared with step 4, so the review screen and the upload rows always agree on
// what counts as an uploaded document.
export { isUploadedFileUrl };

/** "+91 98765 43210" for a 10-digit Indian mobile (with or without 91 / +91); otherwise as typed. */
export function formatMobile(raw: string): string {
  const digits = raw.replace(/\D+/g, '');
  const local =
    digits.length === 12 && digits.startsWith('91')
      ? digits.slice(2)
      : digits.length === 10
        ? digits
        : null;
  return local ? `+91 ${local.slice(0, 5)} ${local.slice(5)}` : raw.trim();
}

/**
 * Acreage is summed across parcels here, so a raw `${n} acres` would happily render
 * `2.5000000000000004 acres`. Round for display only -- nothing is stored back from this screen.
 */
export function formatAcres(areaAcres: number, t: Translate): string {
  return t(`${K}acresValue`, { acres: Number(areaAcres.toFixed(2)) });
}

/**
 * Zero is a real answer -- a farmer in their first season has zero completed years -- so presence
 * is tested against `undefined`, not falsiness. `!experienceYears` would print "Not provided" over
 * a deliberate 0, which is the same confusion that let this field go uncollected entirely.
 */
function formatYears(experienceYears: number | undefined, t: Translate): string {
  if (experienceYears === undefined || Number.isNaN(experienceYears)) return t(`${K}notProvided`);
  return experienceYears === 1 ? t(`${K}yearOne`) : t(`${K}yearsValue`, { years: experienceYears });
}

function formatGps(location: FarmLocationData, t: Translate): string {
  if (location.latitude === undefined || location.longitude === undefined) {
    return t(`${K}notProvided`);
  }
  return `${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)}`;
}

function formatFmb(location: FarmLocationData, t: Translate): string {
  const ring = location.fmbPolygon?.coordinates?.[0];
  if (!ring || ring.length === 0) return t(`${K}notProvided`);
  // Only the map-derived area belongs on this row. Falling back to the farmer-stated `areaAcres`
  // (shown on its own row above) would present a typed-in number as if the boundary measured it.
  const { calculatedAreaAcres } = location;
  return calculatedAreaAcres === undefined
    ? t(`${K}fmbPoints`, { count: ring.length })
    : t(`${K}fmbPointsArea`, { count: ring.length, acres: calculatedAreaAcres.toFixed(2) });
}

/**
 * How a parcel came to have a position. Drawing the boundary and typing coordinates are NOT
 * equal evidence: a drawn parcel carries an FMB polygon and an area measured off that polygon,
 * while a manually positioned one is a single pinned point whose only area figure is the acreage
 * the farmer stated. FARM_VERIFICATION turns on exactly that difference, so the farmer is shown
 * it here, before certifying, in the same words the reviewer will see.
 */
type ParcelPositioning = 'drawn' | 'manual' | 'none';

/**
 * The boundary decides, and `gpsCaptured` is only consulted for parcels that have none.
 *
 * `gpsCaptured` is the flag the API carries for this -- `docs/openapi.yaml` defines it as "false
 * when the farmer fell back to manual lat/lng entry" -- but it is a flag *about* the data, and
 * this screen's job is to describe the payload that is about to be submitted. If a parcel holds a
 * polygon, that polygon is what reaches the reviewer, so reading such a parcel as "manual" because
 * a stale `gpsCaptured: false` survived a re-draw would understate evidence the application
 * actually contains. Hence: a boundary present means drawn, a flip back from manual to drawn needs
 * no flag to be believed, and the two only ever disagree if Step 3 leaves them inconsistent.
 *
 * With no boundary there is nothing to measure, and coordinates can only have been typed in --
 * `gpsCaptured` is then the corroborating reading rather than the discriminator, since nothing
 * else in this flow produces a coordinate pair without a polygon.
 */
function positioningOf(location: FarmLocationData): ParcelPositioning {
  const ring = location.fmbPolygon?.coordinates?.[0];
  if (ring && ring.length > 0) return 'drawn';
  if (location.latitude !== undefined && location.longitude !== undefined) return 'manual';
  return 'none';
}

function positioningLabel(p: ParcelPositioning, t: Translate): string {
  if (p === 'drawn') return t(`${K}positionDrawn`);
  if (p === 'manual') return t(`${K}positionManual`);
  return t(`${K}notProvided`);
}

function genderLabel(gender: string | undefined, t: Translate): string {
  const g = gender?.trim();
  if (!g) return t(`${K}notProvided`);
  switch (g.toUpperCase()) {
    case 'MALE':
      return t('farmer.registration.step1.genderMale');
    case 'FEMALE':
      return t('farmer.registration.step1.genderFemale');
    case 'OTHER':
      return t('farmer.registration.step1.genderOther');
    case 'UNDISCLOSED':
      return t(`${K}genderUndisclosed`);
    default:
      return g;
  }
}

/**
 * Always masked, last four digits only (BR-33b). Step 1 keeps the full `aadhaarNumber` in the
 * local draft until submission, so the no-`aadhaarLast4` branch derives the last four from it
 * rather than printing all twelve digits on a screen the farmer may hold up to a field officer.
 * Even a stored `aadhaarLast4` is cut to 4 digits defensively.
 */
function maskedAadhaar(step1: RegistrationDraft['step1'], t: Translate): string {
  const source = step1?.aadhaarLast4?.trim() || step1?.aadhaarNumber || '';
  const last4 = source.replace(/\D+/g, '').slice(-4);
  return last4 ? t(`${K}aadhaarMasked`, { last4 }) : t(`${K}notProvided`);
}

function personalSection(draft: RegistrationDraft, t: Translate): ReviewSection {
  const s1 = draft.step1;
  const np = t(`${K}notProvided`);
  const text = (v: string | undefined) => v?.trim() || np;
  const addressParts = [s1?.addressLine1, s1?.addressLine2]
    .map((p) => p?.trim())
    .filter((p): p is string => !!p);
  // Older drafts only carry the single free-text `address`.
  const address = addressParts.length > 0 ? addressParts.join(', ') : text(s1?.address);

  // Identity rows never fall back to demo values: a farmer who skipped a field must not tick
  // "I confirm all information is accurate" over a stranger's name or a made-up Aadhaar number.
  // (The zone is stored as an id only; its display name is not in the draft, so it is not shown.)
  return {
    key: 'personal',
    title: t(`${K}sectionPersonal`),
    step: 1,
    rows: [
      { label: t(`${K}nameLabel`), value: text(s1?.fullName) },
      { label: t(`${K}mobileLabel`), value: s1?.mobile?.trim() ? formatMobile(s1.mobile) : np },
      { label: t(`${K}aadhaarLabel`), value: maskedAadhaar(s1, t) },
      { label: t(`${K}dobLabel`), value: text(s1?.dob) },
      { label: t(`${K}genderLabel`), value: genderLabel(s1?.gender, t) },
      { label: t(`${K}addressLabel`), value: address },
      { label: t(`${K}villageOnlyLabel`), value: text(s1?.village) },
      { label: t(`${K}talukLabel`), value: text(s1?.taluk) },
      { label: t(`${K}districtLabel`), value: text(s1?.district) },
      { label: t(`${K}pincodeLabel`), value: text(s1?.pincode) },
    ],
  };
}

/**
 * One FARM card, because a farmer runs one farming operation. It leads with that operation's own
 * name -- `step2.farmName` -- which is NOT a parcel name: the LOCATION cards carry each parcel's
 * `label`. Each of the farmer's two stated figures is shown next to its ground counterpart on
 * purpose: "Total area (stated)" and "Number of farms (stated)" are the farmer's OWN numbers from
 * Step 2, typically read off their land records (patta/chitta), while "Area marked" (sum of the
 * Step 3 parcels' acreage) and "Locations marked" come from the ground. Paper and ground are
 * allowed to disagree -- that gap is the signal FARM_VERIFICATION exists to catch (land not yet
 * marked, stale records, or an inflated claim). Each difference is surfaced so the farmer sees it
 * before certifying -- but it is informational only: never reconciled, never an error, and never
 * a block on submission. See `Step2FarmData`'s docblock.
 */
function farmSection(draft: RegistrationDraft, t: Translate): ReviewSection {
  const np = t(`${K}notProvided`);
  const locations = draft.step3?.locations ?? [];
  const markedAreaAcres = locations.reduce(
    (sum: number, location: FarmLocationData) => sum + (location.areaAcres || 0),
    0,
  );
  const statedAreaAcres = draft.step2?.totalAreaAcres;
  const hasStatedArea = statedAreaAcres !== undefined && statedAreaAcres > 0;
  const statedFarmCount = draft.step2?.numberOfFarms;
  const hasStatedFarmCount = statedFarmCount !== undefined && statedFarmCount > 0;

  const rows: ReviewRow[] = [
    { label: t(`${K}farmNameLabel`), value: draft.step2?.farmName?.trim() || np },
    { label: t(`${K}farmTypeLabel`), value: draft.step2?.typeOfFarming?.trim() || np },
    { label: t(`${K}experienceLabel`), value: formatYears(draft.step2?.experienceYears, t) },
  ];

  const water = draft.step2?.waterSource?.trim();
  if (water) rows.push({ label: t(`${K}waterSourceLabel`), value: water });
  const crops = (draft.step2?.primaryCrops ?? []).map((c) => c.trim()).filter(Boolean);
  if (crops.length > 0) rows.push({ label: t(`${K}primaryCropsLabel`), value: crops.join(', ') });

  rows.push(
    {
      label: t(`${K}totalAreaStated`),
      value: hasStatedArea ? formatAcres(statedAreaAcres, t) : np,
    },
    {
      label: t(`${K}farmCountStated`),
      value: hasStatedFarmCount ? String(statedFarmCount) : np,
    },
    {
      label: t(`${K}areaMarked`),
      value: markedAreaAcres > 0 ? formatAcres(markedAreaAcres, t) : np,
    },
    {
      label: t(`${K}locationsMarked`),
      value: locations.length > 0 ? String(locations.length) : np,
    },
  );

  // Both difference rows appear only once there is something to compare: with no parcels marked
  // yet, the rows above already say so, and a difference equal to the whole claim would read as a
  // fault rather than as work still to do. Direction is readable from the pair of rows each one
  // follows, so these stay bare magnitudes and keep the neutral value colour.
  if (hasStatedArea && markedAreaAcres > 0) {
    const areaDifference = Math.abs(statedAreaAcres - markedAreaAcres);
    if (areaDifference > AREA_COMPARISON_EPSILON_ACRES) {
      rows.push({ label: t(`${K}areaDifference`), value: formatAcres(areaDifference, t) });
    }
  }

  // No epsilon here, and deliberately none: parcel counts are integers, so there is no
  // floating-point noise to absorb and "off by one plot" is a real difference, not rounding.
  if (hasStatedFarmCount && locations.length > 0 && statedFarmCount !== locations.length) {
    rows.push({
      label: t(`${K}farmCountDifference`),
      value: String(Math.abs(statedFarmCount - locations.length)),
    });
  }

  return { key: 'farm', title: t(`${K}sectionFarm`), step: 2, rows };
}

/**
 * One card per land location. Each parcel carries its own boundary, so this is a plain walk of
 * the list. Parcels in one application may be positioned differently from each other, so rows
 * are built per parcel and the "FMB marked" row is emitted only where a boundary exists:
 * rendering it blank or as '0 pts' on a manually positioned parcel would read as a failed survey
 * rather than the deliberate fallback it is.
 */
function locationSections(draft: RegistrationDraft, t: Translate): ReviewSection[] {
  const np = t(`${K}notProvided`);
  const locations = draft.step3?.locations ?? [];

  // Nothing located yet (farmer jumped here from an interrupted draft): keep one empty card so
  // the Edit link back to step 3 stays reachable.
  if (locations.length === 0) {
    return [
      {
        key: 'location',
        title: t(`${K}sectionLocation`),
        step: 3,
        rows: [
          { label: t(`${K}locationName`), value: np },
          { label: t(`${K}areaLabel`), value: np },
          { label: t(`${K}positioningLabel`), value: np },
          { label: t(`${K}coordinatesLabel`), value: np },
        ],
      },
    ];
  }

  return locations.map((location: FarmLocationData, index: number) => {
    const positioning = positioningOf(location);
    const rows: ReviewRow[] = [
      { label: t(`${K}locationName`), value: location.label?.trim() || np },
      {
        label: t(`${K}areaLabel`),
        value: location.areaAcres > 0 ? formatAcres(location.areaAcres, t) : np,
      },
      { label: t(`${K}positioningLabel`), value: positioningLabel(positioning, t) },
      { label: t(`${K}coordinatesLabel`), value: formatGps(location, t) },
    ];
    // Only a drawn parcel has a polygon and an area measured from it. A manual one has neither,
    // and inventing either figure is the whole thing this screen must not do.
    if (positioning === 'drawn') {
      rows.push({ label: t(`${K}fmbLabel`), value: formatFmb(location, t) });
    }
    return {
      key: 'location',
      title:
        locations.length > 1
          ? t(`${K}sectionLocationN`, { n: index + 1 })
          : t(`${K}sectionLocation`),
      step: 3,
      rows,
    };
  });
}

function documentRow(
  label: string,
  doc: DocumentItemData | undefined,
  t: Translate,
): ReviewRow {
  if (!doc) return { label, value: t(`${K}notUploaded`) };
  const caption = doc.docSubType?.trim();
  return {
    label,
    value: doc.fileName?.trim() || t(`${K}uploaded`),
    ...(caption ? { caption } : {}),
    highlight: true,
    singleLine: true,
  };
}

function documentsSection(draft: RegistrationDraft, t: Translate): ReviewSection {
  const docs = (draft.step4?.documents ?? []).filter((d) => isUploadedFileUrl(d.fileUrl));
  const pick = (docType: DocumentItemData['docType']) => docs.find((d) => d.docType === docType);
  return {
    key: 'documents',
    title: t(`${K}sectionDocuments`),
    step: 4,
    rows: [
      documentRow(t(`${K}docIdProof`), pick('ID_PROOF'), t),
      documentRow(t(`${K}docFarm`), pick('FARM_DOC'), t),
      documentRow(t(`${K}docCertification`), pick('CERTIFICATE'), t),
    ],
  };
}

export function buildReviewSections(draft: RegistrationDraft, t: Translate): ReviewSection[] {
  return [
    personalSection(draft, t),
    farmSection(draft, t),
    ...locationSections(draft, t),
    documentsSection(draft, t),
  ];
}
