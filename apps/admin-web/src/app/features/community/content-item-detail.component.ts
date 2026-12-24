/**
 * Community & Knowledge view `content_item_detail` (mobile ContentItemDetailScreen.tsx +
 * useContentItem.ts, origin/Dev). One item (BR-59m), read from the resource its `kind` names:
 * GET /admin/learning/{articles|videos|trainings|groups}/{id} (learning.admin.manage).
 *
 * Sections, as mobile: the short meta card (Published / Review / Featured), Description, the
 * article body (articles only), the Video card (videos only), the Group Feed & Media section and a
 * Delete group action (groups only), and Replies: the Q&A questions about this item
 * (GET /admin/qa/questions?contentType&contentId), each opening its qa_chat thread.
 * Edit opens the item's form (article / video / group; a training has none) with edit=1.
 * The footer is ContentActionsComponent (publish / review).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, type OnDestroy, type OnInit } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { questionRow, type QuestionRowView } from './communities.logic';
import { ContentActionsComponent } from './community-content-actions.component';
import { ContentMetaCardComponent } from './community-content-parts.component';
import { ContentItemState, PagedList } from './community-content.data';
import { contentEditTarget, detailFooterVariant, qaQueryForContent, repliesState } from './community-content.logic';
import { COMMUNITY_CONTENT_STRINGS } from './community-content.strings';
import { canManageLearning, contentDetailView, type Can } from './community.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS } from './community.strings';
import type { QaQuestionSummaryDto } from './community.types';
import { GroupActionsComponent } from './group-actions.component';
import { GroupFeedComponent } from './group-feed.component';

@Component({
  selector: 'tohfa-ck-content-item-detail',
  standalone: true,
  imports: [
    CommonModule,
    CustomerStateComponent,
    ContentMetaCardComponent,
    ContentActionsComponent,
    GroupFeedComponent,
    GroupActionsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  styles: [
    `
      .cid-toolbar {
        margin-bottom: var(--space-16);
      }
      .cid-side-actions {
        margin-top: var(--space-12);
      }
    `,
  ],
  template: `
    <div class="ck-detail-grid">
      <div class="stack">
        <section class="ck-panel">
          <div class="ck-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">description</span>{{ c.description }}</h2>
            <button type="button" class="btn btn-sm" [disabled]="editTarget() === null || item.content() === undefined" [attr.aria-label]="c.editContentDetails" (click)="edit()">
              <span class="material-symbols-outlined" aria-hidden="true">edit</span>
              <span>{{ c.editContentDetails }}</span>
            </button>
          </div>
          <div class="ck-panel-body">
            <p class="body-text">{{ view().description }}</p>
          </div>
        </section>

        <section *ngIf="view().body !== null" class="ck-panel">
          <div class="ck-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">article</span>{{ s['community.section.body'] }}</h2>
          </div>
          <div class="ck-panel-body">
            <p class="body-text">{{ view().body }}</p>
          </div>
        </section>

        <tohfa-ck-meta-card *ngIf="view().videoRows as videoRows" [title]="s['community.section.video']" [rows]="videoRows"></tohfa-ck-meta-card>

        <tohfa-ck-group-feed *ngIf="isGroup()" [groupId]="nav.id()!" [allowed]="allowed"></tohfa-ck-group-feed>

        <section class="ck-panel">
          <div class="ck-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">forum</span>{{ c.replies }}</h2>
            <span *ngIf="replies() === 'ready'" class="badge badge-muted">{{ replyRows().length }}</span>
          </div>
          <div *ngIf="replies() !== 'ready'" class="ck-panel-body">
            <tohfa-customer-state
              *ngIf="replies() === 'denied'"
              kind="empty"
              icon="lock"
              [title]="s['community.denied.title']"
              [subtitle]="s['community.denied.subtitle']"
            ></tohfa-customer-state>
            <tohfa-customer-state *ngIf="replies() === 'loading'" kind="loading"></tohfa-customer-state>
            <tohfa-customer-state
              *ngIf="replies() === 'content-error'"
              kind="error"
              [message]="errorText(item.error())"
              (retry)="item.reload()"
            ></tohfa-customer-state>
            <tohfa-customer-state
              *ngIf="replies() === 'replies-error'"
              kind="error"
              [message]="errorText(questions.error())"
              (retry)="questions.reload()"
            ></tohfa-customer-state>
            <tohfa-customer-state *ngIf="replies() === 'empty'" kind="empty" [title]="s['community.empty.replies']"></tohfa-customer-state>
          </div>
          <div *ngIf="replies() === 'ready'" class="ck-panel-flush-rows">
            <button *ngFor="let row of replyRows(); trackBy: trackReply" type="button" class="click-row" (click)="openChat(row.id)">
              <span class="ck-row-main">
                <span class="row-between">
                  <span class="name">{{ row.sender }}</span>
                  <span *ngIf="row.replied" class="badge badge-ok">{{ s['community.replies.replied'] }}</span>
                </span>
                <span class="meta">{{ row.title }}</span>
                <span class="caption">{{ row.timestamp }}</span>
              </span>
              <span class="material-symbols-outlined ck-row-chevron" aria-hidden="true">chevron_right</span>
            </button>
          </div>
        </section>
      </div>

      <div class="stack">
        <tohfa-ck-meta-card [title]="s['ck.title.content_item_detail']" [rows]="view().shortMetaRows"></tohfa-ck-meta-card>
        <div *ngIf="isGroup()" class="cid-side-actions">
          <button
            type="button"
            class="btn btn-danger btn-block"
            [disabled]="!allowed || item.content() === undefined"
            [attr.aria-label]="s['community.group.actions.delete']"
            (click)="groupActions.requestDelete({ groupId: nav.id()!, groupName: view().title })"
          >
            <span class="material-symbols-outlined" aria-hidden="true">delete</span>
            <span>{{ s['community.group.actions.delete'] }}</span>
          </button>
        </div>
      </div>
    </div>

    <tohfa-ck-content-actions
      [state]="item"
      [can]="can"
      [allowed]="allowed"
      [variant]="footer"
      (cancel)="nav.back()"
      (viewChat)="openChat(firstQuestionId())"
    ></tohfa-ck-content-actions>

    <tohfa-ck-group-actions #groupActions (deleted)="nav.back()" (archived)="item.reload()"></tohfa-ck-group-actions>
  `,
})
export class ContentItemDetailComponent implements OnInit, OnDestroy {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  readonly s = COMMUNITY_STRINGS;
  readonly c = COMMUNITY_CONTENT_STRINGS;

  readonly can: Can = (code) => this.rbac.can(code);
  readonly allowed = canManageLearning(this.can);
  readonly footer = detailFooterVariant(this.can);

  readonly item = new ContentItemState(this.api);
  readonly questions = new PagedList<QaQuestionSummaryDto>((page) =>
    this.api.listQuestions({ ...(qaQueryForContent(this.nav.kind(), this.nav.id()) ?? {}), page }),
  );

  readonly view = computed(() => contentDetailView(this.item.content()));
  readonly isGroup = computed(() => this.nav.kind() === 'group' && this.nav.id() !== undefined);
  readonly editTarget = computed(() => contentEditTarget(this.nav.kind(), this.nav.id(), this.allowed));
  readonly replyRows = computed(() => this.questions.items().map(questionRow));
  readonly firstQuestionId = computed(() => this.replyRows()[0]?.id);
  readonly replies = computed(() =>
    repliesState({
      allowed: this.allowed,
      contentLoading: this.item.loading(),
      contentError: this.item.error(),
      repliesLoading: this.questions.loading(),
      repliesError: this.questions.error(),
      count: this.replyRows().length,
    }),
  );

  constructor() {
    // Mobile draws the opened item's title in the header once it has loaded.
    effect(
      () => {
        if (this.item.content() !== undefined) this.nav.titleOverride.set(this.view().title);
      },
      { allowSignalWrites: true },
    );
  }

  ngOnInit(): void {
    this.item.load(this.nav.kind(), this.nav.id(), this.allowed);
    if (this.allowed && qaQueryForContent(this.nav.kind(), this.nav.id()) !== null) this.questions.reload();
  }

  ngOnDestroy(): void {
    this.item.destroy();
    this.questions.destroy();
  }

  edit(): void {
    const target = this.editTarget();
    if (target !== null) this.nav.go(target);
  }

  /** A question's thread; with none, qa_chat opens on "No conversation is open", as mobile. */
  openChat(questionId: string | undefined): void {
    this.nav.go({ view: 'qa_chat', question: questionId });
  }

  errorText(err: unknown): string {
    return errorMessage(err);
  }

  trackReply(_: number, row: QuestionRowView): string {
    return row.id;
  }
}
