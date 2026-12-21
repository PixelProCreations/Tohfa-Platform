/**
 * Stage F fixtures: DEMO content for Input Management and Pest Management.
 *
 * EVERYTHING HERE IS DEMO DATA, to be replaced by the client's real input catalogue, the
 * agronomist-approved crop reference values and the client's own pest guidance. It exists so the
 * admin and farmer screens show realistic rows. The marks that make it findable and removable:
 *   - every approved input's code starts with `DEMO-` and its referenceNote starts with `DEMO DATA`;
 *   - every crop reference note says `Demo value - replace with the agronomist-approved reference`;
 *   - every treatment guide's safety note ends with `(DEMO guide)`; every weather note ends `(DEMO)`.
 *
 * Numbers, and where they come from (no number is invented to look precise):
 *   - Input N/P/K % are round midpoints of COMMONLY PUBLISHED typical ranges for the material
 *     (P as P2O5, K as K2O, the usual Indian fertiliser convention). They are left null where the
 *     material has no meaningful or stable N/P/K (microbial cultures, farm-made ferments, botanical
 *     and microbial pesticides, seaweed extract used as a biostimulant).
 *   - The dosage texts of the five inputs the farmer app shipped are the app's own guidance strings
 *     (farmer.logFertigation.dosage.*), so the admin catalogue and the app agree.
 *   - Crop reference values are round numbers in the commonly published recommendation ranges,
 *     in kg of nutrient per hectare per crop cycle (BR-307), and are marked demo.
 *   - PHI is 0 for every organic input except neem oil (3 days, the waiting period commonly
 *     printed for azadirachtin sprays on vegetables).
 *
 * Dates are OFFSETS from today in Asia/Kolkata (`daysAgo`, `inDays`), never calendar dates, so the
 * data never looks stale; ids never depend on a date, so a later re-run finds the same rows.
 */

export type DemoInputType = 'FERTILIZER' | 'MANURE' | 'BIO_INPUT' | 'PESTICIDE';
export type DemoUnit = 'KG' | 'LITRE';

export interface DemoApprovedInput {
  /** `DEMO-...`: the re-run key (with the name), and what makes a demo row easy to find. */
  code: string;
  name: string;
  category: string;
  subcategory?: string;
  manufacturer: string;
  composition: string;
  dosage: string;
  /** A seeded APPLICATION_METHOD catalog option name (migration 0257). */
  applicationMethod: string;
  inputType: DemoInputType;
  defaultUnit: DemoUnit;
  phiDays: number;
  /** Null when the material has no meaningful N/P/K (see the file header). */
  npk: { n: number; p: number; k: number } | null;
  applicableCrops: string[];
  /** Why the N/P/K is what it is; becomes part of the referenceNote. */
  npkNote: string;
}

const FARM_MADE = 'Farm-made';
const TYPICAL = 'N-P-K: typical published value (round midpoint of the published range; P as P2O5, K as K2O).';

