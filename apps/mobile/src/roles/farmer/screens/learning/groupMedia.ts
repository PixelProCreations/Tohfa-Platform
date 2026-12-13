/**
 * Media picker & upload helper for Learning Group posts (`GROUP_POST_MEDIA`).
 * Reuses the farmer DocumentPicker -> POST /uploads/sign -> uploadWithResume
 * pipeline so images (JPEG/PNG/WebP) get EXIF/GPS-stripped on the server
 * and PDFs upload cleanly.
 */
import DocumentPicker from '../../native/documentPicker';
import { signUpload } from '../../api/registration';
import { uploadWithResume } from '../../api/uploader';

export type GroupMediaMimeType = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

export interface PickedGroupMedia {
  uri: string;
  name: string;
  contentType: GroupMediaMimeType;
  sizeBytes: number | null;
}

export const GROUP_MEDIA_MAX_BYTES = 10 * 1024 * 1024;

export type PickGroupMediaOutcome =
  | { kind: 'picked'; file: PickedGroupMedia }
  | { kind: 'cancelled' }
  | { kind: 'tooLarge' }
  | { kind: 'failed'; error: unknown };

function mediaContentTypeFor(name: string, type: string | null | undefined): GroupMediaMimeType {
  const lower = name.toLowerCase();
  if (type === 'application/pdf' || lower.endsWith('.pdf')) return 'application/pdf';
  if (type === 'image/png' || lower.endsWith('.png')) return 'image/png';
  if (type === 'image/webp' || lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export function isGroupImageMimeType(mimeType: string): boolean {
  return mimeType.startsWith('image/');
}

export async function pickGroupPostMedia(): Promise<PickGroupMediaOutcome> {
  try {
    const picked = await DocumentPicker.pickSingle({
      type: [DocumentPicker.types.images, DocumentPicker.types.pdf],
      copyTo: 'cachesDirectory',
    });
    const sizeBytes = typeof picked.size === 'number' ? picked.size : null;
    if (sizeBytes !== null && sizeBytes > GROUP_MEDIA_MAX_BYTES) {
      return { kind: 'tooLarge' };
    }
    const name = picked.name ?? 'group-media.jpg';
    return {
      kind: 'picked',
      file: {
        uri: picked.fileCopyUri ?? picked.uri,
        name,
        contentType: mediaContentTypeFor(name, picked.type),
        sizeBytes,
      },
    };
  } catch (err) {
    if (DocumentPicker.isCancel(err)) return { kind: 'cancelled' };
    return { kind: 'failed', error: err };
  }
}

/** Uploads a picked photo/PDF and returns the `uploads` row id to send as `mediaUploadId`. */
export async function uploadGroupPostMedia(
  file: PickedGroupMedia,
  onProgress?: (pct: number) => void,
): Promise<string> {
  const response = await fetch(file.uri);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > GROUP_MEDIA_MAX_BYTES) {
    throw new Error('Selected file exceeds 10 MB limit.');
  }
  const signed = await signUpload({
    purpose: 'GROUP_POST_MEDIA',
    fileName: file.name,
    contentType: file.contentType,
    sizeBytes: bytes.length,
  });
  await uploadWithResume({
    uploadUrl: signed.uploadUrl,
    fileUrl: signed.fileUrl,
    resumable: signed.resumable ?? false,
    data: bytes,
    contentType: file.contentType,
    headers: signed.headers,
    method: signed.method,
    onProgress,
  });
  return signed.id;
}
