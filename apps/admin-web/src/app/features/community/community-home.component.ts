/**
 * Community & Knowledge view `home` (mobile CommunityKnowledgeHomeScreen.tsx, origin/Dev).
 *
 * The eight designed tiles, in mobile's order. Real values come only from server `total`s:
 *   Communities  GET /admin/communities?limit=1           (community.group.moderate)
 *   Groups       GET /admin/learning/groups (+ "(N active)" from the loaded rows, dash while pages remain)
 *   Content      GET /admin/learning/articles + /videos   (sum; dash if either is missing)
 *   Discussions  GET /admin/qa/questions?limit=1
 *   Pending      GET /admin/learning/{articles,videos,trainings,groups}?reviewStatus=PENDING_REVIEW&limit=1 (sum)
 * all the learning ones gated by learning.admin.manage. Announcements, Open reports and Unverified
 * crop content have no resource: the dash, as mobile. So do the growth bar, "Most viewed" and the
 * activity feed. Tiles without an onPress on mobile are not clickable here either.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type OnDestroy, type OnInit } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { PagedList } from './community-content.data';
import {
  HOME_QUICK_ACTIONS,
  PENDING_REVIEW_QUERY,
  homeTiles,
  libraryRowTarget,
  typeBadgeLabel,
  type HomeTileView,
} from './community-content.logic';
import { COMMUNITY_CONTENT_STRINGS } from './community-content.strings';
import {
  NO_VALUE,
  articleRow,
  canManageLearning,
  canModerateCommunities,
  canReviewLearning,
  countLoadedWhere,
  groupLibraryRow,
  trainingRow,
  videoRow,
  type Can,
  type LibraryRowView,
} from './community.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS } from './community.strings';
import type {
  CommunityDto,
  LearningArticleSummaryDto,
  LearningGroupDto,
  LearningTrainingDto,
  LearningVideoDto,
  QaQuestionSummaryDto,
} from './community.types';

@Component({
  selector: 'tohfa-ck-community-home',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  styles: [
    `
      .growth {
        display: flex;
        align-items: center;
        gap: var(--space-10);
      }
      .growth-track {
        flex: 1 1 auto;
        height: 8px;
        border-radius: var(--r-pill);
        background: var(--tohfa-border);
        overflow: hidden;
      }
      .quick-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--space-12);
      }
      @media (max-width: 720px) {
        .quick-grid {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      .quick-tile {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        padding: var(--space-14);
        background: var(--tohfa-page);
        border: var(--border-card);
        border-radius: var(--r-md);
        font-family: var(--font);
        color: var(--tohfa-ink);
        text-align: left;
        cursor: pointer;
        width: 100%;
        transition: border-color 0.15s ease, background-color 0.15s ease;
      }
      .quick-tile:hover {
        border-color: var(--tohfa-amber);
        background: color-mix(in srgb, var(--tohfa-amber-tint) 42%, var(--tohfa-surface));
      }
      .quick-tile-chevron {
        margin-left: auto;
        color: var(--tohfa-slate);
      }
      .activity-inline {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        color: var(--tohfa-slate);
        font-size: var(--fs-dense);
      }
      .activity-inline .material-symbols-outlined {
        color: var(--tohfa-amber);
        font-size: 20px;
        flex-shrink: 0;
      }
      .growth-footnote {
        margin: var(--space-12) 0 0;
        padding-top: var(--space-10);
        border-top: 1px dashed var(--tohfa-border);
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
      .home-live {
        margin-top: var(--space-14);
        align-items: stretch;
      }
      .home-live > .ck-panel + .ck-panel {
        margin-top: 0;
      }
      .home-insights {
        margin-top: var(--space-14);
        align-items: stretch;
      }
      .home-insights > .ck-panel + .ck-panel {
        margin-top: 0;
      }
      .home-badges {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        flex-wrap: wrap;
      }
      .home-empty-row {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        padding: var(--space-16) var(--space-18);
        color: var(--tohfa-slate);
        font-size: var(--fs-dense);
      }
      .home-empty-row .material-symbols-outlined {
        color: var(--tohfa-amber);
        font-size: 20px;
        flex-shrink: 0;
      }
    `,
  ],
  template: `
    <div class="ck-stat-grid">
      <ng-container *ngFor="let tile of tiles(); trackBy: trackTile">
        <button
          *ngIf="tile.target !== null; else staticTile"
          type="button"
          class="ck-stat"
          [ngClass]="'tone-' + tile.tone"
          [attr.data-tile]="tile.id"
          (click)="open(tile)"
        >
          <span class="ck-stat-meta">
            <p class="ck-stat-value">{{ tile.value }}</p>
            <p class="ck-stat-label">{{ tile.label }}</p>
          </span>
          <span class="ck-stat-icon" aria-hidden="true"><span class="material-symbols-outlined">{{ tile.icon }}</span></span>
        </button>
        <ng-template #staticTile>
          <div class="ck-stat" [ngClass]="'tone-' + tile.tone" [attr.data-tile]="tile.id">
            <span class="ck-stat-meta">
              <p class="ck-stat-value">{{ tile.value }}</p>
              <p class="ck-stat-label">{{ tile.label }}</p>
            </span>
            <span class="ck-stat-icon" aria-hidden="true"><span class="material-symbols-outlined">{{ tile.icon }}</span></span>
          </div>
        </ng-template>
      </ng-container>
    </div>

    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">bolt</span>{{ c.homeQuickActions }}</h2>
      </div>
      <div class="ck-panel-body quick-grid">
        <button *ngFor="let action of quickActions" type="button" class="quick-tile" (click)="nav.go(action.target)">
          <span class="ck-stat-icon" aria-hidden="true"><span class="material-symbols-outlined">{{ action.icon }}</span></span>
          <span class="name">{{ action.label }}</span>
          <span class="material-symbols-outlined quick-tile-chevron" aria-hidden="true">chevron_right</span>
        </button>
      </div>
    </section>

    <div class="grid-2 home-live">
      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">rate_review</span>{{ c.tilePendingReview }}</h2>
          <button type="button" class="link-btn" (click)="nav.go({ view: 'knowledge_library' })">{{ c.quickKnowledgeLibrary }}</button>
        </div>
        <div *ngIf="pendingRows().length === 0" class="home-empty-row">
          <span class="material-symbols-outlined" aria-hidden="true">task_alt</span>
          <span>{{ allowed ? s['community.empty.library'] : s['community.denied.title'] }}</span>
        </div>
        <div *ngIf="pendingRows().length > 0" class="ck-panel-flush-rows">
          <button *ngFor="let row of pendingRows(); trackBy: trackRow" type="button" class="click-row" (click)="openRow(row)">
            <span class="ck-row-main">
              <span class="row-between">
                <span class="name">{{ row.title }}</span>
                <span class="home-badges">
                  <span class="badge badge-type">{{ badgeLabel(row) }}</span>
                  <span class="badge" [ngClass]="'badge-' + row.status">{{ row.statusText }}</span>
                </span>
              </span>
              <span class="meta">{{ row.subtitle }}</span>
            </span>
            <span class="material-symbols-outlined ck-row-chevron" aria-hidden="true">chevron_right</span>
          </button>
        </div>
      </section>

      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">menu_book</span>{{ c.quickKnowledgeLibrary }} &amp; {{ c.tileGroups }}</h2>
          <button type="button" class="link-btn" (click)="nav.go({ view: 'all_groups' })">{{ c.quickAllGroups }}</button>
        </div>
        <div *ngIf="recentRows().length === 0" class="home-empty-row">
          <span class="material-symbols-outlined" aria-hidden="true">inbox</span>
          <span>{{ allowed ? s['community.empty.library'] : s['community.denied.title'] }}</span>
        </div>
        <div *ngIf="recentRows().length > 0" class="ck-panel-flush-rows">
          <button *ngFor="let row of recentRows(); trackBy: trackRow" type="button" class="click-row" (click)="openRow(row)">
            <span class="ck-row-main">
              <span class="row-between">
                <span class="name">{{ row.title }}</span>
                <span class="home-badges">
                  <span class="badge badge-type">{{ badgeLabel(row) }}</span>
                  <span class="badge" [ngClass]="'badge-' + row.status">{{ row.statusText }}</span>
                </span>
              </span>
              <span class="meta">{{ row.subtitle }}</span>
            </span>
            <span class="material-symbols-outlined ck-row-chevron" aria-hidden="true">chevron_right</span>
          </button>
        </div>
      </section>
    </div>

    <div class="grid-3 home-insights">
      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">trending_up</span>{{ c.homeGrowth }}</h2>
        </div>
        <div class="ck-panel-body">
          <div class="growth">
            <span class="muted">{{ c.homeNewMembers }}</span>
            <span class="growth-track" aria-hidden="true"></span>
            <span class="name">{{ dash }}</span>
          </div>
          <p class="growth-footnote">{{ c.homeFootnote }}</p>
        </div>
      </section>

      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">visibility</span>{{ c.homeMostViewed }}</h2>
        </div>
        <div class="ck-panel-body">
          <div class="kv"><span class="kv-label">Content</span><span class="kv-value">{{ dash }}</span></div>
          <div class="kv"><span class="kv-label">Views</span><span class="kv-value">{{ dash }}</span></div>
          <div class="kv"><span class="kv-label">Bookmarks</span><span class="kv-value">{{ dash }}</span></div>
          <div class="kv"><span class="kv-label">Comments</span><span class="kv-value">{{ dash }}</span></div>
        </div>
      </section>

      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">history</span>{{ c.homeRecentActivity }}</h2>
        </div>
        <div class="ck-panel-body">
          <div *ngIf="!allowed; else activityGap" class="activity-inline">
            <span class="material-symbols-outlined" aria-hidden="true">lock</span>
            <span>{{ s['community.denied.title'] }}</span>
          </div>
          <ng-template #activityGap>
            <div class="activity-inline">
              <span class="material-symbols-outlined" aria-hidden="true">inbox</span>
              <span>{{ s['community.gap.activity.title'] }}</span>
            </div>
          </ng-template>
        </div>
      </section>
    </div>
  `,
})
export class CommunityHomeComponent implements OnInit, OnDestroy {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  readonly s = COMMUNITY_STRINGS;
  readonly c = COMMUNITY_CONTENT_STRINGS;
  readonly dash = NO_VALUE;
  readonly quickActions = HOME_QUICK_ACTIONS;

  private readonly can: Can = (code) => this.rbac.can(code);
  readonly allowed = canManageLearning(this.can);
  private readonly canReview = canReviewLearning(this.can);
  private readonly moderate = canModerateCommunities(this.can);

  private readonly groups = new PagedList<LearningGroupDto>((page) => this.api.listGroups({ page }));
  private readonly articles = new PagedList<LearningArticleSummaryDto>((page) => this.api.listArticles({ page }));
  private readonly videos = new PagedList<LearningVideoDto>((page) => this.api.listVideos({ page }));
  private readonly communities = new PagedList<CommunityDto>((page) => this.api.listCommunities({ page, limit: 1 }));
  private readonly discussions = new PagedList<QaQuestionSummaryDto>((page) => this.api.listQuestions({ page, limit: 1 }));
  private readonly pendingArticles = new PagedList<LearningArticleSummaryDto>((page) =>
    this.api.listArticles({ ...PENDING_REVIEW_QUERY, page }),
  );
  private readonly pendingVideos = new PagedList<LearningVideoDto>((page) => this.api.listVideos({ ...PENDING_REVIEW_QUERY, page }));
  private readonly pendingTrainings = new PagedList<LearningTrainingDto>((page) =>
    this.api.listTrainings({ ...PENDING_REVIEW_QUERY, page }),
  );
  private readonly pendingGroups = new PagedList<LearningGroupDto>((page) => this.api.listGroups({ ...PENDING_REVIEW_QUERY, page }));

  private readonly learningLists = [
    this.groups,
    this.articles,
    this.videos,
    this.discussions,
    this.pendingArticles,
    this.pendingVideos,
    this.pendingTrainings,
    this.pendingGroups,
  ];

  readonly tiles = computed(() =>
    homeTiles({
      communities: this.communities.total(),
      groups: this.groups.total(),
      activeGroups: countLoadedWhere(this.groups.items(), (g) => g.isArchived === false, this.groups.allPagesLoaded()),
      articles: this.articles.total(),
      videos: this.videos.total(),
      discussions: this.discussions.total(),
      pending: [this.pendingArticles.total(), this.pendingVideos.total(), this.pendingTrainings.total(), this.pendingGroups.total()],
    }),
  );

  readonly pendingRows = computed<LibraryRowView[]>(() => [
    ...this.pendingArticles.items().map(articleRow),
    ...this.pendingVideos.items().map(videoRow),
    ...this.pendingTrainings.items().map(trainingRow),
    ...this.pendingGroups.items().map(groupLibraryRow),
  ].slice(0, 5));

  readonly recentRows = computed<LibraryRowView[]>(() => [
    ...this.articles.items().map(articleRow),
    ...this.videos.items().map(videoRow),
    ...this.groups.items().map(groupLibraryRow),
  ].slice(0, 5));

  ngOnInit(): void {
    // Each read only with the permission mobile's `enabled` checks; the rest stay dashes.
    if (this.allowed) for (const list of this.learningLists) list.reload();
    if (this.moderate) this.communities.reload();
  }

  ngOnDestroy(): void {
    for (const list of [...this.learningLists, this.communities]) list.destroy();
  }

  open(tile: HomeTileView): void {
    if (tile.target !== null) this.nav.go(tile.target);
  }

  openRow(row: LibraryRowView): void {
    this.nav.go(libraryRowTarget(row, this.canReview));
  }

  badgeLabel(row: LibraryRowView): string {
    return typeBadgeLabel(row.typeBadge);
  }

  trackRow(_: number, row: LibraryRowView): string {
    return `${row.kind}:${row.id}`;
  }

  trackTile(_: number, tile: HomeTileView): string {
    return tile.id;
  }
}
