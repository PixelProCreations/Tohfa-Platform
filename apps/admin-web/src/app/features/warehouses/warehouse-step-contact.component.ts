/**
 * Add Warehouse → step 2, Contact (design 3.png). Mobile numbers are held as ten local digits and
 * would be sent as the API's `Mobile` (`+91…`); the only warehouse phone the API stores today is
 * `contactPhone` (E.164, BR-80).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { WAREHOUSE_FORM_STYLES } from './warehouse-add.styles';
import { WAREHOUSE_ADD_STRINGS as S } from './warehouse-add.strings';
import { LIMITS, type ContactDraft } from './warehouse-draft';
import { WarehouseDraftService } from './warehouse-draft.service';

type MobileKey = 'mobile' | 'alternateMobile' | 'emergencyMobile';

@Component({
  selector: 'tohfa-warehouse-step-contact',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [WAREHOUSE_FORM_STYLES],
  template: `
    <div class="cols" [attr.aria-label]="S.STEP.contact">
      <div class="col">
        <section class="ecard" aria-labelledby="wh-primary-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="wh-primary-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">person</span>{{ S.PRIMARY_CONTACT }}
            </h2>
          </div>
          <div class="ecard-body">
            <div class="grid">
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="wh-contact-name">{{ S.CONTACT_NAME }}</label>
                <input id="wh-contact-name" name="contactName" class="tohfa-input" autocomplete="name" [maxLength]="limits.nameMax"
                  [class.invalid]="e()['contactName']" [attr.aria-invalid]="!!e()['contactName']" [placeholder]="S.CONTACT_NAME_PLACEHOLDER"
                  [(ngModel)]="c.contactName" (ngModelChange)="svc.touch()" />
                <p class="field-error" *ngIf="e()['contactName'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label" for="wh-designation">{{ S.DESIGNATION }}</label>
                <input id="wh-designation" name="designation" class="tohfa-input" [maxLength]="limits.nameMax"
                  [class.invalid]="e()['designation']" [placeholder]="S.DESIGNATION_PLACEHOLDER"
                  [(ngModel)]="c.designation" (ngModelChange)="svc.touch()" />
                <p class="field-error" *ngIf="e()['designation'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <ng-container *ngTemplateOutlet="mobileField; context: { key: 'mobile', id: 'wh-mobile', label: S.MOBILE, placeholder: S.MOBILE_PLACEHOLDER, required: true }"></ng-container>
              <ng-container *ngTemplateOutlet="mobileField; context: { key: 'alternateMobile', id: 'wh-alt-mobile', label: S.ALT_MOBILE, placeholder: S.ALT_MOBILE_PLACEHOLDER, required: false }"></ng-container>
              <div class="field">
                <label class="tohfa-label" for="wh-email">{{ S.EMAIL }}</label>
                <input id="wh-email" name="email" type="email" class="tohfa-input" autocomplete="email"
                  [class.invalid]="e()['email']" [attr.aria-invalid]="!!e()['email']" [placeholder]="S.EMAIL_PLACEHOLDER"
                  [(ngModel)]="c.email" (ngModelChange)="svc.touch()" />
                <p class="field-error" *ngIf="e()['email'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label" for="wh-alt-email">{{ S.ALT_EMAIL }}</label>
                <input id="wh-alt-email" name="alternateEmail" type="email" class="tohfa-input"
                  [class.invalid]="e()['alternateEmail']" [attr.aria-invalid]="!!e()['alternateEmail']" [placeholder]="S.ALT_EMAIL_PLACEHOLDER"
                  [(ngModel)]="c.alternateEmail" (ngModelChange)="svc.touch()" />
                <p class="field-error" *ngIf="e()['alternateEmail'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <div class="field full">
                <label class="tohfa-label" for="wh-landline">{{ S.LANDLINE }}</label>
                <div class="group" [class.invalid]="e()['landline']">
                  <span class="affix" aria-hidden="true"><span class="material-symbols-outlined icon">call</span></span>
                  <input id="wh-landline" name="landline" type="tel" class="tohfa-input" inputmode="tel"
                    [attr.aria-invalid]="!!e()['landline']" [placeholder]="S.LANDLINE_PLACEHOLDER"
                    [(ngModel)]="c.landline" (ngModelChange)="svc.touch()" />
                </div>
                <p class="field-error" *ngIf="e()['landline'] as k">{{ S.ERRORS[k] }}</p>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div class="col">
        <section class="ecard" aria-labelledby="wh-emergency-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="wh-emergency-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">emergency</span>{{ S.EMERGENCY }}
            </h2>
          </div>
          <div class="ecard-body">
            <div class="grid">
              <div class="field">
                <label class="tohfa-label" for="wh-emergency-name">{{ S.EMERGENCY_NAME }}</label>
                <input id="wh-emergency-name" name="emergencyName" class="tohfa-input" [maxLength]="limits.nameMax"
                  [class.invalid]="e()['emergencyName']" [placeholder]="S.EMERGENCY_NAME_PLACEHOLDER"
                  [(ngModel)]="c.emergencyName" (ngModelChange)="svc.touch()" />
                <p class="field-error" *ngIf="e()['emergencyName'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <ng-container *ngTemplateOutlet="mobileField; context: { key: 'emergencyMobile', id: 'wh-emergency-mobile', label: S.EMERGENCY_MOBILE, placeholder: S.EMERGENCY_MOBILE_PLACEHOLDER, required: false }"></ng-container>
            </div>
          </div>
        </section>

        <section class="ecard" aria-labelledby="wh-additional-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="wh-additional-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">info</span>{{ S.ADDITIONAL }}
            </h2>
          </div>
          <div class="ecard-body">
            <div class="field">
              <label class="tohfa-label" for="wh-contact-notes">{{ S.CONTACT_NOTES }}</label>
              <textarea id="wh-contact-notes" name="notes" class="tohfa-input" [maxLength]="limits.notesMax"
                [placeholder]="S.CONTACT_NOTES_PLACEHOLDER" aria-describedby="wh-contact-notes-count"
                [(ngModel)]="c.notes" (ngModelChange)="svc.touch()"></textarea>
              <p class="counter" id="wh-contact-notes-count">{{ S.counter(c.notes.length, limits.notesMax) }}</p>
            </div>
          </div>
        </section>
      </div>
    </div>

    <ng-template #mobileField let-key="key" let-id="id" let-label="label" let-placeholder="placeholder" let-required="required">
      <div class="field">
        <label class="tohfa-label" [class.tohfa-label-required]="required" [attr.for]="id">{{ label }}</label>
        <div class="group" [class.invalid]="e()[key]">
          <span class="affix prefix" aria-hidden="true">{{ S.MOBILE_PREFIX }}</span>
          <input [id]="id" [name]="key" type="tel" class="tohfa-input" inputmode="numeric" maxlength="10" autocomplete="off"
            [attr.aria-invalid]="!!e()[key]" [placeholder]="placeholder"
            [ngModel]="mobile(key)" (ngModelChange)="onMobile(key, $event)" />
        </div>
        <p class="field-error" *ngIf="errorText(key) as msg">{{ msg }}</p>
      </div>
    </ng-template>
  `,
})
export class WarehouseStepContactComponent {
  readonly svc = inject(WarehouseDraftService);
  readonly S = S;
  readonly limits = LIMITS;

  readonly e = computed(() => this.svc.errors().contact);

  get c(): ContactDraft {
    return this.svc.draft.contact;
  }

  mobile(key: MobileKey): string {
    return this.c[key];
  }

  onMobile(key: MobileKey, value: string): void {
    this.c[key] = (value ?? '').replace(/\D/g, '').slice(0, 10);
    this.svc.touch();
  }

  errorText(key: MobileKey): string | null {
    const k = this.e()[key];
    return k === undefined ? null : S.ERRORS[k];
  }
}
