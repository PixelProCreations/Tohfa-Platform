import React, { useEffect, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Image, Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { authPalette as P } from '../../../theme';
import { ICON, SP } from './constants';
import type { BlogArticle } from './data';
import { lh } from './i18n';
import { CloseIcon } from './icons';
import { styles } from './styles';
import { useArticleDetail } from './useLearningHub';
import { t } from '../../../../../i18n/farmer';

interface Props {
  article: BlogArticle | null;
  onClose: () => void;
}

export function BlogReaderModal({ article, onClose }: Props): React.JSX.Element {
  // The sheet sits at the bottom of a window that now spans the nav bar, so its
  // content must clear the inset itself.
  const insets = useSafeAreaInsets();
  // BR-269: the photo shown full size, or null. Cleared whenever the article changes.
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);
  useEffect(() => setViewerUrl(null), [article?.id]);
  const { state, retry } = useArticleDetail(article?.id ?? null);
  // The detail's cover / photos win when it has them; the list item's are the fallback.
  const detail = state.status === 'ready' ? state.article : null;
  const cover = detail?.coverImageUrl ?? article?.coverImageUrl ?? null;
  const photos = detail !== null && detail.images.length > 0 ? detail.images : (article?.images ?? []);
  // Real text once the detail is in; the snippet while loading, on error, or if the detail has no content.
  const paragraphs = state.status === 'ready' && state.paragraphs.length > 0 ? state.paragraphs : [article?.snippet ?? ''];
  return (
    <Modal
      visible={article !== null}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.blogReaderCard, { paddingBottom: Math.max(SP.s24, insets.bottom) }]}>
          <View style={styles.playerHeader}>
            <Text style={styles.playerHeaderTitle}>{lh('blog.readerTitle')}</Text>
            <TouchableOpacity style={styles.modalCloseCircle} onPress={onClose}>
              <CloseIcon size={ICON.modalClose} color={P.twGray700} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.blogReaderScroll} showsVerticalScrollIndicator={false}>
            {/* BR-269: the cover, full width above the tag and title. No cover: the reader is as before. */}
            {cover !== null ? (
              <TouchableOpacity
                testID="blogReader.coverPress"
                activeOpacity={0.88}
                onPress={() => setViewerUrl(cover)}
                accessibilityRole="imagebutton"
                accessibilityLabel={lh('blog.coverLabel')}
              >
                <Image testID="blogReader.cover" source={{ uri: cover }} style={styles.blogCoverImage} resizeMode="cover" />
              </TouchableOpacity>
            ) : null}
            <View style={styles.articleTagPill}>
              <Text style={styles.articleTagText}>{article?.tag}</Text>
            </View>
            <Text style={styles.blogReaderTitle}>{article?.title}</Text>
            <Text style={styles.blogReaderMeta}>
              {lh('blog.byline', {
                author: article?.author ?? '',
                date: article?.date ?? '',
                readTime: article?.readTime ?? '',
              })}
            </Text>

            <View style={styles.blogContentDivider} />

            {paragraphs.map((text, index) => (
              <Text key={index} style={styles.blogParagraph}>
                {text}
              </Text>
            ))}
            {state.status === 'loading' ? (
              <ActivityIndicator size="small" color={P.greenDeep1} style={styles.blogReaderLoader} />
            ) : null}
            {state.status === 'error' ? (
              <TouchableOpacity
                testID="blogReader.retry"
                style={[styles.groupActionBtn, styles.blogReaderRetry]}
                onPress={retry}
                accessibilityRole="button"
              >
                <Text style={styles.groupActionBtnText}>{t('farmer.common.retry')}</Text>
              </TouchableOpacity>
            ) : null}

            {/* BR-269: the extra photos, in order, under the body. */}
            {photos.length > 0 ? (
              <ScrollView
                testID="blogReader.gallery"
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.blogGallery}
                contentContainerStyle={styles.blogGalleryContent}
              >
                {photos.map((photo, index) => (
                  <TouchableOpacity
                    key={photo.id}
                    testID={`blogReader.photo.${index}`}
                    activeOpacity={0.88}
                    onPress={() => setViewerUrl(photo.url)}
                    accessibilityRole="imagebutton"
                    accessibilityLabel={lh('blog.photoLabel', { n: index + 1, total: photos.length })}
                  >
                    <Image
                      testID={`blogReader.photoImage.${index}`}
                      source={{ uri: photo.url }}
                      style={styles.blogGalleryPhoto}
                      resizeMode="cover"
                    />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            ) : null}
          </ScrollView>
        </View>
      </View>

      {/* BR-269: a tapped photo, full size, over the reader. */}
      <Modal
        visible={viewerUrl !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setViewerUrl(null)}
      >
        <View style={[styles.photoViewerOverlay, { paddingTop: insets.top + SP.s12, paddingBottom: insets.bottom + SP.s12 }]}>
          <TouchableOpacity
            testID="blogReader.viewer.close"
            style={[styles.modalCloseCircle, styles.photoViewerClose]}
            onPress={() => setViewerUrl(null)}
            accessibilityRole="button"
            accessibilityLabel={lh('blog.viewerClose')}
          >
            <CloseIcon size={ICON.modalClose} color={P.twGray700} />
          </TouchableOpacity>
          {viewerUrl !== null ? (
            <Image testID="blogReader.viewer.image" source={{ uri: viewerUrl }} style={styles.photoViewerImage} resizeMode="contain" />
          ) : null}
        </View>
      </Modal>
    </Modal>
  );
}
