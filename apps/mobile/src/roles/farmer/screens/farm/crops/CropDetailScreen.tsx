import React, { useEffect } from 'react';
import { BackHandler, SafeAreaView, ScrollView, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import { ErrorState, Skeleton, ScreenStatusBar } from '@tohfa/mobile-ui';
import { fromPaise, format as formatMoney } from '@tohfa/shared-types';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, radius, spacing } from '../../../theme';
import type { CropItem } from './ProduceCalendarScreen';
import { CropDetailsSection } from './cropDetail/CropDetailsSection';
import { CropHeroCard } from './cropDetail/CropHeroCard';
import { LinkedRecordsSection } from './cropDetail/LinkedRecordsSection';
import { RecentDiarySection } from './cropDetail/RecentDiarySection';
import {
  compareDiaryNewestFirst,
  daysBetween,
  daysSinceDiaryActivity,
  formatGradeLabel,
  formatIsoDisplay,
} from './cropDetail/format';
import {
  harvestedStats,
  inputsSummaryText,
  milestonesSummaryText,
  npkSummaryText,
  workforceSummaryText,
} from './cropDetail/linkedRecords';
import { useCropDetail } from './cropDetail/useCropDetail';
import { cropPhotoFor } from '../../listings/cropImages';
import { cropCategoryLabel } from './cropCategories';
import { displayVariety } from './cropItems';

// Preset-mode fallbacks shown when no real farm_crops row backs the screen.
const FALLBACK_DAYS_OLD = 88;
const FALLBACK_DAYS_TO_HARVEST = 3;
const RECENT_DIARY_LIMIT = 2;
const HERO_SKELETON_HEIGHT = 220;
const CARD_SKELETON_HEIGHT = 160;

// ─────────────────────────────────────────────
// Crop Lifecycles & Agronomic Stages
// ─────────────────────────────────────────────

export interface GrowthStage {
  id: string;
  stageNumber: number;
  name: string;
  startDay: number;
  endDay: number;
  description: string;
  keyTasks: string[];
  optimalConditions: {
    temp: string;
    moisture: string;
    nutrients: string;
  };
}

export interface CropLifecycleData {
  totalDays: number;
  stages: GrowthStage[];
}

