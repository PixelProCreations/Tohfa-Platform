/**
 * About TOHFA (SA-M15-S31) and its legal dialogs: Privacy Policy (S32), Terms & Conditions
 * (S33) and Open Source Licenses (S34).
 *
 * Kept free of Angular imports so the navigation helpers can be unit-tested with `node --test`
 * (see test/settings-about.logic.test.ts) and so the copy lives in one catalogue-like place
 * rather than being scattered through the template.
 */

export type LegalDocId = 'privacy' | 'terms' | 'licenses';

export const LEGAL_DOC_IDS: readonly LegalDocId[] = ['privacy', 'terms', 'licenses'];

/** Narrows an untrusted `?doc=` query param to a known dialog, or null. */
export function parseLegalDoc(value: string | null | undefined): LegalDocId | null {
  return value && (LEGAL_DOC_IDS as readonly string[]).includes(value) ? (value as LegalDocId) : null;
}

export interface LegalBlock {
  heading: string;
  paragraphs?: readonly string[];
  checklist?: readonly string[];
}

export interface LegalSection {
  id: string;
  navLabel: string;
  icon: string;
  title: string;
  intro: readonly string[];
  inShort?: string;
  blocks: readonly LegalBlock[];
}

/** A note callout; `link` (when present) switches to another legal dialog. */
export interface LegalNote {
  before: string;
  link?: { label: string; doc: LegalDocId };
  after?: string;
}

export interface SectionedLegalDoc {
  id: 'privacy' | 'terms';
  title: string;
  subtitle: string;
  icon: string;
  lastUpdated: string;
  sections: readonly LegalSection[];
  note?: LegalNote;
}

export interface OpenSourceLicenseRow {
  library: string;
  version: string;
  license: string;
  description: string;
}

export interface LicensesDoc {
  id: 'licenses';
  title: string;
  subtitle: string;
  icon: string;
  rows: readonly OpenSourceLicenseRow[];
  note: LegalNote;
}

/**
 * Keyboard movement for a vertical tab list (WAI-ARIA tabs pattern): Up/Down wrap, Home/End
 * jump. Returns null for keys the list does not handle so the caller lets them through.
 */
