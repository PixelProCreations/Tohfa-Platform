import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  type OnDestroy,
  type OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import type { Subscription } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { LogoutPromptService } from '../../shared/tohfa-logout-confirm.component';
import { TohfaSectionCardComponent } from '../../shared/tohfa-section-card.component';
import {
  ABOUT_COPY,
  APP_INFO,
  APP_INFO_LABELS,
  LEGAL_LINKS,
  OPEN_SOURCE_LICENSES,
  PRIVACY_POLICY,
  TERMS_AND_CONDITIONS,
  clampSectionIndex,
  nextTabIndex,
  parseLegalDoc,
  type LegalDocId,
  type LegalSection,
  type SectionedLegalDoc,
} from './settings-about.content';

export type SettingsSectionId =
  | 'overview'
  | 'profile'
  | 'edit-profile'
  | 'notifications'
  | 'payment-methods'
  | 'bank-accounts'
  | 'add-bank-account'
  | 'edit-bank-account'
  | 'bank-details'
  | 'security'
  | 'change-password'
  | 'sessions'
  | 'system-audit'
  | 'system-configuration'
  | 'audit-log'
  | 'log-details'
  | 'integration-keys'
  | 'add-integration'
  | 'edit-integration'
  | 'integration-details'
  | 'emergency-export'
  | 'roles-access'
  | 'assign-access'
  | 'help-support'
  | 'about';

interface SettingsRowItem {
  id: Exclude<
    SettingsSectionId,
    | 'overview'
    | 'edit-profile'
    | 'add-bank-account'
    | 'edit-bank-account'
    | 'bank-details'
    | 'assign-access'
    | 'system-configuration'
    | 'audit-log'
    | 'log-details'
    | 'integration-keys'
    | 'add-integration'
    | 'edit-integration'
    | 'integration-details'
    | 'emergency-export'
  >;
  title: string;
  subtitle: string;
  icon: string;
}

interface SettingsGroup {
  key: string;
  title: string;
  icon: string;
  rows: SettingsRowItem[];
}

interface PaymentMethodItem {
  id: string;
  label: string;
  detail: string;
  type: 'Bank Settlement' | 'UPI' | 'Billing Card';
  isDefault: boolean;
}

interface BankAccountItem {
  id: string;
  holderName: string;
  bankName: string;
  accountNumberFull: string;
  accountMasked: string;
  ifsc: string;
  branch: string;
  accountType: 'Savings Account' | 'Current Account';
  status: 'Verified' | 'Pending';
  isPrimary: boolean;
  addedOn: string;
  verifiedOn: string;
}

interface SessionItem {
  id: string;
  device: string;
  location: string;
  ip: string;
  lastActive: string;
  current: boolean;
}

interface AuditLogRow {
  id: string;
  logId: string;
  activity: string;
  activityIcon: 'add' | 'edit' | 'key' | 'download';
  description: string;
  performedBy: string;
  performedByInitials: string;
  performedByCode: string;
  module: string;
  moduleTone: 'peach' | 'blue' | 'sky' | 'green';
  detailModule: string;
  actionType: 'Create' | 'Update' | 'Generate' | 'Export';
  affectedUser: string;
  ipAddress: string;
  deviceBrowser: string;
  dateTime: string;
  changeSummaryHeading: string;
  changeEntries: { key: string; value: string; isStatusBadge?: boolean }[];
}

interface IntegrationKeyRow {
  id: string;
  serviceName: string;
  serviceIcon: string;
  serviceType: 'Messaging' | 'Payments' | 'Compliance' | 'Storage' | 'API';
  purpose: string;
  provider: string;
  apiConnection: string;
  apiKeyMasked: string;
  apiSecretMasked: string;
  senderId: string;
  endpoint: string;
  webhookUrl: string;
  createdOn: string;
  lastUpdated: string;
  status: 'Connected' | 'Not Connected';
  maintenanceMode: boolean;
  allowedUses: {
    otp: boolean;
    alerts: boolean;
    marketing: boolean;
    payments: boolean;
    sync: boolean;
  };
}

const VALID_SECTIONS: readonly SettingsSectionId[] = [
  'overview',
  'profile',
  'edit-profile',
  'notifications',
  'payment-methods',
  'bank-accounts',
  'add-bank-account',
  'edit-bank-account',
  'bank-details',
  'security',
  'change-password',
  'sessions',
  'system-audit',
  'system-configuration',
  'audit-log',
  'log-details',
  'integration-keys',
  'add-integration',
  'edit-integration',
  'integration-details',
  'emergency-export',
  'roles-access',
  'assign-access',
  'help-support',
  'about',
];

type PermissionLevel = 'View' | 'View & Edit' | 'Full Control';
type PermissionMode = 'Permanent Access' | 'Time-bound Access';

interface RoleSummaryRow {
  code: string;
  name: string;
  icon: string;
  description: string;
  accessType: 'Full Access' | 'Permission-based' | 'Restricted';
  accessTone: 'green' | 'blue' | 'purple';
  usersCount: number;
  usersDisplay: string;
  scope: string;
  permissionsSummary: string;
}

interface ModulePermissionRow {
  id: number;
  module: string;
  icon: string;
  permission: PermissionLevel;
  access: boolean;
  expiry: string;
  expiryTone: 'green' | 'blue';
}

interface ProfileActivityRow {
  title: string;
  timestamp: string;
}

function createDefaultNotifPrefs() {
  return {
    masterInApp: true,
    // 1. User & Access Notifications
    newUserCreated: true,
    rolePermissionChanges: true,
    userActivationChange: true,
    loginSecurityAlerts: true,
    // 2. Approvals & Applications
    newFarmerApplications: true,
    farmerActivationRejection: true,
    staffWarehouseRequests: true,
    otherApprovalRequests: true,
    // 3. Warehouse & Inventory (Platform-level)
    lowStockAlerts: true,
    interStockTransfers: true,
    warehouseOperationsUpdates: true,
    inventoryExceptions: true,
    // 4. Orders & Sales (Platform-level)
    newCustomerOrders: true,
    orderStatusUpdates: true,
    returnsRefundRequests: true,
    b2bHorecaAlerts: true,
    // 5. Payments & Finance
    farmerPayoutProcessed: true,
    walletTopUpAlerts: true,
    invoiceGstGeneration: true,
    paymentFailures: true,
    // 6. System & Platform
    systemAnnouncements: true,
    maintenanceDowntimeAlerts: true,
    policyConfigChanges: true,
    securityAlerts: true,
  };
}

