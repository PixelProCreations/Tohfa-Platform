import { describe, expect, it } from 'vitest';
// Relative import on purpose: @tohfa/mobile-ui's index pulls in React Native (see overlayLabel.test.ts).
import {
  isSuccessfulDownload,
  pdfCachePath,
  viewerKindFor,
} from '../../../../../../packages/mobile-ui/src/documentViewerModel';

const SIGNED_PDF = 'https://x.blob.core.windows.net/c/certificate/abc.pdf?sv=2024&se=2026-12-07T10%3A15&sig=Zm9v.png';
const SIGNED_PNG = 'https://x.blob.core.windows.net/c/certificate/abc.png?sv=2024&sig=a.pdf';

describe('viewerKindFor', () => {
  it('renders a PDF inline when the native PDF viewer is in this build', () => {
    expect(viewerKindFor({ url: SIGNED_PDF, inlinePdfAvailable: true })).toBe('pdf-inline');
    expect(viewerKindFor({ url: 'http://10.0.2.2:3000/storage/soil/abc.PDF', inlinePdfAvailable: true })).toBe(
      'pdf-inline',
    );
  });

  it('hands a PDF to another app when this build has no native PDF viewer (an APK from before the rebuild)', () => {
    expect(viewerKindFor({ url: SIGNED_PDF, inlinePdfAvailable: false })).toBe('external');
  });

  it('takes the type from the URL path only, never from the signed query string', () => {
    // `?sig=...png` must not turn a PDF into an image, nor `?sig=a.pdf` an image into a PDF.
    expect(viewerKindFor({ url: SIGNED_PDF, inlinePdfAvailable: true })).toBe('pdf-inline');
    expect(viewerKindFor({ url: SIGNED_PNG, inlinePdfAvailable: true })).toBe('image');
  });

  it('renders an image in-app whether or not the PDF viewer exists', () => {
    expect(viewerKindFor({ url: SIGNED_PNG, inlinePdfAvailable: false })).toBe('image');
    expect(viewerKindFor({ url: 'https://cdn.tohfa.in/docs/cert.JPG', inlinePdfAvailable: true })).toBe('image');
  });

  it('sends an unknown type to the "open in another app" fallback', () => {
    expect(viewerKindFor({ url: 'https://cdn.tohfa.in/docs/abc.docx', inlinePdfAvailable: true })).toBe('external');
    expect(viewerKindFor({ url: 'https://cdn.tohfa.in/docs/abc', inlinePdfAvailable: true })).toBe('external');
  });

  it('uses contentType to open extensionless invoice and audit report links inline before falling back to extension', () => {
    expect(
      viewerKindFor({
        url: 'https://api.tohfa.in/v1/invoices/123/download?token=abc&expires=1',
        contentType: 'application/pdf',
        inlinePdfAvailable: true,
      }),
    ).toBe('pdf-inline');
    expect(
      viewerKindFor({
        url: 'https://api.tohfa.in/v1/admin/audits/123/report?variant=agency&token=abc',
        contentType: 'image/png',
        inlinePdfAvailable: true,
      }),
    ).toBe('image');
    expect(
      viewerKindFor({
        url: 'https://api.tohfa.in/v1/invoices/123/download?token=abc&expires=1',
        contentType: 'application/pdf',
        inlinePdfAvailable: false,
      }),
    ).toBe('external');
  });

  it('never loads a non-http(s) URL in-app, even with a PDF or image extension', () => {
    for (const url of ['file:///sdcard/a.pdf', 'content://media/a.pdf', '/storage/a.pdf', 'javascript:alert(1)//a.png', '']) {
      expect(viewerKindFor({ url, inlinePdfAvailable: true })).toBe('external');
    }
  });
});

describe('pdfCachePath', () => {
  it('names the cached copy from a nonce inside the app cache directory', () => {
    expect(pdfCachePath('/data/user/0/in.tohfa.mobile/cache', 'k3x9a-1')).toBe(
      '/data/user/0/in.tohfa.mobile/cache/tohfa-document-k3x9a-1.pdf',
    );
    // A trailing slash on the cache dir does not double up.
    expect(pdfCachePath('/var/mobile/Caches/', 'abc')).toBe('/var/mobile/Caches/tohfa-document-abc.pdf');
  });

  it('refuses a nonce that could escape the cache directory or carry a URL', () => {
    for (const nonce of ['', '../x', 'a/b', 'a\\b', 'https://x/y.pdf?sig=1', 'a.pdf', 'a b']) {
      expect(() => pdfCachePath('/cache', nonce)).toThrow();
    }
  });

  it('refuses an empty cache directory rather than writing to the filesystem root', () => {
    expect(() => pdfCachePath('', 'abc')).toThrow();
  });
});

describe('isSuccessfulDownload', () => {
  it('accepts only a 2xx response', () => {
    expect(isSuccessfulDownload(200)).toBe(true);
    expect(isSuccessfulDownload(206)).toBe(true);
  });

  it('rejects an expired / forbidden signed URL and every other non-2xx, so its error body is never shown as a PDF', () => {
    for (const status of [403, 404, 410, 500, 302, 199, 0]) {
      expect(isSuccessfulDownload(status)).toBe(false);
    }
  });

  it('rejects a response with no status', () => {
    expect(isSuccessfulDownload(undefined)).toBe(false);
  });
});
