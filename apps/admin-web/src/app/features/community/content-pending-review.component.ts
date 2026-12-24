/**
 * Community & Knowledge view `content_pending_review` (mobile ContentPendingReviewScreen.tsx,
 * origin/Dev). Opened from the library for a reviewer when a row is PENDING_REVIEW.
 *
 * The long meta card (every designed row, dashes for the ones the API has no field for), the
 * Description, the Video card (videos only), and Version history: the real created day with a
 * dashed actor, then the "Version history is not tracked" gap. Edit opens the item's form with
 * edit=1. The footer (ContentActionsComponent, reviewer variant) carries the review button
 * (approve / reject for a reviewer), Publish / Unpublish and Cancel; a settled publish returns to
 * the Knowledge Library, as mobile's onPublishSuccess does.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, type OnDestroy, type OnInit } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { ContentActionsComponent } from './community-content-actions.component';
import { ContentMetaCardComponent } from './community-content-parts.component';
import { ContentItemState } from './community-content.data';
import { contentEditTarget, versionHistoryLine, versionHistoryState } from './community-content.logic';
import { COMMUNITY_CONTENT_STRINGS } from './community-content.strings';
import { canManageLearning, contentDetailView, type Can } from './community.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS } from './community.strings';

@Component({
  selector: 'tohfa-ck-content-pending-review',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, ContentMetaCardComponent, ContentActionsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  template: `
    <div class="ck-detail-grid">
      <div class="stack">
        <section class="ck-panel">
          <div class="ck-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">description</span>{{ c.description }}</h2>
            <button type="button" class="btn btn-sm" [disabled]="editTarget() === null" [attr.aria-label]="c.editContentDetails" (click)="edit()">
              <span class="material-symbols-outlined" aria-hidden="true">edit</span>
              <span>{{ c.editContentDetails }}</span>
            </button>
          </div>
          <div class="ck-panel-body">
            <p class="body-text">{{ view().description }}</p>
          </div>
        </section>

        <tohfa-ck-meta-card *ngIf="view().videoRows as videoRows" [title]="s['community.section.video']" [rows]="videoRows"></tohfa-ck-meta-card>

        <section class="ck-panel">
          <div class="ck-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">history</span>{{ c.versionHistory }}</h2>
          </div>
          <div class="ck-panel-body">
            <p class="meta">{{ versionLine() }}</p>
            <ng-container [ngSwitch]="history()">
              <tohfa-customer-state
                *ngSwitchCase="'denied'"
                kind="empty"
                icon="lock"
                [title]="s['community.denied.title']"
                [subtitle]="s['community.denied.subtitle']"
              ></tohfa-customer-state>
              <tohfa-customer-state *ngSwitchCase="'loading'" kind="loading"></tohfa-customer-state>
              <tohfa-customer-state
                *ngSwitchCase="'error'"
                kind="error"
                [message]="errorText()"
                (retry)="item.reload()"
              ></tohfa-customer-state>
              <tohfa-customer-state *ngSwitchCase="'gap'" kind="empty" [title]="s['community.gap.versions.title']"></tohfa-customer-state>
            </ng-container>
          </div>
        </section>
      </div>

      <div class="stack">
        <tohfa-ck-meta-card [title]="s['ck.title.content_pending_review']" [rows]="view().metaRows"></tohfa-ck-meta-card>
      </div>
    </div>

    <tohfa-ck-content-actions
      [state]="item"
      [can]="can"
      [allowed]="allowed"
      variant="reviewer"
      (cancel)="nav.back()"
      (published)="nav.go({ view: 'knowledge_library' })"
    ></tohfa-ck-content-actions>
  `,
})
export class ContentPendingReviewComponent implements OnInit, OnDestroy {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  readonly s = COMMUNITY_STRINGS;
  readonly c = COMMUNITY_CONTENT_STRINGS;

  readonly can: Can = (code) => this.rbac.can(code);
  readonly allowed = canManageLearning(this.can);

  readonly item = new ContentItemState(this.api);
  readonly view = computed(() => contentDetailView(this.item.content()));
  readonly editTarget = computed(() => contentEditTarget(this.nav.kind(), this.nav.id(), this.allowed));
  readonly versionLine = computed(() => versionHistoryLine(this.view().createdText));
  readonly history = computed(() =>
    versionHistoryState({ allowed: this.allowed, loading: this.item.loading(), error: this.item.error() }),
  );
  readonly errorText = computed(() => errorMessage(this.item.error()));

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
  }

  ngOnDestroy(): void {
    this.item.destroy();
  }

  edit(): void {
    const target = this.editTarget();
    if (target !== null) this.nav.go(target);
  }
}
