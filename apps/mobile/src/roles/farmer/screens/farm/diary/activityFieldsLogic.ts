/**
 * Pure form-state, validation, and date/time formatting logic for New Diary Entry (BR-267, BR-268).
 */
import {
  buildDiaryActivityFieldsPayload,
  checkDiaryActivityFields,
  DIARY_ENTRY_DESIGN_DEFAULTS,
  DIARY_FIELD_LIMITS,
  diaryActivityFieldsFor,
  missingRequiredDiaryFields,
  type DiaryFieldDef,
  type DiaryNumericLimits,
} from '@tohfa/shared-types';

export {
  buildDiaryActivityFieldsPayload,
  DIARY_ENTRY_DESIGN_DEFAULTS,
  DIARY_FIELD_LIMITS,
  diaryActivityFieldsFor,
};

export interface QtyDraftValue {
  value: string;
  unit: string;
}

export type ActivityFormValues = Record<string, unknown>;

export interface ActivityFieldValidationError {
  key:
    | 'farmer.farmDiary.newEntry.step3.fieldRequired'
    | 'farmer.farmDiary.newEntry.step3.minutesValidationError'
    | 'farmer.farmDiary.newEntry.step3.fieldInvalidNumber'
    | 'farmer.farmDiary.newEntry.step3.fieldInvalidQty'
    | 'farmer.farmDiary.newEntry.step3.fieldInvalidText';
  params?: Record<string, string | number>;
}

/**
 * Initial form values for `subActivityKey` following D1, D4, D8:
 * - Required segmented choices start at options[0]; optional start empty unless preselectOptionalChoices.
 * - Steppers start at design default (D4).
 * - Quantity fields pre-select their first allowed unit with empty value (M1).
 * - Text, number and Time Spent (`minutes`) start empty.
 */
export function createInitialActivityFieldValues(subActivityKey: string): ActivityFormValues {
  const fields = diaryActivityFieldsFor(subActivityKey);
  const initial: ActivityFormValues = {};

  for (const field of fields) {
    switch (field.type) {
      case 'segmented': {
        initial[field.key] =
          field.required || DIARY_ENTRY_DESIGN_DEFAULTS.preselectOptionalChoices
            ? field.options?.[0]
            : undefined;
        break;
      }
      case 'stepper': {
        initial[field.key] = field.default ?? 0;
        break;
      }
      case 'qty': {
        initial[field.key] = { value: '', unit: field.units?.[0] ?? '' } satisfies QtyDraftValue;
        break;
      }
      case 'number':
      case 'text':
      case 'minutes': {
        initial[field.key] = '';
        break;
      }
    }
  }

  return initial;
}

/**
 * D4: required segmented options stay selected; optional segmented options toggle off on a second tap.
 */
export function toggleSegmentedValue(
  field: DiaryFieldDef,
  currentValue: unknown,
  tappedOption: string,
): string | undefined {
  if (field.required) {
    return tappedOption;
  }
  return currentValue === tappedOption ? undefined : tappedOption;
}

/**
 * D9: steppers never go below min (0) or above limits.max (999 for labourCount/bedCount, 1_000_000 otherwise).
 */
export function stepStepperValue(field: DiaryFieldDef, currentValue: unknown, delta: number): number {
  const limits: DiaryNumericLimits =
    field.limits && 'max' in field.limits ? field.limits : DIARY_FIELD_LIMITS.count;
  const cur = typeof currentValue === 'number' && Number.isFinite(currentValue)
    ? Math.trunc(currentValue)
    : (Number(currentValue) || 0);
  const next = cur + delta;
  return Math.max(limits.min, Math.min(limits.max, next));
}

export function parseMinutesValue(values: Readonly<Record<string, unknown>>): number | null {
  const raw = values['minutes'];
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isInteger(n) && n > 0 ? n : null;
  }
  return null;
}

