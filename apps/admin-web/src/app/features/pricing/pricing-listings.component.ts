/**
 * Listing Approval Queue (mobile ListingApprovalQueueScreen; BR-10, BR-29): the listings awaiting review, filtered by
 * grade, with Approve / Counter / Reject. Approving raises a purchase order to the chosen warehouse. The farmer line
 * is admin-only (BR-16).
 */
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { EMPTY, expand, reduce, type Observable } from 'rxjs';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import { LIST_LIMIT } from './pricing-api.logic';
import {
  approveBody,
  decisionNotice,
  filterByGrade,
  formatPerKg,
  GRADE_TABS,
  isAboveCeiling,
  listingAccess,
  listingGradeLabel,
  listingTitle,
  listingWriteFingerprint,
  toListingQueueRow,
  toWarehouseOptions,
  type AdminListingDto,
  type CounterOfferBody,
  type GradeTab,
  type ListingDecision,
  type ListingQueueRow,
  type RejectListingBody,
  type WarehouseLite,
} from './pricing-listings.logic';
import { PricingCounterSheetComponent, PricingRejectSheetComponent } from './pricing-listing-sheets.component';
import { PricingEmptyComponent, PricingGateComponent, PricingHeaderComponent } from './pricing-parts.component';
import { KeyedWrite, PagedList } from './pricing.resource';
import { PERM } from './pricing-views.logic';
import { PricingService } from './pricing.service';
import { PricingStore } from './pricing.store';
import { prt } from './pricing.strings';

type Sheet = { kind: 'reject' | 'counter'; row: ListingQueueRow };

