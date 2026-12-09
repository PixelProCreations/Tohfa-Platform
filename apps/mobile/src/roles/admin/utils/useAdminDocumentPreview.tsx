/**
 * The admin's "Preview" (eye) button and its state, on the shared
 * DocumentPreviewButton / useDocumentPreview from @tohfa/mobile-ui: images and
 * PDFs open in the in-app viewer, any other file type is offered to another
 * app from inside the viewer. Every tap resolves the source again, so a signed
 * URL that expired since the screen loaded is never reused.
 *
 * The copy and the error decisions are in ./documentPreview.ts (Node-tested).
 * By default every problem is an Alert, the way most admin screens report a
 * failed action; a screen that shows its errors inline passes its own
 * onNoDocument / onFailed. The "could not open in another app" problem always
 * alerts: it happens inside the full-screen viewer, over any inline text.
 */
import React from 'react';
import { Alert, type StyleProp, type ViewStyle } from 'react-native';
import { DocumentPreviewButton, Icon, useDocumentPreview, type DocumentPreview } from '@tohfa/mobile-ui';
import { t } from '../i18n';
import { adminColors } from '../theme';
import {
  ADMIN_DOCUMENT_PREVIEW_KEYS as K,
  adminDocumentPreviewFailedKey,
  adminDocumentViewerLabels,
  isAdminDocumentNotFound,
} from './documentPreview';

export interface AdminDocumentPreviewOptions {
  /** Nothing to show (no file, or a 404). Default: an Alert. */
  onNoDocument?: (() => void) | undefined;
  /** The URL could not be fetched. Default: an Alert with adminErrorKey's message. */
  onFailed?: ((error: unknown) => void) | undefined;
  /** Whether an error means "no such file". Default: an admin API 404. */
  isNotFound?: ((error: unknown) => boolean) | undefined;
}

function alertNoDocument(): void {
  Alert.alert(t(K.noDocumentTitle), t(K.noDocumentBody));
}

function alertFailed(error: unknown): void {
  Alert.alert(t(K.failedTitle), t(adminDocumentPreviewFailedKey(error)));
}

function alertOpenFailed(): void {
  Alert.alert(t(K.openFailedTitle), t(K.openFailedBody));
}

/** useDocumentPreview with the admin catalogue's copy and the admin API's 404. Render `.viewer` once in the screen. */
export function useAdminDocumentPreview(options: AdminDocumentPreviewOptions = {}): DocumentPreview {
  return useDocumentPreview({
    viewerLabels: adminDocumentViewerLabels,
    isNotFound: options.isNotFound ?? isAdminDocumentNotFound,
    onNoDocument: options.onNoDocument ?? alertNoDocument,
    onFailed: options.onFailed ?? alertFailed,
    onOpenFailed: alertOpenFailed,
  });
}

export interface AdminDocumentPreviewButtonProps {
  /** The screen's preview state (useAdminDocumentPreview). */
  preview: Pick<DocumentPreview, 'openingKey'>;
  /** This row's key: its button spins while this key resolves. */
  previewKey: string;
  /** The document's name, for the screen reader ("Preview <title>"). */
  title: string;
  onPress: () => void;
  /** Off for a reason of the screen's own (no permission, wrong status). */
  disabled?: boolean | undefined;
  style?: StyleProp<ViewStyle> | undefined;
  testID?: string | undefined;
}

/**
 * The eye "Preview" button in the admin accent. Spins on its own row while the
 * URL resolves; every other Preview on the screen is disabled meanwhile.
 */
export function AdminDocumentPreviewButton({
  preview,
  previewKey,
  title,
  onPress,
  disabled = false,
  style,
  testID,
}: AdminDocumentPreviewButtonProps): React.JSX.Element {
  const busy = preview.openingKey === previewKey;
  return (
    <DocumentPreviewButton
      label={t(K.button)}
      accessibilityLabel={t(K.a11y, { title })}
      busyAccessibilityLabel={t(K.opening, { title })}
      color={adminColors.brand}
      busy={busy}
      disabled={disabled || (preview.openingKey !== null && !busy)}
      onPress={onPress}
      {...(style !== undefined ? { style } : {})}
      {...(testID !== undefined ? { testID } : {})}
    />
  );
}

/** The eye glyph of the Preview action, for an icon-only slot such as a header button. */
export function AdminPreviewIcon({ color = adminColors.onBrand }: { color?: string | undefined }): React.JSX.Element {
  return <Icon name="visibility" color={color} />;
}
