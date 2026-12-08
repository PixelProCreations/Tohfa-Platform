import { api, ApiError } from '../../../shell/api/client';

/**
 * The farmer's own profile documents (BR-54):
 *   GET /farmers/me/documents -> getMyDocuments
 * x-permission: farmer.documents.view_own (docs/rbac.json).
 *
 * Types follow docs/openapi.yaml `FarmerProfileDocumentsResponse` /
 * `FarmerDocumentItem`. `readUrl` is a 15-minute signed bearer link (BR-54c):
 * never log, display or cache it -- the Profile -> Documents Preview re-reads
 * this list on every tap to get a URL that has not expired.
 */

export type FarmerDocumentUploadStatus = 'VERIFIED' | 'UPLOADED' | 'PENDING' | 'ACTION_NEEDED';

export interface FarmerDocumentItem {
  /** ID_PROOF, LAND_PATTA, CERTIFICATE, SOIL_CARD, or a further application upload's own docType. */
  docType: string;
  /** Server-side title (English). The standard slots are labelled from the farmer catalogue instead. */
  displayName: string;
  uploadStatus: FarmerDocumentUploadStatus;
  /** Short-lived signed read URL, or null when there is no file. */
  readUrl: string | null;
  fileName?: string | null;
  docSubType?: string | null;
  /** BR-54b: last four Aadhaar digits only (ID_PROOF slot). */
  documentNumberLast4?: string | null;
  uploadedAt?: string | null;
  verifiedAt?: string | null;
}

export interface FarmerProfileDocumentsResponse {
  documents: FarmerDocumentItem[];
}

/**
 * Every own profile document, in server order. Throws ApiError (404 = no farmer
 * profile, BR-54d) or NetworkError. A 200 whose body is not a document list is
 * reported as an ApiError, the same way getMyCertifications does, so the screen
 * shows its error state with Retry rather than an empty list.
 */
export async function getMyDocuments(signal?: AbortSignal): Promise<FarmerDocumentItem[]> {
  const res = await api.get<Partial<FarmerProfileDocumentsResponse> | null>('/farmers/me/documents', signal);
  if (res === null || typeof res !== 'object' || !Array.isArray(res.documents)) {
    throw new ApiError({
      type: 'about:blank',
      title: 'Unexpected response from GET /farmers/me/documents',
      status: 200,
      code: 'INTERNAL',
    });
  }
  return res.documents;
}
