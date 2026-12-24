/**
 * Help & Support (mobile HelpSupportScreen): GET /admin/help in the admin's language (BR-82) —
 * the PUBLISHED articles, the categories that have one and the contact card. Nothing is seeded,
 * so a fresh system shows the empty state; a contact channel nobody has set is null and its card
 * is hidden (no number or address is invented).
 *
 * "Report an Issue" (the CTA and each answer's link) is offered on mobile only with
 * support.ticket.create_own, which docs/rbac.json grants no admin role (admin support tickets
 * are not built, BR-82). The same gate applies here, so for every admin it stays hidden — and
 * with it mobile's Report Issue / Issue Submitted screens, which are a client-only stub.
 * "My Support Requests" is hidden on mobile (no endpoint) and is not drawn.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { filterHelpArticles, toHelpView, type HelpView } from './settings.logic';
import { SettingsService } from './settings.service';
import { SETTINGS_STRINGS, st } from './settings.strings';

@Component({
  selector: 'tohfa-settings-help',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./settings-shared.css'],
  styles: [
    `
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-8);
      }
      .chip {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        min-height: 36px;
        padding: 0 var(--space-12);
        border-radius: var(--r-pill);
        border: var(--border-input);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font);
        cursor: pointer;
      }
      .chip.active {
        background: var(--tohfa-primary);
        border-color: var(--tohfa-primary);
        color: var(--tohfa-surface);
      }
      .chip-count {
        font-size: var(--fs-cap);
        font-weight: var(--fw-bold);
      }
      .faq-list {
        display: flex;
        flex-direction: column;
      }
      .faq + .faq {
        border-top: 1px solid var(--tohfa-divider);
      }
      .faq-q {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        width: 100%;
        min-height: var(--tohfa-min-touch-target);
        padding: var(--space-14) var(--space-18);
        background: none;
        border: 0;
        text-align: left;
        font-family: var(--font);
        font-size: var(--fs-card);
        font-weight: var(--fw-semi);
        color: var(--tohfa-ink);
        cursor: pointer;
      }
      .faq-q:hover {
        background: color-mix(in srgb, var(--tohfa-amber-tint) 35%, var(--tohfa-surface));
      }
      .faq.open .faq-q {
        color: var(--tohfa-primary);
      }
      .faq-q-text {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        align-items: flex-start;
      }
      .faq-a {
        padding: 0 var(--space-18) var(--space-16);
        color: var(--tohfa-slate);
        white-space: pre-line;
        margin: 0;
      }
      .contact {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        text-decoration: none;
        color: var(--tohfa-ink);
      }
      .contact:hover {
        border-color: var(--tohfa-amber);
      }
      .contact-icon {
        width: 40px;
        height: 40px;
        border-radius: var(--r-md);
        background: var(--tohfa-amber-tint);
        border: 1px solid var(--tohfa-amber-border);
        color: var(--tohfa-amber);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .search {
        margin-bottom: var(--space-12);
      }
    `,
  ],
  template: `
    <tohfa-customer-state *ngIf="state() === 'loading'" kind="loading"></tohfa-customer-state>
    <tohfa-customer-state *ngIf="state() === 'error'" kind="error" [message]="loadError()" (retry)="load()"></tohfa-customer-state>

    <ng-container *ngIf="help() as h">
      <section class="st-panel" style="margin-bottom: var(--space-16);">
        <div class="st-panel-body">
          <input class="input search" type="search" [ngModel]="query()" (ngModelChange)="query.set($event)" [placeholder]="s['profile.help.search']" [attr.aria-label]="s['profile.help.search']" />

          <ng-container *ngIf="h.categories.length > 0">
            <div class="row-between" style="margin-bottom: var(--space-8);">
              <span class="label">{{ s['profile.help.categories'] }}</span>
              <button *ngIf="category() !== null" type="button" class="link-btn" (click)="category.set(null)">{{ showAll() }}</button>
            </div>
            <div class="chips">
              <button type="button" class="chip" [class.active]="category() === null" (click)="category.set(null)">
                {{ s['profile.help.allTopics'] }} <span class="chip-count">{{ h.articles.length }}</span>
              </button>
              <button *ngFor="let name of h.categories" type="button" class="chip" [class.active]="category() === name" (click)="toggle(name)">
                {{ name }} <span class="chip-count">{{ countIn(name) }}</span>
              </button>
            </div>
          </ng-container>
        </div>
      </section>

      <section class="st-panel">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">help</span>{{ heading() }}</h2>
          <span class="badge badge-info">{{ questionCount() }}</span>
        </div>

        <div class="st-panel-body" *ngIf="h.articles.length === 0 || visible().length === 0">
          <tohfa-customer-state *ngIf="h.articles.length === 0" kind="empty" icon="help" [title]="s['profile.help.empty']"></tohfa-customer-state>
          <ng-container *ngIf="h.articles.length > 0 && visible().length === 0">
            <tohfa-customer-state kind="empty" icon="inbox" [title]="s['profile.help.noMatch']"></tohfa-customer-state>
            <div class="btn-row" style="justify-content: center;">
              <button type="button" class="btn btn-outline" (click)="resetFilters()">{{ s['profile.help.reset'] }}</button>
            </div>
          </ng-container>
        </div>

        <div class="faq-list" *ngIf="visible().length > 0">
          <div *ngFor="let faq of visible()" class="faq" [class.open]="expanded() === faq.id">
            <button type="button" class="faq-q" [attr.aria-expanded]="expanded() === faq.id" (click)="expanded.set(expanded() === faq.id ? null : faq.id)">
              <span class="faq-q-text">
                <span *ngIf="category() === null" class="badge badge-info">{{ faq.category }}</span>
                <span>{{ faq.question }}</span>
              </span>
              <span class="material-symbols-outlined" aria-hidden="true">{{ expanded() === faq.id ? 'expand_less' : 'expand_more' }}</span>
            </button>
            <p *ngIf="expanded() === faq.id" class="faq-a">{{ faq.answer }}</p>
          </div>
        </div>
      </section>

      <section *ngIf="h.contact.phone !== null || h.contact.email !== null" class="st-panel" style="margin-top: var(--space-16);">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">support_agent</span>{{ s['profile.help.moreHelp'] }}</h2>
        </div>
        <div class="st-panel-body grid-2">
          <a *ngIf="h.contact.phone as phone" class="card contact" [href]="'tel:' + phone.replace(' ', '')">
            <span class="contact-icon" aria-hidden="true"><span class="material-symbols-outlined">call</span></span>
            <div>
              <span class="menu-row-title" style="display: block;">{{ s['profile.help.callTitle'] }}</span>
              <span class="meta">{{ phone }}</span>
            </div>
          </a>
          <a *ngIf="h.contact.email as email" class="card contact" [href]="'mailto:' + email">
            <span class="contact-icon" aria-hidden="true"><span class="material-symbols-outlined">mail</span></span>
            <div>
              <span class="menu-row-title" style="display: block;">{{ s['profile.help.emailTitle'] }}</span>
              <span class="meta">{{ email }}</span>
            </div>
          </a>
        </div>
      </section>
    </ng-container>
  `,
})
export class SettingsHelpComponent implements OnInit {
  private readonly api = inject(SettingsService);
  private readonly destroyRef = inject(DestroyRef);
  readonly s = SETTINGS_STRINGS;

  readonly help = signal<HelpView | undefined>(undefined);
  readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  private readonly loadErr = signal<unknown>(null);
  readonly loadError = computed(() => errorMessage(this.loadErr()));
  readonly category = signal<string | null>(null);
  readonly query = signal('');
  readonly expanded = signal<string | null>(null);

  readonly visible = computed(() => filterHelpArticles(this.help()?.articles ?? [], this.category(), this.query()));
  readonly heading = computed(() => {
    const c = this.category();
    return c === null ? this.s['profile.help.faqHeading'] : st('profile.help.categoryTitle', { category: c.toUpperCase() });
  });
  readonly questionCount = computed(() => st('profile.help.questionCount', { count: this.visible().length }));
  readonly showAll = computed(() => st('profile.help.showAll', { count: this.help()?.articles.length ?? 0 }));

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.state.set('loading');
    // Mobile asks in the app's UI language (getLocale()). The web console's UI is English only,
    // so the articles are asked for in English to match the screen around them.
    this.api
      .help('en')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.help.set(toHelpView(dto));
          this.state.set('ready');
        },
        error: (err: unknown) => {
          this.loadErr.set(err);
          this.state.set('error');
        },
      });
  }

  countIn(name: string): number {
    return (this.help()?.articles ?? []).filter((a) => a.category === name).length;
  }

  toggle(name: string): void {
    this.category.set(this.category() === name ? null : name);
  }

  resetFilters(): void {
    this.category.set(null);
    this.query.set('');
  }
}
