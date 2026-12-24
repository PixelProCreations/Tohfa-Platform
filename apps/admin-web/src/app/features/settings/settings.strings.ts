/**
 * Settings strings, keyed as the Super Admin mobile catalogue keys them (origin/Dev
 * apps/mobile/src/roles/admin/i18n/settings.en.json, adminProfile.en.json and the profile.* keys
 * of en.json). Where mobile draws a literal (SettingsScreen's rows, Security, Session & Security,
 * Help & Support, About), the literal is kept under a key in the same namespace. Placeholders are
 * `{{name}}` as on mobile; `st()` fills them.
 */
export const SETTINGS_STRINGS = {
  // ── Hub (SettingsScreen) ──
  'settings.title': 'Settings',
  'settings.title.superAdmin': 'Settings & Profile',
  'settings.section.account': 'ACCOUNT',
  'settings.section.security': 'SECURITY',
  'settings.section.support': 'SUPPORT',
  'settings.section.about': 'ABOUT',
  'settings.row.profile': 'Profile',
  'settings.row.profile.sub': 'Personal account information',
  'settings.row.notifications': 'Notification Settings',
  'settings.row.notifications.sub': 'Manage your notifications',
  'settings.row.bank': 'TOHFA Bank Account Management',
  'settings.row.bank.sub': 'Manage organization bank accounts & payouts',
  'settings.row.security': 'Security',
  'settings.row.security.sub': 'Password & login security',
  'settings.row.changePassword': 'Change Password',
  'settings.row.changePassword.sub': 'Update your password',
  'settings.row.session': 'Session & Security',
  'settings.row.session.sub': 'Login history & current session',
  'settings.row.help': 'Help & Support',
  'settings.row.help.sub': 'Get help or contact support',
  'settings.row.system': 'System Settings & Audit Log',
  'settings.row.system.sub': 'Manage system configuration & audit records',
  'settings.row.about': 'About TOHFA',
  'settings.row.about.sub': 'App information & legal',
  'settings.row.logout': 'Logout',
  'settings.logout.title': 'Logout?',
  'settings.logout.message': 'Are you sure you want to sign out of your account?',
  'settings.logout.confirm': 'Logout',
  'settings.account.scopeAll': 'All Warehouses',
  'settings.back': 'Back',
  'settings.cancel': 'Cancel',
  'settings.ok': 'OK',

  // ── Change Password (SettingsScreen inline form) ──
  'settings.changePassword.title': 'Change Password',
  'settings.changePassword.subtitle': 'Update your credentials',
  'settings.changePassword.current': 'Current Password',
  'settings.changePassword.new': 'New Password',
  'settings.changePassword.confirm': 'Confirm New Password',
  'settings.changePassword.update': 'Update Password',
  'settings.changePassword.cancel': 'Cancel',
  'settings.changePassword.placeholder.current': 'Enter current password',
  'settings.changePassword.placeholder.new': 'Enter new password (min {{min}} characters)',
  'settings.changePassword.placeholder.confirm': 'Re-enter new password',

  // ── My Profile (AdminProfileScreen) ──
  'adminProfile.title': 'My Profile',
  'adminProfile.subtitle': 'Manage your personal information and account details.',
  'adminProfile.back': 'Back',
  'adminProfile.role.SUPER_ADMIN': 'Super Admin',
  'adminProfile.role.TOHFA_ADMIN': 'Tohfa Admin',
  'adminProfile.role.FARMER_ADMIN': 'Farmer Admin',
  'adminProfile.role.MAIN_WH_ADMIN': 'Main Warehouse Admin',
  'adminProfile.role.SUB_WH_ADMIN': 'Sub Warehouse Admin',
  'adminProfile.field.fullName': 'Full name',
  'adminProfile.field.mobile': 'Mobile number',
  'adminProfile.field.email': 'Email address',
  'adminProfile.field.language': 'Language',
  'adminProfile.field.status': 'Account status',
  'adminProfile.field.activeRole': 'Active role',
  'adminProfile.field.assignedZone': 'Assigned zone',
  'adminProfile.field.created': 'Account created',
  'adminProfile.field.lastLogin': 'Last login',
  'adminProfile.field.assignedRoles': 'Assigned roles',
  'adminProfile.language.en': 'English',
  'adminProfile.language.ta': 'Tamil',
  'adminProfile.section.personal': 'Personal information',
  'adminProfile.section.account': 'Account information',
  'adminProfile.section.role': 'Role information',
  'adminProfile.lockedNotice': 'Your mobile number and email are locked. To change them, contact TOHFA support.',
  'adminProfile.roles.assignedNotice': 'Roles are assigned by TOHFA. You cannot change your role or give yourself more permissions.',
  'adminProfile.action.edit': 'Edit Profile',
  'adminProfile.action.security': 'Security & Preferences',
  'adminProfile.action.cancel': 'Cancel',
  'adminProfile.security.subtitle': 'Manage your password, notifications and sign-in.',
  'adminProfile.security.section': 'Account security',
  'adminProfile.notifications.section': 'Notification preferences',
  'adminProfile.notifications.open': 'Manage notification settings',
  'adminProfile.signOut.section': 'Sign out',
  'adminProfile.signOut.action': 'Sign Out',
  'adminProfile.signOut.confirm': 'Sign out of your account?',
  'adminProfile.password.title': 'Change Password',
  'adminProfile.password.current': 'Current password',
  'adminProfile.password.new': 'New password',
  'adminProfile.password.confirm': 'Confirm new password',
  'adminProfile.password.requirements': 'Password requirements',
  'adminProfile.password.rule': '{{min}}–{{max}} characters',
  'adminProfile.password.update': 'Update Password',
  'adminProfile.password.updating': 'Updating…',
  'adminProfile.edit.subtitle': 'Update your personal information below.',
  'adminProfile.edit.namePlaceholder': 'Enter full name',
  'adminProfile.edit.save': 'Save Changes',
  'adminProfile.edit.saving': 'Saving…',
  'adminProfile.edit.failedTitle': 'Profile not saved',
  'adminProfile.success.title': 'Profile Updated',
  'adminProfile.success.body': 'Your profile information has been saved.',
  'adminProfile.success.back': 'Back to Profile',

  // ── Shared profile keys (en.json profile.*) ──
  'profile.noValue': '—',
  'profile.scope.allWarehouses': 'All Warehouses',
  'profile.account.status.PENDING': 'Pending',
  'profile.account.status.ACTIVE': 'Active',
  'profile.account.status.DISABLED': 'Disabled',
  'profile.account.status.unknown': 'Unknown',
  'profile.session.platform.android': 'Android',
  'profile.session.platform.ios': 'iPhone / iPad',
  'profile.session.platform.web': 'Web browser',
  'profile.session.platform.unknown': 'Unknown device',
  'profile.password.error.required': 'Please fill in all password fields.',
  'profile.password.error.tooShort': 'The new password must be at least {{min}} characters.',
  'profile.password.error.tooLong': 'The new password must be at most {{max}} characters.',
  'profile.password.error.mismatch': 'The new password and the confirmation do not match.',
  'profile.password.error.same': 'The new password must be different from the current one.',
  'profile.password.error.currentIncorrect': 'The current password is not correct.',
  'profile.password.invalidTitle': 'Check the password',
  'profile.password.updating': 'Updating…',
  'profile.password.changedTitle': 'Password changed',
  'profile.password.changedBody': 'Your password was changed and every session was signed out. Sign in again with the new password.',
  'profile.password.signOutNote': 'Changing your password signs you out on every device, this one included.',

  // ── Notification Settings ──
  'profile.notifications.title': 'Notification Settings',
  'profile.notifications.master': 'Receive In-App Notifications',
  'profile.notifications.master.sub': 'Master toggle for alerts & sound',
  'profile.notifications.reset': 'Reset to Default',
  'profile.notifications.save': 'Save Preferences',
  'profile.notifications.saving': 'Saving…',
  'profile.notifications.group.operational': 'OPERATIONAL NOTIFICATIONS',
  'profile.notifications.group.orders': 'ORDER NOTIFICATIONS',
  'profile.notifications.group.wallet': 'WALLET & PAYOUT NOTIFICATIONS',
  'profile.notifications.group.system': 'SYSTEM NOTIFICATIONS',
  'profile.notifications.GOODS_RECEIVING': 'Goods Receiving',
  'profile.notifications.INVENTORY_ALERTS': 'Inventory Alerts',
  'profile.notifications.WAREHOUSE_OPERATIONS': 'Warehouse Operations',
  'profile.notifications.TASK_ALERTS': 'Task / Action Alerts',
  'profile.notifications.EXCEPTION_ALERTS': 'Exception Alerts',
  'profile.notifications.ORDER_CONFIRMED': 'Order Confirmed',
  'profile.notifications.ORDER_DISPATCHED': 'Order Dispatched',
  'profile.notifications.ORDER_DELIVERED': 'Order Delivered',
  'profile.notifications.WALLET_CREDITED': 'Wallet Credited',
  'profile.notifications.PAYOUT_RELEASED': 'Payout Released',
  'profile.notifications.SYSTEM_MESSAGES': 'System Messages',
  'profile.notifications.MAINTENANCE_MESSAGES': 'Maintenance Messages',
  'profile.notifications.SECURITY_ALERTS': 'Security Alerts',

  // ── Security (SecurityScreen) ──
  'profile.security.title': 'Security',
  'profile.security.password.section': 'PASSWORD',
  'profile.security.password.row': 'Password',
  'profile.security.password.mask': '••••••••••',
  'profile.security.twoFa.section': 'TWO-FACTOR AUTHENTICATION',
  'profile.security.twoFa.title': 'Two-Factor Authentication — Role Protected',
  'profile.security.twoFa.body': '2FA management is provisioned at the organizational policy level by system administrators for {{role}} accounts.',
  'profile.security.alerts.section': 'SECURITY ALERTS',
  'profile.security.alerts.recent': 'Recent Login Activity',
  'profile.security.alerts.history': 'Session History',
  'profile.security.view': 'View',

  // ── Session & Security (SessionSecurityScreen) ──
  'profile.sessions.screenTitle': 'Session & Security',
  'profile.sessions.title': 'ACTIVE SESSIONS',
  'profile.sessions.note': 'Every device signed in to your account right now. The app cannot tell which one is this device.',
  'profile.sessions.empty': 'No active sessions.',
  'profile.sessions.device': 'Device',
  'profile.sessions.lastActive': 'Last Active',
  'profile.sessions.started': 'Started',
  'profile.sessions.expires': 'Expires',
  'profile.sessions.ip': 'IP Address',
  'profile.sessions.userAgent': 'App / Browser',
  'profile.sessions.current': 'CURRENT SESSION',
  'profile.sessions.active': 'Active',
  'profile.sessions.browser': 'Browser',
  'profile.sessions.location': 'Location',
  'profile.sessions.info': 'SESSION INFORMATION',
  'profile.sessions.sessionId': 'Session ID',
  'profile.sessions.status': 'Status',
  'profile.sessions.trusted': 'TRUSTED DEVICE',
  'profile.sessions.remembered': 'This device is remembered',
  'profile.sessions.history': 'LOGIN HISTORY',
  'profile.sessions.logout': 'Logout Current Session',
  'profile.sessions.logout.message': 'Are you sure you want to end your active session on this device?',
  'profile.sessions.logout.confirm': 'Logout',

  // ── Help & Support (HelpSupportScreen) ──
  'profile.help.title': 'Help & Support',
  'profile.help.search': 'Search FAQs, topics, or issues...',
  'profile.help.categories': 'HELP CATEGORIES',
  'profile.help.allTopics': 'All Topics',
  'profile.help.showAll': 'Show All ({{count}})',
  'profile.help.questionCount': '{{count}} Questions',
  'profile.help.categoryTitle': '{{category}} FAQS',
  'profile.help.faqHeading': 'FREQUENTLY ASKED QUESTIONS',
  'profile.help.empty': 'No help articles have been published yet.',
  'profile.help.noMatch': 'No matching questions found.',
  'profile.help.reset': 'Reset Search & Filters',
  'profile.help.moreHelp': 'NEED MORE HELP?',
  'profile.help.callTitle': 'Call Helpline',
  'profile.help.emailTitle': 'Email Support',

  // ── About TOHFA (AboutScreen) ──
  'about.title': 'About TOHFA',
  'about.app': 'TOHFA',
  'about.org': 'Nilgiris Horticulture Organic Farmers Association',
  'about.versionBadge': 'Version {{version}} (Build {{build}})',
  'about.section.info': 'APPLICATION INFORMATION',
  'about.field.application': 'Application',
  'about.field.version': 'Version',
  'about.field.build': 'Build',
  'about.field.environment': 'Environment',
  'about.field.role': 'Role',
  'about.field.warehouse': 'Warehouse',
  'about.section.status': 'SYSTEM STATUS',
  'about.status.backend': 'Backend & API Server',
  'about.status.connected': 'Connected',
  'about.status.sync': 'Local Offline Sync',
  'about.status.synchronized': 'Synchronized',
  'about.section.legal': 'LEGAL INFORMATION',
  'about.privacy': 'Privacy Policy',
  'about.terms': 'Terms & Conditions',
  'about.licenses': 'Open Source Licenses',
  'about.done': 'Done',
  'about.privacy.docTitle': 'TOHFA Digital Privacy Policy',
  'about.privacy.docSubtitle': 'Last updated: September 2026 · Compliant with Digital Personal Data Protection Act (DPDP)',
  'about.terms.docTitle': 'Warehouse Operating Terms',
  'about.terms.docSubtitle': 'Version 1.0 · Governing all warehouse administrative operations',
  'about.licenses.docTitle': 'Third-Party Software Notices',
  'about.licenses.docSubtitle': 'We gratefully acknowledge the following open-source software libraries',
} as const;

