/**
 * Verification & Compliance mapping (web). Mirrors Dev mobile screens/farmers/complianceMappers.ts:
 * what GET /admin/certifications sends is shown as sent, what it does not send is the dash, never a
 * guess. Pure (no Angular) so `npm run test:unit` covers it.
 *
 * Status precedence is the mobile one: REJECTED, then expired, then VERIFIED, else not yet verified
 * (shown as Pending). There is no "expiring soon" bucket: the API supplies none and no threshold for
 * it exists in system_config, so inventing one here would be a guess.
 */
import { formatAdminDay } from '../approvals/approvals.logic';

export const CERT_NO_VALUE = '—';

export type CertificationType = 'PGS' | 'NPOP' | 'OTHER';
export type CertificationVerificationStatus = 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';

/** docs/openapi.yaml `Certification` (optional keys are those outside its `required` list). */
export interface CertificationDto {
  id: string;
  farmerId: string;
  farmerName?: string;
  tohfaFarmerId?: string;
  certType: CertificationType;
  customTypeName: string | null;
  certNumber: string;
  issuingBody?: string;
  issuedOn?: string;
  expiresOn: string;
  documentUrl?: string | null;
  verificationStatus: CertificationVerificationStatus;
  verifiedAt?: string | null;
  verificationNotes?: string | null;
  daysToExpiry?: number;
  blocksListings: boolean;
  createdAt: string;
}

export interface CertificationCursorPage {
  items: CertificationDto[];
  page: { nextCursor: string | null; hasMore: boolean };
}

export interface CertificationDocumentReadUrl {
  readUrl: string;
  expiresAt: string;
}

export type CertificationStatus = 'VERIFIED' | 'PENDING' | 'EXPIRED' | 'REJECTED';

export interface CertificationRow {
  readonly id: string;
  readonly farmerId: string;
  readonly farmerName: string;
  readonly certType: string;
  readonly certNumber: string;
  readonly authority: string;
  readonly issuedDate: string;
  readonly expiryDate: string;
  readonly status: CertificationStatus;
  readonly hasDocument: boolean;
}

export interface ComplianceKpis {
  total: number;
  verified: number;
  pending: number;
  expired: number;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

function istDay(now: Date): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Past its expiry: the server's daysToExpiry when sent, else the YYYY-MM-DD date against today (IST). */
export function isExpired(cert: CertificationDto, now: Date): boolean {
  if (cert.daysToExpiry !== undefined) return cert.daysToExpiry < 0;
  return cert.expiresOn < istDay(now);
}

export function certificationStatus(cert: CertificationDto, now: Date): CertificationStatus {
  if (cert.verificationStatus === 'REJECTED') return 'REJECTED';
  if (isExpired(cert, now)) return 'EXPIRED';
  return cert.verificationStatus === 'VERIFIED' ? 'VERIFIED' : 'PENDING';
}

/** Display names of the API's certType enum; an OTHER certificate shows its own scheme name. */
export const CERT_TYPE_LABELS: Readonly<Record<CertificationType, string>> = {
  PGS: 'PGS-India',
  NPOP: 'NPOP',
  OTHER: 'Other',
};

function day(value: string | undefined): string {
  if (value === undefined) return CERT_NO_VALUE;
  const text = formatAdminDay(value);
  return text === '' ? CERT_NO_VALUE : text;
}

export function toCertificationRow(dto: CertificationDto, now: Date): CertificationRow {
  const custom = dto.certType === 'OTHER' && dto.customTypeName !== null && dto.customTypeName !== '';
  return {
    id: dto.id,
    farmerId: dto.farmerId,
    farmerName: dto.farmerName !== undefined && dto.farmerName !== '' ? dto.farmerName : CERT_NO_VALUE,
    certType: custom ? (dto.customTypeName as string) : CERT_TYPE_LABELS[dto.certType],
    certNumber: dto.certNumber,
    authority: dto.issuingBody !== undefined && dto.issuingBody !== '' ? dto.issuingBody : CERT_NO_VALUE,
    issuedDate: day(dto.issuedOn),
    expiryDate: day(dto.expiresOn),
    status: certificationStatus(dto, now),
    hasDocument: typeof dto.documentUrl === 'string' && dto.documentUrl !== '',
  };
}

export function complianceKpis(rows: readonly CertificationRow[]): ComplianceKpis {
  const count = (s: CertificationStatus): number => rows.filter((r) => r.status === s).length;
  return { total: rows.length, verified: count('VERIFIED'), pending: count('PENDING'), expired: count('EXPIRED') };
}

/** Appends a page without repeating a row already held (a cursor page can overlap a refresh). */
export function appendCertifications(held: readonly CertificationDto[], page: readonly CertificationDto[]): CertificationDto[] {
  const seen = new Set(held.map((c) => c.id));
  return [...held, ...page.filter((c) => !seen.has(c.id))];
}

/** A body that is not `{items: [], page: {...}}` is an error, never an empty list. */
export function parseCertificationPage(body: unknown): CertificationCursorPage | undefined {
  const b = body as { items?: unknown; page?: { nextCursor?: unknown; hasMore?: unknown } } | null;
  if (b === null || typeof b !== 'object' || !Array.isArray(b.items)) return undefined;
  const next = b.page?.nextCursor;
  const nextCursor = typeof next === 'string' && next !== '' ? next : null;
  return { items: b.items as CertificationDto[], page: { nextCursor, hasMore: b.page?.hasMore === true && nextCursor !== null } };
}

/** CSV cell, quoting every value. */
export function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}
