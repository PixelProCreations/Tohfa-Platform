/**
 * The rows of Audit Details & Farmer Records (mobile auditDetailsRecordsFormat). A field the design has and no endpoint
 * supplies is drawn with the dash: never dropped, never invented. A backed field shows the same dash while its read is
 * in flight, was not permitted, or came back empty.
 */
import { NO_VALUE, dayAndTime, dayOnly, orDash } from './audits-dates.logic';
import { at, type AuditsStringKey } from './audits.strings';
import type {
  AuditDetailDto,
  AuditFarmerDto,
  AuditStatus,
  AuditSummaryDto,
  AuditType,
  CertificationDto,
  FarmerDocumentDto,
  FarmLocationDto,
  RatingCategoryCode,
} from './audits.types';

export interface RecordRow {
  id: string;
  label: string;
  value: string;
}

type RecordsKey<K> = K extends `admin.audits.records.${infer R}` ? R : never;
type RowKey = RecordsKey<AuditsStringKey>;

/** One row, labelled by its own catalogue key. Without a value it is the dash. */
function row(id: string, label: RowKey, value?: string | number | null): RecordRow {
  return { id, label: at(`admin.audits.records.${label}`), value: orDash(value) };
}

export function statusLabel(status: AuditStatus | undefined): string {
  return status === undefined ? NO_VALUE : at(`admin.audits.records.status.${status}`);
}

export function typeLabel(type: AuditType | undefined): string {
  return type === undefined ? NO_VALUE : at(`admin.audits.records.type.${type}`);
}

function categoryLabel(code: RatingCategoryCode): string {
  return at(`farmerDetail.rating.category.${code}`);
}

export function headerSubtitle(audit: AuditDetailDto | undefined): string {
  if (audit === undefined) return NO_VALUE;
  return [audit.farmerName, audit.zoneName, statusLabel(audit.status)].filter((p) => p !== null && p.trim() !== '').join(' · ');
}

function farmerAndCode(audit: AuditDetailDto | undefined): string {
  return audit === undefined ? NO_VALUE : `${orDash(audit.farmerName)} · ${orDash(audit.tohfaFarmerId)}`;
}

export function summaryRows(audit: AuditDetailDto | undefined): RecordRow[] {
  return [
    row('summary.auditType', 'summary.auditType', typeLabel(audit?.auditType)),
    row('summary.scheduled', 'summary.scheduled', dayAndTime(audit?.scheduledFor)),
    row('summary.farmer', 'summary.farmer', farmerAndCode(audit)),
    row('summary.farmZone', 'summary.farmZone', audit?.farmName ?? audit?.zoneName),
    row('summary.auditor', 'summary.auditor', audit?.auditorName),
    row('summary.participants', 'summary.participants'),
    row('summary.purpose', 'summary.purpose'),
    row('summary.lastUpdated', 'summary.lastUpdated', dayAndTime(audit?.updatedAt)),
  ];
}

// ── Details tab ──

export function overviewRows(audit: AuditDetailDto | undefined): RecordRow[] {
  return [
    row('overview.schedule', 'overview.schedule', dayAndTime(audit?.scheduledFor)),
    row('overview.auditType', 'overview.auditType', typeLabel(audit?.auditType)),
    row('overview.status', 'overview.status', statusLabel(audit?.status)),
    row('overview.purpose', 'overview.purpose'),
    row('overview.quarter', 'overview.quarter', audit && at('admin.audits.records.overview.quarterValue', { quarter: audit.quarter, year: audit.fiscalYear })),
    row('overview.leadAuditor', 'overview.leadAuditor', audit?.auditorName),
    row('overview.externalOrg', 'overview.externalOrg', audit?.externalAgencyName),
    row('overview.notes', 'overview.notes', audit?.summary),
  ];
}

export function farmerRows(audit: AuditDetailDto | undefined, farmer: AuditFarmerDto | undefined): RecordRow[] {
  return [
    row('farmer.name', 'farmer.name', farmer?.fullName ?? audit?.farmerName),
    row('farmer.id', 'farmer.id', farmer?.tohfaFarmerId ?? audit?.tohfaFarmerId),
    row('farmer.farmingType', 'farmer.farmingType'),
    row('farmer.zone', 'farmer.zone', farmer?.zone?.name ?? audit?.zoneName),
    row('farmer.registered', 'farmer.registered', dayOnly(farmer?.createdAt)),
    row('farmer.contact', 'farmer.contact', farmer?.mobile),
  ];
}

/** The primary farm, else the first. */
function primaryLocation(farmer: AuditFarmerDto | undefined): FarmLocationDto | undefined {
  return farmer?.landLocations.find((l) => l.isPrimary) ?? farmer?.landLocations[0];
}

