/**
 * Community & Knowledge view `knowledge_library` (mobile KnowledgeLibraryScreen.tsx, origin/Dev).
 *
 * Five tabs, only the open one fetches (BR-59l / BR-59n / BR-59s):
 *   Articles / Videos / Trainings / Groups  GET /admin/learning/{type}   (learning.admin.manage)
 *   Communities                             GET /admin/communities      (community.group.moderate)
 * The search box is the server's `q` (sent only when 1..80 characters); the type / status chips
 * narrow the LOADED rows of the four content tabs. The count is the open tab's server `total`.
 * A row opens content_pending_review for a reviewer when it is PENDING_REVIEW, else
 * content_item_detail, carrying kind + id; a community opens community_details. Trainings are
 * listed and opened like the rest; nothing here creates one (mobile has no create-training).
 * Mobile's screen draws no Add video / Create content button (the flow passes the callbacks, the
 * screen never renders them), so none is drawn here.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal, type OnDestroy, type OnInit } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { communityRow, type CommunityRowView } from './communities.logic';
import { PagedList } from './community-content.data';
import {
  LIBRARY_STATUS_FILTERS,
  LIBRARY_TABS,
  LIBRARY_TYPE_FILTERS,
  asyncViewState,
  filterLibraryRows,
  libraryFiltersActive,
  libraryRowTarget,
  libraryTabAllowed,
  typeBadgeLabel,
  type LibraryStatusFilter,
  type LibraryTab,
  type LibraryTypeFilter,
} from './community-content.logic';
import { COMMUNITY_CONTENT_STRINGS } from './community-content.strings';
import {
  articleRow,
  canReviewLearning,
  groupLibraryRow,
  searchParam,
  totalText,
  trainingRow,
  videoRow,
  type Can,
  type LibraryRowView,
} from './community.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS, ct } from './community.strings';
import type { CommunityDto, LearningArticleSummaryDto, LearningGroupDto, LearningTrainingDto, LearningVideoDto } from './community.types';

/** Typing settles before the server is asked (mobile re-queries per keystroke; this only batches them). */
const SEARCH_SETTLE_MS = 300;

