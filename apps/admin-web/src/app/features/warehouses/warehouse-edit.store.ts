/**
 * State behind the four Edit Warehouse tabs. Provided by WarehouseEditComponent (the shell), so the
 * tab components routed inside its outlet share one instance and switching tabs keeps every edit;
 * leaving the shell drops it.
 *
 * `baseline` is what was loaded (or last saved); `draft` is what the user sees. Data comes from
 * WarehouseEditApi, which is currently backed by warehouse-edit.mock.ts: Save validates every tab
 * and hands the whole draft to `saveDraft`, and the saved draft becomes the new baseline.
 */
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiError } from '../../core/auth.interceptor';
import { RbacService } from '../../core/rbac.service';
import { LIMITS, WIZARD_STEPS, validateImageFile, type ErrorKey, type WizardStep } from './warehouse-draft';
import {
  cloneEditDraft,
  draftFromWarehouse,
  editErrors,
  firstBlockingStep,
  isEditDirty,
  type FieldRef,
  type WarehouseDetail,
  type WarehouseEditDraft,
} from './warehouse-edit-draft';
import { WarehouseEditApi, type WarehouseEditData } from './warehouse-edit.api';
import { WAREHOUSE_EDIT_STRINGS as S } from './warehouse-edit.strings';
import type { WarehouseCapacityItem } from './warehouses.service';

export type LoadState = 'loading' | 'ready' | 'not_found' | 'error';

export interface Notice {
  kind: 'success' | 'danger';
  text: string;
}

export type SaveOutcome = { kind: 'invalid'; step: WizardStep } | { kind: 'saved' } | { kind: 'failed' };

/** API body field → the edit field its 422 message is shown under (once the API is reconnected). */
const FIELD_FROM_API: Readonly<Record<string, FieldRef>> = {
  contactPhone: 'contact.mobile',
  operatingHours: 'operations.openingTime',
  capacityKg: 'storage.capacity',
};

@Injectable()
export class WarehouseEditStore {
  private readonly api = inject(WarehouseEditApi);
  private readonly rbac = inject(RbacService);

  readonly id = signal('');
  readonly state = signal<LoadState>('loading');
  readonly warehouse = signal<WarehouseDetail | null>(null);
  readonly capacity = signal<WarehouseCapacityItem | null>(null);
  /** Null when the caller may not read storage locations (`inventory.batch.view`). */
  readonly activeLocations = signal<number | null>(null);
  readonly displayId = signal('');
  readonly saving = signal(false);
  readonly notice = signal<Notice | null>(null);
  /** 422 messages from the server, keyed `step.field`. */
  readonly serverErrors = signal<Partial<Record<FieldRef, string>>>({});
  readonly imagePreview = signal<string | null>(null);
  /** Tabs whose errors are shown (all four after a Save press). */
  readonly attempted = signal<ReadonlySet<WizardStep>>(new Set());
  /** Bumped on every edit so OnPush computeds that read the plain draft objects re-evaluate. */
  readonly revision = signal(0);

  /** Capacity has its own permission (BR-66); without it the field is read-only. */
  readonly canSetCapacity = this.rbac.canMutate('warehouse.capacity.set');
  /** The Storage Locations tile reads storage locations, gated by `inventory.batch.view`. */
  private readonly canCountLocations = this.rbac.can('inventory.batch.view');

  baseline: WarehouseEditDraft = draftFromWarehouse(EMPTY_WAREHOUSE).draft;
  /** Plain object so templates can bind with ngModel; call `touch()` after every edit. */
  draft: WarehouseEditDraft = cloneEditDraft(this.baseline);

  readonly errors = computed<Record<WizardStep, Record<string, ErrorKey>>>(() => {
    this.revision();
    const shown = this.attempted();
    const out = {} as Record<WizardStep, Record<string, ErrorKey>>;
    for (const step of WIZARD_STEPS) out[step] = shown.has(step) ? editErrors(step, this.draft, this.baseline) : {};
    return out;
  });

  readonly dirty = computed(() => {
    this.revision();
    return isEditDirty(this.baseline, this.draft);
  });

  touch(): void {
    this.revision.update((n) => n + 1);
  }

