/**
 * Pure logic behind the Settings module (features/settings/settings.logic.ts), mirrored from the
 * Super Admin mobile ProfileFlow (origin/Dev apps/mobile/src/roles/admin/screens/warehouse/
 * profile-settings/mappers.ts, dashboard/adminProfileModel.ts and api/profile.ts).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ADMIN_NOTIFICATION_CATEGORIES,
  LOCALES,
  NEW_PASSWORD_MAX_LENGTH,
  NEW_PASSWORD_MIN_LENGTH,
  NOTIFICATION_PREFERENCE_GROUPS,
  assignedRolesText,
  assignedZoneOf,
  buildUpdateMeBody,
  canOpenSettingsView,
  changedPreferences,
  defaultPreferenceState,
  filterHelpArticles,
  isCurrentPasswordWrong,
  localeOf,
  newPasswordLengthOk,
  parseSettingsView,
  passwordFormErrorKey,
  resolveProfileRole,
  settingsBackTarget,
  settingsHubSections,
  toHelpView,
  toPreferenceState,
  toSessionRow,
} from '../src/app/features/settings/settings.logic';

const all = () => true;
const none = () => false;
const only = (...codes: string[]) => (code: string) => codes.includes(code);

describe('password form (POST /auth/me/change-password, 10..128)', () => {
  it('uses the openapi changeOwnPassword bounds', () => {
    assert.equal(NEW_PASSWORD_MIN_LENGTH, 10);
    assert.equal(NEW_PASSWORD_MAX_LENGTH, 128);
  });

  it('requires all three fields', () => {
    assert.equal(passwordFormErrorKey({ current: '', next: 'abcdefghij', confirm: 'abcdefghij' }), 'profile.password.error.required');
    assert.equal(passwordFormErrorKey({ current: 'x', next: '', confirm: '' }), 'profile.password.error.required');
  });

  it('rejects 9 characters and accepts exactly 10', () => {
    assert.equal(passwordFormErrorKey({ current: 'old', next: 'a'.repeat(9), confirm: 'a'.repeat(9) }), 'profile.password.error.tooShort');
    assert.equal(passwordFormErrorKey({ current: 'old', next: 'a'.repeat(10), confirm: 'a'.repeat(10) }), null);
  });

  it('accepts exactly 128 and rejects 129', () => {
    assert.equal(passwordFormErrorKey({ current: 'old', next: 'a'.repeat(128), confirm: 'a'.repeat(128) }), null);
    assert.equal(passwordFormErrorKey({ current: 'old', next: 'a'.repeat(129), confirm: 'a'.repeat(129) }), 'profile.password.error.tooLong');
  });

  it('requires the confirmation to match, then a different password', () => {
    assert.equal(passwordFormErrorKey({ current: 'old', next: 'a'.repeat(10), confirm: 'b'.repeat(10) }), 'profile.password.error.mismatch');
    assert.equal(passwordFormErrorKey({ current: 'a'.repeat(10), next: 'a'.repeat(10), confirm: 'a'.repeat(10) }), 'profile.password.error.same');
  });

  it('newPasswordLengthOk drives the requirement tick', () => {
    assert.equal(newPasswordLengthOk('a'.repeat(9)), false);
    assert.equal(newPasswordLengthOk('a'.repeat(10)), true);
    assert.equal(newPasswordLengthOk('a'.repeat(129)), false);
  });

  it('a 401 UNAUTHENTICATED on this route means the current password is wrong', () => {
    assert.equal(isCurrentPasswordWrong({ status: 401, problem: { code: 'UNAUTHENTICATED' } }), true);
    assert.equal(isCurrentPasswordWrong({ status: 422, problem: { code: 'VALIDATION_FAILED' } }), false);
    assert.equal(isCurrentPasswordWrong(null), false);
    // the interceptor's retried request fails as a raw HttpErrorResponse
    assert.equal(isCurrentPasswordWrong({ status: 401, error: { code: 'UNAUTHENTICATED' } }), true);
  });
});

describe('profile edit (PATCH /auth/me, BR-33 / BR-82)', () => {
  it('offers exactly the two locales', () => {
    assert.deepEqual([...LOCALES], ['en', 'ta']);
    assert.equal(localeOf('ta'), 'ta');
    assert.equal(localeOf('fr'), 'en');
    assert.equal(localeOf(undefined), 'en');
  });

  it('sends only fullName and preferredLocale, trimmed, keeping the old name when blank', () => {
    assert.deepEqual(buildUpdateMeBody('  Asha  ', 'Old', 'ta'), { fullName: 'Asha', preferredLocale: 'ta' });
    assert.deepEqual(buildUpdateMeBody('   ', 'Old', 'en'), { fullName: 'Old', preferredLocale: 'en' });
    assert.deepEqual(Object.keys(buildUpdateMeBody('A', 'B', 'en')).sort(), ['fullName', 'preferredLocale']);
  });

  it('resolves the role from the account, never inventing one', () => {
    assert.equal(resolveProfileRole({ roles: [{ code: 'SUPER_ADMIN' }] }), 'SUPER_ADMIN');
    assert.equal(resolveProfileRole({ roles: [{ code: 'FARMER' }] }), null);
    assert.equal(resolveProfileRole(undefined), null);
  });

  it('lists the assigned roles de-duplicated and the zone or the dash', () => {
    assert.equal(assignedRolesText({ roles: [{ code: 'SUPER_ADMIN' }, { code: 'SUPER_ADMIN' }] }, 'SUPER_ADMIN'), 'Super Admin');
    assert.equal(assignedRolesText({ roles: [] }, 'SUPER_ADMIN'), 'Super Admin');
    assert.equal(assignedZoneOf({ roles: [{ code: 'SUPER_ADMIN' }] }, 'SUPER_ADMIN'), '—');
    assert.equal(assignedZoneOf({ roles: [{ code: 'FARMER_ADMIN', zoneName: 'Ooty' }] }, 'FARMER_ADMIN'), 'Ooty');
    assert.equal(assignedZoneOf({ roles: [] }, 'MAIN_WH_ADMIN'), 'All Warehouses');
  });
});

describe('notification preferences (BR-82, 14 categories)', () => {
  it('has the 14 categories in screen order, master first', () => {
    assert.equal(ADMIN_NOTIFICATION_CATEGORIES.length, 14);
    assert.equal(ADMIN_NOTIFICATION_CATEGORIES[0], 'IN_APP_MASTER');
    assert.equal(ADMIN_NOTIFICATION_CATEGORIES[13], 'SECURITY_ALERTS');
  });

  it('puts every non-master category in exactly one group', () => {
    const grouped = NOTIFICATION_PREFERENCE_GROUPS.flatMap((g) => g.items.map((i) => i.category));
    assert.equal(grouped.length, 13);
    assert.equal(new Set(grouped).size, 13);
    assert.ok(!grouped.includes('IN_APP_MASTER' as never));
  });

  it('defaults every category on and overlays the stored rows', () => {
    assert.ok(Object.values(defaultPreferenceState()).every((v) => v === true));
    const state = toPreferenceState({
      items: [
        { category: 'ORDER_CONFIRMED', enabled: false },
        { category: 'NOT_A_CATEGORY' as never, enabled: false },
      ],
    });
    assert.equal(state.ORDER_CONFIRMED, false);
    assert.equal(state.SECURITY_ALERTS, true);
    assert.equal(Object.keys(state).length, 14);
  });

  it('saves only what changed, in screen order', () => {
    const saved = defaultPreferenceState();
    const draft = { ...saved, SECURITY_ALERTS: false, GOODS_RECEIVING: false };
    assert.deepEqual(changedPreferences(saved, draft), [
      { category: 'GOODS_RECEIVING', enabled: false },
      { category: 'SECURITY_ALERTS', enabled: false },
    ]);
    assert.deepEqual(changedPreferences(saved, saved), []);
  });
});

describe('sessions (GET /auth/me/sessions, BR-67)', () => {
  it('maps only the allow-listed fields with the dash for missing ones', () => {
    const row = toSessionRow(
      {
        id: 's1',
        platform: 'web',
        userAgent: '  ',
        issuedAt: '2026-12-01T04:30:00.000Z',
        lastSeenAt: null,
        lastSeenIp: null,
        expiresAt: '2026-12-31T04:30:00.000Z',
      },
      new Date('2026-12-02T00:00:00.000Z'),
    );
    assert.equal(row.id, 's1');
    assert.equal(row.device, 'Web browser');
    assert.equal(row.userAgent, null);
    assert.equal(row.lastActive, null);
    assert.equal(row.ip, null);
    assert.match(row.started, /2026/);
    assert.match(row.expires, /2026/);
  });

  it('labels an unknown platform', () => {
    const row = toSessionRow(
      { id: 's', platform: null, userAgent: null, issuedAt: '2026-12-01T00:00:00Z', lastSeenAt: null, lastSeenIp: '10.0.0.1', expiresAt: '2026-12-02T00:00:00Z' },
      new Date('2026-12-01T00:00:00Z'),
    );
    assert.equal(row.device, 'Unknown device');
    assert.equal(row.ip, '10.0.0.1');
  });
});

describe('help (GET /admin/help)', () => {
  const view = toHelpView({
    items: [
      { id: '1', category: 'Orders', locale: 'en', title: 'How to refund', body: 'Open the order', sortOrder: 1 },
      { id: '2', category: 'Wallet', locale: 'en', title: 'Top up', body: 'Cash only', sortOrder: 2 },
    ],
    categories: ['Orders', 'Wallet'],
    contact: { phone: ' ', email: 'help@x.example' },
  });

  it('maps articles and hides a blank contact channel', () => {
    assert.equal(view.articles.length, 2);
    assert.equal(view.articles[0]?.question, 'How to refund');
    assert.equal(view.contact.phone, null);
    assert.equal(view.contact.email, 'help@x.example');
  });

  it('filters by category and by text in question, answer or category', () => {
    assert.deepEqual(filterHelpArticles(view.articles, 'Wallet', '').map((a) => a.id), ['2']);
    assert.deepEqual(filterHelpArticles(view.articles, null, 'REFUND').map((a) => a.id), ['1']);
    assert.deepEqual(filterHelpArticles(view.articles, null, 'cash').map((a) => a.id), ['2']);
    assert.deepEqual(filterHelpArticles(view.articles, null, 'orders').map((a) => a.id), ['1']);
    assert.equal(filterHelpArticles(view.articles, null, '').length, 2);
  });
});

describe('views and navigation', () => {
  it('parses the URL view, defaulting to the hub', () => {
    assert.equal(parseSettingsView('notifications'), 'notifications');
    assert.equal(parseSettingsView('roles-access'), 'hub');
    assert.equal(parseSettingsView('payment-methods'), 'hub');
    assert.equal(parseSettingsView(undefined), 'hub');
  });

  it('walks back as the mobile stack does', () => {
    assert.equal(settingsBackTarget('hub', null), null);
    assert.equal(settingsBackTarget('notifications', null), 'hub');
    assert.equal(settingsBackTarget('profile_edit', null), 'profile');
    assert.equal(settingsBackTarget('profile_updated', null), 'profile');
    assert.equal(settingsBackTarget('profile_security', null), 'profile');
    assert.equal(settingsBackTarget('profile_password', null), 'profile_security');
    assert.equal(settingsBackTarget('about_terms', null), 'about');
    assert.equal(settingsBackTarget('change_password', 'security'), 'security');
    assert.equal(settingsBackTarget('change_password', null), 'hub');
    assert.equal(settingsBackTarget('sessions', 'security'), 'security');
    assert.equal(settingsBackTarget('notifications', 'profile_security'), 'profile');
  });

  it('shows the Super Admin rows only with system.config.manage', () => {
    const ids = (can: (c: string) => boolean) => settingsHubSections(can).flatMap((s) => s.rows.map((r) => r.id));
    assert.deepEqual(ids(all), ['profile', 'notifications', 'bank_accounts', 'security', 'change_password', 'sessions', 'help', 'system', 'about']);
    const tohfa = ids(only('auth.principal.view_own', 'notification.own.admin_preferences', 'auth.password.change_own', 'help.article.view'));
    assert.ok(!tohfa.includes('system'));
    assert.ok(!tohfa.includes('bank_accounts'));
    assert.ok(tohfa.includes('about'));
  });

  it('drops empty sections and gates direct URLs the same way', () => {
    const sections = settingsHubSections(none);
    assert.deepEqual(sections.map((s) => s.titleKey), ['settings.section.security', 'settings.section.about']);
    assert.equal(canOpenSettingsView('system', none), false);
    assert.equal(canOpenSettingsView('system', only('system.config.manage')), true);
    assert.equal(canOpenSettingsView('notifications', none), false);
    assert.equal(canOpenSettingsView('about', none), true);
    assert.equal(canOpenSettingsView('hub', none), true);
  });
});