@Component({
  selector: 'tohfa-ck-knowledge-library',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  styles: [
    `
      .search-row {
        display: flex;
        gap: var(--space-10);
        align-items: center;
      }
      .row-badges {
        display: inline-flex;
        gap: var(--space-6);
        flex-wrap: wrap;
        align-items: center;
      }
      .lib-filter-label {
        margin: var(--space-12) 0 var(--space-6);
      }
    `,
  ],
  template: `
    <div class="ck-filter-shell">
      <div class="search-row">
        <label class="ck-search-box">
          <span class="material-symbols-outlined" aria-hidden="true">search</span>
          <input
            class="input"
            type="search"
            [placeholder]="c.librarySearch"
            [attr.aria-label]="c.librarySearch"
            [value]="search()"
            (input)="onSearch($any($event.target).value)"
          />
        </label>
        <button
          type="button"
          class="btn"
          [class.active]="filtersActive()"
          [attr.aria-label]="c.libraryFilterButton"
          (click)="filterOpen.set(true)"
        >
          <span class="material-symbols-outlined" aria-hidden="true">tune</span>
          <span>{{ c.libraryFilterButton }}</span>
        </button>
      </div>

      <div class="tabs" role="tablist">
        <button
          *ngFor="let tab of tabs"
          type="button"
          role="tab"
          class="tab"
          [class.active]="activeTab() === tab.id"
          [attr.aria-selected]="activeTab() === tab.id"
          (click)="selectTab(tab.id)"
        >
          {{ tab.label }}
        </button>
      </div>
    </div>

    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">menu_book</span>{{ activeTab() }}</h2>
        <span class="badge badge-muted">{{ countText() }}</span>
      </div>

      <div *ngIf="state() !== 'ready'" class="ck-panel-body">
        <tohfa-customer-state
          *ngIf="state() === 'denied'"
          kind="empty"
          icon="lock"
          [title]="s['community.denied.title']"
          [subtitle]="s['community.denied.subtitle']"
        ></tohfa-customer-state>
        <tohfa-customer-state *ngIf="state() === 'loading'" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state
          *ngIf="state() === 'error'"
          kind="error"
          [message]="errorText()"
          (retry)="reloadActive()"
        ></tohfa-customer-state>
        <tohfa-customer-state
          *ngIf="state() === 'empty'"
          kind="empty"
          [title]="isCommunitiesTab() ? s['community.empty.communities'] : s['community.empty.library']"
        ></tohfa-customer-state>
      </div>

      <div *ngIf="state() === 'ready'" class="ck-panel-flush-rows">
        <ng-container *ngIf="isCommunitiesTab(); else contentRows">
          <button *ngFor="let row of communityRows(); trackBy: trackCommunity" type="button" class="click-row" (click)="openCommunity(row)">
            <span class="ck-row-main">
              <span class="row-between">
                <span class="name">{{ row.name }}</span>
                <span class="badge" [ngClass]="'badge-' + row.status">{{ row.statusText }}</span>
              </span>
              <span class="meta">{{ row.subtitle }}</span>
            </span>
            <span class="material-symbols-outlined ck-row-chevron" aria-hidden="true">chevron_right</span>
          </button>
        </ng-container>
        <ng-template #contentRows>
          <button *ngFor="let row of filteredRows(); trackBy: trackRow" type="button" class="click-row" (click)="openRow(row)">
            <span class="ck-row-main">
              <span class="row-between">
                <span class="name">{{ row.title }}</span>
                <span class="row-badges">
                  <span class="badge badge-type">{{ badgeLabel(row) }}</span>
                  <span class="badge" [ngClass]="'badge-' + row.status">{{ row.statusText }}</span>
                </span>
              </span>
              <span class="meta">{{ row.subtitle }}</span>
            </span>
            <span class="material-symbols-outlined ck-row-chevron" aria-hidden="true">chevron_right</span>
          </button>
        </ng-template>
        <div *ngIf="activeList().hasMore()" class="ck-panel-body">
          <div class="btn-row">
            <button type="button" class="btn" [disabled]="activeList().loadingMore()" (click)="activeList().loadMore()">
              {{ s['community.loadMore'] }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <div *ngIf="filterOpen()" class="ck-overlay" (click)="filterOpen.set(false)">
      <div class="ck-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="ck-dialog-head">
          <h2>{{ c.libraryFilterTitle }}</h2>
          <button type="button" class="ck-dialog-close" [attr.aria-label]="s['community.action.cancel']" (click)="filterOpen.set(false)">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <p class="label lib-filter-label">{{ c.libraryFilterType }}</p>
        <div class="chips">
          <button
            *ngFor="let f of typeFilters"
            type="button"
            class="chip"
            [class.selected]="filterType() === f.value"
            (click)="filterType.set(f.value)"
          >
            {{ f.label }}
          </button>
        </div>
        <p class="label lib-filter-label">{{ c.libraryFilterStatus }}</p>
        <div class="chips">
          <button
            *ngFor="let f of statusFilters"
            type="button"
            class="chip"
            [class.selected]="filterStatus() === f.value"
            (click)="filterStatus.set(f.value)"
          >
            {{ f.label }}
          </button>
        </div>
        <div class="btn-row">
          <button type="button" class="btn" (click)="resetFilters()">{{ c.libraryReset }}</button>
          <button type="button" class="btn btn-primary" (click)="filterOpen.set(false)">{{ c.libraryApply }}</button>
        </div>
      </div>
    </div>
  `,
})
export class KnowledgeLibraryComponent implements OnInit, OnDestroy {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  readonly s = COMMUNITY_STRINGS;
  readonly c = COMMUNITY_CONTENT_STRINGS;
  readonly tabs = LIBRARY_TABS;
  readonly typeFilters = LIBRARY_TYPE_FILTERS;
  readonly statusFilters = LIBRARY_STATUS_FILTERS;

  private readonly can: Can = (code) => this.rbac.can(code);
  private readonly canReview = canReviewLearning(this.can);

