/**
 * `view=catalog`: the approved inputs catalogue (BR-235, BR-304), cursor-paged. Status and search go to the server;
 * "Requests" is the PENDING filter, where farmer requests (BR-305) live.
 */
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { ProduceGateComponent } from '../produce/produce-parts.component';
import { produceErrorText } from '../produce/produce.logic';
import { Resource, debouncedSearch, inputValue } from '../produce/produce.resource';
import { dtoToRow, inputTypeKey, listInputsQuery, recordsText, type InputRowView, type InputStatusFilter } from './inputs-catalog.logic';
import { InputsPestEmptyComponent, InputsPestHeaderComponent } from './inputs-pest-parts.component';
import { PERM } from './inputs-pest-views.logic';
import { InputsPestNav } from './inputs-pest.nav';
import { InputsPestService } from './inputs-pest.service';
import { InputsPestStore } from './inputs-pest.store';
import { NO_VALUE, ipt } from './inputs-pest.strings';
import type { ApprovedInputDto, CursorPage, InputStatus } from './inputs-pest.types';

const STATUS_FILTERS: readonly InputStatusFilter[] = ['All', 'Approved', 'Pending', 'Inactive'];
const BADGE_CLASS: Readonly<Record<InputStatus, string>> = { APPROVED: 'badge badge-ok', PENDING: 'badge badge-warn', INACTIVE: 'badge badge-err' };

@Component({
  selector: 'tohfa-inputs-catalog',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestEmptyComponent, ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'],
  template: `
    <tohfa-ip-header icon="inventory_2" [title]="t('ip.catalog.title')">
      @if (canManage) {
        <button type="button" class="btn btn-primary" (click)="nav.go('add_input')">
          <span class="material-symbols-outlined" aria-hidden="true">add</span><span>{{ t('ip.catalog.add') }}</span>
        </button>
      }
    </tohfa-ip-header>

    <div class="ck-filter-shell">
      <div class="ip-toolbar-row">
        <div class="ck-search-box">
          <span class="material-symbols-outlined" aria-hidden="true">search</span>
          <input class="input" type="search" maxlength="120" [placeholder]="t('ip.catalog.search')" [attr.aria-label]="t('ip.catalog.search')" [value]="search()" (input)="search.set(read($event))" />
        </div>
        <label class="ip-status-field">
          <span class="label">{{ t('ip.status') }}</span>
          <select class="select" (change)="pickStatus($event)">
            @for (s of statuses; track s) {
              <option [value]="s" [selected]="s === status()">{{ statusLabel(s) }}</option>
            }
          </select>
        </label>
        <button type="button" class="btn" (click)="reset()">{{ t('ip.reset') }}</button>
      </div>
      <div class="tabs">
        <button type="button" class="tab" [class.active]="status() === 'All'" [attr.aria-pressed]="status() === 'All'" (click)="status.set('All')">{{ t('inputsCatalog.list.tabAll') }}</button>
        <button type="button" class="tab" [class.active]="status() === 'Pending'" [attr.aria-pressed]="status() === 'Pending'" (click)="status.set('Pending')">{{ t('inputsCatalog.list.tabRequests') }}</button>
      </div>
    </div>

    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2>
          <span class="material-symbols-outlined" aria-hidden="true">inventory_2</span>
          <span>{{ t('ip.catalog.title') }}</span>
        </h2>
        <span class="pc-count-pill" aria-live="polite">{{ countLine() }}</span>
      </div>
      <div class="ck-panel-body">
        @if (rows(); as items) {
          @if (items.length === 0) {
            <tohfa-ip-empty icon="inventory_2" [title]="t('inputsCatalog.list.empty')" [body]="t('inputsCatalog.list.emptySub')"></tohfa-ip-empty>
          } @else {
            <div class="pc-cards">
              @for (row of items; track row.id) {
                <article class="card">
                  <div class="pc-card-head">
                    <h2 class="pc-card-title">{{ row.name }}</h2>
                    <span [class]="badgeClass(row)">{{ row.status }}</span>
                  </div>
                  @for (line of lines(row); track $index) {
                    <p class="pc-line">{{ line }}</p>
                  }
                  <div class="pc-card-actions">
                    <button type="button" class="btn btn-sm" (click)="nav.go('input_detail', row.id)">{{ t('ip.action.view') }}</button>
                    @if (row.hasEdit) {
                      <button type="button" class="btn btn-sm" (click)="nav.go('edit_input', row.id)">{{ t('ip.action.edit') }}</button>
                    }
                    <button type="button" class="btn btn-sm" (click)="nav.go('input_detail', row.id)">{{ t('ip.action.history') }}</button>
                  </div>
                </article>
              }
            </div>
          }
          @if (hasMore()) {
            <div class="btn-row"><button type="button" class="btn" [disabled]="loadingMore()" (click)="loadMore()">{{ t('ip.web.loadMore') }}</button></div>
          }
        } @else {
          <tohfa-produce-gate [loading]="!list.error()" [error]="loadError()" (retry)="list.reload()"></tohfa-produce-gate>
        }
      </div>
    </section>
  `,
})
export class InputsCatalogComponent {
  private readonly api = inject(InputsPestService);
  private readonly dialogs = inject(ProduceDialogs);
  private readonly destroyRef = inject(DestroyRef);
  readonly nav = inject(InputsPestNav);
  readonly canManage = inject(InputsPestStore).can(PERM.inputsManage);

