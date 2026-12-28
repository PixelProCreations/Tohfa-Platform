/**
 * The farm record form opened from Farm Data (origin/Dev: screens/farmers/AdminAddFarmRecordScreen.tsx) as data, so one
 * component draws every tab. Plant, Crops, Livestock and Assets are DESIGN ONLY: there is no admin endpoint for them,
 * so their Save stays disabled with a note, exactly as on mobile. Labels and sample options are the mobile screen's own
 * hard-coded text. Per-farmer lists (livestock ids, source farms, sires, zones) start empty, as on mobile.
 */
import type { RecordTab } from './produce-views.logic';

export const RECORD_TABS: readonly RecordTab[] = ['Diary', 'Plant', 'Crops', 'Livestock', 'Assets'];

export interface RecordField {
  kind: 'select' | 'text' | 'area';
  /** Also the option list's key for a select. */
  key: string;
  label: string;
  required?: true;
  placeholder?: string;
  /** A select whose "+ Add" values become removable chips. */
  tags?: true;
  noAdd?: true;
  numeric?: true;
  date?: true;
  /** Draws the disabled Generate button beside the input. */
  generate?: true;
}

export interface RecordSection {
  title: string;
  hint?: string;
  note?: string;
  /** The disabled upload block mobile draws after the section. */
  after?: 'cropImage' | 'cropUploads';
  fields: readonly RecordField[];
}

export const CROP_IMAGE_TITLE = 'Upload Crop Image';
export const CROP_IMAGE_HINT =
  'JPG, PNG or PDF, up to 5 MB. Replacing a verified document creates a new version; the previous version stays in history.';

export const RECORD_HEADING: Readonly<Record<'Plant' | 'Crops' | 'Livestock', string>> = {
  Plant: 'Plant Records',
  Crops: 'Crops Records',
  Livestock: 'Livestock Records',
};

/** The keys of the seven stage-day inputs, summed in the Total banner. */
export const STAGE_DAY_KEYS: readonly string[] = ['seeding', 'germination', 'vegetative', 'flowering', 'fruitSetting', 'ripening', 'harvest'];

/** Field values the form opens with; every other field opens empty. */
export const RECORD_DEFAULTS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(STAGE_DAY_KEYS.map((key) => [key, '0'])),
  prodGenderUnit: 'lt',
};

export function stageDaysTotal(values: Readonly<Record<string, string>>): number {
  return STAGE_DAY_KEYS.reduce((sum, key) => sum + (parseInt(values[key] ?? '', 10) || 0), 0);
}

