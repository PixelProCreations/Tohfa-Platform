/**
 * Stage A crop-history fixtures: what each demo farmer recorded against each of their plantings.
 * One entry per crop of STAGE_A_FARMERS, keyed `<farmer key>/<plot name>/<crop slug>`; stage A
 * fails loudly when a crop has none, so a crop added to stageA.data.ts must get its history here.
 *
 * Dates are OFFSETS, never calendar dates, because the crop's own stored dates are the anchor (a
 * database seeded on an earlier day keeps its earlier dates):
 *   - `{ afterPlanting: n }`  n days after farm_crops.planted_on (annual crops),
 *   - `{ beforeEnd: n }`      n days before the end of the crop's GROWING window: the harvest day
 *                             for a HARVESTED crop, today for a GROWING one (perennials, whose
 *                             planting was years ago and whose recent seasonal work is what shows).
 * Every resolved date is clamped into planted_on .. window end (BR-42: activity on a GROWING crop).
 *
 * Diary pairs (`categoryKey` / `subActivityKey`) are rows of `diary_sub_activities` as shipped by
 * the migrations; the diary service re-checks each one against the live table (BR-42a). Within a
 * crop every sub-activity appears once: it is the natural key that makes a re-run skip it.
 *
 * Inputs use ONLY the farmer app's approved organic list (apps/mobile/.../fertigationCatalogue.ts
 * APPROVED_FERTIGATION_INPUTS: name, type, method), because `approved_inputs` ships empty and no
 * other reference rows exist. Like that list, no NPK percentage or cost is recorded: none has a
 * real source. Within a crop every input name appears once (the re-run natural key).
 *
 * Workers and wage rates are demo values (fake first names, plausible Nilgiris day rates expressed
 * per hour in paise); they are records of what was paid, not business thresholds.
 */

export type HistoryDay = { afterPlanting: number } | { beforeEnd: number };

export interface DemoWorker {
  name: string;
  role: string;
  hoursWorked: number;
  wageRatePaise: number;
  paymentStatus: 'PENDING' | 'PAID';
}

export interface DemoDiaryEntry {
  on: HistoryDay;
  categoryKey: string;
  subActivityKey: string;
  minutes: number;
  notes: string;
  /** The farmer app sends `{ irrigationMethod }` for irrigation entries; nothing else. */
  irrigationMethod?: 'DRIP' | 'SPRINKLER';
  workers?: DemoWorker[];
}

/** The farmer app's approved organic inputs (fertigationCatalogue.ts), as POSTed. */
export const APPROVED_ORGANIC_INPUTS = {
  vermicompost: { inputName: 'Vermicompost', inputType: 'MANURE' },
  panchagavya: { inputName: 'Panchagavya', inputType: 'BIO_INPUT' },
  jeevamrutha: { inputName: 'Jeevamrutha', inputType: 'BIO_INPUT' },
  boneMeal: { inputName: 'Bone meal', inputType: 'FERTILIZER' },
  trichoderma: { inputName: 'Trichoderma drench', inputType: 'BIO_INPUT' },
} as const;

export interface DemoInputApplication {
  on: HistoryDay;
  input: keyof typeof APPROVED_ORGANIC_INPUTS;
  quantity: number;
  unit: 'KG' | 'LITRE';
  /** One of the app's method values: Drench, Foliar spray, Drip irrigation, Soil incorporation, Broadcasting, Root drench. */
  applicationMethod: string;
  notes: string;
}

export interface DemoCropHistory {
  diary: DemoDiaryEntry[];
  inputs: DemoInputApplication[];
}

const MAN_DAY_RATE_PAISE = 7_500; // Rs 600 for an 8-hour day
const WOMAN_DAY_RATE_PAISE = 6_250; // Rs 500 for an 8-hour day

function worker(name: string, role: string, hoursWorked: number, paid = true, female = false): DemoWorker {
  return {
    name,
    role,
    hoursWorked,
    wageRatePaise: female ? WOMAN_DAY_RATE_PAISE : MAN_DAY_RATE_PAISE,
    paymentStatus: paid ? 'PAID' : 'PENDING',
  };
}

const after = (afterPlanting: number): HistoryDay => ({ afterPlanting });
const ago = (beforeEnd: number): HistoryDay => ({ beforeEnd });

export function cropHistoryKey(farmerKey: string, plotName: string, cropSlug: string): string {
  return `${farmerKey}/${plotName}/${cropSlug}`;
}

