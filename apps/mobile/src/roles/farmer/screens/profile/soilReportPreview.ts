import { getSoilTestReportReadUrl, type SoilTestRecord, type SoilTestReportReadUrl } from '../../api/soil';
import { ApiError, NetworkError } from '../../../../shell/api/client';
import type { TranslationKey } from '../../../../i18n/farmer';

/**
 * What the Soil Test screen's lab-report "Preview" button does (BR-249).
 * React-free so the plain-Node vitest can cover it
 * (tests/soil_report_preview.test.ts). Same shape as the Certifications
 * "View" flow (certificateDocument.ts): the stored upload id is private, so
 * every tap asks the server for a fresh short-lived signed URL and hands it to
 * the shared DocumentViewer, which shows an image or a PDF in-app and sends an
 * unknown type to another app (it decides from the URL's extension via
 * `viewerKindFor`).
 */

/** A row gets a Preview button only when a real report is attached. */
export function hasLabReport(test: Pick<SoilTestRecord, 'labReportUploadId'>): boolean {
  return typeof test.labReportUploadId === 'string' && test.labReportUploadId.trim() !== '';
}

/**
 * - `open`: a fresh signed URL for the DocumentViewer.
 * - `noDocument`: nothing the farmer may read (no report, no farm, or a 404 --
 *   deleted / not theirs).
 * - `failed`: anything else (server error, offline); carries the error for
 *   `reportPreviewFailureKey`, never a URL.
 * - `cancelled`: the request was aborted (screen left); show nothing.
 */
export type SoilReportOutcome =
  | { kind: 'open'; url: string }
  | { kind: 'noDocument' }
  | { kind: 'failed'; error: unknown }
  | { kind: 'cancelled' };

export async function resolveSoilReport(
  test: Pick<SoilTestRecord, 'id' | 'plotId' | 'labReportUploadId'>,
  farmId: string,
  fetchReadUrl: (
    farmId: string,
    plotId: string,
    testId: string,
    signal?: AbortSignal,
  ) => Promise<SoilTestReportReadUrl> = getSoilTestReportReadUrl,
  signal?: AbortSignal,
): Promise<SoilReportOutcome> {
  if (!farmId || !hasLabReport(test)) return { kind: 'noDocument' };
  try {
    const { readUrl } = await fetchReadUrl(farmId, test.plotId, test.id, signal);
    if (signal?.aborted) return { kind: 'cancelled' };
    return { kind: 'open', url: readUrl };
  } catch (error) {
    if (signal?.aborted) return { kind: 'cancelled' };
    if (error instanceof ApiError && error.problem.status === 404) return { kind: 'noDocument' };
    return { kind: 'failed', error };
  }
}

/** The dialog message for a failed Preview: offline gets its own hint; nothing raw is ever shown. */
export function reportPreviewFailureKey(error: unknown): TranslationKey {
  return error instanceof NetworkError
    ? 'farmer.profile.soil.reportPreview.offline'
    : 'farmer.profile.soil.reportPreview.failedBody';
}
