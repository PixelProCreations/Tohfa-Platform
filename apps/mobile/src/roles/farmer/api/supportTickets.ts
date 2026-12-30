/**
 * Typed API client and upload helpers for a farmer's own Help & Support tickets (BR-60, BR-36).
 *
 * Route is `/farmers/me/support-tickets`, so the caller is identified by the token and no
 * farmer id travels in the request. Field names match docs/openapi.yaml verbatim.
 *
 * x-permission: farmer.support_ticket.manage_own
 */
import { api } from '../../../shell/api/client';
import { signUpload, uploadToSignedTarget } from '../../../shell/uploads/signedUpload';

/** Seeded `support_ticket_categories` codes (0039 + 0281). */
export type SupportTicketCategoryCode =
  | 'LISTINGS'
  | 'PAYMENTS'
  | 'CROPS_HARVESTING'
  | 'INVENTORY_STOCK'
  | 'ACCOUNT'
  | 'OTHER'
  | 'APP_PROBLEM';

export type SupportTicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type SupportTicketPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export type FarmerTicketPriority = 'NORMAL' | 'HIGH' | 'URGENT';

export const SUPPORT_TICKET_SUBJECT_MAX = 250;
export const SUPPORT_TICKET_DESCRIPTION_MAX = 2000;
export const SUPPORT_FORM_TEXT_MAX = 500;
export const SUPPORT_MAX_ATTACHMENTS = 5;
export const SUPPORT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const SUPPORT_HELPLINE_FALLBACK = '1800 425 1661';

export const SUPPORT_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export interface SupportTicketCategory {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
}

export interface SupportTicketAttachment {
  id: string;
  uploadId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  fileUrl: string;
  createdAt: string;
}

export interface SupportTicketAttachmentInput {
  uploadId: string;
  fileName?: string | undefined;
}

export interface FarmerSupportTicketCounts {
  all: number;
  open: number;
  inProgress: number;
  resolved: number;
  closed: number;
}

