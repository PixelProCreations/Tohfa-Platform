/**
 * The curated crop-detail data for the 30 reference crops of db/seed/001_reference.sql, written
 * into `crop_master` and `crop_milestone_templates` by `pnpm --filter @tohfa/api seed:crop-details`
 * (cropDetailsSeed.ts).
 *
 * WHERE IT COMES FROM: desk research on 2026-12-09 (TNAU Agritech, HRS Ooty, the Nilgiris
 * horticulture department, the Coffee Board, Wikipedia, FAO storage tables). The sources, the
 * confidence of every value, the perennials' planting-to-first-harvest (gestation) days and the
 * season notes are in docs/crop-data-sources.md, which also marks what still NEEDS REVIEW: every
 * Tamil name (no native speaker has checked them), every stage-day split (no source gives per-stage
 * durations; only the totals are anchored) and each crop's low-confidence fields.
 *
 * Representation (the same one the admin crop form writes through POST/PATCH /admin/crop-master):
 *   - suitableZones are `zones.name` labels ("Ooty Zone", ...); suitableSoils are plain labels.
 *   - expectedHarvestDays is written to the TEXT column `duration_days` as "<n> days", the only
 *     shape the form's Harvest days field reads back (cropFormLogic.ts harvestDaysFromText).
 *   - stageDays are days spent IN each stage of `growthPatternKey`'s stages, in the pattern's
 *     order (migration 0228); they sum to expectedHarvestDays. For a perennial, expectedHarvestDays
 *     is the cycle of an ESTABLISHED crop (e.g. flowering to harvest), not planting to first crop.
 *   - supportedGrades are BR-265 sellable grades only.
 *
 * Season is deliberately absent: crop_master.season_months is not written by the seed (the research
 * disagrees with it for pear, potato and passion fruit; that is the owner's call, see the doc).
 */
import type { SupportedGrade } from '../../modules/crops/crops.schema.js';

export interface CropDetailSpec {
  /** crop_master.slug the row is matched by; never written. */
  slug: string;
  nameTa: string;
  family: string;
  classification: string;
  variety: string;
  suitableZones: readonly string[];
  suitableSoils: readonly string[];
  /** Days to the first harvest (annuals) or of one established cycle (perennials). */
  expectedHarvestDays: number;
  storageTemp: string;
  description: string;
  supportedGrades: readonly SupportedGrade[];
  /** A crop_growth_patterns.key (BR-264); its stage names become the template's stage names. */
  growthPatternKey: string;
  /** Days in each of the pattern's stages, in the pattern's order. */
  stageDays: readonly number[];
}

/**
 * The only botanical names the seed changes, and it OVERWRITES them (owner-approved 2026-12-09):
 * the Nilgiris "orange" is mandarin, the plum grown there is the Japanese plum, and the local
 * "spinach" is palak. No other botanical_name is touched.
 */
export const BOTANICAL_NAME_CORRECTIONS: Readonly<Record<string, string>> = {
  orange: 'Citrus reticulata',
  plum: 'Prunus salicina',
  spinach: 'Beta vulgaris var. bengalensis',
};

