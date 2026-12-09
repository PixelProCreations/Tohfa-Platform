import { describe, expect, it } from 'vitest';
import { ApiError, NetworkError } from '../../../shell/api/client';
import {
  farmerDocumentViewerLabels,
  isFarmerNotFound,
  previewFailureKey,
} from '../utils/documentPreview';
import { exportReportPreviewRequest } from '../screens/farm/soil/exportReportPreview';

const fakeT = (key: string, params?: Record<string, unknown>): string =>
  params === undefined ? key : `${key}|${JSON.stringify(params)}`;

function apiError(status: number): ApiError {
  return new ApiError({ type: 'about:blank', title: 'x', status } as never);
}

describe('farmerDocumentViewerLabels', () => {
  it('maps every viewer label onto the shared farmer.documentViewer.* keys', () => {
    const labels = farmerDocumentViewerLabels('Audit report', fakeT as never);
    expect(labels.title).toBe('Audit report');
    expect(labels.close).toBe('farmer.common.close');
    expect(labels.retry).toBe('farmer.common.retry');
    expect(labels.externalBody).toBe('farmer.documentViewer.externalBody');
    expect(labels.openExternal).toBe('farmer.documentViewer.openExternal');
    expect(labels.loadFailed).toBe('farmer.documentViewer.loadFailed');
    expect(labels.loading).toBe('farmer.documentViewer.loading');
    expect(labels.openInAnotherApp).toBe('farmer.documentViewer.openInAnotherApp');
    expect(labels.imageDescription).toContain('farmer.documentViewer.imageDescription');
    expect(labels.imageDescription).toContain('Audit report');
    expect(labels.pageOf?.(2, 5)).toContain('farmer.documentViewer.pageOf');
    expect(labels.pageOf?.(2, 5)).toContain('"page":2');
  });
});

describe('isFarmerNotFound', () => {
  it('is true only for an ApiError with status 404', () => {
    expect(isFarmerNotFound(apiError(404))).toBe(true);
    expect(isFarmerNotFound(apiError(500))).toBe(false);
    expect(isFarmerNotFound(new Error('x'))).toBe(false);
    expect(isFarmerNotFound(null)).toBe(false);
  });
});

describe('previewFailureKey', () => {
  it('uses the offline hint for a NetworkError and the generic body otherwise', () => {
    expect(previewFailureKey(new NetworkError(null))).toBe('farmer.documentPreview.offline');
    expect(previewFailureKey(apiError(500))).toBe('farmer.documentPreview.failedBody');
    expect(previewFailureKey(new Error('x'))).toBe('farmer.documentPreview.failedBody');
  });
});

describe('exportReportPreviewRequest', () => {
  it('opens the generated PDF from its resolved URL, titled by file name', () => {
    const req = exportReportPreviewRequest(
      { downloadUrl: '/files/r.pdf', fileName: 'soil-report.pdf', expiresAt: 1 },
      (u) => `https://api.test${u}`,
      'Soil report',
    );
    expect(req).toEqual({
      key: 'export-soil-report',
      source: { url: 'https://api.test/files/r.pdf' },
      title: 'soil-report.pdf',
    });
  });
  it('falls back to the supplied title when the file name is blank', () => {
    const req = exportReportPreviewRequest(
      { downloadUrl: '/f.pdf', fileName: '  ', expiresAt: 1 },
      (u) => u,
      'Soil report',
    );
    expect(req.title).toBe('Soil report');
  });
});
