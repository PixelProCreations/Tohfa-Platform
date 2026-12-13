/**
 * Pure rules behind the Livestock list's species filter: which rows the filter
 * offers and what each is called. No React, so it is unit-testable in Node.
 *
 * Animals store the species CODE, so every row's `key` is a code ('All species'
 * for the no-filter row, which is also its label, as before).
 */
import type { CatalogOption } from '../../../api/catalogOptions';
import type { Locale } from '../../../../../i18n/farmer';
import { catalogOptionLabel, titleCaseCode } from '../catalogOptions/catalogDropdownModel';

/** Key and label of the "no filter" row. */
export const ALL_SPECIES = 'All species';

export interface SpeciesFilterOption {
  /** `ALL_SPECIES`, or the species code the server filters on. */
  key: string;
  label: string;
}

/** Used when the admin list cannot be loaded or is empty: the app's original five. */
const FALLBACK_SPECIES: readonly SpeciesFilterOption[] = [
  { key: 'CATTLE', label: 'Cattle' },
  { key: 'BUFFALO', label: 'Buffalo' },
  { key: 'GOAT', label: 'Goat' },
  { key: 'POULTRY', label: 'Poultry' },
  { key: 'SHEEP', label: 'Sheep' },
];

/**
 * "All species", then each active master species, then any code seen on the
 * farmer's animals that is no longer in the active list (an admin retired it
 * later) so those animals stay filterable. With no usable master list (failed
 * load, still loading, empty) it is exactly the original fixed five.
 */
export function buildSpeciesFilterOptions(args: {
  master: readonly CatalogOption[] | null;
  seenCodes: readonly string[];
  locale: Locale;
}): SpeciesFilterOption[] {
  const { master, seenCodes, locale } = args;
  const all: SpeciesFilterOption = { key: ALL_SPECIES, label: ALL_SPECIES };
  if (master === null || master.length === 0) return [all, ...FALLBACK_SPECIES];

  const rows: SpeciesFilterOption[] = master.map((o) => ({ key: o.code, label: catalogOptionLabel(o, locale) }));
  const listed = new Set(rows.map((r) => r.key));
  for (const code of seenCodes) {
    if (listed.has(code)) continue;
    listed.add(code);
    rows.push({ key: code, label: titleCaseCode(code) });
  }
  return [all, ...rows];
}

/** What the filter pill shows for the selected key. */
export function speciesFilterLabel(options: readonly SpeciesFilterOption[], key: string): string {
  return options.find((o) => o.key === key)?.label ?? titleCaseCode(key);
}
