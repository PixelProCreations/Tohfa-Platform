/**
 * STATIC DEMO DATA for the Farmers Management module (no API).
 *
 * Per product request the Farmers Management screens run on hard-coded sample data instead of the
 * /v1/admin/farmers, /v1/admin/zones, /v1/admin/audit-log and /v1/admin/payouts endpoints.
 * FarmersService and FarmerKycService read from (and, for mutations, update an in-memory copy of)
 * the records below. Nothing persists across a page reload and no network call is made.
 *
 * To restore the real API, revert farmers.service.ts and farmer-kyc-tab.service.ts and delete
 * this file.
 *
 * The Soil tab's sample soil tests/scores/recommendations (read-only) are in the Soil section below.
 *
 * Every record satisfies the exported types in farmers.service.ts / farmer-kyc-tab.service.ts.
 */
import type {
  AdminFarmerPayoutDestination,
  PayoutSummary,
} from './farmer-kyc-tab.service';
import type {
  AdminFarmerAccountStatus,
  AdminFarmerCertificationBadgeStatus,
  AdminFarmerCertificationSummary,
  AdminFarmerDetail,
  AdminFarmerDocument,
  AdminFarmerFarmingMethod,
  AdminFarmerKycStatus,
  AdminFarmerLandLocation,
  AdminFarmerZone,
  AdminZoneListItem,
  AuditLogEntry,
} from './farmers.service';

/**
 * Harmless inline placeholders used as document `readUrl`s, so no storage URL is ever fetched.
 * Note: the KYC document dialog only embeds http(s) URLs (isEmbeddableUrl), so it shows its
 * "cannot preview" state for these; the edit screen's avatar <img> renders the photo placeholder.
 */
const PLACEHOLDER_SVG =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">' +
      // No hex colours (root CLAUDE.md §2.7): default black at low opacity reads as a neutral grey.
      '<rect width="320" height="200" fill-opacity="0.06"/>' +
      '<text x="160" y="105" font-family="sans-serif" font-size="16" text-anchor="middle" fill-opacity="0.55">Sample document</text>' +
      '</svg>',
  );
const PLACEHOLDER_PHOTO =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">' +
      '<rect width="96" height="96" fill-opacity="0.08"/>' +
      '<circle cx="48" cy="38" r="18" fill-opacity="0.3"/>' +
      '<rect x="20" y="62" width="56" height="26" rx="13" fill-opacity="0.3"/>' +
      '</svg>',
  );

/* ------------------------------------------------------------------------------------------------
 * Zones
 * ---------------------------------------------------------------------------------------------- */

export const STATIC_ZONES: AdminZoneListItem[] = [
  {
    id: 'zone-ooty',
    code: 'NLG-OTY',
    shortCode: 'OTY',
    name: 'Ooty',
    warehouseId: 'wh-ooty',
    warehouseName: 'Ooty Central Warehouse',
    description: 'Udhagamandalam and surrounding villages.',
    taluks: ['Udhagamandalam'],
    isActive: true,
    createdAt: '2025-01-10T04:30:00.000Z',
  },
  {
    id: 'zone-coonoor',
    code: 'NLG-CNR',
    shortCode: 'CNR',
    name: 'Coonoor',
    warehouseId: 'wh-coonoor',
    warehouseName: 'Coonoor Collection Centre',
    description: 'Coonoor taluk, including Ketti and Aruvankadu.',
    taluks: ['Coonoor'],
    isActive: true,
    createdAt: '2025-01-10T04:30:00.000Z',
  },
  {
    id: 'zone-kotagiri',
    code: 'NLG-KTG',
    shortCode: 'KTG',
    name: 'Kotagiri',
    warehouseId: 'wh-kotagiri',
    warehouseName: 'Kotagiri Collection Centre',
    description: 'Kotagiri taluk and the eastern slopes.',
    taluks: ['Kotagiri'],
    isActive: true,
    createdAt: '2025-01-12T04:30:00.000Z',
  },
  {
    id: 'zone-gudalur',
    code: 'NLG-GDL',
    shortCode: 'GDL',
    name: 'Gudalur',
    warehouseId: null,
    warehouseName: null,
    description: 'Gudalur and Pandalur taluks.',
    taluks: ['Gudalur', 'Pandalur'],
    isActive: true,
    createdAt: '2025-02-01T04:30:00.000Z',
  },
];

export function zoneRef(zoneId: string): AdminFarmerZone | null {
  const z = STATIC_ZONES.find((zone) => zone.id === zoneId);
  return z ? { id: z.id, code: z.code, name: z.name } : null;
}

/* ------------------------------------------------------------------------------------------------
 * Farmers
 * ---------------------------------------------------------------------------------------------- */

