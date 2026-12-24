/**
 * Community & Knowledge view `all_communities` (mobile CommunitiesListScreen.tsx, origin/Dev).
 *
 * GET /admin/communities (BR-59s, community.group.moderate): the server searches (`q`) and filters
 * by archive state (`isArchived`); the cards, the "N communities (M active)" caption and the async
 * states all come from that one paged list. M is derived from the loaded rows, so it stays the dash
 * until every page is in (countLoadedWhere).
 *
 * Filter dialog: the Status chips apply at once (as on mobile; Apply only closes, Reset returns to
 * All and closes). Membership and Discoverability have no field on a community: drawn, disabled.
 * Per-card menu: View Details, Edit community, Create post, exactly mobile's three rows (there is no
 * deactivate on mobile's list). Create community is mobile's header "+".
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal, type OnDestroy, type OnInit } from '@angular/core';
import { CcStateComponent } from './community-communities-parts.component';
import {
  DISCOVERABILITY_FILTERS,
  MEMBERSHIP_FILTERS,
  STATUS_FILTERS,
  canModerateCommunities,
  communitiesListParams,
  listThumb,
  sectionState,
  type StatusFilter,
} from './community-communities.logic';
import { NumberedPager } from './community-communities.pager';
import { COMMUNITIES_STRINGS } from './community-communities.strings';
import { communityCountText, communityRow } from './communities.logic';
import { countLoadedWhere } from './community.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS } from './community.strings';
import type { CommunityDto } from './community.types';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';

/** Wait this long after the last keystroke before searching (mobile queries per keystroke). */
const SEARCH_DEBOUNCE_MS = 300;

