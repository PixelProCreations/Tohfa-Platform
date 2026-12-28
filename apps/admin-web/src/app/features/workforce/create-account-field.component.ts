/**
 * One labelled field of the Create account form (mobile CreateStaffAccountScreen `field()`): the
 * label with its required star / "optional" pill, an optional Clear link, the projected control,
 * the helper text and the inline error. Also the card wrapper (mobile `card()`): step badge, title,
 * subtitle.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { FieldMark } from './create-account.logic';
import { st } from './workforce-staff.strings';

@Component({
  selector: 'tohfa-ca-field',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <div class="field">
      <div class="ca-label-row">
        <label class="label" [attr.for]="forId() || null">
          {{ label() }}<span *ngIf="mark() === 'required'" class="ca-required">{{ requiredMark }}</span>
        </label>
        <span *ngIf="mark() === 'optional'" class="optional">{{ optionalText }}</span>
        <button
          *ngIf="clearable()"
          type="button"
          class="link-btn ca-clear"
          [attr.aria-label]="clearText + ', ' + label()"
          (click)="cleared.emit()"
        >
          {{ clearText }}
        </button>
      </div>
      <ng-content></ng-content>
      <p *ngIf="helper()" class="ca-helper">{{ helper() }}</p>
      <p *ngIf="error()" class="error-text" aria-live="polite">{{ error() }}</p>
    </div>
  `,
})
export class CreateAccountFieldComponent {
  readonly label = input.required<string>();
  readonly mark = input<FieldMark>('none');
  readonly helper = input<string | undefined>(undefined);
  readonly error = input<string | undefined>(undefined);
  readonly clearable = input(false);
  readonly forId = input<string>('');
  readonly cleared = output<void>();

  readonly requiredMark = st('staffAccess.common.required');
  readonly optionalText = st('staffAccess.create.optional');
  readonly clearText = st('staffAccountCreate.clear');
}

@Component({
  selector: 'tohfa-ca-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <section class="wf-panel">
      <div class="wf-panel-head">
        <div class="ca-card-head">
          <span class="ca-step" aria-hidden="true">{{ step() }}</span>
          <div>
            <h2 class="ca-card-title">{{ title() }}</h2>
            <p class="wf-panel-sub">{{ subtitle() }}</p>
          </div>
        </div>
      </div>
      <div class="wf-panel-body">
        <ng-content></ng-content>
      </div>
    </section>
  `,
})
export class CreateAccountCardComponent {
  readonly step = input.required<string>();
  readonly title = input.required<string>();
  readonly subtitle = input.required<string>();
}
