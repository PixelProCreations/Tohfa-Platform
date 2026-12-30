/**
 * Value helpers shared by the Farmer Detail view-model files (model.ts, soilModel.ts): the i18n
 * dash for a missing value, and the DetailRow a tab draws. Kept apart so neither file imports the
 * other in a cycle.
 */
import { t } from '../../../i18n';
import type { AdminTone } from '../../../theme';
import { formatAdminDay } from '../../../utils/datetime';

export function noValue(): string {
  return t('farmerDetail.noValue');
}

export function orDash(value: string | null | undefined): string {
  if (value === null || value === undefined) return noValue();
  const trimmed = value.trim();
  return trimmed === '' ? noValue() : trimmed;
}

export function dayOrDash(iso: string | null | undefined): string {
  if (iso === null || iso === undefined) return noValue();
  return orDash(formatAdminDay(iso));
}

export interface DetailRow {
  label: string;
  value: string;
  /** Dev's "Locked" pill (mobile, Aadhaar: BR-33). */
  locked?: boolean;
  tone?: AdminTone;
  /** A pill beside the value, e.g. the server's soil band label (BR-40). */
  chip?: { label: string; tone: AdminTone | 'neutral' };
}

export function present(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}