interface FarmerSeed {
  n: number;
  tohfaFarmerId: string;
  fullName: string;
  mobile: string;
  email: string | null;
  zoneId: string;
  farmingMethod: AdminFarmerFarmingMethod;
  certificationStatus: AdminFarmerCertificationBadgeStatus;
  accountStatus: AdminFarmerAccountStatus;
  kycStatus: AdminFarmerKycStatus;
  village: string;
  taluk: string;
  pincode: string;
  gender: AdminFarmerDetail['gender'];
  dob: string | null;
  experience: number | null;
  aadhaarLast4: string | null;
  rating: number | null;
  crop: string;
  acres: number;
  soil: string;
  irrigation: string;
  isMarketBlocked?: boolean;
  marketBlockReason?: string | null;
  certificationsExpired?: number;
  createdAt: string;
}

const SEEDS: FarmerSeed[] = [
  { n: 1, tohfaFarmerId: 'FMR-00124', fullName: 'Ramesh Kumar', mobile: '+919876543210', email: 'ramesh.kumar@example.in', zoneId: 'zone-coonoor', farmingMethod: 'Natural', certificationStatus: 'Expired', accountStatus: 'ACTIVE', kycStatus: 'VERIFIED', village: 'Ketti', taluk: 'Coonoor', pincode: '643215', gender: 'MALE', dob: '1978-04-12', experience: 22, aadhaarLast4: '4821', rating: 90, crop: 'Tomato', acres: 3.5, soil: 'Loamy', irrigation: 'Sprinkler', certificationsExpired: 1, createdAt: '2025-12-12T08:00:00.000Z' },
  { n: 2, tohfaFarmerId: 'FMR-00142', fullName: 'Lakshmi Devi', mobile: '+919765432198', email: null, zoneId: 'zone-ooty', farmingMethod: 'Organic', certificationStatus: 'Valid', accountStatus: 'ACTIVE', kycStatus: 'VERIFIED', village: 'Kallakorai', taluk: 'Udhagamandalam', pincode: '643002', gender: 'FEMALE', dob: '1985-09-30', experience: 14, aadhaarLast4: '7735', rating: 96, crop: 'Potato', acres: 2.0, soil: 'Loamy', irrigation: 'Drip', createdAt: '2025-12-11T08:00:00.000Z' },
  { n: 3, tohfaFarmerId: 'FMR-00156', fullName: 'Selvam Raj', mobile: '+919854321087', email: 'selvam.r@example.in', zoneId: 'zone-kotagiri', farmingMethod: 'Biodynamic', certificationStatus: 'Valid', accountStatus: 'PENDING', kycStatus: 'PENDING', village: 'Kil Kotagiri', taluk: 'Kotagiri', pincode: '643216', gender: 'MALE', dob: '1982-06-15', experience: 11, aadhaarLast4: '3318', rating: null, crop: 'Cabbage', acres: 2.5, soil: 'Loamy', irrigation: 'Rain-fed', createdAt: '2025-12-10T08:00:00.000Z' },
  { n: 4, tohfaFarmerId: 'FMR-00098', fullName: 'Murugan Devi', mobile: '+919543210976', email: null, zoneId: 'zone-gudalur', farmingMethod: 'Organic', certificationStatus: 'Valid', accountStatus: 'DISABLED', kycStatus: 'VERIFIED', village: 'Devala', taluk: 'Gudalur', pincode: '643270', gender: 'FEMALE', dob: '1976-02-14', experience: 19, aadhaarLast4: '9902', rating: 84, crop: 'Pepper', acres: 4.0, soil: 'Forest loam', irrigation: 'Drip', createdAt: '2025-12-09T08:00:00.000Z' },
  { n: 5, tohfaFarmerId: 'FMR-00171', fullName: 'Priya Nair', mobile: '+919432155667', email: 'priya.nair@example.in', zoneId: 'zone-ooty', farmingMethod: 'Natural', certificationStatus: 'Valid', accountStatus: 'ACTIVE', kycStatus: 'VERIFIED', village: 'Lovedale', taluk: 'Udhagamandalam', pincode: '643003', gender: 'FEMALE', dob: '1989-11-22', experience: 10, aadhaarLast4: '6604', rating: 92, crop: 'Carrot', acres: 3.2, soil: 'Loamy', irrigation: 'Sprinkler', createdAt: '2025-12-08T08:00:00.000Z' },
  { n: 6, tohfaFarmerId: 'FMR-00183', fullName: 'Karthik Subramani', mobile: '+919321066778', email: 'karthik.s@example.in', zoneId: 'zone-coonoor', farmingMethod: 'Biodynamic', certificationStatus: 'Expiring Soon', accountStatus: 'ACTIVE', kycStatus: 'VERIFIED', village: 'Bandishola', taluk: 'Coonoor', pincode: '643219', gender: 'MALE', dob: '1981-01-18', experience: 18, aadhaarLast4: '1190', rating: 82, crop: 'Tea', acres: 5.5, soil: 'Clay loam', irrigation: 'Rain-fed', createdAt: '2025-12-07T08:00:00.000Z' },
  { n: 7, tohfaFarmerId: 'FMR-00204', fullName: 'Anitha Murthy', mobile: '+919210977889', email: null, zoneId: 'zone-gudalur', farmingMethod: 'Organic', certificationStatus: 'Valid', accountStatus: 'ACTIVE', kycStatus: 'VERIFIED', village: 'Pandalur', taluk: 'Pandalur', pincode: '643233', gender: 'FEMALE', dob: '1987-07-09', experience: 13, aadhaarLast4: '2257', rating: 94, crop: 'Ginger', acres: 3.0, soil: 'Sandy loam', irrigation: 'Drip', createdAt: '2025-12-06T08:00:00.000Z' },
  { n: 8, tohfaFarmerId: 'FMR-00215', fullName: 'Arjun Bhojan', mobile: '+919626077807', email: 'arjun.bhojan@example.in', zoneId: 'zone-gudalur', farmingMethod: 'Natural', certificationStatus: 'Valid', accountStatus: 'ACTIVE', kycStatus: 'VERIFIED', village: 'Devala', taluk: 'Gudalur', pincode: '643270', gender: 'MALE', dob: '1988-07-09', experience: 10, aadhaarLast4: '4412', rating: 86, crop: 'Pepper', acres: 5.0, soil: 'Forest loam', irrigation: 'Rain-fed', createdAt: '2025-12-05T08:00:00.000Z' },
  { n: 9, tohfaFarmerId: 'FMR-00229', fullName: 'Mohan Linga', mobile: '+919443099009', email: 'mohan.linga@example.in', zoneId: 'zone-ooty', farmingMethod: 'Organic', certificationStatus: 'Expiring Soon', accountStatus: 'ACTIVE', kycStatus: 'VERIFIED', village: 'Thalaikundha', taluk: 'Udhagamandalam', pincode: '643005', gender: 'MALE', dob: '1976-03-27', experience: 25, aadhaarLast4: '5540', rating: 80, crop: 'Broccoli', acres: 2.75, soil: 'Loamy', irrigation: 'Sprinkler', createdAt: '2025-12-04T08:00:00.000Z' },
  { n: 10, tohfaFarmerId: 'FMR-00238', fullName: 'Devi Kunnan', mobile: '+919791010110', email: null, zoneId: 'zone-coonoor', farmingMethod: 'Natural', certificationStatus: 'Valid', accountStatus: 'DISABLED', kycStatus: 'VERIFIED', village: 'Aruvankadu', taluk: 'Coonoor', pincode: '643202', gender: 'FEMALE', dob: '1983-08-16', experience: 12, aadhaarLast4: '8813', rating: 78, crop: 'Cauliflower', acres: 2.25, soil: 'Clay loam', irrigation: 'Sprinkler', createdAt: '2025-12-03T08:00:00.000Z' },
  { n: 11, tohfaFarmerId: 'FMR-00246', fullName: 'Vignesh Thimmaiah', mobile: '+919360011211', email: 'vignesh.t@example.in', zoneId: 'zone-kotagiri', farmingMethod: 'Biodynamic', certificationStatus: 'Valid', accountStatus: 'ACTIVE', kycStatus: 'VERIFIED', village: 'Kattabettu', taluk: 'Kotagiri', pincode: '643214', gender: 'MALE', dob: '1991-05-03', experience: 8, aadhaarLast4: '3046', rating: 96, crop: 'Strawberry', acres: 1.25, soil: 'Sandy loam', irrigation: 'Drip', createdAt: '2025-12-02T08:00:00.000Z' },
  { n: 12, tohfaFarmerId: 'FMR-00251', fullName: 'Kamala Madhan', mobile: '+919159012312', email: null, zoneId: 'zone-ooty', farmingMethod: 'Organic', certificationStatus: 'Expired', accountStatus: 'ACTIVE', kycStatus: 'REJECTED', village: 'Nanjanad', taluk: 'Udhagamandalam', pincode: '643004', gender: 'FEMALE', dob: '1979-10-21', experience: 20, aadhaarLast4: '6671', rating: 88, crop: 'Leeks', acres: 3.0, soil: 'Loamy', irrigation: 'Sprinkler', certificationsExpired: 1, createdAt: '2025-12-01T08:00:00.000Z' },
];