export const STAGE_F_INPUTS: readonly DemoApprovedInput[] = [
  // The five the farmer app shipped (fertigationCatalogue.ts), same names, types and methods.
  {
    code: 'DEMO-VERMICOMPOST',
    name: 'Vermicompost',
    category: 'Organic manure',
    manufacturer: FARM_MADE,
    composition: 'Earthworm castings from decomposed cow dung and crop residue.',
    dosage: '2 kg per plant, worked into the root zone before watering.',
    applicationMethod: 'Drench',
    inputType: 'MANURE',
    defaultUnit: 'KG',
    phiDays: 0,
    npk: { n: 1.5, p: 1.0, k: 1.0 },
    applicableCrops: [],
    npkNote: TYPICAL,
  },
  {
    code: 'DEMO-PANCHAGAVYA',
    name: 'Panchagavya',
    category: 'Bio-input',
    subcategory: 'Fermented growth promoter',
    manufacturer: FARM_MADE,
    composition: 'Fermented cow dung, cow urine, milk, curd and ghee with jaggery and banana.',
    dosage: '30 ml per L of water, spray every 15 days.',
    applicationMethod: 'Foliar spray',
    inputType: 'BIO_INPUT',
    defaultUnit: 'LITRE',
    phiDays: 0,
    npk: null,
    applicableCrops: [],
    npkNote: 'No N-P-K set: a microbial ferment whose nutrient content is small and varies batch to batch.',
  },
  {
    code: 'DEMO-JEEVAMRUTHA',
    name: 'Jeevamrutha',
    category: 'Bio-input',
    subcategory: 'Microbial culture',
    manufacturer: FARM_MADE,
    composition: 'Cow dung, cow urine, jaggery, pulse flour and a handful of field soil, fermented 2-7 days.',
    dosage: '200 L per acre through irrigation water.',
    applicationMethod: 'Drip irrigation',
    inputType: 'BIO_INPUT',
    defaultUnit: 'LITRE',
    phiDays: 0,
    npk: null,
    applicableCrops: [],
    npkNote: 'No N-P-K set: a microbial culture for soil biology, not a nutrient source.',
  },
  {
    code: 'DEMO-BONE-MEAL',
    name: 'Bone meal',
    category: 'Organic fertilizer',
    manufacturer: 'DEMO Organic Inputs Co.',
    composition: 'Steamed and ground animal bone.',
    dosage: '100 g per sq. meter worked into soil.',
    applicationMethod: 'Soil incorporation',
    inputType: 'FERTILIZER',
    defaultUnit: 'KG',
    phiDays: 0,
    npk: { n: 3.5, p: 22.5, k: 0 },
    applicableCrops: [],
    npkNote: TYPICAL,
  },
  {
    // The farmer app and the stage-A history log it under this name, so the catalogue keeps it.
    code: 'DEMO-TRICHODERMA',
    name: 'Trichoderma drench',
    category: 'Bio-fungicide',
    manufacturer: 'DEMO Biocontrol Lab',
    composition: 'Trichoderma viride, talc-based formulation.',
    dosage: '5 g per L of water around collar region.',
    applicationMethod: 'Root drench',
    inputType: 'BIO_INPUT',
    defaultUnit: 'KG',
    phiDays: 0,
    npk: null,
    applicableCrops: [],
    npkNote: 'No N-P-K set: a beneficial fungus, not a nutrient source.',
  },
  // Further common organic inputs.
  {
    code: 'DEMO-NEEM-CAKE',
    name: 'Neem cake',
    category: 'Organic manure',
    manufacturer: 'DEMO Organic Inputs Co.',
    composition: 'De-oiled neem seed kernel cake, powdered.',
    dosage: '250 kg per acre, worked into the beds before planting or at first weeding.',
    applicationMethod: 'Soil incorporation',
    inputType: 'MANURE',
    defaultUnit: 'KG',
    phiDays: 0,
    npk: { n: 5.0, p: 1.0, k: 1.5 },
    applicableCrops: [],
    npkNote: TYPICAL,
  },
  {
    code: 'DEMO-FYM',
    name: 'Farmyard manure (cow dung)',
    category: 'Organic manure',
    manufacturer: FARM_MADE,
    composition: 'Well-rotted cow dung with bedding and farm waste, composted 3-4 months.',
    dosage: '5 tonnes per acre, spread and ploughed in before planting.',
    applicationMethod: 'Broadcasting',
    inputType: 'MANURE',
    defaultUnit: 'KG',
    phiDays: 0,
    npk: { n: 0.5, p: 0.2, k: 0.5 },
    applicableCrops: [],
    npkNote: TYPICAL,
  },
  {
    code: 'DEMO-ROCK-PHOSPHATE',
    name: 'Rock phosphate',
    category: 'Mineral fertilizer (organic permitted)',
    manufacturer: 'DEMO Minerals Ltd.',
    composition: 'Finely ground natural phosphate rock.',
    dosage: '100 kg per acre mixed with compost, at planting.',
    applicationMethod: 'Soil incorporation',
    inputType: 'FERTILIZER',
    defaultUnit: 'KG',
    phiDays: 0,
    npk: { n: 0, p: 20, k: 0 },
    applicableCrops: [],
    npkNote: TYPICAL,
  },
  {
    code: 'DEMO-WOOD-ASH',
    name: 'Wood ash',
    category: 'Organic fertilizer',
    manufacturer: FARM_MADE,
    composition: 'Sieved ash from untreated firewood.',
    dosage: '40 kg per acre dusted between rows; keep off the leaves.',
    applicationMethod: 'Broadcasting',
    inputType: 'FERTILIZER',
    defaultUnit: 'KG',
    phiDays: 0,
    npk: { n: 0, p: 1.5, k: 5.0 },
    applicableCrops: [],
    npkNote: `${TYPICAL} Ash varies widely with the wood burnt.`,
  },
  {
    code: 'DEMO-SEAWEED-EXTRACT',
    name: 'Seaweed extract',
    category: 'Bio-stimulant',
    manufacturer: 'DEMO Marine Organics',
    composition: 'Liquid extract of brown seaweed (Kappaphycus / Sargassum).',
    dosage: '3 ml per L of water, foliar spray every 15-20 days.',
    applicationMethod: 'Foliar spray',
    inputType: 'BIO_INPUT',
    defaultUnit: 'LITRE',
    phiDays: 0,
    npk: null,
    applicableCrops: [],
    npkNote: 'No N-P-K set: used as a bio-stimulant; its N-P-K is small and differs by product.',
  },
  {
    code: 'DEMO-FISH-AMINO-ACID',
    name: 'Fish amino acid',
    category: 'Bio-input',
    subcategory: 'Fermented nutrient',
    manufacturer: FARM_MADE,
    composition: 'Fish waste fermented with an equal weight of jaggery for 3-4 weeks, filtered.',
    dosage: '2 ml per L of water, through drip or as a spray every 10-15 days.',
    applicationMethod: 'Drip irrigation',
    inputType: 'BIO_INPUT',
    defaultUnit: 'LITRE',
    phiDays: 0,
    npk: null,
    applicableCrops: [],
    npkNote: 'No N-P-K set: a farm-made ferment with no stable published N-P-K.',
  },
  {
    code: 'DEMO-NEEM-OIL',
    name: 'Neem oil',
    category: 'Botanical pesticide',
    manufacturer: 'DEMO Botanicals',
    composition: 'Cold-pressed neem oil, azadirachtin 1500 ppm, with a natural emulsifier.',
    dosage: '3-5 ml per L of water with a few drops of soap; spray in the evening.',
    applicationMethod: 'Foliar spray',
    inputType: 'PESTICIDE',
    defaultUnit: 'LITRE',
    phiDays: 3,
    npk: null,
    applicableCrops: ['Carrot', 'Cabbage', 'Beans', 'Potato', 'Cauliflower'],
    npkNote: 'No N-P-K: a pesticide.',
  },
  {
    code: 'DEMO-BEAUVERIA',
    name: 'Beauveria bassiana',
    category: 'Bio-pesticide',
    manufacturer: 'DEMO Biocontrol Lab',
    composition: 'Beauveria bassiana spores, wettable powder.',
    dosage: '5 g per L of water, spray in the evening when humidity is high.',
    applicationMethod: 'Foliar spray',
    inputType: 'PESTICIDE',
    defaultUnit: 'KG',
    phiDays: 0,
    npk: null,
    applicableCrops: ['Cabbage', 'Cauliflower', 'Beans'],
    npkNote: 'No N-P-K: a microbial pesticide.',
  },
];

