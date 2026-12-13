/**
 * BR-272: Voice note verification & signing helper for farm diary entries.
 * Modelled on crops/cropImage.ts (reuses createCropImageSigner for the 15-minute read URL).
 */
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import {
  maxVoiceNoteBytes,
  probeMp4Audio,
  VOICE_NOTE_DURATION_TOLERANCE_SECONDS,
  VOICE_NOTE_MIN_DURATION_SECONDS,
} from '../../storage/audioProbe.js';
import { defaultBlobStorage, type BlobStorage } from '../../storage/blobStorage.js';
import { createCropImageSigner, type CropImageSigner } from '../crops/cropImage.js';
import { uploadsRepo, type UploadsRepo } from '../uploads/uploads.repo.js';
import { AUDIO_MIME_TYPES, UploadPurpose, uploadPurposeOfStorageKey } from '../uploads/uploads.schema.js';

/** 15-minute signed read URL helper (`null` in -> `null` out). */
export const createVoiceNoteSigner = createCropImageSigner;
export const signVoiceNote: CropImageSigner = createVoiceNoteSigner();

export interface VoiceNoteAttachDeps {
  uploads: Pick<UploadsRepo, 'findById'>;
  storage: Pick<BlobStorage, 'download'>;
  isUploadAttached: (db: Executor, uploadId: string, excludeEntryId?: string) => Promise<boolean>;
}

export const defaultVoiceNoteAttachDeps = (
  isUploadAttached: VoiceNoteAttachDeps['isUploadAttached'],
): VoiceNoteAttachDeps => ({
  uploads: uploadsRepo,
  storage: defaultBlobStorage,
  isUploadAttached,
});

export interface ResolvedVoiceNote {
  storageKey: string;
  durationS: number;
}

/**
 * Verifies a farmer's `voiceNoteUploadId` before writing to `diary_entries`:
 * 1. belongs to `userId` (unknown & foreign give identical 422);
 * 2. signed for purpose `DIARY_VOICE_NOTE`;
 * 3. recorded MIME is in `AUDIO_MIME_TYPES`;
 * 4. bytes exist in storage;
 * 5. byte length <= `maxSeconds * VOICE_NOTE_MAX_BYTES_PER_SECOND`;
 * 6. valid audio-only ISO-BMFF M4A (`probeMp4Audio`);
 * 7. duration in `[0.5s, maxSeconds + 1s]`; stored as `max(1, round(durationSeconds))` clamped to `maxSeconds`;
 * 8. not already attached to another diary entry.
 */
export async function resolveVoiceNoteUpload(
  db: Executor,
  deps: VoiceNoteAttachDeps,
  userId: string,
  uploadId: string,
  maxSeconds: number,
  excludeEntryId?: string,
): Promise<ResolvedVoiceNote> {
  const rejected = (detail: string): AppError =>
    new AppError('VALIDATION_FAILED', { detail, errors: { 'body.voiceNoteUploadId': [detail] } });

  const upload = await deps.uploads.findById(db, uploadId);
  if (upload === null || upload.uploaded_by !== userId) {
    throw rejected('voiceNoteUploadId does not reference an upload you own.');
  }
  if (uploadPurposeOfStorageKey(upload.storage_key) !== UploadPurpose.DIARY_VOICE_NOTE) {
    throw rejected('voiceNoteUploadId must be an upload signed with purpose DIARY_VOICE_NOTE.');
  }
  if (!(AUDIO_MIME_TYPES as readonly string[]).includes(upload.mime_type)) {
    throw rejected('voiceNoteUploadId must have an AAC/M4A audio contentType.');
  }

  const bytes = await deps.storage.download(upload.storage_key);
  if (bytes === null || bytes.length === 0) {
    throw rejected('The voice note upload has not finished uploading.');
  }

  const maxBytes = maxVoiceNoteBytes(maxSeconds);
  if (bytes.length > maxBytes) {
    throw rejected(`The voice note exceeds the maximum allowed size (${maxBytes} bytes).`);
  }

  const probed = probeMp4Audio(bytes);
  if (probed === null) {
    throw rejected('The voice note file is not a valid AAC/M4A audio recording.');
  }

  if (probed.durationSeconds < VOICE_NOTE_MIN_DURATION_SECONDS) {
    throw rejected('The voice note is too short (must be at least 0.5 seconds).');
  }
  if (probed.durationSeconds > maxSeconds + VOICE_NOTE_DURATION_TOLERANCE_SECONDS) {
    throw rejected(`The voice note is too long (maximum is ${maxSeconds} seconds).`);
  }

  if (await deps.isUploadAttached(db, uploadId, excludeEntryId)) {
    throw rejected('This voice note is already attached to another diary entry.');
  }

  const durationS = Math.min(maxSeconds, Math.max(1, Math.round(probed.durationSeconds)));
  return { storageKey: upload.storage_key, durationS };
}
