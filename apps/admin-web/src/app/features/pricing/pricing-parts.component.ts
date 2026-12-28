/** The small shared pieces of the Market & Pricing views: header, states, search, category chips and label / value rows. */
import { ChangeDetectionStrategy, Component, computed, inject, input, model, output } from '@angular/core';
import type { CategoryChoice } from '../produce/produce-crop-form.logic';
import { produceErrorText } from '../produce/produce.logic';
import { ProduceGateComponent } from '../produce/produce-parts.component';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { inputValue } from '../produce/produce.resource';
import type { SpecRow } from './pricing-ceiling.logic';
import { PricingNav } from './pricing.nav';
import { prt } from './pricing.strings';

const STYLES = ['../community/community-shared.css', '../produce/produce-shared.css', './pricing-shared.css'];

@Component({
  selector: 'tohfa-pr-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <header class="ck-page-header">
      <div class="ck-title-wrap">
        <span class="ck-title-chip"><span class="material-symbols-outlined" aria-hidden="true">currency_rupee</span></span>
        <div>
          <h1 class="ck-title">{{ title() }}</h1>
          @if (subtitle()) {
            <p class="ck-subtitle">{{ subtitle() }}</p>
          }
        </div>
      </div>
      <div class="ck-header-actions">
        <ng-content></ng-content>
        <button type="button" class="btn pc-back-btn" data-testid="pricing.back" (click)="goBack()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>{{ t('pricing.web.back') }}</span>
        </button>
      </div>
    </header>
  `,
})
export class PricingHeaderComponent {
  private readonly nav = inject(PricingNav);
  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
  /** A view with steps of its own handles Back itself. */
  readonly handlesBack = input(false);
  readonly back = output<void>();
  readonly t = prt;

  goBack(): void {
    if (this.handlesBack()) this.back.emit();
    else this.nav.back();
  }
}

@Component({
  selector: 'tohfa-pr-empty',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <div class="card state" role="status">
      <p class="state-title">{{ title() }}</p>
      @if (body()) {
        <p class="state-subtitle">{{ body() }}</p>
      }
    </div>
  `,
})
export class PricingEmptyComponent {
  readonly title = input.required<string>();
  readonly body = input<string | null>(null);
}

/** Loading, or the failure with its retry; nothing once `ready`. */
@Component({
  selector: 'tohfa-pr-gate',
  standalone: true,
  imports: [ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    @if (failure(); as f) {
      <tohfa-produce-gate [error]="f" (retry)="retry.emit()"></tohfa-produce-gate>
    } @else if (!ready()) {
      <tohfa-produce-gate [loading]="true"></tohfa-produce-gate>
    }
  `,
})
export class PricingGateComponent {
  readonly ready = input.required<boolean>();
  readonly error = input.required<unknown>();
  readonly retry = output<void>();
  readonly failure = computed(() => {
    const err = this.error();
    return err === null || err === undefined ? null : produceErrorText(err);
  });
}

@Component({
  selector: 'tohfa-pr-search',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <div class="ck-search-box">
      <span class="material-symbols-outlined" aria-hidden="true">search</span>
      <input class="input" type="search" [placeholder]="placeholder()" [attr.aria-label]="placeholder()" [value]="value()" (input)="value.set(read($event))" />
    </div>
  `,
})
export class PricingSearchComponent {
  readonly placeholder = input.required<string>();
  readonly value = model.required<string>();
  readonly read = inputValue;
}

/** "All" plus every category of GET /catalog/categories; '' is All. */
@Component({
  selector: 'tohfa-pr-category-chips',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    @if (categories().length > 0) {
      <div class="chips pr-block">
        <button type="button" class="chip" [class.selected]="value() === ''" [attr.aria-pressed]="value() === ''" (click)="value.set('')">{{ t('pricingUpdate.bulk.allCategories') }}</button>
        @for (c of categories(); track c.id) {
          <button type="button" class="chip" [class.selected]="value() === c.id" [attr.aria-pressed]="value() === c.id" (click)="value.set(c.id)">{{ c.name }}</button>
        }
      </div>
    }
  `,
})
export class PricingCategoryChipsComponent {
  readonly categories = input.required<readonly CategoryChoice[]>();
  readonly value = model.required<string>();
  readonly t = prt;
}

/** A read-only details popup: label / value rows, then an optional note. */
@Component({
  selector: 'tohfa-pr-details',
  standalone: true,
  imports: [ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <tohfa-produce-modal [title]="title()" (closed)="closed.emit()">
      <div>
        @for (row of rows(); track row.key) {
          <div class="kv">
            <span class="kv-label">{{ row.label }}</span>
            <span class="kv-value">{{ row.value }}</span>
          </div>
        }
      </div>
      @if (noteTitle()) {
        <h3 class="name">{{ noteTitle() }}</h3>
      }
      @if (note()) {
        <p class="caption pc-flush">{{ note() }}</p>
      }
    </tohfa-produce-modal>
  `,
})
export class PricingDetailsComponent {
  readonly title = input.required<string>();
  readonly rows = input.required<readonly SpecRow[]>();
  readonly noteTitle = input<string | null>(null);
  readonly note = input<string | null>(null);
  readonly closed = output<void>();
}

/** A view the caller holds no docs/rbac.json code for: nothing is requested. The server enforces it again. */
@Component({
  selector: 'tohfa-pr-denied',
  standalone: true,
  imports: [PricingHeaderComponent, PricingEmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tohfa-pr-header [title]="t('pricingCeiling.home.title')"></tohfa-pr-header>
    <tohfa-pr-empty [title]="text().title" [body]="text().body"></tohfa-pr-empty>
  `,
})
export class PricingDeniedComponent {
  private readonly nav = inject(PricingNav);
  readonly t = prt;
  readonly text = computed<{ title: string; body: string | null }>(() => {
    switch (this.nav.view()) {
      case 'retail-prices':
      case 'breakdown':
        return { title: prt('pricingRetail.notAvailable.title'), body: prt('pricingRetail.notAvailable.subtitle') };
      case 'listings':
        return { title: prt('listingsAdmin.state.noAccess'), body: null };
      case 'set-ceiling':
        return { title: prt('pricingUpdate.fair.notPermitted'), body: null };
      case 'bulk-update':
        return { title: prt('pricingUpdate.bulk.notPermitted'), body: null };
      case 'edit-retail':
        return { title: prt('pricingOverview.edit.notPermitted'), body: null };
      default:
        return { title: prt('pricingCeiling.notAvailable.title'), body: prt('pricingCeiling.notAvailable.subtitle') };
    }
  });
}
