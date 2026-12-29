/**
 * The fields of inspection steps 1 to 11 (BR-336) and the pure rules around
 * them: what an unsaved step starts with, which choices the farm's own records
 * offer, and what is sent. No React, no hooks.
 *
 * The field names and codes are those of docs/openapi.yaml AuditInspectionStep*.
 * The required marks are the design's; they only drive the "still missing"
 * warning, never block a save (a step is a draft).
 */
import type {
  AuditInspectionDto,
  InspectionContextDto,
  InspectionStepData,
  InspectionStepDto,
} from '../../../api/auditInspection';
import type { AuditDetailDto, RatingCategoryCode } from '../../../api/audits';
import { getLocale, hasKey, t, type TranslationKey } from '../../../i18n';
import type { Can } from '../../../permissions/can';
import { formatAdminDay, formatAdminTime } from '../../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';

// ─── Who may write ───────────────────────────────────────────────────────────

/**
 * Whether Start, Save and Submit are worth offering. A Farmer Admin holds
 * audit.conduct with the SUPPORT_ONLY predicate, which the server refuses for
 * all three; GET /auth/me sends codes without that condition, so the scoring
 * code (held by the roles that really conduct, docs/rbac.json) tells them apart.
 */
export function canConductAudit(can: Can | undefined): boolean {
  return can?.('audit.conduct') === true && can('audit.score.categories');
}

/** `can` with audit.conduct answered by canConductAudit; the same function when nothing differs. */
export function conductingCan(can: Can | undefined): Can | undefined {
  if (can === undefined || !can('audit.conduct') || canConductAudit(can)) return can;
  return (code) => code !== 'audit.conduct' && can(code);
}

// ─── Fields ──────────────────────────────────────────────────────────────────

/** Where a choice that is the farm's own data comes from. */
export type ChoiceSource = 'plots' | 'waterSources' | 'soilTests' | 'upcomingAudits' | 'steps' | 'documents';

interface FieldBase {
  name: string;
  label: TranslationKey;
  required?: true;
  help?: TranslationKey;
}
export type InspectionField =
  | (FieldBase & { kind: 'code'; codes: readonly string[] })
  | (FieldBase & { kind: 'text'; max: number; multiline?: true; counter?: true; phone?: true })
  | (FieldBase & { kind: 'date' })
  | (FieldBase & { kind: 'choice'; source: ChoiceSource })
  | (FieldBase & { kind: 'crops' });

const f = (name: string) => `auditFlow.field.${name}` as TranslationKey;
const LONG = 2000;
const notes = (label = 'notes', name = 'notes'): InspectionField => ({ kind: 'text', name, label: f(label), max: LONG, multiline: true });
const remarks500: InspectionField = { kind: 'text', name: 'remarks', label: f('remarks'), max: 500, multiline: true, counter: true };
const issuer: InspectionField = { kind: 'text', name: 'issuingOrganization', label: f('issuingOrganization'), max: 200, required: true };

