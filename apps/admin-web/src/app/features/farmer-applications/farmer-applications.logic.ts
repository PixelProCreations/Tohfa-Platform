/**
 * Pure decisions behind the Farmer Applications list and Application Review screens. No Angular,
 * so `npm run test:unit` covers it (test/farmer-applications.logic.test.ts); the components only
 * pass values through.
 *
 * Copied rule for rule from the final Super Admin mobile flow (Dev:
 * apps/mobile/src/roles/admin/screens/registration/applications/applicationLogic.ts and
 * registration/detail/documentReview.ts):
 *   - status labels and tones (APPROVED success, REJECTED danger, everything else warning);
 *   - no audit stage: audit work is a separate flow (owner decision 2026-11-25), so AUDIT is never
 *     offered as a filter and no schedule-audit action exists here;
 *   - documents, FMB boundaries and request-info are actionable only in DOCS_REVIEW or
 *     FARM_VERIFICATION; approval only from FARM_VERIFICATION with the approval gate met (BR-214);
 *   - blocker sentences are counted from the server's own `reviewGates`, never re-derived.
 *
 * Every mapper copies named fields only (an allow-list), and a value the server did not send is
 * the dash, never an invented default.
 */
import type { ApplicationStatus } from '@tohfa/shared-types';
import { errorMessage } from '../customers/customers.logic';
import type {
  ApplicationReviewBlocker,
  ApplicationReviewDocument,
  ApplicationReviewGate,
  ApplicationReviewHistoryItem,
  ApplicationReviewLocation,
  FarmerApplicationReviewDetail,
  InfoRequestItem,
  RejectReasonCode,
} from './farmer-application-review.service';
import { APPLICATION_REVIEW_STRINGS as S } from './farmer-application-review.strings';
import type { FarmerApplicationListItem, FarmerApplicationListQuery } from './farmer-applications.service';
import { FARMER_APPLICATIONS_LIST_STRINGS as L } from './farmer-applications-list.strings';

// ═══ Permissions ════════════════════════════════════════════════════════════

/** docs/rbac.json codes the mobile flow checks (applicationLogic.APPLICATION_CODES). */
export const APPLICATION_PERMISSIONS = {
  listPending: 'farmer.application.list_pending',
  view: 'farmer.application.view',
  approve: 'farmer.application.approve',
  reject: 'farmer.application.reject',
  requestInfo: 'farmer.application.request_info',
  advance: 'farmer.application.advance',
  verifyDocument: 'farmer.application.verify_document',
  verifyFmb: 'farmer.application.verify_fmb',
  addNote: 'farmer.application.add_note',
} as const;

export interface ApplicationAccess {
  canList: boolean;
  canView: boolean;
  /** Approve AND reject held, as on mobile: a Farmer Admin holds approve at `view` only. */
  canDecide: boolean;
  canRequestInfo: boolean;
  canAdvance: boolean;
  canVerifyDocument: boolean;
  canVerifyFmb: boolean;
  canAddNote: boolean;
}

/**
 * Reading needs the code at any level; acting needs it above `view`. A courtesy only — the API
 * re-checks every call with the same codes.
 */
export function applicationAccess(can: (code: string) => boolean, canMutate: (code: string) => boolean): ApplicationAccess {
  const P = APPLICATION_PERMISSIONS;
  return {
    canList: can(P.listPending),
    canView: can(P.view),
    canDecide: canMutate(P.approve) && canMutate(P.reject),
    canRequestInfo: canMutate(P.requestInfo),
    canAdvance: canMutate(P.advance),
    canVerifyDocument: canMutate(P.verifyDocument),
    canVerifyFmb: canMutate(P.verifyFmb),
    canAddNote: canMutate(P.addNote),
  };
}

// ═══ Status ═════════════════════════════════════════════════════════════════

/** Badge tones; each maps to a `.tohfa-badge-*` class in theme.css. */
export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export interface StatusBadge {
  label: string;
  tone: Tone;
  icon: string;
}

