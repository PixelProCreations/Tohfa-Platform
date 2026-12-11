/**
 * BR-265: the Assign Access grant editor. Every decision the screen makes is a
 * pure helper in accessGrantEditor.ts, tested here in plain Node (render tests
 * cannot run in this vitest setup):
 *   - who may edit (role.permission.edit AND the role is `editable`);
 *   - the defaults of every role, derived from GET /roles alone;
 *   - the privilege ceiling (BR-265 item 4), mirrored so the screen never offers
 *     a choice the server would refuse with ROLE_GRANT_NOT_ALLOWED;
 *   - the local draft and the patch-style PUT body built from it;
 *   - override / changed flags and the module switch;
 *   - ROLE_GRANT_NOT_ALLOWED `meta.violations` turned into plain-language lines.
 */
import { describe, expect, it } from 'vitest';
import type { Problem } from '@tohfa/shared-types';
import { ApiError } from '../../../shell/api/client';
import type { RoleDefinitionDto, RolePermissionGrantDto } from '../api/roles';
import en from '../i18n/en.json';
import ta from '../i18n/ta.json';
import enAccounts from '../i18n/staffAccounts.en.json';
import taAccounts from '../i18n/staffAccounts.ta.json';
import {
  ROLE_PERMISSION_EDIT,
  checkGrant,
  defaultScopeOf,
  editorMode,
  grantBlockKey,
  grantDraftBody,
  grantEditorModules,
  moduleToggle,
  setDraftScope,
  violationLines,
} from '../screens/warehouse/staff-attendance/accessGrantEditor';

function grant(code: string, module: string, scope: RolePermissionGrantDto['scope'], over: Partial<RolePermissionGrantDto> = {}): RolePermissionGrantDto {
  return { code, module, description: `${code} description`, scope, predicate: null, isOverride: false, defaultScope: scope, ...over };
}

const STAFF = 'Workforce & Staff';
const PRICING = 'Market & Pricing';
const PRODUCE = 'Produce Control';
const INVENTORY = 'Inventory & Warehouse';
const REPORTS = 'Notifications & Reports';
const FARMERS = 'Farmers Management';

/**
 * Shaped like docs/rbac.json, in miniature:
 *   role.permission.edit     SA all                       (the editor permission)
 *   pricing.ceiling.set      SA all                       (Super-Admin-only by design)
 *   listing.approve          SA all, TA conditional       (predicate NOT_OWN_LISTING)
 *   inventory.view           SA all, TA all, MW own, SW own
 *   report.export            SA all, MW view
 *   farmer.profile.view_all  SA all, TA all
 * TOHFA_ADMIN has removed inventory.view in-app (an override to `none`).
 */
const ROLES: RoleDefinitionDto[] = [
  {
    code: 'SUPER_ADMIN',
    name: 'Super Admin',
    level: 1,
    scopeDimension: null,
    summary: null,
    editable: false,
    overrides: [],
    permissions: [
      grant('farmer.profile.view_all', FARMERS, 'all'),
      grant('inventory.view', INVENTORY, 'all'),
      grant('listing.approve', PRODUCE, 'all'),
      grant('pricing.ceiling.set', PRICING, 'all'),
      grant('report.export', REPORTS, 'all'),
      grant('role.permission.edit', STAFF, 'all'),
    ],
  },
  {
    code: 'TOHFA_ADMIN',
    name: 'TOHFA Admin',
    level: 2,
    scopeDimension: null,
    summary: null,
    editable: true,
    overrides: [{ permissionCode: 'inventory.view', scope: 'none', defaultScope: 'all', updatedBy: null, updatedAt: null }],
    permissions: [
      grant('farmer.profile.view_all', FARMERS, 'all'),
      grant('listing.approve', PRODUCE, 'conditional', { predicate: 'NOT_OWN_LISTING' }),
    ],
  },
  {
    code: 'MAIN_WH_ADMIN',
    name: 'Main Warehouse Admin',
    level: 4,
    scopeDimension: 'warehouse_id',
    summary: null,
    editable: true,
    overrides: [],
    permissions: [grant('inventory.view', INVENTORY, 'own'), grant('report.export', REPORTS, 'view')],
  },
  {
    code: 'SUB_WH_ADMIN',
    name: 'Sub Warehouse Admin',
    level: 5,
    scopeDimension: 'warehouse_id',
    summary: null,
    editable: true,
    overrides: [],
    permissions: [grant('inventory.view', INVENTORY, 'own')],
  },
  { code: 'FARMER', name: 'Farmer', level: 6, scopeDimension: 'farmer_id', summary: null, editable: false, overrides: [], permissions: [] },
];

