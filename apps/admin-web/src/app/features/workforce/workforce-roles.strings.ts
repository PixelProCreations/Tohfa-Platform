/**
 * Strings of the Roles and Assign & Access views, copied verbatim from the Super Admin mobile
 * catalogue (origin/Dev apps/mobile/src/roles/admin/i18n/en.json `staffAccess.*`, `admin.error.*`
 * and staffAccounts.en.json `staffAccounts.assign.*`). `rt` interpolates `{{name}}` as the mobile
 * t() does. Shared keys (staff.common.*, staff.denied.*) live in workforce.strings.ts.
 */
export const ROLES_STRINGS = {
  /** Mobile AdminErrorState's retry button. */
  'async.retry': 'Retry',
  'staffAccess.common.required': ' *',
  'staffAccess.denied.roles': 'Your role does not include role definitions.',
  'staffAccess.scope.all': 'All',
  'staffAccess.scope.own': 'Own',
  'staffAccess.scope.view': 'View',
  'staffAccess.scope.conditional': 'Conditional',

  'staffAccess.roles.title': 'Roles',
  'staffAccess.roles.kpiRoles': 'System Roles',
  'staffAccess.roles.kpiAccessValue': 'Permission-based',
  'staffAccess.roles.kpiAccess': 'Access',
  'staffAccess.roles.searchPlaceholder': 'Search roles',
  'staffAccess.roles.count': '{{count}} Roles',
  'staffAccess.roles.view': 'View',
  'staffAccess.roles.viewA11y': 'View {{name}}',
  'staffAccess.roles.footerNote': 'Role access is controlled by assigned permissions.',

  'staffAccess.assign.title': 'Assign & Access',
  'staffAccess.assign.user': 'Select Admin User',
  'staffAccess.assign.role': 'Assign Role',
  'staffAccess.assign.modules': 'Module Permissions',
  'staffAccess.assign.moduleCount': '({{count}} Modules)',
  'staffAccess.assign.col.num': '#',
  'staffAccess.assign.col.module': 'Module',
  'staffAccess.assign.col.permissions': 'Permissions',
  'staffAccess.assign.col.access': 'Access',
  'staffAccess.assign.codes': '{{count}} codes',
  'staffAccess.assign.grantMeta': '{{code}} · {{scope}}',

  'staffAccounts.assign.userOption': '{{name}} · {{role}}',
  'staffAccounts.assign.loading': 'Loading…',
  'staffAccounts.assign.usersFailed': 'Admin users could not be loaded.',
  'staffAccounts.assign.noUsers': 'No admin users to choose from.',
  'staffAccounts.assign.noRoles': 'No roles to choose from.',
  'staffAccounts.assign.grantsTitle': '{{module}} permissions',
  'staffAccounts.assign.save': 'Save changes',
  'staffAccounts.assign.saving': 'Saving…',
  'staffAccounts.assign.reset': 'Reset to defaults',
  'staffAccounts.assign.confirm': 'Confirm',
  'staffAccounts.assign.cancel': 'Cancel',
  'staffAccounts.assign.confirmSaveTitle': 'Save permission changes?',
  'staffAccounts.assign.confirmSaveMessage':
    '{{count}} permission change(s) for {{role}}. They apply to every account with this role.',
  'staffAccounts.assign.confirmResetTitle': 'Reset to defaults?',
  'staffAccounts.assign.confirmResetMessage':
    'Every in-app change to {{role}} will be undone and its default permissions restored, for every account with this role.',
  'staffAccounts.assign.error.FORBIDDEN': 'Only a Super Admin can change role permissions. Nothing was changed.',
  'staffAccounts.assign.error.NOT_FOUND': 'This role no longer exists. Pick another role.',
  'staffAccounts.assign.error.VALIDATION_FAILED':
    'A permission in this change is not known to the server. Nothing was changed. Close this screen and try again.',
  'staffAccounts.assign.violation': '{{permission}}: {{reason}}',
  'staffAccounts.assign.savedNote': 'Saved. Other servers may take a few seconds to apply a removed permission.',
  'staffAccounts.assign.resetNote': 'Defaults restored. Other servers may take a few seconds to apply the change.',
  'staffAccounts.assign.pendingCount': '{{count}} unsaved change(s)',
  'staffAccounts.assign.readOnly.noPermission': 'Only a Super Admin can change role permissions. You can view them here.',
  'staffAccounts.assign.readOnly.locked': 'The permissions of {{role}} cannot be changed in the app.',
  'staffAccounts.assign.readOnly.none': 'Pick a role to see its permissions.',
  'staffAccounts.assign.override': 'Custom',
  'staffAccounts.assign.unsaved': 'Unsaved',
  'staffAccounts.assign.defaultScope': 'Default: {{scope}}',
  'staffAccounts.assign.scope.none': 'None',
  'staffAccounts.assign.blocked.SUPER_ADMIN_ONLY': 'Only a Super Admin can hold this.',
  'staffAccounts.assign.blocked.PREDICATE_MUST_STAY': 'This permission keeps its built-in condition.',
  'staffAccounts.assign.blocked.CONDITIONAL_NOT_DEFAULT': 'A condition cannot be added to this permission.',
  'staffAccounts.assign.blocked.SCOPE_NOT_IN_USE': 'This access level is not used for this permission.',
  'staffAccounts.assign.blocked.DIMENSION_ESCAPE': 'A warehouse or zone role cannot get access to everything.',
  'staffAccounts.assign.blocked.generic': 'This cannot be given to this role.',

  'admin.error.ROLE_LOCKED': "This role's permissions cannot be changed in the app.",
  'admin.error.ROLE_GRANT_NOT_ALLOWED': 'Some of these permissions cannot be given to this role. Nothing was saved.',
  'admin.error.AUTHORIZATION_UNAVAILABLE':
    'Permissions could not be checked right now, so nothing was changed. Try again in a moment.',
} as const;

export type RolesStringKey = keyof typeof ROLES_STRINGS;

export function hasRolesKey(key: string): key is RolesStringKey {
  return Object.prototype.hasOwnProperty.call(ROLES_STRINGS, key);
}

export function rt(key: RolesStringKey, params: Readonly<Record<string, string | number>> = {}): string {
  return ROLES_STRINGS[key].replace(/\{\{(\w+)\}\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}