export const LIVESTOCK_STEPS: readonly RecordSection[] = [
  {
    title: 'Step 1: Basic Information',
    fields: [
      { kind: 'select', key: 'livestockType', label: 'Livestock Type', required: true, placeholder: 'Select Livestock Type' },
      { kind: 'select', key: 'livestockId', label: 'Livestock ID', required: true, placeholder: 'Select Livestock ID' },
      { kind: 'select', key: 'livestockSpecies', label: 'Species', required: true, placeholder: 'Select Species' },
      { kind: 'select', key: 'livestockGender', label: 'Gender', required: true, placeholder: 'Select Gender' },
      { kind: 'select', key: 'sourceFarm', label: 'Source Farm', required: true, placeholder: 'Select Source Farm' },
      { kind: 'select', key: 'organicStatus', label: 'Organic status', required: true, placeholder: 'Select Organic status' },
      { kind: 'text', key: 'livestockTag', label: 'Tag (required)', placeholder: 'Unique per farmer in any case' },
      { kind: 'text', key: 'livestockName', label: 'Name', placeholder: 'Optional' },
      { kind: 'text', key: 'acquiredOn', label: 'Acquired on (required)', placeholder: '28-10-2026', date: true },
      { kind: 'area', key: 'livestockNotes', label: 'Notes' },
    ],
  },
  {
    title: 'Step 2: Feed Record',
    fields: [
      { kind: 'select', key: 'feedPlan', label: 'Feed Plan', required: true, placeholder: 'Select Feed Plan' },
      { kind: 'select', key: 'feedType', label: 'Feed Type', required: true, placeholder: 'Select Feed Type' },
      { kind: 'select', key: 'feedSource', label: 'Source', required: true, placeholder: 'Select Source' },
      { kind: 'area', key: 'feedNotes', label: 'Notes' },
    ],
  },
  {
    title: 'Step 3: Production Record',
    fields: [
      { kind: 'select', key: 'prodType', label: 'Production Type', required: true, placeholder: 'Select Production Type' },
      { kind: 'select', key: 'prodSection', label: 'Production section', required: true, placeholder: 'Select Production section' },
      { kind: 'text', key: 'prodQty', label: 'Production Quantity', required: true, placeholder: '12', numeric: true },
      { kind: 'select', key: 'prodGenderUnit', label: 'Unit', placeholder: 'Unit', noAdd: true },
      { kind: 'select', key: 'prodFat', label: 'Fat %', required: true, placeholder: 'Select Fat %' },
      { kind: 'select', key: 'qualityGrade', label: 'Quality grade', required: true, placeholder: 'Select Quality grade' },
      { kind: 'select', key: 'appearanceType', label: 'Appearance type', required: true, placeholder: 'Select Appearance type' },
      { kind: 'area', key: 'prodNotes', label: 'Notes' },
    ],
  },
  {
    title: 'Step 4: Breeding Record',
    fields: [
      { kind: 'select', key: 'breedType', label: 'Breed Type', required: true, placeholder: 'Select Breed Type' },
      { kind: 'select', key: 'sireBull', label: 'Sire / Bull', required: true, placeholder: 'Select Sire / Bull' },
      { kind: 'select', key: 'breedingMethod', label: 'Breeding Method', required: true, placeholder: 'Select Breeding Method' },
      { kind: 'select', key: 'breedColor', label: 'Breed color', required: true, placeholder: 'Select Breed color' },
      { kind: 'select', key: 'inseminationType', label: 'Insemination type', required: true, placeholder: 'Select Insemination type' },
      { kind: 'select', key: 'pregnancyCheckType', label: 'Pregnancy check Type', required: true, placeholder: 'Select Check Type' },
      { kind: 'select', key: 'pregnancyResult', label: 'Pregnancy Result', required: true, placeholder: 'Select Pregnancy Result' },
      { kind: 'select', key: 'examinationMethod', label: 'Examination method', required: true, placeholder: 'Select Examination method' },
      { kind: 'select', key: 'calving', label: 'Calving', required: true, placeholder: 'Select Calving' },
      { kind: 'select', key: 'calvingOutcome', label: 'Calving Outcome', required: true, placeholder: 'Select Calving Outcome' },
      { kind: 'select', key: 'deliveryType', label: 'Delivery type', required: true, placeholder: 'Select Delivery type' },
      { kind: 'text', key: 'expectedDeliveryDay', label: 'Expected Delivery Day', required: true, placeholder: 'e.g. 15-11-2026' },
      { kind: 'area', key: 'breedingNotes', label: 'Notes' },
    ],
  },
  {
    title: 'Step 5: Health Record',
    fields: [
      { kind: 'select', key: 'checkupType', label: 'Checkup Type', required: true, placeholder: 'Select Checkup Type' },
      { kind: 'select', key: 'healthStatus', label: 'Health status', required: true, placeholder: 'Select Health status' },
      { kind: 'select', key: 'treatmentType', label: 'Treatment type', required: true, placeholder: 'Select Treatment type' },
      { kind: 'select', key: 'medicineType', label: 'Medicine type', required: true, placeholder: 'Select Medicine type' },
      { kind: 'select', key: 'frequency', label: 'Frequency', required: true, placeholder: 'Select Frequency' },
      { kind: 'select', key: 'symptomsObservations', label: 'Symptoms / Observations', required: true, placeholder: 'Select Symptoms / Observations' },
      { kind: 'select', key: 'examinationFindings', label: 'Examination findings', required: true, placeholder: 'Select Examination findings' },
      { kind: 'select', key: 'diagnosis', label: 'Diagnosis', required: true, placeholder: 'Select Diagnosis' },
      { kind: 'select', key: 'treatmentRequired', label: 'Treatment required', required: true, placeholder: 'Select Treatment required' },
      { kind: 'select', key: 'targetParasite', label: 'Target parasite', required: true, placeholder: 'Select Target parasite' },
      { kind: 'select', key: 'administrationRoute', label: 'Administration route', required: true, placeholder: 'Select Administration route' },
      { kind: 'area', key: 'healthNotes', label: 'Notes' },
    ],
  },
];

