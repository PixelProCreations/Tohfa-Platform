/**
 * INTENTIONALLY STATIC (demo data, no API).
 *
 * Sample Produce Listing rows and listing-activity events per farmer id (ids match
 * farmers.static-data.ts). The Produce Listing tab reads these instead of a farmer-scoped admin
 * listing endpoint (which docs/openapi.yaml does not have). Nothing here touches the network.
 *
 * Money and quantity are decimal STRINGS (never floats); the tab formats them with the shared
 * Money helpers. Farmers with no entry (e.g. farmer-004, a pending applicant) show the empty state.
 */

export type StaticListingStatus = 'PENDING_APPROVAL' | 'ACCEPTED' | 'FULFILLED' | 'REJECTED';
export type StaticListingGrade = 'GRADE_1' | 'GRADE_2' | 'GRADE_A' | 'GRADE_B' | 'GRADE_C';

export interface StaticListing {
  /** Display number, e.g. PRL-0028. */
  listingNumber: string;
  cropName: string;
  grade: StaticListingGrade;
  quantityKg: string;
  /** Per-kg price shown as "Counter Price". */
  pricePerKg: string;
  /** ISO date (yyyy-mm-dd). */
  listedOn: string;
  status: StaticListingStatus;
}

export type StaticActivityKind = 'SUBMITTED' | 'UNDER_REVIEW' | 'PENDING' | 'APPROVED' | 'SOLD' | 'REJECTED';

export interface StaticListingActivity {
  kind: StaticActivityKind;
  listingNumber: string;
  cropName: string;
  quantityKg: string;
  /** ISO timestamp with the IST offset, so the rendered time is the same in every timezone. */
  at: string;
}

/** Tinted tiles stand in for produce photos (no asset pipeline). Colours are HSL, not hex. */
const CROP_HUE: Record<string, string> = {
  Tomato: 'hsl(6 76% 52%)',
  Carrot: 'hsl(28 90% 54%)',
  Cabbage: 'hsl(96 40% 68%)',
  Beans: 'hsl(130 42% 30%)',
  Potato: 'hsl(36 48% 58%)',
  Cauliflower: 'hsl(60 18% 88%)',
  Peas: 'hsl(110 50% 48%)',
  Beetroot: 'hsl(340 62% 34%)',
  Garlic: 'hsl(40 22% 84%)',
};