export type SettingsStringKey = keyof typeof SETTINGS_STRINGS;

/** The string for `key` with `{{name}}` placeholders filled. */
export function st(key: SettingsStringKey, params: Readonly<Record<string, string | number>> = {}): string {
  return SETTINGS_STRINGS[key].replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}

/** About screen facts (mobile fixtures.ts APP_INFO). */
export const APP_INFO = {
  application: 'TOHFA Admin App',
  version: '1.0.0',
  build: '100',
  environment: 'Production',
} as const;

export interface LegalSection {
  title: string;
  body: string;
}

/** Mobile AboutScreen PRIVACY_SECTIONS, verbatim. */
export const PRIVACY_SECTIONS: readonly LegalSection[] = [
  {
    title: '1. Data Protection Commitment',
    body: 'The Nilgiris Horticulture Organic Farmers Association (TOHFA) is committed to safeguarding all operational data collected across warehouse receiving, farmer transactions, and customer dispatches in full compliance with the Indian Digital Personal Data Protection Act (DPDP).',
  },
  {
    title: '2. Information Collected',
    body: 'We process batch barcode scans, produce weight and grading measurements, employee shift check-in records, customer contact details, and invoice receipts required exclusively for agricultural inventory administration and fulfillment.',
  },
  {
    title: '3. Storage & Encryption',
    body: 'All authentication tokens, farmer payout records, and transaction ledgers are encrypted locally with AES-256 and transmitted over TLS 1.3 to authorized TOHFA cloud servers located within Indian data centers.',
  },
  {
    title: '4. Data Access & Sharing',
    body: 'Access is strictly role-gated. Warehouse operators cannot export or distribute farmer or customer records without explicit authorization from the Main Warehouse Admin or Association Board.',
  },
  {
    title: '5. Contact & Grievance Officer',
    body: 'For any data inquiries or privacy concerns, contact our designated Data Protection Officer at privacy@tohfa.example or via the Help & Support center.',
  },
];

