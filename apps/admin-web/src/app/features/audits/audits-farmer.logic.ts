/** A farmer's completed audits, as the mobile FarmerAuditHistoryScreen shows them (auditScreensFormat). */
import { NO_VALUE, dayOnly } from './audits-dates.logic';
import { auditorOf, scoreText } from './audits-visit.logic';
import { at } from './audits.strings';
import type { AuditSummaryDto } from './audits.types';

export interface FarmerAuditRecord {
  id: string;
  title: string;
  meta: string;
  type: string;
  violations: string;
}

export function toHistoryRecord(a: AuditSummaryDto): FarmerAuditRecord {
  const count = a.majorViolationsCount;
  return {
    id: a.id,
    title: at('admin.audits.management.histScreen.title', { quarter: a.quarter, fiscalYear: a.fiscalYear, score: scoreText(a) }),
    meta: at('admin.audits.management.histScreen.meta', { date: dayOnly(a.completedAt ?? a.scheduledFor), auditor: auditorOf(a) }),
    type: at(`admin.audits.management.type.${a.auditType}`),
    violations: count === 1 ? at('admin.audits.management.histScreen.violationsOne') : at('admin.audits.management.histScreen.violations', { count }),
  };
}

/** Null with fewer than two scored audits: nothing to compare. */
export function trendText(audits: readonly AuditSummaryDto[]): string | null {
  const when = (a: AuditSummaryDto): number => Date.parse(a.completedAt ?? a.scheduledFor);
  const scored = audits.filter((a) => a.totalScore !== null).sort((x, y) => when(x) - when(y));
  const scores = scored.map((a) => a.totalScore ?? 0);
  const latest = scores.at(-1);
  const previous = scores.at(-2);
  if (latest === undefined || previous === undefined) return null;
  const max = scored.at(-1)?.maxScore ?? NO_VALUE;
  if (scores.every((s, i) => i === 0 || s > (scores[i - 1] ?? Infinity))) return at('admin.audits.management.histScreen.trendUp', { score: latest, max });
  const delta = latest - previous;
  return at('admin.audits.management.histScreen.trendChange', { score: latest, max, delta: delta > 0 ? `+${delta}` : delta });
}

/** The farmers module still answers from demo data (farmers.service.ts), whose ids the API would refuse as malformed. */
export function isServerFarmerId(id: string): boolean {
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
}