export function farmLandRows(audit: AuditDetailDto | undefined, farmer: AuditFarmerDto | undefined): RecordRow[] {
  const farm = primaryLocation(farmer);
  const place = farm === undefined ? (audit?.farmName ?? audit?.zoneName) : [farm.name, farm.village ?? farm.district].filter((p) => p !== '').join(', ');
  return [
    row('farmLand.location', 'farmLand.location', place),
    row('farmLand.fmbSketch', 'farmLand.fmbSketch'),
    ...(farm?.plots ?? []).map((plot) => ({
      id: `farmLand.plot.${plot.id}`,
      label: at('admin.audits.records.farmLand.plot', { name: plot.name }),
      value: plot.areaAcres === null ? NO_VALUE : at('admin.audits.records.farmLand.acres', { acres: plot.areaAcres }),
    })),
  ];
}

function certTypeText(cert: CertificationDto): string {
  if (cert.certType === 'OTHER') return cert.customTypeName ?? at('admin.audits.records.cert.typeOTHER');
  return at(`admin.audits.records.cert.type${cert.certType}`);
}

function verificationText(cert: CertificationDto | undefined): string {
  return cert === undefined ? NO_VALUE : at(`admin.audits.records.cert.status${cert.verificationStatus}`);
}

export function certificationRows(cert: CertificationDto | undefined): RecordRow[] {
  const expired = (cert?.daysToExpiry ?? 0) < 0;
  return [
    row('cert.type', 'cert.type', cert && certTypeText(cert)),
    row('cert.status', 'cert.status', cert && at(expired ? 'admin.audits.records.cert.expired' : 'admin.audits.records.cert.active')),
    row('cert.certifiedDate', 'cert.certifiedDate', dayOnly(cert?.issuedOn)),
    row('cert.expiryDate', 'cert.expiryDate', dayOnly(cert?.expiresOn)),
    row('cert.reference', 'cert.reference', cert?.certNumber),
    row('cert.verification', 'cert.verification', verificationText(cert)),
  ];
}

export interface CertRecord {
  reference: string;
  statusText: string;
  rows: RecordRow[];
}

/** The body of the "Open certification record" popup. */
export function certRecord(cert: CertificationDto | undefined, farmer: AuditFarmerDto | undefined): CertRecord {
  return {
    reference: orDash(cert?.certNumber),
    statusText: verificationText(cert),
    rows: [
      row('docModal.category', 'docModal.category', at('admin.audits.records.docModal.categoryCert')),
      row('docModal.standard', 'docModal.standard', cert?.customTypeName ?? cert?.certType),
      row('docModal.validFrom', 'docModal.validFrom', dayOnly(cert?.issuedOn)),
      row('docModal.validUntil', 'docModal.validUntil', dayOnly(cert?.expiresOn)),
      row('docModal.issuingBody', 'docModal.issuingBody', cert?.issuingBody),
      row('docModal.farmPlot', 'docModal.farmPlot', primaryLocation(farmer)?.name),
    ],
  };
}

export interface PreviousAuditCard {
  id: string;
  title: string;
  meta: string;
  score: string;
}

export function previousAuditCards(audits: readonly AuditSummaryDto[], currentId: string | undefined): PreviousAuditCard[] {
  return audits
    .filter((a) => a.id !== currentId)
    .map((a) => ({
      id: a.id,
      title: `${NO_VALUE} · ${typeLabel(a.auditType)}`,
      meta: `${dayOnly(a.scheduledFor)} · ${at('admin.audits.records.previous.findings', { major: a.findingCounts.major, minor: a.findingCounts.minor })}`,
      score: a.totalScore === null ? NO_VALUE : at('admin.audits.records.previous.score', { score: a.totalScore, max: a.maxScore }),
    }));
}

/** The farmer document types behind the "Farmer record" rows. No soil report type exists on the farmer record. */
export const DOCUMENT_ROW_TYPES: Readonly<Record<string, string | null>> = {
  'documents.identity': 'ID_PROOF',
  'documents.land': 'FARM_DOC',
  'documents.soil': null,
};

export function firstDocument(documents: readonly FarmerDocumentDto[] | undefined, docType: string | null | undefined): FarmerDocumentDto | undefined {
  return documents?.find((d) => d.docType === docType);
}

export function documentRows(documents: readonly FarmerDocumentDto[] | undefined): RecordRow[] {
  const onFile = (id: string): string | null =>
    firstDocument(documents, DOCUMENT_ROW_TYPES[id]) === undefined ? null : at('admin.audits.records.doc.onFile');
  return [
    row('documents.identity', 'documents.identityProof', onFile('documents.identity')),
    row('documents.land', 'documents.landOwnership', onFile('documents.land')),
    row('documents.soil', 'documents.soilReport', onFile('documents.soil')),
  ];
}

export interface CategoryScoreRow {
  id: string;
  label: string;
  score: string;
  max: number;
  remarks: string;
}