/** Mobile AboutScreen TERMS_SECTIONS, verbatim. */
export const TERMS_SECTIONS: readonly LegalSection[] = [
  {
    title: '1. Authorized Usage',
    body: 'This mobile application is licensed strictly to certified warehouse operators and staff under the Nilgiris Horticulture Organic Farmers Association.',
  },
  {
    title: '2. Operator Responsibilities',
    body: 'Operators must accurately log grade, moisture content, and weight upon produce intake and ensure customer order dispatches match system invoice numbers without discrepancy.',
  },
  {
    title: '3. Financial & Cash Handling',
    body: 'All cash collected for wallet top-ups, customer retail orders, and operational expense outlays must be reconciled daily against the system cash summary ledger.',
  },
  {
    title: '4. Security Compliance',
    body: 'Users may not share administrative credentials or operate on rooted/compromised terminal devices. Any suspected security breach must be reported immediately.',
  },
];

/** Mobile AboutScreen LICENSES, verbatim. */
export const LICENSES: readonly { name: string; license: string; description: string }[] = [
  { name: 'React Native', license: 'MIT License · Meta Platforms, Inc.', description: 'A framework for building native applications using React.' },
  {
    name: 'React Native SVG',
    license: 'MIT License · Horcrux / react-native-svg',
    description: 'SVG library for React Native providing vector graphics rendering support.',
  },
  { name: 'Lucide Icons', license: 'ISC License · Lucide Contributors', description: 'An open-source icon library designed for consistency and clarity.' },
  {
    name: 'Google Fonts (Inter & Outfit)',
    license: 'SIL Open Font License 1.1',
    description: 'Modern typeface fonts optimized for mobile readability and interface design.',
  },
];