export const CROP_LIFECYCLES: Record<string, CropLifecycleData> = {
  carrot: {
    totalDays: 90,
    stages: [
      {
        id: 'c1',
        stageNumber: 1,
        name: 'Germination & Emergence',
        startDay: 1,
        endDay: 14,
        description: 'Seed emergence and radicle development; fine root anchoring in friable soil.',
        keyTasks: ['Maintain even soil surface moisture', 'Check for crusting and pre-emergence weeds'],
        optimalConditions: { temp: '15–22°C', moisture: '70–80%', nutrients: 'Low N, High P' },
      },
      {
        id: 'c2',
        stageNumber: 2,
        name: 'Vegetative Growth & Foliage',
        startDay: 15,
        endDay: 40,
        description: 'Rapid leaf development (4–8 true feathery leaves); primary taproot elongation.',
        keyTasks: ['Thin seedlings to 5–6 cm spacing', 'Early shallow weeding & mild fertigation'],
        optimalConditions: { temp: '18–24°C', moisture: '65–70%', nutrients: 'Balanced NPK' },
      },
      {
        id: 'c3',
        stageNumber: 3,
        name: 'Root Bulking & Thickening',
        startDay: 41,
        endDay: 70,
        description: 'Taproot diameter expansion and core accumulation; carotenoid pigment synthesis.',
        keyTasks: ['Boost potassium & phosphorus fertigation', 'Monitor moisture to avoid root cracking'],
        optimalConditions: { temp: '16–22°C', moisture: '60–70%', nutrients: 'High K, Low N' },
      },
      {
        id: 'c4',
        stageNumber: 4,
        name: 'Root Maturation & Sweetening',
        startDay: 71,
        endDay: 85,
        description: 'Sugar and starch accumulation; tip rounding and uniform vibrant orange color.',
        keyTasks: ['Brix testing (target 8–10°)', 'Reduce irrigation to enhance shelf life & flavor'],
        optimalConditions: { temp: '15–20°C', moisture: '50–60%', nutrients: 'Micro-nutrients (B, Ca)' },
      },
      {
        id: 'c5',
        stageNumber: 5,
        name: 'Harvest Ready',
        startDay: 86,
        endDay: 90,
        description: 'Peak root weight and market grade reached. Crown is level and firm.',
        keyTasks: ['Test pull sample roots for Grade A grading', 'Prepare crate packaging and cold storage'],
        optimalConditions: { temp: 'Cool morning', moisture: 'Dry surface', nutrients: 'Harvest window' },
      },
    ],
  },
  tomato: {
    totalDays: 95,
    stages: [
      {
        id: 't1',
        stageNumber: 1,
        name: 'Transplant & Establishment',
        startDay: 1,
        endDay: 20,
        description: 'Root system establishment and vegetative adaptation to field soil.',
        keyTasks: ['Provide drip irrigation with root stimulator', 'Inspect for cutworms and transplant shock'],
        optimalConditions: { temp: '20–28°C', moisture: '70–75%', nutrients: 'High P for root growth' },
      },
      {
        id: 't2',
        stageNumber: 2,
        name: 'Vegetative Canopy & Branching',
        startDay: 21,
        endDay: 45,
        description: 'Strong stem thickening, lateral branching, and vibrant green foliage growth.',
        keyTasks: ['Staking and string trellis support', 'Prune lower suckers & apply balanced NPK'],
        optimalConditions: { temp: '22–30°C', moisture: '65–70%', nutrients: 'Balanced 19:19:19' },
      },
      {
        id: 't3',
        stageNumber: 3,
        name: 'Flowering & Fruit Set',
        startDay: 46,
        endDay: 65,
        description: 'First and second flower clusters blooming; pollination and young berry formation.',
        keyTasks: ['Foliar Calcium & Boron spray to prevent blossom end rot', 'Regulate humidity for pollination'],
        optimalConditions: { temp: '20–26°C', moisture: '60–65%', nutrients: 'High P + Boron + Ca' },
      },
      {
        id: 't4',
        stageNumber: 4,
        name: 'Fruit Bulking & Color Break',
        startDay: 66,
        endDay: 85,
        description: 'Fruit sizing, firm skin formation, and lycopene turning from green to red.',
        keyTasks: ['Potassium nitrate fertigation', 'Scout for fruit borers and blight prevention'],
        optimalConditions: { temp: '20–28°C', moisture: '60–65%', nutrients: 'High K (0:0:50)' },
      },
      {
        id: 't5',
        stageNumber: 5,
        name: 'Harvest Ready',
        startDay: 86,
        endDay: 95,
        description: 'Uniform red/firm ripe state ready for multiple harvest pickings.',
        keyTasks: ['Morning hand-picking at breaker or firm-red stage', 'Sort by size and crate packing'],
        optimalConditions: { temp: 'Cool morning', moisture: 'Even moisture', nutrients: 'Grade A sorting' },
      },
    ],
  },
  cabbage: {
    totalDays: 80,
    stages: [
      {
        id: 'cb1',
        stageNumber: 1,
        name: 'Transplant & Establishment',
        startDay: 1,
        endDay: 15,
        description: 'Seedlings establish root contact and resume active vegetative leaf production.',
        keyTasks: ['Light irrigation & gap filling', 'Apply prophylactic bio-fungicide drench'],
        optimalConditions: { temp: '16–22°C', moisture: '70–75%', nutrients: 'High P starter' },
      },
      {
        id: 'cb2',
        stageNumber: 2,
        name: 'Frame & Cupping Stage',
        startDay: 16,
        endDay: 35,
        description: 'Broad wrapper leaves expand outwards; central rosette begins cupping upwards.',
        keyTasks: ['Top-dress with nitrogen fertigation', 'Monitor for diamondback moth & aphids'],
        optimalConditions: { temp: '15–20°C', moisture: '65–70%', nutrients: 'High N' },
      },
      {
        id: 'cb3',
        stageNumber: 3,
        name: 'Head Formation',
        startDay: 36,
        endDay: 60,
        description: 'Inner leaves curl tightly inwards forming the compact dense central head.',
        keyTasks: ['Maintain continuous soil moisture', 'Apply micronutrient foliar spray (B, Mo)'],
        optimalConditions: { temp: '15–18°C', moisture: '70%', nutrients: 'Balanced NPK + Ca' },
      },
      {
        id: 'cb4',
        stageNumber: 4,
        name: 'Head Bulking & Firming',
        startDay: 61,
        endDay: 75,
        description: 'Head reaches full density and firmness; outer wrapper leaves glossy.',
        keyTasks: ['Test head firmness by light pressure', 'Reduce watering to prevent head splitting'],
        optimalConditions: { temp: '14–18°C', moisture: '55–60%', nutrients: 'High K' },
      },
      {
        id: 'cb5',
        stageNumber: 5,
        name: 'Harvest Ready',
        startDay: 76,
        endDay: 80,
        description: 'Heads are rock solid, heavy, and ready for clean base cutting.',
        keyTasks: ['Cut head with 2–3 wrapper leaves', 'Transfer directly to shade/crates'],
        optimalConditions: { temp: 'Cool conditions', moisture: 'Dry foliage', nutrients: 'Grade A sorting' },
      },
    ],
  },
  potato: {
    totalDays: 100,
    stages: [
      {
        id: 'p1',
        stageNumber: 1,
        name: 'Sprout & Emergence',
        startDay: 1,
        endDay: 20,
        description: 'Sprouts emerge from seed tubers and develop root systems and initial shoots.',
        keyTasks: ['Maintain moisture without waterlogging', 'Apply starter fertilizer & check emergence'],
        optimalConditions: { temp: '15–20°C', moisture: '65–75%', nutrients: 'High P, Medium N' },
      },
      {
        id: 'p2',
        stageNumber: 2,
        name: 'Vegetative Canopy & Stolons',
        startDay: 21,
        endDay: 45,
        description: 'Vigorous vine canopy growth; stolons begin extending underground from stems.',
        keyTasks: ['First earthing-up (hilling) around stems', 'Fertigate with balanced NPK + Zinc'],
        optimalConditions: { temp: '18–24°C', moisture: '65–70%', nutrients: 'Balanced NPK' },
      },
      {
        id: 'p3',
        stageNumber: 3,
        name: 'Tuber Initiation',
        startDay: 46,
        endDay: 65,
        description: 'Stolon tips swell into marble-sized young tubers; flower buds may appear.',
        keyTasks: ['Second earthing-up to prevent greening', 'Switch to high potassium fertilizer'],
        optimalConditions: { temp: '16–20°C', moisture: '70–75%', nutrients: 'High K, Low N' },
      },
      {
        id: 'p4',
        stageNumber: 4,
        name: 'Tuber Bulking',
        startDay: 66,
        endDay: 90,
        description: 'Rapid cell enlargement and starch accumulation in tubers underground.',
        keyTasks: ['Consistent irrigation to prevent tuber deformities', 'Monitor for late blight symptoms'],
        optimalConditions: { temp: '15–18°C', moisture: '65–70%', nutrients: 'K2SO4 fertigation' },
      },
      {
        id: 'p5',
        stageNumber: 5,
        name: 'Maturation & Harvest Ready',
        startDay: 91,
        endDay: 100,
        description: 'Vines yellow/senesce; tuber skin sets and hardens for storage.',
        keyTasks: ['Dehaulming (vine cutting) 10 days before digging', 'Digging & curing in dark shade'],
        optimalConditions: { temp: '14–18°C', moisture: 'Dry soil', nutrients: 'Skin curing' },
      },
    ],
  },
  radish: {
    totalDays: 40,
    stages: [
      {
        id: 'r1',
        stageNumber: 1,
        name: 'Germination & Emergence',
        startDay: 1,
        endDay: 7,
        description: 'Quick seed sprout and cotyledon unfolding; taproot descends into soil.',
        keyTasks: ['Maintain damp topsoil', 'Scout for flea beetles'],
        optimalConditions: { temp: '15–22°C', moisture: '70–80%', nutrients: 'Light starter' },
      },
      {
        id: 'r2',
        stageNumber: 2,
        name: 'Foliage & Root Elongation',
        startDay: 8,
        endDay: 20,
        description: 'True leaves expand and taproot starts rapid linear growth and swelling.',
        keyTasks: ['Thinning to 8–10 cm spacing', 'Shallow hoeing and light fertigation'],
        optimalConditions: { temp: '15–20°C', moisture: '65–70%', nutrients: 'Balanced NPK' },
      },
      {
        id: 'r3',
        stageNumber: 3,
        name: 'Root Bulking & Thickening',
        startDay: 21,
        endDay: 35,
        description: 'Root thickens uniformly with crisp, pungent flesh and smooth white skin.',
        keyTasks: ['Steady irrigation to avoid pithiness or splitting', 'Apply soluble potash'],
        optimalConditions: { temp: '14–18°C', moisture: '60–65%', nutrients: 'High K' },
      },
      {
        id: 'r4',
        stageNumber: 4,
        name: 'Harvest Ready',
        startDay: 36,
        endDay: 40,
        description: 'Roots reach optimal size, crispness, and market weight.',
        keyTasks: ['Harvest promptly to prevent bolting/fibrousness', 'Wash, bunch, and crate'],
        optimalConditions: { temp: 'Cool morning', moisture: 'Easy pull', nutrients: 'Grade A bunching' },
      },
    ],
  },
  beans: {
    totalDays: 70,
    stages: [
      {
        id: 'b1',
        stageNumber: 1,
        name: 'Germination & Seedling',
        startDay: 1,
        endDay: 12,
        description: 'Cotyledons emerge and first trifoliate leaves open; rhizobia nodulation starts.',
        keyTasks: ['Moist seedbed without overwatering', 'Check for stem fly or damping off'],
        optimalConditions: { temp: '20–26°C', moisture: '65–70%', nutrients: 'Rhizobium + P' },
      },
      {
        id: 'b2',
        stageNumber: 2,
        name: 'Vegetative Growth & Bushing',
        startDay: 13,
        endDay: 30,
        description: 'Vigorous foliage formation, node development, and branching.',
        keyTasks: ['Staking/trellis setup for pole varieties', 'Weed management and light hoeing'],
        optimalConditions: { temp: '20–28°C', moisture: '60–65%', nutrients: 'P & K boost' },
      },
      {
        id: 'b3',
        stageNumber: 3,
        name: 'Flowering & Pod Initiation',
        startDay: 31,
        endDay: 45,
        description: 'Abundant flower clusters opening; self-pollination and tiny pods forming.',
        keyTasks: ['Avoid water stress during peak bloom', 'Foliar spray of micronutrients'],
        optimalConditions: { temp: '20–25°C', moisture: '65%', nutrients: 'Boron + Ca + K' },
      },
      {
        id: 'b4',
        stageNumber: 4,
        name: 'Pod Development & Filling',
        startDay: 46,
        endDay: 65,
        description: 'Pods elongate and flesh thickens with tender, succulent seeds.',
        keyTasks: ['Regular picking of mature pods stimulates further flowering', 'Pest scouting for pod borers'],
        optimalConditions: { temp: '20–26°C', moisture: '60–65%', nutrients: 'Potash' },
      },
      {
        id: 'b5',
        stageNumber: 5,
        name: 'Harvest Ready',
        startDay: 66,
        endDay: 70,
        description: 'Tender, snap-fresh green pods at optimal culinary tenderness.',
        keyTasks: ['Hand-pick every 2–3 days', 'Grading for straight, blemish-free pods'],
        optimalConditions: { temp: 'Morning harvest', moisture: 'Crisp snap', nutrients: 'Grade A sorting' },
      },
    ],
  },
  wheat: {
    totalDays: 120,
    stages: [
      {
        id: 'w1',
        stageNumber: 1,
        name: 'Germination & Seedling',
        startDay: 1,
        endDay: 20,
        description: 'Coleoptile emergence and root establishment; 3–4 seedling leaves.',
        keyTasks: ['Maintain initial soil moisture for even emergence', 'Pre-emergence weed control'],
        optimalConditions: { temp: '15–20°C', moisture: '65–70%', nutrients: 'Starter P + N' },
      },
      {
        id: 'w2',
        stageNumber: 2,
        name: 'Tillering & Crown Rooting',
        startDay: 21,
        endDay: 45,
        description: 'Crown root initiation (CRI) and multiple productive tillers emerging.',
        keyTasks: ['Critical first irrigation (CRI stage)', 'First urea top-dressing'],
        optimalConditions: { temp: '16–22°C', moisture: '70%', nutrients: 'High N' },
      },
      {
        id: 'w3',
        stageNumber: 3,
        name: 'Jointing & Stem Elongation',
        startDay: 46,
        endDay: 70,
        description: 'Rapid upward culm growth, flag leaf emergence, and spikelet initiation.',
        keyTasks: ['Second irrigation at late jointing', 'Scout for rust and aphid infestation'],
        optimalConditions: { temp: '18–24°C', moisture: '65%', nutrients: 'Balanced NPK' },
      },
      {
        id: 'w4',
        stageNumber: 4,
        name: 'Heading & Grain Filling',
        startDay: 71,
        endDay: 100,
        description: 'Ears emerge from boot; pollination occurs and grains fill with starch.',
        keyTasks: ['Third irrigation during grain filling', 'Avoid terminal heat stress'],
        optimalConditions: { temp: '20–25°C', moisture: '60%', nutrients: 'Potash spray' },
      },
      {
        id: 'w5',
        stageNumber: 5,
        name: 'Maturity & Harvest Ready',
        startDay: 101,
        endDay: 120,
        description: 'Grains harden with <14% moisture content; straw turns golden yellow.',
        keyTasks: ['Grain moisture test with moisture meter', 'Combine harvesting and threshing'],
        optimalConditions: { temp: 'Warm, dry weather', moisture: '<14% grain', nutrients: 'Grade A golden' },
      },
    ],
  },
};

