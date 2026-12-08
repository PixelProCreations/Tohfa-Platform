import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKeychainMock } from '../../../tests/mocks/keychainMock';

// api/soil.ts -> shell/api/client.ts -> tokenStorage imports react-native-keychain (same mock and
// reason as certification_document.test.ts).
vi.mock('react-native-keychain', () => createKeychainMock());

import { getSoilTestReportReadUrl } from '../api/soil';
import {
  hasLabReport,
  reportPreviewFailureKey,
  resolveSoilReport,
} from '../screens/profile/soilReportPreview';
import { ApiError, NetworkError, setAccessToken } from '../../../shell/api/client';
// Relative import on purpose: @tohfa/mobile-ui's index pulls in React Native (see documentKind.test.ts).
import { documentKind } from '../../../../../../packages/mobile-ui/src/documentKind';

const FARM_ID = '0b6f2c1e-1111-4222-8333-444455556666';
const PLOT_ID = '1c7a3d2f-2222-4333-8444-555566667777';
const TEST_ID = '2d8b4e30-3333-4444-8555-666677778888';
const UPLOAD_ID = '3e9c5f41-4444-4555-8666-777788889999';
const SIGNED_PDF =
  'http://localhost:3000/storage/soil-test-report/r.pdf?expires=2026-12-07T07%3A15%3A00.000Z&sig=' + 'a'.repeat(64);
const SIGNED_JPG =
  'http://localhost:3000/storage/soil-test-report/r.jpg?expires=2026-12-07T07%3A15%3A00.000Z&sig=' + 'b'.repeat(64);

const withReport = { id: TEST_ID, plotId: PLOT_ID, labReportUploadId: UPLOAD_ID };
const withoutReport = { id: TEST_ID, plotId: PLOT_ID, labReportUploadId: null };

function respond(status: number, body: unknown): typeof fetch {
  return vi.fn(async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
    }),
  ) as unknown as typeof fetch;
}

const problem = (status: number, code: string) => ({ type: 'about:blank', title: code, status, code });

