import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet } from 'react-native';
import { useTheme } from './theme';
import { ModalSafeArea } from './ModalSafeArea';
import { DocumentViewer, type DocumentViewerLabels } from './DocumentViewer';
import { resolveDocumentPreview, type DocumentPreviewSource } from './documentPreviewModel';

export interface UseDocumentPreviewOptions {
  /** The viewer's copy for a document with this title (from the role's own i18n catalogue). */
  viewerLabels: (title: string) => DocumentViewerLabels;
  /** Whether a fetcher error means "no such file" (a 404: deleted / not yours), e.g. `ApiError` with status 404. */
  isNotFound?: ((error: unknown) => boolean) | undefined;
  /** No file to show. The screen shows its own message. */
  onNoDocument: () => void;
  /** The URL could not be fetched. The screen shows its own message; nothing raw is shown. */
  onFailed: (error: unknown) => void;
  /** The viewer could not hand the file to another app. */
  onOpenFailed: () => void;
}

export interface DocumentPreviewRequest {
  /** Identifies the row whose button shows the spinner (e.g. the document / invoice id). */
  key: string;
  source: DocumentPreviewSource;
  /** Optional MIME content type hint when the signed URL has no extension. */
  contentType?: string | null | undefined;
  /** Viewer header title. */
  title: string;
}

export interface DocumentPreview {
  /** Resolve the URL (fetching a fresh signed one if the source mints it) and show the viewer. Ignored while one is opening. */
  open: (request: DocumentPreviewRequest) => void;
  /** The key being resolved, or null. Its button shows a spinner; every Preview is disabled meanwhile. */
  openingKey: string | null;
  /** Render this once, anywhere in the screen: the full-screen viewer modal, or null. */
  viewer: React.JSX.Element | null;
}

/**
 * One screen's "Preview" state, generalising the soil lab report flow
 * (SoilTestScreen): a spinner on the tapped row while the URL resolves, the
 * shared DocumentViewer in a full-screen modal (images and PDFs in-app,
 * anything else offered to another app from inside the viewer), and the
 * request aborted if the screen goes away. The decisions are in
 * documentPreviewModel.ts (Node-tested); this hook only holds React state.
 *
 * A signed URL is never cached here: every tap resolves the source again, so
 * an expired one is never reused.
 */
export function useDocumentPreview(options: UseDocumentPreviewOptions): DocumentPreview {
  const theme = useTheme();
  // The latest callbacks, so `open` stays stable across renders.
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const openingRef = useRef<string | null>(null);
  const [shown, setShown] = useState<{ url: string; contentType?: string; title: string } | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const open = useCallback(({ key, source, contentType, title }: DocumentPreviewRequest) => {
    if (openingRef.current !== null) return;
    const controller = new AbortController();
    request.current = controller;
    openingRef.current = key;
    setOpeningKey(key);
    void resolveDocumentPreview(source, {
      signal: controller.signal,
      isNotFound: optionsRef.current.isNotFound,
    }).then((outcome) => {
      if (controller.signal.aborted) return;
      openingRef.current = null;
      setOpeningKey(null);
      switch (outcome.kind) {
        case 'open': {
          const resolvedType = outcome.contentType ?? (typeof contentType === 'string' && contentType.trim() !== '' ? contentType.trim() : undefined);
          setShown(resolvedType === undefined ? { url: outcome.url, title } : { url: outcome.url, contentType: resolvedType, title });
          return;
        }
        case 'noDocument':
          optionsRef.current.onNoDocument();
          return;
        case 'failed':
          optionsRef.current.onFailed(outcome.error);
          return;
        case 'cancelled':
          return;
      }
    });
  }, []);

  const close = (): void => setShown(null);

  const viewer =
    shown === null ? null : (
      <Modal
        visible
        animationType="slide"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={close}
      >
        <ModalSafeArea style={[styles.modal, { backgroundColor: theme.colors.white }]}>
          <DocumentViewer
            url={shown.url}
            contentType={shown.contentType}
            labels={options.viewerLabels(shown.title)}
            onClose={close}
            onOpenFailed={options.onOpenFailed}
          />
        </ModalSafeArea>
      </Modal>
    );

  return { open, openingKey, viewer };
}

const styles = StyleSheet.create({
  modal: { flex: 1 },
});
