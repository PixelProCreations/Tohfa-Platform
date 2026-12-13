/**
 * BR-269: the "Cover photo" and "Photos" controls of Create / Edit Article, and
 * the hooks that drive them. All decisions live in ./articleImageUpload.ts and
 * ../produce/cropImageUpload.ts; this file only draws them.
 *
 * Like the crop image field, the controls take the screen's own styles as
 * `look` (the outlined attachment button, its label, the helper line and the
 * disabled look), so the Attachments section keeps the form's existing
 * appearance; only the thumbnails, the remove (x) control and the error lines
 * are new, and those take every colour, size and radius from the admin theme.
 */
import React, { useCallback, useReducer, useRef } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../theme';
import { t, type TranslationKey } from '../../i18n';
import { CloseIcon } from '../../components/AdminIcons';
import { type CropImageController } from '../produce/CropImageField';
import { pickCropImage, previewUriOf, type CropImageErrorKind, type PickedCropImage } from '../produce/cropImageUpload';
import {
  ARTICLE_EXTRA_IMAGES_MAX,
  articleGalleryReducer,
  galleryHasFailed,
  galleryIsBusy,
  galleryIsFull,
  gallerySaveField,
  galleryThumbUri,
  initialArticleGalleryState,
  uploadArticleImage,
  type ArticleGalleryNotice,
  type ArticleGalleryState,
} from './articleImageUpload';
import type { LearningArticleImageDto } from '../../api/learning';

const ERROR_TEXT: Record<CropImageErrorKind, TranslationKey> = {
  tooLarge: 'community.photos.error.tooLarge',
  wrongType: 'community.photos.error.wrongType',
  failed: 'community.photos.error.failed',
};
const NOTICE_TEXT: Record<ArticleGalleryNotice, TranslationKey> = {
  wrongType: 'community.photos.error.wrongType',
  failed: 'community.photos.error.failed',
  limit: 'community.photos.error.limit',
};

// ---------------------------------------------------------------------------
// The extra photos' hook
// ---------------------------------------------------------------------------

export interface ArticleGalleryController {
  state: ArticleGalleryState;
  isUploading: boolean;
  hasFailed: boolean;
  isFull: boolean;
  /** Open the picker, then upload what was picked as a new photo. */
  pickAndAdd: () => void;
  /** Re-send the same file of a failed photo. */
  retry: (key: string) => void;
  remove: (key: string) => void;
  /** The `imageUploadIds` Save sends; see gallerySaveField(). */
  saveField: () => string[] | undefined;
}

