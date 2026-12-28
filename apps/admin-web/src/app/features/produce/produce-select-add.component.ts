/**
 * The dropdown both farm data forms use: a select, an optional "+ Add" that asks for a value of the admin's own, and
 * (for a multi-value field) the chosen values as removable chips. It holds no form state: the form decides what a
 * pick, an added text or a removal means.
 */
import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { ProduceModalComponent } from './produce-modal.component';
import { inputValue } from './produce.resource';
import { pt } from './produce.strings';

export interface SelectOption {
  value: string;
  label: string;
}

export function plainOptions(values: readonly string[]): SelectOption[] {
  return values.map((value) => ({ value, label: value }));
}

@Component({
  selector: 'tohfa-produce-select-add',
  standalone: true,
  imports: [ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <div class="field">
      <span class="label">{{ label() }}@if (required()) { <span class="required" aria-hidden="true">{{ t('pc.required') }}</span> }</span>
      <div class="pc-inline">
        <select #box class="select" [disabled]="disabled()" [attr.aria-label]="label()" [attr.aria-required]="required()" (change)="pick(box)">
          <option value="" disabled [selected]="value() === ''">{{ placeholder() }}</option>
          @for (o of options(); track o.value) {
            <option [value]="o.value" [selected]="o.value === value()">{{ o.label }}</option>
          }
        </select>
        @if (allowAdd()) {
          <button type="button" class="btn" [disabled]="disabled()" [attr.aria-label]="t('produce.addCrop.addTitle', { field: label() })" (click)="openPrompt()">{{ t('produce.addCrop.add') }}</button>
        }
      </div>
      @if (tags().length > 0) {
        <div class="chips">
          @for (tag of tags(); track tag.value) {
            <button type="button" class="chip selected" [disabled]="disabled()" [attr.aria-label]="t('pc.form.removeTag', { name: tag.label })" (click)="removed.emit(tag.value)">
              {{ tag.label }}<span class="material-symbols-outlined pc-chip-x" aria-hidden="true">close</span>
            </button>
          }
        </div>
      }
    </div>
    @if (prompting()) {
      <tohfa-produce-modal [title]="t('produce.addCrop.addTitle', { field: label() })" (closed)="prompting.set(false)">
        <form (submit)="add($event)">
          <input class="input" data-autofocus [maxLength]="addMax()" [attr.aria-label]="label()" [placeholder]="t('produce.addCrop.addPlaceholder', { field: label() })"
            [value]="draft()" (input)="draft.set(val($event))" />
          <div class="btn-row">
            <button type="button" class="btn" (click)="prompting.set(false)">{{ t('produce.cancel') }}</button>
            <button type="submit" class="btn btn-primary">{{ t('produce.addCrop.addConfirm') }}</button>
          </div>
        </form>
      </tohfa-produce-modal>
    }
  `,
  styles: ['.pc-chip-x { font-size: 16px; }'],
})
export class ProduceSelectAddComponent {
  readonly label = input.required<string>();
  readonly placeholder = input.required<string>();
  readonly options = input.required<readonly SelectOption[]>();
  /** The chosen option's value; '' shows the placeholder. */
  readonly value = input.required<string>();
  readonly required = input(false);
  readonly allowAdd = input(true);
  readonly addMax = input(120);
  readonly disabled = input(false);
  readonly tags = input<readonly SelectOption[]>([]);
  readonly picked = output<string>();
  readonly added = output<string>();
  readonly removed = output<string>();

  readonly t = pt;
  readonly val = inputValue;
  readonly prompting = signal(false);
  readonly draft = signal('');

  pick(box: HTMLSelectElement): void {
    const chosen = box.value;
    this.picked.emit(chosen);
    // The form may refuse or ask first; until it accepts, the box keeps showing what the form holds.
    queueMicrotask(() => {
      box.value = this.value();
    });
  }

  openPrompt(): void {
    this.draft.set('');
    this.prompting.set(true);
  }

  add(event: Event): void {
    event.preventDefault();
    // The popup sits inside the page's form: its submit must not bubble up and save that form.
    event.stopPropagation();
    const text = this.draft().replace(/\s+/g, ' ').trim();
    if (text === '') return;
    this.prompting.set(false);
    this.added.emit(text);
  }
}
