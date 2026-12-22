/**
 * UI-only, in-memory record of audits whose inspection was submitted in this session (step 12).
 * Nothing persists: a reload forgets it. Replace with the audit record's section progress when the
 * overview is integrated with the API.
 */
import { Injectable, signal } from '@angular/core';

export interface UpcomingScheduleOverride {
  readonly organization: string;
  readonly auditDate: string;
  readonly expiryDate: string;
  readonly nextDate: string;
  readonly remarks: string;
}

@Injectable({ providedIn: 'root' })
export class AuditCompletionService {
  private readonly ids = signal<ReadonlySet<string>>(new Set());
  private readonly upcomingSchedules = signal<Readonly<Record<string, UpcomingScheduleOverride>>>({});

  isCompleted(auditId: string): boolean {
    return this.ids().has(auditId);
  }

  markCompleted(auditId: string): void {
    this.ids.update((s) => new Set(s).add(auditId));
  }

  getUpcomingSchedule(auditId: string): UpcomingScheduleOverride | null {
    return this.upcomingSchedules()[auditId] ?? null;
  }

  setUpcomingSchedule(auditId: string, schedule: UpcomingScheduleOverride): void {
    this.upcomingSchedules.update((curr) => ({ ...curr, [auditId]: schedule }));
  }
}