const STATUS_LABEL: Record<ApplicationStatus, string> = {
  DRAFT: L.STATUS_DRAFT,
  SUBMITTED: L.STATUS_SUBMITTED,
  DOCS_REVIEW: L.STATUS_DOCS_REVIEW,
  FARM_VERIFICATION: L.STATUS_FARM_VERIFICATION,
  AUDIT: L.STATUS_AUDIT,
  INFO_REQUESTED: L.STATUS_INFO_REQUESTED,
  APPROVED: L.STATUS_APPROVED,
  REJECTED: L.STATUS_REJECTED,
};

const STATUS_ICON: Record<ApplicationStatus, string> = {
  DRAFT: 'edit_note',
  SUBMITTED: 'hourglass_empty',
  DOCS_REVIEW: 'description',
  FARM_VERIFICATION: 'travel_explore',
  AUDIT: 'search',
  INFO_REQUESTED: 'upload_file',
  APPROVED: 'check',
  REJECTED: 'cancel',
};

function isKnownStatus(value: unknown): value is ApplicationStatus {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(STATUS_LABEL, value);
}

export function statusLabel(status: string): string {
  return isKnownStatus(status) ? STATUS_LABEL[status] : status || L.DASH;
}

/** Mobile applicationLogic.statusTone. */
export function statusTone(status: string): Tone {
  if (status === 'APPROVED') return 'success';
  if (status === 'REJECTED') return 'danger';
  return 'warning';
}

export function statusBadge(status: string): StatusBadge {
  return {
    label: statusLabel(status),
    tone: statusTone(status),
    icon: isKnownStatus(status) ? STATUS_ICON[status] : 'help',
  };
}

/**
 * The list's status filter. DRAFT is not a server-accepted filter and AUDIT is out of the review
 * flow (an AUDIT row still shows under "All" rather than vanishing).
 */
export const LIST_STATUS_FILTERS: readonly ApplicationStatus[] = [
  'SUBMITTED',
  'DOCS_REVIEW',
  'INFO_REQUESTED',
  'FARM_VERIFICATION',
  'APPROVED',
  'REJECTED',
];

export function isUndecided(status: string): boolean {
  return status !== 'APPROVED' && status !== 'REJECTED';
}

/** Mobile DocumentsSection / FarmSection / MoreInfoSection `isReviewable`. */
export function isReviewable(status: string): boolean {
  return status === 'DOCS_REVIEW' || status === 'FARM_VERIFICATION';
}

// ═══ Shared formatting ══════════════════════════════════════════════════════

function orDash(value: string | null | undefined): string {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : L.DASH;
}

const FARMING_MATCH: ReadonlyArray<{ match: readonly string[]; label: string }> = [
  { match: ['natural'], label: L.FARMING_NATURAL },
  { match: ['organic'], label: L.FARMING_ORGANIC },
  { match: ['biodynamic'], label: L.FARMING_BIODYNAMIC },
  { match: ['others', 'other'], label: L.FARMING_OTHERS },
];

/**
 * The applicant's farming type, matched as mobile reviewFacts.farmingTypeChips matches it (case,
 * spaces, hyphens and underscores ignored). An unmatched answer is shown as stored, not guessed.
 */
export function farmingTypeLabel(value: string | null | undefined): string {
  const normalized = (value ?? '').toLowerCase().replace(/[\s_-]/g, '');
  if (normalized === '') return L.DASH;
  return FARMING_MATCH.find((f) => f.match.includes(normalized))?.label ?? (value as string).trim();
}

export function acresLabel(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? S.ACRES(value) : S.DASH;
}

// ═══ List ═══════════════════════════════════════════════════════════════════

/** A list row as the API sends it; `isDraft` is returned by the API but not declared in the spec. */
export type ApplicationListDto = FarmerApplicationListItem & { isDraft?: boolean };

export type DocumentStatus = 'COMPLETE' | 'INCOMPLETE';

/** A type alias, not an interface, so it satisfies the shared table's indexable `Row`. */
export type ApplicationRowVm = {
  id: string;
  applicationCode: string;
  name: string;
  mobile: string;
  zone: string;
  farmingMethod: string;
  /** ISO timestamp or null. */
  submittedAt: string | null;
  /** From `documentsComplete`; null when the server did not say. */
  documentStatus: DocumentStatus | null;
  status: string;
  actions: null;
};

