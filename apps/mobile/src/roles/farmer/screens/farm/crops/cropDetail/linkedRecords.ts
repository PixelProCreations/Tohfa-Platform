import { format as formatMoney, fromPaise } from '@tohfa/shared-types';
import { t } from '../../../../../../i18n/farmer';
import type { CropMilestonesListResponse, CropNpkContributionResponse, FarmCropResponse } from '../../../../api/crops';
import type { CropHoursSummary } from '../../../../api/workforce';
import type { InputApplicationsData } from '../inputApplications';
import { formatNpkKg } from '../npkFormat';
import { daysBetween, formatIsoDisplay } from './format';

/**
 * The LINKED RECORDS summary lines and the HARVESTED hero stats on Crop Detail.
 *
 * Every figure here is read from the same API source as the sub-screen the
 * card opens, and derived the same way, so the card can never disagree with
 * what the farmer sees after tapping it:
 *  - Milestones  -> CropMilestonesScreen: the server's completedCount /
 *    totalCount / progressPct (BR-57c), not a count of the items.
 *  - Inputs      -> CropInputsAppliedScreen: loadInputApplications('history')
 *    for this crop (its crop_inputs plus pest logs tied to it).
 *  - Workforce   -> CropWorkforceHoursScreen: the server's crop-hours summary.
 *  - NPK         -> CropNPKContributionScreen: the npk-contribution totals.
 *
 * A figure that is still loading, failed, or cannot be stated exactly is
 * NO_VALUE — never a sample number.
 */

/** Shown wherever there is no real figure. */
export const NO_VALUE = '—';

export type Loadable<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; value: T };

export interface CropLinkedRecords {
  milestones: Loadable<CropMilestonesListResponse>;
  inputs: Loadable<InputApplicationsData>;
  /** `null` value: the farmer has no farm to read labour from. */
  workforce: Loadable<CropHoursSummary | null>;
  npk: Loadable<CropNpkContributionResponse>;
}

export const LINKED_RECORDS_LOADING: CropLinkedRecords = {
  milestones: { status: 'loading' },
  inputs: { status: 'loading' },
  workforce: { status: 'loading' },
  npk: { status: 'loading' },
};

export function milestonesSummaryText(milestones: Loadable<CropMilestonesListResponse>): string {
  if (milestones.status !== 'ready') return NO_VALUE;
  const { completedCount, totalCount, progressPct } = milestones.value;
  return t('farmer.cropDetail.linked.milestonesProgress', {
    done: completedCount,
    total: totalCount,
    // Rounded exactly as CropMilestonesScreen rounds it.
    percent: Math.round(progressPct),
  });
}

export function inputsSummaryText(inputs: Loadable<InputApplicationsData>): string {
  if (inputs.status !== 'ready') return NO_VALUE;
  // An abandoned cursor or a zone whose pest logs failed would undercount:
  // say nothing rather than a number that is too low.
  if (!inputs.value.complete || inputs.value.partial) return NO_VALUE;
  const count = inputs.value.applications.length;
  if (count === 0) return t('farmer.cropDetail.linked.inputsNone');
  if (count === 1) return t('farmer.cropDetail.linked.inputsSummaryOne');
  return t('farmer.cropDetail.linked.inputsSummary', { count });
}

export function workforceSummaryText(workforce: Loadable<CropHoursSummary | null>): string {
  if (workforce.status !== 'ready' || workforce.value === null) return NO_VALUE;
  const { hoursLogged, workersInvolved, totalCostPaise } = workforce.value;
  if (hoursLogged === 0 && workersInvolved === 0) return t('farmer.cropDetail.linked.workforceNone');
  // Integer paise from the server -> Money (root CLAUDE.md §2.2); never divided as a float here.
  if (!Number.isSafeInteger(totalCostPaise)) return NO_VALUE;
  return t('farmer.cropDetail.linked.workforceSummary', {
    hours: hoursLogged,
    cost: formatMoney(fromPaise(totalCostPaise)),
  });
}

export function npkSummaryText(npk: Loadable<CropNpkContributionResponse>): string {
  if (npk.status !== 'ready') return NO_VALUE;
  const { totalNitrogenKg, totalPhosphorusKg, totalPotassiumKg } = npk.value;
  if (![totalNitrogenKg, totalPhosphorusKg, totalPotassiumKg].every(Number.isFinite)) return NO_VALUE;
  return t('farmer.cropDetail.linked.npkSummary', {
    nitrogen: formatNpkKg(totalNitrogenKg),
    phosphorus: formatNpkKg(totalPhosphorusKg),
    potassium: formatNpkKg(totalPotassiumKg),
  });
}

export interface HarvestedStats {
  /** "25 Aug 2026", or NO_VALUE when no harvest date is recorded. */
  harvestedOn: string;
  /** Whole days plantedOn -> actualHarvestOn, or NO_VALUE when either date is missing. */
  seasonDays: string;
}

/**
 * A HARVESTED crop is a closed season: "days old" and "days to harvest" stop
 * meaning anything (the latter goes negative). Its hero shows when it was
 * harvested and how long the season ran instead, both from the server row.
 */
export function harvestedStats(farmCrop: FarmCropResponse | null): HarvestedStats {
  const harvestedOnIso = farmCrop?.actualHarvestOn ?? null;
  const plantedOnIso = farmCrop?.plantedOn ?? null;
  const harvestedOn = harvestedOnIso ? formatIsoDisplay(harvestedOnIso) : NO_VALUE;
  if (!harvestedOnIso || !plantedOnIso) return { harvestedOn, seasonDays: NO_VALUE };
  const days = daysBetween(new Date(plantedOnIso), new Date(harvestedOnIso));
  // A harvest recorded before planting is bad data, not a negative season.
  return { harvestedOn, seasonDays: Number.isFinite(days) && days >= 0 ? String(days) : NO_VALUE };
}
