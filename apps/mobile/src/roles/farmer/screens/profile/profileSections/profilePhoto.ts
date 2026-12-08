/**
 * BR-248: the farmer's own profile photo -- pick (camera or gallery) -> sign +
 * upload as PROFILE_PHOTO -> PATCH /farmers/me `photoUploadId`; or PATCH
 * `photoUploadId: null` to remove it.
 *
 * Pure and dependency-injected (no React, no native imports) so the whole flow
 * is unit-tested in plain Node; `profilePhotoNative.ts` supplies the real
 * picker/upload/API calls and `useProfilePhoto.ts` wires it to the screens.
 *
 * The server owns every rule that matters (the upload is the caller's own,
 * purpose PROFILE_PHOTO, EXIF/GPS re-stripped, served back only as a short-lived
 * signed URL). The type check here only spares the farmer an upload the server
 * would refuse anyway.
 */
import { ApiError } from '../../../../../shell/api/client';
import type { FarmerProfile, FarmerProfileUpdate } from '../../../api/farmer';

export type ProfilePhotoSource = 'camera' | 'gallery';
export type ProfilePhotoAction = ProfilePhotoSource | 'remove';

/** The image types `POST /uploads/sign` accepts and the server sanitiser re-encodes. */
export type ProfilePhotoContentType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface PickedProfilePhoto {
  uri: string;
  type: string | null | undefined;
  fileName: string | null | undefined;
}

export type ProfilePhotoPick =
  | { kind: 'picked'; photo: PickedProfilePhoto }
  | { kind: 'cancelled' }
  | { kind: 'permissionDenied' }
  | { kind: 'failed'; error: unknown };

export interface ProfilePhotoDeps {
  pick(source: ProfilePhotoSource): Promise<ProfilePhotoPick>;
  readBytes(uri: string): Promise<Uint8Array>;
  /** Signs a PROFILE_PHOTO upload, uploads the bytes, resolves with the `uploads` row id. */
  uploadPhoto(input: { bytes: Uint8Array; contentType: ProfilePhotoContentType; fileName: string }): Promise<string>;
  updateProfile(body: FarmerProfileUpdate): Promise<FarmerProfile>;
}

export type ProfilePhotoOutcome =
  | { kind: 'updated'; profile: FarmerProfile }
  | { kind: 'cancelled' }
  | { kind: 'permissionDenied' }
  | { kind: 'unsupportedType' }
  | { kind: 'failed'; stage: 'pick' | 'upload' | 'save'; error: unknown };

/** Menu entries, in display order. "Remove" only makes sense when there is a photo. */
export function profilePhotoActions(hasPhoto: boolean): ProfilePhotoAction[] {
  return hasPhoto ? ['camera', 'gallery', 'remove'] : ['camera', 'gallery'];
}

const TYPE_ALIASES: Readonly<Record<string, ProfilePhotoContentType>> = {
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/png': 'image/png',
  'image/webp': 'image/webp',
};

const EXTENSION_TYPES: Readonly<Record<string, ProfilePhotoContentType>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/**
 * The picker's MIME type (or, when it gives none, the file extension) mapped
 * onto the server's allow-list; null for anything the server would refuse.
 * HEIC is refused rather than relabelled: relabelling would only move the 422
 * from the client to the server.
 */
export function normalizeProfilePhotoType(
  type: string | null | undefined,
  fileName: string | null | undefined,
): ProfilePhotoContentType | null {
  if (type) return TYPE_ALIASES[type.toLowerCase()] ?? null;
  const ext = (fileName ?? '').split('.').pop()?.toLowerCase() ?? '';
  return EXTENSION_TYPES[ext] ?? null;
}

const DEFAULT_EXTENSION: Readonly<Record<ProfilePhotoContentType, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export async function changeProfilePhoto(
  source: ProfilePhotoSource,
  deps: ProfilePhotoDeps,
): Promise<ProfilePhotoOutcome> {
  const picked = await deps.pick(source);
  if (picked.kind === 'cancelled') return { kind: 'cancelled' };
  if (picked.kind === 'permissionDenied') return { kind: 'permissionDenied' };
  if (picked.kind === 'failed') return { kind: 'failed', stage: 'pick', error: picked.error };

  const contentType = normalizeProfilePhotoType(picked.photo.type, picked.photo.fileName);
  if (contentType === null) return { kind: 'unsupportedType' };

  let uploadId: string;
  try {
    const bytes = await deps.readBytes(picked.photo.uri);
    uploadId = await deps.uploadPhoto({
      bytes,
      contentType,
      fileName: picked.photo.fileName || `profile-photo.${DEFAULT_EXTENSION[contentType]}`,
    });
  } catch (error) {
    return { kind: 'failed', stage: 'upload', error };
  }

  try {
    return { kind: 'updated', profile: await deps.updateProfile({ photoUploadId: uploadId }) };
  } catch (error) {
    return { kind: 'failed', stage: 'save', error };
  }
}

export async function removeProfilePhoto(deps: Pick<ProfilePhotoDeps, 'updateProfile'>): Promise<ProfilePhotoOutcome> {
  try {
    return { kind: 'updated', profile: await deps.updateProfile({ photoUploadId: null }) };
  } catch (error) {
    return { kind: 'failed', stage: 'save', error };
  }
}

/**
 * The avatar shows `photoUrl` only when it is a real http(s) URL (the server's
 * signed read URL); anything else -- null, empty, a bare storage key -- falls
 * back to the initials placeholder.
 */
export function avatarPhotoUri(photoUrl: string | null | undefined): string | null {
  return typeof photoUrl === 'string' && /^https?:\/\//i.test(photoUrl) ? photoUrl : null;
}

/**
 * The API problem worth showing verbatim (via formatErrorMessage) for a failed
 * outcome: only a 4xx ApiError, whose detail says what to fix (422 "not your
 * upload", 403). A 5xx, a network drop or a provider's error page returns null,
 * and the screen shows the translated stage message instead -- never raw
 * response text.
 */
export function profilePhotoServerError(outcome: ProfilePhotoOutcome): ApiError | null {
  if (outcome.kind !== 'failed') return null;
  return outcome.error instanceof ApiError && outcome.error.status < 500 ? outcome.error : null;
}

/**
 * Translation key for an outcome the farmer must be told about; null when
 * there is nothing to say (success is visible in the avatar, cancel is silent).
 * The caller may prefer the server's own problem detail for `failed` (see
 * formatErrorMessage) and use this key as its fallback.
 */
export function profilePhotoErrorKey(outcome: ProfilePhotoOutcome): string | null {
  switch (outcome.kind) {
    case 'updated':
    case 'cancelled':
      return null;
    case 'permissionDenied':
      return 'farmer.profile.photo.errorPermission';
    case 'unsupportedType':
      return 'farmer.profile.photo.errorType';
    case 'failed':
      if (outcome.stage === 'pick') return 'farmer.profile.photo.errorPick';
      if (outcome.stage === 'upload') return 'farmer.profile.photo.errorUpload';
      return 'farmer.profile.photo.errorSave';
  }
}