export function nextTabIndex(current: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return (current + 1) % count;
    case 'ArrowUp':
    case 'ArrowLeft':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** Clamps a section index to the document, falling back to the first section. */
export function clampSectionIndex(index: number, count: number): number {
  if (!Number.isInteger(index) || index < 0 || index >= count) return 0;
  return index;
}

export const ABOUT_COPY = {
  crumbDashboard: 'Dashboard',
  crumbSettings: 'Settings & Profile',
  title: 'About TOHFA',
  subtitle: 'Application information, organization details and legal resources.',
  backLabel: 'Back to Settings & Profile',
  orgName: 'Nilgiris Horticulture Organic Farmers Association',
  brandWordmark: 'TOHFA',
  brandTagline1: 'A Nilgiri',
  brandTagline2: 'Sustainable Farmer Collective',
  appInfoTitle: 'Application Information',
  legalTitle: 'Legal Information',
  lastUpdatedPrefix: 'Last Updated:',
  inShortLabel: 'In Short:',
  noteLabel: 'Note:',
  close: 'Close',
  closeDialog: 'Close dialog',
  sectionsNavLabel: 'Sections',
  licensesTableCaption: 'Open-source libraries and their licenses',
  colIndex: '#',
  colLibrary: 'Library / Package',
  colVersion: 'Version',
  colLicense: 'License',
  colDescription: 'Description',
} as const;

/**
 * Static build facts. TODO: wire Version/Build/Environment to the build pipeline (e.g. an
 * environment file stamped at build time) once one exists; this app has no environments/ yet.
 */
export const APP_INFO = {
  application: 'TOHFA Admin App',
  version: '1.0.0',
  build: '100',
  environment: 'Production',
  allWarehouses: 'All Warehouses',
} as const;

export const APP_INFO_LABELS = {
  application: 'Application',
  version: 'Version',
  build: 'Build',
  environment: 'Environment',
  role: 'Role',
  warehouse: 'Warehouse',
} as const;

export const LEGAL_LINKS: readonly { doc: LegalDocId; label: string; icon: string }[] = [
  { doc: 'privacy', label: 'Privacy Policy', icon: 'shield' },
  { doc: 'terms', label: 'Terms & Conditions', icon: 'article' },
  { doc: 'licenses', label: 'Open Source Licenses', icon: 'code' },
];

const ROLES_SENTENCE =
  'Super Admins, TOHFA Admins, Farmer Admins, Warehouse Admins, Farmers, Customers, and staff';

export const PRIVACY_POLICY: SectionedLegalDoc = {
  id: 'privacy',
  title: 'Privacy Policy',
  subtitle: 'How we collect, use, and protect your information',
  icon: 'shield',
  lastUpdated: '20 Oct 2026',
  sections: [
    {
      id: 'overview',
      navLabel: 'Overview',
      icon: 'description',
      title: 'Overview',
      intro: [
        'TOHFA (Nilgiris Horticulture Organic Farmers Association) is committed to protecting your privacy and personal information. This Privacy Policy explains how we collect, use, store, and safeguard your information when you use the TOHFA Admin App and related services.',
      ],
      inShort:
        'We collect only the information needed to operate the platform, use it to provide and improve our services, and keep it secure.',
      blocks: [
        {
          heading: 'Who This Policy Applies To',
          paragraphs: [`This policy applies to all users of the TOHFA platform, including ${ROLES_SENTENCE}.`],
        },
        {
          heading: 'What This Policy Covers',
          checklist: [
            'The types of information we collect.',
            'How we use and protect that information.',
            'Your rights and choices regarding your data.',
            'How to contact us for privacy-related questions.',
          ],
        },
      ],
    },
    {
      id: 'information-we-collect',
      navLabel: 'Information We Collect',
      icon: 'database',
      title: 'Information We Collect',
      intro: ['We collect information that you provide directly and information generated when you use the platform.'],
      inShort: 'Account details, operational records and basic device information — nothing more than the platform needs.',
      blocks: [
        {
          heading: 'Information You Provide',
          checklist: [
            'Name, mobile number, email address and role assignment.',
            'Bank and payout details required for settlements.',
            'Operational records such as procurement, inventory, orders and approvals.',
          ],
        },
        {
          heading: 'Information Collected Automatically',
          checklist: [
            'Login times, IP address, device and browser type.',
            'Audit trail entries for administrative actions.',
          ],
        },
      ],
    },
    {
      id: 'how-we-use-information',
      navLabel: 'How We Use Information',
      icon: 'settings',
      title: 'How We Use Information',
      intro: ['We use the information we collect to run, secure and improve the TOHFA platform.'],
      inShort: 'Your information is used to operate the platform, process payments and keep accounts secure.',
      blocks: [
        {
          heading: 'Purposes',
          checklist: [
            'Authenticating users and enforcing role-based access.',
            'Processing procurement, orders, settlements and farmer payouts.',
            'Sending operational notifications and security alerts.',
            'Maintaining audit logs and meeting legal obligations.',
          ],
        },
      ],
    },
    {
      id: 'data-sharing',
      navLabel: 'Data Sharing & Disclosure',
      icon: 'share',
      title: 'Data Sharing & Disclosure',
      intro: ['We do not sell your personal information. We share it only when necessary to operate the platform.'],
      inShort: 'Data is shared only with service providers we rely on, or where the law requires it.',
      blocks: [
        {
          heading: 'When We Share',
          checklist: [
            'With payment, messaging and hosting providers acting on our instructions.',
            'With government or regulatory bodies where required by law.',
            'Farm identity is never disclosed to customers through the customer-facing apps.',
          ],
        },
      ],
    },
    {
      id: 'data-security',
      navLabel: 'Data Security',
      icon: 'lock',
      title: 'Data Security',
      intro: ['We use administrative, technical and physical safeguards to protect your information.'],
      inShort: 'Access is restricted by role, activity is logged, and data is encrypted in transit.',
      blocks: [
        {
          heading: 'Safeguards',
          checklist: [
            'Encrypted connections (HTTPS) for all platform traffic.',
            'Role-based permissions enforced on the server.',
            'Append-only audit logs for administrative actions.',
          ],
        },
      ],
    },
    {
      id: 'your-rights',
      navLabel: 'Your Rights & Choices',
      icon: 'person',
      title: 'Your Rights & Choices',
      intro: ['You can review and manage the personal information associated with your account.'],
      inShort: 'You may access, correct or request deletion of your personal information.',
      blocks: [
        {
          heading: 'Your Rights',
          checklist: [
            'Access and update your profile information.',
            'Manage your notification preferences.',
            'Request correction or deletion of personal data, subject to legal retention requirements.',
          ],
        },
      ],
    },
    {
      id: 'data-retention',
      navLabel: 'Data Retention',
      icon: 'schedule',
      title: 'Data Retention',
      intro: ['We keep information only for as long as it is needed for the purposes described in this policy.'],
      inShort: 'Financial and audit records are retained as the law requires; other data is removed when no longer needed.',
      blocks: [
        {
          heading: 'Retention Periods',
          checklist: [
            'Account data is retained while the account is active.',
            'Financial, tax and audit records are retained for the statutory period.',
          ],
        },
      ],
    },
    {
      id: 'policy-changes',
      navLabel: 'Changes to This Policy',
      icon: 'sync',
      title: 'Changes to This Policy',
      intro: [
        'We may update this Privacy Policy from time to time. The "Last Updated" date shows when it was last revised, and significant changes will be communicated through the platform.',
      ],
      blocks: [],
    },
    {
      id: 'contact-us',
      navLabel: 'Contact Us',
      icon: 'mail',
      title: 'Contact Us',
      intro: [
        'For privacy-related questions or requests, contact the TOHFA administration team through Help & Support in Settings & Profile.',
      ],
      blocks: [],
    },
  ],
};

export const TERMS_AND_CONDITIONS: SectionedLegalDoc = {
  id: 'terms',
  title: 'Terms & Conditions',
  subtitle: 'Please read these terms and conditions carefully before using the TOHFA platform.',
  icon: 'article',
  lastUpdated: '20 Oct 2026',
  note: {
    before: 'These Terms work together with our ',
    link: { label: 'Privacy Policy', doc: 'privacy' },
    after: ' and other applicable policies.',
  },
  sections: [
    {
      id: 'acceptance',
      navLabel: '1. Acceptance of Terms',
      icon: 'description',
      title: '1. Acceptance of Terms',
      intro: [
        'By accessing or using the TOHFA Admin App (“the Platform”), you agree to be bound by these Terms and Conditions (“Terms”). If you do not agree to these Terms, please do not use the Platform.',
      ],
      inShort: 'Using TOHFA means you accept these terms and agree to follow them.',
      blocks: [
        {
          heading: 'Key Points',
          checklist: [
            `These Terms apply to all users, including ${ROLES_SENTENCE}.`,
            'By using the Platform, you confirm that you have the authority to act on behalf of your organization (where applicable).',
            'You agree to use the Platform only for lawful and authorized purposes related to TOHFA’s operations.',
          ],
        },
      ],
    },
    {
      id: 'user-accounts',
      navLabel: '2. User Accounts',
      icon: 'group',
      title: '2. User Accounts',
      intro: ['Accounts are issued to individuals and assigned a role by an authorized administrator.'],
      inShort: 'Keep your credentials private; you are responsible for activity on your account.',
      blocks: [
        {
          heading: 'Key Points',
          checklist: [
            'Do not share your login credentials or one-time passwords.',
            'Report suspected unauthorized access immediately.',
            'Administrators may suspend accounts that breach these Terms.',
          ],
        },
      ],
    },
    {
      id: 'use-of-platform',
      navLabel: '3. Use of the Platform',
      icon: 'layers',
      title: '3. Use of the Platform',
      intro: ['The Platform supports procurement, inventory, sales, finance and administration for TOHFA.'],
      inShort: 'Use the Platform only for the work your role permits.',
      blocks: [
        {
          heading: 'Key Points',
          checklist: [
            'Access is limited to the modules and data your role allows.',
            'Records you create must be accurate and complete.',
          ],
        },
      ],
    },
    {
      id: 'responsibilities',
      navLabel: '4. Responsibilities',
      icon: 'shield',
      title: '4. Responsibilities',
      intro: ['Every user shares responsibility for keeping the Platform accurate and secure.'],
      blocks: [
        {
          heading: 'Key Points',
          checklist: [
            'Verify approvals, payouts and stock adjustments before confirming them.',
            'Protect farmer and customer information you can access.',
          ],
        },
      ],
    },
    {
      id: 'prohibited',
      navLabel: '5. Prohibited Activities',
      icon: 'block',
      title: '5. Prohibited Activities',
      intro: ['The following activities are not permitted on the Platform.'],
      blocks: [
        {
          heading: 'Key Points',
          checklist: [
            'Attempting to access data or functions outside your role.',
            'Entering false records or manipulating prices, stock or payments.',
            'Interfering with the security or availability of the Platform.',
          ],
        },
      ],
    },
    {
      id: 'data-privacy',
      navLabel: '6. Data & Privacy',
      icon: 'database',
      title: '6. Data & Privacy',
      intro: ['Your use of personal information on the Platform is governed by the TOHFA Privacy Policy.'],
      blocks: [],
    },
    {
      id: 'changes',
      navLabel: '7. Changes to Terms',
      icon: 'sync',
      title: '7. Changes to Terms',
      intro: [
        'TOHFA may revise these Terms. Continued use of the Platform after an update means you accept the revised Terms.',
      ],
      blocks: [],
    },
    {
      id: 'liability',
      navLabel: '8. Limitation of Liability',
      icon: 'balance',
      title: '8. Limitation of Liability',
      intro: [
        'To the extent permitted by law, TOHFA is not liable for indirect or consequential losses arising from use of the Platform, including losses caused by inaccurate data entered by users.',
      ],
      blocks: [],
    },
    {
      id: 'governing-law',
      navLabel: '9. Governing Law',
      icon: 'gavel',
      title: '9. Governing Law',
      intro: [
        'These Terms are governed by the laws of India. Disputes are subject to the jurisdiction of the courts of the Nilgiris district, Tamil Nadu.',
      ],
      blocks: [],
    },
    {
      id: 'contact-us',
      navLabel: '10. Contact Us',
      icon: 'mail',
      title: '10. Contact Us',
      intro: ['Questions about these Terms can be raised through Help & Support in Settings & Profile.'],
      blocks: [],
    },
  ],
};

/**
 * SAMPLE DATA copied from the design. The libraries listed (React, Next.js, …) are not what
 * this Angular app ships; replace with the real dependency list (ideally generated from the
 * lockfile at build time) before release.
 */
export const OPEN_SOURCE_LICENSES: LicensesDoc = {
  id: 'licenses',
  title: 'Open Source Licenses',
  subtitle: 'Details of open-source libraries used in the TOHFA platform',
  icon: 'code',
  note: { before: 'All third-party libraries are used in accordance with their respective open-source licenses.' },
  rows: [
    { library: 'React', version: '18.2.0', license: 'MIT License', description: 'A JavaScript library for building user interfaces.' },
    { library: 'Next.js', version: '14.2.5', license: 'MIT License', description: 'React framework for production.' },
    { library: 'Tailwind CSS', version: '3.4.3', license: 'MIT License', description: 'Utility-first CSS framework.' },
    { library: 'Ant Design', version: '5.16.0', license: 'MIT License', description: 'A design system for React.' },
    { library: 'Axios', version: '1.6.7', license: 'MIT License', description: 'Promise based HTTP client.' },
    { library: 'Lodash', version: '4.17.21', license: 'MIT License', description: 'A modern JavaScript utility library.' },
    { library: 'Chart.js', version: '4.4.1', license: 'MIT License', description: 'Simple yet flexible charting library.' },
    { library: 'date-fns', version: '3.6.0', license: 'MIT License', description: 'Modern date utility library.' },
    { library: 'React Hook Form', version: '7.51.2', license: 'MIT License', description: 'Performant forms with React.' },
    { library: 'Yup', version: '1.4.0', license: 'MIT License', description: 'Schema validation library.' },
  ],
};
