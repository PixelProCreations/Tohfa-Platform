import { appAlert } from '@tohfa/mobile-ui';
import { getLocale, t } from '../../../../../i18n/farmer';
import type { CatalogOption } from '../../../api/catalogOptions';
import { catalogOptionLabel, findCatalogOption } from '../catalogOptions/catalogDropdownModel';

/**
 * Purpose and target-pest display for Add / Edit Input Applied and the input
 * history (BR-56k).
 *
 * The pick lists are admin-managed now (the app no longer carries its own):
 *  - purpose: GET /farmers/me/catalog-options?kind=INPUT_PURPOSE (BR-306). The
 *    form stores the option's stable CODE, so a row recorded in Tamil reads the
 *    same as one recorded in English, and the label is looked up again on display;
 *  - target pest: the pest library (GET /pest-library). The form stores the
 *    pest's NAME.
 *
 * Any stored value that is not (or no longer) in the list -- an older client's
 * code such as APHIDS, an option the admin retired, or a list that has not
 * loaded -- is shown exactly as it was stored rather than dropped. That is the
 * display of saved data, not a substitute list.
 */

/** The localized label for a stored purpose code; an unknown value is shown as stored. */
export function purposeLabel(value: string, options: readonly CatalogOption[]): string {
  const option = findCatalogOption(options, value, 'code');
  return option ? catalogOptionLabel(option, getLocale()) : value;
}

/** The stored target pest as shown: a library pest's name, or an older stored value as-is. */
export function targetPestLabel(value: string): string {
  return value;
}

/**
 * The one delete confirmation for a crop input (BR-56l), shared by the history
 * row and the edit screen so both ask the same question. `onConfirm` runs only
 * when the farmer taps Delete.
 */
export function confirmDeleteCropInput(inputName: string, onConfirm: () => void): void {
  appAlert(
    t('farmer.inputHistory.deleteConfirm.title'),
    t('farmer.inputHistory.deleteConfirm.body', { name: inputName }),
    [
      { text: t('farmer.common.cancel'), style: 'cancel' },
      { text: t('farmer.inputHistory.deleteConfirm.confirm'), style: 'destructive', onPress: onConfirm },
    ],
    { tone: 'warning' },
  );
}