  readonly activeTab = signal<LibraryTab>('Articles');
  readonly search = signal('');
  readonly filterOpen = signal(false);
  readonly filterType = signal<LibraryTypeFilter>('All');
  readonly filterStatus = signal<LibraryStatusFilter>('All');
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  /** The server `q`, or nothing (blank, or over 80 characters). */
  private q(): { q?: string } {
    const q = searchParam(this.search());
    return q === undefined ? {} : { q };
  }

  private readonly lists = {
    Articles: new PagedList<LearningArticleSummaryDto>((page) => this.api.listArticles({ ...this.q(), page })),
    Videos: new PagedList<LearningVideoDto>((page) => this.api.listVideos({ ...this.q(), page })),
    Trainings: new PagedList<LearningTrainingDto>((page) => this.api.listTrainings({ ...this.q(), page })),
    Groups: new PagedList<LearningGroupDto>((page) => this.api.listGroups({ ...this.q(), page })),
    Communities: new PagedList<CommunityDto>((page) => this.api.listCommunities({ ...this.q(), page })),
  } as const;

  readonly activeList = computed((): PagedList<unknown> => this.lists[this.activeTab()]);
  readonly isCommunitiesTab = computed(() => this.activeTab() === 'Communities');
  readonly tabAllowed = computed(() => libraryTabAllowed(this.activeTab(), this.can));
  readonly filtersActive = computed(() => libraryFiltersActive(this.filterType(), this.filterStatus()));

  readonly rows = computed((): LibraryRowView[] => {
    switch (this.activeTab()) {
      case 'Articles':
        return this.lists.Articles.items().map(articleRow);
      case 'Videos':
        return this.lists.Videos.items().map(videoRow);
      case 'Trainings':
        return this.lists.Trainings.items().map(trainingRow);
      case 'Groups':
        return this.lists.Groups.items().map(groupLibraryRow);
      default:
        return [];
    }
  });
  readonly filteredRows = computed(() => filterLibraryRows(this.rows(), this.filterType(), this.filterStatus()));
  readonly communityRows = computed(() => this.lists.Communities.items().map((dto, i) => communityRow(dto, i)));

  readonly countText = computed(() => ct('community.library.count', { total: totalText(this.activeList().total()) }));

  readonly state = computed(() => {
    if (!this.tabAllowed()) return 'denied' as const;
    const list = this.activeList();
    return asyncViewState({
      loading: list.loading(),
      error: list.error(),
      count: this.isCommunitiesTab() ? this.communityRows().length : this.filteredRows().length,
    });
  });
  readonly errorText = computed(() => errorMessage(this.activeList().error()));

  ngOnInit(): void {
    this.reloadActive();
  }

  ngOnDestroy(): void {
    if (this.searchTimer !== undefined) clearTimeout(this.searchTimer);
    for (const list of Object.values(this.lists)) list.destroy();
  }

  selectTab(tab: LibraryTab): void {
    if (tab === this.activeTab()) return;
    this.activeTab.set(tab);
    this.reloadActive();
  }

  onSearch(value: string): void {
    this.search.set(value);
    if (this.searchTimer !== undefined) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.reloadActive(), SEARCH_SETTLE_MS);
  }

  /** Only the open tab asks, and only with its permission (mobile `enabled`). */
  reloadActive(): void {
    const list = this.activeList();
    if (this.tabAllowed()) list.reload();
    else list.clear();
  }

  resetFilters(): void {
    this.filterType.set('All');
    this.filterStatus.set('All');
    this.filterOpen.set(false);
  }

  openRow(row: LibraryRowView): void {
    this.nav.go(libraryRowTarget(row, this.canReview));
  }

  openCommunity(row: CommunityRowView): void {
    this.nav.go({ view: 'community_details', community: row.id });
  }

  badgeLabel(row: LibraryRowView): string {
    return typeBadgeLabel(row.typeBadge);
  }

  trackRow(_: number, row: LibraryRowView): string {
    return `${row.kind}:${row.id}`;
  }

  trackCommunity(_: number, row: CommunityRowView): string {
    return row.id;
  }
}
