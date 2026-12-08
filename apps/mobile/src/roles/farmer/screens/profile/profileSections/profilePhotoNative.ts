/**
 * The real dependencies for `profilePhoto.ts` (BR-248): camera / gallery
 * pickers, file read, PROFILE_PHOTO sign + upload, and PATCH /farmers/me.
 *
 * Gallery uses the same DocumentPicker adapter as the worker photo and every
 * other farmer upload (it is linked in every build). Camera uses
 * react-native-image-picker's `launchCamera`; when that native module is not
 * in the installed build, it reports an error result, which surfaces as the
 * ordinary "couldn't open the camera" message rather than a crash.
 */
import { PermissionsAndroid, Platform } from 'react-native';
import { launchCamera } from 'react-native-image-picker';
import DocumentPicker from '../../../native/documentPicker';
import { signUpload } from '../../../api/registration';
import { uploadWithResume } from '../../../api/uploader';
import { updateMyFarmerProfile } from '../../../api/farmer';
import type { ProfilePhotoDeps, ProfilePhotoPick } from './profilePhoto';

/**
 * Downscale on capture: a profile avatar never needs a full-resolution photo, and a
 * smaller file uploads faster on a rural connection. Image dimensions, not a
 * business threshold.
 */
const CAMERA_OPTIONS = { mediaType: 'photo', maxWidth: 1600, maxHeight: 1600, quality: 0.8 } as const;

/**
 * The manifest declares CAMERA, so Android requires it to be granted at runtime
 * before the image picker may open the camera.
 */
async function ensureCameraPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

async function pickFromCamera(): Promise<ProfilePhotoPick> {
  try {
    if (!(await ensureCameraPermission())) return { kind: 'permissionDenied' };
    const res = await launchCamera({ ...CAMERA_OPTIONS });
    if (res.didCancel) return { kind: 'cancelled' };
    if (res.errorCode === 'permission') return { kind: 'permissionDenied' };
    const asset = res.assets?.[0];
    if (res.errorCode || !asset?.uri) {
      return { kind: 'failed', error: new Error(res.errorMessage ?? res.errorCode ?? 'camera returned no photo') };
    }
    return { kind: 'picked', photo: { uri: asset.uri, type: asset.type, fileName: asset.fileName } };
  } catch (error) {
    return { kind: 'failed', error };
  }
}

async function pickFromGallery(): Promise<ProfilePhotoPick> {
  try {
    const picked = await DocumentPicker.pickSingle({
      type: [DocumentPicker.types.images],
      // Android hands back a content:// URI that fetch() cannot read; copy it into the cache.
      copyTo: 'cachesDirectory',
    });
    return { kind: 'picked', photo: { uri: picked.fileCopyUri ?? picked.uri, type: picked.type, fileName: picked.name } };
  } catch (error) {
    if (DocumentPicker.isCancel(error)) return { kind: 'cancelled' };
    return { kind: 'failed', error };
  }
}

export const profilePhotoDeps: ProfilePhotoDeps = {
  pick: (source) => (source === 'camera' ? pickFromCamera() : pickFromGallery()),

  async readBytes(uri) {
    const response = await fetch(uri);
    return new Uint8Array(await response.arrayBuffer());
  },

  async uploadPhoto({ bytes, contentType, fileName }) {
    const signed = await signUpload({ purpose: 'PROFILE_PHOTO', fileName, contentType, sizeBytes: bytes.length });
    await uploadWithResume({
      uploadUrl: signed.uploadUrl,
      fileUrl: signed.fileUrl,
      resumable: signed.resumable ?? false,
      data: bytes,
      contentType,
      headers: signed.headers,
      method: signed.method,
    });
    return signed.id;
  },

  updateProfile: (body) => updateMyFarmerProfile(body),
};