export interface ListFilters {
  status: ApplicationStatus | '';
  zoneId: string;
  search: string;
}

/** Rows per request. A page size for the screen, not a business threshold. */
export const LIST_PAGE_SIZE = 20;

/** GET /admin/farmer-applications query for the current filters (empty values omitted). */
export function listQuery(filters: ListFilters, cursor?: string): FarmerApplicationListQuery {
  const query: FarmerApplicationListQuery = { limit: LIST_PAGE_SIZE };
  if (filters.status !== '') query.status = filters.status;
  if (filters.zoneId !== '') query.zoneId = filters.zoneId;
  const q = filters.search.trim();
  if (q !== '') query.q = q;
  if (cursor) query.cursor = cursor;
  return query;
}

export function toApplicationRow(dto: ApplicationListDto, zoneNames: ReadonlyMap<string, string>): ApplicationRowVm {
  const zoneId = dto.zoneId ?? null;
  return {
    id: dto.id,
    applicationCode: orDash(dto.applicationCode),
    name: orDash(dto.fullName),
    mobile: orDash(dto.mobile),
    zone: zoneId === null ? L.DASH : (zoneNames.get(zoneId) ?? L.DASH),
    farmingMethod: farmingTypeLabel(dto.step2FarmDetails?.typeOfFarming),
    submittedAt: dto.submittedAt ?? null,
    documentStatus: typeof dto.documentsComplete === 'boolean' ? (dto.documentsComplete ? 'COMPLETE' : 'INCOMPLETE') : null,
    status: dto.status,
    actions: null,
  };
}

/** Appends a page, dropping ids already loaded (a cursor can overlap when rows change between calls). */
export function appendApplications<T extends { id: string }>(loaded: readonly T[], page: readonly T[]): T[] {
  const seen = new Set(loaded.map((r) => r.id));
  return [...loaded, ...page.filter((r) => !seen.has(r.id))];
}

/**
 * The rows the table shows: never a draft (mobile pendingRows — a draft has not been submitted),
 * then the document-status filter, which the API has no parameter for and so only narrows what
 * has been loaded.
 */
export function visibleApplications(rows: readonly ApplicationListDto[], docStatus: DocumentStatus | ''): ApplicationListDto[] {
  return rows.filter((r) => {
    if (r.isDraft === true || r.status === 'DRAFT') return false;
    if (docStatus === '') return true;
    if (typeof r.documentsComplete !== 'boolean') return false;
    return r.documentsComplete === (docStatus === 'COMPLETE');
  });
}

export function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export function applicationsCsv(rows: readonly ApplicationRowVm[]): string {
  const lines = rows.map((r) => [
    r.applicationCode,
    r.name,
    r.mobile,
    r.zone,
    r.farmingMethod,
    r.submittedAt ?? '',
    r.documentStatus === null ? '' : r.documentStatus === 'COMPLETE' ? L.DOC_COMPLETE : L.DOC_INCOMPLETE,
    statusLabel(r.status),
  ]);
  return [L.CSV_HEADER, ...lines].map((cols) => cols.map((c) => csvCell(String(c))).join(',')).join('\n');
}

// ═══ Review: documents ══════════════════════════════════════════════════════

export type ReviewState = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'MISSING' | 'NOT_COLLECTED';

export interface Pill {
  label: string;
  tone: Tone;
}

export const STATE_PILL: Record<ReviewState, Pill> = {
  PENDING: { label: S.PILL_PENDING, tone: 'warning' },
  VERIFIED: { label: S.PILL_VERIFIED, tone: 'success' },
  REJECTED: { label: S.PILL_REJECTED, tone: 'danger' },
  MISSING: { label: S.PILL_MISSING, tone: 'danger' },
  NOT_COLLECTED: { label: S.PILL_NOT_COLLECTED, tone: 'neutral' },
};

const DOC_TYPE_TITLE: Record<string, string> = {
  ID_PROOF: S.DOC_ID_PROOF,
  FARM_DOC: S.DOC_FARM_DOC,
  CERTIFICATE: S.DOC_CERTIFICATE,
  OTHER: S.DOC_OTHER,
};

