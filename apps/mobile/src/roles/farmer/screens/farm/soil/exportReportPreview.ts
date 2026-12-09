import type { SoilReportDownloadLink } from '../../../api/soil';

/**
 * What the Export Soil Reports screen hands the shared in-app viewer once the
 * server has generated the PDF: the (already signed) download URL, titled by
 * the generated file name. Pure so the plain-Node vitest covers it
 * (tests/farmer_document_preview.test.ts).
 */
export const EXPORT_PREVIEW_KEY = 'export-soil-report';

export function exportReportPreviewRequest(
  link: SoilReportDownloadLink,
  resolveUrl: (url: string) => string,
  fallbackTitle: string,
): { key: string; source: { url: string }; title: string } {
  const name = link.fileName.trim();
  return {
    key: EXPORT_PREVIEW_KEY,
    source: { url: resolveUrl(link.downloadUrl) },
    title: name === '' ? fallbackTitle : name,
  };
}
