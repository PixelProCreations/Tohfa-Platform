/**
 * Price history: the crop picker and the record details, ported from the Super Admin mobile app (origin/Dev:
 * screens/pricing/history/*). GET /fair-prices/history returns ceiling windows only, so there is no counter-offer
 * history and no author, recorded time, validation or audit reference: those stay the dash.
 */
import { cropGradeTitle, dayText, noValue, priceText, untilText, windowStatusLabel, type SpecRow } from './pricing-ceiling.logic';
import type { CropLite } from './pricing-forms.logic';
import { prt } from './pricing.strings';
import { PRICING_GRADES, type CeilingHistoryRowView, type FairPriceRowView, type PricingGrade } from './pricing.types';

export interface HistoryCropChoice {
  cropId: string;
  cropName: string | null;
  grade: PricingGrade;
  categoryId: string | null;
  categoryName: string | null;
}

/** Every crop and grade that has a ceiling, then the active crops that have none, by their first grade. */
export function historyCropChoices(
  rows: readonly FairPriceRowView[],
  crops: readonly CropLite[],
  categoryNames: ReadonlyMap<string, string>,
): HistoryCropChoice[] {
  const seen = new Map<string, HistoryCropChoice>();
  const priced = new Set<string>();
  for (const row of rows) {
    priced.add(row.cropId);
    const key = `${row.cropId}:${row.grade}`;
    if (seen.has(key)) continue;
    seen.set(key, {
      cropId: row.cropId,
      cropName: row.cropName,
      grade: row.grade,
      categoryId: row.category?.id ?? null,
      categoryName: row.category?.name ?? null,
    });
  }
  for (const crop of crops) {
    if (!crop.isActive || priced.has(crop.id)) continue;
    const first = crop.supportedGrades?.[0];
    const grade = PRICING_GRADES.find((g) => g === first) ?? 'GRADE_1';
    seen.set(`${crop.id}:${grade}`, {
      cropId: crop.id,
      cropName: crop.name,
      grade,
      categoryId: crop.categoryId,
      categoryName: categoryNames.get(crop.categoryId) ?? null,
    });
  }
  return [...seen.values()];
}

export function historyTitle(row: CeilingHistoryRowView): string {
  return `${cropGradeTitle(row.cropName, row.grade)} · ${prt('pricingCeiling.history.priceType.FAIR_PRICE_CEILING')}`;
}

export function historyChangeLine(row: CeilingHistoryRowView): string {
  return prt('pricingCeiling.history.change', {
    previous: priceText(row.previousCeiling),
    next: priceText(row.newCeiling),
    date: dayText(row.effectiveFrom),
  });
}

/** The API's free-text notes are real data (not a structured reason), so they are shown when present. */
export function historyDetailRows(row: CeilingHistoryRowView): SpecRow[] {
  const dash = noValue();
  const rows: SpecRow[] = [
    { key: 'productGrade', label: prt('pricingCeiling.history.details.productGrade'), value: cropGradeTitle(row.cropName, row.grade) },
    { key: 'priceType', label: prt('pricingCeiling.history.details.priceType'), value: prt('pricingCeiling.history.priceType.FAIR_PRICE_CEILING') },
    { key: 'previous', label: prt('pricingCeiling.history.details.previous'), value: priceText(row.previousCeiling) },
    { key: 'next', label: prt('pricingCeiling.history.details.next'), value: priceText(row.newCeiling) },
    { key: 'reason', label: prt('pricingCeiling.history.details.changeReason'), value: dash },
    { key: 'changedBy', label: prt('pricingCeiling.history.details.changedBy'), value: dash },
    { key: 'recorded', label: prt('pricingCeiling.history.details.recorded'), value: dash },
    { key: 'effective', label: prt('pricingCeiling.history.details.effectiveDate'), value: dayText(row.effectiveFrom) },
    { key: 'until', label: prt('pricingCeiling.history.details.effectiveUntil'), value: untilText(row.effectiveTo) },
    { key: 'status', label: prt('pricingCeiling.history.details.status'), value: windowStatusLabel(row.windowStatus) },
    { key: 'validation', label: prt('pricingCeiling.history.details.validation'), value: dash },
    { key: 'auditRef', label: prt('pricingCeiling.history.details.auditRef'), value: dash },
  ];
  if (row.notes !== null && row.notes.trim() !== '') rows.push({ key: 'notes', label: prt('pricingCeiling.details.notes'), value: row.notes });
  return rows;
}
