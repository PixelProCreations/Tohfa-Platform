/**
 * `view=record_form`: the farm record form (mobile AdminAddFarmRecordScreen as Farm Data opens it). Only the Diary tab
 * saves, for real. Plant, Crops, Livestock and Assets are design only on mobile: every field works, nothing is kept,
 * and Save is disabled with the reason. Assets is a page of its own (no tab strip), and so is a Diary edit.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { ProduceDialogs } from './produce-dialogs';
import { ProduceDiaryFormComponent } from './produce-diary-form.component';
import {
  CROP_IMAGE_HINT,
  CROP_IMAGE_TITLE,
  DEFAULT_FIELD_OPTIONS,
  LIVESTOCK_STEPS,
  RECORD_DEFAULTS,
  RECORD_HEADING,
  RECORD_SECTIONS,
  RECORD_TABS,
  stageDaysTotal,
  type RecordSection,
} from './produce-farm-record.logic';
import { ProduceGateComponent, ProduceHeaderComponent } from './produce-parts.component';
import { ProduceSelectAddComponent, plainOptions, type SelectOption } from './produce-select-add.component';
import { parseRecordTab, type RecordTab } from './produce-views.logic';
import { produceErrorText } from './produce.logic';
import { ProduceNav } from './produce.nav';
import { inputValue } from './produce.resource';
import { ProduceStore } from './produce.store';
import { pt, type ProduceStringKey } from './produce.strings';
import type { DiaryCategoryWithSubsDto } from './produce.types';

const SAVE_LABEL: Readonly<Record<Exclude<RecordTab, 'Diary'>, ProduceStringKey>> = {
  Plant: 'pc.form.savePlant',
  Crops: 'pc.form.saveCrop',
  Livestock: 'pc.form.saveLivestock',
  Assets: 'pc.form.saveAssets',
};

@Component({
  selector: 'tohfa-produce-record-form',
  standalone: true,
  imports: [ProduceHeaderComponent, ProduceGateComponent, ProduceDiaryFormComponent, ProduceSelectAddComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  templateUrl: './produce-record-form.component.html',
  styles: [
    '.rf-steps { display: grid; grid-template-columns: repeat(5, 1fr); gap: var(--space-6); margin-bottom: var(--space-16); }',
    '.rf-steps > span { height: 6px; border-radius: var(--r-pill); background: var(--tohfa-divider); }',
    '.rf-steps > .done { background: var(--tohfa-amber); }',
  ],
})
export class ProduceRecordFormComponent {
  private readonly dialogs = inject(ProduceDialogs);
  readonly nav = inject(ProduceNav);
  readonly store = inject(ProduceStore);
  private readonly diaryForm = viewChild(ProduceDiaryFormComponent);

  readonly t = pt;
  readonly tabs = RECORD_TABS;
  readonly steps = LIVESTOCK_STEPS;
  readonly imageTitle = CROP_IMAGE_TITLE;
  readonly imageHint = CROP_IMAGE_HINT;

  readonly tab = computed(() => parseRecordTab(this.nav.tab()));
  readonly isEdit = computed(() => this.tab() === 'Diary' && this.nav.id() !== undefined);
  readonly title = computed(() => pt(this.isEdit() ? 'pc.form.edit' : this.tab() === 'Assets' ? 'pc.form.assets' : 'pc.form.add'));
  readonly heading = computed(() => {
    const tab = this.tab();
    return tab === 'Diary' || tab === 'Assets' ? null : RECORD_HEADING[tab];
  });
  readonly saveLabel = computed(() => {
    const tab = this.tab();
    return tab === 'Diary' ? '' : pt(SAVE_LABEL[tab]);
  });

  /** Livestock is a five-step form; the others show all their sections. */
  readonly step = signal(1);
  readonly lastStep = computed(() => this.tab() !== 'Livestock' || this.step() === LIVESTOCK_STEPS.length);
  readonly sections = computed<readonly RecordSection[]>(() => {
    const tab = this.tab();
    if (tab === 'Diary') return [];
    if (tab === 'Livestock') return LIVESTOCK_STEPS.slice(this.step() - 1, this.step());
    return RECORD_SECTIONS[tab];
  });

  readonly values = signal<Readonly<Record<string, string>>>(RECORD_DEFAULTS);
  /** "+ Add" values per field: they join the options, and are the chips of a tag field. */
  private readonly added = signal<Readonly<Record<string, readonly string[]>>>({});
  readonly tags = signal<Readonly<Record<string, readonly string[]>>>({});
  readonly total = computed(() => stageDaysTotal(this.values()));

  /** The category as it was when the edit opened. */
  readonly category = signal<DiaryCategoryWithSubsDto | null>(null);
  readonly loadError = computed(() => (this.store.diary.error() ? produceErrorText(this.store.diary.error()) : null));

  constructor() {
    // A list still refetching after a save is stale: wait for it before taking the snapshot.
    if (this.isEdit()) this.store.loadDiary();
    effect(
      () => {
        const found = this.store.diary.data()?.categories?.find((c) => c.key === this.nav.id());
        if (found !== undefined && !this.store.diary.loading() && untracked(this.category) === null) this.category.set(found);
      },
      { allowSignalWrites: true },
    );
  }

  openTab(tab: RecordTab): void {
    if (tab === 'Livestock') this.step.set(1);
    this.nav.go({ view: 'record_form', tab }, true);
  }

  optionsOf(key: string): SelectOption[] {
    return plainOptions([...new Set([...(DEFAULT_FIELD_OPTIONS[key] ?? []), ...(this.added()[key] ?? [])])]);
  }

  tagsOf(key: string): SelectOption[] {
    return plainOptions(this.tags()[key] ?? []);
  }

  set(key: string, value: string): void {
    this.values.update((v) => ({ ...v, [key]: value }));
  }

  setFrom(key: string, event: Event): void {
    this.set(key, inputValue(event));
  }

  addOption(key: string, value: string, isTagField: boolean): void {
    const append = (map: Readonly<Record<string, readonly string[]>>) => ({ ...map, [key]: [...new Set([...(map[key] ?? []), value])] });
    this.added.update(append);
    if (isTagField) this.tags.update(append);
    this.set(key, value);
  }

  removeTag(key: string, value: string): void {
    this.tags.update((t) => ({ ...t, [key]: (t[key] ?? []).filter((v) => v !== value) }));
  }

  /** Leaving a Diary edit with unsaved changes asks first. */
  leave(): void {
    if (!this.diaryForm()?.isDirty()) {
      this.nav.back();
      return;
    }
    this.dialogs.confirm({
      title: pt('produce.diaryForm.discardTitle'),
      message: pt('produce.diaryForm.discardBody'),
      confirmLabel: pt('produce.diaryForm.discardConfirm'),
      cancelLabel: pt('produce.diaryForm.keepEditing'),
      destructive: true,
      onConfirm: () => this.nav.back(),
    });
  }
}