@Component({
  selector: 'tohfa-settings-profile',
  standalone: true,
  imports: [CommonModule, FormsModule, TohfaSectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings-profile.component.html',
  styleUrls: ['./settings-profile.component.css'],
})
export class SettingsProfileComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly logoutPrompt = inject(LogoutPromptService);

  private querySub?: Subscription | undefined;
  private toastTimer?: ReturnType<typeof setTimeout> | undefined;
  private testConnTimer?: ReturnType<typeof setTimeout> | undefined;
  private legalOpener: HTMLElement | null = null;

  readonly activeSection = signal<SettingsSectionId>('overview');
  readonly toastMessage = signal<string | null>(null);
  readonly changePasswordModalOpen = signal(false);
  readonly passwordUpdatedModalOpen = signal(false);
  readonly reportIssueModalOpen = signal(false);

  // SA-M15-S31..S34 About TOHFA & Legal Dialogs
  readonly aboutCopy = ABOUT_COPY;
  readonly legalLinks = LEGAL_LINKS;
  readonly licensesDoc = OPEN_SOURCE_LICENSES;
  readonly legalDoc = signal<LegalDocId | null>(null);
  readonly legalSectionIndex = signal(0);

  readonly sectionedLegalDoc = computed<SectionedLegalDoc | null>(() => {
    const doc = this.legalDoc();
    if (doc === 'privacy') return PRIVACY_POLICY;
    if (doc === 'terms') return TERMS_AND_CONDITIONS;
    return null;
  });

  readonly activeLegalSection = computed<LegalSection | null>(() => {
    const doc = this.sectionedLegalDoc();
    if (!doc) return null;
    return doc.sections[this.legalSectionIndex()] ?? doc.sections[0] ?? null;
  });

  readonly aboutInfoRows = computed(() => [
    { label: APP_INFO_LABELS.application, value: APP_INFO.application },
    { label: APP_INFO_LABELS.version, value: APP_INFO.version },
    { label: APP_INFO_LABELS.build, value: APP_INFO.build },
    { label: APP_INFO_LABELS.environment, value: APP_INFO.environment },
    { label: APP_INFO_LABELS.role, value: this.profileData.role },
    { label: APP_INFO_LABELS.warehouse, value: this.profileData.zone || APP_INFO.allWarehouses },
  ]);

  readonly groups: SettingsGroup[] = [
    {
      key: 'account',
      title: 'ACCOUNT',
      icon: 'person',
      rows: [
        {
          id: 'profile',
          title: 'Profile',
          subtitle: 'Personal account information',
          icon: 'person',
        },
        {
          id: 'notifications',
          title: 'Notification Settings',
          subtitle: 'Manage your notifications',
          icon: 'notifications',
        },
      ],
    },
    {
      key: 'payment',
      title: 'PAYMENT',
      icon: 'credit_card',
      rows: [
        {
          id: 'payment-methods',
          title: 'Payment Methods',
          subtitle: 'Manage saved payment methods, payout accounts and billing preferences',
          icon: 'credit_card',
        },
      ],
    },
    {
      key: 'bank',
      title: 'BANK ACCOUNT MANAGEMENT',
      icon: 'account_balance',
      rows: [
        {
          id: 'bank-accounts',
          title: 'Bank Account Management',
          subtitle: 'Add, update and manage bank accounts for payouts and settlements',
          icon: 'account_balance',
        },
      ],
    },
    {
      key: 'security',
      title: 'SECURITY',
      icon: 'shield',
      rows: [
        {
          id: 'security',
          title: 'Security',
          subtitle: 'Password & login security',
          icon: 'shield',
        },
        {
          id: 'change-password',
          title: 'Change Password',
          subtitle: 'Update your password',
          icon: 'password',
        },
        {
          id: 'sessions',
          title: 'Session & Security',
          subtitle: 'Login history & current session',
          icon: 'dvr',
        },
      ],
    },
    {
      key: 'system',
      title: 'SYSTEM',
      icon: 'layers',
      rows: [
        {
          id: 'system-audit',
          title: 'System Settings & Audit Log',
          subtitle: 'Configure system preferences and review administrative activity logs',
          icon: 'settings',
        },
      ],
    },
    {
      key: 'roles',
      title: 'ROLES & ACCESS',
      icon: 'manage_accounts',
      rows: [
        {
          id: 'roles-access',
          title: 'Roles & Access',
          subtitle: 'Manage user roles, permissions and access control across the platform',
          icon: 'manage_accounts',
        },
      ],
    },
    {
      key: 'support',
      title: 'SUPPORT',
      icon: 'help',
      rows: [
        {
          id: 'help-support',
          title: 'Help & Support',
          subtitle: 'Get help or contact support',
          icon: 'headset_mic',
        },
      ],
    },
    {
      key: 'about',
      title: 'ABOUT',
      icon: 'info',
      rows: [
        {
          id: 'about',
          title: 'About TOHFA',
          subtitle: 'App information & legal',
          icon: 'info',
        },
      ],
    },
  ];

  readonly currentRowMeta = computed(() => {
    const id = this.activeSection();
    if (
      id === 'overview' ||
      id === 'edit-profile' ||
      id === 'add-bank-account' ||
      id === 'edit-bank-account' ||
      id === 'bank-details' ||
      id === 'assign-access' ||
      id === 'system-configuration' ||
      id === 'audit-log' ||
      id === 'log-details' ||
      id === 'integration-keys' ||
      id === 'add-integration' ||
      id === 'edit-integration' ||
      id === 'integration-details' ||
      id === 'emergency-export'
    ) {
      return null;
    }
    for (const group of this.groups) {
      const match = group.rows.find((r) => r.id === id);
      if (match) return match;
    }
    return null;
  });

  // SA-M15-S02 & SA-M15-S03 Profile State
  profileData = {
    fullName: 'Suresh Kumar',
    employeeId: 'SA-0001',
    accountId: 'ACC-000001',
    countryCode: '+91',
    mobileLocal: '98765 00100',
    email: 'suresh.kumar@example.org',
    registeredCountryCode: '+91',
    registeredMobileLocal: '98765 00100',
    registeredEmail: 'suresh.kumar@example.org',
    language: 'English',
    role: 'Super Admin',
    zone: 'Nilgiris (All Zones)',
    status: 'Active',
    accountCreated: '12 Jun 2024',
    lastLogin: '10 Oct 2026, 08:45',
    lastUpdated: '09 Oct 2026, 10:30',
    photoPreviewUrl: '',
  };

  editProfileForm = { ...this.profileData };
  editChangePasswordEnabled = true;
  editNewPassword = '';
  editConfirmPassword = '';
  showEditNewPw = false;
  showEditConfirmPw = false;

  readonly recentActivities = signal<ProfileActivityRow[]>([
    { title: 'Profile Created', timestamp: '12 Jun 2024, 10:00' },
    { title: 'Role Assigned - Super Admin', timestamp: '12 Jun 2024, 10:05' },
    { title: 'Zone Access Updated - Nilgiris (All Zones)', timestamp: '15 Jun 2024, 14:20' },
    { title: 'Password Changed', timestamp: '05 Oct 2026, 16:40' },
  ]);

  // SA-M15-S04 Notification Settings State
  notifPrefs = createDefaultNotifPrefs();

  // Payment methods state
  readonly paymentMethods = signal<PaymentMethodItem[]>([
    {
      id: 'PM-01',
      label: 'Primary NEFT / RTGS Settlement Pool',
      detail: 'State Bank of India · Coonoor Branch ·•••4821',
      type: 'Bank Settlement',
      isDefault: true,
    },
    {
      id: 'PM-02',
      label: 'TOHFA Farmers Payout UPI Handle',
      detail: 'tohfa.settlements@okaxis',
      type: 'UPI',
      isDefault: false,
    },
    {
      id: 'PM-03',
      label: 'Corporate Operations Card',
      detail: 'HDFC Business Visa ·•••9014',
      type: 'Billing Card',
      isDefault: false,
    },
  ]);

  autoPayoutSchedule = 'Daily at 06:00 PM IST';
  newPaymentLabel = '';
  newPaymentDetail = '';

  // Bank accounts state (SA-M15-S21..S26)
  readonly bankAccounts = signal<BankAccountItem[]>([
    {
      id: 'BA-01',
      holderName: 'TOHFA Farming Pvt. Ltd.',
      bankName: 'HDFC Bank',
      accountNumberFull: '50200048910123',
      accountMasked: '********0123',
      ifsc: 'HDFC0000234',
      branch: 'Ooty, TN',
      accountType: 'Current Account',
      status: 'Verified',
      isPrimary: true,
      addedOn: '12 Nov 2026, 10:34 AM',
      verifiedOn: '12 Nov 2026, 01:14 PM',
    },
    {
      id: 'BA-02',
      holderName: 'Nilgiris Horticulture Organic Farmers Association',
      bankName: 'State Bank of India',
      accountNumberFull: '30987123455029',
      accountMasked: '********5029',
      ifsc: 'SBIN0001034',
      branch: 'Coonoor Main Branch',
      accountType: 'Current Account',
      status: 'Verified',
      isPrimary: false,
      addedOn: '15 Oct 2026, 09:15 AM',
      verifiedOn: '16 Oct 2026, 11:00 AM',
    },
    {
      id: 'BA-03',
      holderName: 'TOHFA Hub Procurement Escrow',
      bankName: 'ICICI Bank',
      accountNumberFull: '00490500128729',
      accountMasked: '********8729',
      ifsc: 'ICIC0001034',
      branch: 'Kotagiri Branch',
      accountType: 'Savings Account',
      status: 'Pending',
      isPrimary: false,
      addedOn: '02 Dec 2026, 03:40 PM',
      verifiedOn: 'Pending',
    },
  ]);

  readonly verifiedBanksCount = computed(
    () => this.bankAccounts().filter((b) => b.status === 'Verified').length,
  );
  readonly pendingBanksCount = computed(
    () => this.bankAccounts().filter((b) => b.status === 'Pending').length,
  );
  readonly activeBankMenuId = signal<string | null>(null);
  readonly selectedBank = signal<BankAccountItem | null>(null);
  readonly removeBankModalBank = signal<BankAccountItem | null>(null);
  readonly makePrimaryModalBank = signal<BankAccountItem | null>(null);
  readonly addedBankPreview = signal<BankAccountItem | null>(null);
  revealAccountNumber = false;
  editingBankId: string | null = null;

  bankForm: {
    bankName: string;
    holderName: string;
    accountNumber: string;
    confirmAccountNumber: string;
    ifsc: string;
    branch: string;
    accountType: 'Savings Account' | 'Current Account';
  } = {
    bankName: '',
    holderName: '',
    accountNumber: '',
    confirmAccountNumber: '',
    ifsc: '',
    branch: '',
    accountType: 'Savings Account',
  };

  // SA-M15-S05 Security & Password state
  readonly twoFactorEnabled = signal(false);
  passwordLastChanged = '12 Aug 2026, 10:30 AM';

  passwordForm = {
    current: '',
    next: '',
    confirm: '',
  };
  showCurrentPw = false;
  showNextPw = false;
  showConfirmPw = false;

  // Sessions state
  readonly sessions = signal<SessionItem[]>([
    {
      id: 'SES-101',
      device: 'Chrome on Windows 11',
      location: 'Coonoor, Tamil Nadu',
      ip: '103.84.212.19',
      lastActive: 'Active now',
      current: true,
    },
    {
      id: 'SES-102',
      device: 'TOHFA Admin Mobile (Android 14)',
      location: 'Ooty Hub, Tamil Nadu',
      ip: '103.84.214.44',
      lastActive: 'Yesterday, 06:42 PM',
      current: false,
    },
    {
      id: 'SES-103',
      device: 'Edge Desktop · Kotagiri Desk',
      location: 'Kotagiri, Tamil Nadu',
      ip: '49.205.118.90',
      lastActive: '29 Nov 2026, 11:15 AM',
      current: false,
    },
  ]);

  // System Configuration & Audit Log state (SA-M15-S10 to S13)
  systemConfig = {
    sessionTimeout: '30 Minutes',
    maxLoginAttempts: 'Farmer Admin',
    forcePasswordChange: true,
    platformFeePct: '2.00',
    transactionFee: '₹ 10.00',
    certificateExpiryWarning: '30 Days Before',
    remindSuperAdmin: false,
    remindTohfaAdmin: false,
    remindWarehouseAdmin: false,
    maintenanceMode: true,
    allowDataExport: true,
  };

  auditSearch = '';
  auditDateRange = '01 Oct 2026 - 10 Oct 2026';
  auditActionFilter = 'All Actions';
  auditUserFilter = 'All Users';
  auditModuleFilter = 'All Modules';
  auditRowsPerPage = 10;
  readonly auditPage = signal(1);
  readonly auditFilterModalOpen = signal(false);
  readonly activeAuditMenuId = signal<string | null>(null);
  readonly selectedAuditLog = signal<AuditLogRow | null>(null);

  emergencyExportForm = {
    reason: '',
    details: '',
    fullDatabase: true,
    dataOnly: false,
    includeLogs: false,
    compressZip: false,
  };

  modalFilterDraft = {
    dateRange: '01 Oct 2026 - 31 Oct 2026',
    user: 'All Users',
    actionType: 'All Actions',
    module: 'All Modules',
  };

  readonly activeIntegrationMenuId = signal<string | null>(null);
  readonly selectedIntegration = signal<IntegrationKeyRow | null>(null);
  readonly testingConnection = signal(false);
  readonly testConnectionProgress = signal(60);
  editingIntegrationId: string | null = null;
  showAddSecret = false;
  showEditKey = false;
  showEditSecret = false;
  integrationSearch = '';
  integrationStatusFilter = 'All Status';
  integrationTypeFilter = 'All Services';
  integrationRowsPerPage = 10;
  readonly integrationPage = signal(1);

  integrationForm: {
    serviceName: string;
    serviceType: '' | 'Messaging' | 'Payments' | 'Compliance' | 'Storage' | 'API';
    purpose: string;
    provider: string;
    apiConnection: string;
    apiKeyMasked: string;
    apiSecretMasked: string;
    senderId: string;
    endpoint: string;
    webhookUrl: string;
    active: boolean;
    allowedUses: {
      otp: boolean;
      alerts: boolean;
      marketing: boolean;
      payments: boolean;
      sync: boolean;
    };
  } = {
    serviceName: '',
    serviceType: '',
    purpose: '',
    provider: '',
    apiConnection: '',
    apiKeyMasked: '',
    apiSecretMasked: '',
    senderId: '',
    endpoint: 'https://api.example.com/v1',
    webhookUrl: 'https://yourdomain.com/webhook',
    active: true,
    allowedUses: {
      otp: false,
      alerts: false,
      marketing: false,
      payments: false,
      sync: false,
    },
  };

  readonly integrationKeys = signal<IntegrationKeyRow[]>([
    {
      id: 'INT-01',
      serviceName: 'SMS Service',
      serviceIcon: 'sms',
      serviceType: 'Messaging',
      purpose: 'For notifications & alerts',
      provider: 'Exotel',
      apiConnection: 'Twilio SMS API',
      apiKeyMasked: 'sk_live_••••••••••••••••',
      apiSecretMasked: 'sec_live_exotel_94a2b1',
      senderId: 'TOHFA',
      endpoint: 'https://api.exotel.com/v1',
      webhookUrl: 'https://api.tohfa.org/webhooks/sms',
      createdOn: '15 Sep 2026, 11:20 AM',
      lastUpdated: '10 Oct 2026, 11:24 AM',
      status: 'Connected',
      maintenanceMode: true,
      allowedUses: { otp: false, alerts: false, marketing: false, payments: false, sync: false },
    },
    {
      id: 'INT-02',
      serviceName: 'Email Service',
      serviceIcon: 'mail',
      serviceType: 'Messaging',
      purpose: 'For system emails & reports',
      provider: 'SMTP Relay',
      apiConnection: 'SMTP / Email API',
      apiKeyMasked: 'sk_live_mail_••••••••••',
      apiSecretMasked: 'sec_live_mail_31e8c4',
      senderId: 'TOHFA-MAIL',
      endpoint: 'https://smtp.tohfa.org/v1',
      webhookUrl: '',
      createdOn: '12 Sep 2026, 09:00 AM',
      lastUpdated: '10 Oct 2026, 10:45 AM',
      status: 'Connected',
      maintenanceMode: false,
      allowedUses: { otp: true, alerts: true, marketing: false, payments: true, sync: false },
    },
    {
      id: 'INT-03',
      serviceName: 'Payment Gateway',
      serviceIcon: 'credit_card',
      serviceType: 'Payments',
      purpose: 'For payouts & transactions',
      provider: 'Razorpay',
      apiConnection: 'Payment Gateway API',
      apiKeyMasked: 'rzp_live_••••••••••••••',
      apiSecretMasked: 'sec_live_pay_77d0f9',
      senderId: 'TOHFA-PAY',
      endpoint: 'https://api.razorpay.com/v1',
      webhookUrl: 'https://api.tohfa.org/webhooks/pay',
      createdOn: '01 Sep 2026, 02:15 PM',
      lastUpdated: '09 Oct 2026, 04:20 PM',
      status: 'Connected',
      maintenanceMode: false,
      allowedUses: { otp: false, alerts: true, marketing: false, payments: true, sync: true },
    },
    {
      id: 'INT-04',
      serviceName: 'GST / e-Invoice',
      serviceIcon: 'description',
      serviceType: 'Compliance',
      purpose: 'For invoice & tax compliance',
      provider: 'ClearTax GST',
      apiConnection: 'GST e-Invoice API',
      apiKeyMasked: '',
      apiSecretMasked: '',
      senderId: '',
      endpoint: 'https://einvoice.cleartax.in/v2',
      webhookUrl: '',
      createdOn: '—',
      lastUpdated: 'Not configured',
      status: 'Not Connected',
      maintenanceMode: false,
      allowedUses: { otp: false, alerts: false, marketing: false, payments: false, sync: true },
    },
    {
      id: 'INT-05',
      serviceName: 'Storage (Cloud)',
      serviceIcon: 'cloud',
      serviceType: 'Storage',
      purpose: 'For backup & file storage',
      provider: 'AWS S3',
      apiConnection: 'Cloud Storage API',
      apiKeyMasked: 'akia_live_••••••••••••',
      apiSecretMasked: 'sec_live_cld_62f4a8',
      senderId: 'tohfa-prod-bucket',
      endpoint: 'https://s3.ap-south-1.amazonaws.com',
      webhookUrl: '',
      createdOn: '18 Aug 2026, 04:00 PM',
      lastUpdated: '08 Oct 2026, 02:15 PM',
      status: 'Connected',
      maintenanceMode: false,
      allowedUses: { otp: false, alerts: false, marketing: false, payments: false, sync: true },
    },
    {
      id: 'INT-06',
      serviceName: 'External API',
      serviceIcon: 'code',
      serviceType: 'API',
      purpose: 'For third-party integrations',
      provider: 'Custom REST',
      apiConnection: 'REST API',
      apiKeyMasked: 'tohfa_live_ext_••••••••',
      apiSecretMasked: 'sec_live_ext_19c5d2',
      senderId: 'TOHFA-API',
      endpoint: 'https://partner-api.tohfa.org/v1',
      webhookUrl: 'https://partner-api.tohfa.org/hooks',
      createdOn: '05 Aug 2026, 10:30 AM',
      lastUpdated: '07 Oct 2026, 11:30 AM',
      status: 'Connected',
      maintenanceMode: false,
      allowedUses: { otp: false, alerts: true, marketing: false, payments: false, sync: true },
    },
  ]);

  readonly auditLogs = signal<AuditLogRow[]>([
    {
      id: 'AUD-01',
      logId: 'LOG-20261010-1124-7842',
      activity: 'User Created',
      activityIcon: 'add',
      description: 'Farmer "FAR-034" created',
      performedBy: 'Super Admin',
      performedByInitials: 'SA',
      performedByCode: 'SA-001',
      module: 'Farmers Management',
      moduleTone: 'peach',
      detailModule: 'User Management',
      actionType: 'Create',
      affectedUser: 'FAR-034',
      ipAddress: '103.62.45.20',
      deviceBrowser: 'Windows · Chrome 142.0',
      dateTime: '10 Oct 2026, 11:24 AM',
      changeSummaryHeading: 'User created with the following details:',
      changeEntries: [
        { key: 'Name', value: 'Ramesh Kumar' },
        { key: 'Role', value: 'Farmer' },
        { key: 'Phone', value: '+91 98765 43210' },
        { key: 'Warehouse', value: 'Coonoor' },
        { key: 'Status', value: 'Active', isStatusBadge: true },
      ],
    },
    {
      id: 'AUD-02',
      logId: 'LOG-20261010-1124-6319',
      activity: 'Settings Updated',
      activityIcon: 'edit',
      description: 'Session timeout changed to 30 minutes',
      performedBy: 'Super Admin',
      performedByInitials: 'SA',
      performedByCode: 'SA-001',
      module: 'System Settings',
      moduleTone: 'blue',
      detailModule: 'System Configuration',
      actionType: 'Update',
      affectedUser: 'Platform Config',
      ipAddress: '103.62.45.20',
      deviceBrowser: 'Windows · Chrome 142.0',
      dateTime: '10 Oct 2026, 11:24 AM',
      changeSummaryHeading: 'System configuration updated with the following values:',
      changeEntries: [
        { key: 'Setting Key', value: 'session_timeout_minutes' },
        { key: 'Previous Value', value: '15 Minutes' },
        { key: 'Updated Value', value: '30 Minutes' },
        { key: 'Force Password Change', value: 'Enabled (90 days)' },
        { key: 'Status', value: 'Applied', isStatusBadge: true },
      ],
    },
    {
      id: 'AUD-03',
      logId: 'LOG-20261009-1718-4901',
      activity: 'API Key Generated',
      activityIcon: 'key',
      description: 'New Integration key created (Inventory Sync)',
      performedBy: 'Super Admin',
      performedByInitials: 'SA',
      performedByCode: 'SA-001',
      module: 'Integration Keys',
      moduleTone: 'sky',
      detailModule: 'Integration Keys',
      actionType: 'Generate',
      affectedUser: 'KEY-01 (Inventory Sync)',
      ipAddress: '103.62.45.20',
      deviceBrowser: 'Windows · Chrome 142.0',
      dateTime: '09 Oct 2026, 05:18 PM',
      changeSummaryHeading: 'Integration API key provisioned with scopes:',
      changeEntries: [
        { key: 'Connector', value: 'Inventory Sync Connector' },
        { key: 'Key Prefix', value: 'tohfa_live_inv_9a82f1' },
        { key: 'Permissions', value: 'Inventory · Warehouse Read/Write' },
        { key: 'Expiry', value: 'No Expiration' },
        { key: 'Status', value: 'Active', isStatusBadge: true },
      ],
    },
    {
      id: 'AUD-04',
      logId: 'LOG-20261010-1124-2105',
      activity: 'Audit Log Exported',
      activityIcon: 'download',
      description: 'Exported audit log (P4) - 2,560 records',
      performedBy: 'Super Admin',
      performedByInitials: 'SA',
      performedByCode: 'SA-001',
      module: 'Audit Log',
      moduleTone: 'green',
      detailModule: 'Audit Log Export',
      actionType: 'Export',
      affectedUser: 'All Modules (P4)',
      ipAddress: '103.62.45.20',
      deviceBrowser: 'Windows · Chrome 142.0',
      dateTime: '10 Oct 2026, 11:24 AM',
      changeSummaryHeading: 'Audit log export executed with parameters:',
      changeEntries: [
        { key: 'Format', value: 'P4 Structured CSV' },
        { key: 'Records Included', value: '2,560 records' },
        { key: 'Date Range', value: '01 Oct 2026 – 10 Oct 2026' },
        { key: 'Checksum', value: 'sha256:94e1...a8b2' },
        { key: 'Status', value: 'Completed', isStatusBadge: true },
      ],
    },
  ]);

  // Roles & Access / Assign & Access / Permission Access (SA-M15-S27..S30)
  roleSearch = '';
  roleAccessFilter: 'All' | 'Full Access' | 'Permission-based' | 'Restricted' = 'All';
  roleFilterOpen = false;

  readonly roleSummaries: RoleSummaryRow[] = [
    {
      code: 'SUPER_ADMIN',
      name: 'Super Admin',
      icon: 'verified_user',
      description: 'Full system-level access, control of modules and settings.',
      accessType: 'Full Access',
      accessTone: 'green',
      usersCount: 1,
      usersDisplay: '1',
      scope: 'Platform-wide · All Hubs',
      permissionsSummary: 'Full read, write, financial approval, and RBAC administration',
    },
    {
      code: 'TOHFA_ADMIN',
      name: 'TOHFA Admin',
      icon: 'account_balance',
      description: 'Manage day-to-day TOHFA operations and oversight across farmers, customers and warehouses.',
      accessType: 'Permission-based',
      accessTone: 'blue',
      usersCount: 4,
      usersDisplay: '4',
      scope: 'Platform Operations',
      permissionsSummary: 'Cross-hub operations, farmer reviews, and catalog oversight',
    },
    {
      code: 'FARMER_ADMIN',
      name: 'Farmer Admin',
      icon: 'shield',
      description: 'Manage assigned farmers, farm operations and review records.',
      accessType: 'Permission-based',
      accessTone: 'blue',
      usersCount: 8,
      usersDisplay: '8',
      scope: 'Farmer Onboarding & Support',
      permissionsSummary: 'Farmer applications, field compliance, and produce listings',
    },
    {
      code: 'MAIN_WAREHOUSE_ADMIN',
      name: 'Main Warehouse Admin',
      icon: 'warehouse',
      description: 'Manage main warehouse inventory, operations and staff.',
      accessType: 'Permission-based',
      accessTone: 'blue',
      usersCount: 3,
      usersDisplay: '3',
      scope: 'Primary Hub Level',
      permissionsSummary: 'Receiving QC, inventory stock, dispatch, and hub staff oversight',
    },
    {
      code: 'SUB_WAREHOUSE_ADMIN',
      name: 'Sub Warehouse Admin',
      icon: 'storefront',
      description: 'Manage assigned warehouse, farm operations and review records.',
      accessType: 'Permission-based',
      accessTone: 'blue',
      usersCount: 6,
      usersDisplay: '6',
      scope: 'Assigned Sub-Warehouse',
      permissionsSummary: 'Daily warehouse operations, market sales, returns, and staff attendance',
    },
    {
      code: 'FARMER',
      name: 'Farmer',
      icon: 'agriculture',
      description: 'Manage assigned farms, farm operations and review records.',
      accessType: 'Restricted',
      accessTone: 'purple',
      usersCount: 1256,
      usersDisplay: '1,256',
      scope: 'Self Portal Access',
      permissionsSummary: 'Submit produce listings, view settlements, and organic compliance docs',
    },
    {
      code: 'CUSTOMER',
      name: 'Customer',
      icon: 'shopping_cart',
      description: 'Manage customer orders, purchases, payments and account details.',
      accessType: 'Restricted',
      accessTone: 'purple',
      usersCount: 3482,
      usersDisplay: '3,482',
      scope: 'Self Portal Access',
      permissionsSummary: 'Place orders, manage wallet balance, and download GST invoices',
    },
  ];

  readonly adminUsers = [
    'Meena V (meen.v@tohfa.org)',
    'Suresh Kumar (suresh.kumar@example.org)',
    'Arjun R (arjun.r@tohfa.org)',
  ] as const;

  assignUser = 'Meena V (meen.v@tohfa.org)';
  assignRoleName = 'Super Admin';
  assignDuration = 'Permanent';

  readonly permissionLevels: readonly PermissionLevel[] = ['View', 'View & Edit', 'Full Control'];
  readonly permissionModes: readonly PermissionMode[] = ['Permanent Access', 'Time-bound Access'];
  readonly reminderOptions = [
    'No reminder',
    'Notify before 1 days',
    'Notify before 3 days',
    'Notify before 7 days',
  ] as const;
  readonly expiryTimeOptions = [
    'After 1 Hour',
    'After 24 Hours',
    'End of Day (11:59 PM)',
    'Custom Window',
  ] as const;
  readonly permissionReasonMax = 200;

  readonly permissionAccessModalOpen = signal(false);
  readonly permissionModalTitleTarget = signal<string | null>(null);
  permissionTargetModuleId: number | null = null;
  permissionModalSubmitted = false;

  permissionModalDraft: {
    mode: PermissionMode;
    expiryDate: string;
    reminder: string;
    expiryTime: string;
    reason: string;
  } = {
    mode: 'Permanent Access',
    expiryDate: '2026-10-20',
    reminder: 'Notify before 1 days',
    expiryTime: 'After 1 Hour',
    reason: '',
  };

  readonly modulePermissions = signal<ModulePermissionRow[]>([
    { id: 1, module: 'Role-based dashboards', icon: 'dashboard', permission: 'View', access: true, expiry: 'Permanent', expiryTone: 'green' },
    { id: 2, module: 'Farmers Management', icon: 'groups', permission: 'View', access: true, expiry: 'Permanent', expiryTone: 'green' },
    { id: 3, module: 'Produce Control', icon: 'agriculture', permission: 'View', access: true, expiry: 'Permanent', expiryTone: 'green' },
    { id: 4, module: 'Audit Management', icon: 'fact_check', permission: 'View', access: false, expiry: 'Permanent', expiryTone: 'green' },
    { id: 5, module: 'Input & Pest', icon: 'eco', permission: 'View', access: true, expiry: 'Permanent', expiryTone: 'green' },
    { id: 6, module: 'Market & Pricing', icon: 'currency_rupee', permission: 'View', access: true, expiry: 'Permanent', expiryTone: 'green' },
    { id: 7, module: 'Purchase', icon: 'shopping_bag', permission: 'View', access: false, expiry: 'Permanent', expiryTone: 'green' },
    { id: 8, module: 'Sales', icon: 'point_of_sale', permission: 'View', access: true, expiry: '31 Dec 2026', expiryTone: 'blue' },
    { id: 9, module: 'Inventory & Warehouse', icon: 'warehouse', permission: 'View', access: false, expiry: 'Permanent', expiryTone: 'green' },
    { id: 10, module: 'Accounts & Finance', icon: 'account_balance', permission: 'View', access: false, expiry: 'Permanent', expiryTone: 'green' },
    { id: 11, module: 'Billing & Invoices', icon: 'receipt_long', permission: 'View', access: true, expiry: '31 Dec 2026', expiryTone: 'blue' },
    { id: 12, module: 'Returns & Issues', icon: 'assignment_return', permission: 'View', access: false, expiry: 'Permanent', expiryTone: 'green' },
    { id: 13, module: 'Warehouse Finance', icon: 'account_balance_wallet', permission: 'View', access: false, expiry: 'Permanent', expiryTone: 'green' },
    { id: 14, module: 'Reports', icon: 'bar_chart', permission: 'View', access: false, expiry: 'Permanent', expiryTone: 'green' },
    { id: 15, module: 'Notifications & Reports', icon: 'notifications', permission: 'View', access: true, expiry: '31 Dec 2026', expiryTone: 'blue' },
    { id: 16, module: 'Workforce & Staff', icon: 'badge', permission: 'View', access: false, expiry: 'Permanent', expiryTone: 'green' },
  ]);

  // Help & Support state (SA-M15-S08 & SA-M15-S09)
  helpSearch = '';
  expandedFaqId: string | null = null;

  readonly helpCategories = [
    { id: 'getting-started', title: 'Getting Started', subtitle: 'Setup, onboarding and quick guides.', icon: 'rocket_launch' },
    { id: 'warehouse', title: 'Warehouse Operations', subtitle: 'Receiving, stocking, transfers and more.', icon: 'warehouse' },
    { id: 'orders', title: 'Orders', subtitle: 'Order management, fulfillment and tracking.', icon: 'shopping_bag' },
    { id: 'inventory', title: 'Inventory', subtitle: 'Stock, adjustments and stock alerts.', icon: 'inventory_2' },
    { id: 'billing', title: 'Billing', subtitle: 'Invoices, payments and expense logs.', icon: 'receipt_long' },
    { id: 'wallet', title: 'Wallet', subtitle: 'Wallet top-up, refunds and transactions.', icon: 'account_balance_wallet' },
    { id: 'reports', title: 'Reports', subtitle: 'Reports, exports and analytics.', icon: 'bar_chart' },
    { id: 'security', title: 'Account & Security', subtitle: 'Login, access, and account safety.', icon: 'shield' },
  ];

  readonly helpFaqs = [
    {
      id: 'faq-1',
      question: "How do I view today's orders?",
      answer: "Open Purchase & Sales Management from the left sidebar and filter by Today's Orders or use the date range selector in Sales Management.",
    },
    {
      id: 'faq-2',
      question: 'How do I log a warehouse expense?',
      answer: 'Go to Inventory & Warehouse -> Warehouse Expenses, click + Add Expense, select the warehouse hub, enter the amount, and attach a voucher.',
    },
    {
      id: 'faq-3',
      question: 'How do I process a wallet refund?',
      answer: 'Navigate to Accounts & Finance -> Wallet & Cash Management, locate the customer transaction, and initiate a verified refund approval.',
    },
  ];

  readonly supportRequests = signal<{
    id: string;
    title: string;
    date: string;
    status: 'Open' | 'Resolved' | 'In Progress';
    tone: 'amber' | 'green' | 'blue';
  }[]>([
    { id: 'SUP-00240', title: 'Unable to generate invoice', date: '25 Sep 2026', status: 'Open', tone: 'amber' },
    { id: 'SUP-00238', title: 'Wallet refund not received', date: '22 Sep 2026', status: 'Resolved', tone: 'green' },
    { id: 'SUP-00231', title: 'Inventory sync issue', date: '20 Sep 2026', status: 'In Progress', tone: 'blue' },
  ]);

  issueForm = {
    type: 'Billing',
    subject: '',
    description: '',
    referenceId: '',
    attachmentName: '',
  };

  ngOnInit(): void {
    const user = this.auth.user();
    if (user) {
      if (user.fullName && user.fullName !== 'Super Admin') {
        this.profileData.fullName = user.fullName;
      }
      this.editProfileForm = { ...this.profileData };
    }

    this.querySub = this.route.queryParamMap.subscribe((params) => {
      const sec = params.get('section') as SettingsSectionId | null;
      if (sec && VALID_SECTIONS.includes(sec)) {
        if (sec === 'edit-profile') {
          this.editProfileForm = { ...this.profileData };
          this.editNewPassword = '';
          this.editConfirmPassword = '';
        }
        if (sec === 'log-details') {
          const logIdParam = params.get('logId');
          const logs = this.auditLogs();
          const found = logIdParam ? logs.find((l) => l.logId === logIdParam || l.id === logIdParam) : undefined;
          this.selectedAuditLog.set(found ?? logs[0] ?? null);
        }
        if (sec === 'integration-details' || sec === 'edit-integration') {
          const intId = params.get('intId');
          const list = this.integrationKeys();
          const found = intId ? list.find((i) => i.id === intId) : undefined;
          const target = found ?? list[0] ?? null;
          this.selectedIntegration.set(target);
          if (sec === 'edit-integration' && target) {
            this.populateIntegrationForm(target);
          }
        }
        if (sec === 'bank-details' || sec === 'edit-bank-account') {
          const bankId = params.get('bankId');
          const banks = this.bankAccounts();
          const found = bankId ? banks.find((b) => b.id === bankId) : undefined;
          const target = found ?? banks[0] ?? null;
          this.selectedBank.set(target);
          if (sec === 'edit-bank-account' && target) {
            this.populateBankForm(target);
          }
        }
        if (sec === 'about') {
          this.legalDoc.set(parseLegalDoc(params.get('doc')));
        }
        if (sec === 'change-password') {
          this.changePasswordModalOpen.set(true);
        }
        this.activeSection.set(sec);
      } else {
        this.activeSection.set('overview');
      }
    });
  }

  ngOnDestroy(): void {
    this.querySub?.unsubscribe();
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    if (this.testConnTimer) {
      clearTimeout(this.testConnTimer);
    }
  }

  profileInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'SK';
    if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
    return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
  }

  fullMobileDisplay(code: string, number: string): string {
    return `${code} ${number}`.trim();
  }

  openSection(section: SettingsSectionId, extraParams?: Record<string, string>): void {
    this.activeAuditMenuId.set(null);
    if (section === 'overview') {
      void this.router.navigate(['/settings']);
      return;
    }
    if (section === 'edit-profile') {
      this.editProfileForm = { ...this.profileData };
      this.editNewPassword = '';
      this.editConfirmPassword = '';
    }
    if (section === 'log-details' && !this.selectedAuditLog() && this.auditLogs().length > 0) {
      this.selectedAuditLog.set(this.auditLogs()[0] ?? null);
    }
    void this.router.navigate(['/settings'], { queryParams: { section, ...extraParams } });
  }

  openLogDetails(row: AuditLogRow): void {
    this.activeAuditMenuId.set(null);
    this.selectedAuditLog.set(row);
    this.openSection('log-details', { logId: row.logId });
  }

  requestLogout(): void {
    this.logoutPrompt.open();
  }

  onPhotoSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      this.showToast('Profile photo must be under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      this.editProfileForm.photoPreviewUrl = typeof reader.result === 'string' ? reader.result : '';
      this.showToast(`Selected "${file.name}". Click Save Changes to apply.`);
    };
    reader.readAsDataURL(file);
  }

  removeProfilePhoto(): void {
    this.editProfileForm.photoPreviewUrl = '';
    this.showToast('Profile photo removed.');
  }

  saveEditProfile(): void {
    if (!this.editProfileForm.fullName.trim() || !this.editProfileForm.email.trim()) {
      this.showToast('Please fill in required personal information.');
      return;
    }
    if (this.editChangePasswordEnabled && (this.editNewPassword || this.editConfirmPassword)) {
      if (this.editNewPassword.length < 8) {
        this.showToast('New password must be at least 8 characters.');
        return;
      }
      if (this.editNewPassword !== this.editConfirmPassword) {
        this.showToast('New password and confirmation do not match.');
        return;
      }
      this.passwordLastChanged = '04 Dec 2026, 01:35 PM';
      this.recentActivities.update((rows) => [
        { title: 'Password Changed', timestamp: '04 Dec 2026, 13:35' },
        ...rows,
      ]);
    }

    this.profileData = {
      ...this.editProfileForm,
      lastUpdated: '04 Dec 2026, 13:35',
    };
    this.recentActivities.update((rows) => [
      { title: 'Profile Information Updated', timestamp: '04 Dec 2026, 13:35' },
      ...rows,
    ]);
    this.showToast('Profile changes saved successfully.');
    this.openSection('profile');
  }

  resetNotificationPrefs(): void {
    this.notifPrefs = createDefaultNotifPrefs();
    this.showToast('Notification preferences reset to defaults.');
  }

  saveNotificationPrefs(): void {
    this.showToast('Notification preferences saved.');
  }

  openPlatformPaymentMethods(): void {
    void this.router.navigate(['/payments/methods']);
  }

  setDefaultPaymentMethod(id: string): void {
    this.paymentMethods.update((list) =>
      list.map((item) => ({ ...item, isDefault: item.id === id })),
    );
    this.showToast('Default payment method updated.');
  }

  addPaymentMethod(): void {
    const label = this.newPaymentLabel.trim();
    const detail = this.newPaymentDetail.trim();
    if (!label || !detail) {
      this.showToast('Please enter both payment method name and details.');
      return;
    }
    this.paymentMethods.update((list) => [
      ...list,
      {
        id: `PM-0${list.length + 1}`,
        label,
        detail,
        type: 'UPI',
        isDefault: false,
      },
    ]);
    this.newPaymentLabel = '';
    this.newPaymentDetail = '';
    this.showToast('Payment method added.');
  }

  toggleBankMenu(id: string, event: Event): void {
    event.stopPropagation();
    this.activeBankMenuId.update((curr) => (curr === id ? null : id));
  }

  openBankDetails(bank: BankAccountItem): void {
    this.activeBankMenuId.set(null);
    this.selectedBank.set(bank);
    this.revealAccountNumber = false;
    this.openSection('bank-details', { bankId: bank.id });
  }

  openAddBankPage(): void {
    this.activeBankMenuId.set(null);
    this.editingBankId = null;
    this.bankForm = {
      bankName: '',
      holderName: '',
      accountNumber: '',
      confirmAccountNumber: '',
      ifsc: '',
      branch: '',
      accountType: 'Savings Account',
    };
    this.openSection('add-bank-account');
  }

  openEditBankPage(bank: BankAccountItem): void {
    this.activeBankMenuId.set(null);
    this.selectedBank.set(bank);
    this.populateBankForm(bank);
    this.openSection('edit-bank-account', { bankId: bank.id });
  }

  private populateBankForm(bank: BankAccountItem): void {
    this.editingBankId = bank.id;
    this.bankForm = {
      bankName: bank.bankName,
      holderName: bank.holderName,
      accountNumber: bank.accountNumberFull,
      confirmAccountNumber: bank.accountNumberFull,
      ifsc: bank.ifsc,
      branch: bank.branch,
      accountType: bank.accountType,
    };
  }

  findIfscCode(): void {
    const raw = this.bankForm.ifsc.trim().toUpperCase();
    const bank = this.bankForm.bankName.trim();
    if (!raw && !bank) {
      this.showToast('Enter a Bank Name or IFSC prefix to lookup.');
      return;
    }
    const inferredBranch = raw.startsWith('HDFC') || bank.toLowerCase().includes('hdfc')
      ? 'Ooty, TN'
      : raw.startsWith('SBIN') || bank.toLowerCase().includes('state bank')
        ? 'Coonoor Main Branch'
        : 'Kotagiri Branch, TN';
    this.bankForm.branch = this.bankForm.branch.trim() || inferredBranch;
    if (!raw) {
      this.bankForm.ifsc = bank.toLowerCase().includes('hdfc')
        ? 'HDFC0000234'
        : bank.toLowerCase().includes('state bank')
          ? 'SBIN0001034'
          : 'ICIC0001034';
    } else {
      this.bankForm.ifsc = raw;
    }
    this.showToast(`IFSC verified for ${this.bankForm.branch}.`);
  }

  cancelBankForm(): void {
    if (this.editingBankId) {
      this.openSection('bank-details', { bankId: this.editingBankId });
    } else {
      this.openSection('bank-accounts');
    }
  }

  saveBankAccount(): void {
    const bankName = this.bankForm.bankName.trim();
    const holderName = this.bankForm.holderName.trim();
    const acc = this.bankForm.accountNumber.replace(/\s+/g, '');
    const confirmAcc = this.bankForm.confirmAccountNumber.replace(/\s+/g, '');
    const ifsc = this.bankForm.ifsc.trim().toUpperCase();

    if (!bankName || !holderName || acc.length < 4 || !ifsc) {
      this.showToast('Please fill all required bank details.');
      return;
    }
    if (acc !== confirmAcc) {
      this.showToast('Account Number and Confirm Account Number must match.');
      return;
    }

    const masked = `********${acc.slice(-4)}`;
    const branch = this.bankForm.branch.trim() || 'Ooty, TN';

    if (this.editingBankId) {
      const editId = this.editingBankId;
      let updated: BankAccountItem | null = null;
      this.bankAccounts.update((list) =>
        list.map((row) => {
          if (row.id !== editId) return row;
          updated = {
            ...row,
            bankName,
            holderName,
            accountNumberFull: acc,
            accountMasked: masked,
            ifsc,
            branch,
            accountType: this.bankForm.accountType,
          };
          return updated;
        }),
      );
      if (updated) {
        this.selectedBank.set(updated);
      }
      this.showToast('Bank account updated.');
      this.openSection('bank-details', { bankId: editId });
      return;
    }

    const created: BankAccountItem = {
      id: `BA-0${this.bankAccounts().length + 1}`,
      bankName,
      holderName,
      accountNumberFull: acc,
      accountMasked: masked,
      ifsc,
      branch,
      accountType: this.bankForm.accountType,
      status: 'Pending',
      isPrimary: false,
      addedOn: '09 Dec 2026, 09:15 AM',
      verifiedOn: 'Pending',
    };
    this.bankAccounts.update((list) => [...list, created]);
    this.addedBankPreview.set(created);
  }

  closeBankAddedModal(): void {
    this.addedBankPreview.set(null);
    this.openSection('bank-accounts');
  }

  openMakePrimaryModal(bank: BankAccountItem): void {
    this.activeBankMenuId.set(null);
    this.makePrimaryModalBank.set(bank);
  }

  confirmMakePrimary(): void {
    const target = this.makePrimaryModalBank();
    if (!target) return;
    this.bankAccounts.update((list) =>
      list.map((item) => ({ ...item, isPrimary: item.id === target.id })),
    );
    if (this.selectedBank()?.id === target.id) {
      this.selectedBank.set({ ...target, isPrimary: true });
    }
    this.makePrimaryModalBank.set(null);
    this.showToast(`${target.bankName} set as Primary Account.`);
  }

  openRemoveBankModal(bank: BankAccountItem): void {
    this.activeBankMenuId.set(null);
    this.removeBankModalBank.set(bank);
  }

  removeBankBlocked(bank: BankAccountItem): boolean {
    return bank.isPrimary;
  }

  confirmRemoveBank(): void {
    const target = this.removeBankModalBank();
    if (!target || target.isPrimary) return;
    this.bankAccounts.update((list) => list.filter((b) => b.id !== target.id));
    if (this.selectedBank()?.id === target.id) {
      this.selectedBank.set(null);
    }
    this.removeBankModalBank.set(null);
    this.showToast(`${target.bankName} removed.`);
    if (this.activeSection() === 'bank-details') {
      this.openSection('bank-accounts');
    }
  }

  updatePassword(): void {
    if (!this.passwordForm.current || !this.passwordForm.next) {
      this.showToast('Please enter your current and new password.');
      return;
    }
    if (this.passwordForm.next.length < 8) {
      this.showToast('New password must be at least 8 characters.');
      return;
    }
    if (this.passwordForm.next !== this.passwordForm.confirm) {
      this.showToast('New password and confirmation do not match.');
      return;
    }
    this.passwordForm = { current: '', next: '', confirm: '' };
    this.passwordLastChanged = '04 Dec 2026, 01:35 PM';
    this.changePasswordModalOpen.set(false);
    this.passwordUpdatedModalOpen.set(true);
  }

  closePasswordUpdatedModal(): void {
    this.passwordUpdatedModalOpen.set(false);
    this.openSection('security');
  }

  openChangePasswordModal(): void {
    this.passwordForm = { current: '', next: '', confirm: '' };
    this.showCurrentPw = false;
    this.showNextPw = false;
    this.showConfirmPw = false;
    this.changePasswordModalOpen.set(true);
  }

  closeChangePasswordModal(): void {
    this.changePasswordModalOpen.set(false);
    if (this.activeSection() === 'change-password') {
      this.openSection('security');
    }
  }

  forgotPassword(): void {
    this.showToast('Password reset link sent to your registered email.');
  }

  toggleTwoFactor(): void {
    const next = !this.twoFactorEnabled();
    this.twoFactorEnabled.set(next);
    this.showToast(next ? 'Two-Factor Authentication enabled.' : 'Two-Factor Authentication disabled.');
  }

  pwHasMinLength(): boolean {
    return this.passwordForm.next.length >= 8;
  }

  pwHasUppercase(): boolean {
    return /[A-Z]/.test(this.passwordForm.next);
  }

  pwHasLowercase(): boolean {
    return /[a-z]/.test(this.passwordForm.next);
  }

  pwHasNumber(): boolean {
    return /[0-9]/.test(this.passwordForm.next);
  }

  pwHasSpecial(): boolean {
    return /[^A-Za-z0-9]/.test(this.passwordForm.next);
  }

  goToRoute(path: string): void {
    void this.router.navigate([path]);
  }

  revokeSession(id: string): void {
    this.sessions.update((list) => list.filter((s) => s.id !== id));
    this.showToast('Session revoked.');
  }

  revokeAllOtherSessions(): void {
    this.sessions.update((list) => list.filter((s) => s.current));
    this.showToast('Signed out from all other active devices.');
  }

  filteredAuditLogs(): AuditLogRow[] {
    const q = this.auditSearch.trim().toLowerCase();
    return this.auditLogs().filter((row) => {
      const matchAction =
        this.auditActionFilter === 'All Actions' || row.actionType === this.auditActionFilter;
      const matchUser =
        this.auditUserFilter === 'All Users' || row.performedBy === this.auditUserFilter;
      const matchModule =
        this.auditModuleFilter === 'All Modules' || row.module === this.auditModuleFilter;
      const matchQuery =
        !q ||
        row.activity.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q) ||
        row.performedBy.toLowerCase().includes(q) ||
        row.module.toLowerCase().includes(q) ||
        row.logId.toLowerCase().includes(q);
      return matchAction && matchUser && matchModule && matchQuery;
    });
  }

  totalAuditPages(): number {
    return Math.max(1, Math.ceil(this.filteredAuditLogs().length / this.auditRowsPerPage));
  }

  auditPageNumbers(): number[] {
    return Array.from({ length: this.totalAuditPages() }, (_, idx) => idx + 1);
  }

  paginatedAuditLogs(): AuditLogRow[] {
    const page = Math.min(this.auditPage(), this.totalAuditPages());
    const start = (page - 1) * this.auditRowsPerPage;
    return this.filteredAuditLogs().slice(start, start + this.auditRowsPerPage);
  }

  auditRangeStart(): number {
    if (this.filteredAuditLogs().length === 0) return 0;
    const page = Math.min(this.auditPage(), this.totalAuditPages());
    return (page - 1) * this.auditRowsPerPage + 1;
  }

  auditRangeEnd(): number {
    const total = this.filteredAuditLogs().length;
    if (total === 0) return 0;
    const page = Math.min(this.auditPage(), this.totalAuditPages());
    return Math.min(total, page * this.auditRowsPerPage);
  }

  setAuditPage(page: number): void {
    const clamped = Math.max(1, Math.min(page, this.totalAuditPages()));
    this.auditPage.set(clamped);
    this.activeAuditMenuId.set(null);
  }

  onAuditRowsPerPageChange(): void {
    this.auditPage.set(1);
    this.activeAuditMenuId.set(null);
  }

  auditUserChangesCount(): number {
    return this.filteredAuditLogs().filter((r) => r.actionType === 'Create').length;
  }

  auditSettingsChangesCount(): number {
    return this.filteredAuditLogs().filter((r) => r.actionType === 'Update').length;
  }

  auditExportsCount(): number {
    return this.filteredAuditLogs().filter((r) => r.actionType === 'Export').length;
  }

  clearAuditFilters(): void {
    this.auditDateRange = '01 Oct 2026 - 10 Oct 2026';
    this.auditActionFilter = 'All Actions';
    this.auditUserFilter = 'All Users';
    this.auditModuleFilter = 'All Modules';
    this.auditSearch = '';
    this.auditPage.set(1);
  }

  openAuditFilterModal(): void {
    this.modalFilterDraft = {
      dateRange: this.auditDateRange === '01 Oct 2026 - 10 Oct 2026' ? '01 Oct 2026 - 31 Oct 2026' : this.auditDateRange,
      user: this.auditUserFilter,
      actionType: this.auditActionFilter,
      module: this.auditModuleFilter,
    };
    if (this.activeSection() !== 'audit-log') {
      this.openSection('audit-log');
    }
    this.auditFilterModalOpen.set(true);
  }

  resetAuditFilterModal(): void {
    this.modalFilterDraft = {
      dateRange: '01 Oct 2026 - 31 Oct 2026',
      user: 'All Users',
      actionType: 'All Actions',
      module: 'All Modules',
    };
  }

  applyAuditFilterModal(): void {
    this.auditDateRange = this.modalFilterDraft.dateRange;
    this.auditUserFilter = this.modalFilterDraft.user;
    this.auditActionFilter = this.modalFilterDraft.actionType;
    this.auditModuleFilter = this.modalFilterDraft.module;
    this.auditPage.set(1);
    this.auditFilterModalOpen.set(false);
    this.showToast('Audit log filters applied.');
  }

  toggleAuditMenu(id: string, event: Event): void {
    event.stopPropagation();
    this.activeAuditMenuId.update((curr) => (curr === id ? null : id));
  }

  resetSystemConfiguration(): void {
    this.systemConfig = {
      sessionTimeout: '30 Minutes',
      maxLoginAttempts: 'Farmer Admin',
      forcePasswordChange: true,
      platformFeePct: '2.00',
      transactionFee: '₹ 10.00',
      certificateExpiryWarning: '30 Days Before',
      remindSuperAdmin: false,
      remindTohfaAdmin: false,
      remindWarehouseAdmin: false,
      maintenanceMode: true,
      allowDataExport: true,
    };
    this.showToast('System configuration reset to defaults.');
  }

  saveSystemPreferences(): void {
    const idx = this.auditLogs().length + 1;
    this.auditLogs.update((list) => [
      {
        id: `AUD-0${idx}`,
        logId: `LOG-20261208-1035-${4100 + idx}`,
        activity: 'Settings Updated',
        activityIcon: 'edit',
        description: `Session timeout set to ${this.systemConfig.sessionTimeout}, fee ${this.systemConfig.platformFeePct}%`,
        performedBy: 'Super Admin',
        performedByInitials: 'SA',
        performedByCode: 'SA-001',
        module: 'System Settings',
        moduleTone: 'blue',
        detailModule: 'System Configuration',
        actionType: 'Update',
        affectedUser: 'Platform Config',
        ipAddress: '103.62.45.20',
        deviceBrowser: 'Windows · Chrome 142.0',
        dateTime: '08 Dec 2026, 10:35 AM',
        changeSummaryHeading: 'System configuration updated with the following values:',
        changeEntries: [
          { key: 'Session Timeout', value: this.systemConfig.sessionTimeout },
          { key: 'Platform Fee (%)', value: `${this.systemConfig.platformFeePct}%` },
          { key: 'Transaction Fee', value: this.systemConfig.transactionFee },
          { key: 'Certificate Warning', value: this.systemConfig.certificateExpiryWarning },
          { key: 'Status', value: 'Applied', isStatusBadge: true },
        ],
      },
      ...list,
    ]);
    this.showToast('System configuration saved.');
  }

  copyLogId(logId: string): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(logId);
    }
    this.showToast(`Copied ${logId}`);
  }

  downloadLogJson(log: AuditLogRow): void {
    const blob = new Blob([JSON.stringify(log, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${log.logId}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast(`Downloaded ${log.logId}.json`);
  }

  downloadLogReport(log: AuditLogRow): void {
    const lines = [
      `TOHFA Audit Log Report — ${log.logId}`,
      `Activity: ${log.activity}`,
      `Action Type: ${log.actionType}`,
      `Module: ${log.detailModule}`,
      `Performed By: ${log.performedByCode} (${log.performedBy})`,
      `Affected User: ${log.affectedUser}`,
      `IP Address: ${log.ipAddress}`,
      `Device / Browser: ${log.deviceBrowser}`,
      `Date & Time: ${log.dateTime}`,
      '',
      log.changeSummaryHeading,
      ...log.changeEntries.map((e) => `- ${e.key}: ${e.value}`),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${log.logId}-report.txt`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast(`Exported report for ${log.logId}`);
  }

  filteredIntegrations(): IntegrationKeyRow[] {
    const q = this.integrationSearch.trim().toLowerCase();
    return this.integrationKeys().filter((row) => {
      const matchStatus =
        this.integrationStatusFilter === 'All Status' || row.status === this.integrationStatusFilter;
      const matchType =
        this.integrationTypeFilter === 'All Services' || row.serviceType === this.integrationTypeFilter;
      const matchQuery =
        !q ||
        row.serviceName.toLowerCase().includes(q) ||
        row.purpose.toLowerCase().includes(q) ||
        row.apiConnection.toLowerCase().includes(q);
      return matchStatus && matchType && matchQuery;
    });
  }

  totalIntegrationPages(): number {
    return Math.max(1, Math.ceil(this.filteredIntegrations().length / this.integrationRowsPerPage));
  }

  integrationPageNumbers(): number[] {
    return Array.from({ length: this.totalIntegrationPages() }, (_, idx) => idx + 1);
  }

  paginatedIntegrations(): IntegrationKeyRow[] {
    const page = Math.min(this.integrationPage(), this.totalIntegrationPages());
    const start = (page - 1) * this.integrationRowsPerPage;
    return this.filteredIntegrations().slice(start, start + this.integrationRowsPerPage);
  }

  integrationRangeStart(): number {
    if (this.filteredIntegrations().length === 0) return 0;
    const page = Math.min(this.integrationPage(), this.totalIntegrationPages());
    return (page - 1) * this.integrationRowsPerPage + 1;
  }

  integrationRangeEnd(): number {
    const total = this.filteredIntegrations().length;
    if (total === 0) return 0;
    const page = Math.min(this.integrationPage(), this.totalIntegrationPages());
    return Math.min(total, page * this.integrationRowsPerPage);
  }

  setIntegrationPage(page: number): void {
    const clamped = Math.max(1, Math.min(page, this.totalIntegrationPages()));
    this.integrationPage.set(clamped);
    this.activeIntegrationMenuId.set(null);
  }

  onIntegrationRowsPerPageChange(): void {
    this.integrationPage.set(1);
    this.activeIntegrationMenuId.set(null);
  }

  toggleIntegrationMenu(id: string, event: Event): void {
    event.stopPropagation();
    this.activeIntegrationMenuId.update((curr) => (curr === id ? null : id));
  }

  openAddIntegrationPage(): void {
    this.activeIntegrationMenuId.set(null);
    this.editingIntegrationId = null;
    this.showAddSecret = false;
    this.integrationForm = {
      serviceName: '',
      serviceType: '',
      purpose: '',
      provider: '',
      apiConnection: '',
      apiKeyMasked: 'sk_live_••••••••••••••••',
      apiSecretMasked: 'sec_live_new_••••••••',
      senderId: '',
      endpoint: 'https://api.example.com/v1',
      webhookUrl: 'https://yourdomain.com/webhook',
      active: true,
      allowedUses: { otp: false, alerts: false, marketing: false, payments: false, sync: false },
    };
    this.openSection('add-integration');
  }

  openIntegrationDetails(row: IntegrationKeyRow): void {
    this.activeIntegrationMenuId.set(null);
    this.selectedIntegration.set(row);
    this.testingConnection.set(false);
    this.testConnectionProgress.set(60);
    this.openSection('integration-details', { intId: row.id });
  }

  openEditIntegrationPage(row: IntegrationKeyRow): void {
    this.activeIntegrationMenuId.set(null);
    this.selectedIntegration.set(row);
    this.populateIntegrationForm(row);
    this.openSection('edit-integration', { intId: row.id });
  }

  private populateIntegrationForm(row: IntegrationKeyRow): void {
    this.editingIntegrationId = row.id;
    this.showEditKey = false;
    this.showEditSecret = false;
    this.integrationForm = {
      serviceName: row.serviceName,
      serviceType: row.serviceType,
      purpose: row.purpose,
      provider: row.provider,
      apiConnection: row.apiConnection,
      apiKeyMasked: row.apiKeyMasked,
      apiSecretMasked: row.apiSecretMasked,
      senderId: row.senderId,
      endpoint: row.endpoint,
      webhookUrl: row.webhookUrl,
      active: row.status === 'Connected',
      allowedUses: { ...row.allowedUses },
    };
  }

  regenerateIntegrationSecret(): void {
    const token = Math.random().toString(36).slice(2, 10);
    this.integrationForm.apiSecretMasked = `sec_live_${token}`;
    this.showToast('Generated new Client Secret. Save to apply.');
  }

  saveIntegration(): void {
    const serviceName = this.integrationForm.serviceName.trim();
    const provider = this.integrationForm.provider.trim();
    const endpoint = this.integrationForm.endpoint.trim();
    if (!serviceName || !provider || !endpoint) {
      this.showToast('Please fill Service Name, Service Provider, and API Endpoint.');
      return;
    }

    const serviceType: IntegrationKeyRow['serviceType'] = this.integrationForm.serviceType || 'API';
    const iconMap: Record<IntegrationKeyRow['serviceType'], string> = {
      Messaging: 'sms',
      Payments: 'credit_card',
      Compliance: 'description',
      Storage: 'cloud',
      API: 'code',
    };
    const nextStatus: IntegrationKeyRow['status'] = this.integrationForm.active ? 'Connected' : 'Not Connected';

    if (this.editingIntegrationId) {
      const editId = this.editingIntegrationId;
      let updatedRow: IntegrationKeyRow | null = null;
      this.integrationKeys.update((list) =>
        list.map((row) => {
          if (row.id !== editId) return row;
          updatedRow = {
            ...row,
            serviceName,
            provider,
            apiConnection: `${provider} API`,
            apiKeyMasked: this.integrationForm.apiKeyMasked.trim() || row.apiKeyMasked,
            apiSecretMasked: this.integrationForm.apiSecretMasked.trim() || row.apiSecretMasked,
            senderId: this.integrationForm.senderId.trim(),
            endpoint,
            webhookUrl: this.integrationForm.webhookUrl.trim(),
            status: nextStatus,
            lastUpdated: nextStatus === 'Connected' ? '08 Dec 2026, 10:48 AM' : 'Not configured',
            allowedUses: { ...this.integrationForm.allowedUses },
          };
          return updatedRow;
        }),
      );
      if (updatedRow) {
        this.selectedIntegration.set(updatedRow);
      }
      this.showToast(`Updated integration "${serviceName}".`);
      this.openSection('integration-details', { intId: editId });
      return;
    }

    const nextIdx = this.integrationKeys().length + 1;
    const newRow: IntegrationKeyRow = {
      id: `INT-0${nextIdx}`,
      serviceName,
      serviceIcon: iconMap[serviceType],
      serviceType,
      purpose: this.integrationForm.purpose.trim() || `For ${serviceType.toLowerCase()} operations`,
      provider,
      apiConnection: `${provider} API`,
      apiKeyMasked: this.integrationForm.apiKeyMasked.trim() || `sk_live_${Math.random().toString(36).slice(2, 8)}`,
      apiSecretMasked: this.integrationForm.apiSecretMasked.trim() || `sec_live_${Math.random().toString(36).slice(2, 8)}`,
      senderId: this.integrationForm.senderId.trim() || 'TOHFA',
      endpoint,
      webhookUrl: this.integrationForm.webhookUrl.trim(),
      createdOn: '08 Dec 2026, 10:48 AM',
      lastUpdated: nextStatus === 'Connected' ? '08 Dec 2026, 10:48 AM' : 'Not configured',
      status: nextStatus,
      maintenanceMode: false,
      allowedUses: { ...this.integrationForm.allowedUses },
    };
    this.integrationKeys.update((list) => [newRow, ...list]);
    this.showToast(`Saved integration "${serviceName}".`);
    this.openSection('integration-keys');
  }

  startConnectionTest(): void {
    this.testingConnection.set(true);
    this.testConnectionProgress.set(60);
    if (this.testConnTimer) {
      clearTimeout(this.testConnTimer);
    }
    this.testConnTimer = setTimeout(() => {
      this.testConnectionProgress.set(100);
    }, 1100);
  }

  finishConnectionTest(): void {
    if (this.testConnTimer) {
      clearTimeout(this.testConnTimer);
    }
    this.testingConnection.set(false);
    this.showToast('Integration connection verified successfully.');
  }

  copyIntegrationText(label: string, val: string): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard && val) {
      void navigator.clipboard.writeText(val);
    }
    this.showToast(`Copied ${label}`);
  }

  toggleIntegrationStatus(row: IntegrationKeyRow): void {
    this.activeIntegrationMenuId.set(null);
    const nextStatus: IntegrationKeyRow['status'] =
      row.status === 'Connected' ? 'Not Connected' : 'Connected';
    this.integrationKeys.update((list) =>
      list.map((k) =>
        k.id === row.id
          ? {
              ...k,
              status: nextStatus,
              lastUpdated: nextStatus === 'Connected' ? '08 Dec 2026, 10:48 AM' : 'Not configured',
            }
          : k,
      ),
    );
    this.showToast(`${row.serviceName} marked as ${nextStatus}.`);
  }

  copyIntegrationKey(row: IntegrationKeyRow): void {
    this.activeIntegrationMenuId.set(null);
    const token = row.apiKeyMasked || `${row.apiConnection} (Not configured)`;
    if (typeof navigator !== 'undefined' && navigator.clipboard && row.apiKeyMasked) {
      void navigator.clipboard.writeText(token);
    }
    this.showToast(row.apiKeyMasked ? `Copied key for ${row.serviceName}` : 'No API key configured yet.');
  }

  confirmEmergencyExport(): void {
    if (!this.emergencyExportForm.reason.trim() || !this.emergencyExportForm.details.trim()) {
      this.showToast('Please select an Export Reason and enter Additional Details.');
      return;
    }
    const idx = this.auditLogs().length + 1;
    this.auditLogs.update((list) => [
      {
        id: `AUD-0${idx}`,
        logId: `LOG-20261208-1048-${5200 + idx}`,
        activity: 'Audit Log Exported',
        activityIcon: 'download',
        description: `Emergency DB export (${this.emergencyExportForm.reason})`,
        performedBy: 'Super Admin',
        performedByInitials: 'SA',
        performedByCode: 'SA-001',
        module: 'Audit Log',
        moduleTone: 'green',
        detailModule: 'Emergency Database Export',
        actionType: 'Export',
        affectedUser: 'Platform Database',
        ipAddress: '103.62.45.20',
        deviceBrowser: 'Windows · Chrome 142.0',
        dateTime: '08 Dec 2026, 10:48 AM',
        changeSummaryHeading: 'Emergency database export executed with parameters:',
        changeEntries: [
          { key: 'Export Reason', value: this.emergencyExportForm.reason },
          { key: 'Reference', value: this.emergencyExportForm.details },
          { key: 'Scope', value: this.emergencyExportForm.fullDatabase ? 'Full Database' : 'Data Only' },
          { key: 'Format', value: this.emergencyExportForm.compressZip ? 'Compressed ZIP' : 'Raw SQL/JSON' },
          { key: 'Status', value: 'Completed', isStatusBadge: true },
        ],
      },
      ...list,
    ]);
    this.emergencyExportForm = {
      reason: '',
      details: '',
      fullDatabase: true,
      dataOnly: false,
      includeLogs: false,
      compressZip: false,
    };
    this.showToast('Emergency database export started & audit event logged.');
    this.openSection('system-audit');
  }

  // Roles & Access / Assign & Access / Permission Access methods
  filteredRoles(): RoleSummaryRow[] {
    const q = this.roleSearch.trim().toLowerCase();
    const filter = this.roleAccessFilter;
    return this.roleSummaries.filter((r) => {
      if (filter !== 'All' && r.accessType !== filter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.accessType.toLowerCase().includes(q)
      );
    });
  }

  setRoleAccessFilter(filter: 'All' | 'Full Access' | 'Permission-based' | 'Restricted'): void {
    this.roleAccessFilter = filter;
    this.roleFilterOpen = false;
  }

  openAssignAccess(role?: RoleSummaryRow): void {
    if (role) {
      this.assignRoleName = role.name;
    }
    this.openSection('assign-access');
  }

  allModulesSelected(): boolean {
    return this.modulePermissions().every((m) => m.access);
  }

  toggleAllModules(checked: boolean): void {
    this.modulePermissions.update((list) => list.map((m) => ({ ...m, access: checked })));
  }

  setModulePermission(mod: ModulePermissionRow, level: PermissionLevel): void {
    this.modulePermissions.update((list) =>
      list.map((m) => (m.id === mod.id ? { ...m, permission: level } : m)),
    );
  }

  toggleModuleAccess(mod: ModulePermissionRow): void {
    this.modulePermissions.update((list) =>
      list.map((m) => (m.id === mod.id ? { ...m, access: !m.access } : m)),
    );
  }

  minExpiryDate(): string {
    return '2026-10-01';
  }

  isTimeBoundDraft(): boolean {
    return this.permissionModalDraft.mode === 'Time-bound Access';
  }

  permissionModalErrors(): { expiryDate?: string; reason?: string; modules?: string } {
    const errs: { expiryDate?: string; reason?: string; modules?: string } = {};
    if (this.isTimeBoundDraft() && !this.permissionModalDraft.expiryDate.trim()) {
      errs.expiryDate = 'Expiry date is required for time-bound access.';
    }
    if (this.permissionModalDraft.reason.length > this.permissionReasonMax) {
      errs.reason = `Reason must be at most ${this.permissionReasonMax} characters.`;
    }
    if (this.permissionTargetModuleId === null && !this.modulePermissions().some((m) => m.access)) {
      errs.modules = 'Enable access for at least one module.';
    }
    return errs;
  }

  openPermissionAccessModal(mod?: ModulePermissionRow): void {
    this.permissionModalSubmitted = false;
    if (mod) {
      this.permissionTargetModuleId = mod.id;
      this.permissionModalTitleTarget.set(mod.module);
      this.permissionModalDraft = {
        mode: mod.expiry === 'Permanent' ? 'Permanent Access' : 'Time-bound Access',
        expiryDate: '2026-10-20',
        reminder: 'Notify before 1 days',
        expiryTime: 'After 1 Hour',
        reason: '',
      };
    } else {
      this.permissionTargetModuleId = null;
      this.permissionModalTitleTarget.set(null);
      this.permissionModalDraft = {
        mode: this.assignDuration === 'Permanent' ? 'Permanent Access' : 'Time-bound Access',
        expiryDate: '2026-10-20',
        reminder: 'Notify before 1 days',
        expiryTime: 'After 1 Hour',
        reason: '',
      };
    }
    this.permissionAccessModalOpen.set(true);
  }

  closePermissionAccessModal(): void {
    this.permissionAccessModalOpen.set(false);
  }

  setPermissionMode(mode: PermissionMode): void {
    this.permissionModalDraft.mode = mode;
  }

  applyPermissionAccess(): void {
    this.permissionModalSubmitted = true;
    const errs = this.permissionModalErrors();
    if (errs.expiryDate || errs.reason || errs.modules) {
      return;
    }
    const isPerm = this.permissionModalDraft.mode === 'Permanent Access';
    const nextExpiry = isPerm ? 'Permanent' : this.permissionModalDraft.expiryDate;
    const nextTone: 'green' | 'blue' = isPerm ? 'green' : 'blue';

    if (this.permissionTargetModuleId !== null) {
      const targetId = this.permissionTargetModuleId;
      this.modulePermissions.update((list) =>
        list.map((m) => (m.id === targetId ? { ...m, expiry: nextExpiry, expiryTone: nextTone } : m)),
      );
    } else {
      this.assignDuration = isPerm ? 'Permanent' : `Until ${nextExpiry}`;
      this.modulePermissions.update((list) =>
        list.map((m) => (m.access ? { ...m, expiry: nextExpiry, expiryTone: nextTone } : m)),
      );
    }
    this.permissionAccessModalOpen.set(false);
    this.showToast('Permission access duration updated.');
  }

  saveRoleAssignments(): void {
    const enabledCount = this.modulePermissions().filter((m) => m.access).length;
    this.showToast(`Saved ${this.assignRoleName} access for ${enabledCount} modules.`);
    this.openSection('roles-access');
  }

  // Legal dialogs (SA-M15-S32..S34)
  openLegalDoc(doc: LegalDocId, event?: Event): void {
    if (event?.currentTarget instanceof HTMLElement) {
      this.legalOpener = event.currentTarget;
    }
    this.legalSectionIndex.set(0);
    this.legalDoc.set(doc);
    void this.router.navigate(['/settings'], { queryParams: { section: 'about', doc } });
  }

  closeLegalDoc(): void {
    this.legalDoc.set(null);
    if (this.activeSection() === 'about') {
      void this.router.navigate(['/settings'], { queryParams: { section: 'about' } });
    }
    const opener = this.legalOpener;
    this.legalOpener = null;
    if (opener) {
      queueMicrotask(() => opener.focus());
    }
  }

  selectLegalSection(index: number): void {
    const doc = this.sectionedLegalDoc();
    if (!doc) return;
    this.legalSectionIndex.set(clampSectionIndex(index, doc.sections.length));
  }

  onLegalTabKeydown(event: KeyboardEvent, dialog: HTMLElement): void {
    const doc = this.sectionedLegalDoc();
    if (!doc) return;
    const next = nextTabIndex(this.legalSectionIndex(), event.key, doc.sections.length);
    if (next === null) return;
    event.preventDefault();
    this.legalSectionIndex.set(next);
    const tab = dialog.querySelector<HTMLElement>(`#legal-tab-${next}`);
    tab?.focus();
  }

  trapDialogFocus(event: KeyboardEvent, dialog: HTMLElement): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeLegalDoc();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  filteredHelpCategories() {
    const q = this.helpSearch.trim().toLowerCase();
    if (!q) return this.helpCategories;
    return this.helpCategories.filter(
      (c) => c.title.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q),
    );
  }

  filteredHelpFaqs() {
    const q = this.helpSearch.trim().toLowerCase();
    if (!q) return this.helpFaqs;
    return this.helpFaqs.filter(
      (f) => f.question.toLowerCase().includes(q) || f.answer.toLowerCase().includes(q),
    );
  }

  selectHelpCategory(title: string): void {
    this.showToast(`Opened help guides for ${title}.`);
  }

  toggleFaq(id: string): void {
    this.expandedFaqId = this.expandedFaqId === id ? null : id;
  }

  openSupportTicket(req: { id: string; title: string; status: string }): void {
    this.showToast(`${req.id}: ${req.title} (${req.status})`);
  }

  openReportIssueModal(): void {
    this.issueForm = {
      type: 'Billing',
      subject: '',
      description: '',
      referenceId: '',
      attachmentName: '',
    };
    this.reportIssueModalOpen.set(true);
  }

  onIssueFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.issueForm.attachmentName = file.name;
    }
  }

  submitIssueReport(): void {
    if (!this.issueForm.subject.trim() || !this.issueForm.description.trim()) {
      this.showToast('Please enter both Subject and Description.');
      return;
    }
    const nextNum = 241 + this.supportRequests().length;
    this.supportRequests.update((list) => [
      {
        id: `SUP-00${nextNum}`,
        title: this.issueForm.subject.trim(),
        date: '08 Dec 2026',
        status: 'Open',
        tone: 'amber',
      },
      ...list,
    ]);
    this.reportIssueModalOpen.set(false);
    this.showToast(`Issue submitted (#SUP-00${nextNum}).`);
  }

  private showToast(msg: string): void {
    this.toastMessage.set(msg);
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      if (this.toastMessage() === msg) {
        this.toastMessage.set(null);
      }
    }, 3200);
  }
}
