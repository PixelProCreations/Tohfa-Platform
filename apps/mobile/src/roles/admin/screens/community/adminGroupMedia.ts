/**
 * Media picker & upload helper for Admin Group Feed posts (`GROUP_POST_MEDIA`).
 * Uses `@react-native-documents/picker` and the shared `shell/uploads/signedUpload`
 * pipeline.
 */
import {
  errorCodes,
  isErrorWithCode,
  keepLocalCopy,
  pick,
  types,
} from '@react-native-documents/picker';
import { uploadSignedFile } from '../../../../shell/uploads/signedUpload';

export type AdminGroupMediaMimeType = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

export interface PickedAdminGroupMedia {
  uri: string;
  name: string;
  contentType: AdminGroupMediaMimeType;
  sizeBytes: number | null;
}

export const ADMIN_GROUP_MEDIA_MAX_BYTES = 10 * 1024 * 1024;

export type PickAdminGroupMediaOutcome =
  | { kind: 'picked'; file: PickedAdminGroupMedia }
  | { kind: 'cancelled' }
  | { kind: 'tooLarge' }
  | { kind: 'failed'; error: unknown };

function mediaContentTypeFor(name: string, type: string | null | undefined): AdminGroupMediaMimeType {
  const lower = name.toLowerCase();
  if (type === 'application/pdf' || lower.endsWith('.pdf')) return 'application/pdf';
  if (type === 'image/png' || lower.endsWith('.png')) return 'image/png';
  if (type === 'image/webp' || lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export function isAdminGroupImageMimeType(mimeType: string): boolean {
  return mimeType.startsWith('image/');
}

function fileNameFromUri(uri: string): string {
  const segments = uri.split('/');
  return decodeURIComponent(segments[segments.length - 1] ?? uri);
}

export async function pickAdminGroupPostMedia(): Promise<PickAdminGroupMediaOutcome> {
  try {
    const [picked] = await pick({
      type: [types.images, types.pdf],
      allowMultiSelection: false,
    });
    if (!picked) return { kind: 'cancelled' };

    const sizeBytes = typeof picked.size === 'number' ? picked.size : null;
    if (sizeBytes !== null && sizeBytes > ADMIN_GROUP_MEDIA_MAX_BYTES) {
      return { kind: 'tooLarge' };
    }

    const name = picked.name ?? 'group-media.jpg';
    let uploadUri = picked.uri;
    try {
      const [copied] = await keepLocalCopy({
        files: [{ uri: picked.uri, fileName: picked.name ?? fileNameFromUri(picked.uri) }],
        destination: 'cachesDirectory',
      });
      if (copied?.status === 'success') {
        uploadUri = copied.localUri;
      }
    } catch {
      // Fall back to original URI if local copy fails.
    }

    return {
      kind: 'picked',
      file: {
        uri: uploadUri,
        name,
        contentType: mediaContentTypeFor(name, picked.type),
        sizeBytes,
      },
    };
  } catch (err) {
    if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) {
      return { kind: 'cancelled' };
    }
    return { kind: 'failed', error: err };
  }
}

/** Uploads a picked photo/PDF as `GROUP_POST_MEDIA` and returns the upload id. */
export async function uploadAdminGroupPostMedia(
  file: PickedAdminGroupMedia,
  onProgress?: (pct: number) => void,
): Promise<string> {
  const response = await fetch(file.uri);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > ADMIN_GROUP_MEDIA_MAX_BYTES) {
    throw new Error('Selected file exceeds 10 MB limit.');
  }
  const signed = await uploadSignedFile(
    {
      purpose: 'GROUP_POST_MEDIA',
      fileName: file.name,
      contentType: file.contentType,
      sizeBytes: bytes.length,
      data: bytes,
    },
    onProgress
      ? {
          onProgress: (pct) => onProgress(pct),
        }
      : {},
  );
  return signed.id;
}
