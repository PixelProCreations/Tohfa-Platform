/**
 * `view=application_guides`: the application and treatment guides (BR-309). View and Version History are notices only,
 * as on mobile. The pest names come from one list load that includes retired entries.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { ProduceGateComponent } from '../produce/produce-parts.component';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import {
  activeTogglePayload,
  filterGuides,
  guideHistoryLines,
  guideListQuery,
  pestListQuery,
  toGuideCard,
  type GuideCard,
  type LibraryStatus,
} from './inputs-pest-library.logic';
import { InputsPestEmptyComponent, InputsPestHeaderComponent } from './inputs-pest-parts.component';
import { InputsPestToolbarComponent } from './inputs-pest-toolbar.component';
import { PERM } from './inputs-pest-views.logic';
import { InputsPestNav } from './inputs-pest.nav';
import { InputsPestService } from './inputs-pest.service';
import { InputsPestStore } from './inputs-pest.store';
import { ipt } from './inputs-pest.strings';
import type { CursorPage, PestLibraryItem, TreatmentGuideView } from './inputs-pest.types';

@Component({
  selector: 'tohfa-inputs-guides',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestEmptyComponent, InputsPestToolbarComponent, ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'],
  template: `
    <tohfa-ip-header icon="menu_book" [title]="t('ip.guides.title')" [subtitle]="subtitle()">
      @if (canManage) {
        <button type="button" class="btn btn-primary" (click)="nav.go('add_guide')">
          <span class="material-symbols-outlined" aria-hidden="true">add</span><span>{{ t('ip.guide.add') }}</span>
        </button>
      }
    </tohfa-ip-header>
    <tohfa-ip-toolbar [placeholder]="t('ip.pest.search')" [(search)]="search" [(status)]="status" [(includeRetired)]="includeRetired"></tohfa-ip-toolbar>

    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2>
          <span class="material-symbols-outlined" aria-hidden="true">menu_book</span>
          <span>{{ t('ip.guides.title') }}</span>
        </h2>
        @if (cards()) {
          <span class="pc-count-pill" aria-live="polite">{{ countLine() }}</span>
        }
      </div>
      <div class="ck-panel-body">
        @if (cards()) {
          @if (shown().length === 0) {
            <tohfa-ip-empty icon="menu_book" [title]="t('ip.guides.empty')" [body]="t('ip.guides.emptySub')"></tohfa-ip-empty>
          } @else {
            <div class="pc-cards">
              @for (card of shown(); track card.id) {
                <article class="card">
                  <div class="pc-card-head">
                    <h2 class="pc-card-title">{{ card.title }}</h2>
                    <span class="badge" [class.badge-ok]="card.isActive" [class.badge-muted]="!card.isActive">{{ card.badge }}</span>
                  </div>
                  <p class="pc-line">{{ card.metaLine }}</p>
                  <div class="pc-card-actions">
                    <button type="button" class="btn btn-sm" (click)="view(card)">{{ t('ip.action.view') }}</button>
                    <button type="button" class="btn btn-sm" (click)="history(card)">{{ t('ip.guides.versionHistory') }}</button>
                    @if (canManage) {
                      <button type="button" class="btn btn-sm" (click)="nav.go('edit_guide', card.id)">{{ t('ip.action.edit') }}</button>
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
export class InputsGuidesComponent {
  private readonly api = inject(InputsPestService);
  private readonly dialogs = inject(ProduceDialogs);
  readonly nav = inject(InputsPestNav);
  readonly canManage = inject(InputsPestStore).can(PERM.pestManage);

  readonly t = ipt;
  readonly search = signal('');
  readonly status = signal<LibraryStatus>('All');
  readonly includeRetired = signal(false);
  readonly busy = signal(false);

  readonly list = new Resource<CursorPage<TreatmentGuideView>>();
  private readonly pests = new Resource<CursorPage<PestLibraryItem>>();
  readonly cards = computed(() => {
    const names = new Map((this.pests.data()?.items ?? []).map((p) => [p.id, p.name]));
    const unknown = ipt(this.pests.loading() ? 'pestCatalog.picker.loading' : 'pestCatalog.guide.pestNotListed');
    return this.list.data()?.items.map((guide) => toGuideCard(guide, (id) => names.get(id) ?? unknown));
  });
  readonly shown = computed(() => filterGuides(this.cards() ?? [], this.search(), this.status()));
  readonly subtitle = computed(() => {
    const count = this.cards()?.length;
    if (count === undefined) return null;
    return count === 1 ? ipt('ip.guides.subOne') : ipt('ip.guides.subMany', { count });
  });
  readonly countLine = computed(() => {
    const count = this.shown().length;
    return count === 1 ? ipt('ip.guides.recordOne') : ipt('ip.guides.recordMany', { count });
  });
  readonly loadError = computed(() => (this.list.error() === null ? null : produceErrorText(this.list.error())));

  constructor() {
    this.pests.load('names', () => this.api.pests(pestListQuery(true)));
    effect(
      () => {
        const query = guideListQuery(this.includeRetired());
        this.list.load(JSON.stringify(query), () => this.api.guides(query));
      },
      { allowSignalWrites: true },
    );
  }

  view(card: GuideCard): void {
    this.dialogs.notice(card.title, ipt('ip.guides.viewing', { name: card.linkedItem }));
  }

  history(card: GuideCard): void {
    this.dialogs.notice(ipt('ip.guides.versionHistory'), guideHistoryLines(card).join('\n'));
  }

  toggle(card: GuideCard): void {
    const active = card.isActive;
    this.dialogs.confirm({
      title: ipt(active ? 'pestCatalog.retire.guideTitle' : 'pestCatalog.reactivate.guideTitle', { name: card.title }),
      message: ipt(active ? 'pestCatalog.retire.guideBody' : 'pestCatalog.reactivate.guideBody'),
      confirmLabel: ipt(active ? 'pestCatalog.action.retire' : 'pestCatalog.action.reactivate'),
      destructive: active,
      onConfirm: () => {
        if (this.busy()) return;
        this.busy.set(true);
        this.api.updateGuide(card.id, activeTogglePayload(active)).subscribe({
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
