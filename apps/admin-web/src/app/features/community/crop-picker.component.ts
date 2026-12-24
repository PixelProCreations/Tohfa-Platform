/**
 * "Related crops" picker (mobile CropPicker.tsx + useCropPicker.ts, origin/Dev, BR-59r).
 *
 * Contract (fixed for parallel work): inputs `tagged` (crops the item already carries) and
 * `selectedIds` (the current selection, owned by the form); output `selectedIdsChange`, emitted only
 * when the admin taps a chip, which is possible only in `ready`. A form therefore treats "this output
 * fired" as mobile's `touched` (cropIdsForUpdate).
 *
 * Two permissions meet here: the content is written under learning.admin.manage, but the crop list
 * is GET /admin/crop-master under admin.crop_taxonomy.manage. Without that permission the list is
 * not even requested and the picker says so (denied); the server still has the last word.
 *
 * Five states, never one blank row (cropPickerState): ready = the list as chips; loading / error
 * (with Retry) / empty / denied = a note, with the item's own tags shown selected and inert, or one
 * disabled dash chip when it has none.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, Output, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RbacService } from '../../core/rbac.service';
import { canBrowseCrops, cropChipLabel, cropPickerState, dash, mergeCropOptions } from './community.logic';
import { cropChipsShown, cropMasterRefs, cropNoteKey, cropShowsNoneChip, toggleCropId } from './community-forms.logic';
import { ft } from './community-forms.strings';
import { CommunityService } from './community.service';
import type { LearningCropRef } from './community.types';

@Component({
  selector: 'tohfa-ck-crop-picker',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  template: `
    <div class="chips" role="group" [attr.aria-label]="t('forms.relatedCrops')">
      <button
        *ngFor="let crop of shown(); trackBy: byId"
        type="button"
        class="chip"
        [class.selected]="isSelected(crop.id)"
        [disabled]="!interactive()"
        [attr.aria-pressed]="isSelected(crop.id)"
        (click)="toggle(crop.id)"
      >
        {{ label(crop) }}
      </button>
      <button *ngIf="showNone()" type="button" class="chip" disabled>{{ noValue }}</button>
      <button *ngIf="state() === 'error'" type="button" class="chip" (click)="load()">{{ t('async.retry') }}</button>
    </div>
    <p *ngIf="note() as key" class="hint" aria-live="polite">{{ t(key) }}</p>
  `,
})
export class CropPickerComponent implements OnInit {
  @Input() set tagged(value: readonly LearningCropRef[]) {
    this.taggedSig.set([...value]);
  }
  @Input() set selectedIds(value: readonly string[]) {
    this.selectedSig.set([...value]);
  }
  @Output() readonly selectedIdsChange = new EventEmitter<string[]>();

  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly t = ft;
  readonly noValue = dash();

  private readonly taggedSig = signal<LearningCropRef[]>([]);
  private readonly selectedSig = signal<string[]>([]);
  private readonly listed = signal<LearningCropRef[]>([]);
  private readonly pending = signal(false);
  private readonly error = signal<unknown>(null);
  private readonly canBrowse = signal(false);

  readonly options = computed(() => mergeCropOptions(this.listed(), this.taggedSig()));
  readonly state = computed(() =>
    cropPickerState({ canBrowse: this.canBrowse(), isPending: this.pending(), error: this.error(), optionCount: this.options().length }),
  );
  readonly interactive = computed(() => this.state() === 'ready');
  readonly shown = computed(() => cropChipsShown(this.state(), this.options(), this.taggedSig()));
  readonly showNone = computed(() => cropShowsNoneChip(this.state(), this.shown().length));
  readonly note = computed(() => cropNoteKey(this.state()));

  ngOnInit(): void {
    this.canBrowse.set(canBrowseCrops((code) => this.rbac.can(code)));
    this.load();
  }

  /** GET /admin/crop-master, only with admin.crop_taxonomy.manage (fails closed). */
  load(): void {
    if (!this.canBrowse()) return;
    this.pending.set(true);
    this.error.set(null);
    this.api
      .cropMaster()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.listed.set(cropMasterRefs(res.items));
          this.pending.set(false);
        },
        error: (err: unknown) => {
          this.error.set(err ?? new Error('crop-master'));
          this.pending.set(false);
        },
      });
  }

  isSelected(id: string): boolean {
    return this.selectedSig().includes(id);
  }

  toggle(id: string): void {
    if (!this.interactive()) return;
    const next = toggleCropId(this.selectedSig(), id);
    this.selectedSig.set(next);
    this.selectedIdsChange.emit(next);
  }

  label(crop: LearningCropRef): string {
    return cropChipLabel(crop);
  }

  byId(_: number, crop: LearningCropRef): string {
    return crop.id;
  }
}