export const DEMO_INPUT_NOTE_PREFIX = 'DEMO DATA - replace with the client\'s approved catalogue.';

/** Two farmer requests for inputs that are not in the catalogue (BR-305): they stay PENDING. */
export interface DemoInputSuggestion {
  farmerKey: string;
  name: string;
  inputType: DemoInputType;
  manufacturer: string;
  composition: string;
  note: string;
}

export const STAGE_F_SUGGESTIONS: readonly DemoInputSuggestion[] = [
  {
    farmerKey: 'farmer-kotagiri',
    name: 'Moringa leaf extract',
    inputType: 'BIO_INPUT',
    manufacturer: FARM_MADE,
    composition: 'Fresh moringa leaves ground with water and filtered.',
    note: 'Farmers in our village spray it on beans as a growth tonic. Please add it to the list.',
  },
  {
    farmerKey: 'farmer-kil-kotagiri',
    name: 'Cow urine ferment',
    inputType: 'BIO_INPUT',
    manufacturer: FARM_MADE,
    composition: 'Desi cow urine fermented for 7 days with neem and custard apple leaves.',
    note: 'I use it against sucking pests on beans. I could not find it in the input list.',
  },
];

/**
 * BR-307 reference values, kg of nutrient per hectare per crop cycle. Keyed by crop_master.slug;
 * a crop the database does not have (e.g. tomato) is skipped with a log line.
 */
export interface DemoCropReference {
  cropSlug: string;
  soilPhMin: number;
  soilPhMax: number;
  nKgPerHa: number;
  pKgPerHa: number;
  kKgPerHa: number;
}

