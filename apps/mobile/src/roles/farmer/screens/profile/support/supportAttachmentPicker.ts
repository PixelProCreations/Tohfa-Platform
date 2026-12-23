import DocumentPicker, { isCancel } from '../../../native/documentPicker';
import { ApiError } from '../../../../../shell/api/client';
import { t } from '../../../../../i18n/farmer';
import {
  uploadSupportAttachment,
  type UploadedSupportAttachment,
} from '../../../api/supportTickets';

export type PickAttachmentResult =
  | { kind: 'ok'; attachment: UploadedSupportAttachment }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string };

/** Shared file picker + signed uploader for Create Ticket and Add Reply (max 10 MB, JPG/PNG/WebP/PDF). */
export async function pickAndUploadSupportAttachment(indexHint: number): Promise<PickAttachmentResult> {
  try {
    const picked = await DocumentPicker.pickSingle({
      type: [DocumentPicker.types.images, DocumentPicker.types.pdf],
      copyTo: 'cachesDirectory',
    });
    const uri = picked.fileCopyUri ?? picked.uri;
    const fileName = picked.name ?? `attachment-${indexHint}`;
    const attachment = await uploadSupportAttachment({
      uri,
      fileName,
      contentType: picked.type ?? '',
      sizeBytes: picked.size,
    });
    return { kind: 'ok', attachment };
  } catch (err) {
    if (isCancel(err)) return { kind: 'cancelled' };
    if (err instanceof Error && err.message === 'FILE_TOO_LARGE') {
      return { kind: 'error', message: t('farmer.support.attachments.tooLarge') };
    }
    if (err instanceof Error && err.message === 'UNSUPPORTED_FILE_TYPE') {
      return { kind: 'error', message: t('farmer.support.attachments.badType') };
    }
    if (err instanceof ApiError) {
      return { kind: 'error', message: err.message };
    }
    return { kind: 'error', message: t('farmer.support.attachments.uploadFailed') };
  }
}
