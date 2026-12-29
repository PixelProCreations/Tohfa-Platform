/**
 * The 12-step audit inspection (docs/openapi.yaml AuditInspection*, BR-336):
 *
 *   GET /admin/audits/{id}/inspection               audit.view
 *   PUT /admin/audits/{id}/inspection/steps/{step}  audit.conduct (steps 1-11)
 *
 * Step 12 (Farmer Rating) is the existing score sheet: PUT /admin/audits/{id}/scores.
 *
 * A save names the version it was based on (`expectedVersion`, 0 for the first
 * save). When someone else saved in between the server answers 409 CONFLICT
 * with meta { step, currentVersion, savedByName } and changes nothing; the
 * screen explains it and offers a reload, never an overwrite. Resending the
 * same save returns the stored step, so a retry after a lost answer is safe.
 */
import type { AuditStatus, AuditType } from './audits';
import { adminGet, adminPut } from './http';

export const RATING_STEP = 12;
export const EXTERNAL_AUDIT_STEP = 11;

export type InspectionStepState = 'NOT_STARTED' | 'IN_PROGRESS' | 'DONE';

/** One stored step's fields, as the strict schema of that step names them. */
export type InspectionStepData = Record<string, unknown>;

export interface InspectionStepDto {
  step: number;
  state: InspectionStepState;
  /** 0 until the first save; always 0 for step 12. */
  version: number;
  data: InspectionStepData | null;
  /** Empty required fields; for step 12 the RatingCategoryCodes without a score. */
  missingFields: string[];
  savedAt: string | null;
  savedByName: string | null;
}

export interface InspectionFarmDto {
  id: string;
  name: string;
  surveyNumber: string | null;
  location: string | null;
  latitude: number | null;
  longitude: number | null;
  areaAcres: number | null;
  waterSources: string[];
}

export interface InspectionPlotDto {
  id: string;
  farmId: string;
  name: string;
  areaAcres: number | null;
  irrigationType: string | null;
}

export interface InspectionCertificationDto {
  id: string;
  certType: 'PGS' | 'NPOP' | 'OTHER';
  customTypeName: string | null;
  certNumber: string;
  issuingBody: string;
  issuedOn: string;
  expiresOn: string;
  verificationStatus: string;
}

export interface InspectionSoilTestDto {
  id: string;
  plotId: string;
  plotName: string;
  testDate: string;
  nextDueDate: string;
  ph: number;
  organicCarbonPct: number;
  ecDsPerM: number;
  tdsPpm: number | null;
  nitrogenKgPerHa: number | null;
  phosphorusKgPerHa: number | null;
  potassiumKgPerHa: number | null;
  hasReport: boolean;
}

export interface InspectionDocumentDto {
  id: string;
  docType: string;
  sizeBytes: number | null;
  uploadedAt: string;
}

/** What the system already holds. A part is null when the caller may not read it. */
export interface InspectionContextDto {
  zoneName: string | null;
  farmCount: number;
  totalAreaAcres: number;
  contact: { phone: string; address: string | null; farmingType: string | null } | null;
  farms: InspectionFarmDto[];
  plots: InspectionPlotDto[];
  crops: { id: string; name: string; nameTa: string | null }[];
  certifications: InspectionCertificationDto[] | null;
  soilTests: InspectionSoilTestDto[] | null;
  documents: InspectionDocumentDto[] | null;
  upcomingAudits: { id: string; scheduledFor: string; auditType: AuditType }[];
}

export interface AuditInspectionDto {
  auditId: string;
  status: AuditStatus;
  /** Always 12, in order. */
  steps: InspectionStepDto[];
  unfinishedSteps: number[];
  /** The tier the ten saved scores fall in, from the server's bands; null until all ten are saved. */
  provisionalTier: string | null;
  context: InspectionContextDto;
}

export interface InspectionStepSaveBody {
  expectedVersion: number;
  data: InspectionStepData;
  /** Step 11 only: storageKey of the caller's own AUDIT_REPORT upload. */
  reportStorageKey?: string;
}

export interface InspectionStepSavedDto {
  auditId: string;
  status: AuditStatus;
  step: InspectionStepDto;
  unfinishedSteps: number[];
}

function inspectionPath(auditId: string): string {
  return `/admin/audits/${encodeURIComponent(auditId)}/inspection`;
}

export function getAuditInspection(auditId: string, signal?: AbortSignal): Promise<AuditInspectionDto> {
  return adminGet<AuditInspectionDto>(inspectionPath(auditId), undefined, signal);
}

export function saveInspectionStep(auditId: string, step: number, body: InspectionStepSaveBody): Promise<InspectionStepSavedDto> {
  return adminPut<InspectionStepSavedDto>(`${inspectionPath(auditId)}/steps/${step}`, body);
}
