/** Display text for gram figures on the stock screens; a figure that is not known is the dash. */
import { formatKg } from './inventory-dashboard.logic';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';

export function kgText(grams: unknown): string {
  return typeof grams === 'number' ? S.kg(formatKg(grams)) : S.NONE;
}

/** `+100 KG` / `−5 KG` / `0 KG`. */
export function signedKgText(grams: unknown): string {
  if (typeof grams !== 'number') return S.NONE;
  return S.signedKg(formatKg(Math.abs(grams)), grams < 0 ? 'minus' : grams > 0 ? 'plus' : 'none');
}
