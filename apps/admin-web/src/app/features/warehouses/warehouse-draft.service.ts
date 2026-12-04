/**
 * The one store behind the Add Warehouse wizard: every step reads and writes the same typed
 * `WarehouseDraft`, so moving between steps (or away and back, within this session) keeps it.
 *
 * Nothing is persisted or sent: there is no create-warehouse endpoint (BR-23 / BR-23b). The image
 * stays a local `File`; its preview is an object URL revoked on replace and on reset.
 */
import { Injectable, computed, signal } from '@angular/core';
import {
  WIZARD_STEPS,
  emptyDraft,
  validateStep,
  type ErrorKey,
  type WarehouseDraft,
  type WizardStep,
} from './warehouse-draft';

@Injectable({ providedIn: 'root' })
export class WarehouseDraftService {
  /** Plain object so templates can bind with ngModel; `touch()` after every edit. */
  draft: WarehouseDraft = emptyDraft();

  /** Bumped on every edit so OnPush computeds that read `draft` re-evaluate. */
  readonly revision = signal(0);
  /** Steps whose Next / Save was pressed: only those show their errors. */
  readonly attempted = signal<ReadonlySet<WizardStep>>(new Set());
  readonly imagePreview = signal<string | null>(null);

  private holidaySeq = 0;

  readonly errors = computed<Record<WizardStep, Record<string, ErrorKey>>>(() => {
    this.revision();
    const shown = this.attempted();
    const out = {} as Record<WizardStep, Record<string, ErrorKey>>;
    for (const step of WIZARD_STEPS) out[step] = shown.has(step) ? validateStep(step, this.draft) : {};
    return out;
  });

  touch(): void {
    this.revision.update((n) => n + 1);
  }

  markAttempted(step: WizardStep): void {
    this.attempted.update((set) => new Set([...set, step]));
  }

  nextHolidayId(): number {
    this.holidaySeq += 1;
    return this.holidaySeq;
  }

  setImage(file: File | null): void {
    const previous = this.imagePreview();
    if (previous !== null) URL.revokeObjectURL(previous);
    this.draft.details.image = file;
    this.imagePreview.set(file === null ? null : URL.createObjectURL(file));
    this.touch();
  }

  /** True when anything differs from the design's pre-filled defaults. */
  isDirty(): boolean {
    const strip = (d: WarehouseDraft): string => JSON.stringify({ ...d, details: { ...d.details, image: null } });
    return this.draft.details.image !== null || strip(this.draft) !== strip(emptyDraft());
  }

  reset(): void {
    this.setImage(null);
    this.draft = emptyDraft();
    this.attempted.set(new Set());
    this.holidaySeq = 0;
    this.touch();
  }
}
