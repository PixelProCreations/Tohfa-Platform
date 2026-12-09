import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TurboModuleRegistry,
  View,
} from 'react-native';
import type { TurboModule } from 'react-native';
import type PdfComponentType from 'react-native-pdf';
import type BlobUtilType from 'react-native-blob-util';
import { useTheme } from './theme';
import { Icon } from './Icon';
import { Button } from './Button';
import { isOpenableDocumentUrl } from './documentKind';
import { isSuccessfulDownload, pdfCachePath, viewerKindFor } from './documentViewerModel';

export interface DocumentViewerLabels {
  /** Header title, e.g. the certificate's name. */
  title: string;
  /** Accessibility label of the header close button. */
  close: string;
  /** Body text for a file the app cannot show itself (unknown type, or a build without the PDF viewer). */
  externalBody: string;
  /** Button that hands the file to another app (browser / PDF reader). */
  openExternal: string;
  /** Shown when an image or PDF fails to load (expired / unreadable URL, offline). */
  loadFailed: string;
  retry: string;
  /** Accessibility label of the image itself. */
  imageDescription: string;
  /** Accessibility label of the spinner while a PDF downloads. Falls back to `title`. */
  loading?: string;
  /** Fallback button on a PDF that failed to load in-app. Falls back to `openExternal`. */
  openInAnotherApp?: string;
  /** The PDF page indicator, e.g. "Page 2 of 5". Falls back to the language-neutral "2 / 5". */
  pageOf?: (page: number, total: number) => string;
}

export interface DocumentViewerProps {
  url: string;
  contentType?: string | null | undefined;
  labels: DocumentViewerLabels;
  onClose: () => void;
  /**
   * Called when the URL cannot be handed to another app (not http(s), no app
   * installed, or Linking failed). The screen shows its own message for it;
   * this component holds no user-facing copy of its own.
   */
  onOpenFailed: () => void;
}

// Type-only imports: erased at compile time, so neither library is loaded
// until getPdfSupport() requires it.
type PdfComponent = typeof PdfComponentType;
type BlobUtil = typeof BlobUtilType;

interface PdfSupport {
  Pdf: PdfComponent;
  BlobUtil: BlobUtil;
}

let pdfSupport: PdfSupport | null | undefined;

/**
 * The native PDF viewer (react-native-pdf + react-native-blob-util), or null
 * when this binary does not contain it.
 *
 * Loaded lazily, and only checked, never assumed: the JS bundle can be newer
 * than the installed APK / IPA (a Metro reload before the native rebuild that
 * these two libraries need). blob-util looks its TurboModule up with
 * `TurboModuleRegistry.get`, so a missing native side is a null here, not a
 * crash; both libraries ship in the same native rebuild, so blob-util's
 * presence stands for both. Without it a PDF falls back to "open in another
 * app", exactly as before the libraries were added.
 */
function getPdfSupport(): PdfSupport | null {
  if (pdfSupport !== undefined) return pdfSupport;
  try {
    if (TurboModuleRegistry.get<TurboModule>('ReactNativeBlobUtil') == null) {
      pdfSupport = null;
    } else {
      /* eslint-disable @typescript-eslint/no-require-imports -- lazy on purpose, see the docblock */
      const Pdf = (require('react-native-pdf') as { default: PdfComponent }).default;
      const BlobUtil = (require('react-native-blob-util') as { default: BlobUtil }).default;
      /* eslint-enable @typescript-eslint/no-require-imports */
      pdfSupport = { Pdf, BlobUtil };
    }
  } catch {
    pdfSupport = null;
  }
  return pdfSupport;
}

/**
 * Full-screen viewer for an uploaded document (a certificate, a soil-test
 * report, a farm document).
 *
 * - Images render in-app, scaled to fit, with a loading spinner and a retry.
 * - PDFs render in-app (react-native-pdf): the file is downloaded straight
 *   from the signed URL into the app cache (react-native-blob-util; the URL is
 *   never sent anywhere else), shown with paging, pinch / double-tap zoom and
 *   a page indicator, and deleted when the viewer closes. A failed download or
 *   an unreadable file shows Retry plus "open in another app".
 * - Unknown types, and PDFs on a build without the native viewer, are handed
 *   to another app with `Linking.openURL`.
 * - Only absolute http(s) URLs are ever loaded or opened (`viewerKindFor`,
 *   `isOpenableDocumentUrl`), so a stored value can never launch an `intent:` /
 *   `file:` / `javascript:` URL.
 *
 * The signed URL expires (15 minutes). Retry fetches the same URL again, so a
 * download that fails after expiry keeps failing; closing the viewer and
 * tapping View / Preview again asks the server for a fresh URL.
 *
 * Render it as a route screen (inside the app root, which reserves the system
 * bars) or inside `ModalSafeArea` when it is shown in a `<Modal>`.
 */