export const DEMO_REFERENCE_NOTE = 'Demo value - replace with the agronomist-approved reference.';

export const STAGE_F_CROP_REFERENCES: readonly DemoCropReference[] = [
  { cropSlug: 'carrot', soilPhMin: 6.0, soilPhMax: 7.0, nKgPerHa: 60, pKgPerHa: 50, kKgPerHa: 60 },
  { cropSlug: 'potato', soilPhMin: 5.0, soilPhMax: 6.5, nKgPerHa: 150, pKgPerHa: 80, kKgPerHa: 100 },
  { cropSlug: 'cabbage', soilPhMin: 6.0, soilPhMax: 6.5, nKgPerHa: 120, pKgPerHa: 60, kKgPerHa: 60 },
  { cropSlug: 'beetroot', soilPhMin: 6.0, soilPhMax: 7.5, nKgPerHa: 60, pKgPerHa: 80, kKgPerHa: 60 },
  { cropSlug: 'beans', soilPhMin: 6.0, soilPhMax: 7.0, nKgPerHa: 40, pKgPerHa: 60, kKgPerHa: 50 },
  { cropSlug: 'tomato', soilPhMin: 6.0, soilPhMax: 7.0, nKgPerHa: 100, pKgPerHa: 60, kKgPerHa: 60 },
];

/** BR-309 treatment guides. `pest` and `crop` are names; the stage resolves them to ids. */
export interface DemoTreatmentGuide {
  pest: string;
  /** crop_master.slug. */
  cropSlug: string;
  title: string;
  method: 'organic' | 'biological' | 'cultural' | 'preventive';
  summary: string;
  dosage: string;
  applicationSteps: string[];
  phiDays: number;
  safetyNotes: string;
  /** An approved input code from STAGE_F_INPUTS, or null when the guide uses no catalogued product. */
  inputCode: string | null;
  growingStage: string;
  frequency: string;
  restrictions: string;
}

const DEMO_GUIDE = '(DEMO guide)';

