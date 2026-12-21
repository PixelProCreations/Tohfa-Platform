import type { PestCategory, PestLibraryEntry, PestSeverity, PestTreatmentGuide } from '../../../../api/pest';
import { t, type TranslationKey } from '../../../../../../i18n/farmer';

/**
 * Translate a `farmer.logPestTreatment.*` key. The keys ship as a catalogue
 * fragment that is merged into farmer.en.json / farmer.ta.json, so they are not
 * necessarily part of the generated `TranslationKey` union yet; this single cast
 * is the only place that has to know.
 */
export function tr(key: string, params?: Record<string, string | number>): string {
  return t(`farmer.logPestTreatment.${key}` as TranslationKey, params);
}

/**
 * The treatments offered for one pest, from admin-written content only
 * (BR-38: nothing is suggested or computed): the titles of the pest's
 * treatment guides (GET /pest-library/{id}/treatment-guides), then the library
 * entry's own organic treatments and recommended treatment. Blank entries are
 * dropped and repeats (ignoring case and surrounding spaces) listed once, in
 * that order. No pest, or none of these set, is an empty list: the picker then
 * says so instead of offering a list of the app's own.
 */
export function treatmentOptionsFor(
  pest: Pick<PestLibraryEntry, 'organicTreatments' | 'recommendedTreatment'> | null,
  guides: readonly Pick<PestTreatmentGuide, 'title'>[],
): string[] {
  if (!pest) return [];
  const candidates = [
    ...guides.map((g) => g.title),
    ...(pest.organicTreatments ?? []),
    ...(pest.recommendedTreatment ? [pest.recommendedTreatment] : []),
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of candidates) {
    const value = typeof raw === 'string' ? raw.trim() : '';
    const key = value.toLocaleLowerCase();
    if (value === '' || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

export const SEVERITIES: PestSeverity[] = ['High', 'Medium', 'Low'];
/** Matches pest.schema.ts's `pestCategorySchema` exactly (`Weed` included). */
export const CATEGORIES: PestCategory[] = ['Disease', 'Pest', 'Weed', 'Deficiency'];

const MS_PER_DAY = 86_400_000;
const PAD_WIDTH = 2;

export function toIsoDate(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(PAD_WIDTH, '0');
  const dd = String(d.getDate()).padStart(PAD_WIDTH, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function todayIso(): string {
  return toIsoDate(new Date());
}

export function isoDateAfterDays(days: number): string {
  return toIsoDate(new Date(Date.now() + days * MS_PER_DAY));
}

export function addDaysDisplay(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${String(d.getDate()).padStart(PAD_WIDTH, '0')} ${tr(`month.${d.getMonth()}`)} ${d.getFullYear()}`;
}