describe('BR-249: previewing a soil test lab report', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setAccessToken(null);
  });
  afterEach(() => setAccessToken(null));

  it('BR-249: only a test with an attached report gets a Preview button', () => {
    expect(hasLabReport(withReport)).toBe(true);
    expect(hasLabReport(withoutReport)).toBe(false);
    expect(hasLabReport({ labReportUploadId: '' })).toBe(false);
    expect(hasLabReport({ labReportUploadId: '   ' })).toBe(false);
  });

  it('BR-249: getSoilTestReportReadUrl calls GET /farms/{farmId}/plots/{plotId}/soil-tests/{testId}/report', async () => {
    const fetchMock = respond(200, { readUrl: SIGNED_PDF, expiresAt: '2026-12-07T07:15:00.000Z' });
    global.fetch = fetchMock;

    await expect(getSoilTestReportReadUrl(FARM_ID, PLOT_ID, TEST_ID)).resolves.toEqual({
      readUrl: SIGNED_PDF,
      expiresAt: '2026-12-07T07:15:00.000Z',
    });
    const [url, init] = (fetchMock as unknown as { mock: { calls: [string, RequestInit | undefined][] } }).mock
      .calls[0]!;
    expect(String(url)).toMatch(new RegExp(`/farms/${FARM_ID}/plots/${PLOT_ID}/soil-tests/${TEST_ID}/report$`));
    expect((init?.method ?? 'GET').toUpperCase()).toBe('GET');
  });

  it('BR-249: a 200 without a usable http(s) readUrl is an ApiError, never a URL handed to the viewer', async () => {
    for (const body of [{}, { readUrl: '' }, { readUrl: 'javascript:alert(1)', expiresAt: 'x' }, null]) {
      global.fetch = respond(200, body);
      await expect(getSoilTestReportReadUrl(FARM_ID, PLOT_ID, TEST_ID)).rejects.toBeInstanceOf(ApiError);
    }
  });

  it('BR-249: each Preview tap asks the server again (no cached, possibly expired, signed URL)', async () => {
    const fetchMock = respond(200, { readUrl: SIGNED_PDF, expiresAt: '2026-12-07T07:15:00.000Z' });
    global.fetch = fetchMock;
    await resolveSoilReport(withReport, FARM_ID);
    await resolveSoilReport(withReport, FARM_ID);
    expect((fetchMock as unknown as { mock: { calls: unknown[] } }).mock.calls).toHaveLength(2);
  });

  it('BR-249: resolveSoilReport opens the signed URL; a PDF and an image keep their viewer kind', async () => {
    const pdf = await resolveSoilReport(withReport, FARM_ID, async () => ({ readUrl: SIGNED_PDF, expiresAt: 'x' }));
    expect(pdf).toEqual({ kind: 'open', url: SIGNED_PDF });
    expect(documentKind(SIGNED_PDF)).toBe('pdf');

    const img = await resolveSoilReport(withReport, FARM_ID, async () => ({ readUrl: SIGNED_JPG, expiresAt: 'x' }));
    expect(img).toEqual({ kind: 'open', url: SIGNED_JPG });
    expect(documentKind(SIGNED_JPG)).toBe('image');
  });

  it('BR-249: it asks for the report of exactly this test, on its own plot and the resolved farm', async () => {
    const fetchReadUrl = vi.fn(async () => ({ readUrl: SIGNED_PDF, expiresAt: 'x' }));
    await resolveSoilReport(withReport, FARM_ID, fetchReadUrl);
    expect(fetchReadUrl).toHaveBeenCalledWith(FARM_ID, PLOT_ID, TEST_ID, undefined);
  });

  it('BR-249: no attached report, or no farm, is noDocument and never calls the server', async () => {
    const fetchReadUrl = vi.fn(async () => ({ readUrl: SIGNED_PDF, expiresAt: 'x' }));
    await expect(resolveSoilReport(withoutReport, FARM_ID, fetchReadUrl)).resolves.toEqual({ kind: 'noDocument' });
    await expect(resolveSoilReport(withReport, '', fetchReadUrl)).resolves.toEqual({ kind: 'noDocument' });
    expect(fetchReadUrl).not.toHaveBeenCalled();
  });

  it('BR-249: a 404 (report gone / not yours) is noDocument', async () => {
    global.fetch = respond(404, problem(404, 'NOT_FOUND'));
    await expect(resolveSoilReport(withReport, FARM_ID)).resolves.toEqual({ kind: 'noDocument' });
  });

  it('BR-249: a server error or offline is failed, carrying the error and never a URL', async () => {
    global.fetch = respond(500, problem(500, 'INTERNAL'));
    const serverFailure = await resolveSoilReport(withReport, FARM_ID);
    expect(serverFailure.kind).toBe('failed');
    expect(JSON.stringify(serverFailure)).not.toContain('http');

    global.fetch = vi.fn(async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    const offline = await resolveSoilReport(withReport, FARM_ID);
    expect(offline.kind).toBe('failed');
    expect(offline.kind === 'failed' && offline.error).toBeInstanceOf(NetworkError);
  });

  it('BR-249: an aborted request (screen left) is cancelled, so nothing is shown', async () => {
    const controller = new AbortController();
    const outcome = await resolveSoilReport(
      withReport,
      FARM_ID,
      async () => {
        controller.abort();
        return { readUrl: SIGNED_PDF, expiresAt: 'x' };
      },
      controller.signal,
    );
    expect(outcome).toEqual({ kind: 'cancelled' });
  });

  it('BR-249: a failure maps to a translated message key -- offline vs generic, never raw error text', () => {
    expect(reportPreviewFailureKey(new NetworkError('offline'))).toBe('farmer.profile.soil.reportPreview.offline');
    expect(
      reportPreviewFailureKey(new ApiError({ type: 'about:blank', title: 'Boom', status: 500, code: 'INTERNAL' })),
    ).toBe(
      'farmer.profile.soil.reportPreview.failedBody',
    );
    expect(reportPreviewFailureKey(new Error('{"raw":"json"}'))).toBe('farmer.profile.soil.reportPreview.failedBody');
  });
});