@Component({
  selector: 'tohfa-ck-communities-list',
  standalone: true,
  imports: [CommonModule, CcStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css', './community-communities.css'],
  template: `
    <div class="ck-toolbar-card">
      <label class="ck-search-box">
        <span class="material-symbols-outlined" aria-hidden="true">search</span>
        <input
          class="input"
          type="search"
          [placeholder]="c.LIST_SEARCH_PLACEHOLDER"
          [attr.aria-label]="c.LIST_SEARCH_PLACEHOLDER"
          [value]="search()"
          (input)="onSearch($any($event.target).value)"
        />
      </label>
      <div class="row">
        <button
          type="button"
          class="btn"
          [class.active]="status() !== 'All'"
          [attr.aria-label]="c.LIST_FILTER_A11Y"
          [title]="c.LIST_FILTER_A11Y"
          (click)="filterOpen.set(true)"
        >
          <span class="material-symbols-outlined" aria-hidden="true">tune</span>
          <span>{{ c.FILTER_TITLE }}</span>
        </button>
        <button type="button" class="btn btn-primary" [attr.aria-label]="c.LIST_CREATE_A11Y" (click)="create()">
          <span class="material-symbols-outlined" aria-hidden="true">add</span>
          <span>{{ s['ck.title.create_community'] }}</span>
        </button>
      </div>
    </div>

    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">public</span>{{ s['ck.title.all_communities'] }}</h2>
        <span class="badge badge-muted">{{ countText() }}</span>
      </div>
      <div class="ck-panel-body">
        <tohfa-ck-cc-state
          *ngIf="state() !== 'ready'; else rowsTpl"
          [state]="state()"
          [error]="list.error()"
          [emptyTitle]="s['community.empty.communities']"
          (retry)="list.refresh()"
        ></tohfa-ck-cc-state>

        <ng-template #rowsTpl>
          <div class="cc-list">
            <div *ngFor="let row of rows(); trackBy: trackRow" class="cc-card">
              <button type="button" class="cc-card-open" (click)="open(row.id)">
                <span class="cc-thumb" [ngClass]="'cc-thumb-' + thumb(row.swatch)" aria-hidden="true"></span>
                <span class="ck-row-main">
                  <span class="row-between">
                    <span class="name">{{ row.name }}</span>
                    <span class="badge" [ngClass]="'badge-' + row.status">{{ row.statusText }}</span>
                  </span>
                  <span class="meta">{{ row.subtitle }}</span>
                </span>
              </button>
              <span class="cc-menu-wrap">
                <button
                  type="button"
                  class="icon-btn"
                  [attr.aria-label]="c.LIST_ACTIONS_A11Y"
                  [attr.aria-expanded]="menuFor() === row.id"
                  (click)="menuFor.set(row.id)"
                >
                  <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
                </button>
                <ng-container *ngIf="menuFor() === row.id">
                  <div class="cc-menu-backdrop" (click)="menuFor.set(null)"></div>
                  <div class="cc-menu" role="menu">
                    <button type="button" role="menuitem" class="cc-menu-item" (click)="menuView(row.id)">
                      <span class="material-symbols-outlined" aria-hidden="true">visibility</span>{{ c.MENU_VIEW_DETAILS }}
                    </button>
                    <button type="button" role="menuitem" class="cc-menu-item" (click)="menuEdit(row.id)">
                      <span class="material-symbols-outlined" aria-hidden="true">edit</span>{{ c.MENU_EDIT_COMMUNITY_LIST }}
                    </button>
                    <button type="button" role="menuitem" class="cc-menu-item" (click)="menuPost()">
                      <span class="material-symbols-outlined" aria-hidden="true">add</span>{{ c.MENU_CREATE_POST }}
                    </button>
                  </div>
                </ng-container>
              </span>
            </div>
          </div>
          <p *ngIf="list.error()" class="error-text" role="alert">{{ errorText() }}</p>
          <div *ngIf="list.hasMore()" class="btn-row">
            <button type="button" class="btn btn-primary" [disabled]="list.loading()" (click)="list.loadMore()">
              {{ s['community.loadMore'] }}
            </button>
          </div>
        </ng-template>
      </div>
    </section>

    <div *ngIf="filterOpen()" class="ck-overlay" (click)="filterOpen.set(false)">
      <div class="ck-dialog" role="dialog" aria-modal="true" [attr.aria-label]="c.FILTER_TITLE" (click)="$event.stopPropagation()">
        <div class="ck-dialog-head">
          <h2>{{ c.FILTER_TITLE }}</h2>
          <button type="button" class="ck-dialog-close" [attr.aria-label]="s['community.action.cancel']" (click)="filterOpen.set(false)">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <p class="cc-filter-title">{{ c.FILTER_STATUS }}</p>
        <div class="chips">
          <button
            *ngFor="let st of statusFilters"
            type="button"
            class="chip"
            [class.selected]="status() === st"
            [attr.aria-pressed]="status() === st"
            (click)="setStatus(st)"
          >
            {{ st }}
          </button>
        </div>
        <p class="cc-filter-title">{{ c.FILTER_MEMBERSHIP }}</p>
        <div class="chips">
          <button *ngFor="let m of membershipFilters" type="button" class="chip unavailable" [class.selected]="m === 'All'" disabled>
            {{ m }}
          </button>
        </div>
        <p class="cc-filter-title">{{ c.FILTER_DISCOVERABILITY }}</p>
        <div class="chips">
          <button *ngFor="let d of discoverabilityFilters" type="button" class="chip unavailable" [class.selected]="d === 'All'" disabled>
            {{ d }}
          </button>
        </div>
        <div class="btn-row">
          <button type="button" class="btn" (click)="resetFilters()">{{ c.FILTER_RESET }}</button>
          <button type="button" class="btn btn-primary" (click)="filterOpen.set(false)">{{ c.FILTER_APPLY }}</button>
        </div>
      </div>
    </div>
  `,
})
export class CommunitiesListComponent implements OnInit, OnDestroy {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  readonly s = COMMUNITY_STRINGS;
  readonly c = COMMUNITIES_STRINGS;
  readonly statusFilters = STATUS_FILTERS;
  readonly membershipFilters = MEMBERSHIP_FILTERS;
  readonly discoverabilityFilters = DISCOVERABILITY_FILTERS;

  readonly allowed = canModerateCommunities((code) => this.rbac.can(code));
  readonly list = new NumberedPager<CommunityDto>();
  readonly search = signal('');
  readonly status = signal<StatusFilter>('All');
  readonly filterOpen = signal(false);
  readonly menuFor = signal<string | null>(null);
  readonly thumb = listThumb;

  readonly rows = computed(() => this.list.items().map((dto, index) => communityRow(dto, index)));
  readonly countText = computed(() =>
    communityCountText(this.list.total(), countLoadedWhere(this.list.items(), (c) => !c.isArchived, this.list.allPagesLoaded())),
  );
  readonly state = computed(() =>
    sectionState({ allowed: this.allowed, count: this.rows().length, loading: this.list.loading(), error: this.list.error() }),
  );
  readonly errorText = computed(() => {
    const err = this.list.error();
    return err === null ? '' : errorMessage(err);
  });

  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    clearTimeout(this.searchTimer);
    this.list.destroy();
  }

  onSearch(value: string): void {
    this.search.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.load(), SEARCH_DEBOUNCE_MS);
  }

  setStatus(status: StatusFilter): void {
    if (this.status() === status) return;
    this.status.set(status);
    this.load();
  }

  resetFilters(): void {
    this.filterOpen.set(false);
    this.setStatus('All');
  }

  trackRow(_index: number, row: { id: string }): string {
    return row.id;
  }

  open(id: string): void {
    this.nav.go({ view: 'community_details', community: id });
  }

  create(): void {
    this.nav.go({ view: 'create_community' });
  }

  menuView(id: string): void {
    this.menuFor.set(null);
    this.open(id);
  }

  menuEdit(id: string): void {
    this.menuFor.set(null);
    this.nav.go({ view: 'create_community', community: id, edit: true });
  }

  /** Mobile opens a blank Create Content (the community id is not carried). */
  menuPost(): void {
    this.menuFor.set(null);
    this.nav.go({ view: 'create_content' });
  }

  private load(): void {
    if (!this.allowed) {
      this.list.reset(null);
      return;
    }
    const params = communitiesListParams(this.search(), this.status());
    this.list.reset((page) => this.api.listCommunities({ ...params, page }));
  }
}
