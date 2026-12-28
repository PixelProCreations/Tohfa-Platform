/**
 * BR-299 on the client: the photo and document uploads of a staff record (the "No application
 * access" path of the Create account form) and the stored files on Staff Detail. Ported verbatim
 * from the Super Admin mobile staffUploads.ts (origin/Dev
 * apps/mobile/src/roles/admin/screens/warehouse/staff-attendance/).
 *
 *   pick -> check type / size -> POST /v1/uploads/sign (STAFF_PHOTO or STAFF_DOCUMENT) -> PUT the
 *   file to the signed target -> keep the upload id
 *
 * Dependency-injected, so plain Node tests cover it: on the web `pick` hands over the File the
 * hidden file input produced, `readBytes` reads it, and `upload` signs and PUTs it (the browser
 * pattern of features/community). One slot per row: the photo, and one per document type (the bank
 * card's proof row IS the BANK_PROOF document, the ID card's upload row IS the ID_PROOF document).
 * Only a slot whose upload finished carries an id, so nothing unfinished is ever sent.
 */
import { STAFF_DOCUMENT_TYPES, type StaffDocumentInput, type StaffDocumentType, type StaffSignUploadRequest } from './workforce-staff.api';
import type { StaffStringKey } from './workforce-staff.strings';

// ─── Slots ───────────────────────────────────────────────────────────────────

export type StaffUploadSlot = 'photo' | StaffDocumentType;
export type StaffPickKind = 'photo' | 'document';

export const STAFF_UPLOAD_SLOTS: readonly StaffUploadSlot[] = ['photo', ...STAFF_DOCUMENT_TYPES];

/** POST /uploads/sign `sizeBytes` maximum (25 MiB): an API validation limit, not a business threshold. */
export const STAFF_UPLOAD_MAX_BYTES = 26_214_400;

/** The browser file input `accept` lists (what normaliseStaffUploadType accepts). */
export const STAFF_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp';
export const STAFF_DOCUMENT_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

export function staffUploadPurpose(slot: StaffUploadSlot): StaffSignUploadRequest['purpose'] {
  return slot === 'photo' ? 'STAFF_PHOTO' : 'STAFF_DOCUMENT';
}

export function staffPickKind(slot: StaffUploadSlot): StaffPickKind {
  return slot === 'photo' ? 'photo' : 'document';
}

/** The Documents card rows, in the design's order, each mapped onto the server's document type. */
export const STAFF_DOCUMENT_ROWS: readonly {
  docType: StaffDocumentType;
  title: StaffStringKey;
  sub: StaffStringKey;
  managedIn: 'idProof' | 'bank' | null;
}[] = [
  { docType: 'ID_PROOF', title: 'staffAccess.create.doc.idProof', sub: 'staffAccess.create.doc.idProofSub', managedIn: 'idProof' },
  { docType: 'ADDRESS_PROOF', title: 'staffAccess.create.doc.addressProof', sub: 'staffAccess.create.doc.policyOptional', managedIn: null },
  { docType: 'BANK_PROOF', title: 'staffAccess.create.doc.bankProof', sub: 'staffAccess.create.doc.bankProofSub', managedIn: 'bank' },
  { docType: 'APPOINTMENT_LETTER', title: 'staffAccess.create.doc.appointment', sub: 'staffAccess.create.doc.policyOptional', managedIn: null },
  { docType: 'EMPLOYMENT_AGREEMENT', title: 'staffAccess.create.doc.agreement', sub: 'staffAccess.create.doc.agreementSub', managedIn: null },
  { docType: 'EDUCATION', title: 'staffAccess.create.doc.education', sub: 'staffAccess.create.doc.policyOptional', managedIn: null },
  { docType: 'EXPERIENCE', title: 'staffAccess.create.doc.experience', sub: 'staffAccess.create.doc.policyOptional', managedIn: null },
  { docType: 'OTHER', title: 'staffAccess.create.doc.other', sub: 'staffAccess.create.doc.policyOptional', managedIn: null },
];

/** Display label of a stored document's type (Staff Detail). */
export function staffDocumentTitle(docType: StaffDocumentType): StaffStringKey {
  return STAFF_DOCUMENT_ROWS.find((r) => r.docType === docType)?.title ?? 'staffAccess.create.doc.other';
}

