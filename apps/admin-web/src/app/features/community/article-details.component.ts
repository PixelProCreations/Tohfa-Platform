/**
 * Community & Knowledge view `article_details` (mobile ArticleDetailsScreen.tsx, origin/Dev).
 *
 * One article (BR-59m): GET /admin/learning/articles/{id} (learning.admin.manage), only when the
 * opened item is an article. The banner card (mobile draws a decorative field illustration, not
 * the article's photos; it is decoration here too) shows the title, the published-axis badge, the
 * "Article" badge, the meta line and "Submitted <day>"; pressing it opens content_item_detail.
 * "Recent messages" is the mobile gap: the thread count is the dash and the panel says messages
 * are not built. The send button opens qa_chat with no thread, as mobile.
 *
 * The Edit popup PATCHes the title alone (BR-59d); its status chips are drawn disabled because an
 * article's only state is isPublished (Publish / Unpublish live on the content detail). Mobile's
 * "Open Full Editor" is not drawn: the flow never passes it to this screen.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal, type OnDestroy, type OnInit } from '@angular/core';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { ContentNoticeComponent } from './community-content-parts.component';
import {
  ARTICLE_STATUS_CHIPS,
  articleChipSelected,
  articleThreadsState,
  buildArticleTitleBody,
  type ArticleStatusChip,
} from './community-content.logic';
import { COMMUNITY_CONTENT_STRINGS } from './community-content.strings';
import { NO_VALUE, articleDetailView, canManageLearning, type Can } from './community.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS, ct, type CommunityStringKey } from './community.strings';
import type { LearningArticleDto } from './community.types';

@Component({
  selector: 'tohfa-ck-article-details',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, ContentNoticeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  styles: [
    `
      .banner-card {
        display: block;
        width: 100%;
        padding: 0;
        overflow: hidden;
        text-align: left;
        cursor: pointer;
        font: inherit;
        color: inherit;
      }
      .banner-art {
        height: 120px;
        background: linear-gradient(180deg, var(--ok-bg) 0%, var(--warn-bg) 60%, var(--ok-bd) 100%);
      }
      .banner-info {
        padding: var(--space-16) var(--space-18);
      }
      .badges {
        display: flex;
        gap: var(--space-6);
        flex-shrink: 0;
      }
      .art-chip-label {
        margin: var(--space-12) 0 var(--space-6);
      }
    `,
  ],
  template: `
    <div class="ck-detail-grid">
      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">article</span>{{ view().title }}</h2>
          <div class="row">
            <button type="button" class="btn btn-sm" [attr.aria-label]="c.editArticle" (click)="openEdit()">
              <span class="material-symbols-outlined" aria-hidden="true">edit_square</span>
              <span>{{ c.editArticle }}</span>
            </button>
            <button type="button" class="btn btn-primary btn-sm" [attr.aria-label]="c.openQaChat" (click)="openChat()">
              <span class="material-symbols-outlined" aria-hidden="true">send</span>
              <span>{{ c.openQaChat }}</span>
            </button>
          </div>
        </div>
        <button type="button" class="banner-card" (click)="openDetails()">
          <div class="banner-art" aria-hidden="true"></div>
          <div class="banner-info">
            <div class="row-between">
              <span class="name">{{ view().title }}</span>
              <span class="badges">
                <span class="badge" [ngClass]="'badge-' + view().status">{{ view().statusText }}</span>
                <span class="badge badge-type">{{ c.articleBadge }}</span>
              </span>
            </div>
            <p class="meta">{{ view().subtitle }}</p>
            <p class="caption">{{ view().submittedText }}</p>
          </div>
        </button>
      </section>

      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">forum</span>{{ c.recentMessages }}</h2>
          <span class="badge badge-muted">{{ threadsText }}</span>
        </div>
        <div class="ck-panel-body">
          <ng-container [ngSwitch]="threads()">
            <tohfa-customer-state
              *ngSwitchCase="'denied'"
              kind="empty"
              icon="lock"
              [title]="s['community.denied.title']"
              [subtitle]="s['community.denied.subtitle']"
            ></tohfa-customer-state>
            <tohfa-customer-state *ngSwitchCase="'loading'" kind="loading"></tohfa-customer-state>
            <tohfa-customer-state *ngSwitchCase="'error'" kind="error" [message]="errorText(error())" (retry)="load()"></tohfa-customer-state>
            <tohfa-customer-state
              *ngSwitchCase="'gap'"
              kind="empty"
              [title]="s['community.gap.messages.title']"
              [subtitle]="s['community.gap.messages.subtitle']"
            ></tohfa-customer-state>
          </ng-container>
        </div>
      </section>
    </div>

    <div *ngIf="editOpen()" class="ck-overlay" (click)="closeEdit()">
      <div class="ck-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="ck-dialog-head">
          <h2>{{ c.editArticleTitle }}</h2>
          <button type="button" class="ck-dialog-close" [attr.aria-label]="c.close" (click)="closeEdit()">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>

        <label class="field">
          <span class="label">{{ c.articleTitleLabel }}</span>
          <input class="input" [placeholder]="c.articleTitlePlaceholder" [value]="titleValue()" (input)="titleDraft.set($any($event.target).value)" />
        </label>

        <p class="label art-chip-label">{{ c.articleStatusLabel }}</p>
        <div class="chips">
          <button
            *ngFor="let chip of statusChips"
            type="button"
            class="chip"
            disabled
            [class.selected]="chipSelected(chip.value)"
            [attr.aria-pressed]="chipSelected(chip.value)"
          >
            {{ chip.label }}
          </button>
        </div>
        <p class="ck-note ck-note-unavailable">{{ s['community.gap.article.status'] }}</p>
        <p *ngIf="titleErrorKey() as key" class="error-text" role="alert">{{ s[key] }}</p>
        <p *ngIf="saveError() !== null" class="ck-note ck-note-error" role="alert">{{ errorText(saveError()) }}</p>

        <div class="btn-row">
          <button type="button" class="btn" (click)="closeEdit()">{{ s['community.action.cancel'] }}</button>
          <button type="button" class="btn btn-primary" [disabled]="saveDisabled()" [attr.aria-busy]="saving()" (click)="save()">
            {{ saving() ? s['community.action.saving'] : c.saveChanges }}
          </button>
        </div>
      </div>
    </div>

    <tohfa-ck-notice [title]="s['community.action.saved.title']" [message]="notice()" (closed)="notice.set(null)"></tohfa-ck-notice>
  `,
})
export class ArticleDetailsComponent implements OnInit, OnDestroy {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  readonly s = COMMUNITY_STRINGS;
  readonly c = COMMUNITY_CONTENT_STRINGS;
  readonly statusChips = ARTICLE_STATUS_CHIPS;
  /** No Q&A listing is wired to this screen (mobile gap), so the count is the dash. */
  readonly threadsText = ct('community.article.threads', { count: NO_VALUE });

  private readonly can: Can = (code) => this.rbac.can(code);
  readonly allowed = canManageLearning(this.can);
  /** Only an opened ARTICLE is read (mobile articleId). */
  readonly articleId = computed(() => (this.nav.kind() === 'article' ? this.nav.id() : undefined));

  readonly article = signal<LearningArticleDto | undefined>(undefined);
  readonly pending = signal(false);
  readonly error = signal<unknown>(null);
  readonly view = computed(() => articleDetailView(this.article()));
  readonly threads = computed(() =>
    articleThreadsState({
      allowed: this.allowed,
      hasId: this.articleId() !== undefined,
      pending: this.pending(),
      error: this.error(),
      hasData: this.article() !== undefined,
    }),
  );

  readonly editOpen = signal(false);
  readonly titleDraft = signal<string | null>(null);
  readonly titleErrorKey = signal<CommunityStringKey | null>(null);
  readonly saving = signal(false);
  readonly saveError = signal<unknown>(null);
  readonly notice = signal<string | null>(null);
  /** The stored title until the administrator types; never the dash in an input. */
  readonly titleValue = computed(() => this.titleDraft() ?? this.article()?.title ?? '');
  readonly saveDisabled = computed(
    () => !this.allowed || this.articleId() === undefined || this.article() === undefined || this.saving(),
  );

  private sub: Subscription | undefined;

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  load(): void {
    const id = this.articleId();
    this.sub?.unsubscribe();
    this.error.set(null);
    if (!this.allowed || id === undefined) return;
    this.pending.set(true);
    this.sub = this.api.getArticle(id).subscribe({
      next: (dto) => {
        this.article.set(dto);
        this.pending.set(false);
      },
      error: (err: unknown) => {
        this.error.set(err);
        this.pending.set(false);
      },
    });
  }

  openDetails(): void {
    this.nav.go({ view: 'content_item_detail', kind: this.nav.kind(), id: this.nav.id() });
  }

  openChat(): void {
    this.nav.go({ view: 'qa_chat' });
  }

  openEdit(): void {
    this.editOpen.set(true);
  }

  closeEdit(): void {
    this.editOpen.set(false);
    this.titleDraft.set(null);
    this.titleErrorKey.set(null);
    this.saveError.set(null);
  }

  chipSelected(chip: ArticleStatusChip): boolean {
    return articleChipSelected(chip, this.article()?.isPublished);
  }

  /** PATCH /admin/learning/articles/{id} { title }; the notice only after it settled. */
  save(): void {
    const id = this.articleId();
    if (this.saveDisabled() || id === undefined) return;
    const built = buildArticleTitleBody(this.titleValue());
    if (!built.ok) {
      this.titleErrorKey.set(built.errorKey);
      return;
    }
    this.titleErrorKey.set(null);
    this.saving.set(true);
    this.saveError.set(null);
    this.api.updateArticle(id, built.body).subscribe({
      next: () => {
        this.saving.set(false);
        this.closeEdit();
        this.notice.set(ct('community.article.updated'));
        this.load();
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.saveError.set(err);
      },
    });
  }

  errorText(err: unknown): string {
    return errorMessage(err);
  }
}
