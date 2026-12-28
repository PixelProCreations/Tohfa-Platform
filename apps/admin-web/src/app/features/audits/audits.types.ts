/** Wire types of the farm audits (docs/openapi.yaml tag Audits), limited to what the Super Admin mobile flow reads. */
import type { CursorPage } from '../pricing/pricing.types';

export type AuditType = 'INTERNAL' | 'EXTERNAL';
/** SCHEDULED -> IN_PROGRESS -> COMPLETED; SCHEDULED or IN_PROGRESS -> CANCELLED. */
export type AuditStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type AuditTier = 'POOR' | 'MODERATE' | 'GOOD' | 'EXCELLENT';
export type AuditSort = 'scheduledFor' | '-scheduledFor';
export type RatingCategoryCode =
  | 'CERTIFICATION'
  | 'SOIL_LAND'
  | 'FARMING_PRACTICES'
  | 'ENVIRONMENTAL'
  | 'PRODUCE_QUALITY'
  | 'TRACEABILITY'
  | 'SOCIAL_LABOR'
  | 'FINANCIAL'
  | 'MARKET_RELATIONS'
  | 'INNOVATION';

export interface AuditFindingCountsDto {
  major: number;
  minor: number;
  observation: number;
  openMajor: number;
}

/** AuditSummary: one row of the list. */
export interface AuditSummaryDto {
  id: string;
  farmerId: string;
  /** Human code, e.g. TOHFA-F-2026-0234; never a key. */
  tohfaFarmerId: string;
  farmerName: string;
  farmId: string | null;
  farmName: string | null;
  zoneId: string | null;
  zoneName: string | null;
  /** Derived by the server from scheduledFor (BR-03). */
  fiscalYear: string;
  quarter: number;
  auditType: AuditType;
  status: AuditStatus;
  scheduledFor: string;
  startedAt: string | null;
  completedAt: string | null;
  auditorUserId: string | null;
  auditorName: string | null;
  /** EXTERNAL audits only. */
  externalAgencyName: string | null;
  /** Null until COMPLETED, like `tier`. */
  totalScore: number | null;
  maxScore: number;
  tier: AuditTier | null;
  majorViolationsCount: number;
  findingCounts: AuditFindingCountsDto;
  redFlagged: boolean;
}

export interface AuditCategoryScoreDto {
  categoryCode: RatingCategoryCode;
  /** Null when not yet scored: incomplete, not zero (BR-06). */
  score: number | null;
  maxScore: number;
  remarks?: string | null;
}

export interface AuditFindingDto {
  id: string;
  auditId: string;
  severity: 'MAJOR' | 'MINOR' | 'OBSERVATION';
  categoryCode: RatingCategoryCode | null;
  description: string;
  correctiveAction: string | null;
  /** YYYY-MM-DD. */
  dueDate: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

/** AuditDetail: the full admin record. */
export interface AuditDetailDto extends AuditSummaryDto {
  summary: string | null;
  reportUpload: { uploadId: string; mimeType: string; sizeBytes: number } | null;
  redFlagReason: string | null;
  redFlaggedAt: string | null;
  redFlaggedByName: string | null;
  cancelledReason: string | null;
  cancelledAt: string | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string | null;
  categoryScores: AuditCategoryScoreDto[];
  findings: AuditFindingDto[];
}

export type AuditPage = CursorPage<AuditSummaryDto>;

/** Over every farmer in scope, never one page. */
export interface AuditComplianceCountsDto {
  farmersInScope: number;
  compliant: number;
  pending: number;
  nonCompliant: number;
  overdueAudits: number;
  farmersWithoutCurrentQuarterAudit: number;
  redFlaggedAudits: number;
  redFlaggedFarmers: number;
  openMajorFindings: number;
  scheduledThisQuarter: number;
}

export interface AuditComplianceSummaryDto {
  fiscalYear: string;
  counts: AuditComplianceCountsDto;
}

export interface TierBandDto {
  code: AuditTier;
  label: string;
  minScore: number;
  maxScore: number | null;
  sortOrder: number;
}

export interface TierThresholdsDto {
  effectiveFrom: string;
  tiers: TierBandDto[];
}

export interface ListAuditsParams {
  status?: readonly AuditStatus[] | undefined;
  type?: AuditType | undefined;
  farmerId?: string | undefined;
  zoneId?: string | undefined;
  scheduledFrom?: string | undefined;
  scheduledTo?: string | undefined;
  sort?: AuditSort | undefined;
  limit?: number | undefined;
  cursor?: string | undefined;
}

/** fiscalYear / quarter are never sent (BR-03). */
export interface AuditCreateBody {
  farmerId: string;
  farmId?: string;
  auditType: AuditType;
  scheduledFor: string;
  /** INTERNAL only. */
  auditorUserId?: string;
  /** EXTERNAL requires it, INTERNAL forbids it. */
  externalAgencyName?: string;
}

/** SCHEDULED audits only, at least one field. */
export interface AuditUpdateBody {
  scheduledFor?: string;
  farmId?: string | null;
  auditorUserId?: string | null;
  externalAgencyName?: string;
}

// ── Read from the farmers and certifications modules ──

export interface FarmLocationDto {
  id: string;
  name: string;
  village: string | null;
  taluk: string | null;
  district: string;
  isPrimary: boolean;
  plots: { id: string; name: string; areaAcres: number | null }[];
}

export interface AuditFarmerDto {
  id: string;
  tohfaFarmerId: string;
  fullName: string;
  /** Shown exactly as the server returned it for this caller. */
  mobile: string;
  zone: { name: string } | null;
  landLocations: FarmLocationDto[];
  createdAt: string;
}

export interface FarmerListItemDto {
  id: string;
  fullName: string;
  tohfaFarmerId: string;
}

export interface FarmerDocumentDto {
  id: string;
  docType: string;
  mimeType: string;
  /** Signed, 15 minutes (BR-54c): read again before every preview. */
  readUrl: string | null;
}

export interface CertificationDto {
  id: string;
  certType: 'PGS' | 'NPOP' | 'OTHER';
  customTypeName: string | null;
  certNumber: string;
  issuingBody?: string;
  /** YYYY-MM-DD. */
  issuedOn?: string;
  /** YYYY-MM-DD. */
  expiresOn: string;
  verificationStatus: 'VERIFIED' | 'UNVERIFIED' | 'REJECTED';
  /** Negative once expired. */
  daysToExpiry?: number;
}