export const STEP_FIELDS = {
  1: [
    { kind: 'text', name: 'phone', label: f('phone'), max: 20, phone: true },
    { kind: 'text', name: 'address', label: f('address'), max: 500, multiline: true },
    { kind: 'code', name: 'preferredContactMethod', label: f('preferredContactMethod'), codes: ['PHONE_CALL', 'IN_PERSON', 'SMS_WHATSAPP', 'EMAIL'] },
    { kind: 'code', name: 'verificationStatus', label: f('contactVerification'), required: true, codes: ['VERIFIED', 'PENDING_OTP', 'UNREACHABLE', 'MISMATCH'] },
    notes('additionalNotes'),
  ],
  2: [
    { kind: 'text', name: 'surveyReference', label: f('surveyReference'), max: 100 },
    { kind: 'code', name: 'fmbAvailability', label: f('fmbAvailability'), required: true, codes: ['AVAILABLE', 'NOT_AVAILABLE', 'EXPIRED'] },
    { kind: 'code', name: 'documentLegibility', label: f('documentLegibility'), codes: ['LEGIBLE', 'PARTIALLY_LEGIBLE', 'ILLEGIBLE'] },
    { kind: 'code', name: 'boundaryVerification', label: f('boundaryVerification'), codes: ['VERIFIED_SURVEY_STONES', 'DISPUTED', 'PENDING_SURVEY'] },
    { kind: 'code', name: 'locationVerification', label: f('locationVerification'), codes: ['MATCHES_GPS', 'SLIGHT_DEVIATION', 'MISMATCH'] },
    { kind: 'code', name: 'plotMappingStatus', label: f('plotMappingStatus'), codes: ['MAPPED', 'UNMAPPED', 'UNDER_REVIEW'] },
    { kind: 'code', name: 'landBoundaryStatus', label: f('landBoundaryStatus'), codes: ['NO_ENCROACHMENT', 'ENCROACHMENT_REPORTED', 'BOUNDARY_DISPUTE'] },
    notes(),
  ],
  3: [
    { kind: 'code', name: 'farmingType', label: f('farmingType'), codes: ['ORGANIC', 'CONVENTIONAL', 'NATURAL_FARMING', 'IN_CONVERSION'] },
    { kind: 'crops', name: 'cropIds', label: f('crops') },
    { kind: 'choice', name: 'plotId', label: f('plot'), source: 'plots' },
    { kind: 'choice', name: 'waterSource', label: f('waterSource'), source: 'waterSources' },
    { kind: 'code', name: 'irrigationType', label: f('irrigationType'), codes: ['DRIP', 'SPRINKLER', 'FLOOD', 'RAINFED'] },
    { kind: 'code', name: 'recordsAvailability', label: f('recordsAvailability'), codes: ['COMPLETE', 'PARTIAL', 'NOT_MAINTAINED'] },
    { kind: 'code', name: 'detailsVerification', label: f('detailsVerification'), required: true, codes: ['FULLY_VERIFIED', 'DISCREPANCY_NOTED', 'PENDING_DOCUMENTS'] },
    notes(),
  ],
  9: [
    { kind: 'code', name: 'overallAssessment', label: f('overallAssessment'), required: true, codes: ['COMPLIANT', 'MINOR_NON_COMPLIANCES', 'MAJOR_NON_COMPLIANCES', 'REJECTED'] },
    notes('strengths', 'strengths'),
    { kind: 'code', name: 'followUpRequired', label: f('followUpRequired'), codes: ['NO', 'WITHIN_15_DAYS', 'WITHIN_30_DAYS', 'IMMEDIATE'] },
    { kind: 'code', name: 'recommendation', label: f('recommendation'), codes: ['CONTINUE_CERTIFICATION', 'CONDITIONAL_APPROVAL', 'ESCALATE'] },
    notes('supportingRemarks', 'remarks'),
  ],
} as const satisfies Record<number, readonly InspectionField[]>;

/** Step 4: one group per certificate on record. */
export const CERTIFICATION_FIELDS: readonly InspectionField[] = [
  { kind: 'code', name: 'status', label: f('certificationStatus'), codes: ['ACTIVE', 'SUSPENDED', 'EXPIRED', 'UNDER_AUDIT'] },
  { kind: 'date', name: 'certifiedDate', label: f('certifiedDate') },
  { kind: 'date', name: 'expiryDate', label: f('expiryDate') },
  { kind: 'code', name: 'documentVerification', label: f('documentVerification'), required: true, codes: ['VERIFIED_VALID', 'TAMPERED_MISMATCH', 'PENDING_ISSUANCE'] },
  notes('verificationNotes'),
];

export const SOIL_AVAILABILITY_FIELD: InspectionField = {
  kind: 'code',
  name: 'reportAvailability',
  label: f('reportAvailability'),
  required: true,
  codes: ['AVAILABLE', 'NOT_AVAILABLE', 'SAMPLE_SENT'],
};
/** Shown only while the report is AVAILABLE, as in the design. */
export const SOIL_DETAIL_FIELDS: readonly InspectionField[] = [
  { kind: 'choice', name: 'soilTestId', label: f('soilTest'), source: 'soilTests' },
  { kind: 'date', name: 'testDate', label: f('testDate') },
  { kind: 'text', name: 'laboratoryName', label: f('laboratoryName'), max: 200 },
  { kind: 'choice', name: 'plotId', label: f('farmPlot'), source: 'plots' },
  {
    kind: 'code',
    name: 'verificationStatus',
    label: f('reportVerification'),
    codes: ['VERIFIED_VALIDATED', 'PENDING_SECONDARY_REVIEW', 'DISCREPANCY_FLAGGED', 'REJECTED_INSUFFICIENT_PARAMETERS', 'UNVERIFIED'],
  },
];
export const NOTES_FIELD: InspectionField = notes();