@Component({
  selector: 'tohfa-pr-listings',
  standalone: true,
  imports: [PricingHeaderComponent, PricingEmptyComponent, PricingGateComponent, PricingRejectSheetComponent, PricingCounterSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-pr-header [title]="t('listingsAdmin.title')" [subtitle]="subtitle()"></tohfa-pr-header>

    <div class="chips pr-block">
      @for (tab of tabs; track tab) {
        <button type="button" class="chip" [class.selected]="grade() === tab" [attr.aria-pressed]="grade() === tab" (click)="grade.set(tab)">{{ gradeLabel(tab) }}</button>
      }
    </div>

    @if (access.approve) {
      <section class="card pr-block">
        <p class="label">{{ t('listingsAdmin.deliverTo') }}</p>
        @if (warehouses.error(); as err) {
          <tohfa-pr-gate [ready]="false" [error]="err" (retry)="warehouses.reload()"></tohfa-pr-gate>
        } @else if (options().length === 0) {
          <p class="caption">{{ t(warehouses.loading() ? 'listingsAdmin.deliverToLoading' : 'listingsAdmin.deliverToNone') }}</p>
        } @else {
          <div class="chips">
            @for (w of options(); track w.id) {
              <button type="button" class="chip" [class.selected]="warehouseId() === w.id" [attr.aria-pressed]="warehouseId() === w.id" [disabled]="busy()" [attr.data-testid]="'pricing.listings.deliverTo.' + w.code" (click)="warehouseId.set(w.id)">{{ w.name }}</button>
            }
          </div>
          @if (!destination()) {
            <p class="caption">{{ t('listingsAdmin.deliverToPick') }}</p>
          }
        }
      </section>
    }

    @if (approve.error(); as err) {
      <p class="ck-note ck-note-error" role="alert">{{ errorText(err) }}</p>
    }

    <tohfa-pr-gate [ready]="list.loaded()" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    @if (list.loaded()) {
      @if (rows().length === 0 && !list.error()) {
        <tohfa-pr-empty [title]="t('listingsAdmin.state.empty')"></tohfa-pr-empty>
      }
      <div class="stack">
        @for (row of rows(); track row.id) {
          <article class="card" [attr.data-testid]="'pricing.listings.card.' + row.id">
            <div class="pr-card-open">
              <span class="pr-thumb"><span class="material-symbols-outlined" aria-hidden="true">eco</span></span>
              <div class="pr-card-main">
                <h2 class="name">{{ title(row) }}</h2>
                <p class="caption">{{ farmer(row) }}</p>
                <span class="badge badge-info">{{ row.grade === null ? dash : gradeLabel(row.grade) }}</span>
              </div>
              <div class="pr-listing-prices">
                <p class="name">{{ askingPrice(row) }}</p>
                <p class="caption">{{ t('listingsAdmin.card.ceiling', { price: perKg(row.ceilingPrice) ?? dash }) }}</p>
                @if (above(row)) {
                  <p class="pr-line err">{{ t('listingsAdmin.card.aboveCeiling') }}</p>
                }
              </div>
            </div>
            @if (!row.routedAway && (access.approve || access.counter || access.reject)) {
              <div class="btn-row">
                @if (access.reject) {
                  <button type="button" class="btn btn-danger" [disabled]="busy()" data-testid="pricing.listings.reject" (click)="open('reject', row)">{{ t('listingsAdmin.action.reject') }}</button>
                }
                @if (access.counter) {
                  <button type="button" class="btn" [disabled]="busy()" data-testid="pricing.listings.counter" (click)="open('counter', row)">{{ t('listingsAdmin.action.counter') }}</button>
                }
                @if (access.approve) {
                  <button type="button" class="btn btn-primary" [disabled]="busy() || !destination()" data-testid="pricing.listings.approve" (click)="approveRow(row)">{{ t('listingsAdmin.action.approve') }}</button>
                }
              </div>
            }
          </article>
        }
      </div>
      @if (list.hasMore()) {
        <div class="btn-row">
          <button type="button" class="btn" [disabled]="list.loading()" (click)="list.loadMore()">{{ t(list.loading() ? 'listingsAdmin.state.loadingMore' : 'pricingCeiling.loadMore') }}</button>
        </div>
      }
    }

    @if (sheet(); as s) {
      @if (s.kind === 'reject') {
        <tohfa-pr-reject-sheet [row]="s.row" [pending]="reject.pending()" [failure]="failureOf(reject)" (closed)="close()" (submitted)="sendReject(s.row, $event)"></tohfa-pr-reject-sheet>
      } @else {
        <tohfa-pr-counter-sheet [row]="s.row" [pending]="counter.pending()" [failure]="failureOf(counter)" (closed)="close()" (submitted)="sendCounter(s.row, $event)"></tohfa-pr-counter-sheet>
      }
    }
  `,
})
export class PricingListingsComponent {
  private readonly api = inject(PricingService);
  private readonly dialogs = inject(ProduceDialogs);
  private readonly store = inject(PricingStore);
  readonly access = listingAccess(this.store.can);

  readonly grade = signal<GradeTab>('ALL');
  /** Nothing is preselected: a wrong default would send the goods to the wrong place. */
  readonly warehouseId = signal<string | undefined>(undefined);
  readonly destination = computed(() => approveBody(this.warehouseId()));
  readonly sheet = signal<Sheet | null>(null);

  readonly list = new PagedList<AdminListingDto>();
  readonly warehouses = new Resource<WarehouseLite[]>();
  readonly options = computed(() => toWarehouseOptions(this.warehouses.data() ?? []));

  // One key per kind of decision, as on mobile: a retry of one never replays another.
  readonly approve = new KeyedWrite();
  readonly reject = new KeyedWrite();
  readonly counter = new KeyedWrite();
  readonly busy = computed(() => this.approve.pending() || this.reject.pending() || this.counter.pending());

  /** The API has no grade filter, so the tabs filter the rows loaded so far. */
  readonly rows = computed(() => filterByGrade(this.list.items().map(toListingQueueRow), this.grade()));
  readonly subtitle = computed(() =>
    !this.list.loaded()
      ? null
      : this.rows().length === 1
        ? prt('listingsAdmin.subtitle.one')
        : prt('listingsAdmin.subtitle.other', { count: this.rows().length }),
  );

  readonly t = prt;
  readonly dash = prt('listingsAdmin.noValue');
  readonly tabs = GRADE_TABS;
  readonly gradeLabel = listingGradeLabel;
  readonly title = listingTitle;
  readonly above = isAboveCeiling;
  readonly perKg = formatPerKg;
  readonly errorText = produceErrorText;

  private alive = true;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.alive = false));
    this.list.load((cursor) => this.api.pendingListings(cursor));
    if (this.access.approve && this.store.can(PERM.warehouses)) this.warehouses.load('warehouses', () => this.everyWarehouse());
  }

  farmer(row: ListingQueueRow): string {
    return prt('listingsAdmin.card.farmer', { name: row.farmerName ?? this.dash, code: row.farmerCode ?? this.dash });
  }

  askingPrice(row: ListingQueueRow): string {
    const price = formatPerKg(row.askingPrice);
    return price === null ? this.dash : prt('listingsAdmin.card.perKg', { price });
  }

  failureOf(write: KeyedWrite): string | null {
    const error = write.error();
    return error === null ? null : produceErrorText(error);
  }

  open(kind: Sheet['kind'], row: ListingQueueRow): void {
    if (this.busy()) return;
    (kind === 'reject' ? this.reject : this.counter).finish();
    this.sheet.set({ kind, row });
  }

  close(): void {
    this.reject.finish();
    this.counter.finish();
    this.sheet.set(null);
  }

  /** Sent at once, as on mobile. */
  async approveRow(row: ListingQueueRow): Promise<void> {
    const body = this.destination();
    if (body === null || this.busy()) return;
    const answer = await this.approve.run(listingWriteFingerprint(row.id, body), (key) => this.api.approveListing(row.id, body, key));
    if (answer.ok) this.done('approved', row, this.approve);
  }

  async sendReject(row: ListingQueueRow, body: RejectListingBody): Promise<void> {
    const answer = await this.reject.run(listingWriteFingerprint(row.id, body), (key) => this.api.rejectListing(row.id, body, key));
    if (answer.ok) this.done('rejected', row, this.reject);
  }

  async sendCounter(row: ListingQueueRow, body: CounterOfferBody): Promise<void> {
    const answer = await this.counter.run(listingWriteFingerprint(row.id, body), (key) => this.api.sendCounterOffer(row.id, body, key));
    if (answer.ok) this.done('counter', row, this.counter);
  }

  /** Only after the server answered. */
  private done(decision: ListingDecision, row: ListingQueueRow, write: KeyedWrite): void {
    write.finish();
    if (!this.alive) return;
    this.sheet.set(null);
    const notice = decisionNotice(decision, row.cropName);
    this.dialogs.notice(notice.title, notice.message, 'success');
    this.list.reload();
  }

  private everyWarehouse(): Observable<WarehouseLite[]> {
    let page = 1;
    return this.api.warehouses(page).pipe(
      expand((answer) => (answer.items.length === LIST_LIMIT && page * LIST_LIMIT < answer.total ? this.api.warehouses((page += 1)) : EMPTY)),
      reduce((all: WarehouseLite[], answer) => [...all, ...answer.items], []),
    );
  }
}
