/**
 * Pure rules behind CatalogDropdown: which option a saved value matches, what
 * the box shows, and how an option is labelled. No React here, so every rule
 * is unit-testable in plain Node.
 */
import type { CatalogOption } from '../../../api/catalogOptions';
import type { Locale } from '../../../../../i18n/farmer';

/** Which option field the form stores: the name (free-text records) or the code (animal species). */
export type CatalogValueField = 'name' | 'code';

/** The picker key of the trailing "Other" choice. Option ids are UUIDs, so it cannot collide. */
export const OTHER_OPTION_KEY = '__other__';

/** Tamil name when the app is in Tamil and the admin entered one, else the name. */
export function catalogOptionLabel(option: CatalogOption, locale: Locale): string {
  return locale === 'ta' && option.nameTa ? option.nameTa : option.name;
}

function normalise(text: string): string {
  return text.trim().toLocaleLowerCase();
}

/**
 * The option a saved value stands for. Codes match exactly; names match
 * ignoring case and surrounding spaces, and also against the Tamil name so a
 * record typed in Tamil still finds its option.
 */
export function findCatalogOption(
  options: readonly CatalogOption[],
  value: string,
  field: CatalogValueField,
): CatalogOption | undefined {
  if (value.trim() === '') return undefined;
  if (field === 'code') return options.find((o) => o.code === value);
  const wanted = normalise(value);
  return options.find((o) => normalise(o.name) === wanted || (o.nameTa !== null && normalise(o.nameTa) === wanted));
}

export type CatalogSelection =
  | { kind: 'option'; option: CatalogOption }
  /** "Other" is chosen: the typed text is the value. */
  | { kind: 'other' }
  /** A saved value that is not (or no longer) in a list without "Other". */
  | { kind: 'unlisted' }
  | { kind: 'none' };

/**
 * What the dropdown box shows for `value`.
 *
 * `otherChosen` is the farmer's explicit pick of "Other": it wins even when the
 * text being typed happens to equal a listed name, so the input never vanishes
 * mid-typing. A saved value that matches nothing preselects "Other" (when the
 * list has it), so editing an old record never loses its text.
 */
export function resolveCatalogSelection(args: {
  options: readonly CatalogOption[];
  value: string;
  field: CatalogValueField;
  allowOther: boolean;
  otherChosen: boolean;
}): CatalogSelection {
  const { options, value, field, allowOther, otherChosen } = args;
  if (allowOther && otherChosen) return { kind: 'other' };
  const option = findCatalogOption(options, value, field);
  if (option) return { kind: 'option', option };
  if (value.trim() === '') return { kind: 'none' };
  return allowOther ? { kind: 'other' } : { kind: 'unlisted' };
}

/** `GUINEA_FOWL` -> `Guinea Fowl`: the label of a code the app has no translation for. */
export function titleCaseCode(code: string): string {
  return code
    .split(/[_\s]+/)
    .filter((word) => word !== '')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}
