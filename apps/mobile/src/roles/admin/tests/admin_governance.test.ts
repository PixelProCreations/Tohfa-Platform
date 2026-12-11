/**
 * Admin governance screens (Role Permissions Matrix, Admin Promotion Requests):
 * the pure decisions behind them, run in plain Node, plus a source guard that
 * the screens no longer carry the hard-coded matrix or the mock requests with
 * their invented temporary password.
 *
 * BR-109: the matrix is GET /roles data, never a client literal.
 * BR-114 / BR-117: promotion requests are listed, approved and rejected under
 * three separate codes; approval moves a role, it never mints a credential.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ApiError } from '../../../shell/api/client';
import { makeCan } from '../permissions/can';
import en from '../i18n/adminGovernance.en.json';
import ta from '../i18n/adminGovernance.ta.json';
import { permissionMatrix, type RoleDefinitionLike } from '../screens/dashboard/admin-accounts/adminAccountsModel';
import {
  DECISION_NOTE_MAX,
  decisionErrorKey,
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
  toggleRoleSelection,
  visibleRoleCodes,
} from '../screens/dashboard/admin-accounts/governanceModel';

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
  it('BR-109: labels each of the four grant scopes and a missing grant with a translated key', () => {
    expect(scopeLabelKey({ scope: 'all', predicate: null })).toBe('adminGovernance.matrix.scope.all');
    expect(scopeLabelKey({ scope: 'own', predicate: null })).toBe('adminGovernance.matrix.scope.own');
    expect(scopeLabelKey({ scope: 'view', predicate: null })).toBe('adminGovernance.matrix.scope.view');
    expect(scopeLabelKey({ scope: 'conditional', predicate: 'LOWER_ROLES_ONLY' })).toBe('adminGovernance.matrix.scope.conditional');
    expect(scopeLabelKey(null)).toBe('adminGovernance.matrix.scope.none');
  });

  it('BR-109: search filters rows by code, description or module, case-insensitively; blank keeps every row', () => {
    const { rows } = permissionMatrix(ROLES);
    expect(filterMatrixRows(rows, '  ')).toHaveLength(rows.length);
    expect(filterMatrixRows(rows, 'PROMOTION').map((r) => r.code)).toEqual(['admin.promotion.approve']);
    expect(filterMatrixRows(rows, 'delivery zones').map((r) => r.code)).toEqual(['zone.view']);
    expect(filterMatrixRows(rows, 'role').map((r) => r.code)).toEqual(['role.definition.view']);
    expect(filterMatrixRows(rows, 'nothing-matches')).toEqual([]);
  });

  it('BR-109: groups rows by module in the order the model sorted them', () => {
    const { rows } = permissionMatrix(ROLES);
    const groups = groupRowsByModule(rows);
    expect(groups.map((g) => g.module)).toEqual(['admin', 'role', 'zone']);
    expect(groups[0]!.rows.map((r) => r.code)).toEqual(['admin.account.disable', 'admin.promotion.approve']);
  });

  it('BR-109: compares every server role by default, in server order', () => {
    const { roleCodes } = permissionMatrix(ROLES);
    expect(visibleRoleCodes(roleCodes, null)).toEqual(['SUPER_ADMIN', 'TOHFA_ADMIN', 'MAIN_WH_ADMIN']);
  });

  it('BR-109: toggling a role keeps server order and never leaves zero roles to compare', () => {
    const all = ['SUPER_ADMIN', 'TOHFA_ADMIN', 'MAIN_WH_ADMIN'];
    const less = toggleRoleSelection(null, 'TOHFA_ADMIN', all);
    expect(less).toEqual(['SUPER_ADMIN', 'MAIN_WH_ADMIN']);
    expect(toggleRoleSelection(less, 'TOHFA_ADMIN', all)).toEqual(all);
    expect(toggleRoleSelection(['MAIN_WH_ADMIN'], 'MAIN_WH_ADMIN', all)).toEqual(['MAIN_WH_ADMIN']);
    // A selected code the server no longer returns is dropped.
    expect(visibleRoleCodes(all, ['GONE', 'TOHFA_ADMIN'])).toEqual(['TOHFA_ADMIN']);
    expect(visibleRoleCodes(all, ['GONE'])).toEqual(all);
  });

  it('BR-109: without role.definition.view the matrix is not available and sends no request', () => {
    expect(matrixGate(makeCan([]))).toEqual({ available: false });
    expect(matrixGate(makeCan(['role.definition.view']))).toEqual({ available: true });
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
    expect(requestsGate(makeCan([]))).toEqual({ available: false });
    expect(requestsGate(makeCan(['admin.promotion.request']))).toEqual({ available: false });
    expect(requestsGate(makeCan(['admin.promotion.view']))).toEqual({ available: true });
  });

  it('BR-114 / BR-117: Approve needs admin.promotion.approve and Reject admin.promotion.reject, separately', () => {
    expect(requestDecisionButtons(makeCan(['admin.promotion.view']))).toEqual({ approve: false, reject: false });
    expect(requestDecisionButtons(makeCan(['admin.promotion.view', 'admin.promotion.approve']))).toEqual({ approve: true, reject: false });
    expect(requestDecisionButtons(makeCan(['admin.promotion.view', 'admin.promotion.reject']))).toEqual({ approve: false, reject: true });
    expect(requestDecisionButtons(makeCan(['admin.promotion.view', 'admin.promotion.approve', 'admin.promotion.reject']))).toEqual({
      approve: true,
      reject: true,
    });
  });

  it('BR-117: the card shows role names from GET /roles, falling back to the code, and a dash for an unknown target', () => {
    const card = promotionCardModel(dto, ROLES, 'Kavitha R');
    expect(card).toMatchObject({
      id: 'req-1',
      targetName: 'Kavitha R',
      fromRoleLabel: 'Main Warehouse Admin',
      toRoleLabel: 'TOHFA Admin',
      reason: 'Runs two warehouses now',
      requestedAt: '2026-12-01T04:30:00.000Z',
      requestedByShort: '0f1e2d3c',
    });
    const bare = promotionCardModel({ ...dto, reason: null }, [], undefined);
    expect(bare.targetName).toBe('—');
    expect(bare.fromRoleLabel).toBe('MAIN_WH_ADMIN');
    expect(bare.toRoleLabel).toBe('TOHFA_ADMIN');
    expect(bare.reason).toBeNull();
    expect(roleLabel('UNKNOWN', ROLES)).toBe('UNKNOWN');
    expect(shortId('abc')).toBe('abc');
  });

  it('BR-117: the target name is looked up only by a holder of a code GET /admin/accounts/{id} accepts', () => {
    expect(targetLookupEnabled(makeCan(['admin.promotion.view']))).toBe(false);
    expect(targetLookupEnabled(makeCan(['admin.promotion.view', 'role.definition.view']))).toBe(true);
    expect(targetLookupEnabled(makeCan(['admin.staff.list_view']))).toBe(true);
  });

  it('BR-114: the optional decision note is trimmed, blank is not sent, over 500 characters is refused', () => {
    expect(DECISION_NOTE_MAX).toBe(500);
    expect(normalizeDecisionNote('   ')).toEqual({ ok: true, note: undefined });
    expect(normalizeDecisionNote(' looks right ')).toEqual({ ok: true, note: 'looks right' });
    expect(normalizeDecisionNote('x'.repeat(500))).toEqual({ ok: true, note: 'x'.repeat(500) });
    expect(normalizeDecisionNote('x'.repeat(501))).toEqual({ ok: false });
  });

  it('BR-114: decision errors name what happened: already decided, stale, forbidden (incl. own account), not found', () => {
    const err = (code: string, status: number) => new ApiError({ type: 'about:blank', title: code, status, code: code as never });
    expect(decisionErrorKey(err('INVALID_STATE_TRANSITION', 409))).toBe('adminGovernance.requests.error.alreadyDecided');
    expect(decisionErrorKey(err('CONFLICT', 409))).toBe('adminGovernance.requests.error.stale');
    expect(decisionErrorKey(err('FORBIDDEN', 403))).toBe('adminGovernance.requests.error.forbidden');
    expect(decisionErrorKey(err('NOT_FOUND', 404))).toBe('adminGovernance.requests.error.notFound');
    expect(decisionErrorKey(err('INTERNAL', 500))).toBe('admin.error.INTERNAL');
    expect(decisionErrorKey(new Error('boom'))).toBe('admin.error.generic');
  });
});

describe('adminGovernance i18n', () => {
  const keys = Object.keys(en).filter((k) => k.startsWith('adminGovernance.'));

  it('has strings, each with a Tamil translation that differs from the English', () => {
    expect(keys.length).toBeGreaterThan(20);
    for (const key of keys) {
      const taValue = (ta as Record<string, string>)[key];
      expect(taValue, key).toBeTypeOf('string');
      expect(taValue, key).not.toBe((en as Record<string, string>)[key]);
    }
  });

  it('BR-114: the approval success message says sessions are signed out and never mentions a password', () => {
    const msg = (en as Record<string, string>)['adminGovernance.requests.approved.message'] ?? '';
    expect(msg.toLowerCase()).toContain('sign');
    expect(msg.toLowerCase()).not.toContain('password');
  });
});

describe('source guard: the governance screens carry no fake data', () => {
  const DIR = path.resolve(__dirname, '../screens/dashboard');
  for (const name of ['AdminPermissionsMatrixScreen.tsx', 'AdminRequestsApprovalScreen.tsx']) {
    it(`BR-109 / BR-114: ${name} has no mock rows, invented password or random numbers`, () => {
      const src = fs.readFileSync(path.join(DIR, name), 'utf8');
      for (const banned of ['MOCK_REQUESTS', 'PERMISSIONS_DATA', 'Temporary Password', 'Math.random', 'tempPass']) {
        expect(src, banned).not.toContain(banned);
      }
      expect(src).not.toMatch(/#[0-9A-Fa-f]{6}\b/);
      expect(src).not.toMatch(/role\s*===\s*'/);
    });
  }
});