const DOC_TYPE_ICON: Record<string, string> = {
  ID_PROOF: 'badge',
  FARM_DOC: 'description',
  CERTIFICATE: 'workspace_premium',
  OTHER: 'attach_file',
};

/** The two types the server's documents gate requires (mobile documentReview.COLLECTED_DOC_TYPES). */
export const REQUIRED_DOC_TYPES = ['ID_PROOF', 'FARM_DOC'] as const;

export function docTypeTitle(docType: string | null | undefined): string {
  return (docType && DOC_TYPE_TITLE[docType]) || S.DOC_UNKNOWN;
}

export interface ReviewDocRowVm {
  /** Stable key for trackBy. */
  rowKey: string;
  /** The API key for the review call; null for a gap row (missing / not collected). */
  documentKey: string | null;
  /** The API docType; null for the bank row. */
  docType: string | null;
  title: string;
  icon: string;
  /** File name, or why the row is empty. */
  details: string;
  fileUrl: string | null;
  state: ReviewState;
  pill: Pill;
  /** The reviewer's reason when the document was rejected. */
  reason: string | null;
}

/** A file link the screen may open: http(s) or same-origin absolute path only; anything else is null. */
export function safeFileUrl(url: string | null | undefined): string | null {
  const u = (url ?? '').trim();
  if (u === '') return null;
  return /^https?:\/\//i.test(u) || (u.startsWith('/') && !u.startsWith('//')) ? u : null;
}

function reviewState(status: string | null | undefined): ReviewState {
  return status === 'VERIFIED' || status === 'REJECTED' ? status : 'PENDING';
}

function toDocRow(doc: ApplicationReviewDocument): ReviewDocRowVm {
  const base = docTypeTitle(doc.docType);
  const sub = doc.docSubType?.trim();
  const state = reviewState(doc.review?.status);
  return {
    rowKey: doc.documentKey,
    documentKey: doc.documentKey,
    docType: doc.docType,
    title: sub ? S.DOC_TITLE_SUB(base, sub) : base,
    icon: DOC_TYPE_ICON[doc.docType] ?? 'attach_file',
    details: orDash(doc.fileName),
    fileUrl: safeFileUrl(doc.fileUrl),
    state,
    pill: STATE_PILL[state],
    reason: state === 'REJECTED' ? (doc.review?.reason ?? null) : null,
  };
}

/**
 * Every document row the reviewer sees: what the applicant uploaded (in API order), then a MISSING
 * row for each required type nothing filled, then bank details as NOT_COLLECTED — a farmer
 * application has no bank step, and mobile draws that gap rather than hiding it.
 */
export function toDocRows(documents: readonly ApplicationReviewDocument[] | null | undefined): ReviewDocRowVm[] {
  const docs = documents ?? [];
  const rows = docs.map(toDocRow);
  for (const type of REQUIRED_DOC_TYPES) {
    if (docs.some((d) => d.docType === type)) continue;
    rows.push({
      rowKey: `missing:${type}`,
      documentKey: null,
      docType: type,
      title: docTypeTitle(type),
      icon: DOC_TYPE_ICON[type] ?? 'attach_file',
      details: S.DOC_NOT_SUPPLIED,
      fileUrl: null,
      state: 'MISSING',
      pill: STATE_PILL.MISSING,
      reason: null,
    });
  }
  rows.push({
    rowKey: 'bank',
    documentKey: null,
    docType: null,
    title: S.DOC_BANK,
    icon: 'account_balance',
    details: S.DOC_NOT_COLLECTED,
    fileUrl: null,
    state: 'NOT_COLLECTED',
    pill: STATE_PILL.NOT_COLLECTED,
    reason: null,
  });
  return rows;
}

/** The worst state across a required type's rows: missing, rejected, pending, then verified. */
export function requiredDocState(rows: readonly ReviewDocRowVm[], docType: (typeof REQUIRED_DOC_TYPES)[number]): ReviewState {
  const own = rows.filter((r) => r.docType === docType);
  if (own.length === 0 || own.some((r) => r.state === 'MISSING')) return 'MISSING';
  if (own.some((r) => r.state === 'REJECTED')) return 'REJECTED';
  if (own.some((r) => r.state === 'PENDING')) return 'PENDING';
  return 'VERIFIED';
}