export const RECORD_SECTIONS: Readonly<Record<'Plant' | 'Crops' | 'Assets', readonly RecordSection[]>> = {
  Plant: [
  {
    title: '',
    fields: [
      { kind: 'select', key: 'plantType', label: 'Plant Type', required: true, placeholder: 'Select Plant Type', tags: true },
      { kind: 'select', key: 'plantVariant', label: 'Plant Variant', required: true, placeholder: 'Select Plant Variant' },
      { kind: 'select', key: 'plantArea', label: 'Area (Acres, one decimal)', required: true, placeholder: 'Select Area' },
      { kind: 'select', key: 'plantGrade', label: 'Grade', required: true, placeholder: 'Select Grade' },
      { kind: 'text', key: 'plantExpectedHarvestDays', label: 'Expected harvest days', required: true, placeholder: 'e.g. 90', numeric: true },
      { kind: 'area', key: 'plantNotes', label: 'Notes', placeholder: 'Additional notes about planting' },
    ],
  },
  ],
  Crops: [
  {
    title: 'Section 1 · Basic crop information',
    note: 'The code is a permanent identifier and cannot be changed.',
    after: 'cropImage',
    fields: [
      { kind: 'text', key: 'cropName', label: 'Crop Name', required: true, placeholder: 'e.g. Carrot' },
      { kind: 'text', key: 'cropCode', label: 'Crop Code', required: true, generate: true },
      { kind: 'select', key: 'cropCategory', label: 'Crop category', required: true, placeholder: 'Select Category', tags: true },
      { kind: 'text', key: 'localAltName', label: 'Local / Alternative Name' },
      { kind: 'area', key: 'cropDesc', label: 'Crop Description' },
    ],
  },
  {
    title: 'Section 2 · Botanical & classification',
    fields: [
      { kind: 'select', key: 'scientificName', label: 'Scientific Name', required: true, placeholder: 'Select Scientific Name' },
      { kind: 'select', key: 'cropFamily', label: 'Crop Family', required: true, placeholder: 'Select Crop Family' },
      { kind: 'select', key: 'cropClassification', label: 'Crop type / Classification', required: true, placeholder: 'Select Classification' },
      { kind: 'select', key: 'speciesVariety', label: 'Species / Variety', required: true, placeholder: 'Select Variety' },
    ],
  },
  {
    title: 'Section 3 · Growing information',
    fields: [
      { kind: 'select', key: 'suitableSeason', label: 'Suitable Season', required: true, placeholder: 'Select Season' },
      { kind: 'select', key: 'suitableZone', label: 'Suitable zone', placeholder: 'Select Zone', tags: true },
      { kind: 'select', key: 'suitableSoil', label: 'Suitable soil', placeholder: 'Select Soil', tags: true },
      { kind: 'text', key: 'examHarvestDays', label: 'Examination harvest days', placeholder: 'e.g. 90', numeric: true },
      { kind: 'select', key: 'gradeSupported', label: 'Grades supported', placeholder: 'Select Grade', tags: true },
    ],
  },
  {
    title: 'Section 4 · Growth stages',
    hint: 'Typical days spent in each of the 7 stages. All optional.',
    after: 'cropUploads',
    fields: [
      { kind: 'text', key: 'seeding', label: '1. Seeding (days)', numeric: true },
      { kind: 'text', key: 'germination', label: '2. Germination (days)', numeric: true },
      { kind: 'text', key: 'vegetative', label: '3. Vegetative (days)', numeric: true },
      { kind: 'text', key: 'flowering', label: '4. Flowering (days)', numeric: true },
      { kind: 'text', key: 'fruitSetting', label: '5. Fruit-setting (days)', numeric: true },
      { kind: 'text', key: 'ripening', label: '6. Ripening (days)', numeric: true },
      { kind: 'text', key: 'harvest', label: '7. Harvest (days)', numeric: true },
      { kind: 'area', key: 'cropNotes', label: 'Notes', placeholder: 'Up to 300 characters.' },
    ],
  },
  ],
  Assets: [
  {
    title: '',
    fields: [
      { kind: 'select', key: 'assetsType', label: 'Assets Type', required: true, placeholder: 'Select Assets Type' },
      { kind: 'select', key: 'assetCategory', label: 'Category', required: true, placeholder: 'Select Category' },
      { kind: 'select', key: 'assetSources', label: 'Sources', required: true, placeholder: 'Select Sources' },
    ],
  },
  ],
};