const allow = () => true;
const deny = () => false;

describe('BR-265 who may edit', () => {
  it('BR-265: edits only with role.permission.edit and an editable role', () => {
    const ta = ROLES[1]!;
    expect(editorMode((code) => code === ROLE_PERMISSION_EDIT, ta)).toBe('edit');
    expect(ROLE_PERMISSION_EDIT).toBe('role.permission.edit');
  });

  it('BR-265: a locked role is read-only even for the editor', () => {
    expect(editorMode(allow, ROLES[0]!)).toBe('locked');
    expect(editorMode(allow, ROLES[4]!)).toBe('locked');
  });

  it('BR-265: a viewer without role.permission.edit is read-only, whatever the role', () => {
    expect(editorMode(deny, ROLES[1]!)).toBe('noPermission');
    expect(editorMode(deny, ROLES[0]!)).toBe('noPermission');
  });

  it('no role picked yet is its own state', () => {
    expect(editorMode(allow, undefined)).toBe('none');
  });
});

describe('BR-265 defaults derived from GET /roles', () => {
  it('a granted row carries its default; a removal override carries it in overrides; anything else is none', () => {
    expect(defaultScopeOf(ROLES, 'TOHFA_ADMIN', 'listing.approve')).toBe('conditional');
    expect(defaultScopeOf(ROLES, 'TOHFA_ADMIN', 'inventory.view')).toBe('all');
    expect(defaultScopeOf(ROLES, 'TOHFA_ADMIN', 'report.export')).toBe('none');
    expect(defaultScopeOf(ROLES, 'NO_SUCH_ROLE', 'report.export')).toBe('none');
  });
});

describe('BR-265 privilege ceiling, mirrored from apps/api/src/rbac/grantPolicy.ts', () => {
  it('BR-265g: the default and none are always allowed', () => {
    expect(checkGrant(ROLES, 'TOHFA_ADMIN', 'listing.approve', 'conditional')).toBeNull();
    expect(checkGrant(ROLES, 'TOHFA_ADMIN', 'listing.approve', 'none')).toBeNull();
    expect(checkGrant(ROLES, 'TOHFA_ADMIN', 'pricing.ceiling.set', 'none')).toBeNull();
  });

  it('BR-265c: SUPER_ADMIN_ONLY - a permission only the editors hold is never granted', () => {
    expect(checkGrant(ROLES, 'TOHFA_ADMIN', 'pricing.ceiling.set', 'all')).toBe('SUPER_ADMIN_ONLY');
    expect(checkGrant(ROLES, 'MAIN_WH_ADMIN', 'role.permission.edit', 'all')).toBe('SUPER_ADMIN_ONLY');
  });

  it('BR-265d: PREDICATE_MUST_STAY - a conditional default stays conditional or none', () => {
    expect(checkGrant(ROLES, 'TOHFA_ADMIN', 'listing.approve', 'all')).toBe('PREDICATE_MUST_STAY');
  });

  it('BR-265e: CONDITIONAL_NOT_DEFAULT and SCOPE_NOT_IN_USE', () => {
    expect(checkGrant(ROLES, 'TOHFA_ADMIN', 'inventory.view', 'conditional')).toBe('CONDITIONAL_NOT_DEFAULT');
    expect(checkGrant(ROLES, 'TOHFA_ADMIN', 'report.export', 'own')).toBe('SCOPE_NOT_IN_USE');
    expect(checkGrant(ROLES, 'TOHFA_ADMIN', 'report.export', 'view')).toBeNull();
  });

  it('BR-265f: DIMENSION_ESCAPE - a warehouse-confined role is not raised to all', () => {
    expect(checkGrant(ROLES, 'SUB_WH_ADMIN', 'inventory.view', 'all')).toBe('DIMENSION_ESCAPE');
    expect(checkGrant(ROLES, 'TOHFA_ADMIN', 'report.export', 'all')).toBeNull();
  });

  it('BR-265a: a locked role allows nothing', () => {
    expect(checkGrant(ROLES, 'SUPER_ADMIN', 'report.export', 'none')).toBe('ROLE_LOCKED');
  });
});