export const STAGE_F_GUIDES: readonly DemoTreatmentGuide[] = [
  {
    pest: 'Aphids',
    cropSlug: 'carrot',
    title: 'Neem oil spray for aphids on carrot',
    method: 'organic',
    summary: 'Neem oil smothers soft-bodied aphids and deters new colonies on carrot foliage.',
    dosage: '3-5 ml neem oil per litre of water with a few drops of soap',
    applicationSteps: [
      'Mix the soap into the water first, then add the neem oil and stir well.',
      'Spray the undersides of the leaves, where colonies sit.',
      'Repeat after 7 days if live aphids are still seen.',
    ],
    phiDays: 3,
    safetyNotes: `Wear gloves; keep the spray away from ponds. ${DEMO_GUIDE}`,
    inputCode: 'DEMO-NEEM-OIL',
    growingStage: 'Vegetative (3-8 weeks after sowing)',
    frequency: 'Every 7 days while colonies are seen',
    restrictions: 'Spray in the evening only; not in strong sun or on a crop under water stress.',
  },
  {
    pest: 'Diamondback Moth',
    cropSlug: 'cabbage',
    title: 'Beauveria bassiana spray for diamondback moth',
    method: 'biological',
    summary: 'A fungus that infects and kills diamondback moth larvae; works best in humid weather.',
    dosage: '5 g per litre of water',
    applicationSteps: [
      'Mix the powder in a little water to a paste, then dilute.',
      'Spray in the evening, covering the inner leaves where larvae feed.',
    ],
    phiDays: 0,
    safetyNotes: `Do not mix with chemical fungicides. ${DEMO_GUIDE}`,
    inputCode: 'DEMO-BEAUVERIA',
    growingStage: 'Head formation',
    frequency: 'Every 10 days, 2-3 sprays',
    restrictions: 'Not within 3 days of a copper or sulphur spray.',
  },
  {
    pest: 'Diamondback Moth',
    cropSlug: 'cabbage',
    title: 'Neem seed kernel extract (NSKE 5%) for diamondback moth',
    method: 'organic',
    summary: 'A farm-made neem extract that stops young larvae feeding; alternate it with Beauveria.',
    dosage: '50 g crushed neem kernel per litre of water, soaked overnight and filtered',
    applicationSteps: [
      'Soak the crushed kernels overnight in a cloth bag.',
      'Squeeze, filter and add a little soap before spraying.',
    ],
    phiDays: 0,
    safetyNotes: `Use the extract the same day it is made. ${DEMO_GUIDE}`,
    inputCode: null,
    growingStage: 'From transplanting to head formation',
    frequency: 'Every 7 days',
    restrictions: 'Do not store the extract for more than a day.',
  },
  {
    pest: 'Early Blight',
    cropSlug: 'potato',
    title: 'Trichoderma spray for early blight on potato',
    method: 'biological',
    summary: 'Trichoderma viride competes with the blight fungus on the leaf surface.',
    dosage: '5 g per litre of water',
    applicationSteps: [
      'Remove and destroy the worst-affected lower leaves first.',
      'Spray all foliage, lower leaves first.',
    ],
    phiDays: 0,
    safetyNotes: `Store the product in a cool, dry place. ${DEMO_GUIDE}`,
    inputCode: 'DEMO-TRICHODERMA',
    growingStage: 'From 30 days after planting',
    frequency: 'Every 10-15 days in misty or humid weather',
    restrictions: 'Not together with copper fungicides.',
  },
  {
    pest: 'Carrot Rust Fly',
    cropSlug: 'carrot',
    title: 'Crop cover and clean beds against carrot rust fly',
    method: 'cultural',
    summary: 'Keeps the egg-laying flies off the crop; no product needed.',
    dosage: 'Not applicable',
    applicationSteps: [
      'Cover the beds with fine insect netting after sowing.',
      'Thin seedlings in the evening and remove the thinnings from the field.',
      'Rotate carrot to a different plot next season.',
    ],
    phiDays: 0,
    safetyNotes: `Lift the netting only for weeding. ${DEMO_GUIDE}`,
    inputCode: null,
    growingStage: 'Sowing to harvest',
    frequency: 'Netting stays on all season',
    restrictions: 'None.',
  },
  {
    pest: 'Powdery Mildew',
    cropSlug: 'beetroot',
    title: 'Diluted milk spray for powdery mildew on beetroot',
    method: 'organic',
    summary: 'A milk spray slows the white powdery growth on beetroot leaves.',
    dosage: '1 part raw cow milk to 9 parts water',
    applicationSteps: ['Spray both sides of the leaves on a sunny morning.'],
    phiDays: 0,
    safetyNotes: `Make the mix fresh each time. ${DEMO_GUIDE}`,
    inputCode: null,
    growingStage: 'Leaf development',
    frequency: 'Every 7-10 days at first signs',
    restrictions: 'Not in the evening: wet leaves overnight favour other diseases.',
  },
  {
    pest: 'Damping-off',
    cropSlug: 'cabbage',
    title: 'Trichoderma seed and nursery treatment against damping-off',
    method: 'preventive',
    summary: 'Treating the seed and the nursery bed protects cabbage seedlings from damping-off.',
    dosage: '4 g per kg of seed; 5 g per litre for the nursery drench',
    applicationSteps: [
      'Coat the seed with Trichoderma powder and dry it in the shade before sowing.',
      'Drench the nursery bed once after sowing.',
    ],
    phiDays: 0,
    safetyNotes: `Use treated seed within a day. ${DEMO_GUIDE}`,
    inputCode: 'DEMO-TRICHODERMA',
    growingStage: 'Seed and nursery',
    frequency: 'Once, before sowing',
    restrictions: 'Do not treat the same seed with a chemical fungicide.',
  },
];

/** BR-310 weather risk notes: valid from yesterday to 7 days ahead, as of the run date. */
export interface DemoWeatherNote {
  region: string;
  note: string;
  riskLevel: string;
}

export const WEATHER_NOTE_VALID_FROM_DAYS_AGO = 1;
export const WEATHER_NOTE_VALID_DAYS_AHEAD = 7;

export const STAGE_F_WEATHER_NOTES: readonly DemoWeatherNote[] = [
  {
    region: 'Nilgiris',
    note:
      'Cool, misty mornings this week favour early blight on potato and powdery mildew on beetroot. ' +
      'Check the lower leaves every 2-3 days and remove infected leaves. (DEMO)',
    riskLevel: 'High',
  },
  {
    region: 'Kotagiri',
    note:
      'Dry, sunny afternoons expected: watch cabbage and cauliflower for diamondback moth and aphid ' +
      'build-up, and keep pheromone traps in place. (DEMO)',
    riskLevel: 'Medium',
  },
  {
    region: 'Gudalur',
    note:
      'Light rain likely mid-week: avoid foliar sprays within 6 hours of rain and clear drainage ' +
      'channels in nursery beds to prevent damping-off. (DEMO)',
    riskLevel: 'Low',
  },
];

