/**
 * The real dependencies of ../screens/warehouse/staff-attendance/staffUploads.ts
 * (BR-264): a gallery picker for the staff photo, a document picker for the
 * staff documents, the file read, and POST /uploads/sign + upload.
 *
 * The admin role's own copy of the native calls: the farmer role has similar
 * helpers, but a role may not import another role's code
 * (src/tests/cross_role_import_guard.test.ts). Only the screen imports this
 * file; the pure module never does, so its tests need no native mocks.
 */
import { errorCodes, isErrorWithCode, keepLocalCopy, pick, types } from '@react-native-documents/picker';
import { launchImageLibrary } from 'react-native-image-picker';
import { uploadSignedFile } from '../../../shell/uploads/signedUpload';
import type { StaffFilePick, StaffUploadDeps } from '../screens/warehouse/staff-attendance/staffUploads';

/**
 * Downscale on pick: a staff photo never needs full resolution, and a smaller
 * file uploads faster. Image dimensions, not a business threshold.
 */
const PHOTO_OPTIONS = { mediaType: 'photo', maxWidth: 1600, maxHeight: 1600, quality: 0.8, selectionLimit: 1 } as const;

async function pickPhoto(): Promise<StaffFilePick> {
  try {
    const res = await launchImageLibrary({ ...PHOTO_OPTIONS });
    if (res.didCancel) return { kind: 'cancelled' };
    if (res.errorCode === 'permission') return { kind: 'permissionDenied' };
    const asset = res.assets?.[0];
    if (res.errorCode || !asset?.uri) return { kind: 'failed', error: new Error(res.errorMessage ?? res.errorCode ?? 'no photo') };
    return { kind: 'picked', file: { uri: asset.uri, type: asset.type, name: asset.fileName, size: asset.fileSize } };
  } catch (error) {
    return { kind: 'failed', error };
  }
}

function fileNameFromUri(uri: string): string {
  const segments = uri.split('/');
  return decodeURIComponent(segments[segments.length - 1] ?? uri);
}

async function pickDocument(): Promise<StaffFilePick> {
  try {
    const [file] = await pick({ type: [types.pdf, types.images], allowMultiSelection: false });
    if (file === undefined) return { kind: 'cancelled' };
    // Android hands back a content:// URI; a local copy is what fetch() can read.
    const [copy] = await keepLocalCopy({
      files: [{ uri: file.uri, fileName: file.name ?? fileNameFromUri(file.uri) }],
      destination: 'cachesDirectory',
    });
    const uri = copy?.status === 'success' ? copy.localUri : file.uri;
    return { kind: 'picked', file: { uri, type: file.type, name: file.name, size: file.size } };
  } catch (error) {
    if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) return { kind: 'cancelled' };
    return { kind: 'failed', error };
  }
}

export const staffUploadDeps: StaffUploadDeps = {
  pick: (kind) => (kind === 'photo' ? pickPhoto() : pickDocument()),

  async readBytes(uri) {
    const response = await fetch(uri);
    return new Uint8Array(await response.arrayBuffer());
  },

  async upload({ purpose, contentType, sizeBytes, fileName, data }) {
    const target = await uploadSignedFile({ purpose, contentType, sizeBytes, fileName, data });
    return target.id;
  },
};