export const CROP_DETAILS: readonly CropDetailSpec[] = [
  {
    slug: 'carrot',
    nameTa: 'கேரட்',
    family: 'Apiaceae',
    classification: 'Root Crop',
    variety: 'Ooty 1',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Sandy Loam', 'Forest Loam'],
    expectedHarvestDays: 110,
    storageTemp: '0-2°C',
    description:
      'Carrot is a cool-season root vegetable that needs deep, loose loamy soil and develops best colour at 15-20°C. TNAU states it can be grown throughout the year above 1500 m with assured irrigation.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'root_bulb',
    stageDays: [3, 10, 30, 45, 12, 10],
  },
  {
    slug: 'potato',
    nameTa: 'உருளைக்கிழங்கு',
    family: 'Solanaceae',
    classification: 'Tuber',
    variety: 'Kufri Jyoti',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Forest Loam', 'Sandy Loam', 'Red Loam'],
    expectedHarvestDays: 110,
    storageTemp: '4-7°C',
    description:
      'Potato is a cool-season tuber crop grown from seed tubers planted on ridges in friable, well-drained soil. In the Nilgiris it is planted in the irrigated (Jan-Feb), main summer (Mar-May) and autumn (Aug-Sep) seasons.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'tuber',
    stageDays: [2, 12, 18, 10, 38, 20, 10],
  },
  {
    slug: 'cabbage',
    nameTa: 'முட்டைகோஸ்',
    family: 'Brassicaceae',
    classification: 'Cole Crop',
    variety: 'Quisto',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Forest Loam', 'Sandy Loam', 'Red Loam'],
    expectedHarvestDays: 150,
    storageTemp: '0-2°C',
    description:
      'Cabbage is a cool-season cole crop raised from nursery seedlings transplanted at about 45 cm spacing, tolerating soils from sandy loam to clay at pH 5.5-6.5. TNAU lists Quisto as the hill variety and a hill crop duration of 150 days.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'leaf_head',
    stageDays: [35, 5, 15, 45, 40, 10],
  },
  {
    slug: 'cauliflower',
    nameTa: 'காலிஃபிளவர்',
    family: 'Brassicaceae',
    classification: 'Cole Crop',
    variety: 'Ooty 1',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Forest Loam', 'Sandy Loam'],
    expectedHarvestDays: 120,
    storageTemp: '0-2°C',
    description:
      'Cauliflower is a cool, moist-climate cole crop grown for its curd in deep, well-drained loamy soil of pH 5.5-6.6 rich in organic matter. Cauliflower Ooty 1 was released by TNAU HRS Ooty in 1998.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'leaf_head',
    stageDays: [30, 5, 10, 35, 30, 10],
  },
  {
    slug: 'beetroot',
    nameTa: 'பீட்ரூட்',
    family: 'Amaranthaceae',
    classification: 'Root Crop',
    variety: 'Ooty 1',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Sandy Loam', 'Forest Loam', 'Red Loam'],
    expectedHarvestDays: 120,
    storageTemp: '0-2°C',
    description:
      'Beetroot is a cool-weather root vegetable that comes up well in friable soils of pH 6.0-7.0. TNAU lists Ooty 1, Crimson Globe, Detroit Dark Red and Red Ball as popular varieties.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'root_bulb',
    stageDays: [3, 10, 30, 50, 17, 10],
  },
  {
    slug: 'radish',
    nameTa: 'முள்ளங்கி',
    family: 'Brassicaceae',
    classification: 'Root Crop',
    variety: 'White Icicle',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Sandy Loam', 'Loam', 'Forest Loam'],
    expectedHarvestDays: 45,
    storageTemp: '0-2°C',
    description:
      'Radish is a fast-growing cool-season root vegetable that forms its best roots at about 15°C in sandy loam rich in organic matter. TNAU recommends White Icicle, Scarlet Globe and Rapid Red White Tipped for the hills.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'root_bulb',
    stageDays: [2, 5, 12, 18, 4, 4],
  },
  {
    slug: 'garlic',
    nameTa: 'பூண்டு',
    family: 'Amaryllidaceae',
    classification: 'Bulb',
    variety: 'Ooty 1',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Forest Loam', 'Sandy Loam'],
    expectedHarvestDays: 120,
    storageTemp: '0-2°C',
    description:
      'Garlic is a bulb crop grown at 1,200-2,000 m in the Nilgiris, needing a cool moist period during vegetative growth and well-drained, friable, organic-rich soil of pH 6-7. TNAU Ooty 1 (1991) and Ooty 2 are the Nilgiris-bred varieties.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'root_bulb',
    stageDays: [4, 10, 35, 50, 11, 10],
  },
  {
    slug: 'leek',
    nameTa: 'லீக்',
    family: 'Amaryllidaceae',
    classification: 'Bulb',
    variety: 'King Richard',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Sandy Loam', 'Forest Loam'],
    expectedHarvestDays: 120,
    storageTemp: '0-2°C',
    description:
      'Leek is a cool-season Allium grown for its long blanched leaf-sheath shaft, started in a seedbed and transplanted, in loose, well-drained, moist soil. It is listed among the exotic vegetables grown in the Nilgiris.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'root_bulb',
    stageDays: [4, 10, 40, 45, 11, 10],
  },
  {
    slug: 'celery',
    nameTa: 'செலரி',
    family: 'Apiaceae',
    classification: 'Leafy Vegetable',
    variety: 'Ooty 1',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Forest Loam', 'Laterite'],
    expectedHarvestDays: 115,
    storageTemp: '0-2°C',
    description:
      "Celery is grown for its leaf stalks and leaves and is raised from nursery-sown seedlings in the Nilgiris hills. TNAU's Ooty 1 selection is stated to be ready for harvest in about 115 days.",
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'leaf_head',
    stageDays: [70, 2, 8, 25, 5, 5],
  },
  {
    slug: 'lettuce',
    nameTa: 'லெட்டூஸ்',
    family: 'Asteraceae',
    classification: 'Leafy Vegetable',
    variety: 'Great Lakes',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Sandy Loam', 'Forest Loam'],
    expectedHarvestDays: 80,
    storageTemp: '0-2°C',
    description:
      'Lettuce is a cool-season leafy vegetable needing mean air temperatures of 10-20°C and well-drained fertile soil of about pH 6.0. Head types such as Iceberg and Great Lakes are the popular head lettuces in India, and the Nilgiris is a source of iceberg lettuce.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'leaf_head',
    stageDays: [25, 3, 7, 30, 10, 5],
  },
  {
    slug: 'broccoli',
    nameTa: 'ப்ரோக்கோலி',
    family: 'Brassicaceae',
    classification: 'Cole Crop',
    variety: 'Pusa KTS-1',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Sandy Loam', 'Loam', 'Forest Loam'],
    expectedHarvestDays: 100,
    storageTemp: '0°C',
    description:
      'Broccoli is a cool-weather cole crop grown for its green flower head, best at 12-20°C in fertile, moisture-retentive sandy to sandy loam soil of pH 6-6.8. It is listed among the exotic vegetables grown in the Nilgiris.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'leaf_head',
    stageDays: [25, 5, 10, 30, 20, 10],
  },
  {
    slug: 'peas',
    nameTa: 'பட்டாணி',
    family: 'Fabaceae',
    classification: 'Legume',
    variety: 'Ooty 1',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Forest Loam'],
    expectedHarvestDays: 75,
    storageTemp: '0-2°C',
    description:
      "Fresh garden peas are harvested as green pods from a cool-season legume. TNAU's Ooty 1 pea was released by the Ooty station in 2000 and is picked from about 75 days after sowing.",
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'pods',
    stageDays: [2, 8, 22, 15, 15, 7, 6],
  },
  {
    slug: 'beans',
    nameTa: 'பீன்ஸ்',
    family: 'Fabaceae',
    classification: 'Legume',
    variety: 'Ooty 1',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Forest Loam'],
    expectedHarvestDays: 70,
    storageTemp: '4-7°C',
    description:
      "Fresh green (French) beans are legume pods picked young from pole or bush plants. TNAU's Ooty 1 is a pole-type French bean released by the Ooty research station in 1999 with a stated duration of 80 days.",
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'pods',
    stageDays: [2, 8, 20, 13, 15, 7, 5],
  },
  {
    slug: 'spinach',
    nameTa: 'பாலக் கீரை',
    family: 'Amaranthaceae',
    classification: 'Leafy Vegetable',
    variety: 'Palak Ooty 1',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Sandy Loam', 'Forest Loam'],
    expectedHarvestDays: 45,
    storageTemp: '0-2°C',
    description:
      'Spinach (palak) is a quick-growing leafy green cut repeatedly for its leaves. The Ooty 1 palak selection is first picked about 45 days after sowing, then at about 15-day intervals.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'cut_greens',
    stageDays: [1, 6, 30, 4, 4],
  },
  {
    slug: 'coriander',
    nameTa: 'கொத்தமல்லி',
    family: 'Apiaceae',
    classification: 'Herb',
    variety: 'CO 3',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Forest Loam'],
    expectedHarvestDays: 35,
    storageTemp: '0-2°C',
    description:
      'Coriander is a fast annual herb grown for its fresh leaves and seed. For leaf use TNAU advises pulling the plants when they are 30-40 days old.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'cut_greens',
    stageDays: [1, 7, 22, 3, 2],
  },
  {
    slug: 'mint',
    nameTa: 'புதினா',
    family: 'Lamiaceae',
    classification: 'Herb',
    variety: 'MSS-1',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Forest Loam'],
    expectedHarvestDays: 150,
    storageTemp: '0-2°C',
    description:
      'Mint (spearmint) is a perennial herb propagated from rooted stem cuttings or root suckers and cut repeatedly for its leaves. TNAU states the first cutting comes about 5 months after planting, then at roughly 3-month intervals.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'cut_greens',
    stageDays: [5, 20, 115, 5, 5],
  },
  {
    slug: 'avocado',
    nameTa: 'வெண்ணெய்ப் பழம்',
    family: 'Lauraceae',
    classification: 'Fruit',
    variety: 'TKD.1',
    suitableZones: ['Gudalur Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Red Loam', 'Sandy Loam'],
    expectedHarvestDays: 210,
    storageTemp: '4-6°C',
    description:
      'Persea americana is an evergreen fruit tree grown from grafted plants in the Nilgiris. Fruit is picked mature but hard and softens only after harvest.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'perennial_tree',
    stageDays: [1, 30, 30, 30, 100, 19],
  },
  {
    slug: 'plum',
    nameTa: 'பிளம்ஸ்',
    family: 'Rosaceae',
    classification: 'Fruit',
    variety: 'Gaviota',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Laterite', 'Red Loam'],
    expectedHarvestDays: 120,
    storageTemp: '0-4°C',
    description:
      'Prunus salicina (Japanese plum) is a deciduous stone fruit tree grown at higher elevations in the Nilgiris. Fruit is perishable and is picked a few days before full maturity in several passes.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'perennial_tree',
    stageDays: [1, 20, 14, 25, 50, 10],
  },
  {
    slug: 'peach',
    nameTa: 'பீச்',
    family: 'Rosaceae',
    classification: 'Fruit',
    variety: 'Flordasun',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Laterite', 'Red Loam'],
    expectedHarvestDays: 120,
    storageTemp: '0-2°C',
    description:
      'Prunus persica is a deciduous stone fruit tree grown at higher elevations in the Nilgiris, using low-chill selections. Fruit is picked in several passes as it ripens.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'perennial_tree',
    stageDays: [1, 20, 14, 25, 50, 10],
  },
  {
    slug: 'pear',
    nameTa: 'பேரிக்காய்',
    family: 'Rosaceae',
    classification: 'Fruit',
    variety: 'Butter Pear Ooty 1',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Laterite', 'Red Loam'],
    expectedHarvestDays: 120,
    storageTemp: '0-4°C',
    description:
      'Pyrus communis is a deciduous pome fruit tree grown at high elevations in the Nilgiris. Fruit is picked firm before full ripeness and softens afterwards.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'perennial_tree',
    stageDays: [1, 20, 14, 25, 50, 10],
  },
  {
    slug: 'passion-fruit',
    nameTa: 'பேஷன் ஃப்ரூட்',
    family: 'Passifloraceae',
    classification: 'Fruit',
    variety: 'Ooty Purple',
    suitableZones: ['Coonoor Zone', 'Kotagiri Zone', 'Gudalur Zone'],
    suitableSoils: ['Sandy Loam', 'Loam'],
    expectedHarvestDays: 75,
    storageTemp: '7-10°C',
    description:
      'Passion fruit is a perennial climbing vine grown on trellises for its round, juicy-pulped fruit. Fruit takes roughly 60-90 days from flowering or fruit set to harvest, and vines begin fruiting about 9-10 months after planting.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'perennial_tree',
    stageDays: [1, 1, 7, 14, 50, 2],
  },
  {
    slug: 'strawberry',
    nameTa: 'ஸ்ட்ராபெர்ரி',
    family: 'Rosaceae',
    classification: 'Fruit',
    variety: 'Camarosa',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Sandy Loam'],
    expectedHarvestDays: 90,
    storageTemp: '0-2°C',
    description:
      'Strawberry is a low perennial herb grown as an annual from runners and picked as ripe berries. In the Nilgiris it is mostly grown under protected cultivation, with HRS Ooty trials planted in December.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'short_fruiting_cereal',
    stageDays: [2, 38, 10, 10, 28, 2],
  },
  {
    slug: 'orange',
    nameTa: 'ஆரஞ்சு',
    family: 'Rutaceae',
    classification: 'Fruit',
    variety: 'Coorg Mandarin',
    suitableZones: ['Coonoor Zone', 'Kotagiri Zone', 'Gudalur Zone'],
    suitableSoils: ['Loam', 'Red Loam'],
    expectedHarvestDays: 225,
    storageTemp: '5-8°C',
    description:
      'In the Nilgiris the citrus sold as orange is mainly mandarin (Citrus reticulata), a loose-skinned citrus grown on budded trees. Fruit matures in the cooler months after the mid-year flowering.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'perennial_tree',
    stageDays: [1, 30, 30, 34, 110, 20],
  },
  {
    slug: 'banana',
    nameTa: 'வாழைப்பழம்',
    family: 'Musaceae',
    classification: 'Fruit',
    variety: 'Virupakshi',
    suitableZones: ['Gudalur Zone'],
    suitableSoils: ['Loam', 'Red Loam'],
    expectedHarvestDays: 410,
    storageTemp: '13°C',
    description:
      'Banana is a large perennial herb propagated by suckers or tissue-culture plants; each plant fruits once and is replaced by a follower. Bunches are cut when fingers have filled and are ripened after harvest.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'short_fruiting_cereal',
    stageDays: [1, 279, 15, 35, 70, 10],
  },
  {
    slug: 'pepper',
    nameTa: 'மிளகு',
    family: 'Piperaceae',
    classification: 'Spice',
    variety: 'Karimunda',
    suitableZones: ['Gudalur Zone'],
    suitableSoils: ['Forest Loam', 'Loam', 'Laterite'],
    expectedHarvestDays: 210,
    storageTemp: 'Cool and dry, below 25°C',
    description:
      'Piper nigrum is a perennial climbing vine grown on live supports or shade trees; berries on the spikes are harvested when one or two turn red and then sun-dried until the skin turns black and wrinkled.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'perennial_tree',
    stageDays: [1, 20, 30, 50, 90, 19],
  },
  {
    slug: 'cardamom',
    nameTa: 'ஏலக்காய்',
    family: 'Zingiberaceae',
    classification: 'Spice',
    variety: 'Njallani',
    suitableZones: ['Gudalur Zone'],
    suitableSoils: ['Forest Loam', 'Loam'],
    expectedHarvestDays: 180,
    storageTemp: 'Cool and dry, below 25°C',
    description:
      'Elettaria cardamomum is a shade-loving perennial spice of the Western Ghats whose dried green capsules are the harvested product. Capsules are picked every 15 to 25 days at peak season and cured by drying.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'perennial_tree',
    stageDays: [1, 20, 40, 45, 60, 14],
  },
  {
    slug: 'millet',
    nameTa: 'கேழ்வரகு',
    family: 'Poaceae',
    classification: 'Cereal/Millet',
    variety: 'CO 13',
    suitableZones: ['Gudalur Zone'],
    suitableSoils: ['Red Loam', 'Sandy Loam'],
    expectedHarvestDays: 105,
    storageTemp: '10-15°C (dry grain)',
    description:
      'Finger millet (ragi, kezhvaragu) is a small-grained cereal grown rainfed and harvested as dry grain after about 95-110 days. In the Nilgiris it is now grown on very little land, mostly in the lower, drier parts of the district.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'short_fruiting_cereal',
    stageDays: [3, 37, 25, 15, 20, 5],
  },
  {
    slug: 'rajma',
    nameTa: 'ராஜ்மா',
    family: 'Fabaceae',
    classification: 'Legume',
    variety: 'Chintapalli Local',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone'],
    suitableSoils: ['Loam', 'Forest Loam'],
    expectedHarvestDays: 100,
    storageTemp: '10-15°C (dry)',
    description:
      'Rajma is the dry kidney bean, the mature seed of Phaseolus vulgaris harvested after the pods dry. It takes about 90-100 days from planting to harvest.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'pods',
    stageDays: [2, 8, 35, 15, 25, 10, 5],
  },
  {
    slug: 'tea',
    nameTa: 'தேயிலை',
    family: 'Theaceae',
    classification: 'Plantation Crop',
    variety: 'UPASI-9',
    suitableZones: ['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone', 'Gudalur Zone'],
    suitableSoils: ['Red Loam', 'Laterite', 'Loam'],
    expectedHarvestDays: 60,
    storageTemp: 'Cool and dry, below 25°C',
    description:
      'Camellia sinensis is an evergreen shrub kept pruned as a low bush, from which young shoots (two leaves and a bud) are plucked repeatedly through the year. Black tea is made by withering, rolling, oxidising and drying the leaf.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'cut_greens',
    stageDays: [1, 14, 30, 10, 5],
  },
  {
    slug: 'coffee',
    nameTa: 'காபி',
    family: 'Rubiaceae',
    classification: 'Plantation Crop',
    variety: 'S.795',
    suitableZones: ['Gudalur Zone'],
    suitableSoils: ['Forest Loam', 'Red Loam', 'Loam'],
    expectedHarvestDays: 210,
    storageTemp: 'Cool and dry, below 25°C',
    description:
      'Coffea arabica is a shade-grown perennial shrub whose ripe red cherries are hand-picked, processed and dried to green beans. In the Nilgiris it is grown at mid elevations, often with pepper, orange and banana as intercrops.',
    supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
    growthPatternKey: 'perennial_tree',
    stageDays: [1, 20, 14, 50, 100, 25],
  },
];