// ------------------------------------------------------------------ farmer activity

/** A demo planting from stage A, found by farmer key + plot name + crop slug (GROWING only). */
export interface DemoCropRef {
  farmerKey: string;
  plotName: string;
  cropSlug: string;
}

export const CARROT_KOTAGIRI: DemoCropRef = { farmerKey: 'farmer-kotagiri', plotName: 'Upper terrace', cropSlug: 'carrot' };
export const CABBAGE_KOTAGIRI: DemoCropRef = { farmerKey: 'farmer-kotagiri', plotName: 'Lower terrace', cropSlug: 'cabbage' };
export const POTATO_KOTAGIRI: DemoCropRef = { farmerKey: 'farmer-kotagiri', plotName: 'Stream field', cropSlug: 'potato' };
export const BEANS_KIL_KOTAGIRI: DemoCropRef = { farmerKey: 'farmer-kil-kotagiri', plotName: 'Bean terrace', cropSlug: 'beans' };

/**
 * One crop-input log. The input's name, N/P/K % and (when the row gives none) unit are copied from
 * the live approved input at run time, exactly as the farmer app fills them when the farmer picks
 * the input. `notes` is unique within a crop: with the input name it is the re-run key.
 */
export interface DemoCropInputLog {
  crop: DemoCropRef;
  inputCode: string;
  inputType: 'FERTIGATION' | 'PESTICIDE' | 'BIO_INPUT';
  daysAgo: number;
  quantity: number;
  unit: DemoUnit;
  applicationMethod: string;
  /** An INPUT_PURPOSE code (migration 0257). */
  purpose: string;
  targetPest?: string;
  notes: string;
}

