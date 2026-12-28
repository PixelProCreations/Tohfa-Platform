/**
 * Which Audit Management view the URL asks for, where Back goes and who may open it. The web keeps the state of the
 * mobile AuditManagementFlow (origin/Dev) in the `/audits` query params, so a reload reopens the same view.
 *
 * The codes are docs/rbac.json's and only hide what the server would refuse (root CLAUDE.md 2.1).
 */
export const PERM = {
  /** Gates the whole module, as it gates the mobile menu row. */
  view: 'audit.view',
  schedule: 'audit.schedule',
  conduct: 'audit.conduct',
  report: 'audit.report.generate',
  redFlag: 'audit.red_flag.manage',
  tiers: 'audit.tier.configure_thresholds',
  /** GET /admin/farmers and /admin/farmers/{id}. */
  farmers: 'farmer.profile.view_all',
  farmerDocuments: 'farmer.document.view',
  certifications: 'certification.view',
} as const;

export type Can = (code: string) => boolean;

/** The `tab` values. No tab is the home. */
export const AUDIT_VIEWS = [
  'home',
  'schedule',
  'form',
  'detail',
  'timeline',
  'audit-history',
  'report',
  'inspection',
  'history',
  'records',
  'generate-report',
  'report-config',
  'report-history',
] as const;
export type AuditView = (typeof AUDIT_VIEWS)[number];

const ORIGINS = ['schedule', 'records', 'report-config'] as const;
/** Where the view was opened from, when Back depends on it. */
export type AuditOrigin = (typeof ORIGINS)[number];

export interface AuditTarget {
  view: AuditView;
  id?: string | undefined;
  from?: AuditOrigin | undefined;
}

/** An unknown or removed tab opens the home. */
export function parseAuditView(raw: string | null | undefined): AuditView {
  return AUDIT_VIEWS.find((v) => v === raw) ?? 'home';
}

export function parseAuditOrigin(raw: string | null | undefined): AuditOrigin | undefined {
  return ORIGINS.find((o) => o === raw);
}

export function auditQueryParams(target: AuditTarget): Record<string, string> {
  return {
    ...(target.view === 'home' ? {} : { tab: target.view }),
    ...(target.id ? { id: target.id } : {}),
    ...(target.from ? { from: target.from } : {}),
  };
}

/** The view Back opens; null leaves the module. The audit and its origin travel with the detail group of views. */
export function parentTarget({ view, id, from }: AuditTarget): AuditTarget | null {
  switch (view) {
    case 'home':
      return null;
    case 'detail':
      return { view: from === 'schedule' ? 'schedule' : 'home' };
    case 'inspection':
    case 'audit-history':
      return { view: 'detail', id, from };
    case 'timeline':
    case 'report':
      return { view: 'audit-history', id, from };
    case 'records':
      return { view: 'history' };
    case 'form':
      return from === 'records' ? { view: 'records', id } : { view: 'schedule' };
    case 'report-config':
      return { view: 'generate-report' };
    case 'report-history':
      return { view: from === 'report-config' ? 'report-config' : 'home' };
    default:
      return { view: 'home' };
  }
}

/** What a view needs besides audit.view. A view with one gated action stays open and gates the action. */
const ALSO_NEEDS: Partial<Record<AuditView, string>> = { form: PERM.schedule, 'generate-report': PERM.report };

export function canOpen(view: AuditView, can: Can): boolean {
  const extra = ALSO_NEEDS[view];
  return can(PERM.view) && (extra === undefined || can(extra));
}
