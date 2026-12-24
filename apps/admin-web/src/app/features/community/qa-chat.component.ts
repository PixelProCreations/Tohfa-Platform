/**
 * Community & Knowledge view `qa_chat` (mobile QuestionAnswerChatScreen.tsx, origin/Dev).
 *
 * One Q&A thread (BR-59u): GET /admin/qa/questions/{id} (learning.admin.manage), the question and
 * every answer, unmasked; a bubble's side follows the AUTHOR's role, not the viewer (qaThreadView).
 * Reply: POST .../answers (farmer.learning.qa_participate, body from buildAnswerBody); the box is
 * cleared only once the reply is stored. No message has an edit or delete control (mobile draws
 * none).
 *
 * The thread menu, exactly mobile's: View Details and Edit Community open the question's own
 * community (disabled when it has none); Block / Unblock Chat moderates THIS question
 * (PATCH .../moderate { isBlocked }, community.group.moderate); Block Community and Deactivate
 * Community have no endpoint and stay drawn, disabled; Archive community archives the question's
 * community (POST /admin/communities/{id}/archive, community.group.moderate); one gap note. Block
 * and Archive ask first; nothing reports success before its request settled.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal, type OnDestroy, type OnInit } from '@angular/core';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import { CcConfirmComponent, CcStateComponent } from './community-communities-parts.component';
import { canManageLearning, chatControls, chatState, moderationPrompt, type ModerationPrompt } from './community-communities.logic';
import { COMMUNITIES_STRINGS } from './community-communities.strings';
import { buildAnswerBody, qaThreadView, threadSubtitle } from './communities.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS, ct, type CommunityStringKey } from './community.strings';
import type { QaQuestionDetailDto } from './community.types';

type ChatDialog = { kind: 'moderate'; prompt: ModerationPrompt } | { kind: 'archive'; communityId: string } | null;

@Component({
  selector: 'tohfa-ck-qa-chat',
  standalone: true,
  imports: [CommonModule, CcStateComponent, CcConfirmComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css', './community-communities.css'],
  template: `
    <div *ngIf="archived()" class="ck-note ck-note-success" role="status">
      <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
      <span class="spacer">{{ s['community.publish.success.title'] }}: {{ s['community.community.archived'] }}</span>
      <button type="button" class="link-btn" (click)="archived.set(false)">{{ s['community.action.ok'] }}</button>
    </div>

    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">forum</span>{{ subtitle() }}</h2>
        <span class="cc-menu-wrap">
          <button type="button" class="icon-btn" [attr.aria-label]="c.LIST_ACTIONS_A11Y" [attr.aria-expanded]="menuOpen()" (click)="menuOpen.set(true)">
            <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
          </button>
          <ng-container *ngIf="menuOpen()">
            <div class="cc-menu-backdrop" (click)="menuOpen.set(false)"></div>
            <div class="cc-menu" role="menu">
              <button type="button" role="menuitem" class="cc-menu-item" [disabled]="controls().communityId === undefined" (click)="openCommunity(false)">
                <span class="material-symbols-outlined" aria-hidden="true">visibility</span>{{ c.MENU_VIEW_DETAILS }}
              </button>
              <button type="button" role="menuitem" class="cc-menu-item" [disabled]="controls().communityId === undefined" (click)="openCommunity(true)">
                <span class="material-symbols-outlined" aria-hidden="true">edit</span>{{ c.MENU_EDIT_COMMUNITY }}
              </button>
              <button type="button" role="menuitem" class="cc-menu-item" [disabled]="controls().blockDisabled" (click)="askModerate()">
                <span class="material-symbols-outlined" aria-hidden="true">block</span>{{ text(controls().blockLabelKey) }}
              </button>
              <button type="button" role="menuitem" class="cc-menu-item danger" disabled>
                <span class="material-symbols-outlined" aria-hidden="true">cancel</span>{{ c.MENU_BLOCK_COMMUNITY }}
              </button>
              <button type="button" role="menuitem" class="cc-menu-item danger" disabled>
                <span class="material-symbols-outlined" aria-hidden="true">pause_circle</span>{{ c.MENU_DEACTIVATE_COMMUNITY }}
              </button>
              <button type="button" role="menuitem" class="cc-menu-item" [disabled]="controls().archiveDisabled" (click)="askArchive()">
                <span class="material-symbols-outlined" aria-hidden="true">archive</span>{{ c.ARCHIVE_COMMUNITY }}
              </button>
              <p class="cc-menu-note">{{ s['community.gap.chat.actions'] }}</p>
            </div>
          </ng-container>
        </span>
      </div>

      <div class="ck-panel-body">
        <ng-container [ngSwitch]="state()">
          <tohfa-ck-cc-state *ngSwitchCase="'denied'" state="denied"></tohfa-ck-cc-state>
          <tohfa-ck-cc-state *ngSwitchCase="'noThread'" state="empty" [emptyTitle]="s['community.chat.noThread']"></tohfa-ck-cc-state>
          <tohfa-ck-cc-state *ngSwitchCase="'error'" state="error" [error]="loadError()" (retry)="load()"></tohfa-ck-cc-state>
          <tohfa-ck-cc-state *ngSwitchCase="'loading'" state="loading"></tohfa-ck-cc-state>
          <div *ngSwitchCase="'ready'" class="ck-thread">
            <div *ngFor="let m of messages(); trackBy: trackMessage" class="bubble" [ngClass]="'bubble-' + m.side">
              <p class="bubble-author">{{ m.author }}</p>
              <p *ngIf="m.title !== null" class="bubble-author">{{ m.title }}</p>
              <p class="bubble-text">{{ m.content }}</p>
              <p *ngIf="m.blockedNote !== null" class="bubble-blocked">{{ m.blockedNote }}</p>
              <p class="bubble-time">{{ m.timestamp }}</p>
            </div>
            <p *ngIf="noAnswers()" class="cc-awaiting">{{ s['community.chat.noAnswers'] }}</p>
          </div>
        </ng-container>

        <p *ngIf="inputErrorKey() as key" class="error-text" role="alert">{{ text(key) }}</p>
        <p *ngIf="actionError() !== null" class="error-text" role="alert">{{ actionErrorText() }}</p>
        <form class="cc-composer" (submit)="$event.preventDefault(); send()" novalidate>
          <textarea
            class="input"
            rows="2"
            [placeholder]="c.CHAT_REPLY_PLACEHOLDER"
            [attr.aria-label]="c.CHAT_REPLY_PLACEHOLDER"
            [value]="input()"
            (input)="input.set($any($event.target).value)"
          ></textarea>
          <button type="submit" class="btn btn-primary" [disabled]="controls().sendDisabled" [attr.aria-busy]="posting()" [attr.aria-label]="c.CHAT_SEND_A11Y" [title]="c.CHAT_SEND_A11Y">
            <span class="material-symbols-outlined" aria-hidden="true">send</span>
          </button>
        </form>
      </div>
    </section>

    <ng-container *ngIf="dialog() as d">
      <tohfa-ck-cc-confirm
        *ngIf="d.kind === 'moderate'"
        [title]="text(d.prompt.titleKey)"
        [message]="text(d.prompt.messageKey)"
        [confirmText]="text(d.prompt.actionKey)"
        [cancelText]="s['community.action.cancel']"
        [destructive]="d.prompt.destructive"
        (cancel)="dialog.set(null)"
        (confirm)="moderate(d.prompt)"
      ></tohfa-ck-cc-confirm>
      <tohfa-ck-cc-confirm
        *ngIf="d.kind === 'archive'"
        [title]="s['community.archive.confirm.title']"
        [message]="s['community.archive.confirm.message']"
        [confirmText]="s['community.archive.confirm.action']"
        [cancelText]="s['community.action.cancel']"
        [destructive]="true"
        (cancel)="dialog.set(null)"
        (confirm)="archive(d.communityId)"
      ></tohfa-ck-cc-confirm>
    </ng-container>
  `,
})
export class QaChatComponent implements OnInit, OnDestroy {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  readonly s = COMMUNITY_STRINGS;
  readonly c = COMMUNITIES_STRINGS;

  private readonly can = (code: string): boolean => this.rbac.can(code);
  readonly allowed = canManageLearning(this.can);

  readonly dto = signal<QaQuestionDetailDto | undefined>(undefined);
  readonly loadError = signal<unknown>(null);
  readonly input = signal('');
  readonly inputErrorKey = signal<CommunityStringKey | null>(null);
  readonly menuOpen = signal(false);
  readonly dialog = signal<ChatDialog>(null);
  readonly posting = signal(false);
  readonly moderating = signal(false);
  readonly archiving = signal(false);
  readonly archived = signal(false);
  readonly actionError = signal<unknown>(null);

  readonly state = computed(() =>
    chatState({ allowed: this.allowed, questionId: this.nav.question(), hasThread: this.dto() !== undefined, error: this.loadError() }),
  );
  readonly messages = computed(() => {
    const dto = this.dto();
    return dto === undefined ? [] : qaThreadView(dto);
  });
  readonly noAnswers = computed(() => this.dto()?.answers.length === 0);
  readonly subtitle = computed(() => threadSubtitle(this.dto()));
  readonly controls = computed(() =>
    chatControls({
      can: this.can,
      dto: this.dto(),
      input: this.input(),
      posting: this.posting(),
      moderating: this.moderating(),
      archiving: this.archiving(),
    }),
  );
  readonly actionErrorText = computed(() => errorMessage(this.actionError()));

  private readonly subs: Subscription[] = [];
  private loadSub: Subscription | undefined;

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.loadSub?.unsubscribe();
    this.subs.forEach((sub) => sub.unsubscribe());
  }

  text(key: CommunityStringKey): string {
    return ct(key);
  }

  trackMessage(_index: number, m: { id: string }): string {
    return m.id;
  }

  load(): void {
    const id = this.nav.question();
    this.loadSub?.unsubscribe();
    this.loadError.set(null);
    if (!this.allowed || id === undefined) return;
    this.loadSub = this.api.getQuestion(id).subscribe({
      next: (dto) => this.dto.set(dto),
      error: (err: unknown) => this.loadError.set(err),
    });
  }

  openCommunity(edit: boolean): void {
    const communityId = this.controls().communityId;
    if (communityId === undefined) return;
    this.menuOpen.set(false);
    this.nav.go(edit ? { view: 'create_community', community: communityId, edit: true } : { view: 'community_details', community: communityId });
  }

  send(): void {
    const dto = this.dto();
    if (this.controls().sendDisabled || dto === undefined) return;
    const built = buildAnswerBody(this.input());
    if (!built.ok) {
      this.inputErrorKey.set(built.errorKey);
      return;
    }
    this.inputErrorKey.set(null);
    this.actionError.set(null);
    this.posting.set(true);
    this.subs.push(
      this.api.postAnswer(dto.id, built.body.content).subscribe({
        next: () => {
          this.posting.set(false);
          this.input.set('');
          this.load();
        },
        error: (err: unknown) => {
          this.posting.set(false);
          this.actionError.set(err);
        },
      }),
    );
  }

  askModerate(): void {
    const dto = this.dto();
    if (this.controls().blockDisabled || dto === undefined) return;
    this.menuOpen.set(false);
    this.dialog.set({ kind: 'moderate', prompt: moderationPrompt(dto.isBlocked) });
  }

  moderate(prompt: ModerationPrompt): void {
    this.dialog.set(null);
    const dto = this.dto();
    if (this.controls().blockDisabled || dto === undefined) return;
    this.actionError.set(null);
    this.moderating.set(true);
    this.subs.push(
      this.api.moderateQuestion(dto.id, prompt.body).subscribe({
        next: () => {
          this.moderating.set(false);
          this.load();
        },
        error: (err: unknown) => {
          this.moderating.set(false);
          this.actionError.set(err);
        },
      }),
    );
  }

  askArchive(): void {
    const communityId = this.controls().communityId;
    if (this.controls().archiveDisabled || communityId === undefined) return;
    this.menuOpen.set(false);
    this.dialog.set({ kind: 'archive', communityId });
  }

  archive(communityId: string): void {
    this.dialog.set(null);
    if (this.controls().archiveDisabled) return;
    this.actionError.set(null);
    this.archived.set(false);
    this.archiving.set(true);
    this.subs.push(
      this.api.archiveCommunity(communityId).subscribe({
        next: () => {
          this.archiving.set(false);
          this.archived.set(true);
        },
        error: (err: unknown) => {
          this.archiving.set(false);
          this.actionError.set(err);
        },
      }),
    );
  }
}
