/**
 * Community & Knowledge host (`/community?view=…`). The Super Admin mobile flow is the source of
 * truth (origin/Dev: apps/mobile/src/roles/admin/screens/community/CommunityKnowledgeFlow.tsx);
 * its thirteen routes map one to one onto `view` (community.logic COMMUNITY_VIEWS), and the rest
 * of mobile's stack state (selected content, community, question, create type, edit target) onto
 * the other query params (see community.logic "views").
 *
 * This component only maps the URL to a view component and owns the shared page header (title and
 * the mobile Back). Every read and write lives in the views (CommunityService), every decision in
 * the *.logic.ts files, and navigation in CommunityNav.
 *
 * Access: the route is guarded by farmer.learning.view (the gate of mobile's Community tile); each
 * view gates its own reads and actions on the permission mobile checks, failing closed. The server
 * decides independently.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type OnInit } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { AddVideoComponent } from './add-video.component';
import { ArticleDetailsComponent } from './article-details.component';
import { CommunitiesListComponent } from './communities-list.component';
import { HOME_HEADER_CREATE_TARGET } from './community-content.logic';
import { COMMUNITY_CONTENT_STRINGS } from './community-content.strings';
import { CommunityDetailsComponent } from './community-details.component';
import { CommunityHomeComponent } from './community-home.component';
import { canManageLearning, viewTitleKey } from './community.logic';
import { CommunityNav } from './community.nav';
import { COMMUNITY_STRINGS, ct } from './community.strings';
import { ContentItemDetailComponent } from './content-item-detail.component';
import { ContentPendingReviewComponent } from './content-pending-review.component';
import { CreateCommunityComponent } from './create-community.component';
import { CreateContentComponent } from './create-content.component';
import { CreateGroupComponent } from './create-group.component';
import { GroupsListComponent } from './groups-list.component';
import { KnowledgeLibraryComponent } from './knowledge-library.component';
import { QaChatComponent } from './qa-chat.component';

@Component({
  selector: 'tohfa-community-knowledge',
  standalone: true,
  imports: [
    CommonModule,
    CommunityHomeComponent,
    KnowledgeLibraryComponent,
    ContentItemDetailComponent,
    ContentPendingReviewComponent,
    ArticleDetailsComponent,
    QaChatComponent,
    CommunitiesListComponent,
    CommunityDetailsComponent,
    CreateCommunityComponent,
    GroupsListComponent,
    CreateGroupComponent,
    CreateContentComponent,
    AddVideoComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  styles: [':host { padding-bottom: var(--space-8); }'],
  template: `
    <header class="ck-page-header">
      <div class="ck-title-wrap">
        <span class="ck-title-chip" aria-hidden="true"><span class="material-symbols-outlined">menu_book</span></span>
        <div>
          <h1 class="ck-title">{{ title() }}</h1>
          <p class="ck-subtitle">{{ s['ck.host.subtitle'] }}</p>
        </div>
      </div>
      <div class="ck-header-actions">
        <button *ngIf="showHomeCreate()" type="button" class="btn btn-primary" [attr.aria-label]="c.homeCreateContent" (click)="nav.go(createTarget)">
          <span class="material-symbols-outlined" aria-hidden="true">add</span>
          <span>{{ c.homeCreateContent }}</span>
        </button>
        <button type="button" class="btn" (click)="nav.back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>{{ s['ck.host.back'] }}</span>
        </button>
      </div>
    </header>

    <ng-container [ngSwitch]="nav.view()">
      <tohfa-ck-community-home *ngSwitchCase="'home'"></tohfa-ck-community-home>
      <tohfa-ck-knowledge-library *ngSwitchCase="'knowledge_library'"></tohfa-ck-knowledge-library>
      <tohfa-ck-content-item-detail *ngSwitchCase="'content_item_detail'"></tohfa-ck-content-item-detail>
      <tohfa-ck-content-pending-review *ngSwitchCase="'content_pending_review'"></tohfa-ck-content-pending-review>
      <tohfa-ck-article-details *ngSwitchCase="'article_details'"></tohfa-ck-article-details>
      <tohfa-ck-qa-chat *ngSwitchCase="'qa_chat'"></tohfa-ck-qa-chat>
      <tohfa-ck-communities-list *ngSwitchCase="'all_communities'"></tohfa-ck-communities-list>
      <tohfa-ck-community-details *ngSwitchCase="'community_details'"></tohfa-ck-community-details>
      <tohfa-ck-create-community *ngSwitchCase="'create_community'"></tohfa-ck-create-community>
      <tohfa-ck-groups-list *ngSwitchCase="'all_groups'"></tohfa-ck-groups-list>
      <tohfa-ck-create-group *ngSwitchCase="'create_group'"></tohfa-ck-create-group>
      <tohfa-ck-create-content *ngSwitchCase="'create_content'"></tohfa-ck-create-content>
      <tohfa-ck-add-video *ngSwitchCase="'add_video'"></tohfa-ck-add-video>
    </ng-container>
  `,
})
export class CommunityKnowledgeComponent implements OnInit {
  readonly nav = inject(CommunityNav);
  private readonly rbac = inject(RbacService);
  readonly s = COMMUNITY_STRINGS;
  readonly c = COMMUNITY_CONTENT_STRINGS;
  readonly createTarget = HOME_HEADER_CREATE_TARGET;

  readonly showHomeCreate = computed(() => this.nav.view() === 'home' && canManageLearning((code) => this.rbac.can(code)));
  /** A view's loaded title (mobile's content screens draw the item title), else the view's own. */
  readonly title = computed(() => this.nav.titleOverride() ?? ct(viewTitleKey(this.nav.view(), this.nav.edit())));

  ngOnInit(): void {
    // Entering the module from outside starts a fresh in-module history for Back.
    this.nav.resetHistory();
  }
}
