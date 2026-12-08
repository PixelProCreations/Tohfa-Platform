import type { TranslationKey } from '../../../../../i18n/farmer';
import type { FarmerDocumentItem, FarmerDocumentUploadStatus } from '../../../api/farmerDocuments';

/**
 * Profile -> Documents: GET /farmers/me/documents mapped to the modal's rows.
 * React-free so the plain-Node vitest covers it (tests/profile_documents.test.ts).
 *
 * A row never holds the signed `readUrl` (BR-54c): it expires after 15 minutes,
 * and the modal may stay open longer than that. Each Preview tap re-reads the
 * list (freshDocumentReadUrl) and takes the URL of the same row from it.
 */

export interface ProfileDocumentRow {
  /** Unique within one response and stable across re-reads: `docType#occurrence`. */
  key: string;
  docType: string;
  /** Catalogue key for the four standard slots; null for any other upload. */
  labelKey: TranslationKey | null;
  /** The server's title, shown only when there is no catalogue key. */
  fallbackTitle: string;
  status: FarmerDocumentUploadStatus;
  statusKey: TranslationKey;
  /** Material Symbols name for the row's leading icon. */
  icon: string;
  /** Needs-action variant (alert card). */
  alert: boolean;
  /** Whether the row has a file, and so a Preview button. */
  hasFile: boolean;
  /** BR-54b: masked identifier, exactly four digits, or null. */
  documentNumberLast4: string | null;
}

const SLOT_LABEL_KEY: Readonly<Record<string, TranslationKey>> = {
  ID_PROOF: 'farmer.profile.documents.aadhaar',
  LAND_PATTA: 'farmer.profile.documents.patta',
  CERTIFICATE: 'farmer.profile.documents.pgsCert',
  SOIL_CARD: 'farmer.profile.documents.soilCard',
};

const SLOT_ICON: Readonly<Record<string, string>> = {
  ID_PROOF: 'badge',
  LAND_PATTA: 'description',
  CERTIFICATE: 'military_tech',
  SOIL_CARD: 'water_drop',
};
const DEFAULT_ICON = 'description';

const STATUS_KEY: Readonly<Record<FarmerDocumentUploadStatus, TranslationKey>> = {
  VERIFIED: 'farmer.profile.documents.status.VERIFIED',
  UPLOADED: 'farmer.profile.documents.status.UPLOADED',
  PENDING: 'farmer.profile.documents.status.PENDING',
  ACTION_NEEDED: 'farmer.profile.documents.status.ACTION_NEEDED',
};

function signedUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** A status this build does not know never reads as VERIFIED (BR-54f): it falls back on whether a file exists. */
function knownStatus(status: unknown, hasFile: boolean): FarmerDocumentUploadStatus {
  if (typeof status === 'string' && Object.prototype.hasOwnProperty.call(STATUS_KEY, status)) {
    return status as FarmerDocumentUploadStatus;
  }
  return hasFile ? 'UPLOADED' : 'PENDING';
}

/**
 * docType repeats for further application uploads of the same type, and the
 * response has no id, so a row is keyed by its docType and its position among
 * documents of that docType. The server lists them in a fixed order (standard
 * slots, then uploads in application order), so the key finds the same
 * document again in a re-read list.
 */
function documentKeys(items: readonly FarmerDocumentItem[]): string[] {
  const seen = new Map<string, number>();
  return items.map((d) => {
    const n = seen.get(d.docType) ?? 0;
    seen.set(d.docType, n + 1);
    return `${d.docType}#${n}`;
  });
}

export function toProfileDocumentRows(items: readonly FarmerDocumentItem[]): ProfileDocumentRow[] {
  const keys = documentKeys(items);
  return items.map((d, i) => {
    const hasFile = signedUrl(d.readUrl) !== null;
    const status = knownStatus(d.uploadStatus, hasFile);
    const last4 = d.documentNumberLast4;
    return {
      key: keys[i] ?? `${d.docType}#${i}`,
      docType: d.docType,
      labelKey: SLOT_LABEL_KEY[d.docType] ?? null,
      fallbackTitle: d.displayName,
      status,
      statusKey: STATUS_KEY[status],
      icon: SLOT_ICON[d.docType] ?? DEFAULT_ICON,
      alert: status === 'ACTION_NEEDED',
      hasFile,
      documentNumberLast4: typeof last4 === 'string' && /^[0-9]{4}$/.test(last4) ? last4 : null,
    };
  });
}

/** The current signed URL of the row with `key` in a (fresh) list, or null when it has no file or is gone. */
export function readUrlForDocument(items: readonly FarmerDocumentItem[], key: string): string | null {
  const index = documentKeys(items).indexOf(key);
  if (index < 0) return null;
  return signedUrl(items[index]?.readUrl);
}

/**
 * The Preview source's `getUrl`: re-reads the list on every call (the URLs it
 * carries expire) and returns that row's URL. Errors propagate so the shared
 * Preview hook shows its failure dialog; null means "no document".
 */
export function freshDocumentReadUrl(
  key: string,
  fetchList: (signal?: AbortSignal) => Promise<FarmerDocumentItem[]>,
): (signal?: AbortSignal) => Promise<string | null> {
  return async (signal) => readUrlForDocument(await fetchList(signal), key);
}