// ─── Content types ───────────────────────────────────────────────────────────

/** The types POST /uploads/sign accepts for these purposes. */
export type StaffUploadContentType = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

const TYPE_ALIASES: Readonly<Record<string, StaffUploadContentType>> = {
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/png': 'image/png',
  'image/webp': 'image/webp',
  'application/pdf': 'application/pdf',
};

const EXTENSION_TYPES: Readonly<Record<string, StaffUploadContentType>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

const DEFAULT_EXTENSION: Readonly<Record<StaffUploadContentType, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/** MIME types that say nothing, so the extension decides. */
const GENERIC_TYPES: ReadonlySet<string> = new Set(['application/octet-stream', 'binary/octet-stream']);

/**
 * The picked file's MIME type (or, when there is none or only a generic one, its extension) mapped
 * onto what the slot accepts: images for the photo, images or PDF for a document. Null for anything
 * the server would refuse (HEIC is refused, not relabelled).
 */
export function normaliseStaffUploadType(slot: StaffUploadSlot, type: string | null | undefined, fileName: string | null | undefined): StaffUploadContentType | null {
  const lowered = type ? type.toLowerCase() : '';
  const fromType = lowered !== '' && !GENERIC_TYPES.has(lowered) ? (TYPE_ALIASES[lowered] ?? null) : undefined;
  const ext = (fileName ?? '').split('.').pop()?.toLowerCase() ?? '';
  const resolved = fromType === undefined ? (EXTENSION_TYPES[ext] ?? null) : fromType;
  if (resolved === null) return null;
  if (slot === 'photo' && resolved === 'application/pdf') return null;
  return resolved;
}

// ─── Slot state ──────────────────────────────────────────────────────────────

/** One row's upload. `token` tells a late result of a replaced or removed upload apart from the current one. */
export type UploadSlotState =
  | { status: 'empty' }
  | { status: 'uploading'; token: number; fileName: string }
  | { status: 'uploaded'; uploadId: string; fileName: string }
  | { status: 'failed'; fileName: string | null; errorKey: StaffStringKey };

export type StaffUploads = Readonly<Record<StaffUploadSlot, UploadSlotState>>;

export function emptyStaffUploads(): StaffUploads {
  const out = {} as Record<StaffUploadSlot, UploadSlotState>;
  for (const slot of STAFF_UPLOAD_SLOTS) out[slot] = { status: 'empty' };
  return out;
}

function withSlot(uploads: StaffUploads, slot: StaffUploadSlot, state: UploadSlotState): StaffUploads {
  return { ...uploads, [slot]: state };
}

function isCurrent(uploads: StaffUploads, slot: StaffUploadSlot, token: number): boolean {
  const state = uploads[slot];
  return state.status === 'uploading' && state.token === token;
}

export function uploadStarted(uploads: StaffUploads, slot: StaffUploadSlot, token: number, fileName: string): StaffUploads {
  return withSlot(uploads, slot, { status: 'uploading', token, fileName });
}

export function uploadSucceeded(uploads: StaffUploads, slot: StaffUploadSlot, token: number, uploadId: string): StaffUploads {
  const state = uploads[slot];
  if (!isCurrent(uploads, slot, token) || state.status !== 'uploading') return uploads;
  return withSlot(uploads, slot, { status: 'uploaded', uploadId, fileName: state.fileName });
}

export function uploadFailed(uploads: StaffUploads, slot: StaffUploadSlot, token: number, errorKey: StaffStringKey): StaffUploads {
  const state = uploads[slot];
  if (!isCurrent(uploads, slot, token) || state.status !== 'uploading') return uploads;
  return withSlot(uploads, slot, { status: 'failed', fileName: state.fileName, errorKey });
}

/** A pick that ended before any upload started (cancelled is not a failure and changes nothing). */
export function uploadRefused(uploads: StaffUploads, slot: StaffUploadSlot, errorKey: StaffStringKey): StaffUploads {
  return withSlot(uploads, slot, { status: 'failed', fileName: null, errorKey });
}

export function uploadRemoved(uploads: StaffUploads, slot: StaffUploadSlot): StaffUploads {
  return withSlot(uploads, slot, { status: 'empty' });
}

export function isAnyUploading(uploads: StaffUploads): boolean {
  return STAFF_UPLOAD_SLOTS.some((slot) => uploads[slot].status === 'uploading');
}

