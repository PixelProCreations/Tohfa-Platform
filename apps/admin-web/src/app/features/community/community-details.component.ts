/**
 * Community & Knowledge view `community_details` (mobile CommunityDetailsScreen.tsx, origin/Dev).
 *
 * One community (GET /admin/communities/{id}, BR-59s, community.group.moderate) on one page, in
 * mobile's order: banner, the seven jump tabs (they scroll to a section, they are not pages),
 * overview summary, Members (GET .../members), Groups (GET .../groups -> the group's detail),
 * Knowledge (not built: no link from a post to a community), Discussions (GET /admin/qa/questions
 * ?communityId, read through learning.admin.manage -> the Q&A thread), Announcements (not built),
 * Settings (discoverability / membership are the dash, status is the archived flag) and the
 * Archive button.
 *
 * Archive asks first, sends POST .../archive only when confirmed and reports success only once it
 * settled; there is no unarchive. Mobile's header menu: View Details, Edit Community, then for the
 * Super Admin the lifecycle rows (Block Chat / Block Community / Deactivate drawn disabled, Archive
 * live, one note) and for any other role Create post. A member row opens nothing (mobile's handler
 * is empty).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal, type OnDestroy, type OnInit } from '@angular/core';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import { CcConfirmComponent, CcStateComponent } from './community-communities-parts.component';
import {
  DETAIL_TABS,
  canManageLearning,
  canModerateCommunities,
  detailsArchiveDisabled,
  detailsMenuVariant,
  sectionState,
  type DetailTabId,
} from './community-communities.logic';
import { NumberedPager } from './community-communities.pager';
import { COMMUNITIES_STRINGS } from './community-communities.strings';
import { communityDetailView, communityGroupRow, memberRow, questionRow } from './communities.logic';
import { dash } from './community.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS } from './community.strings';
import type { CommunityDto, CommunityMemberDto, LearningGroupDto, QaQuestionSummaryDto } from './community.types';

@Component({
  selector: 'tohfa-ck-community-details',
  standalone: true,
  imports: [CommonModule, CcStateComponent, CcConfirmComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css', './community-communities.css'],
  styles: [
    `
      .cd-section {
        scroll-margin-top: var(--space-16);
        margin-top: var(--space-16);
      }
      .cd-grid {
        margin-top: var(--space-16);
        align-items: start;
      }
      .cd-grid > .ck-panel + .ck-panel {
        margin-top: 0;
      }
      .cd-banner {
        margin-bottom: var(--space-16);
      }
    `,
  ],
  template: `
    <div *ngIf="success()" class="ck-note ck-note-success" role="status">
      <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
      <span class="spacer">{{ s['community.publish.success.title'] }}: {{ s['community.community.archived'] }}</span>
      <button type="button" class="link-btn" (click)="success.set(false)">{{ s['community.action.ok'] }}</button>
    </div>

    <section #overviewEl class="card cc-banner cd-banner">
      <span class="cc-banner-thumb" aria-hidden="true"><span class="material-symbols-outlined">landscape</span></span>
      <div class="ck-row-main">
        <div class="row">
          <p class="name">{{ view().name }}</p>
          <span class="badge" [ngClass]="'badge-' + view().status">{{ view().statusText }}</span>
        </div>
        <p class="meta">{{ view().bannerSubtitle }}</p>
      </div>
      <div class="row">
        <button type="button" class="btn btn-sm" (click)="edit()">
          <span class="material-symbols-outlined" aria-hidden="true">edit</span>
          <span>{{ c.MENU_EDIT_COMMUNITY }}</span>
        </button>
        <span class="cc-menu-wrap">
          <button type="button" class="icon-btn" [attr.aria-label]="c.LIST_ACTIONS_A11Y" [attr.aria-expanded]="menuOpen()" (click)="menuOpen.set(true)">
            <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
          </button>
          <ng-container *ngIf="menuOpen()">
            <div class="cc-menu-backdrop" (click)="menuOpen.set(false)"></div>
            <div class="cc-menu" role="menu">
              <button type="button" role="menuitem" class="cc-menu-item" (click)="menuOpen.set(false); jump('overview', overviewEl)">
                <span class="material-symbols-outlined" aria-hidden="true">visibility</span>{{ c.MENU_VIEW_DETAILS }}
              </button>
              <button type="button" role="menuitem" class="cc-menu-item" (click)="menuOpen.set(false); edit()">
                <span class="material-symbols-outlined" aria-hidden="true">edit</span>{{ c.MENU_EDIT_COMMUNITY }}
              </button>
              <ng-container *ngIf="menuVariant === 'superAdmin'; else otherMenu">
                <button type="button" role="menuitem" class="cc-menu-item danger" disabled>
                  <span class="material-symbols-outlined" aria-hidden="true">block</span>{{ c.MENU_BLOCK_CHAT }}
                </button>
                <button type="button" role="menuitem" class="cc-menu-item danger" disabled>
                  <span class="material-symbols-outlined" aria-hidden="true">cancel</span>{{ c.MENU_BLOCK_COMMUNITY }}
                </button>
                <button type="button" role="menuitem" class="cc-menu-item warn" disabled>
                  <span class="material-symbols-outlined" aria-hidden="true">pause_circle</span>{{ c.MENU_DEACTIVATE_COMMUNITY }}
                </button>
                <button type="button" role="menuitem" class="cc-menu-item brand" [disabled]="archiveDisabled()" (click)="menuOpen.set(false); askArchive()">
                  <span class="material-symbols-outlined" aria-hidden="true">delete</span>{{ c.ARCHIVE_COMMUNITY }}
                </button>
                <p class="cc-menu-note">{{ s['community.gap.community.actions'] }}</p>
              </ng-container>
              <ng-template #otherMenu>
                <button type="button" role="menuitem" class="cc-menu-item" (click)="menuOpen.set(false); nav.go({ view: 'create_content' })">
                  <span class="material-symbols-outlined" aria-hidden="true">add</span>{{ c.MENU_CREATE_POST }}
                </button>
              </ng-template>
            </div>
          </ng-container>
        </span>
      </div>
    </section>

    <nav class="tabs" [attr.aria-label]="s['ck.title.community_details']">
      <button
        *ngFor="let tab of tabs"
        type="button"
        class="tab"
        [class.active]="activeTab() === tab.id"
        [attr.aria-current]="activeTab() === tab.id ? 'true' : null"
        (click)="jump(tab.id, sectionEl(tab.id, overviewEl, membersEl, groupsEl, knowledgeEl, discussionsEl, announcementsEl, settingsEl))"
      >
        {{ c[tab.labelKey] }}
      </button>
    </nav>

    <div class="grid-2 cd-grid">
      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">info</span>{{ c.TAB_OVERVIEW }}</h2>
        </div>
        <div class="ck-panel-body">
          <div *ngFor="let row of view().summary" class="kv">
            <span class="kv-label">{{ row.label }}</span><span class="kv-value">{{ row.value }}</span>
          </div>
        </div>
      </section>

      <section #settingsEl class="ck-panel">
        <div class="ck-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">tune</span>{{ c.TAB_SETTINGS }}</h2>
        </div>
        <div class="ck-panel-body">
          <div class="kv"><span class="kv-label">{{ c.SETTINGS_DISCOVERABILITY }}</span><span class="kv-value">{{ noValue }}</span></div>
          <div class="kv"><span class="kv-label">{{ c.SETTINGS_MEMBERSHIP }}</span><span class="kv-value">{{ noValue }}</span></div>
          <div class="kv"><span class="kv-label">{{ c.SETTINGS_STATUS }}</span><span class="kv-value">{{ view().statusText }}</span></div>
        </div>
      </section>
    </div>

    <section #membersEl class="ck-panel cd-section">
      <div class="ck-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">person</span>{{ c.TAB_MEMBERS }}</h2>
        <span class="badge badge-muted">{{ memberRows().length }}</span>
      </div>
      <div class="ck-panel-body">
        <tohfa-ck-cc-state *ngIf="membersState() !== 'ready'; else membersTpl" [state]="membersState()" [error]="members.error()" [emptyTitle]="s['community.empty.members']" (retry)="members.refresh()"></tohfa-ck-cc-state>
        <ng-template #membersTpl>
          <div class="cc-rows">
            <div *ngFor="let row of memberRows()" class="cc-row-card">
              <p class="name">{{ row.name }}</p>
              <p class="meta">{{ row.subtitle }}</p>
            </div>
          </div>
          <div *ngIf="members.hasMore()" class="btn-row">
            <button type="button" class="btn" [disabled]="members.loading()" (click)="members.loadMore()">{{ s['community.loadMore'] }}</button>
          </div>
        </ng-template>
      </div>
    </section>

    <section #groupsEl class="ck-panel cd-section">
      <div class="ck-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">groups</span>{{ c.TAB_GROUPS }}</h2>
        <span class="badge badge-muted">{{ groupRows().length }}</span>
      </div>
      <div class="ck-panel-body">
        <tohfa-ck-cc-state *ngIf="groupsState() !== 'ready'; else groupsTpl" [state]="groupsState()" [error]="groups.error()" [emptyTitle]="s['community.empty.communityGroups']" (retry)="groups.refresh()"></tohfa-ck-cc-state>
        <ng-template #groupsTpl>
          <div class="cc-rows">
            <button *ngFor="let row of groupRows()" type="button" class="cc-row-card" (click)="nav.go({ view: 'content_item_detail', kind: 'group', id: row.id })">
              <p class="name">{{ row.name }}</p>
              <p class="meta">{{ row.subtitle }}</p>
            </button>
          </div>
          <div *ngIf="groups.hasMore()" class="btn-row">
            <button type="button" class="btn" [disabled]="groups.loading()" (click)="groups.loadMore()">{{ s['community.loadMore'] }}</button>
          </div>
        </ng-template>
      </div>
    </section>

    <section #discussionsEl class="ck-panel cd-section">
      <div class="ck-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">forum</span>{{ c.TAB_DISCUSSIONS }}</h2>
        <span class="badge badge-muted">{{ discussionRows().length }}</span>
      </div>
      <div class="ck-panel-body">
        <tohfa-ck-cc-state *ngIf="discussionsState() !== 'ready'; else discussionsTpl" [state]="discussionsState()" [error]="discussions.error()" [emptyTitle]="s['community.empty.discussions']" (retry)="discussions.refresh()"></tohfa-ck-cc-state>
        <ng-template #discussionsTpl>
          <div class="cc-rows">
            <button *ngFor="let row of discussionRows()" type="button" class="cc-row-card" (click)="nav.go({ view: 'qa_chat', question: row.id })">
              <p class="name">{{ row.title }}</p>
              <p class="meta">{{ row.meta }}</p>
            </button>
          </div>
          <div *ngIf="discussions.hasMore()" class="btn-row">
            <button type="button" class="btn" [disabled]="discussions.loading()" (click)="discussions.loadMore()">{{ s['community.loadMore'] }}</button>
          </div>
        </ng-template>
      </div>
    </section>

    <div class="grid-2 cd-grid">
      <section #knowledgeEl class="ck-panel">
        <div class="ck-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">menu_book</span>{{ c.TAB_KNOWLEDGE }}</h2>
        </div>
        <div class="ck-panel-body">
          <tohfa-ck-cc-state state="empty" [emptyTitle]="s['community.gap.knowledge.title']"></tohfa-ck-cc-state>
        </div>
      </section>

      <section #announcementsEl class="ck-panel">
        <div class="ck-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">campaign</span>{{ c.TAB_ANNOUNCEMENTS }}</h2>
        </div>
        <div class="ck-panel-body">
          <tohfa-ck-cc-state state="empty" [emptyTitle]="s['community.gap.announcements.title']"></tohfa-ck-cc-state>
        </div>
      </section>
    </div>

    <div class="ck-form-footer">
      <p *ngIf="archiveError() !== null" class="error-text spacer" role="alert">{{ archiveErrorText() }}</p>
      <button type="button" class="btn btn-danger" [disabled]="archiveDisabled()" [attr.aria-busy]="archiving()" (click)="askArchive()">
        <span class="material-symbols-outlined" aria-hidden="true">archive</span>
        <span>{{ archiving() ? s['community.action.saving'] : c.ARCHIVE_COMMUNITY }}</span>
      </button>
    </div>

    <tohfa-ck-cc-confirm
      *ngIf="confirmOpen()"
      [title]="s['community.archive.confirm.title']"
      [message]="s['community.archive.confirm.message']"
      [confirmText]="s['community.archive.confirm.action']"
      [cancelText]="s['community.action.cancel']"
      [destructive]="true"
      (cancel)="confirmOpen.set(false)"
      (confirm)="archive()"
    ></tohfa-ck-cc-confirm>
  `,
})
export class CommunityDetailsComponent implements OnInit, OnDestroy {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  readonly s = COMMUNITY_STRINGS;
  readonly c = COMMUNITIES_STRINGS;
  readonly tabs = DETAIL_TABS;
  readonly noValue = dash();

  private readonly can = (code: string): boolean => this.rbac.can(code);
  readonly allowed = canModerateCommunities(this.can);
  /** Discussions are read through the learning permission, a different grant. */
  readonly discussionsAllowed = canManageLearning(this.can);
  readonly menuVariant = detailsMenuVariant((code) => this.rbac.can(code));

  readonly dto = signal<CommunityDto | undefined>(undefined);
  readonly members = new NumberedPager<CommunityMemberDto>();
  readonly groups = new NumberedPager<LearningGroupDto>();
  readonly discussions = new NumberedPager<QaQuestionSummaryDto>();

  readonly activeTab = signal<DetailTabId>('overview');
  readonly menuOpen = signal(false);
  readonly confirmOpen = signal(false);
  readonly archiving = signal(false);
  readonly archiveError = signal<unknown>(null);
  readonly success = signal(false);

  readonly view = computed(() => communityDetailView(this.dto()));
  readonly archiveDisabled = computed(() => detailsArchiveDisabled({ allowed: this.allowed, dto: this.dto(), pending: this.archiving() }));
  readonly archiveErrorText = computed(() => errorMessage(this.archiveError()));
  readonly memberRows = computed(() => this.members.items().map(memberRow));
  readonly groupRows = computed(() => this.groups.items().map(communityGroupRow));
  readonly discussionRows = computed(() => this.discussions.items().map(questionRow));
  readonly membersState = computed(() =>
    sectionState({ allowed: this.allowed, count: this.members.items().length, loading: this.members.loading(), error: this.members.error() }),
  );
  readonly groupsState = computed(() =>
    sectionState({ allowed: this.allowed, count: this.groups.items().length, loading: this.groups.loading(), error: this.groups.error() }),
  );
  readonly discussionsState = computed(() =>
    sectionState({
      allowed: this.discussionsAllowed,
      count: this.discussions.items().length,
      loading: this.discussions.loading(),
      error: this.discussions.error(),
    }),
  );

  private communitySub: Subscription | undefined;
  private archiveSub: Subscription | undefined;

  ngOnInit(): void {
    const id = this.nav.community();
    this.loadCommunity();
    const ok = this.allowed && id !== undefined;
    this.members.reset(ok ? (page) => this.api.listCommunityMembers(id, { page }) : null);
    this.groups.reset(ok ? (page) => this.api.listCommunityGroups(id, { page }) : null);
    this.discussions.reset(
      this.discussionsAllowed && id !== undefined ? (page) => this.api.listQuestions({ communityId: id, page }) : null,
    );
  }

  ngOnDestroy(): void {
    this.communitySub?.unsubscribe();
    this.archiveSub?.unsubscribe();
    this.members.destroy();
    this.groups.destroy();
    this.discussions.destroy();
  }

  sectionEl(id: DetailTabId, ...els: HTMLElement[]): HTMLElement | undefined {
    return els[DETAIL_TABS.findIndex((t) => t.id === id)];
  }

  jump(id: DetailTabId, el: HTMLElement | undefined): void {
    this.activeTab.set(id);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  edit(): void {
    this.nav.go({ view: 'create_community', community: this.nav.community(), edit: true });
  }

  askArchive(): void {
    if (this.archiveDisabled()) return;
    this.confirmOpen.set(true);
  }

  archive(): void {
    this.confirmOpen.set(false);
    const dto = this.dto();
    if (this.archiveDisabled() || dto === undefined) return;
    this.archiving.set(true);
    this.archiveError.set(null);
    this.success.set(false);
    this.archiveSub = this.api.archiveCommunity(dto.id).subscribe({
      next: () => {
        this.archiving.set(false);
        this.success.set(true);
        // Mobile invalidates the community module: re-read the community and its groups.
        this.loadCommunity();
        this.groups.refresh();
      },
      error: (err: unknown) => {
        this.archiving.set(false);
        this.archiveError.set(err);
      },
    });
  }

  private loadCommunity(): void {
    const id = this.nav.community();
    this.communitySub?.unsubscribe();
    if (!this.allowed || id === undefined) return;
    // Mobile draws no error for this read: an unloaded community keeps every value as the dash.
    this.communitySub = this.api.getCommunity(id).subscribe({
      next: (dto) => this.dto.set(dto),
      error: () => undefined,
    });
  }
}
