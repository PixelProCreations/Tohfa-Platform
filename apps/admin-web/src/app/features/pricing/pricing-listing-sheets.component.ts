/**
 * The Reject and Counter Offer forms of the listing queue (mobile ListingActionSheets). Nothing is sent until the
 * draft passes; the server's refusal is shown inside the form. BR-07: the ceiling is a label here, not a gate.
 */
import { ChangeDetectionStrategy, Component, computed, input, output, signal, type OnInit } from '@angular/core';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { inputValue } from '../produce/produce.resource';
import {
  COUNTER_MESSAGE_MAX,
  formatPerKg,
  formatQuantityKg,
  listingTitle,
  REJECT_REASON_CODES,
  REJECT_REASON_MAX,
  REJECT_REASON_MIN,
  rejectCodeLabel,
  validateCounterDraft,
  validateRejectDraft,
  type CounterCheck,
  type CounterOfferBody,
  type ListingQueueRow,
  type RejectCheck,
  type RejectListingBody,
  type RejectReasonCode,
} from './pricing-listings.logic';
import { prt } from './pricing.strings';

@Component({
  selector: 'tohfa-pr-reject-sheet',
  standalone: true,
  imports: [ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-produce-modal [title]="t('listingsAdmin.reject.title')" [subtitle]="title()" (closed)="cancel()">
      <div class="field">
        <span class="label">{{ t('listingsAdmin.reject.reasonCode') }}</span>
        <div class="chips">
          @for (c of codes; track c) {
            <button type="button" class="chip" [class.selected]="code() === c" [attr.aria-pressed]="code() === c" [attr.data-testid]="'pricing.listings.reject.' + c" (click)="code.set(c)">{{ codeLabel(c) }}</button>
          }
        </div>
        @if (errors().reasonCode) {
          <span class="error-text" role="alert">{{ t('listingsAdmin.reject.codeRequired') }}</span>
        }
      </div>
      <label class="field">
        <span class="label">{{ t('listingsAdmin.reject.reason') }}</span>
        <textarea class="input" rows="4" [attr.maxlength]="max" [placeholder]="t('listingsAdmin.reject.reasonPlaceholder')" [value]="reason()" data-testid="pricing.listings.reject.reason" (input)="reason.set(read($event))"></textarea>
        <span class="pr-count">{{ t('listingsAdmin.counter.charCount', { count: reason().length, max }) }}</span>
        @if (errors().reason) {
          <span class="error-text" role="alert">{{ t('listingsAdmin.reject.reasonRequired', { min }) }}</span>
        }
      </label>
      @if (failure()) {
        <p class="ck-note ck-note-error" role="alert">{{ failure() }}</p>
      }
      <div class="btn-row">
        <button type="button" class="btn" [disabled]="pending()" (click)="cancel()">{{ t('listingsAdmin.reject.cancel') }}</button>
        <button type="button" class="btn btn-danger" [disabled]="pending()" data-testid="pricing.listings.reject.confirm" (click)="confirm()">{{ t(pending() ? 'listingsAdmin.reject.sending' : 'listingsAdmin.reject.confirm') }}</button>
      </div>
    </tohfa-produce-modal>
  `,
})
export class PricingRejectSheetComponent {
  readonly row = input.required<ListingQueueRow>();
  readonly pending = input.required<boolean>();
  readonly failure = input.required<string | null>();
  readonly closed = output<void>();
  readonly submitted = output<RejectListingBody>();

  readonly title = computed(() => listingTitle(this.row()));
  readonly code = signal<RejectReasonCode | null>(null);
  readonly reason = signal('');
  private readonly check = signal<RejectCheck | null>(null);
  readonly errors = computed(() => {
    const check = this.check();
    return check === null || check.ok ? {} : check.errors;
  });

  readonly t = prt;
  readonly read = inputValue;
  readonly codes = REJECT_REASON_CODES;
  readonly codeLabel = rejectCodeLabel;
  readonly min = REJECT_REASON_MIN;
  readonly max = REJECT_REASON_MAX;

  /** Not while sending: the answer would have nowhere to be shown. */
  cancel(): void {
    if (!this.pending()) this.closed.emit();
  }

  confirm(): void {
    const check = validateRejectDraft({ reasonCode: this.code(), reason: this.reason() });
    this.check.set(check);
    if (check.ok) this.submitted.emit(check.body);
  }
}

@Component({
  selector: 'tohfa-pr-counter-sheet',
  standalone: true,
  imports: [ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-produce-modal [title]="t('listingsAdmin.counter.title')" [subtitle]="title()" (closed)="cancel()">
      <label class="field">
        <span class="label">{{ t('listingsAdmin.counter.price') }}</span>
        <span class="pr-suffix">
          <input class="input" type="text" inputmode="decimal" autocomplete="off" [value]="price()" data-testid="pricing.listings.counter.price" (input)="price.set(read($event))" />
          <span class="caption">{{ t('listingsAdmin.counter.priceSuffix') }}</span>
        </span>
        <span class="caption">{{ ceiling() }}</span>
        @if (errors().price) {
          <span class="error-text" role="alert">{{ t('listingsAdmin.counter.priceInvalid') }}</span>
        }
      </label>
      <label class="field">
        <span class="label">{{ t('listingsAdmin.counter.quantity') }}</span>
        <span class="pr-suffix">
          <input class="input" type="text" inputmode="decimal" autocomplete="off" [value]="quantity()" data-testid="pricing.listings.counter.quantity" (input)="quantity.set(read($event))" />
          <span class="caption">{{ t('listingsAdmin.counter.quantitySuffix') }}</span>
        </span>
        @if (errors().quantity) {
          <span class="error-text" role="alert">{{ t('listingsAdmin.counter.quantityInvalid') }}</span>
        }
      </label>
      <label class="field">
        <span class="label">{{ t('listingsAdmin.counter.message') }}</span>
        <textarea class="input" rows="3" [attr.maxlength]="max" [placeholder]="t('listingsAdmin.counter.messagePlaceholder')" [value]="message()" (input)="message.set(read($event))"></textarea>
        <span class="pr-count">{{ t('listingsAdmin.counter.charCount', { count: message().length, max }) }}</span>
        @if (errors().message) {
          <span class="error-text" role="alert">{{ t('listingsAdmin.counter.messageInvalid') }}</span>
        }
      </label>
      @if (failure()) {
        <p class="ck-note ck-note-error" role="alert">{{ failure() }}</p>
      }
      <div class="btn-row">
        <button type="button" class="btn" [disabled]="pending()" (click)="cancel()">{{ t('listingsAdmin.counter.cancel') }}</button>
        <button type="button" class="btn btn-primary" [disabled]="pending()" data-testid="pricing.listings.counter.confirm" (click)="confirm()">{{ t(pending() ? 'listingsAdmin.counter.sending' : 'listingsAdmin.counter.confirm') }}</button>
      </div>
    </tohfa-produce-modal>
  `,
})
export class PricingCounterSheetComponent implements OnInit {
  readonly row = input.required<ListingQueueRow>();
  readonly pending = input.required<boolean>();
  readonly failure = input.required<string | null>();
  readonly closed = output<void>();
  readonly submitted = output<CounterOfferBody>();

  readonly title = computed(() => listingTitle(this.row()));
  readonly ceiling = computed(() => prt('listingsAdmin.counter.ceiling', { price: formatPerKg(this.row().ceilingPrice) ?? prt('listingsAdmin.noValue') }));
  readonly price = signal('');
  readonly quantity = signal('');
  readonly message = signal('');
  private readonly check = signal<CounterCheck | null>(null);
  readonly errors = computed(() => {
    const check = this.check();
    return check === null || check.ok ? {} : check.errors;
  });

  readonly t = prt;
  readonly read = inputValue;
  readonly max = COUNTER_MESSAGE_MAX;

  ngOnInit(): void {
    this.quantity.set(formatQuantityKg(this.row().quantityKg) ?? '');
  }

  cancel(): void {
    if (!this.pending()) this.closed.emit();
  }

  confirm(): void {
    const check = validateCounterDraft({ price: this.price(), quantity: this.quantity(), message: this.message() });
    this.check.set(check);
    if (check.ok) this.submitted.emit(check.body);
  }
}