export const DEFAULT_FIELD_OPTIONS: Readonly<Record<string, readonly string[]>> = {
  plantType: ['Banana Tree', 'Coconut tree', 'Tomato', 'Beans', 'Carrot', 'Pepper'],
  plantVariant: ['Nendran', 'Grand Naine', 'Dwarf Green', 'Hybrid F1', 'Country'],
  plantArea: ['0.5', '1.0', '1.5', '2.0', '2.5'],
  plantGrade: ['Grade (G1)', 'Grade (G2)', 'Grade (G3)', 'Not Mentions'],
  cropCategory: ['Vegetable', 'Fruit', 'Spice', 'Others'],
  scientificName: ['Daucus carota', 'Solanum lycopersicum', 'Phaseolus vulgaris', 'Brassica oleracea'],
  cropFamily: ['Apiaceae', 'Solanaceae', 'Fabaceae', 'Brassicaceae'],
  cropClassification: ['Root Crop', 'Fruiting Vegetable', 'Legume', 'Leafy Vegetable'],
  speciesVariety: ['Ooty Carrot', 'Nantes', 'Pusa Kesar', 'Roma'],
  suitableSeason: ['Kharif', 'Rabi', 'Zaid', 'All Seasons'],
  suitableZone: [],
  suitableSoil: ['Loam', 'Black Clay', 'Forest Loam'],
  gradeSupported: ['Grade (G1)', 'Grade (G2)', 'Grade (G3)', 'Not Mentions'],
  livestockType: ['Cattle', 'Poultry', 'Goat', 'Sheep'],
  livestockId: [],
  livestockSpecies: ['Cow', 'Buffalo', 'Goat', 'Hen'],
  livestockGender: ['Female', 'Male'],
  sourceFarm: [],
  organicStatus: ['Certified Organic', 'In Conversion', 'Conventional'],
  feedPlan: ['Morning fodder + mineral mix', 'Twice daily silage', 'Free range + grain'],
  feedType: ['Green Napier Grass', 'Dry Hay', 'Silage', 'Concentrate Feed'],
  feedSource: ['On-farm grown', 'Local Co-op', 'Organic Supplier'],
  prodType: ['Milk', 'Eggs', 'Manure', 'Wool'],
  prodSection: ['Morning Yield', 'Evening Yield', 'Daily Collection'],
  prodGenderUnit: ['lt', 'kg', 'pcs'],
  prodFat: ['3.8', '4.2', '4.5', '5.0'],
  qualityGrade: ['A+', 'A', 'B'],
  appearanceType: ['Normal', 'Rich Cream', 'Standard'],
  breedType: ['Jersey', 'HF Cross', 'Sahiwal', 'Gir', 'Malabari'],
  sireBull: [],
  breedingMethod: ['Artificial Insemination', 'Natural Service'],
  breedColor: ['Brown & White', 'Black & White', 'Dark Red'],
  inseminationType: ['Fresh Semen', 'Frozen Straws', 'Sorted Semen'],
  pregnancyCheckType: ['Palpation', 'Ultrasound', 'Milk Progesterone'],
  pregnancyResult: ['Positive', 'Negative', 'Pending Re-check'],
  examinationMethod: ['Rectal Examination', 'Ultrasound Scan'],
  calving: ['Normal', 'Assisted'],
  calvingOutcome: ['Live Calf', 'Twins', 'Stillborn'],
  deliveryType: ['Normal', 'C-Section', 'Assisted'],
  checkupType: ['Routine Checkup', 'Vaccination', 'Deworming', 'Emergency'],
  healthStatus: ['Healthy', 'Under Treatment', 'Recovering', 'Quarantine'],
  treatmentType: ['Preventive', 'Antibiotic', 'Deworming', 'Topical'],
  medicineType: ['Vaccine', 'Oral Suspension', 'Injectable', 'Herbal Supplement'],
  frequency: ['Once', 'Daily', 'Twice Daily', 'Weekly', 'Monthly'],
  symptomsObservations: ['None / Normal', 'Mild Fever', 'Reduced Appetite', 'Skin Rash'],
  examinationFindings: ['Normal Vitals', 'Elevated Temp', 'Dehydration'],
  diagnosis: ['Healthy', 'Seasonal Fever', 'Parasite Infection', 'Nutritional Deficiency'],
  treatmentRequired: ['No', 'Yes - Medication', 'Yes - Observation'],
  targetParasite: ['None', 'Ticks & Mites', 'Internal Worms', 'Liver Fluke'],
  administrationRoute: ['Oral', 'Intramuscular', 'Subcutaneous', 'Topical'],
  assetsType: ['Power Tiller', 'Sprayer', 'Tractor', 'Water Pump', 'Chaff Cutter'],
  assetCategory: ['Machinery', 'Equipment', 'Irrigation', 'Storage'],
  assetSources: ['Added by Farmer', 'Purchased New', 'Co-op Grant', 'Leased'],
};