// ─── Create body ─────────────────────────────────────────────────────────────

export interface StaffUploadsPayload {
  photoUploadId?: string;
  documents?: StaffDocumentInput[];
}

/** The BR-299 part of the create body: finished uploads only, documents in type order, each type once. */
export function buildStaffUploadsPayload(uploads: StaffUploads): StaffUploadsPayload {
  const out: StaffUploadsPayload = {};
  const photo = uploads.photo;
  if (photo.status === 'uploaded') out.photoUploadId = photo.uploadId;
  const documents: StaffDocumentInput[] = [];
  for (const docType of STAFF_DOCUMENT_TYPES) {
    const state = uploads[docType];
    if (state.status === 'uploaded') documents.push({ docType, uploadId: state.uploadId });
  }
  if (documents.length > 0) out.documents = documents;
  return out;
}

// ─── Server errors ───────────────────────────────────────────────────────────

const DOCUMENT_PATH = /^documents\.(\d+)\.(uploadId|docType)$/;

/** The slot an error path of POST /admin/warehouse-staff points at (documents.<i> through the list that was SENT). */
export function staffUploadSlotOfApiPath(path: string, sent: readonly StaffDocumentInput[] | undefined): StaffUploadSlot | null {
  const clean = path.replace(/^body\./, '');
  if (clean === 'photoUploadId') return 'photo';
  const match = DOCUMENT_PATH.exec(clean);
  if (match === null) return null;
  return sent?.[Number(match[1])]?.docType ?? null;
}

export type StaffUploadErrors = Partial<Record<StaffUploadSlot, StaffStringKey>>;

/** 422 VALIDATION_FAILED: the upload cannot be used; 409 CONFLICT: it is attached to another record. */
export function staffUploadServerErrors(code: string, errors: Record<string, string[]> | undefined, sent: readonly StaffDocumentInput[] | undefined): StaffUploadErrors {
  const key: StaffStringKey | null =
    code === 'VALIDATION_FAILED' ? 'staffAccountCreate.upload.error.invalid' : code === 'CONFLICT' ? 'staffAccountCreate.upload.error.inUse' : null;
  if (key === null || errors === undefined) return {};
  const out: StaffUploadErrors = {};
  for (const path of Object.keys(errors)) {
    const slot = staffUploadSlotOfApiPath(path, sent);
    if (slot !== null) out[slot] = key;
  }
  return out;
}

/** Each refused upload is dropped (failed, no id) so it is not sent again; the admin picks a new file. */
export function withServerUploadErrors(uploads: StaffUploads, slotErrors: StaffUploadErrors): StaffUploads {
  let out = uploads;
  for (const slot of STAFF_UPLOAD_SLOTS) {
    const errorKey = slotErrors[slot];
    if (errorKey === undefined) continue;
    const state = out[slot];
    const fileName = state.status === 'empty' ? null : state.fileName;
    out = withSlot(out, slot, { status: 'failed', fileName, errorKey });
  }
  return out;
}

// ─── Pick and upload ─────────────────────────────────────────────────────────

export interface PickedStaffFile {
  uri: string;
  type: string | null | undefined;
  name: string | null | undefined;
  size: number | null | undefined;
}

export type StaffFilePick =
  | { kind: 'picked'; file: PickedStaffFile }
  | { kind: 'cancelled' }
  | { kind: 'permissionDenied' }
  | { kind: 'failed'; error: unknown };

export interface StaffUploadDeps {
  pick(kind: StaffPickKind): Promise<StaffFilePick>;
  readBytes(uri: string): Promise<Uint8Array>;
  /** Signs (POST /uploads/sign), uploads the bytes, resolves with the `uploads` row id. */
  upload(input: {
    purpose: ReturnType<typeof staffUploadPurpose>;
    contentType: StaffUploadContentType;
    sizeBytes: number;
    fileName: string;
    data: Uint8Array;
  }): Promise<string>;
}

export type StaffUploadOutcome =
  | { kind: 'uploaded'; uploadId: string; fileName: string }
  | { kind: 'cancelled' }
  | { kind: 'permissionDenied' }
  | { kind: 'unsupportedType' }
  | { kind: 'tooLarge' }
  | { kind: 'empty' }
  | { kind: 'failed'; stage: 'pick' | 'upload'; error: unknown };