export function DocumentViewer({ url, contentType, labels, onClose, onOpenFailed }: DocumentViewerProps): React.JSX.Element {
  const theme = useTheme();
  const support = getPdfSupport();
  const kind = viewerKindFor({ url, contentType, inlinePdfAvailable: support !== null });
  const openable = isOpenableDocumentUrl(url);
  const [imageState, setImageState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  // Bumped by Retry so <Image> drops its failed request and fetches again.
  const [attempt, setAttempt] = useState(0);

  const openExternally = async (): Promise<void> => {
    if (!openable) {
      onOpenFailed();
      return;
    }
    try {
      await Linking.openURL(url);
    } catch {
      onOpenFailed();
    }
  };

  const bodyText = {
    color: theme.colors.onSurfaceVariant ?? theme.colors.onSurface,
    fontSize: theme.typography.body,
    lineHeight: Math.round(theme.typography.body * theme.lineHeights.body),
  };

  let body: React.JSX.Element;
  if (kind === 'image') {
    body = (
      <View style={styles.body}>
        {imageState !== 'failed' ? (
          <Image
            key={attempt}
            source={{ uri: url }}
            style={styles.image}
            resizeMode="contain"
            accessible
            accessibilityRole="image"
            accessibilityLabel={labels.imageDescription}
            onLoad={() => setImageState('loaded')}
            onError={() => setImageState('failed')}
          />
        ) : null}
        {imageState === 'loading' ? (
          <View style={[StyleSheet.absoluteFill, styles.centered]} pointerEvents="none">
            <ActivityIndicator color={theme.colors.primary} size="large" />
          </View>
        ) : null}
        {imageState === 'failed' ? (
          <View style={[styles.centered, styles.fill, { padding: theme.spacing.xl, gap: theme.spacing.lg }]}>
            <Icon name="broken_image" color={theme.colors.danger} />
            <Text style={[bodyText, styles.centerText]} accessibilityRole="alert">
              {labels.loadFailed}
            </Text>
            <Button
              title={labels.retry}
              variant="outline"
              onPress={() => {
                setImageState('loading');
                setAttempt((n) => n + 1);
              }}
            />
          </View>
        ) : null}
      </View>
    );
  } else if (kind === 'pdf-inline' && support !== null) {
    body = (
      <PdfBody
        key={attempt}
        url={url}
        support={support}
        labels={labels}
        onRetry={() => setAttempt((n) => n + 1)}
        onOpenExternally={() => void openExternally()}
      />
    );
  } else {
    body = (
      <View style={[styles.centered, styles.fill, { padding: theme.spacing.xl, gap: theme.spacing.lg }]}>
        <Icon name="description" color={theme.colors.primary} />
        <Text style={[bodyText, styles.centerText]}>{labels.externalBody}</Text>
        <Button title={labels.openExternal} onPress={() => void openExternally()} />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.surfaceVariant ?? theme.colors.surface }]}>
      <View
        style={[
          styles.header,
          {
            backgroundColor: theme.colors.white,
            borderBottomColor: theme.colors.grey100 ?? theme.colors.surface,
            paddingHorizontal: theme.spacing.lg,
            paddingVertical: theme.spacing.md,
            gap: theme.spacing.md,
          },
        ]}
      >
        <Text
          style={[
            styles.title,
            {
              color: theme.colors.onSurface,
              fontSize: theme.typography.bodyLarge,
              fontWeight: theme.weights.bold,
            },
          ]}
          numberOfLines={2}
          accessibilityRole="header"
        >
          {labels.title}
        </Text>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={labels.close}
          style={[styles.closeButton, { width: theme.minTouchTarget, height: theme.minTouchTarget }]}
        >
          <Icon name="close" color={theme.colors.onSurface} />
        </Pressable>
      </View>
      {body}
    </View>
  );
}

type PdfState = { status: 'downloading' } | { status: 'ready'; path: string } | { status: 'failed' };

