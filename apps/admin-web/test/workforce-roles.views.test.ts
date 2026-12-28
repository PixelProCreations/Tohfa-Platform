/**
 * Roles and Assign & Access wiring, checked by source as the mobile staff_assign_access_controls
 * test checks AssignAccessScreen.tsx (no Angular TestBed in `node --test`): the registry maps
 * the two URL views, the user select is fed by the real directory, Save and Reset go through an
 * explicit confirmation and the PUT / DELETE, edits only in edit mode, the read-only notes exist,
 * and no dead control from the old screen (role type, select-all, expiry, a Save that only closes)
 * is drawn.
 */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';

const DIR = path.join(__dirname, '..', 'src', 'app', 'features', 'workforce');
const read = (file: string) => fs.readFileSync(path.join(DIR, file), 'utf8');

describe('workforce-roles views registry', () => {
  it('registers exactly roles and assign-access', () => {
    const src = read('workforce-roles.views.ts');
    assert.match(src, /roles:\s*RolesListComponent/);
    assert.match(src, /'assign-access':\s*AssignAccessComponent/);
  });
});

describe('Roles view', () => {
  const src = read('roles-list.component.ts');

  it('reads GET /roles only when allowed, filters with filterRoles and opens Assign Access on a role', () => {
    assert.ok(src.includes('canViewRoles('));
    assert.ok(src.includes('filterRoles('));
    assert.match(src, /nav\.go\('assign-access', \{ role: /);
  });

  it('draws no hard-coded colour or inline style', () => {
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/);
    assert.ok(!src.includes('style="'));
  });
});

describe('Assign & Access view', () => {
  const src = ['assign-access.component.ts', 'assign-access-permissions.component.ts', 'assign-access-confirm.component.ts']
    .map(read)
    .join('\n');

  it('reads the admin directory and offers it in the user select', () => {
    assert.ok(src.includes('adminDirectory('));
    assert.ok(src.includes('assignUserOptions('));
    assert.ok(src.includes('roleCodeForAdminUser('));
  });

  it('draws no permanently disabled dropdown and no dead expiry form or role type', () => {
    assert.ok(!src.includes('staffAccess.assign.roleType'));
    assert.ok(!src.includes('staffAccess.assign.select'));
    assert.ok(!src.includes('setAccessRow'));
  });

  it('never fakes a save: Save confirms, then sends the draft with the PUT, and never just closes', () => {
    assert.ok(!src.includes("'staffAccess.assign.save'"));
    assert.ok(src.includes("'staffAccounts.assign.save'"));
    assert.ok(src.includes("'staffAccounts.assign.confirmSaveTitle'"));
    assert.ok(src.includes('grantDraftBody('));
    assert.ok(src.includes('updateRolePermissions('));
    assert.ok(src.includes('grantWriteErrorMessage('));
  });

  it('BR-300: edits only in edit mode; a locked role or a viewer without the permission stays read-only with a note', () => {
    assert.ok(src.includes('editorMode('));
    assert.ok(src.includes("=== 'edit'"));
    assert.ok(src.includes('readOnlyNoteKey('));
    assert.ok(src.includes("'staffAccounts.assign.confirmResetTitle'"));
    assert.ok(src.includes('resetRoleOverrides('));
  });

  it('draws no hard-coded colour or inline style', () => {
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/);
    assert.ok(!src.includes('style="'));
  });
});
