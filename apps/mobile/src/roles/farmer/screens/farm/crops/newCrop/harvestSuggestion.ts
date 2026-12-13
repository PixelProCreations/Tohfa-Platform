/**
 * BR-301: the New Crop expected-harvest suggestion, from the chosen crop's own
 * days to harvest in the crop master (`durationDays`), never from one fixed
 * default for every crop.
 *
 * The duration text is read only with BR-290's `parseDurationDays`, so New Crop
 * and the TOHFA Calendar agree on what "70 days" or "90 - 120 days" means; a
 * range uses its minimum, as the calendar's estimated harvest does (BR-290 D4).
 * Anything that does not parse is "not set" and is never guessed. A perennial
 * (tree) crop gets no exact date at all: its days to harvest do not describe a
 * fresh planting's first picking.
 *
 * Pure: no React, no t(). The form and the dates step decide what to show.
 */
import type { CropMasterResponse } from '../../../../api/crops';
import { addDaysIso, parseDurationDays } from '../../../dashboard/tohfaCalendarLogic';
import { toIsoDate } from './constants';

export type HarvestSuggestion =
  | { kind: 'date'; date: Date; days: number }
  | { kind: 'perennial' }
  | { kind: 'unknown' };

export function suggestHarvestDate(
  crop: Pick<CropMasterResponse, 'durationDays' | 'isPerennial'> | undefined,
  plantedOn: Date,
): HarvestSuggestion {
  if (!crop) return { kind: 'unknown' };
  if (crop.isPerennial === true) return { kind: 'perennial' };
  const duration = parseDurationDays(crop.durationDays);
  if (!duration) return { kind: 'unknown' };
  // Calendar-day arithmetic on the ISO date (UTC inside addDaysIso), then back to
  // a local midnight Date like the rest of this form, so a DST shift cannot move it.
  const harvestIso = addDaysIso(toIsoDate(plantedOn), duration.minDays);
  const [year, month, day] = harvestIso.split('-').map(Number) as [number, number, number];
  return { kind: 'date', date: new Date(year, month - 1, day), days: duration.minDays };
}
