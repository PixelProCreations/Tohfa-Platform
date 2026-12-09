import { describe, expect, it } from 'vitest';
// Relative import on purpose: @tohfa/mobile-ui's index pulls in React Native (see overlayLabel.test.ts).
import {
  hasPreviewableDocument,
  resolveDocumentPreview,
  type DocumentPreviewSource,
} from '../../../../packages/mobile-ui/src/documentPreviewModel';

/**
 * The shared "Preview" flow behind DocumentPreviewButton / useDocumentPreview,
 * used by every role's document surfaces (admin KYC + bank proof + invoices +
 * warehouse documents + audit report, farmer audit / soil reports, customer
 * invoice). The URL either is already on the row (a signed read URL the list
 * returned) or is fetched fresh on every tap (a short-lived signed URL).
 */

class NotFound extends Error {}
const isNotFound = (error: unknown): boolean => error instanceof NotFound;
const SIGNED = 'https://x.blob.core.windows.net/c/invoice/abc.pdf?sv=2024&sig=x';

describe('hasPreviewableDocument', () => {
  it('shows Preview for a row that carries a URL', () => {
    expect(hasPreviewableDocument({ url: SIGNED })).toBe(true);
  });

  it('hides Preview for a row with no file (null, undefined or blank URL)', () => {
    expect(hasPreviewableDocument({ url: null })).toBe(false);
    expect(hasPreviewableDocument({ url: undefined })).toBe(false);
    expect(hasPreviewableDocument({ url: '   ' })).toBe(false);
  });

  it('shows Preview for a source whose URL is minted on tap (the server decides on tap)', () => {
    expect(hasPreviewableDocument({ getUrl: () => Promise.resolve(SIGNED) })).toBe(true);
  });
});

describe('resolveDocumentPreview', () => {
  it('opens a URL that is already on the row, trimmed', async () => {
    await expect(resolveDocumentPreview({ url: ` ${SIGNED} ` })).resolves.toEqual({ kind: 'open', url: SIGNED });
  });

  it('reports noDocument for a row without a URL, without calling anything', async () => {
    await expect(resolveDocumentPreview({ url: null })).resolves.toEqual({ kind: 'noDocument' });
  });

  it('fetches a fresh URL on every tap and opens it', async () => {
    let calls = 0;
    const source: DocumentPreviewSource = {
      getUrl: () => {
        calls += 1;
        return Promise.resolve(`${SIGNED}&n=${calls}`);
      },
    };
    await expect(resolveDocumentPreview(source)).resolves.toEqual({ kind: 'open', url: `${SIGNED}&n=1` });
    await expect(resolveDocumentPreview(source)).resolves.toEqual({ kind: 'open', url: `${SIGNED}&n=2` });
  });

  it('carries contentType returned by the fetcher or declared on the source for extensionless PDF links', async () => {
    const extensionless = 'https://api.tohfa.in/v1/invoices/inv-1/download?token=abc&expires=123';
    await expect(
      resolveDocumentPreview({
        getUrl: () => Promise.resolve({ url: extensionless, contentType: 'application/pdf' }),
      }),
    ).resolves.toEqual({ kind: 'open', url: extensionless, contentType: 'application/pdf' });

    await expect(
      resolveDocumentPreview({
        getUrl: () => Promise.resolve(extensionless),
        contentType: 'application/pdf',
      }),
    ).resolves.toEqual({ kind: 'open', url: extensionless, contentType: 'application/pdf' });
  });

  it('passes the abort signal to the fetcher', async () => {
    const controller = new AbortController();
    let seen: AbortSignal | undefined;
    await resolveDocumentPreview(
      {
        getUrl: (signal) => {
          seen = signal;
          return Promise.resolve(SIGNED);
        },
      },
      { signal: controller.signal },
    );
    expect(seen).toBe(controller.signal);
  });

  it('reports noDocument when the fetcher finds no file (null / blank)', async () => {
    await expect(resolveDocumentPreview({ getUrl: () => Promise.resolve(null) })).resolves.toEqual({
      kind: 'noDocument',
    });
    await expect(resolveDocumentPreview({ getUrl: () => Promise.resolve('') })).resolves.toEqual({
      kind: 'noDocument',
    });
  });

  it('reports noDocument when the caller classifies the error as not-found (a 404: deleted or not yours)', async () => {
    await expect(
      resolveDocumentPreview({ getUrl: () => Promise.reject(new NotFound()) }, { isNotFound }),
    ).resolves.toEqual({ kind: 'noDocument' });
  });

  it('reports failed with the error for anything else, never a URL', async () => {
    const boom = new Error('500');
    await expect(
      resolveDocumentPreview({ getUrl: () => Promise.reject(boom) }, { isNotFound }),
    ).resolves.toEqual({ kind: 'failed', error: boom });
    // Without a classifier every error is a failure.
    await expect(resolveDocumentPreview({ getUrl: () => Promise.reject(new NotFound()) })).resolves.toEqual({
      kind: 'failed',
      error: expect.any(NotFound),
    });
  });

  it('reports cancelled when the screen went away while the URL was being fetched', async () => {
    const controller = new AbortController();
    const outcome = resolveDocumentPreview(
      {
        getUrl: () => {
          controller.abort();
          return Promise.resolve(SIGNED);
        },
      },
      { signal: controller.signal },
    );
    await expect(outcome).resolves.toEqual({ kind: 'cancelled' });
  });

  it('reports cancelled, not failed, when the abort makes the fetcher throw', async () => {
    const controller = new AbortController();
    const outcome = resolveDocumentPreview(
      {
        getUrl: () => {
          controller.abort();
          return Promise.reject(new Error('AbortError'));
        },
      },
      { signal: controller.signal },
    );
    await expect(outcome).resolves.toEqual({ kind: 'cancelled' });
  });

  it('reports cancelled without fetching when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    let called = false;
    const outcome = await resolveDocumentPreview(
      {
        getUrl: () => {
          called = true;
          return Promise.resolve(SIGNED);
        },
      },
      { signal: controller.signal },
    );
    expect(outcome).toEqual({ kind: 'cancelled' });
    expect(called).toBe(false);
  });
});
