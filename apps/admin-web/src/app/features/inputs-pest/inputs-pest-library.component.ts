/** `view=pest_library`: the pest and disease library (BR-308). Retire / reactivate is a confirmed PATCH; there is no delete. */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { ProduceGateComponent } from '../produce/produce-parts.component';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import { activeTogglePayload, filterPests, pestHistoryLines, pestListQuery, toPestCard, type LibraryStatus, type PestCard } from './inputs-pest-library.logic';
import { InputsPestEmptyComponent, InputsPestHeaderComponent } from './inputs-pest-parts.component';
import { InputsPestToolbarComponent } from './inputs-pest-toolbar.component';
import { PERM } from './inputs-pest-views.logic';
import { InputsPestNav } from './inputs-pest.nav';
import { InputsPestService } from './inputs-pest.service';
import { InputsPestStore } from './inputs-pest.store';
import { ipt } from './inputs-pest.strings';
import type { CursorPage, PestLibraryItem } from './inputs-pest.types';

@Component({
  selector: 'tohfa-inputs-pest-library',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestEmptyComponent, InputsPestToolbarComponent, ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'],
  template: `
    <tohfa-ip-header icon="bug_report" [title]="t('ip.home.library')">
      @if (canManage) {
        <button type="button" class="btn btn-primary" (click)="nav.go('add_pest')">
          <span class="material-symbols-outlined" aria-hidden="true">add</span><span>{{ t('ip.pest.add') }}</span>
        </button>
      }
    </tohfa-ip-header>
    <tohfa-ip-toolbar [placeholder]="t('ip.pest.search')" [(search)]="search" [(status)]="status" [(includeRetired)]="includeRetired"></tohfa-ip-toolbar>

    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2>
          <span class="material-symbols-outlined" aria-hidden="true">bug_report</span>
          <span>{{ t('ip.home.library') }}</span>
        </h2>
        @if (cards(); as all) {
          <span class="pc-count-pill" aria-live="polite">{{ t('ip.pest.records', { count: shown().length }) }}</span>
        }
      </div>
      <div class="ck-panel-body">
        @if (cards(); as all) {
          @if (all.length === 0) {
            <tohfa-ip-empty icon="bug_report" [title]="t('pestCatalog.list.empty.title')" [body]="t('pestCatalog.list.empty.subtitle')"></tohfa-ip-empty>
          } @else if (shown().length === 0) {
            <tohfa-ip-empty icon="search_off" [title]="t('pestCatalog.list.empty.filtered')"></tohfa-ip-empty>
          } @else {
            <div class="pc-cards">
              @for (card of shown(); track card.id) {
                <article class="card">
                  <div class="pc-card-head">
                    <h2 class="pc-card-title">{{ card.name }}</h2>
                    <span class="badge" [class.badge-ok]="card.isActive" [class.badge-muted]="!card.isActive">{{ card.badge }}</span>
                  </div>
                  @if (card.scientificName) {
                    <p class="pc-line ip-italic">{{ card.scientificName }}</p>
                  }
                  <p class="pc-line">{{ card.metaLine }}</p>
                  <div class="pc-card-actions">
                    <button type="button" class="btn btn-sm" (click)="view(card)">{{ t('ip.action.view') }}</button>
                    @if (canManage) {
                      <button type="button" class="btn btn-sm" (click)="nav.go('edit_pest', card.id)">{{ t('ip.action.edit') }}</button>
                    }
                    <button type="button" class="btn btn-sm" (click)="history(card)">{{ t('ip.action.history') }}</button>
                    @if (canManage) {
                      <button type="button" class="btn btn-sm" [disabled]="busy()" (click)="toggle(card)">{{ t(card.isActive ? 'pestCatalog.action.retire' : 'pestCatalog.action.reactivate') }}</button>
                    }
                  </div>
                </article>
              }
            </div>
          }
        } @else {
          <tohfa-produce-gate [loading]="!list.error()" [error]="loadError()" (retry)="list.reload()"></tohfa-produce-gate>
        }
      </div>
    </section>
  `,
})
export class InputsPestLibraryComponent {
  private readonly api = inject(InputsPestService);
  private readonly dialogs = inject(ProduceDialogs);
  readonly nav = inject(InputsPestNav);
  readonly canManage = inject(InputsPestStore).can(PERM.pestManage);

  readonly t = ipt;
  readonly search = signal('');
  readonly status = signal<LibraryStatus>('All');
  readonly includeRetired = signal(false);
  readonly busy = signal(false);

  readonly list = new Resource<CursorPage<PestLibraryItem>>();
  readonly cards = computed(() => this.list.data()?.items.map(toPestCard));
  readonly shown = computed(() => filterPests(this.cards() ?? [], this.search(), this.status()));
  readonly loadError = computed(() => (this.list.error() === null ? null : produceErrorText(this.list.error())));

  constructor() {
    effect(
      () => {
        const query = pestListQuery(this.includeRetired());
        this.list.load(JSON.stringify(query), () => this.api.pests(query));
      },
      { allowSignalWrites: true },
    );
  }

  view(card: PestCard): void {
    this.dialogs.notice(card.name, [card.scientificName, card.metaLine].filter((line) => line !== '').join('\n'));
  }

  history(card: PestCard): void {
    this.dialogs.notice(ipt('ip.pest.historyTitle', { name: card.name }), pestHistoryLines(card.raw).join('\n'));
  }

  toggle(card: PestCard): void {
    const active = card.isActive;
    this.dialogs.confirm({
      title: ipt(active ? 'pestCatalog.retire.pestTitle' : 'pestCatalog.reactivate.pestTitle', { name: card.name }),
      message: ipt(active ? 'pestCatalog.retire.pestBody' : 'pestCatalog.reactivate.pestBody'),
      confirmLabel: ipt(active ? 'pestCatalog.action.retire' : 'pestCatalog.action.reactivate'),
      destructive: active,
      onConfirm: () => {
        if (this.busy()) return;
        this.busy.set(true);
        this.api.updatePest(card.id, activeTogglePayload(active)).subscribe({
          next: () => {
            this.busy.set(false);
            this.list.reload();
          },
          error: (err: unknown) => {
            this.busy.set(false);
            this.dialogs.notice(ipt('pestCatalog.error.saveTitle'), produceErrorText(err), 'error');
          },
        });
      },
    });
  }
}
