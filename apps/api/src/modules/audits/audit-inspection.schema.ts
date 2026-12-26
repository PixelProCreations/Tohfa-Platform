/**
 * BR-336 — the 12-step audit inspection: Zod schemas, mirroring the AuditInspection* schemas of
 * docs/openapi.yaml.
 *
 * Every field of a step may be null because a step is saved as a DRAFT; an omitted field is null,
 * so a stored step always carries all its keys. The fixed choices are codes, translated by the
 * clients. Choices that are the farm's own data are ids (or, for a water source, the value recorded
 * on the farm), which the service checks against the audited farm.
 */
import { z } from 'zod';
import { auditStatuses, type AuditStatus } from './audits.schema.js';

export const STORED_STEPS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
export type StoredStep = (typeof STORED_STEPS)[number];
/** Step 12 is the existing score sheet (audit_category_scores), saved by PUT /scores. */
export const RATING_STEP = 12;
/** The step whose save may attach the agency's report to the audit. */
export const EXTERNAL_AUDIT_STEP = 11;

const MAX_LIST = 50;
const isRealDate = (value: string): boolean => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const code = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values).nullable().default(null);
const text = (max: number) => z.string().trim().max(max).nullable().default(null);
const notes = text(2000);
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date (YYYY-MM-DD)')
  .refine(isRealDate, 'must be a real date')
  .nullable()
  .default(null);
const ref = z.string().uuid().nullable().default(null);

export const documentSources = ['FARMER_DOCUMENT', 'CERTIFICATION', 'SOIL_TEST'] as const;
export type DocumentSource = (typeof documentSources)[number];
const documentRef = z.object({ source: z.enum(documentSources), id: z.string().uuid() }).strict().nullable().default(null);
export type DocumentRef = { source: DocumentSource; id: string };

const step1 = z
  .object({
    /** What the auditor was told on the visit. The farmer's own profile is never changed. */
    phone: text(20),
    address: text(500),
    preferredContactMethod: code(['PHONE_CALL', 'IN_PERSON', 'SMS_WHATSAPP', 'EMAIL']),
    verificationStatus: code(['VERIFIED', 'PENDING_OTP', 'UNREACHABLE', 'MISMATCH']),
    notes,
  })
  .strict();

const step2 = z
  .object({
    surveyReference: text(100),
    fmbAvailability: code(['AVAILABLE', 'NOT_AVAILABLE', 'EXPIRED']),
    documentLegibility: code(['LEGIBLE', 'PARTIALLY_LEGIBLE', 'ILLEGIBLE']),
    boundaryVerification: code(['VERIFIED_SURVEY_STONES', 'DISPUTED', 'PENDING_SURVEY']),
    locationVerification: code(['MATCHES_GPS', 'SLIGHT_DEVIATION', 'MISMATCH']),
    plotMappingStatus: code(['MAPPED', 'UNMAPPED', 'UNDER_REVIEW']),
    landBoundaryStatus: code(['NO_ENCROACHMENT', 'ENCROACHMENT_REPORTED', 'BOUNDARY_DISPUTE']),
    notes,
  })
  .strict();

const step3 = z
  .object({
    farmingType: code(['ORGANIC', 'CONVENTIONAL', 'NATURAL_FARMING', 'IN_CONVERSION']),
    cropIds: z.array(z.string().uuid()).max(MAX_LIST).default([]),
    plotId: ref,
    waterSource: text(200),
    irrigationType: code(['DRIP', 'SPRINKLER', 'FLOOD', 'RAINFED']),
    recordsAvailability: code(['COMPLETE', 'PARTIAL', 'NOT_MAINTAINED']),
    detailsVerification: code(['FULLY_VERIFIED', 'DISCREPANCY_NOTED', 'PENDING_DOCUMENTS']),
    notes,
  })
  .strict();

const step4 = z
  .object({
    certifications: z
      .array(
        z
          .object({
            certificationId: z.string().uuid(),
            status: code(['ACTIVE', 'SUSPENDED', 'EXPIRED', 'UNDER_AUDIT']),
            certifiedDate: day,
            expiryDate: day,
            documentVerification: code(['VERIFIED_VALID', 'TAMPERED_MISMATCH', 'PENDING_ISSUANCE']),
            notes,
          })
          .strict(),
      )
      .max(MAX_LIST)
      .refine((rows) => new Set(rows.map((row) => row.certificationId)).size === rows.length, 'each certificate at most once')
      .default([]),
  })
  .strict();

const step5 = z
  .object({
    reportAvailability: code(['AVAILABLE', 'NOT_AVAILABLE', 'SAMPLE_SENT']),
    soilTestId: ref,
    testDate: day,
    laboratoryName: text(200),
    plotId: ref,
    verificationStatus: code([
      'VERIFIED_VALIDATED',
      'PENDING_SECONDARY_REVIEW',
      'DISCREPANCY_FLAGGED',
      'REJECTED_INSUFFICIENT_PARAMETERS',
      'UNVERIFIED',
    ]),
    notes,
  })
  .strict();

