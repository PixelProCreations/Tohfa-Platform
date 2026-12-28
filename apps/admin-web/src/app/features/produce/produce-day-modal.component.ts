/**
 * One calendar day: its events as cards, with a Load more. Like mobile, richer rows arrive afterwards from GET
 * /admin/produce/records/{id} (per record) and, for a farm activity and with farmer.profile.view_all, GET
 * /admin/farmers/{farmerId}/diary/entries/{entryId}; a failure of either adds nothing and says nothing.
 *
 * BR-16 note: this shows the farmer, farm and field names the mobile admin popup shows, and nothing more.
 */
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, Output, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { tap } from 'rxjs';
import { ProduceModalComponent } from './produce-modal.component';
import { activityFieldRows, dayEventRows } from './produce-records.logic';
import { PERM } from './produce-views.logic';
import { formatProduceDate, produceErrorText, produceEventTitle, produceEventTypeKey } from './produce.logic';
import { Resource } from './produce.resource';
import { ProduceService } from './produce.service';
import { ProduceStore } from './produce.store';
import { pt } from './produce.strings';
import type {
  AdminDiaryEntryDetailDto,
  ProduceCalendarEventDto,
  ProduceCalendarEventPage,
  ProduceEventType,
  ProduceFilters,
  ProduceRecordDetailDto,
  ProduceRecordSummaryDto,
} from './produce.types';

const MARK: Readonly<Partial<Record<ProduceEventType, string>>> = { PLANTING: 'planting', GROWTH_STAGE: 'growthStage', HARVEST: 'harvest', ACTIVITY: 'activity' };

@Component({
  selector: 'tohfa-produce-day-modal',
  standalone: true,
  imports: [ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css', './produce-calendar.css'],
  template: `
    <tohfa-produce-modal [title]="title" [subtitle]="count()" [wide]="true" (closed)="closed.emit()">
      @if (events.data(); as page) {
        @for (card of cards(); track $index) {
          <article class="card cal-event">
            <div class="cal-event-head">
              <span class="cal-event-title"><span class="cal-dot" [attr.data-mark]="card.mark" aria-hidden="true"></span>{{ card.title }}</span>
              <span class="badge badge-ok">{{ t('produce.event.recorded') }}</span>
            </div>
            <p class="pc-line">{{ card.type }} · {{ card.date }}</p>
            <div class="divider"></div>
            @for (row of card.rows; track row.label) {
              <div class="kv"><span class="kv-label">{{ row.label }}</span><span class="kv-value">{{ row.value }}</span></div>
            }
            @for (row of card.fields; track $index) {
              <div class="kv"><span class="kv-label">{{ row.label }}</span><span class="kv-value">{{ row.value }}</span></div>
            }
          </article>
        } @empty {
          <p class="state-subtitle">{{ t('produce.calendar.noEvents') }}</p>
        }
        @if (page.page.hasMore) {
          <div class="btn-row">
            <button type="button" class="btn" [disabled]="loadingMore()" (click)="loadMore()">{{ t('stockShared.loadMore') }}</button>
          </div>
        }
      } @else if (events.error()) {
        <p class="ck-note ck-note-error" role="alert">{{ errorText() }}</p>
        <button type="button" class="btn" (click)="events.reload()">{{ t('async.retry') }}</button>
      } @else {
        <p class="state-subtitle" role="status">{{ t('async.loading') }}</p>
      }
    </tohfa-produce-modal>
  `,
})
export class ProduceDayModalComponent implements OnInit {
  private readonly api = inject(ProduceService);
  private readonly store = inject(ProduceStore);
  private readonly destroyRef = inject(DestroyRef);

  @Input({ required: true }) date = '';
  @Input({ required: true }) filters: ProduceFilters = {};
  /** The records the calendar already holds, for rows that need no extra call. */
  @Input() records: readonly ProduceRecordSummaryDto[] = [];
  @Output() readonly closed = new EventEmitter<void>();

  readonly t = pt;
  title = '';
  readonly events = new Resource<ProduceCalendarEventPage>();
  readonly loadingMore = signal(false);
  private readonly details = signal<ReadonlyMap<string, ProduceRecordDetailDto>>(new Map());
  private readonly diary = signal<ReadonlyMap<string, AdminDiaryEntryDetailDto>>(new Map());
  private readonly asked = new Set<string>();

  readonly errorText = computed(() => produceErrorText(this.events.error()));
  readonly count = computed(() => {
    const n = this.events.data()?.items.length ?? 0;
    return n === 0 ? null : n === 1 ? pt('produce.calendar.eventSingle') : pt('produce.calendar.eventsCount', { count: n });
  });
  readonly cards = computed(() =>
    (this.events.data()?.items ?? []).map((item) => {
      const diary = item.activity ? this.diary().get(item.activity.id) : undefined;
      return {
        mark: MARK[item.eventType] ?? null,
        title: produceEventTitle(item),
        type: pt(produceEventTypeKey(item.eventType)),
        date: formatProduceDate(item.date),
        rows: dayEventRows(item, this.records.find((r) => r.id === item.record.id), this.details().get(item.record.id), diary),
        fields: activityFieldRows(diary),
      };
    }),
  );

  ngOnInit(): void {
    this.title = formatProduceDate(this.date);
    this.events.load(this.date, () => this.page());
  }

  loadMore(): void {
    const cursor = this.events.data()?.page.nextCursor;
    if (!cursor || this.loadingMore()) return;
    this.loadingMore.set(true);
    this.page(cursor).subscribe({
      next: (next) => {
        this.events.update((cur) => ({ items: [...cur.items, ...next.items], page: next.page }));
        this.loadingMore.set(false);
      },
      error: () => this.loadingMore.set(false),
    });
  }

  private page(cursor?: string) {
    return this.api.calendarEvents(this.date, this.filters, cursor).pipe(
      takeUntilDestroyed(this.destroyRef),
      tap((page) => this.enrich(page.items)),
    );
  }

  private enrich(items: readonly ProduceCalendarEventDto[]): void {
    for (const item of items) {
      const recordId = item.record.id;
      if (this.first(`record:${recordId}`)) {
        this.api.record(recordId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
          next: (detail) => this.details.update((m) => new Map(m).set(recordId, detail)),
          error: () => undefined,
        });
      }
      const entryId = item.eventType === 'ACTIVITY' ? item.activity?.id : undefined;
      if (entryId !== undefined && this.store.can(PERM.farmers) && this.first(`entry:${entryId}`)) {
        this.api.diaryEntry(item.record.farmer.id, entryId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
          next: (entry) => this.diary.update((m) => new Map(m).set(entryId, entry)),
          error: () => undefined,
        });
      }
    }
  }

  private first(key: string): boolean {
    if (this.asked.has(key)) return false;
    this.asked.add(key);
    return true;
  }
}