  async load(id: string): Promise<void> {
    this.id.set(id);
    this.state.set('loading');
    this.notice.set(null);
    try {
      this.apply(await firstValueFrom(this.api.load(id)));
      this.attempted.set(new Set());
      this.serverErrors.set({});
      this.state.set('ready');
      this.touch();
    } catch (err: unknown) {
      this.state.set(statusOf(err) === 404 ? 'not_found' : 'error');
    }
  }

  /** Returns the file error key, or null when the image was accepted into the draft. */
  setImage(file: File | null): 'image_type' | 'image_size' | null {
    if (file !== null) {
      const error = validateImageFile(file, LIMITS.imageMaxBytes);
      if (error !== null) return error;
    }
    const previous = this.imagePreview();
    if (previous !== null) URL.revokeObjectURL(previous);
    this.draft.details.image = file;
    this.imagePreview.set(file === null ? null : URL.createObjectURL(file));
    this.touch();
    return null;
  }

  /** Validates every tab, then saves the whole draft; it becomes the new baseline. */
  async save(): Promise<SaveOutcome> {
    this.notice.set(null);
    this.serverErrors.set({});
    this.attempted.set(new Set(WIZARD_STEPS));
    this.touch();

    const blocking = firstBlockingStep(this.draft, this.baseline);
    if (blocking !== null) {
      this.notice.set({ kind: 'danger', text: S.FIX_ERRORS });
      return { kind: 'invalid', step: blocking };
    }

    this.saving.set(true);
    try {
      const saved = await firstValueFrom(this.api.saveDraft(this.id(), this.draft));
      const image = this.draft.details.image;
      this.apply(saved);
      // The image stays a local File (no upload exists); keep the user's choice on both sides.
      this.baseline.details.image = image;
      this.draft.details.image = image;
    } catch (err: unknown) {
      this.saving.set(false);
      this.applyServerError(err);
      this.touch();
      return { kind: 'failed' };
    }
    this.saving.set(false);
    this.notice.set({ kind: 'success', text: S.SAVED });
    this.touch();
    return { kind: 'saved' };
  }

  /** Releases the image preview URL; called when the shell is destroyed. */
  dispose(): void {
    const previous = this.imagePreview();
    if (previous !== null) URL.revokeObjectURL(previous);
  }

  private apply(data: WarehouseEditData): void {
    this.warehouse.set(data.warehouse);
    this.capacity.set(data.capacity);
    this.activeLocations.set(this.canCountLocations ? data.activeLocations : null);
    this.displayId.set(data.displayId);
    this.baseline = data.draft;
    this.draft = cloneEditDraft(data.draft);
  }

  /** problem+json → field messages (422 `errors` keyed `body.<field>`) or one notice. */
  private applyServerError(err: unknown): void {
    const problem = err instanceof ApiError ? err.problem : null;
    const status = statusOf(err);
    if (status === 403) {
      this.notice.set({ kind: 'danger', text: S.SAVE_FORBIDDEN });
      return;
    }
    if (status === 404) {
      this.notice.set({ kind: 'danger', text: S.SAVE_NOT_FOUND });
      return;
    }
    if (status === 422 && problem?.errors) {
      const fieldErrors: Partial<Record<FieldRef, string>> = {};
      for (const [path, messages] of Object.entries(problem.errors)) {
        const ref = FIELD_FROM_API[path.replace(/^body\./, '')];
        if (ref !== undefined && messages[0]) fieldErrors[ref] = messages[0];
      }
      this.serverErrors.set(fieldErrors);
      this.notice.set({ kind: 'danger', text: Object.keys(fieldErrors).length > 0 ? S.SAVE_INVALID : (problem.detail ?? S.SAVE_ERROR) });
      return;
    }
    this.notice.set({ kind: 'danger', text: problem?.detail ?? S.SAVE_ERROR });
  }
}

/** Placeholder until the first load resolves; never shown (the tabs render only when ready). */
const EMPTY_WAREHOUSE: WarehouseDetail = {
  id: '',
  code: '',
  name: '',
  type: 'MAIN',
  isActive: true,
  createdAt: '',
  staffCount: 0,
};

function statusOf(err: unknown): number | undefined {
  if (err instanceof ApiError) return err.problem.status;
  return (err as { status?: number } | null)?.status;
}
