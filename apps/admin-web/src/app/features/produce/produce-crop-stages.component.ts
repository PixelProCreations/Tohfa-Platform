/** The editable growth stages of a crop (BR-264): rename, set days, reorder, remove, add, and the running total. */
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { STAGE_LIMITS, addStage, moveStage, removeStage, renameStage, setStageDays, stageTotal, type StageRow } from './produce-crop-form.logic';
import { inputValue } from './produce.resource';
import { pt } from './produce.strings';

/** Longest day count is 3650, so four digits. */
const DAY_DIGITS = 4;

@Component({
  selector: 'tohfa-produce-crop-stages',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <ol class="st-list">
      @for (stage of rows(); track stage.id; let i = $index; let first = $first; let last = $last) {
        <li class="st-row">
          <span class="label st-no">{{ t('produce.addCrop.stages.rowLabel', { n: i + 1 }) }}</span>
          <input class="input" [maxLength]="nameMax" [placeholder]="t('produce.addCrop.stages.namePlaceholder')" [attr.aria-label]="t('produce.addCrop.stages.nameA11y', { n: i + 1 })"
            [disabled]="disabled()" [value]="stage.name" (input)="rename(stage.id, $event)" />
          <input #days class="input st-days" inputmode="numeric" [maxLength]="dayDigits" [placeholder]="t('produce.addCrop.stages.daysPlaceholder')" [attr.aria-label]="t('produce.addCrop.stages.daysA11y', { n: i + 1 })"
            [disabled]="disabled()" [value]="stage.days" (input)="setDays(stage.id, days)" />
          <button type="button" class="btn pc-icon-btn" [disabled]="disabled() || first" [attr.aria-label]="t('produce.addCrop.stages.moveUp', { n: i + 1 })" (click)="changed.emit(move(rows(), stage.id, -1))">
            <span class="material-symbols-outlined" aria-hidden="true">arrow_upward</span>
          </button>
          <button type="button" class="btn pc-icon-btn" [disabled]="disabled() || last" [attr.aria-label]="t('produce.addCrop.stages.moveDown', { n: i + 1 })" (click)="changed.emit(move(rows(), stage.id, 1))">
            <span class="material-symbols-outlined" aria-hidden="true">arrow_downward</span>
          </button>
          <button type="button" class="btn btn-danger pc-icon-btn" [disabled]="disabled()" [attr.aria-label]="t('produce.addCrop.stages.remove', { n: i + 1 })" (click)="changed.emit(remove(rows(), stage.id))">
            <span class="material-symbols-outlined" aria-hidden="true">delete</span>
          </button>
        </li>
      }
    </ol>
    @if (rows().length < maxStages) {
      <button type="button" class="btn pc-lead" [disabled]="disabled()" (click)="changed.emit(add(rows()))">{{ t('produce.addCrop.stages.add') }}</button>
    } @else {
      <p class="hint pc-lead">{{ t('produce.addCrop.stages.tooMany', { max: maxStages }) }}</p>
    }
    <div class="pc-total" aria-live="polite">{{ t('produce.addCrop.total', { days: total() }) }}</div>
  `,
  styles: [
    '.st-list { list-style: none; margin: 0 0 var(--space-12); padding: 0; display: grid; gap: var(--space-8); }',
    '.st-row { display: grid; grid-template-columns: 72px minmax(0, 1fr) 110px auto auto auto; gap: var(--space-8); align-items: center; }',
    '@media (max-width: 720px) { .st-row { grid-template-columns: minmax(0, 1fr) 90px; } .st-no { grid-column: 1 / -1; } }',
  ],
})
export class ProduceCropStagesComponent {
  readonly rows = input.required<readonly StageRow[]>();
  readonly disabled = input(false);
  readonly changed = output<StageRow[]>();

  readonly t = pt;
  readonly add = addStage;
  readonly move = moveStage;
  readonly remove = removeStage;
  readonly maxStages = STAGE_LIMITS.maxStages;
  readonly nameMax = STAGE_LIMITS.nameMax;
  readonly dayDigits = DAY_DIGITS;
  readonly total = computed(() => stageTotal(this.rows()));

  rename(id: string, event: Event): void {
    this.changed.emit(renameStage(this.rows(), id, inputValue(event)));
  }

  setDays(id: string, box: HTMLInputElement): void {
    const rows = setStageDays(this.rows(), id, box.value);
    // A refused character leaves the value as it was, so the binding would not redraw it.
    box.value = rows.find((r) => r.id === id)?.days ?? '';
    this.changed.emit(rows);
  }
}
