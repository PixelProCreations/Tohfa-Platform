/**
 * BR-263: the "Upload Crop Image" control of Add / Edit Crop Type, and the hook
 * that drives it. All decisions live in ./cropImageUpload.ts; this file only
 * draws them.
 *
 * The control reuses the screen's own upload styles (passed in as `look`), so the
 * dashed box, its inner button and the helper line stay exactly as the screen
 * draws them; only the thumbnail, the action row and the error line are new.
 */
import React, { useCallback, useReducer, useRef } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { UPLOAD_MAX_MEBIBYTES } from '@tohfa/shared-types';
import { adminColors, adminRadius, adminSpacing } from '../../theme';
import { t, type TranslationKey } from '../../i18n';
import { UploadIcon } from '../../components/AdminIcons';
import {
  cropImageReducer,
  cropImageSaveField,
  initialCropImageState,
  isCropImageUploading,
  pickCropImage,
  previewUriOf,
  uploadCropImage,
  type CropImageErrorKind,
  type CropImageState,
  type PickedCropImage,
  type UploadCropImageOutcome,
} from './cropImageUpload';

export interface CropImageController {
  state: CropImageState;
  isUploading: boolean;
  /** Open the picker, then upload what was picked. */
  pickAndUpload: () => void;
  remove: () => void;
  /** Re-send the same file after a failed upload; otherwise open the picker again. */
  retry: () => void;
  /** The `imageUploadId` Save sends; see cropImageSaveField(). */
  saveField: () => string | null | undefined;
}

/**
 * `initialUrl` is the crop's current signed image URL when editing, else undefined.
 * `uploadImage` defaults to the CROP_IMAGE upload; a learning article's cover
 * (BR-269) passes its ARTICLE_IMAGE upload and reuses the rest unchanged.
 */
export function useCropImage(
  initialUrl: string | null | undefined,
  uploadImage: (file: PickedCropImage, onProgress?: (pct: number) => void) => Promise<UploadCropImageOutcome> = uploadCropImage,
): CropImageController {
  const [hadImageOnOpen] = React.useState(() => initialCropImageState(initialUrl).kind === 'existing');
  const [state, dispatch] = useReducer(cropImageReducer, initialUrl, initialCropImageState);
  // Re-entrancy guard: a second tap while the picker is open must not start a second upload.
  const busy = useRef(false);

  const upload = useCallback(async (file: PickedCropImage) => {
    dispatch({ type: 'uploadStarted', file });
    const out = await uploadImage(file, (pct) => dispatch({ type: 'progress', pct }));
    if (out.kind === 'uploaded') dispatch({ type: 'uploadSucceeded', uploadId: out.uploadId });
    else dispatch({ type: 'uploadFailed', error: out.error });
  }, [uploadImage]);

  const pickAndUpload = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    void (async () => {
      try {
        const picked = await pickCropImage();
        if (picked.kind === 'picked') await upload(picked.file);
        else if (picked.kind === 'wrongType' || picked.kind === 'failed') dispatch({ type: 'pickRejected', error: picked.kind });
      } finally {
        busy.current = false;
      }
    })();
  }, [upload]);

  const retry = useCallback(() => {
    if (state.kind === 'error' && state.error === 'failed' && state.file !== undefined) {
      if (busy.current) return;
      busy.current = true;
      const file = state.file;
      void upload(file).finally(() => {
        busy.current = false;
      });
      return;
    }
    pickAndUpload();
  }, [state, upload, pickAndUpload]);

  return {
    state,
    isUploading: isCropImageUploading(state),
    pickAndUpload,
    remove: () => dispatch({ type: 'removed' }),
    retry,
    saveField: () => cropImageSaveField(state, hadImageOnOpen),
  };
}

const ERROR_TEXT: Record<CropImageErrorKind, TranslationKey> = {
  tooLarge: 'produce.addCrop.image.error.tooLarge',
  wrongType: 'produce.addCrop.image.error.wrongType',
  failed: 'produce.addCrop.image.error.failed',
};

export interface CropImageFieldLook {
  box: StyleProp<ViewStyle>;
  unavailable: StyleProp<ViewStyle>;
  innerBtn: StyleProp<ViewStyle>;
  innerBtnText: StyleProp<TextStyle>;
  helper: StyleProp<TextStyle>;
}

export interface CropImageFieldProps {
  image: CropImageController;
  /** False without admin.crop_taxonomy.manage: drawn, but nothing can be picked. */
  enabled: boolean;
  look: CropImageFieldLook;
}

export function CropImageField({ image, enabled, look }: CropImageFieldProps): React.JSX.Element {
  const { state } = image;
  const preview = previewUriOf(state);
  const uploading = state.kind === 'uploading';
  const showPicker = preview === undefined || uploading;

  return (
    <>
      <View style={[look.box, !enabled && look.unavailable]}>
        {preview !== undefined ? (
          <Image
            testID="addCrop.image.preview"
            source={{ uri: preview }}
            style={[styles.thumbnail, uploading && styles.thumbnailUploading]}
            resizeMode="cover"
            accessibilityLabel={t('produce.addCrop.image.previewLabel')}
          />
        ) : (
          <UploadIcon size={24} color={adminColors.brand} />
        )}
        {showPicker ? (
          <TouchableOpacity
            testID="addCrop.upload.box"
            style={look.innerBtn}
            onPress={image.pickAndUpload}
            disabled={!enabled || uploading}
            accessibilityRole="button"
            accessibilityState={{ disabled: !enabled || uploading }}
          >
            <Text style={look.innerBtnText}>
              {uploading ? t('produce.addCrop.image.uploading', { pct: state.pct }) : t('produce.addCrop.upload')}
            </Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.actionRow}>
            <TouchableOpacity
              testID="addCrop.image.replace"
              style={look.innerBtn}
              onPress={image.pickAndUpload}
              disabled={!enabled}
              accessibilityRole="button"
              accessibilityState={{ disabled: !enabled }}
            >
              <Text style={look.innerBtnText}>{t('produce.addCrop.image.replace')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="addCrop.image.remove"
              style={look.innerBtn}
              onPress={image.remove}
              disabled={!enabled}
              accessibilityRole="button"
              accessibilityState={{ disabled: !enabled }}
            >
              <Text style={look.innerBtnText}>{t('produce.addCrop.image.remove')}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
      {/* The limit the API's sign schema enforces, from the one shared constant. */}
      <Text style={look.helper}>{t('produce.addCrop.image.hint', { maxMb: UPLOAD_MAX_MEBIBYTES })}</Text>
      {state.kind === 'error' ? (
        <View style={styles.errorRow}>
          <Text testID="addCrop.image.error" style={[look.helper, styles.errorText]}>
            {t(ERROR_TEXT[state.error])}
          </Text>
          <TouchableOpacity
            testID="addCrop.image.retry"
            style={look.innerBtn}
            onPress={image.retry}
            disabled={!enabled}
            accessibilityRole="button"
          >
            <Text style={look.innerBtnText}>{t('produce.addCrop.image.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  // A square thumbnail as tall as the textArea step the screen already uses (adminSpacing.page * 2).
  thumbnail: {
    width: adminSpacing.page * 2,
    height: adminSpacing.page * 2,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
  },
  // The admin disabled look (same 0.5 as actionUnavailable): the picture is not saved yet.
  thumbnailUploading: { opacity: 0.5 },
  actionRow: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: adminSpacing.sm,
  },
  // The helper line's type, in the admin danger colour.
  errorText: {
    flex: 1,
    color: adminColors.danger.text,
  },
});