describe('BR-265 editor rows', () => {
  const modules = grantEditorModules(ROLES, 'TOHFA_ADMIN', {});
  const row = (code: string) => modules.flatMap((m) => m.rows).find((r) => r.code === code)!;

  it('lists every permission of every module, not only the granted ones', () => {
    expect(modules.map((m) => m.module)).toEqual([FARMERS, INVENTORY, PRODUCE, PRICING, REPORTS, STAFF]);
    expect(modules.find((m) => m.module === REPORTS)!.rows.map((r) => r.code)).toEqual(['report.export']);
  });

  it('a removal override shows as off, overridden, with its default', () => {
    expect(row('inventory.view')).toMatchObject({ scope: 'none', serverScope: 'none', defaultScope: 'all', isOverride: true, changed: false });
    expect(row('inventory.view').onScope).toBe('all');
    expect(modules.find((m) => m.module === INVENTORY)!.hasOverride).toBe(true);
  });

  it('switching on gives the default, or the narrowest scope the ceiling allows', () => {
    expect(row('listing.approve').legalScopes).toEqual(['conditional']);
    expect(row('report.export').onScope).toBe('view');
    expect(row('report.export').legalScopes).toEqual(['view', 'all']);
  });

  it('a permission that can never be granted is blocked with its reason', () => {
    expect(row('pricing.ceiling.set')).toMatchObject({ onScope: null, blockedReason: 'SUPER_ADMIN_ONLY' });
    const sub = grantEditorModules(ROLES, 'SUB_WH_ADMIN', {}).flatMap((m) => m.rows);
    expect(sub.find((r) => r.code === 'farmer.profile.view_all')).toMatchObject({ onScope: null, blockedReason: 'DIMENSION_ESCAPE' });
    expect(grantBlockKey('SUPER_ADMIN_ONLY')).toBe('staffAccounts.assign.blocked.SUPER_ADMIN_ONLY');
  });

  it('a granted row is never blocked: removing is always allowed', () => {
    expect(row('farmer.profile.view_all').blockedReason).toBeNull();
  });
});

describe('BR-265 draft and PUT body (patch-style)', () => {
  it('only rows that differ from the server are sent, ordered by code', () => {
    let draft = setDraftScope(ROLES, 'TOHFA_ADMIN', {}, 'report.export', 'view');
    draft = setDraftScope(ROLES, 'TOHFA_ADMIN', draft, 'farmer.profile.view_all', 'none');
    expect(grantDraftBody(ROLES, 'TOHFA_ADMIN', draft)).toEqual({
      grants: [
        { permissionCode: 'farmer.profile.view_all', scope: 'none' },
        { permissionCode: 'report.export', scope: 'view' },
      ],
    });
  });

  it('setting a row back to the server value drops it from the draft', () => {
    const draft = setDraftScope(ROLES, 'TOHFA_ADMIN', {}, 'report.export', 'view');
    expect(setDraftScope(ROLES, 'TOHFA_ADMIN', draft, 'report.export', 'none')).toEqual({});
    expect(grantDraftBody(ROLES, 'TOHFA_ADMIN', {})).toBeNull();
  });

  it('restoring a removed grant to its default sends the default (the server then clears the override)', () => {
    const draft = setDraftScope(ROLES, 'TOHFA_ADMIN', {}, 'inventory.view', 'all');
    expect(grantDraftBody(ROLES, 'TOHFA_ADMIN', draft)).toEqual({ grants: [{ permissionCode: 'inventory.view', scope: 'all' }] });
    const restored = grantEditorModules(ROLES, 'TOHFA_ADMIN', draft).flatMap((m) => m.rows).find((r) => r.code === 'inventory.view')!;
    expect(restored).toMatchObject({ scope: 'all', isOverride: false, changed: true });
  });
});

