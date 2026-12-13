/**
 * Admin "My profile" honesty pass (AdminProfileScreen, ProfileFlow, Tohfa
 * Admin settings, Farmer Admin dashboard). Pure Node: the decision logic lives
 * in screens/dashboard/adminProfileModel.ts and is tested here; the screens
 * themselves get source guards, because a render test of this screen crashes
 * in this environment.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../shell/api/client';
import { NEW_PASSWORD_MAX_LENGTH, NEW_PASSWORD_MIN_LENGTH } from '../api/profile';
import { en } from '../i18n';
import adminProfileEn from '../i18n/adminProfile.en.json';
import adminProfileTa from '../i18n/adminProfile.ta.json';
import {
  accountStatusDotTone,
  adminPasswordChangeMessage,
  adminPasswordFormMessage,
  adminProfileBackTarget,
  adminProfileRoleFor,
  assignedRolesText,
  farmerAdminScope,
  farmerAdminSubtitle,
  newPasswordLengthOk,
  resolveProfileRole,
} from '../screens/dashboard/adminProfileModel';

const SCREENS = path.resolve(__dirname, '../screens');
const read = (rel: string) => fs.readFileSync(path.join(SCREENS, rel), 'utf8');
const PROFILE_SRC = read('dashboard/AdminProfileScreen.tsx');
const FLOW_SRC = read('warehouse/profile-settings/ProfileFlow.tsx');
const TOHFA_SETTINGS_SRC = read('settings/TohfaAdminSettingsScreen.tsx');
const FA_DASHBOARD_SRC = read('dashboard/FarmerAdminDashboardScreen.tsx');

describe('change password follows the real policy (docs/openapi.yaml changeOwnPassword, 10..128)', () => {
  it('accepts exactly the server bounds and nothing invented (no upper/lower/digit/special rule)', () => {
    expect(newPasswordLengthOk('a'.repeat(NEW_PASSWORD_MIN_LENGTH - 1))).toBe(false);
    expect(newPasswordLengthOk('a'.repeat(NEW_PASSWORD_MIN_LENGTH))).toBe(true);
    expect(newPasswordLengthOk('a'.repeat(NEW_PASSWORD_MAX_LENGTH))).toBe(true);
    expect(newPasswordLengthOk('a'.repeat(NEW_PASSWORD_MAX_LENGTH + 1))).toBe(false);
    // All lowercase, no digit, no symbol: the server takes it, so must the form.
    expect(adminPasswordFormMessage({ current: 'old-secret', next: 'abcdefghij', confirm: 'abcdefghij' })).toBeNull();
  });

  it('explains every refusal with the real min/max, before any request', () => {
    expect(adminPasswordFormMessage({ current: '', next: 'abcdefghij', confirm: 'abcdefghij' })).toBe(
      en['adminProfile.password.error.required'],
    );
    expect(adminPasswordFormMessage({ current: 'x', next: 'short', confirm: 'short' })).toBe(
      en['adminProfile.password.error.tooShort'].replace('{{min}}', String(NEW_PASSWORD_MIN_LENGTH)),
    );
    const long = 'a'.repeat(NEW_PASSWORD_MAX_LENGTH + 1);
    expect(adminPasswordFormMessage({ current: 'x', next: long, confirm: long })).toBe(
      en['adminProfile.password.error.tooLong'].replace('{{max}}', String(NEW_PASSWORD_MAX_LENGTH)),
    );
    expect(adminPasswordFormMessage({ current: 'x', next: 'abcdefghij', confirm: 'abcdefghik' })).toBe(
      en['adminProfile.password.error.mismatch'],
    );
    expect(adminPasswordFormMessage({ current: 'abcdefghij', next: 'abcdefghij', confirm: 'abcdefghij' })).toBe(
      en['adminProfile.password.error.same'],
    );
  });
});

describe('a refused change is explained, never reported as success', () => {
  it('a wrong current password (401 UNAUTHENTICATED on this route) has its own message', () => {
    const err = new ApiError({ type: 'about:blank', title: 'Unauthenticated', status: 401, code: 'UNAUTHENTICATED' } as never);
    expect(adminPasswordChangeMessage(err)).toBe(en['adminProfile.password.error.currentIncorrect']);
    expect(adminPasswordChangeMessage(new Error('boom'))).toBe(en['admin.error.generic']);
  });

  it('the screen copies of the shared password messages say the same thing in English', () => {
    for (const k of ['required', 'tooShort', 'tooLong', 'mismatch', 'same', 'currentIncorrect'] as const) {
      expect(en[`adminProfile.password.error.${k}`]).toBe(en[`profile.password.error.${k}`]);
    }
  });
});

describe('BR-67: the profile shows only what GET /auth/me sends', () => {
  it('BR-67: assigned roles come from /auth/me roles, de-duplicated and translated', () => {
    expect(
      assignedRolesText({ roles: [{ code: 'FARMER_ADMIN' }, { code: 'FARMER_ADMIN' }] }, 'FARMER_ADMIN'),
    ).toBe(en['adminProfile.role.FARMER_ADMIN']);
    // No roles answered yet: the role the shell was opened for, never an invented list.
    expect(assignedRolesText(undefined, 'TOHFA_ADMIN')).toBe(en['adminProfile.role.TOHFA_ADMIN']);
    expect(assignedRolesText(undefined, null)).toBe('');
  });

  it('BR-67: without a host role the profile describes the own admin role from /auth/me', () => {
    expect(resolveProfileRole(undefined, { roles: [{ code: 'TOHFA_ADMIN' }] })).toBe('TOHFA_ADMIN');
    expect(resolveProfileRole('SUPER_ADMIN', { roles: [{ code: 'TOHFA_ADMIN' }] })).toBe('SUPER_ADMIN');
    // Not answered yet, or no admin role: nothing is assumed.
    expect(resolveProfileRole(undefined, undefined)).toBeNull();
    expect(resolveProfileRole(undefined, { roles: [{ code: 'FARMER' }] })).toBeNull();
  });
});

describe('BR-135: a staff admin holds one role, so the profile offers no role switch', () => {
  it('BR-135: AdminProfileScreen has no switch button, modal, radio card or onSwitchRole', () => {
    expect(PROFILE_SRC).not.toMatch(/Switch Role|Switched to|switchRoleTarget|switchRoleDesc|onSwitchRole|<Modal/);
    // The honest notice stays.
    expect(PROFILE_SRC).toContain("t('adminProfile.roles.assignedNotice')");
  });

  it('BR-135: ProfileFlow no longer hands onSwitchRole to the admin profile', () => {
    expect(FLOW_SRC).toContain('<AdminProfileScreen');
    expect(FLOW_SRC).not.toMatch(/<AdminProfileScreen(?:(?!\/>)[\s\S])*onSwitchRole/);
  });
});

describe('AdminProfileScreen carries no fake success', () => {
  it('none of the fake confirmations or invented timeline entries remain', () => {
    for (const fake of [
      'Password updated successfully',
      'Switched to',
      'Preferences saved successfully',
      'Preferences reset to defaults',
      'Attendance Recorded',
      'Profile Created',
      'handleConfirmAndSave',
      'confirm_password',
      '8–64 characters',
      'A special character',
    ]) {
      expect(PROFILE_SRC).not.toContain(fake);
    }
  });

  it('changes the password through POST /auth/me/change-password and signs out after the server answers', () => {
    expect(PROFILE_SRC).toMatch(/useChangePassword\(\)/);
    expect(PROFILE_SRC).toMatch(/adminPasswordChangeMessage\(changePassword\.error\)/);
    expect(PROFILE_SRC).toContain("t('adminProfile.password.signOutNote')");
    // Success is only reported from run's onDone (after the 204).
    expect(PROFILE_SRC).toMatch(/changePassword\.run\(\s*\{[^}]*currentPassword[^}]*\},\s*\(\)\s*=>/s);
  });

  it('no local-only notification toggles and no unsaved language radio', () => {
    expect(PROFILE_SRC).not.toMatch(/PillSwitch|handleSavePreferences|handleResetPreferences|setLanguageOverride/);
    expect(PROFILE_SRC).toContain('onOpenNotificationSettings');
  });

  it('every adminProfile key it uses exists in English and has a different Tamil string', () => {
    const used = new Set([...PROFILE_SRC.matchAll(/'(adminProfile\.[A-Za-z0-9_.]+)'/g)].map((m) => m[1]!));
    expect(used.size).toBeGreaterThan(0);
    const enCat = adminProfileEn as Record<string, string>;
    const taCat = adminProfileTa as Record<string, string>;
    for (const key of used) {
      expect(enCat[key], key).toBeTypeOf('string');
      expect(taCat[key], key).toBeTypeOf('string');
      expect(taCat[key], key).not.toBe(enCat[key]);
    }
    expect(Object.keys(taCat).sort()).toEqual(Object.keys(enCat).sort());
  });

  it('no hex colours in the screen', () => {
    expect(PROFILE_SRC).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});

describe('the status dot follows the account status (PR #206 review)', () => {
  it('BR-67: green only for ACTIVE; PENDING warns, DISABLED is danger, an unknown status is neutral', () => {
    expect(accountStatusDotTone('ACTIVE')).toBe('success');
    expect(accountStatusDotTone('PENDING')).toBe('warning');
    expect(accountStatusDotTone('DISABLED')).toBe('danger');
    expect(accountStatusDotTone(undefined)).toBe('neutral');
  });

  it('the screen no longer draws an always-green dot', () => {
    expect(PROFILE_SRC).not.toContain('statusDotGreen');
    expect(PROFILE_SRC).toMatch(/accountStatusDotTone\(me\?\.status\)/);
  });
});

describe('warehouse Settings logout dialog is translated (PR #206 review)', () => {
  const SETTINGS_SRC = read('warehouse/profile-settings/SettingsScreen.tsx');

  it('uses the settings.logout.* catalogue keys, no hard-coded English', () => {
    expect(SETTINGS_SRC).not.toContain('title="Logout?"');
    expect(SETTINGS_SRC).not.toContain('confirmLabel="Logout"');
    expect(SETTINGS_SRC).not.toContain('Are you sure you want to sign out');
    expect(SETTINGS_SRC).not.toContain('title="Logout"');
    for (const key of ['settings.row.logout', 'settings.logout.title', 'settings.logout.message', 'settings.logout.confirm']) {
      expect(SETTINGS_SRC, key).toContain(`t('${key}')`);
    }
  });
});

describe('view routing', () => {
  it('back leaves the screen from the view it was opened on, else walks up one level', () => {
    expect(adminProfileBackTarget('main', 'main')).toBe('exit');
    expect(adminProfileBackTarget('security', 'main')).toBe('main');
    expect(adminProfileBackTarget('security', 'security')).toBe('exit');
    expect(adminProfileBackTarget('change_password', 'main')).toBe('security');
    expect(adminProfileBackTarget('change_password', 'change_password')).toBe('exit');
    expect(adminProfileBackTarget('edit', 'security')).toBe('main');
    expect(adminProfileBackTarget('success', 'main')).toBe('main');
  });

  it('ProfileFlow draws the admin profile for zone-free admins whose label the warehouse profile would get wrong', () => {
    expect(adminProfileRoleFor('SUPER_ADMIN')).toBe('SUPER_ADMIN');
    expect(adminProfileRoleFor('FARMER_ADMIN')).toBe('FARMER_ADMIN');
    expect(adminProfileRoleFor('TOHFA_ADMIN')).toBe('TOHFA_ADMIN');
    // Warehouse admins keep the warehouse UserProfileScreen.
    expect(adminProfileRoleFor('MAIN_WH_ADMIN')).toBeNull();
    expect(adminProfileRoleFor('SUB_WH_ADMIN')).toBeNull();
    expect(adminProfileRoleFor(undefined)).toBeNull();
    expect(FLOW_SRC).toMatch(/adminProfileRoleFor\(role\)/);
    expect(FLOW_SRC).toMatch(/onOpenNotificationSettings=\{\(\) => navigate\('NotificationSettings'\)\}/);
  });
});

describe('Farmer Admin is zone-bound, not warehouse-bound', () => {
  it('the scope has no warehouse id and names the zones from /auth/me', () => {
    expect(
      farmerAdminScope({
        roles: [
          { code: 'FARMER_ADMIN', zoneName: 'Kotagiri' },
          { code: 'FARMER', zoneName: 'Ignored' },
          { code: 'FARMER_ADMIN', zoneName: 'Coonoor' },
          { code: 'FARMER_ADMIN', zoneName: 'Kotagiri' },
        ],
      }),
    ).toEqual({ warehouseId: undefined, warehouseName: 'Kotagiri, Coonoor' });
  });

  it('falls back to "Your zone", never a made-up zone or warehouse code', () => {
    const fallback = en['adminProfile.scope.yourZone'];
    expect(farmerAdminScope(null)).toEqual({ warehouseId: undefined, warehouseName: fallback });
    expect(farmerAdminScope({ roles: [{ code: 'FARMER_ADMIN', zoneName: '  ' }] })).toEqual({
      warehouseId: undefined,
      warehouseName: fallback,
    });
    expect(farmerAdminSubtitle(farmerAdminScope({ roles: [{ code: 'FARMER_ADMIN', zoneName: 'Kotagiri' }] }))).toBe(
      en['adminProfile.farmerAdmin.subtitle'].replace('{{zone}}', 'Kotagiri'),
    );
  });

  it('the dashboard passes that scope to both flows, not the fake "farmer-admin" warehouse', () => {
    expect(FA_DASHBOARD_SRC).not.toMatch(/'farmer-admin'|Farmer Admin Zone|warehouseName: 'Farmer Admin'/);
    expect(FA_DASHBOARD_SRC).toMatch(/farmerAdminScope\(user\)/);
    expect(FA_DASHBOARD_SRC).toMatch(/role="FARMER_ADMIN"/);
  });
});

describe('Tohfa Admin "My profile" opens the real profile', () => {
  it('renders AdminProfileScreen in its own view (role from /auth/me), with no "not available" fallback on the row', () => {
    expect(TOHFA_SETTINGS_SRC).toMatch(/view === 'profile'\) \{\s*return \(\s*<AdminProfileScreen/);
    // The settings file names no role (settings_screen.test.tsx); the profile reads it from /auth/me.
    expect(TOHFA_SETTINGS_SRC).not.toMatch(/<AdminProfileScreen(?:(?!\/>)[\s\S])*role=/);
    expect(TOHFA_SETTINGS_SRC).not.toMatch(/onNavigateProfile \?\? \(\(\) => Alert/);
  });
});
