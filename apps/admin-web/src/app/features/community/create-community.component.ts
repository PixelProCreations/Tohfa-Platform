/**
 * Community & Knowledge view `create_community` (mobile CreateCommunityScreen.tsx, origin/Dev).
 *
 * Create or edit a community (BR-59s, community.group.moderate). A community carries exactly four
 * fields (name, description, category, rules) and those are what is sent, built by
 * buildCommunityBody: POST /admin/communities, or PATCH /admin/communities/{id} when `edit=1`.
 * Everything else on the designed form has no field in the API, so it is drawn and disabled: the
 * cover image, language, visibility, membership method, posting and discussion permissions;
 * content moderation and managers are read-only text.
 *
 * An edit is held back until GET /admin/communities/{id} has answered and starts from it, so it
 * can never open blank and PATCH nothing. Success is shown only once the request settled; its OK
 * goes to all_communities (mobile onSubmitSuccess). A failure shows the server's error.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal, type OnDestroy, type OnInit } from '@angular/core';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import { CcStateComponent } from './community-communities-parts.component';
import {
  canModerateCommunities,
  categoryOptions,
  communityFormGate,
  communitySaveSuccessKey,
  formFromDto,
} from './community-communities.logic';
import { COMMUNITIES_STRINGS } from './community-communities.strings';
import { buildCommunityBody } from './communities.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS, ct, type CommunityStringKey } from './community.strings';
import type { CommunityDto } from './community.types';

/** The designed dropdowns that have no field on a community. */
const UNAVAILABLE_SETTINGS = ['FORM_VISIBILITY', 'FORM_MEMBERSHIP', 'FORM_POSTING', 'FORM_DISCUSSION'] as const;

