/**
 * No screen may claim a file was "downloaded" when nothing was fetched.
 *
 * Several admin audit and payout screens showed a success Alert / modal
 * ("Report Downloaded Successfully", "has been downloaded to your device") on a
 * tap that never called the server. The audit report has a real endpoint
 * (GET /admin/audits/{id}/report, audit.report.generate), so where a screen
 * holds a real audit id the action becomes a Preview that fetches a fresh
 * signed URL on every tap; where it does not, the action is unavailable. The
 * payout batch only has a CSV export, which the in-app viewer does not show,
 * so its fake "download" actions are gone.
 *
 * Plain Node: the decision is the React-free ../screens/audits/auditReportAction,
 * and the screens themselves are checked as source text.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import en from '../i18n/en.json';
import ta from '../i18n/ta.json';
import {
  AUDIT_REPORT_PREVIEW_KEYS,
  auditReportAction,
  auditReportPreviewSource,
} from '../screens/audits/auditReportAction';

const ADMIN = path.resolve(__dirname, '..');
const read = (rel: string): string => fs.readFileSync(path.join(ADMIN, rel), 'utf8');

const AUDIT_SCREENS = {
  pdfPreview: 'screens/audits/AuditPdfPreviewScreen.tsx',
  report: 'screens/audits/AuditReportScreen.tsx',
  detailRecord: 'screens/audits/AuditDetailRecordScreen.tsx',
  generate: 'screens/audits/GenerateAuditReportScreen.tsx',
} as const;
const PAYOUT_BATCH = 'screens/finance/PayoutBatchListScreen.tsx';

/** Copy that tells the admin a file landed on the device. */
const FAKE_DOWNLOAD = [
  /downloaded successfully/i,
  /has been downloaded/i,
  /Report Downloaded/i,
  /Archive Downloaded/i,
  /Downloading report for/i,
];

describe('auditReportAction: preview only with a real audit id', () => {
  it('a real audit id with the permission is a preview of that audit', () => {
    expect(auditReportAction('7c1e2f9a-0000-4000-8000-000000000001', true)).toEqual({
      kind: 'preview',
      auditId: '7c1e2f9a-0000-4000-8000-000000000001',
    });
  });

  it('the permission defaults to granted (the server still enforces audit.report.generate)', () => {
    expect(auditReportAction('a1')).toEqual({ kind: 'preview', auditId: 'a1' });
  });

  it('no id, an empty id or a blank id is unavailable, never a fake success', () => {
    expect(auditReportAction(undefined)).toEqual({ kind: 'unavailable' });
    expect(auditReportAction(null)).toEqual({ kind: 'unavailable' });
    expect(auditReportAction('')).toEqual({ kind: 'unavailable' });
    expect(auditReportAction('   ')).toEqual({ kind: 'unavailable' });
  });

  it('without audit.report.generate the action is unavailable', () => {
    expect(auditReportAction('a1', false)).toEqual({ kind: 'unavailable' });
  });
});

describe('auditReportPreviewSource: a fresh signed URL on every tap', () => {
  it('asks the report endpoint again for each getUrl call, for the generated variant', async () => {
    let n = 0;
    const fetchUrl = vi.fn(async (_id: string, _variant: 'generated' | 'agency') => `https://signed.example/r?n=${++n}`);
    const source = auditReportPreviewSource('a1', fetchUrl);
    const signal = new AbortController().signal;
    await expect(source.getUrl(signal)).resolves.toBe('https://signed.example/r?n=1');
    await expect(source.getUrl(signal)).resolves.toBe('https://signed.example/r?n=2');
    expect(fetchUrl).toHaveBeenCalledTimes(2);
    expect(fetchUrl).toHaveBeenNthCalledWith(1, 'a1', 'generated');
    expect(fetchUrl).toHaveBeenNthCalledWith(2, 'a1', 'generated');
  });

  it('does not call the endpoint until a tap asks for it', () => {
    const fetchUrl = vi.fn(async () => 'https://signed.example/r');
    auditReportPreviewSource('a1', fetchUrl);
    expect(fetchUrl).not.toHaveBeenCalled();
  });
});

describe('audit report preview copy', () => {
  it('every key has an English and a Tamil string', () => {
    const enCat = en as Record<string, string>;
    const taCat = ta as Record<string, string>;
    const keys = Object.values(AUDIT_REPORT_PREVIEW_KEYS);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((k) => typeof enCat[k] !== 'string' || enCat[k] === '')).toEqual([]);
    expect(keys.filter((k) => typeof taCat[k] !== 'string' || taCat[k] === '')).toEqual([]);
  });
});

describe('source guard: no fake "downloaded" success on the audit and payout screens', () => {
  for (const rel of [...Object.values(AUDIT_SCREENS), PAYOUT_BATCH]) {
    it(`${rel} shows no download-success copy`, () => {
      const src = read(rel);
      for (const re of FAKE_DOWNLOAD) expect(src).not.toMatch(re);
    });
  }

  it('the audit screens open the real report through the admin Preview, decided by auditReportAction', () => {
    for (const rel of Object.values(AUDIT_SCREENS)) {
      const src = read(rel);
      expect(src, rel).toMatch(/useAdminDocumentPreview\(/);
      expect(src, rel).toMatch(/auditReportAction\(/);
      expect(src, rel).toMatch(/\{preview\.viewer\}/);
    }
  });

  it('AuditReportScreen no longer has the fake "downloaded" modal', () => {
    const src = read(AUDIT_SCREENS.report);
    expect(src).not.toMatch(/downloadModalVisible/);
  });

  it('GenerateAuditReportScreen uses the fetched report URL instead of discarding it', () => {
    const src = read(AUDIT_SCREENS.generate);
    // The old code fired the request and threw the URL away.
    expect(src).not.toMatch(/reportMutation\.mutate\(/);
    expect(src).toMatch(/preview\.open\(/);
    expect(src).not.toContain("'Generating...'");
    expect(src).not.toContain("'Generate Report'");
    const enCat = en as Record<string, string>;
    const taCat = ta as Record<string, string>;
    for (const k of ['admin.audits.generateReport.generate', 'admin.audits.generateReport.generating']) {
      expect(enCat[k]).toBeTruthy();
      expect(taCat[k]).toBeTruthy();
    }
  });

  it('PayoutBatchListScreen has no download action left (its only export is CSV, not previewable)', () => {
    const src = read(PAYOUT_BATCH);
    expect(src).not.toMatch(/Alert\.alert\([^)]*Download/);
    expect(src).not.toMatch(/accessibilityLabel="Download batch report"/);
  });
});