describe('BR-265 module switch', () => {
  it('off removes every grant in the module', () => {
    const mod = grantEditorModules(ROLES, 'MAIN_WH_ADMIN', {}).find((m) => m.module === INVENTORY)!;
    expect(mod.on).toBe(true);
    expect(moduleToggle(mod, false)).toEqual({ 'inventory.view': 'none' });
  });

  it('on restores the defaults of the module', () => {
    const mod = grantEditorModules(ROLES, 'TOHFA_ADMIN', {}).find((m) => m.module === INVENTORY)!;
    expect(mod.on).toBe(false);
    expect(moduleToggle(mod, true)).toEqual({ 'inventory.view': 'all' });
  });

  it('on with no default in the module grants nothing (the screen opens the list instead)', () => {
    const mod = grantEditorModules(ROLES, 'TOHFA_ADMIN', {}).find((m) => m.module === REPORTS)!;
    expect(moduleToggle(mod, true)).toBeNull();
    const pricing = grantEditorModules(ROLES, 'TOHFA_ADMIN', {}).find((m) => m.module === PRICING)!;
    expect(pricing.canTurnOn).toBe(false);
  });
});

describe('BR-265 ROLE_GRANT_NOT_ALLOWED violations', () => {
  function notAllowed(meta: Record<string, unknown>): ApiError {
    return new ApiError({ type: 'about:blank', title: 'x', status: 422, code: 'ROLE_GRANT_NOT_ALLOWED', meta } as Problem);
  }

  it('names each refused permission by its description with a plain-language reason', () => {
    const err = notAllowed({
      roleCode: 'TOHFA_ADMIN',
      violations: [
        { permissionCode: 'pricing.ceiling.set', scope: 'all', reason: 'SUPER_ADMIN_ONLY' },
        { permissionCode: 'unknown.code', scope: 'all', reason: 'SOMETHING_NEW' },
      ],
    });
    expect(violationLines(err, ROLES)).toEqual([
      { permission: 'pricing.ceiling.set description', reasonKey: 'staffAccounts.assign.blocked.SUPER_ADMIN_ONLY' },
      { permission: 'unknown.code', reasonKey: 'staffAccounts.assign.blocked.generic' },
    ]);
  });

  it('anything else gives no lines', () => {
    expect(violationLines(notAllowed({}), ROLES)).toEqual([]);
    expect(violationLines(notAllowed({ violations: 'x' }), ROLES)).toEqual([]);
    expect(violationLines(new Error('x'), ROLES)).toEqual([]);
  });
});

describe('BR-265 strings', () => {
  it('the error codes have admin messages in English and Tamil, and the Tamil differs', () => {
    const e = en as Record<string, string>;
    const t = ta as Record<string, string>;
    for (const code of ['ROLE_LOCKED', 'ROLE_GRANT_NOT_ALLOWED', 'AUTHORIZATION_UNAVAILABLE']) {
      const key = `admin.error.${code}`;
      expect(e[key], key).toBeTypeOf('string');
      expect(t[key], key).toBeTypeOf('string');
      expect(t[key], key).not.toBe(e[key]);
    }
  });

  it('every editor string exists in English and Tamil, and the Tamil differs', () => {
    const e = enAccounts as Record<string, string>;
    const t = taAccounts as Record<string, string>;
    const keys = Object.keys(e).filter((k) => k.startsWith('staffAccounts.assign.') && !k.startsWith('staffAccounts.assign.userOption'));
    expect(keys).toContain('staffAccounts.assign.save');
    expect(keys).toContain('staffAccounts.assign.blocked.SUPER_ADMIN_ONLY');
    for (const key of keys) {
      expect(t[key], key).toBeTypeOf('string');
      expect(t[key], key).not.toBe(e[key]);
    }
  });
});
