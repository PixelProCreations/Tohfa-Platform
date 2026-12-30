import type { DocumentPickerResponse } from '../../../native/documentPicker';

/** Which of the two gated rows a sub-type picker/selection belongs to. Certification has no
 * sub-type picker (out of scope -- see Step4Documents' module docs). */
export type SubTypeRowKind = 'ID_PROOF' | 'FARM_DOC';

export type DocType = 'ID_PROOF' | 'FARM_DOC' | 'CERTIFICATE';

export interface DocState {
  file: DocumentPickerResponse | null;
  fileUrl: string | null; // real CDN URL after upload
  /** The file name saved with a restored upload (`file` is null then). Kept so re-saving the
   * step does not replace the farmer's real file name with a generic 'id_proof.pdf'. */
  savedFileName?: string | undefined;
  uploading: boolean;
  progress: number; // 0-100
  error: string | null;
}

export function makeEmptyDoc(): DocState {
  return { file: null, fileUrl: null, uploading: false, progress: 0, error: null };
}

/**
 * Only a real uploaded URL counts as "uploaded". A draft can carry an empty string, the legacy
 * 'placeholder-not-yet-wired' value, or a stringified `undefined`/`null` from an old serializer;
 * treating any of those as a file is what made step 4 say "Document uploaded · Saved" before the
 * farmer had uploaded anything (only ID proof / farm doc used to be checked against the
 * placeholder; the certificate row accepted any non-empty string).
 */
// The server signs uploads with an absolute URL (uploads.schema.ts: `fileUrl: z.string().url()`).
export function isUploadedFileUrl(fileUrl: string | null | undefined): fileUrl is string {
  return typeof fileUrl === 'string' && /^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(fileUrl.trim());
}

/** The state one row reopens with, from the saved (or in-progress) step-4 data. */
export function restoredDocState(
  data: { documents?: Array<{ docType: string; fileUrl: string; fileName?: string | undefined }> | undefined } | undefined,
  docType: DocType,
): DocState {
  const saved = data?.documents?.find((d) => d.docType === docType);
  if (!saved || !isUploadedFileUrl(saved.fileUrl)) return makeEmptyDoc();
  return {
    file: null,
    fileUrl: saved.fileUrl.trim(),
    savedFileName: saved.fileName,
    uploading: false,
    progress: 100,
    error: null,
  };
}
