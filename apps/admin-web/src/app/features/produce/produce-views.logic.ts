/**
 * Which Produce & Crop view the URL asks for, where Back goes, and who may open what. The web keeps the state of the
 * mobile ProduceControlFlow stack (origin/Dev) in the `/produce` query params, so a reload reopens the same view.
 *
 * The codes are docs/rbac.json's and only hide what the server would refuse (root CLAUDE.md 2.1).
 */
import type { ProduceStringKey } from './produce.strings';

export const PERM = {
  calendar: 'produce.calendar.view_consolidated',
  crops: 'admin.crop_taxonomy.manage',
  catalog: 'admin.catalog_options.manage',
  diary: 'admin.diary_taxonomy.manage',
  events: 'platform.event.manage',
  farmers: 'farmer.profile.view_all',
} as const;

export type Can = (code: string) => boolean;

export const PRODUCE_VIEWS = ['calendar', 'breakdown', 'forecast', 'history', 'record', 'farm_data', 'crop_form', 'event_form', 'record_form'] as const;
export type ProduceView = (typeof PRODUCE_VIEWS)[number];

/** An unknown or removed view (crop_compare, product_listings, ...) opens the calendar. */
export function parseProduceView(raw: string | null | undefined): ProduceView {
  return PRODUCE_VIEWS.find((v) => v === raw) ?? 'calendar';
}

export type FarmDataTab = 'diary_activity' | 'plants' | 'crop_types' | 'livestock' | 'assets' | 'platform_events';

/** The mobile pill row, left to right. */
export const FARM_DATA_TABS: readonly { tab: FarmDataTab; label: ProduceStringKey }[] = [
  { tab: 'diary_activity', label: 'produce.cropData.tab.diary' },
  { tab: 'plants', label: 'produce.cropData.tab.plants' },
  { tab: 'crop_types', label: 'produce.cropData.tab.crops' },
  { tab: 'livestock', label: 'produce.cropData.tab.livestock' },
  { tab: 'assets', label: 'produce.cropData.tab.assets' },
  { tab: 'platform_events', label: 'produce.cropData.tab.events' },
];

export function parseFarmDataTab(raw: string | null | undefined): FarmDataTab {
  return FARM_DATA_TABS.find((t) => t.tab === raw)?.tab ?? 'crop_types';
}

export type RecordTab = 'Diary' | 'Plant' | 'Crops' | 'Livestock' | 'Assets';
const RECORD_TAB_NAMES: readonly RecordTab[] = ['Diary', 'Plant', 'Crops', 'Livestock', 'Assets'];

export function parseRecordTab(raw: string | null | undefined): RecordTab {
  return RECORD_TAB_NAMES.find((t) => t === raw) ?? 'Diary';
}

export interface ProduceTarget {
  view: ProduceView;
  /** Farm Data tab, or the farm record form's tab. */
  tab?: string | undefined;
  /** The record, crop, event or diary category the view is about. */
  id?: string | undefined;
  /** `view` opens the crop form read-only. */
  mode?: 'view' | undefined;
  /** The list a record was opened from. */
  from?: 'breakdown' | 'history' | undefined;
}

export function produceQueryParams(target: ProduceTarget): Record<string, string> {
  const out: Record<string, string> = target.view === 'calendar' ? {} : { view: target.view };
  for (const key of ['tab', 'id', 'mode', 'from'] as const) {
    const value = target[key];
    if (value !== undefined && value !== '') out[key] = value;
  }
  return out;
}

const RECORD_TAB_HOME: Readonly<Record<RecordTab, FarmDataTab>> = {
  Diary: 'diary_activity', Plant: 'plants', Crops: 'crop_types', Livestock: 'livestock', Assets: 'assets',
};

/** The view mobile's Back opens; null leaves the module. */
export function parentTarget(target: ProduceTarget): ProduceTarget | null {
  switch (target.view) {
    case 'calendar':
      return null;
    case 'crop_form':
      return { view: 'farm_data', tab: 'crop_types' };
    case 'event_form':
      return { view: 'farm_data', tab: 'platform_events' };
    case 'record_form':
      return { view: 'farm_data', tab: RECORD_TAB_HOME[parseRecordTab(target.tab)] };
    case 'record':
      return { view: target.from ?? 'breakdown' };
    default:
      return { view: 'calendar' };
  }
}

/** Mobile's Farm Data tile: any one of the three manage codes. */
export function canOpenFarmData(can: Can): boolean {
  return can(PERM.crops) || can(PERM.diary) || can(PERM.events);
}

export function canOpenProduceView(view: ProduceView, can: Can): boolean {
  if (!can(PERM.calendar)) return false;
  switch (view) {
    case 'crop_form':
      return can(PERM.crops);
    case 'event_form':
      return can(PERM.events);
    case 'farm_data':
    case 'record_form':
      return canOpenFarmData(can);
    default:
      return true;
  }
}

export type FarmDataCta = 'addCropType' | 'addCatalogOption' | 'plantCrop' | 'addDiaryEntry' | 'registerAnimal' | 'registerAsset' | 'createEvent';

/** The add buttons of a tab. The animal and asset forms save nothing, so (like mobile) they need no code of their own. */
export function farmDataCtas(tab: FarmDataTab, can: Can): FarmDataCta[] {
  const catalog: FarmDataCta[] = can(PERM.catalog) ? ['addCatalogOption'] : [];
  switch (tab) {
    case 'crop_types':
      return can(PERM.crops) ? ['addCropType'] : [];
    case 'plants':
      return can(PERM.crops) ? [...catalog, 'plantCrop'] : catalog;
    case 'diary_activity':
      return can(PERM.diary) ? ['addDiaryEntry'] : [];
    case 'livestock':
      return [...catalog, 'registerAnimal'];
    case 'assets':
      return [...catalog, 'registerAsset'];
    case 'platform_events':
      return can(PERM.events) ? ['createEvent'] : [];
  }
}

/** A crop by id, or by the code / slug a link from another module carries. */
export function findCrop<T extends { id: string; code?: string | undefined; slug: string }>(crops: readonly T[], key: string): T | undefined {
  return crops.find((c) => c.id === key) ?? crops.find((c) => c.code === key || c.slug === key);
}
