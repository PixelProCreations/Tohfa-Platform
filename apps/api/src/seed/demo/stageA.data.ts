/**
 * Stage A fixtures: four Nilgiris farmers, each fully onboarded.
 *
 * Everything here is OBVIOUSLY demo data: emails end in `@tohfa.demo`, phone numbers sit in the
 * +91 98711 0xxxx block (004_demo.js uses +91 98700 0xxxx, 003_dev_users.sql +91 98000 000xx),
 * certificate numbers start with `DEMO-`, IFSC codes start with `DEMO0`, and the bank is named
 * "DEMO Test Bank". None of it identifies a real person, account or certificate.
 *
 * Dates are RELATIVE to the day the seed runs (Asia/Kolkata), because the services validate them
 * against today (BR-48 certificate windows, sowing/harvest ordering). A row's id never depends on a
 * date, so a later re-run finds the same rows.
 */

export type DemoCropStatus = 'GROWING' | 'HARVESTED';

export interface DemoCrop {
  /** crop_master.slug; every slug used here exists in 001_reference.sql. */
  cropSlug: string;
  seedVariety: string;
  seedCompany?: string;
  status: DemoCropStatus;
  plantedDaysAgo: number;
  /** Positive: still to come (GROWING). Negative: in the past (HARVESTED). */
  expectedHarvestInDays: number;
  /** HARVESTED only. */
  harvestedDaysAgo?: number;
  expectedYieldKg: number;
  /** HARVESTED only. A harvest is a farm_crops row in HARVESTED with its actual yield. */
  actualYieldKg?: number;
  expectedGrade: 'GRADE_A' | 'GRADE_B' | 'GRADE_C';
}

export interface DemoPlot {
  name: string;
  areaAcres: number;
  soilType: string;
  irrigationType: string;
  sunExposure: string;
  /** At most one GROWING crop per plot (BR-46, uq_farm_crops_one_growing_per_plot). */
  crops: DemoCrop[];
}

export interface DemoLocation {
  /** The client-side step-3 location key (an opaque string, not a UUID). */
  id: string;
  /** Becomes farms.name on approval. Farmer-facing; never shown to customers (BR-16). */
  label: string;
  /** Measured-on-the-ground acreage the FMB review judged. */
  areaAcres: number;
  centroid: { lat: number; lng: number };
  /** FMB survey number with its sub-division, as on the FMB sketch (e.g. `412/2B`). */
  surveyNumber: string;
  waterSources: string[];
  plots: DemoPlot[];
}

export interface DemoFarmerSpec {
  /** Stable key: drives every deterministic id (`demoId('user:' + key)`). */
  key: string;
  fullName: string;
  email: string;
  mobile: string;
  locale: 'en' | 'ta';
  gender: 'Male' | 'Female';
  dob: string;
  aadhaarLast4: string;
  addressLine1: string;
  village: string;
  taluk: string;
  district: string;
  pincode: string;
  /** step2 `farmName`: the name of the whole operation. */
  operationName: string;
  /** step2 `typeOfFarming`, carried to farmers.farming_type on approval. */
  farmingType: string;
  experienceYears: number;
  /** The farmer's STATED total (patta figure); deliberately not the sum of the locations. */
  statedTotalAcres: number;
  waterSource: string;
  locations: DemoLocation[];
  certification: {
    certType: 'PGS' | 'NPOP';
    certNumber: string;
    issuingBody: string;
    issuedDaysAgo: number;
    /** Days from issue to expiry; issue + validity must stay within cert_expiry_max_future_days of today. */
    validityDays: number;
    portalReference: string;
  };
  bank: {
    /** Fake: 12 digits, only the last 4 are ever stored (BR-53a). */
    accountNumber: string;
    /** Fake but format-valid (`^[A-Z]{4}0[A-Z0-9]{6}$`). */
    ifsc: string;
    bankName: string;
    branchName: string;
  };
}