export interface FarmerSupportTicketSummary {
  id: string;
  ticketNumber: string;
  farmerId?: string | undefined;
  categoryCode: string;
  subject: string;
  description: string;
  attachmentUrl: string | null;
  attachments: SupportTicketAttachment[];
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  messageCount: number;
  resolvedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FarmerSupportTicketMessage {
  id: string;
  ticketId: string;
  senderRole: 'FARMER' | 'SUPPORT';
  message: string;
  attachmentUrl: string | null;
  attachments: SupportTicketAttachment[];
  createdAt: string;
}

export interface FarmerSupportTicketDetail {
  ticket: FarmerSupportTicketSummary;
  messages: FarmerSupportTicketMessage[];
}

export interface ListMySupportTicketsParams {
  page?: number | undefined;
  limit?: number | undefined;
  status?: SupportTicketStatus | undefined;
  categoryCode?: string | undefined;
  search?: string | undefined;
}

export interface ListMySupportTicketsResult {
  items: FarmerSupportTicketSummary[];
  total: number;
  page: number;
  limit: number;
  counts: FarmerSupportTicketCounts;
}

export interface CreateSupportTicketInput {
  categoryCode: string;
  /** 1 to 250 characters. */
  subject: string;
  /** 1 to 2000 characters. */
  description: string;
  priority?: FarmerTicketPriority | undefined;
  attachments?: SupportTicketAttachmentInput[] | undefined;
}

export interface SendSupportTicketMessageInput {
  message: string;
  attachments?: SupportTicketAttachmentInput[] | undefined;
}

export interface UploadedSupportAttachment {
  uploadId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  fileUrl: string;
}

export function isAllowedAttachmentMime(mime: string | null | undefined): boolean {
  if (!mime) return false;
  return (SUPPORT_ALLOWED_MIME_TYPES as readonly string[]).includes(mime.toLowerCase());
}

export function normalizeAttachmentMime(mime: string | null | undefined, fileName?: string | null): string {
  const lower = (mime ?? '').toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  if (isAllowedAttachmentMime(lower)) {
    return lower;
  }
  const name = (fileName ?? '').toLowerCase();
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export async function listSupportTicketCategories(signal?: AbortSignal): Promise<SupportTicketCategory[]> {
  const res = await api.get<{ items: SupportTicketCategory[] }>('/farmers/me/support-tickets/categories', signal);
  return res.items;
}

export async function listMySupportTickets(
  params: ListMySupportTicketsParams = {},
  signal?: AbortSignal,
): Promise<ListMySupportTicketsResult> {
  const qs = new URLSearchParams();
  if (params.page !== undefined) qs.set('page', String(params.page));
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.status !== undefined) qs.set('status', params.status);
  if (params.categoryCode !== undefined && params.categoryCode !== '') qs.set('categoryCode', params.categoryCode);
  if (params.search !== undefined && params.search.trim() !== '') qs.set('search', params.search.trim());
  const query = qs.toString();
  return api.get<ListMySupportTicketsResult>(
    `/farmers/me/support-tickets${query ? `?${query}` : ''}`,
    signal,
  );
}

export async function getMySupportTicket(id: string, signal?: AbortSignal): Promise<FarmerSupportTicketDetail> {
  return api.get<FarmerSupportTicketDetail>(`/farmers/me/support-tickets/${encodeURIComponent(id)}`, signal);
}

export async function createSupportTicket(input: CreateSupportTicketInput): Promise<FarmerSupportTicketDetail> {
  return api.post<FarmerSupportTicketDetail>('/farmers/me/support-tickets', input);
}

export async function addMySupportTicketMessage(
  ticketId: string,
  input: SendSupportTicketMessageInput,
): Promise<FarmerSupportTicketMessage> {
  return api.post<FarmerSupportTicketMessage>(
    `/farmers/me/support-tickets/${encodeURIComponent(ticketId)}/messages`,
    input,
  );
}

export async function closeMySupportTicket(ticketId: string): Promise<FarmerSupportTicketDetail> {
  return api.patch<FarmerSupportTicketDetail>(
    `/farmers/me/support-tickets/${encodeURIComponent(ticketId)}/close`,
    {},
  );
}

export async function fetchSupportHelpline(locale: 'en' | 'ta', signal?: AbortSignal): Promise<string> {
  try {
    const res = await api.get<{ contact?: { phone?: string | null } }>(`/help/articles?locale=${locale}`, signal);
    const phone = res.contact?.phone;
    return typeof phone === 'string' && phone.trim() !== '' ? phone.trim() : SUPPORT_HELPLINE_FALLBACK;
  } catch {
    return SUPPORT_HELPLINE_FALLBACK;
  }
}

/** File size on disk without reading the file; null when it cannot be determined (no native module, bad uri). */
async function statFileSize(uri: string): Promise<number | null> {
  try {
    // Lazy: a JS bundle newer than the installed binary must not crash on import.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const BlobUtil = (require('react-native-blob-util') as {
      default: { fs: { stat: (path: string) => Promise<{ size: number | string }> } };
    }).default;
    const stat = await BlobUtil.fs.stat(uri.replace(/^file:\/\//, ''));
    const size = Number(stat.size);
    return Number.isFinite(size) && size > 0 ? size : null;
  } catch {
    return null;
  }
}

export async function uploadSupportAttachment(
  input: {
    uri: string;
    fileName: string;
    contentType: string;
    sizeBytes?: number | null | undefined;
  },
  onProgress?: (pct: number) => void,
): Promise<UploadedSupportAttachment> {
  const mime = normalizeAttachmentMime(input.contentType, input.fileName);
  if (!isAllowedAttachmentMime(mime)) {
    throw new Error('UNSUPPORTED_FILE_TYPE');
  }
  // Size gate BEFORE the file is read: picker metadata first, then a file stat. A 200 MB video renamed
  // .pdf must be refused without ever being pulled into memory.
  const declared = input.sizeBytes ?? 0;
  const knownSize = declared > 0 ? declared : await statFileSize(input.uri);
  if (knownSize !== null && knownSize > SUPPORT_MAX_FILE_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }
  const resp = await fetch(input.uri);
  const bytes = new Uint8Array(await resp.arrayBuffer());
  // Last line of defence for the case where neither metadata nor stat knew the size.
  const actualSize = bytes.length > 0 ? bytes.length : declared;
  if (actualSize <= 0 || actualSize > SUPPORT_MAX_FILE_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }
  const signed = await signUpload({
    purpose: 'ISSUE_PHOTO',
    contentType: mime,
    sizeBytes: actualSize,
    fileName: input.fileName,
  });
  await uploadToSignedTarget(signed, bytes, mime, {
    onProgress: onProgress ? (pct) => onProgress(pct) : undefined,
  });
  return {
    uploadId: signed.id,
    fileName: input.fileName,
    mimeType: mime,
    sizeBytes: actualSize,
    fileUrl: signed.fileUrl,
  };
}

// ── Display Formatters ───────────────────────────────────────────────────────

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** Formats an ISO timestamp as e.g. `18 Dec 2026, 10:24 AM`. */
export function formatTicketTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[d.getMonth()] ?? 'Jan';
  const year = d.getFullYear();
  let hours = d.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${mon} ${year}, ${String(hours).padStart(2, '0')}:${mins} ${ampm}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function fileTypeLabel(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('pdf')) return 'PDF';
  if (lower.includes('png')) return 'PNG';
  if (lower.includes('webp')) return 'WEBP';
  return 'JPG';
}

export function formatAttachmentMeta(mimeType: string, sizeBytes: number): string {
  return `${fileTypeLabel(mimeType)} • ${formatFileSize(sizeBytes)}`;
}