const step6 = z
  .object({
    sources: z
      .array(
        z
          .object({
            waterSource: text(200),
            sourceType: code(['OPEN_WELL', 'BOREWELL', 'RAINWATER_POND', 'MUNICIPAL']),
            location: text(300),
            purpose: code(['IRRIGATION', 'IRRIGATION_WASHING', 'LIVESTOCK_CROPS']),
            verification: code(['VERIFIED_FUNCTIONAL', 'DRY_INACTIVE', 'CONTAMINATED']),
            condition: code(['CLEAN_GOOD', 'TURBID', 'STAGNANT']),
            testDate: day,
            testingMethod: code(['DIGITAL_PH_METER', 'CHEMICAL_STRIP', 'LAB_REPORT']),
          })
          .strict(),
      )
      .max(MAX_LIST)
      .default([]),
  })
  .strict();

export const practiceSections = ['farmDocumentation', 'organicPractices', 'cropManagement', 'inputUsage'] as const;
const EMPTY_PRACTICE = { result: null, notes: null, evidence: null };
const practice = z
  .object({ result: code(['COMPLIANT', 'NON_COMPLIANT', 'NEEDS_IMPROVEMENT']), notes, evidence: documentRef })
  .strict()
  .default(EMPTY_PRACTICE);
const step7 = z
  .object({ farmDocumentation: practice, organicPractices: practice, cropManagement: practice, inputUsage: practice })
  .strict();

const step8 = z
  .object({
    evidence: z
      .array(
        z
          .object({
            category: code(['LAND_DOCUMENTS', 'ORGANIC_CERTIFICATION', 'SOIL_WATER', 'PEST_MANAGEMENT']),
            relatedStep: z.number().int().min(1).max(RATING_STEP).nullable().default(null),
            observation: text(2000),
            followUp: code(['NONE', 'SUBMIT_CORRECTED_DOCUMENT', 'REINSPECT_30_DAYS']),
            recommendationNotes: text(2000),
            verificationStatus: code(['VERIFIED_VALID', 'PENDING_VERIFICATION', 'REJECTED']),
            missingDocumentReason: code(['NOT_APPLICABLE', 'FARMER_LOST_ORIGINAL', 'PENDING_GOVT_ISSUANCE']),
            notes,
            document: documentRef,
          })
          .strict(),
      )
      .max(MAX_LIST)
      .default([]),
  })
  .strict();

const step9 = z
  .object({
    overallAssessment: code(['COMPLIANT', 'MINOR_NON_COMPLIANCES', 'MAJOR_NON_COMPLIANCES', 'REJECTED']),
    strengths: text(2000),
    followUpRequired: code(['NO', 'WITHIN_15_DAYS', 'WITHIN_30_DAYS', 'IMMEDIATE']),
    recommendation: code(['CONTINUE_CERTIFICATION', 'CONDITIONAL_APPROVAL', 'ESCALATE']),
    remarks: text(2000),
  })
  .strict();

const step10 = z
  .object({
    issuingOrganization: text(200),
    auditDate: day,
    reportExpiryDate: day,
    /** An audit created by POST /admin/audits; its date is read from it, never copied here. */
    upcomingAuditId: ref,
    remarks: text(500),
  })
  .strict();

const step11 = z
  .object({
    issuingOrganization: text(200),
    auditDate: day,
    reportExpiryDate: day,
    nextAuditDate: day,
    remarks: text(500),
  })
  .strict();

export const inspectionStepSchemas = {
  1: step1,
  2: step2,
  3: step3,
  4: step4,
  5: step5,
  6: step6,
  7: step7,
  8: step8,
  9: step9,
  10: step10,
  11: step11,
} as const satisfies Record<StoredStep, z.ZodTypeAny>;

export type InspectionStepData = { [S in StoredStep]: z.output<(typeof inspectionStepSchemas)[S]> };
export type AnyStepData = InspectionStepData[StoredStep];

/** The fields the design marks as required, still empty. A warning only (BR-336 rule 9). */
export function missingStepFields(step: StoredStep, data: AnyStepData): string[] {
  const empty = (row: object, fields: string[], prefix = ''): string[] =>
    fields.filter((field) => {
      const value = (row as Record<string, unknown>)[field];
      return value === null || value === '';
    }).map((field) => `${prefix}${field}`);

  switch (step) {
    case 1:
      return empty(data, ['verificationStatus']);
    case 2:
      return empty(data, ['fmbAvailability']);
    case 3:
      return empty(data, ['detailsVerification']);
    case 4:
      return (data as InspectionStepData[4]).certifications.flatMap((row, i) =>
        empty(row, ['documentVerification'], `certifications.${i}.`),
      );
    case 5:
      return empty(data, ['reportAvailability']);
    case 6: {
      const { sources } = data as InspectionStepData[6];
      return sources.length === 0 ? ['sources'] : sources.flatMap((row, i) => empty(row, ['verification'], `sources.${i}.`));
    }
    case 7:
      return practiceSections.flatMap((name) => empty((data as InspectionStepData[7])[name], ['result'], `${name}.`));
    case 8:
      return (data as InspectionStepData[8]).evidence.flatMap((row, i) =>
        empty(row, ['category', 'relatedStep', 'observation', 'missingDocumentReason'], `evidence.${i}.`),
      );
    case 9:
      return empty(data, ['overallAssessment']);
    case 10:
      return empty(data, ['issuingOrganization', 'auditDate', 'reportExpiryDate', 'upcomingAuditId']);
    case 11:
      return empty(data, ['issuingOrganization', 'auditDate', 'reportExpiryDate', 'nextAuditDate']);
  }
}

