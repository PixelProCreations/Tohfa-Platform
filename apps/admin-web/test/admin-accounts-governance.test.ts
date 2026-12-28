/**
 * Admin governance views (Role Permissions Matrix, Admin Promotion Requests, Security Logs):
 * features/admin-accounts/admin-accounts-governance.logic.ts. Run with `npm run test:unit`.
 *
 * Ported from the Super Admin mobile test (origin/Dev: apps/mobile/src/roles/admin/tests/
 * admin_governance.test.ts). BR-109: the matrix is GET /roles data, never a client literal.
 * BR-114 / BR-117: requests are listed, approved and rejected under three separate codes.
 * Web-only: the decision error text (mobile decisionErrorKey -> the web strings) and the audit
 * row mapping of AdminActivityLogsScreen.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { permissionMatrix, type PermissionCheck, type RoleDefinitionLike } from '../src/app/features/admin-accounts/admin-accounts.logic';
import {
  ACTIVITY_CATEGORIES,
  DECISION_NOTE_MAX,
  decisionErrorMessage,
  filterActivity,
  filterMatrixRows,
  groupRowsByModule,
  matrixGate,
  normalizeDecisionNote,
  promotionCardModel,
  requestDecisionButtons,
  requestsGate,
  roleLabel,
  scopeLabelKey,
  shortId,
  targetLookupEnabled,
  toActivityEntry,
  toggleRoleSelection,
  visibleRoleCodes,
} from '../src/app/features/admin-accounts/admin-accounts-governance.logic';
import { AA_STRINGS } from '../src/app/features/admin-accounts/admin-accounts.strings';

const makeCan = (codes: readonly string[]): PermissionCheck => (code) => codes.includes(code);

const grant = (code: string, scope: 'all' | 'own' | 'view' | 'conditional', predicate: string | null = null, description = `${code} description`) => ({
  code,
  module: code.split('.')[0]!,
  description,
  scope,
  predicate,
});

const ROLES: RoleDefinitionLike[] = [
  {
    code: 'SUPER_ADMIN',
    name: 'Super Admin',
    level: 1,
    permissions: [grant('admin.promotion.approve', 'all'), grant('role.definition.view', 'all'), grant('zone.view', 'all', null, 'See delivery zones')],
  },
  {
    code: 'TOHFA_ADMIN',
    name: 'TOHFA Admin',
    level: 2,
    permissions: [grant('admin.account.disable', 'conditional', 'LOWER_ROLES_ONLY'), grant('role.definition.view', 'all')],
  },
  { code: 'MAIN_WH_ADMIN', name: 'Main Warehouse Admin', level: 3, permissions: [grant('role.definition.view', 'view')] },
];

describe('BR-109 permissions matrix', () => {
  it('BR-109: labels each of the four grant scopes and a missing grant with a strings key', () => {
    assert.equal(scopeLabelKey({ scope: 'all', predicate: null }), 'adminGovernance.matrix.scope.all');
    assert.equal(scopeLabelKey({ scope: 'own', predicate: null }), 'adminGovernance.matrix.scope.own');
    assert.equal(scopeLabelKey({ scope: 'view', predicate: null }), 'adminGovernance.matrix.scope.view');
    assert.equal(scopeLabelKey({ scope: 'conditional', predicate: 'LOWER_ROLES_ONLY' }), 'adminGovernance.matrix.scope.conditional');
    assert.equal(scopeLabelKey(null), 'adminGovernance.matrix.scope.none');
    assert.equal(AA_STRINGS[scopeLabelKey(null)], 'Not granted');
  });

  it('BR-109: search filters rows by code, description or module, case-insensitively; blank keeps every row', () => {
    const { rows } = permissionMatrix(ROLES);
    assert.equal(filterMatrixRows(rows, '  ').length, rows.length);
    assert.deepEqual(
      filterMatrixRows(rows, 'PROMOTION').map((r) => r.code),
      ['admin.promotion.approve'],
    );
    assert.deepEqual(
      filterMatrixRows(rows, 'delivery zones').map((r) => r.code),
      ['zone.view'],
    );
    assert.deepEqual(
      filterMatrixRows(rows, 'role').map((r) => r.code),
      ['role.definition.view'],
    );
    assert.deepEqual(filterMatrixRows(rows, 'nothing-matches'), []);
  });

  it('BR-109: groups rows by module in the order the model sorted them', () => {
    const groups = groupRowsByModule(permissionMatrix(ROLES).rows);
    assert.deepEqual(
      groups.map((g) => g.module),
      ['admin', 'role', 'zone'],
    );
    assert.deepEqual(
      groups[0]!.rows.map((r) => r.code),
      ['admin.account.disable', 'admin.promotion.approve'],
    );
  });

  it('BR-109: compares every server role by default, in server order', () => {
    const { roleCodes } = permissionMatrix(ROLES);
    assert.deepEqual(visibleRoleCodes(roleCodes, null), ['SUPER_ADMIN', 'TOHFA_ADMIN', 'MAIN_WH_ADMIN']);
  });

  it('BR-109: toggling a role keeps server order and never leaves zero roles to compare', () => {
    const all = ['SUPER_ADMIN', 'TOHFA_ADMIN', 'MAIN_WH_ADMIN'];
    const less = toggleRoleSelection(null, 'TOHFA_ADMIN', all);
    assert.deepEqual(less, ['SUPER_ADMIN', 'MAIN_WH_ADMIN']);
    assert.deepEqual(toggleRoleSelection(less, 'TOHFA_ADMIN', all), all);
    assert.deepEqual(toggleRoleSelection(['MAIN_WH_ADMIN'], 'MAIN_WH_ADMIN', all), ['MAIN_WH_ADMIN']);
    assert.deepEqual(visibleRoleCodes(all, ['GONE', 'TOHFA_ADMIN']), ['TOHFA_ADMIN']);
    assert.deepEqual(visibleRoleCodes(all, ['GONE']), all);
  });

  it('BR-109: without role.definition.view the matrix is not available and sends no request', () => {
    assert.deepEqual(matrixGate(makeCan([])), { available: false });
    assert.deepEqual(matrixGate(makeCan(['role.definition.view'])), { available: true });
  });
});

describe('BR-114 / BR-117 promotion requests', () => {
  const dto = {
    id: 'req-1',
    targetUserId: 'user-target-1',
    fromRole: 'MAIN_WH_ADMIN',
    toRole: 'TOHFA_ADMIN',
    requestedBy: '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0',
    reason: 'Runs two warehouses now',
    status: 'PENDING' as const,
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    createdAt: '2026-12-01T04:30:00.000Z',
  };

  it('BR-117: the list is shown only with admin.promotion.view, otherwise an honest not-available state', () => {
    assert.deepEqual(requestsGate(makeCan([])), { available: false });
    assert.deepEqual(requestsGate(makeCan(['admin.promotion.request'])), { available: false });
    assert.deepEqual(requestsGate(makeCan(['admin.promotion.view'])), { available: true });
  });

  it('BR-114 / BR-117: Approve needs admin.promotion.approve and Reject admin.promotion.reject, separately', () => {
    assert.deepEqual(requestDecisionButtons(makeCan(['admin.promotion.view'])), { approve: false, reject: false });
    assert.deepEqual(requestDecisionButtons(makeCan(['admin.promotion.view', 'admin.promotion.approve'])), { approve: true, reject: false });
    assert.deepEqual(requestDecisionButtons(makeCan(['admin.promotion.view', 'admin.promotion.reject'])), { approve: false, reject: true });
    assert.deepEqual(requestDecisionButtons(makeCan(['admin.promotion.view', 'admin.promotion.approve', 'admin.promotion.reject'])), {
      approve: true,
      reject: true,
    });
  });

  it('BR-117: the card shows role names from GET /roles, falling back to the code, and a dash for an unknown target', () => {
    assert.deepEqual(promotionCardModel(dto, ROLES, 'Kavitha R'), {
      id: 'req-1',
      targetName: 'Kavitha R',
      fromRoleLabel: 'Main Warehouse Admin',
      toRoleLabel: 'TOHFA Admin',
      reason: 'Runs two warehouses now',
      requestedAt: '2026-12-01T04:30:00.000Z',
      requestedByShort: '0f1e2d3c',
    });
    const bare = promotionCardModel({ ...dto, reason: null }, [], undefined);
    assert.equal(bare.targetName, '—');
    assert.equal(bare.fromRoleLabel, 'MAIN_WH_ADMIN');
    assert.equal(bare.toRoleLabel, 'TOHFA_ADMIN');
    assert.equal(bare.reason, null);
    assert.equal(roleLabel('UNKNOWN', ROLES), 'UNKNOWN');
    assert.equal(shortId('abc'), 'abc');
  });

  it('BR-117: the target name is looked up only by a holder of a code GET /admin/accounts/{id} accepts', () => {
    assert.equal(targetLookupEnabled(makeCan(['admin.promotion.view'])), false);
    assert.equal(targetLookupEnabled(makeCan(['admin.promotion.view', 'role.definition.view'])), true);
    assert.equal(targetLookupEnabled(makeCan(['admin.staff.list_view'])), true);
  });

  it('BR-114: the optional decision note is trimmed, blank is not sent, over 500 characters is refused', () => {
    assert.equal(DECISION_NOTE_MAX, 500);
    assert.deepEqual(normalizeDecisionNote('   '), { ok: true, note: undefined });
    assert.deepEqual(normalizeDecisionNote(' looks right '), { ok: true, note: 'looks right' });
    assert.deepEqual(normalizeDecisionNote('x'.repeat(500)), { ok: true, note: 'x'.repeat(500) });
    assert.deepEqual(normalizeDecisionNote('x'.repeat(501)), { ok: false });
  });

  it('BR-114: decision errors name what happened: already decided, stale, forbidden (incl. own account), not found', () => {
    const err = (code: string, status: number) => ({ problem: { code }, status });
    assert.equal(decisionErrorMessage(err('INVALID_STATE_TRANSITION', 409)), AA_STRINGS['adminGovernance.requests.error.alreadyDecided']);
    assert.equal(decisionErrorMessage(err('CONFLICT', 409)), AA_STRINGS['adminGovernance.requests.error.stale']);
    assert.equal(decisionErrorMessage(err('FORBIDDEN', 403)), AA_STRINGS['adminGovernance.requests.error.forbidden']);
    assert.equal(decisionErrorMessage(err('NOT_FOUND', 404)), AA_STRINGS['adminGovernance.requests.error.notFound']);
    assert.ok(decisionErrorMessage(new Error('boom')).length > 0);
  });

  it('BR-114: the approval success message says sessions are signed out and never mentions a password', () => {
    const msg = AA_STRINGS['adminGovernance.requests.approved.message'].toLowerCase();
    assert.ok(msg.includes('sign'));
    assert.ok(!msg.includes('password'));
  });
});

describe('Security Logs rows (AdminActivityLogsScreen toActivityEntry)', () => {
  const entry = {
    id: 'a-1',
    actorId: 'abcdef12-3456-4789-8abc-def012345678',
    actorType: 'USER' as const,
    actorRole: 'SUPER_ADMIN',
    action: 'admin_account.disable',
    entityType: 'user',
    entityId: 'u-9',
    warehouseId: null,
    outcome: 'ALLOWED' as const,
    before: null,
    after: null,
    changedFields: ['status'],
    correlationId: null,
    ip: null,
    at: '2026-12-01T04:30:00.000Z',
  };

  it('derives the category, title and details exactly as mobile does; the actor is a short id, the IP a dash', () => {
    const row = toActivityEntry(entry);
    assert.equal(row.category, 'AUTH');
    assert.equal(row.actionTitle, 'Admin account disable');
    assert.equal(row.details, 'user u-9. Changed: status.');
    assert.equal(row.adminName, 'abcdef12');
    assert.equal(row.adminRole, 'SUPER_ADMIN');
    assert.equal(row.ipAddress, '—');
  });

  it('a denied row says so, a system row names its kind', () => {
    const row = toActivityEntry({ ...entry, outcome: 'DENIED', actorType: 'SYSTEM', actorId: null, actorRole: null, entityType: 'listing', entityId: null, changedFields: null });
    assert.equal(row.actionTitle, 'Admin account disable (DENIED)');
    assert.equal(row.adminName, 'System');
    assert.equal(row.adminRole, 'SYSTEM');
    assert.equal(row.category, 'LISTING');
    assert.equal(row.details, 'listing.');
  });

  it('the category pills are mobile’s, and ALL keeps every row', () => {
    assert.deepEqual([...ACTIVITY_CATEGORIES], ['ALL', 'SALES', 'LISTING', 'CUSTOMER', 'PRODUCE', 'PAYOUT', 'KYC', 'CONFIG', 'WAREHOUSE', 'AUTH']);
    const rows = [toActivityEntry(entry), toActivityEntry({ ...entry, id: 'a-2', entityType: 'order', action: 'order.verify' })];
    assert.equal(filterActivity(rows, 'ALL').length, 2);
    assert.deepEqual(
      filterActivity(rows, 'SALES').map((r) => r.id),
      ['a-2'],
    );
  });
});
