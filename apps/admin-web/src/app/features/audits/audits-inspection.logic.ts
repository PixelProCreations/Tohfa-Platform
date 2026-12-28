/** The Audit Inspection overview: its 12 sections, the progress and the two actions (mobile auditInspectionOverviewFormat). */
import { NO_VALUE } from './audits-dates.logic';
import { at } from './audits.strings';
import type { AuditStatus } from './audits.types';

type SectionId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

export interface InspectionSection {
  id: SectionId;
  /** What the line under the title says while the section is not done. */
  pending: 'requiredLeft' | 'notStarted' | 'rating';
}

export const AUDIT_SECTIONS: readonly InspectionSection[] = [
  { id: 1, pending: 'requiredLeft' },
  { id: 2, pending: 'requiredLeft' },
  { id: 3, pending: 'requiredLeft' },
  { id: 4, pending: 'requiredLeft' },
  { id: 5, pending: 'requiredLeft' },
  { id: 6, pending: 'requiredLeft' },
  { id: 7, pending: 'requiredLeft' },
  { id: 8, pending: 'notStarted' },
  { id: 9, pending: 'notStarted' },
  { id: 10, pending: 'requiredLeft' },
  { id: 11, pending: 'notStarted' },
  { id: 12, pending: 'rating' },
];

export function sectionTitle({ id }: InspectionSection): string {
  return at(`admin.audits.inspectionOverview.section.${id}`);
}

/** The API keeps no progress per section: a submitted audit is all done, any other shows none. */
export function completedSectionIds(status: AuditStatus | undefined): ReadonlySet<number> {
  return new Set(status === 'COMPLETED' ? AUDIT_SECTIONS.map((s) => s.id) : []);
}

/** The bar keeps a visible sliver at zero, as in the design. */
const MIN_BAR_PERCENT = 4;

export function overviewProgress(done: ReadonlySet<number>): { heading: string; subtext: string; percent: number } {
  const total = AUDIT_SECTIONS.length;
  return {
    heading: at('admin.audits.inspectionOverview.progress.heading', { done: done.size, total }),
    subtext: done.size === total ? at('admin.audits.inspectionOverview.progress.allDone') : at('admin.audits.inspectionOverview.progress.missing', { count: NO_VALUE }),
    percent: Math.max(MIN_BAR_PERCENT, Math.round((done.size / total) * 100)),
  };
}

export function sectionSubtitle({ pending }: InspectionSection, isDone: boolean): string {
  return isDone ? at('admin.audits.inspectionOverview.sub.done') : at(`admin.audits.inspectionOverview.sub.${pending}`, { count: NO_VALUE });
}

export interface OverviewActions {
  /** POST /complete: IN_PROGRESS only. */
  canSubmit: boolean;
  canSaveDraft: boolean;
  /** A draft exists only on a started audit, so Save Draft first starts a SCHEDULED one. */
  draftStartsAudit: boolean;
}

export function overviewActions({ status, canConduct, busy }: { status: AuditStatus | undefined; canConduct: boolean; busy: boolean }): OverviewActions {
  const live = canConduct && !busy;
  return {
    canSubmit: live && status === 'IN_PROGRESS',
    canSaveDraft: live && (status === 'SCHEDULED' || status === 'IN_PROGRESS'),
    draftStartsAudit: status === 'SCHEDULED',
  };
}