/** Unique per open, so two viewers (or a retry racing a slow delete) never share a file. */
function newNonce(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface PdfBodyProps {
  url: string;
  support: PdfSupport;
  labels: DocumentViewerLabels;
  /** Remounts this component (new key), which deletes the old file and downloads again. */
  onRetry: () => void;
  onOpenExternally: () => void;
}

function PdfBody({ url, support, labels, onRetry, onOpenExternally }: PdfBodyProps): React.JSX.Element {
  const theme = useTheme();
  const { Pdf, BlobUtil } = support;
  const [state, setState] = useState<PdfState>({ status: 'downloading' });
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    let active = true;
    let path: string;
    try {
      path = pdfCachePath(BlobUtil.fs.dirs.CacheDir, newNonce());
    } catch {
      setState({ status: 'failed' });
      return undefined;
    }
    const removeFile = (): void => {
      BlobUtil.fs.unlink(path).catch(() => undefined);
    };

    // A direct GET to the storage host, written to our own cache file. Not
    // react-native-pdf's own `source={{ uri }}` download: that one names the
    // file after a hash of the URL, never deletes it, and defaults
    // `trustAllCerts` to true. blob-util's `trusty` stays at its default
    // (false), so the server certificate is verified.
    const task = BlobUtil.config({ path }).fetch('GET', url);
    task
      .then((response) => {
        if (!active) return;
        if (isSuccessfulDownload(response.respInfo.status)) {
          setState({ status: 'ready', path });
        } else {
          removeFile();
          setState({ status: 'failed' });
        }
      })
      .catch(() => {
        if (!active) return;
        removeFile();
        setState({ status: 'failed' });
      });

    // Closing the viewer (unmount) or Retry (remount): stop the download and
    // delete the file, so a farmer's document never outlives the viewer.
    return () => {
      active = false;
      task.cancel().catch(() => undefined);
      removeFile();
    };
  }, [url, BlobUtil]);

  const bodyText = {
    color: theme.colors.onSurfaceVariant ?? theme.colors.onSurface,
    fontSize: theme.typography.body,
    lineHeight: Math.round(theme.typography.body * theme.lineHeights.body),
  };

  const spinner = (
    <ActivityIndicator
      color={theme.colors.primary}
      size="large"
      accessibilityLabel={labels.loading ?? labels.title}
    />
  );

  if (state.status === 'failed') {
    return (
      <View style={[styles.centered, styles.fill, { padding: theme.spacing.xl, gap: theme.spacing.lg }]}>
        <Icon name="description" color={theme.colors.danger} />
        <Text style={[bodyText, styles.centerText]} accessibilityRole="alert">
          {labels.loadFailed}
        </Text>
        <Button title={labels.retry} variant="outline" onPress={onRetry} />
        <Button title={labels.openInAnotherApp ?? labels.openExternal} onPress={onOpenExternally} />
      </View>
    );
  }

  if (state.status === 'downloading') {
    return <View style={[styles.centered, styles.fill]}>{spinner}</View>;
  }

  const pageText = total > 0 ? (labels.pageOf ? labels.pageOf(page, total) : `${page} / ${total}`) : null;

  return (
    <View style={styles.body}>
      <Pdf
        source={{ uri: `file://${state.path}` }}
        style={[styles.fill, { backgroundColor: theme.colors.surfaceVariant ?? theme.colors.surface }]}
        trustAllCerts={false}
        enablePaging
        enableDoubleTapZoom
        minScale={1}
        maxScale={4}
        renderActivityIndicator={() => spinner}
        onLoadComplete={(numberOfPages) => setTotal(numberOfPages)}
        onPageChanged={(current, numberOfPages) => {
          setPage(current);
          setTotal(numberOfPages);
        }}
        // A file that downloaded but cannot be parsed (truncated, not a PDF).
        onError={() => setState({ status: 'failed' })}
      />
      {pageText !== null ? (
        <View style={[styles.pageIndicatorRow, { bottom: theme.spacing.lg }]} pointerEvents="none">
          <Text
            style={{
              color: theme.colors.white,
              backgroundColor: theme.colors.onSurface,
              fontSize: theme.typography.bodySmall,
              fontWeight: theme.weights.semibold,
              paddingHorizontal: theme.spacing.md,
              paddingVertical: theme.spacing.xs,
              borderRadius: theme.radius.pill,
              overflow: 'hidden',
            }}
            accessibilityLiveRegion="polite"
          >
            {pageText}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { flex: 1 },
  closeButton: { alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1 },
  image: { flex: 1, width: '100%' },
  fill: { flex: 1 },
  centered: { alignItems: 'center', justifyContent: 'center' },
  centerText: { textAlign: 'center' },
  pageIndicatorRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
});
