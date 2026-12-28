/** Farm Data > Platform Events: the events farmers and customers see. Remove is a real delete, so it asks first. */
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { ProduceDialogs } from './produce-dialogs';
import { AUDIENCE_LABEL, EVENT_TYPE_LABEL, eventWhen } from './produce-event.logic';
import { ProduceGateComponent, ProduceStatsComponent, type ProduceStat } from './produce-parts.component';
import { PERM } from './produce-views.logic';
import { PRODUCE_DASH, countText, eventKpis, formatProduceDate, matchesSearch, produceErrorText, todayInIndia } from './produce.logic';
import { ProduceNav } from './produce.nav';
import { ProduceService } from './produce.service';
import { ProduceStore } from './produce.store';
import { pt } from './produce.strings';
import type { PlatformEventDto } from './produce.types';

@Component({
  selector: 'tohfa-produce-events-tab',
  standalone: true,
  imports: [ProduceStatsComponent, ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    @if (!canManage) {
      <div class="ck-panel"><div class="ck-panel-body"><p class="pc-line">{{ t('produce.cropData.events.noAccess') }}</p></div></div>
    } @else {
      <tohfa-produce-stats [stats]="stats()"></tohfa-produce-stats>
      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">event</span>
            <span>{{ t('produce.cropData.heading.events') }}</span>
          </h2>
          <span class="pc-count-pill">{{ countLabel() }}</span>
        </div>
        <div class="ck-panel-body">
          @if (store.events.data()) {
            @if (cards().length === 0) {
              <p class="pc-line">{{ t(search().trim() !== '' && items().length > 0 ? 'produce.cropData.searchEmpty' : 'produce.cropData.events.empty') }}</p>
            } @else {
              <div class="pc-cards">
                @for (card of cards(); track card.event.id) {
                  <article class="card">
                    <div class="pc-card-head">
                      <h3 class="pc-card-title">{{ card.event.title }}</h3>
                      <span class="badge" [class.badge-ok]="card.event.isPublished" [class.badge-warn]="!card.event.isPublished">{{ t(card.event.isPublished ? 'produce.status.published' : 'produce.status.draft') }}</span>
                    </div>
                    <div>
                      @for (row of card.rows; track row.label) {
                        <div class="kv"><span class="kv-label">{{ row.label }}</span><span class="kv-value">{{ row.value }}</span></div>
                      }
                    </div>
                    <div class="pc-card-actions">
                      <button type="button" class="btn btn-sm" [attr.aria-label]="t('produce.action.view') + ' ' + card.event.title" (click)="show(card.event)">{{ t('produce.action.view') }}</button>
                      <button type="button" class="btn btn-sm" [attr.aria-label]="t('produce.action.edit') + ' ' + card.event.title" (click)="nav.go({ view: 'event_form', id: card.event.id })">{{ t('produce.action.edit') }}</button>
                      <button type="button" class="btn btn-sm btn-danger" [disabled]="saving()" [attr.aria-label]="t('produce.event.remove') + ' ' + card.event.title" (click)="askRemove(card.event)">{{ t('produce.event.remove') }}</button>
                    </div>
                  </article>
                }
              </div>
            }
          } @else {
            <tohfa-produce-gate [loading]="!store.events.error()" [error]="t('produce.cropData.events.loadError')" (retry)="store.events.reload()"></tohfa-produce-gate>
          }
        </div>
      </section>
    }
  `,
})
export class ProduceEventsTabComponent {
  private readonly api = inject(ProduceService);
  private readonly dialogs = inject(ProduceDialogs);
  readonly store = inject(ProduceStore);
  readonly nav = inject(ProduceNav);

  readonly search = input.required<string>();
  readonly t = pt;
  readonly canManage = this.store.can(PERM.events);
  readonly saving = signal(false);

  readonly items = computed(() => this.store.events.data()?.items ?? []);
  readonly cards = computed(() =>
    this.items()
      .filter((e) => matchesSearch(this.search(), e.title, e.id))
      .map((event) => ({
        event,
        rows: [
          { label: pt('produce.event.id'), value: event.id },
          { label: pt('produce.event.type'), value: pt(EVENT_TYPE_LABEL[event.eventType]) },
          { label: pt('produce.event.start'), value: eventWhen(event, event.startTime) },
          { label: pt('produce.event.end'), value: eventWhen(event, event.endTime) },
          { label: pt('produce.event.audience'), value: pt(AUDIENCE_LABEL[event.targetAudience]) },
          { label: pt('produce.field.createdBy'), value: PRODUCE_DASH },
          { label: pt('produce.field.lastUpdated'), value: formatProduceDate(event.updatedAt ?? event.createdAt) },
        ],
      })),
  );
  /** The server's total while only part of the list is loaded and nothing is being searched. */
  readonly countLabel = computed(() => {
    const data = this.store.events.data();
    const partial = data !== undefined && this.search().trim() === '' && data.items.length < data.total;
    return pt('produce.cropData.count.events', { count: data === undefined ? PRODUCE_DASH : partial ? data.total : this.cards().length });
  });
  readonly stats = computed<ProduceStat[]>(() => {
    const data = this.store.events.data();
    const k = data ? eventKpis(data, todayInIndia()) : undefined;
    return [
      { label: pt('produce.kpi.event.total'), value: countText(k?.total), icon: 'event', tone: 'amber' },
      { label: pt('produce.kpi.event.upcoming'), value: countText(k?.upcoming), success: true, icon: 'upcoming', tone: 'ok' },
      { label: pt('produce.kpi.event.published'), value: countText(k?.published), icon: 'public', tone: 'info' },
      { label: pt('produce.kpi.event.draft'), value: countText(k?.draft), icon: 'edit_note', tone: 'warn' },
    ];
  });

  constructor() {
    this.store.loadEvents(true);
  }

  show(event: PlatformEventDto): void {
    this.dialogs.notice(pt('produce.event.detailTitle'), event.title);
  }

  askRemove(event: PlatformEventDto): void {
    this.dialogs.confirm({
      title: pt('produce.event.removeTitle'),
      message: pt('produce.event.removeBody'),
      confirmLabel: pt('produce.event.remove'),
      destructive: true,
      onConfirm: () => this.remove(event.id),
    });
  }

  private remove(id: string): void {
    this.saving.set(true);
    this.api.deleteEvent(id).subscribe({
      next: () => {
        this.saving.set(false);
        this.store.loadEvents(true);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.dialogs.notice(pt('produce.error.title'), produceErrorText(err), 'error');
      },
    });
  }
}