@Component({
  selector: 'tohfa-ck-create-community',
  standalone: true,
  imports: [CommonModule, CcStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css', './community-communities.css'],
  template: `
    <ng-container [ngSwitch]="gate()">
      <tohfa-ck-cc-state *ngSwitchCase="'denied'" state="denied"></tohfa-ck-cc-state>
      <tohfa-ck-cc-state *ngSwitchCase="'noId'" state="empty" [emptyTitle]="s['community.gap.community.noId']"></tohfa-ck-cc-state>
      <tohfa-ck-cc-state *ngSwitchCase="'error'" state="error" [error]="loadError()" (retry)="load()"></tohfa-ck-cc-state>
      <tohfa-ck-cc-state *ngSwitchCase="'loading'" state="loading"></tohfa-ck-cc-state>
      <form *ngSwitchCase="'form'" (submit)="$event.preventDefault(); save()" novalidate>
        <div *ngIf="successKey() as key" class="ck-note ck-note-success" role="status">
          <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
          <span class="spacer">{{ s['community.publish.success.title'] }}: {{ text(key) }}</span>
          <button type="button" class="btn btn-primary" (click)="done()">{{ c.FORM_OK }}</button>
        </div>

        <div class="grid-2">
          <section class="ck-panel">
            <div class="ck-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">public</span>{{ c.FORM_SECTION_DETAILS }}</h2>
            </div>
            <div class="ck-panel-body">
              <label class="field">
                <span class="label">{{ c.FORM_NAME }} <span class="required">{{ c.REQUIRED_MARK }}</span></span>
                <input class="input" [value]="name()" (input)="name.set($any($event.target).value)" />
              </label>
              <label class="field">
                <span class="label">{{ c.FORM_DESCRIPTION }} <span class="required">{{ c.REQUIRED_MARK }}</span></span>
                <textarea class="input" rows="3" [value]="description()" (input)="description.set($any($event.target).value)"></textarea>
              </label>
              <label class="field">
                <span class="label">{{ c.FORM_CATEGORY }} <span class="required">{{ c.REQUIRED_MARK }}</span></span>
                <select class="select" [value]="category()" (change)="category.set($any($event.target).value)">
                  <option value="Select" disabled [selected]="category() === 'Select'">{{ c.FORM_SELECT }}</option>
                  <option *ngFor="let opt of categories()" [value]="opt" [selected]="category() === opt">{{ opt }}</option>
                </select>
              </label>
              <div class="field">
                <span class="label">{{ c.FORM_COVER }}</span>
                <div><button type="button" class="btn" disabled>{{ c.FORM_UPLOAD_IMAGES }}</button></div>
                <p class="hint">{{ s['community.gap.community.cover'] }}</p>
              </div>
              <label class="field">
                <span class="label">{{ c.FORM_LANGUAGE }} <span class="required">{{ c.REQUIRED_MARK }}</span></span>
                <select class="select" disabled [title]="s['community.gap.community.field']"><option>{{ c.FORM_SELECT }}</option></select>
              </label>
              <label class="field">
                <span class="label">{{ c.FORM_RULES }}</span>
                <textarea class="input" rows="3" [value]="rules()" (input)="rules.set($any($event.target).value)"></textarea>
              </label>
            </div>
          </section>

          <section class="ck-panel">
            <div class="ck-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">tune</span>{{ c.FORM_SECTION_SETTINGS }}</h2>
            </div>
            <div class="ck-panel-body">
              <label *ngFor="let key of unavailable" class="field">
                <span class="label">{{ c[key] }} <span class="required">{{ c.REQUIRED_MARK }}</span></span>
                <select class="select" disabled [title]="s['community.gap.community.field']"><option>{{ c.FORM_SELECT }}</option></select>
              </label>
              <div class="field">
                <span class="label cc-label-icon">{{ c.FORM_MODERATION }}<span class="material-symbols-outlined" aria-hidden="true">lock</span></span>
                <div class="cc-readonly">{{ c.FORM_MODERATION_VALUE }}</div>
              </div>
              <div class="field">
                <span class="label cc-label-icon">{{ c.FORM_MANAGERS }}<span class="material-symbols-outlined" aria-hidden="true">lock</span></span>
                <div class="cc-readonly">{{ c.FORM_MANAGERS_VALUE }}</div>
              </div>
              <p *ngIf="!allowed" class="error-text">{{ s['community.denied.subtitle'] }}</p>
              <p *ngIf="formErrorKey() as key" class="error-text" role="alert">{{ text(key) }}</p>
              <p *ngIf="saveError() !== null" class="error-text" role="alert">{{ saveErrorText() }}</p>
            </div>
          </section>
        </div>

        <div class="ck-form-footer">
          <button type="button" class="btn" (click)="nav.back()">{{ c.FORM_CANCEL }}</button>
          <button type="submit" class="btn btn-primary" [disabled]="saveDisabled()" [attr.aria-busy]="saving()">
            {{ saving() ? s['community.action.saving'] : isEditing() ? c.FORM_SUBMIT_EDIT : c.FORM_SUBMIT_CREATE }}
          </button>
        </div>
      </form>
    </ng-container>
  `,
})
export class CreateCommunityComponent implements OnInit, OnDestroy {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  readonly s = COMMUNITY_STRINGS;
  readonly c = COMMUNITIES_STRINGS;
  readonly unavailable = UNAVAILABLE_SETTINGS;

  readonly allowed = canModerateCommunities((code) => this.rbac.can(code));
  readonly isEditing = this.nav.edit;

  /** The community being edited, once loaded. */
  readonly editing = signal<CommunityDto | undefined>(undefined);
  readonly loadError = signal<unknown>(null);
  readonly name = signal('');
  readonly description = signal('');
  readonly category = signal('Select');
  readonly rules = signal('');
  readonly formErrorKey = signal<CommunityStringKey | null>(null);
  readonly saving = signal(false);
  readonly saveError = signal<unknown>(null);
  readonly successKey = signal<CommunityStringKey | null>(null);

  readonly gate = computed(() =>
    communityFormGate({
      isEditing: this.isEditing(),
      allowed: this.allowed,
      communityId: this.nav.community(),
      loaded: this.editing() !== undefined,
      error: this.loadError(),
    }),
  );
  readonly categories = computed(() => categoryOptions(this.category()));
  readonly saveDisabled = computed(() => !this.allowed || this.saving() || this.successKey() !== null);
  readonly saveErrorText = computed(() => errorMessage(this.saveError()));

  private loadSub: Subscription | undefined;
  private saveSub: Subscription | undefined;

  ngOnInit(): void {
    if (this.isEditing()) this.load();
  }

  ngOnDestroy(): void {
    this.loadSub?.unsubscribe();
    this.saveSub?.unsubscribe();
  }

  text(key: CommunityStringKey): string {
    return ct(key);
  }

  load(): void {
    const id = this.nav.community();
    this.loadSub?.unsubscribe();
    this.loadError.set(null);
    if (!this.allowed || id === undefined) return;
    this.loadSub = this.api.getCommunity(id).subscribe({
      next: (dto) => {
        const form = formFromDto(dto);
        this.name.set(form.name);
        this.description.set(form.description);
        this.category.set(form.category);
        this.rules.set(form.rules);
        this.editing.set(dto);
      },
      error: (err: unknown) => this.loadError.set(err),
    });
  }

  save(): void {
    if (this.saveDisabled()) return;
    const built = buildCommunityBody({ name: this.name(), description: this.description(), category: this.category(), rules: this.rules() });
    if (!built.ok) {
      this.formErrorKey.set(built.errorKey);
      return;
    }
    this.formErrorKey.set(null);
    this.saveError.set(null);
    this.saving.set(true);
    const edit = this.editing();
    const request = edit !== undefined ? this.api.updateCommunity(edit.id, built.body) : this.api.createCommunity(built.body);
    this.saveSub = request.subscribe({
      next: () => {
        this.saving.set(false);
        this.successKey.set(communitySaveSuccessKey(edit !== undefined));
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.saveError.set(err);
      },
    });
  }

  /** The success alert's OK (mobile onSubmitSuccess -> all_communities). */
  done(): void {
    this.nav.go({ view: 'all_communities' });
  }
}
