/**
 * Add Farm Records → Assets tab ("Asset Records" card).
 *
 * UI ONLY. There is no admin (on-behalf) farm-asset write endpoint, so Save validates locally, shows a
 * "Saved (demo — not stored)" status, emits the draft through `saved` and clears the form. Option lists
 * are reused from the Farmer Records assets tab (../farmers/farmer-assets.mock.ts), which cites which are
 * spec values (category) and which are design-only (type, source). The "+ Add" buttons are inert: their
 * add-option dialogs have no design yet.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Output, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ASSET_CATEGORIES, ASSET_SOURCES, ASSET_TYPES, type AssetCategoryCode, type AssetSourceCode } from '../farmers/farmer-assets.mock';
import { FARM_RECORDS_FORM_STYLES } from './farm-records-add.styles';
import { FarmRecordsQuickAddDialogComponent } from './farm-records-quick-add-dialog.component';
import { FARM_RECORDS_STRINGS as S } from './farm-records.strings';

/** What `saved` emits. */
export interface FarmRecordsAssetDraft {
  readonly typeCode: string;
  readonly category: AssetCategoryCode;
  readonly source: AssetSourceCode;
}

type FieldKey = 'type' | 'category' | 'source';

let nextId = 0;

@Component({
  selector: 'tohfa-farm-records-asset-form',
  standalone: true,
  imports: [CommonModule, FormsModule, FarmRecordsQuickAddDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [FARM_RECORDS_FORM_STYLES],
  template: `
    <form class="tohfa-card card" novalidate [attr.aria-labelledby]="ids.title" (ngSubmit)="save()">
      <h2 class="card-head tinted" [id]="ids.title">
        <span class="material-symbols-outlined icon" aria-hidden="true">agriculture</span>{{ S.ASSET_CARD }}
      </h2>

      <div class="card-body single">
        <div class="field" *ngFor="let f of fields">
          <label class="field-label" [for]="f.id">{{ f.label }} <span class="req" aria-hidden="true">*</span></label>
          <div class="row">
            <div class="control">
              <select
                class="tohfa-input"
                [name]="f.key"
                [id]="f.id"
                required
                aria-required="true"
                [class.placeholder]="!value(f.key)"
                [class.invalid]="err(f.key)"
                [attr.aria-invalid]="err(f.key) ? 'true' : null"
                [attr.aria-describedby]="err(f.key) ? f.id + '-err' : null"
                [ngModel]="value(f.key)"
                (ngModelChange)="setValue(f.key, $event)"
              >
                <option value="" disabled>{{ f.placeholder }}</option>
                <option *ngFor="let o of optionsFor(f)" [value]="o.code">{{ o.label }}</option>
              </select>
              <span class="material-symbols-outlined trail" aria-hidden="true">expand_more</span>
            </div>
            <button type="button" class="tohfa-btn tohfa-btn-outline-amber add-btn" (click)="openQuickAdd(f.key, f.label)">
              <span class="material-symbols-outlined icon" aria-hidden="true">add</span>{{ S.BTN_ADD }}
            </button>
          </div>
          <p class="field-error" *ngIf="err(f.key) as e" [id]="f.id + '-err'">{{ e }}</p>
        </div>
      </div>
    </form>

    <div class="foot split">
      <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="onCancel()">{{ S.BTN_BACK }}</button>
      <p class="form-error" *ngIf="submitted() && hasErrors()" role="alert">{{ S.ERR_FORM }}</p>
      <p class="status" *ngIf="savedMessage()" role="status">{{ savedMessage() }}</p>
      <button type="button" class="tohfa-btn tohfa-btn-primary-l" (click)="save()">{{ S.BTN_SAVE_ASSET }}</button>
    </div>

    <tohfa-farm-records-quick-add-dialog
      *ngIf="quickAddTarget() as target"
      [title]="'Add ' + target.label"
      [label]="target.label"
      [placeholder]="'Enter ' + target.label.toLowerCase()"
      (confirmed)="confirmQuickAdd($event)"
      (cancelled)="quickAddTarget.set(null)"
    />
  `,
})
export class FarmRecordsAssetFormComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Back was confirmed (or the form was clean); the host leaves the screen. */
  @Output() readonly cancel = new EventEmitter<void>();
  @Output() readonly saved = new EventEmitter<FarmRecordsAssetDraft>();

  readonly S = S;

  private readonly uid = nextId++;
  readonly ids = { title: `fra-title-${this.uid}` };

  readonly fields: readonly {
    key: FieldKey;
    id: string;
    label: string;
    placeholder: string;
    options: readonly { code: string; label: string }[];
  }[] = [
    { key: 'type', id: `fra-type-${this.uid}`, label: S.ASSET_TYPE, placeholder: S.ASSET_TYPE_PLACEHOLDER, options: ASSET_TYPES },
    { key: 'category', id: `fra-category-${this.uid}`, label: S.ASSET_CATEGORY, placeholder: S.ASSET_CATEGORY_PLACEHOLDER, options: ASSET_CATEGORIES },
    { key: 'source', id: `fra-source-${this.uid}`, label: S.ASSET_SOURCE, placeholder: S.ASSET_SOURCE_PLACEHOLDER, options: ASSET_SOURCES },
  ];

  private readonly values = signal<Record<FieldKey, string>>({ type: '', category: '', source: '' });
  private readonly customOptions = signal<Partial<Record<FieldKey, readonly { code: string; label: string }[]>>>({});
  readonly quickAddTarget = signal<{ key: FieldKey; label: string } | null>(null);
  private nextCustomId = 0;
  readonly submitted = signal(false);
  readonly savedMessage = signal('');

  optionsFor(f: { key: FieldKey; options: readonly { code: string; label: string }[] }): readonly { code: string; label: string }[] {
    const custom = this.customOptions()[f.key] ?? [];
    return custom.length > 0 ? [...f.options, ...custom] : f.options;
  }

  openQuickAdd(key: FieldKey, label: string): void {
    this.quickAddTarget.set({ key, label });
  }

  confirmQuickAdd(rawValue: string): void {
    const target = this.quickAddTarget();
    this.quickAddTarget.set(null);
    if (!target) return;

    const field = this.fields.find((f) => f.key === target.key);
    if (!field) return;
    const existing = this.optionsFor(field).find((o) => o.label.toLowerCase() === rawValue.toLowerCase());
    if (existing) {
      this.setValue(target.key, existing.code);
      return;
    }
    const code = `ASSET_CUSTOM_${this.nextCustomId++}`;
    this.customOptions.update((all) => ({
      ...all,
      [target.key]: [...(all[target.key] ?? []), { code, label: rawValue }],
    }));
    this.setValue(target.key, code);
  }

  private readonly fieldErrors = computed<Partial<Record<FieldKey, string>>>(() => {
    const v = this.values();
    const errors: Partial<Record<FieldKey, string>> = {};
    for (const key of ['type', 'category', 'source'] as const) if (!v[key]) errors[key] = S.ERR_REQUIRED;
    return errors;
  });

  readonly hasErrors = computed(() => Object.keys(this.fieldErrors()).length > 0);

  value(key: FieldKey): string {
    return this.values()[key];
  }

  setValue(key: FieldKey, value: string | null): void {
    this.values.update((v) => ({ ...v, [key]: value ?? '' }));
  }

  err(key: FieldKey): string | null {
    return this.submitted() ? (this.fieldErrors()[key] ?? null) : null;
  }

  isDirty(): boolean {
    return Object.values(this.values()).some((v) => v !== '');
  }

  onCancel(): void {
    if (this.isDirty() && !window.confirm(S.LEAVE_CONFIRM)) return;
    this.cancel.emit();
  }

  save(): void {
    this.savedMessage.set('');
    this.submitted.set(true);
    if (this.hasErrors()) {
      setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    const v = this.values();
    this.saved.emit({
      typeCode: v.type,
      category: v.category as AssetCategoryCode,
      source: v.source as AssetSourceCode,
    });
    this.submitted.set(false);
    this.values.set({ type: '', category: '', source: '' });
    this.savedMessage.set(S.SAVED_DEMO);
  }
}