export function validateActivityFieldsForm(
  subActivityKey: string,
  values: Readonly<Record<string, unknown>>,
  maxMinutes: number,
): { valid: boolean; errors: Record<string, ActivityFieldValidationError> } {
  const fields = diaryActivityFieldsFor(subActivityKey);
  const errors: Record<string, ActivityFieldValidationError> = {};
  const missing = new Set(missingRequiredDiaryFields(subActivityKey, values));

  for (const field of fields) {
    if (missing.has(field.key)) {
      if (field.key === 'minutes') {
        errors['minutes'] = {
          key: 'farmer.farmDiary.newEntry.step3.minutesValidationError',
          params: { max: maxMinutes },
        };
      } else {
        errors[field.key] = {
          key: 'farmer.farmDiary.newEntry.step3.fieldRequired',
          params: { fieldKey: field.key },
        };
      }
      continue;
    }

    const raw = values[field.key];
    if (field.type === 'minutes') {
      const m = parseMinutesValue(values);
      if (m === null || m < 1 || m > maxMinutes) {
        errors['minutes'] = {
          key: 'farmer.farmDiary.newEntry.step3.minutesValidationError',
          params: { max: maxMinutes },
        };
      }
      continue;
    }

    if (field.type === 'qty') {
      const qtyObj = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<QtyDraftValue>;
      const valStr = typeof qtyObj.value === 'string' ? qtyObj.value.trim() : String(qtyObj.value ?? '').trim();
      if (valStr.length === 0) continue; // optional empty
      const num = Number(valStr);
      if (!Number.isFinite(num)) {
        errors[field.key] = {
          key: 'farmer.farmDiary.newEntry.step3.fieldInvalidQty',
          params: { max: DIARY_FIELD_LIMITS.qty.max },
        };
      } else {
        const check = checkDiaryActivityFields(subActivityKey, {
          [field.key]: { value: num, unit: qtyObj.unit ?? '' },
        });
        if (check[`activityFields.${field.key}`]) {
          errors[field.key] = {
            key: 'farmer.farmDiary.newEntry.step3.fieldInvalidQty',
            params: { max: DIARY_FIELD_LIMITS.qty.max },
          };
        }
      }
      continue;
    }

    if (field.type === 'number' || field.type === 'stepper') {
      const rawStr = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
      if (rawStr.length === 0) continue; // optional empty
      const num = Number(rawStr);
      const limits =
        field.limits && 'max' in field.limits ? field.limits : DIARY_FIELD_LIMITS.count;
      if (!Number.isFinite(num) || checkDiaryActivityFields(subActivityKey, { [field.key]: num })[`activityFields.${field.key}`]) {
        errors[field.key] = {
          key: 'farmer.farmDiary.newEntry.step3.fieldInvalidNumber',
          params: { min: limits.min, max: limits.max },
        };
      }
      continue;
    }

    if (field.type === 'text') {
      const rawStr = typeof raw === 'string' ? raw.trim() : '';
      if (rawStr.length === 0) continue; // optional empty
      if (checkDiaryActivityFields(subActivityKey, { [field.key]: rawStr })[`activityFields.${field.key}`]) {
        errors[field.key] = {
          key: 'farmer.farmDiary.newEntry.step3.fieldInvalidText',
          params: { max: DIARY_FIELD_LIMITS.text.maxLength },
        };
      }
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

/** `"Irrigation (drip/sprinkler/flood)"` -> `"Irrigation"`. */
export function stripActivityBracket(name: string): string {
  const cleaned = name.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return cleaned || name.trim();
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function formatIsoLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function formatWallClockHHMM(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatDiaryDateTimeDisplay(date: Date, timeRef: Date): string {
  const day = pad2(date.getDate());
  const month = MONTH_SHORT[date.getMonth()] ?? 'Jan';
  const year = date.getFullYear();
  const h24 = timeRef.getHours();
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const mins = pad2(timeRef.getMinutes());
  return `${day} ${month} ${year}, ${pad2(h12)}:${mins} ${ampm}`;
}