// ═══ Review: farm locations / FMB ═══════════════════════════════════════════

export interface ReviewLocationVm {
  locationId: string;
  label: string;
  area: string;
  markedArea: string;
  place: string;
  hasBoundary: boolean;
  state: ReviewState;
  pill: Pill;
  reason: string | null;
  /** SVG `points` for the boundary in a FMB_VIEW_W × FMB_VIEW_H box, or null with no polygon. */
  polygon: string | null;
}

export const FMB_VIEW_W = 400;
export const FMB_VIEW_H = 180;
const FMB_VIEW_PAD = 16;

/**
 * The outer ring of a GeoJSON polygon ([lng, lat] pairs) scaled into a w × h box with its aspect
 * kept, north up. Null when there is no ring of at least three finite points.
 */
export function polygonPoints(
  polygon: { coordinates?: number[][][] } | null | undefined,
  w = FMB_VIEW_W,
  h = FMB_VIEW_H,
  pad = FMB_VIEW_PAD,
): string | null {
  const ring = (polygon?.coordinates?.[0] ?? []).filter(
    (p): p is [number, number] => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]),
  );
  if (ring.length < 3) return null;
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxY = Math.max(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = maxY - Math.min(...ys);
  const scale = Math.min((w - 2 * pad) / (spanX || 1), (h - 2 * pad) / (spanY || 1));
  const offX = (w - spanX * scale) / 2;
  const offY = (h - spanY * scale) / 2;
  const r = (n: number): number => Math.round(n * 10) / 10;
  return ring.map((p) => `${r(offX + (p[0] - minX) * scale)},${r(offY + (maxY - p[1]) * scale)}`).join(' ');
}

export function toLocations(locations: readonly ApplicationReviewLocation[] | null | undefined): ReviewLocationVm[] {
  return (locations ?? []).map((l, i) => {
    const state: ReviewState = l.hasBoundary ? reviewState(l.fmbReview?.status) : 'MISSING';
    return {
      locationId: l.locationId,
      label: orDash(l.label) === L.DASH ? S.LOCATION_N(i + 1) : (l.label as string).trim(),
      area: acresLabel(l.areaAcres),
      markedArea: acresLabel(l.calculatedAreaAcres),
      place: [l.village, l.taluk, l.district].filter((p): p is string => !!p && p.trim() !== '').join(', ') || S.DASH,
      hasBoundary: l.hasBoundary,
      state,
      pill: STATE_PILL[state],
      reason: state === 'REJECTED' ? (l.fmbReview?.reason ?? null) : null,
      polygon: polygonPoints(l.fmbPolygon),
    };
  });
}

/** One state for all boundaries: none → missing, any rejected, any missing, all verified, else pending. */
export function fmbOverallState(locations: readonly ReviewLocationVm[]): ReviewState {
  if (locations.length === 0) return 'MISSING';
  if (locations.some((l) => l.state === 'REJECTED')) return 'REJECTED';
  if (locations.some((l) => l.state === 'MISSING')) return 'MISSING';
  if (locations.every((l) => l.state === 'VERIFIED')) return 'VERIFIED';
  return 'PENDING';
}

function sumAcres(locations: readonly ApplicationReviewLocation[] | null | undefined): number | null {
  const values = (locations ?? []).map((l) => l.calculatedAreaAcres).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return values.length === 0 ? null : Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100;
}

// ═══ Review: gates (BR-214) ═════════════════════════════════════════════════

