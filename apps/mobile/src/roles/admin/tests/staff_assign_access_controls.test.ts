/**
 * Assign & Access (SA-M14): the selectors must act. Root cause of "the
 * dropdowns do not work": the admin-user select was hard-wired `disabled`
 * (the screen claimed no admin-user list exists, but GET /admin/accounts is
 * readable with role.definition.view), dead controls (role type, select-all,
 * expiry form, a Save that only closed the screen) were drawn for writes the
 * server did not have, and the role / permission menus used a
 * touchable backdrop as the PARENT of the menu, the pattern OptionSheetModal
 * replaced on Create account.
 *
 * Since BR-265 the server has the write (role.permission.edit), so the screen
 * has a real Save; its rules are tested in staff_access_grant_editor.test.ts.
 *
 * Pure helpers are tested here; the screen is checked by source (render tests
 * cannot run in this Node-only vitest setup).
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AdminAccountListItemDto } from '../api/adminAccounts';
import type { RoleDefinitionDto } from '../api/roles';
import enAccounts from '../i18n/staffAccounts.en.json';
import taAccounts from '../i18n/staffAccounts.ta.json';
import {
  assignPickerState,
  assignRoleOptions,
  assignUserOptions,
  roleCodeForAdminUser,
} from '../screens/warehouse/staff-attendance/accessMappers';

const ROLES: RoleDefinitionDto[] = [
  { code: 'SUPER_ADMIN', name: 'Super Admin', level: 1, scopeDimension: null, summary: null, permissions: [], editable: false, overrides: [] },
  { code: 'TOHFA_ADMIN', name: 'TOHFA Admin', level: 2, scopeDimension: null, summary: null, permissions: [], editable: false, overrides: [] },
  { code: 'MAIN_WH_ADMIN', name: 'Main Warehouse Admin', level: 4, scopeDimension: 'warehouse_id', summary: null, permissions: [], editable: false, overrides: [] },
];

function admin(over: Partial<AdminAccountListItemDto> = {}): AdminAccountListItemDto {
  return { id: 'u1', fullName: 'Meena V', email: null, roleCode: 'TOHFA_ADMIN', roles: ['TOHFA_ADMIN'], status: 'ACTIVE', zones: [], ...over };
}

describe('BR-109 Assign & Access selectors', () => {
  it('a picked admin user opens on their own role', () => {
    expect(roleCodeForAdminUser(admin(), ROLES)).toBe('TOHFA_ADMIN');
  });

  it('falls back to the highest-authority known role when roleCode has no definition', () => {
    expect(roleCodeForAdminUser(admin({ roleCode: 'GONE', roles: ['MAIN_WH_ADMIN', 'TOHFA_ADMIN'] }), ROLES)).toBe('TOHFA_ADMIN');
    expect(roleCodeForAdminUser(admin({ roleCode: 'GONE', roles: ['GONE'] }), ROLES)).toBeUndefined();
  });

  it('role options carry the definitions in server order with the selection marked', () => {
    expect(assignRoleOptions(ROLES, 'MAIN_WH_ADMIN')).toEqual([
      { value: 'SUPER_ADMIN', label: 'Super Admin', selected: false, disabled: false },
      { value: 'TOHFA_ADMIN', label: 'TOHFA Admin', selected: false, disabled: false },
      { value: 'MAIN_WH_ADMIN', label: 'Main Warehouse Admin', selected: true, disabled: false },
    ]);
  });

  it('user options name each admin with the name of their role', () => {
    const rows = assignUserOptions([admin(), admin({ id: 'u2', fullName: 'Ravi', roleCode: 'X', roles: ['X'] })], ROLES, 'u2');
    expect(rows).toEqual([
      { value: 'u1', name: 'Meena V', roleName: 'TOHFA Admin', selected: false },
      { value: 'u2', name: 'Ravi', roleName: 'X', selected: true },
    ]);
  });

  it('a select opens only once its options are loaded; loading, failure and empty are told apart', () => {
    expect(assignPickerState({ loading: true, failed: false, count: 0 })).toBe('loading');
    expect(assignPickerState({ loading: false, failed: true, count: 0 })).toBe('failed');
    expect(assignPickerState({ loading: false, failed: false, count: 0 })).toBe('empty');
    expect(assignPickerState({ loading: false, failed: false, count: 3 })).toBe('ready');
    // Options already on screen stay pickable while a later page loads or a refresh fails.
    expect(assignPickerState({ loading: true, failed: true, count: 3 })).toBe('ready');
  });
});

describe('Assign & Access screen wiring', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'screens', 'warehouse', 'staff-attendance', 'AssignAccessScreen.tsx'),
    'utf8',
  );

  it('reads the admin directory and offers it through OptionSheetModal', () => {
    expect(source).toContain('useAdminAccountsDirectory(');
    expect(source.match(/<OptionSheetModal/g)?.length).toBe(2);
    expect(source).not.toContain('showRolePicker');
  });

  it('draws no permanently disabled dropdown and no dead expiry form', () => {
    expect(source).not.toMatch(/disabled accessibilityState=\{\{ disabled: true \}\}/);
    expect(source).not.toContain('setAccessRow');
    expect(source).not.toContain('staffAccess.assign.roleType');
  });

  it('never fakes a save: Save confirms, then sends the draft with the PUT mutation, and never just closes', () => {
    // BR-265 replaced "no Save at all" (there was no write route) with a real one.
    // The old dead button's key is still never drawn.
    expect(source).not.toContain("t('staffAccess.assign.save')");
    expect(source).not.toMatch(/disabled onPress=\{onBack\}/);
    expect(source).toContain("'staffAccounts.assign.save'");
    expect(source).toMatch(/onPress=\{onSave\}/);
    expect(source).toContain('Alert.alert(');
    expect(source).toContain('save.mutate(');
    expect(source).toContain('grantDraftBody(');
    // A failed write is worded by the tested helper (staff_assign_access_writes.test.ts).
    expect(source).toContain('grantWriteErrorKey(writeError)');
    // The success state comes from the server: the draft is cleared only in onSuccess.
    expect(source).not.toMatch(/save\.mutate\([^]*?\);\s*setDraft\(\{\}\)/);
  });

  it('BR-265: edits only in edit mode; a locked role or a viewer without the permission stays read-only with a note', () => {
    expect(source).toContain('editorMode(can, selected)');
    expect(source).toContain("mode === 'edit'");
    expect(source).toContain("'staffAccounts.assign.readOnly.locked'");
    expect(source).toContain("'staffAccounts.assign.readOnly.noPermission'");
    expect(source).toContain('onReset');
    expect(source).toContain('reset.mutate(');
  });

  it('the permissions sheet backdrop is a sibling of the list, never its parent', () => {
    expect(source).not.toMatch(/<TouchableOpacity style=\{styles\.overlay\}/);
    expect(source).toContain('StyleSheet.absoluteFill');
  });

  it('new strings exist in English and Tamil, and the Tamil differs', () => {
    const en = enAccounts as Record<string, string>;
    const ta = taAccounts as Record<string, string>;
    for (const key of [
      'staffAccounts.assign.userOption',
      'staffAccounts.assign.loading',
      'staffAccounts.assign.usersFailed',
      'staffAccounts.assign.noUsers',
      'staffAccounts.assign.noRoles',
      'staffAccounts.assign.grantsTitle',
    ]) {
      expect(en[key], key).toBeTypeOf('string');
      expect(ta[key], key).toBeTypeOf('string');
      expect(ta[key], key).not.toBe(en[key]);
      expect(source, key).toContain(key);
    }
  });
});
