/**
 * Settings > System Settings & Audit Log logic. Run with `npm run test:unit`.
 *
 * Pins the web port to the Super Admin mobile flow (origin/Dev: apps/mobile/src/roles/admin/
 * screens/dashboard/SystemSettingsFlow.tsx and system-settings/systemSettingsLogic.ts): which hub
 * rows a permission set draws, what GET /admin/audit-log is asked for, the IST date presets, the
 * filter options and how an `AuditLogEntry` becomes a row (a missing value is the dash).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AUDIT_DATE_RANGES,
  DEFAULT_APPLIED_AUDIT_FILTERS,
  DEFAULT_AUDIT_FILTER_DRAFT,
  HUB_ROWS,
  SYSTEM_SETTINGS_CODES,
  actionKind,
  actionTypeLabel,
  actionVerb,
  affectedUser,
  applyAuditFilters,
  auditLogQueryParams,
  auditTimestamp,
  backTarget,
  changeBullets,
  distinctValues,
  formatChangeValue,
  hasActiveAuditFilters,
  hubRows,
  performedBy,
  rangeFrom,
  shortId,
  toAuditLogRow,
  toggleIn,
  type AuditLogEntryDto,
} from '../src/app/features/settings/system/system-settings.logic';
import { DASH, SA_SETTINGS_STRINGS, sst } from '../src/app/features/settings/system/system-settings.strings';

const ID = 'a1b2c3d4-0000-4000-8000-000000000001';
const ACTOR = 'f0e1d2c3-0000-4000-8000-000000000002';

function entry(over: Partial<AuditLogEntryDto> = {}): AuditLogEntryDto {
  return {
    id: ID,
    actorId: ACTOR,
    actorType: 'USER',
    actorRole: 'SUPER_ADMIN',
    action: 'payout.approve',
    entityType: 'payout',
    entityId: 'b2c3d4e5-0000-4000-8000-000000000003',
    warehouseId: null,
    outcome: 'ALLOWED',
    before: { status: 'PENDING' },
    after: { status: 'APPROVED' },
    changedFields: ['status'],
    correlationId: null,
    ip: '10.0.0.1',
    // 05:54 UTC = 11:24 AM IST
    at: '2026-10-10T05:54:00.000Z',
    ...over,
  };
}

describe('permission codes', () => {
  it('uses the mobile SYSTEM_SETTINGS_CODES verbatim', () => {
    assert.deepEqual(SYSTEM_SETTINGS_CODES, {
      config: 'system.config.manage',
      auditView: 'auditlog.view',
      auditExport: 'auditlog.export',
      integrationKeys: 'system.integration_key.manage',
      dbExport: 'system.db_export.raw',
    });
  });
});

describe('hub rows', () => {
  it('lists the five rows in mobile order', () => {
    assert.deepEqual(
      HUB_ROWS.map((r) => r.id),
      ['config', 'auditLog', 'exportAuditLog', 'integrationKeys', 'emergencyExport'],
    );
  });

  it('draws every row for a holder of every code; only Export Audit Log is disabled (no host download)', () => {
    const rows = hubRows(() => true);
    assert.equal(rows.length, 5);
    assert.deepEqual(
      rows.filter((r) => !r.enabled).map((r) => r.id),
      ['exportAuditLog'],
    );
  });

  it('draws only the rows whose code is held', () => {
    const held = new Set<string>([SYSTEM_SETTINGS_CODES.auditView, SYSTEM_SETTINGS_CODES.dbExport]);
    assert.deepEqual(
      hubRows((code) => held.has(code)).map((r) => r.id),
      ['auditLog', 'emergencyExport'],
    );
  });

  it('draws nothing without any code', () => {
    assert.deepEqual(hubRows(() => false), []);
  });

  it('row titles and subtitles resolve to catalogue strings', () => {
    for (const row of HUB_ROWS) {
      assert.ok(SA_SETTINGS_STRINGS[row.title].length > 0);
      assert.ok(SA_SETTINGS_STRINGS[row.subtitle].length > 0);
    }
    assert.equal(sst(HUB_ROWS[0]!.title), 'System Configuration');
  });
});

describe('back targets (mobile SystemSettingsFlow)', () => {
  it('maps each screen to where mobile Back goes', () => {
    assert.equal(backTarget('hub'), 'exit');
    assert.equal(backTarget('config'), 'hub');
    assert.equal(backTarget('audit_logs'), 'hub');
    assert.equal(backTarget('log_details'), 'audit_logs');
    assert.equal(backTarget('filter_logs'), 'audit_logs');
    assert.equal(backTarget('integration_keys'), 'hub');
    assert.equal(backTarget('add_integration'), 'integration_keys');
    assert.equal(backTarget('integration_detail'), 'integration_keys');
    assert.equal(backTarget('edit_integration'), 'integration_detail');
    assert.equal(backTarget('emergency_export'), 'hub');
  });
});

describe('date presets (IST calendar days)', () => {
  // 2026-10-10 03:00 UTC = 08:30 IST on 10 Oct; IST midnight = 2026-10-09T18:30Z.
  const now = new Date('2026-10-10T03:00:00.000Z');

  it('All time has no lower bound', () => {
    assert.equal(rangeFrom('all', now), undefined);
  });

  it('Today starts at IST midnight', () => {
    assert.equal(rangeFrom('today', now), '2026-10-09T18:30:00.000Z');
  });

  it('Last 7 days starts six IST days before today', () => {
    assert.equal(rangeFrom('last7', now), '2026-10-03T18:30:00.000Z');
  });

  it('Last 30 days starts 29 IST days before today', () => {
    assert.equal(rangeFrom('last30', now), '2026-09-10T18:30:00.000Z');
  });

  it('uses the IST day, not the UTC day, just after IST midnight', () => {
    // 19:00 UTC on 9 Oct is 00:30 IST on 10 Oct.
    assert.equal(rangeFrom('today', new Date('2026-10-09T19:00:00.000Z')), '2026-10-09T18:30:00.000Z');
  });

  it('offers the four ranges in mobile order', () => {
    assert.deepEqual(AUDIT_DATE_RANGES, ['all', 'today', 'last7', 'last30']);
  });
});

describe('filters -> GET /admin/audit-log params', () => {
  const now = new Date('2026-10-10T03:00:00.000Z');

  it('sends nothing for the default filters and no cursor', () => {
    assert.deepEqual(auditLogQueryParams(DEFAULT_APPLIED_AUDIT_FILTERS, undefined), {});
  });

  it('sends from, action and entityType from an applied draft; never `to`, `limit` or a role', () => {
    const applied = applyAuditFilters({ dateRange: 'last7', action: 'payout.approve', entityType: 'payout' }, now);
    assert.equal(applied.to, undefined);
    assert.deepEqual(auditLogQueryParams(applied, undefined), {
      from: '2026-10-03T18:30:00.000Z',
      action: 'payout.approve',
      entityType: 'payout',
    });
  });

  it('adds the cursor for the next page', () => {
    assert.deepEqual(auditLogQueryParams(DEFAULT_APPLIED_AUDIT_FILTERS, 'abc'), { cursor: 'abc' });
  });

  it('Clear All goes back to the default (no params, nothing active)', () => {
    const applied = applyAuditFilters({ dateRange: 'today', action: null, entityType: 'farmer' }, now);
    assert.equal(hasActiveAuditFilters(applied), true);
    assert.deepEqual(DEFAULT_APPLIED_AUDIT_FILTERS, { ...DEFAULT_AUDIT_FILTER_DRAFT, from: undefined, to: undefined });
    assert.equal(hasActiveAuditFilters(DEFAULT_APPLIED_AUDIT_FILTERS), false);
    assert.deepEqual(DEFAULT_AUDIT_FILTER_DRAFT, { dateRange: 'all', action: null, entityType: null });
  });
});

describe('distinctValues', () => {
  it('dedupes, drops empties and sorts', () => {
    assert.deepEqual(distinctValues(['zone.update', '', 'farmer.create', 'zone.update']), ['farmer.create', 'zone.update']);
  });

  it('is empty for no input', () => {
    assert.deepEqual(distinctValues([]), []);
  });
});

describe('toggleIn', () => {
  it('adds a missing item and removes a present one', () => {
    assert.deepEqual(toggleIn(['a'], 'b'), ['a', 'b']);
    assert.deepEqual(toggleIn(['a', 'b'], 'a'), ['b']);
  });
});

describe('action kind and label', () => {
  it('takes the verb after the last dot', () => {
    assert.equal(actionVerb('payout.approve'), 'approve');
    assert.equal(actionVerb('LOGIN'), 'login');
  });

  it('classifies verbs as mobile does', () => {
    assert.equal(actionKind('report.export'), 'export');
    assert.equal(actionKind('api.key'), 'generate');
    assert.equal(actionKind('farmer.create'), 'create');
    assert.equal(actionKind('listing.delete'), 'delete');
    assert.equal(actionKind('payout.approve'), 'update');
  });

  it('labels create-like verbs and shows other verbs as sent', () => {
    assert.equal(actionTypeLabel('farmer.create'), 'Create');
    assert.equal(actionTypeLabel('zone.update'), 'Update');
    assert.equal(actionTypeLabel('payout.approve'), 'approve');
  });
});

describe('row mapping', () => {
  it('maps a full entry', () => {
    const row = toAuditLogRow(entry());
    assert.equal(row.id, ID);
    assert.equal(row.title, 'payout.approve');
    assert.equal(row.subtitle, 'payout B2C3D4E5');
    assert.equal(row.timestamp, '10 Oct 2026, 11:24 AM');
    assert.equal(row.kind, 'update');
    assert.equal(row.actionType, 'approve');
    assert.equal(row.module, 'payout');
    assert.equal(row.performedBy, 'F0E1D2C3 (Super Admin)');
    assert.equal(row.affectedUser, DASH);
    assert.equal(row.ip, '10.0.0.1');
    assert.equal(row.device, DASH);
  });

  it('puts the dash wherever the entry has no value', () => {
    const row = toAuditLogRow(
      entry({ action: '', entityType: '', entityId: null, ip: null, at: 'not-a-date', actorRole: null }),
    );
    assert.equal(row.title, DASH);
    assert.equal(row.subtitle, DASH);
    assert.equal(row.module, DASH);
    assert.equal(row.ip, DASH);
    assert.equal(row.timestamp, DASH);
    assert.equal(row.performedBy, `F0E1D2C3 (${DASH})`);
    assert.equal(row.device, DASH);
  });

  it('names a non-user actor by its type', () => {
    assert.equal(performedBy(entry({ actorType: 'SYSTEM', actorId: null })), 'System');
    assert.equal(performedBy(entry({ actorType: 'JOB', actorId: null })), 'Scheduled job');
  });

  it('shows the affected user only for a person entity', () => {
    assert.equal(affectedUser(entry({ entityType: 'farmer' })), 'B2C3D4E5');
    assert.equal(affectedUser(entry({ entityType: 'farmer', entityId: null })), DASH);
  });

  it('shortId upper-cases the first eight characters, dash for none', () => {
    assert.equal(shortId('abcdef123456'), 'ABCDEF12');
    assert.equal(shortId(null), DASH);
    assert.equal(shortId(''), DASH);
  });

  it('formats a PM time with a zero-padded hour', () => {
    // 14:05 UTC = 19:35 IST
    assert.equal(auditTimestamp('2026-01-02T14:05:00.000Z'), '2 Jan 2026, 07:35 PM');
  });
});

describe('change details', () => {
  it('shows before -> after for a changed field', () => {
    assert.deepEqual(changeBullets(entry()), [{ key: 'status', value: 'PENDING → APPROVED' }]);
  });

  it('falls back to after keys when changedFields is empty, and the after value alone', () => {
    assert.deepEqual(changeBullets(entry({ changedFields: null, before: null, after: { name: 'Ooty' } })), [
      { key: 'name', value: 'Ooty' },
    ]);
  });

  it('is one Summary bullet with the dash when nothing was recorded', () => {
    assert.deepEqual(changeBullets(entry({ changedFields: null, before: null, after: null })), [
      { key: 'Summary', value: DASH },
    ]);
  });

  it('formats values: null -> dash, scalars as text, objects as truncated JSON', () => {
    assert.equal(formatChangeValue(null), DASH);
    assert.equal(formatChangeValue(''), DASH);
    assert.equal(formatChangeValue(3), '3');
    assert.equal(formatChangeValue(true), 'true');
    assert.equal(formatChangeValue({ a: 1 }), '{"a":1}');
    const long = formatChangeValue({ text: 'x'.repeat(200) });
    assert.equal(long.length, 81);
    assert.ok(long.endsWith('…'));
  });
});

describe('strings', () => {
  it('interpolates {{name}} and leaves unknown placeholders', () => {
    assert.equal(sst('saSettings.export.charCount', { count: 3, max: 250 }), '3 / 250');
    assert.equal(sst('saSettings.log.subtitle', { entity: 'zone' }), 'zone {{id}}');
  });
});
