/**
 * Pure logic for the Farmer Details -> Soil tab. No Angular, so plain-Node tests cover it
 * (test/farmer-soil.logic.test.ts).
 *
 * Read exactly as the Super Admin mobile module does (Dev: roles/admin/api/farmers.ts getFarmerSoil,
 * api/farmerMappers.ts toFarmerSoilPlot): GET /v1/admin/farmers/{id}/soil-tests answers every plot
 * with its LATEST test (BR-248) and a 15-minute signed lab-report link. The `*Label` fields are
 * server-computed (BR-40), so this client never re-classifies a reading; it only picks a colour tone
 * for the label the server sent. There is no soil-health score, texture or recommendation in the API,
 * so none is shown (a dash / empty state), never invented.
 */

/** docs/openapi.yaml `SoilTestRecord`. */
export interface SoilTestRecordDto {
  id: string;
  plotId: string;
  testDate: string;
  nextDueDate?: string;
  organicCarbonPct: number;
  ph: number;
  ecDsPerM: number;
  tdsPpm?: number | null;
  nitrogenKgPerHa: number | null;
  phosphorusKgPerHa: number | null;
  potassiumKgPerHa: number | null;
  labReportUploadId?: string | null;
  organicCarbonLabel: string;
  phLabel: string;
  ecLabel: string;
  nitrogenLabel: string | null;
  phosphorusLabel: string | null;
  potassiumLabel: string | null;
}

/** docs/openapi.yaml `AdminFarmerSoilPlot`. */
export interface AdminFarmerSoilPlotDto {
  plotId: string;
  plotName: string;
  farmId: string;
  farmName: string;
  soilType: string | null;
  latestTest: SoilTestRecordDto | null;
  labReport: { readUrl: string; expiresAt: string } | null;
}

export interface AdminFarmerSoilListDto {
  items: AdminFarmerSoilPlotDto[];
}

export type SoilTone = 'ok' | 'warn' | 'err';

/** A server label plus the colour tone chosen for it. */
export interface SoilLabelView {
  text: string;
  tone: SoilTone;
}

export interface SoilTestView {
  id: string;
  plotName: string;
  /** ISO date (yyyy-MM-dd). */
  testDate: string;
  ph: number;
  ecDsPerM: number;
  organicCarbonPct: number;
  nitrogenKgPerHa: number | null;
  phosphorusKgPerHa: number | null;
  potassiumKgPerHa: number | null;
  labels: {
    ph: SoilLabelView;
    ec: SoilLabelView;
    organicCarbon: SoilLabelView;
    n: SoilLabelView | null;
    p: SoilLabelView | null;
    k: SoilLabelView | null;
  };
  /** Signed lab-report link (valid 15 minutes), or null when no report was uploaded. */
  reportUrl: string | null;
}

export interface FarmerSoilView {
  /** One latest test per plot that has one, newest first. */
  tests: SoilTestView[];
  /** Distinct, non-blank plot soil types, in first-seen order. */
  soilTypes: string[];
  plotCount: number;
}

/** The mobile api header names farmer.soil.view, which is not in docs/rbac.json yet; the tab already gated on this code. */
export const SOIL_VIEW_PERMISSION = 'farmer.profile.view_all';

const ERR_WORDS = ['low', 'poor', 'deficient', 'acidic', 'alkaline', 'saline', 'critical'];
const WARN_WORDS = ['moderate', 'high', 'medium', 'excess', 'marginal', 'borderline'];

/** Colour only: the label text is the server's (BR-40). Unknown wording reads as the neutral "ok". */
export function toneOfLabel(label: string): SoilTone {
  const l = label.toLowerCase();
  if (ERR_WORDS.some((w) => l.includes(w))) return 'err';
  if (WARN_WORDS.some((w) => l.includes(w))) return 'warn';
  return 'ok';
}

function labelView(label: string): SoilLabelView {
  return { text: label, tone: toneOfLabel(label) };
}

function optionalLabel(label: string | null): SoilLabelView | null {
  return label === null || label.trim() === '' ? null : labelView(label);
}

export function toFarmerSoilView(dto: AdminFarmerSoilListDto): FarmerSoilView {
  const tests: SoilTestView[] = [];
  const seen = new Set<string>();
  const soilTypes: string[] = [];
  for (const plot of dto.items) {
    const type = plot.soilType?.trim();
    if (type && !seen.has(type)) {
      seen.add(type);
      soilTypes.push(type);
    }
    const t = plot.latestTest;
    if (t === null) continue;
    tests.push({
      id: t.id,
      plotName: plot.plotName,
      testDate: t.testDate.slice(0, 10),
      ph: t.ph,
      ecDsPerM: t.ecDsPerM,
      organicCarbonPct: t.organicCarbonPct,
      nitrogenKgPerHa: t.nitrogenKgPerHa,
      phosphorusKgPerHa: t.phosphorusKgPerHa,
      potassiumKgPerHa: t.potassiumKgPerHa,
      labels: {
        ph: labelView(t.phLabel),
        ec: labelView(t.ecLabel),
        organicCarbon: labelView(t.organicCarbonLabel),
        n: optionalLabel(t.nitrogenLabel),
        p: optionalLabel(t.phosphorusLabel),
        k: optionalLabel(t.potassiumLabel),
      },
      reportUrl: plot.labReport?.readUrl ?? null,
    });
  }
  tests.sort((a, b) => (a.testDate < b.testDate ? 1 : a.testDate > b.testDate ? -1 : 0));
  return { tests, soilTypes, plotCount: dto.items.length };
}
