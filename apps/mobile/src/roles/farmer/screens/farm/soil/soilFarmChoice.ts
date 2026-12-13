import type { Farm } from '../../../api/farms';
import { t } from '../../../../../i18n/farmer';

/** The few `Farm` fields the soil farm choice reads. */
export type SoilFarmOption = Pick<Farm, 'id' | 'name' | 'isPrimary' | 'village' | 'district'>;

/**
 * Which farm a soil screen opens on.
 *
 * A farmer runs ONE operation with land in several places, each its own `farms`
 * row (see api/farms.ts). The soil hub used to take a blind `farms[0]`, so a
 * second farm's soil data was unreachable. Order of preference:
 *   1. `preferredId` -- the farm the farmer already chose (route param / the
 *      hub's current choice), when it is still one of their farms;
 *   2. the farmer's primary farm;
 *   3. the first farm.
 * Returns '' when the farmer has no farm -- callers show their own "no farm" state.
 */
export function defaultSoilFarmId(farms: readonly SoilFarmOption[], preferredId?: string): string {
  if (preferredId && farms.some((f) => f.id === preferredId)) return preferredId;
  return (farms.find((f) => f.isPrimary) ?? farms[0])?.id ?? '';
}

/** "Village, District" under a farm's name in the picker; '' when neither is recorded. */
export function farmLocationLine(farm: SoilFarmOption): string {
  const village = farm.village?.trim() ?? '';
  const district = farm.district?.trim() ?? '';
  if (village && district) return t('farmer.soil.farm.location', { village, district });
  return village || district;
}