/** A small rounded tile with a crop-tinted circle, as a data-URI SVG (no network, no asset file). */
export function cropThumbnail(crop: string): string {
  const tint = CROP_HUE[crop] ?? 'hsl(40 20% 70%)';
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">' +
    `<rect width="48" height="48" rx="10" fill="${tint}" fill-opacity="0.22"/>` +
    `<circle cx="24" cy="26" r="12" fill="${tint}"/>` +
    '<path d="M24 14c0-4 3-6 6-6-1 4-3 6-6 6z" fill="hsl(120 40% 36%)"/>' +
    '</svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

const L = (
  listingNumber: string,
  cropName: string,
  grade: StaticListingGrade,
  quantityKg: string,
  pricePerKg: string,
  listedOn: string,
  status: StaticListingStatus,
): StaticListing => ({ listingNumber, cropName, grade, quantityKg, pricePerKg, listedOn, status });

/** Rows are newest first. */
export const STATIC_FARMER_LISTINGS: Record<string, readonly StaticListing[]> = {
  'farmer-001': [
    L('PRL-0028', 'Tomato', 'GRADE_1', '80', '34.00', '2026-10-11', 'PENDING_APPROVAL'),
    L('PRL-0025', 'Carrot', 'GRADE_A', '115', '28.00', '2026-10-05', 'ACCEPTED'),
    L('PRL-0021', 'Cabbage', 'GRADE_A', '150', '22.00', '2026-09-07', 'FULFILLED'),
    L('PRL-0018', 'Tomato', 'GRADE_1', '95', '30.00', '2026-08-22', 'FULFILLED'),
    L('PRL-0012', 'Beans', 'GRADE_C', '60', '18.00', '2026-08-06', 'REJECTED'),
  ],
  'farmer-002': [
    L('PRL-0029', 'Potato', 'GRADE_A', '220', '26.50', '2026-10-09', 'ACCEPTED'),
    L('PRL-0024', 'Beetroot', 'GRADE_B', '70', '24.00', '2026-09-28', 'PENDING_APPROVAL'),
    L('PRL-0019', 'Potato', 'GRADE_B', '180', '23.00', '2026-09-02', 'FULFILLED'),
    L('PRL-0013', 'Garlic', 'GRADE_1', '40', '120.00', '2026-08-10', 'FULFILLED'),
  ],
  'farmer-003': [
    L('PRL-0027', 'Cabbage', 'GRADE_A', '260', '21.00', '2026-10-08', 'PENDING_APPROVAL'),
    L('PRL-0023', 'Cauliflower', 'GRADE_A', '90', '38.50', '2026-09-25', 'ACCEPTED'),
    L('PRL-0020', 'Peas', 'GRADE_B', '55', '62.00', '2026-09-04', 'REJECTED'),
    L('PRL-0016', 'Cabbage', 'GRADE_B', '200', '19.00', '2026-08-18', 'FULFILLED'),
    L('PRL-0011', 'Carrot', 'GRADE_A', '130', '27.00', '2026-08-01', 'FULFILLED'),
    L('PRL-0007', 'Beans', 'GRADE_B', '48', '44.00', '2026-07-12', 'ACCEPTED'),
  ],
  'farmer-005': [
    L('PRL-0026', 'Potato', 'GRADE_1', '300', '25.00', '2026-10-06', 'ACCEPTED'),
    L('PRL-0017', 'Carrot', 'GRADE_B', '85', '24.50', '2026-08-20', 'FULFILLED'),
  ],
  'farmer-006': [
    L('PRL-0014', 'Garlic', 'GRADE_2', '35', '95.00', '2026-08-08', 'REJECTED'),
    L('PRL-0009', 'Garlic', 'GRADE_1', '50', '118.00', '2026-07-20', 'FULFILLED'),
  ],
  'farmer-007': [
    L('PRL-0030', 'Beans', 'GRADE_A', '65', '48.00', '2026-10-12', 'PENDING_APPROVAL'),
    L('PRL-0022', 'Peas', 'GRADE_A', '45', '66.00', '2026-09-15', 'ACCEPTED'),
    L('PRL-0015', 'Tomato', 'GRADE_2', '110', '29.00', '2026-08-14', 'FULFILLED'),
  ],
  'farmer-009': [
    L('PRL-0031', 'Cauliflower', 'GRADE_B', '75', '35.00', '2026-10-13', 'PENDING_APPROVAL'),
    L('PRL-0010', 'Cabbage', 'GRADE_A', '140', '20.50', '2026-07-30', 'ACCEPTED'),
  ],
  'farmer-011': [
    L('PRL-0032', 'Beetroot', 'GRADE_A', '60', '27.00', '2026-10-14', 'ACCEPTED'),
    L('PRL-0008', 'Carrot', 'GRADE_1', '100', '29.50', '2026-07-15', 'FULFILLED'),
    L('PRL-0006', 'Peas', 'GRADE_B', '30', '58.00', '2026-07-02', 'REJECTED'),
  ],
  'farmer-012': [L('PRL-0005', 'Potato', 'GRADE_C', '90', '15.00', '2026-06-25', 'REJECTED')],
};

const ev = (
  kind: StaticActivityKind,
  l: StaticListing,
  at: string,
): StaticListingActivity => ({ kind, listingNumber: l.listingNumber, cropName: l.cropName, quantityKg: l.quantityKg, at });

/** farmer-001's timeline is hand-authored to match the approved design exactly. */
const FARMER_001_ACTIVITY: readonly StaticListingActivity[] = (() => {
  const rows = STATIC_FARMER_LISTINGS['farmer-001']!;
  const [tomato, carrot, cabbage, , beans] = rows as [StaticListing, StaticListing, StaticListing, StaticListing, StaticListing];
  return [
    ev('PENDING', tomato, '2026-10-11T10:32:00+05:30'),
    ev('UNDER_REVIEW', tomato, '2026-10-11T10:30:00+05:30'),
    ev('SUBMITTED', tomato, '2026-10-11T10:24:00+05:30'),
    ev('APPROVED', carrot, '2026-10-05T15:20:00+05:30'),
    ev('SOLD', cabbage, '2026-09-07T11:10:00+05:30'),
    ev('REJECTED', beans, '2026-08-06T16:18:00+05:30'),
  ];
})();

/** Other farmers: one event per row from its status (pending rows also show the review steps). */
function deriveActivity(rows: readonly StaticListing[]): StaticListingActivity[] {
  const out: StaticListingActivity[] = [];
  for (const l of rows) {
    const day = `${l.listedOn}T`;
    if (l.status === 'PENDING_APPROVAL') {
      out.push(ev('PENDING', l, `${day}10:32:00+05:30`), ev('UNDER_REVIEW', l, `${day}10:30:00+05:30`), ev('SUBMITTED', l, `${day}10:24:00+05:30`));
    } else if (l.status === 'ACCEPTED') {
      out.push(ev('APPROVED', l, `${day}15:20:00+05:30`));
    } else if (l.status === 'FULFILLED') {
      out.push(ev('SOLD', l, `${day}11:10:00+05:30`));
    } else {
      out.push(ev('REJECTED', l, `${day}16:18:00+05:30`));
    }
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export const STATIC_FARMER_LISTING_ACTIVITY: Record<string, readonly StaticListingActivity[]> = {
  ...Object.fromEntries(Object.entries(STATIC_FARMER_LISTINGS).map(([id, rows]) => [id, deriveActivity(rows)])),
  'farmer-001': FARMER_001_ACTIVITY,
};