/** Mobile documentReview.formatBlockers: counts per blocker kind, joined. */
export function formatBlockers(blockers: readonly ApplicationReviewBlocker[]): string | null {
  const count = (kind: ApplicationReviewBlocker['kind']): number => blockers.filter((b) => b.kind === kind).length;
  const parts: string[] = [];
  const missing = count('MISSING_DOCUMENT_TYPE');
  const rejected = count('DOCUMENT_REJECTED');
  const pending = count('DOCUMENT_PENDING');
  const fmbRejected = count('FMB_REJECTED');
  const fmbPending = count('FMB_PENDING');
  if (missing > 0) parts.push(S.gateDocsMissing(missing));
  if (rejected > 0) parts.push(S.gateDocsRejected(rejected));
  if (pending > 0) parts.push(S.gateDocsPending(pending));
  if (fmbRejected > 0) parts.push(S.gateFmbRejected(fmbRejected));
  if (fmbPending > 0) parts.push(S.gateFmbPending(fmbPending));
  return parts.length > 0 ? parts.join(S.GATE_SEPARATOR) : null;
}

/**
 * Why Approve is unavailable (mobile gateBlockerSummary with requireFarmVerificationStage): outside
 * FARM_VERIFICATION it names the stage — in DOCS_REVIEW the document blockers, or "move first";
 * in FARM_VERIFICATION the approval gate's blockers. Null when approval is allowed.
 */
export function approveBlockedReason(status: string, gate: ApplicationReviewGate | null | undefined): string | null {
  if (!isUndecided(status)) return null;
  if (status !== 'FARM_VERIFICATION') {
    if (status === 'DOCS_REVIEW') {
      return formatBlockers((gate?.blockers ?? []).filter((b) => !b.kind.startsWith('FMB_'))) ?? S.GATE_MUST_ADVANCE;
    }
    return S.GATE_STAGE(statusLabel(status));
  }
  if (!gate || gate.met) return null;
  return formatBlockers(gate.blockers) ?? null;
}

/** Why "Move to Farm Verification" is unavailable while in DOCS_REVIEW; null otherwise. */
export function advanceBlockedReason(status: string, gate: ApplicationReviewGate | null | undefined): string | null {
  if (status !== 'DOCS_REVIEW' || !gate || gate.met) return null;
  return formatBlockers(gate.blockers);
}

export type ReviewLayout = 'pending' | 'ready' | 'decided';

/** 'decided' once approved/rejected; 'ready' in FARM_VERIFICATION with the approval gate met. */
export function reviewLayout(status: string, approvalGateMet: boolean): ReviewLayout {
  if (!isUndecided(status)) return 'decided';
  return status === 'FARM_VERIFICATION' && approvalGateMet ? 'ready' : 'pending';
}

// ═══ Review: request info (BR-217) ══════════════════════════════════════════

/** Mobile AdminApplicationRequestInfoScreen.REQUEST_ITEMS: the API item and the step it re-opens. */
export const INFO_REQUEST_OPTIONS: ReadonlyArray<{ item: InfoRequestItem; label: string; step: number }> = [
  { item: 'FMB_SKETCH', label: S.RI_ITEM_FMB_SKETCH, step: 3 },
  { item: 'AADHAAR', label: S.RI_ITEM_AADHAAR, step: 4 },
  { item: 'PATTA_CHITTA', label: S.RI_ITEM_PATTA_CHITTA, step: 4 },
  { item: 'BANK_DETAILS', label: S.RI_ITEM_BANK_DETAILS, step: 1 },
  { item: 'CERTIFICATE', label: S.RI_ITEM_CERTIFICATE, step: 4 },
  { item: 'OTHER', label: S.RI_ITEM_OTHER, step: 4 },
];

/** docs/openapi.yaml request-info `message` bounds. */
export const INFO_MESSAGE_MIN = 5;
export const INFO_MESSAGE_MAX = 1000;

export function validateRequestInfo(items: readonly InfoRequestItem[], message: string): 'items' | 'message' | null {
  if (items.length === 0) return 'items';
  if (message.trim().length < INFO_MESSAGE_MIN) return 'message';
  return null;
}

/** The request-info body, items in the option order and `requiredSteps` de-duplicated and sorted. */
export function requestInfoBody(
  items: readonly InfoRequestItem[],
  message: string,
): { items: InfoRequestItem[]; message: string; requiredSteps: number[] } {
  const chosen = INFO_REQUEST_OPTIONS.filter((o) => items.includes(o.item));
  return {
    items: chosen.map((o) => o.item),
    message: message.trim(),
    requiredSteps: [...new Set(chosen.map((o) => o.step))].sort((a, b) => a - b),
  };
}

