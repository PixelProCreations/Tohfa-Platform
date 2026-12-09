import { t } from '../../../../../i18n/farmer';

/**
 * A kg total from the npk-contribution API, at most 2 decimals, without
 * trailing zeros ("1.5 kg"). Shared by the NPK Contribution screen and Crop
 * Detail's NPK summary line so the card always prints the same figure the
 * screen it opens shows.
 */
export function formatNpkKg(kg: number): string {
  return t('farmer.npkContribution.amountKg', { amount: String(Math.round(kg * 100) / 100) });
}
