/**
 * BR-307: per-crop reference values on the admin crop master.
 *
 * Unit: N, P and K are kg of NUTRIENT per HECTARE for one crop cycle (the farmer card is labelled
 * kg/ha). That is a different basis from the farmer's NPK contribution, which reports kg for the
 * whole planting (and plots record area in acres); the server never converts or compares them
 * (BR-38).
 *
 * The limits mirror migration 0258's columns and CHECKs (numeric(3,1) pH 0-14, numeric(8,2)
 * N/P/K >= 0, note <= 2000) so a bad value is a 422 here, never a 500 from Postgres. The
 * cross-field checks (min <= max, both-or-neither pH) are in the service.
 */
import { z } from 'zod';

/** Largest value numeric(8,2) holds. */
export const NPK_KG_PER_HA_MAX = 999_999.99;
export const REFERENCE_NOTE_MAX = 2000;

/**
 * True when `value` has at most `places` decimals. Rounding and comparing (rather than inspecting
 * the decimal string) is what tolerates binary floats such as 1.15 * 100 = 114.99999999999999.
 */
function hasAtMostDecimals(value: number, places: number): boolean {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor === value;
}

const soilPh = z
  .number()
  .min(0, 'Soil pH must be between 0 and 14.')
  .max(14, 'Soil pH must be between 0 and 14.')
  .refine((v) => hasAtMostDecimals(v, 1), 'Soil pH has at most one decimal place.');

const kgPerHa = z
  .number()
  .min(0, 'Must be 0 or more (kg of nutrient per hectare).')
  .max(NPK_KG_PER_HA_MAX, `Must be at most ${NPK_KG_PER_HA_MAX}.`)
  .refine((v) => hasAtMostDecimals(v, 2), 'At most two decimal places.');

/**
 * PUT replaces the whole set: every key is REQUIRED (null clears it), so a client that forgets a
 * field cannot silently keep a stale value next to new ones.
 */
export const cropReferenceValuesPutBody = z
  .object({
    soilPhMin: soilPh.nullable(),
    soilPhMax: soilPh.nullable(),
    nKgPerHa: kgPerHa.nullable(),
    pKgPerHa: kgPerHa.nullable(),
    kKgPerHa: kgPerHa.nullable(),
    note: z.string().trim().min(1).max(REFERENCE_NOTE_MAX).nullable(),
  })
  .strict();
export type CropReferenceValuesPutBody = z.infer<typeof cropReferenceValuesPutBody>;

/** Admin response: the set plus who saved it and when (all null when nothing was saved). */
export const cropReferenceValuesResponse = z.object({
  cropId: z.string().uuid(),
  soilPhMin: z.number().nullable(),
  soilPhMax: z.number().nullable(),
  nKgPerHa: z.number().nullable(),
  pKgPerHa: z.number().nullable(),
  kKgPerHa: z.number().nullable(),
  note: z.string().nullable(),
  updatedBy: z.string().uuid().nullable(),
  updatedAt: z.string().nullable(),
});
export type CropReferenceValuesResponse = z.infer<typeof cropReferenceValuesResponse>;