export function infoItemLabel(item: string): string {
  return INFO_REQUEST_OPTIONS.find((o) => o.item === item)?.label ?? item;
}

// ═══ Review: reject reason / notes bounds ═══════════════════════════════════

/** docs/openapi.yaml: reject `reason` and review `reason` 5..500, approve `note` ≤ 500, note ≤ 1000. */
export const REASON_MIN = 5;
export const REASON_MAX = 500;
export const APPROVE_NOTE_MAX = 500;
export const REVIEW_NOTE_MAX = 1000;

export function validateReason(text: string): string | null {
  const n = text.trim().length;
  if (n < REASON_MIN) return S.REASON_TOO_SHORT(REASON_MIN);
  if (n > REASON_MAX) return S.REASON_TOO_LONG(REASON_MAX);
  return null;
}

export const REJECT_REASONS: ReadonlyArray<{ code: RejectReasonCode; label: string }> = [
  { code: 'DOCUMENTS_INVALID', label: S.REASON_DOCUMENTS_INVALID },
  { code: 'LAND_NOT_VERIFIED', label: S.REASON_LAND_NOT_VERIFIED },
  { code: 'DUPLICATE_APPLICANT', label: S.REASON_DUPLICATE_APPLICANT },
  { code: 'OUTSIDE_SERVICE_AREA', label: S.REASON_OUTSIDE_SERVICE_AREA },
  { code: 'OTHER', label: S.REASON_OTHER },
];

// ═══ Review: history (BR-218) ═══════════════════════════════════════════════

export interface HistoryVm {
  at: string;
  label: string;
  tone: 'ok' | 'bad' | 'neutral';
  note: string | null;
}

/** Newest first. Transitions read "From → To", notes read "Note"; an info request lists its items. */
export function toHistory(items: readonly ApplicationReviewHistoryItem[] | null | undefined): HistoryVm[] {
  return [...(items ?? [])]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((h) => {
      const isNote = h.eventType === 'NOTE';
      const label = isNote
        ? S.HISTORY_NOTE
        : h.fromStatus
          ? S.HISTORY_TRANSITION(statusLabel(h.fromStatus), statusLabel(h.toStatus))
          : S.HISTORY_ENTERED(statusLabel(h.toStatus));
      const tone: HistoryVm['tone'] = isNote ? 'neutral' : h.toStatus === 'APPROVED' ? 'ok' : h.toStatus === 'REJECTED' ? 'bad' : 'neutral';
      const requested = (h.requestedItems ?? []).map(infoItemLabel).join(', ');
      const note = h.note?.trim() || requested || null;
      return { at: h.createdAt, label, tone, note };
    });
}

// ═══ Review: the whole screen ═══════════════════════════════════════════════

export interface GateVm {
  met: boolean;
}

export interface ApplicationReviewVm {
  id: string;
  applicationCode: string;
  fullName: string;
  phone: string;
  address: string;
  zone: string;
  farmName: string;
  farmingMethod: string;
  waterSource: string;
  crops: string;
  submittedAt: string | null;
  decidedAt: string | null;
  status: string;
  /** Location labels, or the dash. */
  farmLocation: string;
  /** The farmer's own stated total (step 2), never derived from the parcels. */
  landArea: string;
  /** The sum of the surveyed FMB areas, shown beside the stated total, never substituted for it. */
  markedArea: string;
  locations: ReviewLocationVm[];
  fmbState: ReviewState;
  documents: ReviewDocRowVm[];
  history: HistoryVm[];
  notes: string[];
  /** An open info request waiting on the applicant. */
  infoRequest: { requestedAt: string; items: string; message: string } | null;
  rejectionText: string;
  gates: { farmVerification: GateVm; approval: GateVm };
  approveBlocked: string | null;
  advanceBlocked: string | null;
}