export const WATER_FIELDS: readonly InspectionField[] = [
  { kind: 'choice', name: 'waterSource', label: f('waterSource'), source: 'waterSources' },
  { kind: 'code', name: 'sourceType', label: f('sourceType'), codes: ['OPEN_WELL', 'BOREWELL', 'RAINWATER_POND', 'MUNICIPAL'] },
  { kind: 'text', name: 'location', label: f('sourceLocation'), max: 300 },
  { kind: 'code', name: 'purpose', label: f('purpose'), codes: ['IRRIGATION', 'IRRIGATION_WASHING', 'LIVESTOCK_CROPS'] },
  { kind: 'code', name: 'verification', label: f('sourceVerification'), required: true, codes: ['VERIFIED_FUNCTIONAL', 'DRY_INACTIVE', 'CONTAMINATED'] },
  { kind: 'code', name: 'condition', label: f('sourceCondition'), codes: ['CLEAN_GOOD', 'TURBID', 'STAGNANT'] },
  { kind: 'date', name: 'testDate', label: f('testDate') },
  { kind: 'code', name: 'testingMethod', label: f('testingMethod'), codes: ['DIGITAL_PH_METER', 'CHEMICAL_STRIP', 'LAB_REPORT'] },
];

export const PRACTICE_SECTIONS = ['farmDocumentation', 'organicPractices', 'cropManagement', 'inputUsage'] as const;
export const PRACTICE_FIELDS: readonly InspectionField[] = [
  { kind: 'code', name: 'result', label: f('result'), required: true, codes: ['COMPLIANT', 'NON_COMPLIANT', 'NEEDS_IMPROVEMENT'] },
  notes(),
  { kind: 'choice', name: 'evidence', label: f('evidenceExisting'), source: 'documents' },
];

export const EVIDENCE_FIELDS: readonly InspectionField[] = [
  { kind: 'code', name: 'category', label: f('evidenceCategory'), required: true, codes: ['LAND_DOCUMENTS', 'ORGANIC_CERTIFICATION', 'SOIL_WATER', 'PEST_MANAGEMENT'] },
  { kind: 'choice', name: 'relatedStep', label: f('relatedStep'), required: true, source: 'steps' },
  { ...notes('observation', 'observation'), required: true },
  { kind: 'choice', name: 'document', label: f('evidenceExisting'), source: 'documents' },
  { kind: 'code', name: 'followUp', label: f('followUp'), codes: ['NONE', 'SUBMIT_CORRECTED_DOCUMENT', 'REINSPECT_30_DAYS'] },
  notes('recommendationNotes', 'recommendationNotes'),
  { kind: 'code', name: 'verificationStatus', label: f('evidenceVerification'), codes: ['VERIFIED_VALID', 'PENDING_VERIFICATION', 'REJECTED'] },
  { kind: 'code', name: 'missingDocumentReason', label: f('missingDocumentReason'), required: true, codes: ['NOT_APPLICABLE', 'FARMER_LOST_ORIGINAL', 'PENDING_GOVT_ISSUANCE'] },
  notes(),
];

export const UPCOMING_FIELDS: readonly InspectionField[] = [
  issuer,
  { kind: 'date', name: 'auditDate', label: f('auditDate'), required: true },
  { kind: 'date', name: 'reportExpiryDate', label: f('reportExpiryDate'), required: true },
  { kind: 'choice', name: 'upcomingAuditId', label: f('upcomingAudit'), required: true, source: 'upcomingAudits', help: 'auditFlow.step10.hint' },
];
export const EXTERNAL_FIELDS: readonly InspectionField[] = [
  issuer,
  { kind: 'date', name: 'auditDate', label: f('auditDate'), required: true },
  { kind: 'date', name: 'reportExpiryDate', label: f('reportExpiryDate'), required: true },
  { kind: 'date', name: 'nextAuditDate', label: f('nextAuditDate'), required: true },
];
export const REMARKS_FIELD: InspectionField = remarks500;

// ─── Values ──────────────────────────────────────────────────────────────────

export type Row = Record<string, unknown>;

/** Every key of a group, empty. */
export function emptyRow(fields: readonly InspectionField[]): Row {
  return Object.fromEntries(fields.map((field) => [field.name, field.kind === 'crops' ? [] : null]));
}

export function rowsOf(data: Row, name: string): Row[] {
  const value = data[name];
  return Array.isArray(value) ? (value as Row[]) : [];
}

const day = (iso: string) => iso.slice(0, 10);

