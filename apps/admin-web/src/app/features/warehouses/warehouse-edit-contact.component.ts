/**
 * Edit Warehouse → Contact tab (design 17): Primary Contact, Emergency Contact and Additional
 * Information cards.
 *
 * Prefilled from the mock (warehouse-edit.mock.ts). For reconnection: the Primary Mobile Number is
 * the warehouse's `contactPhone` (E.164) on PATCH /warehouses/{id} (BR-80a). SPEC GAP: contact
 * name, designation, alternate mobile, emails, landline, emergency contact and notes have no API
 * field.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { WAREHOUSE_ADD_STRINGS as A } from './warehouse-add.strings';
import { LIMITS, type ContactDraft } from './warehouse-draft';
import { WarehouseEditStore } from './warehouse-edit.store';
import { WAREHOUSE_EDIT_STYLES } from './warehouse-edit.styles';

type MobileKey = 'mobile' | 'alternateMobile' | 'emergencyMobile';

@Component({
  selector: 'tohfa-warehouse-edit-contact',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [...WAREHOUSE_EDIT_STYLES],
  template: `
    <div class="col">
      <section class="ecard" aria-labelledby="whe-primary-title">
        <div class="ecard-head">
          <h2 class="ecard-title" id="whe-primary-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">person</span>{{ A.PRIMARY_CONTACT }}
          </h2>
        </div>
        <div class="ecard-body">
          <div class="grid">
            <div class="field">
              <label class="tohfa-label tohfa-label-required" for="whe-contact-name">{{ A.CONTACT_NAME }}</label>
              <input id="whe-contact-name" name="contactName" class="tohfa-input" autocomplete="name" [maxLength]="limits.nameMax"
                [class.invalid]="e()['contactName']" [attr.aria-invalid]="!!e()['contactName']" [placeholder]="A.CONTACT_NAME_PLACEHOLDER"
                [(ngModel)]="c.contactName" (ngModelChange)="store.touch()" />
              <p class="field-error" *ngIf="e()['contactName'] as k">{{ A.ERRORS[k] }}</p>
            </div>
            <div class="field">
              <label class="tohfa-label" for="whe-designation">{{ A.DESIGNATION }}</label>
              <input id="whe-designation" name="designation" class="tohfa-input" [maxLength]="limits.nameMax"
                [class.invalid]="e()['designation']" [placeholder]="A.DESIGNATION_PLACEHOLDER"
                [(ngModel)]="c.designation" (ngModelChange)="store.touch()" />
              <p class="field-error" *ngIf="e()['designation'] as k">{{ A.ERRORS[k] }}</p>
            </div>
            <ng-container *ngTemplateOutlet="mobileField; context: { key: 'mobile', id: 'whe-mobile', label: A.MOBILE, placeholder: A.MOBILE_PLACEHOLDER, required: true }"></ng-container>
            <ng-container *ngTemplateOutlet="mobileField; context: { key: 'alternateMobile', id: 'whe-alt-mobile', label: A.ALT_MOBILE, placeholder: A.ALT_MOBILE_PLACEHOLDER, required: false }"></ng-container>
            <div class="field">
              <label class="tohfa-label" for="whe-email">{{ A.EMAIL }}</label>
              <input id="whe-email" name="email" type="email" class="tohfa-input" autocomplete="email"
                [class.invalid]="e()['email']" [attr.aria-invalid]="!!e()['email']" [placeholder]="A.EMAIL_PLACEHOLDER"
                [(ngModel)]="c.email" (ngModelChange)="store.touch()" />
              <p class="field-error" *ngIf="e()['email'] as k">{{ A.ERRORS[k] }}</p>
            </div>
            <div class="field">
              <label class="tohfa-label" for="whe-alt-email">{{ A.ALT_EMAIL }}</label>
              <input id="whe-alt-email" name="alternateEmail" type="email" class="tohfa-input"
                [class.invalid]="e()['alternateEmail']" [attr.aria-invalid]="!!e()['alternateEmail']" [placeholder]="A.ALT_EMAIL_PLACEHOLDER"
                [(ngModel)]="c.alternateEmail" (ngModelChange)="store.touch()" />
              <p class="field-error" *ngIf="e()['alternateEmail'] as k">{{ A.ERRORS[k] }}</p>
            </div>
            <div class="field">
              <label class="tohfa-label" for="whe-landline">{{ A.LANDLINE }}</label>
              <input id="whe-landline" name="landline" type="tel" class="tohfa-input" inputmode="tel"
                [class.invalid]="e()['landline']" [attr.aria-invalid]="!!e()['landline']" [placeholder]="A.LANDLINE_PLACEHOLDER"
                [(ngModel)]="c.landline" (ngModelChange)="store.touch()" />
              <p class="field-error" *ngIf="e()['landline'] as k">{{ A.ERRORS[k] }}</p>
            </div>
          </div>
        </div>
      </section>

      <section class="ecard" aria-labelledby="whe-emergency-title">
        <div class="ecard-head">
          <h2 class="ecard-title" id="whe-emergency-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">emergency</span>{{ A.EMERGENCY }}
          </h2>
        </div>
        <div class="ecard-body">
          <div class="grid">
            <div class="field">
              <label class="tohfa-label" for="whe-emergency-name">{{ A.EMERGENCY_NAME }}</label>
              <input id="whe-emergency-name" name="emergencyName" class="tohfa-input" [maxLength]="limits.nameMax"
                [class.invalid]="e()['emergencyName']" [placeholder]="A.EMERGENCY_NAME_PLACEHOLDER"
                [(ngModel)]="c.emergencyName" (ngModelChange)="store.touch()" />
              <p class="field-error" *ngIf="e()['emergencyName'] as k">{{ A.ERRORS[k] }}</p>
            </div>
            <ng-container *ngTemplateOutlet="mobileField; context: { key: 'emergencyMobile', id: 'whe-emergency-mobile', label: A.EMERGENCY_MOBILE, placeholder: A.EMERGENCY_MOBILE_PLACEHOLDER, required: false }"></ng-container>
          </div>
        </div>
      </section>

      <section class="ecard" aria-labelledby="whe-additional-title">
        <div class="ecard-head">
          <h2 class="ecard-title" id="whe-additional-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">info</span>{{ A.ADDITIONAL }}
          </h2>
        </div>
        <div class="ecard-body">
          <div class="field">
            <label class="tohfa-label" for="whe-contact-notes">{{ A.CONTACT_NOTES }}</label>
            <textarea id="whe-contact-notes" name="notes" class="tohfa-input" [maxLength]="limits.notesMax"
              [placeholder]="A.CONTACT_NOTES_PLACEHOLDER" aria-describedby="whe-contact-notes-count"
              [(ngModel)]="c.notes" (ngModelChange)="store.touch()"></textarea>
            <p class="counter" id="whe-contact-notes-count">{{ A.counter(c.notes.length, limits.notesMax) }}</p>
          </div>
        </div>
      </section>
    </div>

    <ng-template #mobileField let-key="key" let-id="id" let-label="label" let-placeholder="placeholder" let-required="required">
      <div class="field">
        <label class="tohfa-label" [class.tohfa-label-required]="required" [attr.for]="id">{{ label }}</label>
        <div class="group" [class.invalid]="e()[key] || serverError(key)">
          <span class="affix prefix" aria-hidden="true">{{ A.MOBILE_PREFIX }}</span>
          <input [id]="id" [name]="key" type="tel" class="tohfa-input" inputmode="numeric" maxlength="10" autocomplete="tel-national"
            [placeholder]="placeholder" [attr.aria-invalid]="!!e()[key]" [ngModel]="mobile(key)" (ngModelChange)="setMobile(key, $event)" />
        </div>
        <p class="field-error" *ngIf="errorText(key) as msg">{{ msg }}</p>
        <p class="field-server-error" role="alert" *ngIf="serverError(key) as msg">{{ msg }}</p>
      </div>
    </ng-template>
  `,
})
export class WarehouseEditContactComponent {
  readonly store = inject(WarehouseEditStore);
  readonly A = A;
  readonly limits = LIMITS;

  readonly e = computed(() => this.store.errors().contact);

  get c(): ContactDraft {
    return this.store.draft.contact;
  }

  mobile(key: MobileKey): string {
    return this.c[key];
  }

  /** Digits only, ten at most: the +91 prefix is fixed. */
  setMobile(key: MobileKey, value: string): void {
    this.c[key] = (value ?? '').replace(/\D/g, '').slice(0, 10);
    this.store.touch();
  }

  errorText(key: MobileKey): string | null {
    const k = this.e()[key];
    return k === undefined ? null : A.ERRORS[k];
  }

  /** Only the primary mobile is sent (as `contactPhone`), so only it can carry a server message. */
  serverError(key: MobileKey): string | null {
    return key === 'mobile' ? (this.store.serverErrors()['contact.mobile'] ?? null) : null;
  }
}
