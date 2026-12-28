/**
 * The pure request builders of features/workforce/workforce-roles.api.ts, ported from the mobile
 * api_rolesAccounts.test.ts (origin/Dev apps/mobile/src/roles/admin/tests): GET /roles (BR-109),
 * PUT /roles/{code}/permissions and DELETE /roles/{code}/permissions/overrides (BR-300), and the
 * admin directory paging Assign Access uses (GET /admin/accounts, role.definition.view, sent through
 * the Admin Accounts module's service). Every web
 * path is prefixed /v1; no request carries an Idempotency-Key (none moves money).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ADMIN_DIRECTORY_MAX_PAGES,
  ADMIN_DIRECTORY_PAGE_LIMIT,
  adminAutoFetchAllowed,
  directoryNextCursor,
  directoryPageParams,
  getRoleRequest,
  listRolesRequest,
  resetRoleOverridesRequest,
  updateRolePermissionsRequest,
} from '../src/app/features/workforce/workforce-roles.api';

function noIdempotencyKey(headers: Readonly<Record<string, string>> | undefined): void {
  const names = Object.keys(headers ?? {}).map((h) => h.toLowerCase());
  assert.ok(!names.includes('idempotency-key'), 'no Idempotency-Key');
}

describe('workforce-roles.api: /roles', () => {
  it('BR-109: GET /v1/roles with no query', () => {
    const r = listRolesRequest();
    assert.equal(r.method, 'GET');
    assert.equal(r.url, '/v1/roles');
    assert.deepEqual(r.params ?? {}, {});
    assert.equal(r.body, undefined);
  });

  it('BR-109: GET /v1/roles/{code} encodes the code', () => {
    assert.equal(getRoleRequest('MAIN WH').url, '/v1/roles/MAIN%20WH');
    assert.equal(getRoleRequest('MAIN WH').method, 'GET');
  });

  it('BR-300: PUT /v1/roles/{code}/permissions sends exactly the grants, with no Idempotency-Key', () => {
    const r = updateRolePermissionsRequest('MAIN_WH_ADMIN', { grants: [{ permissionCode: 'report.export', scope: 'none' }] });
    assert.equal(r.method, 'PUT');
    assert.equal(r.url, '/v1/roles/MAIN_WH_ADMIN/permissions');
    assert.deepEqual(r.body, { grants: [{ permissionCode: 'report.export', scope: 'none' }] });
    noIdempotencyKey(r.headers);
  });

  it('BR-300: DELETE /v1/roles/{code}/permissions/overrides has no body and no Idempotency-Key', () => {
    const r = resetRoleOverridesRequest('TOHFA ADMIN');
    assert.equal(r.method, 'DELETE');
    assert.equal(r.url, '/v1/roles/TOHFA%20ADMIN/permissions/overrides');
    assert.equal(r.body, undefined);
    noIdempotencyKey(r.headers);
  });
});

describe('workforce-roles.api: the admin directory of Assign Access', () => {
  it('each page asks for the mobile page size and the cursor; no role, status or q filter', () => {
    assert.deepEqual(directoryPageParams(null), { limit: 100 });
    assert.deepEqual(directoryPageParams('c2'), { cursor: 'c2', limit: 100 });
  });

  it('the next cursor is read from `page` (PageMeta) or the top level, and only while hasMore', () => {
    assert.equal(directoryNextCursor({ page: { nextCursor: 'c2', hasMore: true } }), 'c2');
    assert.equal(directoryNextCursor({ nextCursor: 'c3', hasMore: true }), 'c3');
    assert.equal(directoryNextCursor({ page: { nextCursor: 'c2', hasMore: false } }), null);
    assert.equal(directoryNextCursor({ page: { nextCursor: null, hasMore: true } }), null);
  });

  it('pages on without a tap only up to the mobile cap (5 pages of 100)', () => {
    assert.equal(ADMIN_DIRECTORY_PAGE_LIMIT, 100);
    assert.equal(ADMIN_DIRECTORY_MAX_PAGES, 5);
    assert.equal(adminAutoFetchAllowed({ loaded: 100, hasMore: true }), true);
    assert.equal(adminAutoFetchAllowed({ loaded: 500, hasMore: true }), false);
    assert.equal(adminAutoFetchAllowed({ loaded: 100, hasMore: false }), false);
  });
});
