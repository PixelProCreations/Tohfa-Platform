/**
 * BR-265: what the Assign Access screen does with the answer of a grant write
 * (PUT /roles/{code}/permissions, DELETE /roles/{code}/permissions/overrides).
 *
 *   - Success: the role the server answers with replaces the cached one at
 *     once (then the list is refetched), so the screen shows what the server
 *     stored, never an optimistic copy of the draft, even when the refetch fails.
 *   - Failure: every code the write can answer with maps to a message worded
 *     for this screen, in English and Tamil (ROLE_GRANT_NOT_ALLOWED's
 *     violations are covered in staff_access_grant_editor.test.ts).
 *
 * Plain Node: render tests cannot run in this vitest setup.
 */
import { describe, expect, it } from 'vitest';
import type { Problem } from '@tohfa/shared-types';
import { ApiError, NetworkError } from '../../../shell/api/client';
import type { RoleDefinitionDto, RoleListDto } from '../api/roles';
import en from '../i18n/en.json';
import ta from '../i18n/ta.json';
import enAccounts from '../i18n/staffAccounts.en.json';
import taAccounts from '../i18n/staffAccounts.ta.json';
import { grantWriteErrorKey, withRole } from '../screens/warehouse/staff-attendance/accessGrantEditor';

function role(code: string, over: Partial<RoleDefinitionDto> = {}): RoleDefinitionDto {
  return { code, name: code, level: 2, scopeDimension: null, summary: null, permissions: [], editable: true, overrides: [], ...over };
}

function problem(code: string, status: number): ApiError {
  return new ApiError({ type: 'about:blank', title: 'x', status, code } as Problem);
}

describe('BR-265 the saved role comes from the server answer', () => {
  const before: RoleListDto = { items: [role('SUPER_ADMIN', { editable: false }), role('TOHFA_ADMIN'), role('MAIN_WH_ADMIN')] };

  it('BR-265: replaces only the answered role, in place, keeping the order', () => {
    const saved = role('TOHFA_ADMIN', {
      overrides: [{ permissionCode: 'inventory.view', scope: 'none', defaultScope: 'all', updatedBy: null, updatedAt: null }],
    });
    const after = withRole(before, saved);
    expect(after?.items.map((r) => r.code)).toEqual(['SUPER_ADMIN', 'TOHFA_ADMIN', 'MAIN_WH_ADMIN']);
    expect(after?.items[1]).toBe(saved);
    expect(after?.items[0]).toBe(before.items[0]);
    // The cached list is not mutated (React Query compares by reference).
    expect(before.items[1]!.overrides).toEqual([]);
  });

  it('BR-265: a role the list does not hold yet, or no list at all, is left to the refetch', () => {
    expect(withRole(before, role('NEW_ROLE'))).toBe(before);
    expect(withRole(undefined, role('TOHFA_ADMIN'))).toBeUndefined();
  });
});

describe('BR-265 grant write errors', () => {
  it('BR-265a: ROLE_LOCKED, BR-265c: ROLE_GRANT_NOT_ALLOWED and BR-265j: AUTHORIZATION_UNAVAILABLE use the admin error catalogue', () => {
    expect(grantWriteErrorKey(problem('ROLE_LOCKED', 409))).toBe('admin.error.ROLE_LOCKED');
    expect(grantWriteErrorKey(problem('ROLE_GRANT_NOT_ALLOWED', 422))).toBe('admin.error.ROLE_GRANT_NOT_ALLOWED');
    expect(grantWriteErrorKey(problem('AUTHORIZATION_UNAVAILABLE', 503))).toBe('admin.error.AUTHORIZATION_UNAVAILABLE');
  });

  it('BR-265o / BR-265b: 403, 404 and 422 VALIDATION_FAILED say what they mean on this screen', () => {
    expect(grantWriteErrorKey(problem('FORBIDDEN', 403))).toBe('staffAccounts.assign.error.FORBIDDEN');
    expect(grantWriteErrorKey(problem('NOT_FOUND', 404))).toBe('staffAccounts.assign.error.NOT_FOUND');
    expect(grantWriteErrorKey(problem('VALIDATION_FAILED', 422))).toBe('staffAccounts.assign.error.VALIDATION_FAILED');
  });

  it('anything else falls back to the shared admin mapping', () => {
    expect(grantWriteErrorKey(problem('UNAUTHENTICATED', 401))).toBe('admin.error.UNAUTHENTICATED');
    expect(grantWriteErrorKey(problem('BRAND_NEW_CODE', 500))).toBe('admin.error.generic');
    expect(grantWriteErrorKey(new NetworkError(new Error('offline')))).toBe('admin.error.network');
    expect(grantWriteErrorKey(new Error('boom'))).toBe('admin.error.generic');
  });

  it('every write error message exists in English and Tamil, and the Tamil differs', () => {
    const e = { ...(en as Record<string, string>), ...(enAccounts as Record<string, string>) };
    const t = { ...(ta as Record<string, string>), ...(taAccounts as Record<string, string>) };
    for (const err of [
      problem('ROLE_LOCKED', 409),
      problem('ROLE_GRANT_NOT_ALLOWED', 422),
      problem('AUTHORIZATION_UNAVAILABLE', 503),
      problem('FORBIDDEN', 403),
      problem('NOT_FOUND', 404),
      problem('VALIDATION_FAILED', 422),
    ]) {
      const key = grantWriteErrorKey(err);
      expect(e[key], key).toBeTypeOf('string');
      expect(t[key], key).toBeTypeOf('string');
      expect(t[key], key).not.toBe(e[key]);
    }
  });
});