export function categoryScoreRows(audit: AuditDetailDto | undefined): CategoryScoreRow[] {
  return (audit?.categoryScores ?? []).map((s) => ({
    id: s.categoryCode,
    label: categoryLabel(s.categoryCode),
    score: s.score === null ? NO_VALUE : at('farmerDetail.rating.categoryScore', { score: s.score, max: s.maxScore }),
    max: s.maxScore,
    remarks: orDash(s.remarks),
  }));
}

export interface CorrectiveActionCard {
  id: string;
  closed: boolean;
  statusText: string;
  lines: string[];
}

/** A finding with a corrective action. The API records no responsible person, evidence or outcome. */
export function correctiveActionCards(audit: AuditDetailDto | undefined): CorrectiveActionCard[] {
  return (audit?.findings ?? [])
    .filter((f) => f.correctiveAction !== null && f.correctiveAction !== '')
    .map((f) => {
      const closed = f.resolvedAt !== null;
      return {
        id: f.id,
        closed,
        statusText: at(closed ? 'admin.audits.records.corrective.closed' : 'admin.audits.records.corrective.open'),
        lines: [
          at('admin.audits.records.corrective.finding', { severity: f.severity, category: f.categoryCode === null ? NO_VALUE : categoryLabel(f.categoryCode) }),
          at('admin.audits.records.corrective.action', { action: orDash(f.correctiveAction) }),
          at('admin.audits.records.corrective.responsible', { person: NO_VALUE, due: dayOnly(f.dueDate) }),
          at('admin.audits.records.corrective.evidence', { evidence: NO_VALUE }),
          at('admin.audits.records.corrective.outcome', { outcome: NO_VALUE, closed: dayOnly(f.resolvedAt) }),
        ],
      };
    });
}

export function redFlagRows(audit: AuditDetailDto | undefined): RecordRow[] {
  return [
    row('redFlag.status', 'redFlag.status', audit && at(audit.redFlagged ? 'admin.audits.records.redFlag.flagged' : 'admin.audits.records.redFlag.notFlagged')),
    row('redFlag.reason', 'redFlag.reason', audit?.redFlagReason),
    row('redFlag.actionBy', 'redFlag.actionBy', audit?.redFlaggedByName),
    row('redFlag.timestamp', 'redFlag.timestamp', dayAndTime(audit?.redFlaggedAt)),
    row('redFlag.minor', 'redFlag.minorFindings', audit?.findingCounts.minor),
    row('redFlag.major', 'redFlag.majorFindings', audit?.findingCounts.major),
    row('redFlag.history', 'redFlag.historyUnavailable'),
  ];
}

/** No endpoint returns an activity timeline. */
export function activityRows(): RecordRow[] {
  return [row('activity.timeline', 'activity.unavailable')];
}

// ── Inspection tab ──

export function inspectionHeaderRows(audit: AuditDetailDto | undefined): RecordRow[] {
  return [
    row('inspection.audit', 'inspection.audit'),
    row('inspection.farmerFarm', 'inspection.farmerFarm', farmerAndCode(audit)),
    row('inspection.auditType', 'inspection.auditType', typeLabel(audit?.auditType)),
    row('inspection.auditDate', 'inspection.auditDate', dayOnly(audit?.scheduledFor)),
    row('inspection.leadAuditor', 'inspection.leadAuditor', audit?.auditorName),
    row('inspection.status', 'inspection.status', statusLabel(audit?.status)),
  ];
}

export function inspectionSummaryRows(audit: AuditDetailDto | undefined): RecordRow[] {
  const scores = audit?.categoryScores ?? [];
  const scored = scores.filter((s) => s.score !== null).length;
  const total = audit?.totalScore ?? null;
  return [
    row('inspection.totalScore', 'inspection.totalScore', total === null ? null : at('admin.audits.records.inspection.totalScoreValue', { score: total, max: audit?.maxScore ?? NO_VALUE })),
    row(
      'inspection.categoriesScored',
      'inspection.categoriesScored',
      scores.length === 0 ? null : at('admin.audits.records.inspection.categoriesScoredValue', { scored, total: scores.length }),
    ),
    row('inspection.major', 'inspection.majorFindings', audit?.findingCounts.major),
    row('inspection.minor', 'inspection.minorFindings', audit?.findingCounts.minor),
    row('inspection.evidenceCount', 'inspection.evidenceCount'),
    row('inspection.tier', 'inspection.complianceTier', audit?.tier && at('admin.audits.records.inspection.tierValue', { tier: audit.tier })),
  ];
}

// ── Red flag ──

/** BR-05b: only a COMPLETED audit can be flagged; the server answers 409 otherwise, so the button is withheld. */
export function canRaiseRedFlagNow(audit: AuditDetailDto | undefined, hasPermission: boolean): boolean {
  return hasPermission && audit?.status === 'COMPLETED' && !audit.redFlagged;
}

export function canClearRedFlagNow(audit: AuditDetailDto | undefined, hasPermission: boolean): boolean {
  return hasPermission && audit?.redFlagged === true;
}