export const STAGE_F_CROP_INPUTS: readonly DemoCropInputLog[] = [
  // Carrot, Upper terrace (1.2 ac)
  { crop: CARROT_KOTAGIRI, inputCode: 'DEMO-NEEM-CAKE', inputType: 'FERTIGATION', daysAgo: 49, quantity: 100, unit: 'KG', applicationMethod: 'Soil incorporation', purpose: 'SOIL_FERTILITY', notes: 'Neem cake worked into the beds at first weeding.' },
  { crop: CARROT_KOTAGIRI, inputCode: 'DEMO-VERMICOMPOST', inputType: 'FERTIGATION', daysAgo: 35, quantity: 250, unit: 'KG', applicationMethod: 'Soil incorporation', purpose: 'GENERAL_NUTRITION', notes: 'Vermicompost top dressing between the rows.' },
  { crop: CARROT_KOTAGIRI, inputCode: 'DEMO-JEEVAMRUTHA', inputType: 'FERTIGATION', daysAgo: 28, quantity: 200, unit: 'LITRE', applicationMethod: 'Drip irrigation', purpose: 'GENERAL_NUTRITION', notes: 'Jeevamrutha with the morning irrigation.' },
  { crop: CARROT_KOTAGIRI, inputCode: 'DEMO-NEEM-OIL', inputType: 'PESTICIDE', daysAgo: 20, quantity: 1, unit: 'LITRE', applicationMethod: 'Foliar spray', purpose: 'PEST_PREVENTION', targetPest: 'Aphids', notes: 'Neem oil spray on rows with early aphid colonies.' },
  { crop: CARROT_KOTAGIRI, inputCode: 'DEMO-WOOD-ASH', inputType: 'FERTIGATION', daysAgo: 10, quantity: 40, unit: 'KG', applicationMethod: 'Broadcasting', purpose: 'SOIL_FERTILITY', notes: 'Wood ash dusted between rows for root bulking.' },
  // Cabbage, Lower terrace (1.4 ac)
  { crop: CABBAGE_KOTAGIRI, inputCode: 'DEMO-VERMICOMPOST', inputType: 'FERTIGATION', daysAgo: 54, quantity: 300, unit: 'KG', applicationMethod: 'Soil incorporation', purpose: 'GENERAL_NUTRITION', notes: 'Vermicompost in the planting pits.' },
  { crop: CABBAGE_KOTAGIRI, inputCode: 'DEMO-BONE-MEAL', inputType: 'FERTIGATION', daysAgo: 52, quantity: 50, unit: 'KG', applicationMethod: 'Soil incorporation', purpose: 'SOIL_FERTILITY', notes: 'Bone meal mixed into the beds after transplanting.' },
  { crop: CABBAGE_KOTAGIRI, inputCode: 'DEMO-PANCHAGAVYA', inputType: 'FERTIGATION', daysAgo: 35, quantity: 3, unit: 'LITRE', applicationMethod: 'Foliar spray', purpose: 'GENERAL_NUTRITION', notes: 'First Panchagavya spray.' },
  { crop: CABBAGE_KOTAGIRI, inputCode: 'DEMO-PANCHAGAVYA', inputType: 'FERTIGATION', daysAgo: 21, quantity: 3, unit: 'LITRE', applicationMethod: 'Foliar spray', purpose: 'GENERAL_NUTRITION', notes: 'Second Panchagavya spray, 15 days after the first.' },
  { crop: CABBAGE_KOTAGIRI, inputCode: 'DEMO-BEAUVERIA', inputType: 'PESTICIDE', daysAgo: 14, quantity: 1, unit: 'KG', applicationMethod: 'Foliar spray', purpose: 'PEST_PREVENTION', targetPest: 'Diamondback Moth', notes: 'Beauveria spray for diamondback moth larvae.' },
  { crop: CABBAGE_KOTAGIRI, inputCode: 'DEMO-NEEM-OIL', inputType: 'PESTICIDE', daysAgo: 6, quantity: 1, unit: 'LITRE', applicationMethod: 'Foliar spray', purpose: 'PEST_PREVENTION', targetPest: 'Diamondback Moth', notes: 'Follow-up neem oil spray on the heads.' },
  // Potato, Stream field (1.7 ac)
  { crop: POTATO_KOTAGIRI, inputCode: 'DEMO-FYM', inputType: 'FERTIGATION', daysAgo: 56, quantity: 2000, unit: 'KG', applicationMethod: 'Broadcasting', purpose: 'SOIL_FERTILITY', notes: 'Farmyard manure spread before the ridges were made.' },
  { crop: POTATO_KOTAGIRI, inputCode: 'DEMO-ROCK-PHOSPHATE', inputType: 'FERTIGATION', daysAgo: 56, quantity: 100, unit: 'KG', applicationMethod: 'Soil incorporation', purpose: 'SOIL_FERTILITY', notes: 'Rock phosphate mixed with the manure in the furrows.' },
  { crop: POTATO_KOTAGIRI, inputCode: 'DEMO-NEEM-CAKE', inputType: 'FERTIGATION', daysAgo: 40, quantity: 150, unit: 'KG', applicationMethod: 'Soil incorporation', purpose: 'SOIL_FERTILITY', notes: 'Neem cake at earthing up.' },
  { crop: POTATO_KOTAGIRI, inputCode: 'DEMO-TRICHODERMA', inputType: 'BIO_INPUT', daysAgo: 3, quantity: 1, unit: 'KG', applicationMethod: 'Foliar spray', purpose: 'DISEASE_CONTROL', targetPest: 'Early Blight', notes: 'Trichoderma spray after early blight spots appeared.' },
  // Beans, Bean terrace (0.9 ac)
  { crop: BEANS_KIL_KOTAGIRI, inputCode: 'DEMO-VERMICOMPOST', inputType: 'FERTIGATION', daysAgo: 38, quantity: 150, unit: 'KG', applicationMethod: 'Soil incorporation', purpose: 'GENERAL_NUTRITION', notes: 'Vermicompost along the rows at sowing.' },
  { crop: BEANS_KIL_KOTAGIRI, inputCode: 'DEMO-FISH-AMINO-ACID', inputType: 'FERTIGATION', daysAgo: 21, quantity: 2, unit: 'LITRE', applicationMethod: 'Drip irrigation', purpose: 'FLOWERING_BOOSTER', notes: 'Fish amino acid through the drip before flowering.' },
  { crop: BEANS_KIL_KOTAGIRI, inputCode: 'DEMO-SEAWEED-EXTRACT', inputType: 'FERTIGATION', daysAgo: 12, quantity: 1, unit: 'LITRE', applicationMethod: 'Foliar spray', purpose: 'FLOWERING_BOOSTER', notes: 'Seaweed extract spray at first flowers.' },
  { crop: BEANS_KIL_KOTAGIRI, inputCode: 'DEMO-NEEM-OIL', inputType: 'PESTICIDE', daysAgo: 8, quantity: 0.5, unit: 'LITRE', applicationMethod: 'Foliar spray', purpose: 'PEST_PREVENTION', targetPest: 'Aphids', notes: 'Neem oil on aphid patches at the shoot tips.' },
];

