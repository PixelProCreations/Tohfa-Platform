/**
 * The real dependencies for `profilePhoto.ts` (BR-259): camera / gallery
 * pickers, file read, PROFILE_PHOTO sign + upload, and PATCH /farmers/me.
 *
 * Both camera (`launchCamera`) and gallery (`launchImageLibrary`) use
 * react-native-image-picker so both downscale photos to 1600px before upload.
 */
import { PermissionsAndroid, Platform } from 'react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { signUpload } from '../../../api/registration';
import { uploadWithResume } from '../../../api/uploader';
import { updateMyFarmerProfile } from '../../../api/farmer';
import type { ProfilePhotoDeps, ProfilePhotoPick } from './profilePhoto';

/**
 * Downscale on pick/capture: a profile avatar never needs a full-resolution photo,
 * and a smaller file uploads faster on a rural connection. Image dimensions, not a
 * business threshold.
 */
const PHOTO_OPTIONS = { mediaType: 'photo', maxWidth: 1600, maxHeight: 1600, quality: 0.8 } as const;

/**
 * The manifest declares CAMERA, so Android requires it to be granted at runtime
 * before the image picker may open the camera.
 */
async function ensureCameraPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

async function pickFromImagePicker(
  run: () => ReturnType<typeof launchCamera>,
  missingMessage: string,
): Promise<ProfilePhotoPick> {
  try {
    const res = await run();
    if (res.didCancel) return { kind: 'cancelled' };
    if (res.errorCode === 'permission') return { kind: 'permissionDenied' };
    const asset = res.assets?.[0];
    if (res.errorCode || !asset?.uri) {
      return { kind: 'failed', error: new Error(res.errorMessage ?? res.errorCode ?? missingMessage) };
    }
    return { kind: 'picked', photo: { uri: asset.uri, type: asset.type, fileName: asset.fileName } };
  } catch (error) {
    return { kind: 'failed', error };
  }
}

async function pickFromCamera(): Promise<ProfilePhotoPick> {
  if (!(await ensureCameraPermission())) return { kind: 'permissionDenied' };
  return pickFromImagePicker(() => launchCamera({ ...PHOTO_OPTIONS }), 'camera returned no photo');
}

function pickFromGallery(): Promise<ProfilePhotoPick> {
  return pickFromImagePicker(
    () => launchImageLibrary({ ...PHOTO_OPTIONS, selectionLimit: 1 }),
    'gallery returned no photo',
  );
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