/** Step 4 always carries one row per certificate on record, so none is silently left out of the warning. */
function certificationRows(saved: Row[], ctx: InspectionContextDto): Row[] {
  const known = new Set(saved.map((row) => row['certificationId']));
  const added = (ctx.certifications ?? [])
    .filter((cert) => !known.has(cert.id))
    .map((cert) => ({
      ...emptyRow(CERTIFICATION_FIELDS),
      certificationId: cert.id,
      certifiedDate: day(cert.issuedOn),
      expiryDate: day(cert.expiresOn),
    }));
  return [...saved, ...added];
}

/**
 * What the form opens with: the saved draft, or for a step never saved the
 * values already on record (contact, survey number, certificate dates). Those
 * are a starting point the auditor confirms by saving.
 */
export function initialStepData(step: InspectionStepDto, ctx: InspectionContextDto): Row {
  const saved = step.data;
  switch (step.step) {
    case 1:
      return saved ?? { ...emptyRow(STEP_FIELDS[1]), phone: ctx.contact?.phone ?? null, address: ctx.contact?.address ?? null };
    case 2:
      return saved ?? { ...emptyRow(STEP_FIELDS[2]), surveyReference: ctx.farms.length === 1 ? (ctx.farms[0]?.surveyNumber ?? null) : null };
    case 3:
      return saved ?? emptyRow(STEP_FIELDS[3]);
    case 4:
      return { certifications: certificationRows(rowsOf(saved ?? {}, 'certifications'), ctx) };
    case 5:
      return saved ?? { ...emptyRow([SOIL_AVAILABILITY_FIELD, ...SOIL_DETAIL_FIELDS, NOTES_FIELD]) };
    case 6:
      return saved ?? { sources: [emptyRow(WATER_FIELDS)] };
    case 7:
      return saved ?? Object.fromEntries(PRACTICE_SECTIONS.map((name) => [name, emptyRow(PRACTICE_FIELDS)]));
    case 8:
      return saved ?? { evidence: [] };
    case 9:
      return saved ?? emptyRow(STEP_FIELDS[9]);
    case 10:
      return saved ?? emptyRow([...UPCOMING_FIELDS, REMARKS_FIELD]);
    default:
      return saved ?? emptyRow([...EXTERNAL_FIELDS, REMARKS_FIELD]);
  }
}

/** Blank text is "no value"; everything else is sent as chosen. */
export function toSaveData(data: Row): InspectionStepData {
  const clean = (value: unknown): unknown => {
    if (typeof value === 'string') return value.trim() === '' ? null : value.trim();
    if (Array.isArray(value)) return value.map(clean);
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, clean(inner)]));
    }
    return value;
  };
  return clean(data) as InspectionStepData;
}

/** What a save sends: soil details are dropped when there is no report to describe (the design hides them). */
export function stepSaveData(step: number, data: Row): InspectionStepData {
  if (step === 5 && data['reportAvailability'] !== 'AVAILABLE') {
    return toSaveData({ ...data, ...emptyRow(SOIL_DETAIL_FIELDS) });
  }
  return toSaveData(data);
}

export function sameData(a: Row, b: Row): boolean {
  return JSON.stringify(toSaveData(a)) === JSON.stringify(toSaveData(b));
}

// ─── Choices ─────────────────────────────────────────────────────────────────

export interface Choice {
  /** Stable key for lists and tests. */
  key: string;
  value: unknown;
  label: string;
}

export function codeLabel(code: string): string {
  const key = `auditFlow.code.${code}`;
  return hasKey(key) ? t(key) : code;
}

export function dayLabel(iso: string | null | undefined): string {
  return iso ? formatAdminDay(iso) || ADMIN_NO_VALUE : ADMIN_NO_VALUE;
}

export function certificationName(cert: { certType: string; customTypeName: string | null }): string {
  if (cert.certType === 'PGS') return t('auditFlow.cert.PGS');
  if (cert.certType === 'NPOP') return t('auditFlow.cert.NPOP');
  return cert.customTypeName ?? t('auditFlow.cert.OTHER');
}

export function documentName(docType: string): string {
  return docType === 'CERTIFICATE' ? t('auditFlow.doc.CERTIFICATE') : t('auditFlow.doc.FARM_DOC');
}

export function stepTitle(step: number): string {
  const key = `admin.audits.inspectionOverview.section.${step}`;
  return hasKey(key) ? t(key) : String(step);
}