/** A farmer's pest report. `key` names it for the logs and reminders below. */
export interface DemoPestDetection {
  key: string;
  crop: DemoCropRef;
  pestName: string;
  /** Picked from the library by the farmer (a pest_library name), or null (typed in). */
  libraryPest: string | null;
  severity: 'High' | 'Medium' | 'Low';
  daysAgo: number;
  notes: string;
  /** Resolved by the farmer (resolutionEffective true) after the treatments below. */
  resolve: boolean;
  /** Admin triage (TOHFA Admin, farmer.pest.review): attaches the library entry and advice. */
  triage: { libraryPest: string; adminRecommendedTreatment: string; adminReviewNote: string } | null;
}

export const STAGE_F_DETECTIONS: readonly DemoPestDetection[] = [
  {
    key: 'cabbage-dbm',
    crop: CABBAGE_KOTAGIRI,
    pestName: 'Diamondback Moth',
    libraryPest: 'Diamondback Moth',
    severity: 'Medium',
    daysAgo: 18,
    notes: 'Small holes in the outer leaves; green larvae under the leaves on about 1 in 10 plants.',
    resolve: true,
    triage: null,
  },
  {
    key: 'potato-blight',
    crop: POTATO_KOTAGIRI,
    pestName: 'Brown spots on lower leaves',
    libraryPest: null,
    severity: 'High',
    daysAgo: 5,
    notes: 'Brown ring-like spots on the lower leaves after the misty mornings; spreading upwards.',
    resolve: false,
    triage: {
      libraryPest: 'Early Blight',
      adminRecommendedTreatment: 'Trichoderma viride spray, 5 g per litre, every 10-15 days; remove the infected lower leaves first.',
      adminReviewNote: 'Matches early blight. Keep it Ongoing until the new leaves stay clean.',
    },
  },
  {
    key: 'beans-aphids',
    crop: BEANS_KIL_KOTAGIRI,
    pestName: 'Aphids',
    libraryPest: 'Aphids',
    severity: 'Low',
    daysAgo: 9,
    notes: 'Black aphid colonies on a few shoot tips at the terrace edge.',
    resolve: false,
    triage: null,
  },
];

export interface DemoTreatmentLog {
  detectionKey: string;
  category: 'Pest' | 'Disease';
  treatment: string;
  intervalDays: number;
  phiDays: number;
  daysAgo: number;
}

export const STAGE_F_TREATMENT_LOGS: readonly DemoTreatmentLog[] = [
  { detectionKey: 'cabbage-dbm', category: 'Pest', treatment: 'Beauveria bassiana spray', intervalDays: 10, phiDays: 0, daysAgo: 14 },
  { detectionKey: 'beans-aphids', category: 'Pest', treatment: 'Neem oil spray', intervalDays: 7, phiDays: 3, daysAgo: 8 },
  { detectionKey: 'potato-blight', category: 'Disease', treatment: 'Trichoderma viride spray', intervalDays: 12, phiDays: 0, daysAgo: 3 },
];

export interface DemoReminder {
  detectionKey: string;
  title: string;
  targetPest: string;
  /** Negative: overdue (in the past). */
  dueInDays: number;
  repeatInterval: 'ONE_TIME' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';
  notes: string;
  /** Marked Completed by the farmer. */
  complete: boolean;
}

export const STAGE_F_REMINDERS: readonly DemoReminder[] = [
  { detectionKey: 'beans-aphids', title: 'Second neem oil spray on beans', targetPest: 'Aphids', dueInDays: -1, repeatInterval: 'ONE_TIME', notes: 'Check the shoot tips first; spray only where aphids are still live.', complete: false },
  { detectionKey: 'potato-blight', title: 'Trichoderma spray for early blight', targetPest: 'Early Blight', dueInDays: 9, repeatInterval: 'BIWEEKLY', notes: 'Remove spotted lower leaves before spraying.', complete: false },
  { detectionKey: 'cabbage-dbm', title: 'Check pheromone traps for diamondback moth', targetPest: 'Diamondback Moth', dueInDays: -7, repeatInterval: 'WEEKLY', notes: 'Count moths per trap and replace lures monthly.', complete: true },
];