export const STAGE_A_CROP_HISTORY: Readonly<Record<string, DemoCropHistory>> = {
  // ---------------------------------------------------------------- farmer-kotagiri (Mahalingam)
  'farmer-kotagiri/Upper terrace/beans': {
    diary: [
      { on: after(0), categoryKey: 'sowing_planting', subActivityKey: 'sowing_planting.seed_sowing', minutes: 240, notes: 'Sowed Arka Komal on raised beds, 45 x 15 cm, after basal vermicompost.', workers: [worker('Ravi', 'Sowing', 6), worker('Selvi', 'Sowing', 6, true, true)] },
      { on: after(16), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.weeding', minutes: 300, notes: 'First hand weeding between rows; good stand, few gaps.', workers: [worker('Selvi', 'Weeding', 5, true, true), worker('Lakshmi', 'Weeding', 5, true, true)] },
      { on: after(28), categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.irrigation', minutes: 90, notes: 'Sprinkler run of 90 minutes; dry spell after the June showers.', irrigationMethod: 'SPRINKLER' },
      { on: after(40), categoryKey: 'pest_mgmt', subActivityKey: 'pest_mgmt.pest_scouting', minutes: 60, notes: 'A few aphids on tender shoots, below threshold. Ladybirds present.' },
      { on: ago(0), categoryKey: 'harvesting', subActivityKey: 'harvesting.harvesting', minutes: 420, notes: 'Final picking done; tender pods graded at the shed.', workers: [worker('Ravi', 'Picking', 7), worker('Selvi', 'Picking', 7, true, true), worker('Lakshmi', 'Picking', 7, true, true)] },
    ],
    inputs: [
      { on: after(0), input: 'vermicompost', quantity: 1500, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Basal dose worked into the beds before sowing.' },
      { on: after(25), input: 'jeevamrutha', quantity: 240, unit: 'LITRE', applicationMethod: 'Drench', notes: 'Drenched along the rows at flowering.' },
    ],
  },
  'farmer-kotagiri/Upper terrace/carrot': {
    diary: [
      { on: after(0), categoryKey: 'land_prep', subActivityKey: 'land_prep.bed_formation', minutes: 360, notes: 'Raised beds formed after the beans were cleared.', workers: [worker('Ravi', 'Bed making', 6), worker('Murugan', 'Bed making', 6)] },
      { on: after(1), categoryKey: 'sowing_planting', subActivityKey: 'sowing_planting.seed_sowing', minutes: 180, notes: 'New Kuroda seed mixed with sand and sown in lines 20 cm apart.' },
      { on: after(14), categoryKey: 'monitoring', subActivityKey: 'monitoring.germination_check', minutes: 45, notes: 'Even germination across the terrace, about 80 percent.' },
      { on: after(24), categoryKey: 'crop_care', subActivityKey: 'crop_care.thinning', minutes: 300, notes: 'Thinned to 5 cm between plants.', workers: [worker('Selvi', 'Thinning', 5, true, true), worker('Lakshmi', 'Thinning', 5, true, true)] },
      { on: after(38), categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.irrigation', minutes: 90, notes: 'Light sprinkler irrigation; topsoil drying in the afternoons.', irrigationMethod: 'SPRINKLER' },
      { on: after(50), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.weeding', minutes: 240, notes: 'Second weeding and light earthing up over the shoulders.', workers: [worker('Lakshmi', 'Weeding', 4, false, true)] },
    ],
    inputs: [
      { on: after(0), input: 'vermicompost', quantity: 1800, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Basal dose mixed into the beds.' },
      { on: after(1), input: 'trichoderma', quantity: 3, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Mixed with the basal compost against damping off.' },
      { on: after(35), input: 'panchagavya', quantity: 18, unit: 'LITRE', applicationMethod: 'Foliar spray', notes: 'Three percent foliar spray in the early morning.' },
    ],
  },
  'farmer-kotagiri/Lower terrace/cabbage': {
    diary: [
      { on: after(0), categoryKey: 'sowing_planting', subActivityKey: 'sowing_planting.transplanting', minutes: 420, notes: 'Golden Acre seedlings (28 days) transplanted at 45 x 45 cm.', workers: [worker('Murugan', 'Transplanting', 7), worker('Selvi', 'Transplanting', 7, true, true), worker('Lakshmi', 'Transplanting', 7, true, true)] },
      { on: after(15), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.weeding', minutes: 300, notes: 'Hand weeding; gap-filled six seedlings.', workers: [worker('Selvi', 'Weeding', 5, true, true)] },
      { on: after(26), categoryKey: 'nutrient_mgmt', subActivityKey: 'nutrient_mgmt.manure_application', minutes: 180, notes: 'Bone meal top dressing followed by earthing up.' },
      { on: after(40), categoryKey: 'pest_mgmt', subActivityKey: 'pest_mgmt.trap_installation', minutes: 120, notes: 'Yellow sticky traps and diamondback moth pheromone traps put up.' },
      { on: after(55), categoryKey: 'pest_mgmt', subActivityKey: 'pest_mgmt.biopesticide_application', minutes: 150, notes: 'Neem seed kernel extract sprayed; moth catch rising in the traps.' },
      { on: after(66), categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.irrigation', minutes: 75, notes: 'Sprinkler irrigation as heads start to firm.', irrigationMethod: 'SPRINKLER' },
    ],
    inputs: [
      { on: after(0), input: 'vermicompost', quantity: 2000, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Basal dose in the planting pits.' },
      { on: after(26), input: 'boneMeal', quantity: 80, unit: 'KG', applicationMethod: 'Broadcasting', notes: 'Top dressing before earthing up.' },
      { on: after(45), input: 'jeevamrutha', quantity: 300, unit: 'LITRE', applicationMethod: 'Drench', notes: 'Drenched at head formation.' },
    ],
  },
  'farmer-kotagiri/Stream field/beetroot': {
    diary: [
      { on: after(0), categoryKey: 'land_prep', subActivityKey: 'land_prep.ploughing_tilling', minutes: 480, notes: 'Two passes with the power tiller; clods broken by hand.', workers: [worker('Murugan', 'Tiller operator', 8)] },
      { on: after(1), categoryKey: 'sowing_planting', subActivityKey: 'sowing_planting.seed_sowing', minutes: 200, notes: 'Detroit Dark Red sown in lines 30 cm apart.' },
      { on: after(20), categoryKey: 'crop_care', subActivityKey: 'crop_care.thinning', minutes: 240, notes: 'Thinned clusters to one seedling every 10 cm.', workers: [worker('Lakshmi', 'Thinning', 4, true, true)] },
      { on: after(35), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.weeding', minutes: 300, notes: 'Weeding along the stream side where growth is heavy.', workers: [worker('Selvi', 'Weeding', 5, true, true), worker('Lakshmi', 'Weeding', 5, true, true)] },
      { on: after(52), categoryKey: 'monitoring', subActivityKey: 'monitoring.disease_pest_inspection', minutes: 60, notes: 'Some Cercospora leaf spot on older leaves; removed and burnt.' },
      { on: ago(0), categoryKey: 'harvesting', subActivityKey: 'harvesting.harvesting', minutes: 480, notes: 'Roots pulled, topped and washed in the stream channel.', workers: [worker('Ravi', 'Harvest', 8), worker('Murugan', 'Harvest', 8), worker('Selvi', 'Harvest', 8, true, true)] },
    ],
    inputs: [
      { on: after(0), input: 'vermicompost', quantity: 1400, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Basal dose with the second tilling.' },
      { on: after(40), input: 'panchagavya', quantity: 20, unit: 'LITRE', applicationMethod: 'Foliar spray', notes: 'Foliar spray at root bulking.' },
    ],
  },
  'farmer-kotagiri/Stream field/potato': {
    diary: [
      { on: after(0), categoryKey: 'sowing_planting', subActivityKey: 'sowing_planting.seed_treatment', minutes: 120, notes: 'Kufri Jyoti seed tubers dipped in Trichoderma slurry and shade dried.' },
      { on: after(1), categoryKey: 'sowing_planting', subActivityKey: 'sowing_planting.seed_sowing', minutes: 480, notes: 'Seed tubers planted on ridges 60 cm apart.', workers: [worker('Ravi', 'Planting', 8), worker('Murugan', 'Planting', 8), worker('Selvi', 'Planting', 8, true, true)] },
      { on: after(25), categoryKey: 'crop_care', subActivityKey: 'crop_care.intercultural_operations', minutes: 360, notes: 'Earthing up of the ridges after weeding.', workers: [worker('Ravi', 'Earthing up', 6), worker('Murugan', 'Earthing up', 6)] },
      { on: after(40), categoryKey: 'monitoring', subActivityKey: 'monitoring.disease_pest_inspection', minutes: 60, notes: 'Misty mornings; checked for late blight, none seen yet.' },
      { on: after(52), categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.irrigation', minutes: 90, notes: 'Sprinkler irrigation at tuber initiation.', irrigationMethod: 'SPRINKLER' },
    ],
    inputs: [
      { on: after(0), input: 'trichoderma', quantity: 4, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Seed tuber treatment and furrow application.' },
      { on: after(1), input: 'vermicompost', quantity: 2000, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Placed in the furrows at planting.' },
      { on: after(25), input: 'boneMeal', quantity: 100, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Worked in at earthing up.' },
    ],
  },

  // ---------------------------------------------------------------- farmer-coonoor (Nanjammal)
  'farmer-coonoor/Tea block/tea': {
    diary: [
      { on: ago(75), categoryKey: 'crop_care', subActivityKey: 'crop_care.pruning', minutes: 480, notes: 'Light skiff of the older sections after the monsoon flush.', workers: [worker('Kumar', 'Pruning', 8), worker('Ganesan', 'Pruning', 8)] },
      { on: ago(60), categoryKey: 'nutrient_mgmt', subActivityKey: 'nutrient_mgmt.manure_application', minutes: 240, notes: 'Vermicompost spread along the rows and forked in.' },
      { on: ago(45), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.weeding', minutes: 300, notes: 'Slashed weeds between rows, left as mulch.', workers: [worker('Valli', 'Weeding', 5, true, true)] },
      { on: ago(30), categoryKey: 'harvesting', subActivityKey: 'harvesting.harvesting', minutes: 360, notes: 'Plucking round: two leaves and a bud, sent to the factory.', workers: [worker('Valli', 'Plucking', 6, true, true), worker('Rani', 'Plucking', 6, true, true)] },
      { on: ago(12), categoryKey: 'pest_mgmt', subActivityKey: 'pest_mgmt.pest_scouting', minutes: 60, notes: 'Checked for tea mosquito bug on the new shoots; a few patches only.' },
      { on: ago(4), categoryKey: 'monitoring', subActivityKey: 'monitoring.growth_stage_check', minutes: 45, notes: 'Good new flush coming; next round due in about ten days.' },
    ],
    inputs: [
      { on: ago(60), input: 'vermicompost', quantity: 700, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Post-monsoon dose along the rows.' },
      { on: ago(20), input: 'panchagavya', quantity: 15, unit: 'LITRE', applicationMethod: 'Foliar spray', notes: 'Foliar spray to push the winter flush.' },
    ],
  },
  'farmer-coonoor/Plum orchard/plum': {
    diary: [
      // BR-271: farm_maintenance is a FARM category (no crop), so this crop-history entry uses the CROP irrigation activity.
      { on: ago(50), categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.irrigation', minutes: 90, notes: 'Drip run after flushing the laterals; two clogged emitters replaced.', irrigationMethod: 'DRIP' },
      { on: ago(35), categoryKey: 'nutrient_mgmt', subActivityKey: 'nutrient_mgmt.manure_application', minutes: 300, notes: 'Basin manuring of every tree with vermicompost and bone meal.', workers: [worker('Kumar', 'Manuring', 5), worker('Ganesan', 'Manuring', 5)] },
      { on: ago(20), categoryKey: 'crop_care', subActivityKey: 'crop_care.pruning', minutes: 420, notes: 'Winter pruning: water shoots removed, centre opened.', workers: [worker('Kumar', 'Pruning', 7), worker('Ganesan', 'Pruning', 7)] },
      { on: ago(6), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.mulching', minutes: 240, notes: 'Basins mulched with dry grass ahead of the frost season.' },
    ],
    inputs: [
      { on: ago(35), input: 'vermicompost', quantity: 350, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Around 10 kg per tree in the basins.' },
      { on: ago(35), input: 'boneMeal', quantity: 40, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Mixed with the vermicompost in each basin.' },
    ],
  },
  'farmer-coonoor/Pear row/pear': {
    diary: [
      { on: ago(40), categoryKey: 'crop_care', subActivityKey: 'crop_care.pruning', minutes: 300, notes: 'Dead wood and crossing branches cut out.', workers: [worker('Kumar', 'Pruning', 5)] },
      { on: ago(28), categoryKey: 'nutrient_mgmt', subActivityKey: 'nutrient_mgmt.manure_application', minutes: 180, notes: 'Vermicompost forked into the tree basins.' },
      { on: ago(14), categoryKey: 'pest_mgmt', subActivityKey: 'pest_mgmt.biopesticide_application', minutes: 120, notes: 'Neem oil spray on woolly aphid colonies near the graft.' },
      { on: ago(3), categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.irrigation', minutes: 60, notes: 'Drip run for one hour; spring flow dropping.', irrigationMethod: 'DRIP' },
    ],
    inputs: [
      { on: ago(28), input: 'vermicompost', quantity: 200, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Around 8 kg per tree.' },
      { on: ago(10), input: 'jeevamrutha', quantity: 80, unit: 'LITRE', applicationMethod: 'Drip irrigation', notes: 'Filtered and run through the drip line.' },
    ],
  },
  'farmer-coonoor/Vegetable terrace/cauliflower': {
    diary: [
      { on: after(0), categoryKey: 'sowing_planting', subActivityKey: 'sowing_planting.transplanting', minutes: 300, notes: 'Snowball-16 seedlings transplanted in the evening.', workers: [worker('Valli', 'Transplanting', 5, true, true), worker('Rani', 'Transplanting', 5, true, true)] },
      { on: after(14), categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.irrigation', minutes: 60, notes: 'Sprinkler irrigation while the seedlings establish.', irrigationMethod: 'SPRINKLER' },
      { on: after(30), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.weeding', minutes: 180, notes: 'Hand weeding of the terrace.' },
      { on: after(48), categoryKey: 'crop_care', subActivityKey: 'crop_care.intercultural_operations', minutes: 150, notes: 'Inner leaves tied over the curds to keep them white.' },
      { on: after(62), categoryKey: 'pest_mgmt', subActivityKey: 'pest_mgmt.biopesticide_application', minutes: 90, notes: 'Neem seed kernel extract against caterpillars on the outer leaves.' },
      { on: ago(0), categoryKey: 'harvesting', subActivityKey: 'harvesting.harvesting', minutes: 300, notes: 'Last curds cut with three wrapper leaves.', workers: [worker('Valli', 'Harvest', 5, true, true), worker('Kumar', 'Harvest', 5)] },
    ],
    inputs: [
      { on: after(0), input: 'vermicompost', quantity: 450, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Basal dose in the planting holes.' },
      { on: after(40), input: 'panchagavya', quantity: 6, unit: 'LITRE', applicationMethod: 'Foliar spray', notes: 'Foliar spray at curd initiation.' },
    ],
  },
  'farmer-coonoor/Vegetable terrace/beetroot': {
    diary: [
      { on: after(0), categoryKey: 'land_prep', subActivityKey: 'land_prep.bed_formation', minutes: 240, notes: 'Beds re-formed after the cauliflower was cleared.', workers: [worker('Kumar', 'Bed making', 4)] },
      { on: after(1), categoryKey: 'sowing_planting', subActivityKey: 'sowing_planting.seed_sowing', minutes: 120, notes: 'Crimson Globe sown in lines.' },
      { on: after(22), categoryKey: 'crop_care', subActivityKey: 'crop_care.thinning', minutes: 180, notes: 'Thinned to 8 cm; thinnings used as greens.' },
      { on: after(40), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.weeding', minutes: 150, notes: 'Weeding between the lines.' },
      { on: ago(0), categoryKey: 'harvesting', subActivityKey: 'harvesting.harvesting', minutes: 300, notes: 'Roots lifted, sorted and bunched for collection.', workers: [worker('Valli', 'Harvest', 5, true, true), worker('Rani', 'Harvest', 5, false, true)] },
    ],
    inputs: [
      { on: after(0), input: 'vermicompost', quantity: 400, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Basal dose while re-forming the beds.' },
      { on: after(30), input: 'jeevamrutha', quantity: 60, unit: 'LITRE', applicationMethod: 'Drench', notes: 'Drenched along the lines.' },
    ],
  },

  // ---------------------------------------------------------------- farmer-gudalur (Joseph)
  'farmer-gudalur/Pepper block/pepper': {
    diary: [
      { on: ago(70), categoryKey: 'nutrient_mgmt', subActivityKey: 'nutrient_mgmt.manure_application', minutes: 480, notes: 'Vermicompost applied in the vine basins after the south-west monsoon.', workers: [worker('Biju', 'Manuring', 8), worker('Anil', 'Manuring', 8)] },
      { on: ago(55), categoryKey: 'pest_mgmt', subActivityKey: 'pest_mgmt.biopesticide_application', minutes: 300, notes: 'Trichoderma drench around the collar against foot rot.', workers: [worker('Biju', 'Drenching', 5)] },
      { on: ago(40), categoryKey: 'crop_care', subActivityKey: 'crop_care.pruning', minutes: 360, notes: 'Shade regulation: lopped the standards to let light onto the vines.', workers: [worker('Biju', 'Lopping', 6), worker('Anil', 'Lopping', 6)] },
      { on: ago(25), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.weeding', minutes: 300, notes: 'Slash weeding across the block.', workers: [worker('Mary', 'Weeding', 5, true, true)] },
      { on: ago(10), categoryKey: 'monitoring', subActivityKey: 'monitoring.growth_stage_check', minutes: 60, notes: 'Spikes filling well; berries still green.' },
    ],
    inputs: [
      { on: ago(70), input: 'vermicompost', quantity: 1200, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'About 2 kg per vine in the basins.' },
      { on: ago(55), input: 'trichoderma', quantity: 5, unit: 'KG', applicationMethod: 'Root drench', notes: 'Multiplied in compost and drenched at the collar.' },
    ],
  },
  'farmer-gudalur/Coffee block/coffee': {
    diary: [
      { on: ago(80), categoryKey: 'crop_care', subActivityKey: 'crop_care.pruning', minutes: 360, notes: 'Handling: suckers and unwanted shoots removed.', workers: [worker('Anil', 'Handling', 6), worker('Mary', 'Handling', 6, true, true)] },
      { on: ago(60), categoryKey: 'nutrient_mgmt', subActivityKey: 'nutrient_mgmt.manure_application', minutes: 300, notes: 'Vermicompost and bone meal spread under the bushes.', workers: [worker('Anil', 'Manuring', 5)] },
      { on: ago(42), categoryKey: 'pest_mgmt', subActivityKey: 'pest_mgmt.trap_installation', minutes: 120, notes: 'Berry borer traps hung, one every few rows.' },
      { on: ago(20), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.weeding', minutes: 240, notes: 'Manual weeding before picking.' },
      { on: ago(7), categoryKey: 'monitoring', subActivityKey: 'monitoring.disease_pest_inspection', minutes: 60, notes: 'Checked stems for white stem borer; berries turning red.' },
    ],
    inputs: [
      { on: ago(60), input: 'vermicompost', quantity: 900, unit: 'KG', applicationMethod: 'Broadcasting', notes: 'Spread under the canopy.' },
      { on: ago(60), input: 'boneMeal', quantity: 120, unit: 'KG', applicationMethod: 'Broadcasting', notes: 'Spread with the vermicompost.' },
      { on: ago(35), input: 'panchagavya', quantity: 25, unit: 'LITRE', applicationMethod: 'Foliar spray', notes: 'Foliar spray at berry development.' },
    ],
  },
  'farmer-gudalur/Avocado grove/avocado': {
    diary: [
      { on: ago(65), categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.irrigation', minutes: 120, notes: 'Drip run of two hours after a dry fortnight.', irrigationMethod: 'DRIP' },
      { on: ago(48), categoryKey: 'nutrient_mgmt', subActivityKey: 'nutrient_mgmt.manure_application', minutes: 240, notes: 'Vermicompost ring around each tree.' },
      { on: ago(30), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.mulching', minutes: 300, notes: 'Basins mulched with coffee husk.', workers: [worker('Mary', 'Mulching', 5, true, true), worker('Biju', 'Mulching', 5)] },
      { on: ago(9), categoryKey: 'monitoring', subActivityKey: 'monitoring.growth_stage_check', minutes: 45, notes: 'Flower panicles emerging on the sunny side.' },
    ],
    inputs: [
      { on: ago(48), input: 'vermicompost', quantity: 600, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'About 15 kg per tree.' },
      { on: ago(15), input: 'jeevamrutha', quantity: 150, unit: 'LITRE', applicationMethod: 'Drip irrigation', notes: 'Filtered and run through the drip line.' },
    ],
  },
  'farmer-gudalur/Banana patch/banana': {
    diary: [
      { on: after(0), categoryKey: 'sowing_planting', subActivityKey: 'sowing_planting.transplanting', minutes: 480, notes: 'Nendran sword suckers planted in pits 2 m apart.', workers: [worker('Biju', 'Planting', 8), worker('Anil', 'Planting', 8), worker('Mary', 'Planting', 8, true, true)] },
      { on: after(60), categoryKey: 'nutrient_mgmt', subActivityKey: 'nutrient_mgmt.manure_application', minutes: 240, notes: 'Bone meal ring application around each plant.' },
      { on: after(120), categoryKey: 'crop_care', subActivityKey: 'crop_care.intercultural_operations', minutes: 300, notes: 'Desuckering: one follower kept per mat.', workers: [worker('Biju', 'Desuckering', 5)] },
      { on: after(200), categoryKey: 'crop_care', subActivityKey: 'crop_care.staking_trellising', minutes: 300, notes: 'Bunch-bearing plants propped with bamboo poles.', workers: [worker('Biju', 'Propping', 5), worker('Anil', 'Propping', 5)] },
      { on: after(260), categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.irrigation', minutes: 90, notes: 'Drip irrigation during bunch filling.', irrigationMethod: 'DRIP' },
      { on: ago(0), categoryKey: 'harvesting', subActivityKey: 'harvesting.harvesting', minutes: 420, notes: 'Last bunches cut at three-quarter fullness.', workers: [worker('Biju', 'Harvest', 7), worker('Anil', 'Harvest', 7)] },
    ],
    inputs: [
      { on: after(0), input: 'vermicompost', quantity: 1000, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Filled into the planting pits.' },
      { on: after(60), input: 'boneMeal', quantity: 150, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Ring application around each plant.' },
      { on: after(150), input: 'jeevamrutha', quantity: 200, unit: 'LITRE', applicationMethod: 'Drip irrigation', notes: 'Run through the drip at shooting.' },
    ],
  },

  // ---------------------------------------------------------------- farmer-kil-kotagiri (Kamala)
  'farmer-kil-kotagiri/Tea rows/tea': {
    diary: [
      { on: ago(66), categoryKey: 'nutrient_mgmt', subActivityKey: 'nutrient_mgmt.manure_application', minutes: 300, notes: 'Vermicompost forked in along the contour rows.', workers: [worker('Sundari', 'Manuring', 5, true, true), worker('Mani', 'Manuring', 5)] },
      { on: ago(52), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.weeding', minutes: 360, notes: 'Hand weeding of the young infilling rows.', workers: [worker('Sundari', 'Weeding', 6, true, true)] },
      { on: ago(33), categoryKey: 'pest_mgmt', subActivityKey: 'pest_mgmt.pest_scouting', minutes: 60, notes: 'Red spider mite on a few lower leaves; watching it.' },
      { on: ago(18), categoryKey: 'harvesting', subActivityKey: 'harvesting.harvesting', minutes: 420, notes: 'Plucking round on the upper rows.', workers: [worker('Sundari', 'Plucking', 7, false, true), worker('Kali', 'Plucking', 7, false, true)] },
      { on: ago(5), categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.water_source_check', minutes: 45, notes: 'Spring flow checked and the collection pit cleaned.' },
    ],
    inputs: [
      { on: ago(66), input: 'vermicompost', quantity: 800, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Post-monsoon dose.' },
      { on: ago(40), input: 'jeevamrutha', quantity: 200, unit: 'LITRE', applicationMethod: 'Drench', notes: 'Drenched along the rows.' },
    ],
  },
  'farmer-kil-kotagiri/Bean terrace/potato': {
    diary: [
      { on: after(0), categoryKey: 'sowing_planting', subActivityKey: 'sowing_planting.seed_sowing', minutes: 420, notes: 'Kufri Swarna seed tubers planted on ridges.', workers: [worker('Mani', 'Planting', 7), worker('Sundari', 'Planting', 7, true, true)] },
      { on: after(30), categoryKey: 'crop_care', subActivityKey: 'crop_care.intercultural_operations', minutes: 300, notes: 'Earthing up after the first weeding.', workers: [worker('Mani', 'Earthing up', 5)] },
      { on: after(55), categoryKey: 'monitoring', subActivityKey: 'monitoring.disease_pest_inspection', minutes: 60, notes: 'No blight; a few cutworm cuts at the ridge ends.' },
      { on: after(70), categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.irrigation', minutes: 90, notes: 'Sprinkler irrigation in the dry week.', irrigationMethod: 'SPRINKLER' },
      { on: ago(0), categoryKey: 'harvesting', subActivityKey: 'harvesting.harvesting', minutes: 480, notes: 'Tubers dug, cured in the shade and graded.', workers: [worker('Mani', 'Harvest', 8), worker('Sundari', 'Harvest', 8, true, true), worker('Kali', 'Harvest', 8, true, true)] },
    ],
    inputs: [
      { on: after(0), input: 'vermicompost', quantity: 1100, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Placed in the furrows at planting.' },
      { on: after(0), input: 'trichoderma', quantity: 2, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Mixed with the furrow compost.' },
    ],
  },
  'farmer-kil-kotagiri/Bean terrace/cabbage': {
    diary: [
      { on: after(0), categoryKey: 'sowing_planting', subActivityKey: 'sowing_planting.transplanting', minutes: 300, notes: 'Golden Acre seedlings transplanted after the potato harvest.', workers: [worker('Sundari', 'Transplanting', 5, true, true), worker('Kali', 'Transplanting', 5, true, true)] },
      { on: after(18), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.weeding', minutes: 240, notes: 'Hand weeding.' },
      { on: after(32), categoryKey: 'nutrient_mgmt', subActivityKey: 'nutrient_mgmt.biofertilizer_application', minutes: 120, notes: 'Jeevamrutha drenched at the base of each plant.' },
      { on: after(45), categoryKey: 'pest_mgmt', subActivityKey: 'pest_mgmt.biopesticide_application', minutes: 120, notes: 'Neem oil spray for diamondback moth larvae.' },
      { on: ago(0), categoryKey: 'harvesting', subActivityKey: 'harvesting.harvesting', minutes: 360, notes: 'Firm heads cut and trimmed for collection.', workers: [worker('Mani', 'Harvest', 6), worker('Sundari', 'Harvest', 6, true, true)] },
    ],
    inputs: [
      { on: after(0), input: 'vermicompost', quantity: 900, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Basal dose in the planting holes.' },
      { on: after(32), input: 'jeevamrutha', quantity: 120, unit: 'LITRE', applicationMethod: 'Drench', notes: 'At the base of each plant.' },
    ],
  },
  'farmer-kil-kotagiri/Bean terrace/beans': {
    diary: [
      { on: after(0), categoryKey: 'sowing_planting', subActivityKey: 'sowing_planting.seed_sowing', minutes: 240, notes: 'Ooty pole bean sown two seeds per hill after the cabbage was cleared.' },
      { on: after(12), categoryKey: 'crop_care', subActivityKey: 'crop_care.staking_trellising', minutes: 360, notes: 'Bamboo poles and twine trellis put up for the climbers.', workers: [worker('Mani', 'Staking', 6), worker('Kali', 'Staking', 6, true, true)] },
      { on: after(24), categoryKey: 'weed_mgmt', subActivityKey: 'weed_mgmt.weeding', minutes: 180, notes: 'Weeding at the base of the poles.' },
      { on: after(36), categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.irrigation', minutes: 60, notes: 'Sprinkler irrigation at first flowering.', irrigationMethod: 'SPRINKLER' },
    ],
    inputs: [
      { on: after(0), input: 'vermicompost', quantity: 700, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'Basal dose in each hill.' },
      { on: after(30), input: 'panchagavya', quantity: 8, unit: 'LITRE', applicationMethod: 'Foliar spray', notes: 'Foliar spray at flowering.' },
    ],
  },
  'farmer-kil-kotagiri/Pepper boundary/pepper': {
    diary: [
      { on: ago(58), categoryKey: 'nutrient_mgmt', subActivityKey: 'nutrient_mgmt.manure_application', minutes: 180, notes: 'Vermicompost in the vine basins along the boundary.' },
      { on: ago(37), categoryKey: 'crop_care', subActivityKey: 'crop_care.intercultural_operations', minutes: 240, notes: 'Runner shoots tied to the silver oak standards.', workers: [worker('Mani', 'Tying', 4)] },
      { on: ago(21), categoryKey: 'pest_mgmt', subActivityKey: 'pest_mgmt.pest_scouting', minutes: 45, notes: 'Checked spikes for pollu beetle; none found.' },
      { on: ago(8), categoryKey: 'monitoring', subActivityKey: 'monitoring.growth_stage_check', minutes: 30, notes: 'Spikes set well on the sunny side.' },
    ],
    inputs: [
      { on: ago(58), input: 'vermicompost', quantity: 300, unit: 'KG', applicationMethod: 'Soil incorporation', notes: 'In the vine basins.' },
      { on: ago(37), input: 'trichoderma', quantity: 2, unit: 'KG', applicationMethod: 'Root drench', notes: 'Drenched at the collar against foot rot.' },
    ],
  },
};
