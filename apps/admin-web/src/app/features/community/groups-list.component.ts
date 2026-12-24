/**
 * Community & Knowledge view `all_groups` (mobile GroupsListScreen.tsx, origin/Dev).
 *
 * GET /admin/learning/groups (learning.admin.manage, BR-59n): the server searches (`q`) and sorts
 * (`sort` members | name); the Active / Archived chip has no server filter, so it narrows the
 * loaded rows. Mobile's "Community" filter offers only "All" and each row's community half is the
 * dash (a group row carries no community name), mirrored as-is. Without the permission nothing is
 * requested and the denied state shows (fail closed).
 *
 * Row menu (as mobile): View Details -> content_item_detail kind=group; Edit group -> create_group
 * edit=1; Create post (mobile's flow wires no handler, so it does nothing: drawn disabled);
 * Archive group / Delete group (learning.admin.manage) through <tohfa-ck-group-actions>.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ViewChild, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, map, of, switchMap } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { GroupActionsComponent } from './group-actions.component';
import {
  GROUP_COMMUNITY_FILTERS,
  GROUP_STATUS_FILTERS,
  groupFilterActive,
  groupListParams,
  groupListState,
  groupMenuItems,
  groupsHaveMore,
  visibleGroupRows,
  type GroupMenuItem,
  type GroupSortBy,
  type GroupStatusFilter,
} from './community-groups.logic';
import { COMMUNITY_GROUPS_STRINGS } from './community-groups.strings';
import { canManageLearning, totalText, type GroupRowView } from './community.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS, ct } from './community.strings';
import type { LearningGroupDto } from './community.types';

const STATUS_LABEL: Record<GroupStatusFilter, keyof typeof COMMUNITY_GROUPS_STRINGS> = {
  All: 'groups.filter.all',
  Active: 'groups.filter.active',
  Archived: 'groups.filter.archived',
};

const MENU_LABEL: Record<GroupMenuItem, string> = {
  view: COMMUNITY_GROUPS_STRINGS['groups.menu.view'],
  edit: COMMUNITY_GROUPS_STRINGS['groups.menu.edit'],
  createPost: COMMUNITY_GROUPS_STRINGS['groups.menu.createPost'],
  archive: COMMUNITY_STRINGS['community.group.actions.archive'],
  delete: COMMUNITY_STRINGS['community.group.actions.delete'],
};

const MENU_ICON: Record<GroupMenuItem, string> = {
  view: 'visibility',
  edit: 'edit',
  createPost: 'add',
  archive: 'archive',
  delete: 'delete',
};

interface Query {
  search: string;
  sortBy: GroupSortBy;
}

@Component({
  selector: 'tohfa-ck-groups-list',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, GroupActionsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  styles: [
    `
      .gl-row { position: relative; }
      .gl-row .click-row { padding: 0; border: 0; flex: 1; min-width: 0; }
      .gl-menu-btn { width: 38px; height: 38px; border-radius: var(--tohfa-radius-button); border: var(--border-card);
        background: var(--tohfa-surface); color: var(--tohfa-ink); display: inline-flex; align-items: center;
        justify-content: center; cursor: pointer; flex-shrink: 0; }
      .gl-menu-btn:hover { border-color: var(--tohfa-amber); }
      .gl-menu { position: absolute; right: var(--space-16); top: calc(100% - var(--space-6)); z-index: 20; min-width: 220px; padding: var(--space-4) 0;
        background: var(--tohfa-surface); border: var(--border-card); border-radius: var(--r-md); box-shadow: var(--shadow-dialog); }
      .gl-menu button { display: flex; align-items: center; gap: var(--space-12); width: 100%; padding: var(--space-10) var(--space-16);
        background: none; border: 0; font: inherit; font-size: var(--fs-cell); font-weight: var(--fw-semi); color: inherit; text-align: left; cursor: pointer; }
      .gl-menu button:hover:not(:disabled) { background: var(--tohfa-page); }
      .gl-menu button:disabled { cursor: default; opacity: 0.5; }
      .gl-menu button + button { border-top: 1px solid var(--tohfa-divider); }
      .gl-menu .danger { color: var(--err); }
      .gl-filter-group + .gl-filter-group { margin-top: var(--space-12); }
    `,
  ],
  template: `
    <div class="ck-toolbar-card">
      <label class="ck-search-box">
        <span class="material-symbols-outlined" aria-hidden="true">search</span>
        <input
          class="input"
          type="search"
          [placeholder]="g['groups.searchPlaceholder']"
          [attr.aria-label]="g['groups.searchPlaceholder']"
          [value]="search()"
          (input)="onSearch($any($event.target).value)"
        />
      </label>
      <div class="row">
        <button
          type="button"
          class="btn"
          [class.active]="filterActive()"
          [attr.aria-label]="g['groups.filterAria']"
          (click)="openFilters()"
        >
          <span class="material-symbols-outlined" aria-hidden="true">tune</span>
          <span>{{ g['groups.filter.title'] }}</span>
        </button>
        <button type="button" class="btn btn-primary" [attr.aria-label]="g['groups.createAria']" (click)="create()">
          <span class="material-symbols-outlined" aria-hidden="true">add</span>
          <span>{{ s['ck.title.create_group'] }}</span>
        </button>
      </div>
    </div>

    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">groups</span>{{ s['ck.title.all_groups'] }}</h2>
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
        <tohfa-customer-state *ngIf="state() === 'error'" kind="error" [message]="errorText()" (retry)="reload()"></tohfa-customer-state>
        <tohfa-customer-state *ngIf="state() === 'empty'" kind="empty" icon="groups" [title]="s['community.empty.groups']"></tohfa-customer-state>
      </div>

      <div *ngIf="state() === 'ready'" class="ck-panel-flush-rows">
        <div *ngFor="let row of rows(); trackBy: trackRow" class="ck-row gl-row">
          <button type="button" class="click-row" (click)="open(row.id)">
            <span class="swatch" [ngClass]="'swatch-' + row.swatch" aria-hidden="true"></span>
            <span class="ck-row-main">
              <span class="name">{{ row.name }}</span>
              <span class="meta">{{ row.subtitle }}</span>
            </span>
          </button>
          <span class="badge" [ngClass]="'badge-' + row.status">{{ row.statusText }}</span>
          <button
            type="button"
            class="gl-menu-btn"
            [attr.aria-label]="g['groups.menuAria']"
            [attr.aria-expanded]="menuId() === row.id"
            (click)="toggleMenu(row.id)"
          >
            <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
          </button>
          <div *ngIf="menuId() === row.id" class="gl-menu" role="menu">
            <button
              *ngFor="let item of menuFor(row)"
              type="button"
              role="menuitem"
              [class.danger]="item === 'delete'"
              [disabled]="item === 'createPost'"
              (click)="onMenu(item, row)"
            >
              <span class="material-symbols-outlined" aria-hidden="true">{{ menuIcon[item] }}</span>
              <span>{{ menuLabel[item] }}</span>
            </button>
          </div>
        </div>
        <div *ngIf="hasMore() || (error() && rows().length > 0)" class="ck-panel-body">
          <p *ngIf="error() && rows().length > 0" class="error-text">{{ errorText() }}</p>
          <div *ngIf="hasMore()" class="btn-row">
            <button type="button" class="btn" [disabled]="loading()" (click)="loadMore()">{{ s['community.loadMore'] }}</button>
          </div>
        </div>
      </div>
    </section>

    <div *ngIf="filtersOpen()" class="ck-overlay" (click)="filtersOpen.set(false)">
      <div class="ck-dialog" role="dialog" aria-modal="true" aria-labelledby="gl-filter-title" (click)="$event.stopPropagation()">
        <div class="ck-dialog-head">
          <h2 id="gl-filter-title">{{ g['groups.filter.title'] }}</h2>
          <button type="button" class="ck-dialog-close" [attr.aria-label]="s['community.action.cancel']" (click)="filtersOpen.set(false)">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div class="gl-filter-group">
          <p class="label">{{ g['groups.filter.community'] }}</p>
          <div class="chips">
            <button
              *ngFor="let c of communityFilters"
              type="button"
              class="chip"
              [class.selected]="draftCommunity() === c"
              (click)="draftCommunity.set(c)"
            >
              {{ c === 'All' ? g['groups.filter.all'] : c }}
            </button>
          </div>
        </div>
        <div class="gl-filter-group">
          <p class="label">{{ g['groups.filter.status'] }}</p>
          <div class="chips">
            <button
              *ngFor="let st of statusFilters"
              type="button"
              class="chip"
              [class.selected]="draftStatus() === st"
              (click)="draftStatus.set(st)"
            >
              {{ g[statusLabel[st]] }}
            </button>
          </div>
        </div>
        <div class="gl-filter-group">
          <p class="label">{{ g['groups.filter.sortBy'] }}</p>
          <div class="chips">
            <button type="button" class="chip" [class.selected]="draftSort() === 'farmers'" (click)="draftSort.set('farmers')">
              {{ g['groups.sort.farmers'] }}
            </button>
            <button type="button" class="chip" [class.selected]="draftSort() === 'alphabetical'" (click)="draftSort.set('alphabetical')">
              {{ g['groups.sort.alphabetical'] }}
            </button>
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn" (click)="resetFilters()">{{ g['groups.filter.reset'] }}</button>
          <button type="button" class="btn btn-primary" (click)="applyFilters()">{{ g['groups.filter.apply'] }}</button>
        </div>
      </div>
    </div>

    <tohfa-ck-group-actions #groupActions (deleted)="onDeleted($event)" (archived)="reload()"></tohfa-ck-group-actions>
  `,
  host: { '(document:keydown.escape)': 'menuId.set(null)' },
})
export class GroupsListComponent implements OnInit {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('groupActions', { static: true }) private groupActions!: GroupActionsComponent;

  readonly s = COMMUNITY_STRINGS;
  readonly g = COMMUNITY_GROUPS_STRINGS;
  readonly communityFilters = GROUP_COMMUNITY_FILTERS;
  readonly statusFilters = GROUP_STATUS_FILTERS;
  readonly statusLabel = STATUS_LABEL;
  readonly menuLabel = MENU_LABEL;
  readonly menuIcon = MENU_ICON;

  /** learning.admin.manage gates the read and the archive / delete items (fail closed). */
  readonly allowed = canManageLearning((code) => this.rbac.can(code));

  readonly search = signal('');
  readonly filterCommunity = signal('All');
  readonly filterStatus = signal<GroupStatusFilter>('All');
  readonly sortBy = signal<GroupSortBy>('farmers');

  // The modal edits drafts committed by Apply or Reset (mobile's chips apply as tapped and both
  // buttons close the modal; the end state is the same).
  readonly filtersOpen = signal(false);
  readonly draftCommunity = signal('All');
  readonly draftStatus = signal<GroupStatusFilter>('All');
  readonly draftSort = signal<GroupSortBy>('farmers');

  readonly items = signal<LearningGroupDto[]>([]);
  readonly total = signal<number | undefined>(undefined);
  readonly loading = signal(false);
  readonly error = signal<unknown>(null);
  private page = 1;
  /** Mobile hides a deleted row at once, before the refetch lands. */
  private readonly deletedIds = signal<ReadonlySet<string>>(new Set());

  readonly menuId = signal<string | null>(null);

  readonly rows = computed(() => visibleGroupRows(this.items(), this.deletedIds(), this.filterStatus()));
  readonly state = computed(() => groupListState({ allowed: this.allowed, loading: this.loading(), error: this.error(), count: this.rows().length }));
  readonly countText = computed(() => ct('community.groups.count', { total: totalText(this.total()) }));
  readonly hasMore = computed(() => groupsHaveMore(this.items().length, this.total()));
  readonly filterActive = computed(() => groupFilterActive(this.filterCommunity(), this.filterStatus()));
  readonly errorText = computed(() => errorMessage(this.error()));

  /** Every list request; switchMap drops a stale answer when the search or sort moves on. */
  private readonly requests = new Subject<{ query: Query; page: number }>();

  ngOnInit(): void {
    this.requests
      .pipe(
        switchMap(({ query, page }) => {
          this.loading.set(true);
          this.error.set(null);
          return this.api.listGroups(groupListParams(query.search, query.sortBy, page)).pipe(
            map((res) => ({ ok: true as const, res, page })),
            catchError((err: unknown) => of({ ok: false as const, err })),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((out) => {
        this.loading.set(false);
        if (!out.ok) {
          this.error.set(out.err);
          return;
        }
        this.page = out.page;
        this.items.update((prev) => (out.page <= 1 ? out.res.items : [...prev, ...out.res.items]));
        this.total.set(out.res.total);
      });
    this.reload();
  }

  private query(): Query {
    return { search: this.search(), sortBy: this.sortBy() };
  }

  /** The first page again (search, sort, retry, after a delete or archive). */
  reload(): void {
    if (!this.allowed) return;
    this.requests.next({ query: this.query(), page: 1 });
  }

  /** Mobile's onEndReached / "Load more". */
  loadMore(): void {
    if (!this.allowed || this.loading() || !this.hasMore()) return;
    this.requests.next({ query: this.query(), page: this.page + 1 });
  }

  onSearch(value: string): void {
    this.search.set(value);
    this.reload();
  }

  openFilters(): void {
    this.draftCommunity.set(this.filterCommunity());
    this.draftStatus.set(this.filterStatus());
    this.draftSort.set(this.sortBy());
    this.filtersOpen.set(true);
  }

  applyFilters(): void {
    const sortChanged = this.draftSort() !== this.sortBy();
    this.filterCommunity.set(this.draftCommunity());
    this.filterStatus.set(this.draftStatus());
    this.sortBy.set(this.draftSort());
    this.filtersOpen.set(false);
    if (sortChanged) this.reload();
  }

  resetFilters(): void {
    this.draftCommunity.set('All');
    this.draftStatus.set('All');
    this.draftSort.set('farmers');
    this.applyFilters();
  }

  menuFor(row: GroupRowView): GroupMenuItem[] {
    return groupMenuItems(row, this.allowed);
  }

  toggleMenu(id: string): void {
    this.menuId.set(this.menuId() === id ? null : id);
  }

  onMenu(item: GroupMenuItem, row: GroupRowView): void {
    this.menuId.set(null);
    if (item === 'view') this.open(row.id);
    else if (item === 'edit') this.nav.go({ view: 'create_group', kind: 'group', id: row.id, edit: true });
    else if (item === 'archive') this.groupActions.requestArchive({ groupId: row.id, groupName: row.name });
    else if (item === 'delete') this.groupActions.requestDelete({ groupId: row.id, groupName: row.name });
    // 'createPost': mobile's flow passes this screen no handler, so the item does nothing (drawn disabled).
  }

  open(groupId: string): void {
    this.nav.go({ view: 'content_item_detail', kind: 'group', id: groupId });
  }

  create(): void {
    this.nav.go({ view: 'create_group' });
  }

  onDeleted(groupId: string): void {
    this.deletedIds.update((prev) => new Set([...prev, groupId]));
    this.reload();
  }

  trackRow(_index: number, row: GroupRowView): string {
    return row.id;
  }
}