  readonly t = ipt;
  readonly read = inputValue;
  readonly statuses = STATUS_FILTERS;
  readonly search = signal('');
  readonly status = signal<InputStatusFilter>('All');
  readonly loadingMore = signal(false);
  private readonly settledSearch = debouncedSearch(this.search);
  private readonly query = computed(() => listInputsQuery(this.status(), this.settledSearch()));

  readonly list = new Resource<CursorPage<ApprovedInputDto>>();
  readonly rows = computed(() => this.list.data()?.items.map((dto) => dtoToRow(dto, this.canManage)));
  readonly hasMore = computed(() => this.list.data()?.page.hasMore === true);
  readonly countLine = computed(() => recordsText(this.rows()?.length, this.hasMore()));
  readonly loadError = computed(() => (this.list.error() === null ? null : produceErrorText(this.list.error())));

  constructor() {
    effect(
      () => {
        const query = this.query();
        this.list.load(JSON.stringify(query), () => this.api.inputs(query));
      },
      { allowSignalWrites: true },
    );
  }

  statusLabel(status: InputStatusFilter): string {
    return ipt(`ip.status.${status}`);
  }

  badgeClass(row: InputRowView): string {
    return row.statusCode === undefined ? 'badge badge-muted' : BADGE_CLASS[row.statusCode];
  }

  /** A farmer request shows when it was asked for and the farmer's note; anything else what it is and its last change. */
  lines(row: InputRowView): string[] {
    if (row.statusCode === 'PENDING') {
      const type = inputTypeKey(row.dto.inputType);
      return [
        ipt('ip.catalog.metaRequest', { code: row.code, type: type === null ? NO_VALUE : ipt(type) }),
        ipt('inputsCatalog.list.requested', { date: row.requestedDate }),
        ipt('inputsCatalog.list.farmerNote', { note: row.referenceNote ?? NO_VALUE }),
      ];
    }
    return [
      ipt('ip.catalog.metaCard', { code: row.code, category: row.category, manufacturer: row.manufacturer }),
      row.referenceNote === undefined
        ? ipt('ip.catalog.updatedCrops', { crops: row.applicableCrops, date: row.updatedDate, by: row.updatedBy })
        : ipt('ip.catalog.updatedNote', { date: row.updatedDate, note: row.referenceNote }),
    ];
  }

  pickStatus(event: Event): void {
    const value = inputValue(event);
    this.status.set(STATUS_FILTERS.find((s) => s === value) ?? 'All');
  }

  reset(): void {
    this.status.set('All');
    this.search.set('');
  }

  loadMore(): void {
    const cursor = this.list.data()?.page.nextCursor;
    if (!cursor || this.loadingMore()) return;
    const query = this.query();
    this.loadingMore.set(true);
    this.api
      .inputs(query, cursor)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (next) => {
          this.loadingMore.set(false);
          // The filter may have changed while this page was on its way.
          if (this.query() === query) this.list.update((shown) => ({ items: [...shown.items, ...next.items], page: next.page }));
        },
        error: (err: unknown) => {
          this.loadingMore.set(false);
          this.dialogs.notice(ipt('ip.catalog.title'), produceErrorText(err), 'error');
        },
      });
  }
}