export function toApplicationReview(dto: FarmerApplicationReviewDetail, zoneNames: ReadonlyMap<string, string>): ApplicationReviewVm {
  const p = dto.step1Personal ?? {};
  const f = dto.step2FarmDetails ?? {};
  const locations = toLocations(dto.locations);
  const zoneId = dto.zoneId ?? null;
  const address = [p.addressLine1, p.village, p.taluk, p.district, p.pincode].filter((x): x is string => !!x && x.trim() !== '').join(', ');
  const info = dto.infoRequestDetail;
  const rejectLabel = REJECT_REASONS.find((r) => r.code === dto.rejectionReasonCode)?.label;
  const history = toHistory(dto.reviewHistory);
  return {
    id: dto.id,
    applicationCode: orDash(dto.applicationCode) === L.DASH ? dto.id : (dto.applicationCode as string),
    fullName: orDash(dto.fullName ?? p.fullName),
    phone: orDash(dto.mobile),
    address: address || S.DASH,
    zone: zoneId === null ? S.DASH : (zoneNames.get(zoneId) ?? S.DASH),
    farmName: orDash(f.farmName),
    farmingMethod: farmingTypeLabel(f.typeOfFarming),
    waterSource: orDash(f.waterSource),
    crops: (f.primaryCrops ?? []).filter((c) => c.trim() !== '').join(', ') || S.DASH,
    submittedAt: dto.submittedAt ?? null,
    decidedAt: dto.decidedAt ?? null,
    status: dto.status,
    farmLocation: locations.length === 0 ? S.FMB_NO_LOCATIONS : locations.map((l) => l.label).join(', '),
    landArea: acresLabel(f.totalAreaAcres),
    markedArea: acresLabel(sumAcres(dto.locations)),
    locations,
    fmbState: fmbOverallState(locations),
    documents: toDocRows(dto.documents),
    history,
    notes: (dto.reviewHistory ?? [])
      .filter((h) => h.eventType === 'NOTE' && !!h.note?.trim())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((h) => (h.note as string).trim()),
    infoRequest:
      info && info.open
        ? { requestedAt: info.requestedAt, items: info.items.map(infoItemLabel).join(', ') || S.DASH, message: orDash(info.message) }
        : null,
    rejectionText: [rejectLabel, dto.rejectionReason?.trim()].filter(Boolean).join(' · ') || S.DASH,
    gates: {
      farmVerification: { met: dto.reviewGates?.farmVerification?.met === true },
      approval: { met: dto.reviewGates?.approval?.met === true },
    },
    approveBlocked: approveBlockedReason(dto.status, dto.reviewGates?.approval),
    advanceBlocked: advanceBlockedReason(dto.status, dto.reviewGates?.farmVerification),
  };
}

// ═══ Errors ═════════════════════════════════════════════════════════════════

/**
 * The review screen's wording for a refused call (mobile applicationErrorKey plus the BR-214 gate
 * codes the spec documents); anything else is the shared problem-code wording.
 */
export function applicationErrorMessage(err: unknown): string {
  const e = err as { problem?: { code?: unknown; meta?: Record<string, unknown> } } | null;
  const code = e?.problem?.code;
  const meta = e?.problem?.meta;
  const missing = meta?.['missingSteps'];
  if (code === 'VALIDATION_FAILED' && Array.isArray(missing) && missing.includes(3)) return S.ERR_NO_LOCATIONS;
  if (code === 'CONFLICT' && meta?.['rule'] === 'BR-135') return S.ERR_ADMIN_APPLICANT;
  if (code === 'APPLICATION_DOCUMENTS_NOT_VERIFIED') return S.ERR_DOCS_NOT_VERIFIED;
  if (code === 'APPLICATION_FMB_NOT_VERIFIED') return S.ERR_FMB_NOT_VERIFIED;
  if (code === 'INVALID_STATE_TRANSITION') return S.ERR_INVALID_STATE;
  if (code === 'ZONE_NOT_FOUND' || code === 'ZONE_NOT_RESOLVED') return S.ERR_ZONE;
  return errorMessage(err);
}

export function isNotFound(err: unknown): boolean {
  return (err as { problem?: { code?: unknown } } | null)?.problem?.code === 'NOT_FOUND';
}
