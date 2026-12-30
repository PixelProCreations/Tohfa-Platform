/**
 * Super Admin "Export Audit Log" (bug: the System Settings row was always
 * disabled because no host passed onExportAuditLog). Pins, in plain Node:
 *   - the client is GET /admin/audit-log/export with the list's filters, no paging (docs/openapi.yaml exportAuditLogCsv);
 *   - one export run fetches then shares; a 422 (over export_max_rows) asks to narrow the filters;
 *   - the CSV is written to the cache and opened with another app, or shared as text on a binary without blob-util.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ adminGet: vi.fn() }));
vi.mock('../api/http', () => http);

import { ApiError, NetworkError } from '../../../shell/api/client';
import { exportAuditLogCsv } from '../api/auditLog';
import { runShareCsv, stampedCsvName, CSV_MIME, type ShareCsvDeps } from '../native/shareCsvFile';
import {
  AUDIT_EXPORT_FILE_NAME,
  auditExportErrorKey,
  auditExportParams,
  runAuditLogExport,
} from '../screens/dashboard/system-settings/useAuditLogExport';
import { DEFAULT_APPLIED_AUDIT_FILTERS } from '../screens/dashboard/system-settings/systemSettingsLogic';

beforeEach(() => vi.clearAllMocks());

describe('exportAuditLogCsv', () => {
  it('GETs /admin/audit-log/export with the filters and no cursor/limit, and answers the CSV text', async () => {
    http.adminGet.mockResolvedValue('id,at\n1,x');
    const csv = await exportAuditLogCsv({ action: 'payout.approve', from: '2026-11-01T00:00:00+05:30' });
    expect(csv).toBe('id,at\n1,x');
    const [path, query] = http.adminGet.mock.calls[0]!;
    expect(path).toBe('/admin/audit-log/export');
    expect(query).toEqual(expect.objectContaining({ action: 'payout.approve', from: '2026-11-01T00:00:00+05:30' }));
    expect(query).not.toHaveProperty('cursor');
    expect(query).not.toHaveProperty('limit');
  });
});

describe('runAuditLogExport', () => {
  const filters = { ...DEFAULT_APPLIED_AUDIT_FILTERS, action: 'farmer.create', entityType: 'farmer' };

  it('fetches with the applied filters, then shares the CSV as audit-log.csv', async () => {
    const fetchCsv = vi.fn().mockResolvedValue('csv');
    const share = vi.fn().mockResolvedValue(undefined);
    const onFailed = vi.fn();
    expect(await runAuditLogExport(filters, { fetchCsv, share, onFailed })).toBe(true);
    expect(fetchCsv).toHaveBeenCalledWith(auditExportParams(filters));
    expect(auditExportParams(filters)).toEqual(expect.objectContaining({ action: 'farmer.create', entityType: 'farmer' }));
    expect(share).toHaveBeenCalledWith('csv', AUDIT_EXPORT_FILE_NAME);
    expect(onFailed).not.toHaveBeenCalled();
  });

  it('a failed fetch shares nothing and reports the error message key', async () => {
    const share = vi.fn();
    const onFailed = vi.fn();
    const err = new ApiError({ type: 'about:blank', title: 'x', status: 422, code: 'VALIDATION_FAILED' });
    expect(await runAuditLogExport(filters, { fetchCsv: vi.fn().mockRejectedValue(err), share, onFailed })).toBe(false);
    expect(share).not.toHaveBeenCalled();
    expect(onFailed).toHaveBeenCalledWith('saSettings.exportAudit.tooMany');
  });

  it('a share that fails after the download says so', async () => {
    const onFailed = vi.fn();
    await runAuditLogExport(filters, { fetchCsv: vi.fn().mockResolvedValue('csv'), share: vi.fn().mockRejectedValue(new Error('no app')), onFailed });
    expect(onFailed).toHaveBeenCalledWith('saSettings.exportAudit.shareFailed');
  });

  it('other errors use the admin catalogue key for their code', () => {
    expect(auditExportErrorKey(new NetworkError(new Error('x'), 'offline'))).toBe('admin.error.network');
  });
});

describe('runShareCsv', () => {
  const now = new Date('2026-12-23T10:20:30.400Z');
  function deps(os: string, withNative = true): ShareCsvDeps & { calls: Record<string, unknown[][]> } {
    const calls: Record<string, unknown[][]> = { write: [], android: [], ios: [], text: [] };
    return {
      calls,
      os,
      native: withNative
        ? {
            cacheDir: '/cache',
            writeFile: async (...a) => calls['write']!.push(a),
            openAndroid: async (...a) => calls['android']!.push(a),
            openIos: async (...a) => calls['ios']!.push(a),
          }
        : null,
      shareText: async (...a) => calls['text']!.push(a),
    };
  }

  it('Android: writes a stamped file to the cache and opens it as text/csv', async () => {
    const d = deps('android');
    expect(await runShareCsv('a,b', 'audit-log.csv', 'Open with', d, now)).toBe('file');
    const path = `/cache/${stampedCsvName('audit-log.csv', now)}`;
    expect(d.calls['write']).toEqual([[path, 'a,b']]);
    expect(d.calls['android']).toEqual([[path, CSV_MIME, 'Open with']]);
    expect(stampedCsvName('audit-log.csv', now)).toBe('audit-log-2026-12-23T10-20-30-400Z.csv');
  });

  it('iOS: the share sheet for the file', async () => {
    const d = deps('ios');
    await runShareCsv('a,b', 'audit-log.csv', 'Open with', d, now);
    expect(d.calls['ios']).toHaveLength(1);
    expect(d.calls['android']).toHaveLength(0);
  });

  it('a binary without blob-util shares the CSV as text instead of failing', async () => {
    const d = deps('android', false);
    expect(await runShareCsv('a,b', 'audit-log.csv', 'Open with', d, now)).toBe('text');
    expect(d.calls['text']).toEqual([[{ title: 'audit-log.csv', message: 'a,b' }]]);
  });
});