// ---------------------------------------------------------------------------
// Request
// ---------------------------------------------------------------------------

export const inspectionStepParams = z
  .object({
    id: z.string().uuid('audit id must be a UUID'),
    step: z.coerce.number().int().min(1).max(EXTERNAL_AUDIT_STEP, 'step 12 is saved with PUT /admin/audits/{id}/scores'),
  })
  .strict();

/** `data` is checked against the schema of the step in the path, by the service. */
export const inspectionStepBody = z
  .object({
    expectedVersion: z.number().int().min(0),
    data: z.record(z.unknown()),
    /** Step 11 only: an AUDIT_REPORT upload of the caller, attached to the audit itself. */
    reportStorageKey: z.string().min(1).max(512).optional(),
  })
  .strict();
export type InspectionStepBody = z.infer<typeof inspectionStepBody>;

// ---------------------------------------------------------------------------
// Response
// ---------------------------------------------------------------------------

export const inspectionStepStates = ['NOT_STARTED', 'IN_PROGRESS', 'DONE'] as const;

export const inspectionStep = z.object({
  step: z.number().int().min(1).max(RATING_STEP),
  state: z.enum(inspectionStepStates),
  /** 0 until the first save; always 0 for step 12, whose scores have no version. */
  version: z.number().int().min(0),
  data: z.record(z.unknown()).nullable(),
  /** Empty required fields; for step 12 the rating categories without a score. */
  missingFields: z.array(z.string()),
  savedAt: z.string().nullable(),
  savedByName: z.string().nullable(),
});
export type InspectionStep = z.infer<typeof inspectionStep>;

export const inspectionContext = z.object({
  zoneName: z.string().nullable(),
  farmCount: z.number().int(),
  totalAreaAcres: z.number(),
  contact: z
    .object({ phone: z.string(), address: z.string().nullable(), farmingType: z.string().nullable() })
    .nullable(),
  farms: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      surveyNumber: z.string().nullable(),
      location: z.string().nullable(),
      latitude: z.number().nullable(),
      longitude: z.number().nullable(),
      areaAcres: z.number().nullable(),
      waterSources: z.array(z.string()),
    }),
  ),
  plots: z.array(
    z.object({ id: z.string(), farmId: z.string(), name: z.string(), areaAcres: z.number().nullable(), irrigationType: z.string().nullable() }),
  ),
  crops: z.array(z.object({ id: z.string(), name: z.string(), nameTa: z.string().nullable() })),
  certifications: z
    .array(
      z.object({
        id: z.string(),
        certType: z.enum(['PGS', 'NPOP', 'OTHER']),
        customTypeName: z.string().nullable(),
        certNumber: z.string(),
        issuingBody: z.string(),
        issuedOn: z.string(),
        expiresOn: z.string(),
        verificationStatus: z.string(),
      }),
    )
    .nullable(),
  soilTests: z
    .array(
      z.object({
        id: z.string(),
        plotId: z.string(),
        plotName: z.string(),
        testDate: z.string(),
        nextDueDate: z.string(),
        ph: z.number(),
        organicCarbonPct: z.number(),
        ecDsPerM: z.number(),
        tdsPpm: z.number().nullable(),
        nitrogenKgPerHa: z.number().nullable(),
        phosphorusKgPerHa: z.number().nullable(),
        potassiumKgPerHa: z.number().nullable(),
        hasReport: z.boolean(),
      }),
    )
    .nullable(),
  documents: z
    .array(
      z.object({ id: z.string(), docType: z.string(), sizeBytes: z.number().nullable(), uploadedAt: z.string() }),
    )
    .nullable(),
  upcomingAudits: z.array(z.object({ id: z.string(), scheduledFor: z.string(), auditType: z.enum(['INTERNAL', 'EXTERNAL']) })),
});
export type InspectionContext = z.infer<typeof inspectionContext>;

export const auditInspection = z.object({
  auditId: z.string(),
  status: z.enum(auditStatuses),
  steps: z.array(inspectionStep).length(RATING_STEP),
  unfinishedSteps: z.array(z.number().int()),
  /** The band the ten saved scores fall in (BR-04a); null until all ten are saved. */
  provisionalTier: z.string().nullable(),
  context: inspectionContext,
});
export type AuditInspection = z.infer<typeof auditInspection>;

export interface InspectionStepSaved {
  auditId: string;
  status: AuditStatus;
  step: InspectionStep;
  unfinishedSteps: number[];
}