/**
 * Picks one file for the slot and uploads it. Never resolves 'uploaded' unless the upload finished.
 * `onUploadStart` runs once a usable file was picked, just before it is read and sent.
 */
export async function pickAndUploadStaffFile(slot: StaffUploadSlot, deps: StaffUploadDeps, onUploadStart?: (fileName: string) => void): Promise<StaffUploadOutcome> {
  let picked: StaffFilePick;
  try {
    picked = await deps.pick(staffPickKind(slot));
  } catch (error) {
    return { kind: 'failed', stage: 'pick', error };
  }
  if (picked.kind === 'cancelled') return { kind: 'cancelled' };
  if (picked.kind === 'permissionDenied') return { kind: 'permissionDenied' };
  if (picked.kind === 'failed') return { kind: 'failed', stage: 'pick', error: picked.error };

  const contentType = normaliseStaffUploadType(slot, picked.file.type, picked.file.name);
  if (contentType === null) return { kind: 'unsupportedType' };
  if (typeof picked.file.size === 'number' && picked.file.size > STAFF_UPLOAD_MAX_BYTES) return { kind: 'tooLarge' };

  const fileName = picked.file.name || `${slot.toLowerCase()}.${DEFAULT_EXTENSION[contentType]}`;
  onUploadStart?.(fileName);
  try {
    const data = await deps.readBytes(picked.file.uri);
    if (data.length === 0) return { kind: 'empty' };
    if (data.length > STAFF_UPLOAD_MAX_BYTES) return { kind: 'tooLarge' };
    const uploadId = await deps.upload({ purpose: staffUploadPurpose(slot), contentType, sizeBytes: data.length, fileName, data });
    return { kind: 'uploaded', uploadId, fileName };
  } catch (error) {
    return { kind: 'failed', stage: 'upload', error };
  }
}

/** The message for an outcome the admin must be told about; null for success and a cancelled pick. */
export function staffUploadErrorKey(outcome: StaffUploadOutcome): StaffStringKey | null {
  switch (outcome.kind) {
    case 'uploaded':
    case 'cancelled':
      return null;
    case 'permissionDenied':
      return 'staffAccountCreate.upload.error.permission';
    case 'unsupportedType':
      return 'staffAccountCreate.upload.error.type';
    case 'tooLarge':
      return 'staffAccountCreate.upload.error.tooLarge';
    case 'empty':
      return 'staffAccountCreate.upload.error.empty';
    case 'failed':
      return outcome.stage === 'pick' ? 'staffAccountCreate.upload.error.pick' : 'staffAccountCreate.upload.error.failed';
  }
}

// ─── Staff Detail ────────────────────────────────────────────────────────────

/** A signed read URL worth loading: a real http(s) URL only (null, '' or a bare key fall back to the avatar). */
export function staffFileUri(url: string | null | undefined): string | null {
  return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null;
}

export interface StaffDocumentRow {
  id: string;
  titleKey: StaffStringKey;
  /** null when the server gave no loadable URL: the row is listed but cannot be opened. */
  fileUrl: string | null;
}

/** The stored documents of GET /admin/warehouse-staff/{id}, in the server's order (oldest first). */
export function staffDocumentRows(documents: readonly { id: string; docType: StaffDocumentType; fileUrl: string }[] | undefined): StaffDocumentRow[] {
  return (documents ?? []).map((d) => ({ id: d.id, titleKey: staffDocumentTitle(d.docType), fileUrl: staffFileUri(d.fileUrl) }));
}

/**
 * One Open click's URL and type. The detail read is the only thing that mints a document's read URL
 * and it lives 15 minutes, so a click re-reads the detail instead of reusing the URL loaded with the
 * view. Null when the document is gone or has no loadable URL; a failed re-read rejects.
 */
export async function freshStaffDocumentUrl(
  reread: (signal?: AbortSignal) => Promise<{ documents: readonly { id: string; fileUrl: string; mimeType: string }[] }>,
  documentId: string,
  signal?: AbortSignal,
): Promise<{ url: string; contentType: string } | null> {
  const detail = await reread(signal);
  const doc = detail.documents.find((d) => d.id === documentId);
  const url = staffFileUri(doc?.fileUrl);
  return doc === undefined || url === null ? null : { url, contentType: doc.mimeType };
}