/** `initial` is the article's stored `images` when editing, else undefined. */
export function useArticleGallery(initial: readonly LearningArticleImageDto[] | null | undefined, isEdit: boolean): ArticleGalleryController {
  const [state, dispatch] = useReducer(articleGalleryReducer, initial, initialArticleGalleryState);
  // Re-entrancy guard: a second tap while the picker is open must not open a second one.
  const picking = useRef(false);
  const nextKey = useRef(0);
  const full = galleryIsFull(state);

  const upload = useCallback(async (key: string, file: PickedCropImage) => {
    const out = await uploadArticleImage(file, (pct) => dispatch({ type: 'progress', key, pct }));
    if (out.kind === 'uploaded') dispatch({ type: 'succeeded', key, uploadId: out.uploadId });
    else dispatch({ type: 'failed', key, error: out.error });
  }, []);

  const pickAndAdd = useCallback(() => {
    if (picking.current || full) return;
    picking.current = true;
    void (async () => {
      try {
        const picked = await pickCropImage();
        if (picked.kind === 'picked') {
          nextKey.current += 1;
          const key = `new-${nextKey.current}`;
          dispatch({ type: 'added', key, file: picked.file });
          picking.current = false;
          await upload(key, picked.file);
        } else if (picked.kind === 'wrongType' || picked.kind === 'failed') {
          dispatch({ type: 'pickRejected', error: picked.kind });
        }
      } finally {
        picking.current = false;
      }
    })();
  }, [full, upload]);

  const retry = useCallback(
    (key: string) => {
      const item = state.items.find((i) => i.key === key);
      if (item === undefined || item.kind !== 'failed') return;
      dispatch({ type: 'retried', key });
      void upload(key, item.file);
    },
    [state, upload],
  );

  return {
    state,
    isUploading: galleryIsBusy(state),
    hasFailed: galleryHasFailed(state),
    isFull: full,
    pickAndAdd,
    retry,
    remove: (key: string) => dispatch({ type: 'removed', key }),
    saveField: () => gallerySaveField(state, isEdit),
  };
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

export interface ArticlePhotosLook {
  /** The screen's outlined attachment button and its label. */
  button: StyleProp<ViewStyle>;
  buttonText: StyleProp<TextStyle>;
  /** The screen's helper line. */
  helper: StyleProp<TextStyle>;
  /** The screen's disabled look. */
  unavailable: StyleProp<ViewStyle>;
}

interface CoverProps {
  cover: CropImageController;
  /** False without learning.admin.manage: drawn, but nothing can be picked. */
  enabled: boolean;
  look: ArticlePhotosLook;
}

export function ArticleCoverField({ cover, enabled, look }: CoverProps): React.JSX.Element {
  const { state } = cover;
  const preview = previewUriOf(state);
  const uploading = state.kind === 'uploading';
  const showPicker = preview === undefined || uploading;
  return (
    <>
      {preview !== undefined ? (
        <Image
          testID="community.photos.cover.preview"
          source={{ uri: preview }}
          style={[styles.cover, uploading && styles.uploading]}
          resizeMode="cover"
          accessibilityLabel={t('community.photos.cover.label')}
        />
      ) : null}
      {showPicker ? (
        <TouchableOpacity
          testID="community.photos.cover.pick"
          style={[look.button, (!enabled || uploading) && look.unavailable]}
          onPress={cover.pickAndUpload}
          disabled={!enabled || uploading}
          accessibilityRole="button"
          accessibilityState={{ disabled: !enabled || uploading, busy: uploading }}
        >
          <Text style={look.buttonText}>
            {uploading ? t('community.photos.uploading', { pct: state.pct }) : t('community.photos.cover.choose')}
          </Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.actionRow}>
          <TouchableOpacity
            testID="community.photos.cover.replace"
            style={[look.button, styles.actionFlex, !enabled && look.unavailable]}
            onPress={cover.pickAndUpload}
            disabled={!enabled}
            accessibilityRole="button"
            accessibilityState={{ disabled: !enabled }}
          >
            <Text style={look.buttonText}>{t('community.photos.cover.replace')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="community.photos.cover.remove"
            style={[look.button, styles.actionFlex, !enabled && look.unavailable]}
            onPress={cover.remove}
            disabled={!enabled}
            accessibilityRole="button"
            accessibilityState={{ disabled: !enabled }}
          >
            <Text style={look.buttonText}>{t('community.photos.remove')}</Text>
          </TouchableOpacity>
        </View>
      )}
      {state.kind === 'error' ? (
        <View style={styles.errorRow}>
          <Text testID="community.photos.cover.error" style={[look.helper, styles.errorText]}>
            {t(ERROR_TEXT[state.error])}
          </Text>
          <TouchableOpacity
            testID="community.photos.cover.retry"
            style={styles.retryBtn}
            onPress={cover.retry}
            disabled={!enabled}
            accessibilityRole="button"
          >
            <Text style={styles.retryText}>{t('community.photos.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </>
  );
}

interface GalleryProps {
  gallery: ArticleGalleryController;
  enabled: boolean;
  look: ArticlePhotosLook;
}

export function ArticleGalleryField({ gallery, enabled, look }: GalleryProps): React.JSX.Element {
  const { items, notice } = gallery.state;
  const addDisabled = !enabled || gallery.isFull;
  return (
    <>
      {items.length > 0 ? (
        <View style={styles.thumbRow}>
          {items.map((item, index) => (
            <View key={item.key} style={styles.thumbCell}>
              <View style={styles.thumbFrame}>
                <Image
                  testID={`community.photos.thumb.${index}`}
                  source={{ uri: galleryThumbUri(item) }}
                  style={[styles.thumb, item.kind === 'uploading' && styles.uploading]}
                  resizeMode="cover"
                  accessibilityLabel={t('community.photos.thumbLabel', { n: index + 1 })}
                />
                {item.kind !== 'uploading' ? (
                  <TouchableOpacity
                    testID={`community.photos.remove.${index}`}
                    style={styles.removeBadge}
                    onPress={() => gallery.remove(item.key)}
                    disabled={!enabled}
                    accessibilityRole="button"
                    accessibilityLabel={t('community.photos.removeLabel', { n: index + 1 })}
                    hitSlop={adminSpacing.sm}
                  >
                    <CloseIcon size={adminSpacing.md} color={adminColors.ink} />
                  </TouchableOpacity>
                ) : null}
              </View>
              {item.kind === 'uploading' ? (
                <Text style={[look.helper, styles.thumbCaption]}>{t('community.photos.uploading', { pct: item.pct })}</Text>
              ) : null}
              {item.kind === 'failed' ? (
                <>
                  <Text testID={`community.photos.error.${index}`} style={[look.helper, styles.thumbCaption, styles.dangerText]}>
                    {t(ERROR_TEXT[item.error])}
                  </Text>
                  {item.error === 'failed' ? (
                    <TouchableOpacity
                      testID={`community.photos.retry.${index}`}
                      style={styles.retryBtn}
                      onPress={() => gallery.retry(item.key)}
                      disabled={!enabled}
                      accessibilityRole="button"
                    >
                      <Text style={styles.retryText}>{t('community.photos.retry')}</Text>
                    </TouchableOpacity>
                  ) : null}
                </>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      <TouchableOpacity
        testID="community.photos.add"
        style={[look.button, addDisabled && look.unavailable]}
        onPress={gallery.pickAndAdd}
        disabled={addDisabled}
        accessibilityRole="button"
        accessibilityState={{ disabled: addDisabled }}
      >
        <Text style={look.buttonText}>{t('community.photos.add')}</Text>
      </TouchableOpacity>
      <Text testID="community.photos.count" style={look.helper}>
        {t('community.photos.count', { count: items.length, max: ARTICLE_EXTRA_IMAGES_MAX })}
      </Text>
      {notice !== null ? (
        <Text testID="community.photos.notice" style={[look.helper, styles.dangerText]}>
          {t(NOTICE_TEXT[notice])}
        </Text>
      ) : null}
    </>
  );
}

/** A square gallery thumbnail: one and a half of the page step (72). */
const THUMB = adminSpacing.page + adminSpacing.xl;
/** The remove (x) badge: the md step square, plus its own padding. */
const BADGE = adminSpacing.md + adminSpacing.sm;

const styles = StyleSheet.create({
  // The cover at the aspect the farmer reader shows it (16:9), so what the admin sees is what farmers get.
  cover: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.border,
    marginBottom: adminSpacing.sm,
  },
  // The admin disabled look (same 0.5 as actionUnavailable): the picture is not saved yet.
  uploading: { opacity: 0.5 },
  actionRow: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
  },
  actionFlex: { flex: 1 },
  thumbRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  thumbCell: { width: THUMB },
  thumbFrame: { width: THUMB, height: THUMB },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.border,
  },
  removeBadge: {
    position: 'absolute',
    top: adminSpacing.xs,
    right: adminSpacing.xs,
    width: BADGE,
    height: BADGE,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbCaption: { textAlign: 'center' },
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
  dangerText: { color: adminColors.danger.text },
  retryBtn: {
    paddingVertical: adminSpacing.xs,
    alignSelf: 'center',
  },
  // A text action in the brand colour; caption type with an explicit line height (caption alone is 10 px).
  retryText: {
    ...adminType.caption,
    lineHeight: adminSpacing.lg,
    color: adminColors.brand,
  },
});
