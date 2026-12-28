/** Farm Data > Diary: the diary activity categories (BR-45, BR-256) with Edit and a confirmed Retire / Activate. */
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { ProduceDialogs } from './produce-dialogs';
import { CHIP_FOLD_COUNT, activitiesCountText, cropsCountText, diaryChipLabel, diaryChips } from './produce-diary.logic';
import { ProduceGateComponent, ProduceStatsComponent, type ProduceStat } from './produce-parts.component';
import { PERM } from './produce-views.logic';
import { PRODUCE_DASH, countText, diaryKpis, diaryRows, produceErrorText, taxonomyName } from './produce.logic';
import { ProduceNav } from './produce.nav';
import { ProduceService } from './produce.service';
import { ProduceStore } from './produce.store';
import { pt } from './produce.strings';
import type { DiaryCategoryWithSubsDto } from './produce.types';

@Component({
  selector: 'tohfa-produce-diary-tab',
  standalone: true,
  imports: [ProduceStatsComponent, ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    @if (!canManage) {
      <div class="ck-panel"><div class="ck-panel-body"><p class="pc-line">{{ t('produce.diary.noAccess') }}</p></div></div>
    } @else {
      <tohfa-produce-stats [stats]="stats()"></tohfa-produce-stats>
      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">menu_book</span>
            <span>{{ t('produce.cropData.heading.diary') }}</span>
          </h2>
          <span class="pc-count-pill">{{ countLabel() }}</span>
        </div>
        <div class="ck-panel-body">
          @if (store.diary.data()) {
            @if (cards().length === 0) {
              <p class="pc-line">{{ t(search().trim() !== '' && categories().length > 0 ? 'produce.cropData.searchEmpty' : 'produce.diary.empty') }}</p>
            } @else {
              <div class="pc-cards">
                @for (card of cards(); track card.category.key) {
                  <article class="card">
                    <div class="pc-card-head">
                      <h3 class="pc-card-title">{{ card.name }}</h3>
                      <span class="badge" [class.badge-ok]="card.active" [class.badge-muted]="!card.active">{{ t(card.active ? 'produce.status.active' : 'produce.status.inactive') }}</span>
                    </div>
                    <p class="pc-line">{{ card.count }}</p>
                    @if (card.chips.length === 0) {
                      <p class="pc-line">{{ t('produce.diary.noSubActivities') }}</p>
                    } @else {
                      <ul class="chips dr-chips">
                        @for (chip of card.chips; track chip.key) {
                          <li class="badge badge-muted" [attr.aria-label]="chip.label">{{ chip.name }}@if (chip.crops) { · {{ chip.crops }} }</li>
                        }
                        @if (card.hidden > 0) {
                          <li>
                            <button type="button" class="link-btn" [attr.aria-expanded]="card.expanded" (click)="toggleChips(card.category.key)">
                              {{ card.expanded ? t('produce.diary.showLess') : t('produce.diary.moreChips', { count: card.hidden }) }}
                            </button>
                          </li>
                        }
                      </ul>
                    }
                    <div class="pc-card-actions">
                      <button type="button" class="btn btn-sm" [attr.aria-label]="t('produce.action.edit') + ' ' + card.name" (click)="nav.go({ view: 'record_form', tab: 'Diary', id: card.category.key })">{{ t('produce.action.edit') }}</button>
                      <button type="button" class="btn btn-sm" [class.btn-danger]="card.active" [disabled]="saving()" [attr.aria-label]="t(card.active ? 'produce.action.retire' : 'produce.action.activate') + ' ' + card.name" (click)="askStatus(card.category)">
                        {{ t(card.active ? 'produce.action.retire' : 'produce.action.activate') }}
                      </button>
                    </div>
                  </article>
                }
              </div>
            }
          } @else {
            <tohfa-produce-gate [loading]="!store.diary.error()" [error]="t('produce.diary.loadError')" (retry)="store.diary.reload()"></tohfa-produce-gate>
          }
        </div>
      </section>
    }
  `,
  styles: ['.dr-chips { list-style: none; margin: 0; padding: 0; align-items: center; }', '.dr-chips .badge { white-space: normal; }'],
})
export class ProduceDiaryTabComponent {
  private readonly api = inject(ProduceService);
  private readonly dialogs = inject(ProduceDialogs);
  readonly store = inject(ProduceStore);
  readonly nav = inject(ProduceNav);

  readonly search = input.required<string>();
  readonly t = pt;
  readonly canManage = this.store.can(PERM.diary);
  readonly saving = signal(false);
  private readonly expanded = signal<ReadonlySet<string>>(new Set());

  readonly categories = computed(() => this.store.diary.data()?.categories ?? []);
  readonly cards = computed(() => {
    const byKey = new Map(this.categories().map((c) => [c.key, c]));
    const cropNames = new Map((this.store.crops.data()?.items ?? []).map((c) => [c.id, c.name]));
    return diaryRows(this.categories(), this.search()).flatMap((row) => {
      const category = byKey.get(row.key);
      if (category === undefined) return [];
      const chips = diaryChips(category).map((c) => ({ ...c, label: diaryChipLabel(c, cropNames), crops: c.cropIds.length === 0 ? '' : cropsCountText(c.cropIds.length) }));
      const expanded = this.expanded().has(row.key);
      return [{
        category,
        name: row.name,
        active: row.isActive,
        count: activitiesCountText(chips.length),
        chips: expanded ? chips : chips.slice(0, CHIP_FOLD_COUNT),
        hidden: Math.max(0, chips.length - CHIP_FOLD_COUNT),
        expanded,
      }];
    });
  });
  readonly countLabel = computed(() => pt('produce.cropData.count.categories', { count: this.store.diary.data() ? this.cards().length : PRODUCE_DASH }));
  readonly stats = computed<ProduceStat[]>(() => {
    const k = this.store.diary.data() ? diaryKpis(this.categories()) : undefined;
    return [
      { label: pt('produce.kpi.diary.total'), value: countText(k?.total), icon: 'menu_book', tone: 'amber' },
      { label: pt('produce.kpi.diary.active'), value: countText(k?.active), success: true, icon: 'check_circle', tone: 'ok' },
      { label: pt('produce.kpi.diary.subActivities'), value: countText(k?.subActivities), icon: 'checklist', tone: 'info' },
      { label: pt('produce.kpi.diary.retired'), value: countText(k?.retired), icon: 'pause_circle', tone: 'warn' },
    ];
  });

  constructor() {
    this.store.loadDiary(true);
    // Only for the names in a chip's label; without the permission the label says how many crops.
    this.store.loadCrops();
  }

  toggleChips(key: string): void {
    this.expanded.update((keys) => {
      const next = new Set(keys);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  askStatus(category: DiaryCategoryWithSubsDto): void {
    const activate = category.isActive !== true;
    const name = taxonomyName(category.name, category.key);
    this.dialogs.confirm({
      title: pt(activate ? 'produce.diary.activateTitle' : 'produce.diary.retireTitle'),
      message: pt(activate ? 'produce.diary.activateBody' : 'produce.diary.retireBody', { name }),
      confirmLabel: pt(activate ? 'produce.action.activate' : 'produce.action.retire'),
      destructive: !activate,
      onConfirm: () => this.setStatus(category.key, activate, name),
    });
  }

  private setStatus(key: string, activate: boolean, name: string): void {
    this.saving.set(true);
    this.api.updateDiaryCategory(key, { isActive: activate }).subscribe({
      next: () => {
        this.saving.set(false);
        this.store.loadDiary(true);
        this.dialogs.notice(
          pt(activate ? 'produce.diary.activatedDoneTitle' : 'produce.diary.retiredDoneTitle'),
          pt(activate ? 'produce.diary.activatedDoneBody' : 'produce.diary.retiredDoneBody', { name }),
          'success',
        );
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.store.loadDiary(true);
        this.dialogs.notice(pt('produce.error.title'), produceErrorText(err), 'error');
      },
    });
  }
}