export function choicesOf(source: ChoiceSource, ctx: InspectionContextDto): Choice[] {
  switch (source) {
    case 'plots':
      return ctx.plots.map((p) => ({ key: p.id, value: p.id, label: p.name }));
    case 'waterSources':
      return [...new Set(ctx.farms.flatMap((farm) => farm.waterSources))].map((name) => ({ key: name, value: name, label: name }));
    case 'soilTests':
      return (ctx.soilTests ?? []).map((s) => ({
        key: s.id,
        value: s.id,
        label: t('auditFlow.soil.option', { date: dayLabel(s.testDate), plot: s.plotName }),
      }));
    case 'upcomingAudits':
      return ctx.upcomingAudits.map((a) => ({
        key: a.id,
        value: a.id,
        label: t('auditFlow.step10.option', {
          when: `${dayLabel(a.scheduledFor)}, ${formatAdminTime(a.scheduledFor)}`,
          type: t(`auditFlow.type.${a.auditType}`),
        }),
      }));
    case 'steps':
      return Array.from({ length: 12 }, (_, i) => ({ key: String(i + 1), value: i + 1, label: `${i + 1} - ${stepTitle(i + 1)}` }));
    case 'documents':
      return [
        ...(ctx.documents ?? []).map((d) => ({
          key: `FARMER_DOCUMENT:${d.id}`,
          value: { source: 'FARMER_DOCUMENT', id: d.id },
          label: t('auditFlow.doc.option', { name: documentName(d.docType), detail: dayLabel(d.uploadedAt) }),
        })),
        ...(ctx.certifications ?? []).map((c) => ({
          key: `CERTIFICATION:${c.id}`,
          value: { source: 'CERTIFICATION', id: c.id },
          label: t('auditFlow.doc.option', { name: certificationName(c), detail: c.certNumber }),
        })),
        ...(ctx.soilTests ?? []).map((s) => ({
          key: `SOIL_TEST:${s.id}`,
          value: { source: 'SOIL_TEST', id: s.id },
          label: t('auditFlow.doc.option', { name: t('auditFlow.doc.soil', { date: dayLabel(s.testDate) }), detail: s.plotName }),
        })),
      ];
  }
}

/** The key a stored value has in choicesOf. */
export function choiceKey(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') {
    const ref = value as { source?: unknown; id?: unknown };
    return `${String(ref.source)}:${String(ref.id)}`;
  }
  return String(value);
}

export function cropName(crop: { name: string; nameTa: string | null }): string {
  return getLocale() === 'ta' && crop.nameTa !== null ? crop.nameTa : crop.name;
}

// ─── Progress ────────────────────────────────────────────────────────────────

export interface SectionProgress {
  states: Record<number, InspectionStepDto['state']>;
  missing: Record<number, number>;
}

export function sectionProgress(inspection: AuditInspectionDto | undefined): SectionProgress | undefined {
  if (inspection === undefined) return undefined;
  return {
    states: Object.fromEntries(inspection.steps.map((s) => [s.step, s.state])),
    missing: Object.fromEntries(inspection.steps.map((s) => [s.step, s.missingFields.length])),
  };
}

// ─── Rating (step 12) ────────────────────────────────────────────────────────

export type ScoreDraft = Partial<Record<RatingCategoryCode, number>>;

export function scoresOf(audit: Pick<AuditDetailDto, 'categoryScores'>): ScoreDraft {
  const out: ScoreDraft = {};
  for (const row of audit.categoryScores) if (row.score !== null) out[row.categoryCode] = row.score;
  return out;
}

export function scoreTotal(scores: ScoreDraft): number {
  return Object.values(scores).reduce((sum, score) => sum + score, 0);
}

/** Only what changed is sent, so two auditors scoring different categories do not undo each other. */
export function changedScores(saved: ScoreDraft, draft: ScoreDraft): { categoryCode: RatingCategoryCode; score: number }[] {
  return (Object.entries(draft) as [RatingCategoryCode, number][])
    .filter(([code, score]) => saved[code] !== score)
    .map(([categoryCode, score]) => ({ categoryCode, score }));
}

export function categoryLabel(code: string): string {
  const key = `auditFlow.category.${code}`;
  return hasKey(key) ? t(key) : code;
}

export function tierLabel(tier: string): string {
  const key = `auditFlow.tier.${tier}`;
  return hasKey(key) ? t(key) : tier;
}