function tierOf(rating: number | null): { code: string; label: string } | null {
  if (rating === null) return null;
  if (rating >= 85) return { code: 'GOLD', label: 'Gold' };
  if (rating >= 70) return { code: 'SILVER', label: 'Silver' };
  return { code: 'BRONZE', label: 'Bronze' };
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

function certificationSummary(seed: FarmerSeed): AdminFarmerCertificationSummary {
  const expired = seed.certificationsExpired ?? 0;
  const isApproved = seed.accountStatus !== 'PENDING';
  const verifiedCurrent = isApproved && seed.kycStatus === 'VERIFIED' ? 1 : 0;
  const unverified = isApproved ? 0 : 1;
  const rejected = seed.kycStatus === 'REJECTED' ? 1 : 0;
  return {
    total: verifiedCurrent + expired + unverified + rejected,
    verified: verifiedCurrent + expired,
    verifiedCurrent,
    verifiedExpired: expired,
    unverified,
    rejected,
    expired,
    qualifying: verifiedCurrent,
    nextQualifyingExpiry: verifiedCurrent > 0 ? `2027-0${(seed.n % 9) + 1}-15` : null,
  };
}

function landLocations(seed: FarmerSeed): AdminFarmerLandLocation[] {
  if (seed.accountStatus === 'PENDING') return [];
  const primary: AdminFarmerLandLocation = {
    id: `land-${pad(seed.n, 3)}-1`,
    name: `${seed.village} main field`,
    surveyNumber: `${100 + seed.n * 7}/${(seed.n % 4) + 1}`,
    areaAcres: seed.acres,
    address: `Near ${seed.village} panchayat office`,
    village: seed.village,
    taluk: seed.taluk,
    district: 'The Nilgiris',
    centroid: { lat: 11.4 + seed.n * 0.01, lng: 76.7 + seed.n * 0.01 },
    hasBoundary: seed.n % 3 !== 0,
    isPrimary: true,
    createdAt: seed.createdAt,
    plots: [
      {
        id: `plot-${pad(seed.n, 3)}-1a`,
        name: `${seed.crop} terrace`,
        areaAcres: Math.round(seed.acres * 60) / 100,
        soilType: seed.soil,
        irrigationType: seed.irrigation,
        sunExposure: 'Full sun',
      },
      {
        id: `plot-${pad(seed.n, 3)}-1b`,
        name: 'Lower slope',
        areaAcres: Math.round(seed.acres * 40) / 100,
        soilType: seed.soil,
        irrigationType: seed.irrigation,
        sunExposure: 'Partial shade',
      },
    ],
  };
  if (seed.acres < 3) return [primary];
  return [
    primary,
    {
      id: `land-${pad(seed.n, 3)}-2`,
      name: `${seed.village} upper plot`,
      surveyNumber: `${200 + seed.n * 5}/2`,
      areaAcres: 1.0,
      address: null,
      village: seed.village,
      taluk: seed.taluk,
      district: 'The Nilgiris',
      centroid: null,
      hasBoundary: false,
      isPrimary: false,
      createdAt: seed.createdAt,
      plots: [],
    },
  ];
}

function detailOf(seed: FarmerSeed): AdminFarmerDetail {
  const approved = seed.accountStatus !== 'PENDING';
  return {
    id: `farmer-${pad(seed.n, 3)}`,
    tohfaFarmerId: seed.tohfaFarmerId,
    fullName: seed.fullName,
    mobile: seed.mobile,
    email: seed.email,
    accountStatus: seed.accountStatus,
    applicationStatus: approved ? 'APPROVED' : 'SUBMITTED',
    kycStatus: seed.kycStatus,
    farmingMethod: seed.farmingMethod,
    certificationStatus: seed.certificationStatus,
    zone: zoneRef(seed.zoneId),
    aadhaarLast4: seed.aadhaarLast4,
    dob: seed.dob,
    gender: seed.gender,
    farmingExperienceYears: seed.experience,
    address: {
      line1: `${seed.n * 3}, Main Road`,
      line2: null,
      village: seed.village,
      taluk: seed.taluk,
      district: 'The Nilgiris',
      pincode: seed.pincode,
    },
    isMarketBlocked: seed.isMarketBlocked ?? false,
    marketBlockReason: seed.marketBlockReason ?? null,
    landLocations: landLocations(seed),
    certificationSummary: certificationSummary(seed),
    rating: { overallRating: seed.rating, ratingTier: tierOf(seed.rating) },
    approvedAt: approved ? new Date(Date.parse(seed.createdAt) + 3 * 86_400_000).toISOString() : null,
    createdAt: seed.createdAt,
  };
}

/** Builds a fresh copy of the sample farmers (the services keep their own mutable copy). */
export function buildStaticFarmers(): AdminFarmerDetail[] {
  return SEEDS.map(detailOf);
}

/* ------------------------------------------------------------------------------------------------
 * Documents
 * ---------------------------------------------------------------------------------------------- */

function documentsOf(seed: FarmerSeed): AdminFarmerDocument[] {
  const id = pad(seed.n, 3);
  const uploadedAt = seed.createdAt;
  const verified = seed.kycStatus === 'VERIFIED';
  const rejected = seed.kycStatus === 'REJECTED';
  const status: AdminFarmerDocument['verificationStatus'] = verified ? 'VERIFIED' : rejected ? 'REJECTED' : 'UNVERIFIED';
  const verifiedBy = status === 'UNVERIFIED' ? null : 'Field Officer (Nilgiris)';
  const verifiedAt = status === 'UNVERIFIED' ? null : new Date(Date.parse(uploadedAt) + 2 * 86_400_000).toISOString();
  const docs: AdminFarmerDocument[] = [
    {
      id: `doc-${id}-id`,
      docType: 'ID_PROOF',
      mimeType: 'image/jpeg',
      sizeBytes: 412_000 + seed.n * 1_024,
      isMandatory: true,
      verificationStatus: status,
      verifiedBy,
      verifiedAt,
      rejectReason: rejected ? 'Image is blurred; name is not readable.' : null,
      uploadedAt,
      readUrl: PLACEHOLDER_SVG,
    },
    {
      id: `doc-${id}-photo`,
      docType: 'PHOTO',
      mimeType: 'image/jpeg',
      sizeBytes: 186_000 + seed.n * 512,
      isMandatory: false,
      verificationStatus: 'VERIFIED',
      verifiedBy: 'Field Officer (Nilgiris)',
      verifiedAt: uploadedAt,
      rejectReason: null,
      uploadedAt,
      readUrl: PLACEHOLDER_PHOTO,
    },
  ];
  if (seed.accountStatus !== 'PENDING') {
    docs.push(
      {
        id: `doc-${id}-farm`,
        docType: 'FARM_DOC',
        mimeType: 'application/pdf',
        sizeBytes: 1_887_000 + seed.n * 4_096,
        isMandatory: true,
        verificationStatus: status,
        verifiedBy,
        verifiedAt,
        rejectReason: rejected ? 'Patta survey number does not match the land record.' : null,
        uploadedAt,
        readUrl: PLACEHOLDER_SVG,
      },
      {
        id: `doc-${id}-bank`,
        docType: 'BANK_PROOF',
        mimeType: 'application/pdf',
        sizeBytes: 240_000,
        isMandatory: false,
        verificationStatus: verified ? 'VERIFIED' : 'UNVERIFIED',
        verifiedBy: verified ? 'Finance Desk' : null,
        verifiedAt: verified ? verifiedAt : null,
        rejectReason: null,
        uploadedAt,
        readUrl: null,
      },
    );
  }
  return docs;
}

export function buildStaticDocuments(): Record<string, AdminFarmerDocument[]> {
  const out: Record<string, AdminFarmerDocument[]> = {};
  for (const seed of SEEDS) out[`farmer-${pad(seed.n, 3)}`] = documentsOf(seed);
  return out;
}

/* ------------------------------------------------------------------------------------------------
 * Audit log (activity)
 * ---------------------------------------------------------------------------------------------- */

function activityOf(seed: FarmerSeed): AuditLogEntry[] {
  const farmerId = `farmer-${pad(seed.n, 3)}`;
  const base = Date.parse(seed.createdAt);
  const entries: AuditLogEntry[] = [
    {
      id: `audit-${pad(seed.n, 3)}-1`,
      actorRole: 'SUPER_ADMIN',
      action: 'farmer.profile.create',
      entityType: 'farmer',
      entityId: farmerId,
      outcome: 'ALLOWED',
      changedFields: null,
      at: seed.createdAt,
    },
  ];
  if (seed.accountStatus !== 'PENDING') {
    entries.push({
      id: `audit-${pad(seed.n, 3)}-2`,
      actorRole: 'ZONE_ADMIN',
      action: 'farmer.profile.edit',
      entityType: 'farmer',
      entityId: farmerId,
      outcome: 'ALLOWED',
      changedFields: ['email', 'addressLine1'],
      at: new Date(base + 20 * 86_400_000).toISOString(),
    });
  }
  if (seed.isMarketBlocked) {
    entries.push({
      id: `audit-${pad(seed.n, 3)}-3`,
      actorRole: null,
      action: 'certification.block_listings',
      entityType: 'farmer',
      entityId: farmerId,
      outcome: 'ALLOWED',
      changedFields: null,
      at: new Date(base + 40 * 86_400_000).toISOString(),
    });
  }
  if (seed.accountStatus === 'DISABLED') {
    entries.push({
      id: `audit-${pad(seed.n, 3)}-4`,
      actorRole: 'SUPER_ADMIN',
      action: 'farmer.account.disable',
      entityType: 'farmer',
      entityId: farmerId,
      outcome: 'ALLOWED',
      changedFields: ['accountStatus'],
      at: new Date(base + 45 * 86_400_000).toISOString(),
    });
  }
  // Newest first, as GET /v1/admin/audit-log returns.
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}

export function buildStaticActivity(): Record<string, AuditLogEntry[]> {
  const out: Record<string, AuditLogEntry[]> = {};
  for (const seed of SEEDS) out[`farmer-${pad(seed.n, 3)}`] = activityOf(seed);
  return out;
}

/* ------------------------------------------------------------------------------------------------
 * Payout destinations and payouts (KYC tab)
 * ---------------------------------------------------------------------------------------------- */

const BANKS = [
  { bankName: 'State Bank of India', ifscPrefix: 'SBIN', branchName: 'Ooty Main' },
  { bankName: 'Indian Bank', ifscPrefix: 'IDIB', branchName: 'Coonoor' },
  { bankName: 'Canara Bank', ifscPrefix: 'CNRB', branchName: 'Kotagiri' },
  { bankName: 'Indian Overseas Bank', ifscPrefix: 'IOBA', branchName: 'Gudalur' },
];

export function staticPayoutDestinations(farmerId: string, farmers: AdminFarmerDetail[]): AdminFarmerPayoutDestination[] {
  const farmer = farmers.find((f) => f.id === farmerId);
  if (!farmer || farmer.accountStatus === 'PENDING') return [];
  const n = Number(farmerId.replace(/\D/g, '')) || 1;
  const bank = BANKS[n % BANKS.length]!;
  const items: AdminFarmerPayoutDestination[] = [
    {
      id: `dest-${pad(n, 3)}-bank`,
      kind: 'BANK',
      accountHolderName: farmer.fullName,
      accountNumberLast4: pad((n * 1373) % 10_000, 4),
      ifsc: `${bank.ifscPrefix}000${pad(1000 + n * 37, 4)}`,
      bankName: bank.bankName,
      branchName: bank.branchName,
      upiVpa: null,
      isVerified: farmer.kycStatus === 'VERIFIED',
      isDefault: true,
      createdAt: farmer.createdAt,
    },
  ];
  if (n % 2 === 1) {
    items.push({
      id: `dest-${pad(n, 3)}-upi`,
      kind: 'UPI',
      accountHolderName: farmer.fullName,
      accountNumberLast4: null,
      ifsc: null,
      bankName: null,
      branchName: null,
      upiVpa: `${farmer.fullName.split(' ')[0]!.toLowerCase()}${n}@okaxis`,
      isVerified: true,
      isDefault: false,
      createdAt: farmer.createdAt,
    });
  }
  return items;
}

const PAYOUT_STATUSES: PayoutSummary['status'][] = ['PAID', 'PAID', 'PROCESSING', 'PENDING_APPROVAL', 'PAID'];

export function staticPayouts(farmerId: string, farmers: AdminFarmerDetail[]): PayoutSummary[] {
  const farmer = farmers.find((f) => f.id === farmerId);
  if (!farmer || farmer.accountStatus === 'PENDING') return [];
  const n = Number(farmerId.replace(/\D/g, '')) || 1;
  const items: PayoutSummary[] = [];
  for (let i = 0; i < 5; i++) {
    // Money is a decimal string built from integer rupees: never a float (root CLAUDE.md §2.2).
    const rupees = 4_000 + ((n * 1_750 + i * 2_310) % 18_000);
    items.push({
      id: `payout-${pad(n, 3)}-${i + 1}`,
      payoutNumber: `PO-2026-${pad(n * 100 + i + 1, 5)}`,
      farmerId,
      farmerName: farmer.fullName,
      amount: `${rupees}.00`,
      status: PAYOUT_STATUSES[(n + i) % PAYOUT_STATUSES.length]!,
      requestedAt: new Date(Date.parse('2026-11-28T06:00:00.000Z') - i * 7 * 86_400_000).toISOString(),
      requestedBy: 'Finance Desk',
    });
  }
  return items;
}

/* ------------------------------------------------------------------------------------------------
 * Bank account details (Payout tab -> Bank Account Details screen)
 * ---------------------------------------------------------------------------------------------- */

/** Extra, static-only facts about a farmer's bank payout destination. Additive: no exported API type changes. */
export interface StaticBankDetails {
  destination: AdminFarmerPayoutDestination;
  accountType: 'SAVINGS' | 'CURRENT';
  status: 'ACTIVE' | 'INACTIVE';
  /** ISO date (yyyy-MM-dd); null while the account is not verified. */
  verifiedOn: string | null;
  verifiedBy: string | null;
  passbook: { name: string; mimeType: string; sizeBytes: number };
  /**
   * DEMO ONLY. The real API carries the last 4 digits only (BR-53a), so a full number can never
   * reach the console; this clearly fake 16-digit string exists solely so the reveal toggle has
   * something to show. It always ends with the destination's real sample last 4.
   */
  fullAccountNumber: string;
  /** Latest PAID payout to this farmer; null when the account is unverified or nothing is paid yet. */
  lastPayout: { id: string; amount: string; date: string } | null;
}

/** Sample bank details for the farmer's BANK destination, or null when there is none (e.g. a pending applicant). */
export function staticBankDetailsFor(farmerId: string): StaticBankDetails | null {
  const farmer = STATIC_STORE.farmers.find((f) => f.id === farmerId);
  if (!farmer) return null;
  const destination = staticPayoutDestinations(farmerId, STATIC_STORE.farmers).find((d) => d.kind === 'BANK');
  if (!destination) return null;
  const n = Number(farmerId.replace(/\D/g, '')) || 1;
  const verified = destination.isVerified;
  const lastPaid = verified ? staticPayouts(farmerId, STATIC_STORE.farmers).find((p) => p.status === 'PAID') : undefined;
  const nameParts = farmer.fullName.split(' ');
  return {
    destination,
    accountType: n % 4 === 0 ? 'CURRENT' : 'SAVINGS',
    status: verified ? 'ACTIVE' : 'INACTIVE',
    verifiedOn: verified ? new Date(Date.parse(farmer.createdAt) + 5 * 86_400_000).toISOString().slice(0, 10) : null,
    verifiedBy: verified ? 'TOHFA Admin' : null,
    passbook: {
      name: `${nameParts.join('_')}_Bank_Proof.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: 1_887_000 + n * 4_096,
    },
    fullAccountNumber: `99${pad(n, 2)}${pad((n * 48_271) % 100_000_000, 8)}${destination.accountNumberLast4 ?? '0000'}`,
    lastPayout: lastPaid ? { id: lastPaid.payoutNumber, amount: lastPaid.amount, date: lastPaid.requestedAt.slice(0, 10) } : null,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Soil (Soil tab, read-only)
 * ---------------------------------------------------------------------------------------------- */

/** Classification labels. Sample data: stands in for the server-side BR-40 labels. */
export type SoilLabel = 'OPTIMAL' | 'GOOD' | 'NORMAL' | 'MODERATE' | 'LOW' | 'HIGH' | 'POOR';
export type SoilTone = 'ok' | 'warn' | 'err';
export type SoilRecommendationCode = 'INCREASE_N' | 'INCREASE_P' | 'MAINTAIN_OM' | 'PH_OPTIMAL' | 'ADJUST_PH';

export const SOIL_LABEL_TONE: Record<SoilLabel, SoilTone> = {
  OPTIMAL: 'ok',
  GOOD: 'ok',
  NORMAL: 'ok',
  MODERATE: 'warn',
  HIGH: 'warn',
  LOW: 'err',
  POOR: 'err',
};

export interface SoilTestRecord {
  id: string;
  /** ISO date (yyyy-MM-dd). */
  testDate: string;
  ph: number;
  ecDsPerM: number;
  organicCarbonPct: number;
  nitrogenKgPerHa: number;
  phosphorusKgPerHa: number;
  potassiumKgPerHa: number;
  health: SoilLabel;
  labels: { ph: SoilLabel; ec: SoilLabel; organicCarbon: SoilLabel; n: SoilLabel; p: SoilLabel; k: SoilLabel };
  /** False for a field-kit reading that is not counted as a completed lab test. */
  labCompleted: boolean;
}

export interface SoilRecommendation {
  code: SoilRecommendationCode;
  tone: SoilTone;
}

export interface FarmerSoilProfile {
  /** Soil health score out of 100 (latest test), null with no tests. */
  score: number | null;
  texture: string | null;
  /** Newest first. Empty for a farmer with no soil tests. */
  tests: SoilTestRecord[];
  recommendations: SoilRecommendation[];
}

/** Tests per sample farmer number; 0 keeps the Soil tab's empty state reachable. */
const SOIL_TEST_COUNTS: Record<number, number> = { 1: 4, 2: 3, 3: 3, 4: 0, 5: 4, 6: 2, 7: 3, 8: 0, 9: 2, 10: 1, 11: 4, 12: 0 };
const SOIL_TEXTURES = ['Loam (Sandy-Loam)', 'Clay Loam', 'Sandy Loam', 'Silty Loam'];
const SOIL_DATES = ['2025-02-12', '2024-08-18', '2024-02-10', '2023-08-15'];

// Exact values of the approved design for the first sample farmer.
const FARMER_1_TESTS: Array<[number, number, number, number, number, number, SoilLabel]> = [
  [6.8, 0.42, 1.24, 284, 36, 312, 'GOOD'],
  [6.7, 0.44, 1.18, 276, 40, 298, 'GOOD'],
  [6.6, 0.4, 1.12, 268, 34, 305, 'MODERATE'],
  [6.5, 0.46, 1.08, 260, 32, 290, 'MODERATE'],
];

function labelsFor(t: Pick<SoilTestRecord, 'ph' | 'ecDsPerM' | 'organicCarbonPct' | 'nitrogenKgPerHa' | 'phosphorusKgPerHa' | 'potassiumKgPerHa'>): SoilTestRecord['labels'] {
  return {
    ph: t.ph >= 6 && t.ph <= 7.5 ? 'OPTIMAL' : t.ph < 6 ? 'LOW' : 'HIGH',
    ec: t.ecDsPerM < 0.8 ? 'NORMAL' : 'HIGH',
    organicCarbon: t.organicCarbonPct >= 1 ? 'GOOD' : 'LOW',
    n: t.nitrogenKgPerHa < 250 ? 'LOW' : t.nitrogenKgPerHa > 350 ? 'HIGH' : 'OPTIMAL',
    p: t.phosphorusKgPerHa < 38 ? 'LOW' : 'OPTIMAL',
    k: t.potassiumKgPerHa < 250 ? 'LOW' : t.potassiumKgPerHa > 350 ? 'HIGH' : 'OPTIMAL',
  };
}

function soilTests(seed: FarmerSeed): SoilTestRecord[] {
  const count = SOIL_TEST_COUNTS[seed.n] ?? 0;
  const tests: SoilTestRecord[] = [];
  for (let i = 0; i < count; i++) {
    const age = count - 1 - i; // ST number: oldest is ST-0001
    let row: [number, number, number, number, number, number, SoilLabel];
    if (seed.n === 1) {
      row = FARMER_1_TESTS[i]!;
    } else {
      const ph = Math.round((6.1 + (seed.n % 7) / 10 - i * 0.05) * 10) / 10;
      const ec = Math.round((0.3 + (seed.n % 5) / 20 + i * 0.02) * 100) / 100;
      const oc = Math.round((1.35 - (seed.n % 4) / 10 - i * 0.05) * 100) / 100;
      const nit = 250 + (seed.n * 13) % 80 - i * 6;
      const phos = 30 + (seed.n * 7) % 16 - i * 2;
      const pot = 270 + (seed.n * 11) % 70 - i * 5;
      const l = labelsFor({ ph, ecDsPerM: ec, organicCarbonPct: oc, nitrogenKgPerHa: nit, phosphorusKgPerHa: phos, potassiumKgPerHa: pot });
      const nonOk = Object.values(l).filter((v) => SOIL_LABEL_TONE[v] !== 'ok').length;
      row = [ph, ec, oc, nit, phos, pot, nonOk >= 3 ? 'POOR' : nonOk >= 1 && i >= 2 ? 'MODERATE' : 'GOOD'];
    }
    const [ph, ec, oc, nit, phos, pot, health] = row;
    const rec = { ph, ecDsPerM: ec, organicCarbonPct: oc, nitrogenKgPerHa: nit, phosphorusKgPerHa: phos, potassiumKgPerHa: pot };
    tests.push({
      id: `ST-${pad(age + 1, 4)}`,
      testDate: SOIL_DATES[i] ?? '2023-02-10',
      ...rec,
      health,
      labels: labelsFor(rec),
      // The oldest reading of a long history is the field-kit one, so "tests completed" < "records".
      labCompleted: !(count >= 4 && i === count - 1),
    });
  }
  return tests;
}

function soilProfileOf(seed: FarmerSeed): FarmerSoilProfile {
  const tests = soilTests(seed);
  const latest = tests[0];
  if (!latest) return { score: null, texture: null, tests: [], recommendations: [] };
  const recommendations: SoilRecommendation[] = [];
  if (latest.labels.p === 'LOW') recommendations.push({ code: 'INCREASE_P', tone: 'warn' });
  if (latest.labels.n === 'LOW') recommendations.push({ code: 'INCREASE_N', tone: 'warn' });
  if (latest.labels.ph === 'OPTIMAL') recommendations.push({ code: 'PH_OPTIMAL', tone: 'ok' });
  else recommendations.push({ code: 'ADJUST_PH', tone: 'warn' });
  if (latest.labels.organicCarbon === 'GOOD') recommendations.push({ code: 'MAINTAIN_OM', tone: 'ok' });
  const score = seed.n === 1 ? 82 : latest.health === 'GOOD' ? 76 + (seed.n % 7) : latest.health === 'MODERATE' ? 58 + seed.n : 40 + seed.n;
  return { score, texture: SOIL_TEXTURES[(seed.n - 1) % SOIL_TEXTURES.length]!, tests, recommendations };
}

const SOIL_BY_FARMER: Record<string, FarmerSoilProfile> = Object.fromEntries(
  SEEDS.map((seed) => [`farmer-${pad(seed.n, 3)}`, soilProfileOf(seed)]),
);

/** Sample soil data for a farmer; farmers added during the session have none (empty state). */
export function staticSoilFor(farmerId: string): FarmerSoilProfile {
  return SOIL_BY_FARMER[farmerId] ?? { score: null, texture: null, tests: [], recommendations: [] };
}

/* ------------------------------------------------------------------------------------------------
 * Session store
 * ---------------------------------------------------------------------------------------------- */

/**
 * The in-memory copy both static services read and mutate. It lives for the browser session only
 * (a reload restores the sample data); it is module state so FarmersService and FarmerKycService
 * see the same farmers after a create or status change.
 */
export const STATIC_STORE: {
  farmers: AdminFarmerDetail[];
  documents: Record<string, AdminFarmerDocument[]>;
  activity: Record<string, AuditLogEntry[]>;
} = {
  farmers: buildStaticFarmers(),
  documents: buildStaticDocuments(),
  activity: buildStaticActivity(),
};