function getCropLifecycle(crop?: CropItem | null): CropLifecycleData {
  if (!crop) return CROP_LIFECYCLES.carrot!;
  const key = (crop.cropType ?? crop.name ?? 'carrot').toLowerCase();
  for (const [name, lifecycle] of Object.entries(CROP_LIFECYCLES)) {
    if (key.includes(name)) return lifecycle;
  }
  return CROP_LIFECYCLES.carrot!;
}

// ─────────────────────────────────────────────
// Crop Presets: text fallbacks for preset mode only (no farm_crops row).
// Linked Records figures and the hero photo never come from here.
// ─────────────────────────────────────────────

export interface CropPreset {
  defaultVariety: string;
  company: string;
  seedUsedCost: string;
  plantedOn: string;
  expectedHarvest: string;
  expectedQty: string;
  grade: string;
  diarySummary: string;
}

export const CROP_PRESETS: Record<string, CropPreset> = {
  carrot: {
    defaultVariety: 'Nantes',
    company: 'Namdhari',
    seedUsedCost: '300 g · ₹ 420',
    plantedOn: '20 Apr 2026',
    expectedHarvest: '20 Jul 2026',
    expectedQty: '1,100 kg · Grade A',
    grade: 'A',
    diarySummary: '14 logged · last 2 days ago',
  },
  tomato: {
    defaultVariety: 'Roma',
    company: 'Namdhari',
    seedUsedCost: '250 g · ₹ 480',
    plantedOn: '2 Jun 2026',
    expectedHarvest: '16 Aug 2026',
    expectedQty: '1,800 kg · Grade A',
    grade: 'A',
    diarySummary: '10 logged · last 1 day ago',
  },
  cabbage: {
    defaultVariety: 'Green Coronet',
    company: 'Mahyco',
    seedUsedCost: '150 g · ₹ 350',
    plantedOn: '26 Jun 2026',
    expectedHarvest: '3 Sep 2026',
    expectedQty: '1,500 kg · Grade A',
    grade: 'A',
    diarySummary: '6 logged · last 3 days ago',
  },
  potato: {
    defaultVariety: 'Kufri Jyoti',
    company: 'CPRI',
    seedUsedCost: '1,200 kg · ₹ 8,400',
    plantedOn: '10 May 2026',
    expectedHarvest: '18 Aug 2026',
    expectedQty: '3,200 kg · Grade A',
    grade: 'A',
    diarySummary: '8 logged · last 4 days ago',
  },
  radish: {
    defaultVariety: 'White Long',
    company: 'Syngenta',
    seedUsedCost: '200 g · ₹ 260',
    plantedOn: '1 Jul 2026',
    expectedHarvest: '10 Aug 2026',
    expectedQty: '900 kg · Grade A',
    grade: 'A',
    diarySummary: '4 logged · last 1 day ago',
  },
  beans: {
    defaultVariety: 'French Bush',
    company: 'Seminis',
    seedUsedCost: '500 g · ₹ 520',
    plantedOn: '15 May 2026',
    expectedHarvest: '25 Jul 2026',
    expectedQty: '1,200 kg · Grade A',
    grade: 'A',
    diarySummary: '9 logged · last 2 days ago',
  },
  wheat: {
    defaultVariety: 'Sharbati HD-2967',
    company: 'IARI',
    seedUsedCost: '40 kg · ₹ 1,800',
    plantedOn: '15 Nov 2025',
    expectedHarvest: '25 Mar 2026',
    expectedQty: '2,200 kg · Grade A',
    grade: 'A',
    diarySummary: '12 logged · last 1 day ago',
  },
};

