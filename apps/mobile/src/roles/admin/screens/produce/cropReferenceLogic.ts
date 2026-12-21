/**
 * BR-307: the decisions behind the "Reference values" card on Edit Crop Type, kept pure so plain-Node vitest can
 * test them (tests/cropReference_logic.test.ts).
 *
 * The card holds a crop's static reference numbers: the ideal soil pH range and the recommended N, P and K in kg of
 * nutrient PER HECTARE for one crop cycle. It is saved on its own (PUT /admin/crop-master/{id}/reference-values),
 * never with the crop PATCH. The PUT replaces the whole set, so the body always carries all six keys and an empty
 * field is sent as null (which clears it).
 *
 * The limits mirror the server's contract (crop-reference-values.schema.ts and migration 0258's columns: pH
 * numeric(3,1) 0-14, N/P/K numeric(8,2) >= 0, note <= 2000). They are field formats, not business thresholds, so
 * they are not read from system_config. The server repeats every check.
 */
import type { CropReferenceValuesDto, PutCropReferenceValuesBody } from '../../api/produce';
import type { TranslationKey } from '../../i18n';

export const SOIL_PH_MIN = 0;
export const SOIL_PH_MAX = 14;
/** Largest value numeric(8,2) holds (NPK_KG_PER_HA_MAX on the server). */
export const NPK_KG_PER_HA_MAX = 999_999.99;
export const REFERENCE_NOTE_MAX = 2000;

/** The card as typed: every field a string so the inputs stay controlled. */
export interface CropReferenceForm {
  soilPhMin: string;
  soilPhMax: string;
  nKgPerHa: string;
  pKgPerHa: string;
  kKgPerHa: string;
  note: string;
}

export type NutrientField = 'nKgPerHa' | 'pKgPerHa' | 'kKgPerHa';

/** The label of each nutrient field; every one says "kg per hectare". */
export const NUTRIENT_LABEL: Record<NutrientField, TranslationKey> = {
  nKgPerHa: 'produce.addCrop.reference.nitrogen',
  pKgPerHa: 'produce.addCrop.reference.phosphorus',
  kKgPerHa: 'produce.addCrop.reference.potassium',
};

export const NUTRIENT_FIELDS: readonly NutrientField[] = ['nKgPerHa', 'pKgPerHa', 'kKgPerHa'];

export function emptyCropReferenceForm(): CropReferenceForm {
  return { soilPhMin: '', soilPhMax: '', nKgPerHa: '', pKgPerHa: '', kKgPerHa: '', note: '' };
}

const numberText = (v: number | null): string => (v === null ? '' : String(v));

/** The form filled from the server's set (all empty when nothing was saved). */
export function cropReferenceFormFrom(dto: CropReferenceValuesDto | undefined): CropReferenceForm {
  if (dto === undefined) return emptyCropReferenceForm();
  return {
    soilPhMin: numberText(dto.soilPhMin),
    soilPhMax: numberText(dto.soilPhMax),
    nKgPerHa: numberText(dto.nKgPerHa),
    pKgPerHa: numberText(dto.pKgPerHa),
    kKgPerHa: numberText(dto.kKgPerHa),
    note: dto.note ?? '',
  };
}

/** A plain decimal: digits, optionally one point and more digits. No sign, no exponent, no comma. */
const DECIMAL = /^\d+(\.\d+)?$/;

function decimals(text: string): number {
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : text.length - dot - 1;
}

/** The first problem with the card, as an i18n key with its params, or null when it can be sent. */
export interface CropReferenceProblem {
  key: TranslationKey;
  /** The nutrient whose label goes into {{field}}, when the message names one. */
  field?: NutrientField;
  max?: number;
}

export function validateCropReferenceForm(form: CropReferenceForm): CropReferenceProblem | null {
  const phMin = form.soilPhMin.trim();
  const phMax = form.soilPhMax.trim();
  for (const ph of [phMin, phMax]) {
    if (ph === '') continue;
    if (!DECIMAL.test(ph) || Number(ph) < SOIL_PH_MIN || Number(ph) > SOIL_PH_MAX) {
      return { key: 'produce.addCrop.reference.error.phRange' };
    }
    if (decimals(ph) > 1) return { key: 'produce.addCrop.reference.error.phDecimals' };
  }
  // Both set or both empty (BR-307 rule 1): one bound alone is not a range.
  if ((phMin === '') !== (phMax === '')) return { key: 'produce.addCrop.reference.error.phPair' };
  if (phMin !== '' && Number(phMin) > Number(phMax)) return { key: 'produce.addCrop.reference.error.phOrder' };
  for (const field of NUTRIENT_FIELDS) {
    const v = form[field].trim();
    if (v === '') continue;
    if (!DECIMAL.test(v)) return { key: 'produce.addCrop.reference.error.npkNumber', field };
    if (decimals(v) > 2) return { key: 'produce.addCrop.reference.error.npkDecimals', field };
    if (Number(v) > NPK_KG_PER_HA_MAX) return { key: 'produce.addCrop.reference.error.npkMax', field, max: NPK_KG_PER_HA_MAX };
  }
  if (form.note.trim().length > REFERENCE_NOTE_MAX) {
    return { key: 'produce.addCrop.reference.error.noteTooLong', max: REFERENCE_NOTE_MAX };
  }
  return null;
}

const numberOrNull = (text: string): number | null => {
  const v = text.trim();
  return v === '' ? null : Number(v);
};

/**
 * The PUT body: ALWAYS all six keys (the server requires every one), trimmed; an empty field is null, which clears
 * it. Call only after validateCropReferenceForm returned null.
 */
export function buildCropReferencePutBody(form: CropReferenceForm): PutCropReferenceValuesBody {
  const note = form.note.trim();
  return {
    soilPhMin: numberOrNull(form.soilPhMin),
    soilPhMax: numberOrNull(form.soilPhMax),
    nKgPerHa: numberOrNull(form.nKgPerHa),
    pKgPerHa: numberOrNull(form.pKgPerHa),
    kKgPerHa: numberOrNull(form.kKgPerHa),
    note: note === '' ? null : note,
  };
}

/** Typing filter: keeps digits and the first point only (the keyboard is decimal-pad, a paste may not be). */
export function sanitizeDecimal(text: string): string {
  const cleaned = text.replace(/[^\d.]/g, '');
  const dot = cleaned.indexOf('.');
  return dot === -1 ? cleaned : cleaned.slice(0, dot + 1) + cleaned.slice(dot + 1).replace(/\./g, '');
}
