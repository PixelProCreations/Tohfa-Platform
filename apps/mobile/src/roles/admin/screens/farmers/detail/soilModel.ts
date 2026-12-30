/**
 * Farmer Detail, Soil tab: one card per plot, filled from the server's soil test (BR-248, BR-40).
 * Split from model.ts to keep that file under the 800-line limit; model.ts re-exports these.
 */
import type { FarmerSoilPlotView } from '../../../api/farmerTypes';
import { hasKey, t, type TranslationKey } from '../../../i18n';
import type { AdminTone } from '../../../theme';
import { istDay } from '../../../utils/datetime';
import { dayOrDash, orDash, present, type DetailRow } from './values';

/** One design Soil card, filled for one plot (BR-248). */
export interface SoilCard {
  key: string;
  title: string;
  sampleDate: string;
  soilType: string;
  /** False = never tested: the card shows `notTestedText` and no readings. */
  tested: boolean;
  notTestedText: string;
  /** BR-40: reading rows; the chip is the server's label, null optional readings are skipped. */
  readings: DetailRow[];
  /** The next test due date; null when the API sent none. Past due = warning tone + Overdue chip. */
  nextDue: DetailRow | null;
  /** The signed lab report link; null hides "View report". */
  reportUrl: string | null;
}

const SOIL_TONES: Readonly<Record<string, AdminTone>> = {
  good: 'success',
  normal: 'success',
  optimal: 'success',
  adequate: 'success',
  medium: 'warning',
  moderate: 'warning',
  fair: 'warning',
  slight: 'warning',
  low: 'danger',
  high: 'danger',
  poor: 'danger',
  acidic: 'danger',
  alkaline: 'danger',
  saline: 'danger',
  deficient: 'danger',
  excess: 'danger',
  critical: 'danger',
};

/**
 * Presentation tone for a server soil label (traffic light). BR-40: the label itself, and the
 * numeric bands behind it, come from the server (system_config, admin-editable free text); this
 * only colours a known word and never classifies a value. Unknown or empty labels stay neutral.
 */
export function soilLabelTone(label: string | null | undefined): AdminTone | 'neutral' {
  const key = (label ?? '').trim().toLowerCase();
  return SOIL_TONES[key] ?? 'neutral';
}

function chipOf(label: string | null): DetailRow['chip'] {
  const text = present(label);
  return text === null ? undefined : { label: text, tone: soilLabelTone(text) };
}

function soilReading(
  labelKey: TranslationKey,
  unitKey: TranslationKey | null,
  value: number | null,
  label: string | null,
): DetailRow | null {
  if (value === null) return null;
  const text = unitKey === null ? String(value) : t(unitKey, { value: String(value) });
  const chip = chipOf(label);
  return chip === undefined ? { label: t(labelKey), value: text } : { label: t(labelKey), value: text, chip };
}

function limeRow(status: string | null): DetailRow | null {
  const text = present(status);
  if (text === null) return null;
  const key = `farmerDetail.soil.lime.${text}`;
  return { label: t('farmerDetail.soil.lime'), value: hasKey(key) ? t(key as TranslationKey) : text };
}

/** Due strictly before today's IST day is overdue; the IST day comes from the shared clock helper. */
function nextDueRow(nextDueDate: string, now: Date): DetailRow | null {
  const day = present(nextDueDate);
  if (day === null) return null;
  const label = t('farmerDetail.soil.nextDue');
  const value = dayOrDash(day);
  if (day >= istDay(now)) return { label, value };
  return { label, value, tone: 'warning', chip: { label: t('farmerDetail.soil.overdue'), tone: 'warning' } };
}

/** The design card repeated per plot: a never-tested plot says so instead of showing dashes (BR-248c). */
export function soilCards(plots: readonly FarmerSoilPlotView[], now: Date): SoilCard[] {
  return plots.map((p) => {
    const test = p.latestTest;
    const readings =
      test === null
        ? []
        : [
            soilReading('farmerDetail.soil.ph', null, test.ph, test.phLabel),
            soilReading('farmerDetail.soil.organicCarbon', 'farmerDetail.soil.unit.percent', test.organicCarbonPct, test.organicCarbonLabel),
            soilReading('farmerDetail.soil.ec', 'farmerDetail.soil.unit.dsPerM', test.ecDsPerM, test.ecLabel),
            soilReading('farmerDetail.soil.tds', 'farmerDetail.soil.unit.ppm', test.tdsPpm, test.tdsLabel),
            soilReading('farmerDetail.soil.nitrogen', 'farmerDetail.soil.unit.kgPerHa', test.nitrogenKgPerHa, test.nitrogenLabel),
            soilReading('farmerDetail.soil.phosphorus', 'farmerDetail.soil.unit.kgPerHa', test.phosphorusKgPerHa, test.phosphorusLabel),
            soilReading('farmerDetail.soil.potassium', 'farmerDetail.soil.unit.kgPerHa', test.potassiumKgPerHa, test.potassiumLabel),
            limeRow(test.limeStatus),
          ].filter((r): r is DetailRow => r !== null);
    return {
      key: p.plotId,
      title: orDash(p.plotName),
      sampleDate: dayOrDash(p.sampleDate),
      soilType: orDash(p.soilType),
      tested: test !== null,
      notTestedText: t('farmerDetail.soil.notTested'),
      readings,
      nextDue: test === null ? null : nextDueRow(test.nextDueDate, now),
      reportUrl: p.reportUrl,
    };
  });
}

export interface SoilFarmGroup {
  farmId: string;
  farmName: string;
  cards: SoilCard[];
}

/** Plots of one farm together under the farm's name; first-seen order keeps the API order stable. */
export function soilGroups(plots: readonly FarmerSoilPlotView[], now: Date): SoilFarmGroup[] {
  const cards = soilCards(plots, now);
  const groups = new Map<string, SoilFarmGroup>();
  plots.forEach((p, i) => {
    const card = cards[i];
    if (card === undefined) return;
    const group = groups.get(p.farmId);
    if (group === undefined) groups.set(p.farmId, { farmId: p.farmId, farmName: orDash(p.farmName), cards: [card] });
    else group.cards.push(card);
  });
  return [...groups.values()];
}