/** The password of every demo login (same convention as 003_dev_users.sql / 004_demo.js). */
export const DEMO_PASSWORD = 'Password@123';
/** bcrypt(12) of DEMO_PASSWORD, identical to the hash in 003_dev_users.sql and 004_demo.js. */
export const DEMO_PASSWORD_HASH = '$2b$12$IxUFcyqODhx.hqBaTL7uy.JWfoY2BFP2sKst6BCBYv5gV6qLE5pbi';

/**
 * The admin who reviews and verifies the stage-A farmers. The seed owns this account rather than
 * borrowing superadmin@tohfa.test from 003_dev_users.sql, so the demo seed works on a database
 * where the retired dev seeds never ran. TOHFA_ADMIN only (BR-135: an admin holds one role).
 */
export const DEMO_VERIFIER = {
  key: 'verifier',
  fullName: 'Demo Field Verifier',
  email: 'demo.verifier@tohfa.demo',
  mobile: '+919871100090',
  roleCode: 'TOHFA_ADMIN',
} as const;

const DEMO_BANK = 'DEMO Test Bank (not a real account)';

export const STAGE_A_FARMERS: readonly DemoFarmerSpec[] = [
  {
    key: 'farmer-kotagiri',
    fullName: 'Mahalingam Bellie',
    email: 'nilgiris.farmer1@tohfa.demo',
    mobile: '+919871100001',
    locale: 'ta',
    gender: 'Male',
    dob: '1972-06-14',
    aadhaarLast4: '4821',
    addressLine1: '14 Aravenu Road',
    village: 'Kotagiri',
    taluk: 'Kotagiri',
    district: 'The Nilgiris',
    pincode: '643217',
    operationName: 'Bellie Hill Organics',
    farmingType: 'Organic',
    experienceYears: 26,
    statedTotalAcres: 4.5,
    waterSource: 'Open well and stream',
    locations: [
      {
        id: 'loc-home',
        label: 'Home plot',
        areaAcres: 2.6,
        centroid: { lat: 11.4268, lng: 76.8662 },
        surveyNumber: '412/2B',
        waterSources: ['Open well'],
        plots: [
          {
            name: 'Upper terrace',
            areaAcres: 1.2,
            soilType: 'Red loam',
            irrigationType: 'Sprinkler',
            sunExposure: 'Full sun',
            crops: [
              { cropSlug: 'beans', seedVariety: 'Arka Komal', status: 'HARVESTED', plantedDaysAgo: 170, expectedHarvestInDays: -110, harvestedDaysAgo: 105, expectedYieldKg: 2000, actualYieldKg: 2140, expectedGrade: 'GRADE_A' },
              { cropSlug: 'carrot', seedVariety: 'New Kuroda', seedCompany: 'Nilgiris Seed Co-op (demo)', status: 'GROWING', plantedDaysAgo: 55, expectedHarvestInDays: 35, expectedYieldKg: 8500, expectedGrade: 'GRADE_A' },
            ],
          },
          {
            name: 'Lower terrace',
            areaAcres: 1.4,
            soilType: 'Red loam',
            irrigationType: 'Sprinkler',
            sunExposure: 'Full sun',
            crops: [
              { cropSlug: 'cabbage', seedVariety: 'Golden Acre', status: 'GROWING', plantedDaysAgo: 70, expectedHarvestInDays: 20, expectedYieldKg: 12000, expectedGrade: 'GRADE_A' },
            ],
          },
        ],
      },
      {
        id: 'loc-stream',
        label: 'Stream-side plot',
        areaAcres: 1.7,
        centroid: { lat: 11.4122, lng: 76.8735 },
        surveyNumber: '398/1A',
        waterSources: ['Stream'],
        plots: [
          {
            name: 'Stream field',
            areaAcres: 1.7,
            soilType: 'Clay loam',
            irrigationType: 'Sprinkler',
            sunExposure: 'Partial shade',
            crops: [
              { cropSlug: 'beetroot', seedVariety: 'Detroit Dark Red', status: 'HARVESTED', plantedDaysAgo: 190, expectedHarvestInDays: -125, harvestedDaysAgo: 120, expectedYieldKg: 6000, actualYieldKg: 6400, expectedGrade: 'GRADE_B' },
              { cropSlug: 'potato', seedVariety: 'Kufri Jyoti', status: 'GROWING', plantedDaysAgo: 60, expectedHarvestInDays: 45, expectedYieldKg: 10500, expectedGrade: 'GRADE_A' },
            ],
          },
        ],
      },
    ],
    certification: {
      certType: 'PGS',
      certNumber: 'DEMO-PGS-NLG-2026-0101',
      issuingBody: 'PGS-India Nilgiris Regional Council (DEMO DATA)',
      issuedDaysAgo: 150,
      validityDays: 365,
      portalReference: 'DEMO-PORTAL-0101',
    },
    bank: { accountNumber: '900000000101', ifsc: 'DEMO0NLG001', bankName: DEMO_BANK, branchName: 'Kotagiri (demo)' },
  },
  {
    key: 'farmer-coonoor',
    fullName: 'Nanjammal Krishnan',
    email: 'nilgiris.farmer2@tohfa.demo',
    mobile: '+919871100002',
    locale: 'ta',
    gender: 'Female',
    dob: '1968-03-02',
    aadhaarLast4: '7364',
    addressLine1: '3 Sims Park Lane',
    village: 'Coonoor',
    taluk: 'Coonoor',
    district: 'The Nilgiris',
    pincode: '643101',
    operationName: 'Nanjammal Tea and Fruit Garden',
    farmingType: 'Organic',
    experienceYears: 31,
    statedTotalAcres: 3.0,
    waterSource: 'Spring and rainwater tank',
    locations: [
      {
        id: 'loc-garden',
        label: 'Tea and fruit garden',
        areaAcres: 2.8,
        centroid: { lat: 11.353, lng: 76.793 },
        surveyNumber: '157/4',
        waterSources: ['Spring', 'Rainwater tank'],
        plots: [
          {
            name: 'Tea block',
            areaAcres: 1.4,
            soilType: 'Laterite loam',
            irrigationType: 'Rain-fed',
            sunExposure: 'Partial shade',
            crops: [
              { cropSlug: 'tea', seedVariety: 'UPASI-9 clone', status: 'GROWING', plantedDaysAgo: 5600, expectedHarvestInDays: 12, expectedYieldKg: 600, expectedGrade: 'GRADE_A' },
            ],
          },
          {
            name: 'Plum orchard',
            areaAcres: 0.7,
            soilType: 'Forest loam',
            irrigationType: 'Drip',
            sunExposure: 'Full sun',
            crops: [
              { cropSlug: 'plum', seedVariety: 'Santa Rosa', status: 'GROWING', plantedDaysAgo: 3100, expectedHarvestInDays: 160, expectedYieldKg: 1800, expectedGrade: 'GRADE_A' },
            ],
          },
          {
            name: 'Pear row',
            areaAcres: 0.4,
            soilType: 'Forest loam',
            irrigationType: 'Drip',
            sunExposure: 'Full sun',
            crops: [
              { cropSlug: 'pear', seedVariety: 'Country pear (Nashpati)', status: 'GROWING', plantedDaysAgo: 3800, expectedHarvestInDays: 230, expectedYieldKg: 900, expectedGrade: 'GRADE_B' },
            ],
          },
          {
            name: 'Vegetable terrace',
            areaAcres: 0.3,
            soilType: 'Red loam',
            irrigationType: 'Sprinkler',
            sunExposure: 'Full sun',
            crops: [
              { cropSlug: 'cauliflower', seedVariety: 'Snowball-16', status: 'HARVESTED', plantedDaysAgo: 160, expectedHarvestInDays: -80, harvestedDaysAgo: 75, expectedYieldKg: 2200, actualYieldKg: 2350, expectedGrade: 'GRADE_A' },
              // BR-253: the coonoor-beetroot-g1 listing (stage B) needs a beetroot this farmer grows.
              { cropSlug: 'beetroot', seedVariety: 'Crimson Globe', status: 'HARVESTED', plantedDaysAgo: 72, expectedHarvestInDays: -8, harvestedDaysAgo: 6, expectedYieldKg: 1400, actualYieldKg: 1500, expectedGrade: 'GRADE_A' },
            ],
          },
        ],
      },
    ],
    certification: {
      certType: 'PGS',
      certNumber: 'DEMO-PGS-NLG-2026-0102',
      issuingBody: 'PGS-India Nilgiris Regional Council (DEMO DATA)',
      issuedDaysAgo: 90,
      validityDays: 365,
      portalReference: 'DEMO-PORTAL-0102',
    },
    bank: { accountNumber: '900000000202', ifsc: 'DEMO0NLG002', bankName: DEMO_BANK, branchName: 'Coonoor (demo)' },
  },
  {
    key: 'farmer-gudalur',
    fullName: 'Joseph Varghese',
    email: 'nilgiris.farmer3@tohfa.demo',
    mobile: '+919871100003',
    locale: 'en',
    gender: 'Male',
    dob: '1979-11-20',
    aadhaarLast4: '2195',
    addressLine1: '27 Devarshola Road',
    village: 'Gudalur',
    taluk: 'Gudalur',
    district: 'The Nilgiris',
    pincode: '643212',
    operationName: 'Varghese Spice Garden',
    farmingType: 'Organic',
    experienceYears: 18,
    statedTotalAcres: 7.0,
    waterSource: 'Open well and stream',
    locations: [
      {
        id: 'loc-main',
        label: 'Main garden',
        areaAcres: 4.2,
        centroid: { lat: 11.5032, lng: 76.493 },
        surveyNumber: '88/3C',
        waterSources: ['Open well', 'Stream'],
        plots: [
          {
            name: 'Pepper block',
            areaAcres: 2.5,
            soilType: 'Forest loam',
            irrigationType: 'Rain-fed',
            sunExposure: 'Partial shade',
            crops: [
              { cropSlug: 'pepper', seedVariety: 'Panniyur-1', status: 'GROWING', plantedDaysAgo: 3300, expectedHarvestInDays: 75, expectedYieldKg: 900, expectedGrade: 'GRADE_A' },
            ],
          },
          {
            name: 'Coffee block',
            areaAcres: 1.7,
            soilType: 'Laterite loam',
            irrigationType: 'Sprinkler',
            sunExposure: 'Partial shade',
            crops: [
              { cropSlug: 'coffee', seedVariety: 'Arabica S.795', status: 'GROWING', plantedDaysAgo: 4000, expectedHarvestInDays: 30, expectedYieldKg: 1100, expectedGrade: 'GRADE_A' },
            ],
          },
        ],
      },
      {
        id: 'loc-valley',
        label: 'Valley plot',
        areaAcres: 2.4,
        centroid: { lat: 11.487, lng: 76.471 },
        surveyNumber: '91/1',
        waterSources: ['Stream'],
        plots: [
          {
            name: 'Avocado grove',
            areaAcres: 1.4,
            soilType: 'Forest loam',
            irrigationType: 'Drip',
            sunExposure: 'Full sun',
            crops: [
              { cropSlug: 'avocado', seedVariety: 'Fuerte', status: 'GROWING', plantedDaysAgo: 2600, expectedHarvestInDays: 210, expectedYieldKg: 2400, expectedGrade: 'GRADE_A' },
            ],
          },
          {
            name: 'Banana patch',
            areaAcres: 1.0,
            soilType: 'Alluvial loam',
            irrigationType: 'Drip',
            sunExposure: 'Full sun',
            crops: [
              { cropSlug: 'banana', seedVariety: 'Nendran', status: 'HARVESTED', plantedDaysAgo: 400, expectedHarvestInDays: -70, harvestedDaysAgo: 60, expectedYieldKg: 5000, actualYieldKg: 5200, expectedGrade: 'GRADE_B' },
            ],
          },
        ],
      },
    ],
    certification: {
      certType: 'NPOP',
      certNumber: 'DEMO-NPOP-TN-2026-0103',
      issuingBody: 'DEMO Organic Certification Agency (NPOP accredited, test data)',
      issuedDaysAgo: 200,
      validityDays: 730,
      portalReference: 'DEMO-TRACENET-0103',
    },
    bank: { accountNumber: '900000000303', ifsc: 'DEMO0NLG003', bankName: DEMO_BANK, branchName: 'Gudalur (demo)' },
  },
  {
    key: 'farmer-kil-kotagiri',
    fullName: 'Kamala Jogi',
    email: 'nilgiris.farmer4@tohfa.demo',
    mobile: '+919871100004',
    locale: 'en',
    gender: 'Female',
    dob: '1985-01-09',
    aadhaarLast4: '6047',
    addressLine1: '5 Thengumarahada Road',
    village: 'Kil Kotagiri',
    taluk: 'Kotagiri',
    district: 'The Nilgiris',
    pincode: '643216',
    operationName: 'Kamala Natural Farm',
    farmingType: 'Natural',
    experienceYears: 12,
    statedTotalAcres: 3.5,
    waterSource: 'Spring',
    locations: [
      {
        id: 'loc-hillside',
        label: 'Hillside plot',
        areaAcres: 3.2,
        centroid: { lat: 11.464, lng: 76.905 },
        surveyNumber: '23/5A',
        waterSources: ['Spring'],
        plots: [
          {
            name: 'Tea rows',
            areaAcres: 1.6,
            soilType: 'Laterite loam',
            irrigationType: 'Rain-fed',
            sunExposure: 'Partial shade',
            crops: [
              { cropSlug: 'tea', seedVariety: 'UPASI-17 clone', status: 'GROWING', plantedDaysAgo: 3000, expectedHarvestInDays: 10, expectedYieldKg: 450, expectedGrade: 'GRADE_A' },
            ],
          },
          {
            name: 'Bean terrace',
            areaAcres: 0.9,
            soilType: 'Red loam',
            irrigationType: 'Sprinkler',
            sunExposure: 'Full sun',
            crops: [
              { cropSlug: 'potato', seedVariety: 'Kufri Swarna', status: 'HARVESTED', plantedDaysAgo: 210, expectedHarvestInDays: -120, harvestedDaysAgo: 115, expectedYieldKg: 4000, actualYieldKg: 4300, expectedGrade: 'GRADE_B' },
              // BR-253: the kilkotagiri-cabbage-g2 listing (stage B) needs a cabbage this farmer grows.
              { cropSlug: 'cabbage', seedVariety: 'Golden Acre', status: 'HARVESTED', plantedDaysAgo: 110, expectedHarvestInDays: -48, harvestedDaysAgo: 45, expectedYieldKg: 2500, actualYieldKg: 2600, expectedGrade: 'GRADE_B' },
              { cropSlug: 'beans', seedVariety: 'Ooty pole bean', status: 'GROWING', plantedDaysAgo: 40, expectedHarvestInDays: 25, expectedYieldKg: 2700, expectedGrade: 'GRADE_A' },
            ],
          },
          {
            name: 'Pepper boundary',
            areaAcres: 0.7,
            soilType: 'Forest loam',
            irrigationType: 'Rain-fed',
            sunExposure: 'Partial shade',
            crops: [
              { cropSlug: 'pepper', seedVariety: 'Karimunda', status: 'GROWING', plantedDaysAgo: 2200, expectedHarvestInDays: 80, expectedYieldKg: 220, expectedGrade: 'GRADE_B' },
            ],
          },
        ],
      },
    ],
    certification: {
      certType: 'PGS',
      certNumber: 'DEMO-PGS-NLG-2026-0104',
      issuingBody: 'PGS-India Nilgiris Regional Council (DEMO DATA)',
      issuedDaysAgo: 40,
      validityDays: 365,
      portalReference: 'DEMO-PORTAL-0104',
    },
    bank: { accountNumber: '900000000404', ifsc: 'DEMO0NLG004', bankName: DEMO_BANK, branchName: 'Kil Kotagiri (demo)' },
  },
];