function getCropPreset(crop?: CropItem | null): CropPreset {
  if (!crop) return CROP_PRESETS.carrot!;
  const key = (crop.cropType ?? crop.name ?? 'carrot').toLowerCase();
  for (const [name, preset] of Object.entries(CROP_PRESETS)) {
    if (key.includes(name)) return preset;
  }
  return CROP_PRESETS.carrot!;
}

export interface CropDetailScreenProps {
  crop?: CropItem | null;
  onBack?: () => void;
  onEdit?: () => void;
  onNavigateToDiary?: () => void;
  onNavigateToInputs?: () => void;
  onNavigateToWorkforce?: () => void;
  onNavigateToNPK?: () => void;
  onNavigateToMilestones?: () => void;
}

export function CropDetailScreen({
  crop,
  onBack,
  onEdit,
  onNavigateToDiary,
  onNavigateToInputs,
  onNavigateToWorkforce,
  onNavigateToNPK,
  onNavigateToMilestones,
}: CropDetailScreenProps): React.JSX.Element {
  // Listen for hardware back button on Android
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onBack) {
        onBack();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [onBack]);

  const cropId = crop?.id;
  const { farmCrop, cropPlot, diaryEntries, subActivityByKey, linked, loadingCrop, cropError, loadCropDetail } =
    useCropDetail(cropId);
  // A HARVESTED crop is a closed season: this screen becomes a read-only history
  // (no Edit). The server row wins; the list it was opened from covers the gap
  // before that row arrives.
  const isHarvested = (farmCrop?.status ?? crop?.cropStatus) === 'HARVESTED';

  const preset = getCropPreset(crop);
  const lifecycle = getCropLifecycle(crop);

  const plantedOnDate = farmCrop?.plantedOn ? new Date(farmCrop.plantedOn) : null;
  const expectedHarvestOnDate = farmCrop?.expectedHarvestOn ? new Date(farmCrop.expectedHarvestOn) : null;

  // Owner 2026-12-14: only the farmer's own seed variety, and the crop name once
  // when there is none ("Avocado", never "Avocado — Avocado"). Never the Crop
  // Master's variety (BR-257 hides it from farmers).
  const heroName = farmCrop ? farmCrop.cropName : crop?.name;
  const heroVariety = farmCrop
    ? displayVariety(farmCrop.cropName, farmCrop.seedVariety)
    : displayVariety(crop?.name ?? '', crop?.variety);
  const heroZone = farmCrop ? (cropPlot?.name ?? crop?.zone ?? '') : (crop?.zone ?? '');
  const title = heroName !== undefined
    ? heroVariety
      ? t('farmer.cropDetail.title', { crop: heroName, variety: heroVariety })
      : heroName
    : t('farmer.cropDetail.title', {
      crop: t('farmer.cropDetail.fallback.cropName'),
      variety: preset.defaultVariety,
    });
  const subtitle = heroName !== undefined
    ? heroVariety
      ? t('farmer.cropDetail.subtitle', { zone: heroZone, variety: heroVariety })
      : heroZone
    : t('farmer.cropDetail.subtitle', {
      zone: t('farmer.cropDetail.fallback.zone'),
      variety: preset.defaultVariety,
    });
  const daysOld = farmCrop
    ? plantedOnDate
      ? Math.max(0, daysBetween(plantedOnDate, new Date()))
      : 0
    : (crop?.daysOld ?? FALLBACK_DAYS_OLD);
  const daysToHarvest = farmCrop
    ? expectedHarvestOnDate
      ? daysBetween(new Date(), expectedHarvestOnDate)
      : 0
    : (crop?.statusDays ?? FALLBACK_DAYS_TO_HARVEST);
  const grade = farmCrop?.expectedGrade ? farmCrop.expectedGrade.replace('GRADE_', '') : preset.grade;
  const zoneArea = farmCrop
    ? `${cropPlot?.name ?? '—'}${cropPlot?.areaAcres !== null && cropPlot?.areaAcres !== undefined
      ? ` · ${cropPlot.areaAcres} ${t('farmer.cropDetail.unit.acres')}`
      : ''
    }`
    : crop
      ? `${crop.zoneShort} · ${crop.area}`
      : t('farmer.cropDetail.fallback.zoneArea');
  const varietyCompany = farmCrop
    ? `${farmCrop.seedVariety ?? '—'} · ${farmCrop.seedCompany ?? '—'}`
    : crop
      ? `${crop.variety || '—'} · ${preset.company}`
      : `${preset.defaultVariety} · ${preset.company}`;
  const seedUsedCost = farmCrop
    ? `${farmCrop.seedQuantity ?? '—'}${farmCrop.seedQuantityUnit ? ` ${farmCrop.seedQuantityUnit}` : ''} · ${farmCrop.seedCostPaise !== null ? formatMoney(fromPaise(farmCrop.seedCostPaise)) : '—'
    }`
    : preset.seedUsedCost;
  const plantedOn = farmCrop ? formatIsoDisplay(farmCrop.plantedOn) : preset.plantedOn;
  const expectedHarvest = farmCrop ? formatIsoDisplay(farmCrop.expectedHarvestOn) : preset.expectedHarvest;
  const expectedQty = farmCrop
    ? `${farmCrop.expectedYieldKg ?? '—'} ${t('farmer.cropDetail.unit.kg')}${farmCrop.expectedGrade ? ` · ${formatGradeLabel(farmCrop.expectedGrade)}` : ''
    }`
    : preset.expectedQty;

  // Newest first by the day the work was done (activityOn), never by when
  // the row was saved (loggedAt) — see cropDetail/format.ts.
  const diaryNewestFirst = (diaryEntries ?? []).slice().sort(compareDiaryNewestFirst);
  const mostRecentDiaryEntry = diaryNewestFirst[0] ?? null;
  const diarySummaryText =
    diaryEntries === null || diaryEntries === undefined
      ? preset.diarySummary
      : diaryEntries.length === 0
        ? t('farmer.crops.detail.diaryNone')
        : t('farmer.crops.detail.diarySummary', {
          count: diaryEntries.length,
          days: mostRecentDiaryEntry ? daysSinceDiaryActivity(mostRecentDiaryEntry) : 0,
        });
  const recentDiaryEntries = diaryNewestFirst.slice(0, RECENT_DIARY_LIMIT);
  // The crop's own photo when the item carries one, else the bundled stock
  // photo of that crop type (same helper as the dashboard and listings), else
  // null -> neutral placeholder. Never another crop's picture.
  const heroPhoto: ImageSourcePropType | null = crop?.imageUri
    ? { uri: crop.imageUri }
    : cropPhotoFor(farmCrop?.cropIconKey, farmCrop?.cropName, crop?.name);
  // BR-263: the crop type's picture for the hero thumbnail. The re-read server
  // row wins (its signed URL is the freshest); until it is back, the URL the
  // list screen was opened with.
  const cropImageUrl = farmCrop ? (farmCrop.cropImageUrl ?? null) : (crop?.imageUrl ?? null);
  // BR-263 item 10: the crop type's category under the name; the re-read row wins, as above.
  const categoryLabel = cropCategoryLabel(farmCrop ?? crop ?? {});
  // Closed season: "Harvested on" / "Season (days)" replace the growing counts.
  const harvested = isHarvested ? harvestedStats(farmCrop) : null;

  // Growth Lifecycle calculations
  const totalCycleDays = lifecycle.totalDays;

  // Identify current active stage
  let activeStageIndex = lifecycle.stages.findIndex(
    (st) => daysOld >= st.startDay && daysOld <= st.endDay
  );
  if (activeStageIndex === -1) {
    activeStageIndex = daysOld > totalCycleDays ? lifecycle.stages.length - 1 : 0;
  }
  const currentStage = lifecycle.stages[activeStageIndex] ?? lifecycle.stages[0];

  // Linked Records: each line is its sub-screen's own API figure, or '—'.
  const milestonesSummary = milestonesSummaryText(linked.milestones);
  const inputsSummary = inputsSummaryText(linked.inputs);
  const workforceSummary = workforceSummaryText(linked.workforce);
  const npkSummary = npkSummaryText(linked.npk);

  if (cropId && loadingCrop) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <Skeleton width="100%" height={HERO_SKELETON_HEIGHT} borderRadius={radius.xl} />
          <Skeleton width="100%" height={CARD_SKELETON_HEIGHT} borderRadius={radius.xl} />
          <Skeleton width="100%" height={CARD_SKELETON_HEIGHT} borderRadius={radius.xl} />
        </View>
      </SafeAreaView>
    );
  }

  if (cropId && cropError) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.errorContainer}>
          <ErrorState error={cropError} onRetry={loadCropDetail} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.container}>
      <ScreenStatusBar barStyle="light-content" translucent backgroundColor="transparent" />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <CropHeroCard
          photo={heroPhoto}
          imageUrl={cropImageUrl}
          cropName={farmCrop?.cropName ?? crop?.name}
          categoryLabel={categoryLabel}
          title={title}
          subtitle={subtitle}
          daysOld={daysOld}
          daysToHarvest={daysToHarvest}
          grade={grade}
          harvested={harvested}
          onBack={onBack}
          onEdit={onEdit}
          showEdit={!isHarvested}
        />

        {/* Content body below hero */}
        <View style={styles.bodyContent}>
          <CropDetailsSection
            farmCrop={farmCrop}
            currentStage={currentStage}
            zoneArea={zoneArea}
            varietyCompany={varietyCompany}
            seedUsedCost={seedUsedCost}
            plantedOn={plantedOn}
            expectedHarvest={expectedHarvest}
            expectedQty={expectedQty}
          />

          <LinkedRecordsSection
            milestonesSummary={milestonesSummary}
            diarySummaryText={diarySummaryText}
            inputsSummary={inputsSummary}
            workforceSummary={workforceSummary}
            npkSummary={npkSummary}
            onNavigateToMilestones={onNavigateToMilestones}
            onNavigateToDiary={onNavigateToDiary}
            onNavigateToInputs={onNavigateToInputs}
            onNavigateToWorkforce={onNavigateToWorkforce}
            onNavigateToNPK={onNavigateToNPK}
          />

          <RecentDiarySection
            hasFarmCrop={farmCrop !== null}
            recentDiaryEntries={recentDiaryEntries}
            subActivityByKey={subActivityByKey}
            onNavigateToDiary={onNavigateToDiary}
          />

          <View style={styles.bottomSpacer} />
        </View>
      </ScrollView>
    </View>
  );
}

// Stylesheet (strictly no raw hex literals)

const SCROLL_PADDING_BOTTOM = 40;
const LOADING_GAP = 14;
const ERROR_PADDING = 24;
const BODY_PADDING_TOP = 18;
const BOTTOM_SPACER_HEIGHT = 30;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: P.paleStoneBg,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: SCROLL_PADDING_BOTTOM,
  },
  loadingContainer: {
    flex: 1,
    padding: spacing.lg,
    gap: LOADING_GAP,
    justifyContent: 'center',
  },
  errorContainer: {
    flex: 1,
    padding: ERROR_PADDING,
    justifyContent: 'center',
  },
  bodyContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: BODY_PADDING_TOP,
  },
  bottomSpacer: {
    height: BOTTOM_SPACER_HEIGHT,
  },
});
